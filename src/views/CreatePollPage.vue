<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <button class="back-btn" :aria-label="$ui('Back')" @click="router.back()">
            <svg viewBox="0 0 24 24" fill="none"><path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </ion-buttons>
        <ion-title>{{ $ui("Create Poll") }}</ion-title>
        <ion-buttons slot="end">
          <button class="submit-btn" @click="createPoll" :disabled="!isValid || isSubmitting">
            <div v-if="isSubmitting" class="btn-spinner"></div>
            {{ isSubmitting ? $ui("Posting…") : $ui("Post") }}
          </button>
          <HoneypotField v-model="gateHoneypot" />
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <DesktopPageShell>
      <div class="create-page">

        <div v-if="isSubmittingSlow" class="slow-banner">
          <ion-icon :icon="timeOutline"></ion-icon> {{ $ui("Still publishing to the network — this can take a few extra seconds on a slow relay.") }} </div>

        <div class="create-hero">
          <p class="hero-label">{{ $ui("New poll") }}</p>
          <h1 class="hero-title">{{ $ui("Ask your community") }}</h1>
          <p class="hero-sub">{{ $ui("Create a structured question with up to 10 options, optional vote verification, and privacy controls.") }}</p>
        </div>

        <div class="form-card">

          <!-- Community picker -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Community") }}</label>
            <button class="community-picker" @click="showCommunityPicker">
              <span class="picker-avatar-wrap" v-if="selectedCommunity">
                <span class="picker-mini-avatar" :class="avatarTone(selectedCommunity.id)">
                  {{ (selectedCommunity.displayName || selectedCommunity.name || 'C').charAt(0).toUpperCase() }}
                </span>
              </span>
              <span :class="selectedCommunity ? 'picker-selected' : 'picker-placeholder'">
                {{ selectedCommunity ? selectedCommunity.displayName : $ui("Select a community") }}
              </span>
              <ion-icon :icon="chevronDownOutline"></ion-icon>
            </button>
            <p v-if="selectedCommunity" class="field-sub">{{ selectedCommunity.id }}</p>
          </div>

          <CommunityPickerModal
            v-model="pickerOpen"
            :communities="joinedCommunities"
            :selected="selectedCommunity"
            :title="$ui('Post poll to…')"
            @pick="c => selectedCommunity = c"
          />

          <!-- Question -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Question") }} <span class="required">*</span></label>
            <div class="field-wrap">
              <input class="field-native" v-model="question" :placeholder="$ui('What would you like to ask?')" :maxlength="200" />
            </div>
            <p class="field-count">{{ question.length }}/200</p>
          </div>

          <!-- Description -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Description") }} <span class="optional">{{ $ui("optional") }}</span></label>
            <div class="field-wrap">
              <textarea class="field-native" v-model="description" :placeholder="$ui('Add more context to your poll…')" rows="3" :maxlength="500"></textarea>
            </div>
            <p class="field-count">{{ description.length }}/500</p>
          </div>

        </div>

        <!-- Options card -->
        <div class="form-card">
          <div class="card-section-label">
            <ion-icon :icon="listOutline"></ion-icon> {{ $ui("Poll Options") }} <span class="count-chip">{{ options.length }}/10</span>
          </div>

          <div class="template-row" role="group" :aria-label="$ui('Quick start')">
            <button v-for="t in POLL_TEMPLATES" :key="t.id" type="button" class="template-chip" :data-template="t.id" @click="applyTemplate(t.id)">{{ $ui(t.label) }}</button>
            <button type="button" class="template-chip template-chip--surprise" data-template="surprise" @click="applySurprise">🎲 {{ $ui("Surprise me") }}</button>
          </div>

          <div class="options-list">
            <div v-for="(option, index) in options" :key="option.id" class="option-row">
              <span class="option-num">{{ index + 1 }}</span>
              <div class="field-wrap flex1">
                <input class="field-native" :class="{ 'field-dup': duplicateOptionIds.has(option.id) }" v-model="options[index].text" :placeholder="formatUi('Option {p0}', { p0: index + 1 })" :maxlength="100" :aria-invalid="duplicateOptionIds.has(option.id)" />
              </div>
              <button v-if="options.length > 2" class="icon-btn danger" @click="removeOption(index)" :title="$ui('Remove')">
                <ion-icon :icon="closeCircleOutline"></ion-icon>
              </button>
            </div>
          </div>

          <p v-if="duplicateOptionIds.size > 0" class="dup-warning" role="alert">{{ $ui("Two options are the same. Make each option different before posting.") }}</p>

          <button class="add-option-btn" @click="addOption" :disabled="options.length >= 10">
            <svg viewBox="0 0 24 24" fill="none" width="15" height="15"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg> {{ $ui("Add Option") }} </button>
        </div>

        <!-- Settings card -->
        <div class="form-card">
          <div class="card-section-label">
            <ion-icon :icon="settingsOutline"></ion-icon> {{ $ui("Settings") }} </div>

          <!-- Duration -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Duration") }}</label>
            <div class="field-wrap select-wrap">
              <select class="field-native" v-model="duration">
                <option value="1">{{ $ui("1 Day") }}</option>
                <option value="3">{{ $ui("3 Days") }}</option>
                <option value="7">{{ $ui("7 Days") }}</option>
                <option value="14">{{ $ui("14 Days") }}</option>
                <option value="30">{{ $ui("30 Days") }}</option>
              </select>
              <svg class="select-chevron" viewBox="0 0 24 24" fill="none">
                <path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
          </div>

          <!-- Toggles -->
          <div class="toggle-row">
            <div>
              <div class="toggle-label">{{ $ui("Allow multiple choices") }}</div>
              <div class="toggle-sub">{{ $ui("Voters can select more than one option") }}</div>
            </div>
            <label class="toggle-switch">
              <input type="checkbox" v-model="allowMultipleChoices" />
              <span class="toggle-track"></span>
            </label>
          </div>

          <div class="toggle-row">
            <div>
              <div class="toggle-label">{{ $ui("Show results before voting") }}</div>
              <div class="toggle-sub">{{ $ui("Voters see the current results before casting a vote") }}</div>
            </div>
            <label class="toggle-switch">
              <input type="checkbox" v-model="showResultsBeforeVoting" />
              <span class="toggle-track"></span>
            </label>
          </div>

          <div class="toggle-row">
            <div>
              <div class="toggle-label">{{ $ui("Private poll") }}</div>
              <div class="toggle-sub">{{ $ui("Only people with an invite code can vote") }}</div>
            </div>
            <label class="toggle-switch">
              <input type="checkbox" v-model="isPrivate" />
              <span class="toggle-track"></span>
            </label>
          </div>

          <div v-if="isPrivate" class="info-box">
            <ion-icon :icon="lockClosedOutline"></ion-icon>
            <p>{{ $ui("Each invite code can be used once. You will receive the codes after creating the poll.") }}
              {{ $ui("Codes keep casual visitors out, but they're stored on the network where a technical person could find them, so don't rely on them for high-stakes votes.") }}</p>
          </div>

          <div v-if="isPrivate" class="field-group">
            <label class="field-label">{{ $ui("Number of invite codes") }}</label>
            <div class="field-wrap">
              <input class="field-native" type="number" v-model.number="inviteCodeCount" min="1" max="200" placeholder="20" />
            </div>
          </div>
        </div>

        <!-- Verification card -->
        <div class="form-card">
          <div class="card-section-label">
            <ion-icon :icon="shieldCheckmarkOutline"></ion-icon> {{ $ui("Vote Verification") }} </div>

          <div class="field-group">
            <label class="field-label">{{ $ui("Verification tier") }}</label>
            <div class="field-wrap select-wrap">
              <select class="field-native" v-model="requiredTier">
                <option value="open">{{ $ui("Open — anyone (no verification)") }}</option>
                <option value="pow">{{ $ui("Proof-of-work — costs each voter some CPU") }}</option>
                <option value="relay">{{ $ui("Relay-attested — one device / login") }}</option>
                <option value="issuer">{{ $ui("Verified identity — issuer-certified") }}</option>
              </select>
              <svg class="select-chevron" viewBox="0 0 24 24" fill="none">
                <path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
          </div>

          <div v-if="requiredTier !== 'open'" class="toggle-row">
            <div>
              <div class="toggle-label">{{ $ui("Exclude unverified votes from main result") }}</div>
              <div class="toggle-sub">{{ $ui("Unverified votes are still counted in a separate \"Open\" tally") }}</div>
            </div>
            <label class="toggle-switch">
              <input type="checkbox" v-model="gateSubTierVotes" />
              <span class="toggle-track"></span>
            </label>
          </div>

          <div v-if="requiredTier !== 'open'" class="info-box">
            <ion-icon :icon="informationCircleOutline"></ion-icon>
            <p>{{ $ui("Anyone can still vote without verifying — those votes appear in a separate \"Open\" result") }}{{ gateSubTierVotes ? $ui(", kept out of the main \"Verified\" tally") : $ui(" alongside the \"Verified\" tally") }}.</p>
          </div>
        </div>

      </div>
      </DesktopPageShell>
    </ion-content>
  </ion-page>
