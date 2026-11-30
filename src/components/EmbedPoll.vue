<template>
  <div ref="root" class="embed-poll">
    <header class="ep-head">
      <span class="ep-brand">Echo</span>
      <span class="ep-tag">{{ $ui("verifiable polls") }}</span>
    </header>

    <h1 class="ep-question">{{ poll.question }}</h1>
    <p v-if="poll.description" class="ep-desc">{{ poll.description }}</p>

    <p v-if="ended" class="ep-note">{{ $ui("This poll has ended.") }}</p>

    <!-- "Show results before voting" means results beside the form, not instead of it. -->
    <VoteForm
      v-if="!voted && !ended"
      :poll="poll"
      :invite-code="''"
      :requires-invite-code="false"
      quiet
      @vote-submitted="onVoted"
    />

    <template v-if="showResults">
    <p v-if="take" class="ep-take">{{ formatUi(take.key, { p0: take.pct }) }}</p>
    <ol class="ep-results" :aria-label="$ui('Results')">
      <li v-for="row in rows" :key="row.id" class="ep-row" :class="{ lead: row.lead, mine: row.mine }">
        <div class="ep-bar" :style="{ width: row.pct + '%' }" aria-hidden="true"></div>
        <span class="ep-label">{{ row.text }}<span v-if="row.mine" class="ep-you"> · {{ $ui("your vote") }}</span></span>
        <span class="ep-pct">{{ row.pct }}%</span>
      </li>
    </ol>
    <p class="ep-total">{{ $count(total, 'vote') }}</p>
    </template>

    <footer class="ep-foot">
      <a :href="discussUrl" target="_blank" rel="noopener">{{ $ui("Discuss on Echo") }} ↗</a>
      <a :href="createUrl" target="_blank" rel="noopener">{{ $ui("Make your own poll") }}</a>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import VoteForm from './VoteForm.vue';
import { VoteTrackerService } from '../services/voteTrackerService';
import { StorageService } from '../services/storageService';
import { isPollExpired } from '../utils/pollExpiry';
import { resultsVisible } from '../utils/resultsVisibility';
import { pollSharePath } from '../utils/shareUrls';
import { postEmbedHeight } from '../utils/embed';
import { voteTake } from '../utils/voteTake';
import { formatUi } from '../i18n';
import { shareOrigin } from '../composables/useShare';
import type { Poll } from '../types/poll';

const props = defineProps<{ poll: Poll }>();

const root = ref<HTMLElement | null>(null);
const voted = ref(false);
const myChoices = ref<string[]>([]);
const bumped = ref<Record<string, number>>({});
const ended = computed(() => isPollExpired(props.poll));
const showResults = computed(() => resultsVisible(props.poll, voted.value));

// Counts as loaded before this viewer voted. After voting, an option shows at
// least baseline + 1, but never baseline + 1 on top of a store that already
// counted the same vote (VoteForm updates the shared poll too).
const baseline = ref<Record<string, number>>({});
const countOf = (o: { id: string; votes?: number }) =>
  Math.max(o.votes || 0, (baseline.value[o.id] ?? o.votes ?? 0) + (bumped.value[o.id] || 0));
const total = computed(() => props.poll.options.reduce((sum, o) => sum + countOf(o), 0));
const rows = computed(() => {
  const counts = props.poll.options.map(countOf);
  const top = Math.max(0, ...counts);
  return props.poll.options.map((o, i) => ({
    id: o.id, text: o.text,
    pct: total.value ? Math.round((counts[i] / total.value) * 100) : 0,
    lead: top > 0 && counts[i] === top,
    mine: myChoices.value.includes(o.id),
  }));
});

const take = computed(() => {
  if (!voted.value || !myChoices.value.length) return null;
  const mine = props.poll.options.filter(o => myChoices.value.includes(o.id)).map(countOf);
  if (!mine.length) return null;
  return voteTake(Math.max(...mine), total.value, Math.max(0, ...props.poll.options.map(countOf)));
});

