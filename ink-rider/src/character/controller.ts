// The runner's movement: one fixed 1/240 s step (docs/plan-runner.md).
//
// The ride's points are the truth: each step reads where the body is, which
// way up and how fast from them, so anything outside that moves or pushes a
// ride (a boost, a bumper, a cannon, a teleporter) works on the runner too:
// what isn't as we left it was done to us. Then it runs its state (ground,
// air, hang, climb) and writes the points back.
//
// On the ground there is one number, the speed along the surface (gs), as in
// Sonic: it turns with the line and joints cost nothing. Bodies move by exact
// circle sweeps (character/world.ts), so nothing thin is ever stepped over.
import { fields, fieldWeight, honeyed, movers, traps, type Controls, type HitWhy, type Ride } from '../physics/body';
import { AIR, BOOST, DT, G, MAX_V, POP, STICK, STICK_REACH } from '../physics/constants';
import { blockOf, giveWay, press, RUNNER_M, shove } from '../physics/blocks';
import { rideType } from '../track/content';
import { findLedge, ledge } from './ledge';
import type { Ev, Run } from './state';
import { TUNE as T } from './tuning';
import { blocked, corner, crosses, faceAt, gather, hits, isPart, kills, knocks, lineSolid, ray, rayHit, soft, surfaceV, sweep, swept, touching, type Hit } from './world';

const RAD = Math.PI / 180;
const cosd = (a: number): number => Math.cos(a * RAD);
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const toward = (v: number, to: number, by: number): number => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

/**
 * The foot circle, and the circles over it: [how far up from the foot's
 * centre, radius]. They overlap, so a line's tip can't lodge between two.
 */
export const FOOT_R = 11;
const STAND: readonly [number, number][] = [[10, 9.5], [20, 9], [30, 8.5], [39, 8]];
/** The head, up from the foot's centre. */
const HEAD_UP = 39;
const LOW: readonly [number, number][] = [[13, 8]];
/** The body's middle, up from the foot's centre: what turns in the air, and where fields act. */
export const MIDDLE = 19;
/** The feet's points stand this far either side. */
const FEET = 4;
/** The highest kerb walked over without a jump. */
const STEP = 12;
/** The furthest down the feet reach in a step to stay on the ground. */
const REACH = 14;

/** Standing room, in the shape we're in. */
const bodyOf = (s: Run): readonly [number, number][] => (s.crouch ? LOW : STAND);

export function newRun(b: Ride): Run {
  const gl = Math.hypot(b.gx, b.gy) || 1, ex = -b.gx / gl, ey = -b.gy / gl;
  return {
    mode: 'air', x: NaN, y: NaN, ux: ex, uy: ey, vx: 0, vy: 0, ex, ey, rx: -ey, ry: ex,
    gs: 0, nx: ex, ny: ey, sx: ex, sy: ey, seg: null, onMover: false, cvx: 0, cvy: 0, cn: [0, 0, 0],
    crouch: false, slide: false, roll: false, skid: false, pushT: 0, shoveT: 0, key: 0, keyDir: 1, want: 0,
    buffer: 0, coyote: 0, noSnap: 0, lock: 0, keep: 0, keepT: 0,
    jumping: false, lofted: false, airT: 0, calm: 0, wall: 0, wallT: 0, sliding: false, slideT: 0, peel: 0,
    lx: 0, ly: 0, lnx: ex, lny: ey, side: 1, ledgeSeg: null, ledgeMover: false, ledgeSrc: '', ledgePart: 0, ledgeT: 0, climbT: 0, fromX: 0, fromY: 0,
    goodX: 0, goodY: 0, good: false, kill: false, crush: false, ev: '', evT: -9, evV: 0, evN: 0, hop: 0,
  };
}

/** The ride being stepped, for the helpers below. */
let R: Ride, S: Run, K: Readonly<Controls>;

const event = (ev: Ev, v = 0): void => { S.ev = ev; S.evT = R.t; S.evV = v; S.evN++; };

/** A jump was pressed (Space, Up, the button). `ago`: seconds since. */
export function pressJump(b: Ride, ago = 0): void {
  (b.run ??= newRun(b)).buffer = T.buffer - ago;
}

// ---- Reading and writing the points

function read(b: Ride, s: Run): void {
  const [l, r] = b.pts;
  const x = (l.x + r.x) / 2, y = (l.y + r.y) / 2;
  const vx = (l.x - l.ox + r.x - r.ox) / 2 / DT, vy = (l.y - l.oy + r.y - r.oy) / 2 / DT;
  if (!(Math.abs(x - s.x) < 0.05 && Math.abs(y - s.y) < 0.05)) {
    // Put somewhere (spawned, a teleporter, a cannon): in the air there, as the points say.
    const dx = r.x - l.x, dy = r.y - l.y, d = Math.hypot(dx, dy) || 1;
    s.x = x; s.y = y; s.ux = dy / d; s.uy = -dx / d; s.vx = vx; s.vy = vy;
    goAir(s, Math.hypot(vx, vy) > 300);
    s.coyote = 0; s.good = false; s.noSnap = 0; s.airT = 0;
    return;
  }
  const dvx = vx - s.vx, dvy = vy - s.vy;
  if (Math.abs(dvx) + Math.abs(dvy) < 1) return;
  // Pushed: along the ground it's more speed; off it (or hard), we fly.
  if (s.mode === 'ground') {
    const off = dvx * s.nx + dvy * s.ny;
    if (off <= 60) { s.gs += dvx * -s.ny + dvy * s.nx; return; }
  }
  s.vx = vx; s.vy = vy;
  if (s.mode !== 'air' || Math.hypot(dvx, dvy) > 100) { goAir(s, true); s.coyote = 0; s.noSnap = T.noSnap; s.jumping = false; }
}

function write(b: Ride, s: Run): void {
  const top = s.crouch ? LOW[0][0] : HEAD_UP, rx = -s.uy, ry = s.ux;
  const at = [[-FEET, 0], [FEET, 0], [0, top]];
  for (let i = 0; i < 3; i++) {
    const p = b.pts[i], [a, u] = at[i];
    p.x = s.x + rx * a + s.ux * u; p.y = s.y + ry * a + s.uy * u;
    p.ox = p.x - s.vx * DT; p.oy = p.y - s.vy * DT;
  }
}

// ---- The body against the world

/** Which circle the last sweepBody was stopped by: 0 the foot, then up. */
let part = 0;
const met: Hit = { ...swept };

/** Sweep the whole body: how far it goes before it meets something (into `met`, `part`), or Infinity. */
function sweepBody(dx: number, dy: number, max: number, skipFoot = false): number {
  let best = Infinity, lim = max;
  if (!skipFoot) { const L = sweep(S.x, S.y, FOOT_R, dx, dy, lim); if (L < Infinity) { best = lim = L; part = 0; Object.assign(met, swept); } }
  bodyOf(S).forEach(([h, r], i) => {
    if (lim <= 0) return;
    const L = sweep(S.x + S.ux * h, S.y + S.uy * h, r, dx, dy, lim);
    if (L < Infinity) { best = lim = L; part = i + 1; Object.assign(met, swept); }
  });
  return best;
}

/** Does the body fit here in this shape (1 px of overlap doesn't count)? */
function fits(shape: readonly [number, number][], x = S.x, y = S.y, ux = S.ux, uy = S.uy): boolean {
  const top = shape[shape.length - 1][0];
  if (crosses(x, y, x + ux * top, y + uy * top)) return false;
  return shape.every(([h, r]) => !blocked(x + ux * h, y + uy * h, r, 1));
}

