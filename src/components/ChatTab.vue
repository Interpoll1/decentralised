<template>
  <div class="ct" :class="{ 'ct--split': split, 'ct--nointel': split && !selectedRoomId }">
   <div class="ct-pane">

    <!-- Header: title, unread pill, and a compact "New chat" action (replaces the big card) -->
    <header class="ct-head">
      <!-- Desktop workspace: title, primary action, Direct / Rooms switch -->
      <div v-if="split" class="ct-top">
        <h2 class="ct-top__title">{{ $ui("Messages") }}</h2>
        <button
          class="ct-newconv"
          data-test="new-menu"
          :aria-expanded="composerOpen || newMenuOpen"
          aria-haspopup="menu"
          @click="composerOpen ? toggleComposer(false) : (newMenuOpen = !newMenuOpen)"
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.5 11.6a8.1 8.1 0 01-.9 3.7 8.2 8.2 0 01-7.3 4.5 8.1 8.1 0 01-3.7-.9L3.5 20.5l1.6-4.9a8.1 8.1 0 01-.9-3.7A8.2 8.2 0 018.7 4.6a8.1 8.1 0 013.6-.9h.5a8.2 8.2 0 017.7 7.7v.2z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8.6v6M9 11.6h6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
          {{ composerOpen ? $ui("Close") : $ui("New conversation") }}
        </button>
      </div>
      <div v-if="split" class="ct-seg" role="tablist" :aria-label="$ui('Conversation type')">
        <button role="tab" :aria-selected="tab === 'all'" :class="{ active: tab === 'all' }" @click="tab = 'all'">{{ $ui("All") }}</button>
        <button role="tab" :aria-selected="tab === 'unread'" :class="{ active: tab === 'unread' }" @click="tab = 'unread'">{{ $ui("Unread") }}<span v-if="dmUnread + roomUnread" class="ct-seg__badge">{{ dmUnread + roomUnread }}</span></button>
        <button role="tab" :aria-selected="tab === 'rooms'" :class="{ active: tab === 'rooms' }" @click="tab = 'rooms'">{{ $ui("Rooms") }}<span v-if="roomUnread" class="ct-seg__badge">{{ roomUnread }}</span></button>
      </div>
      <div class="ct-search" role="search">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.8"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        <input
          v-model="query"
          class="ct-search__input"
          :placeholder="$ui('Search by message or name')"
          :aria-label="$ui('Search by message or name')"
          enterkeyhint="search"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
        />
        <button v-if="query" class="link-clear" :aria-label="$ui('Clear search')" @click="query = ''">
          <svg viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
      <button
        v-if="!split"
        class="ct-new"
        data-test="new-menu"
        :class="{ 'ct-new--open': composerOpen || newMenuOpen }"
        :aria-expanded="composerOpen || newMenuOpen"
        aria-haspopup="menu"
        :aria-label="composerOpen ? 'Close' : 'New chat or group'"
        @click="composerOpen ? toggleComposer(false) : (newMenuOpen = !newMenuOpen)"
      >
        <svg v-if="!composerOpen" class="ct-new__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M20.5 11.6a8.1 8.1 0 01-.9 3.7 8.2 8.2 0 01-7.3 4.5 8.1 8.1 0 01-3.7-.9L3.5 20.5l1.6-4.9a8.1 8.1 0 01-.9-3.7A8.2 8.2 0 018.7 4.6a8.1 8.1 0 013.6-.9h.5a8.2 8.2 0 017.7 7.7v.2z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M12 8.6v6M9 11.6h6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
        </svg>
        <svg v-else class="ct-new__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        <span class="ct-new__label">{{ composerOpen ? $ui("Close") : $ui("New") }}</span>
      </button>
      <div v-if="newMenuOpen" class="ct-menu-backdrop" @click="newMenuOpen = false"></div>
      <div v-if="newMenuOpen" class="ct-menu" role="menu">
        <button class="ct-menu__item" role="menuitem" data-test="new-group" @click="newMenuOpen = false; createOpen = true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="3.2" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 19c.7-3 2.9-4.6 5.5-4.6s4.8 1.6 5.5 4.6M18 8v6M15 11h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <span><strong>{{ $ui("New group") }}</strong><small>{{ $ui("Chat with several people") }}</small></span>
        </button>
        <button class="ct-menu__item" role="menuitem" @click="newMenuOpen = false; toggleComposer(true)">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <span><strong>{{ $ui("Open a link") }}</strong><small>{{ $ui("Someone's chat link or a group invite") }}</small></span>
        </button>
        <button class="ct-menu__item" role="menuitem" @click="newMenuOpen = false; copyMyLink()">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span><strong>{{ $ui("Copy my invite link") }}</strong><small>{{ $ui("Anyone with it can message you") }}</small></span>
        </button>
      </div>
    </header>
    <GroupCreateSheet :open="createOpen" @close="createOpen = false" />

    <!-- New chat: paste a link someone shared, or share your own -->
    <Transition name="ct-slide">
      <section v-if="composerOpen" class="ct-composer">
        <label class="ct-composer__label" for="ct-link">{{ $ui("Paste a chat link or group invite someone shared with you") }}</label>
        <div class="link-input-wrap" :class="{ focused: linkFocused, error: linkError }">
          <svg viewBox="0 0 24 24" fill="none" class="link-prefix-icon" aria-hidden="true"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <input
            id="ct-link"
            ref="linkEl"
            v-model="inviteLinkInput"
            class="link-input"
            :placeholder="$ui('Paste a link here…')"
            autocomplete="off"
            spellcheck="false"
            @focus="linkFocused = true; linkError = ''"
            @blur="linkFocused = false"
            @keydown.enter="openFromLink"
            @paste="onLinkPaste"
          />
          <button v-if="inviteLinkInput" class="link-clear" :aria-label="$ui('Clear')" @click="inviteLinkInput = ''; linkError = ''">
            <svg viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
        </div>
        <p v-if="linkError" class="link-error">{{ linkError }}</p>
        <div class="ct-composer__actions">
          <button class="open-btn" :disabled="!inviteLinkInput.trim() || openingLink" @click="openFromLink">
            <span v-if="openingLink" class="mini-spinner"></span>
            <span v-else>{{ $ui("Open chat") }}</span>
          </button>
          <button class="ct-linkbtn" @click="router.push('/profile')">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="18" cy="5" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="6" cy="12" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="19" r="3" stroke="currentColor" stroke-width="1.8"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51L8.59 10.49" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg> {{ $ui("Share my link") }} </button>
        </div>
      </section>
    </Transition>

    <!-- The list: ONE continuous surface, rows separated by hairlines (WhatsApp-style) -->
    <ul v-if="listRows.length" class="ct-list">
      <template v-for="(row, ri) in listRows" :key="row.key">
      <li v-if="sectionLabel(ri)" class="ct-sec" aria-hidden="true">{{ sectionLabel(ri) }}</li>
      <li
        v-if="row.kind === 'group'"
        class="ct-row"
        :class="{ 'ct-row--unread': row.unread > 0, 'ct-row--active': split && selectedRoomId === row.id }"
        role="button"
        tabindex="0"
        @click="openGroup(row.id)"
        @keydown.enter.prevent="openGroup(row.id)"
        @keydown.space.prevent="openGroup(row.id)"
      >
        <ChatAvatar :name="row.name" :seed="row.id" group />
        <div class="ct-row__main">
          <div class="ct-row__top">
            <span class="ct-row__name">{{ row.name }}</span>
            <button
              v-if="split"
              type="button"
              class="ct-row__pin"
              :class="{ 'ct-row__pin--on': isPinned(row.id) }"
              :aria-label="isPinned(row.id) ? `Unpin ${row.name}` : `Pin ${row.name}`"
              :title="isPinned(row.id) ? 'Unpin' : 'Pin to top'"
              @click.stop="togglePin(row.id)"
              @keydown.stop
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>
            </button>
            <span class="ct-row__time">{{ formatChatTime(row.time) }}</span>
          </div>
          <div class="ct-row__bottom">
            <span class="ct-row__preview" :class="{ 'ct-row__preview--empty': !row.preview }">
              <template v-if="row.preview"><span class="ct-row__you">{{ row.sender }}:</span> {{ row.preview }}</template>
              <template v-else>{{ row.memberCount === 1 ? $ui("Only you so far — invite people") : $ui("No messages yet") }}</template>
            </span>
            <span v-if="row.mentions" class="ct-row__badge ct-row__badge--mention" :title="$ui('You were mentioned')">@</span>
            <span v-if="row.unread > 0" class="ct-row__badge">{{ row.unread > 99 ? '99+' : row.unread }}</span>
          </div>
        </div>
      </li>
      <template v-else><li
        v-for="chat in [row.chat]"
        :key="chat.userId"
        class="ct-row"
        :class="{ 'ct-row--unread': chat.unreadCount > 0, 'ct-row--active': split && selectedDm?.id === chat.userId }"
        role="button"
        tabindex="0"
        @click="onRowClick(chat)"
        @keydown="onRowKey($event, chat)"
      >
        <div class="avatar" :class="chatTone(chat.userId)">
          <template v-if="hasRealName(chat)">{{ displayName(chat).charAt(0).toUpperCase() }}</template>
          <svg v-else class="avatar__ghost" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5c0 .55-.45 1-1 1H5c-.55 0-1-.45-1-1z"/></svg>
        </div>
        <div class="ct-row__main">
          <div class="ct-row__top">
            <div v-if="editingId === chat.userId" class="ct-edit" @click.stop>
              <input
                :ref="setEditInput"
                v-model="draft"
                class="ct-edit__input"
                :placeholder="baseName(chat)"
                :maxlength="MAX_NICKNAME"
                enterkeyhint="done"
                autocomplete="off"
                spellcheck="false"
                :aria-label="$ui('Chat name')"
                @keydown="onEditKey($event, chat)"
              />
              <button type="button" class="ct-edit__btn ct-edit__btn--ok" :aria-label="$ui('Save name')" @click.stop="commitEdit(chat)">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <button type="button" class="ct-edit__btn" :aria-label="$ui('Cancel')" @click.stop="cancelEdit">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
              </button>
            </div>
            <template v-else>
              <span class="ct-row__name"><template v-for="(p, i) in nameParts(chat)" :key="i"><mark v-if="p.hit" class="ct-hit">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span>
              <button
                type="button"
                class="ct-row__edit"
                :aria-label="`Rename ${displayName(chat)}`"
                :title="$ui('Rename')"
                @click.stop="startEdit(chat)"
                @keydown.stop
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17v3z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 7l3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
              </button>
              <span class="ct-row__time">{{ formatChatTime(chat.lastMessageTime) }}</span>
            </template>
          </div>
          <div class="ct-row__bottom">
            <span class="ct-row__preview" :class="{ 'ct-row__preview--empty': !previewShown(chat) }">
              <span v-if="previewMine(chat)" class="ct-row__you">{{ $ui("You:") }}</span><template v-for="(p, i) in previewParts(chat)" :key="i"><mark v-if="p.hit" class="ct-hit">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template><template v-if="!previewShown(chat)">{{ $ui("No messages yet") }}</template>
            </span>
            <span v-if="matchCount(chat) > 1" class="ct-row__matches">{{ matchCount(chat) > 99 ? '99+' : matchCount(chat) }} {{ $ui("matches") }}</span>
            <span v-if="chat.unreadCount > 0" class="ct-row__badge">{{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}</span>
          </div>
        </div>
      </li></template>
      </template>
    </ul>

    <p v-else-if="split && !trimmed && (chatList.length || groupRooms.length)" class="ct-nomatch">{{ tab === 'rooms' ? $ui("No rooms yet — start one with New conversation.") : tab === 'unread' ? $ui("You're all caught up.") : $ui("No conversations yet — open someone's chat link.") }}</p>
    <p v-else-if="trimmed && (chatList.length || groupRooms.length)" class="ct-nomatch">{{ searchPending ? $ui("Searching messages…") : `No chats or messages match “${trimmed}”.` }}</p>

    <!-- Loading: skeleton in the same surface so the layout doesn't jump -->
    <div v-else-if="loading" class="ct-list ct-skel" aria-hidden="true">
      <div v-for="n in 5" :key="n" class="ct-row ct-skel__row">
        <div class="ct-skel__avatar"></div>
        <div class="ct-skel__lines"><span></span><span></span></div>
      </div>
    </div>

    <!-- Empty -->
    <div v-else class="ct-empty">
      <BitMascot :size="72" mood="sleepy" class="ct-empty__bit" />
      <p class="ct-empty__title">{{ $ui("No chats yet") }}</p>
      <p class="ct-empty__sub">{{ $ui("Start a group, or paste a link someone shared with you. Share your own link so people can message you directly.") }}</p>
      <div class="ct-empty__ctas">
        <button class="open-btn ct-empty__cta" @click="createOpen = true">{{ $ui("New group") }}</button>
        <button class="ct-linkbtn" @click="toggleComposer(true)">{{ $ui("Open a link") }}</button>
      </div>
    </div>

   </div>

    <!-- Desktop workspace: the open room, then its intelligence panel -->
    <section v-if="split" class="ct-stage">
      <ChatRoomPage v-if="selectedRoomId" :room-id="selectedRoomId" embedded />
      <ChatView v-else-if="selectedDm" :key="selectedDm.id" :user-id="selectedDm.id" :name="selectedDm.name" embedded />
      <div v-else class="ct-stage__empty">
        <BitMascot :size="72" mood="sleepy" />
        <p class="ct-empty__title">{{ $ui("Pick a conversation") }}</p>
        <p class="ct-empty__sub">{{ $ui("Choose a chat or room on the left to read it here, or start a new conversation.") }}</p>
      </div>
    </section>
    <RoomIntelligence v-if="split && selectedRoomId" class="ct-intel" />

  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch, onBeforeUnmount, onMounted, defineAsyncComponent } from 'vue';
