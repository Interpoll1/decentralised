<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button default-href="/home"></ion-back-button>
        </ion-buttons>
        <ion-title>{{ $ui("Results") }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <!-- Loading -->
      <div v-if="isLoading" class="loading-container">
        <ion-spinner></ion-spinner>
        <p>{{ $ui("Loading results...") }}</p>
      </div>

      <div v-else-if="poll && forged" class="empty-state" role="note">
        <p>{{ $ui("This poll was changed by someone other than its author, so Echo hid it.") }}</p>
        <ion-button @click="$router.push('/home')">{{ $ui("Go Home") }}</ion-button>
      </div>

      <ion-card v-else-if="poll">
        <ion-card-header>
          <ion-card-title>{{ poll.question }}</ion-card-title>
          <ion-card-subtitle> {{ $ui("Total Votes:") }} {{ totalVotes }}
            <span v-if="verifiedTotal > 0 && !policyActive" class="verified-note" :class="{ inflated: resultsInflated }">
              · {{ verifiedTotal }} {{ $ui("verified") }}{{ resultsInflated ? $ui(" (reported total exceeds verified)") : '' }}
            </span>
            <span v-if="policyActive" class="verified-note">
              · {{ verifiedTrackTotal }} {{ $ui("verified /") }} {{ openTrackTotal }} {{ $ui("open") }} </span>
          </ion-card-subtitle>
        </ion-card-header>

        <ion-card-content>
          <p v-if="justVotedReceipt" class="just-voted">{{ $ui("Your vote was recorded.") }}</p>
          <p v-if="!canSee" class="results-blind">{{ $ui("Results show after you vote") }}</p>
          <div v-else class="poll-results">
            <div v-for="option in sortedOptions" :key="option.id" class="result-item">
              <div class="result-header">
                <span class="option-text">{{ option.text }}</span>
                <span class="option-percent">{{ getPercentage(option) }}%</span>
              </div>
              <div class="result-bar">
                <div
                  class="result-fill"
                  :style="{ width: `${getPercentage(option)}%` }"
                ></div>
              </div>
              <div class="result-votes">
                {{ $count(option.votes, 'vote') }}
              </div>
            </div>
          </div>

          <!-- After voting, the next step is talking about it, not voting again. -->
          <ion-button
            v-if="hasVoted"
            expand="block"
            class="mt-3"
            @click="router.push(pollPagePath)"
          > {{ $ui("Discuss and share") }} </ion-button>
          <ion-button
            v-else
            expand="block"
            class="mt-3"
            @click="router.push({ path: `/vote/${route.params.pollId}`, query: poll?.communityId ? { communityId: poll.communityId } : undefined })"
          > {{ $ui("Vote in This Poll") }} </ion-button>
          <details v-if="justVotedReceipt" class="vote-receipt-details">
            <summary>{{ $ui("Your vote receipt (for verifying later)") }}</summary>
            <p class="receipt-hint">{{ $ui("Save this receipt to check later that your vote was counted.") }}</p>
            <ion-button size="small" fill="outline" @click="router.push(justVotedReceipt)">{{ $ui("View receipt") }}</ion-button>
          </details>
        </ion-card-content>
      </ion-card>

      <!-- Not Found -->
      <div v-else class="empty-state">
        <p>{{ $ui("Poll not found") }}</p>
        <ion-button @click="$router.push('/home')">{{ $ui("Go Home") }}</ion-button>
      </div>
    </ion-content>
  </ion-page>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
const justVotedReceipt = (() => {
  const p = typeof window !== 'undefined' ? (window.history.state as { receiptPath?: unknown } | null)?.receiptPath : null;
  return typeof p === 'string' && p.startsWith('/receipt') ? p : null;
})();
import { useRoute, useRouter } from 'vue-router';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonCard,
  IonCardHeader,
  IonCardTitle,
  IonCardSubtitle,
  IonCardContent,
  IonButton,
  IonSpinner
} from '@ionic/vue';
import { usePollStore } from '../stores/pollStore';
import type { PollOption } from '../types/poll';
import { useVerifiedPollResults } from '../composables/useVerifiedPollResults';
import { StorageService } from '../services/storageService';
import { floorMyVote } from '../utils/myVoteFloor';
import { VoteTrackerService } from '../services/voteTrackerService';
import { resultsVisible } from '../utils/resultsVisibility';
import { isForgedPoll } from '../utils/authorship';
const route = useRoute();
const router = useRouter();
const pollStore = usePollStore();

