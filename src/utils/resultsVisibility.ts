import { isPollExpired } from './pollExpiry';

/**
 * Whether a viewer may see a poll's per-option results. The creator's "hide
 * results until people vote" setting holds everywhere a poll is shown (feed
 * cards, embeds, the poll page), until the viewer votes or the poll ends.
 */
export function resultsVisible(
  poll: { showResultsBeforeVoting?: boolean; expiresAt?: number; isExpired?: boolean },
  viewerVoted: boolean,
): boolean {
  return !!poll.showResultsBeforeVoting || viewerVoted || isPollExpired(poll);
}
