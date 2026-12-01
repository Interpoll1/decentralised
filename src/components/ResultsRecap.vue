<template>
  <section v-if="rows.length" class="rr surface-card" :aria-label="$ui('Results are in')">
    <header class="rr-head">
      <span class="rr-eyebrow">{{ $ui("Results are in") }}</span>
      <button class="rr-dismiss" @click="dismissAll">{{ $ui("Dismiss") }}</button>
    </header>
    <ul class="rr-list">
      <li v-for="row in rows" :key="row.id">
        <button class="rr-row" @click="open(row)">
          <span class="rr-question">{{ row.question || $ui("Untitled Poll") }}</span>
          <span class="rr-line" :class="row.outcome.kind">{{ lineFor(row.outcome) }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { usePollStore } from '../stores/pollStore';
import { PollService } from '../services/pollService';
import { pollSharePath } from '../utils/shareUrls';
import { dueRecaps, markRecapSeen, recapOutcome, type RecapOutcome, type WatchedPoll } from '../utils/resultsRecap';
import { delightEvent, prefersReducedMotion } from '../composables/useDelight';
import { awardSticker } from '../services/stickerService';
import { isForgedPoll } from '../utils/authorship';
import { formatUi, ui } from '../i18n';

interface Row extends WatchedPoll { outcome: RecapOutcome | { kind: 'loading' } }

const router = useRouter();
const pollStore = usePollStore();
const rows = ref<Row[]>([]);
let cheered = false;

function lineFor(o: Row['outcome']): string {
  switch (o.kind) {
    case 'loading': return ui('Checking how it turned out…');
    case 'result': return formatUi('Your poll ended: {p0} won with {p1}%.', { p0: o.winner, p1: o.pct });
    case 'won': return formatUi('Called it. {p0} won with {p1}%.', { p0: o.winner, p1: o.pct });
    case 'lost': return formatUi('{p0} won with {p1}%. You were outvoted, but you showed up.', { p0: o.winner, p1: o.pct });
    case 'tie': return o.youTied
      ? formatUi('A tie, and your pick is in it: {p0}.', { p0: o.winners.join(' · ') })
      : formatUi('A tie: {p0}.', { p0: o.winners.join(' · ') });
    default: return ui('It has ended. See how it turned out.');
  }
}

async function loadOutcome(entry: WatchedPoll): Promise<{ question?: string; outcome: RecapOutcome }> {
  const cached = pollStore.pollsMap.get(entry.id);
  const poll = cached ?? await Promise.race([
    PollService.loadPollWithApiFallback(entry.id, entry.communityId).catch(() => null),
    new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
  ]);
  // A forged copy says nothing trustworthy: keep the question you voted on.
  if (!poll || isForgedPoll(poll)) return { outcome: { kind: 'unknown' } };
  return { question: poll.question, outcome: recapOutcome(poll.options, entry.picked) };
}

// Rows show straight away from the watchlist; each outcome fills in when its poll loads.
async function refresh() {
  const due = dueRecaps().filter(e => !rows.value.some(r => r.id === e.id));
  if (!due.length) return;
  rows.value = [...rows.value, ...due.map(e => ({ ...e, outcome: { kind: 'loading' as const } }))].slice(0, 3);
  await Promise.all(due.map(async entry => {
    const { question, outcome } = await loadOutcome(entry);
    rows.value = rows.value.map(r => (r.id === entry.id ? { ...r, question: question || r.question, outcome } : r));
    if (outcome.kind === 'won') awardSticker('called-it');
    else if (outcome.kind === 'lost') awardSticker('good-sport');
    if (outcome.kind === 'won' && !cheered && !prefersReducedMotion()) {
      cheered = true;
      delightEvent.value = { kind: 'hop', line: ui('You called it!'), at: Date.now() };
    }
  }));
}

function dismissAll() {
  markRecapSeen(rows.value.map(r => r.id));
  rows.value = [];
}

function open(row: Row) {
  markRecapSeen([row.id]);
  rows.value = rows.value.filter(r => r.id !== row.id);
  void router.push(pollSharePath(row));
}

// Polls end while the app sits open in a tab; look again when it comes back.
const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
onMounted(() => {
  void refresh();
  document.addEventListener('visibilitychange', onVisible);
});
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));
</script>

<style scoped>
.rr { margin: 0 0 14px; padding: 14px 16px; border-radius: 14px; border: 1px solid var(--app-border); }
.rr-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.rr-eyebrow { font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--app-accent); }
.rr-dismiss {
  min-height: 44px; padding: 0 6px; background: none; border: 0; cursor: pointer;
  font-size: 13px; font-weight: 600; color: var(--app-text-muted);
}
.rr-dismiss:hover { color: var(--app-text); }
.rr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.rr-list li + li { border-top: 1px solid var(--app-border); }
.rr-row {
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%;
  min-height: 44px; padding: 10px 0; background: none; border: 0; cursor: pointer; text-align: left; color: inherit;
}
.rr-row:focus-visible { outline: 2px solid var(--app-accent); outline-offset: 2px; border-radius: 8px; }
.rr-question {
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 15px; font-weight: 700; color: var(--app-text);
}
.rr-line { font-size: 13px; line-height: 1.45; color: var(--app-text-muted); }
.rr-line.won { color: var(--app-accent); font-weight: 600; }
.rr-line.loading { opacity: 0.7; }
</style>
