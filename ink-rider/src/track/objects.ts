// Objects on the track: hazards a player puts down (spikes, a moving
// platform, a gate, a pendulum, a tennis-ball launcher). Like lines they are
// track data: each is sent once, as two points, and every client works out
// where its moving parts are from a shared clock τ (seconds; the race's time
// since "go"). Nothing about their motion ever goes over the wire, so every
// rider faces exactly the same hazards. See docs/plan-items-hazards.md.
//
//   obj {o: [[id, by, kind, x1, y1, x2, y2], ...]}   objects added
//
// Removing one is an ordinary `erase {ids}`, and `clear` / `wipe` take them
// with the lines.
import { r1, type Vec } from '../util/math';

export type ObjKind = 'spike' | 'plat' | 'gate' | 'pend' | 'launch';

/**
 * One object: a kind and two points, whose meaning depends on the kind.
 * spike: a strip from a to b. plat: a platform travelling between a and b.
 * gate: its foot a (b = a). pend: pivot a, the ball hanging at b.
 * launch: the launcher at a, aiming towards b.
 */
export interface Obj {
  id: string;
  by: string;
  kind: ObjKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type ObjWire = [string, string, ObjKind, number, number, number, number];

export interface ObjInfo {
  name: string;
  /** How to put it down, for the placing hint. */
  how: string;
  /** Longest drag from a to b (0: a tap, b = a). */
  maxDrag: number;
  /** Shortest: a shorter drag is stretched to this, along its direction, so shapes grow smoothly. */
  minDrag: number;
  /** b when it was a tap rather than a drag, relative to a: as long as minDrag, so starting to drag doesn't resize it. */
  tap: Vec;
}

export const OBJ_INFO: Record<ObjKind, ObjInfo> = {
  spike: { name: 'Spikes', how: 'Drag along the track to lay a strip', maxDrag: 240, minDrag: 60, tap: { x: 60, y: 0 } },
  plat: { name: 'Moving platform', how: 'Drag from one end of its trip to the other', maxDrag: 460, minDrag: 160, tap: { x: 160, y: 0 } },
  gate: { name: 'Gate', how: 'Tap the track where it stands', maxDrag: 0, minDrag: 0, tap: { x: 0, y: 0 } },
  pend: { name: 'Pendulum', how: 'Tap where it hangs from; drag down to make it longer', maxDrag: 220, minDrag: 100, tap: { x: 0, y: 100 } },
  launch: { name: 'Ball launcher', how: 'Tap where it sits; drag to aim', maxDrag: 400, minDrag: 30, tap: { x: -1, y: -1 } },
};

export const OBJ_KINDS = Object.keys(OBJ_INFO) as ObjKind[];
export const isObjKind = (k: unknown): k is ObjKind => typeof k === 'string' && Object.hasOwn(OBJ_INFO, k);

/** At most this many objects on the track, and per player. */
export const MAX_OBJS = 40;
export const MAX_OBJS_EACH = 10;

// Sizes (px) and timings (s). Speeds stay a few px per physics step at most,
// so nothing tunnels through a rider's smallest points.
export const PLAT_LEN = 160;
/** Half the platform's thickness. */
export const PLAT_TH = 7;
export const PLAT_SPEED = 90;
export const GATE_H = 90;
export const GATE_PERIOD = 4;
export const PEND_R = 16;
export const PEND_AMP = 1.05;
export const LAUNCH_EVERY = 2;
export const LAUNCH_SPEED = 620;
export const BALL_R = 7;
/** A ball flies at most this long. */
export const BALL_LIFE = 5;

export const objs = new Map<string, Obj>();

/** Bumped on every change, so anything worked out from the objects knows to redo it. */
export let objVersion = 0;

export function addObj(o: Obj): boolean {
  if (!objs.has(o.id)) {
    if (objs.size >= MAX_OBJS) return false;
    let mine = 0;
    for (const p of objs.values()) if (p.by === o.by) mine++;
    if (mine >= MAX_OBJS_EACH) return false;
  }
  objs.set(o.id, o);
  objVersion++;
  return true;
}

export function removeObj(id: string): boolean {
  const had = objs.delete(id);
  if (had) objVersion++;
  return had;
}

export function removeObjsBy(by: string): void {
  for (const [id, o] of objs) if (o.by === by) removeObj(id);
}

export function clearObjs(): void {
  if (objs.size) objVersion++;
  objs.clear();
}

export const objWire = (o: Obj): ObjWire => [o.id, o.by, o.kind, o.x1, o.y1, o.x2, o.y2];

/**
 * An object from the wire, checked: a known kind, finite numbers, a drag no
 * longer than the kind allows. `by` is who sent it (only they can add theirs).
 */
export function parseObj(a: unknown, by: string): Obj | null {
  if (!Array.isArray(a) || a.length !== 7 || typeof a[0] !== 'string' || a[0].length > 40 || a[1] !== by || !isObjKind(a[2])) return null;
  const n = a.slice(3) as number[];
  if (!n.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6)) return null;
  const o: Obj = { id: a[0], by, kind: a[2], x1: r1(n[0]), y1: r1(n[1]), x2: r1(n[2]), y2: r1(n[3]) };
  return clampDrag(o);
}

