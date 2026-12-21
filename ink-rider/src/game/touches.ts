// What our ride touched, each physics step after the physics: pickups
// (collectables act at once, items go in your hands, game/pickups.ts), mines,
// teleporters and cannons (game/gadgets.ts). Checked against our own ride
// only, like everything else that touches a rider. Solid parts (bumpers,
// pads) hear of touches from the physics instead (game/parts.ts tags).
import { rideTouches, type Ride } from '../physics/body';
import { objOn } from '../track/content';
import { MINE_R, OBJ_INFO, objs, type Obj, type ObjKind } from '../track/objects';
import { prop } from '../track/objProps';
import { PICKUP_R } from '../track/pickups';
import { applyKick, cannonTouch, inCannon, teleTouch } from './gadgets';
import { mineGoesOff, pickupThere, take } from './pickups';

/**
 * Touching an object of a kind: what happens. True when it changed our ride
 * so much that nothing else counts this step (a bang, a teleport, getting in
 * a cannon).
 */
type Touch = (b: Ride, o: Obj) => boolean;

const pickup: Touch = (b, o) => {
  if (rideTouches(b, PICKUP_R, o.x1, o.y1) && pickupThere(o)) take(b, o);
  return false;
};

const TOUCH: Partial<Record<ObjKind, Touch>> = {
  mine: (b, o) => {
    if (!pickupThere(o) || !rideTouches(b, MINE_R, o.x1, o.y1)) return false;
    mineGoesOff(o, b);
    return true; // one bang a step is plenty
  },
  tele: teleTouch,
  cannon: cannonTouch,
};

/** Nothing on a ride reaches further than this from its first point. */
const REACH = 150;

/** Where touching an object can happen: at a, and for a two-way teleporter at b too. */
const nearIt = (o: Obj, x: number, y: number): boolean =>
  (o.x1 - x) ** 2 + (o.y1 - y) ** 2 < REACH * REACH ||
  (o.kind === 'tele' && prop<boolean>(o, 'two') && (o.x2 - x) ** 2 + (o.y2 - y) ** 2 < REACH * REACH);

/** Each physics step, after the physics: a bumper's kick, then what our ride touched. */
export function checkTouches(b: Ride): void {
  applyKick(b);
  if (!objs.size || b.crashed || inCannon(b)) return;
  const [p0] = b.pts;
  for (const o of objs.values()) {
    const touch = OBJ_INFO[o.kind].cat === 'object' ? TOUCH[o.kind] : pickup;
    if (!touch || !objOn(o.kind) || !nearIt(o, p0.x, p0.y)) continue;
    if (touch(b, o)) return;
  }
}
