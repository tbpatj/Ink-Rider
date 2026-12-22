// The loose blocks in play: made from the track's objects, stepped with our
// ride, put back at a new start, and kept the same on every screen.
//
// Everyone runs the same physics (physics/blocks.ts) for themselves. That
// alone would drift apart, so a block belongs to whoever moved it last, and
// they tell the others where it is while it moves, and once more when it has
// come to rest:
//
//   blk {e, l: [id, x, y, a, vx, vy, w, ...], t: [ms, ...]}
//                              where the sender's blocks are, and how long ago
//                              each was last touched
//   blk {e, h: [id, ...]}      put back where they started
//
// Those nobody has touched (they fell, a pendulum hit them) are told of by
// the lowest id of the players riding.
//
// `e` is the claims' epoch (net/claims.ts): a new round or screen puts every
// block back without a word, and late news of the old one doesn't count.
import { DT } from '../physics/constants';
import { blocks, newBlock, sendHome, stepBlocks, UNTOUCHED, wake, wakeRound, within, type Block, type BlockDef } from '../physics/blocks';
import { contentVersion, objOn } from '../track/content';
import { blockBox, blockMass, blockNow } from '../track/gadgets';
import { objs, objVersion } from '../track/objects';
import { segVersion } from '../track/track';
import { claimRules, sharedNow } from '../net/claims';
import { gameMsg, type GameMessage } from '../net/socket';
import { sync as rate } from '../net/sync';
import { room } from '../state';
import { r1, type Vec } from '../util/math';
import { sceneTau } from './clock';
import { objFields, partsRound } from './hazards';

/** Us, as Block.owner says it. */
const ME = '*';
/** Having touched a block this lately, we know better than someone else where it is, ms. */
const TOUCHED = 250;

let madeObj = -1, madeContent = -1, lines = -1;
/** Word of blocks we don't have yet (joining: the objects come after). */
const early = new Map<string, { from: string; v: number[]; mine: number; t: number }>();
/** Such word is good for this long, ms. */
const EARLY_MS = 5000;
/** When blocks were deleted: word still on its way then isn't early but late. */
const gone = new Map<string, number>();
const LATE_MS = 2000;

const sameDef = (a: BlockDef, b: BlockDef): boolean => a.x === b.x && a.y === b.y && a.a === b.a && a.w === b.w && a.h === b.h && a.mass === b.mass;

/** Make the blocks what the objects say: new ones, changed ones put back, gone ones dropped. */
function sync(): void {
  if (madeObj !== objVersion || madeContent !== contentVersion) {
    madeObj = objVersion; madeContent = contentVersion;
    const on = objOn('block');
    for (const id of blocks.keys()) if (!on || objs.get(id)?.kind !== 'block') { blocks.delete(id); gone.set(id, performance.now()); }
    if (on) for (const o of objs.values()) {
      if (o.kind !== 'block') continue;
      const def = { id: o.id, ...blockBox(o), mass: blockMass(o) }, had = blocks.get(o.id);
      if (had && sameDef(had.def, def)) continue;
      const b = newBlock(def);
      blocks.set(o.id, b);
      const e = early.get(o.id);
      if (e) { early.delete(o.id); if (performance.now() - e.t < EARLY_MS) put(b, e.from, e.v, e.mine); }
    }
    for (const b of blocks.values()) if (!b.home) wake(b); // what it leant on may be gone
  }
  if (lines !== segVersion) { lines = segVersion; for (const b of blocks.values()) if (!b.home) wake(b); }
}

let epoch = '';
const epochNow = (): string => { const e = claimRules.epoch(); return `${e.scope}:${e.round}`; };

/** A new round or screen: every block back, and old word of them forgotten. */
function checkEpoch(): void {
  const e = epochNow();
  if (e === epoch) return;
  epoch = e;
  early.clear(); gone.clear();
  for (const b of blocks.values()) sendHome(b);
}

/** On by one step, ending at τ = t (shared time ms). */
function step(t: number, ms: number): void {
  const list = [...blocks.values()].filter((b) => !b.home);
  if (!list.length) return;
  const { parts, n } = partsRound(list, t, ms);
  stepBlocks(parts, n, objFields());
}

/** When our ride last took a step, and since when it has been going (performance.now()). */
let rode = -1e9, since = 0;

