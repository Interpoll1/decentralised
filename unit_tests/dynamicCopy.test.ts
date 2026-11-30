import { describe, expect, it } from 'vitest';
import uk from '../src/i18n/locales/uk.json';
import { POLL_TEMPLATES, SURPRISE_POLLS, weekdayNames, pickSurprise } from '../src/utils/pollTemplates';
import { VOTE_QUIPS, greetingFor } from '../src/composables/useDelight';
import { FLAVORS, SECRET_FLAVORS } from '../src/services/themeService';
import { STICKERS } from '../src/services/stickerService';
import { VOTE_TAKE_KEYS } from '../src/utils/voteTake';
import { REMINDER_LINES, BACKUP_REMINDER_LINE } from '../src/stores/bitStore';

// tools/check-locales.mjs only sees string literals passed to ui(); these keys are
// chosen at runtime, so this test is what keeps them translated.
const catalog = uk as Record<string, string>;
function expectTranslated(keys: string[]) {
  // Strings with no letters (⭐ ratings) are language-neutral; ui() returns them as-is.
  const missing = keys.filter(k => /\p{L}/u.test(k)).filter(k => typeof catalog[k] !== 'string' || !catalog[k].trim());
  expect(missing).toEqual([]);
}

describe('runtime-selected copy has Ukrainian translations', () => {
  it('poll templates', () => {
    expectTranslated(POLL_TEMPLATES.flatMap(t => [t.label, ...t.options()]));
  });
  it('surprise polls', () => {
    expectTranslated(SURPRISE_POLLS.flatMap(p => [p.question, ...p.options]));
  });
  it("Bit's quips and greetings", () => {
    const dates = [[2026, 11, 31, 9], [2026, 9, 31, 9], [2027, 3, 1, 9], [2026, 5, 3, 8], [2026, 5, 3, 14], [2026, 5, 3, 20], [2026, 5, 3, 2]];
    expectTranslated([...VOTE_QUIPS, ...dates.map(([y, m, d, h]) => greetingFor(new Date(y, m, d, h)))]);
  });
  it('stickers', () => {
    expectTranslated([...STICKERS.flatMap(st => [st.name, st.hint]), 'New sticker: {p0}']);
  });
  it('moderation API key results (translated where SettingsPage shows them)', () => {
    expectTranslated(['API key cannot be empty', 'API key authenticated successfully', 'Invalid API key',
      'Moderation API not found at this URL', 'Server error: {p0}']);
  });
  it('comment vote toasts and download prompt buttons', () => {
    expectTranslated(['Comment upvoted', 'Upvote removed', 'Comment downvoted', 'Downvote removed',
      'Download APK', 'Download for Windows', 'Download for macOS', 'Download for Linux', 'Download for iPhone']);
  });
  it('reactions to where a vote landed', () => {
    expectTranslated(VOTE_TAKE_KEYS);
  });
  it('status, relay-type, wire-filter and resilience labels chosen at runtime', () => {
    expectTranslated(['connected', 'degraded', 'disconnected', 'connecting…', 'Healthy', 'Degraded', 'Offline', 'Checking',
      'Your relay is connected and syncing with the network. All systems operational.',
      'Only part of the network is reachable. Content still syncs, but more slowly.',
      'No relay or peers reachable. You can keep reading what is already stored on this device.',
      'Checking the relay and peer connections…', 'Discovered', 'Trusted', 'Custom',
      'No filtering — legacy behaviour.', 'Log out-of-namespace messages without dropping them. Default.',
      'Drop any message outside the Gun namespace. Most secure.', 'Relay (normal)', 'Gossip recovery',
      'Rendezvous reconvergence', 'WebRTC mesh', 'Using Tor Browser', 'Self-Hosting a Relay',
      'Running a Headless Peer', 'Loading…', 'Unverified identity',
      'unknown', 'online', 'offline', 'Off', 'Log only', 'Enforce', 'Easy', 'Medium', 'Technical']);
  });
  it("Bit's reminders and their buttons", () => {
    expectTranslated([...REMINDER_LINES, BACKUP_REMINDER_LINE, 'Review', 'Set up recovery', 'Back up key', 'Claim username']);
  });
  it('flavor names', () => {
    expectTranslated([...FLAVORS, ...SECRET_FLAVORS].map(f => f.label));
  });
});

describe('templates', () => {
  it('weekday names start on Monday in every language', () => {
    expect(weekdayNames('en')[0]).toBe('Monday');
    expect(weekdayNames('en')).toHaveLength(7);
    expect(weekdayNames('uk')[0]).toBe('Понеділок');
  });
  it('surprise never repeats the previous pick', () => {
    for (let i = 0; i < 20; i++) {
      const prev = SURPRISE_POLLS[i % SURPRISE_POLLS.length].question;
      expect(pickSurprise(prev, Math.random).question).not.toBe(prev);
    }
  });
  it('every template fits the 10-option limit', () => {
    for (const t of POLL_TEMPLATES) expect(t.options().length).toBeLessThanOrEqual(10);
    for (const p of SURPRISE_POLLS) expect(p.options.length).toBeLessThanOrEqual(10);
  });
});
