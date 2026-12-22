// The runner's animations (src/character/anim/), without a screen.
import { expect, flat, line, on, type Sim } from './lib';
import { crash } from '../../src/physics/crash';
import { DT as SIM_DT } from '../../src/physics/constants';
import { Animator, stride } from '../../src/character/anim/animator';
import { CLIPS } from '../../src/character/anim/clips';
import { bodyAt, lookOf, lookWire, readLook, STATES, STILL, type Look } from '../../src/character/anim/look';
import { CH, CLIP_N, jointsOf, newJoints, SOLE } from '../../src/character/anim/pose';
import { rng } from '../playground/course';

const at = { x: 0, y: 0, ux: 0, uy: -1 }, DT = 1 / 60;
const play = (l: Partial<Look>, t: number, a = new Animator()): Animator => { for (let i = 0; i < t / DT; i++) a.step({ ...STILL, ...l }, 1, at, DT); return a; };

export const tests: Record<string, () => string | void> = {
  'clips are whole, and nothing bends the wrong way'() {
    for (const [name, c] of Object.entries(CLIPS)) for (let i = 0; i < c.data.length; i++) {
      expect(Number.isFinite(c.data[i]), `numbers in ${name}`);
      if ([CH.kneeN, CH.kneeF, CH.elbowN, CH.elbowF].includes((i % CLIP_N) as never)) expect(c.data[i] >= -5 && c.data[i] < 150, `a joint that can bend so: ${name} ${i % CLIP_N} ${c.data[i]}`);
    }
  },
  'feet stay on the ground, not under it'() {
    for (const v of [0, 60, 120, 200, 360, 520, 660, 900, 1300]) {
      const a = play({ fwd: v }, 0.5), j = newJoints();
      let low = 99, high = -99;
      for (let i = 0; i < 90; i++) {
        a.step({ ...STILL, fwd: v }, 1, at, DT); jointsOf(a.pose, 0, 0, 0, -1, 1, j);
        const sole = -Math.max(j.footN.y, j.footF.y, j.toeN.y, j.toeF.y) - SOLE - 1.5; // over the line
        low = Math.min(low, sole); high = Math.max(high, sole);
      }
      expect(low > -1, `no foot under the line at ${v}: ${low.toFixed(1)}`); expect(high < (v > 150 ? 10 : 2.5), `not floating at ${v}: ${high.toFixed(1)}`);
    }
  },
  'a foot on the ground hardly slips'() {
    const out: string[] = [];
    for (const v of [80, 120, 240, 360, 660]) {
      const a = play({ fwd: v }, 0.5), j = newJoints();
      let px = 0, slip = 0, n = 0, on = false;
      for (let i = 0; i < 480; i++) {
        a.step({ ...STILL, fwd: v }, 1, at, 1 / 240); jointsOf(a.pose, 0, 0, 0, -1, 1, j);
        const down = -j.footN.y < SOLE + 2.6;
        if (down && on) { slip += Math.abs(j.footN.x - px + v / 240); n++; }
        on = down; px = j.footN.x;
      }
      const share = slip / ((n * v) / 240);
      out.push(`${v}: ${(share * 100).toFixed(0)}%`);
      expect(share < 0.4, `little slip, got ${out.join(', ')}`);
    }
    return out.join(', ');
  },
  'nothing pops: random things one after another'() {
    const r = rng(5), a = new Animator(), j = newJoints(), prev = newJoints(), flat = new Float32Array(a.pose.length);
    let worst = 0, where = '', n = 0, fwd = 0, up = 0, turn = 0, most = 0, ev: Look['ev'] = '', shown = '';
    let st = 'loco' as Look['st'], was = st;
    for (let i = 0; i < 12000; i++) {
      if (r() < 0.06) {
        const to = STATES[Math.floor(r() * STATES.length)];
        was = st; st = (to === 'climb' && st !== 'hang') || (to === 'hang' && st !== 'air') ? 'air' : to;
        fwd = st === 'loco' || st === 'air' ? r() * 700 : st === 'crouch' && r() < 0.5 ? 0 : 200; up = st === 'air' ? r() * 1200 - 800 : 0; n = (n + 1) & 255;
        ev = st === 'air' ? (was === 'wall' ? 'walljump' : 'jump') : st === 'hang' ? 'grab' : was === 'air' ? 'land' : '';
      }
      a.step({ ...STILL, st, fwd, up, n, ev, v: 700 }, 1, at, DT);
      // Turning over and the pose, each on its own: neither may jump.
      flat.set(a.pose); const now = flat[CH.spin] + flat[CH.rootA]; flat[CH.spin] = flat[CH.rootA] = 0;
      jointsOf(flat, 0, 0, 0, -1, 1, j);
      if (i) {
        const by = Math.abs(((now - turn + 540) % 360 + 360) % 360 - 180);
        if (by > most) { most = by; shown = `${by.toFixed(0)}° a frame, ${was} to ${st}`; }
        for (const k of ['H', 'hip', 'kneeN', 'kneeF', 'handN', 'handF', 'footN', 'footF'] as const) {
          const d = Math.hypot(j[k].x - prev[k].x, j[k].y - prev[k].y) * (k === 'H' || k === 'hip' ? 2 : 1);
          if (d > worst) { worst = d; where = `${k} ${d.toFixed(1)} px (head and hips count twice), ${was} to ${st}`; }
        }
      }
      turn = now;
      for (const k of Object.keys(j) as (keyof typeof j)[]) { prev[k].x = j[k].x; prev[k].y = j[k].y; }
    }
    expect(worst < 26, `no pop, worst: ${where}`); expect(most < 40, `no jump in the turn, worst: ${shown}`);
    return `${where}; ${shown}`;
  },
  'slow frames do not throw it'() {
    const a = new Animator();
    for (let i = 0; i < 400; i++) { a.step({ ...STILL, fwd: 200, n: i & 255, ev: 'land', v: 2000 }, 1, at, 0.1); expect(a.pose.every((v) => Number.isFinite(v) && Math.abs(v) < 400), `sane numbers at ${i}`); }
  },
  'a flip cut off goes on forwards to upright'() {
    const a = play({ fwd: 600 }, 0.3);
    let last = 0, most = 0;
    const go = (l: Partial<Look>, t: number): void => { for (let i = 0; i < t / DT; i++) { a.step({ ...STILL, n: 1, ev: 'jump', ...l }, 1, at, DT); const s = a.pose[CH.spin]; if (s) expect(s >= last - 0.01, `turning on, ${last.toFixed(0)} to ${s.toFixed(0)}`); last = s; most = Math.max(most, s); } };
    go({ st: 'air', fwd: 600, up: 500 }, 0.2); go({ fwd: 600, n: 2, ev: 'land', v: 500 }, 0.5);
    expect(most > 250, `most of the way over, ${most.toFixed(0)}`); expect(last === 0, 'upright at the end');
  },
  'looks survive the wire, nonsense does not'() {
    const l: Look = { st: 'wall', fwd: -230, up: -410, slope: 12, n: 200, ev: 'walljump', v: 660, hop: 0, frozen: false };
    expect(JSON.stringify(readLook(lookWire(l))) === JSON.stringify(l), 'the same back');
    for (const bad of [null, 3, [], [99, 0, 0, 0, 0, 0, 0, 0], [0, 'x', 0, 0, 0, 0, 0, 0], [0, NaN, 0, 0, 0, 0, 0, 0], [0.5, 0, 0, 0, 0, 0, 0, 0]]) expect(readLook(bad) === null, `null for ${JSON.stringify(bad)}`);
  },
  'cheap: 10,000 frames'() {
    const a = new Animator(), j = newJoints(), t0 = performance.now();
    for (let i = 0; i < 10000; i++) { a.step({ ...STILL, fwd: 300 + (i % 400) }, 1, at, DT); jointsOf(a.pose, 0, 0, 0, -1, 1, j); }
    const ms = performance.now() - t0; expect(ms < 200, `under 200 ms, took ${ms.toFixed(0)}`);
    return `${ms.toFixed(0)} ms, ${((ms / 10000) * 1000).toFixed(1)} µs a frame`;
  },
  'cadence stays human'() { for (let v = 20; v < 1700; v += 20) expect(v / stride(v) <= 4.51, `at most 4.5 cycles a second at ${v}`); },
  'follows a real run without a NaN'() {
    const s = on('wobble').run('.', 0.2), a = new Animator(), place = { ...at }, l = { ...STILL };
    let i = 0; s.run('r', 6, (_r, b) => { if (i++ % 4 === 0) a.step(lookOf(b, l), b.dir, bodyAt(b.pts, place), 4 / 240); expect(a.pose.every(Number.isFinite), 'numbers'); });
  },
  'rising into a wall it faces it, and a leap off one always goes over'() {
    let over = 0, n = 0, faced = 0;
    for (const way of ['r', 'l']) for (let wait = 0; wait < 8; wait++) {
      const wall = way === 'r' ? 60 : -60, s = flat([...line([[-400, 0], [400, 0]]), ...line([[wall, 0], [wall, -900]])]);
      const away = way === 'r' ? 'l' : 'r', a = new Animator(), place = { ...at }, l = { ...STILL };
      let i = 0, spun = 0, seen = false;
      const draw = (_s: unknown, b: Sim['b']): void => {
        if (i++ % 4) return;
        a.step(lookOf(b, l), b.dir, bodyAt(b.pts, place), 4 / 240); spun = Math.max(spun, a.pose[CH.spin]);
        if (l.st === 'push' && l.up > 60) { seen = true; expect(b.dir === Math.sign(wall), 'facing the wall as it goes up it'); }
      };
      s.run('.', 0.1, draw).run(away, 0.06, draw).jump(way, 0.42 + wait * 0.013, draw); // facing away as it jumps
      if (seen) faced++;
      spun = 0; s.jump(way, 0.5, draw); // pressing into the wall as it leaps
      n++; if (spun > 200) over++;
    }
    expect(faced > 8, `it scrambled, ${faced} of ${n}`); expect(over === n, `over every time, ${over} of ${n}`);
    return `${over} of ${n} over`;
  },
  'crashing, it comes off its feet in one piece and lands on the ground'() {
    const out: string[] = [];
    for (const v of [0, 300, 900]) {
      const s = flat(line([[-400, 0], [6000, 0]]));
      s.run('.', 0.2);
      const u = s.b; for (const p of u.pts) { p.ox = p.x - v * SIM_DT; p.oy = p.y + 200 * SIM_DT; }
      crash(u);
      expect(u.pts.length === 13 && u.pts.every((p) => Number.isFinite(p.x + p.y)), 'thirteen joints');
      const first = u.pts.map((p) => ({ x: p.x, y: p.y }));
      s.run('.', 1 / 60);
      const jump = Math.max(...u.pts.map((p, i) => Math.hypot(p.x - first[i].x, p.y - first[i].y)));
      expect(jump < 12 + v / 40, `it starts from the pose, moved ${jump.toFixed(1)} px in a frame`);
      s.run('.', 3);
      const hip = u.pts[4], head = u.pts[2], long = Math.max(...u.pts.map((p) => Math.hypot(p.x - hip.x, p.y - hip.y)));
      expect(long < 45, `still in one piece, ${long.toFixed(0)} px long`);
      expect(u.pts.every((p) => p.y < 2), `on the ground, lowest ${Math.max(...u.pts.map((p) => p.y)).toFixed(1)}`);
      expect(head.y > -45, 'come to rest');
      out.push(`${v}: ${jump.toFixed(1)} px, head ends ${(-head.y).toFixed(0)} up`);
    }
    return out.join('; ');
  },
};