const isLoading = ref(true);
// Options this device just voted for (only after arriving from a vote).
const myChoices = ref<string[]>([]);
const hasVoted = ref(!!justVotedReceipt);
// Same rule as the poll page and feed cards for "hide results until people vote".
const canSee = computed(() => !!poll.value && resultsVisible(poll.value, hasVoted.value));
const forged = computed(() => isForgedPoll(pollStore.currentPoll));
// The in-app poll page (comments, sharing); /poll/:id resolves when there's no community.
const pollPagePath = computed(() => {
  const id = encodeURIComponent(route.params.pollId as string);
  const c = poll.value?.communityId;
  return c ? `/community/${encodeURIComponent(c)}/poll/${id}` : `/poll/${id}`;
});
const poll = computed(() => {
  const p = pollStore.currentPoll;
  return p && myChoices.value.length ? floorMyVote(p, myChoices.value) : p;
});

// Verified results (CRITICAL-2): total and bars come from the signed-event tally,
// collapsing to the verified floor if the Gun total reads as inflated.
const results = useVerifiedPollResults(poll);
const totalVotes = results.displayTotal;
const sortedOptions = results.sortedOptions;
const verifiedTotal = results.verifiedTotal;
const resultsInflated = computed(() => results.trust.value === 'inflated');

const getPercentage = (option: PollOption) => Math.round(results.percent(option));

// Sybil-resistance dual tracks.
const policyActive = results.policyActive;
const verifiedTrackTotal = computed(() => results.verified.total.value);
const openTrackTotal = computed(() => results.open.total.value);

onMounted(async () => {
  const pollId = route.params.pollId as string;
  const communityId = typeof route.query.communityId === 'string' ? route.query.communityId : undefined;
  await pollStore.selectPoll(pollId, communityId);
  if (!hasVoted.value) hasVoted.value = await VoteTrackerService.hasVoted(pollId).catch(() => false);
  if (justVotedReceipt) {
    try {
      const last = (await StorageService.getVotesByPoll(pollId)).at(-1) as { optionIds?: string[] } | undefined;
      if (Array.isArray(last?.optionIds)) myChoices.value = last!.optionIds;
    } catch { /* the network tally still shows the vote once it lands */ }
  }
  isLoading.value = false;
});
</script>

<style scoped>
.results-blind { margin: 4px 0 8px; font-size: 14px; color: var(--app-text-muted); }
.loading-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 24px;
}

.loading-container p {
  margin-top: 16px;
  color: var(--ion-color-medium);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 24px;
  text-align: center;
}

.poll-results {
  padding: 8px 0;
}

.result-item {
  margin-bottom: 20px;
}

.result-header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
}

.option-text {
  font-weight: 500;
  font-size: 15px;
}

.option-percent {
  font-weight: 600;
  font-size: 15px;
  color: var(--ion-color-primary);
}

.result-bar {
  height: 32px;
  background: rgba(var(--ion-card-background-rgb), 0.20);
  backdrop-filter: blur(14px) saturate(1.4);
  -webkit-backdrop-filter: blur(14px) saturate(1.4);
  border: 1px solid var(--glass-border);
  border-top-color: var(--glass-border-top);
  border-radius: 14px;
  overflow: hidden;
  margin-bottom: 4px;
  box-shadow: var(--glass-highlight);
}

.result-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--ion-color-primary), var(--ion-color-primary-shade));
  transition: width 0.5s;
}

.result-votes {
  font-size: 13px;
  color: var(--ion-color-medium);
}

.mt-3 {
  margin-top: 12px;
}

.verified-note {
  color: var(--ion-color-success);
  font-size: 12px;
}
.verified-note.inflated {
  color: var(--ion-color-warning);
}

.just-voted { margin: 0 0 12px; font-weight: 600; color: var(--ion-color-success); }
.vote-receipt-details { margin-top: 16px; border: 1px solid rgba(127,127,127,.25); border-radius: 12px; padding: 10px 14px; }
.vote-receipt-details summary { cursor: pointer; font-weight: 600; }
.receipt-hint { font-size: 13px; opacity: .75; }
</style>
