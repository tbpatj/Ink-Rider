// Usable items: using the one in your hands, and the shots and bombs they
// make. Like hazards, everything is in charge of its own rider: every client
// flies every bolt and rolls every bomb itself, and checks them against its
// own ride only. What a hit does happens to whoever was hit, on their screen.
//
//   fire  {id, w, x, y, dx, dy, v, p?}   a bolt (w: laser, zgblast, freeze) from (x, y), at v px/s
//   hit   {id, by}                   a bolt (by its maker) hit the sender: stop drawing it
//   bomb  {id, x, y, vx, vy, p?}     a bomb dropped (it rolls and blows up after BOMB_FUSE)
//
// p: the item's power (× the usual; its pickup's setting), left out at 1.
// The one hit applies it, held to the setting's range: a laser's knock, how
// long a zero-G blast or a freeze lasts, how hard a bomb throws.
//   bboom {id, by}                   a bomb (by its maker) went off early: the sender rode into it
//
// Bolts and bombs start when they arrive; nothing about them goes to a late
// joiner. Bombs roll against the lines only (not the moving objects), so
// every client rolls them the same.
import { raceHidden } from '../mode/race';
import { rules } from '../mode/rules';
import { vsHidden } from '../mode/versus';
import { gameMsg } from '../net/socket';
import { addVelocity, centre, jump, onGround, rideTouches, type Ride } from '../physics/body';
import { DT, G } from '../physics/constants';
import { rideType } from '../track/content';
import { ITEMS, type ItemId } from '../track/pickups';
import { cleanNum, PROPS } from '../track/objProps';
import { closestOnSeg, near, rayToLine, type Seg } from '../track/track';
import { room } from '../state';
import { riderAt } from '../net/remote';
import { r1, segDist2, type Vec } from '../util/math';
import { addBlast, addPuff } from './blasts';
import { pruneMissiles } from './hazards';
import { addFx, FX, hurt, mayJump, TOUCH_LIFT } from './effects';
import { toast } from '../ui/toast';
import { hands, setHeld } from './pickups';

export type BoltKind = 'laser' | 'zgblast' | 'freeze';
const BOLTS: BoltKind[] = ['laser', 'zgblast', 'freeze'];

export const BOLT_SPEED = 1800;
const BOLT_RANGE = 1600;
const LASER_KNOCK = 350;
export const BOMB_R = 9;
/** How close a bolt has to pass to hit a ride. */
const BOLT_R = 4;
/** Seconds from drop to bang. */
export const BOMB_FUSE = 5;
/** The dropper can't set off their own bomb this soon. */
const BOMB_ARM = 0.4;
/** How far a bomb throws riders, and how hard (nearest the most). */
const BOMB_REACH = 170;
const BOMB_NEAR = 1300;
const BOMB_FAR = 700;
const BOMB_TOUCH = 1100;
const BOOST = 650;
const SUPER_JUMP = 800;
/** Live shots and bombs one player may have. */
const MAX_EACH = 8;

export interface Bolt {
  id: string;
  by: string;
  w: BoltKind;
  x: number;
  y: number;
  dx: number;
  dy: number;
  v: number;
  /** How far it flies (to the first line, or its range). */
  len: number;
  t0: number;
  /** How far along it was when we last checked it against our ride. */
  done: number;
  hit: boolean;
  /** Its power, × the usual. */
  p: number;
}

export interface Bomb {
  id: string;
  by: string;
  x: number;
  y: number;
  ox: number;
  oy: number;
  t0: number;
  /** Physics steps rolled so far. */
  steps: number;
  /** Its power, × the usual. */
  p: number;
}

export const bolts: Bolt[] = [];
export const bombs: Bomb[] = [];

/** How far along a bolt is now. */
export const boltAt = (b: Bolt, now = performance.now()): number => Math.min(b.len, (b.v * (now - b.t0)) / 1000);

const solid = (s: Seg): boolean => rideType(s.type) !== 's';
const liveBy = (by: string): number => bolts.filter((b) => b.by === by).length + bombs.filter((b) => b.by === by).length;

// ---- Using what's in your hands

/** Riding (not parked, crashed, out or done), so an item can be used now. */
export const riding = (b: Ride | null): b is Ride => !!b && !b.paused && !b.crashed && !b.lost && rules.ride !== 'off';

let seq = 0;
const newId = (): string => `${room.me}:w${(++seq).toString(36)}`;

