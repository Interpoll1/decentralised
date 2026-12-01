<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <button class="back-btn" :aria-label="$ui('Back')" @click="router.back()">
            <svg viewBox="0 0 24 24" fill="none"><path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </ion-buttons>
        <ion-title>{{ $ui("Create Post") }}</ion-title>
        <ion-buttons slot="end">
          <button class="submit-btn" @click="submitPost" :disabled="!canSubmit || isSubmitting">
            <div v-if="isSubmitting" class="btn-spinner"></div>
            {{ isSubmitting ? $ui("Posting…") : $ui("Post") }}
          </button>
          <HoneypotField v-model="gateHoneypot" />
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="create-page">

        <div v-if="isSubmittingSlow" class="slow-banner">
          <ion-icon :icon="timeOutline"></ion-icon> {{ $ui("Still publishing to the network — this can take a few extra seconds on a slow relay.") }} </div>

        <div class="create-hero">
          <p class="hero-label">{{ $ui("New post") }}</p>
          <h1 class="hero-title">{{ $ui("Publish to your community") }}</h1>
          <p class="hero-sub">{{ $ui("Draft a post with a clear title, optional context, and an image preview before broadcasting it to peers.") }}</p>
        </div>

        <div class="form-card">

          <!-- Community -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Community") }}</label>
            <button class="community-picker" @click="pickerOpen = true">
              <span v-if="selectedCommunityObj" class="picker-avatar-wrap">
                <span class="picker-mini-avatar" :class="avatarTone(selectedCommunityObj.id)">
                  {{ (selectedCommunityObj.displayName || selectedCommunityObj.name || 'C').charAt(0).toUpperCase() }}
                </span>
              </span>
              <span :class="selectedCommunityObj ? 'picker-selected' : 'picker-placeholder'">
                {{ selectedCommunityObj ? selectedCommunityObj.displayName : $ui("Select a community") }}
              </span>
              <ion-icon :icon="chevronDownOutline"></ion-icon>
            </button>
            <p v-if="selectedCommunityObj" class="field-sub">{{ selectedCommunityObj.id }}</p>
          </div>

          <CommunityPickerModal
            v-model="pickerOpen"
            :communities="joinedCommunities"
            :selected="selectedCommunityObj"
            :title="$ui('Post to…')"
            @pick="c => { selectedCommunity = c.id; selectedCommunityObj = c }"
          />

          <!-- Title -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Title") }} <span class="required">*</span></label>
            <div class="field-wrap">
              <input class="field-native" v-model="title" type="text" :placeholder="$ui('An interesting title…')" :maxlength="300" />
            </div>
            <p class="field-count">{{ title.length }}/300</p>
          </div>

          <!-- Content -->
          <div class="field-group">
            <label class="field-label">{{ $ui("Text") }} <span class="optional">{{ $ui("optional") }}</span></label>
            <div class="field-wrap">
              <textarea class="field-native" v-model="content" :placeholder="$ui('What\'s on your mind?')" :maxlength="10000" rows="6"></textarea>
            </div>
            <p class="field-count">{{ content.length }}/10,000</p>
          </div>

          <!-- Image -->
          <div class="media-section">
            <div class="media-header">
              <div class="media-header-left">
                <div class="media-icon-wrap img-icon"><ion-icon :icon="imageOutline"></ion-icon></div>
                <div>
                  <p class="media-title">{{ $ui("Images") }} <span class="optional">{{ $ui("optional · up to") }} {{ MAX_IMAGES }}</span></p>
                  <p class="media-sub">{{ $ui("Originals stay at full quality on your device") }}</p>
                </div>
              </div>
              <button v-if="images.length < MAX_IMAGES" class="pill-btn accent-sm" @click="selectImage">
                <ion-icon :icon="imageOutline"></ion-icon> {{ images.length ? `Add more (${images.length}/${MAX_IMAGES})` : $ui("Add Images") }}
              </button>
            </div>
            <div v-if="images.length" class="preview-grid">
              <div v-for="(img, i) in images" :key="img.preview" class="preview-wrap">
                <img :src="img.preview" class="image-preview" :alt="title" />
                <button class="remove-btn" @click="removeImage(i)" :title="$ui('Remove')">
                  <ion-icon :icon="closeCircle"></ion-icon>
                </button>
                <div class="image-badges">
                  <span class="img-badge">{{ sizeLabel(img.file) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Video -->
          <div class="media-section">
            <div class="media-header clickable" @click="showVideoSection = !showVideoSection">
              <div class="media-header-left">
                <div class="media-icon-wrap vid-icon"><ion-icon :icon="videocamOutline"></ion-icon></div>
                <div>
                  <p class="media-title">{{ $ui("Video") }} <span class="optional">{{ $ui("optional") }}</span></p>
                  <p class="media-sub">{{ $ui("Compressed in-browser, uploaded to IPFS via Filebase · max 30 MB") }}</p>
                </div>
              </div>
              <button class="chevron-btn" type="button">
                <ion-icon :icon="showVideoSection ? chevronUpOutline : chevronDownOutline"></ion-icon>
              </button>
            </div>
            <div v-if="showVideoSection" class="video-body">
              <VideoUploader @uploaded="onVideoUploaded" @cleared="onVideoCleared" />
              <div v-if="videoCID" class="video-attached">
                <ion-icon :icon="videocamOutline"></ion-icon>
                <span>{{ $ui("Video attached ·") }} {{ (videoSize / 1024 / 1024).toFixed(1) }} {{ $ui("MB ·") }} {{ Math.round(videoDuration) }}s</span>
              </div>
            </div>
          </div>

          <!-- Image info -->
          <div v-if="images.length" class="info-box">
            <ion-icon :icon="informationCircle"></ion-icon>
            <p>{{ $ui("Image is kept at its original resolution and quality on your device. A sharp preview (up to 900 px) is synced over GunDB so other peers can see it in the feed.") }}</p>
          </div>

        </div>
      </div>

      <input ref="fileInput" type="file" accept="image/*" multiple class="hidden-input" @change="handleImageSelect" />
    </ion-content>
  </ion-page>
</template>

<style scoped>
ion-header::after { display: none !important; }
ion-toolbar { --border-width: 0 !important; }
ion-content { --background: transparent; }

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

.btn-spinner {
  width: 15px; height: 15px;
  border: 2px solid currentColor; border-top-color: transparent; opacity: .8;
  border-radius: 50%; animation: spin .7s linear infinite; flex-shrink: 0;
}
@keyframes spin { to { transform: rotate(360deg); } }

.create-page { max-width: 720px; margin: 0 auto; padding: 20px 16px 60px; display: flex; flex-direction: column; gap: 20px; }

.slow-banner {
  display: flex; align-items: center; gap: 10px;
  padding: 11px 14px; border-radius: 12px;
  background: rgba(251,191,36,.1); border: 1px solid rgba(251,191,36,.28);
  color: var(--app-warning); font-size: 13px; line-height: 1.5;
}
.slow-banner ion-icon { font-size: 16px; flex-shrink: 0; }

.create-hero { padding-top: 4px; }
.hero-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--app-ink); margin: 0 0 8px; }
.hero-title {
  margin: 0 0 8px; font-size: 26px; font-weight: 800; letter-spacing: -.03em; line-height: 1.2;
  background: linear-gradient(135deg, var(--app-text) 60%, rgba(var(--app-ink-rgb),.85));
  -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
}
.hero-sub { margin: 0; font-size: 13.5px; color: var(--app-text-muted); line-height: 1.6; max-width: 580px; }

