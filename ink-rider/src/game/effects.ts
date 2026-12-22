// Effects on our own ride: a taco's invincibility, zero-G, reversed controls,
// being frozen. They run on the ride's clock (so they pause with it) and end
// when it respawns. Each step, applyFx turns them into the physics' knobs
// (ride.gScale, ride.damp) and the controls the ride gets. Others see them as
// an outline: the pose carries them as a bitmask (fxPoseBits).
//
// Also here: hurt, what happens when something blows up on or near us.
import { addVelocity, centre, NO_KEYS, type BodyPoint, type Controls, type Ride } from '../physics/body';
import { crash } from '../physics/crash';
import type { PickupId } from '../track/pickups';
import { sendPose } from '../net/sync';
import { updateRideUi } from '../ui/rideUi';

export type FxId = 'invincible' | 'zerog' | 'reverse' | 'frozen';

export interface FxInfo {
  name: string;
  /** Seconds it lasts. */
  dur: number;
  color: string;
  /** Its picture (render/pickupArt.ts): the pickup that gives it. */
  art: PickupId;
  /** Its bit in the pose's `f`. */
  bit: number;
}

export const FX: Record<FxId, FxInfo> = {
  invincible: { name: 'Invincible', dur: 10, color: '#f59e0b', art: 'taco', bit: 1 },
  zerog: { name: 'Zero-G', dur: 4, color: '#8b5cf6', art: 'zerog', bit: 2 },
  reverse: { name: 'Reversed', dur: 5, color: '#db2777', art: 'reverse', bit: 4 },
  frozen: { name: 'Frozen', dur: 2.2, color: '#0ea5e9', art: 'freeze', bit: 8 },
};

export const FX_IDS = Object.keys(FX) as FxId[];

/** Frozen: share of speed lost per step (about 99% a second), in the air too. */
const FREEZE_DAMP = 0.02;

/** Each effect's end, in ride time, and how long it was given (a pickup may set its own), for the ride they were put on. */
const active = new Map<FxId, { end: number; dur: number }>();
let fxRide: Ride | null = null;

/**
 * Give our ride an effect for its usual time (a second one of the same kind
 * starts it again). Returns how to take it back: the effect as it was before.
 */
export function addFx(b: Ride, id: FxId, dur = FX[id].dur): () => void {
  if (fxRide !== b) { active.clear(); fxRide = b; }
  const had = active.get(id), now = { end: b.t + dur, dur };
  active.set(id, now);
  sendPose();
  return () => {
    // A new ride (it's gone anyway), or a newer one of the same kind since: leave it.
    if (fxRide !== b || active.get(id) !== now) return;
    if (had === undefined) active.delete(id); else active.set(id, had);
    sendPose();
  };
}

export const hasFx = (b: Ride | null, id: FxId): boolean => !!b && b === fxRide && (active.get(id)?.end ?? -1) > b.t;

/** Every effect ends (a respawn, a new round). */
export function clearFx(): void {
  active.clear();
  fxRide = null;
}

/** Seconds before an effect ends that its outline starts blinking. */
export const FX_ENDING_S = 1.2;

/**
 * The pose's `f`: the effects on (low four bits, FX bits) and, four bits up,
 * those in their last FX_ENDING_S (so everyone's outline can blink as one runs out).
 */
export function fxPoseBits(b: Ride | null): number {
  let f = 0;
  for (const id of FX_IDS) {
    if (!hasFx(b, id)) continue;
    f |= FX[id].bit;
    // Not while paused: its time stands still, so it isn't running out.
    if (!(b as Ride).paused && active.get(id)!.end - (b as Ride).t <= FX_ENDING_S) f |= FX[id].bit << 4;
  }
  return f;
}

/** Effects on now, with the share of their time left and the seconds left (for the HUD). */
export function fxLeft(b: Ride | null): [FxId, number, number][] {
  if (!b || b !== fxRide) return [];
  return FX_IDS.filter((id) => hasFx(b, id)).map((id) => { const a = active.get(id)!, left = a.end - b.t; return [id, Math.min(1, left / a.dur), left]; });
}

/** Before each step: the physics' knobs for the effects on now. */
export function applyFx(b: Ride): void {
  b.gScale = hasFx(b, 'zerog') ? 0 : 1;
  b.damp = hasFx(b, 'frozen') ? FREEZE_DAMP : 0;
  b.tough = hasFx(b, 'invincible');
}

/** The controls the ride gets this step: none while frozen, swapped while reversed. Never changes `keys`. */
export function controlsFor(b: Ride, keys: Readonly<Controls>): Readonly<Controls> {
  if (hasFx(b, 'frozen')) return NO_KEYS;
  if (!hasFx(b, 'reverse')) return keys;
  if (b.def.character) return { ...keys, left: keys.right, right: keys.left }; // jump stays jump
  return { gas: keys.brake, brake: keys.gas, left: keys.right, right: keys.left };
}

/** Can a jump happen now? Not frozen. */
export const mayJump = (b: Ride): boolean => !hasFx(b, 'frozen');

/** When something throws a crashed ride: the rider's share of the kick, and the vehicle's (so they part). */
const RIDER_THROW = 1.35;
const VEHICLE_THROW = 0.45;

/** How much a bomb or mine you ride into throws you upward, against away from it (1): up and off, not just stopped. */
export const TOUCH_LIFT = 2.2;

/**
 * Something went off on or near us. `crash`: we come off (unless a taco
 * says otherwise). `from` and `power` (px/s): thrown away from there.
 */
export function hurt(b: Ride, opts: { crash: boolean; from?: { x: number; y: number }; power?: number; lift?: number }): void {
  if (opts.crash && !b.crashed && !hasFx(b, 'invincible')) { crash(b); b.crashT = b.t; }
  if (opts.from && opts.power) {
    // After the crash, so the ragdoll flies too. Away from the blast, and
    // upward by `lift` (against gravity), so it lifts rather than skids.
    const lift = opts.lift ?? 0.35;
    const c = centre(b.pts), dx = c.x - opts.from.x, dy = c.y - opts.from.y, l = Math.hypot(dx, dy) || 1;
    const gl = Math.hypot(b.gx, b.gy) || 1, ux = dx / l - (b.gx / gl) * lift, uy = dy / l - (b.gy / gl) * lift, ul = Math.hypot(ux, uy) || 1;
    // A rider who came off flies off; the vehicle tumbles less far. Otherwise (no rider, or still on) all of it goes together.
    const share = b.pts.some((p) => p.kind === 'rag') ? (p: BodyPoint): number => (p.kind === 'rag' ? RIDER_THROW : VEHICLE_THROW) : undefined;
    addVelocity(b, (ux / ul) * opts.power, (uy / ul) * opts.power, share);
  }
  updateRideUi();
  sendPose();
}
