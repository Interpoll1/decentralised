import { describe, expect, it } from 'vitest';
import { stemWord, stemQuery } from '../src/services/searchService';

describe('search stemming', () => {
  it('reduces plurals and -ing/-ed forms to a prefix the index matches', () => {
    expect(stemWord('games')).toBe('game');
    expect(stemWord('gaming')).toBe('gam');
    expect(stemWord('voted')).toBe('vot');
    expect(stemWord('cities')).toBe('city');
    expect(stemWord('boxes')).toBe('box');
  });
  it('leaves short words and double-s words alone', () => {
    expect(stemWord('is')).toBe('is');
    expect(stemWord('bus')).toBe('bus');
    expect(stemWord('chess')).toBe('chess');
  });
  it('stems every word and reports no change as null', () => {
    expect(stemQuery('best Linux games')).toBe('best linux game');
    expect(stemQuery('linux')).toBeNull();
  });
});
