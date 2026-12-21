// Objects on the track: hazards a player puts down (spikes, platforms, a
// gate, pendulums, launchers, wheels, a mine) and pickups (collectables and
// items, track/pickups.ts). Like lines they are track data: each is sent
// once, as two points and its settings (track/objProps.ts), and every client
// works out where its moving parts are from a shared clock τ (seconds; the
// race's time since "go"). Nothing about their motion ever goes over the
// wire, so every rider faces exactly the same hazards. See
// docs/plan-items-hazards.md, docs/plan-select-tool-object-props.md and
// docs/map-format.md.
//
//   obj   {o: [[id, by, kind, x1, y1, x2, y2, p?, r?, w?], ...]}   objects added
//   oedit {o: [...]}                                               objects moved or re-set (select tool)
//
// p: its settings (0 for none), r: its revision, w: who made that revision.
// A copy replaces the one we have only if its (r, w) is greater (newerObj),
// so edits crossing on the wire, or a snapshot older than an edit, end the
// same everywhere. Removing one is an ordinary `erase {ids}`, and `clear` /
// `wipe` take them with the lines. A mine that went off, or a pickup taken,
// stays on the track, hidden, while its claim holds (net/claims.ts).
//
// Each kind is described here once (OBJ_INFO: name, how to place it, its
// category, its reach for the editor); the physics movers (game/hazards.ts)
// and the drawing (render/objects.ts) each have their own table, typed by
// ObjKind, so a new kind can't be forgotten by either.
import { MAP_OWNER } from '../config';
import { r1, segDist2, type Vec } from '../util/math';
import { COLLECTS, ITEMS, type CollectId, type ItemId, type PickupId } from './pickups';
import { prop, propRad, sanitizeProps, type ObjProps } from './objProps';

export type HazardKind = 'spike' | 'plat' | 'gate' | 'pend' | 'launch' | 'swing' | 'missile' | 'ferris' | 'slot' | 'mine';
export type ObjKind = HazardKind | `c-${CollectId}` | `i-${ItemId}`;

/** What an object is, for menus and the content filters. */
export type ObjCat = 'object' | 'collectable' | 'item';

/**
 * One object: a kind and two points, whose meaning depends on the kind.
 * spike: a strip from a to b. plat: a platform travelling between a and b.
 * gate, mine, pickups: at a (b = a). pend, swing: pivot a, the end resting at b
 * (along the rope's rest direction, ropeDir: straight down unless turned by
 * its `rot` setting; the rope's length is |b - a|).
 * launch, missile: at a, aiming towards b. ferris, slot: centre a, rim at b.
 */
export interface Obj {
  id: string;
  by: string;
  kind: ObjKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Its settings, only those that differ from the defaults (track/objProps.ts). */
  p?: ObjProps;
  /** Revision: 0 as put down, one more with each edit. */
  r?: number;
  /** Who made revision r (ties between edits made at once go to the greater id). */
  w?: string;
}

export type ObjWire = [string, string, ObjKind, number, number, number, number] | [string, string, ObjKind, number, number, number, number, ObjProps | 0, number, string];

export interface ObjInfo {
  name: string;
  /** How to put it down, for the placing hint. */
  how: string;
  cat: ObjCat;
  /** An icon name (ui/icons.ts), or for a pickup its picture's id in `art` (render/pickupArt.ts). */
  icon: string;
  art?: PickupId;
  /** How likely a versus roll is to give it (0: never). */
  weight: number;
  /** Longest drag from a to b (0: a tap, b = a). */
  maxDrag: number;
  /** Shortest: a shorter drag is stretched to this, along its direction, so shapes grow smoothly. */
  minDrag: number;
  /** b when it was a tap rather than a drag, relative to a: as long as minDrag, so starting to drag doesn't resize it. */
  tap: Vec;
  /**
   * It hangs from a, its end resting at b along its rope (straight down
   * until its angle is turned: ropeDir). Placing it, the
   * press is where b rests and the drag only lengthens the rope (whichever
   * way it goes), lifting a. Only tap's length counts, and it is the shortest
   * rope placing gives, so it may be longer than minDrag: minDrag then only
   * bounds ropes from the wire and older maps.
   */
  hangs?: true;
  /** Where its parts can reach (besides its two points), for keeping it clear of flags. */
  reach: (o: Obj) => Vec[];
  /** Squared distance from (x, y) to the object, for erasing. */
  dist2: (o: Obj, x: number, y: number) => number;
  /**
   * The select tool's knob, and the angle setting it turns: tilt, a slab's
   * (the knob at its left end), or rot, the whole object's (the knob where it
   * points: up a gate, along a rope). Left out: no knob.
   */
  knob?: 'tilt' | 'rot';
  /**
   * What the select panel's size field changes, if anything: b's distance
   * from a (a hanging one keeps b, where it rests, and moves a along the rope).
   */
  size?: string;
}

