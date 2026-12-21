// The select tool's panel: what's selected, and what can be set on it. A
// sidebar on the right on wide screens; on phones a sheet that can be
// minimised to its header (styles/select.css). Its fields come from the
// settings' schema (track/objProps.ts), so a new setting needs nothing here.
//
// Lines: one row with the line types (retypes them all). Objects: grouped by
// kind, each collapsible; a group of several starts with an "All" row that
// sets every one of them at once.
//
// Numbers: a slider and a text field. Typing is checked as you go (marked if
// it isn't a number in range) and applied on Enter or leaving the field,
// clamped to the range (which it then says); Esc puts the value back. A field
// being used isn't overwritten by changes coming in.
import { $ } from '../dom';
import { editor, eraseIds, retypeSegs } from '../editor/editor';
import {
  clearSelection, propNow, pruneSelection, sel, selCount, selectedObjs, selectedSegs, setProp, setSize, sizeOf, sizeRange,
} from '../editor/select';
import { game } from '../game/ride';
import { rules } from '../mode/rules';
import { flush } from '../net/sync';
import { cam, screenToWorldDelta, toScreen, view } from '../render/camera';
import { flags } from '../track/flags';
import { LINE_TYPES, TYPE_ORDER } from '../track/lineTypes';
import { OBJ_INFO, OBJ_KINDS, objs, objVersion, type Obj, type ObjKind } from '../track/objects';
import { cleanNum, PROPS, whenHolds, type PropDef, type PropValue } from '../track/objProps';
import { segVersion } from '../track/track';
import { objIconHtml, setIcon } from './icons';

/** Reads and writes one setting on one or more objects. */
interface Target {
  /** The value now: the first object's, and whether the others differ. */
  get(): { v: PropValue | null; mixed: boolean };
  set(v: PropValue | null): void;
}

/** Each field's "show what it holds now" (skipped while it's being used). */
let refreshers: (() => void)[] = [];
/** Run before the panel is rebuilt: stops anything still going in the old one (a held stepper). */
let cleanups: (() => void)[] = [];
let builtFor = -1, shownObj = -1, shownSeg = -1;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A number as a field shows it: no trailing zeros, the step's decimals at most. */
function fmt(d: PropDef, v: number): string {
  const s = String(d.step ?? 1), dec = s.includes('.') ? s.length - s.indexOf('.') - 1 : 0;
  return String(Number(v.toFixed(dec)));
}

/** The map's respawn, for an empty "back after" field: its seconds, or never. */
const mapRespawn = (): string => { const s = rules.respawn !== undefined ? rules.respawn : flags.opts.respawn !== undefined ? flags.opts.respawn : 8; return s === null ? 'never' : String(s); };

// ---- Fields

