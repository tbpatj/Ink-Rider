// The drawing toolbar: tools, the line-type picker, the flag picker,
// snapping, the "more" menu (whatever doesn't fit the bar, then map and clear
// in free draw) and the settings menu.
import { $, canvas } from '../dom';
import { dropObjFirst, editor, type Tool } from '../editor/editor';
import { clearSelection } from '../editor/select';
import { ONION_COUNTS, ONION_GAPS, saveSettings, settings, type Settings } from '../settings';
import type { FlagKind } from '../track/flags';
import { OBJ_INFO, OBJ_KINDS, type ObjCat, type ObjKind } from '../track/objects';
import { objOn } from '../track/content';
import { LINE_TYPES, TYPE_ORDER, type LineTypeId } from '../track/lineTypes';
import { openClearDialog } from './clearDialog';
import { iconSvg, objIconHtml, setIcon, type IconName } from './icons';
import { openMapDialog } from './mapDialog';
import { closeMenus, toggleMenu, updateRideUi } from './rideUi';
import { tipText } from './tapTip';

export function setTool(t: Tool): void {
  editor.tool = t;
  dropObjFirst();
  for (const b of document.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  $('flagBtn').classList.toggle('on', t === 'flag');
  $('objBtn').classList.toggle('on', t === 'object');
  canvas.className = t === 'pan' ? 'pan' : t === 'erase' || t === 'replace' ? 'erase' : t === 'select' ? 'select' : '';
  if (t !== 'select') clearSelection();
  markMore();
  if (!$('moreMenu').hidden) renderMore();
}

export function setLineType(t: LineTypeId): void {
  editor.lineType = t;
  const b = $('typeBtn'), T = LINE_TYPES[t];
  b.style.setProperty('--lt', T.color);
  b.title = `Line type: ${T.name} (T)`;
  b.setAttribute('aria-label', b.title);
  for (const el of $('typeMenu').children) el.classList.toggle('on', (el as HTMLElement).dataset.type === t);
  // Drawing tools keep going; the select tool keeps its selection (its panel retypes lines itself).
  if (editor.tool !== 'draw' && editor.tool !== 'line' && editor.tool !== 'replace' && editor.tool !== 'select') setTool('draw');
}

/** The next line type, for the T key. */
export const nextLineType = (): LineTypeId => TYPE_ORDER[(TYPE_ORDER.indexOf(editor.lineType) + 1) % TYPE_ORDER.length];

const FLAGS: Record<FlagKind, { icon: IconName; name: string; tip: string }> = {
  start: { icon: 'flag', name: 'Start point', tip: 'Where everyone sets off. Moves the start.' },
  cp: { icon: 'checkpoint', name: 'Checkpoint', tip: 'After a crash you go back to the last one you passed' },
  finish: { icon: 'finish', name: 'Finish line', tip: 'Ride through it to stop the clock' },
};

export function setFlagKind(k: FlagKind): void {
  editor.flagKind = k;
  const b = $('flagBtn');
  setIcon(b, FLAGS[k].icon);
  b.title = `Flags: ${FLAGS[k].name} (5). Erase removes checkpoints and the finish.`;
  b.setAttribute('aria-label', b.title);
  for (const el of $('flagMenu').children) el.classList.toggle('on', (el as HTMLElement).dataset.flag === k);
  setTool('flag');
}

/** The object tool: pick a kind, then press (and drag) on the track. */
export function setObjKind(k: ObjKind): void {
  editor.objKind = k;
  dropObjFirst();
  const b = $('objBtn');
  b.title = `Objects (7): ${OBJ_INFO[k].name}. ${OBJ_INFO[k].how}.`;
  b.setAttribute('aria-label', b.title);
  for (const el of $('objMenu').children) el.classList.toggle('on', (el as HTMLElement).dataset.obj === k);
  setTool('object');
}

/** A menu row: icon (a name, or ready markup), name, an optional note under it. */
function menuItem(icon: IconName | { html: string } | null, label: string, onclick: () => void, note?: string): HTMLButtonElement {
  const el = document.createElement('button');
  el.innerHTML = `${!icon ? '' : typeof icon === 'string' ? iconSvg(icon) : icon.html}<span></span>`;
  const span = el.lastChild as HTMLElement;
  span.textContent = label;
  if (note) { const s = document.createElement('small'); s.textContent = note; span.append(s); }
  el.onclick = onclick;
  return el;
}

/** Map and clear go in "more": free draw only. Set by layout(). */
let moreExtras = true;

/**
 * True if the bar's items fit inside it. Measured from the last item's right
 * edge to the bar's inner edge rather than scrollWidth, which some engines
 * report without the bar's end padding.
 */
function barFits(tools: HTMLElement): boolean {
  const shown = [...tools.children].filter((el) => el.getClientRects().length);
  if (!shown.length) return true;
  const end = Math.max(...shown.map((el) => el.getBoundingClientRect().right));
  const cs = getComputedStyle(tools);
  return end <= tools.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) + 0.5;
}

