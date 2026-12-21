// Which panels show, from the room's screen and the versus phase. The one
// place that decides it, so free draw looks exactly as before.
import { $ } from '../dom';
import { editor } from '../editor/editor';
import { isMenuScreen, isRacePicker, isVersusPicker, menu } from '../mode/menu';
import { rules } from '../mode/rules';
import { race } from '../mode/race';
import { grantObj, grantUse, inRound, myItem, vs } from '../mode/versus';
import { room } from '../state';
import { closeMenus, updateRideUi } from './rideUi';
import { fitToolbar, setTool } from './toolbar';
import { clearSelection } from '../editor/select';

export function layout(): void {
  if (!room.code) return; // the lobby is up: it hides everything itself
  const s = menu.screen, menuUp = isMenuScreen(s), free = s === 'freedraw', versus = s === 'versus' && vs.on;
  const drawing = versus && vs.phase === 'draw' && inRound();
  const racing = s === 'race';
  $('menu').hidden = !menuUp;
  $('hud').hidden = false;
  // An object item: no drawing tools or ink, just the object to put down.
  const it = myItem(), placing = drawing && !!(grantObj(it) || grantUse(it));
  $('tools').hidden = !(free || drawing) || placing;
  // Versus keeps only what drawing needs: no line types, flags, map, clear or settings
  // ("more" shows there only for tools that don't fit: fitToolbar decides it).
  for (const id of ['flagBtn', 'objBtn', 'typeBtn', 'settingsBtn']) $(id).hidden = !free;
  for (const el of document.querySelectorAll<HTMLElement>('#tools [data-tool="select"]')) el.hidden = !free;
  for (const el of document.querySelectorAll<HTMLElement>('#tools .sep')) el.hidden = !free;
  $('ride').hidden = !free;
  // Vehicles are picked in the menus, and between rounds (V works while drawing too).
  $('picker').hidden = !(menuUp || (versus && vs.phase === 'results') || (racing && race.on && race.phase === 'results'));
  $('vsHud').hidden = s !== 'versus';
  $('ink').hidden = !drawing || placing;
  $('placeBar').hidden = !placing;
  document.body.classList.toggle('versus', s === 'versus');
  document.body.classList.toggle('race', racing);
  $('raceHud').hidden = !racing;
  if (!free) {
    closeMenus();
    $('clearBox').hidden = true;
    if (editor.tool === 'flag' || editor.tool === 'select' || (editor.tool === 'object' && !rules.place)) setTool('draw');
    clearSelection();
    if (rules.place && editor.tool !== 'object') setTool('object');
    $('typeMenu').hidden = true;
    // The map card stays open where it was opened from a menu (load a map, or a custom race or versus map).
    if (s !== 'load-map' && !isRacePicker(s) && !isVersusPicker(s)) $('mapBox').hidden = true;
  }
  if (!versus) for (const id of ['countdown', 'spectate', 'scores', 'ink', 'placeBar']) $(id).hidden = true;
  if (!racing) for (const id of ['raceCard', 'raceCount', 'raceWatch']) $(id).hidden = true;
  updateRideUi();
  fitToolbar(free); // last: the buttons shown and the tool picked above change what fits
}
