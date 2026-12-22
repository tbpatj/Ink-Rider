// The player's own ride: which vehicle, spawning, play/pause/restart,
// checkpoints and the finish, the onion-skin trail, and the gameplay tick
// (physics in fixed steps). The frame loop is in src/loop.ts.
import { rules } from '../mode/rules';
import { gameMsg } from '../net/socket';
import { sendPose } from '../net/sync';
import { clearLocalClaims, tickClaims } from '../net/claims';
import { centre, createRide, jump, onGround, settle, step, traps, type Controls, type Foot, type HitWhy, type Ride } from '../physics/body';
import { DT } from '../physics/constants';
import { MIDDLE, newRun, pressJump, stepRunner } from '../character/controller';
import { characterPose, crash, turnAround } from '../physics/crash';
import { hasControls, isGroundKind, VEHICLE_ORDER, VEHICLES, type VehicleId } from '../physics/vehicles';
import { Animator } from '../character/anim/animator';
import { bodyAt, lookOf, STILL, type Look } from '../character/anim/look';
import { cam } from '../render/camera';
import type { DrawPose } from '../render/vehicles';
import { ONION_COUNTS, saveSettings, settings } from '../settings';
import { flags, poleDist2, type Checkpoint } from '../track/flags';
import { trackBounds, type Bounds } from '../track/track';
import { applyFx, clearFx, controlsFor, hasFx, mayJump } from './effects';
import { prepareStep } from './hazards';
import { makeRoom, resetBlocks, stepWithRide, tickBlocks } from './blocks';
import { clearWeapons, tickWeapons, touchBombs, useItem } from './items';
import { setHeld } from './pickups';
import { checkTouches } from './touches';
import { cannonStep, clearGadgets, gadgetHooks, inCannon } from './gadgets';
import { beginSteps, stepClock, stepTau, stopSteps, syncClock, tickStep } from './clock';
import { objs } from '../track/objects';
import { updateRideUi } from '../ui/rideUi';
import { room } from '../state';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';

export const game = {
  ride: null as Ride | null,
  vehicle: 'bike' as VehicleId,
  /** Held controls, from the keyboard or the touch buttons. */
  keys: { gas: false, brake: false, left: false, right: false, jump: false } as Controls,
  /** Checkpoints passed this run (drawn filled). */
  reached: new Set<string>(),
  /**
   * The last checkpoint passed, and how we were when we passed it. Kept when
   * restarting from the start, so an accidental restart can go back to it.
   */
  saved: null as SavedCheckpoint | null,
  /** Crossed the finish: the ride stops until it restarts. */
  finished: false,
  /**
   * With rules.onFinishLine: the next time we ride onto the finish line it
   * counts. Off after a crossing and after a spawn on it, on again once we're
   * clear of it, or (after a 'not-yet') once we pass a checkpoint.
   */
  finishArmed: false,
  /** The last crossing was too soon ('not-yet'): the next checkpoint re-arms the line. */
  finishEarly: false,
  /** Onion skins: the ride as it was, oldest first. Only ever our own. */
  trail: [] as DrawPose[],
  /** performance.now() of a jump press not yet used (0: none). */
  jumpAt: 0,
  /**
   * Racing with crashBack: recent spots where every ground point stood on
   * plain track, oldest first, to be put back on after a crash.
   */
  safe: [] as SafeSpot[],
};

/** A spot to be put back on: the track under the wheels, and how we were there. */
export interface SafeSpot {
  x: number;
  y: number;
  gx: number;
  gy: number;
  dir: number;
  /** Ride time then. */
  t: number;
}

/** On plain track this long before it counts (not a bounce's touch)... */
const SAFE_SETTLE = 0.15;
/** ...kept this often... */
const SAFE_EVERY = 0.1;
/** ...for this long. */
const SAFE_KEEP = 4;
/** After a crash, go back to a spot from at least this long before it (not where it went wrong). */
const SAFE_BEFORE = 0.6;
/** Ground steeper than this from level (level: square to gravity) is a slope or a wall, no place to be put back. */
const SAFE_SLOPE = 25 * Math.PI / 180;
const SAFE_COS2 = Math.cos(SAFE_SLOPE) ** 2;

/**
 * Is this foot on ground level enough? The line's normal against "up" (minus
 * gravity): the angle between them is at most SAFE_SLOPE when
 * n·up ≥ cos·|n||up|, squared on both sides so there's no square root.
 */
