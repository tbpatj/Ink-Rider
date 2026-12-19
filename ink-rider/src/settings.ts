// The player's own preferences, kept between visits when the page may use
// localStorage (the sandboxed iframe may not: then they last for the visit).

export interface Settings {
  /** The dot grid behind the track. */
  grid: boolean;
  /** Names over other players' vehicles. */
  names: boolean;
  /** Turn the view so gravity points down the screen. */
  turnCam: boolean;
  /** Onion skin: show where you were while paused. */
  onion: boolean;
  /** Frames (at 60 a second) between onion skins. */
  onionGap: number;
  /** How many onion skins to show. */
  onionCount: number;
}

export const ONION_GAPS = [5, 10, 20, 30] as const;
export const ONION_COUNTS = [4, 8, 12, 20] as const;

const KEY = 'ink-rider:settings';

export const settings: Settings = { grid: true, names: true, turnCam: true, onion: true, onionGap: 10, onionCount: 8 };

const pick = <T>(v: unknown, ok: readonly T[], fallback: T): T => (ok.includes(v as T) ? (v as T) : fallback);

export function loadSettings(): void {
  let saved: Partial<Settings> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* no storage here */ }
  for (const k of ['grid', 'names', 'turnCam', 'onion'] as const) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
  settings.onionGap = pick(saved.onionGap, ONION_GAPS, settings.onionGap);
  settings.onionCount = pick(saved.onionCount, ONION_COUNTS, settings.onionCount);
}

export function saveSettings(): void {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* no storage here */ }
}
