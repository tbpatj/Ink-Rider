import { centre, newPoint, oldCentre, type Ride } from './body';
import { frameOf } from './frame';
import { CLIPS } from '../character/anim/clips';
import { CH, CLIP_N, jointsOf, newJoints, newPose } from '../character/anim/pose';
import { RIDER, riderJoints, type Joints } from './rider';

/**
 * The ragdoll's joints, in the order they are added after the wheels (0-1)
 * and the head (2). The vehicle's frame, if it has one, comes after them.
 */
const RAG = ['sh', 'hip', 'kn', 'fn', 'kf', 'ff', 'en', 'hn', 'ef', 'hf'] as const;
type RagJoint = (typeof RAG)[number];

/** [radius, mass] of each ragdoll joint. */
const RAG_SIZE: Record<RagJoint, [number, number]> = {
  sh: [4, 1], hip: [5, 1], kn: [3.5, 0.7], fn: [3, 0.5], kf: [3.5, 0.7], ff: [3, 0.5],
  en: [3, 0.5], hn: [2.5, 0.35], ef: [3, 0.5], hf: [2.5, 0.35],
};

/** The pose a character is drawn in, for its ragdoll to start from (game/ride.ts knows it). */
export const characterPose: { of: (b: Ride) => { p: ArrayLike<number>; face: number } | null } = { of: () => null };

/** A character's joints as drawn, as a rider's; its head point goes to where the head is drawn. */
function runnerJoints(b: Ride): Joints {
  const [l, r, H] = b.pts, x = (l.x + r.x) / 2, y = (l.y + r.y) / 2, d = Math.hypot(H.x - x, H.y - y) || 1, now = characterPose.of(b);
  const p = newPose();
  p.set(now?.p ?? CLIPS.idle.data.subarray(0, CLIP_N));
  p[CH.squash] = 0; // bones keep their length
  const j = jointsOf(p, x, y, (H.x - x) / d, (H.y - y) / d, (now?.face ?? b.dir) < 0 ? -1 : 1, newJoints());
  const vx = H.x - H.ox, vy = H.y - H.oy;
  H.x = H.px = j.H.x; H.y = H.py = j.H.y; H.ox = H.x - vx; H.oy = H.y - vy;
  return { neck: j.neck, sh: j.sh, hip: j.hip, knees: [j.kneeN, j.kneeF], feet: [j.footN, j.footF], elbows: [j.elN, j.elF], hands: [j.handN, j.handF] };
}

/**
 * Crash: the rider comes off as a ragdoll. Every joint of the drawn pose
 * becomes a physics point (head, shoulders, hips, knees, feet, elbows, hands)
 * joined by stiff bones, plus soft ones that stop limbs folding flat. All of
 * it keeps the vehicle's speed and tumbles on its own.
 */
