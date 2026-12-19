// Which panels show, from the room's screen and the versus phase. The one
// place that decides it, so free draw looks exactly as before.
import { $ } from '../dom';
import { editor } from '../editor/editor';
import { isMenuScreen, menu } from '../mode/menu';
import { inRound, vs } from '../mode/versus';
import { room } from '../state';
import { closeMenus, updateRideUi } from './rideUi';
import { setTool } from './toolbar';

export function layout(): void {
  if (!room.code) return; // the lobby is up: it hides everything itself
  const s = menu.screen, menuUp = isMenuScreen(s), free = s === 'freedraw', versus = s === 'versus' && vs.on;
  const drawing = versus && vs.phase === 'draw' && inRound();
  $('menu').hidden = !menuUp;
  $('hud').hidden = false;
  $('tools').hidden = !(free || drawing);
  // Versus keeps only what drawing needs: no line types, flags, menus or settings.
  for (const id of ['flagBtn', 'more', 'typeBtn', 'settingsBtn']) $(id).hidden = !free;
  for (const el of document.querySelectorAll<HTMLElement>('#tools .sep')) el.hidden = !free;
  $('ride').hidden = !free;
  // Vehicles are picked in the menus, and between rounds (V works while drawing too).
  $('picker').hidden = !(menuUp || (versus && vs.phase === 'results'));
  $('vsHud').hidden = s !== 'versus';
  $('ink').hidden = !drawing;
  document.body.classList.toggle('versus', s === 'versus');
  if (!free) {
    closeMenus();
    $('clearBox').hidden = true;
    if (editor.tool === 'flag') setTool('draw');
    $('typeMenu').hidden = true;
    if (s !== 'load-map') $('mapBox').hidden = true;
  }
  if (!versus) for (const id of ['countdown', 'spectate', 'scores', 'ink']) $(id).hidden = true;
  updateRideUi();
}
