import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

let store: Map<string, string>;
beforeEach(() => {
  store = new Map([['interpoll_bit_tour_v1', 'done']]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.resetModules();
  setActivePinia(createPinia());
});

async function bit() {
  const { useBitStore } = await import('../src/stores/bitStore');
  return useBitStore();
}
const MIN = 60_000;

describe("Bit's recovery-phrase reminder", () => {
  it('asks people who never saved their phrase, after the first quiet stretch', async () => {
    const b = await bit();
    const t0 = Date.now();
    expect(b.dueKind(t0)).toBeNull();               // not in the first 90 seconds
    expect(b.dueKind(t0 + 2 * MIN)).toBe('backup');
  });

  it('stays quiet once the phrase is saved', async () => {
    store.set('interpoll_phrase_saved', 'true');
    const b = await bit();
    expect(b.dueKind(Date.now() + 2 * MIN)).not.toBe('backup');
  });

  it('backs off after "Later"', async () => {
    const b = await bit();
    const t0 = Date.now() + 2 * MIN;
    b.showReminder('backup');
    expect(b.reminderLine).toMatch(/recovery phrase/);
    b.snoozeReminder();
    expect(b.dueKind(t0 + 5 * MIN)).not.toBe('backup');
    expect(b.dueKind(Date.now() + 31 * MIN)).toBe('backup');
  });
});
