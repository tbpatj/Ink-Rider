// Content filters: what a race or versus match leaves out. The host picks
// them with the match's options ("Usable items" off, or anything ticked off
// in the grid); every client applies the same set. Nothing on the track is
// changed: a disabled line type rides (and draws) as plain track, and
// disabled objects and pickups are skipped by the physics, the drawing and
// pickups. Free draw has everything on.
//
// Content ids: `l:<type>` for a line type, otherwise an object kind.
import { LINE_TYPES, TYPE_ORDER, type LineTypeId } from './lineTypes';
import { OBJ_INFO, OBJ_KINDS, type ObjKind } from './objects';

export interface ContentOpts {
  /** Usable items (their pickups) at all. */
  items: boolean;
  /** Content ids switched off. */
  off: string[];
}

export const DEFAULT_CONTENT: ContentOpts = { items: true, off: [] };

/** Line types that can be switched off: everything but plain track and scenery. */
export const FILTER_LINE_TYPES: LineTypeId[] = TYPE_ORDER.filter((t) => t !== 'n' && t !== 's');

/** Every id the grid offers, in its order. */
export const CONTENT_IDS: string[] = [...FILTER_LINE_TYPES.map((t) => `l:${t}`), ...OBJ_KINDS];
const VALID = new Set(CONTENT_IDS);

/** The options from the wire, checked. */
export function sanitizeContent(x: unknown): ContentOpts {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<ContentOpts>;
  const off = Array.isArray(o.off) ? [...new Set(o.off.filter((id): id is string => typeof id === 'string' && VALID.has(id)))] : [];
  return { items: o.items !== false, off };
}

/** In force now. */
const active = { items: true, off: new Set<string>() };
/** Goes up each time the filters in force change, for caches of what is solid or in play. */
export let contentVersion = 0;

/** Put a match's filters in force, or with null take them all away (free draw, menus). */
export function setContent(c: ContentOpts | null): void {
  const items = c ? c.items : true, off = c ? c.off : [];
  if (items === active.items && off.length === active.off.size && off.every((id) => active.off.has(id))) return;
  active.items = items;
  active.off = new Set(off);
  contentVersion++;
}

/** Is this object kind (or pickup) in play under some options (the ones in force when left out)? */
export function objOn(k: ObjKind, c?: ContentOpts): boolean {
  const items = c ? c.items : active.items;
  if (!items && OBJ_INFO[k].cat === 'item') return false;
  return c ? !c.off.includes(k) : !active.off.has(k);
}

/** Is this line type in play (else it's plain track)? */
export const lineOn = (t: LineTypeId, c?: ContentOpts): boolean => (c ? !c.off.includes(`l:${t}`) : !active.off.has(`l:${t}`));

/** How a line of type t rides and draws now. */
export const rideType = (t: LineTypeId): LineTypeId => (active.off.size && active.off.has(`l:${t}`) ? 'n' : t);

/** A content id's name, for messages. */
export const contentName = (id: string): string => (id.startsWith('l:') ? LINE_TYPES[id.slice(2) as LineTypeId]?.name : OBJ_INFO[id as ObjKind]?.name) ?? id;
