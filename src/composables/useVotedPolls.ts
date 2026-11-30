import { ref, type Ref } from 'vue';
import { VoteTrackerService } from '../services/voteTrackerService';

/** Fired by VoteTrackerService.recordVote so every open card can update. */
export const VOTE_RECORDED_EVENT = 'echo:vote-recorded';

const voted = ref<ReadonlySet<string>>(new Set());
const loaded = ref(false);
let loading: Promise<void> | null = null;

export function refreshVotedPolls(): Promise<void> {
  loading = VoteTrackerService.getMyVotes()
    .then(records => { voted.value = new Set(records.map(r => r.pollId)); })
    .catch(() => { /* keep what we had */ })
    .finally(() => { loaded.value = true; });
  return loading;
}

if (typeof window !== 'undefined') {
  window.addEventListener(VOTE_RECORDED_EVENT, (e: Event) => {
    const pollId = (e as CustomEvent<{ pollId?: string }>).detail?.pollId;
    if (pollId) voted.value = new Set([...voted.value, pollId]);
  });
}

/**
 * The polls this device has voted in, read once and shared by every card.
 * `loaded` stays false until the first read finishes, so callers can keep
 * blind results hidden instead of flashing them.
 */
export function useVotedPolls(): { voted: Ref<ReadonlySet<string>>; loaded: Ref<boolean> } {
  if (!loading) void refreshVotedPolls();
  return { voted, loaded };
}
