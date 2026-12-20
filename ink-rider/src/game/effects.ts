// Effects on our own ride: a taco's invincibility, zero-G, reversed controls,
// being frozen. They run on the ride's clock (so they pause with it) and end
// when it respawns. Each step, applyFx turns them into the physics' knobs
// (ride.gScale, ride.damp) and the controls the ride gets. Others see them as
// an aura: the pose carries them as a bitmask (fxBits).
//
// Also here: hurt, what happens when something blows up on or near us.
import { addVelocity, centre, NO_KEYS, type Controls, type Ride } from '../physics/body';
import { crash } from '../physics/crash';
import { sendPose } from '../net/sync';
import { updateRideUi } from '../ui/rideUi';

export type FxId = 'invincible' | 'zerog' | 'reverse' | 'frozen';

export interface FxInfo {
  name: string;
  /** Seconds it lasts. */
  dur: number;
  color: string;
  /** Its picture, an emoji. */
  glyph: string;
  /** Its bit in the pose's `f`. */
  bit: number;
}

export const FX: Record<FxId, FxInfo> = {
  invincible: { name: 'Invincible', dur: 5, color: '#f59e0b', glyph: '🌮', bit: 1 },
  zerog: { name: 'Zero-G', dur: 4, color: '#8b5cf6', glyph: '🪐', bit: 2 },
  reverse: { name: 'Reversed', dur: 5, color: '#db2777', glyph: '🔄', bit: 4 },
  frozen: { name: 'Frozen', dur: 2.2, color: '#0ea5e9', glyph: '❄️', bit: 8 },
};

export const FX_IDS = Object.keys(FX) as FxId[];

/** Frozen: share of speed lost per step (about 99% a second), in the air too. */
const FREEZE_DAMP = 0.02;

/** Each effect's end, in ride time, for the ride they were put on. */
const active = new Map<FxId, number>();
let fxRide: Ride | null = null;

/** Give our ride an effect for its usual time (a second one of the same kind starts it again). */
export function addFx(b: Ride, id: FxId, dur = FX[id].dur): void {
  if (fxRide !== b) { active.clear(); fxRide = b; }
  active.set(id, b.t + dur);
  sendPose();
}

export const hasFx = (b: Ride | null, id: FxId): boolean => !!b && b === fxRide && (active.get(id) ?? -1) > b.t;

/** Every effect ends (a respawn, a new round). */
export function clearFx(): void {
  active.clear();
  fxRide = null;
}

/** The effects on, as the pose's bitmask. */
export function fxBits(b: Ride | null): number {
  let f = 0;
  for (const id of FX_IDS) if (hasFx(b, id)) f |= FX[id].bit;
  return f;
}

/** Effects on now, with the share of their time left (for the HUD). */
export function fxLeft(b: Ride | null): [FxId, number][] {
  if (!b || b !== fxRide) return [];
  return FX_IDS.filter((id) => hasFx(b, id)).map((id) => [id, Math.min(1, ((active.get(id) as number) - b.t) / FX[id].dur)]);
}

/** Before each step: the physics' knobs for the effects on now. */
export function applyFx(b: Ride): void {
  b.gScale = hasFx(b, 'zerog') ? 0 : 1;
  b.damp = hasFx(b, 'frozen') ? FREEZE_DAMP : 0;
}

/** The controls the ride gets this step: none while frozen, swapped while reversed. Never changes `keys`. */
export function controlsFor(b: Ride, keys: Readonly<Controls>): Readonly<Controls> {
  if (hasFx(b, 'frozen')) return NO_KEYS;
  if (!hasFx(b, 'reverse')) return keys;
  return { gas: keys.brake, brake: keys.gas, left: keys.right, right: keys.left };
}

/** Can a jump happen now? Not frozen. */
export const mayJump = (b: Ride): boolean => !hasFx(b, 'frozen');

/**
 * Something went off on or near us. `crash`: we come off (unless a taco
 * says otherwise). `from` and `power` (px/s): thrown away from there.
 */
export function hurt(b: Ride, opts: { crash: boolean; from?: { x: number; y: number }; power?: number }): void {
  if (opts.crash && !b.crashed && !hasFx(b, 'invincible')) { crash(b); b.crashT = b.t; }
  if (opts.from && opts.power) {
    // After the crash, so the ragdoll flies too. A little upward, so it lifts rather than skids.
    const c = centre(b.pts), dx = c.x - opts.from.x, dy = c.y - opts.from.y, l = Math.hypot(dx, dy) || 1;
    const gl = Math.hypot(b.gx, b.gy) || 1, ux = dx / l - (b.gx / gl) * 0.35, uy = dy / l - (b.gy / gl) * 0.35, ul = Math.hypot(ux, uy) || 1;
    addVelocity(b, (ux / ul) * opts.power, (uy / ul) * opts.power);
  }
  updateRideUi();
  sendPose();
}
