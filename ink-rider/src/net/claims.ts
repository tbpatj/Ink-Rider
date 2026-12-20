// Claims: things one rider uses up for everyone (a pickup, a mine, a trap
// line, a tennis ball), kept the same on every screen with as few messages as
// we can manage. This is only the mechanism; what each key means is game
// policy (game/claims.ts sets claimRules). See docs/plan-multiplayer-sync.md.
//
//   took {e, l: [key, at, key, at, ...]}        claims by the sender
//   took {e, l: [key, at, by, ...], s: 1}       the host's whole list, to a newcomer
//
// `at` is the shared clock (sharedNow, ms) when it happened, never changed on
// the way. Every client applies every claim with the same rule (merge), so
// they all end up with the same holder without asking anyone: the first take
// wins, and a take after the thing came back is a new one. Our own take shows
// at once; the rare time someone else's turns out earlier, its undo runs.
// Nothing is sent for anything coming back: everyone works it out from `at`.
//
// `e` is the epoch, "scope:round": a screen, a race, versus; and within it a
// round that only goes up. Claims from an earlier round or another scope
// don't count here; ones from a round we haven't reached yet (its message
// is still on its way to us) wait a moment for it. A `local` round keeps
// claims to ourselves (versus test rides while drawing).
import { room } from '../state';
import { gameMsg, isOpen, net } from './socket';

export interface Claim {
  by: string;
  /** Shared clock, ms. */
  at: number;
  /** Ms after `at` that the thing is back (Infinity: not this round), fixed when the claim lands. */
  back: number;
  /** Made while sharing (not a local test ride). */
  shared: boolean;
}

export interface Epoch {
  scope: string;
  round: number;
  /** Claims stay on our screen. */
  local: boolean;
}

/** Game policy (game/claims.ts). */
export const claimRules = {
  /** The epoch now: the same on every client at the same point of the game. */
  epoch: (): Epoch => ({ scope: '', round: 0, local: true }),
  /** Ms after a claim that its thing is back (Infinity: not this round). The same on every client. */
  back: (_key: string): number => Infinity,
  /** Is someone's claim believable (a player in play, near enough to it)? */
  believe: (_from: string, _key: string): boolean => true,
  /** Is what this claim is about over for good, so forgetting it changes nothing (a ball long landed)? */
  over: (_key: string, _c: Claim, _now: number): boolean => false,
  /** Does this claim outlast a new round of the same scope? */
  keep: (_key: string, _c: Claim): boolean => false,
  /** Someone else's claim now holds. `late`: from a newcomer's list, long done (no blast or toast). */
  took: (_key: string, _c: Claim, _late: boolean): void => {},
};

/** Shared time, ms: the server's clock as worked out from pings. */
export const sharedNow = (): number => Date.now() + net.clockOffset;
/** Have we heard the server's clock yet? Nothing is sent before. */
const clockKnown = (): boolean => net.bestRtt !== Infinity;

/** Every claim we know of this epoch, by key. */
export const claims = new Map<string, Claim>();


/** At most this many claims kept (a whole map's worth); the ones that came back go first. */
const MAX_CLAIMS = 3000;
/** Claims further than this from our clock are garbage. */
const MAX_SKEW = 30000;
/** Claims to send go out at most this often (the first at once). */
const BATCH_MS = 100;
/** Our claims kept this long, to send again if the server says it dropped messages. */
const RESEND_MS = 10000;
/** A `took` for an epoch we haven't reached waits this long for us to get there. */
const AHEAD_MS = 3000;
/** Claims still to go out, at most (a long time without a connection). */
const MAX_QUEUED = 2000;
/** Claims go out in messages of at most about this many bytes (the server drops big ones). */
const LIST_BYTES = 8000;

/**
 * Our own claims' undos. Kept as long as someone else's earlier claim can
 * still reach us: a resend after a throttle goes back RESEND_MS, and a claim
 * for a round we hadn't reached waits up to AHEAD_MS.
 */
const undos = new Map<string, { fn: (winner: string) => void; t: number }>();
const UNDO_KEEP = RESEND_MS + AHEAD_MS + 2000;

let epoch: Epoch = { scope: '', round: -1, local: true };
const epochKey = (e: Epoch = epoch): string => `${e.scope}:${e.round}`;
/** Claims waiting to go out, a batch per epoch (sent as that epoch's, even after it ends). */
let queue: { e: string; l: (string | number)[] }[] = [];
const queued = (): number => queue.reduce((n, b) => n + b.l.length / 2, 0);
let lastSend = -1e9;
let timer: ReturnType<typeof setTimeout> | undefined;
let recent: { key: string; at: number; e: string }[] = [];
let ahead: { from: string; d: Record<string, unknown>; t: number }[] = [];

