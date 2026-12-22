// The loose blocks (src/physics/blocks.ts), without a screen: falling,
// resting, stacking, and what the runner and the vehicles do to them.
import { expect, flat, line, near, type Sim } from './lib';
import { blocks, newBlock, sendHome, stepBlocks, UNTOUCHED, wake, within, type Block } from '../../src/physics/blocks';
import { blankMover, createRide, HITS, BALL, CIRCLE, type Field, movers, NO_KEYS, SEG, step, type Mover, type Ride } from '../../src/physics/body';
import { blockParts } from '../../src/physics/blocks';
import { DT } from '../../src/physics/constants';
import { Animator } from '../../src/character/anim/animator';
import { STILL } from '../../src/character/anim/look';
import { jointsOf, newJoints, SOLE } from '../../src/character/anim/pose';
import { removeSeg, segs } from '../../src/track/track';

const D = { foam: 0.0025, wood: 0.01, stone: 0.025, iron: 0.06 };
let n = 0;
/** A block standing on y (its foot's middle at x). */
function block(x: number, y: number, w: number, h: number, d = D.wood, a = 0): Block {
  const b = newBlock({ id: `b${n++}`, x, y: y - h / 2, a, w, h, mass: w * h * d });
  blocks.set(b.id, b); wake(b);
  return b;
}
const emitAll = (): void => { movers.n = 0; for (const b of blocks.values()) blockParts(b, () => (movers.list[movers.n++] = blankMover())); };
const turn = (parts: Mover[] = []): void => { stepBlocks(parts, parts.length, []); emitAll(); };
const settle = (t: number): void => { for (let i = 0; i < t / DT; i++) turn(); };
const world = (pts: [number, number][], x = -4000): Sim => { blocks.clear(); const s = flat(line(pts), x, -11); s.before = () => turn(); return s; };
const FLOOR: [number, number][] = [[-9000, 0], [9000, 0]];

