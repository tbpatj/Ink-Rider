import { START } from '../config';
import { canvas } from '../dom';
import type { Vec } from '../util/math';

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 4;

/** The camera: world point at the middle of the screen, and zoom. */
export const cam = {
  // Start flag left of centre, clear of the room panel.
  x: START.x + 220,
  y: START.y + 60,
  zoom: 1,
  /**
   * Rotation of the view, radians: the world is turned by this on screen.
   * It follows the ride's gravity so "down" stays down the screen.
   */
  rot: 0,
  /** Follow the player's vehicle. Panning or pinching turns it off. */
  follow: true,
};

/** The canvas size in CSS pixels. */
export const view = { w: innerWidth, h: innerHeight };

/**
 * How quickly the camera catches up with the vehicle: the share of the gap
 * left after one second is e^-FOLLOW_RATE. 9.75 matches the old 15% per frame
 * at 60 frames a second, but now the same at any frame rate.
 */
const FOLLOW_RATE = 9.75;

/** Ease the camera towards `target` over `dt` seconds. */
export function followTarget(target: Vec, dt: number): void {
  const k = 1 - Math.exp(-FOLLOW_RATE * dt);
  cam.x += (target.x - cam.x) * k;
  cam.y += (target.y - cam.y) * k;
}

/** How quickly the view turns to a new gravity: e^-TURN_RATE of the turn is left after a second. */
const TURN_RATE = 4;

/** The view rotation that puts gravity (gx, gy) straight down the screen. */
export const rotFor = (gx: number, gy: number): number => Math.PI / 2 - Math.atan2(gy, gx);

/** Ease the view's rotation towards `target` the short way round, over `dt` seconds. */
export function turnTowards(target: number, dt: number): void {
  let d = (target - cam.rot) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) < 1e-4) { cam.rot = target; return; }
  cam.rot += d * (1 - Math.exp(-TURN_RATE * dt));
}

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Size the canvas from its own box, not 100vw/100vh: on phones 100vh is
 * taller than the visible page (address bar), which stretched the picture and
 * put lines below where you touched.
 */
export function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  view.w = canvas.clientWidth || innerWidth;
  view.h = canvas.clientHeight || innerHeight;
  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
}

/** A distance on screen (CSS px) as a distance in the world, undoing zoom and rotation. */
export function screenToWorldDelta(dx: number, dy: number): Vec {
  const c = Math.cos(cam.rot), s = Math.sin(cam.rot), x = dx / cam.zoom, y = dy / cam.zoom;
  return { x: x * c + y * s, y: -x * s + y * c };
}

/** A point on screen (CSS px) in the world. */
export function toWorld(sx: number, sy: number): Vec {
  const d = screenToWorldDelta(sx - view.w / 2, sy - view.h / 2);
  return { x: cam.x + d.x, y: cam.y + d.y };
}

/** A point in the world on screen (CSS px): toWorld undone. */
export function toScreen(wx: number, wy: number): Vec {
  const c = Math.cos(cam.rot), s = Math.sin(cam.rot), dx = wx - cam.x, dy = wy - cam.y;
  return { x: view.w / 2 + (dx * c - dy * s) * cam.zoom, y: view.h / 2 + (dx * s + dy * c) * cam.zoom };
}

/** The part of the world on screen, as a box (bigger than the screen when the view is turned). */
export function viewBounds(): { x0: number; y0: number; x1: number; y1: number } {
  const c = [toWorld(0, 0), toWorld(view.w, 0), toWorld(0, view.h), toWorld(view.w, view.h)];
  const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Screen up, as a direction in the world. */
export const worldUp = (): Vec => ({ x: -Math.sin(cam.rot), y: -Math.cos(cam.rot) });

export function initCamera(): void {
  addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  resize();
}
