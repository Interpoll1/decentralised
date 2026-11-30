<template>
  <ion-card class="glass-card" :key="`chain-status-${chainStore.chainHead?.index || 0}`">
    <ion-card-header>
      <ion-card-title class="flex items-center justify-between">
        <span class="text-lg font-bold">{{ $ui("Chain Status") }}</span>
        <ion-badge
          :color="overallStatusColor"
          class="px-3 py-1 rounded-full text-[10px] uppercase tracking-wider"
          :key="`ws-${chainStore.isWebSocketConnected}-gun-${gunConnected}`"
        >
          {{ $ui(overallStatusLabel) }}
        </ion-badge>
      </ion-card-title>
    </ion-card-header>
    <ion-card-content>
      <div class="space-y-3">
        <div class="flex justify-between items-center">
          <span class="text-sm font-medium opacity-80">{{ $ui("Network Mode:") }}</span>
          <ion-badge color="primary"> {{ $ui("Hybrid P2P (WebSocket + Broadcast)") }} </ion-badge>
        </div>

        <div class="flex justify-between items-center">
          <span class="text-sm font-medium opacity-80">{{ $ui("WebSocket:") }}</span>
          <div class="flex items-center gap-2">
            <div
              class="w-2 h-2 rounded-full"
              :class="chainStore.isWebSocketConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'"
            ></div>
            <span class="text-xs font-semibold">
              {{ chainStore.isWebSocketConnected ? $ui("Connected") : $ui("Disconnected") }}
            </span>
          </div>
        </div>

        <div class="flex justify-between items-center">
          <span class="text-sm font-medium opacity-80">{{ $ui("GunDB:") }}</span>
          <div class="flex items-center gap-2">
            <div
              class="w-2 h-2 rounded-full"
              :class="gunConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'"
            ></div>
            <span class="text-xs font-semibold">
              {{ gunConnected ? $ui("Connected") : $ui("Disconnected") }}
            </span>
          </div>
        </div>

        <div class="flex justify-between items-center">
          <span class="text-sm font-medium opacity-80">{{ $ui("Chain Height:") }}</span>
          <ion-badge :color="chainStore.chainValid ? 'success' : 'danger'">
            {{ chainStore.latestBlock?.index ?? 0 }} {{ $ui("blocks") }} </ion-badge>
        </div>

        <div class="flex justify-between items-center">
          <span class="text-sm font-medium opacity-80">{{ $ui("Chain Valid:") }}</span>
          <ion-icon
            :icon="chainStore.chainValid ? checkmarkCircle : closeCircle"
            :color="chainStore.chainValid ? 'success' : 'danger'"
            size="large"
          ></ion-icon>
        </div>

        <div class="flex flex-col gap-1" v-if="chainStore.chainHead">
          <span class="text-sm font-medium opacity-80">{{ $ui("Latest Hash:") }}</span>
          <code class="text-[10px] font-mono opacity-70 bg-black/10 dark:bg-white/10 px-2 py-1 rounded break-all leading-relaxed select-all">
            {{ chainStore.chainHead.hash }}
          </code>
        </div>

        <div class="rounded p-3 mt-3 border border-primary/10 bg-primary/5">
          <p class="text-xs text-primary font-semibold"> {{ $ui("interpoll Network") }}<br/>
            <span class="opacity-70 font-normal">{{ $ui("Cross-Device · Cross-Browser · Persistent Storage") }}</span>
          </p>
        </div>

        <ion-button
          expand="block"
          size="small"
          @click="handleValidateChain"
          :disabled="chainStore.isValidating"
          class="font-bold ion-margin-top shadow-sm"
        >
          <ion-icon slot="start" :icon="shield"></ion-icon>
          {{ chainStore.isValidating ? $ui("Validating...") : $ui("Validate Chain") }}
        </ion-button>

        <p class="text-[10px] text-center opacity-40 mt-4 mb-1 uppercase tracking-tight">{{ $ui("Danger Zone") }}</p>
        <ion-button
          expand="block"
          size="small"
          color="danger"
          fill="outline"
          @click="handleResetChain"
          class="opacity-80 hover:opacity-100 font-semibold"
        >
          <ion-icon slot="start" :icon="warningOutline"></ion-icon> {{ $ui("Reset Local Chain") }} </ion-button>
      </div>
    </ion-card-content>
  </ion-card>
</template>

<script setup lang="ts">
import { ui } from "../i18n";
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue';
import {
  IonCard,
  IonCardHeader,
  IonCardTitle,
  IonCardContent,
  IonBadge,
  IonButton,
  IonIcon,
  alertController,
  toastController,
} from '@ionic/vue';
import { checkmarkCircle, closeCircle, shield, warningOutline } from 'ionicons/icons';
import { useChainStore } from '../stores/chainStore';
import { GunService } from '../services/gunService';

const chainStore = useChainStore();
const gunConnected = ref(false);
let pollInterval: ReturnType<typeof setInterval> | null = null;

const overallStatusColor = computed(() => {
  if (chainStore.isWebSocketConnected && gunConnected.value) return 'success';
  if (chainStore.isWebSocketConnected || gunConnected.value) return 'warning';
  return 'warning';
});

const overallStatusLabel = computed(() => {
  if (chainStore.isWebSocketConnected && gunConnected.value) return 'Online';
  if (chainStore.isWebSocketConnected) return 'WS Only';
  if (gunConnected.value) return 'Gun Only';
  return 'Offline';
});

function refreshGunStatus() {
  const stats = GunService.getPeerStats();
  gunConnected.value = stats.isConnected;
}

onMounted(() => {
  refreshGunStatus();
  pollInterval = setInterval(refreshGunStatus, 5000);
});

onUnmounted(() => {
  if (pollInterval) clearInterval(pollInterval);
});

const handleValidateChain = async () => {
  await chainStore.validateChain();
  await nextTick();
};

const handleResetChain = async () => {
  const alert = await alertController.create({
    header: ui("Reset Local Chain"),
    message:
      ui("This will clear all local blocks, votes, and receipts, then create a fresh genesis block. This cannot be undone."),
    buttons: [
      { text: ui("Cancel"), role: 'cancel' },
      {
        text: ui("Reset"),
        role: 'destructive',
        handler: async () => {
          await chainStore.resetChain();

          const toast = await toastController.create({
            message: ui('Chain reset locally'),
            duration: 2000,
            color: 'success',
          });
          await toast.present();
        },
      },
    ],
  });

  await alert.present();
};
</script>