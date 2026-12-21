// What the claims (net/claims.ts) mean in this game: the keys, how long each
// thing stays gone, which round we're in, and whose claim to believe.
//
// Keys say what they are, so how long one lasts never depends on having the
// thing yet (a newcomer's map may still be loading):
//   p:<obj>      a collectable or a usable item     back after respawnMs()
//   c:<obj>      a coin                             never, this round
//   m:<obj>      a mine                             racing: never, this match; else respawnMs()
//   t:<seg>      a trap line, first touched         gives way TRAP_DELAY later, back TRAP_BACK after that
//   b:<obj>:<k>  ball k of a launcher, popped       never (each ball flies once)
import { menu } from '../mode/menu';
import { race, raceHidden } from '../mode/race';
import { vs, vsHidden } from '../mode/versus';
import { claim, claimRules, heldClaim, isFree, type Claim } from '../net/claims';
import { riderAt } from '../net/remote';
import { traps } from '../physics/body';
import { TRAP_BACK, TRAP_DELAY } from '../physics/constants';
import { objOn } from '../track/content';
import { BALL_LIFE, objs, type Obj } from '../track/objects';
import { segDist2 } from '../util/math';
import { segs } from '../track/track';
import { addBlast } from './blasts';
import { respawnMs } from './pickups';

export const pickupKey = (o: Obj): string => `${o.kind === 'mine' ? 'm' : o.kind === 'c-coin' ? 'c' : 'p'}:${o.id}`;
export const trapKey = (segId: string): string => `t:${segId}`;
export const ballKey = (launcher: string, k: number): string => `b:${launcher}:${k}`;

/** In a race or a versus match: what goes stays gone for it. */
const racing = (): boolean => race.on || vs.on;

/** How far (px) from a sender's last pose what they say they took may be: poses lag a little. */
const CLAIM_NEAR = 600;

function back(key: string): number {
  switch (key[0]) {
    case 'p': return respawnMs();
    case 'm': return racing() ? Infinity : respawnMs();
    case 't': return (TRAP_DELAY + TRAP_BACK) * 1000;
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
  const o = objs.get(id);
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
  const o = objs.get(key.slice(2));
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
    believe,
    // A ball a few seconds after it popped is over: its key can go if room is short.
    over: (key: string, c: Claim, now: number) => key[0] === 'b' && now - c.at > BALL_LIFE * 1000,
    // A mine set off while racing stays gone for the whole match.
    keep: (key: string) => key[0] === 'm',
    took,
  });
  traps.touchedAt = (s, now) => heldClaim(trapKey(s.id), now)?.at;
  traps.touch = (s, at) => { const k = trapKey(s.id); if (isFree(k, at)) claim(k, undefined, at); };
}