/** A step of our ride is coming: the blocks first. Riding lets go of every one still where it was put. */
export function stepWithRide(t: number, ms: number): void {
  if (!blocks.size) return;
  const now = performance.now();
  if (now - rode > RIDING) since = now;
  rode = now;
  for (const b of blocks.values()) if (b.home && !b.lost) wake(b);
  step(t, ms);
}

let acc = 0;

/** Each frame. `riding`: our ride is stepping them. If not they stand still, unless someone else is moving them. */
export function tickBlocks(dt: number, riding: boolean, floor: number): void {
  checkEpoch();
  sync();
  if (!blocks.size) return;
  const fade = Math.exp(-dt / 0.08);
  for (const b of blocks.values()) {
    b.ex *= fade; b.ey *= fade; b.ea *= fade;
    if (b.y > floor) { sendHome(b); b.lost = true; } // fell out of the world
  }
  if (riding) { acc = 0; return; }
  const theirs = room.peers.size > 0 && [...blocks.values()].some((b) => b.awake && !b.home);
  if (!theirs) { acc = 0; for (const b of blocks.values()) { b.px = b.x; b.py = b.y; b.pa = b.a; } return; }
  acc = Math.min(acc + dt, 0.1);
  for (; acc >= DT; acc -= DT) step(sceneTau() - acc, sharedNow() - acc * 1000);
}

/**
 * A new start: the blocks go back, except those someone else still here moved
 * last (they may be standing on them).
 */
export function resetBlocks(): void {
  sync();
  const back: string[] = [];
  for (const b of blocks.values()) {
    if (b.owner && b.owner !== ME && room.peers.has(b.owner)) continue;
    if (b.owner === ME) back.push(b.id);
    sendHome(b);
    told.delete(b.id);
  }
  sendBack(back);
}

/** Our ride has just been put down at `pts`: a block around it goes back where it started, or we'd be shut in. */
export function makeRoom(pts: readonly Vec[]): void {
  sync();
  const mid = { x: 0, y: 0 }, back: string[] = [];
  for (const p of pts) { mid.x += p.x / pts.length; mid.y += p.y / pts.length; }
  for (const b of blocks.values()) {
    if (b.home || ![mid, ...pts].some((p) => within(b, p.x, p.y))) continue;
    back.push(b.id);
    sendHome(b);
    told.delete(b.id);
  }
  sendBack(back);
}

/** Where a block is drawn, `alpha` of the way through the last step. */
export function blockPose(b: Block, alpha: number): { x: number; y: number; a: number } {
  return { x: b.px + (b.x - b.px) * alpha + b.ex, y: b.py + (b.y - b.py) * alpha + b.ey, a: b.pa + (b.a - b.pa) * alpha + b.ea };
}
blockNow.at = (id) => { const b = blocks.get(id); return b && !b.home ? { x: b.x, y: b.y, a: b.a } : null; };

// ---- Over the network

/** Do the others see our blocks (not on a versus test ride)? */
const shared = (): boolean => !!room.code && !claimRules.epoch().local;
function sendBack(ids: string[]): void {
  if (shared()) for (let i = 0; i < ids.length; i += 100) gameMsg({ k: 'blk', e: epochNow(), h: ids.slice(i, i + 100) });
}
/** The blocks whose resting place we've sent. */
const told = new Set<string>();
/** Blocks a message carries, at most. */
const BATCH = 60;

const wire = (b: Block): (string | number)[] => [b.id, r1(b.x), r1(b.y), Math.round(b.a * 1e4) / 1e4, Math.round(b.vx), Math.round(b.vy), Math.round(b.w * 100) / 100];

function send(list: Block[], to?: string): void {
  const now = performance.now();
  for (let i = 0; i < list.length; i += BATCH) {
    const some = list.slice(i, i + BATCH);
    gameMsg({ k: 'blk', e: epochNow(), l: some.flatMap(wire), t: some.map((b) => Math.round(Math.min(NEVER, now - b.mine))) } as GameMessage, to);
  }
}

/** Not touched at all, as `t` says it, ms ago. */
const NEVER = 1e9;
/** A ride that hasn't stepped for this long isn't going, ms. Also how long ours has to be before we speak for the untouched blocks: the others know of it by then, and we of theirs. */
const RIDING = 500;

