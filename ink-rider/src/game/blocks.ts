// The loose blocks in play: made from the track's objects, stepped with our
// ride, put back at a new start, and kept the same on every screen.
//
// Everyone runs the same physics (physics/blocks.ts) for themselves. That
// alone would drift apart, so a block belongs to whoever moved it last, and
// they tell the others where it is while it moves, and once more when it has
// come to rest:
//
//   blk {e, l: [id, x, y, a, vx, vy, w, ...]}   where the sender's blocks are
//   blk {e, h: [id, ...]}                        put back where they started
//
// `e` is the claims' epoch (net/claims.ts): a new round or screen puts every
// block back without a word, and late news of the old one doesn't count.
import { DT } from '../physics/constants';
import { blocks, newBlock, sendHome, stepBlocks, wake, type Block, type BlockDef } from '../physics/blocks';
import { contentVersion, objOn } from '../track/content';
import { blockBox, blockMass, blockNow } from '../track/gadgets';
import { objs, objVersion } from '../track/objects';
import { segVersion } from '../track/track';
import { claimRules, sharedNow } from '../net/claims';
import { gameMsg, type GameMessage } from '../net/socket';
import { room } from '../state';
import { r1 } from '../util/math';
import { sceneTau } from './clock';
import { objFields, partsRound } from './hazards';

/** Us, as Block.owner says it. */
const ME = '*';
/** Having touched a block this lately, we know better than someone else where it is, ms. */
const TOUCHED = 250;

let madeObj = -1, madeContent = -1, lines = -1;
/** Word of blocks we don't have yet (joining: the objects come after). */
const early = new Map<string, { from: string; v: number[] }>();

const sameDef = (a: BlockDef, b: BlockDef): boolean => a.x === b.x && a.y === b.y && a.a === b.a && a.w === b.w && a.h === b.h && a.mass === b.mass;

/** Make the blocks what the objects say: new ones, changed ones put back, gone ones dropped. */
function sync(): void {
  if (madeObj !== objVersion || madeContent !== contentVersion) {
    madeObj = objVersion; madeContent = contentVersion;
    const on = objOn('block');
    for (const id of blocks.keys()) if (!on || objs.get(id)?.kind !== 'block') blocks.delete(id);
    if (on) for (const o of objs.values()) {
      if (o.kind !== 'block') continue;
      const def = { id: o.id, ...blockBox(o), mass: blockMass(o) }, had = blocks.get(o.id);
      if (had && sameDef(had.def, def)) continue;
      const b = newBlock(def);
      blocks.set(o.id, b);
      const e = early.get(o.id);
      if (e) { early.delete(o.id); put(b, e.from, e.v); }
    }
    for (const b of blocks.values()) if (!b.home) wake(b); // what it leant on may be gone
  }
  if (lines !== segVersion) { lines = segVersion; for (const b of blocks.values()) if (!b.home) wake(b); }
}

let epoch = '';
const epochNow = (): string => { const e = claimRules.epoch(); return `${e.scope}:${e.round}`; };

/** On by one step, ending at τ = t (shared time ms). */
function step(t: number, ms: number): void {
  const list = [...blocks.values()].filter((b) => !b.home);
  if (!list.length) return;
  const { parts, n } = partsRound(list, t, ms);
  stepBlocks(parts, n, objFields());
}

/** A step of our ride is coming: the blocks first. Riding lets go of every one still where it was put. */
export function stepWithRide(t: number, ms: number): void {
  if (!blocks.size) return;
  for (const b of blocks.values()) if (b.home && !b.lost) wake(b);
  step(t, ms);
}

let acc = 0;

/** Each frame. `riding`: our ride is stepping them. If not they stand still, unless someone else is moving them. */
export function tickBlocks(dt: number, riding: boolean, floor: number): void {
  const e = epochNow();
  if (e !== epoch) { epoch = e; for (const b of blocks.values()) sendHome(b); }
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
  if (back.length && shared()) for (let i = 0; i < back.length; i += 100) gameMsg({ k: 'blk', e: epochNow(), h: back.slice(i, i + 100) });
}

