// The map card: copy the track as text, or load one for the whole room.
import { $ } from '../dom';
import { editor } from '../editor/editor';
import { game, spawn } from '../game/ride';
import { paced } from '../net/sync';
import { room } from '../state';
import { exportMap, importMap } from '../track/mapFormat';
import { addSeg, clearSegs, segs, type Seg } from '../track/track';
import { chunked } from '../track/wire';
import { toast } from './toast';

const LOAD_LABEL = 'Load for everyone';
/** How long the "are you sure" second click stays armed. */
const ARM_MS = 3000;

let loadArmed = 0;

function loadForEveryone(): void {
  const text = $<HTMLTextAreaElement>('mapText'), btn = $('mapLoad');
  let list: Seg[];
  try { list = importMap(text.value, room.me as string); } catch (err) { $('mapErr').textContent = (err as Error).message; return; }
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
  paced(chunked(list), (s, i) => ({ k: 'load', s, first: i === 0 }));
  $('mapBox').hidden = true;
  if (game.ride) spawn(game.vehicle, true);
  toast(`Loaded ${list.length} lines`);
}

export function initMapDialog(): void {
  const text = $<HTMLTextAreaElement>('mapText');
  $('mapBtn').onclick = () => {
    text.value = exportMap(segs.values());
    $('mapErr').textContent = '';
    $('mapBox').hidden = false;
    text.select();
  };
  $('mapClose').onclick = () => { $('mapBox').hidden = true; };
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
