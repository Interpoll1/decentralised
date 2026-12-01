
<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button :default-href="poll?.communityId ? `/community/${poll.communityId}` : '/home'"></ion-back-button>
        </ion-buttons>
        <ion-title>{{ $ui("Poll") }}</ion-title>
        <ion-buttons slot="end" v-if="poll && isAuthor && poll.isPrivate">
          <ion-button @click="loadInviteCodes" :aria-label="$ui('Invite Codes')">
            <ion-icon slot="icon-only" :icon="shareOutline" aria-hidden="true"></ion-icon>
          </ion-button>
        </ion-buttons>
        <ion-buttons slot="end" v-else-if="poll && !poll.isPrivate">
          <ion-button :aria-label="$ui('Share poll')" class="poll-share-btn" @click="sharePollLink">
            <ion-icon :icon="shareOutline"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <DesktopPageShell>
      <!-- Loading -->
      <div v-if="isLoading" class="loading-container">
        <ion-spinner></ion-spinner>
        <p>{{ $ui("Loading poll...") }}</p>
      </div>

      <!-- Poll Not Found -->
      <div v-else-if="!poll" class="empty-state">
        <ion-icon :icon="alertCircleOutline" size="large"></ion-icon>
        <p>{{ $ui("Poll not found") }}</p>
        <ion-button @click="$router.push('/home')">{{ $ui("Go Home") }}</ion-button>
      </div>

      <!-- Rewritten by someone other than the author (see utils/authorship). -->
      <div v-else-if="forged" class="empty-state" role="note">
        <ion-icon :icon="alertCircleOutline" size="large"></ion-icon>
        <p>{{ $ui("This poll was changed by someone other than its author, so Echo hid it.") }}</p>
        <ion-button @click="$router.push('/home')">{{ $ui("Go Home") }}</ion-button>
      </div>

      <!-- Poll Content -->
      <div v-else>
        <!-- Poll Header -->
        <div class="section">
          <div class="poll-meta">
            <ion-chip>
              <ion-icon :icon="statsChartOutline"></ion-icon>
              <ion-label>{{ $ui("Poll") }}</ion-label>
            </ion-chip>
            <ion-chip v-if="poll.isPrivate" color="warning">
              <ion-icon :icon="lockClosedOutline"></ion-icon>
              <ion-label>{{ $ui("Private") }}</ion-label>
            </ion-chip>
            <ion-chip v-if="pollEnded" color="danger">
              <ion-label>{{ $ui("Ended") }}</ion-label>
            </ion-chip>
            <ion-chip v-else color="success">
              <ion-icon :icon="timeOutline"></ion-icon>
              <ion-label>{{ getTimeRemaining() }}</ion-label>
            </ion-chip>
          </div>
          <h1 class="poll-title">{{ poll.question }}</h1>
          <p class="poll-author"> {{ $ui("Posted by u/") }}{{ pollAuthorDisplayName }}
            <span v-if="poll.authorShowRealName" class="identity-badge" :class="pollAuthorIdentityClass">
              {{ $ui(pollAuthorIdentityLabel) }}
            </span>
            • {{ formatTime(poll.createdAt) }}
          </p>
          <p v-if="poll.description" class="poll-description">{{ poll.description }}</p>
          <div class="separator"></div>
        </div>

        <!-- Poll Stats -->
        <div class="section">
          <div class="stats-grid">
            <div class="stat-item">
              <ion-icon :icon="peopleOutline" color="primary"></ion-icon>
              <div>
                <strong>{{ actualTotalVotes }}</strong>
                <span>{{ $ui("Total Votes") }}</span>
                <span
                  v-if="verifiedTotal > 0"
                  class="verified-note"
                  :class="{ inflated: resultsInflated }"
                  :title="resultsInflated
                    ? 'Reported total exceeds cryptographically verified votes — showing the verified floor'
                    : verifiedTotal + ' vote(s) cryptographically verified from signed events'"
                >
                  <ion-icon :icon="resultsInflated ? warningOutline : shieldCheckmarkOutline"></ion-icon>
                  {{ verifiedTotal }} {{ $ui("verified") }} </span>
              </div>
            </div>
            <div class="stat-item">
              <ion-icon :icon="timeOutline" color="secondary"></ion-icon>
              <div>
                <strong>{{ pollEnded ? $ui("Ended") : getTimeRemaining() }}</strong>
                <span>{{ $ui("Time Left") }}</span>
              </div>
            </div>
            <div v-if="poll.viewCount && poll.viewCount > 0" class="stat-item">
              <ion-icon :icon="eyeOutline" color="tertiary"></ion-icon>
              <div>
                <strong>{{ poll.viewCount >= 1_000_000 ? (poll.viewCount / 1_000_000).toFixed(1) + 'M' : poll.viewCount >= 1000 ? (poll.viewCount / 1000).toFixed(1) + 'K' : poll.viewCount }}</strong>
                <span>{{ $ui("Views") }}</span>
              </div>
            </div>
          </div>
          <div class="separator"></div>
        </div>

        <!-- Invite Code Management (author of private poll) -->
        <div v-if="poll.isPrivate && isAuthor" class="section">
          <div class="section-header">
            <h3 class="section-title">{{ $ui("Invite Links") }}</h3>
            <ion-badge color="warning">{{ inviteCodes.length }} {{ $ui("codes") }}</ion-badge>
          </div>
          <p class="section-subtitle">{{ $ui("Share these unique links — each can only be used once") }}</p>

          <div v-if="inviteCodes.length === 0" class="empty-codes">
            <ion-spinner v-if="isLoadingCodes"></ion-spinner>
            <p v-else>{{ $ui("No invite codes found") }}</p>
          </div>

          <div v-else class="invite-code-list">
            <div
              v-for="entry in inviteCodes"
              :key="entry.code"
              class="invite-code-item"
              :class="{ used: entry.used }"
            >
              <div class="code-info">
                <code class="code-value">{{ entry.code }}</code>
                <ion-badge :color="entry.used ? 'medium' : 'success'" class="code-status">
                  {{ entry.used ? $ui("Used") : $ui("Available") }}
                </ion-badge>
              </div>
              <ion-button
                v-if="!entry.used"
                size="small"
                fill="clear"
                @click="copyInviteLink(entry.code)"
              >
                <ion-icon :icon="copyOutline"></ion-icon>
              </ion-button>
            </div>
          </div>

          <ion-button expand="block" fill="outline" @click="copyAllLinks" class="mt-3">
            <ion-icon slot="start" :icon="copyOutline"></ion-icon> {{ $ui("Copy All Available Links") }} </ion-button>
          <div class="separator"></div>
        </div>

        <!-- Private poll notice (non-author visitor) -->
        <div v-if="poll.isPrivate && !isAuthor && !hasVoted && !pollEnded" class="section">
          <div class="private-notice">
            <ion-icon :icon="lockClosedOutline" color="warning"></ion-icon>
            <div>
              <h3>{{ $ui("Private Poll") }}</h3>
              <p>{{ $ui("This poll requires an invite code to vote. Use the unique link you were given.") }}</p>
              <ion-button
                size="small"
                fill="outline"
                @click="openInviteCodePage()"
                class="mt-2"
              > {{ $ui("Enter Invite Code") }} </ion-button>
            </div>
          </div>
          <div class="separator"></div>
        </div>

        <!-- Voting Card (public polls only) -->
        <div v-if="!poll.isPrivate && !hasVoted && !pollEnded" class="section">
          <div v-if="justCreated && !hasVoted && !poll.isPrivate" class="share-ask share-ask--live" role="status">
            <p class="share-ask__title">{{ $ui("Your poll is live.") }}</p>
            <p class="share-ask__sub">{{ $ui("Send it to the people whose answers you want. Their votes are signed, so nobody can fake the result.") }}</p>
            <div class="share-ask__actions">
              <button class="share-ask__btn share-ask__btn--primary" @click="sharePollLink">
                <ion-icon :icon="shareOutline"></ion-icon> {{ $ui("Share link") }}
              </button>
              <button class="share-ask__btn" :disabled="renderingCard" @click="sharePollImage">
                <ion-icon :icon="imageOutline"></ion-icon> {{ renderingCard ? $ui("Drawing…") : $ui("Share as image") }}
              </button>
              <button class="share-ask__btn" @click="copyEmbedCode">
                <ion-icon :icon="codeSlashOutline"></ion-icon> {{ $ui("Embed") }}
              </button>
            </div>
          </div>
          <h3 class="section-title">{{ $ui("Cast Your Vote") }}</h3>
          <p v-if="poll.allowMultipleChoices" class="section-subtitle"> {{ $ui("You can select multiple options") }} </p>

          <!-- Multiple Choice (Checkboxes) -->
          <ion-list v-if="poll.allowMultipleChoices && poll.options && poll.options.length > 0">
            <ion-item v-for="(option, index) in poll.options" :key="`option-${index}-${option.id}`">
              <ion-checkbox
                :checked="selectedOptions.includes(option.id)"
                :value="option.id"
                @ionChange="toggleOption(option.id, $event.detail.checked)"
                label-placement="end"
                justify="start"
                class="poll-option-control"
              >{{ option.text }}</ion-checkbox>
            </ion-item>
          </ion-list>

          <!-- Single Choice (Radio Buttons) -->
          <ion-radio-group v-else-if="!poll.allowMultipleChoices && poll.options && poll.options.length > 0" v-model="selectedOption">
            <ion-list>
              <ion-item v-for="(option, index) in poll.options" :key="`option-${index}-${option.id}`">
                <ion-radio
                  :value="option.id"
                  label-placement="end"
                  justify="start"
                  class="poll-option-control"
                >{{ option.text }}</ion-radio>
              </ion-item>
            </ion-list>
          </ion-radio-group>

          <div v-else class="empty-options">
            <p>{{ $ui("No options available for this poll") }}</p>
          </div>

          <ion-button
            expand="block"
            @click="submitVote"
            :disabled="!canSubmitVote || isSubmitting"
            class="vote-button"
          >
            <ion-spinner v-if="isSubmitting" name="crescent" slot="start"></ion-spinner>
            <ion-icon v-else slot="start" :icon="checkmarkCircleOutline"></ion-icon>
            {{ isSubmitting ? $ui("Submitting...") : $ui("Submit Vote") }}
          </ion-button>
          <div class="separator"></div>
        </div>

        <!-- Already Voted Message -->
        <div v-else-if="hasVoted && !pollEnded" class="section">
          <div class="voted-message">
            <ion-icon :icon="checkmarkCircleOutline" color="success"></ion-icon>
            <p>{{ $ui("You've already voted in this poll!") }}</p>
          </div>
          <div class="separator"></div>
        </div>

        <!-- Poll Results -->
        <div class="section">
          <h3 class="section-title">{{ $ui("Results") }}</h3>

          <div v-if="!poll.showResultsBeforeVoting && !hasVoted && !pollEnded" class="results-hidden">
            <ion-icon :icon="eyeOffOutline" size="large"></ion-icon>
            <p>{{ $ui("Results are hidden until you vote") }}</p>
          </div>

          <!-- Single-track results (no Sybil policy) -->
          <div v-else-if="!policyActive" class="poll-results">
            <div
              v-for="option in sortedOptions"
              :key="option.id"
              class="result-item"
            >
              <div class="result-header">
                <span class="option-text">{{ option.text }}</span>
                <span class="option-percent">{{ getOptionPercent(option) }}%</span>
              </div>
              <div class="result-bar">
                <div
                  class="result-fill"
                  :style="{ width: `${getOptionPercent(option)}%` }"
                ></div>
              </div>
              <div class="result-votes">
                {{ $count(option.votes, 'vote') }}
              </div>
            </div>
          </div>

          <!-- Dual-track results (creator set a Sybil-resistance policy) -->
          <div v-else class="poll-results">
            <div class="policy-banner">
              <ion-icon :icon="shieldCheckmarkOutline"></ion-icon>
              <span> {{ $ui("The creator requires") }} <strong>{{ $ui(tierLabel) }}</strong> {{ $ui("to count as verified.") }} {{ policyIsGate
                  ? $ui("Unverified votes are shown separately and kept out of the verified result.")
                  : $ui("Verified and open votes are tallied separately below.") }}
              </span>
            </div>

            <div class="result-track">
              <div class="track-title verified">
                <ion-icon :icon="shieldCheckmarkOutline"></ion-icon> {{ $ui("Verified ·") }} {{ $count(verifiedTrackTotal, 'vote') }}
              </div>
              <div v-for="option in verifiedSorted" :key="`v-${option.id}`" class="result-item">
                <div class="result-header">
                  <span class="option-text">{{ option.text }}</span>
                  <span class="option-percent">{{ verifiedPct(option) }}%</span>
                </div>
                <div class="result-bar">
                  <div class="result-fill" :style="{ width: `${verifiedPct(option)}%` }"></div>
                </div>
                <div class="result-votes">{{ $count(verifiedCount(option), 'vote') }}</div>
              </div>
              <p v-if="verifiedTrackTotal === 0" class="track-empty">{{ $ui("No verified votes yet.") }}</p>
            </div>

            <div class="result-track open">
              <div class="track-title"> {{ $ui("Open ·") }} {{ $count(openTrackTotal, 'vote') }}
                <span class="track-note">{{ $ui("(unverified — anyone)") }}</span>
              </div>
              <div v-for="option in openSorted" :key="`o-${option.id}`" class="result-item">
                <div class="result-header">
                  <span class="option-text">{{ option.text }}</span>
                  <span class="option-percent">{{ openPct(option) }}%</span>
                </div>
                <div class="result-bar">
                  <div class="result-fill open" :style="{ width: `${openPct(option)}%` }"></div>
                </div>
                <div class="result-votes">{{ $count(openCount(option), 'vote') }}</div>
              </div>
              <p v-if="openTrackTotal === 0" class="track-empty">{{ $ui("No open votes yet.") }}</p>
            </div>
          </div>

          <!-- The growth loop: right after voting is when people want to ask others. -->
          <!-- An ended poll is a conversation starter, not a dead end. -->
          <div v-if="pollEnded && !poll.isPrivate" class="share-ask share-ask--ended">
            <p class="share-ask__title">{{ $ui("This one's settled. What's the next question?") }}</p>
            <div class="share-ask__actions">
              <button class="share-ask__btn share-ask__btn--primary" @click="askFollowUp">
                <ion-icon :icon="addCircleOutline"></ion-icon> {{ $ui("Ask a follow-up") }}
              </button>
            </div>
          </div>

          <div v-if="hasVoted && !poll.isPrivate" class="share-ask">
            <p v-if="myTake" class="share-ask__take">{{ formatUi(myTake.key, { p0: myTake.pct }) }}</p>
            <p class="share-ask__title">{{ $ui("Curious what your friends think?") }}</p>
            <p class="share-ask__sub">{{ $ui("Send them the poll. Their votes are signed too, so nobody can fake the result.") }}</p>
            <div class="share-ask__actions">
              <button class="share-ask__btn share-ask__btn--primary" @click="sharePollLink">
                <ion-icon :icon="shareOutline"></ion-icon> {{ $ui("Share link") }}
              </button>
              <button class="share-ask__btn" :disabled="renderingCard" @click="sharePollImage">
                <ion-icon :icon="imageOutline"></ion-icon> {{ renderingCard ? $ui("Drawing…") : $ui("Share as image") }}
              </button>
              <button class="share-ask__btn" @click="copyEmbedCode">
                <ion-icon :icon="codeSlashOutline"></ion-icon> {{ $ui("Embed") }}
              </button>
            </div>
          </div>

          <!-- Receipt, tucked under the tally so first-time voters see results first -->
          <details v-if="lastReceipt" class="vote-receipt-details">
            <summary>{{ $ui("Your vote receipt (for verifying later)") }}</summary>
            <ReceiptViewer :receipt="lastReceipt" />
            <button class="receipt-link" @click="router.push(receiptPath(lastReceipt.verificationCode))">{{ $ui("Open full receipt page") }}</button>
          </details>

          <PollDiscussion v-if="!poll.isPrivate" :poll-id="poll.id" :community-id="poll.communityId || ''" />
        </div>
      </div>
      </DesktopPageShell>
    </ion-content>
  </ion-page>
