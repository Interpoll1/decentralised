import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fresh device has an empty local index, so search goes to the relay.
vi.mock('@/services/storageService', () => ({
  StorageService: { getMetadata: vi.fn(async () => null), setMetadata: vi.fn(async () => {}) },
}));

import { SearchService } from '@/services/searchService';

type Call = { url: string; init: RequestInit };
let calls: Call[];
function relay(answer: (url: URL) => unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const results = answer(new URL(url));
    return { ok: true, status: 200, json: async () => ({ results, total: results.length }) };
  }));
}

describe('relay search from a fresh device', () => {
  beforeEach(() => { calls = []; vi.unstubAllGlobals(); });

  it('never sends credentials (the relay uses a wildcard CORS origin)', async () => {
    relay(() => [{ id: 'p1', type: 'post', title: 'Linux distro poll' }]);
    const res = await SearchService.search('linux-unique-1');
    expect(res.results).toHaveLength(1);
    expect(calls.every(c => c.init.credentials === 'omit')).toBe(true);
  });

  it('drops an inferred category, then tries the stem, before giving up', async () => {
    relay(url => {
      if (url.searchParams.get('category')) return [];
      return url.searchParams.get('q') === 'widget' ? [{ id: 'p2', type: 'post', title: 'Widget' }] : [];
    });
    const res = await SearchService.search('widgets', { category: 'gaming' });
    expect(res.results.map(r => r.id)).toEqual(['p2']);
    expect(calls.map(c => [new URL(c.url).searchParams.get('q'), new URL(c.url).searchParams.get('category')]))
      .toEqual([['widgets', 'gaming'], ['widgets', null], ['widget', null]]);
  });
});