/** A slider (log for speeds) and a checked text field. */
function numField(d: PropDef, t: Target): HTMLElement {
  const row = el('div', 'field'), label = el('label', '', d.label), hint = el('small', 'hint');
  if (d.tip) label.title = d.tip;
  label.append(hint);
  const min = d.min ?? 0, max = d.max ?? 100, log = !!d.log && min > 0;
  const slider = el('input'), text = el('input', 'num'), unit = el('span', 'unit', d.unit ?? '');
  slider.type = 'range';
  slider.tabIndex = -1;
  if (log) { slider.min = '0'; slider.max = '1000'; slider.step = '1'; } else { slider.min = String(min); slider.max = String(max); slider.step = String(d.step ?? 1); }
  const toSlider = (v: number): string => (log ? String(Math.round((Math.log(v / min) / Math.log(max / min)) * 1000)) : String(v));
  const fromSlider = (): number => (log ? min * (max / min) ** (Number(slider.value) / 1000) : Number(slider.value));
  text.type = 'text';
  text.inputMode = 'decimal';
  text.autocomplete = 'off';
  text.spellcheck = false;
  text.setAttribute('aria-label', d.label);
  const inherit = d.def === null;
  let sliding = false, hintTimer = 0;
  /** The text show() last put in the box: leaving it as it was changes nothing (a "Mixed" field stays mixed). */
  let shown = '';

  const show = (): void => {
    const { v, mixed } = t.get();
    text.placeholder = mixed ? 'Mixed' : inherit ? mapRespawn() : '';
    if (inherit) text.title = `Empty: the map's time (${mapRespawn()}${mapRespawn() === 'never' ? '' : ' s'})`;
    text.value = shown = mixed || v === null ? '' : fmt(d, v as number);
    slider.value = toSlider(typeof v === 'number' ? v : typeof d.def === 'number' ? d.def : min);
    text.removeAttribute('aria-invalid');
  };
  const say = (s: string): void => { hint.textContent = s; clearTimeout(hintTimer); if (s) hintTimer = window.setTimeout(() => { hint.textContent = ''; }, 2200); };
  /** What's typed: a number (',' works as the point), null for empty, NaN for neither. */
  const typed = (): number | null => { const s = text.value.trim().replace(',', '.'); return s === '' ? null : /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; };
  const apply = (): void => {
    if (text.value === shown) { text.removeAttribute('aria-invalid'); say(''); return; }
    const v = typed();
    if (v === null) { if (inherit) t.set(null); show(); return; }
    if (Number.isNaN(v)) { say('Not a number'); show(); return; }
    const c = cleanNum(d, v)!;
    if (v > max) say(`Max ${fmt(d, max)}`); else if (v < min) say(`Min ${fmt(d, min)}`);
    t.set(c);
    show();
  };
  text.addEventListener('input', () => {
    const v = typed(), bad = Number.isNaN(v) || (v !== null && (v < min || v > max)) || (v === null && !inherit);
    if (bad) text.setAttribute('aria-invalid', 'true'); else text.removeAttribute('aria-invalid');
    say(bad ? `${fmt(d, min)} to ${fmt(d, max)}${d.unit ? ` ${d.unit}` : ''}` : '');
  });
  text.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the game's keys don't count while typing
    if (e.key === 'Enter') { e.preventDefault(); apply(); text.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); show(); say(''); text.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const v = typed(), base = typeof v === 'number' && !Number.isNaN(v) ? v : (t.get().v as number | null) ?? (typeof d.def === 'number' ? d.def : min);
      text.value = fmt(d, cleanNum(d, base + (e.key === 'ArrowUp' ? 1 : -1) * (d.step ?? 1) * (e.shiftKey ? 10 : 1))!);
      apply();
    }
  });
  text.addEventListener('blur', apply);
  slider.addEventListener('pointerdown', () => { sliding = true; });
  slider.addEventListener('input', () => { sliding = true; const v = cleanNum(d, fromSlider())!; text.value = fmt(d, v); t.set(v); });
  const done = (): void => { sliding = false; slider.blur(); };
  slider.addEventListener('change', done);
  slider.addEventListener('pointerup', done);
  slider.addEventListener('pointercancel', done);
  refreshers.push(() => { if (!sliding && document.activeElement !== text) show(); });

  const ctl = el('div', 'ctl');
  // Small whole-number settings (how many gondolas): − and + too, held to repeat.
  const steppers = (d.step ?? 1) >= 1 && max - min <= 20;
  if (steppers) ctl.append(stepper('−', -1), text, ...(d.unit ? [unit] : []), stepper('+', 1));
  else ctl.append(slider, text, unit);
  row.append(label, ctl);
  show();
  return row;

  function stepper(sym: string, dir: number): HTMLButtonElement {
    const b = el('button', 'step', sym);
    b.tabIndex = -1;
    b.setAttribute('aria-label', `${dir > 0 ? 'More' : 'Fewer'} ${d.label.toLowerCase()}`);
    let timer = 0;
    const bump = (): void => { const v = (t.get().v as number | null) ?? (d.def as number); t.set(cleanNum(d, v + dir * (d.step ?? 1))); show(); };
    const stop = (): void => { clearTimeout(timer); clearInterval(timer); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); bump(); stop(); timer = window.setTimeout(() => { timer = window.setInterval(bump, 90); }, 400); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    cleanups.push(stop);
    return b;
  }
}

/** An on/off switch. */
function boolField(d: PropDef, t: Target): HTMLElement {
  const row = el('label', 'field sw'), box = el('input');
  box.type = 'checkbox';
  box.tabIndex = -1;
  row.append(el('span', '', d.label), box, el('i'));
  if (d.tip) row.title = d.tip;
  const show = (): void => { const { v, mixed } = t.get(); box.checked = v === true; box.indeterminate = mixed; };
  box.addEventListener('change', () => { t.set(box.checked); box.blur(); });
  refreshers.push(show);
  show();
  return row;
}

/** One of a few: a segmented row. */
function choiceField(d: PropDef, t: Target): HTMLElement {
  const row = el('div', 'field'), seg = el('div', 'seg');
  row.append(el('label', '', d.label), seg);
  const buttons = (d.choices ?? []).map(([v, name]) => {
    const b = el('button', '', name);
    b.tabIndex = -1;
    b.onclick = () => { t.set(v); show(); };
    seg.append(b);
    return [v, b] as const;
  });
  const show = (): void => { const { v, mixed } = t.get(); for (const [c, b] of buttons) b.classList.toggle('on', !mixed && c === v); };
  refreshers.push(show);
  show();
  return row;
}

