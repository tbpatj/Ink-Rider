// The runner's test ground: one station per thing to try. Used by the
// playground page (dev/playground/main.ts) and by the headless tests
// (dev/test), so what a test checks can be walked in the browser.
import type { LineTypeId } from '../../src/track/lineTypes';
import type { ObjKind } from '../../src/track/objects';
import type { ObjProps } from '../../src/track/objProps';

export type Pt = [number, number];
export interface CourseSeg { x1: number; y1: number; x2: number; y2: number; type: LineTypeId }
export interface CourseObj { kind: ObjKind; x1: number; y1: number; x2: number; y2: number; p?: ObjProps }
export interface Station { id: string; name: string; hint: string; x: number; y: number; segs: CourseSeg[]; objs: CourseObj[] }

/** A small seeded random, so the hand-drawn wobble is the same every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Draws a station in its own coordinates (its floor at y = 0, x to the right) placed at (ox, oy). */
class Pen {
  segs: CourseSeg[] = [];
  objs: CourseObj[] = [];
  constructor(readonly ox: number, readonly oy: number) {}
  line(pts: Pt[], type: LineTypeId = 'n'): this {
    for (let i = 1; i < pts.length; i++) this.segs.push({ x1: this.ox + pts[i - 1][0], y1: this.oy + pts[i - 1][1], x2: this.ox + pts[i][0], y2: this.oy + pts[i][1], type });
    return this;
  }
  /** Points on an arc: angles in degrees, 0 right, 90 down the screen. */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, type: LineTypeId = 'n', step = 9): this {
    return this.line(arcPts(cx, cy, r, a0, a1, step), type);
  }
  obj(kind: ObjKind, x1: number, y1: number, x2 = x1, y2 = y1, p?: ObjProps): this {
    this.objs.push({ kind, x1: this.ox + x1, y1: this.oy + y1, x2: this.ox + x2, y2: this.oy + y2, ...(p ? { p } : {}) });
    return this;
  }
}

export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, step = 9): Pt[] {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step)), out: Pt[] = [];
  for (let i = 0; i <= n; i++) { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

/** A curve sampled every `dx`, with a hand's wobble of up to `noise` px. */
export function curve(x0: number, x1: number, f: (x: number) => number, dx = 14, noise = 0, seed = 1): Pt[] {
  const r = rng(seed), out: Pt[] = [];
  const n = Math.ceil((x1 - x0) / dx);
  for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n; out.push([x + (r() - 0.5) * noise, f(x) + (r() - 0.5) * 2 * noise]); }
  return out;
}

