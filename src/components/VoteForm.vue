<template>
  <ion-card>
    <!-- Already Voted Warning -->
    <div v-if="hasAlreadyVoted" class="voted-warning">
      <div class="flex">
        <ion-icon :icon="warningOutline" class="text-yellow-400 text-2xl mr-3"></ion-icon>
        <div>
          <h3 class="text-sm font-medium">{{ $ui("Already Voted") }}</h3>
          <p class="mt-1 text-sm opacity-80"> {{ $ui("You've already voted on this poll from this device. Each device can only vote once to ensure fair results.") }} </p>
          <ion-button 
            size="small" 
            fill="outline" 
            color="warning"
            class="mt-2"
            @click="viewMyReceipt"
          > {{ $ui("View My Receipt") }} </ion-button>
        </div>
      </div>
    </div>

    <ion-card-header v-if="!hasAlreadyVoted">
      <ion-card-title>{{ displayTitle }}</ion-card-title>
      <ion-card-subtitle>{{ displayDescription }}</ion-card-subtitle>
    </ion-card-header>

    <ion-card-content v-if="!hasAlreadyVoted">
      <template v-if="multiChoice">
        <p class="multi-hint">{{ $ui("You can select multiple options") }}</p>
        <ion-item v-for="(option, index) in poll.options" :key="getOptionKey(option, index)">
          <ion-checkbox
            :checked="selectedOptions.includes(getOptionValue(option))"
            label-placement="end"
            justify="start"
            @ionChange="toggleOption(getOptionValue(option), $event.detail.checked)"
          >{{ getOptionLabel(option, index) }}</ion-checkbox>
        </ion-item>
      </template>
      <ion-radio-group v-else v-model="selectedOption">
        <ion-item v-for="(option, index) in poll.options" :key="getOptionKey(option, index)">
          <ion-radio :value="getOptionValue(option)">{{ getOptionLabel(option, index) }}</ion-radio>
        </ion-item>
      </ion-radio-group>

      <div class="mt-4 info-notice">
        <p class="text-xs">
          <ion-icon :icon="informationCircle" class="align-middle"></ion-icon>
          <strong>{{ $ui("One Vote Per Device:") }}</strong> {{ $ui("Your device fingerprint will be recorded to prevent duplicate votes. You'll receive a 12-word receipt verification code to verify your vote later.") }} </p>
      </div>

      <ion-button
        expand="block"
        :disabled="!chosen.length || isSubmitting"
        @click="submitVote"
        class="mt-4"
      >
        <ion-spinner v-if="isSubmitting" name="crescent" class="mr-2"></ion-spinner>
        {{ isSubmitting ? $ui("Submitting...") : $ui("Cast Vote") }}
      </ion-button>
    </ion-card-content>
  </ion-card>
</template>

<script setup lang="ts">
import { celebrateVote } from '../composables/useDelight';
import { isPollExpired } from '../utils/pollExpiry';
import { rememberVote } from '../utils/resultsRecap';
import { ui } from "../i18n";
import { ref, onMounted, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  IonCard,
  IonCardHeader,
  IonCardTitle,
  IonCardSubtitle,
  IonCardContent,
  IonRadioGroup,
  IonRadio,
  IonCheckbox,
  IonItem,
  IonButton,
  IonIcon,
  IonSpinner,
  toastController
} from '@ionic/vue';
import { informationCircle, warningOutline } from 'ionicons/icons';
import { useChainStore } from '../stores/chainStore';
import { usePollStore } from '../stores/pollStore';
import { VoteTrackerService } from '../services/voteTrackerService';
import { ChainPollSnapshot, Vote } from '../types/chain';
import { AuditService } from '../services/auditService';
import { PollService } from '../services/pollService';
import type { Poll } from '../types/poll';
import { VoteTierService } from '../services/voteTierService';

interface Props {
  poll: ChainPollSnapshot | Poll;
  inviteCode?: string | null;
  requiresInviteCode?: boolean;
  /** Skip the success toast (the embed shows results in place instead). */
  quiet?: boolean;
}

const props = defineProps<Props>();
const emit = defineEmits(['vote-submitted']);

const chainStore = useChainStore();
const pollStore = usePollStore();
const router = useRouter();
const selectedOption = ref('');
// Multi-choice polls: the poll page already offered checkboxes; embeds and /vote
// used to force a single pick here.
const multiChoice = computed(() => !!(props.poll as { allowMultipleChoices?: boolean }).allowMultipleChoices);
const selectedOptions = ref<string[]>([]);
const chosen = computed(() => (multiChoice.value ? selectedOptions.value : (selectedOption.value ? [selectedOption.value] : [])));
function toggleOption(value: string, checked: boolean) {
  const rest = selectedOptions.value.filter(v => v !== value);
  selectedOptions.value = checked ? [...rest, value] : rest;
}
const isSubmitting = ref(false);
const hasAlreadyVoted = ref(false);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const displayTitle = computed(() => {
  const anyPoll: any = props.poll as any;
  return anyPoll.title || anyPoll.question || '';
});

