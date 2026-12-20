// Riding through things: pickups (collectables act at once, items go in your
// hands) and mines. Checked every physics step against our own ride only,
// like everything else that touches a rider.
//
// Pickups are per rider: one you take is gone for you (and comes back for you
// after a while), still there for everyone else, so nothing is sent. Coins
// count in versus only (rules.coins), once each per round. A mine goes off
// for everyone (`boom {id}`). In a race or versus round it's gone for the
// rest of it (goneObjs, kept by the host); in free draw it's back for
// everyone after respawnMs(). Either way it stays on the track, hidden, so
// nothing a player put down is lost.
import { rules } from '../mode/rules';
import { flags } from '../track/flags';
import { riderAt } from '../net/remote';
import { gameMsg } from '../net/socket';
import { type Ride } from '../physics/body';
import { objOn } from '../track/content';
import { goneObjs, MINE_R, OBJ_INFO, objClears, objs, pickupOf, type Obj } from '../track/objects';
import { COLLECTS, ITEMS, PICKUP_R, type CollectId, type ItemId } from '../track/pickups';
import { toast } from '../ui/toast';
import { addBlast } from './blasts';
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

/** Pickups we took: id → performance.now() then. */
const taken = new Map<string, number>();

/** What's in our hands. */
export const hands = { held: null as ItemId | null, changed: (): void => {} };

/** objClears when `taken` was last checked against it. */
let clears = -1;

/** Is this pickup (or mine) there for us now? (For drawing too.) */
export function pickupThere(o: Obj): boolean {
  if (clears !== objClears) { clears = objClears; taken.clear(); } // a new track: a reloaded map's ids start fresh
  if (!objOn(o.kind) || goneObjs.has(o.id)) return false;
  if (o.kind === 'c-coin' && rules.coins === 'hide') return false;
  const t = taken.get(o.id);
  return t === undefined || (o.kind !== 'c-coin' && performance.now() - t > respawnMs());
}

/**
 * Every pickup back (a new round, race or screen). What's in our hands
 * stays: versus carries a held item from round to round. Empty them with
 * setHeld(null) when a game ends or starts anew. A free-draw mine that went
 * off went off for everyone, so it waits out its time whoever restarts,
 * unless `all` (a new screen; a wiped or reloaded track forgets it anyway).
 */
export function resetPickups(all = false): void {
  if (all) { taken.clear(); return; }
  for (const id of taken.keys()) if (objs.get(id)?.kind !== 'mine') taken.delete(id);
}

export function setHeld(id: ItemId | null): void {
  if (hands.held === id) return;
  hands.held = id;
  hands.changed();
}

/** What each collectable does to us. */
const COLLECT: Record<CollectId, (b: Ride, o: Obj) => boolean> = {
  taco: (b) => { addFx(b, 'invincible'); return true; },
  zerog: (b) => { addFx(b, 'zerog'); return true; },
  reverse: (b) => { addFx(b, 'reverse'); return true; },
  coin: (_b, o) => { if (rules.coins !== 'collect') return false; rules.onCoin?.(o.id); return true; },
};

function take(b: Ride, o: Obj): void {
  const p = pickupOf(o.kind);
  if (!p) return;
  if ('c' in p) {
    if (!COLLECT[p.c](b, o)) return;
    if (p.c !== 'coin') toast(`${COLLECTS[p.c].glyph} ${COLLECTS[p.c].name}!`);
  } else {
    if (hands.held) return; // hands full: leave it
    setHeld(p.i);
    toast(`${ITEMS[p.i].glyph} ${ITEMS[p.i].name}: ${ITEMS[p.i].aim ? 'tap where to shoot' : 'tap to use'} (E)`);
  }
  taken.set(o.id, performance.now());
}

/** A mine went off, for everyone. `onUs`: we touched it. */
export function mineGoesOff(o: Obj, b: Ride | null, onUs: boolean): void {
  if (!pickupThere(o)) return; // already gone here
  // Racing (a race, a versus round), for the rest of it; in free draw, for a while.
  if (rules.raceStart !== null) goneObjs.add(o.id);
  else taken.set(o.id, performance.now());
  addBlast(o.x1, o.y1, 70);
  if (onUs && b) hurt(b, { crash: true, from: { x: o.x1, y: o.y1 }, power: MINE_POWER, lift: TOUCH_LIFT });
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
      gameMsg({ k: 'boom', id: o.id });
      mineGoesOff(o, b, true);
      return; // one bang a step is plenty
    }
    if (pickupThere(o)) take(b, o);
  }
}

/** How far from a sender's last pose a mine they set off may be (poses lag a little). */
const BOOM_NEAR = 500;

/** `boom {id}` from someone: only a mine we have, in play, goes off, and only near the sender's rider. */
export function onBoomMsg(from: string, d: Record<string, unknown>): void {
  const o = typeof d.id === 'string' ? objs.get(d.id) : undefined;
  if (o?.kind !== 'mine' || !objOn('mine')) return;
  const at = riderAt(from);
  if (at && (at.x - o.x1) ** 2 + (at.y - o.y1) ** 2 > BOOM_NEAR ** 2) return;
  mineGoesOff(o, null, false);
}