import ChatAvatar from './groupchat/ChatAvatar.vue';
import BitMascot from './BitMascot.vue';
import GroupCreateSheet from './groupchat/GroupCreateSheet.vue';
import RoomIntelligence from './groupchat/RoomIntelligence.vue';
import { useChatRoomStore } from '../stores/chatRoomStore';
import { UserService } from '../services/userService';
import { useRouter, useRoute } from 'vue-router';

// The thread itself is the routed room page, embedded; load it only when the desktop workspace needs it.
const ChatRoomPage = defineAsyncComponent(() => import('../views/ChatRoomPage.vue'));
const ChatView = defineAsyncComponent(() => import('../views/ChatView.vue'));
import { chatPath } from '../utils/privateRoute';
import { cleanNickname, MAX_NICKNAME } from '../utils/nicknameText';
import { findMatch, splitHighlight, MIN_MESSAGE_QUERY, type MessageHit } from '../utils/chatSearch';

interface ChatEntry {
  userId: string;
  name: string;
  /** What the user calls this person (local only); wins over `name`. */
  nickname?: string;
  lastMessage: string;
  lastMessageTime: number;
  unreadCount: number;
  publicKey: string;
}

interface UserResult {
  id: string;
  name: string;
  username: string;
  publicKey: string;
}