export function crash(b: Ride): void {
  b.crashed = true;
  b.crashes++;
  const rider = RIDER[b.v];
  if (!rider && !b.def.character) return; // only vehicles with a rider can crash
  const g = frameOf(b.pts, b.dir, b.def), H = b.pts[2];
  const J = rider ? riderJoints(g, H, rider(b.pts, g)) : runnerJoints(b);
  const at = { sh: J.sh, hip: J.hip, kn: J.knees[0], fn: J.feet[0], kf: J.knees[1], ff: J.feet[1],
               en: J.elbows[0], hn: J.hands[0], ef: J.elbows[1], hf: J.hands[1] };
  const v = centre(b.pts), o = oldCentre(b.pts);
  const vx = v.x - o.x, vy = v.y - o.y;
  H.kind = 'rag';
  H.ox = H.x - vx; H.oy = H.y - vy;
  b.sticks = b.sticks.filter((s) => s[0] !== 2 && s[1] !== 2);
  const idx: Record<RagJoint | 'head', number> = { head: 2 } as Record<RagJoint | 'head', number>;
  for (const k of RAG) {
    const p = at[k], [r, m] = RAG_SIZE[k];
    idx[k] = b.pts.length;
    b.pts.push(newPoint(idx[k], p.x, p.y, p.x - vx, p.y - vy, r, 1 / m, 'rag'));
  }
  const bone = (a: RagJoint | 'head', c: RagJoint | 'head', k = 1): void => {
    const A = b.pts[idx[a]], C = b.pts[idx[c]];
    b.sticks.push([idx[a], idx[c], Math.hypot(A.x - C.x, A.y - C.y), k]);
  };
  bone('head', 'sh'); bone('sh', 'hip'); bone('head', 'hip');
  bone('hip', 'kn'); bone('kn', 'fn'); bone('hip', 'kf'); bone('kf', 'ff');
  bone('sh', 'en'); bone('en', 'hn'); bone('sh', 'ef'); bone('ef', 'hf');
  const soft: [RagJoint, RagJoint][] = [['hip', 'fn'], ['hip', 'ff'], ['sh', 'hn'], ['sh', 'hf'], ['sh', 'kn'], ['sh', 'kf']];
  for (const [a, c] of soft) bone(a, c, 0.03);
  if (b.def.character) {
    // The two feet points have been carried by the body: now they're the ragdoll's own feet.
    b.sticks = b.sticks.filter((s) => s[0] !== 0 || s[1] !== 1);
    for (const [i, foot] of [[0, idx.fn], [1, idx.ff]]) {
      const p = b.pts[i], f = b.pts[foot];
      p.x = f.x; p.y = f.y; p.ox = f.ox; p.oy = f.oy; p.r = f.r; p.kind = 'rag'; p.foot = null;
      b.sticks.push([i, foot, 0, 1]);
    }
  }
  if (b.def.frame) { // point 13: the vehicle's frame, braced to both wheels
    const p = g.Q(...b.def.frame), [R, F] = b.pts, n = b.pts.length;
    b.pts.push(newPoint(n, p.x, p.y, p.x - (R.x - R.ox + F.x - F.ox) / 2, p.y - (R.y - R.oy + F.y - F.oy) / 2, 4, 1, 'body'));
    b.sticks.push([0, n, Math.hypot(R.x - p.x, R.y - p.y), 1], [1, n, Math.hypot(F.x - p.x, F.y - p.y), 1]);
  }
}

/** Face the other way. The caller makes sure the ride has not crashed. */
export function turnAround(ride: Ride): void {
  if (ride.def.swap) {
    // Put every point at its mirror image across the middle of the vehicle,
    // all moving with the vehicle's own speed (so nothing gets flung).
    const g = frameOf(ride.pts, ride.dir, ride.def), m0x = (ride.def.pts[0].x + ride.def.pts[1].x) / 2;
    const c = centre(ride.pts), old = oldCentre(ride.pts);
    const o = { x: c.x - old.x, y: c.y - old.y };
    ride.pts.forEach((p, i) => {
      const q = g.Q(2 * m0x - ride.def.pts[i].x, -ride.def.pts[i].y);
      p.x = q.x; p.y = q.y; p.ox = q.x - o.x; p.oy = q.y - o.y;
    });
    ride.dir = -ride.dir;
    return;
  }
  ride.dir = -ride.dir;
  if (!ride.def.mirror || !ride.def.crash) return;
  // Mirror the rider across the middle of the wheels, keeping their momentum,
  // and swap the springs that hold the head over the wheels. (Swapping only
  // the springs makes them fling the head across and tip the vehicle over.)
  const [R, F, H] = ride.pts, mx = (R.x + F.x) / 2, my = (R.y + F.y) / 2;
  const L = Math.hypot(F.x - R.x, F.y - R.y) || 1, ux = (F.x - R.x) / L, uy = (F.y - R.y) / L;
  const along = (H.x - mx) * ux + (H.y - my) * uy;
  H.x -= 2 * along * ux; H.y -= 2 * along * uy;
  H.ox -= 2 * along * ux; H.oy -= 2 * along * uy;
  const s = ride.sticks;
  [s[1][2], s[2][2]] = [s[2][2], s[1][2]];
}
