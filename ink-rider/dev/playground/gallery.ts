// Every animation on one sheet: /?playground=gallery. Each row is one thing
// the runner does, played by the game's own animator and drawn at even times,
// so a pop, a sliding foot or a wrong bend can be seen at a glance.
import { drawOn } from '../../src/dom';
import { Animator } from '../../src/character/anim/animator';
import { STILL, type Look } from '../../src/character/anim/look';
import { drawRunner } from '../../src/render/runner';

interface Row { name: string; every: number; n: number; warm: number; look: (t: number) => Partial<Look>; dir?: (t: number) => number }
const run = (fwd: number, more: Partial<Look> = {}): ((t: number) => Partial<Look>) => () => ({ fwd, ...more });
const jump = (v: number, fwd: number, ev: Look['ev']) => (t: number): Partial<Look> => {
  if (t < 0) return { fwd };
  const up = v - 2000 * t, land = (2 * v) / 2000;
  return t < land ? { st: 'air', fwd, up, n: 1, ev } : { st: 'loco', fwd, n: 2, ev: 'land', v };
};
const ROWS: Row[] = [
  { name: 'idle', every: 0.35, n: 12, warm: 0, look: run(0) },
  { name: 'fidget', every: 0.3, n: 12, warm: 5.5, look: run(0) },
  { name: 'walk 110', every: 0.045, n: 14, warm: 1, look: run(110) },
  { name: 'jog 340', every: 0.03, n: 14, warm: 1, look: run(340) },
  { name: 'sprint 660', every: 0.025, n: 14, warm: 1, look: run(660) },
  { name: 'fast 1200', every: 0.02, n: 14, warm: 1, look: run(1200) },
  { name: 'start', every: 0.05, n: 14, warm: 0, look: (t) => ({ fwd: Math.min(360, t * 2000) + Math.max(0, Math.min(300, (t - 0.18) * 520)) }) },
  { name: 'skid, turn', every: 0.035, n: 14, warm: 1, look: (t) => (t < 0.05 ? { fwd: 600 } : t < 0.26 ? { st: 'skid', fwd: 600 - (t - 0.05) * 2800 } : { fwd: Math.min(360, (t - 0.26) * 2000) }), dir: (t) => (t < 0.26 ? 1 : -1) },
  { name: 'jump', every: 0.07, n: 15, warm: 0, look: jump(800, 0, 'jump') },
  { name: 'running flip', every: 0.05, n: 15, warm: 1, look: jump(700, 640, 'jump') },
  { name: 'long fall', every: 0.06, n: 14, warm: 0, look: (t) => (t < 0.7 ? { st: 'air', up: -1900 * t } : { n: 1, ev: 'land', v: 1200 }) },
  { name: 'crouch, crawl', every: 0.07, n: 14, warm: 0, look: (t) => ({ st: 'crouch', fwd: t < 0.3 ? 0 : 120 }) },
  { name: 'slide', every: 0.06, n: 12, warm: 1, look: (t) => (t < 0.08 ? { fwd: 500 } : t < 0.5 ? { st: 'slide', fwd: 450 } : { fwd: 300 }) },
  { name: 'roll', every: 0.04, n: 15, warm: 1, look: (t) => (t < 0.08 ? { fwd: 640 } : t < 0.4 ? { st: 'roll', fwd: 600 } : { fwd: 500 }) },
  { name: 'push', every: 0.06, n: 12, warm: 0.5, look: () => ({ st: 'push' }) },
  { name: 'push a block', every: 0.04, n: 14, warm: 0.5, look: run(180, { st: 'push' }) },
  { name: 'wall slide, leap', every: 0.05, n: 14, warm: 0.4, look: (t) => (t < 0.25 ? { st: 'wall', up: -200 } : { st: 'air', fwd: 640, up: 660 - (t - 0.25) * 2000, n: 1, ev: 'walljump', v: 660 }) },
  { name: 'hang', every: 0.07, n: 12, warm: 0.6, look: (t) => (t < 0 ? { st: 'air', up: 200 } : { st: 'hang', n: 1, ev: 'grab', v: 350 }) },
  { name: 'climb', every: 0.03, n: 14, warm: 0, look: (t) => (t < 0.05 ? { st: 'hang' } : t < 0.33 ? { st: 'climb' } : { fwd: 0 }) },
  { name: 'roll exit', every: 1 / 60, n: 14, warm: 1, look: (t) => (t < 0 ? { st: 'roll', fwd: 600 } : { fwd: 600 }) },
  { name: 'land, jump', every: 1 / 60, n: 14, warm: 0.4, look: (t) => (t < 0.02 ? { st: 'air', up: -700 } : t < 0.12 ? { n: 1, ev: 'land', v: 800 } : { st: 'air', up: 800, n: 2, ev: 'jump' }) },
  { name: 'fidget to walk', every: 1 / 60, n: 14, warm: 8.1, look: (t) => ({ fwd: t < 0.02 ? 0 : Math.min(360, (t - 0.02) * 2000) }) },
  { name: 'crouch to crawl', every: 1 / 60, n: 14, warm: 1, look: (t) => ({ st: 'crouch', fwd: t < 0.03 ? 0 : 120 }) },
  { name: 'up a wall', every: 0.04, n: 14, warm: 0.3, look: () => ({ st: 'push', up: 450 }) },
  { name: 'swim', every: 0.12, n: 13, warm: 0.5, look: () => ({ st: 'swim', fwd: 200, up: 40 }) },
];

