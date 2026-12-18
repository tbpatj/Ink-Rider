export interface Vec {
  x: number;
  y: number;
}

/** Round to one decimal: what goes over the wire for lines and poses. */
export const r1 = (v: number): number => Math.round(v * 10) / 10;

export const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The point `d` along the way from `a` towards `b`. */
export const along = (a: Vec, b: Vec, d: number): Vec => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x + ((b.x - a.x) / l) * d, y: a.y + ((b.y - a.y) / l) * d };
};