</template>

<style scoped>
ion-header::after { display: none !important; }
ion-toolbar { --border-width: 0 !important; }
ion-content { --background: transparent; }

:deep(.surface-card), :deep(.main-content), :deep(.page-layout) {
  background: transparent !important; box-shadow: none !important; border: none !important;
}

.back-btn {
  display: flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; background: none; border: none;
  border-radius: 50%; color: var(--app-text-muted); cursor: pointer;
  margin-left: 4px; transition: color 160ms ease;
}
.back-btn:hover { color: var(--app-text); }
.back-btn svg { width: 22px; height: 22px; }

.submit-btn {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 7px 18px; border-radius: 999px; border: none;
  background: var(--app-accent) !important; color: var(--app-on-accent) !important;
  font-size: 13.5px; font-weight: 700; cursor: pointer;
  box-shadow: 0 0 14px rgba(var(--app-accent-rgb), .3);
  transition: opacity 160ms, transform 160ms; margin-right: 8px;
}
.submit-btn:hover:not(:disabled) { opacity: .9; transform: translateY(-1px); }
/* Primary action: keep the compact look but give it a ~44px tap area. */
.submit-btn { position: relative; }
.submit-btn::after { content: ''; position: absolute; inset: -8px -4px; }
.submit-btn:disabled { opacity: .45; cursor: not-allowed; }