/** Keep b between the kind's shortest and longest drag from a (a tap kind: b = a). */
export function clampDrag(o: Obj): Obj {
  const { maxDrag: max, minDrag: min } = OBJ_INFO[o.kind], dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy);
  if (!max) return o.x2 === o.x1 && o.y2 === o.y1 ? o : { ...o, x2: o.x1, y2: o.y1 };
  if (l < 1e-6) return o;
  const k = Math.min(max, Math.max(min, l)) / l;
  return k === 1 ? o : { ...o, x2: r1(o.x1 + dx * k), y2: r1(o.y1 + dy * k) };
}

// ---- Where the moving parts are at time τ. Closed forms only: nothing is
// integrated, so every client agrees whatever its frame rate.

const TAU = Math.PI * 2;

/** 0 → 1 → 0 over `period`, eased at both ends. */
function pingPong(t: number, period: number): number {
  const u = (((t / period) % 1) + 1) % 1, tri = u < 0.5 ? u * 2 : 2 - u * 2;
  return (1 - Math.cos(Math.PI * tri)) / 2;
}

/** The platform's centre. */
export function platAt(o: Obj, t: number): Vec {
  const l = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
  const k = l < 1 ? 0 : pingPong(t, (2 * l) / PLAT_SPEED);
  return { x: o.x1 + (o.x2 - o.x1) * k, y: o.y1 + (o.y2 - o.y1) * k };
}

/**
 * How far the gate's bar is raised (0 shut, 1 open): shut 1.6 s, rising 0.4,
 * open 1.6, dropping 0.4.
 */
export function gateOpen(t: number): number {
  const u = ((t % GATE_PERIOD) + GATE_PERIOD) % GATE_PERIOD / GATE_PERIOD;
  if (u < 0.4) return 0;
  if (u < 0.5) return (1 - Math.cos(Math.PI * (u - 0.4) * 10)) / 2;
  if (u < 0.9) return 1;
  return (1 + Math.cos(Math.PI * (u - 0.9) * 10)) / 2;
}

/** The gate's bar: from its foot up GATE_H, raised by GATE_H when open. */
export function gateBar(o: Obj, t: number): [number, number, number, number] {
  const lift = gateOpen(t) * (GATE_H - 4);
  return [o.x1, o.y1 - lift, o.x1, o.y1 - GATE_H - lift];
}

export const pendLen = (o: Obj): number => Math.max(50, Math.hypot(o.x2 - o.x1, o.y2 - o.y1));

/** Swing period, longer for a longer rope (like a real pendulum, a little quicker). */
export const pendPeriod = (o: Obj): number => 1.6 + pendLen(o) / 160;

/** The pendulum's ball. */
export function pendAt(o: Obj, t: number): Vec {
  const L = pendLen(o), th = PEND_AMP * Math.sin((TAU * t) / pendPeriod(o));
  return { x: o.x1 + Math.sin(th) * L, y: o.y1 + Math.cos(th) * L };
}

/** The launcher's aim, a unit vector (straight up if b = a). */
export function launchDir(o: Obj): Vec {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy);
  return l < 1 ? { x: 0, y: -1 } : { x: dx / l, y: dy / l };
}

/** When the launcher fires ball k (k = 0, 1, ...). */
export const fireTime = (k: number): number => 0.5 + k * LAUNCH_EVERY;