const overflowed = (): HTMLElement[] => [...$('tools').querySelectorAll<HTMLElement>('button.overflowed')];

/** "More" lights up while the tool in use is one that went into it. */
function markMore(): void {
  $('more').classList.toggle('on', overflowed().some((b) => b.dataset.tool === editor.tool));
}

/**
 * Fit the toolbar to the screen: the bar's width is capped in CSS (a margin
 * either side), and while its buttons are wider than that, the next
 * data-overflow item (lowest first) goes into "more". Buttons with a
 * drop-down of their own never move.
 */
export function fitToolbar(withExtras = moreExtras): void {
  moreExtras = withExtras;
  const tools = $('tools'), more = $('more');
  const items = [...tools.querySelectorAll<HTMLElement>('[data-overflow]')].sort((a, b) => Number(a.dataset.overflow) - Number(b.dataset.overflow));
  // Not on screen (the lobby, placing an object, riding on a phone): it can't be
  // measured, so it keeps what it had and the ResizeObserver fits it when it shows.
  if (tools.getClientRects().length) {
    for (const el of items) el.classList.remove('overflowed');
    more.hidden = false; // counted while measuring: if anything overflows it has to be there
    for (const el of items) {
      if (barFits(tools)) break;
      if (!el.hidden) el.classList.add('overflowed');
    }
  }
  const any = overflowed().length > 0;
  more.hidden = !moreExtras && !any;
  more.title = moreExtras ? 'More: map, clear lines' : 'More tools';
  more.setAttribute('aria-label', more.title);
  markMore();
  if (!$('moreMenu').hidden) { if (more.hidden) closeMenus(); else renderMore(); }
}

function renderMore(): void {
  const items: HTMLButtonElement[] = [];
  // What didn't fit, in bar order: tools close the menu (a choice), the snaps are switches and leave it open.
  for (const b of overflowed()) {
    const isTool = !!b.dataset.tool;
    const el = menuItem(b.dataset.icon as IconName, tipText(b), () => { b.click(); if (isTool) closeMenus(); else renderMore(); });
    el.classList.toggle('on', b.classList.contains('on'));
    items.push(el);
  }
  if (moreExtras) items.push(
    menuItem('map', 'Save or load a map', () => { closeMenus(); openMapDialog(); }),
    menuItem('trash', 'Clear lines…', () => { closeMenus(); openClearDialog(); }),
  );
  $('moreMenu').replaceChildren(...items);
}

/** A row of choices, one picked. */
function choices<K extends 'onionGap' | 'onionCount'>(key: K, label: string, options: readonly Settings[K][]): HTMLElement {
  const row = document.createElement('div');
  row.className = 'choices';
  const name = document.createElement('span');
  name.textContent = label;
  row.append(name);
  for (const v of options) {
    const b = document.createElement('button');
    b.textContent = String(v);
    b.classList.toggle('on', settings[key] === v);
    b.onclick = () => { settings[key] = v; saveSettings(); renderSettings(); };
    row.append(b);
  }
  return row;
}