const props = defineProps<{
  chatList: ChatEntry[];
  totalUnread: number;
  userSearchResults: UserResult[];
  searchingUsers: boolean;
  loading?: boolean;
  /** Result of the message search the parent ran for `query` (ignored if it is for an older query). */
  messageSearch?: { query: string; hits: Record<string, MessageHit> } | null;
}>();

const emit = defineEmits<{
  (e: 'openChat', chat: ChatEntry): void;
  /** Desktop workspace: a chat was opened in the side pane (no navigation) — mark it read. */
  (e: 'selectChat', chat: ChatEntry): void;
  (e: 'rename', payload: { userId: string; nickname: string }): void;
  /** The (debounced) search text; the parent looks through stored messages and answers via `messageSearch`. */
  (e: 'search', query: string): void;
  (e: 'openFromLink', url: string): void;
  // keep legacy emits so HomePage doesn't break
  (e: 'searchUsers', query: string): void;
  (e: 'clearUserSearch'): void;
  (e: 'startChat', user: UserResult): void;
}>();

// Until Gun resolves a profile the stored name is the raw 64-char id; don't show that.
function resolvedName(chat: ChatEntry): string {
  const n = (chat.name || '').trim();
  return n && n !== chat.userId ? n : '';
}
/** What the network calls them (or the short fallback). Shown as the rename placeholder. */
function baseName(chat: ChatEntry): string { return resolvedName(chat) || `User ${chat.userId.slice(0, 6)}`; }
/** A custom name always wins. */
function displayName(chat: ChatEntry): string { return (chat.nickname || '').trim() || baseName(chat); }
function hasRealName(chat: ChatEntry): boolean { return !!((chat.nickname || '').trim() || resolvedName(chat)); }

// ── Rename (inline, local only) ────────────────────────────────────────────
const editingId = ref('');
const draft = ref('');
let editInput: HTMLInputElement | null = null;
function setEditInput(el: unknown) { editInput = (el as HTMLInputElement) || null; }

function startEdit(chat: ChatEntry) {
  editingId.value = chat.userId;
  draft.value = (chat.nickname || '').trim() || resolvedName(chat);
  void nextTick(() => { editInput?.focus(); editInput?.select(); });
}
function cancelEdit() { editingId.value = ''; draft.value = ''; }
function commitEdit(chat: ChatEntry) {
  if (editingId.value !== chat.userId) return;
  const next = cleanNickname(draft.value);
  const prev = (chat.nickname || '').trim();
  cancelEdit();
  if (next !== prev) emit('rename', { userId: chat.userId, nickname: next });   // empty = remove the custom name
}
function onEditKey(e: KeyboardEvent, chat: ChatEntry) {
  e.stopPropagation();                                   // typing must never trigger the row's open-chat keys
  if (e.key === 'Enter')  { e.preventDefault(); commitEdit(chat); }
  else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
}

/** Desktop: open beside the list. Phones: go to the chat page, exactly as before. */
function openDm(chat: ChatEntry) {
  if (split.value) { selectDm(chat); return; }
  emit('openChat', chat);
}
function onRowClick(chat: ChatEntry) {
  if (editingId.value) cancelEdit();                     // tapping elsewhere abandons an edit in progress
  openDm(chat);
}
function onRowKey(e: KeyboardEvent, chat: ChatEntry) {
  if (e.target !== e.currentTarget) return;              // keys from the pencil / editor are theirs, not ours
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDm(chat); }
}

// "You: hey" is how the list stores our own last message; show the prefix as a muted label.
function isMine(chat: ChatEntry): boolean { return (chat.lastMessage || '').startsWith('You: '); }
function previewText(chat: ChatEntry): string {
  const m = chat.lastMessage || '';
  return isMine(chat) ? m.slice(5) : m;
}