const field = (d: PropDef, t: Target): HTMLElement => (d.kind === 'bool' ? boolField(d, t) : d.kind === 'choice' ? choiceField(d, t) : numField(d, t));

/** A setting on objects (ids, so it always reads the object as it is now). */
function propTarget(ids: string[], key: string): Target {
  const now = (): Obj[] => ids.map((id) => objs.get(id)).filter((o): o is Obj => !!o);
  return {
    get() {
      const list = now(), v = list.length ? propNow(list[0], key) : null;
      return { v, mixed: list.some((o) => propNow(o, key) !== v) };
    },
    set(v) { for (const o of now()) if (propNow(o, key) !== v) setProp(o, key, v); },
  };
}

/** The settings of one object, or of several of one kind. A `when` setting is greyed while its switch is off. */
function propFields(kind: ObjKind, ids: string[]): HTMLElement[] {
  const rows: HTMLElement[] = [];
  for (const d of PROPS[kind]) {
    const t = propTarget(ids, d.key), row = field(d, t);
    if (d.when) {
      const key = d.when.split('=')[0], on = propTarget(ids, key);
      const grey = (): void => { const v = on.get(), off = !v.mixed && !whenHolds(d, () => v.v); row.classList.toggle('off', off); for (const i of row.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) i.disabled = off; };
      refreshers.push(grey);
      grey();
    }
    rows.push(row);
  }
  return rows;
}

/** An object's size (a rope's length, a wheel's radius), if its kind has one. */
function sizeField(o: Obj): HTMLElement | null {
  const name = OBJ_INFO[o.kind].size;
  if (!name) return null;
  const [min, max] = sizeRange(o);
  const d: PropDef = { key: 'size', label: name, kind: 'num', min, max, step: 1, unit: 'px', def: min };
  return numField(d, {
    get: () => { const cur = objs.get(o.id); return { v: cur ? Math.round(sizeOf(cur)) : null, mixed: false }; },
    set: (v) => { const cur = objs.get(o.id); if (cur && typeof v === 'number') setSize(cur, v); },
  });
}

// ---- Building the panel

function linesGroup(): HTMLElement {
  const list = selectedSegs(), g = el('details', 'selGroup');
  g.open = true;
  const sum = el('summary');
  sum.append(el('span', 'name', list.length === 1 ? 'Line' : 'Lines'), el('small', '', String(list.length)));
  const types = el('div', 'types');
  const all = (t: string): boolean => list.every((s) => s.type === t);
  const typeButtons: [string, HTMLButtonElement][] = [];
  for (const t of TYPE_ORDER) {
    const T = LINE_TYPES[t], b = el('button');
    b.tabIndex = -1;
    b.title = `${T.name}: ${T.tip}`;
    b.innerHTML = `<i style="background:${T.color}"></i>`;
    b.append(T.name);
    b.classList.toggle('on', all(t));
    b.onclick = () => { if (retypeSegs(selectedSegs(), t)) flush(); for (const [c, x] of typeButtons) x.classList.toggle('on', all(c)); };
    typeButtons.push([t, b]);
    types.append(b);
  }
  refreshers.push(() => { const now = selectedSegs(); for (const [c, x] of typeButtons) x.classList.toggle('on', now.length > 0 && now.every((s) => s.type === c)); });
  const del = el('button', 'del', list.length === 1 ? 'Delete line' : `Delete ${list.length} lines`);
  del.tabIndex = -1;
  del.onclick = () => { eraseIds(new Set(sel.segs)); sel.segs.clear(); sel.version++; };
  g.append(sum, el('div', 'note', 'Change their type:'), types, del);
  return g;
}

/** One of several objects of a kind: a collapsible row with its settings. */
function objRow(o: Obj, n: number, open: boolean): HTMLElement {
  const row = el('details', 'selItem');
  row.open = open;
  const sum = el('summary');
  sum.append(el('span', 'name', `${OBJ_INFO[o.kind].name} ${n}`));
  row.append(sum, objBody(o));
  return row;
}

/** An object's settings, and buttons to show it and delete it. */
function objBody(o: Obj): HTMLElement {
  const body = el('div', 'body'), size = sizeField(o), fields = propFields(o.kind, [o.id]);
  if (size) body.append(size);
  body.append(...fields);
  if (!size && !fields.length) body.append(el('div', 'note', 'Nothing to set. Move it with its handle.'));
  const acts = el('div', 'acts'), show = el('button', '', 'Show'), del = el('button', 'del', 'Delete');
  show.tabIndex = del.tabIndex = -1;
  show.onclick = () => { const cur = objs.get(o.id); if (cur) { cam.x = cur.x1; cam.y = cur.y1; cam.follow = false; } };
  del.onclick = () => { eraseIds(new Set([o.id])); sel.objs.delete(o.id); sel.version++; };
  acts.append(show, del);
  body.append(acts);
  return body;
}