function renderSettings(): void {
  const toggle = (key: 'grid' | 'names' | 'turnCam' | 'onion', label: string, note: string): HTMLButtonElement => {
    const el = menuItem(null, label, () => { settings[key] = !settings[key]; saveSettings(); renderSettings(); updateRideUi(); }, note);
    el.classList.add('toggle');
    el.classList.toggle('on', settings[key]);
    return el;
  };
  $('settingsMenu').replaceChildren(
    toggle('grid', 'Dot grid', 'The dots behind the track'),
    toggle('names', 'Player names', 'Over other riders'),
    toggle('turnCam', 'Turn with gravity', 'The view turns so gravity lines point down'),
    toggle('onion', 'Onion skin', 'While paused, see where you just were (O)'),
    choices('onionCount', 'Skins', ONION_COUNTS),
    choices('onionGap', 'Frames apart', ONION_GAPS),
  );
}

const OBJ_SECTIONS: [ObjCat, string][] = [['object', 'Objects'], ['collectable', 'Collectables'], ['item', 'Usable items']];

/** The object menu, by section, without what this match switched off. Again when the content filter changes. */
export function renderObjMenu(): void {
  const menu = $('objMenu');
  menu.replaceChildren();
  for (const [cat, title] of OBJ_SECTIONS) {
    const kinds = OBJ_KINDS.filter((k) => OBJ_INFO[k].cat === cat && objOn(k));
    if (!kinds.length) continue;
    const h = document.createElement('div');
    h.className = 'menuHead';
    h.textContent = title;
    menu.append(h);
    for (const k of kinds) {
      const el = menuItem({ html: objIconHtml(OBJ_INFO[k]) }, OBJ_INFO[k].name, () => { setObjKind(k); menu.hidden = true; }, OBJ_INFO[k].how);
      el.dataset.obj = k;
      el.classList.toggle('on', editor.objKind === k);
      menu.append(el);
    }
  }
}

export function initToolbar(): void {
  for (const b of document.querySelectorAll<HTMLElement>('[data-tool]')) b.onclick = () => setTool(b.dataset.tool as Tool);
  // Line types: the picker under the toolbar, or T to step through them.
  for (const t of TYPE_ORDER) {
    const T = LINE_TYPES[t], el = document.createElement('button');
    el.dataset.type = t;
    el.innerHTML = `<i style="background:${T.color}"></i><span>${T.name}<small>${T.tip}</small></span>`;
    el.onclick = () => { setLineType(t); $('typeMenu').hidden = true; };
    $('typeMenu').append(el);
  }
  $('typeBtn').onclick = () => toggleMenu('typeMenu');
  // Flags: pick a kind, then click the track to put it down.
  for (const k of Object.keys(FLAGS) as FlagKind[]) {
    const el = menuItem(FLAGS[k].icon, FLAGS[k].name, () => { setFlagKind(k); $('flagMenu').hidden = true; }, FLAGS[k].tip);
    el.dataset.flag = k;
    $('flagMenu').append(el);
  }
  $('flagBtn').onclick = () => toggleMenu('flagMenu');
  renderObjMenu();
  $('objBtn').onclick = () => { if ($('objMenu').hidden) renderObjMenu(); toggleMenu('objMenu'); };
  $('more').onclick = () => { if ($('moreMenu').hidden) renderMore(); toggleMenu('moreMenu'); };
  $('settingsBtn').onclick = () => { if ($('settingsMenu').hidden) renderSettings(); toggleMenu('settingsMenu'); };
  setLineType('n');
  setFlagKind('cp');
  setTool('draw');
  $('snap').onclick = () => { editor.snapOn = !editor.snapOn; $('snap').classList.toggle('on', editor.snapOn); };
  $('axis').onclick = () => { editor.axisOn = !editor.axisOn; $('axis').classList.toggle('on', editor.axisOn); };
  // Again when the screen changes size, and when the bar shows after being hidden (it can't be measured then).
  let queued = 0;
  const refit = (): void => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => fitToolbar()); };
  addEventListener('resize', refit);
  new ResizeObserver(refit).observe($('tools'));
}