const displayDescription = computed(() => {
  const anyPoll: any = props.poll as any;
  return anyPoll.description || '';
});

onMounted(async () => {
  // Check if this device has already voted
  hasAlreadyVoted.value = await VoteTrackerService.hasVoted(props.poll.id);
  
  if (hasAlreadyVoted.value) {
    // Try to find the receipt
    const myVotes = await VoteTrackerService.getMyVotes();
    const thisVote = myVotes.find(v => v.pollId === props.poll.id);
    if (thisVote) {
      // Could store receipt reference in vote record for easy lookup
    }
  }
});

watch(
  () => props.poll.id,
  async (pollId) => {
    selectedOption.value = '';
    selectedOptions.value = [];
    isSubmitting.value = false;
    hasAlreadyVoted.value = await VoteTrackerService.hasVoted(pollId);
  },
);

const submitVote = async () => {
  const picks = [...chosen.value];
  if (!picks.length || isSubmitting.value) return;
  if (isPollExpired(props.poll)) {
    const toast = await toastController.create({ message: ui("This poll has ended."), duration: 2500, color: 'medium' });
    await toast.present();
    return;
  }

  isSubmitting.value = true;
  const inviteCode = (props.inviteCode || '').trim();
  let inviteReservationId: string | null = null;
  let voteStoredOnChain = false;

  try {
    await PollService.flushPendingInviteCodeFinalizations();
    const deviceId = await VoteTrackerService.getDeviceId();

    // Private poll: require a valid, unused invite code
    if (props.requiresInviteCode) {
      if (!inviteCode) {
        const toast = await toastController.create({
          message: ui("An invite code is required to vote in this poll"),
          duration: 3000,
          color: 'danger'
        });
        await toast.present();
        return;
      }
    }

    // Double-check vote eligibility
    if (await VoteTrackerService.hasVoted(props.poll.id)) {
      const toast = await toastController.create({
        message: ui("You have already voted on this poll"),
        duration: 3000,
        color: 'danger'
      });
      await toast.present();
      hasAlreadyVoted.value = true;
      return;
    }

    // Ask backend (if available) to enforce one-vote-per-device
    const authorization = await AuditService.authorizeVote(props.poll.id, deviceId, !!(props.poll as any).requireLogin);
    if (!authorization.allowed) {
      if (authorization.requiresAuth) {
        const toast = await toastController.create({
          message: ui("Sign in is required before voting on this poll"),
          duration: 3000,
          color: 'warning'
        });
        await toast.present();
        AuditService.saveReturnUrl(router.currentRoute.value.fullPath);
        AuditService.startOAuthLogin('google');
        return;
      }
      const toast = await toastController.create({
        message: authorization.reason || 'This device has already voted on this poll (server)',
        duration: 3000,
        color: 'danger'
      });
      await toast.present();
      hasAlreadyVoted.value = authorization.reason?.includes('already') ?? false;
      return;
    }

    // Gather Sybil-resistance evidence for the poll's required tier (issuer cert
    // if held; solve vote PoW when required). Never blocks — falls back to Open.
    const evidence = await VoteTierService.gatherEvidence(props.poll as unknown as Poll);

    const vote: Vote = {
      pollId: props.poll.id,
      choice: picks.join(', '),
      optionIds: picks,
      ...evidence,
      timestamp: Date.now(),
      deviceId
    };

    if (props.requiresInviteCode && inviteCode) {
      inviteReservationId = await PollService.consumeInviteCode(props.poll.id, inviteCode);
    }

    // Add vote to blockchain
    const receipt = await chainStore.addVote(vote);
    voteStoredOnChain = true;
    // On the device now: remember it for "Results are in" before any network step.
    rememberVote(props.poll as Parameters<typeof rememberVote>[0], (props.poll.options as any[])
      .filter(o => typeof o !== 'string' && (picks.includes(o.text) || picks.includes(o.id)))
      .map(o => o.id as string));
    hasAlreadyVoted.value = true;
    try {
      await VoteTrackerService.recordVote(props.poll.id, receipt.blockIndex);
    } catch (recordError) {
      console.warn('Failed to persist local vote record after chain vote:', recordError);
    }

    celebrateVote();
    // Second argument: the option ids just chosen, so hosts can show the vote
    // immediately instead of racing the local store.
    emit('vote-submitted', receipt.verificationCode, [...(vote.optionIds ?? [])]);
    const pollIdForSync = props.poll.id;
    const reservationTokenForSync = authorization.reservationToken;
    const inviteCodeForSync = inviteCode;
    const inviteReservationIdForSync = inviteReservationId;
    const pollOptionsForSync = [...(props.poll.options as any[])];

    void (async () => {
      if (props.requiresInviteCode && inviteCodeForSync && inviteReservationIdForSync) {
        let finalized = false;
        for (let attempt = 0; attempt < 3 && !finalized; attempt += 1) {
          try {
            await PollService.finalizeInviteCode(pollIdForSync, inviteCodeForSync, inviteReservationIdForSync);
            finalized = true;
          } catch (finalizeError) {
            if (attempt === 2) {
              console.error('Failed to finalize invite code after chain vote:', finalizeError);
              PollService.queueInviteCodeFinalization(pollIdForSync, inviteCodeForSync, inviteReservationIdForSync);
            } else {
              await wait(300 * (attempt + 1));
            }
          }
        }
      }

      if (reservationTokenForSync) {
        try {
          const confirmedByBackend = await AuditService.confirmVote(
            pollIdForSync,
            deviceId,
            reservationTokenForSync,
            !!(props.poll as any).requireLogin,
          );
          if (!confirmedByBackend) {
            console.warn('Vote confirmation request failed after chain vote');
          }
        } catch (confirmError) {
          console.warn('Vote confirmation request failed after chain vote:', confirmError);
        }
      }

      try {
        const matchedIds = pollOptionsForSync
          .filter((o: any) => typeof o !== 'string' && o.id && (picks.includes(o.text) || picks.includes(o.id)))
          .map((o: any) => o.id as string);
        if (matchedIds.length) {
          await pollStore.voteOnPoll(pollIdForSync, matchedIds, props.poll);
        }
      } catch (gunErr) {
        console.warn('Gun poll count update failed:', gunErr);
      }
    })();

    if (!props.quiet) {
      const toast = await toastController.create({
        message: ui("Vote recorded. Network sync will continue in the background."),
        duration: 3000,
        color: 'success'
      });
      await toast.present();
    }
  } catch (error) {
    let releaseFailed = false;
    if (props.requiresInviteCode && inviteCode && inviteReservationId && !voteStoredOnChain) {
      try {
        await PollService.releaseInviteCode(props.poll.id, inviteCode, inviteReservationId);
      } catch (releaseError) {
        releaseFailed = true;
        console.error('Failed to release invite code reservation:', releaseError);
      }
    }
    console.error('Error submitting vote:', error);
    
    const toast = await toastController.create({
      message: releaseFailed
        ? 'Failed to submit vote and release the invite code reservation. Please contact the poll owner.'
        : 'Failed to submit vote',
      duration: releaseFailed ? 5000 : 3000,
      color: 'danger'
    });
    await toast.present();
  } finally {
    isSubmitting.value = false;
  }
};