function levelFoot(f: Foot, gx: number, gy: number): boolean {
  const dot = -(f.nx * gx + f.ny * gy);
  return dot > 0 && dot * dot >= SAFE_COS2 * (f.nx * f.nx + f.ny * f.ny) * (gx * gx + gy * gy);
}

/** A jump pressed this long before landing still happens... */
const JUMP_BUFFER_MS = 120;
/** ...and one pressed this long after leaving the ground (a ramp's lip) still counts. */
const COYOTE = 0.08;
/** A hop's speed off the ground, px/s: about 45 px up. */
const HOP = 300;
/** Space after a crash respawns, but not this soon (a jump mashed as you crash). */
export const RESPAWN_GUARD = 0.5;

export interface SavedCheckpoint {
  id: string;
  /** Gravity, ride time and facing when it was passed. */
  gx: number;
  gy: number;
  t: number;
  dir: number;
}

/** The saved checkpoint and its flag, if the flag is still on the track. */
export function savedCheckpoint(): { flag: Checkpoint; save: SavedCheckpoint } | null {
  const save = game.saved, flag = save && flags.cps.find((c) => c.id === save.id);
  return save && flag ? { flag, save } : null;
}

/** Fell off the world when this far outside the track. */
const FAR = 2500;
/** Riding within this of a flag's pole passes it. */
const FLAG_REACH = 26;
/** Further than this from the finish re-arms it (more than the reach, so a bounce on its edge isn't a crossing). */
const FINISH_REARM = FLAG_REACH * 1.5;

/** The checkpoints passed: the mode's record if it keeps one (a race's lap), else this run's. */
export const passedCheckpoints = (): ReadonlySet<string> => (rules.passed ? rules.passed() : game.reached);
/** Physics steps per drawn frame (at 60 frames a second). */
const STEPS_PER_FRAME = Math.round(1 / 60 / DT);

/** The ride is over: crashed, fell off or finished. Play starts it again. */
export const isOver = (): boolean => !!game.ride && (game.ride.crashed || game.ride.lost || game.finished);

/**
 * A fresh vehicle. From the start, or with `atCheckpoint` from the saved
 * checkpoint with the gravity, time and facing it had then. Crashes are
 * counted per vehicle.
 */
export function spawn(v: VehicleId, paused: boolean, atCheckpoint = false, at: SafeSpot | null = null): void {
  const old = game.ride;
  const cp = atCheckpoint && !at ? savedCheckpoint() : null;
  const crashes = old?.v === v ? old.crashes : 0;
  if (at) {
    game.ride = createRide(v, at, !!paused, crashes);
    if (at.dir === -1) { turnAround(game.ride); settle(game.ride); }
    // Keep only the spots up to this one: going back again goes further back, not ahead.
    game.safe = game.safe.filter((s) => s.t <= at.t);
  } else if (cp) {
    const { flag, save } = cp;
    game.ride = createRide(v, { x: flag.x, y: flag.y, gx: save.gx, gy: save.gy }, !!paused, crashes);
    game.ride.t = save.t;
    if (save.dir === -1) { turnAround(game.ride); settle(game.ride); }
    game.reached.add(flag.id);
  } else {
    resetBlocks();
    game.ride = createRide(v, flags.start, !!paused, crashes);
    game.reached.clear();
    game.safe = [];
  }
  makeRoom(game.ride.pts);
  plainSince = -1;
  // A parked spawn is a new start (a round, a phase, a screen): nothing in
  // flight. Hands empty too in free draw; a versus item carries over from
  // round to round (modes empty hands when a game ends). Pickups and traps
  // are shared, so a spawn of ours doesn't bring them back: they come back
  // by the clock, or with a new screen, round or race (net/claims.ts). Only
  // what a versus test ride took, on our screen alone, is back at once.
  clearFx();
  clearGadgets();
  game.jumpAt = 0;
  if (paused) { clearWeapons(); clearLocalClaims(); if (rules.ride === 'free') setHeld(null); }
  // Racing: the clock is the race's, from the moment it went, respawns or not.
  if (rules.raceStart !== null) game.ride.t = Math.max(0, (performance.now() - rules.raceStart) / 1000);
  game.finished = false;
  // Spawned on the line (a start just past it): that's no crossing. Anywhere
  // else, riding onto it is, even from a checkpoint close by.
  game.finishArmed = !flags.finish || !inReach(game.ride, flags.finish, FLAG_REACH);
  game.finishEarly = false;
  game.trail = [];
  skinSteps = 0;
  cam.follow = true;
  updateRideUi();
  sendPose();
}

