/**
 * One-tap starting points for the poll composer. Labels are source-English UI
 * keys (translated by the caller); once inserted, the text is the author's content.
 */
export interface PollTemplate { id: string; label: string; options: () => string[] }

export const POLL_TEMPLATES: PollTemplate[] = [
  { id: 'yes-no', label: 'Yes / No', options: () => ['Yes', 'No'] },
  { id: 'yes-no-maybe', label: 'Yes / No / Maybe', options: () => ['Yes', 'No', 'Maybe'] },
  { id: 'rate', label: 'Rate 1–5', options: () => ['⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐'] },
  { id: 'agree', label: 'Agree scale', options: () => ['Strongly agree', 'Agree', 'Neutral', 'Disagree', 'Strongly disagree'] },
  { id: 'days', label: 'Days of the week', options: () => [] }, // filled with localized weekday names by weekdayNames()
];

/** Monday-first weekday names in the given language, via Intl so every locale works. */
export function weekdayNames(language: string): string[] {
  const format = new Intl.DateTimeFormat(language, { weekday: 'long' });
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => {
    const name = format.format(new Date(Date.UTC(2024, 0, 1 + i, 12)));
    return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
  });
}

export const SURPRISE_POLLS: { question: string; options: string[] }[] = [
  { question: 'Pineapple on pizza?', options: ['Yes, obviously', 'Absolutely not', 'Only ironically'] },
  { question: 'Cats or dogs?', options: ['Cats', 'Dogs', 'Both', 'Neither, I have a frog'] },
  { question: 'Best time of day to be awake?', options: ['Sunrise', 'Noon', 'Golden hour', '3am'] },
  { question: 'Tabs or spaces?', options: ['Tabs, always', 'Spaces, always', 'Whatever the linter says'] },
  { question: 'Is a hot dog a sandwich?', options: ['Yes', 'No', "It's a taco"] },
  { question: 'How do you take your coffee?', options: ['Black', 'With milk', 'Sweet', "I'm a tea person"] },
  { question: 'Would you rather fight one horse-sized duck or a hundred duck-sized horses?', options: ['One horse-sized duck', 'A hundred duck-sized horses'] },
  { question: 'Superpower of choice?', options: ['Flight', 'Invisibility', 'Teleportation', 'Never needing sleep'] },
];

export function pickSurprise(previous: string | null, random = Math.random) {
  const pool = SURPRISE_POLLS.filter(p => p.question !== previous);
  return pool[Math.floor(random() * pool.length) % pool.length];
}
