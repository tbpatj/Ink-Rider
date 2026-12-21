// The clocks the objects run on. A leaf of the game code (it imports no other
// game module), so hazards, gadgets and the drawing can all read it.
//
// τ (seconds): every object's motion is a closed form of it
// (track/objects.ts). In a race τ is the race's time since "go", which every
// client shares, and our own ride steps it exactly with its own clock
// (ride.t), so what we hit is the same for everyone. Outside a race (free
// draw, the drawing phase) τ is the wall clock, so the objects keep moving
// while nobody rides.
//
// The step clock (shared ms): what a step of our ride counts as on the
// server's clock, for things kept by claims (trap lines, launch pads). It runs
// on by exactly DT a step and is only put back in line with the shared clock
// when it has drifted, so something moving by it never jumps between frames.
import { rules } from '../mode/rules';
import { sharedNow } from '../net/claims';
import type { Ride } from '../physics/body';
import { DT } from '../physics/constants';

/** τ from the scene's clock: the race's time since go, or the wall clock. */
export function sceneTau(): number {
  const t0 = rules.raceStart ?? rules.clock;
  if (t0 !== null) return (performance.now() - t0) / 1000;
  return (sharedNow() / 1000) % 100000; // the server's clock: every device numbers the balls and missiles the same
}

// Our ride's τ is ride.t + offset. Racing, the offset is 0 (ride.t is the
// race clock). Otherwise it is set when the ride starts stepping (spawned, or
// unpaused), so the objects carry on from where they were drawn.
let clockRide: Ride | null = null;
let offset = 0;
let lastStep = -1e9;

/** Before a step of ride b: keep its τ in line with the scene's. */
export function syncClock(b: Ride): void {
  const now = performance.now();
  if (rules.raceStart !== null) offset = 0;
  else if (b !== clockRide || now - lastStep > 250) offset = sceneTau() - b.t;
  clockRide = b;
  lastStep = now;
}

/** τ at the end of ride b's step now being worked out. */
export const stepTau = (b: Ride): number => b.t + offset + DT;

/** Are we drawing ride b between its own steps (it stepped just now)? */
const stepping = (b: Ride | null): b is Ride => !!b && b === clockRide && performance.now() - lastStep < 100;

/** τ to draw the objects at: between our last two steps while riding, else the scene's. */
export function drawTau(alpha: number, b: Ride | null): number {
  if (stepping(b)) return b.t + offset - DT + alpha * DT;
  return sceneTau();
}

/** Further than this (ms) from the shared clock, the step clock is put back in line. */
const DRIFT_MS = 20;

export const stepClock = {
  /** The shared time (ms) of the step being run. */
  now: 0,
};
/** The shared time of the last step run (NaN: none lately). */
let lastMs = NaN;

/** A frame's steps are about to run, the first `accS` seconds after the last one. */
export function beginSteps(accS: number): void {
  const ideal = sharedNow() - accS * 1000;
  if (!(Math.abs(lastMs - ideal) <= DRIFT_MS)) lastMs = ideal;
}

/** The next step: its shared time. */
export function tickStep(): number {
  lastMs += DT * 1000;
  return (stepClock.now = lastMs);
}

/** Not stepping (paused, parked): the next frame starts in line. */
export function stopSteps(): void { lastMs = NaN; }

/** The shared time (ms) to draw claim-kept motion at: between our last two steps while riding, else now. */
export function drawShared(alpha: number, b: Ride | null): number {
  if (stepping(b) && !Number.isNaN(lastMs)) return lastMs + (alpha - 1) * DT * 1000;
  return sharedNow();
}
