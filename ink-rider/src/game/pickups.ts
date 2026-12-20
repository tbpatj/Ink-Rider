// Riding through things: pickups (collectables act at once, items go in your
// hands) and mines. Checked every physics step against our own ride only,
// like everything else that touches a rider.
//
// Pickups and mines are shared: one you take (or set off) is gone for
// everyone, as a claim (net/claims.ts, keys in game/claims.ts). It shows at
// once here; if someone else turns out to have taken it first, what it did
// is undone. It comes back after respawnMs() for everyone at once, worked out
// from when it was taken, with nothing sent. Coins count in versus only
// (rules.coins), each for whoever took it first, once per round. A mine
// that went off in a race or versus match is gone for the rest of it. Either
// way it stays on the track, hidden, so nothing a player put down is lost.
import { rules } from '../mode/rules';
import { flags } from '../track/flags';
import { claim, isFree } from '../net/claims';
import { nameOf } from '../state';
import { type Ride } from '../physics/body';
import { objOn } from '../track/content';
import { MINE_R, OBJ_INFO, objs, pickupOf, type Obj } from '../track/objects';
import { COLLECTS, ITEMS, PICKUP_R, type CollectId, type ItemId } from '../track/pickups';
import { toast } from '../ui/toast';
import { addBlast } from './blasts';
import { pickupKey } from './claims';
import { addFx, hurt, TOUCH_LIFT } from './effects';

/** Seconds until a pickup is back, unless the map or the mode says otherwise. */
const DEFAULT_RESPAWN = 8;

/**
 * Milliseconds until a pickup taken (or a free-draw mine gone off) is back,
 * or Infinity for never: the mode's rule, else the map's, else the default.
 * Coins never come back within a round.
 */
export function respawnMs(): number {
  const s = rules.respawn !== undefined ? rules.respawn : flags.opts.respawn !== undefined ? flags.opts.respawn : DEFAULT_RESPAWN;
  return s === null ? Infinity : s * 1000;
}
const MINE_POWER = 1100;

/** What's in our hands. */
export const hands = { held: null as ItemId | null, changed: (): void => {} };

/** Is this pickup (or mine) there for us now? (For drawing too.) */
export function pickupThere(o: Obj): boolean {
  if (!objOn(o.kind)) return false;
  if (o.kind === 'c-coin' && rules.coins === 'hide') return false;
  return isFree(pickupKey(o));
}

export function setHeld(id: ItemId | null): void {
  if (hands.held === id) return;
  hands.held = id;
  hands.changed();
}

/** Someone else took it first: say so. */
const gotFirst = (by: string, what: string): void => toast(`${nameOf(by)} got the ${what} first`);

/** What each collectable does to us, and how to take it back (null: it did nothing). */
const COLLECT: Record<CollectId, (b: Ride, o: Obj) => (() => void) | null> = {
  taco: (b) => addFx(b, 'invincible'),
  zerog: (b) => addFx(b, 'zerog'),
  reverse: (b) => addFx(b, 'reverse'),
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
    setHeld(i);
    toast(`${ITEMS[i].name}: ${ITEMS[i].aim ? 'tap where to shoot' : 'tap to use'} (E)`, i);
  }
}

/** A mine went off under us: gone for everyone (they see the blast), and it throws us. */
function mineGoesOff(o: Obj, b: Ride): void {
  if (!claim(pickupKey(o))) return; // already gone
  addBlast(o.x1, o.y1, 70);
  hurt(b, { crash: true, from: { x: o.x1, y: o.y1 }, power: MINE_POWER, lift: TOUCH_LIFT });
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
    if (!b.pts.some((p) => (p.x - o.x1) ** 2 + (p.y - o.y1) ** 2 < (p.r + r) ** 2)) continue;
    if (o.kind === 'mine') {
      if (!pickupThere(o)) continue;
      mineGoesOff(o, b);
      return; // one bang a step is plenty
    }
    if (pickupThere(o)) take(b, o);
  }
}
