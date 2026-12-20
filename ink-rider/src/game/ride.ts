// The player's own ride: which vehicle, spawning, play/pause/restart,
// checkpoints and the finish, the onion-skin trail, and the gameplay tick
// (physics in fixed steps). The frame loop is in src/loop.ts.
import { rules } from '../mode/rules';
import { gameMsg } from '../net/socket';
import { sendPose } from '../net/sync';
import { centre, createRide, jump, onGround, settle, step, type Controls, type HitWhy, type Ride } from '../physics/body';
import { DT } from '../physics/constants';
import { crash, turnAround } from '../physics/crash';
import { hasControls, VEHICLE_ORDER, type VehicleId } from '../physics/vehicles';
import { cam } from '../render/camera';
import type { DrawPose } from '../render/vehicles';
import { ONION_COUNTS, saveSettings, settings } from '../settings';
import { flags, poleDist2, type Checkpoint } from '../track/flags';
import { trackBounds, type Bounds } from '../track/track';
import { applyFx, clearFx, controlsFor, hasFx, mayJump } from './effects';
import { prepareStep } from './hazards';
import { clearWeapons, tickWeapons, touchBombs, useItem } from './items';
import { checkTouches, resetPickups, setHeld } from './pickups';
import { updateRideUi } from '../ui/rideUi';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';

export const game = {
  ride: null as Ride | null,
  vehicle: 'bike' as VehicleId,
  /** Held controls, from the keyboard or the touch buttons. */
  keys: { gas: false, brake: false, left: false, right: false } as Controls,
  /** Checkpoints passed this run (drawn filled). */
  reached: new Set<string>(),
  /**
   * The last checkpoint passed, and how we were when we passed it. Kept when
   * restarting from the start, so an accidental restart can go back to it.
   */
  saved: null as SavedCheckpoint | null,
  /** Crossed the finish: the ride stops until it restarts. */
  finished: false,
  /** Onion skins: the ride as it was, oldest first. Only ever our own. */
  trail: [] as DrawPose[],
  /** performance.now() of a jump press not yet used (0: none). */
  jumpAt: 0,
};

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
/** Physics steps per drawn frame (at 60 frames a second). */
const STEPS_PER_FRAME = Math.round(1 / 60 / DT);

/** The ride is over: crashed, fell off or finished. Play starts it again. */
export const isOver = (): boolean => !!game.ride && (game.ride.crashed || game.ride.lost || game.finished);

/**
 * A fresh vehicle. From the start, or with `atCheckpoint` from the saved
 * checkpoint with the gravity, time and facing it had then. Crashes are
 * counted per vehicle.
 */
export function spawn(v: VehicleId, paused: boolean, atCheckpoint = false): void {
  const old = game.ride;
  const cp = atCheckpoint ? savedCheckpoint() : null;
  const crashes = old?.v === v ? old.crashes : 0;
  if (cp) {
    const { flag, save } = cp;
    game.ride = createRide(v, { x: flag.x, y: flag.y, gx: save.gx, gy: save.gy }, !!paused, crashes);
    game.ride.t = save.t;
    if (save.dir === -1) { turnAround(game.ride); settle(game.ride); }
    game.reached.add(flag.id);
  } else {
    game.ride = createRide(v, flags.start, !!paused, crashes);
    game.reached.clear();
  }
  // A parked spawn is a new start (a round, a phase, a screen): every pickup
  // back, nothing in flight. Hands empty too in free draw; a versus item
  // carries over from round to round (modes empty hands when a game ends).
  clearFx();
  game.jumpAt = 0;
  if (paused) { resetPickups(); clearWeapons(); if (rules.ride === 'free') setHeld(null); }
  // Racing: the clock is the race's, from the moment it went, respawns or not.
  if (rules.raceStart !== null) game.ride.t = Math.max(0, (performance.now() - rules.raceStart) / 1000);
  game.finished = false;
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
    if (ride?.crashed && mayRespawn()) spawn(game.vehicle, false, true);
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
  if (mayRespawn()) spawn(game.vehicle, false);
}

