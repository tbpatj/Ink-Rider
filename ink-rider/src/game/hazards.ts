// The objects' moving parts for the physics, and the clock they run on.
//
// Clock: every object is a function of τ (track/objects.ts). In a race τ is
// the race's time since "go", which every client shares, and our own ride
// steps it exactly with its own clock (ride.t), so what we hit is the same
// for everyone. Outside a race (free draw, the drawing phase) τ is the wall
// clock, so the objects keep moving while nobody rides.
//
// Tennis balls: with the launcher and the lines fixed, every ball flies the
// same path, just later. The path is worked out once (in physics steps, until
// it hits a line or flies too long) and redone when the lines change; ball k
// is then path[(τ − fireTime(k)) / DT]. A ball that hits our rider pops, for
// us only (each client is in charge of its own rider).
import { rules } from '../mode/rules';
import { movers, type Mover, type Ride } from '../physics/body';
import { DT, G } from '../physics/constants';
import {
  BALL_LIFE, BALL_R, fireTime, gateBar, LAUNCH_EVERY, LAUNCH_SPEED, launchDir, objs, objVersion, pendAt, PEND_R, PLAT_LEN, PLAT_TH, platAt,
  type Obj,
} from '../track/objects';
import { closestOnSeg, near, segVersion, trackBounds } from '../track/track';
import type { Vec } from '../util/math';

/** τ from the scene's clock: the race's time since go, or the wall clock. */
export function sceneTau(): number {
  const t0 = rules.raceStart ?? rules.clock;
  if (t0 !== null) return (performance.now() - t0) / 1000;
  return (Date.now() / 1000) % 100000;
}

// Our ride's τ is ride.t + offset. Racing, the offset is 0 (ride.t is the
// race clock). Otherwise it is set when the ride starts stepping (spawned, or
// unpaused), so the objects carry on from where they were drawn.
let clockRide: Ride | null = null;
let offset = 0;
let lastStep = -1e9;

function syncClock(b: Ride): void {
  const now = performance.now();
  if (rules.raceStart !== null) offset = 0;
  else if (b !== clockRide || now - lastStep > 250) offset = sceneTau() - b.t;
  clockRide = b;
  lastStep = now;
}

/** τ to draw the objects at: between our last two steps while riding, else the scene's. */
export function drawTau(alpha: number, b: Ride | null): number {
  if (b && b === clockRide && performance.now() - lastStep < 100) return b.t + offset - DT + alpha * DT;
  return sceneTau();
}

// ---- Ball paths

interface Path {
  seg: number;
  obj: Obj;
  /** x, y per physics step from launch. */
  xy: Float32Array;
  n: number;
}
const paths = new Map<string, Path>();
const MAX_STEPS = Math.round(BALL_LIFE / DT);

/** Where the ball leaves the launcher: its muzzle. */
export const muzzle = (o: Obj): Vec => { const d = launchDir(o); return { x: o.x1 + d.x * 18, y: o.y1 + d.y * 18 }; };

function pathOf(o: Obj): Path {
  const had = paths.get(o.id);
  if (had && had.seg === segVersion && had.obj === o) return had;
  const xy = new Float32Array(MAX_STEPS * 2), d = launchDir(o), m = muzzle(o), B = trackBounds();
  let x = m.x, y = m.y, vx = d.x * LAUNCH_SPEED * DT, vy = d.y * LAUNCH_SPEED * DT, n = 0;
  for (; n < MAX_STEPS; n++) {
    xy[n * 2] = x; xy[n * 2 + 1] = y;
    vy += G * DT * DT;
    x += vx; y += vy;
    let hit = false;
    near(x, y, BALL_R, (s) => {
      if (hit || s.type === 's') return;
      const [qx, qy] = closestOnSeg(x, y, s);
      hit = (qx - x) ** 2 + (qy - y) ** 2 < BALL_R * BALL_R;
    });
    if (hit || y > B.y1 + 800) { n++; break; }
  }
  const p = { seg: segVersion, obj: o, xy, n };
  paths.set(o.id, p);
  return p;
}

/**
 * Each ball of launcher o in flight at τ: its number k, where it is, and how
 * far it moves per step. Fractional steps blend, for drawing.
 */
export function eachBall(o: Obj, t: number, fn: (k: number, x: number, y: number, vx: number, vy: number) => void): void {
  const p = pathOf(o), life = p.n * DT;
  const k0 = Math.max(0, Math.ceil((t - life - fireTime(0)) / LAUNCH_EVERY)), k1 = Math.floor((t - fireTime(0)) / LAUNCH_EVERY);
  for (let k = k0; k <= k1; k++) {
    const f = (t - fireTime(k)) / DT, i = Math.floor(f);
    if (i < 0 || i >= p.n - 1) continue;
    const a = f - i, ax = p.xy[i * 2], ay = p.xy[i * 2 + 1], bx = p.xy[i * 2 + 2], by = p.xy[i * 2 + 3];
    fn(k, ax + (bx - ax) * a, ay + (by - ay) * a, bx - ax, by - ay);
  }
}

