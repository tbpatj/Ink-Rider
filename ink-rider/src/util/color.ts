const PALETTE = ['#264653', '#2a9d8f', '#d4a017', '#f4a261', '#e76f51', '#6d597a', '#3d5a80', '#bc4749'];

/** A stable colour for a player id. */
export function colorOf(id: string | null): string {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
