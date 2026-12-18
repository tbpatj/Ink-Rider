// The player's own ride: which vehicle, spawning, play/pause/restart, and
// running the physics in fixed steps.
import { START } from '../config';
import { sendPose } from '../net/sync';
import { createRide, step, type Controls, type Ride } from '../physics/body';
import { DT } from '../physics/constants';
import { crash, turnAround } from '../physics/crash';
import { VEHICLE_ORDER, type VehicleId } from '../physics/vehicles';
import { cam } from '../render/camera';
import { trackBounds, type Bounds } from '../track/track';
import { updateRideUi } from '../ui/rideUi';

export const game = {
  ride: null as Ride | null,
  vehicle: 'bike' as VehicleId,
  /** Held controls, from the keyboard or the touch buttons. */
  keys: { gas: false, brake: false, left: false, right: false } as Controls,
};

/** Fell off the world when this far outside the track. */
const FAR = 2500;

/** A fresh vehicle on the start. Crashes are counted per vehicle. */
export function spawn(v: VehicleId, paused: boolean): void {
  const old = game.ride;
  game.ride = createRide(v, START, !!paused, old?.v === v ? old.crashes : 0);
  cam.follow = true;
  updateRideUi();
  sendPose();
}

export function togglePlay(): void {
  const ride = game.ride;
  if (!ride) spawn(game.vehicle, false);
  else if (ride.crashed || ride.lost) spawn(game.vehicle, false);
  else { ride.paused = !ride.paused; if (!ride.paused) cam.follow = true; }
  updateRideUi();
  sendPose();
}

export function restart(): void {
  spawn(game.vehicle, false);
}

export function cycleVehicle(): void {
  const ride = game.ride;
  game.vehicle = VEHICLE_ORDER[(VEHICLE_ORDER.indexOf(game.vehicle) + 1) % VEHICLE_ORDER.length];
  spawn(game.vehicle, ride ? ride.paused && ride.t === 0 : true);
}

export function turn(): void {
  const ride = game.ride;
  if (!ride || ride.crashed) return;
  turnAround(ride);
  sendPose();
}

function onHeadHit(b: Ride): void {
  crash(b);
  updateRideUi();
  sendPose();
}

let acc = 0;
let lastFrame = 0;
let bounds: Bounds | null = null;

/** Run the physics up to `now` (a rAF timestamp), in fixed steps. */
export function advance(now: number): void {
  acc = Math.min(acc + (now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  const ride = game.ride;
  if (!ride || ride.paused || ride.lost) { acc = 0; return; }
  while (acc >= DT) { step(ride, game.keys, onHeadHit); acc -= DT; }
  // Fell off the world? (Any way: gravity lines can turn it.)
  const p = ride.pts[0], B = bounds;
  if (B && (p.y > B.y1 + FAR || p.y < B.y0 - FAR || p.x < B.x0 - FAR || p.x > B.x1 + FAR)) { ride.lost = true; updateRideUi(); sendPose(); }
}

export function initRideClock(): void {
  lastFrame = performance.now();
}

/** Keep the track's extent fresh, for "fell off". */
export function initBoundsLoop(): void {
  setInterval(() => { bounds = trackBounds(); }, 1000);
}