// ---- Movers for the physics, before each step

/** Tennis balls that popped on each ride: "id:k". */
const popped = new WeakMap<Ride, Set<string>>();
export const poppedOn = (b: Ride | null): Set<string> | null => (b && popped.get(b)) || null;

let popKeys: string[] = [];
let ride: Ride | null = null;
movers.onPop = (tag) => {
  if (!ride) return;
  let set = popped.get(ride);
  if (!set) popped.set(ride, (set = new Set()));
  set.add(popKeys[tag]);
};

function mover(i: number): Mover {
  return movers.list[i] ??= { ball: false, x1: 0, y1: 0, x2: 0, y2: 0, th: 0, vx: 0, vy: 0, kill: false, bouncy: false, tag: -1 };
}

/** How far out from the ride an object can matter this step. */
const NEAR = 120;

/**
 * Put every object near the ride where it is at the end of this step, with
 * how far it moved during it. Static objects (spikes, the launcher's body)
 * have no motion; balls carry a tag so a hit can pop them.
 */
export function prepareStep(b: Ride): void {
  syncClock(b);
  ride = b;
  movers.n = 0;
  if (!objs.size) return;
  const t1 = b.t + offset + DT, t0 = t1 - DT;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of b.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  x0 -= NEAR; y0 -= NEAR; x1 += NEAR; y1 += NEAR;
  const nearBox = (ax: number, ay: number, bx: number, by: number, r: number): boolean =>
    Math.max(ax, bx) + r >= x0 && Math.min(ax, bx) - r <= x1 && Math.max(ay, by) + r >= y0 && Math.min(ay, by) - r <= y1;
  const seg = (ax: number, ay: number, bx: number, by: number, th: number, vx: number, vy: number, kill: boolean): void => {
    const m = mover(movers.n++);
    m.ball = false; m.x1 = ax; m.y1 = ay; m.x2 = bx; m.y2 = by; m.th = th; m.vx = vx; m.vy = vy; m.kill = kill; m.bouncy = false; m.tag = -1;
  };
  const ball = (x: number, y: number, r: number, vx: number, vy: number, bouncy: boolean, tag: number): void => {
    const m = mover(movers.n++);
    m.ball = true; m.x1 = x; m.y1 = y; m.x2 = x; m.y2 = y; m.th = r; m.vx = vx; m.vy = vy; m.kill = false; m.bouncy = bouncy; m.tag = tag;
  };
  popKeys = [];
  const pops = popped.get(b);
  for (const o of objs.values()) {
    switch (o.kind) {
      case 'spike':
        if (nearBox(o.x1, o.y1, o.x2, o.y2, 10)) seg(o.x1, o.y1, o.x2, o.y2, 5, 0, 0, true);
        break;
      case 'plat': {
        const c = platAt(o, t1), p = platAt(o, t0), h = PLAT_LEN / 2;
        if (nearBox(c.x - h, c.y, c.x + h, c.y, 10)) seg(c.x - h, c.y, c.x + h, c.y, PLAT_TH, c.x - p.x, c.y - p.y, false);
        break;
      }
      case 'gate': {
        const g = gateBar(o, t1), p = gateBar(o, t0);
        if (nearBox(g[0], g[1], g[2], g[3], 10)) seg(g[0], g[1], g[2], g[3], 4, g[0] - p[0], g[1] - p[1], false);
        break;
      }
      case 'pend': {
        const c = pendAt(o, t1), p = pendAt(o, t0);
        if (nearBox(c.x, c.y, c.x, c.y, PEND_R)) ball(c.x, c.y, PEND_R, c.x - p.x, c.y - p.y, false, -1);
        break;
      }
      case 'launch':
        if (nearBox(o.x1, o.y1, o.x1, o.y1, 14)) ball(o.x1, o.y1, 12, 0, 0, false, -1);
        eachBall(o, t1, (k, x, y, vx, vy) => {
          const key = `${o.id}:${k}`;
          if (pops?.has(key) || !nearBox(x, y, x, y, BALL_R)) return;
          popKeys.push(key);
          ball(x, y, BALL_R, vx, vy, false, popKeys.length - 1);
        });
        break;
    }
  }
}

/** Forget cached paths for objects that are gone (the lines' changes are caught by version). */
let pruned = -1;
export function prunePaths(): void {
  if (pruned === objVersion) return;
  pruned = objVersion;
  for (const id of paths.keys()) if (!objs.has(id)) paths.delete(id);
}