// Sizes (px) and timings (s). Speeds stay a few px per physics step at most,
// so nothing tunnels through a rider's smallest points. What an object's
// settings can change (a platform's width, a gate's cycle, a launcher's
// interval, how many gondolas) has its default in track/objProps.ts instead.
/** Half the platform's thickness (and the swing's and the gondolas'). */
export const PLAT_TH = 7;
export const PLAT_SPEED = 90;
export const PEND_R = 16;
export const BALL_R = 7;
/** A ball flies at most this long. */
export const BALL_LIFE = 5;
export const FERRIS_SPIN = 0.35;
/** Gondola floor width: neighbours level with each other on the smallest wheel stay 120 px apart, so this leaves a gap. */
export const GONDOLA_W = 108;
export const SLOT_N = 4;
export const SLOT_NOTCH = 72;
export const SLOT_SPIN = 0.6;
/** The second missile of a pair leaves this much later. */
export const MISSILE_GAP = 0.3;
export const MISSILE_RANGE = 900;
export const MISSILE_R = 6;
export const MINE_R = 11;

const len = (o: Obj): number => Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
const toA = (o: Obj, x: number, y: number): number => (o.x1 - x) ** 2 + (o.y1 - y) ** 2;
const alongAB = (o: Obj, x: number, y: number): number => segDist2(x, y, o.x1, o.y1, o.x2, o.y2);
/** Along the rope as it hangs at rest, from a (b may sit elsewhere on an older map). */
const alongRope = (o: Obj, x: number, y: number): number => { const d = ropeDir(o), L = pendLen(o); return segDist2(x, y, o.x1, o.y1, o.x1 + d.x * L, o.y1 + d.y * L); };
/** A slab's two ends as reach points, wherever it travels. */
const slabReach = (c: Vec, o: Obj): Vec[] => { const e = slabEnds(c, platW(o), tiltOf(o)); return [{ x: e[0], y: e[1] }, { x: e[2], y: e[3] }]; };
/** Within the circle round a through b. */
const inWheel = (o: Obj, x: number, y: number): number => Math.max(0, Math.sqrt(toA(o, x, y)) - len(o)) ** 2;
const none = (): Vec[] => [];

/** Points round a circle, for reach. */
const ring = (c: Vec, r: number, n = 8): Vec[] => Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * TAU) * r, y: c.y + Math.sin((i / n) * TAU) * r }));

const TAU = Math.PI * 2;

