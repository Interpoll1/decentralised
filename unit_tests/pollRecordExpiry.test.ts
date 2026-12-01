import { expect, it } from 'vitest';
import { PollService } from '../src/services/pollService';

const build = (expiresAt: unknown) => (PollService as any).buildPollRecord(
  { id: 'p', question: 'q', communityId: 'c', expiresAt }, [{ id: 'a', text: 'A', votes: 0, voters: [] }]);

it('a poll without a deadline is open, not ended in 1970', () => {
  expect(build(0).isExpired).toBe(false);
  expect(build(undefined).isExpired).toBe(false);
});
it('a poll past its deadline is ended; one before it is open', () => {
  expect(build(Date.now() - 1000).isExpired).toBe(true);
  expect(build(Date.now() + 60_000).isExpired).toBe(false);
});
