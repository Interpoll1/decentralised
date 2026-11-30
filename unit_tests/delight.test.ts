import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seasonFor, greetingFor, makeSequenceMatcher, KONAMI, pickQuip, VOTE_QUIPS } from '../src/composables/useDelight';

describe('seasons', () => {
  it('snows through December and the first week of January', () => {
    expect(seasonFor(new Date(2026, 11, 1))).toBe('snow');
    expect(seasonFor(new Date(2027, 0, 6))).toBe('snow');
    expect(seasonFor(new Date(2027, 0, 7))).toBeNull();
    expect(seasonFor(new Date(2026, 10, 30))).toBeNull();
  });
  it('marks New Year, Halloween and April Fools', () => {
    expect(seasonFor(new Date(2026, 11, 31))).toBe('new-year');
    expect(seasonFor(new Date(2027, 0, 1))).toBe('new-year');
    expect(seasonFor(new Date(2026, 9, 31))).toBe('halloween');
    expect(seasonFor(new Date(2027, 3, 1))).toBe('april-fools');
  });
});

describe('greetings', () => {
  it('follows the local clock', () => {
    expect(greetingFor(new Date(2026, 5, 3, 8))).toMatch(/^Good morning/);
    expect(greetingFor(new Date(2026, 5, 3, 14))).toMatch(/^Good afternoon/);
    expect(greetingFor(new Date(2026, 5, 3, 20))).toMatch(/^Good evening/);
    expect(greetingFor(new Date(2026, 5, 3, 2))).toBe('Up late? Bit is too.');
  });
  it('lets special days win over the clock', () => {
    expect(greetingFor(new Date(2026, 11, 31, 8))).toMatch(/New Year/);
  });
});

describe('sequence matcher', () => {
  it('fires exactly when the Konami code completes, even after noise', () => {
    const match = makeSequenceMatcher(KONAMI);
    const keys = ['x', 'ArrowUp', ...KONAMI];
    const hits = keys.map(k => match(k));
    expect(hits.filter(Boolean)).toHaveLength(1);
    expect(hits.at(-1)).toBe(true);
  });
  it('is case-insensitive for letters', () => {
    const match = makeSequenceMatcher('ribbit'.split(''));
    expect(['R', 'i', 'B', 'b', 'I', 't'].map(k => match(k)).at(-1)).toBe(true);
  });
});

it('quips stay inside the list for any random source', () => {
  expect(VOTE_QUIPS).toContain(pickQuip(() => 0));
  expect(VOTE_QUIPS).toContain(pickQuip(() => 0.999999));
});

describe('flavors', () => {
  let values: Map<string, string>;
  const dataset: Record<string, string> = {};
  beforeEach(() => {
    values = new Map();
    for (const k of Object.keys(dataset)) delete dataset[k];
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
    vi.stubGlobal('document', { documentElement: { dataset } });
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ignores unknown stored values and paints nothing for mint', async () => {
    values.set('interpoll_theme_flavor_v1', '<script>');
    const t = await import('../src/services/themeService');
    expect(t.initializeFlavor()).toBe('mint');
    expect(dataset.flavor).toBeUndefined();
  });
  it('persists a public flavor', async () => {
    const t = await import('../src/services/themeService');
    t.initializeFlavor();
    t.setFlavor('ocean');
    expect(dataset.flavor).toBe('ocean');
    expect(values.get('interpoll_theme_flavor_v1')).toBe('ocean');
  });
  it('refuses a secret flavor until it is unlocked', async () => {
    values.set('interpoll_theme_flavor_v1', 'pocket');
    const t = await import('../src/services/themeService');
    expect(t.initializeFlavor()).toBe('mint');
    t.setFlavor('pocket');
    expect(dataset.flavor).toBeUndefined();
    expect(t.unlockSecretFlavor('pocket')).toBe(true);
    expect(t.unlockSecretFlavor('pocket')).toBe(false);
    t.setFlavor('pocket');
    expect(dataset.flavor).toBe('pocket');
  });
});