function build(): void {
  // A value being typed is kept (leaving the box applies it) before its box goes.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && $('selBody').contains(focused)) focused.blur();
  for (const c of cleanups) c();
  cleanups = [];
  refreshers = [];
  const body = $('selBody'), parts: HTMLElement[] = [];
  if (sel.segs.size) parts.push(linesGroup());
  const list = selectedObjs(), byKind = new Map<ObjKind, Obj[]>();
  for (const o of list) (byKind.get(o.kind) ?? byKind.set(o.kind, []).get(o.kind)!).push(o);
  const single = list.length === 1 && !sel.segs.size;
  for (const kind of OBJ_KINDS) {
    const group = byKind.get(kind);
    if (!group) continue;
    const info = OBJ_INFO[kind], g = el('details', 'selGroup');
    g.open = byKind.size === 1;
    const sum = el('summary');
    sum.innerHTML = objIconHtml(info);
    sum.append(el('span', 'name', info.name), el('small', '', String(group.length)));
    g.append(sum);
    if (group.length > 1 && PROPS[kind].length) {
      const all = el('details', 'selItem all');
      all.open = true;
      const s = el('summary');
      s.append(el('span', 'name', `All ${group.length}`));
      const b = el('div', 'body');
      b.append(...propFields(kind, group.map((o) => o.id)));
      all.append(s, b);
      g.append(all);
    }
    // One of a kind: its settings straight under the group; several: a row each.
    if (group.length === 1) g.append(objBody(group[0]));
    else group.forEach((o, i) => g.append(objRow(o, i + 1, single)));
    parts.push(g);
  }
  body.replaceChildren(...parts);
}

/**
 * Keep the selection in sight: if what was just selected is under the panel
 * (a phone's sheet), the view moves it to the middle of what's left of the
 * screen (above the sheet, or beside it).
 */
function revealSelection(): void {
  // Not while the camera follows a ride, and not for someone else's erase: only for what we just picked (the latest).
  if ((game.ride && !game.ride.paused && cam.follow) || sel.remote) return;
  const panel = $('selPanel').getBoundingClientRect(), first = selectedObjs().at(-1) ?? selectedSegs().at(-1);
  if (!first || !panel.width) return;
  const p = toScreen(first.x1, first.y1);
  if (p.x < panel.left || p.x > panel.right || p.y < panel.top || p.y > panel.bottom) return;
  // A sheet across the bottom leaves the space above it; one down the side, the space beside it.
  const wide = panel.width > view.w * 0.6, tx = wide ? view.w / 2 : panel.left / 2, ty = wide ? Math.max(60, panel.top / 2) : view.h / 2;
  const d = screenToWorldDelta(p.x - tx, p.y - ty);
  cam.x += d.x; cam.y += d.y;
}

/** Each frame: show or hide, rebuild if the selection changed, else bring the values up to date. */
export function syncSelPanel(): void {
  pruneSelection();
  const panel = $('selPanel'), show = editor.tool === 'select' && rules.select && selCount() > 0;
  if (panel.hidden !== !show) panel.hidden = !show;
  if (!show) { builtFor = -1; return; }
  if (builtFor !== sel.version) {
    builtFor = sel.version;
    const n = selCount();
    $('selCount').textContent = String(n);
    build();
    shownObj = objVersion; shownSeg = segVersion;
    if (!sel.drag && !sel.rect) revealSelection();
  } else if (shownObj !== objVersion || shownSeg !== segVersion) {
    shownObj = objVersion; shownSeg = segVersion;
    for (const r of refreshers) r();
  }
}

export function initSelectPanel(): void {
  const panel = $('selPanel');
  setIcon($('selMin'), 'minimize');
  setIcon($('selClear'), 'close');
  $('selMin').onclick = () => {
    const min = panel.classList.toggle('min');
    $('selMin').setAttribute('aria-expanded', String(!min));
    $('selMin').title = min ? 'Show the settings' : 'Minimise';
  };
  $('selClear').onclick = () => clearSelection();
  // Nothing in the panel keeps the keyboard but its text fields: buttons and
  // summaries let go once used, so Space, Delete and the tool keys still work.
  panel.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
  panel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('summary')) requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.closest?.('summary') && (document.activeElement as HTMLElement).blur());
  });
  // A wheel over the panel scrolls it, not the view (the canvas zooms on its own wheel).
  panel.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
}
