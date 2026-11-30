import { ref } from 'vue';

export type AppTheme = 'light' | 'dark';
/** v2: only written when the user explicitly picks a theme, so everyone starts in dark. */
export const THEME_PREFERENCE_KEY = 'interpoll_theme_preference_v2';
export const appTheme = ref<AppTheme>('dark');

/** Dark unless the user explicitly chose light. Never persists the default. */
export function initializeTheme(): AppTheme {
  let selected: AppTheme = 'dark';
  try { if (localStorage.getItem(THEME_PREFERENCE_KEY) === 'light') selected = 'light'; } catch { /* storage unavailable */ }
  setTheme(selected, false);
  return selected;
}

export function setTheme(theme: AppTheme, persist = true): void {
  appTheme.value = theme;
  if (typeof document !== 'undefined') {
    for (const element of [document.documentElement, document.body]) {
      if (!element) continue;
      element.classList.toggle('dark', theme === 'dark');
      element.dataset.theme = theme;
      element.style.colorScheme = theme;
    }
  }
  if (!persist) return;
  try {
    localStorage.setItem(THEME_PREFERENCE_KEY, theme);
    localStorage.setItem('theme', theme); // compatibility for older readers only
  } catch { /* the in-memory preference still works */ }
}

/* ── Flavors: accent palettes that ride on top of light/dark ── */
export const FLAVOR_KEY = 'interpoll_theme_flavor_v1';
export const SECRET_FLAVORS_KEY = 'interpoll_secret_flavors_v1';
export const FLAVORS = [
  { id: 'mint', label: 'Mint', dark: '#3dff7a', light: '#15803d' },
  { id: 'amber', label: 'Amber CRT', dark: '#ffb000', light: '#b45309' },
  { id: 'sakura', label: 'Sakura', dark: '#ff8fb3', light: '#be185d' },
  { id: 'ocean', label: 'Ocean', dark: '#38bdf8', light: '#0369a1' },
  { id: 'ultraviolet', label: 'Ultraviolet', dark: '#b388ff', light: '#6d28d9' },
  { id: 'mono', label: 'Mono', dark: '#ffffff', light: '#111827' },
] as const;
export const SECRET_FLAVORS = [
  { id: 'pocket', label: 'Pocket', dark: '#9bbc0f', light: '#306230' },
] as const;
export type AppFlavor = typeof FLAVORS[number]['id'] | typeof SECRET_FLAVORS[number]['id'];
export const appFlavor = ref<AppFlavor>('mint');
export const unlockedSecretFlavors = ref<string[]>([]);

function readSecrets(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SECRET_FLAVORS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(id => SECRET_FLAVORS.some(f => f.id === id)) : [];
  } catch { return []; }
}
/** A stored value only becomes a flavor if it is known and, for secrets, unlocked. */
export function isAvailableFlavor(value: unknown): value is AppFlavor {
  if (FLAVORS.some(f => f.id === value)) return true;
  return SECRET_FLAVORS.some(f => f.id === value) && unlockedSecretFlavors.value.includes(value as string);
}
function paintFlavor(flavor: AppFlavor) {
  if (typeof document === 'undefined') return;
  if (flavor === 'mint') delete document.documentElement.dataset.flavor;
  else document.documentElement.dataset.flavor = flavor;
}
export function initializeFlavor(): AppFlavor {
  unlockedSecretFlavors.value = readSecrets();
  let stored: string | null = null;
  try { stored = localStorage.getItem(FLAVOR_KEY); } catch { /* storage unavailable */ }
  const flavor: AppFlavor = isAvailableFlavor(stored) ? stored : 'mint';
  appFlavor.value = flavor;
  paintFlavor(flavor);
  return flavor;
}
export function setFlavor(flavor: AppFlavor): void {
  if (!isAvailableFlavor(flavor)) return;
  appFlavor.value = flavor;
  paintFlavor(flavor);
  try { localStorage.setItem(FLAVOR_KEY, flavor); } catch { /* in-memory still works */ }
}
/** Returns true the first time a secret flavor is unlocked on this device. */
export function unlockSecretFlavor(id: typeof SECRET_FLAVORS[number]['id']): boolean {
  if (unlockedSecretFlavors.value.includes(id)) return false;
  unlockedSecretFlavors.value = [...unlockedSecretFlavors.value, id];
  try { localStorage.setItem(SECRET_FLAVORS_KEY, JSON.stringify(unlockedSecretFlavors.value)); } catch { /* ignore */ }
  return true;
}