/** Can we be put back on the track now? Not once out or finished in a race. */
const mayRespawn = (): boolean => {
  if (rules.ride === 'off') return false;
  if (rules.ride === 'race') return !!game.ride && !game.ride.lost && !game.finished && rules.raceStart !== null && performance.now() >= rules.raceStart;
  return true;
};

export function togglePlay(): void {
  const ride = game.ride;
  if (rules.ride === 'off') return;
  if (rules.ride === 'race') {
    // No pausing in a race: Space only gets you going again after a crash.
    // With crashBack you're put back by yourself once the wait is over.
    if (ride?.crashed && mayRespawn() && rules.crashBack === null) spawn(game.vehicle, false, true);
    return;
  }
  if (!ride) spawn(game.vehicle, false);
  else if (isOver()) spawn(game.vehicle, false, !game.finished);
  else { ride.paused = !ride.paused; if (!ride.paused) cam.follow = true; }
  updateRideUi();
  sendPose();
}

/** From the start. The saved checkpoint stays, to go back to. */
export function restart(): void {
  if (rules.crashBack !== null) { bail(); return; }
  if (mayRespawn()) spawn(game.vehicle, false);
}

/**
 * Back to the saved checkpoint, or the start if there is none. Not with
 * crashBack (versus): a crash puts you back by itself, so there's nothing to
 * go back to, and Enter (also the key that skips a wait) must never crash you.
 */
export function toCheckpoint(): void {
  if (rules.crashBack !== null) return;
  if (mayRespawn()) spawn(game.vehicle, false, true);
}

/** With crashBack, asking to go back (stuck) is a crash: the same wait, then the last safe spot. */
function bail(): void {
  const b = game.ride;
  if (!b || b.crashed || !mayRespawn() || b.paused) return;
  onHit(b, 'crush');
}

/** Where a crash puts us back: the newest safe spot from a little before it, else the oldest we have. */
function safeSpot(b: Ride): SafeSpot | null {
  const s = game.safe;
  for (let i = s.length - 1; i >= 0; i--) if (s[i].t <= b.crashT - SAFE_BEFORE) return s[i];
  return s[0] ?? null;
}

/** Ride time since every ground point has been on plain track (-1: not now). */
let plainSince = -1;

/** After a step: keep where we are if every wheel (runner, pad) stands on plain, near-level track. */
function recordSafe(b: Ride): void {
  if (rules.crashBack === null || b.crashed) return;
  const g = b.pts.filter((p) => isGroundKind(p.kind));
  if (!g.length || !g.every((p) => p.foot && levelFoot(p.foot, b.gx, b.gy))) { plainSince = -1; return; }
  if (plainSince < 0) plainSince = b.t;
  if (b.t - plainSince < SAFE_SETTLE) return;
  const last = game.safe[game.safe.length - 1];
  if (last && b.t - last.t < SAFE_EVERY) return;
  let x = 0, y = 0;
  for (const p of g) { x += p.foot!.x; y += p.foot!.y; }
  game.safe.push({ x: x / g.length, y: y / g.length, gx: b.gx, gy: b.gy, dir: b.dir, t: b.t });
  while (game.safe.length && game.safe[0].t < b.t - SAFE_KEEP) game.safe.shift();
}

/** Each frame: a crash with crashBack puts us back once the wait is over. */
function tickCrashBack(b: Ride): void {
  if (rules.crashBack === null || !b.crashed || b.lost || game.finished || !mayRespawn()) return;
  if (b.t - b.crashT < rules.crashBack) return;
  spawn(game.vehicle, false, false, safeSpot(b));
}

/** Ride a different vehicle (not mid-race). It waits at the start, parked unless it was riding. */
export function setVehicle(v: VehicleId): void {
  if (rules.ride === 'race') return;
  const ride = game.ride;
  game.vehicle = v;
  spawn(v, rules.ride === 'off' || (ride ? ride.paused && ride.t === 0 : true));
}

export function cycleVehicle(step = 1): void {
  const n = VEHICLE_ORDER.length;
  setVehicle(VEHICLE_ORDER[(VEHICLE_ORDER.indexOf(game.vehicle) + step + n) % n]);
}

/**
 * A ride control was pressed: if pinching or panning had let the camera go
 * while riding, pick the rider up again.
 */
export function resumeFollow(): void {
  if (game.ride && !game.ride.paused) cam.follow = true;
}

