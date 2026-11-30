import { describe, expect, it } from 'vitest';
import { resultsVisible } from '../src/utils/resultsVisibility';

const soon = () => Date.now() + 60_000;

describe('resultsVisible', () => {
  it('hides blind results from someone who has not voted', () => {
    expect(resultsVisible({ showResultsBeforeVoting: false, expiresAt: soon() }, false)).toBe(false);
  });
  it('shows them once the viewer voted', () => {
    expect(resultsVisible({ showResultsBeforeVoting: false, expiresAt: soon() }, true)).toBe(true);
  });
  it('shows them to everyone once the poll ended', () => {
    expect(resultsVisible({ showResultsBeforeVoting: false, expiresAt: Date.now() - 1 }, false)).toBe(true);
    expect(resultsVisible({ showResultsBeforeVoting: false, isExpired: true }, false)).toBe(true);
  });
  it('shows them early when the creator allows it', () => {
    expect(resultsVisible({ showResultsBeforeVoting: true, expiresAt: soon() }, false)).toBe(true);
  });
  it('treats a missing setting as blind', () => {
    expect(resultsVisible({ expiresAt: soon() }, false)).toBe(false);
  });
});
