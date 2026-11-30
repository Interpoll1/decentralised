/**
 * A poll has ended if it was marked expired OR its deadline has passed.
 * The stored `isExpired` flag is written once at creation (false) and is not
 * reliably flipped later, so trusting it alone kept every poll open forever.
 * A missing/zero deadline means "no deadline", never "already ended".
 */
export function isPollExpired(poll: object | null | undefined, now = Date.now()): boolean {
  if (!poll) return false;
  const { isExpired, expiresAt } = poll as { isExpired?: unknown; expiresAt?: unknown };
  if (isExpired === true) return true;
  const deadline = Number(expiresAt);
  return Number.isFinite(deadline) && deadline > 0 && now > deadline;
}