export function startGallery(only?: string, scale = 1.45): void {
  // (The page's own parts stay in it, hidden: the game's loop still talks to them.)
  for (const e of document.body.children) (e as HTMLElement).style.display = 'none';
  document.body.style.cssText = 'overflow:auto;background:#fff;margin:0';
  document.documentElement.style.overflow = 'auto';
  const pick = only ?? new URLSearchParams(location.search).get('only') ?? '', rows = ROWS.filter((r) => !pick || pick.split(',').some((p) => r.name.startsWith(p)));
  if (pick) scale = 2.4;
  const W = 78 * scale, H = 88 * scale, c = document.createElement('canvas'), d = window.devicePixelRatio || 1, w = 90 + W * 15, h = H * rows.length;
  c.width = w * d; c.height = h * d; c.style.cssText = `width:${w}px;height:${h}px;display:block`;
  document.body.append(c);
  const g = c.getContext('2d')!;
  g.scale(d, d);
  drawOn(g, () => rows.forEach((r, i) => {
    const base = (i + 1) * H - 14 * scale, a = new Animator();
    g.fillStyle = '#6b7280'; g.font = '12px system-ui'; g.fillText(r.name, 6, base - 20);
    g.strokeStyle = '#cbd0d9'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(80, base + 0.75); g.lineTo(w, base + 0.75); g.stroke();
    const at = { x: 0, y: 0, ux: 0, uy: -1 }, step = 1 / 120;
    const look = (t: number): Look => ({ ...STILL, ...r.look(t) }), dir = (t: number): number => r.dir?.(t) ?? 1;
    const go = (t: number, dt: number): void => { const l = look(t); at.x += l.fwd * dt * dir(t); a.step(l, dir(t), at, dt); };
    for (let t = 0; t < r.warm; t += step) go(-1e-3, step); // just before it starts
    let t = 0;
    for (let k = 0; k < r.n; k++) {
      while (t < k * r.every - 1e-6) { t += step; go(t, step); }
      if (k === 0 && !r.warm) go(0, 0.001);
      g.save();
      g.translate(90 + W * (k + 0.5), base); g.scale(scale, scale); g.lineCap = 'round'; g.lineJoin = 'round';
      drawRunner({ v: 'runner', dir: dir(t), crashed: false, body: a.pose, face: a.face, pts: [{ x: -4, y: -11, kind: 'foot', ang: 0 }, { x: 4, y: -11, kind: 'foot', ang: 0 }, { x: 0, y: -50, kind: 'head', ang: 0 }] }, '#2f6fde');
      g.restore();
    }
  }));
}
