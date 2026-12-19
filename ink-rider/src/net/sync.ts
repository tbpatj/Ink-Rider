// Sending our side of the game: the track in paced chunks, new lines in
// batches, our vehicle's pose and our cursor, all throttled.
import { editor } from '../editor/editor';
import { game } from '../game/ride';
import { room } from '../state';
import { objs, objWire } from '../track/objects';
import { segs, type Seg } from '../track/track';
import { chunked, type SegWire } from '../track/wire';
import { r1 } from '../util/math';
import type { VehicleId } from '../physics/vehicles';
import { gameMsg, type GameMessage } from './socket';

export const sync = {
  /** Cursor and pose rate in ms; doubles if the server throttles us. */
  sendMs: 50,
  /** performance.now() until which a track we sent everyone is still going out. */
  sendingUntil: 0,
};

export interface PoseMessage extends GameMessage {
  k: 'pose';
  v: VehicleId;
  d: number;
  /** 1 when crashed. */
  c: number;
  /** 1 when paused, fell off the world or finished. */
  z: number;
  /** The first point in world units, the rest relative to it. */
  q: number[];
}

/**
 * Big transfers go out a chunk every 100 ms (about 100 KB/s), under the
 * server's byte limit; anything over it would be dropped.
 */
export function paced(chunks: SegWire[][], make: (s: SegWire[], i: number) => GameMessage, to?: string | null): void {
  chunks.forEach((s, i) => setTimeout(() => gameMsg(make(s, i), to), i * 100));
  if (!to) sync.sendingUntil = Math.max(sync.sendingUntil, performance.now() + chunks.length * 100);
}

/** Send the whole track (or the lines `keep` lets through), to one player or everyone. */
export function sendState(to?: string, keep?: (s: Seg) => boolean): void {
  paced(chunked(keep ? [...segs.values()].filter(keep) : segs.values()), (s) => ({ k: 'state', s }), to);
  // Objects: few and small (at most MAX_OBJS), so one message after the lines. Each goes as its author's.
  const byAuthor = new Map<string, unknown[]>();
  for (const o of objs.values()) (byAuthor.get(o.by) ?? byAuthor.set(o.by, []).get(o.by)!).push(objWire(o));
  for (const [by, o] of byAuthor) gameMsg({ k: 'objs', by, o }, to);
}

/** Send the lines drawn since the last flush. */
export function flush(): void {
  if (editor.pending.length) {
    for (const s of chunked(editor.pending)) gameMsg({ k: 'add', s });
    editor.pending = [];
  }
  if (editor.retyped.size) {
    // One message per type: {k: 'retype', t, ids}.
    const byType = new Map<string, string[]>();
    for (const [id, t] of editor.retyped) (byType.get(t) ?? byType.set(t, []).get(t)!).push(id);
    editor.retyped.clear();
    for (const [t, ids] of byType) for (let i = 0; i < ids.length; i += 400) gameMsg({ k: 'retype', t, ids: ids.slice(i, i + 400) });
  }
}

function poseMsg(): PoseMessage | null {
  const ride = game.ride;
  if (!ride) return null;
  return {
    k: 'pose', v: ride.v, d: ride.dir, c: ride.crashed ? 1 : 0, z: ride.paused || ride.lost || game.finished ? 1 : 0,
    // The first point in world units, the rest relative to it: short numbers
    // however far out the track goes. No wheel angles: whoever draws us works
    // out the spokes and pedals from how far the wheels rolled.
    q: ride.pts.flatMap((p, i) => i ? [r1(p.x - ride.pts[0].x), r1(p.y - ride.pts[0].y)] : [r1(p.x), r1(p.y)]),
  };
}

/** Send our pose now, to one player or everyone. */
export function sendPose(to?: string): void {
  const m = poseMsg();
  if (m && room.code) gameMsg(m, to);
}

/**
 * Moved enough to be worth sending? Half a pixel while riding; a full one
 * after a crash, where the ragdoll keeps wobbling slightly for a few seconds.
 */
function poseChanged(a: PoseMessage, b: PoseMessage | null): boolean {
  if (!b || a.v !== b.v || a.d !== b.d || a.c !== b.c || a.z !== b.z || a.q.length !== b.q.length) return true;
  const min = a.c ? 1 : 0.5;
  return a.q.some((v, i) => Math.abs(v - b.q[i]) >= min);
}

let lastPose = 0;
let sentPose: PoseMessage | null = null;

export function initPoseLoop(): void {
  setInterval(() => {
    const now = performance.now();
    const ride = game.ride;
    if (!ride || ride.paused || ride.lost || game.finished || !room.code || now - lastPose < sync.sendMs) return;
    const m = poseMsg() as PoseMessage;
    // Standing still or lying in a heap sends nothing new; a slow repeat keeps
    // late joiners and dropped messages covered.
    if (!poseChanged(m, sentPose) && now - lastPose < 1000) return;
    lastPose = now;
    sentPose = m;
    gameMsg(m);
  }, 20);
}

export function initFlushLoop(): void {
  setInterval(flush, 80);
}

let lastCursor = 0;
let sentCursor: { x?: number; y?: number } = {};

/** Cursor sharing, throttled. */
export function initCursorLoop(): void {
  const pointer = editor.pointer;
  setInterval(() => {
    if (!room.code || !pointer.dirty || performance.now() - lastCursor < sync.sendMs) return;
    pointer.dirty = false;
    const x = Math.round(pointer.wx), y = Math.round(pointer.wy);
    if (x === sentCursor.x && y === sentCursor.y) return;
    lastCursor = performance.now();
    sentCursor = { x, y };
    gameMsg({ k: 'cur', x, y });
  }, 25);
}

/** Ease back after a throttle. */
export function initSendRateEase(): void {
  setInterval(() => { sync.sendMs = Math.max(50, sync.sendMs * 0.8); }, 5000);
}
