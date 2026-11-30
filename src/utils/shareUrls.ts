/**
 * Public share paths. endless.social serves a server-rendered site in front of
 * the app: `/community/:c/poll/:id` and `/community/:c/post/:id` render with
 * link-preview tags, while the short `/poll/:id` and `/post/:id` forms 404
 * there. Items without a community fall back to app routes that still resolve.
 */
export function pollSharePath(poll: { id: string; communityId?: string | null }): string {
  return poll.communityId
    ? `/community/${encodeURIComponent(poll.communityId)}/poll/${encodeURIComponent(poll.id)}`
    : `/vote/${encodeURIComponent(poll.id)}`;
}
export function postSharePath(post: { id: string; communityId?: string | null }): string {
  return post.communityId
    ? `/community/${encodeURIComponent(post.communityId)}/post/${encodeURIComponent(post.id)}`
    : `/post/${encodeURIComponent(post.id)}`;
}