/** Stand the body along (ux, uy), crouching if that's what it takes. False: it can't be. */
function stand(ux: number, uy: number): boolean {
  if (fits(bodyOf(S), S.x, S.y, ux, uy) || (!S.crouch && fits(LOW, S.x, S.y, ux, uy) && (S.crouch = true))) { S.ux = ux; S.uy = uy; return true; }
  return false;
}

/** A falling block with this much in it (mass × px/s) flattens us, if it's this fast and this heavy for its size: iron or stone from a storey up, never wood or foam. */
const CRUSHING = 55000, CRUSH_SPEED = 350, CRUSH_DENSITY = 0.02;

/** Push out of whatever overlaps us: something that moved, a line just drawn. */
function pushOut(): void {
  const sx = S.x, sy = S.y;
  let line = false, deepMover = 0;
  for (let it = 0; it < 4; it++) {
    let moved = false;
    const shape = bodyOf(S);
    for (let c = 0; c <= shape.length; c++) {
      const h = c ? shape[c - 1][0] : 0, r = c ? shape[c - 1][1] : FOOT_R;
      const n = touching(S.x + S.ux * h, S.y + S.uy * h, r - 0.02);
      for (let i = 0; i < n; i++) {
        const q = hits[i], cx = S.x + S.ux * h - q.qx, cy = S.y + S.uy * h - q.qy;
        const depth = Math.min(r - (cx * q.nx + cy * q.ny), r - q.d); // less what this pass has done
        if (depth <= 0) continue;
        // A ball: told here, since thrown clear below we'd be out of its reach by touch(). No ducking what already hit us.
        if (knocks(q)) S.kill = true;
        const b = blockOf(q.mover);
        if (b && q.mover) {
          // A loose block: it moves out of us as we do out of it. Stood under one, all of that is its to do.
          const ours = S.vx * q.nx + S.vy * q.ny, came = b.vx * q.nx + b.vy * q.ny - ours, down = S.mode === 'ground' && q.nx * S.nx + q.ny * S.ny < -0.5;
          if (down && came > CRUSH_SPEED && came * b.m > CRUSHING && b.m > CRUSH_DENSITY * 4 * b.hw * b.hh) { S.crush = true; return; }
          if (!(down && c && !S.crouch && b.m > RUNNER_M)) { // (a heavy one: duck, below)
            const took = giveWay(q.mover, q.qx, q.qy, q.nx, q.ny, depth, down ? Infinity : RUNNER_M, ours), by = depth - took;
            S.x += q.nx * by; S.y += q.ny * by; moved = by > 0.02 || moved;
            if (it === 3 && down) deepMover = Math.max(deepMover, by / r);
            // Knocked along by what it still has.
            const add = Math.min(came, b.vx * q.nx + b.vy * q.ny - ours);
            if (add > 40 && !down) { if (S.mode === 'ground') S.gs += add * (q.nx * -S.ny + q.ny * S.nx); else { S.vx += add * q.nx; S.vy += add * q.ny; } }
            continue;
          }
        }
        // Something else comes down on our head: duck first.
        if (c && !S.crouch && !knocks(q) && S.mode === 'ground' && q.nx * S.ux + q.ny * S.uy < -0.3) { S.crouch = true; moved = true; c = 99; break; }
        S.x += q.nx * depth; S.y += q.ny * depth; moved = true;
        if (q.mover) {
          // Heard of here, as above.
          if (q.mover.tag >= 0) movers.onTouch(q.mover.tag, q.nx, q.ny);
          if (it === 3) deepMover = Math.max(deepMover, depth / r);
          // It knocks us with its own speed (a tennis ball, a swinging gate).
          const vn = (q.vx * q.nx + q.vy * q.ny) / DT, ours = S.vx * q.nx + S.vy * q.ny;
          if (vn > ours + 40 && !(S.mode === 'ground' && q.nx * S.nx + q.ny * S.ny > 0.7)) {
            if (S.mode === 'ground') S.gs += (vn - ours) * (q.nx * -S.ny + q.ny * S.nx);
            else { S.vx += (vn - ours) * q.nx; S.vy += (vn - ours) * q.ny; }
          }
        } else line = true;
      }
    }
    if (!moved) return;
  }
  if (line && deepMover > 0.4) { S.crush = true; return; }
  // Still jammed: back where we last fitted.
  if (S.good && Math.hypot(S.goodX - sx, S.goodY - sy) < 40) { S.x = S.goodX; S.y = S.goodY; S.gs = 0; S.vx = S.vy = 0; }
}

// ---- Input

/** The left/right key as a way along (tx, ty): latched when it's pressed, so it carries round a loop. */
function latch(tx: number, ty: number): number {
  const key = (K.right ? 1 : 0) - (K.left ? 1 : 0);
  if (key !== S.key) {
    S.key = key;
    S.keyDir = tx * S.rx + ty * S.ry < -0.35 ? -1 : 1; // which way it looks on the screen; on a wall, on round
  }
  return key * S.keyDir;
}

// ---- Leaving and landing

function goAir(s: Run, lofted: boolean): void {
  s.mode = 'air';
  s.lofted = lofted;
  s.jumping = false; s.skid = false; s.sliding = false;
  s.airT = 0; s.slideT = 0; s.peel = 0; s.gs = 0;
  s.seg = null; s.onMover = false; s.cvx = s.cvy = 0; s.cn = [0, 0, 0];
}

/** Off the ground with the speed we had, the surface's own included. (tx, ty): the way along it. */
function takeOff(tx: number, ty: number, coyote: boolean): void {
  const up = (tx * S.ex + ty * S.ey) * Math.sign(S.gs), gs = S.gs, steep = S.sx * S.ex + S.sy * S.ey < 0.3;
  S.vx = tx * gs + S.cvx; S.vy = ty * gs + S.cvy;
  goAir(S, up > 0.2 && Math.abs(gs) > 450);
  if (coyote) S.coyote = T.coyote;
  if (steep) S.calm = 0.2;
}

/**
 * Stand on a surface of normal (nx, ny) we moved into, keeping the speed
 * along it. `h`: what we met. False if the body can't stand there.
 */
function land(h: Hit, nx: number, ny: number): boolean {
  const ox = S.x, oy = S.y, oux = S.ux, ouy = S.uy, oc = S.crouch;
  if (part) { S.x = h.qx + nx * (FOOT_R + 0.01); S.y = h.qy + ny * (FOOT_R + 0.01); } // met with the head or chest: feet to it
  if ((part && (blocked(S.x, S.y, FOOT_R, 1) || crosses(ox, oy, S.x, S.y))) || !stand(nx, ny)) { S.x = ox; S.y = oy; S.ux = oux; S.uy = ouy; S.crouch = oc; return false; }
  const sx = h.vx / DT, sy = h.vy / DT, vx = S.vx - sx, vy = S.vy - sy, vn = -(vx * nx + vy * ny);
  if (h.mover) press(h.mover, h.qx, h.qy, nx, ny, RUNNER_M * Math.max(0, vn));
  const tx = -ny, ty = nx;
  let gs = vx * tx + vy * ty;
  // A slope catches a fall: some of what the ground took goes down it.
  const down = -(tx * S.ex + ty * S.ey);
  if (Math.abs(down) > 0.34 && vn > 0) gs += Math.sign(down) * vn * 0.3 * Math.abs(down);
  const wasAir = S.airT;
  S.mode = 'ground';
  S.nx = S.sx = nx; S.ny = S.sy = ny;
  S.gs = gs; S.seg = h.seg; S.onMover = !!h.mover; S.cvx = sx; S.cvy = sy;
  S.cn = [0, 0, 0];
  S.lofted = S.jumping = S.sliding = false;
  S.key = 0; // the key means what it looks like here
  S.slide = !!K.brake && Math.abs(gs) > T.slideMin; S.roll = S.slide;
  if (wasAir > 0.05) event('land', Math.max(0, vn));
  return true;
}

