import { describe, expect, it } from 'vitest';
import { wrapText } from '../src/utils/pollShareCard';

// One unit per character keeps the arithmetic obvious.
const measure = (s: string) => s.length;

describe('share card word wrap', () => {
  it('wraps on word boundaries', () => {
    expect(wrapText('the quick brown fox', 10, measure, 5)).toEqual(['the quick', 'brown fox']);
  });
  it('hard-breaks words longer than a line', () => {
    const lines = wrapText('https://endless.social/poll/abc', 10, measure, 10);
    expect(lines.every(l => l.length <= 10)).toBe(true);
    expect(lines.join('')).toBe('https://endless.social/poll/abc');
  });
  it('ellipsises when out of lines', () => {
    const lines = wrapText('one two three four five six', 8, measure, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    expect(lines[1].length).toBeLessThanOrEqual(8);
  });
  it('collapses whitespace and handles empty input', () => {
    expect(wrapText('  a   b  ', 10, measure, 2)).toEqual(['a b']);
    expect(wrapText('', 10, measure, 2)).toEqual([]);
  });
});