/** Is it ours to tell of the blocks nobody has touched? One of those riding does: the lowest id. */
function speaker(now: number): boolean {
  if (now - rode > RIDING || now - since < RIDING) return false;
  for (const [id, p] of room.peers) {
    const last = p.ghost?.snaps.at(-1);
    if (id < (room.me ?? '') && !p.away && last && !last.paused) return false;
  }
  return true;
}

let lastTell = -1e9;

/** Tell the others where the blocks we moved are, about ten times a second while they move. */
function tell(): void {
  const now = performance.now();
  // Slower when the server throttles us, as poses are. (The timer may be a little early.)
  if (!shared() || !room.peers.size || now - lastTell < rate.sendMs * 2 - 20) return;
  lastTell = now;
  const out: Block[] = [], speak = speaker(now);
  for (const b of blocks.values()) {
    if (speak && !b.home && b.owner !== ME && !room.peers.has(b.owner)) { b.owner = ME; b.mine = -NEVER; }
    if (b.owner !== ME) { told.delete(b.id); continue; }
    if (b.awake) { told.delete(b.id); out.push(b); } else if (!told.has(b.id)) { told.add(b.id); out.push(b); }
  }
  send(out);
}

export function initBlocks(): void { setInterval(tell, 100); }

/** The server dropped something of ours: say again where our blocks rest. */
export const resendBlocks = (): void => told.clear();

/** To a newcomer (from the host): every block that isn't where it started. */
export function sendBlocksTo(to: string): void {
  if (shared()) send([...blocks.values()].filter((b) => !b.home), to);
}

/** Where `from` says it is; they last touched it at `mine` (our performance.now()). */
function put(b: Block, from: string, v: number[], mine: number): void {
  const [x, y, a, vx, vy, w] = v;
  const p = blockPose(b, 1), far = Math.hypot(x - b.x, y - b.y) > 250;
  if (Math.hypot(x - b.x, y - b.y) > 1) wakeRound(b);
  wake(b);
  b.owner = from; b.mine = mine;
  b.ex = far ? 0 : p.x - x; b.ey = far ? 0 : p.y - y; b.ea = far ? 0 : p.a - a;
  b.x = b.px = x; b.y = b.py = y; b.a = b.pa = a; b.c = Math.cos(a); b.s = Math.sin(a);
  b.vx = vx; b.vy = vy; b.w = w;
}

/** `blk` from someone else. */
export function onBlocksMsg(from: string, d: Record<string, unknown>): void {
  if (d.e !== epochNow() || claimRules.epoch().local) return;
  checkEpoch();
  sync();
  const now = performance.now(), first = (room.me ?? '') < from;
  // Both on it: the lower id's word goes, on both screens. Word from who never touched it doesn't beat ours if we did.
  const holds = (b: Block, mine = now): boolean => b.owner === ME && ((first && now - b.mine < TOUCHED) || (mine < UNTOUCHED && (first || b.mine > UNTOUCHED)));
  if (Array.isArray(d.h)) for (const id of d.h.slice(0, 200)) { const b = blocks.get(id as string); if (b && !holds(b)) { sendHome(b); told.delete(b.id); } }
  if (!Array.isArray(d.l)) return;
  for (let i = 0; i + 7 <= d.l.length && i < BATCH * 7; i += 7) {
    const id = d.l[i], v = d.l.slice(i + 1, i + 7) as number[];
    if (typeof id !== 'string' || id.length > 80 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6)) continue;
    v[3] = Math.max(-1500, Math.min(1500, v[3])); v[4] = Math.max(-1500, Math.min(1500, v[4])); v[5] = Math.max(-25, Math.min(25, v[5]));
    const b = blocks.get(id), ago = Array.isArray(d.t) ? d.t[i / 7] : 0, mine = now - (typeof ago === 'number' && ago >= 0 ? Math.min(NEVER, ago) : 0);
    if (b) { if (!holds(b, mine)) put(b, from, v, mine); continue; }
    if (now - (gone.get(id) ?? -1e9) < LATE_MS) continue;
    if (early.size >= 400) for (const [k, e] of early) if (now - e.t > EARLY_MS) early.delete(k);
    if (early.size < 400) early.set(id, { from, v, mine, t: now });
  }
}
