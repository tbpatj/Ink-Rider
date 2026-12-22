// Every number of how the runner moves: px, seconds, degrees. One object, so
// the playground's sliders can change them live (dev/playground).
export const TUNE = {
  // Running
  /** Quick start: up to this speed... */
  jog: 360,
  jogAccel: 2000,
  /** ...then it builds up to this. */
  run: 660,
  runAccel: 520,
  /** Turning round at speed (a skid), and letting go. */
  skid: 2800,
  friction: 1000,
  /** Faster than `run` (a hill, a boost): speed lost holding on, and letting go. */
  overHold: 90,
  overIdle: 450,
  /** The fastest anything takes you along the ground, and the fastest a slope does, on your feet and sliding. */
  maxRun: 1700,
  slopeCap: 1200,
  slideCap: 1500,
  // Slopes, shares of gravity along them
  slopeUp: 0.75,
  slopeDown: 1.1,
  slideUp: 0.6,
  slideDown: 1.4,
  /** Climbing: your own push fades from all of it at climb0 degrees to climbAccel at climb1. */
  climb0: 50,
  climb1: 75,
  climbAccel: 260,
  /** Steeper than this and slower than gripSpeed, your feet slip; past fallAngle you drop off. */
  slipAngle: 50,
  fallAngle: 100,
  gripSpeed: 230,
  /** How hard your feet hold on over a crest, px/s² on top of gravity: more and you fly off fewer. */
  adhesion: 5200,
  // Down: crouch, slide, roll
  crawl: 130,
  slideMin: 230,
  slideEnd: 120,
  slideFriction: 260,
  slideSlope: 14,
  rollMin: 520,
  // Jumping (SebLague: a height and a time to the top)
  jump: 800,
  gravity: 2,
  /** Let go early: gravity times this while still rising. */
  cut: 2.2,
  /** Hanging a moment at the top while held. */
  apex: 0.55,
  apexSpeed: 80,
  fallCap: 1150,
  fastFall: 1400,
  coyote: 0.1,
  buffer: 0.12,
  /** After a jump, how long nothing pulls you back down to the ground. */
  noSnap: 0.08,
  // In the air
  airAccel: 1500,
  airTurn: 2300,
  airSpeed: 560,
  airDrag: 500,
  /** Without gravity, the speed a tapped jump floats off at (a held one keeps all of `jump`). */
  floatTap: 540,
  swim: 320,
  swimAccel: 500,
  // Walls (SebLague's three jumps, as shares of `jump`)
  slide0: 90,
  slide1: 260,
  slideEase: 0.8,
  wallClimbX: 0.375,
  wallClimbY: 0.8,
  wallOffX: 0.425,
  wallOffY: 0.525,
  wallLeapX: 0.85,
  wallLeapY: 0.85,
  wallLock: 0.14,
  wallStick: 0.2,
  wallCoyote: 0.1,
  // Ledges
  ledgeAgain: 0.25,
  climbTime: 0.28,
  climbRun: 250,
};
