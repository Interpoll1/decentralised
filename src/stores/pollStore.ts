// src/stores/pollStore.ts
import { rememberVote } from '../utils/resultsRecap';
import { defineStore } from 'pinia';
import { ref, computed, onScopeDispose, shallowRef, triggerRef, watchEffect } from 'vue';
import type { Poll } from '../services/pollService';
import { PollService } from '../services/pollService';
import { UserService } from '../services/userService';
import { EventService } from '../services/eventService';
import { BroadcastService } from '../services/broadcastService';
import { WebSocketService } from '../services/websocketService';
import { GunService, belongsToNamespace } from '../services/gunService';
import { generatePseudonym } from '../utils/pseudonym';
import { fetchVoteTallies } from '../services/relayFeedService';
import { isPollExpired } from '../utils/pollExpiry';

const PAGE_SIZE      = 10;
const SEEN_POLLS_KEY = 'seen-poll-ids';
const INCOMING_POLL_FLUSH_MS = 50;
const INCOMING_POLL_BATCH_SIZE = 100;

/**
 * Per-poll content vote state (up/down on the poll card itself, not on options).
 * Stored in localStorage so it survives reloads, same as postStore myVotes.
 * Keyed by pollId → 'up' | 'down'.
 */
const MY_POLL_CONTENT_VOTES_KEY = 'my-poll-content-votes-v1';

function loadMyPollContentVotes(): Map<string, 'up' | 'down'> {
  const votes = new Map<string, 'up' | 'down'>();
  try {
    const stored = localStorage.getItem(MY_POLL_CONTENT_VOTES_KEY);
    if (stored) {
      for (const [id, vote] of Object.entries(JSON.parse(stored) as Record<string, 'up' | 'down'>)) {
        if (vote === 'up' || vote === 'down') votes.set(id, vote);
      }
    }
  } catch { /* unreadable cache — graph is authority */ }
  return votes;
}

function saveMyPollContentVotes(votes: Map<string, 'up' | 'down'>): void {
  try {
    localStorage.setItem(MY_POLL_CONTENT_VOTES_KEY, JSON.stringify(Object.fromEntries(votes)));
  } catch { /* quota — non-fatal */ }
}

function isSyncDebugEnabled(): boolean {
  return typeof window !== 'undefined' && window.localStorage.getItem('interpoll_sync_debug') === 'true';
}

// Same as postStore — filter Gun re-deliveries by session start time
const APP_START_TIME = Date.now();

function loadSeenIds(): Set<string> {
  try {
    const stored = localStorage.getItem(SEEN_POLLS_KEY);
    return stored ? new Set(JSON.parse(stored)) : new Set();
  } catch { return new Set(); }
}

function saveSeenIds(ids: Set<string>) {
  try {
    const arr = Array.from(ids).slice(-500);
    localStorage.setItem(SEEN_POLLS_KEY, JSON.stringify(arr));
  } catch {}
}

function createRateLogger(label: string, snapshot?: () => Record<string, unknown>) {
  let windowStart = Date.now();
  let count = 0;
  return (delta = 1) => {
    if (!isSyncDebugEnabled()) return;
    count += delta;
    const now = Date.now();
    if (now - windowStart < 1000) return;
    const payload = snapshot ? snapshot() : {};
    console.warn(`[SyncRate] ${label}`, { eventsPerSec: count, ...payload });
    windowStart = now;
    count = 0;
  };
}

