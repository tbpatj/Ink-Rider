// Game options picked from fixed lists (rounds, ink, laps...): checking what
// came over the wire against those lists.

/** `v` if it is one of the choices, else the fallback. */
export const oneOf = (v: unknown, choices: readonly number[], fallback: number): number =>
  (choices.includes(v as number) ? (v as number) : fallback);

/** Every option in a table of choices, from `x` where it's one of them, else the default. */
export function pickChoices<K extends string>(
  x: Partial<Record<NoInfer<K>, unknown>>, choices: Record<K, readonly number[]>, defaults: Record<NoInfer<K>, number>,
): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const k of Object.keys(choices) as K[]) out[k] = oneOf(x[k], choices[k], defaults[k]);
  return out;
}

/** Is `k` one of the table's options? */
export const isChoiceKey = <T extends object>(table: T, k: string): k is Extract<keyof T, string> => Object.hasOwn(table, k);