/** Gravity turns to pull into this normal (a gravity line). */
function turnGravity(nx: number, ny: number): void {
  if (!R.gScale) return;
  R.gx = -nx * G; R.gy = -ny * G;
  if (R.gHere > -0.15) { S.ex = nx; S.ey = ny; }
}

/** Thrown back by a bouncy surface, if we hit it hard enough. */
function bounce(h: Hit): boolean {
  if (!h.bouncy) return false;
  const vin = -((S.vx - h.vx / DT) * h.nx + (S.vy - h.vy / DT) * h.ny);
  if (vin < 80 || (K.brake && h.nx * S.ex + h.ny * S.ey > 0.5)) return false;
  const out = Math.max(vin, POP) * (jumpHeld() ? 1.15 : 1);
  S.vx += h.nx * (vin + out); S.vy += h.ny * (vin + out);
  if (S.mode === 'ground') { const { vx, vy } = S; goAir(S, true); S.vx = vx; S.vy = vy; }
  S.lofted = true; S.jumping = false; S.coyote = 0; S.noSnap = 0.03;
  event('bounce', out);
  return true;
}

/** Spikes that hurt: with a taco they're ground like any other. */
const deadly = (h: Hit): boolean => !R.tough && kills(h);

const jumpHeld = (): boolean => !!(K.jump || K.gas);

// ---- On the ground

function ground(): void {
  if (S.onMover && carry()) return;
  pushOut();
  if (S.crush) return;
  if (S.buffer > 0 && groundJump()) return;
  const a = groundSpeed();
  S.want = a;
  if (a && !S.slide) R.dir = S.gs * a < 0 ? Math.sign(S.gs) : a; // a skid faces the way it's going to its end
  else if (S.slide && Math.abs(S.gs) > 40) R.dir = Math.sign(S.gs);
  run(Math.abs(S.gs) * DT);
  if (S.mode !== 'ground') return;
  stayDown();
  if (S.mode !== 'ground') return;
  slip();
  if (S.mode !== 'ground') return;
  // Body up with the ground, smoothly; what doesn't fit ducks.
  if (!stand(S.sx, S.sy) && !stand(S.nx, S.ny)) { S.gs = 0; S.sx = S.ux; S.sy = S.uy; }
  // Wind harder than our weight takes us off our feet.
  const wx = wind.x * S.nx + wind.y * S.ny;
  if (wx > 0) {
    const pull = -(gravityOn(S.nx, S.ny)) * T.gravity;
    if (wx > Math.max(50, pull * 0.5) && S.nx * S.ex + S.ny * S.ey > 0.3) { takeOff(-S.ny, S.nx, false); S.lofted = true; S.vx += S.nx * 40; S.vy += S.ny * 40; S.noSnap = 0.1; }
  }
}

/** The world's gravity (fields and zero-G in), along (x, y). */
const gravityOn = (x: number, y: number): number => -(S.ex * x + S.ey * y) * G * Math.abs(R.gHere);

/** Standing on something that moves: go with it, or be thrown off it. True if it threw us. */
function carry(): boolean {
  // The part under our feet, which has moved on this step.
  const n = touching(S.x, S.y, FOOT_R + 14);
  let best: Hit | null = null, bd = 1.5;
  for (let i = 0; i < n; i++) {
    const h = hits[i];
    if (!h.mover || soft(h)) continue;
    const off = Math.abs(h.d - (FOOT_R - (h.vx * h.nx + h.vy * h.ny)));
    if (off < bd) { bd = off; best = h; }
  }
  if (!best) { S.onMover = false; return false; }
  if (best.mover) press(best.mover, best.qx, best.qy, best.nx, best.ny, RUNNER_M * -gravityOn(best.nx, best.ny) * DT); // our weight on a loose block
  const vx = best.vx / DT, vy = best.vy / DT, nx = best.vertex ? S.nx : best.nx, ny = best.vertex ? S.ny : best.ny;
  const cn = vx * nx + vy * ny, was = S.cn[2], into = Math.max(0, -gravityOn(nx, ny)) * T.gravity;
  if (was > 60 && (was - cn) / DT > into + 1500) {
    // It stopped under us: off we go, at the fastest it went.
    const most = Math.max(...S.cn), old = S.cvx * nx + S.cvy * ny;
    S.vx = -ny * S.gs + S.cvx + nx * (most - old); S.vy = nx * S.gs + S.cvy + ny * (most - old);
    goAir(S, true);
    S.noSnap = T.noSnap;
    event('bounce', most);
    return true;
  }
  S.x += best.vx; S.y += best.vy;
  S.cvx = vx; S.cvy = vy;
  S.cn = [S.cn[1], S.cn[2], cn];
  S.nx = nx; S.ny = ny;
  return false;
}

/** Input, slope and friction on gs. Returns the way input pushes along the surface. */
function groundSpeed(): number {
  const tx = -S.ny, ty = S.nx, type = S.seg ? lineType : 'n', sticky = type === 'k', honey = type === 'h';
  let a = latch(tx, ty);
  if (S.lock > 0) a = 0;
  const cosUp = S.sx * S.ex + S.sy * S.ey;
  // Gravity along the surface (by its smoothed slope), + the way t goes.
  const pull = gravityOn(-S.sy, S.sx), way = Math.sign(S.gs) || a || Math.sign(pull);
  const steep = Math.abs(S.sx * S.ey - S.sy * S.ex), downhill = pull * way > 0;
  // Down: slide if there's speed or a slope for it, else crouch.
  const down = !!K.brake;
  if (down && !S.slide && (Math.abs(S.gs) > T.slideMin || (steep > Math.sin(T.slideSlope * RAD) && cosUp > 0 && !sticky && !honey))) {
    S.slide = true; S.roll = Math.abs(S.gs) > T.rollMin;
  }
  if (S.slide && (!down || (Math.abs(S.gs) < T.slideEnd && steep < Math.sin(T.slideSlope * RAD)))) S.slide = S.roll = false;
  if (down) S.crouch = true;
  else if (S.crouch && fits(STAND)) S.crouch = false;
  // The slope.
  const share = (S.slide ? (downhill ? T.slideDown : T.slideUp) : downhill ? T.slopeDown : T.slopeUp) * (sticky ? 0.3 : 1);
  const rest = !a && !S.slide && Math.abs(S.gs) < 40 && (cosUp > cosd(T.slipAngle) || sticky || R.gHere === 0);
  if (rest) S.gs = toward(S.gs, 0, T.friction * DT);
  else if (!(downhill && Math.abs(S.gs) > (S.slide ? T.slideCap : T.slopeCap))) S.gs += pull * share * DT;
  // Our own legs.
  const v = Math.abs(S.gs);
  S.skid = false;
  if (S.slide) S.gs = toward(S.gs, 0, T.slideFriction * DT);
  else if (a) {
    const uphill = pull * a < 0;
    const fade = uphill && !sticky ? clamp((cosd(T.climb0) - cosUp) / (cosd(T.climb0) - cosd(T.climb1)), 0, 1) : 0;
    const legs = (acc: number): number => (acc + (Math.min(acc, T.climbAccel) - acc) * fade) * (honey ? 0.25 : 1);
    if (S.gs * a < 0) { S.gs += a * legs(T.skid) * DT; S.skid = v > 200; }
    else {
      const top = S.crouch ? T.crawl : T.run;
      if (v < top) S.gs = a * Math.min(top, v + legs(v < T.jog ? T.jogAccel : T.runAccel) * DT);
      else S.gs = a * Math.max(top, v - (S.crouch ? T.friction : T.overHold) * DT);
    }
  } else if (!rest && S.lock <= 0) S.gs = toward(S.gs, 0, (v > T.run ? T.overIdle : T.friction) * DT * (cosUp > 0.3 ? 1 : 0.3));
  // The line.
  if (type === 'b' && S.seg) {
    const q = S.seg, l = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1;
    S.gs += ((q.x2 - q.x1) * tx + (q.y2 - q.y1) * ty) / l * BOOST * DT;
  }
  if (honey) S.gs = honeyed(S.gs * DT) / DT;
  if (Math.abs(S.gs) > T.maxRun) S.gs = Math.sign(S.gs) * Math.max(T.maxRun, v - 600 * DT);
  return a;
}