/** Back to the saved checkpoint, or the start if there is none. */
export function toCheckpoint(): void {
  if (mayRespawn()) spawn(game.vehicle, false, true);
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
  if (!ride || ride.crashed || !hasControls(ride.def)) return;
  turnAround(ride);
  settle(ride); // turning moves points at once: don't draw them sliding across
  sendPose();
}

export function toggleOnion(): void {
  settings.onion = !settings.onion;
  saveSettings();
  updateRideUi();
}

/** The ride is running: not parked, out or done. */
export const riding = (): boolean => !!game.ride && !game.ride.paused && !isOver() && rules.ride !== 'off';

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
  if (!mayJump(b) || !onGround(b, COYOTE)) return;
  jump(b, HOP, true);
  game.jumpAt = 0;
}

let skinSteps = 0;

/** Keep an onion skin every few frames, as many as the biggest setting. */
function recordSkin(b: Ride): void {
  if (++skinSteps < settings.onionGap * STEPS_PER_FRAME) return;
  skinSteps = 0;
  game.trail.push({ v: b.v, dir: b.dir, crashed: b.crashed, pts: b.pts.map((p) => ({ x: p.x, y: p.y, kind: p.kind, ang: p.ang, r: p.r })) });
  if (game.trail.length > ONION_COUNTS[ONION_COUNTS.length - 1]) game.trail.shift();
}

/** Passing checkpoints and the finish (not after a crash). */
function checkFlags(b: Ride): void {
  if (b.crashed) return;
  const near = (f: { x: number; y: number }): boolean => b.pts.slice(0, 3).some((p) => poleDist2(p, f) < FLAG_REACH * FLAG_REACH);
  for (const c of flags.cps) {
    if (game.reached.has(c.id) || !near(c)) continue;
    game.reached.add(c.id);
    game.saved = { id: c.id, gx: b.gx, gy: b.gy, t: b.t, dir: b.dir };
    if (rules.onCheckpoint) rules.onCheckpoint(c.id);
    else toast(`Checkpoint ${game.reached.size} of ${flags.cps.length} saved`);
    updateRideUi();
  }
  if (flags.finish && near(flags.finish) && (!rules.canFinish || rules.canFinish())) {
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

let acc = 0;
let bounds: Bounds | null = null;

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
  tickWeapons(ride, game.finished); // shots and bombs fly whether or not we ride
  if (!ride || !running(ride)) { acc = 0; if (ride) settle(ride); return 1; }
  acc += dt;
  while (acc >= DT && running(ride)) {
    prepareStep(ride); // the objects' moving parts, where they are this step
    applyFx(ride); // zero-G, frozen
    tryJump(ride);
    step(ride, controlsFor(ride, game.keys), onHit);
    checkTouches(ride); // pickups, mines
    touchBombs(ride, game.finished);
    recordSkin(ride);
    checkFlags(ride);
    acc -= DT;
  }
  if (!running(ride)) { acc = 0; settle(ride); return 1; } // finished mid-frame: show where it stopped
  // Fell off the world? (Any way: gravity lines can turn it.)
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
  return {
    v: b.v, dir: b.dir, crashed: b.crashed,
    pts: b.pts.map((p) => ({ x: lerp(p.px, p.x, alpha), y: lerp(p.py, p.y, alpha), kind: p.kind, ang: lerp(p.pang, p.ang, alpha), r: p.r })),
  };
}

/**
 * Where the camera aims, from the drawn pose: the middle of the wheels, or
 * after a crash the rider's head and hips (by mass, as the physics weighs them).
 */
export function cameraTarget(pose: DrawPose): Vec | null {
  const b = game.ride;
  if (!b) return null;
  const idx = b.crashed && pose.pts.length > 4 ? [2, 4] : [0, 1];
  return centre(idx.map((i) => ({ x: pose.pts[i].x, y: pose.pts[i].y, im: b.pts[i].im })));
}

/** Keep the track's extent fresh, for "fell off". */
export function initBoundsLoop(): void {
  setInterval(() => { bounds = trackBounds(); }, 1000);
}
