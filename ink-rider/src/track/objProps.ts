// Object settings ("props"): what an object can be set to beyond its two
// points (a platform's tilt, a wheel's speed and direction, a taco's
// duration, whether a pickup comes back). Each kind's settings are described
// here once, as data: the select panel builds its fields from it, and the
// wire, map files and the panel all check values with sanitizeProps.
//
// An object keeps only the settings that differ from the default (`o.p`,
// sparse), so most objects carry none and an object without any behaves
// exactly as before settings existed. Read them with prop(o, key).
//
// Every number is rounded to its step's decimals here, so whoever sets a
// value and everyone receiving it hold the very same number.
import type { ObjKind } from './objects';

export type PropValue = number | boolean | string;
export type ObjProps = Record<string, PropValue>;

export interface PropDef {
  /** Short: it goes on the wire and into map files. */
  key: string;
  label: string;
  /** num: a number; angle: degrees; bool: on/off; choice: one of `choices`. */
  kind: 'num' | 'angle' | 'bool' | 'choice';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Its slider goes up in multiples (speeds), not evenly. */
  log?: boolean;
  /**
   * The value when left out. null: it takes the map's or the game's (only
   * respawnS), so an empty field means "the default".
   */
  def: PropValue | null;
  /** Value, label. */
  choices?: [string, string][];
  tip?: string;
  /** Only shown, and only counts, while this other bool setting is on. */
  when?: string;
}

const DEG = 180 / Math.PI;

const speed = (max: number): PropDef => ({ key: 'speed', label: 'Speed', kind: 'num', min: 0.1, max, step: 0.05, unit: '×', log: true, def: 1, tip: 'How fast it moves, against the usual' });
const tilt = (tip = 'Clockwise from level'): PropDef => ({ key: 'tilt', label: 'Platform tilt', kind: 'angle', min: -90, max: 90, step: 1, unit: '°', def: 0, tip });
/** The whole object turned about a, clockwise: a gate from upright, a pendulum's or swing's rope from hanging down. */
const rot = (tip: string): PropDef => ({ key: 'rot', label: 'Angle', kind: 'angle', min: -180, max: 180, step: 1, unit: '°', def: 0, tip });
// Left out, a wheel turns the way it was dragged out (wheelDir): the panel shows that as the choice.
const dir: PropDef = { key: 'dir', label: 'Turns', kind: 'choice', def: null, choices: [['cw', 'Clockwise'], ['ccw', 'Anticlockwise']] };
const respawn: PropDef[] = [
  { key: 'respawn', label: 'Comes back', kind: 'bool', def: true, tip: 'Off: once taken, gone for good' },
  { key: 'respawnS', label: 'Back after', kind: 'num', min: 1, max: 120, step: 1, unit: 's', def: null, when: 'respawn', tip: 'Empty: the map\'s time' },
];
const dur = (def: number): PropDef => ({ key: 'dur', label: 'Lasts', kind: 'num', min: 1, max: 60, step: 0.5, unit: 's', def });
const power = (tip: string): PropDef => ({ key: 'power', label: 'Power', kind: 'num', min: 0.25, max: 2.5, step: 0.05, unit: '×', log: true, def: 1, tip });