const STATIONS: [string, string, string, (p: Pen) => void][] = [
  ['run', 'Running', 'Build up speed, turn round at speed to skid, tap jump against hold jump.', (p) => {
    p.line([[-300, -260], [-300, 0], [2600, 0], [2600, -260]]);
    // A step of 6, 12 and 20 px, and a kerb down.
    p.line([[700, 0], [700, -6], [860, -6], [860, 0]]);
    p.line([[1000, 0], [1000, -12], [1160, -12], [1160, 0]]);
    p.line([[1300, 0], [1300, -20], [1460, -20], [1460, 0]]);
  }],
  ['hills', 'Hills', 'Run the hills, slide down them (hold down), and jump off the last ramp.', (p) => {
    p.line([[-300, -200], [-300, 0], [0, 0]]);
    p.line(curve(0, 2400, (x) => -140 * (1 - Math.cos((x / 600) * Math.PI)) * 0.6, 20));
    p.line([[2400, 0], [2600, 0], [3000, 230], [3300, 400], [3500, 470], [3700, 480], [3850, 450], [3960, 395]]);
    p.line([[4400, 480], [5200, 480], [5200, 200]]);
  }],
  ['slopes', 'Steep slopes', 'Straight slopes of 20, 35, 50, 65 and 80 degrees: which can you stand on?', (p) => {
    p.line([[-300, -200], [-300, 0], [0, 0]]);
    let x = 0;
    for (const a of [20, 35, 50, 65, 80]) {
      const h = 200, w = h / Math.tan((a * Math.PI) / 180);
      p.line([[x, 0], [x + 160, 0], [x + 160 + w, -h], [x + 300 + w, -h], [x + 300 + w, 0]]);
      x += 300 + w;
    }
    p.line([[x, 0], [x + 300, 0], [x + 300, -200]]);
  }],
  ['pipe', 'Quarter pipes', 'Run up the curve, up the wall, over the top and back along the ceiling.', (p) => {
    // A half pipe with a curl over the right side: up the wall, on to the ceiling, dropping off its end.
    p.line([[-700, -700], [-700, -200]]).arc(-500, -200, 200, 180, 90).line([[-500, 0], [500, 0]]).arc(500, -200, 200, 90, -90).line([[500, -400], [260, -400]]);
    // A big one with a straight wall to run up.
    p.line([[1000, 0], [1900, 0]]).arc(1900, -260, 260, 90, 0).line([[2160, -260], [2160, -900]]);
    p.line([[1000, 0], [1000, -200]]);
  }],
  ['loop', 'Loops', 'The spiral takes you all the way round. Outside: a ball to run round on sticky lines.', (p) => {
    // A spiral loop: in at the bottom, right round, and in to a shelf inside it.
    p.line([[-900, 0], [0, 0]]);
    const pts: Pt[] = [];
    for (let i = 0; i <= 44; i++) { const a = Math.PI / 2 - (i / 44) * Math.PI * 2, r = 260 - (i / 44) * 110; pts.push([Math.cos(a) * r, -260 + Math.sin(a) * r]); }
    p.line(pts);
    p.line([[-900, 0], [-900, -200]]);
    // A sticky ball to run right round the outside of.
    p.line([[700, 0], [1400, 0]]);
    p.arc(1450, 280, 180, -90, 270, 'k');
    p.line([[1560, -200], [1560, 72]]); // stops you over the ball
    p.line([[1900, 420], [2300, 420]]);
  }],
  ['walls', 'Wall jumps', 'Slide down a wall, jump up the shaft, leap from wall to wall.', (p) => {
    p.line([[-300, -300], [-300, 0], [1500, 0], [1500, -900]]);
    p.line([[200, -90], [200, -700]]).line([[360, 0], [360, -620], [560, -620]]); // a shaft, 160 wide
    p.line([[860, -120], [860, -760]]).line([[1080, -90], [1080, -700], [1240, -700]]);
  }],
  ['ledges', 'Ledges', 'Grab edges and pull up. Steps of 60, 110, 160, 210, 260 and shelves in the air.', (p) => {
    p.line([[-300, -300], [-300, 0], [100, 0]]);
    let x = 100;
    for (const h of [60, 110, 160, 210, 260]) { p.line([[x, 0], [x, -h], [x + 180, -h], [x + 180, 0], [x + 360, 0]]); x += 360; }
    p.line([[x, 0], [x + 1500, 0], [x + 1500, -300]]);
    p.line([[x + 150, -170], [x + 330, -170]]); // shelves: a single line, both ends open
    p.line([[x + 480, -300], [x + 660, -300]]);
    p.line([[x + 700, -170], [x + 860, -170]]);
    p.line([[x + 1000, 0], [x + 1000, -150]]); // a bare wall, nothing on top
    p.line([[x + 1200, -420], [x + 1200, -170], [x + 1050, -170]]); // a wall standing on a shelf's end: nothing to grab from the right
  }],
  ['crouch', 'Low ceilings', 'Run, hold down to slide under. Crawl through the long one.', (p) => {
    p.line([[-300, -200], [-300, 0], [3000, 0], [3000, -200]]);
    p.line([[500, -200], [500, -38], [700, -38], [700, -200]]);
    p.line([[1100, -200], [1100, -36], [1700, -36], [1700, -200]]);
    p.line([[2100, -200], [2100, -46], [2300, -50], [2500, -74], [2700, -120]]); // a ceiling that comes up slowly
  }],
  ['lines', 'Line types', 'Boost, bouncy, honey and trap lines, a sticky ceiling and a gravity ring.', (p) => {
    p.line([[-300, -200], [-300, 0], [200, 0]]);
    p.line([[200, 0], [500, 0]], 'b').line([[500, 0], [900, 0]]);
    p.line([[900, 0], [1100, 0]], 'o').line([[1100, 0], [1400, 0]]).line([[1400, 0], [1700, 0]], 'h').line([[1700, 0], [1900, 0]]);
    p.line([[1900, 0], [2000, 0], [2100, 0], [2200, 0]], 't').line([[1900, 160], [2200, 160], [2400, 0], [2600, 0]]);
    // A sticky quarter pipe on to a sticky ceiling.
    p.arc(2600, -220, 220, 90, -90, 'k').line([[2600, -440], [2200, -440]], 'k');
    p.line([[2820, 0], [3400, 0]]).line([[2600, 0], [2820, 0]]);
    // A gravity ring: walk on to it and right round the outside.
    p.arc(3700, 200, 200, -90, 270, 'g').line([[3400, 0], [3700, 0]]);
    p.line([[4100, 420], [4500, 420]]);
  }],
  ['wobble', 'Hand-drawn', 'Wobbly freehand ground, with gaps and overlaps, as people really draw.', (p) => {
    p.line([[-300, -200], [-300, 0], [0, 0]]);
    p.line(curve(0, 1500, () => 0, 9, 2.2, 7));
    p.line(curve(1503, 3000, (x) => -90 * Math.sin((x - 1500) / 160), 8, 2.5, 11));
    p.line(curve(2990, 4200, (x) => -90 * Math.sin(1500 / 160) - 60 * Math.sin((x - 3000) / 90), 11, 3, 5));
    p.line([[4195, -80], [4500, 0], [4900, 0], [4900, -260]]);
  }],
  ['moving', 'Moving things', 'Platforms, a swing, a ferris wheel, a seesaw and a belt.', (p) => {
    p.line([[-300, -200], [-300, 0], [200, 0]]);
    p.obj('plat', 330, 7, 800, 7).obj('plat', 960, 100, 960, -200);
    p.line([[1080, -200], [1400, -200]]);
    p.obj('swing', 1650, -520, 1650, -190).line([[1880, -200], [2100, -200]]);
    p.obj('seesaw', 2280, -150).line([[2440, -150], [2600, -150]]);
    p.obj('belt', 2600, -143, 3000, -143, { v: 400 }).line([[3000, -150], [3200, -150]]);
    p.obj('ferris', 3560, -150, 3780, -150).line([[3900, -150], [4200, -150]]);
    p.obj('slot', 4500, -20, 4500, -200).line([[4760, -150], [5000, -150]]);
    p.line([[-300, 500], [5000, 500], [5000, 300]]);
  }],
  ['blocks', 'Blocks', 'Push them: foam, wood, stone, iron. Knock the stack over, drop one in the gap, climb on the big one.', (p) => {
    p.line([[-300, -260], [-300, 0], [2300, 0]]);
    const at = (x: number, y: number, w: number, h: number, mat = 'wood'): void => { p.obj('block', x, y, x + w, y - h, mat === 'wood' ? undefined : { mat }); };
    at(150, 0, 50, 50, 'foam'); at(400, 0, 40, 40); at(620, 0, 64, 64); at(860, 0, 60, 60, 'stone'); at(1100, 0, 56, 56, 'iron');
    // A stack, and a tall thin one to topple.
    for (let i = 0; i < 4; i++) at(1400 + (i % 2) * 3, -i * 36, 36, 36);
    at(1600, 0, 24, 120);
    at(1800, 0, 110, 110);
    // A gap to fill, and a slope to send things down.
    p.line([[2300, 0], [2300, 90], [2420, 90], [2420, 0], [2700, 0], [3100, 170], [3700, 170], [3700, -60]]);
    at(2120, 0, 90, 80); at(2560, 0, 44, 44); at(2625, 0, 44, 44, 'foam');
  }],
  ['gadgets', 'Gadgets', 'Launch pads, bumpers, a cannon, a teleporter, wind and a zero-G bubble.', (p) => {
    p.line([[-300, -200], [-300, 0], [4200, 0], [4200, -300]]);
    p.obj('pad', 250, -7).obj('bumper', 560, -60).obj('pad', 900, -9, 900, -9, { mode: 'flip' });
    p.line([[420, -260], [640, -260]]);
    p.obj('cannon', 1300, -30, 1420, -130).line([[1900, -260], [2150, -260]]);
    p.obj('tele', 2300, -45, 2700, -300).line([[2600, -240], [2850, -240]]);
    p.obj('wind', 3000, 0, 3000, -420, { v: 700, w: 160 }).line([[3110, -330], [3250, -330]]);
    p.obj('bubble', 3600, -160, 3800, -160);
  }],
  ['danger', 'Dangers', 'Spikes, a mine, a gate, a pendulum, balls and missiles: all of them end a run.', (p) => {
    p.line([[-300, -200], [-300, 0], [3400, 0], [3400, -300]]);
    p.obj('spike', 300, -4, 420, -4).obj('mine', 700, -12).obj('gate', 1000, 0).obj('pend', 1400, -300, 1400, -50);
    p.obj('launch', 2200, -40, 2100, -60).obj('missile', 3100, -160, 3000, -160);
  }],
  ['items', 'Items', 'Pick each one up and use it with E.', (p) => {
    p.line([[-300, -200], [-300, 0], [3200, 0], [3200, -400]]);
    const kinds: ObjKind[] = ['i-boost', 'i-superjump', 'i-bomb', 'i-laser', 'i-zgblast', 'i-freeze', 'c-taco', 'c-zerog', 'c-reverse'];
    kinds.forEach((k, i) => p.obj(k, 200 + i * 320, -34));
  }],
];

/** How far apart the stations stand. */
const ROW = 2600;

export const course = (): Station[] => STATIONS.map(([id, name, hint, draw], i) => {
  const oy = i * ROW, p = new Pen(0, oy);
  draw(p);
  return { id, name, hint, x: -150, y: oy, segs: p.segs, objs: p.objs };
});

export function station(id: string): Station {
  const s = course().find((c) => c.id === id);
  if (!s) throw new Error(`no station ${id}`);
  return s;
}
