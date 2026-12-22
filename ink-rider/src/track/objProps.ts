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
  /**
   * Only counts (the panel greys it out otherwise) while another setting
   * allows: `key` while that bool is on, `key=value` while that one is set to value.
   */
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
const num = (key: string, label: string, min: number, max: number, step: number, unit: string, def: number, more: Partial<PropDef> = {}): PropDef =>
  ({ key, label, kind: 'num', min, max, step, unit, def, ...more });
const bool = (key: string, label: string, def: boolean, tip?: string, more: Partial<PropDef> = {}): PropDef => ({ key, label, kind: 'bool', def, tip, ...more });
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
  bubble: [num('g', 'Gravity', -1, 1, 0.05, '×', 0, { tip: '0: none at all, 1: as usual, below 0: it pulls the other way' })],
  wind: [
    num('v', 'Wind speed', 100, 1500, 10, 'px/s', 600, { tip: 'Riders slower than this along it are pushed, faster ones held back' }),
    num('drag', 'Strength', 0.2, 4, 0.05, '×', 1, { log: true, tip: 'How quickly it brings riders to its speed' }),
    num('w', 'Width', 40, 400, 5, 'px', 120),
  ],
  bumper: [
    { key: 'shape', label: 'Shape', kind: 'choice', def: 'round', choices: [['round', 'Round'], ['bar', 'Bar']] },
    num('power', 'Bounce', 200, 1600, 10, 'px/s', 700, { tip: 'How fast it throws you back out' }),
    num('r', 'Radius', 10, 60, 1, 'px', 22, { when: 'shape=round' }),
    num('w', 'Bar length', 40, 300, 5, 'px', 120, { when: 'shape=bar' }),
    { ...tilt(), label: 'Bar tilt', when: 'shape=bar' },
  ],
  belt: [num('v', 'Belt speed', 20, 800, 10, 'px/s', 220), bool('rev', 'Reverse', false, 'Runs from where you let go to where you started')],
  tele: [
    num('cd', 'Cooldown', 0.5, 20, 0.5, 's', 2, { tip: 'How long before the same rider can go through again' }),
    bool('two', 'Both ways', false, 'The exit takes riders back to the entry too'),
    bool('keep', 'Keep speed', true, 'Off: riders come out standing still'),
  ],
  seesaw: [
    { key: 'mode', label: 'Flips', kind: 'choice', def: 'auto', choices: [['auto', 'By itself'], ['touch', 'When ridden']], tip: 'When ridden: it rests tipped one way until someone rides onto it' },
    { ...tilt(), label: 'Angle', tip: 'Clockwise from level: the middle it flips about (90: standing up)' },
    num('amp', 'Flip angle', 5, 45, 1, '°', 22, { tip: 'How far either side it tips' }),
    num('period', 'Cycle', 1, 12, 0.1, 's', 3, { when: 'mode=auto', tip: 'Over and back: one whole round' }),
    num('flip', 'Flip time', 0.1, 2, 0.05, 's', 0.3, { tip: 'Quicker throws harder (a long plank is held to a safe speed)' }),
    num('w', 'Length', 80, 400, 5, 'px', 220),
  ],
  pad: [
    { key: 'mode', label: 'Launch', kind: 'choice', def: 'spring', choices: [['spring', 'Springs out'], ['flip', 'Catapult']], tip: 'Catapult: a paddle hinged at one end flips its free end up' },
    { ...rot('Clockwise from straight up: the way it throws'), when: 'mode=spring' },
    num('stroke', 'Spring', 20, 120, 5, 'px', 50, { when: 'mode=spring', tip: 'How far it springs out' }),
    { key: 'hinge', label: 'Hinge', kind: 'choice', def: 'left', choices: [['left', 'Left end'], ['right', 'Right end']], when: 'mode=flip', tip: 'Which end it turns about; the other end throws' },
    { ...tilt('Clockwise from level: how the paddle lies at rest'), min: -60, max: 60, label: 'Rest angle', when: 'mode=flip' },
    num('swing', 'Swing', 20, 120, 1, '°', 60, { when: 'mode=flip', tip: 'How far it flips: where it stops is the way it throws' }),
    num('delay', 'Delay', 0, 3, 0.05, 's', 0.5, { tip: 'How long after you stop on it before it goes' }),
    num('v', 'Launch speed', 300, 1200, 10, 'px/s', 900, { tip: 'For a catapult, its tip\'s: nearer the hinge goes slower' }),
    num('w', 'Width', 40, 200, 5, 'px', 90),
  ],
  cannon: [
    num('v', 'Power', 300, 1800, 10, 'px/s', 1000, { tip: 'How fast it fires you' }),
    num('auto', 'Fires by itself', 0, 10, 0.5, 's', 0, { tip: 'Seconds after you get in; 0: only when you jump or tap' }),
    bool('sweep', 'Swings its aim', false, 'Turns to and fro about where it was aimed'),
    num('amp', 'Swing', 5, 90, 1, '°', 35, { when: 'sweep', tip: 'How far either side it turns' }),
    num('period', 'Swing time', 1, 10, 0.1, 's', 3, { when: 'sweep', tip: 'One whole swing, there and back' }),
  ],
  block: [
    { key: 'mat', label: 'Made of', kind: 'choice', def: 'wood', choices: [['foam', 'Foam: a kick sends it flying'], ['wood', 'Wood'], ['stone', 'Stone: heavy'], ['iron', 'Iron: very heavy']], tip: 'What it weighs, with its size: the heavier, the slower it is to push' },
    { ...tilt('Clockwise, as it\'s put down'), label: 'Angle' },
  ],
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

/** Does a setting count now (its `when`), given how to read another one? */
export function whenHolds(d: PropDef, get: (key: string) => PropValue | null): boolean {
  if (!d.when) return true;
  const i = d.when.indexOf('=');
  if (i < 0) return get(d.when) !== false;
  return String(get(d.when.slice(0, i))) === d.when.slice(i + 1);
}

/** Equal settings (both sanitized)? */
export function sameProps(a: ObjProps | undefined, b: ObjProps | undefined): boolean {
  const ka = Object.keys(a ?? {}), kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every((k) => a![k] === b?.[k]);
}

/** A setting's value turned into radians (angles are kept in degrees). */
export const propRad = (o: { kind: ObjKind; p?: ObjProps }, key: string): number => prop(o, key) / DEG;