export function turn(): void {
  const ride = game.ride;
  if (!ride || ride.crashed || !hasControls(ride.def) || ride.def.character) return; // on foot, the way you run is the way you face
  turnAround(ride);
  settle(ride); // turning moves points at once: don't draw them sliding across
  sendPose();
}

export function toggleOnion(): void {
  settings.onion = !settings.onion;
  saveSettings();
  updateRideUi();
}

/**
 * A ride is going in a room (not paused), crashed or not: on a touch screen
 * the toolbar is hidden then, and touches never draw or place (input/canvasInput.ts).
 */
export const rideRunning = (): boolean => !!room.code && !!game.ride && !game.ride.paused;

/** The ride is running: not parked, out or done. */
export const riding = (): boolean => !!game.ride && !game.ride.paused && !isOver() && rules.ride !== 'off';

/** Is our vehicle no vehicle at all, but a character on foot? */
export const onFoot = (): boolean => !!VEHICLES[game.vehicle].character;

/** Jump (Space, the touch button): kept a moment, so a press just before landing still hops. */
export function queueJump(): void {
  if (riding() && !game.ride!.crashed) game.jumpAt = performance.now();
}

/** Use what's in our hands, aimed at `aim` (a world point) or the way we face. */
export const useHeldItem = (aim?: Vec): boolean => useItem(game.ride, game.finished, aim);

/**
 * Space: a jump while riding; otherwise play, resume or respawn as before,
 * but not in the moment right after a crash (a jump mashed as you came off).
 */
export function spacePressed(): void {
  const b = game.ride;
  if (riding()) queueJump();
  else if (!(b?.crashed && b.t - b.crashT < RESPAWN_GUARD)) togglePlay();
}

/** Our head hit a line, we touched something deadly, or got crushed. A taco saves us from all but a crush. */
function onHit(b: Ride, why: HitWhy): void {
  if (why !== 'crush' && hasFx(b, 'invincible')) return;
  crash(b);
  b.crashT = b.t;
  updateRideUi();
  sendPose();
}

/** A jump waiting to happen, this step, if we're (nearly) on the ground. */
function tryJump(b: Ride): void {
  if (!game.jumpAt) return;
  if (performance.now() - game.jumpAt > JUMP_BUFFER_MS || b.crashed) { game.jumpAt = 0; return; }
  if (!mayJump(b)) return;
  if (b.def.character) {
    // The runner keeps its own grace times, and jumps off walls and ledges too.
    pressJump(b, (performance.now() - game.jumpAt) / 1000);
    game.jumpAt = 0;
    return;
  }
  if (!onGround(b, COYOTE)) return;
  jump(b, HOP, true);
  game.jumpAt = 0;
}

let skinSteps = 0;

/** Keep an onion skin every few frames, as many as the biggest setting. */
function recordSkin(b: Ride): void {
  if (++skinSteps < settings.onionGap * STEPS_PER_FRAME) return;
  skinSteps = 0;
  const look = ours?.b === b && !b.crashed ? { body: ours.anim.pose.slice(), face: ours.anim.face } : null;
  game.trail.push({ ...look, v: b.v, dir: b.dir, crashed: b.crashed, pts: b.pts.map((p) => ({ x: p.x, y: p.y, kind: p.kind, ang: p.ang, r: p.r })) });
  if (game.trail.length > ONION_COUNTS[ONION_COUNTS.length - 1]) game.trail.shift();
}

/** Is the ride (its first points: wheels and rider) within `reach` of a flag's pole? */
const inReach = (b: Ride, f: Vec, reach: number): boolean => b.pts.slice(0, 3).some((p) => poleDist2(p, f) < reach * reach);

/** Passing checkpoints and the finish (not after a crash). */
function checkFlags(b: Ride): void {
  if (b.crashed) return;
  const near = (f: Vec, reach = FLAG_REACH): boolean => inReach(b, f, reach);
  for (const c of flags.cps) {
    if (passedCheckpoints().has(c.id) || !near(c)) continue;
    game.reached.add(c.id);
    game.saved = { id: c.id, gx: b.gx, gy: b.gy, t: b.t, dir: b.dir };
    // Turned away from the line for want of checkpoints: a new one may be what
    // it was waiting for, so it counts again at once, however close this one
    // is. Not after a lap: a checkpoint on the line would count the next one.
    if (game.finishEarly) game.finishArmed = true;
    if (rules.onCheckpoint) rules.onCheckpoint(c.id);
    else toast(`Checkpoint ${game.reached.size} of ${flags.cps.length} saved`);
    updateRideUi();
  }
  if (flags.finish && finishCrossed(flags.finish, near)) {
    game.finished = true;
    if (rules.onFinish) rules.onFinish(b);
    else {
      toast(`Finished in ${b.t.toFixed(1)} s`);
      gameMsg({ k: 'finish', t: r1(b.t), v: b.v });
    }
    updateRideUi();
    sendPose();
  }
}

