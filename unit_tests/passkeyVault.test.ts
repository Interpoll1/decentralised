import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/services/gunService', () => ({ GunService: {} }));
const { sealKey, openKey, vaultSoul } = await import('../src/services/passkeyVaultService');

const key = new Uint8Array(32).fill(7);
const priv = 'a'.repeat(63) + '1';

describe('passkey vault crypto', () => {
  it('round-trips a private key', async () => {
    const rec = await sealKey(priv, key);
    expect(rec.ct).not.toContain(priv);
    expect(await openKey(rec, key)).toBe(priv);
  });

  it('rejects the wrong passkey secret', async () => {
    const rec = await sealKey(priv, key);
    await expect(openKey(rec, new Uint8Array(32).fill(8))).rejects.toThrow();
  });

  it('rejects tampered ciphertext', async () => {
    const rec = await sealKey(priv, key);
    const ct = Uint8Array.from(atob(rec.ct), c => c.charCodeAt(0)); ct[0] ^= 1;
    await expect(openKey({ ...rec, ct: btoa(String.fromCharCode(...ct)) }, key)).rejects.toThrow();
  });

  it('refuses malformed keys and records', async () => {
    await expect(sealKey('nothex', key)).rejects.toThrow();
    await expect(openKey(null as any, key)).rejects.toThrow(/No valid backup/);
  });

  it('stores under the app namespace', () => {
    expect(vaultSoul('ab')).toMatch(/^v\d+\/id-vault\/ab$/);
  });
});