const HAZARDS: Record<HazardKind, ObjInfo> = {
  spike: { name: 'Spikes', how: 'Drag along the track to lay a strip', cat: 'object', icon: 'hazard', weight: 1.1, maxDrag: 240, minDrag: 60, tap: { x: 60, y: 0 }, reach: none, dist2: alongAB, size: 'Length' },
  plat: {
    name: 'Moving platform', how: 'Drag from one end of its trip to the other', cat: 'object', icon: 'plat', weight: 1.1, maxDrag: 460, minDrag: 160, tap: { x: 160, y: 0 },
    // It sticks out half its length past both ends of its trip.
    reach: (o) => [{ x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }].flatMap((c) => slabReach(c, o)),
    dist2: alongAB, knob: 'tilt', size: 'Trip length',
  },
  gate: {
    name: 'Gate', how: 'Tap the track where it stands', cat: 'object', icon: 'gate', weight: 1.1, maxDrag: 0, minDrag: 0, tap: { x: 0, y: 0 },
    reach: (o) => { const u = gateAxis(o), h = gateH(o) * 2; return [{ x: o.x1 + u.x * h, y: o.y1 + u.y * h }]; },
    dist2: (o, x, y) => { const u = gateAxis(o), h = gateH(o); return segDist2(x, y, o.x1, o.y1, o.x1 + u.x * h, o.y1 + u.y * h); }, // its bar, shut
    knob: 'rot',
  },
  pend: {
    name: 'Pendulum', how: 'Tap where the ball hangs; drag to lengthen its rope (its top moves up)', cat: 'object', icon: 'pend', weight: 1.1, maxDrag: 220, minDrag: 100, tap: { x: 0, y: 100 }, hangs: true,
    reach: (o) => swingArc(o, propRad(o, 'amp')), dist2: alongRope, knob: 'rot', size: 'Rope length',
  },
  launch: { name: 'Ball launcher', how: 'Tap where it sits; drag to aim', cat: 'object', icon: 'launch', weight: 1.1, maxDrag: 400, minDrag: 30, tap: { x: -1, y: -1 }, reach: none, dist2: toA },
  // minDrag 90 is below the tap's 140 on purpose: placing never goes under 140, but older maps have shorter ropes.
  swing: {
    name: 'Swing platform', how: 'Tap where the platform hangs; drag for longer ropes (their top moves up)', cat: 'object', icon: 'swing', weight: 1, maxDrag: 260, minDrag: 90, tap: { x: 0, y: 140 }, hangs: true,
    reach: (o) => swingArc(o, propRad(o, 'amp')).flatMap((p) => slabReach(p, o)),
    dist2: alongRope, knob: 'rot', size: 'Rope length',
  },
  missile: { name: 'Missile launcher', how: 'Tap where it sits; drag to aim. Its missiles home in on riders who come close', cat: 'object', icon: 'missile', weight: 0.9, maxDrag: 400, minDrag: 30, tap: { x: 30, y: 0 }, reach: none, dist2: toA },
  ferris: {
    name: 'Ferris wheel', how: 'Tap its hub; drag out to size it. Drag to the right and it turns clockwise, to the left the other way', cat: 'object', icon: 'ferris', weight: 0.9, maxDrag: 260, minDrag: 120, tap: { x: 0, y: -160 },
    reach: (o) => ring({ x: o.x1, y: o.y1 }, len(o) + GONDOLA_W / 2, 12), dist2: inWheel, knob: 'tilt', size: 'Radius',
  },
  slot: {
    name: 'Slot wheel', how: 'Tap its hub; drag out to size it, right for clockwise, left for the other way. Notches in its rim carry you round as it spins', cat: 'object', icon: 'slot', weight: 0.9, maxDrag: 240, minDrag: 150, tap: { x: 0, y: -170 },
    reach: (o) => ring({ x: o.x1, y: o.y1 }, len(o), 12), dist2: inWheel, size: 'Radius',
  },
  mine: { name: 'Mine', how: 'Tap the track where it sits. Once it goes off it\'s gone for the rest of the race or versus round (in free draw it\'s back a little later)', cat: 'object', icon: 'mine', weight: 1, maxDrag: 0, minDrag: 0, tap: { x: 0, y: 0 }, reach: none, dist2: toA },
};

const pickupInfo = (art: PickupId, p: { name: string; tip: string; weight: number }, cat: ObjCat): ObjInfo =>
  ({ name: p.name, how: `${p.tip}. Tap where it goes`, cat, icon: 'hazard', art, weight: p.weight, maxDrag: 0, minDrag: 0, tap: { x: 0, y: 0 }, reach: none, dist2: toA });

export const OBJ_INFO = {
  ...HAZARDS,
  ...Object.fromEntries(Object.entries(COLLECTS).map(([k, p]) => [`c-${k}`, pickupInfo(k as PickupId, p, 'collectable')])),
  ...Object.fromEntries(Object.entries(ITEMS).map(([k, p]) => [`i-${k}`, pickupInfo(k as PickupId, p, 'item')])),
} as Record<ObjKind, ObjInfo>;

export const OBJ_KINDS = Object.keys(OBJ_INFO) as ObjKind[];
export const isObjKind = (k: unknown): k is ObjKind => typeof k === 'string' && Object.hasOwn(OBJ_INFO, k);
export const objCat = (k: ObjKind): ObjCat => OBJ_INFO[k].cat;
/** A pickup's collectable or item id, from its kind. */
export const pickupOf = (k: ObjKind): { c: CollectId } | { i: ItemId } | null =>
  k.startsWith('c-') ? { c: k.slice(2) as CollectId } : k.startsWith('i-') ? { i: k.slice(2) as ItemId } : null;

