<template>
  <section class="poll-discussion" :aria-label="$ui('Discussion')">
    <h3 class="pd-title">
      {{ $ui("Discussion") }}
      <span v-if="threads.length" class="pd-count">{{ threads.length }}</span>
    </h3>

    <form class="pd-composer" @submit.prevent="submit">
      <input
        v-model="draft"
        class="pd-input"
        :placeholder="$ui('Why did you vote that way?')"
        :aria-label="$ui('Add a comment…')"
        maxlength="2000"
      />
      <HoneypotField v-model="gateHoneypot" />
      <button class="pd-send" type="submit" :disabled="!draft.trim() || sending" :aria-label="$ui('Post comment')">
        <svg viewBox="0 0 24 24" fill="none" width="18" height="18" aria-hidden="true">
          <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </form>

    <div v-if="threads.length" class="pd-list">
      <CommentCard
        v-for="comment in threads"
        :key="comment.id"
        :comment="comment"
        :post-id="pollId"
        :community-id="communityId"
        :flagged="isFlagged(comment.content)"
        :filter-action="modSettings.wordFilterAction"
        @upvote="(c: any) => commentStore.upvoteComment(c.id)"
        @downvote="(c: any) => commentStore.downvoteComment(c.id)"
      />
    </div>
    <p v-else class="pd-empty">{{ $ui("No comments yet. Start the conversation!") }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { toastController } from '@ionic/vue';
import CommentCard from './CommentCard.vue';
import HoneypotField from './HoneypotField.vue';
import { useCommentStore } from '../stores/commentStore';
import { ModerationService } from '../services/moderationService';
import { useHumanGate } from '../composables/useHumanGate';
import { HumanGateError } from '../services/humanGateService';
import { checkContent } from '../utils/contentGuard';
import { ui } from '../i18n';

const props = defineProps<{ pollId: string; communityId: string }>();

const commentStore = useCommentStore();
const draft = ref('');
const sending = ref(false);
const { honeypot: gateHoneypot, check: gateCheck, reset: gateReset } = useHumanGate('comment');
const modSettings = computed(() => ModerationService.getSettings());

const threads = computed(() => commentStore.comments
  .filter(c => c.postId === props.pollId && !c.parentId)
  .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.createdAt - a.createdAt));

function isFlagged(content: string): boolean {
  return ModerationService.checkContent(content || '').flagged;
}

async function toast(message: string, color?: string) {
  (await toastController.create({ message, duration: 2500, ...(color ? { color } : {}) })).present();
}

async function submit() {
  const text = draft.value.trim();
  if (!text || sending.value) return;
  const verdict = gateCheck();
  if (verdict === 'silent') { draft.value = ''; return; } // honeypot: give a bot no signal
  if (verdict) return toast(verdict, 'warning');
  const guard = checkContent(text, 'comment');
  if (!guard.ok) return toast(guard.reason!, 'warning');
  sending.value = true;
  try {
    await commentStore.createComment({ postId: props.pollId, communityId: props.communityId, content: text });
    draft.value = '';
    gateReset();
    await toast(ui('Comment posted'));
  } catch (err) {
    await toast(err instanceof HumanGateError ? err.message : ui('Failed to post comment'));
  } finally {
    sending.value = false;
  }
}

watch(() => props.pollId, id => { if (id) void commentStore.loadCommentsForPost(id); }, { immediate: true });
onBeforeUnmount(() => commentStore.releaseThread(props.pollId));
</script>

<style scoped>
.poll-discussion { margin-top: 24px; padding-top: 18px; border-top: 1px solid var(--app-border); }
.pd-title { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; font-size: 17px; font-weight: 700; color: var(--app-text); }
.pd-count { font-size: 12px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(var(--app-accent-rgb), 0.14); color: var(--app-accent); }
.pd-composer { display: flex; gap: 8px; align-items: center; margin-bottom: 14px; }
.pd-input {
  flex: 1; min-width: 0; min-height: 44px; padding: 0 14px; border-radius: 12px;
  border: 1px solid var(--app-border-strong); background: var(--app-surface); color: var(--app-text); font: inherit; font-size: 14px;
}
.pd-input:focus { outline: none; border-color: var(--app-accent); }
.pd-send {
  width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; border: none; cursor: pointer;
  background: var(--app-accent); color: var(--app-on-accent);
}
.pd-send:disabled { opacity: 0.4; cursor: default; }
.pd-list { display: flex; flex-direction: column; gap: 8px; }
.pd-empty { margin: 4px 0 0; font-size: 13.5px; color: var(--app-text-muted); }
</style>
