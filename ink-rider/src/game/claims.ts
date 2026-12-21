// What the claims (net/claims.ts) mean in this game: the keys, how long each
// thing stays gone, which round we're in, and whose claim to believe.
//
// Keys say what they are, so how long one lasts never depends on having the
// thing yet (a newcomer's map may still be loading):
//   p:<obj>      a collectable or a usable item     back after respawnMs()
//   c:<obj>      a coin                             never, this round
//   m:<obj>      a mine                             racing: never, this round; else respawnMs()
// Each p, c and m key ends with its object's own respawn after its last '@':
// `p:<obj>@` (the map's), `p:<obj>@20` (back after 20 s, unless the mode says
// otherwise) or `p:<obj>@x` (never). Always there, so an '@' in an object's
// id (a hand-made map's) can't be mistaken for it. A claim is kept under the
// key without it (slot), so two riders who see different settings for a
// moment (an edit on its way) still contest the one pickup; each claim keeps
// how long it lasts from its own key.
//   t:<seg>      a trap line, first touched         gives way TRAP_DELAY later, back TRAP_BACK after that
//   b:<obj>:<ms> a launcher's ball, by its launch time in ms, popped   never (each ball flies once)
//   l:<obj>@<ms> a launch pad (or a seesaw that flips when ridden),    back (at rest, armed) after its whole go,
//                set off                                               the <ms> in its key
import { menu } from '../mode/menu';
import { race, raceHidden } from '../mode/race';
import { vs, vsHidden } from '../mode/versus';
import { claim, claimRules, heldClaim, isFree, type Claim } from '../net/claims';
import { riderAt } from '../net/remote';
import { traps } from '../physics/body';
import { TRAP_BACK, TRAP_DELAY } from '../physics/constants';
import { objOn } from '../track/content';
import { BALL_LIFE, objs, type Obj } from '../track/objects';
import { prop } from '../track/objProps';
import { segDist2 } from '../util/math';
import { segs } from '../track/track';
import { addBlast } from './blasts';
import { respawnMs } from './pickups';

/** A pickup's or mine's own respawn, as its key's ending after '@': '' for the map's. */
function respawnTag(o: Obj): string {
  if (o.kind === 'c-coin') return '';
  if (prop<boolean>(o, 'respawn') === false) return 'x';
  const s = prop<number | null>(o, 'respawnS');
  return s === null ? '' : String(s);
}

export const pickupKey = (o: Obj): string => `${o.kind === 'mine' ? 'm' : o.kind === 'c-coin' ? 'c' : 'p'}:${o.id}@${respawnTag(o)}`;

/** A key's own respawn: seconds, null for never, undefined for none (the map's). */
function ownRespawn(key: string): number | null | undefined {
  const i = key.lastIndexOf('@');
  if (i < 0) return undefined;
  if (key.slice(i + 1) === 'x') return null;
  const s = Number(key.slice(i + 1));
  return Number.isFinite(s) && s >= 1 ? Math.min(120, s) : undefined;
}

/** The object id in a p, c or m key (its respawn ending taken off). */
const keyObj = (key: string): string => { const i = key.lastIndexOf('@'); return key.slice(2, i < 0 ? undefined : i); };
/** Where a key's claim is kept: a p, c or m key without its respawn ending. */
const slot = (key: string): string => (key[0] === 'p' || key[0] === 'c' || key[0] === 'm' || key[0] === 'l' ? key.slice(0, 2) + keyObj(key) : key);

/** The longest a set-off gadget's go may say it lasts, ms. */
const MAX_GO_MS = 20000;

/** A launch pad's (or seesaw's) whole go, ms, from its key; 0 if it doesn't say. */
function goMs(key: string): number {
  const ms = Number(key.slice(key.lastIndexOf('@') + 1));
  return Number.isFinite(ms) && ms > 0 ? Math.min(MAX_GO_MS, ms) : 0;
}
export const trapKey = (segId: string): string => `t:${segId}`;
export const ballKey = (launcher: string, ms: number): string => `b:${launcher}:${ms}`;

/** In a race or a versus match: what goes stays gone for it. */
const racing = (): boolean => race.on || vs.on;

/** How far (px) from a sender's last pose what they say they took may be: poses lag a little. */
const CLAIM_NEAR = 600;

function back(key: string): number {
  switch (key[0]) {
    case 'p': return respawnMs(ownRespawn(key));
    case 'm': return racing() ? Infinity : respawnMs(ownRespawn(key));
    case 't': return (TRAP_DELAY + TRAP_BACK) * 1000;
    case 'l': return goMs(key);
    default: return Infinity; // coins, balls
  }
}

/** Where the thing behind a key is, as a squared distance from (x, y); null if we don't know (yet). */
function dist2(key: string, x: number, y: number): number | null {
  const id = key.slice(2);
  if (key[0] === 't') {
    const s = segs.get(id);
    return s ? segDist2(x, y, s.x1, s.y1, s.x2, s.y2) : null;
  }
  if (key[0] === 'b') return null; // a ball flies far from its launcher
  if (key[0] !== 'p' && key[0] !== 'c' && key[0] !== 'm' && key[0] !== 'l') return null;
  const o = objs.get(keyObj(key));
  return o ? (o.x1 - x) ** 2 + (o.y1 - y) ** 2 : null;
}

/** Someone's claim counts if they're racing (not watching) and were near it when last seen. */
function believe(from: string, key: string): boolean {
  if (vsHidden(from) || raceHidden(from)) return false;
  const at = riderAt(from), d = at && dist2(key, at.x, at.y);
  return d === null || d === undefined || d < CLAIM_NEAR ** 2;
}

/** Someone else's mine went off: everyone sees the blast (what it does to them is theirs). */
function took(key: string, _c: Claim, late: boolean): void {
  if (late || key[0] !== 'm') return;
  const o = objs.get(keyObj(key));
  if (o && objOn('mine')) addBlast(o.x1, o.y1, 70);
}

export function initClaims(): void {
  Object.assign(claimRules, {
    epoch: () => {
      if (race.on) return { scope: `r${race.n}`, round: 0, local: false };
      // Versus: drawing (test rides, to ourselves) is one round, the race through its results the next.
      if (vs.on) return { scope: 'v', round: vs.round * 2 + (vs.phase === 'draw' ? 0 : 1), local: vs.phase === 'draw' };
      return { scope: menu.screen, round: 0, local: false };
    },
    back,
    slot,
    believe,
    // A ball a few seconds after it popped is over: its key can go if room is short.
    over: (key: string, c: Claim, now: number) => key[0] === 'b' && now - c.at > BALL_LIFE * 1000,
    took,
  });
  traps.touchedAt = (s, now) => heldClaim(trapKey(s.id), now)?.at;
  traps.touch = (s, at) => { const k = trapKey(s.id); if (isFree(k, at)) claim(k, undefined, at); };
}
