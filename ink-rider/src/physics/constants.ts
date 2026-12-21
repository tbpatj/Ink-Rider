// Units are pixels and seconds; 50 px is a metre, as in the old version.

/** Fixed physics step. */
export const DT = 1 / 240;
/** Gravity. */
export const G = 1000;
/** Speed limit for any point. */
export const MAX_V = 2400;
/** Air drag per step. */
export const AIR = 0.99996;
/** Constraint and collision passes per step. */
export const ITER = 4;
/** Rolling resistance per step. */
export const ROLL = 0.99996;
/** Friction for anything that is not a wheel. */
export const RUB = 0.08;
/** Friction for sled runners and hover pads that touch a line. */
export const SLIDE = 0.0004;
/** Restitution off normal lines. */
export const BOUNCE = 0.02;
/** Fastest a lean can spin the vehicle, rad/s. */
export const MAX_SPIN = 7.5;
/**
 * Damping on the soft springs (rider over wheels, truck suspension), per
 * second: how fast they stop stretching and squashing. Higher settles a bump
 * sooner instead of bouncing the wheels back off it.
 */
export const SPRING_DAMP = 18;
/**
 * Rotational drag on the whole vehicle, per second: the share of its spin
 * (about its centre of mass) lost, so a bump doesn't tip it as far. Not while
 * crashed.
 */
export const SPIN_DRAG = 1.6;
/**
 * Hill power: while the gas is held, the driven wheels also push against this
 * share of gravity's pull down the slope they're on (0 none, 1 a hill feels
 * flat). It grows smoothly with the slope and adds nothing on the flat, so
 * the start doesn't get any punchier, and it still stops at top speed. It
 * stops growing past HILL_ASSIST_MAX (sine of the slope, 0.5 = 30 degrees), so
 * steep ramps and walls still stall you.
 */
export const HILL_ASSIST = 0.55;
export const HILL_ASSIST_MAX = 0.5;
/**
 * Hill power only while every wheel touched something, or every hover pad was
 * within hover height of ground beneath it (not a wall), within this many
 * seconds: none in a wheelie, where it would tip the vehicle further over,
 * but small wheels that chatter on a slope keep it.
 */
export const HILL_TOUCH_T = 0.1;

// Special lines.
export const BOOST = 2200;
export const STICK = 2600;
export const STICK_REACH = 10;
export const BOUNCY = 1;
export const POP = 450;
/** Honey: share of the speed along it lost per step (about 76% a second while on it)... */
export const HONEY = 0.006;
/** ...and a hard drag above this speed (px/s), so the motor can't push through it. */
export const HONEY_TOP = 160;
/**
 * On something moving, share of the speed along it (relative to it) lost per
 * step: about 30% a second, so you keep your momentum landing on or riding
 * off one...
 */
export const GRIP = 0.0015;
/**
 * ...plus a steady pull to its speed, px/s²: crossing one fast hardly feels
 * it, but at rest on one it takes you along within half a second instead
 * of sliding out from under you. Off while you hold the gas.
 */
export const GRIP_PULL = 220;
/**
 * On a conveyor belt, the pull to its speed is at least this share of the
 * belt's speed per second: a fast belt takes you along within ~0.3 s.
 */
export const BELT_GRIP = 3.5;
/** Trap lines give way this long after a ride first touches them, seconds. */
export const TRAP_DELAY = 0.5;
/** ...and are back this long after giving way, seconds (for everyone: traps are shared). */
export const TRAP_BACK = 4;

/** 50 px is a metre: px/step to km/h. */
export const PX_PER_METRE = 50;
