import { describe, expect, it } from 'vitest';
import { isPollExpired } from '../src/utils/pollExpiry';

describe('isPollExpired', () => {
  const now = 1_800_000_000_000;
  it('honours the stored flag', () => expect(isPollExpired({ isExpired: true, expiresAt: now + 1 }, now)).toBe(true));
  it('closes a poll whose deadline passed even if the flag was never flipped', () =>
    expect(isPollExpired({ isExpired: false, expiresAt: now - 1 }, now)).toBe(true));
  it('keeps an open poll open', () => expect(isPollExpired({ isExpired: false, expiresAt: now + 60_000 }, now)).toBe(false));
  it('treats a missing or zero deadline as no deadline', () => {
    expect(isPollExpired({ isExpired: false }, now)).toBe(false);
    expect(isPollExpired({ isExpired: false, expiresAt: 0 }, now)).toBe(false);
  });
  it('tolerates missing polls', () => expect(isPollExpired(null, now)).toBe(false));
});
