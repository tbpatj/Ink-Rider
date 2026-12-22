// The runner's animations, as key poses. A clip's keys are written by name
// over a base pose, then packed into one Float32Array each: CLIP_N numbers a
// key. Between keys it's a Catmull-Rom curve, so a few keys are enough.
//
// Cycles (walk, jog, sprint, crawl) are written for one leg and one arm over
// a whole cycle; the far side is the same half a cycle on, so the two always
// match. Time 0 of a cycle is the near foot coming down ahead.
import { CH, CLIP_N, standing } from './pose';

export interface Clip {
  /** Seconds once through (a cycle played by distance ignores it). */
  dur: number;
  loop: boolean;
  /** Key times, 0..1. */
  at: number[];
  data: Float32Array;
}

type Name = Exclude<keyof typeof CH, 'tailX' | 'tailY' | 'wave' | 'rootA' | 'rootY' | 'holdX' | 'holdY'>;
type Key = Partial<Record<Name, number>>;

/** Standing easy: what a key doesn't say. */
const BASE: Record<Name, number> = {
  lift: 0, hip: 16, free: 0, hang: 0, shift: 0, torso: 2, head: 0,
  thighN: 10, kneeN: 12, footN: 0, thighF: -8, kneeF: 6, footF: 0,
  armN: 8, elbowN: 18, armF: -6, elbowF: 22, spin: 0, squash: 0,
};
const NAMES = Object.keys(BASE) as Name[];

function clip(dur: number, loop: boolean, keys: [number, Key][], base: Key = {}): Clip {
  const data = new Float32Array(keys.length * CLIP_N);
  keys.forEach(([, k], i) => { for (const n of NAMES) data[i * CLIP_N + CH[n]] = k[n] ?? base[n] ?? BASE[n]; });
  // A planted key's hips are as high as its legs hold them.
  for (let i = 0; i < keys.length; i++) {
    const row = data.subarray(i * CLIP_N, (i + 1) * CLIP_N);
    if (!row[CH.free]) row[CH.hip] = standing(row) + row[CH.lift];
  }
  return { dur, loop, at: keys.map(([t]) => t), data };
}

/** Curve through p1 (u 0) and p2 (u 1), for keys not evenly spaced: slopes by time. */
const curve = (p0: number, p1: number, p2: number, p3: number, t0: number, t1: number, t2: number, t3: number, u: number): number => {
  const d = t2 - t1, m1 = t2 > t0 ? ((p2 - p0) / (t2 - t0)) * d : 0, m2 = t3 > t1 ? ((p3 - p1) / (t3 - t1)) * d : 0, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
};

/** The clip at t (0..1), added into `out` with `weight`. */
export function sample(c: Clip, t: number, out: Float32Array, weight = 1): void {
  const n = c.at.length;
  if (n === 1) { for (let k = 0; k < CLIP_N; k++) out[k] += c.data[k] * weight; return; }
  t = c.loop ? t - Math.floor(t) : t < 0 ? 0 : t > 1 ? 1 : t;
  let i = n - 1;
  while (i > 0 && c.at[i] > t) i--;
  // The keys round it. A loop's go on round (its first key again, a cycle later); a one-off's stop at its ends.
  const key = (q: number): number => (c.loop ? (q + n) % n : q < 0 ? 0 : q >= n ? n - 1 : q);
  const when = (q: number): number => (c.loop ? c.at[(q + n) % n] + (q < 0 ? -1 : q >= n ? 1 : 0) : c.at[key(q)]);
  const t1 = when(i), t2 = when(i + 1), u = t2 > t1 ? (t - t1) / (t2 - t1) : 0;
  const a = key(i - 1) * CLIP_N, b = key(i) * CLIP_N, d = key(i + 1) * CLIP_N, e = key(i + 2) * CLIP_N, t0 = when(i - 1), t3 = when(i + 2);
  for (let k = 0; k < CLIP_N; k++) out[k] += curve(c.data[a + k], c.data[b + k], c.data[d + k], c.data[e + k], t0, t1, t2, t3, u) * weight;
}

type Leg = [t: number, thigh: number, knee: number, foot: number];
type Arm = [t: number, arm: number, elbow: number];