/**
 * Does riding onto the finish now end the ride? Without a mode's say, any
 * step in reach does. With one, only riding onto it while armed asks it.
 */
function finishCrossed(f: Vec, near: (f: Vec, reach?: number) => boolean): boolean {
  const hook = rules.onFinishLine;
  if (!hook) return near(f);
  if (!game.finishArmed) {
    if (!near(f, FINISH_REARM)) game.finishArmed = true;
    return false;
  }
  if (!near(f)) return false;
  game.finishArmed = false;
  const said = hook();
  game.finishEarly = said === 'not-yet';
  return said === 'stop';
}

let acc = 0;
let bounds: Bounds | null = null;

/** One step of our ride: a character by its own controller while it's on its feet, everything else by the wheels and sticks. */
function stepRide(b: Ride): void {
  const keys = controlsFor(b, game.keys);
  if (!b.def.character || b.crashed) { step(b, keys, onHit); return; }
  // Which way is right on the screen: the camera turns with gravity if asked to.
  const run = (b.run ??= newRun(b)), gl = Math.hypot(b.gx, b.gy) || 1;
  if (settings.turnCam) { run.rx = b.gy / gl; run.ry = -b.gx / gl; } else { run.rx = 1; run.ry = 0; }
  stepRunner(b, keys, onHit);
}

/** Is the ride moving (stepping the physics) right now? */
const running = (b: Ride): boolean => !b.paused && !b.lost && !game.finished;

/**
 * The gameplay tick: run the physics for `dt` seconds of real time in fixed
 * steps, with the per-step game rules (onion skins, flags) and the per-frame
 * ones (fell off the world). Leftover time carries to the next frame.
 * Returns how far the leftover is into the next step (0..1), for drawing
 * between the last two steps.
 */