/** The type of the line underfoot, as it counts now. */
let lineType: Hit['type'] = 'n';

/** Along the ground, up slopes, over kerbs, into walls. */
function run(dist: number): void {
  let rem = dist;
  for (let i = 0; i < 6 && rem > 1e-4; i++) {
    const g = Math.sign(S.gs), dx = -S.ny * g, dy = S.nx * g, L = sweepBody(dx, dy, rem);
    if (L === Infinity) { S.x += dx * rem; S.y += dy * rem; smooth(rem); return; }
    S.x += dx * L; S.y += dy * L; smooth(L); rem -= L;
    S.vx = dx * Math.abs(S.gs); S.vy = dy * Math.abs(S.gs); // for what it hits
    if (soft(met) || deadly(met)) { S.gs = 0; return; }
    if (bounce(met)) return;
    if (part === 0 && !met.vertex && upSlope()) continue;
    if (part === 0 && stepUp(dx, dy, rem)) return;
    if (part && met.nx * S.nx + met.ny * S.ny < -0.2 && !S.crouch) { S.crouch = true; continue; } // under something: duck
    if (!shoved(dx, dy)) hitWall();
    return;
  }
}

/** Into a loose block: it goes along with us, as fast as its weight lets it. False if it can't. */
function shoved(dx: number, dy: number): boolean {
  if (!met.mover || !blockOf(met.mover) || met.nx * dx + met.ny * dy > -0.5) return false;
  const g = Math.sign(S.gs), own = S.cvx * dx + S.cvy * dy, v = Math.abs(S.gs), push = S.want === g && !S.slide;
  const to = shove(met.mover, dx, dy, v + own, push);
  if (to === null) return false;
  if (v + own - to > 200) event('bump', v + own - to);
  S.gs = g * Math.max(0, Math.min(v, to - own));
  if (push) S.shoveT = 0.1;
  return true;
}

/** nS follows n over ~25 px of travel; at speed over 0.04 s, so a wobble in the line is no hill. */
function smooth(dist: number): void {
  const k = 1 - Math.exp(-dist / Math.max(25, Math.abs(S.gs) * 0.04)), x = S.sx + (S.nx - S.sx) * k, y = S.sy + (S.ny - S.sy) * k, l = Math.hypot(x, y) || 1;
  S.sx = x / l; S.sy = y / l;
}

/** The foot met a face ahead: is it more ground? Then on along it. */
function upSlope(): boolean {
  const cos = clamp(met.nx * S.nx + met.ny * S.ny, -1, 1), special = met.type === 'g' || met.type === 'k';
  let keep: number;
  if (cos >= cosd(45)) keep = 1;
  else if (cos >= cosd(70)) { const k = (cosd(45) - cos) / (cosd(45) - cosd(70)); keep = 1 + (cos - 1) * k; }
  else if (met.nx * S.ex + met.ny * S.ey >= cosd(T.slipAngle)) keep = Math.max(0, cos); // the far side of a V: stood on, not run up
  else if (special && cos > -0.2) keep = 0.6;
  else return false;
  S.nx = met.nx; S.ny = met.ny; S.gs *= keep;
  support(met);
  return true;
}

/** Something low ahead: up on to it, if it's a kerb. */
function stepUp(dx: number, dy: number, rem: number): boolean {
  const x0 = S.x, y0 = S.y, nx = S.nx, ny = S.ny;
  const up = Math.min(STEP + 0.5, sweepBody(nx, ny, STEP + 0.5));
  if (up < 0.5) return false;
  S.x += nx * up; S.y += ny * up;
  const on = Math.max(rem, 1.5);
  if (sweepBody(dx, dy, on) === Infinity) {
    S.x += dx * on; S.y += dy * on;
    const L = sweep(S.x, S.y, FOOT_R, -nx, -ny, up + 1);
    if (L < Infinity && !soft(swept) && !deadly(swept) && (swept.vertex || swept.nx * nx + swept.ny * ny > cosd(50))) {
      S.x -= nx * L; S.y -= ny * L;
      S.hop += up - L;
      smooth(on);
      return true;
    }
  }
  S.x = x0; S.y = y0;
  return false;
}

function hitWall(): void {
  if (Math.abs(S.gs) > 120) { S.keep = S.gs; S.keepT = 0.07; if (Math.abs(S.gs) > 300) event('bump', Math.abs(S.gs)); }
  S.wall = -Math.sign(S.gs) * Math.sign(-S.ny * -S.ey + S.nx * S.ex || 1); S.wallT = T.wallCoyote;
  S.gs = 0;
  S.slide = S.roll = false;
}

/** What we stand on now. */
function support(h: Hit): void {
  const vx = h.vx / DT, vy = h.vy / DT, tx = -S.ny, ty = S.nx;
  // On to something moving at another speed: our own speed over the world stays.
  if (Math.abs(vx - S.cvx) + Math.abs(vy - S.cvy) > 1) S.gs += (S.cvx - vx) * tx + (S.cvy - vy) * ty;
  if (S.onMover !== !!h.mover) { const cn = vx * S.nx + vy * S.ny; S.cn = [cn, cn, cn]; }
  S.cvx = vx; S.cvy = vy;
  S.seg = h.seg; S.onMover = !!h.mover;
  lineType = h.type;
  if (h.type === 'g' && !h.vertex) turnGravity(h.nx, h.ny);
}

/** Keep our feet on the ground, or fly off it. */
function stayDown(): void {
  const g = Math.sign(S.gs), v = Math.abs(S.gs);
  let face: Hit | null = null, edge: Hit | null = null, fd = -2;
  const n = touching(S.x, S.y, FOOT_R + 0.3);
  for (let i = 0; i < n; i++) {
    const h = hits[i], dot = h.nx * S.nx + h.ny * S.ny;
    if (soft(h) || dot < 0.05) continue;
    if (h.vertex) { if (!edge || dot > edge.nx * S.nx + edge.ny * S.ny) edge = h; } else if (dot > 0.3 && dot > fd) { fd = dot; face = h; }
  }
  if (face) {
    S.nx = face.nx; S.ny = face.ny;
    support(face);
    S.goodX = S.x; S.goodY = S.y; S.good = true;
    return;
  }
  const hold = lineType === 'k' ? Infinity : lineType === 'g' ? 3 : 1;
  if (edge) {
    // On a corner. Behind us, we may be on our way over it.
    const behind = ((S.x - edge.qx) * -S.ny + (S.y - edge.qy) * S.nx) * g > 0.2;
    if (!behind || v < 5 || follows(v, hold)) { support(edge); if (behind || v < 5) { settleOn(edge, v); } return; }
  } else {
    const L = sweepBody(-S.nx, -S.ny, REACH);
    if (L < Infinity && !soft(met) && (part === 0 || L > 0.5) && (v < 5 || follows(v, hold))) {
      S.x -= S.nx * L; S.y -= S.ny * L;
      if (part === 0) {
        if (L > 2) S.hop -= L;
        if (!met.vertex && met.nx * S.nx + met.ny * S.ny > 0.2) { S.nx = met.nx; S.ny = met.ny; }
        support(met);
      }
      return;
    }
  }
  takeOff(-S.sy, S.sx, true);
}