/** The way the ride faces: rear wheel to front wheel, by its direction. */
export function facing(b: Ride): Vec {
  const [R, F] = b.pts, l = Math.hypot(F.x - R.x, F.y - R.y) || 1;
  return { x: ((F.x - R.x) / l) * b.dir, y: ((F.y - R.y) / l) * b.dir };
}

/** An item's power from the wire: within its setting's range, 1 when left out or not a number. */
const ITEM_POWER = PROPS['i-bomb'].find((d) => d.key === 'power')!;
const powerOf = (v: unknown): number => (v === undefined ? 1 : cleanNum(ITEM_POWER, v) ?? 1);
/** On the wire: left out at 1. */
const powerWire = (p: number): { p?: number } => (p === 1 ? {} : { p });

/** Use what we hold. `aim`: where to shoot (a world point); without it, the way we face. True if it was used. */
export function useItem(b: Ride | null, finished: boolean, aim?: Vec): boolean {
  const id = hands.held;
  if (!id || !riding(b) || finished) return false;
  // Frozen: nothing to be done until it thaws (a boost or a jump would break the freeze).
  if (!mayJump(b)) { toast('Frozen: wait for the thaw'); return false; }
  USE[id](b, powerOf(hands.power), aim);
  setHeld(null);
  return true;
}

const comSpeed = (b: Ride): Vec => {
  const c = centre(b.pts), o = centre(b.pts.map((p) => ({ x: p.ox, y: p.oy, im: p.im })));
  return { x: (c.x - o.x) / DT, y: (c.y - o.y) / DT };
};

function shoot(b: Ride, w: BoltKind, p: number, aim?: Vec): void {
  const c = centre(b.pts);
  let dx: number, dy: number;
  if (aim) { dx = aim.x - c.x; dy = aim.y - c.y; } else ({ x: dx, y: dy } = facing(b));
  const l = Math.hypot(dx, dy) || 1;
  dx /= l; dy /= l;
  // Our own speed carries the bolt, so we never catch up with it.
  const sv = comSpeed(b), v = BOLT_SPEED + Math.max(0, sv.x * dx + sv.y * dy);
  const bolt = addBolt(room.me as string, newId(), w, r1(c.x), r1(c.y), dx, dy, Math.round(v), p);
  gameMsg({ k: 'fire', id: bolt.id, w, x: bolt.x, y: bolt.y, dx: r1(dx * 1000) / 1000, dy: r1(dy * 1000) / 1000, v: bolt.v, ...powerWire(p) });
}

/** What each item does, at power p (× the usual). */
const USE: Record<ItemId, (b: Ride, p: number, aim?: Vec) => void> = {
  bomb: (b, p) => {
    // Behind the rear wheel, slower than us, so we don't ride into it.
    const f = facing(b), rear = b.pts[b.dir > 0 ? 0 : 1], sv = comSpeed(b);
    const x = r1(rear.x - f.x * 16), y = r1(rear.y - f.y * 16 - 6), vx = Math.round(sv.x * 0.3), vy = Math.round(sv.y * 0.3);
    const bomb = addBomb(room.me as string, newId(), x, y, vx, vy, p);
    gameMsg({ k: 'bomb', id: bomb.id, x, y, vx, vy, ...powerWire(p) });
  },
  laser: (b, p, aim) => shoot(b, 'laser', p, aim),
  zgblast: (b, p, aim) => shoot(b, 'zgblast', p, aim),
  freeze: (b, p, aim) => shoot(b, 'freeze', p, aim),
  boost: (b, p) => { const f = facing(b); addVelocity(b, f.x * BOOST * p, f.y * BOOST * p); },
  superjump: (b, p) => jump(b, SUPER_JUMP * p, onGround(b, 0.08)),
};

export const itemName = (id: ItemId): string => ITEMS[id].name;

// ---- Bolts and bombs

function addBolt(by: string, id: string, w: BoltKind, x: number, y: number, dx: number, dy: number, v: number, p: number): Bolt {
  const bolt: Bolt = { id, by, w, x, y, dx, dy, v, len: rayToLine(x, y, dx, dy, BOLT_RANGE, solid), t0: performance.now(), done: 0, hit: false, p };
  bolts.push(bolt);
  return bolt;
}

function addBomb(by: string, id: string, x: number, y: number, vx: number, vy: number, p: number): Bomb {
  const bomb: Bomb = { id, by, x, y, ox: x - vx * DT, oy: y - vy * DT, t0: performance.now(), steps: 0, p };
  bombs.push(bomb);
  return bomb;
}