/** Is the thing behind this key there (nobody's claim, or it came back)? */
export function isFree(key: string, now = sharedNow()): boolean {
  const c = claims.get(key);
  return !c || now >= c.at + c.back;
}

/** The claim on a key that holds now, if its thing hasn't come back. */
export function heldClaim(key: string, now = sharedNow()): Claim | undefined {
  const c = claims.get(key);
  return c && now < c.at + c.back ? c : undefined;
}

/**
 * Put claim c on key, if it wins. Two takes far enough apart that the thing
 * came back in between are both fine: the later one stays, whichever arrives
 * first. Closer than that it's a contest: the earlier (at, by) holds, and if
 * that turns out not to be ours, our undo runs. Returns whether c holds now.
 */
function merge(key: string, c: Claim): boolean {
  const old = claims.get(key);
  if (old) {
    const first = old.at <= c.at ? old : c;
    if (Math.abs(c.at - old.at) >= first.back) {
      if (old.at > c.at) return false; // an older take, long since back
    } else {
      if (old.at < c.at || (old.at === c.at && old.by <= c.by)) return false; // a contest: the earlier stays
      if (old.by === room.me) { undos.get(key)?.fn(c.by); undos.delete(key); } // we lost it
    }
  } else if (claims.size >= MAX_CLAIMS) prune();
  claims.set(key, c);
  return true;
}

/**
 * Room for more: the claims that came back first, then ones whose thing is
 * long over (claimRules.over: a tennis ball's flight), and only then the oldest.
 */
function prune(): void {
  const now = sharedNow();
  for (const [k, c] of claims) if (now >= c.at + c.back || claimRules.over(k, c, now)) claims.delete(k);
  while (claims.size >= MAX_CLAIMS) claims.delete(claims.keys().next().value!);
}

/**
 * We took it: claimed for us now (or at `at`, e.g. a physics step's time),
 * and sent. `undo` puts back what taking it did, should someone (`winner`)
 * turn out to have taken it first. False if it isn't free.
 */
export function claim(key: string, undo?: (winner: string) => void, at = sharedNow()): boolean {
  syncEpoch();
  if (!isFree(key, at)) return false;
  const c: Claim = { by: room.me ?? '', at: Math.round(at), back: claimRules.back(key), shared: !epoch.local };
  if (!merge(key, c)) return false;
  if (undo) undos.set(key, { fn: undo, t: performance.now() });
  if (c.shared) {
    // Queued even while the socket is down: it goes when we're back.
    const e = epochKey(), last = queue[queue.length - 1];
    if (last?.e === e) last.l.push(key, c.at); else queue.push({ e, l: [key, c.at] });
    while (queued() > MAX_QUEUED) { queue[0].l.splice(0, 2); if (!queue[0].l.length) queue.shift(); } // the oldest go
    recent.push({ key, at: c.at, e });
    flushSoon();
  }
  return true;
}

function flushSoon(): void {
  if (timer !== undefined) return;
  const wait = clockKnown() ? lastSend + BATCH_MS - performance.now() : BATCH_MS;
  if (wait <= 0) flush();
  else timer = setTimeout(flush, wait);
}

/** Send what's waiting now: before a message that should not overtake it (a finish, an out). */
export const flushClaims = (): void => flush();

function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  if (!queue.length) return;
  // Not before our `at`s are on the server's clock, nor while the socket is down: try again shortly.
  if (!clockKnown() || !room.code || !isOpen()) { timer = setTimeout(flush, BATCH_MS * 2.5); return; }
  for (const b of queue) sendList(b.e, b.l, 2);
  queue = [];
  lastSend = performance.now();
}

/** Each frame: catch a new epoch; let old undos and resends go. */
export function tickClaims(): void {
  syncEpoch();
  const t = performance.now();
  for (const [k, u] of undos) if (t - u.t > UNDO_KEEP) undos.delete(k);
  if (recent.length && sharedNow() - recent[0].at > RESEND_MS) recent = recent.filter((r) => sharedNow() - r.at <= RESEND_MS);
  if (ahead.length && t - ahead[0].t > AHEAD_MS) ahead = ahead.filter((a) => t - a.t <= AHEAD_MS);
}

/**
 * A new scope drops every claim; a new round of the same one keeps what
 * `keep` keeps. Then whatever was waiting for this epoch is applied.
 */
function syncEpoch(): void {
  const e = claimRules.epoch();
  if (e.scope === epoch.scope && e.round === epoch.round && e.local === epoch.local) return;
  flush(); // what was taken in the old one goes out as the old one's (or waits, tagged with it)
  const sameScope = e.scope === epoch.scope;
  epoch = e;
  for (const [k, c] of claims) if (!sameScope || !c.shared || !claimRules.keep(k, c)) claims.delete(k);
  for (const k of undos.keys()) if (!claims.has(k)) undos.delete(k);
  const waiting = ahead;
  ahead = [];
  for (const a of waiting) onTookMsg(a.from, a.d, a.t);
}