/** Standing still on a corner's very edge: the middle of the foot is past it, so we slip off. */
function settleOn(h: Hit, v: number): void {
  if (v < 60 && !S.want && h.nx * S.nx + h.ny * S.ny < 0.55) S.gs += Math.sign((S.x - h.qx) * -S.ny + (S.y - h.qy) * S.nx) * 400 * DT;
}

/**
 * Would our feet still be on the ground a moment from now? Looks ahead the
 * way we've been going (not along one drawn bit): ground that has dropped by
 * more than a throw at this speed would, plus how hard we hold on, is a lip.
 */
function follows(v: number, hold: number): boolean {
  if (hold === Infinity) return true;
  const g = Math.sign(S.gs), tx = -S.sy * g, ty = S.sx * g, D = Math.max(14, v * 0.08), t = D / v;
  if (ray(S.x, S.y, tx, ty, D) < D) return true; // it rises: a dip, the foot of a curve
  const into = Math.max(0, -gravityOn(S.sx, S.sy)) * T.gravity;
  const may = Math.min(0.5 * (into + T.adhesion) * hold * t * t, D * 2.75);
  return ray(S.x + tx * D, S.y + ty * D, -S.sx, -S.sy, FOOT_R + may) < FOOT_R + may;
}

/** Too steep and too slow: our feet go. */
function slip(): void {
  const cosUp = S.sx * S.ex + S.sy * S.ey;
  if (cosUp > cosd(T.slipAngle) || lineType === 'k' || lineType === 'g' || Math.abs(S.gs) > T.gripSpeed || Math.abs(R.gHere) < 0.15) return;
  const tx = -S.sy, ty = S.sx;
  if (cosUp < cosd(T.fallAngle)) { takeOff(tx, ty, false); S.noSnap = 0.15; return; }
  if (cosUp < cosd(72)) {
    // A wall: off it, but still beside it, to slide down or kick off.
    const side = Math.sign(S.sx * -S.ey + S.sy * S.ex) || 1;
    takeOff(tx, ty, false);
    S.vx += S.sx * 10; S.vy += S.sy * 10;
    S.wall = side; S.wallT = T.wallCoyote; S.noSnap = 0.05; S.calm = 0;
    return;
  }
  if (S.want && gravityOn(tx, ty) * S.want < 0) S.lock = 0.2;
}

function groundJump(): boolean {
  if (R.damp) return false;
  const cosUp = S.sx * S.ex + S.sy * S.ey, tx = -S.ny, ty = S.nx, honey = lineType === 'h' ? 0.7 : 1;
  let jx = S.sx, jy = S.sy, J = T.jump * honey;
  let vx = tx * S.gs, vy = ty * S.gs;
  if (cosUp > cosd(75)) {
    // Ground: mostly up, so a jump up a slope isn't thrown back.
    const w = cosUp > cosd(25) ? 0.5 : vx * S.ex + vy * S.ey > -20 ? 1.4 : 0.3;
    jx += S.ex * w; jy += S.ey * w;
    const l = Math.hypot(jx, jy) || 1; jx /= l; jy /= l;
    const fall = vx * S.ex + vy * S.ey;
    if (fall < 0) { vx -= S.ex * fall; vy -= S.ey * fall; } // running down: the jump is as high as ever
  } else if (cosUp < -0.3) J *= 0.35; // off a ceiling: just let go
  else { J *= 0.75; S.calm = T.wallLock; } // off a wall we ran up
  S.x += S.nx * 0.05; S.y += S.ny * 0.05;
  const { cvx, cvy } = S, calm = S.calm;
  goAir(S, false);
  S.calm = calm;
  S.vx = vx + cvx + jx * J; S.vy = vy + cvy + jy * J;
  S.jumping = true; S.noSnap = T.noSnap; S.buffer = 0; S.coyote = 0; S.slide = S.roll = false;
  event('jump', J);
  return true;
}

// ---- In the air

function air(): void {
  S.airT += DT;
  pushOut();
  if (S.crush) return;
  const hx = -S.ey, hy = S.ex, float = Math.abs(R.gHere) < 0.05; // level, to the right with gravity down
  let a = (K.right ? 1 : 0) - (K.left ? 1 : 0);
  if (hx * S.rx + hy * S.ry < -0.35) a = -a;
  S.want = a;
  if (S.buffer > 0 && !R.damp && airJump(a, hx, hy)) S.buffer = 0;
  // Gravity.
  const up = S.vx * S.ex + S.vy * S.ey, windy = wind.x !== 0 || wind.y !== 0;
  if (Math.abs(R.gHere) < 0.5) {
    // (Nearly) no gravity: whatever speed we have is ours to keep, out of it too. A tapped jump is a gentle push off, a held one a hard one.
    S.lofted = true;
    if (S.jumping && !jumpHeld()) {
      const over = Math.min(up - T.floatTap, 6000 * DT);
      if (over > 0) { S.vx -= S.ex * over; S.vy -= S.ey * over; } else S.jumping = false;
    }
  }
  if (!float) {
    let k = S.lofted || windy ? 1 : T.gravity;
    if (!S.lofted && S.jumping && up > 0 && !jumpHeld()) k *= T.cut;
    else if (S.jumping && jumpHeld() && Math.abs(up) < T.apexSpeed) k *= T.apex;
    if (!S.lofted && K.brake && up < 100) k *= 1.25;
    const dv = G * Math.abs(R.gHere) * k * DT;
    S.vx -= S.ex * dv; S.vy -= S.ey * dv;
    const cap = K.brake ? T.fastFall : T.fallCap, now = S.vx * S.ex + S.vy * S.ey;
    if (!S.lofted && now < -cap) { const over = Math.min(-cap - now, 3000 * DT); S.vx += S.ex * over; S.vy += S.ey * over; }
  }
  steer(a, hx, hy, float);
  pullSticky();
  // Upright again, about the middle of the body, if there's room to turn.
  upright();
  if (S.crouch && !K.brake) {
    // Unfold: feet down if there's room, else head up.
    if (fits(STAND)) S.crouch = false;
  }
  S.wallT -= DT;
  fly();
  if (S.mode !== 'air') return;
  walls(a, hx, hy);
  if (S.ledgeT <= 0 && !K.brake && !R.damp && !float) grab(a, hx, hy);
}

/** Air control: quick to turn, never a brake on speed you brought with you. */
function steer(a: number, hx: number, hy: number, float: boolean): void {
  if (float) {
    // Swim.
    const y = (jumpHeld() ? 1 : 0) - (K.brake ? 1 : 0);
    for (const [d, x, z] of [[a, hx, hy], [y, S.ex, S.ey]] as const) {
      const v = S.vx * x + S.vy * z;
      if (d && v * d < T.swim) { const dv = Math.min(T.swimAccel * DT, T.swim - v * d) * d; S.vx += x * dv; S.vy += z * dv; }
    }
    return;
  }
  const v = S.vx * hx + S.vy * hy, k = S.calm > 0 ? 0.15 : 1;
  let to = v;
  if (a && v * a < T.airSpeed) to = a * Math.min(T.airSpeed, v * a + (v * a < 0 ? T.airTurn : T.airAccel) * k * DT);
  else if (a) to = a * Math.max(T.airSpeed, v * a - (S.lofted ? 30 : 120) * DT);
  else if (!S.lofted) to = toward(v, 0, T.airDrag * k * DT);
  S.vx += hx * (to - v); S.vy += hy * (to - v);
}