const router = useRouter();
const inviteLinkInput = ref('');
const linkFocused = ref(false);
const linkError = ref('');
const openingLink = ref(false);
const linkEl = ref<HTMLInputElement | null>(null);

const composerOpen = ref(false);
function toggleComposer(force?: boolean | Event) {
  composerOpen.value = typeof force === 'boolean' ? force : !composerOpen.value;
  if (composerOpen.value) void nextTick(() => linkEl.value?.focus());
}

const query = ref('');
const trimmed = computed(() => query.value.trim());

// Tell the parent what to look for (debounced), so it can search the stored messages.
let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(query, (v) => {
  if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
  const q = v.trim();
  if (!q) { emit('search', ''); return; }
  searchTimer = setTimeout(() => { searchTimer = null; emit('search', q); }, 180);
});
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer); });

/** Message hits, but only if they answer the CURRENT text (never show results for an older query). */
const hits = computed<Record<string, MessageHit>>(() =>
  props.messageSearch && props.messageSearch.query === trimmed.value ? props.messageSearch.hits : {});
const searchPending = computed(() =>
  Array.from(trimmed.value).length >= MIN_MESSAGE_QUERY && props.messageSearch?.query !== trimmed.value);

function nameMatches(c: ChatEntry): boolean {
  return !!findMatch(displayName(c), trimmed.value) || !!findMatch(baseName(c), trimmed.value);
}
const filteredChats = computed(() => {
  const q = trimmed.value;
  if (!q) return props.chatList;
  return props.chatList.filter(c => nameMatches(c) || !!hits.value[c.userId] || !!findMatch(c.lastMessage || '', q));
});

// What each row shows while searching. When not searching these collapse to the normal name / preview.
function nameParts(c: ChatEntry) {
  const n = displayName(c);
  if (!trimmed.value) return [{ t: n, hit: false }];
  if (findMatch(n, trimmed.value)) return splitHighlight(n, trimmed.value);
  return [{ t: n, hit: false }];
}
function matchCount(c: ChatEntry): number { return hits.value[c.userId]?.count ?? 0; }
function previewMine(c: ChatEntry): boolean { const h = hits.value[c.userId]; return h ? h.mine : isMine(c); }
function previewParts(c: ChatEntry): { t: string; hit: boolean }[] {
  const h = hits.value[c.userId];
  if (h) return [{ t: h.before, hit: false }, { t: h.hit, hit: true }, { t: h.after, hit: false }].filter(p => p.t);
  const text = previewText(c);
  return trimmed.value ? splitHighlight(text, trimmed.value) : (text ? [{ t: text, hit: false }] : []);
}
function previewShown(c: ChatEntry): boolean { return previewParts(c).length > 0; }

// ── Groups live in the same list as people (WhatsApp-style) ─────────────────
const roomStore = useChatRoomStore();
const createOpen = ref(false);
const newMenuOpen = ref(false);
onMounted(async () => {
  const user = await UserService.getCurrentUser().catch(() => null);
  if (user) roomStore.setIdentity(user.id, user.displayName || user.username || 'Anonymous');
  await roomStore.loadRooms();
});
const groupRooms = computed(() => roomStore.rooms.filter(r => r.securityMode === 'EPOCH_GROUP_V1'));

// ── Desktop workspace (list | thread | room intelligence) ──────────────────
const route = useRoute();
const SPLIT_QUERY = '(min-width: 1100px)';
const split = ref(typeof matchMedia === 'function' && matchMedia(SPLIT_QUERY).matches);
let splitMql: MediaQueryList | null = null;
const onSplitChange = (e: MediaQueryListEvent) => { split.value = e.matches; };
onMounted(() => { splitMql = matchMedia(SPLIT_QUERY); split.value = splitMql.matches; splitMql.addEventListener('change', onSplitChange); });
onBeforeUnmount(() => splitMql?.removeEventListener('change', onSplitChange));

const LAST_ROOM_KEY = 'interpoll_last_room';
const PINNED_KEY = 'interpoll_pinned_rooms';
function readJSON<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
function writeStore(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } }

const tab = ref<'all' | 'unread' | 'rooms'>('all');
const pinnedIds = ref<string[]>(readJSON<string[]>(PINNED_KEY, []));
const isPinned = (id: string) => pinnedIds.value.includes(id);
function togglePin(id: string) {
  pinnedIds.value = isPinned(id) ? pinnedIds.value.filter(x => x !== id) : [id, ...pinnedIds.value];
  writeStore(PINNED_KEY, pinnedIds.value);
}

const queryRoom = () => { const r = route.query.room; return typeof r === 'string' ? r : ''; };
const selectedRoomId = ref(queryRoom() || (typeof localStorage !== 'undefined' ? readJSON<string>(LAST_ROOM_KEY, '') : ''));
/** One conversation is open at a time: a room or a direct chat. Direct chat ids stay out of the URL on purpose. */
const selectedDm = ref<{ id: string; name: string } | null>(null);
function selectDm(chat: ChatEntry) {
  selectedDm.value = { id: chat.userId, name: displayName(chat) };
  selectedRoomId.value = '';
  const { room: _drop, ...rest } = route.query;
  void router.replace({ query: rest });
  emit('selectChat', chat);
}
function selectRoom(id: string) {
  selectedDm.value = null;
  selectedRoomId.value = id;
  writeStore(LAST_ROOM_KEY, id);
  void router.replace({ query: { ...route.query, room: id } });
}
// A remembered room that is no longer joined must not leave the stage trying to open it.
watch([groupRooms, () => roomStore.rooms.length], () => {
  if (roomStore.rooms.length && selectedRoomId.value && !groupRooms.value.some(r => r.id === selectedRoomId.value)) selectedRoomId.value = '';
});
const roomUnread = computed(() => groupRooms.value.reduce((n, r) => n + (roomStore.summaries[r.id]?.unread ?? 0), 0));
const dmUnread = computed(() => props.chatList.reduce((n, c) => n + (c.unreadCount || 0), 0));
type Row =
  | { kind: 'dm'; key: string; time: number; chat: ChatEntry }
  | { kind: 'group'; key: string; time: number; id: string; name: string; unread: number; mentions: number; preview: string; sender: string; memberCount: number };