.btn-spinner { width: 15px; height: 15px; border: 2px solid rgba(255,255,255,.3); border-top-color: #fff; border-radius: 50%; animation: spin .7s linear infinite; flex-shrink: 0; }
@keyframes spin { to { transform: rotate(360deg); } }

.create-page { max-width: 720px; margin: 0 auto; padding: 20px 16px 60px; display: flex; flex-direction: column; gap: 16px; }

.slow-banner { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 12px; background: rgba(251,191,36,.1); border: 1px solid rgba(251,191,36,.28); color: var(--app-warning); font-size: 13px; line-height: 1.5; }
.slow-banner ion-icon { font-size: 16px; flex-shrink: 0; }

.create-hero { padding-top: 4px; }
.hero-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--app-ink); margin: 0 0 8px; }
.hero-title {
  margin: 0 0 8px; font-size: 26px; font-weight: 800; letter-spacing: -.03em; line-height: 1.2;
  background: linear-gradient(135deg, var(--app-text) 60%, rgba(var(--app-ink-rgb),.85));
  -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
}
.hero-sub { margin: 0; font-size: 13.5px; color: var(--app-text-muted); line-height: 1.6; }

.form-card { border-radius: 20px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.09); padding: 20px 22px; display: flex; flex-direction: column; gap: 16px; }

.card-section-label { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--app-text-subtle); }
.card-section-label ion-icon { font-size: 15px; }
.count-chip { margin-left: auto; padding: 2px 8px; border-radius: 999px; background: rgba(var(--app-ink-rgb),.12); color: var(--app-ink); border: 1px solid rgba(var(--app-ink-rgb),.22); font-size: 11px; font-weight: 700; }