export const usePollStore = defineStore('poll', () => {
  // shallowRef: Vue only tracks the Map reference. Tally-only mutations
  // (vote count changes) use in-place .set() WITHOUT triggerRef so they don't
  // cause a full feed re-sort. Only new polls and score changes call triggerRef.
  const pollsMap = shallowRef<Map<string, Poll>>(new Map());
  const currentPoll  = ref<Poll | null>(null);
  const isLoading    = ref(false);
  const visibleCount = ref(PAGE_SIZE);

  // No more banner — kept for backward compat
  const pendingNewPolls = ref<Poll[]>([]);
  const newPollCount    = computed(() => 0);

  const seenPollIds = loadSeenIds();
  const subscribedCommunities = new Set<string>();
  const unsubscribers = new Map<string, () => void>();
  // Per-community initial load tracking to avoid cross-community misclassification
  const initialLoadDoneByCommId = new Map<string, boolean>();
  // Recently-voted polls: Gun subscription won't overwrite vote counts during this window
  const recentlyVotedPolls = new Map<string, number>();
  const VOTE_PROTECTION_MS = 10_000; // 10s protection window after voting

  /**
   * Per-poll content vote state — confirmed from graph after each cast.
   * Replaces the stale localStorage Sets (upvoted-polls / downvoted-polls) that
   * lived in HomePage.vue and diverged from the actual graph state.
   */
  const myPollContentVotes = ref(loadMyPollContentVotes());
  const pendingPollsByCommunity = new Map<string, Map<string, Poll>>();
  let pendingPollsFlushTimer: ReturnType<typeof setTimeout> | null = null;
  const getPendingIncomingPollCount = () => {
    let total = 0;
    for (const queue of pendingPollsByCommunity.values()) total += queue.size;
    return total;
  };
  const logIncomingPollRate = createRateLogger('poll-incoming', () => ({
    queueDepth: getPendingIncomingPollCount(),
    subscribedCommunities: subscribedCommunities.size,
    pollsInStore: pollsMap.value.size,
  }));
  const logPollFlushRate = createRateLogger('poll-flush', () => ({
    queueDepth: getPendingIncomingPollCount(),
  }));

  function handlePollSyncUpdate(incomingPoll: Poll) {
    if (!incomingPoll?.id || !Array.isArray(incomingPoll.options) || incomingPoll.options.length === 0) {
      return;
    }
    injectPoll(incomingPoll);
  }

  BroadcastService.subscribe('poll-updated', handlePollSyncUpdate);
  WebSocketService.subscribe('poll-updated', handlePollSyncUpdate);

  function isVoteProtected(pollId: string): boolean {
    const ts = recentlyVotedPolls.get(pollId);
    if (!ts) return false;
    if (Date.now() - ts > VOTE_PROTECTION_MS) {
      recentlyVotedPolls.delete(pollId);
      return false;
    }
    return true;
  }

  function getTotalVotes(poll: Poll): number {
    if (typeof poll.totalVotes === 'number') return poll.totalVotes;
    return poll.options.reduce((sum, opt) => sum + (opt.votes || 0), 0);
  }

  /** Attempt to decrypt an encrypted poll and update the store */
  function tryDecryptPoll(poll: Poll) {
    if (!poll.isEncrypted || !poll.encryptedContent) return;
    PollService.decryptPoll(poll).then(decrypted => {
      if (decrypted !== poll && pollsMap.value.get(poll.id) === poll) {
        pollsMap.value.set(poll.id, decrypted);
        if (currentPoll.value?.id === poll.id) {
          currentPoll.value = decrypted;
        }
      }
    }).catch(() => { /* no key or decryption failed — keep encrypted version */ });
  }

  function processIncomingPoll(communityId: string, poll: Poll) {
    if (pollsMap.value.has(poll.id)) {
      const existing = pollsMap.value.get(poll.id)!;
      const normalizedPoll =
        existing.communityId && !poll.communityId
          ? { ...poll, communityId: existing.communityId }
          : poll;
      // During vote-protection, block only non-advancing updates.
      if (isVoteProtected(normalizedPoll.id) && getTotalVotes(normalizedPoll) <= getTotalVotes(existing)) return;
      // Don't overwrite a poll that has options with one that has none
      if (existing.options.length > 0 && normalizedPoll.options.length === 0) {
        return;
      }
      pollsMap.value.set(normalizedPoll.id, normalizedPoll);
      triggerRef(pollsMap); // new poll — sort order may change
      tryDecryptPoll(normalizedPoll);
      if (currentPoll.value?.id === normalizedPoll.id) {
        currentPoll.value = normalizedPoll;
      }
      return;
    }

    if (seenPollIds.has(poll.id)) {
      pollsMap.value.set(poll.id, poll);
      tryDecryptPoll(poll);
      return;
    }

    const isGenuinelyNew = poll.createdAt > APP_START_TIME;

    pollsMap.value.set(poll.id, poll);
    tryDecryptPoll(poll);
    seenPollIds.add(poll.id);
    // Flush persisted seen-IDs immediately for live arrivals
    if (initialLoadDoneByCommId.get(communityId) && isGenuinelyNew) {
      saveSeenIds(seenPollIds);
    }
    if (currentPoll.value?.id === poll.id) {
      currentPoll.value = poll;
    }
  }

  function scheduleIncomingPollsFlush() {
    if (pendingPollsFlushTimer) return;
    pendingPollsFlushTimer = setTimeout(() => {
      pendingPollsFlushTimer = null;
      let processed = 0;
      const queues = Array.from(pendingPollsByCommunity.entries());
      let cursor = 0;
      while (processed < INCOMING_POLL_BATCH_SIZE && queues.length > 0) {
        const [communityId, queue] = queues[cursor];
        const first = queue.values().next().value as Poll | undefined;
        if (first) {
          queue.delete(first.id);
          processIncomingPoll(communityId, first);
          processed++;
        }
        if (queue.size === 0) {
          pendingPollsByCommunity.delete(communityId);
          queues.splice(cursor, 1);
          if (queues.length === 0) break;
          if (cursor >= queues.length) cursor = 0;
          continue;
        }
        cursor = (cursor + 1) % queues.length;
      }
      if (processed > 0) logPollFlushRate(processed);
      if (pendingPollsByCommunity.size > 0) scheduleIncomingPollsFlush();
    }, INCOMING_POLL_FLUSH_MS);
  }

  function queueIncomingPoll(communityId: string, poll: Poll) {
    const queue = pendingPollsByCommunity.get(communityId) || new Map<string, Poll>();
    queue.set(poll.id, poll);
    pendingPollsByCommunity.set(communityId, queue);
    logIncomingPollRate();
    scheduleIncomingPollsFlush();
  }

  function flushCommunityIncomingPolls(communityId: string) {
    const queue = pendingPollsByCommunity.get(communityId);
    if (!queue) return;
    pendingPollsByCommunity.delete(communityId);
    for (const poll of queue.values()) {
      processIncomingPoll(communityId, poll);
    }
  }

  // ─── Computed ──────────────────────────────────────────────────────────────

  const polls = computed(() => Array.from(pollsMap.value.values()));

  const _sortedPollsCache = shallowRef<Poll[]>([]);

  /** Mirror of postStore.matchesVersion — both defer to the same authority. */
  function matchesVersion(p: Poll): boolean {
    return belongsToNamespace(p);
  }

  function rebuildSortedPolls() {
    _sortedPollsCache.value = Array.from(pollsMap.value.values())
      .filter(matchesVersion)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  watchEffect(() => {
    void pollsMap.value; // subscribe to shallowRef trigger
    rebuildSortedPolls();
  });

  const sortedPolls = computed(() => _sortedPollsCache.value);

  const activePolls  = computed(() => sortedPolls.value.filter(p => !isPollExpired(p)));
  const visiblePolls = computed(() => sortedPolls.value.slice(0, visibleCount.value));
  const hasMorePolls = computed(() => visibleCount.value < sortedPolls.value.length);

  // ─── Loading ───────────────────────────────────────────────────────────────

  const pendingLoads = new Map<string, Promise<void>>();

  async function loadPollsForCommunity(communityId: string): Promise<void> {
    // If a load is already in-flight, return the same promise to avoid orphaning it
    if (pendingLoads.has(communityId)) return pendingLoads.get(communityId)!;

    // Allow re-subscription if previous attempt yielded zero polls (GunDB was offline/slow)
    if (subscribedCommunities.has(communityId) || unsubscribers.has(communityId)) {
      const hasLiveSubscription = subscribedCommunities.has(communityId) && unsubscribers.has(communityId);
      const hasPolls = Array.from(pollsMap.value.values()).some(p => p.communityId === communityId);
      if (hasLiveSubscription && hasPolls) return Promise.resolve();
      // Clean up stale subscription state before re-subscribing
      const oldUnsub = unsubscribers.get(communityId);
      if (oldUnsub) { oldUnsub(); unsubscribers.delete(communityId); }
      subscribedCommunities.delete(communityId);
    }

    // ── Step 1: Local IndexedDB warmup (instant, zero network) ───────────────
    void PollService.loadLocalPollsForCommunity(communityId)
      .then((localPolls) => { localPolls.forEach((poll) => { injectPoll(poll); }); })
      .catch(() => { /* best-effort */ });

    // REST warmup is handled by dbWarmup.ts before this is called.
    // This function opens the Gun live-updates subscription only.
    const p = new Promise<void>((resolve) => {
      initialLoadDoneByCommId.set(communityId, false);
      const timeoutId = setTimeout(resolve, 15_000);
      const unsub = PollService.subscribeToPollsInCommunity(
        communityId,
        (poll) => {
          queueIncomingPoll(communityId, poll);
        },
        () => {
          flushCommunityIncomingPolls(communityId);
          clearTimeout(timeoutId);
          subscribedCommunities.add(communityId);
          initialLoadDoneByCommId.set(communityId, true);
          for (const id of pollsMap.value.keys()) seenPollIds.add(id);
          saveSeenIds(seenPollIds);
          resolve();
        },
      );
      unsubscribers.set(communityId, unsub);
    });
    pendingLoads.set(communityId, p);
    p.finally(() => { if (pendingLoads.get(communityId) === p) pendingLoads.delete(communityId); });
    return p;
  }

  // No-op — kept so existing components don't break
  function flushNewPolls() {
    pendingNewPolls.value = [];
  }

  function injectPoll(poll: Poll) {
    // Default-deny: only polls explicitly tagged for this namespace.
    if (!belongsToNamespace(poll)) return;
    const existing = pollsMap.value.get(poll.id);
    // Relay-only fields (never stored in Gun) — carry forward from existing entry
    // so Gun snapshot overwrites never silently clear them.
    // authorShowRealName/authorName are Gun-only: the relay REST feed
    // (/api/polls, consumed by dbWarmup) does not carry them, so a REST
    // snapshot must never clear what Gun already supplied — otherwise the
    // home feed falls back to a pseudonym for a poll whose author opted in.
    const relayFields = existing ? {
      viewCount:     poll.viewCount     ?? existing.viewCount,
      uniqueViewers: poll.uniqueViewers ?? existing.uniqueViewers,
      authorShowRealName: poll.authorShowRealName ?? existing.authorShowRealName,
      authorName:    poll.authorName    || existing.authorName,
    } : {
      viewCount:     poll.viewCount,
      uniqueViewers: poll.uniqueViewers,
    };
    if (!existing) {
      pollsMap.value.set(poll.id, { ...poll, ...relayFields });
      triggerRef(pollsMap);
      tryDecryptPoll(poll);
    } else if (poll.options.length > 0 && existing.options.length === 0) {
      pollsMap.value.set(poll.id, { ...poll, ...relayFields });
      triggerRef(pollsMap);
      tryDecryptPoll(poll);
    } else if (poll.options.length > 0 && getTotalVotes(poll) >= getTotalVotes(existing)) {
      if (!isVoteProtected(poll.id) || getTotalVotes(poll) > getTotalVotes(existing)) {
        pollsMap.value.set(poll.id, { ...poll, ...relayFields });
        triggerRef(pollsMap);
        tryDecryptPoll(poll);
      }
    } else if (poll.category && poll.category !== existing.category) {
      // Category arrived on a poll whose vote counts haven't changed —
      // merge category fields only and trigger so combinedFeed re-evaluates.
      pollsMap.value.set(poll.id, {
        ...existing,
        ...relayFields,
        category:  poll.category,
        tags:      poll.tags  ?? existing.tags,
        sentiment: poll.sentiment ?? existing.sentiment,
        nsfw:      poll.nsfw  ?? existing.nsfw,
      });
      triggerRef(pollsMap);
    }
    if (currentPoll.value?.id === poll.id) {
      currentPoll.value = pollsMap.value.get(poll.id) || currentPoll.value;
    }
    seenPollIds.add(poll.id);
  }

  function saveSeenNow() {
    saveSeenIds(seenPollIds);
  }

  function loadMorePolls() { visibleCount.value += PAGE_SIZE; }

  function resetVisibleCount() {
    visibleCount.value    = PAGE_SIZE;
    pendingNewPolls.value = [];
    // Note: initialLoadDoneByCommId is NOT reset here—it persists per community
    // across refreshes, so truly new polls after refresh correctly trigger banner
  }

  /**
   * Shrink pollsMap under memory pressure, keeping the visible window, the poll
   * being viewed, and any poll inside its post-vote protection window (dropping
   * one of those would discard a local vote count with nothing to reconcile
   * against). Everything else re-loads from Gun on scroll.
   *
   * Called by the memory watchdog — see the cleanup registration in main.ts.
   */
  function trimPollsToVisible(extra = PAGE_SIZE): number {
    const keep = new Set<string>();
    const ordered = sortedPolls.value;
    const limit = Math.min(ordered.length, visibleCount.value + extra);
    for (let i = 0; i < limit; i++) keep.add(ordered[i].id);
    if (currentPoll.value) keep.add(currentPoll.value.id);
    const now = Date.now();
    for (const [id, votedAt] of recentlyVotedPolls) {
      if (now - votedAt < VOTE_PROTECTION_MS) keep.add(id);
    }

    let removed = 0;
    for (const id of Array.from(pollsMap.value.keys())) {
      if (!keep.has(id)) { pollsMap.value.delete(id); removed++; }
    }
    return removed;
  }

  // ─── Create ────────────────────────────────────────────────────────────────

  async function createPoll(data: {
    communityId: string;
    question: string;
    description?: string;
    options: string[];
    durationDays: number;
    allowMultipleChoices: boolean;
    showResultsBeforeVoting: boolean;
    requireLogin: boolean;
    isPrivate: boolean;
    inviteCodeCount?: number;
    voteTrustPolicy?: import('../types/poll').VoteTrustPolicy;
  }) {
    // Force refresh so we always get the latest customUsername, not a stale cache
    const user = await UserService.getCurrentUser(true);
    const showReal = user.showRealName === true;
    const pollId = `poll-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    // Mirrors postStore.createPost: a customUsername IS the user's identity, so
    // always use it; only fall back to a pseudonym for users who never set one.
    const authorName = user.customUsername
      ? user.customUsername
      : (showReal
          ? (user.displayName || user.username)
          : generatePseudonym(pollId, user.id));
    const showRealName = showReal || !!user.customUsername;

    const poll = await PollService.createPoll({
      ...data, authorId: user.id, authorName, authorShowRealName: showRealName,
    }, pollId);

    pollsMap.value.set(poll.id, poll);
    seenPollIds.add(poll.id);
    saveSeenIds(seenPollIds);
    BroadcastService.broadcast('poll-updated', poll);
    void WebSocketService.broadcast('poll-updated', poll);

    try {
      const pollEvent = await EventService.createPollEvent({
        id: poll.id, communityId: data.communityId, question: data.question,
        description: data.description, options: data.options,
        durationDays: data.durationDays, allowMultipleChoices: data.allowMultipleChoices,
        showResultsBeforeVoting: data.showResultsBeforeVoting,
        requireLogin: data.requireLogin, isPrivate: data.isPrivate,
      });
      BroadcastService.broadcast('new-event', pollEvent);
      WebSocketService.broadcast('new-event', pollEvent);
    } catch (err) { console.warn('Failed to create signed poll event:', err); }

    return poll;
  }

  // ─── Vote ──────────────────────────────────────────────────────────────────

  /** `knownPoll`: the caller's copy, for pages that hold the poll outside the store. */
  async function voteOnPoll(pollId: string, optionIds: string[], knownPoll?: Parameters<typeof rememberVote>[0]) {
    // First, before any await: Home tells you how it turned out once the poll ends.
    const pick = <T extends { id: string }>(p: T | null | undefined) => (p?.id === pollId ? p : null);
    rememberVote(pollsMap.value.get(pollId) ?? pick(knownPoll) ?? pick(currentPoll.value), optionIds);

    const user     = await UserService.getCurrentUser();
    const original = pollsMap.value.get(pollId);
    const communityId = original?.communityId || currentPoll.value?.communityId;

    // Sweep expired vote-protection entries
    const now = Date.now();
    for (const [id, ts] of recentlyVotedPolls) {
      if (now - ts > VOTE_PROTECTION_MS) recentlyVotedPolls.delete(id);
    }

    // Mark as vote-protected BEFORE optimistic update to block stale Gun re-deliveries
    recentlyVotedPolls.set(pollId, now);

    if (original) {
      const optimistic: Poll = {
        ...original,
        options: original.options.map(opt =>
          optionIds.includes(opt.id) ? { ...opt, votes: opt.votes + 1 } : opt
        ),
      } as Poll;
      optimistic.totalVotes = optimistic.options.reduce((sum, opt) => sum + (opt.votes || 0), 0);
      pollsMap.value.set(pollId, optimistic);
      if (currentPoll.value?.id === pollId) currentPoll.value = optimistic;
    }
    try {
      await PollService.vote(pollId, optionIds, user.id, communityId);
      const canonical = await PollService.loadPoll(pollId, communityId);
      if (canonical) {
        pollsMap.value.set(pollId, canonical);
        if (currentPoll.value?.id === pollId) currentPoll.value = canonical;
      }
      const confirmed = canonical || pollsMap.value.get(pollId);
      if (confirmed) {
        BroadcastService.broadcast('poll-updated', confirmed);
        void WebSocketService.broadcast('poll-updated', confirmed);
      }
    } catch (err) {
      console.warn('Vote failed — rolling back', err);
      recentlyVotedPolls.delete(pollId);
      if (original) {
        pollsMap.value.set(pollId, original);
        if (currentPoll.value?.id === pollId) currentPoll.value = original;
      }
      throw err;
    }
  }

  /** This user's content vote on a poll card (not an option), or null. */
  function myPollContentVote(pollId: string): 'up' | 'down' | null {
    return myPollContentVotes.value.get(pollId) ?? null;
  }

  /**
   * Toggle a poll content vote. Clicking the same direction again removes the
   * vote. Mirrors the postStore.toggleVote pattern exactly: optimistic update →
   * service call → graph reconciliation → myPollContentVotes updated.
   *
   * Replaces the old upvotedPollsCache / downvotedPollsCache localStorage sets
   * in HomePage.vue which diverged from the graph on any failed write.
   */
  async function togglePollContentVote(pollId: string, direction: 'up' | 'down') {
    const user = await UserService.getCurrentUser();
    const original = pollsMap.value.get(pollId);
    const communityId = original?.communityId || currentPoll.value?.communityId;

    const previous = myPollContentVote(pollId);
    // Toggle: same direction → remove; different → switch
    const predicted = previous === direction ? null : direction;

    // Optimistic update on counts — use original (pre-optimistic) counts as base
    // so the delta is applied exactly once. Using pollsMap current value risks
    // double-counting if hydrateCommentCounts already set the correct relay value.
    const baseUpvotes   = original?.upvotes   ?? 0;
    const baseDownvotes = original?.downvotes ?? 0;
    const uDelta = (predicted === 'up' ? 1 : 0) - (previous === 'up' ? 1 : 0);
    const dDelta = (predicted === 'down' ? 1 : 0) - (previous === 'down' ? 1 : 0);
    if (original) {
      const optimistic: Poll = {
        ...original,
        upvotes:   Math.max(0, baseUpvotes   + uDelta),
        downvotes: Math.max(0, baseDownvotes + dDelta),
        score:     Math.max(0, baseUpvotes   + uDelta) - Math.max(0, baseDownvotes + dDelta),
      };
      pollsMap.value.set(pollId, optimistic);
      if (currentPoll.value?.id === pollId) currentPoll.value = optimistic;
    }

    // Optimistic vote state
    if (predicted) myPollContentVotes.value.set(pollId, predicted);
    else myPollContentVotes.value.delete(pollId);
    myPollContentVotes.value = new Map(myPollContentVotes.value);
    saveMyPollContentVotes(myPollContentVotes.value);

    try {
      // Pass original (pre-optimistic) counts so voteOnPollContent applies the
      // delta from the correct baseline — not from the optimistic value which
      // would double-count the user's contribution.
      const patch = await PollService.voteOnPollContent(
        pollId, direction, user.id, communityId,
        { upvotes: baseUpvotes, downvotes: baseDownvotes, previous },
      );
      const current = pollsMap.value.get(pollId);
      if (current) {
        const updated = { ...current, ...patch };
        pollsMap.value.set(pollId, updated);
        if (currentPoll.value?.id === pollId) currentPoll.value = updated;
        BroadcastService.broadcast('poll-updated', updated);
        void WebSocketService.broadcast('poll-updated', updated);
      }

      // After relay DB has had time to index the new vote, re-fetch the
      // authoritative tally so the displayed count is correct.
      setTimeout(async () => {
        try {
          const tallies = await fetchVoteTallies([pollId]);
          const tally = tallies[pollId];
          if (tally && typeof tally.upvotes === 'number') {
            const latest = pollsMap.value.get(pollId);
            if (latest) {
              const refreshed = { ...latest, ...tally };
              pollsMap.value.set(pollId, refreshed);
              if (currentPoll.value?.id === pollId) currentPoll.value = refreshed;
            }
          }
        } catch { /* non-fatal */ }
      }, 500);
    } catch (err) {
      // Roll back optimistic changes
      console.warn('Poll content vote failed — rolling back', err);
      if (previous) myPollContentVotes.value.set(pollId, previous);
      else myPollContentVotes.value.delete(pollId);
      myPollContentVotes.value = new Map(myPollContentVotes.value);
      saveMyPollContentVotes(myPollContentVotes.value);
      if (original) {
        pollsMap.value.set(pollId, original);
        if (currentPoll.value?.id === pollId) currentPoll.value = original;
      }
      throw err;
    }
  }

  async function voteOnPollContent(pollId: string, direction: 'up' | 'down') {
    return togglePollContentVote(pollId, direction);
  }

  function upvotePoll(pollId: string) { return togglePollContentVote(pollId, 'up'); }
  function downvotePoll(pollId: string) { return togglePollContentVote(pollId, 'down'); }

  // ─── Select ────────────────────────────────────────────────────────────────

  async function selectPoll(pollId: string, communityId?: string) {
    isLoading.value = true;
    try {
      const existing = pollsMap.value.get(pollId);
      if (existing && existing.options.length > 0) {
        tryDecryptPoll(existing);
        currentPoll.value = existing;
        return;
      }
      const poll = await PollService.loadPollWithApiFallback(pollId, communityId);
      if (poll) {
        pollsMap.value.set(poll.id, poll);
        tryDecryptPoll(poll);
        currentPoll.value = poll;
      } else {
        currentPoll.value = null;
      }
    } finally {
      isLoading.value = false;
    }
  }

  // ─── Refresh ───────────────────────────────────────────────────────────────

  async function refreshCommunityPolls(communityId: string) {
    pendingPollsByCommunity.delete(communityId);
    const unsub = unsubscribers.get(communityId);
    if (unsub) unsub();
    unsubscribers.delete(communityId);
    subscribedCommunities.delete(communityId);
    initialLoadDoneByCommId.delete(communityId);
    pendingLoads.delete(communityId);
    const toDelete = [...pollsMap.value.entries()]
      .filter(([, p]) => p.communityId === communityId)
      .map(([id]) => id);
    for (const id of toDelete) {
      pollsMap.value.delete(id);
      recentlyVotedPolls.delete(id);
    }
    resetVisibleCount();
    await loadPollsForCommunity(communityId);
  }

  // ── Category patch watcher ────────────────────────────────────────────────
  // Gun's map().on() doesn't fire for property updates on existing nodes,
  // and loadPollFromGun fails silently when options time out (300ms).
  // Instead we subscribe directly to the category leaf of each poll node
  // and patch it onto the in-memory poll without re-fetching options.

  function patchPollCategory(pollId: string, data: { category?: string; tags?: string; sentiment?: string; nsfw?: any }) {
    const existing = pollsMap.value.get(pollId);
    if (!existing) return;
    const tags = data.tags
      ? data.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
      : existing.tags;
    pollsMap.value.set(pollId, {
      ...existing,
      ...(data.category  ? { category:  data.category  }              : {}),
      ...(tags?.length   ? { tags }                                    : {}),
      ...(data.sentiment ? { sentiment: data.sentiment as Poll['sentiment'] } : {}),
      ...(data.nsfw      ? { nsfw: true }                              : {}),
    });
    // Trigger so combinedFeed re-evaluates — category change affects which
    // filter tab this poll appears under.
    triggerRef(pollsMap);
    if (currentPoll.value?.id === pollId) {
      currentPoll.value = pollsMap.value.get(pollId)!;
    }
  }

  // Subscribe to category updates on all gun poll paths.
  // Called once after initial load so we only watch polls already in the store.
  function watchCategoryUpdates() {
    try {
      const gun = GunService.getGun();

      // v4/polls/<id> — global feed path
      gun.get('polls').map().on((data: any, pollId: string) => {
        if (!data || !pollId || pollId === '_' || !data.category) return;
        // Only patch — don't trigger a full reload
        patchPollCategory(pollId, data);
      });

      // v4/communities/<cid>/polls/<id> — community feed path
      // Use a flat map on the polls node directly (namespaced proxy handles v4 prefix)
      // Each poll appears in both gun.get('polls') and community paths;
      // the global polls subscription above covers all polls already loaded.
      // For community-specific updates, subscribe to each community's polls node.
      // This is handled incrementally as communities load rather than a nested map
      // (gun.map().get().map() is not reliable across Gun versions).
      const knownCommunityIds = new Set(polls.value.map(p => p.communityId).filter(Boolean));
      for (const cid of knownCommunityIds) {
        gun.get('communities').get(cid).get('polls').map().on((data: any, pollId: string) => {
          if (!data || !pollId || pollId === '_' || !data.category) return;
          patchPollCategory(pollId, data);
        });
      }
    } catch { /* GunService not ready yet — categories will load on next poll fetch */ }
  }

  onScopeDispose(() => {
    if (pendingPollsFlushTimer) {
      clearTimeout(pendingPollsFlushTimer);
      pendingPollsFlushTimer = null;
    }
    pendingPollsByCommunity.clear();
    for (const unsub of unsubscribers.values()) unsub();
    initialLoadDoneByCommId.clear();
    pendingLoads.clear();
  });

  // Start watching after a short delay so initial load completes first
  setTimeout(watchCategoryUpdates, 3000);

  /** Apply relay-derived tally to a poll in pollsMap without a full reload. */
  function patchPollTally(pollId: string, tally: { upvotes: number; downvotes: number; score: number }) {
    const existing = pollsMap.value.get(pollId);
    if (!existing) return;
    const upvotes   = Math.max(tally.upvotes   ?? 0, existing.upvotes   ?? 0);
    const downvotes = Math.max(tally.downvotes ?? 0, existing.downvotes ?? 0);
    const patched = { ...existing, upvotes, downvotes, score: upvotes - downvotes };
    pollsMap.value.set(pollId, patched);
    if (currentPoll.value?.id === pollId) currentPoll.value = patched;
  }

  /** Apply relay-derived view counts to polls in pollsMap without a full reload. */
  function patchViewCounts(counts: Record<string, { viewCount: number; uniqueViewers: number }>) {
    let changed = false;
    for (const [pollId, vc] of Object.entries(counts)) {
      const existing = pollsMap.value.get(pollId);
      if (!existing) continue;
      const patched = { ...existing, viewCount: vc.viewCount, uniqueViewers: vc.uniqueViewers };
      pollsMap.value.set(pollId, patched);
      if (currentPoll.value?.id === pollId) currentPoll.value = patched;
      changed = true;
    }
    if (changed) triggerRef(pollsMap);
  }

  /**
   * Drop polls that do not belong to the current active namespace (eradicate v3
   * when running v4). Counterpart to postStore.purgeLegacyPosts; kept in step
   * with matchesVersion, so an untagged (relay-sourced) poll is NOT purged.
   */
  async function purgeLegacyPolls(): Promise<number> {
    const removed: string[] = [];
    for (const [id, poll] of pollsMap.value) {
      if (!belongsToNamespace(poll)) removed.push(id);
    }
    if (removed.length === 0) return 0;

    for (const id of removed) pollsMap.value.delete(id);
    triggerRef(pollsMap);

    // Best-effort local Gun cache clear, same as the post purge.
    try {
      const gun = GunService?.getGun?.();
      if (gun && typeof gun.get === 'function') {
        for (const id of removed) {
          try {
            gun.get('polls').get(id).put(null);
          } catch { /* best-effort */ }
        }
      }
    } catch { /* ignore */ }

    return removed.length;
  }

  return {
    polls, pollsMap, currentPoll, isLoading,
    sortedPolls, activePolls,
    visiblePolls, hasMorePolls, visibleCount,
    newPollCount, pendingNewPolls,
    loadPollsForCommunity, loadMorePolls, resetVisibleCount, trimPollsToVisible,
    flushNewPolls, injectPoll, saveSeenNow, purgeLegacyPolls,
    createPoll, voteOnPoll, selectPoll,
    voteOnPollContent, upvotePoll, downvotePoll,
    myPollContentVote, togglePollContentVote, patchPollTally, patchViewCounts,
    refreshCommunityPolls,
  };
});