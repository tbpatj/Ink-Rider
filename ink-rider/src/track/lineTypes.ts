export type LineTypeId = 'n' | 's' | 'b' | 'k' | 'g' | 'o' | 'h' | 't';

export interface LineType {
  name: string;
  color: string;
  tip: string;
}

/** Line types. Scenery is only drawn; the others change how you ride on them. */
export const LINE_TYPES: Record<LineTypeId, LineType> = {
  n: { name: 'Track', color: '#111111', tip: 'A normal line' },
  s: { name: 'Scenery', color: '#9ca3af', tip: 'Decoration: riders pass through it' },
  b: { name: 'Boost', color: '#e11d48', tip: 'Speeds you up the way it was drawn' },
  k: { name: 'Sticky', color: '#9333ea', tip: 'Holds your wheels on, even upside down' },
  g: { name: 'Gravity', color: '#2563eb', tip: 'Gravity turns to pull you into it' },
  o: { name: 'Bouncy', color: '#f59e0b', tip: 'Springs you back off' },
  h: { name: 'Honey', color: '#b45309', tip: 'Sticky-sweet: slows down whatever rolls or slides on it' },
  t: { name: 'Trap', color: '#78716c', tip: 'Crumbles away just after you ride onto it (back when you restart)' },
};

/** Picker order, and the order T steps through. */
export const TYPE_ORDER: LineTypeId[] = ['n', 's', 'b', 'k', 'g', 'o', 'h', 't'];

export const isLineType = (t: unknown): t is LineTypeId =>
  typeof t === 'string' && Object.hasOwn(LINE_TYPES, t);
