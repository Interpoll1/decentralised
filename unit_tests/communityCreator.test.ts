import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';

// Community creation must record the creator's real identity. It used to send the
// literal placeholder 'current-user-id', so no community on the network had an owner.
const h = vi.hoisted(() => ({ created: [] as any[], userId: 'a6ce3716pubkeyhex' }));
vi.mock('@/services/communityService', () => ({
  CommunityService: {
    createCommunity: vi.fn(async (data: any) => { h.created.push(data); return { ...data, id: 'c-' + data.name, createdAt: 1, memberCount: 1, postCount: 0 }; }),
    createPrivateCommunity: vi.fn(async (data: any) => { h.created.push(data); return { community: { ...data, id: 'c-' + data.name, createdAt: 1 } }; }),
  },
}));
vi.mock('@/services/userService', () => ({
  UserService: { getCurrentUser: vi.fn(async () => ({ id: h.userId })) },
}));
vi.mock('@/stores/chainStore', () => ({ useChainStore: () => ({ addAction: vi.fn(async () => {}) }) }));
vi.mock('@/services/storageService', () => ({ StorageService: new Proxy({}, { get: () => vi.fn(async () => undefined) }) }));

import { useCommunityStore } from '@/stores/communityStore';

const input = { name: 'polls', displayName: 'Polls', description: 'd', rules: [] };

describe('community creator identity', () => {
  beforeEach(() => { setActivePinia(createPinia()); h.created.length = 0; });

  it('public communities carry the creator public key', async () => {
    await useCommunityStore().createCommunity(input).catch(() => {});
    expect(h.created[0]?.creatorId).toBe(h.userId);
  });

  it('private communities carry the creator public key', async () => {
    await useCommunityStore().createPrivateCommunity(input, 'pw').catch(() => {});
    expect(h.created[0]?.creatorId).toBe(h.userId);
  });
});
