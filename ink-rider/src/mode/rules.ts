// What the player may do right now. Free draw is the defaults: today's game,
// everything allowed. The menu screens and the versus phases each set their
// own rules; the editor, the canvas input, the keyboard and the ride read them
// at the points where they act. Nothing here imports game code, so anything
// can import it.
import type { Ride } from '../physics/body';

/** A length of line that drawing and erasing both spend. */
export interface InkBudget {
  max: number;
  left: number;
}

export type RideRule =
  /** Ride as today: play, pause, restart, switch vehicle. */
  | 'free'
  /** Racing: no pause, no vehicle switch; after a crash, respawn. */
  | 'race'
  /** No riding (menus, drawing phase): the vehicle stays parked. */
  | 'off';

export type BannerKind = 'crashed' | 'lost' | 'finished';

export interface Rules {
  /** Draw, line and erase tools on the canvas. */
  draw: boolean;
  /** Placing and erasing flags; the map and clear-lines menu. */
  flags: boolean;
  /** Choosing a line type; without it every line is plain track. */
  lineTypes: boolean;
  ride: RideRule;
  /** Limit drawing and erasing by length; null for no limit. */
  ink: InkBudget | null;
  /** Out of bounds below this y (versus maps); null for the usual "far off the track". */
  killY: number | null;
  /** performance.now() when the race went; respawns take their ride time from it. */
  raceStart: number | null;
  /** Instead of the usual finish toast and message. */
  onFinish: ((ride: Ride) => void) | null;
  /** Fell out of bounds. */
  onLost: (() => void) | null;
  /** The ink ran out. */
  onInkOut: (() => void) | null;
  /** The crash/lost/finish banner text, instead of the usual. */
  banner: ((kind: BannerKind) => string) | null;
}

const FREE: Rules = {
  draw: true, flags: true, lineTypes: true, ride: 'free', ink: null, killY: null, raceStart: null,
  onFinish: null, onLost: null, onInkOut: null, banner: null,
};

export const rules: Rules = { ...FREE };

const listeners: (() => void)[] = [];

/** Back to the free-draw defaults, then apply `r`. */
export function setRules(r: Partial<Rules>): void {
  Object.assign(rules, FREE, r);
  for (const fn of listeners) fn();
}

/** Called after every setRules, e.g. to end a stroke the new rules forbid. */
export function onRulesChange(fn: () => void): void {
  listeners.push(fn);
}

/** Less than this much ink left counts as none. */
export const INK_EPS = 1;