/** At most this many objects on the track, from a map, and per player. */
export const MAX_OBJS = 600;
export const MAX_MAP_OBJS = 400;
export const MAX_OBJS_EACH = 60;

export const objs = new Map<string, Obj>();

/** Bumped on every change, so anything worked out from the objects knows to redo it. */
export let objVersion = 0;

/** Add (or replace) an object. `capEach`: hold its author to their share (not for a whole map being loaded). */
export function addObj(o: Obj, capEach = true): boolean {
  if (!objs.has(o.id)) {
    if (objs.size >= MAX_OBJS) return false;
    let mine = 0;
    for (const p of objs.values()) if (p.by === o.by) mine++;
    if (mine >= (o.by === MAP_OWNER ? MAX_MAP_OBJS : capEach ? MAX_OBJS_EACH : MAX_MAP_OBJS)) return false;
  }
  objs.set(o.id, o);
  objVersion++;
  return true;
}

/** Is copy a of an object newer than b (its revision, then its editor, greater)? */
export const newerObj = (a: Obj, b: Obj): boolean => {
  const ra = a.r ?? 0, rb = b.r ?? 0;
  return ra !== rb ? ra > rb : (a.w ?? '') > (b.w ?? '');
};

/**
 * A copy from someone else (obj, objs, oedit, a load): added if new, put in
 * place of ours only if newer. False if it changed nothing (or no room).
 */
export function mergeObj(o: Obj, capEach = true): boolean {
  const had = objs.get(o.id);
  if (had && !newerObj(o, had)) return false;
  return addObj(had ? { ...o, by: had.by } : o, capEach);
}

export function removeObj(id: string): boolean {
  const had = objs.delete(id);
  if (had) objVersion++;
  return had;
}

export function removeObjsBy(by: string): void {
  for (const [id, o] of objs) if (o.by === by) removeObj(id);
}

/** How many times every object went at once (a wipe, a map load): what was taken of them is moot. */
export let objClears = 0;

export function clearObjs(): void {
  if (objs.size) objVersion++;
  objClears++;
  objs.clear();
}

/** An object on the wire: its settings and revision only when it has them. */
export const objWire = (o: Obj): ObjWire =>
  o.p || o.r ? [o.id, o.by, o.kind, o.x1, o.y1, o.x2, o.y2, o.p ?? 0, o.r ?? 0, o.w ?? ''] : [o.id, o.by, o.kind, o.x1, o.y1, o.x2, o.y2];

/**
 * An object from the wire, checked: a known kind, finite numbers, a drag no
 * longer than the kind allows, its settings sanitized. `by` is who sent it
 * (only they can add theirs); null takes the author on the wire (an edit, checked by the caller).
 */
export function parseObj(a: unknown, by: string | null): Obj | null {
  if (!Array.isArray(a) || (a.length !== 7 && a.length !== 8 && a.length !== 10) || typeof a[0] !== 'string' || a[0].length > 80) return null;
  if (typeof a[1] !== 'string' || a[1].length > 64 || (by !== null && a[1] !== by) || !isObjKind(a[2])) return null;
  const n = a.slice(3, 7) as number[];
  if (!n.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6)) return null;
  const o: Obj = { id: a[0], by: a[1], kind: a[2], x1: r1(n[0]), y1: r1(n[1]), x2: r1(n[2]), y2: r1(n[3]) };
  const p = sanitizeProps(o.kind, a[7]);
  if (p) o.p = p;
  if (a.length === 10 && Number.isInteger(a[8]) && a[8] > 0 && a[8] < 1e9 && typeof a[9] === 'string' && a[9].length <= 64) { o.r = a[8]; o.w = a[9]; }
  return clampDrag(o);
}

/** A drag of length l for this kind, held between its shortest and longest (not for a tap kind, maxDrag 0). */
export const dragLen = (kind: ObjKind, l: number): number => Math.min(OBJ_INFO[kind].maxDrag, Math.max(OBJ_INFO[kind].minDrag, l));