/** Where a block is drawn, `alpha` of the way through the last step. */
export function blockPose(b: Block, alpha: number): { x: number; y: number; a: number } {
  return { x: b.px + (b.x - b.px) * alpha + b.ex, y: b.py + (b.y - b.py) * alpha + b.ey, a: b.pa + (b.a - b.pa) * alpha + b.ea };
}
blockNow.at = (id) => { const b = blocks.get(id); return b && !b.home ? { x: b.x, y: b.y, a: b.a } : null; };

// ---- Over the network

/** Do the others see our blocks (not on a versus test ride)? */
const shared = (): boolean => !!room.code && !claimRules.epoch().local;
/** The blocks whose resting place we've sent. */
const told = new Set<string>();
/** Blocks a message carries, at most. */
const BATCH = 60;

const wire = (b: Block): (string | number)[] => [b.id, r1(b.x), r1(b.y), Math.round(b.a * 1e4) / 1e4, Math.round(b.vx), Math.round(b.vy), Math.round(b.w * 100) / 100];

function send(list: Block[], to?: string): void {
  for (let i = 0; i < list.length; i += BATCH) gameMsg({ k: 'blk', e: epochNow(), l: list.slice(i, i + BATCH).flatMap(wire) } as GameMessage, to);
}

/** Tell the others where the blocks we moved are, about ten times a second while they move. */
function tell(): void {
  if (!shared() || !room.peers.size) return;
  const out: Block[] = [];
  for (const b of blocks.values()) {
    if (b.owner !== ME) { told.delete(b.id); continue; }
    if (b.awake) { told.delete(b.id); out.push(b); } else if (!told.has(b.id)) { told.add(b.id); out.push(b); }
  }
  send(out);
}

export function initBlocks(): void { setInterval(tell, 100); }

/** To a newcomer (from the host): every block that isn't where it started. */
export function sendBlocksTo(to: string): void {
  if (shared()) send([...blocks.values()].filter((b) => !b.home), to);
}

function put(b: Block, from: string, v: number[]): void {
  const [x, y, a, vx, vy, w] = v;
  const p = blockPose(b, 1), far = Math.hypot(x - b.x, y - b.y) > 250;
  wake(b);
  b.owner = from; b.mine = -1e9;
  b.ex = far ? 0 : p.x - x; b.ey = far ? 0 : p.y - y; b.ea = far ? 0 : p.a - a;
  b.x = b.px = x; b.y = b.py = y; b.a = b.pa = a; b.c = Math.cos(a); b.s = Math.sin(a);
  b.vx = vx; b.vy = vy; b.w = w;
}

/** `blk` from someone else. */
export function onBlocksMsg(from: string, d: Record<string, unknown>): void {
  if (d.e !== epochNow() || claimRules.epoch().local) return;
  sync();
  const now = performance.now();
  // Both on it: the lower id's word goes, on both screens.
  const holds = (b: Block): boolean => b.owner === ME && now - b.mine < TOUCHED && (room.me ?? '') < from;
  if (Array.isArray(d.h)) for (const id of d.h.slice(0, 200)) { const b = blocks.get(id as string); if (b && !holds(b)) { sendHome(b); told.delete(b.id); } }
  if (!Array.isArray(d.l)) return;
  for (let i = 0; i + 7 <= d.l.length && i < BATCH * 7; i += 7) {
    const id = d.l[i], v = d.l.slice(i + 1, i + 7) as number[];
    if (typeof id !== 'string' || id.length > 80 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6)) continue;
    v[3] = Math.max(-1500, Math.min(1500, v[3])); v[4] = Math.max(-1500, Math.min(1500, v[4])); v[5] = Math.max(-25, Math.min(25, v[5]));
    const b = blocks.get(id);
    if (!b) { if (early.size < 400) early.set(id, { from, v }); } else if (!holds(b)) put(b, from, v);
  }
}
