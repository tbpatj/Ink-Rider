// Riding through things: pickups (collectables act at once, items go in your
// hands) and mines. Checked every physics step against our own ride only,
// like everything else that touches a rider.
//
// Pickups and mines are shared: one you take (or set off) is gone for
// everyone, as a claim (net/claims.ts, keys in game/claims.ts). It shows at
// once here; if someone else turns out to have taken it first, what it did
// is undone. It comes back after respawnMs() for everyone at once, worked out
// from when it was taken, with nothing sent. A pickup's own settings
// (track/objProps.ts) can say how long it lasts, how strong it is, and whether
// and when it comes back; the respawn goes into its claim key (game/claims.ts),
// so every client agrees on it even before it has the object. Coins count in versus only
// (rules.coins), each for whoever took it first, once per round. A mine
// that went off in a race is gone for the rest of it, in versus for the round. Either
// way it stays on the track, hidden, so nothing a player put down is lost.
import { rules } from '../mode/rules';
import { flags } from '../track/flags';
import { claim, isFree } from '../net/claims';
import { nameOf } from '../state';
import { rideTouches, type Ride } from '../physics/body';
import { objOn } from '../track/content';
import { MINE_R, OBJ_INFO, objs, pickupOf, type Obj } from '../track/objects';
import { prop } from '../track/objProps';
import { COLLECTS, ITEMS, PICKUP_R, type CollectId, type ItemId } from '../track/pickups';
import { toast } from '../ui/toast';
import { addBlast } from './blasts';
import { pickupKey } from './claims';
import { addFx, hurt, TOUCH_LIFT } from './effects';

/** Seconds until a pickup is back, unless the map or the mode says otherwise. */
const DEFAULT_RESPAWN = 8;

/**
 * Milliseconds until a pickup taken (or a free-draw mine gone off) is back,
 * or Infinity for never: the mode's rule, else the pickup's own (`own`, from
 * its key: seconds, null for never, undefined for none), else the map's,
 * else the default. Coins never come back within a round.
 */
export function respawnMs(own?: number | null): number {
  const s = rules.respawn !== undefined ? rules.respawn : own !== undefined ? own : flags.opts.respawn !== undefined ? flags.opts.respawn : DEFAULT_RESPAWN;
  return s === null ? Infinity : s * 1000;
}
const MINE_POWER = 1100;

/** What's in our hands, and how strong it is (its pickup's power setting, × the usual). */
export const hands = { held: null as ItemId | null, power: 1, changed: (): void => {} };

/** Is this pickup (or mine) there for us now? (For drawing too.) */
export function pickupThere(o: Obj): boolean {
  if (!objOn(o.kind)) return false;
  if (o.kind === 'c-coin' && rules.coins === 'hide') return false;
  return isFree(pickupKey(o));
}

export function setHeld(id: ItemId | null, power = 1): void {
  hands.power = id ? power : 1;
  if (hands.held === id) return;
  hands.held = id;
  hands.changed();
}

/** Someone else took it first: say so. */
const gotFirst = (by: string, what: string): void => toast(`${nameOf(by)} got the ${what} first`);

/** What each collectable does to us, and how to take it back (null: it did nothing). */
const COLLECT: Record<CollectId, (b: Ride, o: Obj) => (() => void) | null> = {
  taco: (b, o) => addFx(b, 'invincible', prop(o, 'dur')),
  zerog: (b, o) => addFx(b, 'zerog', prop(o, 'dur')),
  reverse: (b, o) => addFx(b, 'reverse', prop(o, 'dur')),
  coin: (_b, o) => (rules.coins === 'collect' && rules.onCoin ? rules.onCoin(o.id) : null),
};

function take(b: Ride, o: Obj): void {
  const p = pickupOf(o.kind);
  if (!p) return;
  const key = pickupKey(o);
  if ('c' in p) {
    const undo = COLLECT[p.c](b, o);
    if (!undo) return;
    const name = COLLECTS[p.c].name;
    // Not ours after all (a claim just in from someone else): as if we'd never touched it.
    if (!claim(key, (by) => { undo(); gotFirst(by, name.toLowerCase()); })) { undo(); return; }
    if (p.c !== 'coin') toast(`${name}!`, p.c);
  } else {
    if (hands.held) return; // hands full: leave it
    const i = p.i;
    if (!claim(key, (by) => { if (hands.held === i) setHeld(null); gotFirst(by, ITEMS[i].name.toLowerCase()); })) return;
    setHeld(i, prop(o, 'power'));
    toast(`${ITEMS[i].name}: ${ITEMS[i].aim ? 'tap where to shoot' : 'tap to use'} (E)`, i);
  }
}

/** A mine went off under us: gone for everyone (they see the blast), and it throws us. */
function mineGoesOff(o: Obj, b: Ride): void {
  if (!claim(pickupKey(o))) return; // already gone
  addBlast(o.x1, o.y1, 70);
  hurt(b, { crash: true, from: { x: o.x1, y: o.y1 }, power: MINE_POWER * prop(o, 'power'), lift: TOUCH_LIFT });
}

/** Each physics step, after the physics: what our ride touched. */
export function checkTouches(b: Ride): void {
  if (!objs.size || b.crashed) return;
  const [p0] = b.pts;
  for (const o of objs.values()) {
    const cat = OBJ_INFO[o.kind].cat;
    if (cat === 'object' && o.kind !== 'mine') continue;
    // Nothing on a ride can reach further than this from its first point.
    if ((o.x1 - p0.x) ** 2 + (o.y1 - p0.y) ** 2 > 150 * 150) continue;
    const r = o.kind === 'mine' ? MINE_R : PICKUP_R;
    if (!rideTouches(b, r, o.x1, o.y1)) continue;
    if (o.kind === 'mine') {
      if (!pickupThere(o)) continue;
      mineGoesOff(o, b);
      return; // one bang a step is plenty
    }
    if (pickupThere(o)) take(b, o);
  }
}
