// The ride's hold keys (gas, brake, the leans) come from more than one place:
// the keyboard and the touch pad. Each keeps its own set, and a key is down
// while any of them holds it, so letting go on one never cancels the other.
import { game } from '../game/ride';
import type { Controls } from '../physics/body';

export type HoldKey = keyof Controls;
type Source = 'keyboard' | 'touch';

const sources: Record<Source, Set<HoldKey>> = { keyboard: new Set(), touch: new Set() };

/** `source` holds `key` down, or lets go of it. */
export function hold(source: Source, key: HoldKey, on: boolean): void {
  if (on) sources[source].add(key); else sources[source].delete(key);
  game.keys[key] = sources.keyboard.has(key) || sources.touch.has(key);
}

/** `source` lets go of everything it holds. */
export function releaseAll(source: Source): void {
  for (const k of [...sources[source]]) hold(source, k, false);
}