const viewMyReceipt = () => {
  // Navigate to receipt lookup page
  // Could auto-fill if we stored receipt reference
  void router.push('/receipt');
};

// ─── Option Helpers ─────────────────────────────────────────────────────────

type RawOption = string | { id?: string; text?: string; votes?: number };

function tryParseOption(option: string): { text?: string } | null {
  try {
    const parsed = JSON.parse(option);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function getOptionLabel(option: RawOption, index: number): string {
  if (typeof option === 'string') {
    const parsed = option.trim().startsWith('{') ? tryParseOption(option) : null;
    if (parsed?.text) return parsed.text;
    return option;
  }
  return option.text || `[Option ${index + 1}]`;
}

function getOptionValue(option: RawOption): string {
  if (typeof option === 'string') {
    const parsed = option.trim().startsWith('{') ? tryParseOption(option) : null;
    if (parsed?.text) return parsed.text;
    return option;
  }
  return option.text || option.id || '';
}

function getOptionKey(option: RawOption, index: number): string {
  if (typeof option === 'string') {
    const parsed = option.trim().startsWith('{') ? tryParseOption(option) : null;
    if (parsed?.text) return `${index}-${parsed.text}`;
    return `${index}-${option}`;
  }
  return option.id || `${index}`;
}
</script>

<style scoped>
.multi-hint { margin: 0 0 6px; font-size: 13px; color: var(--app-text-muted); }
.voted-warning {
  padding: 16px;
  background: rgba(var(--ion-color-warning-rgb), 0.06);
  border-left: 4px solid var(--ion-color-warning);
  border-radius: 0 16px 16px 0;
  backdrop-filter: blur(16px) saturate(1.5);
  -webkit-backdrop-filter: blur(16px) saturate(1.5);
  border-top: 1px solid rgba(var(--ion-color-warning-rgb), 0.10);
  border-right: 1px solid rgba(var(--ion-color-warning-rgb), 0.08);
  border-bottom: 1px solid rgba(var(--ion-color-warning-rgb), 0.05);
  box-shadow: var(--glass-inner-glow);
}

.info-notice {
  padding: 12px;
  background: rgba(var(--ion-color-primary-rgb), 0.05);
  border: 1px solid rgba(var(--ion-color-primary-rgb), 0.10);
  border-top-color: rgba(var(--ion-color-primary-rgb), 0.16);
  border-radius: 14px;
  backdrop-filter: blur(12px) saturate(1.4);
  -webkit-backdrop-filter: blur(12px) saturate(1.4);
  color: var(--ion-color-primary);
  box-shadow: var(--glass-highlight);
}
</style>