const rows = computed<Row[]>(() => {
  const q = trimmed.value.toLowerCase();
  const groups: Row[] = groupRooms.value
    .filter(r => !q || r.name.toLowerCase().includes(q))
    .map(r => {
      const s = roomStore.summaries[r.id];
      return { kind: 'group', key: `g:${r.id}`, id: r.id, name: r.name, time: s?.last?.timestamp ?? r.createdAt,
        unread: s?.unread ?? 0, mentions: s?.mentions ?? 0, preview: s?.last?.text ?? '', sender: s?.last?.senderName ?? '', memberCount: r.memberCount };
    });
  const dms: Row[] = filteredChats.value.map(c => ({ kind: 'dm', key: `d:${c.userId}`, time: c.lastMessageTime, chat: c }));
  // While searching, keep the parent's ranking for people; otherwise newest first.
  return q ? [...groups, ...dms] : [...groups, ...dms].sort((a, b) => b.time - a.time);
});
/** What the list shows: on desktop one conversation type at a time, with pinned rooms first. */
const listRows = computed<Row[]>(() => {
  if (!split.value) return rows.value;
  const wanted = rows.value.filter(r =>
    tab.value === 'rooms' ? r.kind === 'group'
    : tab.value === 'unread' ? (r.kind === 'group' ? r.unread > 0 : r.chat.unreadCount > 0)
    : true);
  const pinned = (r: Row) => r.kind === 'group' && isPinned(r.id);
  return [...wanted.filter(pinned), ...wanted.filter(r => !pinned(r))];
});
function sectionLabel(i: number): string {
  if (!split.value || tab.value !== 'rooms') return '';
  const row = listRows.value[i];
  const pinned = row.kind === 'group' && isPinned(row.id);
  const prevPinned = i > 0 && (() => { const p = listRows.value[i - 1]; return p.kind === 'group' && isPinned(p.id); })();
  if (pinned) return i === 0 ? 'Pinned' : '';
  return i === 0 || prevPinned ? 'Recent' : '';
}
/** Your personal chat link, same format as the profile page shares. */
async function copyMyLink() {
  const user = await UserService.getCurrentUser().catch(() => null);
  if (!user) return;
  const name = encodeURIComponent((user as any).customUsername || user.displayName || user.username || 'User');
  const link = `${window.location.origin}/chat#id=${encodeURIComponent(user.id)}&name=${name}`;
  const shared = 'share' in navigator && matchMedia('(pointer: coarse)').matches
    ? await navigator.share({ title: 'Message me on Echo', url: link }).then(() => true, () => false)
    : false;
  if (!shared) await navigator.clipboard.writeText(link).catch(() => {});
  const { toastController } = await import('@ionic/vue');
  const t = await toastController.create({ message: shared ? 'Link shared' : 'Your invite link is copied', duration: 1800, position: 'top' });
  await t.present();
}
function openGroup(id: string) {
  if (split.value) { selectRoom(id); return; }
  void router.push(`/chatroom/${encodeURIComponent(id)}`);
}

