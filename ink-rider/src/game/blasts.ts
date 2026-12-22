// Explosions as seen: a ring that grows and fades where a bomb, a mine or a
// missile went off, or a mere puff (a teleporter, a cannon). Loose blocks are
// thrown by the explosions; what one does to a rider is game/effects.ts. Ours
// are sent (`blast {x, y, r}`, a puff with p: 1) so the others see them.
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

function show(x: number, y: number, r: number): void {
  blasts.push({ x, y, r, t0: performance.now() });
  if (blasts.length > 40) blasts.shift();
}

/** The same ring where nothing exploded: it moves no blocks. */
export function addPuff(x: number, y: number, r: number, send = false): void {
  show(x, y, r);
  if (send) gameMsg({ k: 'blast', x: r1(x), y: r1(y), r: Math.round(r), p: 1 });
}

/** An explosion here; `send`: tell everyone. `missile`: the missile it was, if one. */
export function addBlast(x: number, y: number, r: number, send = false, missile?: string): void {
  show(x, y, r);
  blastBlocks(x, y, r * 1.7); // loose blocks go flying
  if (send) gameMsg(missile ? { k: 'blast', x: r1(x), y: r1(y), r: Math.round(r), m: missile } : { k: 'blast', x: r1(x), y: r1(y), r: Math.round(r) });
}

/** Someone else's blast. */
export function onBlastMsg(d: Record<string, unknown>): void {
  const { x, y, r } = d;
  if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && [x, y, r].every(Number.isFinite) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6) (d.p ? addPuff : addBlast)(x, y, Math.min(300, Math.max(10, r)));
  if (typeof d.m === 'string' && d.m.length <= 80) missileBlasts.on(d.m);
}

/** Drop the ones that have faded. */
export function pruneBlasts(): void {
  const now = performance.now();
  while (blasts.length && now - blasts[0].t0 > BLAST_MS) blasts.shift();
}
