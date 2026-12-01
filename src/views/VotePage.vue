<template>
  <ion-page>
    <ion-content v-if="embed" class="embed-content">
      <div v-if="isLoading" class="flex flex-col items-center justify-center py-12"><ion-spinner></ion-spinner></div>
      <p v-else-if="displayPoll && forged" class="embed-missing">{{ $ui("This poll was changed by someone other than its author, so Echo hid it.") }}</p>
      <EmbedPoll v-else-if="displayPoll && !displayPoll.isPrivate" :poll="displayPoll" />
      <p v-else class="embed-missing">{{ $ui("Poll not found") }}</p>
    </ion-content>
    <template v-else>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button default-href="/home"></ion-back-button>
        </ion-buttons>
        <ion-title>{{ $ui("Cast Your Vote") }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <!-- Loading State -->
      <div v-if="isLoading" class="flex flex-col items-center justify-center py-12">
        <ion-spinner></ion-spinner>
        <p class="mt-4 text-gray-600">{{ $ui("Loading poll...") }}</p>
      </div>

      <!-- Error State -->
      <div v-else-if="!displayPoll" class="flex flex-col items-center justify-center py-12">
        <ion-icon :icon="alertCircle" size="large" color="danger"></ion-icon>
        <p class="mt-4 text-gray-600">{{ $ui("Poll not found") }}</p>
        <ion-button class="mt-4" @click="router.push('/home')"> {{ $ui("Go Back Home") }} </ion-button>
      </div>

      <!-- Vote Form -->
      <div v-else-if="forged" class="flex flex-col items-center justify-center py-12 text-center">
        <p>{{ $ui("This poll was changed by someone other than its author, so Echo hid it.") }}</p>
      </div>
      <div v-else-if="displayPoll">
        <div v-if="displayPoll.isPrivate" class="mb-4 space-y-2">
          <ion-item>
            <ion-label position="stacked">{{ $ui("Invite Code") }}</ion-label>
            <ion-input
              v-model="inviteCode"
              :placeholder="$ui('Enter your unique invite code')"
            ></ion-input>
          </ion-item>
        </div>

        <div v-if="pollEnded" class="flex flex-col items-center justify-center py-12">
          <p class="mt-4 text-gray-600">{{ $ui("This poll has ended.") }}</p>
          <ion-button class="mt-4" @click="router.replace({ path: `/results/${displayPoll.id}`, query: displayPoll.communityId ? { communityId: displayPoll.communityId } : undefined })"> {{ $ui("Results") }} </ion-button>
        </div>
        <VoteForm
          v-else
          :poll="displayPoll"
          :invite-code="inviteCode"
          :requires-invite-code="displayPoll.isPrivate"
          @vote-submitted="handleVoteSubmitted"
        />
      </div>
    </ion-content>
    </template>
  </ion-page>
</template>

<script setup lang="ts">
 import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonSpinner,
  IonButton,
  IonIcon,
  IonItem,
  IonLabel,
  IonInput
} from '@ionic/vue';
import { alertCircle } from 'ionicons/icons';
import { usePollStore } from '../stores/pollStore';
import VoteForm from '../components/VoteForm.vue';
import EmbedPoll from '../components/EmbedPoll.vue';
import { isEmbedMode } from '../utils/embed';
import { isPollExpired } from '../utils/pollExpiry';
import { isForgedPoll } from '../utils/authorship';
import { useChainStore } from '../stores/chainStore';
import { receiptPath } from '../utils/privateRoute';

const route = useRoute();
const router = useRouter();
const pollStore = usePollStore();
const chainStore = useChainStore();
const isLoading = ref(true);
const embed = isEmbedMode();
const pollEnded = computed(() => isPollExpired(displayPoll.value));
// Rewritten by someone other than the author (see utils/authorship): never render, never embed.
const forged = computed(() => isForgedPoll(displayPoll.value));
const inviteCode = ref<string>('');
const displayPoll = computed(() => {
  const pollId = route.params.pollId as string | undefined;
  if (!pollId) return null;
  return pollStore.currentPoll?.id === pollId ? pollStore.currentPoll : null;
});

async function loadVotePage() {
  isLoading.value = true;
  try {
    await chainStore.initialize();
    const pollId = route.params.pollId as string;
    inviteCode.value = (route.query.code as string | undefined) || '';
    const communityId = typeof route.query.communityId === 'string' ? route.query.communityId : undefined;
    await pollStore.selectPoll(pollId, communityId);
  } catch (error) {
    console.error('Error loading poll:', error);
  } finally {
    isLoading.value = false;
  }
}

watch(
  [() => route.params.pollId, () => route.query.code],
  () => {
    void loadVotePage();
  },
  { immediate: true },
);

const handleVoteSubmitted = (verificationCode: string) => {
  // Results first; the receipt link rides in history state, not the URL.
  const pollId = route.params.pollId as string;
  const communityId = typeof route.query.communityId === 'string' ? route.query.communityId : undefined;
  router.replace({
    path: `/results/${pollId}`,
    query: communityId ? { communityId } : undefined,
    state: { receiptPath: receiptPath(verificationCode) },
  });
};
</script>

<style scoped>
.embed-content { --background: var(--app-bg-base); }
.embed-missing { padding: 24px; text-align: center; color: var(--app-text-muted); }
</style>
