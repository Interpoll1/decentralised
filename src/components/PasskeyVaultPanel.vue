<template>
  <div v-if="supported" class="pv">
    <template v-if="mode === 'backup'">
      <div class="pv-head">
        <span class="pv-label">{{ $ui("Passkey backup") }}</span>
        <span class="pv-state" :class="{ ok: !!marker }">{{ marker ? $ui("Backed up") : $ui("Not set up") }}</span>
      </div>
      <p class="pv-note">{{ $ui("Lock this identity to a passkey (Face ID, fingerprint, Windows Hello, or a security key). If this browser's data is cleared, restore it with one tap — no phrase to type.") }}</p>
      <button class="pv-btn" :disabled="busy" @click="backup">
        {{ busy ? $ui("Waiting for passkey…") : marker ? $ui("Back up to another passkey") : $ui("Back up with a passkey") }}
      </button>
    </template>
    <template v-else>
      <button class="pv-btn primary" :disabled="busy" @click="restore">
        {{ busy ? $ui("Waiting for passkey…") : $ui("Restore with a passkey") }}
      </button>
    </template>
    <p v-if="error" class="pv-error">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { PasskeyVaultService } from '../services/passkeyVaultService';

const props = withDefaults(defineProps<{ mode?: 'backup' | 'restore' }>(), { mode: 'backup' });
const emit = defineEmits<{ (e: 'restored', publicKey: string): void }>();

const supported = PasskeyVaultService.isSupported();
const marker = ref(PasskeyVaultService.getMarker());
const busy = ref(false);
const error = ref('');

function message(e: any): string {
  if (e?.name === 'NotAllowedError') return 'The passkey prompt was cancelled or timed out.';
  return e?.message || 'Something went wrong with the passkey.';
}

async function backup() {
  busy.value = true; error.value = '';
  try { marker.value = await PasskeyVaultService.backup(); }
  catch (e) { error.value = message(e); }
  finally { busy.value = false; }
}

async function restore() {
  if (props.mode !== 'restore') return;
  busy.value = true; error.value = '';
  try { emit('restored', (await PasskeyVaultService.restore()).publicKey); }
  catch (e) { error.value = message(e); }
  finally { busy.value = false; }
}
</script>

<style scoped>
.pv { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; font-family: 'Inter', system-ui, sans-serif; }
.pv-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.pv-label { font-size: 13.5px; color: var(--app-text-muted); }
.pv-state { font-size: 12.5px; color: var(--app-warning); }
.pv-state.ok { color: var(--app-accent); }
.pv-note { margin: 0; font-size: 13px; line-height: 1.5; color: var(--app-text-muted); }
.pv-btn { font: inherit; font-size: 13.5px; font-weight: 500; padding: 8px 14px; border-radius: 6px; cursor: pointer; color: var(--app-text); background: var(--app-surface); border: 1px solid var(--app-border); align-self: flex-start; }
.pv-btn.primary { background: var(--app-accent); color: var(--app-on-accent); border-color: var(--app-accent); }
.pv-btn:hover { border-color: var(--app-accent); }
.pv-btn:disabled { opacity: 0.5; cursor: wait; }
.pv-error { margin: 0; font-size: 13px; color: var(--app-danger); }
</style>
