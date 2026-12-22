// Explosions as seen: a ring that grows and fades where a bomb, a mine or a
// missile went off. Only for drawing; what an explosion does to a rider is
// game/effects.ts. Ours are sent (`blast {x, y, r}`) so the others see them.
import { gameMsg } from '../net/socket';
import { r1 } from '../util/math';
import { blastBlocks } from '../physics/blocks';

export interface Blast { x: number; y: number; r: number; t0: number }

/** How long a blast shows, ms. */
export const BLAST_MS = 550;

export const blasts: Blast[] = [];

/**
 * Told when someone else's blast was one of the missiles (its key,
 * "launcher:bornMs", its launch time in ms): game/hazards.ts sets it, so that missile stops flying for us too.
 */
export const missileBlasts = { on: (_key: string): void => {} };

/** A blast here; `send`: tell everyone. `missile`: the missile it was, if one. */
export function addBlast(x: number, y: number, r: number, send = false, missile?: string): void {
  blasts.push({ x, y, r, t0: performance.now() });
  if (blasts.length > 40) blasts.shift();
  if (r >= 40) blastBlocks(x, y, r * 1.7); // loose blocks go flying (not for a bolt's puff)
  if (send) gameMsg(missile ? { k: 'blast', x: r1(x), y: r1(y), r: Math.round(r), m: missile } : { k: 'blast', x: r1(x), y: r1(y), r: Math.round(r) });
}

/** Someone else's blast. */
export function onBlastMsg(d: Record<string, unknown>): void {
  const { x, y, r } = d;
  if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && [x, y, r].every(Number.isFinite) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6) addBlast(x, y, Math.min(300, Math.max(10, r)));
  if (typeof d.m === 'string' && d.m.length <= 80) missileBlasts.on(d.m);
}

/** Drop the ones that have faded. */
export function pruneBlasts(): void {
  const now = performance.now();
  while (blasts.length && now - blasts[0].t0 > BLAST_MS) blasts.shift();
}