export function simulate(dt: number): number {
  const ride = game.ride;
  tickClaims(); // a new round or screen: what was taken is back
  tickWeapons(ride, game.finished); // shots and bombs fly whether or not we ride
  tickBlocks(dt, !!ride && running(ride), (bounds?.y1 ?? Infinity) + FAR);
  if (!ride || !running(ride)) { acc = 0; stopSteps(); if (ride) settle(ride); return 1; }
  acc += dt;
  // Each step's own time on the shared clock, for the trap lines and launch
  // pads: the steps this frame catch up from `acc` ago, so a trap doesn't give
  // way early, and the clock runs on smoothly from frame to frame (game/clock.ts).
  beginSteps(acc);
  while (acc >= DT && running(ride)) {
    traps.now = tickStep();
    syncClock(ride);
    stepWithRide(stepTau(ride), stepClock.now); // the loose blocks, before we meet them
    prepareStep(ride); // the objects' moving parts, where they are this step
    if (inCannon(ride)) {
      // Held in a cannon: no physics; a jump (or a tap) fires it.
      const fire = !!game.jumpAt && performance.now() - game.jumpAt <= JUMP_BUFFER_MS;
      game.jumpAt = 0;
      cannonStep(ride, fire);
      recordSkin(ride);
      acc -= DT;
      continue;
    }
    applyFx(ride); // zero-G, frozen
    tryJump(ride);
    stepRide(ride);
    recordSafe(ride);
    checkTouches(ride); // pickups, mines, teleporters, cannons; a bumper's kick
    if (inCannon(ride)) game.jumpAt = 0; // just got in: a jump pressed before doesn't fire it
    touchBombs(ride, game.finished);
    recordSkin(ride);
    checkFlags(ride);
    acc -= DT;
  }
  if (!running(ride)) { acc = 0; settle(ride); return 1; } // finished mid-frame: show where it stopped
  tickCrashBack(ride);
  if (game.ride !== ride) return 1; // put back: the new ride starts next frame
  // Fell off the world? (Any way: gravity lines can turn it.) Not while a
  // crash waits to put us back: the wait ends it wherever the ragdoll went.
  if (ride.crashed && rules.crashBack !== null) return acc / DT;
  const p = ride.pts[0], B = bounds;
  const below = rules.killY !== null && p.y > rules.killY;
  if (below || (B && (p.y > B.y1 + FAR || p.y < B.y0 - FAR || p.x < B.x0 - FAR || p.x > B.x1 + FAR))) {
    ride.lost = true;
    rules.onLost?.();
    updateRideUi();
    sendPose();
  }
  return acc / DT;
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Our ride as drawn: `alpha` of the way from the previous physics step to the latest. */
export function ridePose(alpha: number): DrawPose | null {
  const b = game.ride;
  if (!b) return null;
  const pts = b.pts.map((p) => ({ x: lerp(p.px, p.x, alpha), y: lerp(p.py, p.y, alpha), kind: p.kind, ang: lerp(p.pang, p.ang, alpha), r: p.r }));
  return { v: b.v, dir: b.dir, crashed: b.crashed, pts, ...animate(b, pts, alpha) };
}

/** Our runner's animation: one for each ride, on its own clock (it stops and slows with the ride). */
let ours: { b: Ride; anim: Animator; look: Look; t: number } | null = null;
const place = { x: 0, y: 0, ux: 0, uy: -1 };

function animate(b: Ride, pts: DrawPose['pts'], alpha: number): Pick<DrawPose, 'body' | 'face'> {
  if (!b.def.character || b.crashed) return {};
  if (ours?.b !== b) ours = { b, anim: new Animator(), look: { ...STILL }, t: b.t };
  const t = b.t + (alpha - 1) * DT, dt = Math.max(0, t - ours.t);
  ours.t = Math.max(ours.t, t);
  if (dt > 0 || ours.anim.pose[1] === 0) ours.anim.step(lookOf(b, ours.look), b.dir, bodyAt(pts, place), dt);
  return { body: ours.anim.pose, face: ours.anim.face };
}

/** Our runner's look, for the others to animate it by (net/sync.ts). */
export const ourLook = (b: Ride): Look | null => (b.def.character && !b.crashed && b.run ? lookOf(b, { ...(ours?.b === b ? ours.look : STILL) }) : null);


/**
 * Where the camera aims, from the drawn pose: the middle of the wheels, or
 * after a crash the rider's head and hips (by mass, as the physics weighs them).
 */
export function cameraTarget(pose: DrawPose): Vec | null {
  const b = game.ride;
  if (!b) return null;
  if (b.def.character && !b.crashed) {
    // The middle of the body: the feet swing about it when a jump rights it.
    const [l, r, h] = pose.pts, mx = (l.x + r.x) / 2, my = (l.y + r.y) / 2, d = Math.hypot(h.x - mx, h.y - my) || 1;
    return { x: mx + (h.x - mx) / d * MIDDLE, y: my + (h.y - my) / d * MIDDLE };
  }
  const idx = b.crashed && pose.pts.length > 4 ? [2, 4] : [0, 1];
  return centre(idx.map((i) => ({ x: pose.pts[i].x, y: pose.pts[i].y, im: b.pts[i].im })));
}

/** The track's extent with every object's two points in it: a teleporter or a cannon may take you far from the lines. */
function playBounds(): Bounds {
  const B = trackBounds();
  for (const o of objs.values()) {
    B.x0 = Math.min(B.x0, o.x1, o.x2); B.x1 = Math.max(B.x1, o.x1, o.x2);
    B.y0 = Math.min(B.y0, o.y1, o.y2); B.y1 = Math.max(B.y1, o.y1, o.y2);
  }
  return B;
}

/** Keep the track's extent fresh, for "fell off"; and what the game does when a gadget moves the ride. */
export function initBoundsLoop(): void {
  setInterval(() => { bounds = playBounds(); }, 1000);
  // The pose our runner was last drawn in, for the ragdoll to start from.
  characterPose.of = (b) => (ours?.b === b ? { p: ours.anim.pose, face: ours.anim.face } : null);
  gadgetHooks.moved = (b) => {
    if (b !== game.ride) return;
    // Somewhere new: no trail across the jump, the camera there at once, and everyone told before anything we take there.
    game.trail = [];
    skinSteps = 0;
    plainSince = -1;
    const c = centre(b.pts);
    cam.x = c.x; cam.y = c.y;
    sendPose();
  };
}

/** In a cannon now (a tap fires it). */
export const inCannonNow = (): boolean => riding() && inCannon(game.ride);
