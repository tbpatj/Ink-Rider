// The drawing toolbar: tools, the line-type picker, snapping, map and clear,
// and on phones the "more" menu holding the buttons that do not fit.
import { $, canvas } from '../dom';
import { clearMine, editor, type Tool } from '../editor/editor';
import { LINE_TYPES, TYPE_ORDER, type LineTypeId } from '../track/lineTypes';
import { iconSvg, type IconName } from './icons';
import { closeMenus } from './rideUi';

export function setTool(t: Tool): void {
  editor.tool = t;
  for (const b of document.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  canvas.className = t === 'pan' ? 'pan' : t === 'erase' ? 'erase' : '';
}

export function setLineType(t: LineTypeId): void {
  editor.lineType = t;
  const b = $('typeBtn'), T = LINE_TYPES[t];
  b.style.setProperty('--lt', T.color);
  b.title = `Line type: ${T.name} (T)`;
  b.setAttribute('aria-label', b.title);
  for (const el of $('typeMenu').children) el.classList.toggle('on', (el as HTMLElement).dataset.type === t);
  if (editor.tool !== 'draw' && editor.tool !== 'line') setTool('draw');
}

/** The next line type, for the T key. */
export const nextLineType = (): LineTypeId => TYPE_ORDER[(TYPE_ORDER.indexOf(editor.lineType) + 1) % TYPE_ORDER.length];

/** The phone menu: the toolbar buttons that do not fit, with their names. */
const MORE: [string, string][] = [['snap', 'Snap to line ends'], ['axis', 'Axis snap'], ['mapBtn', 'Save or load a map'], ['clear', 'Clear my lines']];

function renderMore(): void {
  $('moreMenu').replaceChildren(...MORE.map(([id, label]) => {
    const src = $(id), el = document.createElement('button');
    el.innerHTML = `${iconSvg(src.dataset.icon as IconName)}<span></span>`;
    (el.lastChild as HTMLElement).textContent = label;
    el.classList.toggle('on', src.classList.contains('on'));
    el.onclick = () => { src.click(); renderMore(); if (id === 'mapBtn' || id === 'clear') $('moreMenu').hidden = true; };
    return el;
  }));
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
  $('typeBtn').onclick = () => { const open = $('typeMenu').hidden; closeMenus(); $('typeMenu').hidden = !open; };
  $('more').onclick = () => { const open = $('moreMenu').hidden; closeMenus(); if (open) renderMore(); $('moreMenu').hidden = !open; };
  setLineType('n');
  $('snap').onclick = () => { editor.snapOn = !editor.snapOn; $('snap').classList.toggle('on', editor.snapOn); };
  $('axis').onclick = () => { editor.axisOn = !editor.axisOn; $('axis').classList.toggle('on', editor.axisOn); };
  $('clear').onclick = clearMine;
}
