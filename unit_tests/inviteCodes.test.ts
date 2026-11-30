import { afterEach, expect, it, vi } from 'vitest';
import { PollService } from '../src/services/pollService';

afterEach(() => vi.restoreAllMocks());

it('invite codes come from the CSPRNG, are unique, and use the full alphabet', () => {
  const random = vi.spyOn(Math, 'random');
  const codes: string[] = (PollService as any).generateInviteCodes(500);
  expect(random).not.toHaveBeenCalled();
  expect(new Set(codes).size).toBe(500);
  for (const c of codes) expect(c).toMatch(/^[A-Z0-9]{8}$/);
  const seen = new Set(codes.join(''));
  expect(seen.size).toBe(36);
});
