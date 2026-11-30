import { describe, expect, it, vi } from 'vitest';

// Poll discussions reuse the comment system, but their thread index must live
// under polls/<id>, never posts/<id> (which would mint a ghost post in feeds).
const h = vi.hoisted(() => ({ reads: [] as string[][] }));
function chain(path: string[]): any {
  return { path, get: (k: string) => chain([...path, k]), put: () => chain(path), once: () => {}, map: () => chain(path) };
}
vi.mock('@/services/gunService', () => ({ GunService: { getGun: () => chain([]) }, GUN_NAMESPACE: 'v5' }));
vi.mock('@/utils/gunAsync', async (orig) => ({
  ...(await orig<any>()),
  gunReadChildren: vi.fn(async (node: any) => { h.reads.push(node.path); return []; }),
}));
vi.mock('@/services/postService', () => ({ PostService: { incrementCommentCount: vi.fn(async () => {}) } }));

import { fetchCommentsFromGun, isPollTarget } from '@/services/commentService';

describe('poll comment threads', () => {
  it('recognises poll targets by id prefix', () => {
    expect(isPollTarget('poll-1795784844994-48dgef9rc')).toBe(true);
    expect(isPollTarget('post-1794177169585-22b2289vf')).toBe(false);
    expect(isPollTarget('')).toBe(false);
  });

  it('reads a poll thread from polls/<id>/comments and a post thread from posts/<id>/comments', async () => {
    h.reads.length = 0;
    await fetchCommentsFromGun('poll-abc');
    await fetchCommentsFromGun('post-xyz');
    expect(h.reads).toEqual([['polls', 'poll-abc', 'comments'], ['posts', 'post-xyz', 'comments']]);
  });
});