.field-group { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--app-text-subtle); }
.field-sub { font-size: 11.5px; color: var(--app-text-subtle); margin: 0; }
.required { color: var(--app-danger); }
.optional { font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 11px; color: var(--app-text-subtle); }
.field-wrap { border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); overflow: hidden; transition: border-color 180ms, box-shadow 180ms; position: relative; }
.field-wrap.flex1 { flex: 1; }
.field-wrap:focus-within { border-color: rgba(var(--app-ink-rgb),.5); box-shadow: 0 0 0 3px rgba(var(--app-ink-rgb),.1); }
.field-native { width: 100%; background: transparent; border: none; outline: none; padding: 12px 14px; font-size: 14px; font-family: inherit; color: var(--ion-text-color); -webkit-appearance: none; appearance: none; resize: none; }
.field-native::placeholder { color: var(--app-text-subtle); }
.select-wrap { display: flex; align-items: center; }
.select-wrap .field-native { padding-right: 36px; cursor: pointer; }
.select-chevron { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; color: var(--app-text-subtle); pointer-events: none; }
.field-native option { background: #242424; color: #fff; }
.field-count { font-size: 11px; color: var(--app-text-subtle); text-align: right; margin: 0; }

.community-picker { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); cursor: pointer; transition: border-color 180ms, box-shadow 180ms; }
.community-picker:hover { border-color: rgba(var(--app-ink-rgb),.4); }
.community-picker ion-icon { color: var(--app-text-subtle); font-size: 16px; flex-shrink: 0; margin-left: auto; }
.picker-avatar-wrap { flex-shrink: 0; }
.picker-mini-avatar { width: 28px; height: 28px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: #fff; }
.tone-violet { background: var(--app-accent); }
.tone-blue   { background: linear-gradient(135deg,#3b82f6,var(--app-ink)); }
.tone-teal   { background: linear-gradient(135deg,#14b8a6,#3b82f6); }
.tone-amber  { background: linear-gradient(135deg,#f59e0b,#ef4444); }
.tone-rose   { background: linear-gradient(135deg,#ec4899,var(--app-ink)); }
.picker-selected { font-size: 14px; font-weight: 600; color: var(--app-text); flex: 1; text-align: left; }
.picker-placeholder { font-size: 14px; color: var(--app-text-subtle); flex: 1; text-align: left; }

.field-native.field-dup { outline: 2px solid var(--ion-color-danger, #e5484d); outline-offset: -2px; border-radius: 8px; }
.dup-warning { margin: 8px 0 0; font-size: 13px; color: var(--ion-color-danger, #e5484d); }
.options-list { display: flex; flex-direction: column; gap: 8px; }
.option-row { display: flex; align-items: center; gap: 10px; }
.option-num { width: 24px; height: 24px; border-radius: 50%; background: rgba(var(--app-ink-rgb),.12); color: var(--app-ink); font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.add-option-btn { display: inline-flex; align-items: center; gap: 7px; padding: 9px 16px; border-radius: 999px; border: 1px dashed rgba(var(--app-ink-rgb),.35); background: rgba(var(--app-ink-rgb),.06); color: var(--app-ink); font-size: 13px; font-weight: 700; cursor: pointer; transition: all 160ms; width: fit-content; }
.add-option-btn:hover:not(:disabled) { background: rgba(var(--app-ink-rgb),.12); border-color: rgba(var(--app-ink-rgb),.5); }
.add-option-btn:disabled { opacity: .35; cursor: not-allowed; }

.icon-btn { width: 32px; height: 32px; border-radius: 50%; border: none; background: rgba(255,255,255,.06); color: var(--app-text-muted); display: flex; align-items: center; justify-content: center; font-size: 16px; cursor: pointer; flex-shrink: 0; transition: background 160ms; }
.icon-btn.danger { background: rgba(239,68,68,.1); color: var(--app-danger); }
.icon-btn.danger:hover { background: rgba(239,68,68,.2); }

.toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.05); }
.toggle-row:last-child { border-bottom: none; }
.toggle-label { font-size: 13.5px; font-weight: 600; color: var(--app-text); }
.toggle-sub { font-size: 12px; color: var(--app-text-muted); margin-top: 2px; }
.toggle-switch { position: relative; width: 44px; height: 26px; flex-shrink: 0; }
.toggle-switch input { opacity: 0; width: 0; height: 0; }
.toggle-track { position: absolute; inset: 0; border-radius: 999px; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.1); cursor: pointer; transition: background 200ms; }
.toggle-switch input:checked + .toggle-track { background: #e6e6e6; border-color: var(--app-ink); }
.toggle-track::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.3); transition: transform 200ms; }
.toggle-switch input:checked + .toggle-track::after { transform: translateX(18px); }

.info-box { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: 12px; background: rgba(var(--app-ink-rgb),.07); border: 1px solid rgba(var(--app-ink-rgb),.18); color: var(--app-ink); font-size: 13px; line-height: 1.5; }
.info-box ion-icon { font-size: 16px; flex-shrink: 0; margin-top: 1px; }
.info-box p { margin: 0; }

@media (max-width: 576px) {
  .form-card { padding: 16px; }
  .hero-title { font-size: 22px; }
  .create-page { padding: 16px 12px 60px; }
}
.template-row { display: flex; gap: 6px; overflow-x: auto; padding: 2px 0 12px; scrollbar-width: none; }
.template-row::-webkit-scrollbar { display: none; }
.template-chip {
  flex-shrink: 0; min-height: 36px; padding: 0 12px; border-radius: 999px; cursor: pointer; white-space: nowrap;
  border: 1px solid var(--app-border-strong); background: transparent; color: var(--app-text); font: inherit; font-size: 13px; font-weight: 600;
}
.template-chip:hover { border-color: var(--app-accent); }
.template-chip--surprise { border-color: rgba(var(--app-accent-rgb), 0.5); color: var(--app-accent); }
</style>

<script setup lang="ts">
import { rememberVote } from '../utils/resultsRecap';
import { ui, formatUi, currentLanguage } from "../i18n";
import { POLL_TEMPLATES, weekdayNames, pickSurprise } from "../utils/pollTemplates";
import { sharedPollDraft } from "../utils/sharedDraft";
import { awardSticker } from '../services/stickerService';
import { ref, computed, watch, onMounted } from 'vue';
import DesktopPageShell from '../components/DesktopPageShell.vue';
import { useRoute, useRouter } from 'vue-router';

// Accept communityId from both /community/:id/create-poll route params
// and legacy ?communityId query usage
const props = defineProps<{ communityId?: string }>();
import { IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonIcon, alertController, toastController } from '@ionic/vue';
import CommunityPickerModal from '../components/CommunityPickerModal.vue';
import HoneypotField from '../components/HoneypotField.vue';
import { useHumanGate } from '../composables/useHumanGate';
import { chevronDownOutline, closeCircleOutline, timeOutline, listOutline, settingsOutline, shieldCheckmarkOutline, lockClosedOutline, informationCircleOutline } from 'ionicons/icons';
import { useCommunityStore } from '../stores/communityStore';
import { usePollStore } from '../stores/pollStore';
import { Community } from '../services/communityService';
import { checkContent, checkOption } from '../utils/contentGuard';

const TONES = ['tone-violet', 'tone-blue', 'tone-teal', 'tone-amber', 'tone-rose'];
function avatarTone(id: string) {
  const code = id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return TONES[code % TONES.length];
}

const POLL_DEBUG_KEY = 'interpoll_poll_debug';
type PollDebugCategory = 'create' | 'writes' | 'index' | 'ui' | 'all';

function getPollDebugCategories(): Set<string> {
  try {
    const raw = window.localStorage.getItem(POLL_DEBUG_KEY);
    if (!raw) return new Set();
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true') return new Set(['all']);
    return new Set(
      normalized
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function isPollDebugEnabled(category: PollDebugCategory): boolean {
  const categories = getPollDebugCategories();
  return categories.has('all') || categories.has(category);
}

function logPollDebug(category: PollDebugCategory, message: string, meta?: Record<string, unknown>) {
  if (!isPollDebugEnabled(category)) return;
  const prefix = `[PollCreateDebug:${category}]`;
  if (meta) {
    console.log(prefix, message, meta);
    return;
  }
  console.log(prefix, message);
}

const router = useRouter();
const route = useRoute();
const communityStore = useCommunityStore();
const pollStore = usePollStore();
type PollOptionDraft = { id: string; text: string };

function createOptionDraft(text = ''): PollOptionDraft {
  return { id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, text };
}

// ── Quick-start templates ──
async function confirmReplaceOptions(includeQuestion = false): Promise<boolean> {
  const typed = options.value.some(o => o.text.trim()) || (includeQuestion && !!question.value.trim());
  if (!typed) return true;
  const alert = await alertController.create({
    header: ui('Replace your options?'),
    message: ui('This template will replace the options you have typed.'),
    buttons: [{ text: ui('Cancel'), role: 'cancel' }, { text: ui('Replace'), role: 'confirm' }],
  });
  await alert.present();
  const { role } = await alert.onDidDismiss();
  return role === 'confirm';
}
async function applyTemplate(id: string) {
  const template = POLL_TEMPLATES.find(t => t.id === id);
  if (!template || !(await confirmReplaceOptions())) return;
  const texts = id === 'days' ? weekdayNames(currentLanguage.value) : template.options().map(t => ui(t));
  options.value = texts.slice(0, 10).map(t => createOptionDraft(t));
}
let lastSurprise: string | null = null;
async function applySurprise() {
  if (!(await confirmReplaceOptions(true))) return;
  const pick = pickSurprise(lastSurprise);
  lastSurprise = pick.question;
  question.value = ui(pick.question);
  options.value = pick.options.map(t => createOptionDraft(ui(t)));
}

const selectedCommunity = ref<Community | null>(null);
const pickerOpen = ref(false);
const question = ref('');
const options = ref<PollOptionDraft[]>([createOptionDraft(), createOptionDraft()]);
const duration = ref('7');
const allowMultipleChoices = ref(false);
const showResultsBeforeVoting = ref(false);
const description = ref('');
const isPrivate = ref(false);
const inviteCodeCount = ref(20);
// Sybil-resistance policy: which tier a vote must reach to count as "Verified",
// and whether sub-tier votes are excluded from the main tally (gate) or shown
// in a separate "Open" track (separate).
const requiredTier = ref<'open' | 'pow' | 'relay' | 'issuer'>('open');
const gateSubTierVotes = ref(false);
const isSubmitting = ref(false);
const isSubmittingSlow = ref(false);
let submitSlowTimer: ReturnType<typeof setTimeout> | null = null;

watch(isSubmitting, (submitting) => {
  if (submitSlowTimer) {
    clearTimeout(submitSlowTimer);
    submitSlowTimer = null;
  }
  isSubmittingSlow.value = false;
  if (submitting) {
    submitSlowTimer = setTimeout(() => {
      isSubmittingSlow.value = true;
    }, 3000);
  }
});

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeOption(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

// Options whose normalized text matches an earlier option. Polls can't be
// edited after publishing, so a duplicate would leave the poll stuck.
const duplicateOptionIds = computed(() => {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const opt of options.value) {
    const key = normalizeOption(opt.text);
    if (!key) continue;
    if (seen.has(key)) dups.add(opt.id);
    else seen.add(key);
  }
  return dups;
});

const isValid = computed(() => {
  return (
    duplicateOptionIds.value.size === 0 &&
    selectedCommunity.value !== null &&
    question.value.trim().length > 0 &&
    options.value.filter(opt => opt.text.trim().length > 0).length >= 2
  );
});

const joinedCommunities = computed(() => {
  const joined = communityStore.communities.filter(c => communityStore.isJoined(c.id));
  return joined.length > 0 ? joined : communityStore.communities;
});

async function showCommunityPicker() {
  if (communityStore.communities.length === 0) {
    const toast = await toastController.create({
      message: ui("Loading communities, please wait…"),
      duration: 2000,
      color: 'medium',
    });
    await toast.present();
    return;
  }
  pickerOpen.value = true;
}

function addOption() {
  if (options.value.length < 10) {
    options.value.push(createOptionDraft());
  }
}

function resetForm() {
  gateReset();
  question.value = '';
  options.value = [createOptionDraft(), createOptionDraft()];
  duration.value = '7';
  allowMultipleChoices.value = false;
  showResultsBeforeVoting.value = false;
  description.value = '';
  isPrivate.value = false;
  inviteCodeCount.value = 20;
}

function removeOption(index: number) {
  if (options.value.length > 2) {
    options.value.splice(index, 1);
  }
}

const { honeypot: gateHoneypot, check: gateCheck, reset: gateReset } = useHumanGate('poll');

async function createPoll() {
  const submitStartedAt = performance.now();
  if (isSubmitting.value) return;
  const verdict = gateCheck();
  if (verdict === 'silent') { await router.replace('/home'); return; } // honeypot: give a bot no signal
  if (verdict) {
    (await toastController.create({ message: verdict, duration: 2500, color: 'warning' })).present();
    return;
  }
  if (!isValid.value) {
    logPollDebug('ui', 'Submit blocked: invalid form', {
      hasCommunity: selectedCommunity.value !== null,
      questionLength: question.value.trim().length,
      validOptionCount: options.value.filter(opt => opt.text.trim().length > 0).length,
    });
    const toast = await toastController.create({
      message: duplicateOptionIds.value.size > 0
        ? ui("Two options are the same. Make each option different before posting.")
        : ui("Please select a community, add a question, and provide at least two options."),
      duration: 2500,
      color: 'warning',
    });
    await toast.present();
    return;
  }

  try {
    isSubmitting.value = true;
    // Auto-join community if user selected from fallback list (not yet joined)
    const selectedCommunityId = selectedCommunity.value?.id;
    if (selectedCommunityId && !communityStore.isJoined(selectedCommunityId)) {
      await communityStore.joinCommunity(selectedCommunityId);
    }

    // Spam check — question
    const qCheck = checkContent(question.value.trim(), 'title');
    if (!qCheck.ok) {
      const toast = await toastController.create({ message: formatUi("Question: {p0}", { p0: qCheck.reason }), duration: 2500, color: 'warning' });
      await toast.present();
      isSubmitting.value = false;
      return;
    }

    // Spam check — each option
    const validOptions = options.value.map(opt => opt.text.trim()).filter(opt => opt.length > 0);
    for (const opt of validOptions) {
      const oCheck = checkOption(opt);
      if (!oCheck.ok) {
        const toast = await toastController.create({ message: formatUi("Option \"{p0}\": {p1}", { p0: opt.slice(0, 20), p1: oCheck.reason }), duration: 2500, color: 'warning' });
        await toast.present();
        isSubmitting.value = false;
        return;
      }
    }
    logPollDebug('ui', 'Prepared poll payload', {
      validOptionsCount: validOptions.length,
      hasDescription: Boolean(description.value.trim()),
      inviteCodeCount: inviteCodeCount.value,
    });

    // Create poll using pollStore
    const poll = await pollStore.createPoll({
      communityId: selectedCommunity.value!.id,
      question: question.value.trim(),
      description: description.value.trim(),
      options: validOptions,
      durationDays: parseInt(duration.value),
      allowMultipleChoices: allowMultipleChoices.value,
      showResultsBeforeVoting: showResultsBeforeVoting.value,
      requireLogin: false,
      isPrivate: isPrivate.value,
      inviteCodeCount: inviteCodeCount.value,
      voteTrustPolicy: requiredTier.value === 'open'
        ? undefined
        : { requiredTier: requiredTier.value, mode: gateSubTierVotes.value ? 'gate' : 'separate' },
    });
    logPollDebug('ui', 'pollStore.createPoll resolved', {
      pollId: poll.id,
      durationMs: Math.round(performance.now() - submitStartedAt),
    });
    awardSticker('asker');
    // Hear how your own poll ended, even if you don't vote in it.
    rememberVote(poll, []);

    // If private, copy a ready-to-share invite link and show codes
    if (isPrivate.value && (poll as any).inviteCodes?.length) {
      const codes = (poll as any).inviteCodes as string[];
      const buildVoteLink = (code: string) => {
        const routeLocation = router.resolve({
          path: `/vote/${poll.id}`,
          query: { code, communityId: poll.communityId },
        });
        return `${window.location.origin}${routeLocation.href}`;
      };
      const sampleLink = buildVoteLink(codes[0]);

      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(sampleLink);
        }
        const toast = await toastController.create({
          message: ui("Private poll link copied to clipboard"),
          duration: 2500,
          color: 'success'
        });
        await toast.present();
      } catch (e) {
        const toast = await toastController.create({
          message: formatUi("Private poll link: {p0}", { p0: sampleLink }),
          duration: 4000,
          color: 'medium'
        });
        await toast.present();
      }

      // Show full code list with statuses and copy-all option
      const codesList = `<pre style="text-align:left;white-space:pre-wrap;margin:0">${codes
        .map((c) => `${escapeHtml(c)} — unused`)
        .join('\n')}</pre>`;
      const linksList = codes.map((code) => buildVoteLink(code)).join('\n');

      const alert = await alertController.create({
        header: ui("Invite Codes"),
        message: codesList,
        buttons: [
          {
            text: ui("Copy all links"),
            handler: async () => {
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(linksList);
              }
            },
          },
          {
            text: ui("Close"),
            role: 'cancel',
          },
        ],
      });

      await alert.present();
    } else if (poll.relayConfirmed === false) {
      const toast = await toastController.create({
        message: ui("Poll saved — the relay hasn't confirmed it yet, so publishing will keep retrying in the background."),
        duration: 4000,
        color: 'warning'
      });
      await toast.present();
    } else {
      const toast = await toastController.create({
        message: ui("Poll created successfully"),
        duration: 2000,
        color: 'success'
      });
      await toast.present();
    }

    const communityId = selectedCommunity.value?.id;
    resetForm();

    // Navigate to poll detail for private polls (so author can manage invite codes),
    // or community page for public polls. Replace so Back doesn't return to a
    // consumed form where a second tap would create a duplicate poll.
    // Public polls open on the poll itself with a share prompt: the moment
    // someone posts a question is when they most want to send it around.
    if (poll.isPrivate) {
      await router.replace(`/community/${communityId}/poll/${poll.id}`);
    } else {
      await router.replace({ path: `/community/${communityId}/poll/${poll.id}`, state: { justCreated: true } });
    }
  } catch (error) {
    logPollDebug('ui', 'Submit failed', {
      error: error instanceof Error ? error.message : String(error),
      durationMs: Math.round(performance.now() - submitStartedAt),
    });
    console.error('Error creating poll:', error);
    
    const toast = await toastController.create({
      message: formatUi("Failed to create poll: {p0}", { p0: error instanceof Error ? error.message : String(error) }),
      duration: 4000,
      color: 'danger'
    });
    await toast.present();
  } finally {
    logPollDebug('ui', 'Submit finished', {
      isSubmittingBeforeReset: isSubmitting.value,
      durationMs: Math.round(performance.now() - submitStartedAt),
    });
    isSubmitting.value = false;
  }
}

watch(
  [() => props.communityId, () => route.query.communityId, () => communityStore.communities.length],
  ([paramId, queryId]) => {
    // Prefer route param (/community/:id/create-poll), fall back to ?communityId query
    const communityId = (typeof paramId === 'string' && paramId)
      || (typeof queryId === 'string' && queryId)
      || '';
    if (!communityId) {
      selectedCommunity.value = null;
      return;
    }
    const community = communityStore.communities.find(c => c.id === communityId) || null;
    selectedCommunity.value = community;
  },
  { immediate: true },
);

// Ensure communities load when navigating directly to this page —
// the watcher above re-fires automatically when .length changes.
onMounted(async () => {
  // Arrived from another app's share sheet (manifest share_target): start the poll from it.
  const shared = sharedPollDraft(route.query as Record<string, unknown>);
  if (shared && !question.value.trim()) {
    question.value = shared.question;
    if (!description.value.trim()) description.value = shared.description;
  }
  if (communityStore.communities.length === 0) {
    await communityStore.loadCommunities();
  }
  if (joinedCommunities.value.length === 0 && communityStore.communities.length > 0) {
    await communityStore.syncJoinedPrivateCommunitiesFromKeys().catch(() => {});
  }
});
</script>