/** A cycle from one leg, one arm and the body's own keys (which go twice a cycle). */
function gait(leg: Leg[], arm: Arm[], body: [number, Key][], base: Key): Clip {
  const N = 16, L = clipOf(leg.map(([t, thighN, kneeN, footN]) => [t, { thighN, kneeN, footN }])), A = clipOf(arm.map(([t, armN, elbowN]) => [t, { armN, elbowN }]));
  const B = clip(1, true, body, base), keys: [number, Key][] = [], buf = new Float32Array(CLIP_N);
  const get = (c: Clip, t: number, n: Name): number => { buf.fill(0); sample(c, t, buf); return buf[CH[n]]; };
  for (let i = 0; i < N; i++) {
    const t = i / N, k: Key = {};
    for (const n of NAMES) k[n] = get(B, t * 2, n);
    k.thighN = get(L, t, 'thighN'); k.kneeN = get(L, t, 'kneeN'); k.footN = get(L, t, 'footN');
    k.thighF = get(L, t + 0.5, 'thighN'); k.kneeF = get(L, t + 0.5, 'kneeN'); k.footF = get(L, t + 0.5, 'footN');
    k.armN = get(A, t, 'armN'); k.elbowN = get(A, t, 'elbowN');
    k.armF = get(A, t + 0.5, 'armN'); k.elbowF = get(A, t + 0.5, 'elbowN');
    keys.push([t, k]);
  }
  const c = clip(1, true, keys), was = keys.map((_, i) => c.data[i * CLIP_N + CH.hip]);
  // Smoothed round the cycle, so the hips don't tick as one foot takes over from the other.
  was.forEach((h, i) => { c.data[i * CLIP_N + CH.hip] = (was[(i + N - 1) % N] + 2 * h + was[(i + 1) % N]) / 4; });
  return c;
}
const clipOf = (keys: [number, Key][]): Clip => clip(1, true, keys);

/** Balled up, for rolls and flips. */
const TUCK: Key = { free: 1, shift: -12.5, torso: 66, head: 62, thighN: 128, kneeN: 138, footN: -14, thighF: 118, kneeF: 132, footF: -14, armN: 84, elbowN: 62, armF: 74, elbowF: 70 };
/** At ease: weight on the back foot, arms off the body. */
const EASY: Key = { torso: 4, head: -2, thighN: 14, kneeN: 18, thighF: -13, kneeF: 10, armN: 14, elbowN: 24, armF: -14, elbowF: 20 };
const AIR: Key = { free: 1, hip: 16 };