</template>
<script setup lang="ts">
import { isForgedPoll } from '../utils/authorship';
import { resultsVisible } from '../utils/resultsVisibility';
import { rememberVote } from '../utils/resultsRecap';
import { relativeTime, ui, formatUi, remainingTime, countUi } from "../i18n";
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import DesktopPageShell from '../components/DesktopPageShell.vue';
import { useRoute, useRouter } from 'vue-router';
import { IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonBackButton, IonList, IonItem, IonLabel, IonCheckbox, IonRadio, IonRadioGroup, IonButton, IonIcon, IonChip, IonBadge, IonSpinner, toastController, onIonViewWillEnter } from '@ionic/vue';
import {
  statsChartOutline,
  timeOutline,
  peopleOutline,
  checkmarkCircleOutline,
  alertCircleOutline,
  eyeOffOutline,
  eyeOutline,
  lockClosedOutline,
  shareOutline,
  imageOutline,
  codeSlashOutline,
  copyOutline,
  warningOutline,
  shieldCheckmarkOutline,
  addCircleOutline
} from 'ionicons/icons';
import { usePollStore } from '../stores/pollStore';
import { useChainStore } from '../stores/chainStore';
import { useUserStore } from '../stores/userStore';
import { PollService } from '../services/pollService';
import type { Poll } from '../services/pollService';
import type { PollOption } from '../types/poll';
import { useVerifiedPollResults } from '../composables/useVerifiedPollResults';
import { VoteTierService } from '../services/voteTierService';
import { UserService } from '../services/userService';
import { VoteTrackerService } from '../services/voteTrackerService';
import { AuditService } from '../services/auditService';
import { GUN_NAMESPACE } from '../services/gunService';
import type { Vote, Receipt } from '../types/chain';
import ReceiptViewer from '../components/ReceiptViewer.vue';
import PollDiscussion from '../components/PollDiscussion.vue';
import { useCommentStore } from '../stores/commentStore';
import { celebrateVote } from '../composables/useDelight';
import { isPollExpired } from '../utils/pollExpiry';
import { shareLink } from '../composables/useShare';
import { pollSharePath } from '../utils/shareUrls';
import { embedSnippet } from '../utils/embed';
import { voteTake } from '../utils/voteTake';
import { awardSticker } from '../services/stickerService';
import { shareOrigin } from '../composables/useShare';
import { renderPollCard, shareOrDownloadImage } from '../utils/pollShareCard';
import { appTheme } from '../services/themeService';
import { generatePseudonym } from '../utils/pseudonym';
import { formatTrustedIdentityLabel } from '../utils/identityTrust';
import config from '../config';
import { receiptPath } from '../utils/privateRoute';
import { trackDetailView } from '../services/viewTrackingService';

