// The map card: copy the track as text, or load one for the whole room.
import { $ } from '../dom';
import { editor } from '../editor/editor';
import { game, spawn } from '../game/ride';
import { gameMsg } from '../net/socket';
import { paced } from '../net/sync';
import { room } from '../state';
import { applyFlags, flagsMsg, resetFlags } from '../track/flags';
import { exportMap, importMap, type ImportedMap } from '../track/mapFormat';
import { addObj, objs, objWire } from '../track/objects';
import { addSeg, clearSegs, segs } from '../track/track';
import { chunked } from '../track/wire';
import { CUSTOM_MAP } from '../maps/library';
import { go, isRacePicker, isVersusPicker, menu, setOpt, setRaceOpt } from '../mode/menu';
import { toast } from './toast';

const LOAD_LABEL = 'Load for everyone';
/** How long the "are you sure" second click stays armed. */
const ARM_MS = 3000;

let loadArmed = 0;

function loadForEveryone(): void {
  const text = $<HTMLTextAreaElement>('mapText'), btn = $('mapLoad');
  let map: ImportedMap;
  try { map = importMap(text.value, room.me as string); } catch (err) { $('mapErr').textContent = (err as Error).message; return; }
  const list = map.segs;
  // Sandboxed pages can't use confirm(), so ask with a second click.
  if (Date.now() - loadArmed > ARM_MS) {
    loadArmed = Date.now();
    btn.textContent = `Replace everyone's track? (${list.length} lines)`;
    setTimeout(() => { btn.textContent = LOAD_LABEL; }, ARM_MS);
    return;
  }
  loadArmed = 0;
  btn.textContent = LOAD_LABEL;
  clearSegs();
  editor.pending = [];
  for (const s of list) addSeg(s);
  for (const o of map.objs) addObj(o, false);
  // The objects ride on the last chunks, after the first (which clears the track) has landed.
  const chunks = chunked(list), ow = map.objs.map(objWire);
  paced(chunks, (s, i) => ({ k: 'load', s, first: i === 0, ...(i === chunks.length - 1 && ow.length ? { o: ow.slice(0, 50) } : {}) }));
  for (let i = 50; i < ow.length; i += 50) setTimeout(() => gameMsg({ k: 'load', s: [], o: ow.slice(i, i + 50) }), (chunks.length + i / 50) * 100);
  if (!applyFlags(map.flags)) resetFlags();
  gameMsg(flagsMsg());
  $('mapBox').hidden = true;
  if (game.ride) spawn(game.vehicle, true);
  toast(`Loaded ${list.length} lines`);
  // Chosen from the main menu: everyone rides it in free draw. From the race or versus maps: it's the map to play.
  if (menu.screen === 'load-map') go('freedraw');
  else if (isRacePicker(menu.screen)) setRaceOpt('map', CUSTOM_MAP);
  else if (isVersusPicker(menu.screen)) setOpt('map', CUSTOM_MAP);
}

export function openMapDialog(): void {
  const text = $<HTMLTextAreaElement>('mapText');
  text.value = exportMap(segs.values(), objs.values());
  $('mapErr').textContent = '';
  $('mapBox').hidden = false;
  text.select();
}

export function initMapDialog(): void {
  const text = $<HTMLTextAreaElement>('mapText');
  $('mapClose').onclick = () => {
    $('mapBox').hidden = true;
    if (menu.screen === 'load-map') go('main-menu:1');
  };
  $('mapCopy').onclick = async () => {
    text.select();
    try { await navigator.clipboard.writeText(text.value); toast('Copied'); }
    catch { $('mapErr').textContent = 'Copying is blocked here: the text is selected, so press Ctrl/Cmd+C.'; }
  };
  $<HTMLInputElement>('mapFile').onchange = async (e) => {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    if (f) text.value = await f.text();
    input.value = '';
  };
  $('mapLoad').onclick = loadForEveryone;
}
