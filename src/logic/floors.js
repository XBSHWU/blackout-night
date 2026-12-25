// Three storeys on one floor plan.
//
// The rules of the game (walls, sight, sound, paths) only know places { x, z } on a plan. Every storey
// has its own sheet of that plan, SHEET metres further along z, so things on different storeys are
// far apart and never touch, see or hear each other by accident. The sheets meet in the middle of the
// landings between two storeys: whoever walks across that line moves on to the next sheet.
//
// A staircase, seen from the corridor (looking north, towards -z):
//
//        +---------+---------+  end
//        |  landing half way |
//        |  up     |  down   |  landing
//        +----+  | gap |  +--+
//        | up |  |     |  |down
//        | /\ |  |     |  | \/ |
//        +----+  +-----+  +----+  start
//        |   floor           |
//        +---  corridor  ----+
//
// On the left the stairs lead up to the next storey, on the right down to the one below.

export const FLOORS = 3;
export const STOREY = 3.3; // metres from one floor to the next
export const SHEET = 100;

export const STAIRS = {
  centers: [-13.7, 13.7], // x of the two staircases
  half: 1.6, // half the width between the walls
  gap: 0.25, // half the width of the open well between the flights
  start: -3.1,
  landing: -6.5,
  end: -8.4,
  steps: 11,
};

const { centers, half, gap, start, landing } = STAIRS;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 0 is the ground floor. */
export const floorOf = (p) => clamp(Math.round(p.z / SHEET), 0, FLOORS - 1);

/** Moves something with an `x` and `z` from its own storey to its place on the plan. */
export const onFloor = (floor, p) => ({ ...p, z: p.z + floor * SHEET });

const staircase = (x) => centers.find((c) => Math.abs(x - c) <= half + 0.15);

/** The staircase somebody stands in (0 or 1), from the corridor's wall on, or -1. */
export function staircaseAt(p) {
  const z = p.z - floorOf(p) * SHEET;
  return z < -1.4 ? centers.indexOf(staircase(p.x)) : -1;
}

/** How far somebody is above (or below) the floor of the storey, on the stairs. */
export function climbed(p) {
  const z = p.z - floorOf(p) * SHEET;
  const center = staircase(p.x);
  if (center === undefined || z >= start) return 0;
  const part = clamp((start - z) / (start - landing), 0, 1);
  return ((p.x < center ? 1 : -1) * part * STOREY) / 2;
}

/** The place in the 3D world. `y` is a height above the floor or the stairs. */
export function toWorld(p) {
  const floor = floorOf(p);
  return { x: p.x, y: floor * STOREY + climbed(p) + (p.y ?? 0), z: p.z - floor * SHEET };
}

/**
 * Which half of a landing a place is on: -1 the half that belongs to the stairs up, 1 the half that
 * belongs to the stairs down, 0 for every other place. Whoever steps from one to the other changes sheets.
 */
export function landingSide(x, z) {
  if (z - floorOf({ z }) * SHEET > landing) return 0;
  const center = staircase(x);
  if (center === undefined) return 0;
  return x < center ? -1 : 1;
}

/** Where a step from `before` to `after` ends: on another sheet if it led across the middle of a landing. */
export function changeSheet(before, after) {
  if (after.z - floorOf(after) * SHEET > landing) return after;
  const center = staircase(after.x);
  if (center === undefined) return after;
  const change = (after.x >= center) - (before.x >= center);
  return change ? { ...after, z: after.z + change * SHEET } : after;
}

/** The railings between the flights, and what blocks the way to the roof and to the basement. */
export function stairColliders() {
  const out = [];
  for (let floor = 0; floor < FLOORS; floor++) {
    const z = floor * SHEET;
    for (const c of centers) {
      out.push({ minX: c - gap - 0.03, maxX: c + gap + 0.03, minZ: z + landing, maxZ: z + start });
      if (floor === 0) out.push({ minX: c + gap, maxX: c + half, minZ: z + start - 0.12, maxZ: z + start });
      if (floor === FLOORS - 1) out.push({ minX: c - half, maxX: c - gap, minZ: z + start - 0.5, maxZ: z + start + 0.46 });
    }
  }
  return out;
}

/** Whether somebody can look up or down a staircase from here. */
export function nearStairs(p) {
  const z = p.z - floorOf(p) * SHEET;
  return z < 1.5 && centers.some((c) => Math.abs(p.x - c) < half + 1.9) && (staircaseAt(p) >= 0 || z > -1.5);
}

// ---- from one storey to another

const EYE_TO_EYE = 1.8; // up to this difference in height there is no floor in between: less than on the next storey

const height = (p) => floorOf(p) * STOREY + climbed(p);

/** The place straight above or below on the sheet of `from`, for directions. */
export const alongside = (from, p) => ({ ...p, z: p.z + (floorOf(from) - floorOf(p)) * SHEET });

/**
 * The same place on the sheet of `from`, if one can look or reach there without a floor in between
 * (on the same storey, or both on the stairs), otherwise null. Walls are not checked.
 */
export const inReach = (from, p) => (Math.abs(height(p) - height(from)) < EYE_TO_EYE ? alongside(from, p) : null);

/**
 * How two places lie to each other: `flat` metres apart on the plan, `up` metres higher (negative:
 * lower), with `slabs` floors in between. An open stairwell has none.
 */
export function apart(from, to) {
  const there = alongside(from, to);
  const up = height(to) - height(from);
  const stairwell = nearStairs(from) && nearStairs(to) && from.x * to.x > 0;
  return {
    flat: Math.hypot(there.x - from.x, there.z - from.z),
    up,
    slabs: stairwell ? 0 : Math.max(0, Math.ceil((Math.abs(up) - EYE_TO_EYE) / STOREY)),
  };
}

/** Roughly how far somebody has to walk, by the stairs if necessary. */
export function walkingDistance(a, b) {
  const floors = Math.abs(floorOf(a) - floorOf(b));
  const flat = (p, q) => Math.hypot(p.x - q.x, alongside(p, q).z - p.z);
  if (!floors) return flat(a, b);
  const foot = (p, x) => flat(p, { x, z: floorOf(p) * SHEET + start });
  return Math.min(...centers.map((x) => foot(a, x) + foot(b, x))) + floors * 2 * (start - landing);
}
