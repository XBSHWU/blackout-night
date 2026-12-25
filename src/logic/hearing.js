// What the player hears, on the floor plan. (What the monster hears is in senses.js.)
import { alongside, apart } from './floors.js';
import { crossing } from './senses.js';

const NEAR = 1.5; // metres within which a sound does not get any louder

// Behind 0, 1, 2, 3 or more walls. Never silent: the player must be able to hear the monster coming.
const MUFFLED = [
  { gain: 1, cutoff: 20000 },
  { gain: 0.8, cutoff: 2600 },
  { gain: 0.65, cutoff: 1700 },
  { gain: 0.5, cutoff: 1200 },
];

// Through one floor, and through two.
const THROUGH_FLOORS = [
  { gain: 0.6, cutoff: 1400 },
  { gain: 0.3, cutoff: 700 },
];

/** Loudness (0 to 1) at a distance, for a sound that carries `reach` metres. */
export function fade(distance, reach) {
  if (distance <= NEAR) return 1;
  if (distance >= reach) return 0;
  return (NEAR / distance) * (1 - ((distance - NEAR) / (reach - NEAR)) ** 2);
}

/** How the walls between two points change a sound: `gain`, and the highest notes that pass (`cutoff`, Hz). */
export function muffle(ear, source, walls) {
  const count = walls.filter((r) => crossing(ear, source, r) !== null).length;
  return MUFFLED[Math.min(count, MUFFLED.length - 1)];
}

/**
 * How a sound gets from one place to another, also between storeys: its way in metres, how it is
 * changed on that way (see muffle), `slabs` floors in between, and `up`: how much higher it comes from.
 */
export function travel(ear, source, walls) {
  const { flat, up, slabs } = apart(ear, source);
  const change = slabs ? THROUGH_FLOORS[Math.min(slabs, THROUGH_FLOORS.length) - 1] : muffle(ear, alongside(ear, source), walls);
  return { distance: Math.hypot(flat, up), up, slabs, ...change };
}

/** Whether something that goes round and round (once per whole number) has passed the point `at`. */
export const passes = (before, after, at = 0) => Math.floor(after - at) > Math.floor(before - at);