const route = useRoute();
const router = useRouter();
const pollStore = usePollStore();
const chainStore = useChainStore();
const userStore = useUserStore();

// Set by CreatePollPage when it opens a poll it just published.
const justCreated = (window.history.state as { justCreated?: unknown } | null)?.justCreated === true;
const poll = ref<Poll | null>(null);
const forged = computed(() => isForgedPoll(poll.value));
const isLoading = ref(true);
const isSubmitting = ref(false);
const selectedOption = ref<string>('');
const selectedOptions = ref<string[]>([]);
const hasVoted = ref(false);
const lastReceipt = ref<Receipt | null>(null);
const currentUserId = ref('');
const inviteCodes = ref<{ code: string; used: boolean }[]>([]);
const isLoadingCodes = ref(false);
const loadPollRequestId = ref(0);
const pollAuthorTrustLevel = ref<'trusted-issuer' | 'unverified'>('unverified');
let pollAuthorTrustRequestId = 0;

function readVotedPolls(): string[] {
  try {
    const raw = localStorage.getItem('voted-polls');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const isAuthor = computed(() => {
  if (!poll.value || !currentUserId.value) return false;
  return poll.value.authorId === currentUserId.value;
});

const pollAuthorDisplayName = computed(() => {
  if (!poll.value) return 'anon';
  if (poll.value.authorShowRealName) {
    return poll.value.authorName || 'anon';
  }
  if (poll.value.authorId && poll.value.id) {
    return generatePseudonym(poll.value.id, poll.value.authorId);
  }
  return poll.value.authorName || 'anon';
});

const pollAuthorIdentityLabel = computed(() =>
  pollAuthorTrustLevel.value === 'trusted-issuer'
    ? formatTrustedIdentityLabel({
      username: poll.value?.authorName,
      issuer: userStore.profiles[poll.value?.authorId || '']?.identityIssuer,
    })
    : 'Unverified identity'
);

const pollAuthorIdentityClass = computed(() =>
  pollAuthorTrustLevel.value === 'trusted-issuer' ? 'trusted-issuer' : 'unverified'
);

const canSubmitVote = computed(() => {
  if (poll.value?.allowMultipleChoices) {
    return selectedOptions.value.length > 0;
  }
  return selectedOption.value !== '';
});

function toggleOption(optionId: string, checked: boolean) {
  selectedOptions.value = selectedOptions.value.filter(id => id !== optionId);
  if (checked) selectedOptions.value.push(optionId);
}

// Verified results (CRITICAL-2): the displayed total and result bars are anchored
// to the signature-verified tally, not the forgeable Gun counts. See
// useVerifiedPollResults. `actualTotalVotes` collapses to the verified floor when
// the reported total reads as inflated.
const results = useVerifiedPollResults(poll);
const sortedOptions = results.sortedOptions;
const actualTotalVotes = results.displayTotal;
const verifiedTotal = results.verifiedTotal;
const resultsInflated = computed(() => results.trust.value === 'inflated');

// Sybil-resistance dual tracks (flattened for the template).
const policyActive = results.policyActive;
const TIER_LABELS: Record<string, string> = {
  open: 'no verification', pow: 'proof-of-work', relay: 'a verified device/login', issuer: 'a verified identity',
};
const tierLabel = computed(() => TIER_LABELS[results.policy.value.requiredTier] || results.policy.value.requiredTier);
const policyIsGate = computed(() => results.policy.value.mode === 'gate');
const verifiedSorted = computed(() => results.verified.sortedOptions.value);
const openSorted = computed(() => results.open.sortedOptions.value);
const verifiedTrackTotal = computed(() => results.verified.total.value);
const openTrackTotal = computed(() => results.open.total.value);
const verifiedCount = (o: PollOption) => results.verified.count(o);
const openCount = (o: PollOption) => results.open.count(o);
const verifiedPct = (o: PollOption) => Math.round(results.verified.percent(o));
const openPct = (o: PollOption) => Math.round(results.open.percent(o));

function formatTime(timestamp: number): string { return relativeTime(timestamp); }

async function sharePollLink() {
  if (!poll.value) return;
  await shareLink(pollSharePath(poll.value), poll.value.question, ui("Vote on this Echo poll:"));
}
async function copyEmbedCode() {
  if (!poll.value) return;
  try {
    await navigator.clipboard.writeText(embedSnippet(shareOrigin(), poll.value));
    awardSticker('town-crier');
    await presentToast(ui("Embed code copied. Paste it into any web page."));
  } catch {
    await presentToast(ui("Could not copy link"));
  }
}
// Where this viewer's vote landed, for a one-line human reaction after voting.
const myOptionIds = ref<string[]>([]);
const myTake = computed(() => {
  const p = poll.value;
  if (!p || !hasVoted.value || !myOptionIds.value.length) return null;
  const mine = p.options.filter(o => myOptionIds.value.includes(o.id) || myOptionIds.value.includes(o.text));
  if (!mine.length) return null;
  const total = p.options.reduce((sum, o) => sum + (o.votes || 0), 0);
  const leader = Math.max(0, ...p.options.map(o => o.votes || 0));
  return voteTake(Math.max(...mine.map(o => o.votes || 0)), total, leader);
});
// Returning visitors: recover what they picked from this device's vote record.
watch([hasVoted, () => poll.value?.id], async ([voted, id]) => {
  if (!voted || !id || myOptionIds.value.length) return;
  try {
    const { StorageService } = await import('../services/storageService');
    const last = (await StorageService.getVotesByPoll(id as string)).at(-1) as { optionIds?: string[] } | undefined;
    if (Array.isArray(last?.optionIds)) myOptionIds.value = last!.optionIds;
  } catch { /* no local record: no reaction line */ }
}, { immediate: true });
// Coming back to this poll (e.g. Back from a post): reclaim the shared comment thread.
onIonViewWillEnter(() => {
  if (poll.value && !poll.value.isPrivate) void useCommentStore().ensureThread(poll.value.id);
});
const renderingCard = ref(false);
async function sharePollImage() {
  if (!poll.value || renderingCard.value) return;
  renderingCard.value = true;
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-accent').trim();
    const accent = /^#[0-9a-f]{6}$/i.test(raw) ? raw : '#3dff7a';
    const rawOn = getComputedStyle(document.documentElement).getPropertyValue('--app-on-accent').trim();
    const onAccent = rawOn || (appTheme.value === 'dark' ? '#000000' : '#ffffff');
    const url = `${shareOrigin()}${pollSharePath(poll.value)}`;
    // The image is for people who haven't voted yet, so a blind poll stays blind on it.
    const showResults = resultsVisible(poll.value, false);
    const blob = await renderPollCard(poll.value, {
      showResults, accent, onAccent, dark: appTheme.value === 'dark', url,
      labels: { votes: n => countUi(n, 'vote'), cta: ui("What would you pick?"), tagline: ui("verifiable polls") },
    });
    const result = await shareOrDownloadImage(blob, `echo-poll-${poll.value.id.slice(0, 24)}.png`, poll.value.question, url);
    if (result === 'downloaded') await presentToast(ui("Image saved. Post it anywhere!"));
  } catch (error) {
    console.error('share card failed', error);
    await presentToast(ui("Could not draw the image. The link still works!"));
  } finally {
    renderingCard.value = false;
  }
}
/** Prefill Create Poll (via the share-target draft) with a link back to this poll. */
function askFollowUp() {
  if (!poll.value) return;
  const c = poll.value.communityId;
  router.push({
    path: c ? `/community/${encodeURIComponent(c)}/create-poll` : '/create-poll',
    query: {
      title: formatUi('Follow-up: {p0}', { p0: poll.value.question }),
      text: `${shareOrigin()}${pollSharePath(poll.value)}`,
    },
  });
}

function getTimeRemaining(): string { return poll.value ? remainingTime(poll.value.expiresAt, pollEnded.value) : ui('Ended'); }
// Re-evaluated on a slow tick so a poll closes on screen when its deadline passes.
const expiryTick = ref(Date.now());
const pollEnded = computed(() => isPollExpired(poll.value, expiryTick.value));
const expiryTimer = setInterval(() => { expiryTick.value = Date.now(); }, 15000);
onBeforeUnmount(() => clearInterval(expiryTimer));

watch(
  () => [poll.value?.authorId, poll.value?.authorShowRealName] as const,
  async ([authorId, authorShowRealName]) => {
    const requestId = ++pollAuthorTrustRequestId;
    if (!authorId || !authorShowRealName) {
      pollAuthorTrustLevel.value = 'unverified';
      return;
    }
    const profile = await userStore.getProfile(authorId);
    if (requestId !== pollAuthorTrustRequestId) return;
    pollAuthorTrustLevel.value = profile?.identityTrustLevel === 'trusted-issuer' ? 'trusted-issuer' : 'unverified';
  },
  { immediate: true }
);

function getOptionPercent(option: PollOption): number {
  return Math.round(results.percent(option));
}

function blurActiveElement() {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
}

async function presentToast(message: string, duration = 2000) {
  blurActiveElement();
  const toast = await toastController.create({ message, duration });
  await toast.present();
}

function openInviteCodePage() {
  if (!poll.value?.id) return;
  blurActiveElement();
  void router.push({
    path: `/vote/${poll.value.id}`,
    query: { communityId: poll.value.communityId },
  });
}

async function submitVote() {
  if (!poll.value || !canSubmitVote.value || isSubmitting.value) return
  if (isPollExpired(poll.value)) {
    expiryTick.value = Date.now()
    await presentToast(ui("This poll has ended."))
    return
  }
  isSubmitting.value = true

  try {
    const deviceId = await VoteTrackerService.getDeviceId()

    if (await VoteTrackerService.hasVoted(poll.value.id)) {
      hasVoted.value = true
      return
    }

    const authorization = await AuditService.authorizeVote(poll.value.id, deviceId, !!poll.value.requireLogin)
    if (!authorization.allowed) {
      if (authorization.requiresAuth) {
        await presentToast(ui("Sign in is required before voting on this poll"), 3000)
        AuditService.saveReturnUrl(route.fullPath)
        AuditService.startOAuthLogin('google')
        return
      }
      hasVoted.value = authorization.reason?.includes('already') ?? false;
      await presentToast(authorization.reason || 'Already voted on this poll', 3000)
      return
    }

    const optionIds = poll.value.allowMultipleChoices
      ? [...selectedOptions.value]
      : [selectedOption.value]

    const choiceText = optionIds
      .map(id => poll.value!.options.find(o => o.id === id)?.text || id)
      .join(', ')

    // Chain init with timeout
    await Promise.race([
      chainStore.initialize(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('chain timeout')), 5000))
    ]).catch(() => {})

    const evidence = await VoteTierService.gatherEvidence(poll.value)

    const vote: Vote = {
      pollId: poll.value.id,
      choice: choiceText,
      optionIds,
      ...evidence,
      timestamp: Date.now(),
      deviceId
    }
    const receipt = await chainStore.addVote(vote)
    // On the device now: remember it for "Results are in" before any network step.
    rememberVote(poll.value, optionIds)

    hasVoted.value = true
    myOptionIds.value = [...optionIds]
    lastReceipt.value = receipt
    // Show the tally straight away; network sync below replaces this copy.
    const picked = new Set(optionIds)
    poll.value = {
      ...poll.value,
      totalVotes: (poll.value.totalVotes || 0) + 1,
      options: poll.value.options.map(o => picked.has(o.id) ? { ...o, votes: (o.votes || 0) + 1 } : o),
    }
    const votedPolls = readVotedPolls()
    votedPolls.push(poll.value.id)
    localStorage.setItem('voted-polls', JSON.stringify(votedPolls));
    try {
      await VoteTrackerService.recordVote(poll.value.id, receipt.blockIndex)
    } catch (recordError) {
      console.warn('Failed to persist local vote record after chain vote:', recordError)
    }

    const pollIdForReload = poll.value.id
    const pollIdForSync = poll.value.id
    const communityIdForSync = poll.value.communityId
    const authorIdForSync = poll.value.authorId || ''
    const gunRelayBase = config.relay.gun.replace(/\/gun$/, '')

    void (async () => {
      if (authorization.reservationToken) {
        try {
          const confirmedByBackend = await AuditService.confirmVote(
            pollIdForSync,
            deviceId,
            authorization.reservationToken,
            !!poll.value?.requireLogin,
          )
          if (!confirmedByBackend) {
            console.warn('Vote confirm request failed after chain vote')
          }
        } catch (confirmError) {
          console.warn('Vote confirm request failed after chain vote:', confirmError)
        }
      }

      try {
        await pollStore.voteOnPoll(pollIdForSync, optionIds, poll.value)
        if (poll.value?.id === pollIdForSync) {
          poll.value = pollStore.pollsMap.get(pollIdForSync) || poll.value
        }
      } catch (storeError) {
        console.warn('Gun poll update failed after successful chain vote:', storeError)
      }

      const syncedPoll = pollStore.pollsMap.get(pollIdForSync) || (poll.value?.id === pollIdForSync ? poll.value : null)
      if (!syncedPoll) return

      const updatedOptions = syncedPoll.options
      const newTotalVotes = updatedOptions.reduce((sum, option) => sum + (option.votes || 0), 0)

      void Promise.all(
        updatedOptions.map((opt, i) =>
          fetch(`${gunRelayBase}/db/write`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              soul: `${GUN_NAMESPACE}/communities/${communityIdForSync}/polls/${pollIdForSync}/options/${i}`,
              data: { id: opt.id, text: opt.text, votes: opt.votes }
            })
          }).catch(() => {})
        )
      ).then(() => {
        return fetch(`${gunRelayBase}/db/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            soul: `${GUN_NAMESPACE}/communities/${communityIdForSync}/polls/${pollIdForSync}`,
            data: { totalVotes: newTotalVotes }
          })
        }).catch(() => {})
      }).catch(() => {})

      setTimeout(async () => {
        try {
          const res = await fetch(`${config.relay.api}/api/poll/${pollIdForReload}`)
          if (res.ok) {
            const data = await res.json()
            if (data?.id && data.options?.length > 0 && (data.totalVotes || 0) >= newTotalVotes) {
              pollStore.injectPoll({
                id: data.id, communityId: data.communityId,
                authorId: authorIdForSync,
                authorName: data.authorName || 'Anonymous',
                question: data.question, description: data.description || '',
                options: data.options,
                createdAt: data.createdAt || Date.now(),
                expiresAt: data.expiresAt || Date.now() + 86400000,
                allowMultipleChoices: !!data.allowMultipleChoices,
                showResultsBeforeVoting: !!data.showResultsBeforeVoting,
                requireLogin: false, isPrivate: !!data.isPrivate,
                totalVotes: data.totalVotes || 0,
                isExpired: isPollExpired(data),
                ...(data.viewCount     != null ? { viewCount:     data.viewCount }     : {}),
                ...(data.uniqueViewers != null ? { uniqueViewers: data.uniqueViewers } : {}),
              })
              if (poll.value?.id === pollIdForReload) {
                poll.value = pollStore.pollsMap.get(pollIdForReload) || poll.value
              }
            }
          }
        } catch {}
      }, 3000)
    })()

    const quip = celebrateVote()
    await presentToast(`${ui(quip)} ${ui("Your receipt is below the results.")}`)

  } catch (error) {
    console.error('Vote error:', error);
    await presentToast(ui("Failed to submit vote"))
  } finally {
    isSubmitting.value = false
  }
}

async function loadPoll() {
  const requestId = ++loadPollRequestId.value;
  const isStale = () => requestId !== loadPollRequestId.value;
  const pollId = route.params.pollId as string
  if (pollId) trackDetailView(pollId, 'poll');
  poll.value = null
  selectedOption.value = ''
  selectedOptions.value = []
  inviteCodes.value = []
  isLoading.value = true
  // Check local vote state first (fast, no network)
  const votedPolls = readVotedPolls()
  const votedLocally = votedPolls.includes(pollId)
  hasVoted.value = votedLocally
  // ── Step 1: Show from store immediately if available with options ──────────
  const cached = pollStore.pollsMap.get(pollId)
  if (cached && cached.options.length > 0) {
    poll.value = cached
    isLoading.value = false
    // Still check device vote in background
    VoteTrackerService.hasVoted(pollId).then(v => {
      if (!isStale() && v) hasVoted.value = true
    })
  }
  // ── Step 2: If no options in cache, fetch from Nuxt API (fast, ~300ms) ────
  if (!poll.value || poll.value.options.length === 0) {
    try {
      const res = await fetch(`${config.relay.api}/api/poll/${pollId}`)
      if (isStale()) return
      if (res.ok) {
        const data = await res.json()
        if (isStale()) return
        if (data?.id && data.options?.length > 0) {
          // Patch into store
          pollStore.injectPoll({
            id: data.id, communityId: data.communityId,
            authorId: data.authorId || '', authorName: data.authorName || 'Anonymous',
            question: data.question, description: data.description || '',
            options: data.options,
            createdAt: data.createdAt || Date.now(),
            expiresAt: data.expiresAt || Date.now() + 86400000,
            allowMultipleChoices: !!data.allowMultipleChoices,
            showResultsBeforeVoting: !!data.showResultsBeforeVoting,
            requireLogin: false, isPrivate: !!data.isPrivate,
            totalVotes: data.totalVotes || 0,
            isExpired: isPollExpired(data),
            ...(data.viewCount     != null ? { viewCount:     data.viewCount }     : {}),
            ...(data.uniqueViewers != null ? { uniqueViewers: data.uniqueViewers } : {}),
          })
          poll.value = pollStore.pollsMap.get(pollId) || data
          isLoading.value = false
        }
      }
    } catch { /* fall through to Gun */ }
  }
  // ── Step 3: Gun fetch only if still no data (last resort) ────────────────
  if (!poll.value) {
    const communityId = typeof route.params.communityId === 'string' ? route.params.communityId : undefined
    await pollStore.selectPoll(pollId, communityId)
    if (isStale()) return
    // Prefer store version (may have options from creation); fall back to currentPoll
    poll.value = pollStore.pollsMap.get(pollId) || pollStore.currentPoll
    isLoading.value = false
  }
  // ── Step 4: Background tasks (non-blocking) ───────────────────────────────
  await Promise.all([
    UserService.getCurrentUser().then(u => { currentUserId.value = u.id }),
    VoteTrackerService.hasVoted(pollId).then(v => {
      if (!isStale() && v) hasVoted.value = true
    }),
  ]).catch(() => {})
  if (isStale()) return
  if (poll.value?.isPrivate && isAuthor.value) {
    await loadInviteCodes()
    if (isStale()) return
  }
  isLoading.value = false
}

async function loadInviteCodes() {
  if (!poll.value) return;
  isLoadingCodes.value = true;
  try {
    inviteCodes.value = await PollService.getInviteCodes(poll.value.id);
  } catch (err) {
    console.warn('Failed to load invite codes:', err);
  } finally {
    isLoadingCodes.value = false;
  }
}

async function copyInviteLink(code: string) {
  if (!poll.value) return;
  const routeLocation = router.resolve({
    path: `/vote/${poll.value.id}`,
    query: { code, communityId: poll.value.communityId },
  });
  const link = `${window.location.origin}${routeLocation.href}`;

  try {
    await navigator.clipboard.writeText(link);
    const toast = await toastController.create({
      message: ui("Invite link copied"),
      duration: 1500,
    });
    await toast.present();
  } catch {
    const toast = await toastController.create({
      message: link,
      duration: 4000,
    });
    await toast.present();
  }
}

async function copyAllLinks() {
  if (!poll.value) return;
  const availableCodes = inviteCodes.value.filter(c => !c.used);

  if (availableCodes.length === 0) {
    const toast = await toastController.create({
      message: ui("No available codes left"),
      duration: 2000,
    });
    await toast.present();
    return;
  }

  const links = availableCodes
    .map((entry) => {
      const routeLocation = router.resolve({
        path: `/vote/${poll.value!.id}`,
        query: { code: entry.code, communityId: poll.value!.communityId },
      });
      return `${window.location.origin}${routeLocation.href}`;
    })
    .join('\n');

  try {
    await navigator.clipboard.writeText(links);
    const toast = await toastController.create({
      message: formatUi("{p0} invite links copied", { p0: availableCodes.length }),
      duration: 2000,
    });
    await toast.present();
  } catch {
    const toast = await toastController.create({
      message: ui("Failed to copy links"),
      duration: 2000,
    });
    await toast.present();
  }
}

onMounted(() => {
  // Don't await chainStore.initialize() — it's slow and not needed to show the poll
  // Chain is initialized lazily when user votes
  loadPoll()
  // Init chain in background
  chainStore.initialize().catch(() => {})
})

watch(
  () => route.params.pollId,
  (newPollId, oldPollId) => {
    if (newPollId && newPollId !== oldPollId) {
      void loadPoll()
    }
  },
)
</script>


<style scoped>
.poll-option-control {
  width: 100%;
  min-height: 48px;
}

.poll-option-control::part(label) {
  white-space: normal;
}

.loading-container,
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 24px;
  text-align: center;
}

.loading-container p {
  margin-top: 16px;
  color: var(--ion-color-medium);
}

.empty-state ion-icon {
  color: var(--ion-color-medium);
  margin-bottom: 16px;
}

/* Section Layout */
.section {
  padding: 16px;
  background: transparent;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.section-title {
  font-size: 18px;
  font-weight: 600;
  margin: 0 0 4px 0;
  color: var(--ion-text-color);
}

.section-subtitle {
  font-size: 13px;
  color: var(--ion-color-medium);
  margin: 0 0 12px 0;
}

.separator {
  height: 1px;
  background: rgba(var(--ion-text-color-rgb), 0.08);
  margin: 16px 0;
}

.mt-2 { margin-top: 8px; }
.mt-3 { margin-top: 12px; }

/* Poll Header */
.poll-meta {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.poll-title {
  font-size: 24px;
  font-weight: 700;
  margin: 0 0 8px 0;
  line-height: 1.3;
  color: var(--ion-text-color);
}

.poll-author {
  font-size: 13px;
  color: var(--ion-color-medium);
  margin: 0 0 12px 0;
}

.identity-badge {
  display: inline-block;
  border-radius: 10px;
  padding: 1px 8px;
  margin-left: 6px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
}

.identity-badge.unverified {
  background: rgba(var(--ion-color-warning-rgb), 0.16);
  color: var(--ion-color-warning-shade);
}

.identity-badge.trusted-issuer {
  background: rgba(var(--ion-color-success-rgb), 0.14);
  color: var(--ion-color-success-shade);
}

.poll-description {
  margin: 0;
  line-height: 1.6;
  color: var(--ion-text-color);
}

/* Stats */
.stats-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: rgba(var(--ion-text-color-rgb), 0.03);
  border: 1px solid rgba(var(--ion-text-color-rgb), 0.08);
  border-radius: 12px;
}

.stat-item ion-icon {
  font-size: 20px; /* Reduced from 32px */
}

.stat-item strong {
  display: block;
  font-size: 18px; /* Reduced from 20px */
  font-weight: 600;
}

.stat-item span {
  display: block;
  font-size: 11px; /* Reduced from 12px */
  color: var(--ion-color-medium);
}

/* Voting */
.vote-button {
  margin-top: 16px;
}

.empty-options {
  padding: 24px;
  text-align: center;
  color: var(--ion-color-medium);
}

.voted-message {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 0;
  text-align: center;
}

.voted-message ion-icon {
  font-size: 64px;
  margin-bottom: 16px;
}

.voted-message p {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
}

/* Results */
.results-hidden {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 32px 0;
  text-align: center;
}

.results-hidden ion-icon {
  color: var(--ion-color-medium);
  margin-bottom: 16px;
}

.results-hidden p {
  margin: 0;
  color: var(--ion-color-medium);
}

.poll-results {
  padding: 8px 0;
}

.result-item {
  margin-bottom: 16px; /* Reduced from 20px */
}

.result-header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px; /* Reduced from 8px */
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
  height: 8px; /* Reduced from 32px */
  background: rgba(var(--ion-text-color-rgb), 0.05);
  border: 1px solid rgba(var(--ion-text-color-rgb), 0.08);
  border-radius: 8px;
  overflow: hidden;
  margin-bottom: 4px;
}

.result-fill {
  height: 100%;
  background: var(--ion-color-primary);
  transition: width 0.5s ease;
  border-radius: 8px;
}

.result-votes {
  font-size: 12px; /* Reduced from 13px */
  color: var(--ion-color-medium);
}

/* Invite Codes */
.invite-code-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.invite-code-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: rgba(var(--ion-text-color-rgb), 0.03);
  border: 1px solid rgba(var(--ion-text-color-rgb), 0.08);
  border-radius: 8px;
}

.invite-code-item.used {
  opacity: 0.5;
}

.code-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.code-value {
  font-size: 13px;
  font-family: monospace;
  font-weight: 600;
  letter-spacing: 0.5px;
}

.code-status {
  font-size: 10px;
}

.empty-codes {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 24px 0;
  color: var(--ion-color-medium);
}

/* Private Poll Notice */
.private-notice {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 16px;
  background: rgba(var(--ion-color-warning-rgb), 0.05);
  border: 1px solid rgba(var(--ion-color-warning-rgb), 0.2);
  border-radius: 12px;
}

.private-notice ion-icon {
  font-size: 32px;
  flex-shrink: 0;
}

.private-notice h3 {
  margin: 0 0 4px 0;
  font-size: 16px;
  font-weight: 600;
}

.private-notice p {
  margin: 0;
  font-size: 14px;
  color: var(--ion-color-medium);
  line-height: 1.5;
}

.policy-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: var(--ion-color-light);
  border: 1px solid var(--ion-color-step-150, rgba(0,0,0,0.08));
  font-size: 13px;
  line-height: 1.4;
}
.policy-banner ion-icon {
  flex-shrink: 0;
  font-size: 16px;
  margin-top: 1px;
  color: var(--ion-color-success);
}
.result-track { margin-bottom: 18px; }
.result-track.open { opacity: 0.85; }
.track-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
  color: var(--ion-color-medium);
}
.track-title.verified { color: var(--ion-color-success); }
.track-title ion-icon { font-size: 14px; }
.track-note { font-weight: 400; opacity: 0.75; }
.track-empty { font-size: 12px; color: var(--ion-color-medium); margin: 2px 0 0; }
.result-fill.open { background: var(--ion-color-medium); }

.verified-note {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 2px;
  font-size: 11px;
  color: var(--ion-color-success);
}
.verified-note ion-icon {
  font-size: 12px;
}
.verified-note.inflated {
  color: var(--ion-color-warning);
}

ion-content {
  --background:
    radial-gradient(ellipse at 15% 0%,   rgba(var(--app-ink-rgb), 0.30) 0%%, transparent 50%%),
    radial-gradient(ellipse at 85% 10%%,  rgba(var(--app-ink-rgb), 0.20) 0%%, transparent 45%%),
    radial-gradient(ellipse at 50%% 100%%, rgba(var(--app-ink-rgb), 0.20) 0%%, transparent 55%%),
    #141414;
}

.vote-receipt-details { margin-top: 16px; border: 1px solid var(--app-border, rgba(127,127,127,.25)); border-radius: 12px; padding: 10px 14px; }
.vote-receipt-details summary { cursor: pointer; font-size: 14px; font-weight: 600; }
.vote-receipt-details[open] summary { margin-bottom: 10px; }
.receipt-link { margin-top: 10px; background: none; border: 0; padding: 0; color: var(--ion-color-primary); cursor: pointer; font-size: 13px; }
.share-ask { margin-top: 18px; padding: 16px; border-radius: 14px; border: 1px solid rgba(var(--app-accent-rgb), 0.35); background: rgba(var(--app-accent-rgb), 0.06); }
.share-ask--live { margin: 0 0 18px; }
.share-ask--ended { margin-bottom: 4px; }
.share-ask__take { margin: 0 0 8px; font-size: 15px; font-weight: 800; color: var(--app-accent); }
.share-ask__title { margin: 0 0 4px; font-size: 16px; font-weight: 700; color: var(--app-text); }
.share-ask__sub { margin: 0 0 12px; font-size: 13.5px; color: var(--app-text-muted); line-height: 1.4; }
.share-ask__actions { display: flex; gap: 8px; flex-wrap: wrap; }
.share-ask__btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 16px; border-radius: 10px; cursor: pointer;
  border: 1px solid var(--app-border-strong); background: transparent; color: var(--app-text); font: inherit; font-size: 14px; font-weight: 700;
}
.share-ask__btn--primary { background: var(--app-accent); border-color: var(--app-accent); color: var(--app-on-accent); }
.share-ask__btn:disabled { opacity: .6; cursor: progress; }
</style>
