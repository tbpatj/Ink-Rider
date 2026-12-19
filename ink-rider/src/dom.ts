/** An element of index.html by id. The ids are fixed by the markup. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export const canvas = $<HTMLCanvasElement>('c');
/** The context every draw function uses: the game canvas, or briefly another (the vehicle picker's preview). */
export let ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

/** Draw with `fn` on another canvas, then go back to the game's. */
export function drawOn(other: CanvasRenderingContext2D, fn: () => void): void {
  const main = ctx;
  ctx = other;
  try { fn(); } finally { ctx = main; }
}

/** Touch screens: on-screen ride buttons and tap wording. */
export const coarsePointer = (): boolean => matchMedia('(pointer: coarse)').matches;
