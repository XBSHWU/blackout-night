// What the monster can see and hear, on the floor plan. Directions are angles measured
// like a model's ry: 0 looks towards +z, a quarter turn towards +x.
import { alongside, apart } from './floors.js';

const HALF_VIEW = 1.05; // 60 degrees to each side
const TOUCH = 1.3; // it notices anything this close, even behind its back
const RANGE_LIT = 9;
const RANGE_DARK = 4;
const RANGE_GLOW = 6; // how far away it notices the flashlight's spot on a wall
const WALL_MUFFLE = 1.5; // metres that a wall adds to the way of a sound
const FLOOR_MUFFLE = 3; // and what a floor adds
const SHOULDER = 0.18;

export const directionTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

/** The same angle between -PI and PI. */
export const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Part (0 to 1) of the way from a to b at which the rectangle is entered, or null. */
export function crossing(a, b, r) {
  let near = 0;
  let far = 1;
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, r.minX, r.maxX], [a.z, b.z - a.z, r.minZ, r.maxZ]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    near = Math.max(near, Math.min((lo - p) / d, (hi - p) / d));
    far = Math.min(far, Math.max((lo - p) / d, (hi - p) / d));
  }
  return near <= far ? near : null;
}

export const clearLine = (a, b, blockers) => blockers.every((r) => crossing(a, b, r) === null);

/** Whether somebody at `eye` looking towards `direction` sees the target (its middle or a shoulder). */
export function canSee(eye, direction, target, blockers) {
  const distance = Math.hypot(target.x - eye.x, target.z - eye.z);
  if (distance > (target.lit ? RANGE_LIT : RANGE_DARK)) return false;
  const towards = directionTo(eye, target);
  if (distance > TOUCH && Math.abs(wrap(towards - direction)) > HALF_VIEW) return false;
  return [0, SHOULDER, -SHOULDER].some((s) =>
    clearLine(eye, { x: target.x + Math.cos(towards) * s, z: target.z - Math.sin(towards) * s }, blockers));
}

/** Seconds of looking until it is sure about what it sees. */
export function noticeTime(distance, lit) {
  const range = lit ? RANGE_LIT : RANGE_DARK;
  return 0.25 + 0.95 * Math.min(1, Math.max(0, distance - 1.5) / (range - 1.5));
}

export function canSeeGlow(eye, direction, spot, blockers) {
  return Math.hypot(spot.x - eye.x, spot.z - eye.z) <= RANGE_GLOW
    && Math.abs(wrap(directionTo(eye, spot) - direction)) <= HALF_VIEW
    && clearLine(eye, spot, blockers);
}

/** Where a flashlight pointed along `direction` hits a wall or the floor, a little in front of it. */
export function glowSpot(from, direction, pitch, blockers) {
  const floor = pitch < -0.05 ? 1.5 / Math.tan(-pitch) : Infinity;
  const reach = Math.min(RANGE_LIT, floor);
  const end = { x: from.x + Math.sin(direction) * reach, z: from.z + Math.cos(direction) * reach };
  const hit = Math.min(1, ...blockers.map((r) => crossing(from, end, r) ?? 1));
  const length = Math.max(0, reach * hit - 0.15);
  return { x: from.x + Math.sin(direction) * length, z: from.z + Math.cos(direction) * length };
}

/** How far away something sounds: floors, or walls and closed doors in between muffle it. */
export function soundDistance(ear, source, blockers) {
  const { flat, up, slabs } = apart(ear, source);
  const direct = Math.hypot(flat, up);
  if (slabs) return direct + FLOOR_MUFFLE * slabs;
  const there = alongside(ear, source);
  return direct + WALL_MUFFLE * blockers.filter((r) => crossing(ear, there, r) !== null).length;
}