/** A sticky line near our feet or hands pulls us on to it. */
function pullSticky(): void {
  if (S.noSnap > 0) return;
  for (const h of [0, HEAD_UP]) {
    const n = touching(S.x + S.ux * h, S.y + S.uy * h, FOOT_R + STICK_REACH);
    let best: Hit | null = null;
    for (let i = 0; i < n; i++) if (hits[i].type === 'k' && (!best || hits[i].d < best.d)) best = hits[i];
    if (!best) continue;
    S.vx -= best.nx * STICK * DT; S.vy -= best.ny * STICK * DT;
    return;
  }
}

function upright(): void {
  const cos = clamp(S.ux * S.ex + S.uy * S.ey, -1, 1);
  if (cos > 0.99999) return;
  const cross = S.ux * S.ey - S.uy * S.ex, ang = Math.acos(cos);
  const by = Math.min(ang, Math.max(ang * 12 * DT, 1.5 * DT)) * (cross === 0 ? Math.sign(R.dir) || 1 : Math.sign(cross));
  const c = Math.cos(by), s = Math.sin(by), ux = S.ux * c - S.uy * s, uy = S.ux * s + S.uy * c;
  const mx = S.x + S.ux * MIDDLE, my = S.y + S.uy * MIDDLE, x = mx - ux * MIDDLE, y = my - uy * MIDDLE;
  if (!crosses(S.x, S.y, x, y) && !blocked(x, y, FOOT_R, 0.3) && fits(bodyOf(S), x, y, ux, uy)) { S.x = x; S.y = y; S.ux = ux; S.uy = uy; }
}

/** Move by this step's velocity: land, slide along, bounce off. */
function fly(): void {
  let t = DT;
  for (let i = 0; i < 6 && t > 1e-6; i++) {
    const v = Math.hypot(S.vx, S.vy);
    if (v < 0.01) return;
    const dx = S.vx / v, dy = S.vy / v, L = sweepBody(dx, dy, v * t);
    if (L === Infinity) { S.x += S.vx * t; S.y += S.vy * t; return; }
    S.x += dx * L; S.y += dy * L; t -= L / v;
    if (bounce(met)) continue;
    if (!soft(met) && !deadly(met) && S.noSnap <= 0 && settle(met)) { lineType = met.type; return; }
    if (part && nudge(met)) continue;
    // Along it: only the speed into it (as it moves) goes; a loose block takes some of it.
    if (met.mover && blockOf(met.mover)) { giveWay(met.mover, met.qx, met.qy, met.nx, met.ny, 0, RUNNER_M, S.vx * met.nx + S.vy * met.ny); surfaceV(met); }
    const vn = (S.vx - met.vx / DT) * met.nx + (S.vy - met.vy / DT) * met.ny;
    if (vn < 0) {
      if (vn < -200 && met.nx * S.ex + met.ny * S.ey < -0.5) event('bump', -vn);
      const level = met.nx * -S.ey + met.ny * S.ex;
      if (Math.abs(level) > 0.6 && Math.abs(vn) > 150 && !S.keepT) { S.keep = vn * level; S.keepT = 0.06; }
      S.vx -= met.nx * vn; S.vy -= met.ny * vn;
    }
  }
}

/** Ground to land on, or a curve to run up? */
function settle(h: Hit): boolean {
  let nx = h.nx, ny = h.ny;
  if (h.vertex) {
    // An edge: the surface that ends there, if we're really over it.
    if (part || !faceAt(h.qx, h.qy, S.x, S.y, S.ex, S.ey) || corner.dot < 0.5 || corner.nx * h.nx + corner.ny * h.ny < 0.75) return false;
    nx = corner.nx; ny = corner.ny;
  }
  if (h.type === 'g' && R.gScale) {
    const gx = R.gx, gy = R.gy, ex = S.ex, ey = S.ey;
    turnGravity(nx, ny);
    if (land(h, nx, ny)) return true;
    R.gx = gx; R.gy = gy; S.ex = ex; S.ey = ey;
    return false;
  }
  const up = nx * S.ex + ny * S.ey, vx = S.vx - h.vx / DT, vy = S.vy - h.vy / DT;
  if (h.type === 'k' || up >= 0.5) return land(h, nx, ny);
  if (up < cosd(130) || h.vertex) return false;
  // Steep: only running up along it.
  const along = Math.abs(vx * -ny + vy * nx), into = -(vx * nx + vy * ny);
  return along > 260 && along > into * 1.4 && vx * S.ex + vy * S.ey > 200 && Math.abs(up) > 0.12 && land(h, nx, ny);
}

/** Rising past the end of a ceiling by a hair: shoved clear of it. */
function nudge(h: Hit): boolean {
  if (!h.vertex || S.vx * S.ex + S.vy * S.ey < 100 || h.nx * S.ex + h.ny * S.ey > -0.3) return false;
  const lx = -S.ey, ly = S.ex, [ht, r] = bodyOf(S)[part - 1];
  const off = (S.x + S.ux * ht - h.qx) * lx + (S.y + S.uy * ht - h.qy) * ly, by = (r + 0.5 - Math.abs(off)) * (Math.sign(off) || 1);
  if (Math.abs(by) > 6) return false;
  const x = S.x + lx * by, y = S.y + ly * by;
  if (blocked(x, y, FOOT_R) || !fits(bodyOf(S), x, y)) return false;
  S.x = x; S.y = y;
  return true;
}

/** Walls beside us: to slide down, and to remember for a wall jump. */
function walls(a: number, hx: number, hy: number): void {
  const falling = S.vx * S.ex + S.vy * S.ey < 0;
  let side = 0, near = 99, honey = false, slope = 0;
  const shape = bodyOf(S);
  for (let c = 0; c <= shape.length; c++) {
    const h = c ? shape[c - 1][0] : 0, r = c ? shape[c - 1][1] : FOOT_R, n = touching(S.x + S.ux * h, S.y + S.uy * h, r + 5);
    for (let i = 0; i < n; i++) {
      const q = hits[i], up = q.nx * S.ex + q.ny * S.ey;
      if (q.vertex || soft(q) || deadly(q) || q.bouncy || up > 0.42 || up < -0.42) continue;
      if (q.d - r < near) { near = q.d - r; side = Math.sign(q.nx * hx + q.ny * hy); honey = q.type === 'h'; slope = up; }
    }
  }
  const was = S.sliding;
  S.sliding = false;
  if (!side) { S.slideT = 0; S.peel = 0; giveBack(hx, hy); return; }
  S.wall = side; S.wallT = T.wallCoyote;
  const into = a === -side;
  if (into) S.peel = 0;
  // Holding away a moment first: still stuck, so a leap has time to be pressed.
  else if (was && a === side && S.peel < T.wallStick) { S.peel += DT; const v = (S.vx * hx + S.vy * hy) * side; if (v > 0) { S.vx -= hx * side * v; S.vy -= hy * side * v; } }
  else if (!was || a !== 0) { S.slideT = 0; return; }
  const upright = S.ux * S.ex + S.uy * S.ey > 0.3, flip = Math.sign(-S.uy * hx + S.ux * hy) || 1;
  if (into && !falling && S.calm <= 0 && upright) R.dir = -side * flip; // scrambling up it: faces it
  if (!falling || near > 1.5) return;
  // A curve into the ground is a pipe to run down, not a wall to slide.
  if (slope > -0.1 && ray(S.x, S.y, -S.ex, -S.ey, 60) < 60) { const lean = (rayHit.nx * hx + rayHit.ny * hy) * side, up = rayHit.nx * S.ex + rayHit.ny * S.ey; if (lean > 0.34 && up > 0.25) return; }
  if (!was) S.slideT = 0;
  S.sliding = true; S.slideT += DT; S.jumping = false; S.lofted = false;
  if (upright) R.dir = side * flip; // faces off the wall, ready to jump
  const cap = honey ? 40 : T.slide0 + (T.slide1 - T.slide0) * Math.min(1, S.slideT / T.slideEase), v = -(S.vx * S.ex + S.vy * S.ey);
  if (v > cap) { const d = Math.min(v - cap, 5000 * DT); S.vx += S.ex * d; S.vy += S.ey * d; }
}

