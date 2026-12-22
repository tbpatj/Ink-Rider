// The on-screen ride buttons for touch screens. The buttons are only
// pictures (pointer-events:none); this decides which one a touch means, so
// each button answers to a zone a thumb's width bigger than itself.
//
// Zones never overlap: a point belongs to the button with the least power
// distance |p - c|² - r² (Voronoi weighted by size), so between two buttons
// the boundary is a straight line square to the line joining their centres
// (level between gas and brake, slanted between turn and gas or brake). A
// button reaches REACH px past its edge, and further out to the screen edges
// beside and below the pad, so the strip along the edge is no dead ground.
// Only touches that land on the track are claimed: the held item, the
// banner and other controls keep theirs.
import { $ } from '../dom';
import { onFoot, queueJump, resumeFollow, turn } from '../game/ride';
import { hideTip } from '../ui/tapTip';
import { hold, type HoldKey } from './held';

type Key = HoldKey | 'turn';

export interface Site { key: Key; x: number; y: number; r: number }

/** How far past its edge a button still answers, in px (about a thumb's width). */
const REACH = 30;
/** A sliding thumb changes button only once it is this far (px) over the boundary, so it doesn't flicker on it. */
const HYSTERESIS = 5;

const isTap = (k: Key): k is 'turn' | 'jump' => k === 'turn' || k === 'jump';

const power = (s: Site, x: number, y: number): number => (x - s.x) ** 2 + (y - s.y) ** 2 - s.r * s.r;

/**
 * The site a point belongs to, or null if no site reaches it. Only sites in
 * reach compete, so a button's zone has no holes carved out by a neighbour
 * that doesn't reach that far.
 */
export function zoneAt(sites: readonly Site[], x: number, y: number, reach = REACH): Site | null {
  let best: Site | null = null, bestP = Infinity;
  for (const s of sites) {
    if (Math.hypot(x - s.x, y - s.y) > s.r + reach) continue;
    const p = power(s, x, y);
    if (p < bestP) { best = s; bestP = p; }
  }
  return best;
}

/** The pad as it is on screen: its buttons (hidden ones, as on a sled, left out) and its outer edges. */
interface Pad { sites: Site[]; left: number; right: number; bottom: number }

function readPad(): Pad | null {
  const sites: Site[] = [];
  let left = Infinity, right = -Infinity, bottom = -Infinity;
  for (const b of document.querySelectorAll<HTMLElement>('#touch button[data-key]')) {
    if (getComputedStyle(b).visibility === 'hidden') continue;
    const r = b.getBoundingClientRect();
    if (!r.width) continue;
    sites.push({ key: b.dataset.key as Key, x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 });
    left = Math.min(left, r.left); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
  }
  return sites.length ? { sites, left, right, bottom } : null;
}

/** Between the pad and the screen's side and bottom edges, a touch counts as at the pad's edge. */
const clampToPad = (pad: Pad, x: number, y: number): { x: number; y: number } =>
  ({ x: Math.min(Math.max(x, pad.left), pad.right), y: Math.min(y, pad.bottom) });

/** Only touches that would land on the track: real controls (the held item, the banner) keep theirs. */
const claimable = (t: EventTarget | null): boolean => (t as Element | null)?.id === 'c';

/** Who holds what: pointer id -> its button, and the pad as it was when it went down (it doesn't move under a thumb). */
const owners = new Map<number, { site: Site; pad: Pad }>();
/**
 * Pointers let go of by releaseTouch while still down: the rest of their
 * events are still swallowed, or the canvas would get a move and an up for a
 * pointer it never saw go down (and end another finger's stroke or pan).
 */
const swallowed = new Set<number>();
/** Bring the keys and the held look in line with `owners`. */
function apply(): void {
  const held = new Set([...owners.values()].map((o) => o.site.key));
  for (const b of document.querySelectorAll<HTMLElement>('#touch button[data-key]')) {
    const k = b.dataset.key as Key;
    b.classList.toggle('held', held.has(k));
    if (k !== 'turn') hold('touch', k, held.has(k)); // a jump held jumps higher on foot; nothing else asks
  }
}

function press(id: number, site: Site, pad: Pad): void {
  owners.set(id, { site, pad });
  resumeFollow();
  if (site.key === 'turn') turn(); else if (site.key === 'jump' || (site.key === 'gas' && onFoot())) queueJump();
  apply();
}

/** How many fingers are on the pad. */
export const padFingers = (): number => owners.size;

/** Let go of every touch key: the pad hid, the page lost focus, the app went to the background. */
export function releaseTouch(): void {
  if (!owners.size) return;
  for (const id of owners.keys()) swallowed.add(id);
  owners.clear();
  apply();
}

const padUp = (): boolean => !$('touch').hidden;

export function initTouchZones(): void {
  // Capture on window: before the canvas (or anything) sees it. Every event of
  // a pointer we own stops here, or the canvas would pan or draw with it.
  addEventListener('pointerdown', (e) => {
    swallowed.delete(e.pointerId); // a new press: whatever that id was before is over
    if (!padUp() || !claimable(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return; // a mouse's middle or right button pans, as always
    const pad = readPad();
    if (!pad) return;
    const p = clampToPad(pad, e.clientX, e.clientY), site = zoneAt(pad.sites, p.x, p.y);
    if (!site) return;
    e.preventDefault();
    e.stopPropagation();
    hideTip(); // tapTip's own pointerdown never sees this press
    press(e.pointerId, site, pad);
  }, true);
  addEventListener('pointermove', (e) => {
    if (swallowed.has(e.pointerId)) { e.stopPropagation(); return; }
    const own = owners.get(e.pointerId);
    if (!own) return;
    e.stopPropagation();
    // Slide between gas and brake, or between the leans, like a d-pad. A tap
    // (turn, jump) stays what it was; off every zone, the thumb keeps its key.
    const cur = own.site;
    if (isTap(cur.key)) return;
    const p = clampToPad(own.pad, e.clientX, e.clientY), s = zoneAt(own.pad.sites, p.x, p.y);
    if (!s || s.key === cur.key || isTap(s.key)) return;
    // Past the boundary by HYSTERESIS px: power distance changes by 2·d per px along the centres' line.
    if (power(s, p.x, p.y) + 2 * Math.hypot(s.x - cur.x, s.y - cur.y) * HYSTERESIS < power(cur, p.x, p.y)) {
      own.site = s;
      if (s.key === 'gas' && onFoot()) queueJump(); // ▲ on foot is a jump, slid on to as well
      apply();
    }
  }, true);
  const up = (e: PointerEvent): void => {
    if (swallowed.delete(e.pointerId)) { e.stopPropagation(); return; }
    if (!owners.has(e.pointerId)) return;
    e.stopPropagation();
    owners.delete(e.pointerId);
    apply();
  };
  for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, up, true);
  // A touch on the pad must not select, zoom or open the long-press menu
  // (pointer events still fire). Touch ids are not pointer ids: test the spot.
  document.addEventListener('touchstart', (e) => {
    if (!padUp() || !claimable(e.target)) return;
    const pad = readPad();
    if (!pad) return;
    for (const t of e.changedTouches) {
      const p = clampToPad(pad, t.clientX, t.clientY);
      if (zoneAt(pad.sites, p.x, p.y)) { e.preventDefault(); return; }
    }
  }, { passive: false, capture: true });
  // iOS may skip pointercancel when the app goes to the background.
  addEventListener('blur', releaseTouch);
  addEventListener('pagehide', releaseTouch);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseTouch(); });
}
