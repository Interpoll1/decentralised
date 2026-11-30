import type { Poll, PollOption } from '../types/poll';

/**
 * Right after voting, the network tally can still read 0 for a few seconds,
 * which looks like the vote was lost. Each option this device picked shows at
 * least one vote. A floor, not +1: once the network counts the vote the real
 * number takes over, so the vote is never counted twice.
 *
 * `mine` may hold option ids or option text (VoteForm records either).
 */
export function floorMyVote<T extends Poll>(poll: T, mine: readonly string[]): T {
  if (!mine.length) return poll;
  let changed = false;
  const options: PollOption[] = poll.options.map(o => {
    const picked = mine.includes(o.id) || mine.includes(o.text);
    if (!picked || (o.votes || 0) >= 1) return o;
    changed = true;
    return { ...o, votes: 1 };
  });
  if (!changed) return poll;
  const sum = options.reduce((n, o) => n + (o.votes || 0), 0);
  return { ...poll, options, totalVotes: Math.max(poll.totalVotes || 0, sum) };
}