/** Forget our claims that stayed on our screen (versus test rides): a fresh test ride has everything back. */
export function clearLocalClaims(): void {
  for (const [k, c] of claims) if (!c.shared) { claims.delete(k); undos.delete(k); }
}

/** Forget every claim (a new screen, match or race: everything back). */
export function clearClaims(): void {
  claims.clear();
  undos.clear();
  queue = [];
  recent = [];
}

const okKey = (k: unknown): k is string => typeof k === 'string' && k.length > 0 && k.length <= 100;

/** "scope:round" → which way it is from ours: 0 ours, 1 ahead (or another scope), -1 behind. */
function compareEpoch(e: unknown): number {
  if (typeof e !== 'string') return -1;
  const i = e.lastIndexOf(':'), scope = e.slice(0, i), round = Number(e.slice(i + 1));
  if (i < 0 || !Number.isInteger(round)) return -1;
  if (scope !== epoch.scope) return 1; // maybe where we're going: it waits, and goes if we don't get there
  return round === epoch.round ? 0 : round > epoch.round ? 1 : -1;
}

/** `took` from someone: their claims, or (from the host, `s`) everyone's. */
export function onTookMsg(from: string, d: Record<string, unknown>, got = performance.now()): void {
  syncEpoch();
  if (!Array.isArray(d.l)) return;
  const where = compareEpoch(d.e);
  if (where > 0 && ahead.length < 50 && performance.now() - got <= AHEAD_MS) ahead.push({ from, d, t: got });
  const list = d.l, whole = d.s === 1, now = sharedNow();
  // While our claims are local (drawing), the host's list still counts: it's what lasts into the race (mines).
  if (where !== 0 || (epoch.local && !whole)) return;
  if (whole && from !== room.host) return;
  const n = whole ? 3 : 2;
  for (let i = 0; i + n <= list.length && i < MAX_CLAIMS * n; i += n) {
    const key = list[i], at = list[i + 1], by = whole ? list[i + 2] : from;
    if (!okKey(key) || typeof at !== 'number' || !Number.isFinite(at) || typeof by !== 'string' || by === room.me) continue;
    if (!whole && (Math.abs(at - now) > MAX_SKEW || !claimRules.believe(from, key))) continue;
    const c: Claim = { by, at, back: claimRules.back(key), shared: true };
    if (merge(key, c)) claimRules.took(key, c, whole);
  }
}

/**
 * The host's list, to a newcomer (after the screen, match or race, which set
 * the epoch): only what's still gone, in messages small enough for the
 * server, a little apart so they don't trip its rate limit.
 */
export function sendClaimsTo(to: string): void {
  syncEpoch();
  const now = sharedNow(), l: (string | number)[] = [];
  for (const [k, c] of claims) if (c.shared && now < c.at + c.back && !claimRules.over(k, c, now)) l.push(k, c.at, c.by);
  sendList(epochKey(), l, 3, to);
}

/**
 * A list of claims (n values each: key, at[, by]) as `took` messages of at
 * most LIST_BYTES, the later ones a little apart so they don't trip the
 * server's rate limit. In order: what was sent before them arrives first.
 */
function sendList(e: string, l: (string | number)[], n: 2 | 3, to?: string): void {
  const msgs: (string | number)[][] = [[]];
  let size = 0;
  for (let i = 0; i + n <= l.length; i += n) {
    const one = l.slice(i, i + n), bytes = JSON.stringify(one).length;
    if (size + bytes > LIST_BYTES && msgs[msgs.length - 1].length) { msgs.push([]); size = 0; }
    msgs[msgs.length - 1].push(...one);
    size += bytes;
  }
  const send = (m: (string | number)[]): void => gameMsg(n === 3 ? { k: 'took', e, l: m, s: 1 } : { k: 'took', e, l: m }, to);
  msgs.forEach((m, i) => { if (!m.length) return; if (i) setTimeout(() => send(m), i * 50); else send(m); });
}

/** The server dropped some of what we sent: our recent claims again (applying one twice changes nothing). */
export function resendClaims(): void {
  const l: (string | number)[] = [], e = epochKey();
  for (const r of recent) if (r.e === e) l.push(r.key, r.at);
  sendList(e, l, 2);
}

/** The server's clock is known at last (the offset was 0): our claims so far, none sent yet, move onto it. */
export function shiftOwnClaims(delta: number): void {
  for (const c of claims.values()) if (c.by === room.me) c.at = Math.round(c.at + delta);
  for (const r of recent) r.at = Math.round(r.at + delta);
  for (const b of queue) for (let i = 1; i < b.l.length; i += 2) b.l[i] = Math.round((b.l[i] as number) + delta);
}
