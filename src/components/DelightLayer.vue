<template>
  <div class="delight-layer" aria-hidden="true">
    <!-- December snow: a few flakes, CSS-only, never over chat. -->
    <div v-if="showSnow" class="dl-snow">
      <span v-for="f in flakes" :key="f.id" class="dl-flake"
        :style="{ left: f.left + '%', animationDuration: f.dur + 's', animationDelay: f.delay + 's', fontSize: f.size + 'px', opacity: f.alpha }">❄</span>
    </div>

    <!-- Confetti after a vote, in the current accent colour. -->
    <div v-if="confettiKey" :key="confettiKey" class="dl-confetti">
      <span v-for="p in pieces" :key="p.id" class="dl-piece"
        :style="{ '--dx': p.dx + 'px', '--dy': p.dy + 'px', '--rot': p.rot + 'deg', background: p.color, animationDelay: p.delay + 'ms' }" />
    </div>
  </div>

  <!-- Bit hops across the bottom of the screen with something to say. -->
  <div v-if="hop" :key="hop.at" class="dl-hop" role="status">
    <div class="dl-hop__bit"><BitMascot :size="56" mood="happy" /></div>
    <p class="dl-hop__line">{{ hop.raw ? hop.line : $ui(hop.line) }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import BitMascot from './BitMascot.vue';
import { delightEvent, installDelight, prefersReducedMotion, seasonFor, seasonalEnabled } from '../composables/useDelight';
import { setFlavor, unlockSecretFlavor } from '../services/themeService';
import { awardSticker, checkEarlyAdopter, lastEarned } from '../services/stickerService';
import { ui, formatUi } from '../i18n';

const route = useRoute();
const reduced = prefersReducedMotion();

const showSnow = computed(() => !reduced && seasonalEnabled.value
  && ['snow', 'new-year'].includes(seasonFor(new Date()) ?? '')
  && !/^\/(chat|messages|call)/.test(route.path));
const flakes = Array.from({ length: 16 }, (_, id) => ({
  id, left: (id * 61) % 100, dur: 9 + ((id * 7) % 9), delay: -((id * 13) % 17),
  size: 9 + ((id * 5) % 9), alpha: 0.35 + ((id * 3) % 5) / 10,
}));

const confettiKey = ref(0);
const pieces = ref<{ id: number; dx: number; dy: number; rot: number; color: string; delay: number }[]>([]);
function fireConfetti() {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--app-accent').trim() || '#3dff7a';
  const palette = [accent, '#ffd84a', '#ff8fb3', '#ffffff'];
  pieces.value = Array.from({ length: 28 }, (_, id) => {
    const angle = (id / 28) * Math.PI * 2 + Math.random() * 0.3;
    const dist = 90 + Math.random() * 140;
    return { id, dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist - 60, rot: Math.random() * 720 - 360,
      color: palette[id % palette.length], delay: Math.random() * 80 };
  });
  confettiKey.value = Date.now();
  setTimeout(() => { if (Date.now() - confettiKey.value >= 1100) confettiKey.value = 0; }, 1200);
}

// Bit says one thing at a time; anything else waits its turn.
const hop = ref<{ line: string; at: number; raw?: boolean } | null>(null);
const hopQueue: { line: string; raw?: boolean }[] = [];
let hopTimer: ReturnType<typeof setTimeout> | null = null;
function showHop(line: string, raw = false) {
  if (hop.value) { if (hopQueue.length < 4) hopQueue.push({ line, raw }); return; }
  hop.value = { line, at: Date.now(), raw };
  hopTimer = setTimeout(() => {
    hop.value = null;
    const next = hopQueue.shift();
    if (next) setTimeout(() => showHop(next.line, next.raw), 250);
  }, reduced ? 3200 : 4200);
}
watch(lastEarned, earned => {
  if (earned) showHop(`${earned.sticker.emoji} ${formatUi('New sticker: {p0}', { p0: ui(earned.sticker.name) })}`, true);
});

function echoWordmark(el: HTMLElement) {
  if (reduced || el.classList.contains('dl-echoing')) return;
  el.classList.add('dl-echoing');
  setTimeout(() => el.classList.remove('dl-echoing'), 1800);
  showHop('Echo… echo… echo…');
}

watch(delightEvent, event => {
  if (!event) return;
  if (event.kind === 'confetti') fireConfetti();
  else if (event.kind === 'hop') showHop(event.line);
  else if (event.kind === 'echo') echoWordmark(event.target);
});

let cleanup: (() => void) | null = null;
watch(showSnow, on => { if (on) awardSticker('snow-day'); }, { immediate: true });
onMounted(() => {
  checkEarlyAdopter();
  cleanup = installDelight({
    onKonami: () => {
      const firstTime = unlockSecretFlavor('pocket');
      awardSticker('cheat-code');
      setFlavor('pocket');
      showHop(firstTime ? 'Secret flavor unlocked: Pocket. It lives in Settings → Appearance now.' : 'Pocket mode, engaged. ↑↑↓↓←→←→BA');
    },
  });
});
onBeforeUnmount(() => { cleanup?.(); if (hopTimer) clearTimeout(hopTimer); });
</script>

<style scoped>
.delight-layer { position: fixed; inset: 0; pointer-events: none; z-index: 9; overflow: hidden; }

.dl-snow { position: absolute; inset: 0; }
.dl-flake {
  position: absolute; top: -24px; color: #fff; text-shadow: 0 0 4px rgba(255, 255, 255, 0.4);
  animation-name: dl-fall; animation-timing-function: linear; animation-iteration-count: infinite;
  will-change: transform;
}
:global(html:not(.dark) .dl-flake) { color: #94a3b8; text-shadow: none; }
@keyframes dl-fall {
  0% { transform: translate3d(0, 0, 0) rotate(0deg); }
  50% { transform: translate3d(18px, 55vh, 0) rotate(160deg); }
  100% { transform: translate3d(-6px, 110vh, 0) rotate(320deg); }
}

.dl-confetti { position: absolute; left: 50%; top: 45%; }
.dl-piece {
  position: absolute; width: 8px; height: 12px; border-radius: 2px; opacity: 0;
  animation: dl-pop 1050ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
@keyframes dl-pop {
  0% { opacity: 1; transform: translate(0, 0) rotate(0); }
  70% { opacity: 1; }
  100% { opacity: 0; transform: translate(var(--dx), calc(var(--dy) + 140px)) rotate(var(--rot)); }
}

.dl-hop {
  position: fixed; left: 0; right: 0; bottom: calc(150px + env(safe-area-inset-bottom, 0px)); z-index: 10001;
  display: flex; align-items: flex-end; gap: 10px; padding: 0 16px; pointer-events: none;
  animation: dl-hop-in 4.2s ease-in-out forwards;
}
.dl-hop__bit { animation: dl-bounce 0.5s ease-in-out 4 alternate; }
.dl-hop__line {
  margin: 0 0 18px; max-width: 280px; padding: 8px 12px; border-radius: 12px;
  background: var(--app-bg-elevated); color: var(--app-text); border: 1px solid var(--app-accent);
  font-size: 13.5px; font-weight: 600; line-height: 1.35;
}
@keyframes dl-hop-in {
  0% { transform: translateX(-110%); opacity: 0; }
  12% { transform: translateX(0); opacity: 1; }
  85% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(0); opacity: 0; }
}
@keyframes dl-bounce { from { transform: translateY(0); } to { transform: translateY(-14px); } }
@media (min-width: 768px) { .dl-hop { bottom: 24px; left: 24px; } }
@media (prefers-reduced-motion: reduce) {
  .dl-hop, .dl-hop__bit { animation: none; }
}

/* Wordmark echo: three fading copies ripple out behind the text. */
:global(.dl-echoing) { animation: dl-echo 1.8s ease-out; }
@keyframes dl-echo {
  0% { text-shadow: 0 0 0 rgba(var(--app-accent-rgb), 0.9); }
  25% { text-shadow: 8px 0 0 rgba(var(--app-accent-rgb), 0.6), 16px 0 0 rgba(var(--app-accent-rgb), 0.35), 24px 0 0 rgba(var(--app-accent-rgb), 0.15); }
  100% { text-shadow: 40px 0 0 rgba(var(--app-accent-rgb), 0), 60px 0 0 rgba(var(--app-accent-rgb), 0), 80px 0 0 rgba(var(--app-accent-rgb), 0); }
}
</style>
