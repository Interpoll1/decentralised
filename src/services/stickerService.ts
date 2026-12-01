/**
 * Bit's sticker book — small, local-only achievements. Nothing here is synced,
 * signed or sent anywhere: it is a personal scrapbook that lives on this device.
 */
import { ref } from 'vue';

export interface StickerDef {
  id: string;
  emoji: string;
  name: string;   // source-English UI key
  hint: string;   // how to earn it (hidden for secret stickers until earned)
  secret?: boolean;
}

export const STICKERS: StickerDef[] = [
  { id: 'first-vote', emoji: '🗳️', name: 'First vote', hint: 'Vote in any poll.' },
  { id: 'regular', emoji: '🔁', name: 'Regular', hint: 'Vote in 10 polls.' },
  { id: 'streak', emoji: '🔥', name: 'On a roll', hint: 'Vote three days in a row.' },
  { id: 'asker', emoji: '❓', name: 'Asker', hint: 'Create your first poll.' },
  { id: 'town-crier', emoji: '📣', name: 'Town crier', hint: 'Share a poll with someone.' },
  { id: 'night-owl', emoji: '🦉', name: 'Night owl', hint: 'Vote between midnight and 4am.' },
  { id: 'taste-maker', emoji: '🎨', name: 'Taste maker', hint: 'Pick a new flavor in Settings.' },
  { id: 'called-it', emoji: '🔮', name: 'Called it', hint: 'Pick the winner of a poll before it ends.' },
  { id: 'good-sport', emoji: '🫡', name: 'Good sport', hint: 'Get outvoted and come back to see how it ended.', secret: true },
  { id: 'early', emoji: '🌱', name: 'Here before it was cool', hint: 'Join Echo during its first year.' },
  { id: 'snow-day', emoji: '❄️', name: 'Snow day', hint: 'Visit while it snows.', secret: true },
  { id: 'frog-whisperer', emoji: '🐸', name: 'Frog whisperer', hint: 'Say the magic word.', secret: true },
  { id: 'cheat-code', emoji: '🎮', name: 'Cheat code', hint: 'Up, up, down, down…', secret: true },
  { id: 'echo-chamber', emoji: '🔊', name: 'Echo chamber', hint: 'Make the name echo.', secret: true },
];

const STORE_KEY = 'interpoll_stickers_v1';
const STATS_KEY = 'interpoll_sticker_stats_v1';
/** "First year" of the public network for the early sticker. */
export const EARLY_UNTIL = Date.UTC(2027, 5, 1);

interface Stats { votes: number; voteDays: string[] }

export const earnedStickers = ref<Record<string, number>>(readJson(STORE_KEY, {}));
/** Fires with the definition of each newly earned sticker. */
export const lastEarned = ref<{ sticker: StickerDef; at: number } | null>(null);

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    return raw && typeof raw === 'object' ? raw as T : fallback;
  } catch { return fallback; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* scrapbook is best-effort */ }
}

/** Awards a sticker once. Returns true only the first time. */
export function awardSticker(id: string, now = Date.now()): boolean {
  const sticker = STICKERS.find(s => s.id === id);
  if (!sticker || earnedStickers.value[id]) return false;
  earnedStickers.value = { ...earnedStickers.value, [id]: now };
  write(STORE_KEY, earnedStickers.value);
  lastEarned.value = { sticker, at: now };
  return true;
}

function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
/** True when the three most recent distinct days are consecutive calendar days. */
export function hasThreeDayStreak(days: string[]): boolean {
  const sorted = [...new Set(days)].sort().slice(-3);
  if (sorted.length < 3) return false;
  const toDate = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).getTime(); };
  const dayMs = 86_400_000;
  return Math.round((toDate(sorted[1]) - toDate(sorted[0])) / dayMs) === 1
    && Math.round((toDate(sorted[2]) - toDate(sorted[1])) / dayMs) === 1;
}

/** Bookkeeping after a successful vote. */
export function recordVoteForStickers(now = new Date()): void {
  const stats = readJson<Stats>(STATS_KEY, { votes: 0, voteDays: [] });
  stats.votes = (Number(stats.votes) || 0) + 1;
  stats.voteDays = [...new Set([...(Array.isArray(stats.voteDays) ? stats.voteDays : []), localDay(now)])].sort().slice(-7);
  write(STATS_KEY, stats);
  awardSticker('first-vote', now.getTime());
  if (stats.votes >= 10) awardSticker('regular', now.getTime());
  if (hasThreeDayStreak(stats.voteDays)) awardSticker('streak', now.getTime());
  if (now.getHours() < 4) awardSticker('night-owl', now.getTime());
}

export function checkEarlyAdopter(now = Date.now()): void {
  if (now < EARLY_UNTIL) awardSticker('early', now);
}