/** Keep b between the kind's shortest and longest drag from a (a tap kind: b = a). */
export function clampDrag(o: Obj): Obj {
  const max = OBJ_INFO[o.kind].maxDrag, dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy);
  if (!max) return o.x2 === o.x1 && o.y2 === o.y1 ? o : { ...o, x2: o.x1, y2: o.y1 };
  if (l < 1e-6) return o;
  const k = dragLen(o.kind, l) / l;
  return k === 1 ? o : { ...o, x2: r1(o.x1 + dx * k), y2: r1(o.y1 + dy * k) };
}

// ---- Where the moving parts are at time τ. Closed forms only: nothing is
// integrated, so every client agrees whatever its frame rate.

/** 0 → 1 → 0 over `period`, eased at both ends. */
function pingPong(t: number, period: number): number {
  const u = (((t / period) % 1) + 1) % 1, tri = u < 0.5 ? u * 2 : 2 - u * 2;
  return (1 - Math.cos(Math.PI * tri)) / 2;
}

/** A moving platform's and a swing's width. */
export const platW = (o: Obj): number => prop(o, 'w');
export const swingW = platW;

/**
 * A platform's tilt, radians (clockwise on screen from level): a moving
 * platform's, a ferris wheel's gondolas'. A swing's turns with the whole
 * swing: its angle, plus its own tilt on top.
 */
export const tiltOf = (o: Obj): number => propRad(o, 'tilt') + (o.kind === 'swing' ? propRad(o, 'rot') : 0);

/**
 * A slab (a platform, a swing, a gondola floor) of width w centred at c,
 * tilted by `tilt`: its two ends, for the physics, balls and missiles, and the drawing alike.
 */
export function slabEnds(c: Vec, w: number, tilt: number): [number, number, number, number] {
  const hx = Math.cos(tilt) * w / 2, hy = Math.sin(tilt) * w / 2;
  return [c.x - hx, c.y - hy, c.x + hx, c.y + hy];
}

/** The platform's centre. */
export function platAt(o: Obj, t: number): Vec {
  const l = len(o);
  const k = l < 1 ? 0 : pingPong(t, (2 * l) / (PLAT_SPEED * prop(o, 'speed')));
  return { x: o.x1 + (o.x2 - o.x1) * k, y: o.y1 + (o.y2 - o.y1) * k };
}

/**
 * How far the gate's bar is raised (0 shut, 1 open): shut 1.6 s, rising 0.4,
 * open 1.6, dropping 0.4.
 */
export function gateOpen(o: Obj, t: number): number {
  const P = prop(o, 'period'), u = ((t % P) + P) % P / P;
  if (u < 0.4) return 0;
  if (u < 0.5) return (1 - Math.cos(Math.PI * (u - 0.4) * 10)) / 2;
  if (u < 0.9) return 1;
  return (1 + Math.cos(Math.PI * (u - 0.9) * 10)) / 2;
}

/** The gate's bar's height. */
export const gateH = (o: Obj): number => prop(o, 'h');

/** Up the gate, a unit vector: straight up, turned clockwise by its angle. */
export const gateAxis = (o: Obj): Vec => { const r = propRad(o, 'rot'); return { x: Math.sin(r), y: -Math.cos(r) }; };

/** The gate's bar: from its foot up its height, raised by that when open (along its axis). */
export function gateBar(o: Obj, t: number): [number, number, number, number] {
  const h = gateH(o), lift = gateOpen(o, t) * (h - 4), u = gateAxis(o);
  return [o.x1 + u.x * lift, o.y1 + u.y * lift, o.x1 + u.x * (h + lift), o.y1 + u.y * (h + lift)];
}

export const pendLen = (o: Obj): number => Math.max(50, len(o));

/** Swing period, longer for a longer rope (like a real pendulum, a little quicker). */
export const pendPeriod = (o: Obj): number => (1.6 + pendLen(o) / 160) / prop(o, 'speed');

/** A pendulum's or swing's rope at rest, a unit vector: straight down, turned clockwise by its angle. */
export const ropeDir = (o: Obj): Vec => { const a = Math.PI / 2 + propRad(o, 'rot'); return { x: Math.cos(a), y: Math.sin(a) }; };

/** The end of a rope from a, swung th from where it rests (positive: anticlockwise on screen, as before angles existed). */
const hang = (o: Obj, th: number): Vec => { const L = pendLen(o), a = Math.PI / 2 + propRad(o, 'rot') - th; return { x: o.x1 + Math.cos(a) * L, y: o.y1 + Math.sin(a) * L }; };

