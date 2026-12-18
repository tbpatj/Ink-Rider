/** An element of index.html by id. The ids are fixed by the markup. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export const canvas = $<HTMLCanvasElement>('c');
export const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

/** Touch screens: on-screen ride buttons and tap wording. */
export const coarsePointer = (): boolean => matchMedia('(pointer: coarse)').matches;
