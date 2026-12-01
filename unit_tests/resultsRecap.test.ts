import { beforeEach, describe, expect, it } from 'vitest';
import { RECAP_KEY, RECAP_WINDOW_MS, dueRecaps, markRecapSeen, recapOutcome, rememberVote } from '../src/utils/resultsRecap';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
});

const NOW = 1_800_000_000_000;
const poll = (id: string, expiresAt: number, extra = {}) => ({ id, question: `Q ${id}`, expiresAt, communityId: 'c', ...extra });

describe('results recap watchlist', () => {
  it('remembers votes on polls with a deadline ahead, and nothing else', () => {
    rememberVote(poll('open', NOW + 1000), ['a'], NOW);
    rememberVote(poll('forever', 0), ['a'], NOW);
    rememberVote(poll('ended', NOW - 1), ['a'], NOW);
    rememberVote(poll('secret', NOW + 1000, { isPrivate: true }), ['a'], NOW);
    expect(JSON.parse(store.get(RECAP_KEY)!).map((e: any) => e.id)).toEqual(['open']);
  });

  it('lists ended, unseen polls, newest first, at most three', () => {
    for (let i = 1; i <= 5; i++) rememberVote(poll(`p${i}`, NOW + i * 1000), ['a'], NOW);
    const later = NOW + 10_000;
    expect(dueRecaps(later).map(e => e.id)).toEqual(['p5', 'p4', 'p3']);
    markRecapSeen(['p5', 'p4', 'p3']);
    expect(dueRecaps(later).map(e => e.id)).toEqual(['p2', 'p1']);
  });

  it('skips polls still running and ones that ended long ago', () => {
    rememberVote(poll('running', NOW + 5000), ['a'], NOW);
    rememberVote(poll('old', NOW + 1000), ['a'], NOW);
    expect(dueRecaps(NOW + 2000).map(e => e.id)).toEqual(['old']);
    expect(dueRecaps(NOW + 1000 + RECAP_WINDOW_MS).map(e => e.id)).toEqual(['running']);
  });

  it('recording the same vote again keeps the entry, including whether it was seen', () => {
    rememberVote(poll('p', NOW + 1000), ['a'], NOW);
    markRecapSeen(['p']);
    rememberVote(poll('p', NOW + 9999), ['a'], NOW);
    expect(dueRecaps(NOW + 2000)).toEqual([]);
    expect(dueRecaps(NOW + 20000)).toEqual([]);
  });

  it('a second vote on the same poll replaces the first', () => {
    rememberVote(poll('p', NOW + 1000), ['a'], NOW);
    rememberVote(poll('p', NOW + 1000), ['b'], NOW);
    expect(dueRecaps(NOW + 2000)).toEqual([expect.objectContaining({ id: 'p', picked: ['b'] })]);
  });

  it('survives garbage in storage', () => {
    store.set(RECAP_KEY, '{not json');
    expect(dueRecaps(NOW)).toEqual([]);
  });
});

describe('recapOutcome', () => {
  const opts = (a: number, b: number) => [
    { id: 'a', text: 'Alpha', votes: a },
    { id: 'b', text: 'Beta', votes: b },
  ];
  it('says when you picked the winner', () => {
    expect(recapOutcome(opts(3, 1), ['a'])).toEqual({ kind: 'won', winner: 'Alpha', pct: 75 });
  });
  it('says when you were outvoted, matching by text too', () => {
    expect(recapOutcome(opts(1, 3), ['Alpha'])).toEqual({ kind: 'lost', winner: 'Beta', pct: 75 });
  });
  it('reports ties', () => {
    expect(recapOutcome(opts(2, 2), ['a'])).toEqual({ kind: 'tie', winners: ['Alpha', 'Beta'], youTied: true });
  });
  it("reports your own poll's result without claiming you picked a side", () => {
    expect(recapOutcome(opts(3, 1), [])).toEqual({ kind: 'result', winner: 'Alpha', pct: 75 });
    expect(recapOutcome(opts(2, 2), [])).toEqual({ kind: 'tie', winners: ['Alpha', 'Beta'], youTied: false });
  });
  it('admits when it does not know', () => {
    expect(recapOutcome(opts(0, 0), ['a'])).toEqual({ kind: 'unknown' });
  });
});
