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
// Point kinds: wheels roll; skids (sled runners) slide with little friction;
// hover pads float on a cushion above the nearest line (see `hover`); feet are
// a character's, moved by its own controller (src/character/).

export type PointKind = 'wheel' | 'skid' | 'hover' | 'foot' | 'head' | 'body' | 'rag';

/** Points that stand on the track. */
export const isGroundKind = (k: PointKind): boolean => k === 'wheel' || k === 'skid' || k === 'hover' || k === 'foot';

/**
 * A hover cushion: each pad is pushed away from the nearest line within
 * `height`, harder the closer it gets. `lift` is the push at the line, in
 * shares of the pad's load (2 hovers at about half height); `damp` stops it
 * bobbing.
 */
export interface HoverDef {
  height: number;
  lift: number;
  damp: number;
}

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
  /** False for vehicles you only ride along on (the sled): no gas, brake, lean or turn. */
  controls?: boolean;
  hover?: HoverDef;
  /** On foot: src/character/ moves it instead of the wheels and sticks, until it crashes. */
  character?: boolean;
  // Ride feel; each falls back to physics/constants.ts when left out.
  /** Damping on the soft springs, per second (SPRING_DAMP). */
  springDamp?: number;
  /** Rotational drag, per second (SPIN_DRAG). */
  spinDrag?: number;
  /** Share of a slope's pull the drive pushes against (HILL_ASSIST). */
  hillAssist?: number;
}

export type VehicleId = 'bike' | 'scooter' | 'skateboard' | 'wheelchair' | 'truck' | 'sled' | 'hoverboard' | 'hoverbike' | 'runner';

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
    hillAssist: 0.75, // the weakest motor: more help up a hill
    pts: [{ x: -15, y: 0, r: 5, kind: 'wheel' }, { x: 15, y: 0, r: 5, kind: 'wheel' },
          { x: 1, y: -61, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 70,
  },
  // Big wheel behind, small caster in front; it always drives the big wheel.
  wheelchair: {
    name: 'Wheelchair', crash: true, mirror: false, swap: true, drive: 0, accel: 560, topSpeed: 780, brake: 1200, lean: 34,
    spinDrag: 2.5, // big wheel and caster pitch hard over bumps
    pts: [{ x: -15, y: 0, r: 14, kind: 'wheel' }, { x: 15, y: 9, r: 5, kind: 'wheel' },
          { x: -4, y: -50, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 60, frame: [-17, 34],
  },
  // The old car: four-wheel drive on soft suspension, no rider to crash.
  // Points 2-3 carry the body; 4-7 are the cab roof, the tailgate and the
  // bumper, so the body hits lines instead of sinking through them. The cab
  // sits at the front, so turning around swaps the whole truck end for end.
  truck: {
    name: 'Truck', crash: false, mirror: false, swap: true, drive: 'both', accel: 550, topSpeed: 820, brake: 1100, lean: 34,
    pts: [{ x: -27, y: 0, r: 13, kind: 'wheel' }, { x: 27, y: 0, r: 13, kind: 'wheel' },
          { x: -30, y: -24, r: 6, m: 1.6, kind: 'body' }, { x: 28, y: -24, r: 6, m: 1.6, kind: 'body' },
          { x: 6, y: -41, r: 4, m: 0.3, kind: 'body' }, { x: 22, y: -41, r: 4, m: 0.3, kind: 'body' },
          { x: -40, y: -25, r: 4, m: 0.3, kind: 'body' }, { x: 44, y: -21, r: 4, m: 0.3, kind: 'body' }],
    sticks: [[0, 1, 1], [2, 3, 1], [0, 2, 0.16], [1, 3, 0.16], [0, 3, 0.1], [1, 2, 0.1],
             [4, 2, 1], [4, 3, 1], [5, 2, 1], [5, 3, 1], [4, 5, 1], [6, 2, 1], [6, 3, 1], [7, 2, 1], [7, 3, 1]],
    top: 46,
  },
  // Sit down and hold on: no controls at all, it goes where the track sends it.
  sled: {
    name: 'Sled', crash: true, mirror: true, drive: 'both', accel: 0, topSpeed: 0, brake: 0, lean: 0, controls: false,
    pts: [{ x: -17, y: 0, r: 4, kind: 'skid' }, { x: 17, y: 0, r: 4, kind: 'skid' },
          { x: -3, y: -37, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 46, frame: [0, 6],
  },
  hoverboard: {
    name: 'Hoverboard', crash: true, mirror: true, drive: 'both', accel: 520, topSpeed: 850, brake: 700, lean: 38,
    hover: { height: 16, lift: 2.2, damp: 14 },
    pts: [{ x: -15, y: 0, r: 4, kind: 'hover' }, { x: 15, y: 0, r: 4, kind: 'hover' },
          { x: 1, y: -58, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 66,
  },
  hoverbike: {
    name: 'Hover bike', crash: true, mirror: true, drive: 'both', accel: 700, topSpeed: 1050, brake: 1000, lean: 40,
    hillAssist: 0.3, // strong already: steep walls should still slow it
    hover: { height: 22, lift: 2.2, damp: 13 },
    pts: [{ x: -22, y: 0, r: 5, kind: 'hover' }, { x: 22, y: 0, r: 5, kind: 'hover' },
          { x: 8, y: -46, r: 7, m: HEAD_M, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 0.12], [1, 2, 0.12]], top: 55, frame: [0, 12],
  },
  // On foot. The two feet stand either side of the middle of the foot circle
  // (character/controller.ts), the head above them; the sticks only close the
  // body for rideTouches and the ragdoll. crash false: a bumped head is no
  // crash, and turning round only turns `dir`; spikes and shots still are.
  runner: {
    name: 'Runner', crash: false, mirror: true, drive: 'both', accel: 0, topSpeed: 0, brake: 0, lean: 0, character: true,
    pts: [{ x: -4, y: 0, r: 11, kind: 'foot' }, { x: 4, y: 0, r: 11, kind: 'foot' }, { x: 0, y: -39, r: 8, kind: 'head' }],
    sticks: [[0, 1, 1], [0, 2, 1], [1, 2, 1]], top: 50,
  },
};

/** The order V steps through. */
export const VEHICLE_ORDER: VehicleId[] = ['bike', 'scooter', 'skateboard', 'wheelchair', 'truck', 'sled', 'hoverboard', 'hoverbike', 'runner'];

export const isVehicleId = (v: unknown): v is VehicleId => typeof v === 'string' && Object.hasOwn(VEHICLES, v);

/** Whether the player steers this vehicle at all. */
export const hasControls = (def: VehicleDef): boolean => def.controls !== false;
