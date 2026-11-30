import { describe, expect, it } from 'vitest';
import { floorMyVote } from '../src/utils/myVoteFloor';
import type { Poll } from '../src/types/poll';

const poll = (votes: [number, number], totalVotes = votes[0] + votes[1]) => ({
  id: 'p', question: 'q', totalVotes,
  options: [
    { id: 'a', text: 'Alpha', votes: votes[0], voters: [] },
    { id: 'b', text: 'Beta', votes: votes[1], voters: [] },
  ],
}) as unknown as Poll;

describe('floorMyVote', () => {
  it('shows a just-cast vote while the tally still reads zero', () => {
    const out = floorMyVote(poll([0, 0]), ['a']);
    expect(out.options.map(o => o.votes)).toEqual([1, 0]);
    expect(out.totalVotes).toBe(1);
  });

  it('never counts the vote twice once the network has it', () => {
    const p = poll([1, 0]);
    expect(floorMyVote(p, ['a'])).toBe(p);
  });

  it('matches by option text too, and leaves other options alone', () => {
    const out = floorMyVote(poll([0, 4]), ['Alpha']);
    expect(out.options.map(o => o.votes)).toEqual([1, 4]);
    expect(out.totalVotes).toBe(5);
  });

  it('keeps a larger reported total', () => {
    expect(floorMyVote(poll([0, 2], 9), ['a']).totalVotes).toBe(9);
  });

  it('is a no-op without a vote from this device', () => {
    const p = poll([0, 0]);
    expect(floorMyVote(p, [])).toBe(p);
  });
});
