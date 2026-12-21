// Pickups: things on the track you ride through. Collectables act on you at
// once; items go in your hands to use later (tap or click, or E). Pure data:
// what each is called, its colour and how often a versus roll hands it out
// (its picture, by its id, is in render/pickupArt.ts). What each does is game
// code (game/effects.ts, game/items.ts). Each one is an object kind on the
// track: `c-taco`, `i-bomb` (track/objects.ts builds them from these tables).

export type CollectId = 'taco' | 'coin' | 'zerog' | 'reverse';
export type ItemId = 'bomb' | 'laser' | 'zgblast' | 'freeze' | 'boost' | 'superjump';
/** Any pickup: also what names its picture (render/pickupArt.ts). */
export type PickupId = CollectId | ItemId;

export interface PickupInfo {
  name: string;
  tip: string;
  /** How likely a versus roll is to give this pickup to place (0: never). */
  weight: number;
  /** The pickup's colour on the track. */
  color: string;
}

export interface ItemInfo extends PickupInfo {
  /** Aimed at where you tap; otherwise it just happens. */
  aim: boolean;
  /** Its weight in a versus roll (beside the line types' and objects'), to put it straight into your hands (0: never). */
  give: number;
}

export const COLLECTS: Record<CollectId, PickupInfo> = {
  taco: { name: 'Taco', tip: 'A good long while where crashes can\'t knock you off', weight: 0.6, color: '#f59e0b' },
  coin: { name: 'Coin', tip: 'Bonus point in versus (one per coin, per round)', weight: 0.6, color: '#eab308' },
  zerog: { name: 'Zero-G', tip: 'No gravity for a few seconds', weight: 0.6, color: '#8b5cf6' },
  reverse: { name: 'Reverse', tip: 'Your controls swap for a few seconds (a bad one)', weight: 0.6, color: '#db2777' },
};

export const ITEMS: Record<ItemId, ItemInfo> = {
  bomb: { name: 'Bomb', tip: 'Drop it: it rolls and blows up after 5 s, launching anyone near. Riding into it sets it off', weight: 0.5, color: '#1f2937', aim: false, give: 0.35 },
  laser: { name: 'Laser', tip: 'Shoot where you tap: crashes whoever it hits', weight: 0.5, color: '#ef4444', aim: true, give: 0.35 },
  zgblast: { name: 'Zero-G blast', tip: 'Shoot where you tap: whoever it hits loses gravity', weight: 0.5, color: '#8b5cf6', aim: true, give: 0.3 },
  freeze: { name: 'Freeze', tip: 'Shoot where you tap: whoever it hits freezes in place', weight: 0.5, color: '#0ea5e9', aim: true, give: 0.3 },
  boost: { name: 'Boost', tip: 'A burst of speed the way you face', weight: 0.5, color: '#e11d48', aim: false, give: 0.35 },
  superjump: { name: 'Super jump', tip: 'A big jump, even in the air', weight: 0.5, color: '#16a34a', aim: false, give: 0.35 },
};

export const COLLECT_IDS = Object.keys(COLLECTS) as CollectId[];
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const isItemId = (v: unknown): v is ItemId => typeof v === 'string' && Object.hasOwn(ITEMS, v);

/** Radius of a pickup's badge on the track. */
export const PICKUP_BADGE_R = 13;
/** How far a pickup's badge bobs up and down. */
export const PICKUP_BOB = 3;
/** How close a ride has to come to take a pickup: anywhere on its badge, wherever it has bobbed to. */
export const PICKUP_R = PICKUP_BADGE_R + PICKUP_BOB;