function extractChatPath(raw: string): { userId: string; name: string } | null {
  const s = raw.trim();
  try {
    // Try as full URL first
    const url = new URL(s.startsWith('http') ? s : `https://${s}`);
    // Fragment format from ProfilePage: /chat#id=<userId>&name=<name>
    if (url.pathname === '/chat' && url.hash) {
      const frag = new URLSearchParams(url.hash.slice(1));
      const id = frag.get('id');
      if (id) return { userId: id, name: frag.get('name') || 'User' };
    }
    const match = url.pathname.match(/^\/chat\/([^/?#]+)/);
    if (match) {
      return {
        userId: decodeURIComponent(match[1]),
        name: url.searchParams.get('name') ? decodeURIComponent(url.searchParams.get('name')!) : 'User',
      };
    }
  } catch { /* not a URL */ }
  // Try as bare path /chat/userid
  const pathMatch = s.match(/\/chat\/([^/?#\s]+)(?:\?name=([^&\s]+))?/);
  if (pathMatch) {
    return {
      userId: decodeURIComponent(pathMatch[1]),
      name: pathMatch[2] ? decodeURIComponent(pathMatch[2]) : 'User',
    };
  }
  return null;
}

async function openFromLink() {
  const raw = inviteLinkInput.value.trim();
  if (!raw) return;
  linkError.value = '';
  const group = raw.match(/\/join\/chatroom\/([^/?#\s]+)/) || raw.match(/\/chatroom\/([^/?#\s]+)/);
  if (group) {
    inviteLinkInput.value = '';
    composerOpen.value = false;
    await router.push(`/chatroom/${group[1]}`);
    return;
  }
  const parsed = extractChatPath(raw);
  if (!parsed || !parsed.userId) {
    linkError.value = 'That doesn\'t look like a valid chat link.';
    return;
  }
  openingLink.value = true;
  try {
    await router.push(chatPath(parsed.userId, parsed.name));
    inviteLinkInput.value = '';
    composerOpen.value = false;
  } finally {
    openingLink.value = false;
  }
}

function onLinkPaste(_e: ClipboardEvent) {
  // Auto-open on paste after a tick so v-model is updated
  setTimeout(() => { if (inviteLinkInput.value.trim()) openFromLink(); }, 50);
}

const TONES = ['tone-violet','tone-blue','tone-teal','tone-amber','tone-rose'];
function chatTone(id: string) {
  const code = id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return TONES[code % TONES.length];
}

/** WhatsApp-style: a clock time for today, then "Yesterday", the weekday, then a date. */
function formatChatTime(timestamp: number): string {
  if (!timestamp) return '';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY = 86_400_000;
  const d = new Date(timestamp);
  if (timestamp >= startToday)            return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (timestamp >= startToday - DAY)      return 'Yesterday';
  if (timestamp >= startToday - 6 * DAY)  return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], {
    day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}
</script>

<style scoped>
.ct {
  display: flex; flex-direction: column; gap: 12px; padding: 2px 0 12px;
  /* Everything below derives from the app's theme tokens, so light and dark both work. */
  --ct-hover:  rgba(var(--app-accent-rgb), 0.07);
  --ct-press:  rgba(var(--app-accent-rgb), 0.14);
  --ct-tint:   rgba(var(--app-accent-rgb), 0.14);
}

/* ── "New" menu ───────────────────────────────────────────────────── */
.ct-head { position: relative; z-index: 20; }
.ct-menu-backdrop { position: fixed; inset: 0; z-index: 9998; }
.ct-menu {
  position: absolute; right: 0; top: calc(100% + 6px); z-index: 9999; min-width: 250px; padding: 6px;
  border-radius: 14px; background: var(--app-bg-elevated); border: 1px solid var(--app-border-strong, var(--app-border));
  box-shadow: var(--app-shadow-lg, 0 16px 40px rgba(0,0,0,.25));
}
.ct-menu__item {
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border: none; border-radius: 10px;
  background: none; color: var(--app-text); font: inherit; text-align: left; cursor: pointer;
}
.ct-menu__item:hover, .ct-menu__item:focus-visible { background: var(--ct-hover); outline: none; }
.ct-menu__item svg { width: 22px; height: 22px; flex-shrink: 0; color: var(--app-accent-bright); }
.ct-menu__item span { display: flex; flex-direction: column; gap: 1px; }
.ct-menu__item strong { font-size: 14.5px; font-weight: 650; }
.ct-menu__item small { font-size: 12.5px; color: var(--app-text-muted); }
.ct-row__badge--mention { background: var(--app-warning, #f59e0b); }
.ct-empty__ctas { display: flex; gap: 10px; align-items: center; justify-content: center; flex-wrap: wrap; }

/* ── Header: pill search + "New chat" button ───────────────────────── */
/* A little inset so the search doesn't sit flush against the screen edge. */
.ct-head { display: flex; align-items: center; gap: 8px; padding: 2px 0 0; margin: 0 6px; }
.ct-new {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex-shrink: 0;
  height: 38px; padding: 0 12px 0 9px; flex-direction: row; border-radius: 999px; white-space: nowrap;
  background: transparent !important; color: var(--app-accent) !important; border: 1.5px solid var(--app-accent) !important;
  font: inherit; font-size: 12.5px; font-weight: 700; letter-spacing: -0.005em; line-height: 1;
  cursor: pointer; box-shadow: none !important;
  transition: transform 140ms, box-shadow 140ms; -webkit-tap-highlight-color: transparent;
}
.ct-new:active { transform: scale(0.96); }
.ct-new__icon { width: 16px; height: 16px; flex-shrink: 0; }
.ct-new--open { background: rgba(var(--app-accent-rgb), 0.12) !important; }
/* Phones: the label would squeeze the placeholder ("Search by message or name") off the pill, so the
   icon sits ABOVE a small caption in a compact tile. The label stays visible at every width. */
@media (max-width: 399px) {
  .ct-new { flex-direction: column; gap: 3px; width: 58px; padding: 0; border-radius: 16px; font-size: 10.5px; }
}
/* The very smallest phones (320px): trim a little more so the placeholder still fits. */
@media (max-width: 339px) {
  .ct .ct-new { width: 52px; }
  .ct .ct-search__input { font-size: 13px; }   /* .ct prefix: this block comes before the base rule, so it needs the extra specificity */
}
/* Larger screens: a little breathing room above the search. */
@media (min-width: 768px) {
  .ct { padding-top: 18px; }
}

/* ── New-chat panel ─────────────────────────────────────────────────── */
.ct-composer {
  margin: 0 6px;
  display: flex; flex-direction: column; gap: 10px; padding: 14px;
  background: rgba(var(--app-accent-rgb), 0.07); border: 1px solid rgba(var(--app-accent-rgb), 0.18); border-radius: 18px;
}
.ct-composer__label { font-size: 12.5px; color: var(--app-text-subtle); }
.ct-composer__actions { display: flex; gap: 10px; align-items: stretch; }
.ct-composer__actions .open-btn { flex: 1; }
.ct-linkbtn {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 0 14px;
  border-radius: 12px; border: 1px solid var(--app-border-strong); background: transparent;
  color: var(--app-text-muted); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer;
}
.ct-linkbtn svg { width: 15px; height: 15px; color: var(--app-success); flex-shrink: 0; }
.ct-linkbtn:hover { background: var(--app-pill-surface); }
.ct-slide-enter-active, .ct-slide-leave-active { transition: opacity 180ms, transform 180ms; }
.ct-slide-enter-from, .ct-slide-leave-to { opacity: 0; transform: translateY(-6px); }

/* ── Link input ────────────────────────────── */
.link-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(var(--app-accent-rgb), 0.09);
  border: 1px solid rgba(var(--app-accent-rgb), 0.24);
  transition: border-color 180ms, box-shadow 180ms;
}
.link-input-wrap.focused {
  border-color: rgba(var(--app-ink-rgb),0.45);
  box-shadow: 0 0 0 3px rgba(var(--app-ink-rgb),0.1);
}
.link-input-wrap.error { border-color: rgba(239,68,68,0.5); }

.link-prefix-icon {
  width: 15px; height: 15px;
  flex-shrink: 0;
  color: var(--app-ink);
  opacity: 0.7;
}

.link-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  font-size: 13.5px;
  font-family: monospace;
  color: var(--app-text);
  min-width: 0;
}
.link-input::placeholder { color: var(--app-text-subtle); font-family: inherit; }

.link-clear {
  width: 20px; height: 20px; border-radius: 50%;
  background: var(--app-pill-surface); border: none;
  color: var(--app-text-subtle); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}
.link-clear svg { width: 10px; height: 10px; }

.link-error {
  margin: -4px 0 0;
  font-size: 12px;
  color: var(--app-danger);
}

/* ── Open button ───────────────────────────── */
.open-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px;
  border-radius: 12px;
  background: var(--app-accent);
  border: none;
  color: var(--app-on-accent);
  font-size: 14px;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 160ms, transform 160ms;
}
.open-btn:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); }
.open-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.open-btn svg { width: 16px; height: 16px; }

/* ── Search (pill) ──────────────────────────────────────────────────── */
.ct-search {
  flex: 1; min-width: 0; height: 46px; box-sizing: border-box; padding: 0 6px 0 14px;
  display: flex; align-items: center; gap: 8px; border-radius: 999px;
  background: rgba(var(--app-accent-rgb), 0.08); border: 1px solid rgba(var(--app-accent-rgb), 0.2);
  color: var(--app-text-subtle); transition: border-color 140ms, box-shadow 140ms, background 140ms;
}
.ct-search:focus-within {
  border-color: rgba(var(--app-accent-rgb), 0.55); background: rgba(var(--app-accent-rgb), 0.12);
  box-shadow: 0 0 0 3px rgba(var(--app-accent-rgb), 0.14);
}
.ct-search > svg { width: 17px; height: 17px; flex-shrink: 0; }
.ct-search__input { flex: 1; min-width: 0; height: 100%; background: transparent; border: none; outline: none; font: inherit; font-size: 14px; color: var(--app-text); }
.ct-search__input::placeholder { color: var(--app-text-subtle); text-overflow: ellipsis; }
.ct-nomatch { text-align: center; color: var(--app-text-muted); font-size: 13.5px; margin: 22px 0; }
.ct-hit { background: rgba(var(--app-accent-rgb), 0.3); color: inherit; border-radius: 4px; padding: 0 1px; }
.ct-row__matches {
  flex-shrink: 0; font-size: 11px; font-weight: 700; color: var(--app-accent-bright);
  background: rgba(var(--app-accent-rgb), 0.14); border-radius: 999px; padding: 2px 8px; white-space: nowrap;
}

/* ── Avatars ────────────────────────────────────────────────────────── */
.avatar {
  width: 42px; height: 42px; border-radius: 50%; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  font-size: 16px; font-weight: 800; color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}
.avatar__ghost { width: 60%; height: 60%; opacity: 0.92; }
.tone-violet { background: var(--app-accent); }
.tone-blue   { background: linear-gradient(135deg,#3b82f6,var(--app-ink)); }
.tone-teal   { background: linear-gradient(135deg,#14b8a6,#3b82f6); }
.tone-amber  { background: linear-gradient(135deg,#f59e0b,#ef4444); }
.tone-rose   { background: linear-gradient(135deg,#ec4899,var(--app-ink)); }


/* ── The list: one continuous surface ───────────────────────────────── */
.ct-list {
  list-style: none; margin: 0; padding: 0; overflow: hidden;
  /* Fully transparent: the rows sit directly on the body/aurora, like the other tabs. */
  border-radius: 18px; background: transparent; border: none;
}
.ct-row {
  position: relative; display: flex; align-items: center; gap: 14px; padding: 10px 16px;
  cursor: pointer; transition: background 140ms; -webkit-tap-highlight-color: transparent; outline: none;
}
/* hairline between rows, starting after the avatar (16 padding + 52 avatar + 14 gap) */
.ct-row + .ct-row::before {
  content: ''; position: absolute; top: 0; left: 72px; right: 16px; height: 1px; background: rgba(var(--app-accent-rgb), 0.16);
}
.ct-row:hover { background: var(--ct-hover); }
.ct-row:active { background: var(--ct-press); }
.ct-row:focus-visible { background: var(--ct-tint); box-shadow: inset 0 0 0 2px rgba(var(--app-accent-rgb), 0.55); }

.ct-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ct-row__top, .ct-row__bottom { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ct-row__top { justify-content: flex-start; gap: 4px; }
.ct-row__name {
  font-size: 16px; font-weight: 600; letter-spacing: -0.01em; color: var(--app-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
}
.ct-row__time { font-size: 12px; color: var(--app-text-subtle); white-space: nowrap; flex-shrink: 0; margin-left: auto; padding-left: 8px; }

/* Rename pencil: always visible (there is no hover on a phone), quiet until used */
.ct-row__edit {
  flex-shrink: 0; width: 28px; height: 28px; margin: -4px 0 -4px 0; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%; background: transparent; color: var(--app-text-subtle); opacity: 0.75;
  cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background 120ms, color 120ms, opacity 120ms;
}
.ct-row__edit svg { width: 15px; height: 15px; }
.ct-row__edit:hover, .ct-row__edit:focus-visible { opacity: 1; color: var(--app-accent-bright); background: rgba(var(--app-accent-rgb), 0.16); outline: none; }
.ct-row__edit:active { background: rgba(var(--app-accent-rgb), 0.26); }

.ct-edit { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; margin: -3px 0; }
.ct-edit__input {
  flex: 1; min-width: 0; height: 32px; box-sizing: border-box; padding: 0 11px;
  border-radius: 10px; border: 1px solid rgba(var(--app-accent-rgb), 0.55); outline: none;
  background: rgba(var(--app-accent-rgb), 0.12); color: var(--app-text);
  font: inherit; font-size: 15px; font-weight: 600;
  box-shadow: 0 0 0 3px rgba(var(--app-accent-rgb), 0.15);
}
.ct-edit__input::placeholder { color: var(--app-text-subtle); font-weight: 500; }
.ct-edit__btn {
  flex-shrink: 0; width: 32px; height: 32px; padding: 0; border: none; border-radius: 10px; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
  background: rgba(var(--app-accent-rgb), 0.14); color: var(--app-text-muted); -webkit-tap-highlight-color: transparent;
}
.ct-edit__btn svg { width: 16px; height: 16px; }
.ct-edit__btn--ok { background: var(--app-accent); color: var(--app-on-accent); }
.ct-edit__btn:active { transform: scale(0.94); }
.ct-row__preview {
  font-size: 14px; color: var(--app-text-muted); min-width: 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ct-row__preview--empty { font-style: italic; opacity: 0.7; }
.ct-row__you { color: var(--app-text-subtle); margin-right: 4px; }
.ct-row__badge {
  flex-shrink: 0; min-width: 21px; height: 21px; padding: 0 6px; border-radius: 999px;
  display: flex; align-items: center; justify-content: center;
  background: var(--app-accent); color: var(--app-on-accent); font-size: 11.5px; font-weight: 800;
}
/* unread: heavier name, bright accent time, brighter preview */
.ct-row--unread { background: rgba(var(--app-accent-rgb), 0.07); }
.ct-row--unread:hover { background: rgba(var(--app-accent-rgb), 0.12); }
.ct-row--unread .ct-row__name { font-weight: 800; }
.ct-row--unread .ct-row__time { color: var(--app-accent-bright); font-weight: 700; }
.ct-row--unread .ct-row__preview { color: var(--app-text); font-weight: 500; }

/* ── Spinner ───────────────────────────────── */
.mini-spinner {
  width: 16px; height: 16px;
  border: 2px solid rgba(255,255,255,0.3);
  border-top-color: #fff; border-radius: 50%;
  animation: spin 0.7s linear infinite; flex-shrink: 0;
}
@keyframes spin { to { transform: rotate(360deg); } }


/* ── Skeleton (same surface as the list) ────────────────────────────── */
.ct-skel__avatar, .ct-skel__lines span {
  background: var(--app-accent);
  background-size: 200% 100%; animation: ct-skel 1.2s ease-in-out infinite;
}
.ct-skel__avatar { width: 42px; height: 42px; border-radius: 50%; flex-shrink: 0; }
.ct-skel__lines { flex: 1; display: flex; flex-direction: column; gap: 9px; }
.ct-skel__lines span { height: 12px; border-radius: 6px; width: 62%; }
.ct-skel__lines span + span { width: 40%; height: 10px; }
.ct-skel__row { cursor: default; }
@keyframes ct-skel { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

/* ── Empty ──────────────────────────────────────────────────────────── */
.ct-empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 40px 24px; }
.ct-empty__icon {
  width: 64px; height: 64px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  background: rgba(var(--app-ink-rgb), 0.12); border: 1px solid rgba(var(--app-ink-rgb), 0.25); color: var(--app-ink);
}
.ct-empty__icon svg { width: 28px; height: 28px; }
.ct-empty__title { margin: 6px 0 0; font-size: 17px; font-weight: 700; color: var(--app-text); }
.ct-empty__sub { margin: 0; max-width: 300px; font-size: 13.5px; line-height: 1.5; color: var(--app-text-muted); }
.ct-empty__cta { margin-top: 10px; padding: 11px 26px; }
/* The link button only looked right where its row stretched it; here it shrank to
   text height. Both empty-state actions share one 44px touch target. */
.ct-empty__ctas .open-btn, .ct-empty__ctas .ct-linkbtn { min-height: 44px; margin-top: 10px; }
.ct-empty__ctas .ct-linkbtn { padding: 0 22px; }

@media (prefers-reduced-motion: reduce) {
  .ct-skel__avatar, .ct-skel__lines span, .mini-spinner { animation: none; }
  .ct-new, .ct-row, .ct-slide-enter-active, .ct-slide-leave-active { transition: none; }
}
/* ── Desktop workspace: list | thread | room intelligence ─────────────── */
.ct-pane { display: contents; }
.ct-stage, .ct-intel { display: none; }
.ct--split {
  display: grid; grid-template-columns: 308px minmax(0, 1fr) 286px; gap: 0; padding: 0;
  height: calc(100vh - 56px - 44px); min-height: 540px;
}
.ct--split.ct--nointel { grid-template-columns: 308px minmax(0, 1fr); }
.ct--split .ct-pane {
  display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; overflow-y: auto; padding: 16px 12px 12px;
  border-right: 1px solid var(--app-border); scrollbar-width: thin;
}
.ct--split .ct-stage { display: block; position: relative; min-width: 0; min-height: 0; overflow: hidden; }
.ct--split .ct-intel { display: block; min-height: 0; border-left: 1px solid var(--app-border); background: rgba(255, 255, 255, 0.012); }
.ct-stage__empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 8px; padding: 24px; }

.ct--split .ct-head { flex-wrap: wrap; margin: 0; gap: 10px; }
.ct--split .ct-search { flex: 1 1 100%; height: 38px; border-radius: 10px; background: rgba(255,255,255,0.04); border-color: var(--app-border); }
.ct--split .ct-search:focus-within { border-color: rgba(var(--app-accent-rgb), 0.5); background: rgba(255,255,255,0.06); box-shadow: 0 0 0 3px rgba(var(--app-accent-rgb), 0.12); }
.ct--split .ct-menu { top: 46px; left: 0; right: auto; }
.ct-top { flex: 1 1 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ct-top__title { margin: 0; font-size: 18px; font-weight: 750; letter-spacing: -0.02em; color: var(--app-text); }
.ct-newconv {
  display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 13px; border: none; border-radius: 9px; cursor: pointer;
  background: var(--app-accent); color: var(--app-on-accent); font: inherit; font-size: 12.5px; font-weight: 700; white-space: nowrap; transition: filter 120ms;
}
.ct-newconv svg { width: 16px; height: 16px; }
.ct-newconv:hover { filter: brightness(1.08); }
.ct-seg { flex: 1 1 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border-radius: 10px; background: rgba(255,255,255,0.04); border: 1px solid var(--app-border); }
.ct-seg button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 30px; border: none; border-radius: 8px; cursor: pointer;
  background: none; color: var(--app-text-muted); font: inherit; font-size: 12.5px; font-weight: 650; transition: background 120ms, color 120ms;
}
.ct-seg button.active { background: rgba(var(--app-accent-rgb), 0.14); color: var(--app-accent); }
.ct-seg__badge { min-width: 17px; height: 17px; padding: 0 5px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; background: var(--app-accent); color: var(--app-on-accent); font-size: 10.5px; font-weight: 800; }

.ct--split .ct-composer { margin: 0; }
.ct--split .ct-list { border-radius: 0; overflow: visible; }
.ct--split .ct-row { gap: 11px; padding: 9px 10px; border-radius: 10px; }
.ct--split .ct-row + .ct-row::before { display: none; }
.ct--split .ct-row--active { background: rgba(var(--app-accent-rgb), 0.1); box-shadow: inset 2px 0 0 var(--app-accent); }
.ct--split .ct-row--active:hover { background: rgba(var(--app-accent-rgb), 0.13); }
.ct--split .avatar, .ct--split .ct-row :deep(.cav--md) { width: 40px; height: 40px; font-size: 15px; }
.ct--split .ct-row__name { font-size: 14px; }
.ct--split .ct-row__preview { font-size: 12.5px; }
.ct-sec { list-style: none; padding: 10px 10px 4px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: var(--app-text-subtle); }
.ct-sec:first-child { padding-top: 2px; }
.ct-row__pin {
  flex-shrink: 0; width: 24px; height: 24px; padding: 0; display: none; align-items: center; justify-content: center; border: none; border-radius: 6px;
  background: none; color: var(--app-text-subtle); cursor: pointer;
}
.ct-row__pin svg { width: 14px; height: 14px; }
.ct-row:hover .ct-row__pin, .ct-row__pin--on, .ct-row__pin:focus-visible { display: inline-flex; }
.ct-row__pin--on { color: var(--app-accent); }
.ct-row__pin:hover { background: rgba(var(--app-accent-rgb), 0.14); color: var(--app-accent); }
</style>























