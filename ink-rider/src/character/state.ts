// The runner's state between steps (character/controller.ts), and what the
// animation reads of it (character/anim/).
import type { Seg } from '../track/track';

export type Mode = 'ground' | 'air' | 'hang' | 'climb';

/** Something that just happened, for the animation. */
export type Ev = '' | 'jump' | 'land' | 'walljump' | 'bounce' | 'bump' | 'grab';

export interface Run {
  mode: Mode;
  /** The foot circle's centre, and which way the body stands (unit). */
  x: number;
  y: number;
  ux: number;
  uy: number;
  /** World velocity, px/s. On the ground it follows from gs. */
  vx: number;
  vy: number;
  /** Against gravity as felt here (unit): "up". Kept in zero-G. */
  ex: number;
  ey: number;
  /** Which way is right on the screen (unit): ride.ts sets it before each step. */
  rx: number;
  ry: number;
  // On the ground
  /** Speed along the surface, + the way its normal turned clockwise points (screen right on a floor). */
  gs: number;
  nx: number;
  ny: number;
  /** The normal smoothed over the last stretch: slope force, slipping, the body. */
  sx: number;
  sy: number;
  /** What's underfoot: a line, or something moving with its surface's velocity (px/s). */
  seg: Seg | null;
  onMover: boolean;
  cvx: number;
  cvy: number;
  /** The mover's speed along the normal the last three steps. */
  cn: [number, number, number];
  crouch: boolean;
  slide: boolean;
  roll: boolean;
  skid: boolean;
  /** Seconds spent pushing at a wall, or a block. */
  pushT: number;
  /** Pushing a loose block along, till this runs out (contact comes and goes). */
  shoveT: number;
  // Input
  /** The left/right key as it was latched, and which way along the surface it means. */
  key: number;
  keyDir: number;
  /** Which way input pushes now (-1, 0, 1: along the surface, or along the ground's level in the air). */
  want: number;
  // Timers, seconds left
  buffer: number;
  coyote: number;
  noSnap: number;
  lock: number;
  /** Speed lost against a wall, given back if it's gone at once. */
  keep: number;
  keepT: number;
  // In the air
  jumping: boolean;
  /** Thrown by something: the world's own gravity until it lands. */
  lofted: boolean;
  airT: number;
  /** Air input off for this long after leaving a wall or a ceiling. */
  calm: number;
  /** The wall beside us: its level direction away from it (-1, 1 along level), time since touched, and time slid. */
  wall: number;
  wallT: number;
  sliding: boolean;
  slideT: number;
  peel: number;
  // On a ledge
  lx: number;
  ly: number;
  lnx: number;
  lny: number;
  side: number;
  ledgeSeg: Seg | null;
  ledgeMover: boolean;
  /** Which moving thing it is (Mover.src, part). */
  ledgeSrc: string;
  ledgePart: number;
  ledgeT: number;
  climbT: number;
  fromX: number;
  fromY: number;
  // Checks
  goodX: number;
  goodY: number;
  good: boolean;
  kill: boolean;
  crush: boolean;
  /** The last thing that happened, when (ride time), and how hard (px/s). */
  ev: Ev;
  evT: number;
  evV: number;
  /** How many things have happened. */
  evN: number;
  /** Added up: how far it has hopped up (and down) kerbs, px. The drawing eases them. */
  hop: number;
}