/** Every kind's settings, in the panel's order. */
export const PROPS: Record<ObjKind, PropDef[]> = {
  spike: [],
  plat: [tilt(), speed(4), { key: 'w', label: 'Platform width', kind: 'num', min: 60, max: 400, step: 5, unit: 'px', def: 160 }],
  gate: [
    rot('Clockwise from upright: on its side it slides across'),
    { key: 'period', label: 'Cycle', kind: 'num', min: 1.5, max: 12, step: 0.1, unit: 's', def: 4, tip: 'Shut, up, open, down: one whole round' },
    { key: 'h', label: 'Bar height', kind: 'num', min: 40, max: 200, step: 5, unit: 'px', def: 90 },
  ],
  pend: [rot('Clockwise from hanging down: upside down it swings round the top'), speed(3), { key: 'amp', label: 'Swing', kind: 'angle', min: 10, max: 85, step: 1, unit: '°', def: 1.05 * DEG, tip: 'How far either side it swings' }],
  launch: [
    { key: 'every', label: 'Fires every', kind: 'num', min: 0.75, max: 10, step: 0.05, unit: 's', def: 2 },
    { key: 'v', label: 'Ball speed', kind: 'num', min: 200, max: 1200, step: 10, unit: 'px/s', def: 620 },
  ],
  swing: [rot('The whole swing, clockwise from hanging down'), tilt('Clockwise, on top of the swing\'s angle'), speed(3), { key: 'w', label: 'Platform width', kind: 'num', min: 60, max: 300, step: 5, unit: 'px', def: 130 },
    { key: 'amp', label: 'Swing', kind: 'angle', min: 10, max: 80, step: 1, unit: '°', def: 0.9 * DEG, tip: 'How far either side it swings' }],
  missile: [
    { key: 'every', label: 'Fires every', kind: 'num', min: 1.5, max: 15, step: 0.1, unit: 's', def: 4, tip: 'Two missiles each time' },
    { key: 'v', label: 'Missile speed', kind: 'num', min: 150, max: 800, step: 10, unit: 'px/s', def: 380 },
    { key: 'lock', label: 'Locks on within', kind: 'num', min: 60, max: 600, step: 10, unit: 'px', def: 170, tip: 'How near a rider a missile has to fly to lock on; once locked it keeps turning towards them within 150 px more' },
  ],
  ferris: [tilt(), speed(3), dir, { key: 'n', label: 'Gondolas', kind: 'num', min: 2, max: 12, step: 1, def: 6, tip: 'As many as fit round the wheel' }],
  slot: [speed(2.5), dir],
  mine: [power('How hard it throws you'), ...respawn],
  'c-taco': [dur(10), ...respawn],
  'c-coin': [],
  'c-zerog': [dur(4), ...respawn],
  'c-reverse': [dur(5), ...respawn],
  'i-bomb': [power('How hard its blast throws riders'), ...respawn],
  'i-laser': [power('How hard it knocks whoever it hits'), ...respawn],
  'i-zgblast': [power('How long whoever it hits floats'), ...respawn],
  'i-freeze': [power('How long whoever it hits stays frozen'), ...respawn],
  'i-boost': [power('How big a burst'), ...respawn],
  'i-superjump': [power('How high'), ...respawn],
};

const defOf = (kind: ObjKind, key: string): PropDef | undefined => PROPS[kind].find((d) => d.key === key);

/** A setting's value: the object's own, else the default (null: inherit). */
export function prop<T extends PropValue | null = number>(o: { kind: ObjKind; p?: ObjProps }, key: string): T {
  const v = o.p?.[key];
  return (v !== undefined ? v : defOf(o.kind, key)?.def ?? null) as T;
}

/** Decimals in a step (0.05 → 2). */
const decimals = (step = 1): number => { const s = String(step); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };

/** A number for a setting, checked: null if it isn't one; else clamped and rounded to its step's decimals. */
export function cleanNum(d: PropDef, v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const k = 10 ** decimals(d.step);
  let x = Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, v));
  if (d.step && d.step >= 1) x = Math.round(x / d.step) * d.step; // whole steps (5 px) are exact
  return Math.round(x * k) / k;
}

/** Is v the default (so it can be left out)? Numbers compare as they'd be shown. */
function isDefault(d: PropDef, v: PropValue): boolean {
  if (d.def === null) return false;
  if (typeof d.def === 'number' && typeof v === 'number') return cleanNum(d, d.def) === v;
  return d.def === v;
}

/**
 * Settings from the wire, a map file or the panel, checked against the
 * kind's: unknown keys and wrong types dropped, numbers clamped and rounded,
 * defaults left out. Undefined when nothing is left.
 */
export function sanitizeProps(kind: ObjKind, raw: unknown): ObjProps | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>, out: ObjProps = {};
  for (const d of PROPS[kind]) {
    if (!Object.hasOwn(r, d.key)) continue;
    let v: PropValue | null = null;
    const x = r[d.key];
    if (d.kind === 'num' || d.kind === 'angle') v = cleanNum(d, x);
    else if (d.kind === 'bool') v = typeof x === 'boolean' ? x : null;
    else v = typeof x === 'string' && d.choices?.some(([c]) => c === x) ? x : null;
    if (v !== null && !isDefault(d, v)) out[d.key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Equal settings (both sanitized)? */
export function sameProps(a: ObjProps | undefined, b: ObjProps | undefined): boolean {
  const ka = Object.keys(a ?? {}), kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every((k) => a![k] === b?.[k]);
}

/** A setting's value turned into radians (angles are kept in degrees). */
export const propRad = (o: { kind: ObjKind; p?: ObjProps }, key: string): number => prop(o, key) / DEG;
