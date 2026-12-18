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
  /** Follow the player's vehicle. Panning or pinching turns it off. */
  follow: true,
};

/** The canvas size in CSS pixels. */
export const view = { w: innerWidth, h: innerHeight };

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

export const toWorld = (sx: number, sy: number): Vec => ({
  x: (sx - view.w / 2) / cam.zoom + cam.x,
  y: (sy - view.h / 2) / cam.zoom + cam.y,
});

export function initCamera(): void {
  addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  resize();
}
