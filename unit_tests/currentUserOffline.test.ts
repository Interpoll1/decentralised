import { beforeEach, describe, expect, it, vi } from 'vitest';

// A Gun put's promise only settles once a peer acks. With the relay down it never
// settles, and getCurrentUser() used to await it, hanging posting/commenting forever.
const h = vi.hoisted(() => ({ meta: new Map<string, any>(), puts: [] as any[] }));
function silentNode(): any {
  return {
    get: () => silentNode(),
    once: () => { /* no peer ever answers */ },
    put: (data: any) => { h.puts.push(data); return new Promise(() => { /* never acks */ }); },
  };
}
vi.mock('@/services/gunService', () => ({ GunService: { getGun: () => silentNode() } }));
vi.mock('@/services/storageService', () => ({
  StorageService: {
    getMetadata: vi.fn(async (k: string) => h.meta.get(k) ?? null),
    setMetadata: vi.fn(async (k: string, v: any) => { h.meta.set(k, v); }),
  },
}));
vi.mock('@/services/keyService', () => ({
  KeyService: { getPublicKeyHex: async () => 'ab'.repeat(32), getPrivateKeyHex: async () => 'cd'.repeat(32) },
}));
vi.mock('@/services/cryptoService', () => ({ CryptoService: { hash: () => 'h', sign: () => 's', verify: () => true } }));
vi.mock('@/services/voteTrackerService', () => ({ VoteTrackerService: { getDeviceId: async () => 'device-1' } }));

import { UserService } from '@/services/userService';

describe('getCurrentUser with an unreachable relay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.meta.clear(); h.puts.length = 0;
    (UserService as any).currentUser = null;
  });

  it('mints one profile for concurrent callers and does not wait for Gun acks', async () => {
    const calls = Promise.all([UserService.getCurrentUser(), UserService.getCurrentUser(), UserService.getCurrentUser()]);
    await vi.advanceTimersByTimeAsync(3_500);
    const [a, b, c] = await calls;
    expect(a.id).toBe('ab'.repeat(32));
    expect(b).toBe(a);
    expect(c).toBe(a);
    // Published once in the background (plus the pubkey index entry).
    expect(h.puts.filter(p => p.id === a.id)).toHaveLength(1);
    expect(h.meta.get('user-profile-v2')?.id).toBe(a.id); // saved locally first
    vi.useRealTimers();
  });

  it('serves the stored profile instantly on later boots', async () => {
    h.meta.set('user-profile-v2', { id: 'stored', publicKey: 'stored' });
    await expect(UserService.getCurrentUser()).resolves.toMatchObject({ id: 'stored' });
    vi.useRealTimers();
  });
});
