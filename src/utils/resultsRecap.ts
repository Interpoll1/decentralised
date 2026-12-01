/**
 * "Results are in": remember the polls this device voted in, so Home can say
 * how they turned out once they end. Stored locally only; nothing leaves the
 * device.
 */

export interface WatchedPoll {
  id: string;
  communityId?: string;
  question: string;
  expiresAt: number;
  /** Option ids this device picked. */
  picked: string[];
  seen?: boolean;
}

export const RECAP_KEY = 'echo_vote_watch_v1';
const MAX_WATCHED = 60;
/** Polls that ended longer ago than this are old news, not a recap. */
export const RECAP_WINDOW_MS = 14 * 86_400_000;
export const MAX_RECAPS = 3;

function read(): WatchedPoll[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECAP_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(e => e && typeof e.id === 'string') : [];
  } catch { return []; }
}

function write(list: WatchedPoll[]): void {
  try { localStorage.setItem(RECAP_KEY, JSON.stringify(list.slice(-MAX_WATCHED))); } catch { /* storage full or blocked */ }
}

export function rememberVote(
  poll: { id: string; communityId?: string; question?: string; expiresAt?: number; isPrivate?: boolean } | null | undefined,
  optionIds: string[],
  now = Date.now(),
): void {
  // Only polls with a deadline still ahead can "end" later; private ones stay out of Home.
  if (!poll?.id || poll.isPrivate || !(Number(poll.expiresAt) > now)) return;
  const all = read();
  const existing = all.find(e => e.id === poll.id);
  if (existing) {
    // The same vote is recorded twice (on the device, then after network
    // sync); keep the entry as it is apart from the picks.
    existing.picked = [...optionIds];
    write(all);
    return;
  }
  const list = all;
  list.push({
    id: poll.id,
    communityId: poll.communityId || undefined,
    question: String(poll.question || '').slice(0, 200),
    expiresAt: Number(poll.expiresAt),
    picked: [...optionIds],
  });
  write(list);
}

/** Ended, unseen, recent: newest first, at most MAX_RECAPS. */
export function dueRecaps(now = Date.now()): WatchedPoll[] {
  return read()
    .filter(e => !e.seen && e.expiresAt <= now && now - e.expiresAt < RECAP_WINDOW_MS)
    .sort((a, b) => b.expiresAt - a.expiresAt)
    .slice(0, MAX_RECAPS);
}

export function markRecapSeen(ids: string[]): void {
  if (!ids.length) return;
  write(read().map(e => (ids.includes(e.id) ? { ...e, seen: true } : e)));
}

export type RecapOutcome =
  | { kind: 'unknown' }
  /** Your own poll that you didn't vote in: just how it ended. */
  | { kind: 'result'; winner: string; pct: number }
  | { kind: 'won'; winner: string; pct: number }
  | { kind: 'lost'; winner: string; pct: number }
  | { kind: 'tie'; winners: string[]; youTied: boolean };

/** How it turned out, from this device's point of view. */
export function recapOutcome(
  options: { id: string; text: string; votes?: number }[],
  picked: string[],
): RecapOutcome {
  const total = options.reduce((n, o) => n + (o.votes || 0), 0);
  if (total <= 0) return { kind: 'unknown' };
  const top = Math.max(...options.map(o => o.votes || 0));
  const leaders = options.filter(o => (o.votes || 0) === top);
  const mine = (o: { id: string; text: string }) => picked.includes(o.id) || picked.includes(o.text);
  if (leaders.length > 1) {
    return { kind: 'tie', winners: leaders.map(o => o.text), youTied: leaders.some(mine) };
  }
  const pct = Math.round((top / total) * 100);
  if (!picked.length) return { kind: 'result', winner: leaders[0].text, pct };
  return { kind: leaders.some(mine) ? 'won' : 'lost', winner: leaders[0].text, pct };
}
