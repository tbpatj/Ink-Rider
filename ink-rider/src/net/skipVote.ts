// Vote to skip a wait: any screen that waits on a timer can let each player
// vote to move on, and when everyone has, the wait ends.
//
//   skip {v}   player → everyone: I vote to skip the wait named v
//
// The key names the wait ("vs:3:results"), so a vote never carries over to
// the next one. Everyone records every vote, to show the count; only whoever
// owns the wait (the host, for versus) acts on them. Nothing here knows about
// any particular mode.
import { room } from '../state';
import { gameMsg } from './socket';

const votes = new Map<string, Set<string>>();

/** The wait the player can vote on right now (Enter or a tap), or null. */
let offered: string | null = null;

/** Hook: a vote arrived or was cast, to redraw a count. */
export const skipEvents = { changed: (): void => {} };

const valid = (key: unknown): key is string => typeof key === 'string' && key.length > 0 && key.length <= 60;

function record(key: string, id: string): void {
  let set = votes.get(key);
  if (!set) votes.set(key, (set = new Set()));
  if (set.has(id)) return;
  set.add(id);
  skipEvents.changed();
}

/** Offer a wait to vote on (or none). Votes for any other wait are dropped. */
export function offerSkip(key: string | null): void {
  if (offered === key) return;
  offered = key;
  // Earlier waits are over; a vote for this one that arrived early is kept.
  for (const k of votes.keys()) if (k !== key) votes.delete(k);
}

/** The wait on offer now, if any. */
export const skipOffered = (): string | null => offered;

/** Vote to skip the wait on offer (or the one named). False if there is nothing to vote on. */
export function voteSkip(key: string | null = offered): boolean {
  if (!key || key !== offered || !room.me) return false;
  if (votes.get(key)?.has(room.me)) return true;
  record(key, room.me);
  gameMsg({ k: 'skip', v: key });
  return true;
}

/** Who has voted to skip this wait. */
export const skipVoters = (key: string | null): ReadonlySet<string> => (key && votes.get(key)) || new Set();

/** Has everyone in `ids` voted to skip? (False for nobody.) */
export const allVoted = (key: string, ids: readonly string[]): boolean => {
  const set = votes.get(key);
  return !!set && ids.length > 0 && ids.every((id) => set.has(id));
};

/** Waits remembered at most: a vote can arrive just before we reach its screen. */
const MAX_KEYS = 8;

/** A `skip` from another player. Kept even if it is for a wait we haven't reached yet. */
export function onSkipMsg(from: string, d: Record<string, unknown>): void {
  if (!valid(d.v) || !room.peers.has(from)) return;
  if (!votes.has(d.v) && votes.size >= MAX_KEYS) votes.delete(votes.keys().next().value as string);
  record(d.v, from);
}
