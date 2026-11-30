import { describe, expect, it } from 'vitest';
import { voteTake, VOTE_TAKE_KEYS } from '../src/utils/voteTake';

describe('voteTake', () => {
  it('celebrates the first voter', () => expect(voteTake(1, 1, 1)?.key).toMatch(/first to vote/));
  it('notices unanimity', () => expect(voteTake(5, 5, 5)?.key).toMatch(/Everyone so far/));
  it('reports a majority with its percentage', () => expect(voteTake(62, 100, 62)).toEqual({ key: "You're with the majority ({p0}%).", pct: 62 }));
  it('reports a plurality lead under 50%', () => expect(voteTake(40, 100, 40)?.key).toMatch(/in the lead/));
  it('calls out a bold minority pick', () => expect(voteTake(8, 100, 70)).toEqual({ key: 'Bold pick: only {p0}% agree with you.', pct: 8 }));
  it('falls back to a neutral share', () => expect(voteTake(30, 100, 45)?.key).toBe('{p0}% voted the same way as you.'));
  it('says nothing without a vote or a tally', () => {
    expect(voteTake(0, 10, 5)).toBeNull();
    expect(voteTake(1, 0, 0)).toBeNull();
  });
  it('only returns known keys', () => {
    for (const [m, t, l] of [[1, 1, 1], [5, 5, 5], [6, 10, 6], [4, 10, 4], [1, 10, 6], [3, 10, 5]]) {
      expect(VOTE_TAKE_KEYS).toContain(voteTake(m, t, l)!.key);
    }
  });
});
