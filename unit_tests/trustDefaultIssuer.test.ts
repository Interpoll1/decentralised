import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/services/gunService', () => ({
  GunService: { getGun: () => ({ get: () => ({ map: () => ({ once: () => {} }) }) }) },
}));
(globalThis as any).localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
vi.useFakeTimers();

describe('default trust issuer', () => {
  it('survives merging without any network fetch', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('offline')));
    (globalThis as any).fetch = fetchSpy;
    const { TrustService } = await import('../src/services/trustService');
    const p = TrustService.getIssuers();
    await vi.advanceTimersByTimeAsync(2100);
    const issuers = await p;
    expect(issuers.map(i => i.endpoint)).toContain('https://interpoll.endless.social/trust');
    expect(issuers[0].domain).toBe('endless.social');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
