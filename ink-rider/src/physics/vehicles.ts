// Vehicles. Points are in physics space (y down) around the middle of the
// start; wheels first, then the rider's head on springs (touching a line with
// it is a crash). The drawings (render/vehicles.ts) use the same space with
// y up. drive: 'rear' (the back wheel for the way you face), 'both', or a
// wheel index. mirror: turning around flips the drawing (the wheels match);
// swap: the wheels differ, so turning around moves every point to its mirror
// image instead (the big wheel goes to the other end).
// top (y up) places the name label; frame (y up) is a point of the vehicle
// that becomes solid in a crash, so an upside-down bike rests on its frame.
// A light head keeps the tall riders' centre of mass low, so a wheelie or a
// steep climb does not flip them over backwards.

export type PointKind = 'wheel' | 'head' | 'body' | 'rag';

export interface VehiclePoint {
  x: number;
  y: number;
  r: number;
  /** Mass; 1 when left out. */
  m?: number;
  kind: PointKind;
}

export interface VehicleDef {
  name: string;
  /** Has a rider whose head can hit a line. */
  crash: boolean;
  mirror: boolean;
  swap?: boolean;
  drive: 'rear' | 'both' | number;
  accel: number;
  topSpeed: number;
  brake: number;
  lean: number;
  pts: VehiclePoint[];
  /** [point a, point b, stiffness] */
  sticks: [number, number, number][];
  top: number;
  frame?: [number, number];
}

export type VehicleId = 'bike' | 'scooter' | 'skateboard' | 'wheelchair' | 'truck';

const HEAD_M = 0.45;

export const VEHICLES: Record<VehicleId, VehicleDef> = {
  bike: {
    name: 'Bike', crash: true, mirror: true, drive: 'rear', accel: 650, topSpeed: 950, brake: 1300, lean: 42,
    pts: [{ x: -21, y: 0, r: 12, kind: 'wheel' }, { x: 21, y: 0, r: 12, kind: 'wheel' },
          { x: 9, y: -48, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 57, frame: [2, 23],
  },
  scooter: {
    name: 'Scooter', crash: true, mirror: true, drive: 'rear', accel: 540, topSpeed: 800, brake: 1200, lean: 40,
    pts: [{ x: -18, y: 0, r: 7, kind: 'wheel' }, { x: 18, y: 0, r: 7, kind: 'wheel' },
          { x: 2, y: -63, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 72, frame: [10.5, 44],
  },
  skateboard: {
    name: 'Skateboard', crash: true, mirror: true, drive: 'both', accel: 500, topSpeed: 780, brake: 900, lean: 38,
    pts: [{ x: -15, y: 0, r: 5, kind: 'wheel' }, { x: 15, y: 0, r: 5, kind: 'wheel' },
          { x: 1, y: -61, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 70,
  },
  // Big wheel behind, small caster in front; it always drives the big wheel.
  wheelchair: {
    name: 'Wheelchair', crash: true, mirror: false, swap: true, drive: 0, accel: 560, topSpeed: 780, brake: 1200, lean: 34,
    pts: [{ x: -15, y: 0, r: 14, kind: 'wheel' }, { x: 15, y: 9, r: 5, kind: 'wheel' },
          { x: -4, y: -50, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 60, frame: [-17, 34],
  },
  // The old car: four-wheel drive on soft suspension, no rider to crash.
  truck: {
    name: 'Truck', crash: false, mirror: true, drive: 'both', accel: 550, topSpeed: 820, brake: 1100, lean: 30,
    pts: [{ x: -27, y: 0, r: 13, kind: 'wheel' }, { x: 27, y: 0, r: 13, kind: 'wheel' },
          { x: -30, y: -24, r: 6, m: 1.6, kind: 'body' }, { x: 28, y: -24, r: 6, m: 1.6, kind: 'body' }],
    sticks: [[0, 1, 1], [2, 3, 1], [0, 2, 0.1], [1, 3, 0.1], [0, 3, 0.1], [1, 2, 0.1]], top: 46,
  },
};

/** The order V steps through. */
export const VEHICLE_ORDER: VehicleId[] = ['bike', 'scooter', 'skateboard', 'wheelchair', 'truck'];

export const isVehicleId = (v: unknown): v is VehicleId => typeof v === 'string' && Object.hasOwn(VEHICLES, v);