/** The pendulum's ball. */
export const pendAt = (o: Obj, t: number): Vec => hang(o, propRad(o, 'amp') * Math.sin((TAU * t) / pendPeriod(o)));

/** Points along a swing of ±amp, for reach. */
const swingArc = (o: Obj, amp: number): Vec[] => Array.from({ length: 9 }, (_, i) => hang(o, amp * (i / 4 - 1)));

/** The swing platform's centre: it hangs level from two ropes. */
export const swingAt = (o: Obj, t: number): Vec => hang(o, propRad(o, 'amp') * Math.sin((TAU * t) * prop(o, 'speed') / (2 + pendLen(o) / 150)));

/** A wheel's radius (ferris, slot). */
export const wheelR = (o: Obj): number => Math.max(OBJ_INFO[o.kind].minDrag, len(o));

/** How far (px) a drag must go left of the hub to turn a wheel the other way. */
const SPIN_LEFT = 4;

/**
 * Which way a wheel turns on screen, 1 clockwise: its `dir` setting, or as
 * drawn (dragged out to the right, or a tap, straight up: clockwise; to the left, anticlockwise).
 */
export const wheelDir = (o: Obj): 1 | -1 => {
  const d = prop<string>(o, 'dir');
  return d === 'cw' ? 1 : d === 'ccw' ? -1 : o.x2 < o.x1 - SPIN_LEFT ? -1 : 1;
};

/** A wheel's turn rate, radians a second. */
export const wheelSpin = (o: Obj): number => (o.kind === 'slot' ? SLOT_SPIN : FERRIS_SPIN) * prop(o, 'speed') * wheelDir(o);

/** A wheel's turn at τ, radians. Starts where it was dragged to. */
export const wheelAngle = (o: Obj, t: number): number => Math.atan2(o.y2 - o.y1, o.x2 - o.x1) + wheelSpin(o) * t;

/** The radius of the notches cut in a slot wheel's rim: wide enough to drop a vehicle in, more on a big wheel. */
export const slotNotch = (o: Obj): number => Math.max(SLOT_NOTCH, wheelR(o) * 0.32);

/** Room round the rim per gondola, so neighbours' floors never overlap. */
const GONDOLA_ROOM = GONDOLA_W + 12;

/** How many gondolas a ferris wheel has: its setting, but no more than fit round it. */
export const ferrisN = (o: Obj): number => Math.max(2, Math.min(prop(o, 'n'), Math.floor((TAU * wheelR(o)) / GONDOLA_ROOM)));

/** Gondola i's centre at τ: the end of its spoke, where its floor is pinned (it turns about it by its tilt). */
export function gondolaHook(o: Obj, t: number, i: number): Vec {
  const a = wheelAngle(o, t) + (i * TAU) / ferrisN(o), R = wheelR(o);
  return { x: o.x1 + Math.cos(a) * R, y: o.y1 + Math.sin(a) * R };
}

/** The launcher's aim, a unit vector (straight up if b = a). */
export function launchDir(o: Obj): Vec {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy);
  return l < 1 ? { x: 0, y: -1 } : { x: dx / l, y: dy / l };
}

/** Where a launched ball or missile leaves the launcher: its muzzle. */
export const muzzle = (o: Obj): Vec => { const d = launchDir(o); return { x: o.x1 + d.x * 18, y: o.y1 + d.y * 18 }; };

/** Seconds between a launcher's balls, or a missile launcher's salvos. */
export const fireEvery = (o: Obj): number => prop(o, 'every');

/** How fast a launcher's balls leave it, px/s. */
export const ballSpeed = (o: Obj): number => prop(o, 'v');

/** How fast a missile launcher's missiles fly, px/s. */
export const missileSpeed = (o: Obj): number => prop(o, 'v');

/** When the launcher fires ball k (k = 0, 1, ...). */
export const fireTime = (o: Obj, k: number): number => 0.5 + k * fireEvery(o);

/** When missile j (0, 1) of salvo k leaves. */
export const missileTime = (o: Obj, k: number, j: number): number => 0.6 + k * fireEvery(o) + j * MISSILE_GAP;

/** A shot's launch time in whole ms: what names a ball's or a missile's claim, whatever the launcher's interval was. */
export const bornMs = (t: number): number => Math.round(t * 1000);
