// Keyboard shortcuts, the on-screen ride buttons, and guards that stop the
// page itself from zooming, selecting or scrolling.
import { $ } from '../dom';
import { cycleVehicle, game, isOver, queueJump, restart, resumeFollow, spacePressed, toCheckpoint, toggleOnion, togglePlay, turn, useHeldItem } from '../game/ride';
import type { Controls } from '../physics/body';
import { cycleFollow, raceSpectating } from '../mode/race';
import { rules } from '../mode/rules';
import { skipOffered, voteSkip } from '../net/skipVote';
import { room } from '../state';
import { LINE_TYPES } from '../track/lineTypes';
import { toast } from '../ui/toast';
import { closeMenus } from '../ui/rideUi';
import { nextLineType, setLineType, setTool } from '../ui/toolbar';
import { editor } from '../editor/editor';

const KEYMAP: Record<string, keyof Controls> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

const typing = (e: Event): boolean => /^(INPUT|TEXTAREA)$/.test((e.target as Element).tagName);

/** Cards that take over the keyboard while open. */
const CARDS = ['mapBox', 'clearBox'];

function onKeyDown(e: KeyboardEvent): void {
  if (e.code === 'Escape') { closeMenus(); for (const id of CARDS) $(id).hidden = true; return; }
  if (typing(e) || !room.code || CARDS.some((id) => !$(id).hidden)) return;
  // Enter votes to skip a wait (the scores between rounds, ...).
  if ((e.code === 'Enter' || e.code === 'NumpadEnter') && skipOffered()) { e.preventDefault(); if (!e.repeat) voteSkip(); return; }
  // On a menu screen only V (the vehicle) does anything.
  if (!$('menu').hidden) { if (e.code === 'KeyV' && !e.repeat) cycleVehicle(); return; }
  // Watching a race: ← and → pick who.
  if (raceSpectating() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); cycleFollow(e.code === 'ArrowLeft' ? -1 : 1); return; }
  const key = KEYMAP[e.code];
  if (key) { game.keys[key] = true; resumeFollow(); e.preventDefault(); return; }
  if (e.repeat) return;
  switch (e.code) {
    case 'Space': e.preventDefault(); resumeFollow(); spacePressed(); break;
    case 'KeyP': togglePlay(); break;
    case 'KeyE': case 'KeyF': resumeFollow(); useHeldItem(); break;
    case 'Enter': case 'NumpadEnter': e.preventDefault(); toCheckpoint(); break;
    case 'KeyR': restart(); break;
    case 'KeyZ': resumeFollow(); turn(); break;
    case 'KeyV': cycleVehicle(); break;
    case 'KeyO': if (game.ride?.paused) toggleOnion(); break;
  }
  if (!rules.draw) return;
  switch (e.code) {
    case 'KeyT': if (!rules.lineTypes) break;
      setLineType(nextLineType()); toast(`${LINE_TYPES[editor.lineType].name} lines`); break;
    case 'Digit1': setTool('pan'); break;
    case 'Digit2': setTool('draw'); break;
    case 'Digit3': setTool('line'); break;
    case 'Digit4': setTool('erase'); break;
    case 'Digit5': if (rules.flags) setTool('flag'); break;
    case 'Digit6': setTool('replace'); break;
    case 'Digit7': if (rules.objects) setTool('object'); break;
  }
}

export function initKeyboard(): void {
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', (e) => { const key = KEYMAP[e.code]; if (key) game.keys[key] = false; });
  addEventListener('blur', () => { for (const k in game.keys) game.keys[k as keyof Controls] = false; });
}

/** The on-screen ride buttons: hold for gas, brake and lean; tap to turn or jump. */
export function initTouchButtons(): void {
  for (const b of document.querySelectorAll<HTMLElement>('#touch button')) {
    const k = b.dataset.key as keyof Controls | 'turn' | 'jump';
    const tap = k === 'turn' || k === 'jump';
    const down = (e: Event): void => {
      e.preventDefault(); b.classList.add('held'); resumeFollow();
      if (k === 'turn') turn(); else if (k === 'jump') queueJump(); else game.keys[k] = true;
    };
    const up = (): void => { b.classList.remove('held'); if (!tap) game.keys[k] = false; };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
  }
}

export function initPageGuards(): void {
  // Pointer events can't cancel what a touch does by default; the touch events
  // can. Holding or mashing the ride buttons must not select, zoom or open the
  // long-press menu (pointer events still fire, so the buttons keep working).
  $('touch').addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  $('banner').addEventListener('touchend', (e) => {
    if (isOver()) { e.preventDefault(); $('banner').click(); }
  }, { passive: false });
  // No page zoom from a pinch outside the canvas or a double tap anywhere
  // (the canvas does its own pinch zoom).
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('input, textarea')) e.preventDefault(); }, { passive: false });
  document.addEventListener('selectstart', (e) => { if (!(e.target as Element).closest?.('input, textarea, #code')) e.preventDefault(); });
}