const origin = shareOrigin();
const discussUrl = computed(() => `${origin}${pollSharePath(props.poll)}`);
const createUrl = `${origin}/create-poll`;

async function readMyVote(): Promise<string[]> {
  try {
    const votes = await StorageService.getVotesByPoll(props.poll.id);
    const last = votes.at(-1) as { optionIds?: string[] } | undefined;
    return Array.isArray(last?.optionIds) ? last!.optionIds : [];
  } catch { return []; }
}

/** VoteForm records the option text, the poll page records the id; accept both. */
function toOptionIds(choices: string[]): string[] {
  return props.poll.options.filter(o => choices.includes(o.id) || choices.includes(o.text)).map(o => o.id);
}

function snapshotBaseline() {
  baseline.value = Object.fromEntries(props.poll.options.map(o => [o.id, o.votes || 0]));
}

async function onVoted(_code: string, optionIds?: string[]) {
  // The network tally catches up later; show this vote right away.
  myChoices.value = toOptionIds(Array.isArray(optionIds) && optionIds.length ? optionIds : await readMyVote());
  bumped.value = Object.fromEntries(myChoices.value.map(id => [id, 1]));
  voted.value = true;
}

let observer: ResizeObserver | null = null;
onMounted(async () => {
  snapshotBaseline();
  if (await VoteTrackerService.hasVoted(props.poll.id).catch(() => false)) {
    voted.value = true;
    myChoices.value = toOptionIds(await readMyVote());
  }
  if (root.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(entries => postEmbedHeight(props.poll.id, entries[0].contentRect.height + 32));
    observer.observe(root.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.embed-poll { max-width: 560px; margin: 0 auto; padding: 16px; color: var(--app-text); }
.ep-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px; }
.ep-brand { font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; font-size: 13px; color: var(--app-accent); }
.ep-tag { font-size: 12px; color: var(--app-text-muted); }
.ep-question { margin: 0 0 6px; font-size: 20px; line-height: 1.25; font-weight: 800; }
.ep-desc { margin: 0 0 10px; font-size: 14px; color: var(--app-text-muted); }
.ep-note { margin: 0 0 10px; font-size: 13px; font-weight: 600; color: var(--app-text-muted); }
/* VoteForm brings its own card header with the question; the embed already shows it. */
.embed-poll :deep(ion-card) { margin: 6px 0 0; box-shadow: none; border: 1px solid var(--app-border); }
.embed-poll :deep(ion-card-header) { display: none; }
.ep-take { margin: 6px 0 0; font-size: 14px; font-weight: 800; color: var(--app-accent); }
.ep-results { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ep-row {
  position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  min-height: 44px; padding: 0 14px; border-radius: 10px; overflow: hidden;
  background: rgba(var(--app-accent-rgb), 0.06); border: 1px solid var(--app-border);
}
.ep-bar { position: absolute; inset: 0 auto 0 0; background: rgba(var(--app-accent-rgb), 0.22); transition: width 600ms cubic-bezier(0.16, 1, 0.3, 1); }
.ep-row.lead .ep-bar { background: rgba(var(--app-accent-rgb), 0.38); }
.ep-row.mine { border-color: var(--app-accent); }
.ep-label, .ep-pct { position: relative; font-size: 14px; font-weight: 600; }
.ep-pct { font-variant-numeric: tabular-nums; }
.ep-you { font-weight: 500; color: var(--app-text-muted); }
.ep-total { margin: 8px 0 0; font-size: 12.5px; color: var(--app-text-muted); }
.ep-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--app-border); font-size: 13px; }
.ep-foot a { color: var(--app-accent); font-weight: 600; text-decoration: none; }
.ep-foot a:hover { text-decoration: underline; }
@media (prefers-reduced-motion: reduce) { .ep-bar { transition: none; } }
</style>
