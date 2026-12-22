// Keyboard shortcuts, and guards that stop the page itself from zooming,
// selecting or scrolling. The on-screen ride buttons are in touchZones.ts.
import { $ } from '../dom';
import { cycleVehicle, game, isOver, onFoot, queueJump, restart, resumeFollow, spacePressed, toCheckpoint, toggleOnion, togglePlay, turn, useHeldItem } from '../game/ride';
import { hold, releaseAll, type HoldKey } from './held';
import { cycleFollow, raceSpectating } from '../mode/race';
import { rules } from '../mode/rules';
import { skipOffered, voteSkip } from '../net/skipVote';
import { room } from '../state';
import { LINE_TYPES } from '../track/lineTypes';
import { toast } from '../ui/toast';
import { closeMenus, MENUS } from '../ui/rideUi';
import { clearSelection, deleteSelection, selCount } from '../editor/select';
import { nextLineType, setLineType, setTool } from '../ui/toolbar';
import { dropObjFirst, editor } from '../editor/editor';

const KEYMAP: Record<string, HoldKey> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

/** Typing in a text field (not a slider or a checkbox, which give the keys back). */
const typing = (e: Event): boolean => {
  const el = e.target as HTMLInputElement;
  return el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(el.type));
};

/** Cards that take over the keyboard while open. */
const CARDS = ['mapBox', 'clearBox'];

function onKeyDown(e: KeyboardEvent): void {
  if (e.code === 'Escape') {
    if (typing(e)) return; // the field's own (the select panel puts its value back)
    // A menu or card first; with none open, the selection.
    const open = MENUS.some((id) => !$(id).hidden) || CARDS.some((id) => !$(id).hidden);
    closeMenus(); for (const id of CARDS) $(id).hidden = true;
    if (!open && editor.objFirst) dropObjFirst();
    else if (!open) clearSelection();
    return;
  }
  if (typing(e) || !room.code || CARDS.some((id) => !$(id).hidden)) return;
  // Enter votes to skip a wait (the scores between rounds, ...).
  if ((e.code === 'Enter' || e.code === 'NumpadEnter') && skipOffered()) { e.preventDefault(); if (!e.repeat) voteSkip(); return; }
  // On a menu screen only V (the vehicle) does anything.
  if (!$('menu').hidden) { if (e.code === 'KeyV' && !e.repeat) cycleVehicle(); return; }
  // Watching a race: ← and → pick who.
  if (raceSpectating() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); cycleFollow(e.code === 'ArrowLeft' ? -1 : 1); return; }
  const key = KEYMAP[e.code];
  if (key) {
    // On foot, up is a jump, on the press alone; held, it jumps higher.
    if (key === 'gas' && !e.repeat && onFoot()) queueJump();
    hold('keyboard', key, true); resumeFollow(); e.preventDefault(); return;
  }
  if (e.repeat) return;
  switch (e.code) {
    case 'Space': e.preventDefault(); resumeFollow(); hold('keyboard', 'jump', true); spacePressed(); break;
    case 'KeyP': togglePlay(); break;
    case 'KeyE': case 'KeyF': resumeFollow(); useHeldItem(); break;
    case 'Enter': case 'NumpadEnter': e.preventDefault(); toCheckpoint(); break;
    case 'KeyR': restart(); break;
    case 'KeyZ': resumeFollow(); turn(); break;
    case 'KeyV': cycleVehicle(); break;
    case 'KeyO': if (game.ride?.paused) toggleOnion(); break;
  }
  if (!rules.draw) return;
  if ((e.code === 'Delete' || e.code === 'Backspace') && rules.select && editor.tool === 'select' && selCount()) { e.preventDefault(); deleteSelection(); return; }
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
    case 'Digit8': if (rules.select) setTool('select'); break;
  }
}

export function initKeyboard(): void {
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', (e) => { const key = e.code === 'Space' ? 'jump' : KEYMAP[e.code]; if (key) hold('keyboard', key, false); });
  addEventListener('blur', () => releaseAll('keyboard'));
}

export function initPageGuards(): void {
  $('banner').addEventListener('touchend', (e) => {
    if (isOver()) { e.preventDefault(); $('banner').click(); }
  }, { passive: false });
  // No page zoom from a pinch outside the canvas or a double tap anywhere
  // (the canvas does its own pinch zoom).
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('input, textarea')) e.preventDefault(); }, { passive: false });
  document.addEventListener('selectstart', (e) => { if (!(e.target as Element).closest?.('input, textarea, #code')) e.preventDefault(); });
}