/** May this player's shots count now? In versus and races, only while they're racing. */
const mayShoot = (from: string): boolean => !vsHidden(from) && !raceHidden(from) && liveBy(from) < MAX_EACH;

const fin = (...v: unknown[]): boolean => v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6);

/** fire / hit / bomb / bboom from someone else. True if it was one of ours. */
export function onWeaponMsg(from: string, d: Record<string, unknown>): boolean {
  // hit and bboom name a shot or bomb someone else may have made: its maker is `by`.
  const by = (d.k === 'hit' || d.k === 'bboom') && typeof d.by === 'string' ? d.by : from;
  const id = typeof d.id === 'string' && d.id.length <= 80 ? keyOf(by, d.id) : null;
  switch (d.k) {
    case 'fire': {
      const { x, y, dx, dy, v, w } = d;
      if (!id || !BOLTS.includes(w as BoltKind) || !fin(x, y, dx, dy, v) || !mayShoot(from)) return true;
      const l = Math.hypot(dx as number, dy as number);
      if (l < 0.5) return true;
      addBolt(from, id, w as BoltKind, x as number, y as number, (dx as number) / l, (dy as number) / l, Math.min(BOLT_SPEED * 2.5, Math.max(BOLT_SPEED, v as number)), powerOf(d.p));
      return true;
    }
    case 'hit': {
      // Only the one hit says so: their rider must be near the bolt's path.
      const b = bolts.find((x) => x.id === id);
      if (b && nearSender(from, (x, y) => segDist2(x, y, b.x, b.y, b.x + b.dx * b.len, b.y + b.dy * b.len))) b.hit = true;
      return true;
    }
    case 'bomb': {
      const { x, y, vx, vy } = d;
      if (!id || !fin(x, y, vx, vy) || !mayShoot(from)) return true;
      addBomb(from, id, x as number, y as number, Math.max(-3000, Math.min(3000, vx as number)), Math.max(-3000, Math.min(3000, vy as number)), powerOf(d.p));
      return true;
    }
    case 'bboom': {
      // Only whoever rode into it: their rider must be near the bomb.
      const i = bombs.findIndex((x) => x.id === id);
      if (i >= 0 && nearSender(from, (x, y) => (x - bombs[i].x) ** 2 + (y - bombs[i].y) ** 2)) explode(i, false);
      return true;
    }
  }
  return false;
}

/** How far (px) a sender's last pose may be from what they say hit them: poses lag, bombs roll. */
const CLAIM_NEAR = 400;

/** Was the sender's rider (as last seen) within CLAIM_NEAR, by `dist2` from their position? No pose yet: trust them. */
function nearSender(from: string, dist2: (x: number, y: number) => number): boolean {
  const at = riderAt(from);
  return !at || dist2(at.x, at.y) < CLAIM_NEAR ** 2;
}

/** Our own bolts and bombs are kept by their id; others' as "maker|id", so nobody can reuse another's. */
const keyOf = (by: string, id: string): string => (by === room.me ? id : `${by}|${id}`);
/** The id as its maker sent it. */
const sentId = (key: string): string => key.slice(key.indexOf('|') + 1);

/** The ride a weapon can act on: ours, when it's riding. Set each frame. */
let target: Ride | null = null;

/** Bomb i goes off. `touched`: our ride ran into it (crash and launch); otherwise a near ride is thrown. */
function explode(i: number, touched: boolean): void {
  const bomb = bombs[i];
  bombs.splice(i, 1);
  addBlast(bomb.x, bomb.y, BOMB_REACH * 0.6);
  const b = target;
  if (!b) return;
  // Ridden into: up and off, mostly against gravity (away from it alone would mostly just stop you).
  if (touched) { hurt(b, { crash: true, from: bomb, power: BOMB_TOUCH * bomb.p, lift: TOUCH_LIFT }); return; }
  const c = centre(b.pts), d = Math.hypot(c.x - bomb.x, c.y - bomb.y);
  if (d < BOMB_REACH) hurt(b, { crash: false, from: bomb, power: (BOMB_FAR + (BOMB_NEAR - BOMB_FAR) * (1 - d / BOMB_REACH)) * bomb.p });
}

