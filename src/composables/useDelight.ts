/**
 * useDelight — the small, human bits: greetings, seasonal touches, Bit's quips
 * and a handful of easter eggs. Everything here is optional decoration:
 * it never blocks input, honours prefers-reduced-motion, and fails silent.
 */
import { ref } from 'vue';
import { awardSticker, recordVoteForStickers } from '../services/stickerService';

export const SEASONAL_KEY = 'interpoll_seasonal_fx_v1';

export type DelightEvent =
  | { kind: 'hop'; line: string; at: number }
  | { kind: 'confetti'; at: number }
  | { kind: 'echo'; target: HTMLElement; at: number }
  | { kind: 'unlock'; flavor: string; at: number };

export const delightEvent = ref<DelightEvent | null>(null);
export const seasonalEnabled = ref(readSeasonal());

function readSeasonal(): boolean {
  try { return localStorage.getItem(SEASONAL_KEY) !== 'off'; } catch { return true; }
}
export function setSeasonalEnabled(on: boolean): void {
  seasonalEnabled.value = on;
  try { localStorage.setItem(SEASONAL_KEY, on ? 'on' : 'off'); } catch { /* in-memory */ }
}

export function prefersReducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/* ── Seasons ─────────────────────────────────────────────────────────────── */
export type Season = 'snow' | 'new-year' | 'halloween' | 'april-fools' | null;

/** Which seasonal touch applies on a given local date. Pure, so it is testable. */
export function seasonFor(date: Date): Season {
  const m = date.getMonth() + 1, d = date.getDate();
  if ((m === 12 && d === 31) || (m === 1 && d === 1)) return 'new-year';
  if (m === 12 || (m === 1 && d <= 6)) return 'snow';
  if (m === 10 && d === 31) return 'halloween';
  if (m === 4 && d === 1) return 'april-fools';
  return null;
}

/* ── Greetings ───────────────────────────────────────────────────────────── */
// Source-English keys; callers pass them through ui() so they translate.
export function greetingFor(date: Date): string {
  const season = seasonFor(date);
  if (season === 'new-year') return 'Happy New Year! Fresh chain, fresh start.';
  if (season === 'halloween') return 'Happy Halloween. Every vote here is signed, not haunted.';
  if (season === 'april-fools') return 'Today every poll is rigged. (Kidding. Check the chain.)';
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Good morning. What does the network think today?';
  if (h >= 12 && h < 18) return 'Good afternoon. Got a question for the crowd?';
  if (h >= 18 && h < 23) return 'Good evening. The polls are warm.';
  return 'Up late? Bit is too.';
}

/* ── Quips Bit says after you vote ───────────────────────────────────────── */
export const VOTE_QUIPS = [
  'Counted. Signed. Sealed.',
  'Your vote is on the chain. Nobody can quietly edit it.',
  'Ribbit! That one is yours forever.',
  'Democracy, but make it peer-to-peer.',
  'Hashed and linked. Bit approves.',
  'Vote recorded. No server was harmed.',
] as const;
export function pickQuip(random = Math.random): string {
  return VOTE_QUIPS[Math.floor(random() * VOTE_QUIPS.length) % VOTE_QUIPS.length];
}

/** Celebrate a vote: confetti burst plus one of Bit's quips. */
export function celebrateVote(): string {
  const at = Date.now();
  recordVoteForStickers(new Date(at));
  if (!prefersReducedMotion()) delightEvent.value = { kind: 'confetti', at };
  return pickQuip();
}

/* ── Easter egg detectors ───────────────────────────────────────────────── */
export const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const WORDMARKS = '.atn-name, .logo-title, .asn-brand-name, .side-nav-brand-name';

/** Feeds keys through a fixed-size buffer; returns true when `sequence` was just completed. */
export function makeSequenceMatcher(sequence: readonly string[]) {
  let buffer: string[] = [];
  return (key: string): boolean => {
    buffer = [...buffer, key.length === 1 ? key.toLowerCase() : key].slice(-sequence.length);
    return buffer.length === sequence.length && buffer.every((k, i) => k === sequence[i]);
  };
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], ion-input, ion-textarea, ion-searchbar');
}

export interface DelightHandlers {
  onKonami: () => void;
}

/** Installs global listeners. Returns a cleanup function. */
export function installDelight(handlers: DelightHandlers): () => void {
  if (typeof window === 'undefined') return () => {};
  const konami = makeSequenceMatcher(KONAMI);
  const ribbit = makeSequenceMatcher('ribbit'.split(''));
  let taps: number[] = [];

  const onKey = (event: KeyboardEvent) => {
    if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (konami(event.key)) handlers.onKonami();
    if (ribbit(event.key)) {
      delightEvent.value = { kind: 'hop', line: 'Ribbit! You found me.', at: Date.now() };
      awardSticker('frog-whisperer');
    }
  };
  const onClick = (event: MouseEvent) => {
    const el = (event.target as HTMLElement | null)?.closest?.(WORDMARKS) as HTMLElement | null;
    if (!el) return;
    const now = Date.now();
    taps = [...taps.filter(t => now - t < 1600), now];
    if (taps.length >= 5) {
      taps = [];
      delightEvent.value = { kind: 'echo', target: el, at: now };
      awardSticker('echo-chamber');
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('click', onClick, true);
  greetDevelopers();
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('click', onClick, true);
  };
}

let greeted = false;
function greetDevelopers() {
  if (greeted) return;
  greeted = true;
  try {
    console.log(
      '%c🐸 Hey, you opened the console.%c\nEcho is open source and run by people, not a company.\n'
        + 'Poke around, break things, then help fix them: https://github.com/Interpoll1/decentralised\n'
        + 'Psst: try the Konami code. Or just type "ribbit".',
      'color:#3dff7a;font:700 14px system-ui', 'color:inherit;font:12px system-ui',
    );
  } catch { /* console unavailable */ }
}