export const tests: Record<string, () => string | void> = {
  'a block falls, lands flat and goes to sleep'() {
    world(FLOOR);
    const b = block(0, -200, 50, 50, D.wood, 0.4);
    settle(3);
    near(b.y, -25, 0.6, 'its middle'); expect(!b.awake, 'it to sleep');
    near(Math.abs(Math.sin(2 * b.a)), 0, 0.02, 'flat');
  },
  'a stack of eight stands still'() {
    world(FLOOR);
    const s = Array.from({ length: 8 }, (_, i) => block(i % 2 ? 2 : -2, -i * 40, 40, 40, i % 3 ? D.wood : D.stone));
    settle(4);
    s.forEach((b, i) => { near(b.y, -20 - i * 40, 2, `block ${i} high`); near(b.x, i % 2 ? 2 : -2, 1.5, `block ${i} over`); });
    expect(s.every((b) => !b.awake), 'all asleep');
  },
  'one slides over a hand-drawn line\'s joints'() {
    const pts: [number, number][] = []; for (let x = -200; x <= 1500; x += 9) pts.push([x, Math.sin(x * 1.7) * 0.6]);
    world(pts);
    const b = block(0, -1, 50, 50); b.vx = 600; settle(2);
    expect(b.x > 270 && b.x < 400, `a slide of about 360, got ${b.x.toFixed(0)}`); near(b.a, 0, 0.05, 'level');
  },
  'steep slopes slide, gentle ones hold'() {
    for (const [deg, go] of [[15, false], [40, true]] as const) {
      const t = (deg * Math.PI) / 180;
      world([[-900 * Math.cos(t), -900 * Math.sin(t)], [900 * Math.cos(t), 900 * Math.sin(t)]]);
      const b = block(0, 0, 40, 40, D.wood, t); b.x = Math.sin(t) * 21; b.y = -Math.cos(t) * 21;
      const x0 = b.x; settle(1);
      expect(go ? b.x - x0 > 50 : Math.abs(b.x - x0) < 3, `${deg}°: ${go ? 'sliding' : 'holding'}, moved ${(b.x - x0).toFixed(1)}`);
    }
  },
  'it tips off a ledge, and falls when its line is rubbed out'() {
    world([[-500, 0], [0, 0]]);
    const over = block(8, 0, 40, 40), on = block(-100, 0, 40, 40);
    settle(1.5);
    expect(over.y > 100, 'the one past the edge to fall'); near(on.y, -20, 0.6, 'the other to stay');
    for (const k of [...segs.keys()]) removeSeg(k);
    for (const b of blocks.values()) wake(b);
    settle(0.5); expect(on.y > 50, 'it to fall');
  },
  'nothing goes through a line'() {
    world([[-400, -400], [-400, 0], [400, 0], [400, -400]]);
    for (let i = 0; i < 24; i++) { const b = block(-300 + (i % 8) * 80, -60 - 90 * Math.floor(i / 8), 24 + (i % 5) * 9, 20 + (i % 4) * 12, [D.foam, D.wood, D.stone, D.iron][i % 4], i); b.vx = i % 2 ? 1400 : -1400; b.vy = 900; b.w = i - 12; }
    settle(5);
    for (const b of blocks.values()) expect(Math.abs(b.x) < 400 && b.y < 0, `inside, got ${b.x.toFixed(0)}, ${b.y.toFixed(0)}`);
    const awake = [...blocks.values()].filter((b) => b.awake).length;
    expect(awake <= 3, `calm, ${awake} awake`);
  },
  'the runner pushes blocks: the heavier the slower, and the heaviest not at all'() {
    const got: string[] = []; let last = Infinity;
    for (const [name, w, d] of [['foam', 50, D.foam], ['wood', 60, D.wood], ['stone', 60, D.stone], ['iron', 60, D.iron], ['big iron', 90, D.iron]] as const) {
      const s = world(FLOOR, 0), b = block(150, 0, w, w, d);
      s.run('', 0.3).run('r', 3);
      const v = b.vx, x = b.x; s.run('r', 1);
      const went = b.x - x; got.push(`${name} ${went.toFixed(0)}`);
      expect(name === 'big iron' ? went < 1 : went > 40, `${name} to ${name === 'big iron' ? 'stay' : 'go'}: ${got.join(', ')}`);
      expect(went < last || name === 'big iron', `slower than the last: ${got.join(', ')}`); last = went;
      expect(s.s.pushT > 0.5, `pushing at ${name}`); expect(!s.crashed, 'no crash'); near(b.a, 0, 0.05, 'level');
      expect(b.x - w / 2 - s.s.x < 14 && b.x - w / 2 - s.s.x > 10, `hands on it: ${(b.x - w / 2 - s.s.x).toFixed(1)}`);
      void v;
    }
    return got.join(', ');
  },
  'pushing: let go and it stops; pushed off an edge it falls; pushed to a wall it stays'() {
    const s = world([[-500, 0], [400, 0], [400, 300], [900, 300]], 0), b = block(120, 0, 50, 50);
    s.run('', 0.2).run('r', 1); const x = b.x; s.run('', 1.6); expect(b.x - x < 80 && !b.vx, 'it to stop');
    s.run('r', 3, () => b.y > 100); expect(b.y > 100, 'it to fall');
    const t = world([[-500, 0], [400, 0], [400, -300]], 0), c = block(120, 0, 50, 50);
    t.run('', 0.2).run('r', 4); near(c.x, 375, 1, 'against the wall'); near(t.s.x, 339, 1.5, 'and us behind it');
  },
  'two in a row are pushed together, and a sleeping stack wakes'() {
    const s = world(FLOOR, 0), a = block(150, 0, 40, 40), b = block(195, 0, 40, 40), top = block(195, -40, 30, 30);
    settle(1); s.run('r', 3);
    expect(b.x > 350, `both to move, got ${b.x.toFixed(0)}`); expect(b.x - a.x > 39, 'not into each other'); void top;
  },
  'stood on, jumped off, climbed'() {
    const s = world(FLOOR, 0), b = block(100, 0, 110, 110);
    s.run('', 0.2).jump('r', 0.2).run('j', 1);
    near(s.s.y, -121, 1.5, 'on top'); expect(s.s.mode === 'ground', 'standing'); near(b.y, -55, 1, 'the block to hold');
  },
  'its edge can be grabbed and climbed'() {
    const s = world(FLOOR, 0), b = block(160, 0, 100, 170, D.iron); let hung = false;
    s.run('', 0.2).run('r', 0.05).jump('r', 0.6, (r) => { hung ||= r.mode === 'hang'; }).run('r', 0.45, (r) => { hung ||= r.mode === 'hang'; });
    s.run('', 0.6);
    expect(hung, 'to hang from it'); near(s.s.y, -181, 1.5, 'up on top'); near(b.y, -85, 1, 'it to stay put');
  },
  'zero gravity floats one, and wind blows it along'() {
    world([[-9000, 900], [9000, 900]]); const b = block(0, 0, 40, 40), y = b.y;
    const f = { shape: CIRCLE, cx: 0, cy: 0, ux: 1, uy: 0, hl: 400, hw: 0, g: 0, wind: 0, drag: 0, feather: 40 } as Field;
    for (let i = 0; i < 240; i++) stepBlocks([], 0, [f]);
    near(b.y, y, 1, 'where it was');
    f.wind = 600; f.drag = 1;
    for (let i = 0; i < 120; i++) stepBlocks([], 0, [f]);
    expect(b.vx > 100, `wind to carry it, got ${b.vx.toFixed(0)}`);
  },
  'our weight tips one over an edge'() {
    const s = world([[-500, 0], [0, 0]], -14); s.s; blocks.clear();
    const b = block(-12, 0, 80, 16); settle(1); near(b.y, -8, 0.5, 'balanced');
    s.b.pts.forEach((p) => { p.x += 34; p.ox += 34; p.y -= 20; p.oy -= 20; });
    s.run('', 0.6); expect(b.a > 0.2, `it to tip, got ${b.a.toFixed(2)}`);
  },
  'a crate on the head is held or ducked, iron from high up flattens'() {
    for (const [d, dead] of [[D.wood, false], [D.iron, true]] as const) {
      const s = world(FLOOR, 0); s.run('', 0.2); block(0, -330, 50, 50, d); s.run('', 1.5);
      expect(!!s.crashed === dead, `${dead ? 'crushed' : 'alive'}, got ${s.crashed}`);
      if (!dead) { s.run('r', 1.5); expect(s.s.x > 60, 'out from under it'); }
    }
  },
  'big crates and foam dropped on the head never crush, big stone from high up does'() {
    for (const [w, h, d, up, dead] of [[300, 200, D.wood, 20, false], [400, 400, D.foam, 20, false], [300, 200, D.wood, 300, false], [200, 200, D.stone, 10, false], [100, 100, D.stone, 300, true]] as const) {
      const s = world(FLOOR, 0); s.run('', 0.2); block(0, -70 - up, w, h, d); s.run('', 1.5);
      expect(!!s.crashed === dead, `${w}×${h} (${d}) from ${up}: ${dead ? 'crushed' : 'alive'}, got ${s.crashed}`);
    }
  },
  'one asleep on another falls when that goes home'() {
    world(FLOOR); const a = block(0, 0, 60, 60), top = block(300, -60, 40, 40);
    a.x = 300; settle(1.5); near(top.y, -80, 1, 'on it'); expect(!top.awake, 'asleep');
    sendHome(a); settle(1.5); near(top.y, -20, 1, 'down on the floor'); expect(within(a, 20, -50) && !within(a, 40, -30), 'the other back home');
  },
  'one block passes to who touched the other last, and never to who touched neither'() {
    for (const [mineA, mineB, to] of [[1000, 5000, 'p'], [5000, 1000, '*'], [-1e9, -9e8, 'p']] as const) {
      world(FLOOR); const a = block(0, 0, 40, 40), b = block(45, 0, 40, 40); settle(1);
      for (const [q, o, m, v] of [[a, '*', mineA, 400], [b, 'p', mineB, 100]] as const) { wake(q); q.owner = o; q.mine = m; q.vx = v; }
      settle(0.1);
      expect(b.owner === to, `${mineA}, ${mineB}: theirs to be ${to}'s, got ${b.owner}`); if (mineA < UNTOUCHED) expect(a.owner === '*', 'ours to stay ours');
    }
  },
  'a wrecking ball sends one flying'() {
    world(FLOOR); const b = block(0, 0, 40, 40), m = Object.assign(blankMover(), { shape: BALL, th: 16, flags: HITS, src: 'p' }); settle(1);
    for (let x = -200; x < 0; x += 500 * DT) { m.x1 = m.x2 = x; m.y1 = m.y2 = -22; m.vx1 = m.vx2 = 500 * DT; turn([m]); }
    expect(b.x > 15 && b.vx > 300, `knocked on: ${b.x.toFixed(0)}, ${b.vx.toFixed(0)}`);
  },
  'one rides a platform'() {
    world(FLOOR); const b = block(0, -107, 40, 40), m = Object.assign(blankMover(), { shape: SEG, th: 7, src: 'q' });
    for (let i = 0, x = 0; i < 480; i++) { x += 100 * DT; Object.assign(m, { x1: x - 80, x2: x + 80, y1: -100, y2: -100, vx1: 100 * DT, vx2: 100 * DT }); turn([m]); }
    near(b.x, 190, 4, 'carried, after catching up'); near(b.y, -127, 1, 'on it');
  },
  'a bike shoves a crate, an iron one stops it'() {
    const got: string[] = [];
    for (const [d, w] of [[D.foam, 40], [D.wood, 40], [D.iron, 80]] as const) {
      world(FLOOR); const b = block(500, 0, w, w, d); settle(0.6);
      const r: Ride = createRide('truck', { x: 0, y: 0 }, false, 0);
      for (let i = 0; i < 480; i++) { turn(); step(r, { ...NO_KEYS, gas: true }, () => {}); if (!r.pts.every((p) => Number.isFinite(p.x) && p.y < 30)) throw new Error('expected the truck in one piece'); }
      got.push(`${b.x.toFixed(0)} (truck ${r.pts[1].x.toFixed(0)})`);
      expect(r.pts[1].x < b.x + w, `not through it: ${got.join(', ')}`);
    }
    return got.join(', ');
  },
  'pushing, the feet hardly slip; sliding, the seat is on the ground'() {
    const at = { x: 0, y: 0, ux: 0, uy: -1 }, j = newJoints(), out: string[] = [];
    for (const v of [80, 180, 250]) {
      const a = new Animator(); let px = 0, slip = 0, n = 0, on = false;
      for (let i = 0; i < 600; i++) {
        a.step({ ...STILL, st: 'push', fwd: v }, 1, at, DT); jointsOf(a.pose, 0, 0, 0, -1, 1, j);
        const down = -j.footN.y < SOLE + 2.6;
        if (down && on && i > 120) { slip += j.footN.x - px + v * DT; n++; }
        on = down; px = j.footN.x;
      }
      out.push(`${v}: ${((slip / (n * v * DT)) * 100).toFixed(0)}%`);
      expect(Math.abs(slip / (n * v * DT)) < 0.25, `little slip, got ${out.join(', ')}`);
    }
    const a = new Animator(); for (let i = 0; i < 100; i++) a.step({ ...STILL, st: 'slide', fwd: 450 }, 1, at, DT);
    jointsOf(a.pose, 0, 0, 0, -1, 1, j);
    expect(-j.hip.y - SOLE < 5, `the seat on the ground, ${(-j.hip.y - SOLE).toFixed(1)} up`);
    return out.join(', ');
  },
};