/** Clipped a corner and it's gone: the speed it took comes back. */
function giveBack(hx: number, hy: number): void {
  if (S.keepT <= 0 || !S.keep) return;
  const d = Math.sign(S.keep);
  if (S.want && S.want !== d) { S.keepT = 0; return; }
  if (sweepBody(hx * d, hy * d, 3) < Infinity) return;
  const v = S.vx * hx + S.vy * hy;
  if (v * d < Math.abs(S.keep)) { S.vx += hx * (S.keep - v); S.vy += hy * (S.keep - v); }
  S.keepT = 0; S.keep = 0;
}

/** A jump pressed in the air: off the ground just left, or off a wall. */
function airJump(a: number, hx: number, hy: number): boolean {
  if (S.coyote > 0) {
    const up = S.vx * S.ex + S.vy * S.ey, J = T.jump;
    if (up < 0) { S.vx -= S.ex * up; S.vy -= S.ey * up; }
    S.vx += S.ex * J; S.vy += S.ey * J;
    S.coyote = 0; S.jumping = true; S.lofted = false; S.noSnap = T.noSnap; S.airT = 0;
    event('jump', J);
    return true;
  }
  if (S.wallT <= 0 || !S.wall) return false;
  // SebLague's three: up the wall, off it, or a leap.
  const w = S.wall, into = a === -w, away = a === w;
  const x = (into ? T.wallClimbX : away ? T.wallLeapX : T.wallOffX) * T.jump, y = (into ? T.wallClimbY : away ? T.wallLeapY : T.wallOffY) * T.jump;
  const rise = Math.max(0, S.vx * S.ex + S.vy * S.ey) * 0.35;
  S.vx = hx * w * x + S.ex * (y + rise); S.vy = hy * w * x + S.ey * (y + rise);
  S.calm = T.wallLock; S.wallT = 0; S.sliding = false; S.peel = 0; S.slideT = 0; S.jumping = true; S.lofted = false; S.noSnap = 0.04; S.keepT = 0; S.airT = 0;
  if (S.ux * S.ex + S.uy * S.ey > 0.3) R.dir = w * (Math.sign(-S.uy * hx + S.ux * hy) || 1);
  event('walljump', y);
  return true;
}

// ---- Ledges

/** Where the hands hold, from the foot's centre: up, and ahead. */
const HANG_UP = 44, HANG_OUT = 13;

function grab(a: number, hx: number, hy: number): void {
  const vh0 = S.vx * hx + S.vy * hy;
  if (S.ux * S.ex + S.uy * S.ey < 0.9) return;
  const side = a || (Math.abs(vh0) > 60 ? Math.sign(vh0) : 0);
  if (!side || !findLedge(S, side, hx, hy)) return;
  // Our speed past the edge, which may be moving itself (a gondola).
  const vx = S.vx - ledge.vx / DT, vy = S.vy - ledge.vy / DT, up = vx * S.ex + vy * S.ey, vh = vx * hx + vy * hy;
  if (up > 420 || (a && vh * a < -60 && !ledge.mover) || (ledge.mover && vh * side < -300)) return;
  // Rising, and this jump will clear it anyway: no grabbing.
  if (up > 0 && (up * up) / (2 * G * T.gravity) > (ledge.x - S.x) * S.ex + (ledge.y - S.y) * S.ey + 6) return;
  const x = ledge.x - hx * side * HANG_OUT - S.ex * HANG_UP, y = ledge.y - hy * side * HANG_OUT - S.ey * HANG_UP;
  if (!fits(STAND, x, y, S.ex, S.ey) || blocked(x, y, FOOT_R, 3) || crosses(S.x, S.y, x, y)) return;
  S.mode = 'hang';
  S.lx = ledge.x; S.ly = ledge.y; S.lnx = ledge.nx; S.lny = ledge.ny; S.side = side; S.ledgeSeg = ledge.seg; S.ledgeMover = ledge.mover; S.ledgeSrc = ledge.src; S.ledgePart = ledge.part;
  S.crouch = S.slide = S.roll = S.sliding = S.jumping = S.lofted = false;
  S.climbT = 0; S.gs = 0; S.airT = 0;
  R.dir = side;
  event('grab', -up);
}

/** Does the body, hanging here, overlap anything but what it hangs from? As much as grab() lets it. */
const hangs = (x: number, y: number): boolean =>
  !blocked(x, y, FOOT_R, 3, S) && STAND.every(([h, r]) => !blocked(x + S.ux * h, y + S.uy * h, r, 1, S));

/** Is what we hold still there? It takes us along if it moves. */
function holds(): boolean {
  if (S.ledgeMover) {
    const n = touching(S.lx, S.ly, 12);
    for (let i = 0; i < n; i++) if (isPart(hits[i], S.ledgeSrc, S.ledgePart)) {
      S.lx += hits[i].vx; S.ly += hits[i].vy; S.x += hits[i].vx; S.y += hits[i].vy; S.fromX += hits[i].vx; S.fromY += hits[i].vy;
      S.cvx = hits[i].vx / DT; S.cvy = hits[i].vy / DT;
      press(hits[i].mover!, S.lx, S.ly, S.lnx, S.lny, RUNNER_M * G * DT); // hanging on a loose block pulls at it
      return true;
    }
    return false;
  }
  return !S.ledgeSeg || lineSolid(S.ledgeSeg);
}

function letGo(): void {
  const { cvx, cvy } = S;
  goAir(S, false);
  S.vx = cvx; S.vy = cvy;
  S.ledgeT = T.ledgeAgain; S.coyote = 0;
}

function hang(): void {
  const wasX = S.x, wasY = S.y;
  if (!holds() || R.damp) { letGo(); return; }
  const hx = -S.ey, hy = S.ex;
  let a = (K.right ? 1 : 0) - (K.left ? 1 : 0);
  if (hx * S.rx + hy * S.ry < -0.35) a = -a;
  S.want = a;
  const tx = S.lx - hx * S.side * HANG_OUT - S.ex * HANG_UP, ty = S.ly - hy * S.side * HANG_OUT - S.ey * HANG_UP, k = 1 - Math.exp(-45 * DT);
  // It has taken us into the ground or a wall (or one came to us): we stay on this side of it.
  if (!hangs(tx, ty)) { S.x = wasX; S.y = wasY; letGo(); return; }
  S.x += (tx - S.x) * k; S.y += (ty - S.y) * k;
  S.vx = S.cvx; S.vy = S.cvy;
  S.airT += DT; // how long we've hung, for the animation
  if (K.brake) { letGo(); return; }
  if (S.buffer > 0 && a === -S.side) { S.wall = -S.side; S.wallT = 1; const s = S.side; letGo(); S.wall = -s; S.wallT = 1; airJump(a, hx, hy); S.buffer = 0; return; }
  if (S.buffer > 0 || (a === S.side && S.airT > 0.12)) { S.buffer = 0; S.mode = 'climb'; S.climbT = 0; S.fromX = S.x; S.fromY = S.y; }
}