.form-card { border-radius: 20px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.09); padding: 22px; display: flex; flex-direction: column; gap: 18px; }

.field-group { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--app-text-subtle); }
.required { color: var(--app-danger); }
.optional { font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 11px; color: var(--app-text-subtle); }
.field-wrap { border-radius: 14px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); overflow: hidden; transition: border-color 180ms, box-shadow 180ms; position: relative; }
.field-wrap:focus-within { border-color: rgba(var(--app-ink-rgb),.5); box-shadow: 0 0 0 3px rgba(var(--app-ink-rgb),.1); }
.field-native { width: 100%; background: transparent; border: none; outline: none; padding: 13px 14px; font-size: 14.5px; font-family: inherit; color: var(--ion-text-color); -webkit-appearance: none; appearance: none; resize: none; }
.field-native::placeholder { color: var(--app-text-subtle); }
.community-picker { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); cursor: pointer; transition: border-color 180ms, box-shadow 180ms; }
.community-picker:hover { border-color: rgba(var(--app-ink-rgb),.4); }
.community-picker ion-icon { color: var(--app-text-subtle); font-size: 16px; flex-shrink: 0; margin-left: auto; }
.picker-avatar-wrap { flex-shrink: 0; }
.picker-mini-avatar { width: 28px; height: 28px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: #fff; }
.picker-selected { font-size: 14px; font-weight: 600; color: var(--app-text); flex: 1; text-align: left; }
.picker-placeholder { font-size: 14px; color: var(--app-text-subtle); flex: 1; text-align: left; }
.field-sub { margin: 4px 0 0; font-size: 11px; color: var(--app-text-subtle); padding: 0 2px; }
.tone-violet { background: var(--app-accent); }
.tone-blue   { background: linear-gradient(135deg,#3b82f6,var(--app-ink)); }
.tone-teal   { background: linear-gradient(135deg,#14b8a6,#3b82f6); }
.tone-amber  { background: linear-gradient(135deg,#f59e0b,#ef4444); }
.tone-rose   { background: linear-gradient(135deg,#ec4899,var(--app-ink)); }
.field-native option { background: #242424; color: #fff; }
.field-count { font-size: 11px; color: var(--app-text-subtle); text-align: right; margin: 0; }

.media-section { border-radius: 16px; background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.07); overflow: hidden; }
.media-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; }
.media-header.clickable { cursor: pointer; user-select: none; }
.media-header.clickable:hover { background: rgba(255,255,255,.03); }
.media-header-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.media-icon-wrap { width: 38px; height: 38px; border-radius: 10px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 18px; color: #fff; }
.img-icon { background: linear-gradient(135deg,#3b82f6,var(--app-ink)); box-shadow: 0 3px 10px rgba(59,130,246,.3); }
.vid-icon { background: linear-gradient(135deg,#ec4899,var(--app-ink)); box-shadow: 0 3px 10px rgba(236,72,153,.3); }
.media-title { font-size: 14px; font-weight: 700; color: var(--app-text); margin: 0 0 2px; letter-spacing: -.01em; }
.media-sub { font-size: 12px; color: var(--app-text-muted); margin: 0; line-height: 1.4; }

.preview-wrap { position: relative; margin: 0 14px 14px; border-radius: 12px; overflow: hidden; border: 1px solid rgba(255,255,255,.08); }
.preview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; padding: 0 14px 14px; }
.image-preview { width: 100%; max-height: 320px; object-fit: cover; display: block; }
.preview-grid .preview-wrap { margin: 0; }
.preview-grid .image-preview { height: 140px; max-height: none; border-radius: 10px; }
.preview-grid .image-badges { margin: 6px; position: absolute; left: 0; bottom: 0; }
.remove-btn { position: absolute; top: 8px; right: 8px; width: 30px; height: 30px; border-radius: 50%; border: none; background: rgba(0,0,0,.55); backdrop-filter: blur(6px); color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 18px; transition: background 160ms; }
.remove-btn:hover { background: rgba(239,68,68,.7); }
.image-badges { display: flex; gap: 6px; margin: 8px 14px 14px; }
.img-badge { padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(var(--app-ink-rgb),.12); color: var(--app-ink); border: 1px solid rgba(var(--app-ink-rgb),.22); }
.img-badge.compressing { background: rgba(52,211,153,.12); color: var(--app-success); border-color: rgba(52,211,153,.25); }

.video-body { padding: 0 14px 14px; display: flex; flex-direction: column; gap: 12px; }
.video-attached { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 12px; background: rgba(var(--app-ink-rgb),.1); border: 1px solid rgba(var(--app-ink-rgb),.2); color: var(--app-ink); font-size: 13px; font-weight: 600; }
.video-attached ion-icon { font-size: 16px; flex-shrink: 0; }

.pill-btn { display: inline-flex; align-items: center; gap: 5px; padding: 7px 14px; border-radius: 999px; border: none; font-size: 13px; font-weight: 700; cursor: pointer; transition: opacity 160ms, transform 160ms; white-space: nowrap; }
.accent-sm { background: rgba(var(--app-ink-rgb),.14); color: var(--app-ink); border: 1px solid rgba(var(--app-ink-rgb),.25); }
.accent-sm:hover { background: rgba(var(--app-ink-rgb),.22); transform: translateY(-1px); }
.accent-sm ion-icon { font-size: 15px; }
.chevron-btn { width: 32px; height: 32px; border-radius: 50%; border: none; background: rgba(255,255,255,.06); color: var(--app-text-subtle); cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 17px; flex-shrink: 0; transition: background 160ms; }
.chevron-btn:hover { background: rgba(255,255,255,.1); color: var(--app-text); }

.info-box { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: 12px; background: rgba(var(--app-ink-rgb),.07); border: 1px solid rgba(var(--app-ink-rgb),.18); color: var(--app-ink); font-size: 13px; line-height: 1.5; }
.info-box ion-icon { font-size: 17px; flex-shrink: 0; margin-top: 1px; }
.info-box p { margin: 0; }
.hidden-input { display: none; }

@media (max-width: 576px) {
  .form-card { padding: 16px; }
  .hero-title { font-size: 22px; }
  .create-page { padding: 16px 12px 60px; }
}
</style>

<script setup lang="ts">
import { formatUi, ui } from "../i18n";
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { onMounted } from 'vue';
import { IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonIcon, toastController } from '@ionic/vue';
import { imageOutline, closeCircle, informationCircle, videocamOutline, chevronDownOutline, chevronUpOutline, timeOutline } from 'ionicons/icons';
import { defineAsyncComponent } from 'vue';
const VideoUploader = defineAsyncComponent(() => import('../components/VideoUploader.vue'));
import CommunityPickerModal from '../components/CommunityPickerModal.vue';
import HoneypotField from '../components/HoneypotField.vue';
import { useHumanGate } from '../composables/useHumanGate';
import { HumanGateError } from '../services/humanGateService';
import type { VideoMeta } from '../services/videoService';
import { useCommunityStore } from '../stores/communityStore';
import { usePostStore } from '../stores/postStore';
import { MAX_POST_IMAGES } from '../services/postService';
import { checkContent } from '../utils/contentGuard';

const route = useRoute();
const router = useRouter();
const communityStore = useCommunityStore();
const postStore = usePostStore();

const communityId = route.params.communityId as string;
const selectedCommunity = ref(communityId || '');
const selectedCommunityObj = ref<import('../services/communityService').Community | null>(null);
const pickerOpen = ref(false);

const TONES = ['tone-violet', 'tone-blue', 'tone-teal', 'tone-amber', 'tone-rose'];
function avatarTone(id: string) {
  const code = id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return TONES[code % TONES.length];
}
const title = ref('');
const content = ref('');
const MAX_IMAGES = MAX_POST_IMAGES;
const images = ref<{ file: File; preview: string }[]>([]);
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
const fileInput = ref<HTMLInputElement | null>(null);

// ── Video attachment state ──────────────────────────────────────────────────
const showVideoSection  = ref(false);
const videoCID          = ref<string | null>(null);
const videoThumbnailCID = ref<string | null>(null);
const videoDuration     = ref<number>(0);
const videoSize         = ref<number>(0);
const videoWidth        = ref<number>(0);
const videoHeight       = ref<number>(0);
const videoMimeType     = ref<string>('video/mp4');

function onVideoUploaded(meta: VideoMeta) {
  videoCID.value          = meta.cid;
  videoThumbnailCID.value = meta.thumbnailCID || null;
  videoDuration.value     = meta.duration;
  videoSize.value         = meta.size;
  videoWidth.value        = meta.width  || 0;
  videoHeight.value       = meta.height || 0;
  videoMimeType.value     = meta.mimeType;
}
function onVideoCleared() {
  videoCID.value          = null;
  videoThumbnailCID.value = null;
  videoDuration.value     = 0;
  videoSize.value         = 0;
  videoWidth.value        = 0;
  videoHeight.value       = 0;
  videoMimeType.value     = 'video/mp4';
}

// Ensure communities are loaded when navigating directly to this page
// (bypassing HomePage which normally calls loadCommunities on mount).
onMounted(async () => {
  if (communityStore.communities.length === 0) {
    await communityStore.loadCommunities();
  }
  // If no joined communities are recorded (empty localStorage / new device),
  // sync joined state from the relay so the list isn't empty.
  if (joinedCommunities.value.length === 0 && communityStore.communities.length > 0) {
    await communityStore.syncJoinedPrivateCommunitiesFromKeys().catch(() => {});
  }
  // Pre-select the community from route param if still joined
  if (communityId && communityStore.isJoined(communityId)) {
    selectedCommunity.value = communityId;
    selectedCommunityObj.value = communityStore.communities.find(c => c.id === communityId) || null;
  }
});

function sizeLabel(file: File) {
  const kb = file.size / 1024;
  return kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

const joinedCommunities = computed(() => {
  const joined = communityStore.communities.filter(c => communityStore.isJoined(c.id));
  // Fall back to all communities when none are marked joined (empty localStorage,
  // new device, or join state not yet synced). User can post to any community.
  return joined.length > 0 ? joined : communityStore.communities;
});

const canSubmit = computed(() =>
  !!selectedCommunity.value
  && title.value.trim().length > 0
);

const selectImage = () => {
  fileInput.value?.click();
};

const toastWarn = async (message: string) => {
  const toast = await toastController.create({ message, duration: 3000, color: 'danger' });
  await toast.present();
};

const handleImageSelect = async (event: Event) => {
  const target = event.target as HTMLInputElement;
  const picked = Array.from(target.files || []);
  target.value = '';
  if (!picked.length) return;

  const room = MAX_IMAGES - images.value.length;
  if (picked.length > room) await toastWarn(formatUi('Max {p0} images — extra ones skipped', { p0: MAX_IMAGES }));

  for (const file of picked.slice(0, Math.max(room, 0))) {
    // Images are stored uncompressed, so cap the raw file
    if (file.size > 10 * 1024 * 1024) {
      await toastWarn(formatUi('{p0}: too large (max 10 MB)', { p0: file.name }));
      continue;
    }
    const preview = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.readAsDataURL(file);
    });
    images.value.push({ file, preview });
  }
};

const removeImage = (index?: number) => {
  if (index === undefined) images.value = [];
  else images.value.splice(index, 1);
  if (fileInput.value) fileInput.value.value = '';
};

const { honeypot: gateHoneypot, check: gateCheck, reset: gateReset } = useHumanGate('post');

const submitPost = async () => {
  if (!canSubmit.value) return;
  const verdict = gateCheck();
  if (verdict === 'silent') { router.push('/home'); return; } // honeypot: give a bot no signal
  if (verdict) {
    (await toastController.create({ message: verdict, duration: 2500, color: 'warning' })).present();
    return;
  }
  // Auto-join the community if user selected from fallback list (not yet joined)
  if (!communityStore.isJoined(selectedCommunity.value)) {
    await communityStore.joinCommunity(selectedCommunity.value);
  }

  const titleCheck = checkContent(title.value.trim(), 'title');
  if (!titleCheck.ok) {
    const toast = await toastController.create({ message: formatUi("Title: {p0}", { p0: titleCheck.reason }), duration: 2500, color: 'warning' });
    await toast.present();
    return;
  }
  if (content.value.trim()) {
    const bodyCheck = checkContent(content.value.trim(), 'body');
    if (!bodyCheck.ok) {
      const toast = await toastController.create({ message: formatUi("Content: {p0}", { p0: bodyCheck.reason }), duration: 2500, color: 'warning' });
      await toast.present();
      return;
    }
  }

  isSubmitting.value = true;

  try {
    await postStore.createPost({
      communityId: selectedCommunity.value,
      title:       title.value.trim(),
      content:     content.value.trim(),
      imageFiles:  images.value.map(i => i.file),
      ...(videoCID.value ? {
        videoCID:          videoCID.value,
        videoThumbnailCID: videoThumbnailCID.value || undefined,
        videoDuration:     videoDuration.value     || undefined,
        videoSize:         videoSize.value         || undefined,
        videoWidth:        videoWidth.value        || undefined,
        videoHeight:       videoHeight.value       || undefined,
        videoMimeType:     videoMimeType.value     || undefined,
      } : {}),
    });

    const toast = await toastController.create({
      message: ui("Post created successfully"),
      duration: 2000,
      color: 'success'
    });
    await toast.present();

    // Reset form
    title.value = '';
    gateReset();
    content.value = '';
    removeImage();
    onVideoCleared();
    showVideoSection.value = false;

    // Navigate back
    router.push(`/community/${selectedCommunity.value}`);
  } catch (error) {
    console.error('Error creating post:', error);
    const message = error instanceof HumanGateError
      ? error.message
      : error instanceof Error && error.message === 'COMMUNITY_JOIN_REQUIRED'
        ? 'Join the selected community before posting'
        : 'Failed to create post';
    
    const toast = await toastController.create({
      message,
      duration: 3000,
      color: 'danger'
    });
    await toast.present();
  } finally {
    isSubmitting.value = false;
  }
};
</script>