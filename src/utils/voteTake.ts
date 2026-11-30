/**
 * A one-line, human reaction to where your vote landed. Returns a source-English
 * UI key plus the percentage to fill in (translated by the caller via formatUi).
 */
export interface VoteTake { key: string; pct: number }

export function voteTake(myVotes: number, total: number, leaderVotes: number): VoteTake | null {
  if (!Number.isFinite(total) || total <= 0 || myVotes <= 0) return null;
  if (total === 1) return { key: "You're the first to vote. Trendsetter.", pct: 100 };
  const pct = Math.round((myVotes / total) * 100);
  if (myVotes === total) return { key: 'Everyone so far agrees with you.', pct };
  if (pct > 50) return { key: "You're with the majority ({p0}%).", pct };
  if (myVotes >= leaderVotes) return { key: 'Your pick is in the lead with {p0}%.', pct };
  if (pct <= 15) return { key: 'Bold pick: only {p0}% agree with you.', pct };
  return { key: '{p0}% voted the same way as you.', pct };
}

/** Every key voteTake can return, for translation coverage tests. */
export const VOTE_TAKE_KEYS = [
  "You're the first to vote. Trendsetter.", 'Everyone so far agrees with you.', "You're with the majority ({p0}%).",
  'Your pick is in the lead with {p0}%.', 'Bold pick: only {p0}% agree with you.', '{p0}% voted the same way as you.',
];