function climb(): void {
  const wasX = S.x, wasY = S.y;
  if (!holds()) { letGo(); return; }
  if (crosses(wasX, wasY, S.x, S.y)) { S.x = wasX; S.y = wasY; letGo(); return; } // carried into something
  const hx = -S.ey, hy = S.ex;
  S.climbT += DT;
  const k = Math.min(1, S.climbT / T.climbTime);
  // Up first, then over: a curve bent through the corner above where we hang.
  const ex = S.lx + hx * S.side * 11 + S.lnx * (FOOT_R + 0.05), ey = S.ly + hy * S.side * 11 + S.lny * (FOOT_R + 0.05);
  const rise = (ex - S.fromX) * S.ex + (ey - S.fromY) * S.ey, mx = S.fromX + S.ex * rise, my = S.fromY + S.ey * rise;
  const q = k * (2 - k), w0 = (1 - q) * (1 - q), w1 = 2 * q * (1 - q), w2 = q * q;
  const x = S.fromX * w0 + mx * w1 + ex * w2, y = S.fromY * w0 + my * w1 + ey * w2;
  if (crosses(S.x, S.y, x, y)) { letGo(); return; } // something in the way
  S.vx = (x - S.x) / DT; S.vy = (y - S.y) / DT;
  const cap = MAX_V / Math.max(MAX_V, Math.hypot(S.vx, S.vy)); S.vx *= cap; S.vy *= cap;
  S.x = x; S.y = y;
  if (k < 1) return;
  S.mode = 'ground';
  S.nx = S.sx = S.lnx; S.ny = S.sy = S.lny; S.cn = [0, 0, 0];
  S.crouch = true; S.key = 0;
  S.seg = S.ledgeSeg; S.onMover = S.ledgeMover;
  const holding = ((K.right ? 1 : 0) - (K.left ? 1 : 0)) !== 0;
  S.gs = S.side * (holding ? T.climbRun : 60);
  S.ledgeT = T.ledgeAgain; S.airT = 0;
  if (!stand(S.nx, S.ny)) { S.ux = S.ex; S.uy = S.ey; }
}

// ---- The step

/** Air moving where we are: how much faster it makes us a second. */
const wind = { x: 0, y: 0 };

/** What fields (bubbles, wind) do at the middle of the body, and which way is up. */
function feel(b: Ride, s: Run): void {
  const x = s.x + s.ux * MIDDLE, y = s.y + s.uy * MIDDLE;
  let g = 1;
  wind.x = wind.y = 0;
  for (let i = 0; i < fields.n; i++) {
    const f = fields.list[i], w = fieldWeight(f, x, y);
    if (!w) continue;
    g *= 1 - w * (1 - f.g);
    if (f.wind) { const dv = (f.wind - (s.vx * f.ux + s.vy * f.uy)) * (1 - Math.exp(-f.drag * DT)) * w / DT; wind.x += f.ux * dv; wind.y += f.uy * dv; }
  }
  b.gHere = b.gScale * g;
  if (Math.abs(b.gHere) > 0.15) { const k = -Math.sign(b.gHere) / (Math.hypot(b.gx, b.gy) || 1); s.ex = b.gx * k; s.ey = b.gy * k; }
  if (s.mode === 'ground') s.gs += (wind.x * -s.ny + wind.y * s.nx) * DT;
  else if (s.mode === 'air') { s.vx += wind.x * DT; s.vy += wind.y * DT; }
}

/** Everything we touch hears of it: traps crumble, pads and balls go off, spikes hurt. */
function touch(s: Run): void {
  const shape = bodyOf(s);
  let any = s.mode === 'ground';
  for (let c = 0; c <= shape.length; c++) {
    const h = c ? shape[c - 1][0] : 0, r = c ? shape[c - 1][1] : FOOT_R, n = touching(s.x + s.ux * h, s.y + s.uy * h, r + 0.5);
    for (let i = 0; i < n; i++) {
      const q = hits[i];
      any = true;
      if (q.type === 't' && q.seg) traps.touch(q.seg, traps.now);
      if (kills(q)) s.kill = true;
      if (knocks(q)) {
        // Off our feet, thrown at its speed.
        s.kill = true;
        const by = (q.vx * q.nx + q.vy * q.ny) / DT - (s.vx * q.nx + s.vy * q.ny);
        if (by > 0) { s.vx += q.nx * by; s.vy += q.ny * by; }
      }
      if (q.mover && q.mover.tag >= 0) movers.onTouch(q.mover.tag, q.nx, q.ny);
    }
  }
  if ((s.mode === 'hang' || s.mode === 'climb') && s.ledgeSeg?.type === 't') traps.touch(s.ledgeSeg, traps.now);
  if (any) for (const p of R.pts) p.touchT = R.t;
}

/** Move a runner on one step. `onHit`: spikes or a crush, as for any ride. */
export function stepRunner(b: Ride, keys: Readonly<Controls>, onHit: (b: Ride, why: HitWhy) => void): void {
  const s = (b.run ??= newRun(b));
  R = b; S = s; K = keys;
  for (const p of b.pts) { p.px = p.x; p.py = p.y; p.pang = p.ang; p.foot = null; }
  read(b, s);
  s.kill = s.crush = false;
  for (const k of ['buffer', 'coyote', 'noSnap', 'lock', 'calm', 'ledgeT', 'keepT', 'shoveT'] as const) s[k] = Math.max(0, s[k] - DT);
  const keep = AIR * (1 - b.damp);
  s.vx *= keep; s.vy *= keep; s.gs *= keep;
  feel(b, s);
  gather(s.x + s.ux * MIDDLE, s.y + s.uy * MIDDLE, 75 + Math.max(20, Math.hypot(s.vx, s.vy) * 0.09));
  if (s.mode === 'ground') {
    lineType = s.seg ? rideType(s.seg.type) : 'n';
    ground();
  } else if (s.mode === 'air') air();
  else if (s.mode === 'hang') hang();
  else climb();
  if (s.want && s.want * s.gs < -1) s.shoveT = 0;
  s.pushT = s.mode === 'ground' && s.want && ((Math.abs(s.gs) < 12 && s.wallT === T.wallCoyote) || s.shoveT > 0) ? s.pushT + DT : 0;
  if (s.mode === 'ground') {
    s.vx = -s.ny * s.gs + s.cvx; s.vy = s.nx * s.gs + s.cvy;
    if (s.airT) s.airT = 0;
  }
  const sp = Math.hypot(s.vx, s.vy);
  if (sp > MAX_V) { s.vx *= MAX_V / sp; s.vy *= MAX_V / sp; }
  touch(s);
  write(b, s);
  if (s.mode === 'ground') {
    b.groundT = b.t + DT; b.gnx = s.nx; b.gny = s.ny;
    if (s.seg && lineType === 'n') for (let i = 0; i < 2; i++) b.pts[i].foot = { x: s.x - s.nx * FOOT_R, y: s.y - s.ny * FOOT_R, nx: s.nx, ny: s.ny };
  }
  if (s.crush) onHit(b, 'crush');
  else if (s.kill) onHit(b, 'kill');
  b.t += DT;
}