export const CLIPS = {
  idle: clip(2.6, true, [
    [0, EASY],
    [0.5, { ...EASY, torso: 6, head: -3, armN: 17, elbowN: 29, armF: -11, elbowF: 25, thighN: 16, kneeN: 22, kneeF: 14 }],
  ]),
  /** Bored: a look round, then a stretch. */
  fidget: clip(3.4, false, [
    [0, {}], [0.12, { head: -16, torso: -2 }], [0.26, { head: -14, torso: -2 }], [0.36, { head: 14, torso: 6 }], [0.48, { head: 12, torso: 6 }],
    [0.62, { torso: -10, head: -14, armN: 168, elbowN: 14, armF: -172, elbowF: 14, footN: -26, footF: -22, kneeN: 2, kneeF: 0, thighN: 4, thighF: -8 }],
    [0.78, { torso: -13, head: -16, armN: 176, elbowN: 4, armF: -178, elbowF: 6, footN: -32, footF: -28, kneeN: 2, kneeF: 0, thighN: 2, thighF: -8 }],
    [1, {}],
  ], EASY),
  walk: gait(
    [[0, 32, 5, 10], [0.12, 21, 16, -2], [0.3, -3, 8, 0], [0.5, -31, 10, -12], [0.62, -20, 48, -22], [0.76, 15, 60, -4], [0.9, 35, 24, 8]],
    [[0, -32, 14], [0.5, 34, 30]],
    [[0, { torso: 5, head: -2 }], [0.5, { torso: 6, head: -3 }]], {}),
  jog: gait(
    [[0, 34, 20, 4], [0.12, 16, 38, -4], [0.28, -14, 22, -6], [0.38, -32, 20, -34], [0.5, -26, 66, -34], [0.64, 12, 98, -20], [0.78, 46, 84, -4], [0.9, 46, 42, 6]],
    [[0, -46, 78], [0.5, 40, 92]],
    [[0, { lift: 0, torso: 13, head: -7 }], [0.35, { lift: 0, torso: 15, head: -8 }], [0.78, { lift: 4.5, torso: 14, head: -7 }]], {}),
  sprint: gait(
    [[0, 40, 24, 2], [0.07, 18, 40, -6], [0.15, -18, 22, -14], [0.23, -44, 18, -44], [0.36, -38, 72, -40], [0.54, 8, 122, -24], [0.71, 62, 112, -8], [0.87, 66, 56, 4]],
    [[0, -84, 45], [0.25, -14, 82], [0.5, 62, 84], [0.75, 0, 82]],
    [[0, { lift: 0, torso: 26, head: -15 }], [0.42, { lift: 0, torso: 29, head: -17 }], [0.74, { lift: 8, torso: 27, head: -15 }]], {}),
  skid: clip(0.24, true, [
    [0, { shift: -8, torso: -25, head: 15, thighN: 54, kneeN: 14, footN: 12, thighF: 24, kneeF: 62, footF: 8, armN: 66, elbowN: 26, armF: -74, elbowF: 34 }],
    [0.5, { shift: -8, torso: -28, head: 17, thighN: 55, kneeN: 16, footN: 10, thighF: 26, kneeF: 66, footF: 8, armN: 74, elbowN: 20, armF: -80, elbowF: 28 }],
  ]),
  /** Low: its head stays inside the crouched circle. */
  crouch: clip(2, true, [
    [0, { shift: -5, torso: 56, head: -26, thighN: 88, kneeN: 128, footN: 40, thighF: 62, kneeF: 124, footF: 30, armN: 34, elbowN: 34, armF: 12, elbowF: 40 }],
    [0.5, { shift: -5, torso: 59, head: -28, thighN: 90, kneeN: 131, footN: 41, thighF: 64, kneeF: 127, footF: 31, armN: 38, elbowN: 32, armF: 14, elbowF: 42 }],
  ]),
  crawl: gait(
    [[0, 96, 98, 2], [0.25, 78, 120, 42], [0.5, 50, 122, 40], [0.65, 52, 138, 20], [0.82, 88, 128, 6]],
    [[0, 6, 36], [0.5, 50, 30]],
    [[0, { shift: -4, torso: 60, head: -28 }], [0.5, { shift: -4, torso: 57, head: -26 }]], {}),
  /** Sat right down on the ground, leaning back on one hand: a leg out in front along it, the other knee up. */
  slide: clip(0.5, true, [
    [0, { shift: -3, torso: -58, head: 44, thighN: 89, kneeN: 4, footN: 2, thighF: 121, kneeF: 68, footF: -36, armN: -60, elbowN: 8, armF: 72, elbowF: 24 }],
    [0.5, { shift: -3, torso: -61, head: 46, thighN: 90, kneeN: 3, footN: -2, thighF: 124, kneeF: 72, footF: -36, armN: -58, elbowN: 6, armF: 80, elbowF: 20 }],
  ]),
  roll: clip(1, true, [[0, { ...TUCK, hip: 2 }]]),
  push: gait(
    [[0, 52, 50, 0], [0.3, 14, 34, 0], [0.55, -28, 10, -20], [0.75, 14, 66, -10]],
    [[0, 16, 80], [0.5, 24, 74]],
    [[0, { shift: -9, torso: 29, head: -12 }], [0.5, { shift: -8.5, torso: 32, head: -11 }]], {}),
  /** Off the ground, flat out. */
  launch: clip(1, true, [[0, { ...AIR, hip: 17, torso: 4, head: -10, thighN: 40, kneeN: 36, footN: -20, thighF: -34, kneeF: 6, footF: -48, armN: -36, elbowN: 24, armF: 165, elbowF: 12 }]]),
  rise: clip(1, true, [[0, { ...AIR, torso: 9, head: -10, thighN: 78, kneeN: 88, footN: -12, thighF: -26, kneeF: 24, footF: -38, armN: -58, elbowN: 42, armF: 142, elbowF: 22 }]]),
  apex: clip(1, true, [[0, { ...AIR, torso: 12, head: -4, thighN: 58, kneeN: 88, footN: -16, thighF: 6, kneeF: 68, footF: -28, armN: -78, elbowN: 26, armF: 96, elbowF: 22 }]]),
  fall: clip(1, true, [[0, { ...AIR, torso: 14, head: 6, thighN: 52, kneeN: 62, footN: -6, thighF: -30, kneeF: 46, footF: -24, armN: -128, elbowN: 18, armF: 136, elbowF: 18 }]]),
  flail: clip(0.42, true, [
    [0, { ...AIR, torso: 12, head: 8, thighN: 42, kneeN: 50, footN: -10, thighF: -26, kneeF: 48, footF: -20, armN: -104, elbowN: 24, armF: 168, elbowF: 20 }],
    [0.5, { ...AIR, torso: 6, head: 12, thighN: -10, kneeN: 40, footN: -20, thighF: 34, kneeF: 58, footF: -10, armN: -172, elbowN: 20, armF: 98, elbowF: 28 }],
  ]),
  /** Once over, tucked: a running jump, a wall jump, a throw. */
  flip: clip(0.46, false, [
    [0, { ...AIR, hip: 16, spin: 0, torso: 14, thighN: 74, kneeN: 86, thighF: -10, kneeF: 40, armN: 60, elbowN: 40, armF: 130, elbowF: 30 }],
    [0.22, { ...TUCK, hip: 16, spin: 62 }], [0.72, { ...TUCK, hip: 16, spin: 288 }],
    [1, { ...AIR, spin: 360, torso: 8, head: 4, thighN: 46, kneeN: 64, footN: -14, thighF: 0, kneeF: 50, footF: -24, armN: -92, elbowN: 24, armF: 108, elbowF: 22 }],
  ]),
  /** Sliding down, facing the wall: hands on it, soles braced against it and scraping, the body hung off it. */
  wall: clip(0.36, true, [
    [0, { free: 1, hip: 15, shift: -4.8, torso: -8, head: 20, thighN: 62, kneeN: 62, footN: 66, thighF: 28, kneeF: 2, footF: 44, armN: 116, elbowN: 14, armF: 42, elbowF: 72 }],
    [0.5, { free: 1, hip: 15.8, shift: -5.2, torso: -10, head: 21, thighN: 65, kneeN: 66, footN: 66, thighF: 31, kneeF: 6, footF: 44, armN: 119, elbowN: 9, armF: 44, elbowF: 70 }],
  ]),
  hang: clip(1.8, true, [
    [0, { free: 1, hang: 1, hip: 18.5, torso: 10, head: -16, thighN: 26, kneeN: 40, footN: -26, thighF: -6, kneeF: 16, footF: -30, armN: 168, elbowN: 10, armF: 158, elbowF: 22 }],
    [0.5, { free: 1, hang: 1, hip: 18, torso: 7, head: -13, thighN: 18, kneeN: 36, footN: -26, thighF: -14, kneeF: 20, footF: -30, armN: 172, elbowN: 8, armF: 162, elbowF: 20 }],
  ]),
  /** Up over an edge, in the controller's climbTime: pull, a knee up, stand. */
  climb: clip(0.28, false, [
    [0, { free: 1, hang: 1, hip: 18, torso: 8, head: -14, thighN: 20, kneeN: 30, footN: -20, thighF: -8, kneeF: 24, footF: -28, armN: 158, elbowN: 14, armF: 150, elbowF: 20 }],
    [0.4, { free: 1, hang: 1, hip: 14, torso: 24, head: -14, thighN: 76, kneeN: 92, footN: 0, thighF: -14, kneeF: 24, footF: -30, armN: 74, elbowN: 34, armF: 66, elbowF: 40 }],
    [0.75, { free: 1, hang: 0.4, hip: 13, shift: -4, torso: 40, head: -16, thighN: 96, kneeN: 104, footN: 6, thighF: -6, kneeF: 62, footF: -26, armN: 14, elbowN: 12, armF: 24, elbowF: 14 }],
    [1, { shift: -3, torso: 34, head: -14, thighN: 74, kneeN: 96, footN: 22, thighF: 20, kneeF: 62, footF: 26, armN: 6, elbowN: 26, armF: -14, elbowF: 34 }],
  ]),
  swim: clip(1.5, true, [
    [0, { free: 1, hip: 16, torso: 44, head: -20, thighN: 20, kneeN: 64, footN: -30, thighF: 34, kneeF: 80, footF: -30, armN: 96, elbowN: 44, armF: 84, elbowF: 50 }],
    [0.35, { free: 1, hip: 18, torso: 52, head: -26, thighN: -34, kneeN: 14, footN: -42, thighF: -18, kneeF: 18, footF: -42, armN: 146, elbowN: 6, armF: 134, elbowF: 8 }],
    [0.65, { free: 1, hip: 17, torso: 48, head: -22, thighN: -24, kneeN: 24, footN: -40, thighF: -6, kneeF: 34, footF: -40, armN: 34, elbowN: 12, armF: 24, elbowF: 16 }],
  ]),
} satisfies Record<string, Clip>;
export type ClipName = keyof typeof CLIPS;

/** Added on by how hard it landed: down through the knees. */
export const BEND = new Float32Array(CLIP_N);
for (const [n, v] of Object.entries({ torso: 26, head: -8, thighN: 42, kneeN: 78, footN: 18, thighF: 44, kneeF: 74, footF: 18, armN: -34, elbowN: 10, armF: 40, elbowF: 6 })) BEND[CH[n as Name]] = v;
{
  const easy = CLIPS.idle.data.subarray(0, CLIP_N), down = easy.map((v, i) => v + BEND[i]);
  BEND[CH.hip] = standing(down) - standing(easy);
}