/** One physics step of a bomb rolling on the lines. */
function rollBomb(m: Bomb): void {
  const vx = (m.x - m.ox) * 0.9995, vy = (m.y - m.oy) * 0.9995;
  m.ox = m.x; m.oy = m.y;
  m.x += vx; m.y += vy + G * DT * DT;
  near(m.x, m.y, BOMB_R, (s) => {
    if (!solid(s)) return;
    const [qx, qy] = closestOnSeg(m.x, m.y, s), dx = m.x - qx, dy = m.y - qy, d2 = dx * dx + dy * dy;
    if (d2 >= BOMB_R * BOMB_R || d2 < 1e-12) return;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    m.x += nx * (BOMB_R - d); m.y += ny * (BOMB_R - d);
    // Bounce a little off it, roll along it.
    const ux = m.x - m.ox, uy = m.y - m.oy, vn = ux * nx + uy * ny, tx = -ny, ty = nx, vt = (ux * tx + uy * ty) * 0.998;
    const n2 = vn < 0 ? -vn * 0.3 : vn;
    m.ox = m.x - (nx * n2 + tx * vt); m.oy = m.y - (ny * n2 + ty * vt);
  });
}

/**
 * Each frame: fly the bolts and roll the bombs to now, and check them
 * against our ride `b` if it's riding. `finished`: we crossed the finish.
 */
export function tickWeapons(b: Ride | null, finished: boolean): void {
  const now = performance.now();
  target = riding(b) && !finished ? b : null;
  // Bolts: a swept check, from where it was last frame to now. Never our own.
  for (let i = bolts.length - 1; i >= 0; i--) {
    const bolt = bolts[i], d1 = boltAt(bolt, now);
    if (target && !bolt.hit && bolt.by !== room.me && d1 > bolt.done) {
      const ax = bolt.x + bolt.dx * bolt.done, ay = bolt.y + bolt.dy * bolt.done, bx = bolt.x + bolt.dx * d1, by = bolt.y + bolt.dy * d1;
      if (rideTouches(target, BOLT_R, ax, ay, bx, by)) {
        bolt.hit = true;
        gameMsg({ k: 'hit', id: sentId(bolt.id), by: bolt.by });
        boltHits(target, bolt);
      }
    }
    bolt.done = d1;
    if (now - bolt.t0 > (bolt.len / bolt.v) * 1000 + 250) bolts.splice(i, 1);
  }
  // Bombs: roll to their age in fixed steps; bang at the fuse. (Riding into one is checked each physics step: touchBombs.)
  const fuse = Math.round(BOMB_FUSE / DT);
  for (let i = bombs.length - 1; i >= 0; i--) {
    const m = bombs[i], want = Math.min(fuse, Math.floor((now - m.t0) / 1000 / DT));
    while (m.steps < want) { rollBomb(m); m.steps++; }
    if (m.steps >= fuse) explode(i, false);
  }
}

/**
 * Each physics step, after the ride moved: did it run into a bomb? Bombs
 * roll slowly, so where they were this frame is near enough; the ride moves
 * at most a few px a step, so nothing slips through.
 */
export function touchBombs(b: Ride, finished: boolean): void {
  if (!bombs.length || !riding(b) || finished) return;
  for (let i = bombs.length - 1; i >= 0; i--) {
    const m = bombs[i];
    if (m.by === room.me && m.steps * DT <= BOMB_ARM) continue; // just dropped: not yet
    if (!rideTouches(b, BOMB_R, m.x, m.y)) continue;
    gameMsg({ k: 'bboom', id: sentId(m.id), by: m.by });
    target = b;
    explode(i, true);
    return; // one bang a step
  }
}

function boltHits(b: Ride, bolt: Bolt): void {
  addPuff(b.pts[0].x, b.pts[0].y, 26);
  if (bolt.w === 'laser') hurt(b, { crash: true, from: { x: b.pts[0].x - bolt.dx * 40, y: b.pts[0].y - bolt.dy * 40 }, power: LASER_KNOCK * bolt.p });
  else { const fx = bolt.w === 'zgblast' ? 'zerog' : 'frozen'; addFx(b, fx, FX[fx].dur * bolt.p); }
}

/** Nothing in flight (a new round, a new screen). */
export function clearWeapons(): void {
  bolts.length = 0;
  bombs.length = 0;
  pruneMissiles();
}

/** How near a bomb is to its bang (0 → 1), for the flashing. */
export const bombFuse = (m: Bomb): number => Math.min(1, m.steps * DT / BOMB_FUSE);
