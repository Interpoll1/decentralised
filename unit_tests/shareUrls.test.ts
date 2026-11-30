import { describe, expect, it } from 'vitest';
import { pollSharePath, postSharePath } from '../src/utils/shareUrls';

// Production (endless.social) server-renders /community/:c/poll|post/:id with link
// previews; the short /poll/:id and /post/:id forms 404 there. Shared links must
// never use the short forms when a community is known.
describe('share paths', () => {
  it('uses the community-scoped form that renders previews', () => {
    expect(pollSharePath({ id: 'poll-1', communityId: 'c-games' })).toBe('/community/c-games/poll/poll-1');
    expect(postSharePath({ id: 'post-1', communityId: 'c-games' })).toBe('/community/c-games/post/post-1');
  });
  it('falls back to routes that still resolve without a community', () => {
    expect(pollSharePath({ id: 'poll-1' })).toBe('/vote/poll-1');
    expect(postSharePath({ id: 'post-1', communityId: '' })).toBe('/post/post-1');
  });
  it('never emits the short poll form and escapes path segments', () => {
    expect(pollSharePath({ id: 'a/b', communityId: 'c d' })).toBe('/community/c%20d/poll/a%2Fb');
    expect(pollSharePath({ id: 'x', communityId: 'c' })).not.toMatch(/^\/poll\//);
  });
});
