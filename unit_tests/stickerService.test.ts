import { beforeEach, describe, expect, it, vi } from 'vitest';

let values: Map<string, string>;
beforeEach(() => {
  values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.resetModules();
});

describe('sticker book', () => {
  it('awards once and announces only the first time', async () => {
    const s = await import('../src/services/stickerService');
    expect(s.awardSticker('asker')).toBe(true);
    expect(s.lastEarned.value?.sticker.id).toBe('asker');
    expect(s.awardSticker('asker')).toBe(false);
    expect(s.awardSticker('not-a-sticker')).toBe(false);
    expect(JSON.parse(values.get('interpoll_stickers_v1')!)).toHaveProperty('asker');
  });

  it('recognises three consecutive days, across a month boundary', async () => {
    const { hasThreeDayStreak } = await import('../src/services/stickerService');
    expect(hasThreeDayStreak(['2026-11-29', '2026-11-30', '2026-12-01'])).toBe(true);
    expect(hasThreeDayStreak(['2026-11-28', '2026-11-30', '2026-12-01'])).toBe(false);
    expect(hasThreeDayStreak(['2026-12-01', '2026-12-01', '2026-12-02'])).toBe(false);
  });

  it('turns votes into first-vote, night-owl, streak and regular', async () => {
    const s = await import('../src/services/stickerService');
    s.recordVoteForStickers(new Date(2026, 10, 29, 2));
    expect(Object.keys(s.earnedStickers.value).sort()).toEqual(['first-vote', 'night-owl']);
    s.recordVoteForStickers(new Date(2026, 10, 30, 12));
    s.recordVoteForStickers(new Date(2026, 11, 1, 12));
    expect(s.earnedStickers.value).toHaveProperty('streak');
    for (let i = 0; i < 7; i++) s.recordVoteForStickers(new Date(2026, 11, 1, 13));
    expect(s.earnedStickers.value).toHaveProperty('regular');
  });

  it('survives corrupted storage', async () => {
    values.set('interpoll_stickers_v1', '{not json');
    values.set('interpoll_sticker_stats_v1', '"oops"');
    const s = await import('../src/services/stickerService');
    expect(s.earnedStickers.value).toEqual({});
    expect(() => s.recordVoteForStickers(new Date(2026, 5, 1, 12))).not.toThrow();
    expect(s.earnedStickers.value).toHaveProperty('first-vote');
  });

  it('only offers the early sticker during the first year', async () => {
    const s = await import('../src/services/stickerService');
    s.checkEarlyAdopter(s.EARLY_UNTIL + 1);
    expect(s.earnedStickers.value).not.toHaveProperty('early');
    s.checkEarlyAdopter(s.EARLY_UNTIL - 1);
    expect(s.earnedStickers.value).toHaveProperty('early');
  });
});
