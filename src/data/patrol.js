// Where the monster starts and the places it likes to visit. Points are moved to the nearest free spot.
import school from './school.js';

/** The far end of the ground floor, two storeys below the player. */
export const MONSTER_START = { x: 12.6, z: 0, facing: -Math.PI / 2 };

/** Under the last lamp of the corridor on the ground floor, looking down its whole length. */
export const FAR_END = { x: 12.6, z: 0, facing: -Math.PI / 2 };

/** It stays out of this room at first, so the player can look around in peace. */
export const SAFE_ROOM = 'classA';
export const SAFE_SECONDS = 60;

/** One point for every four metres of a room, on alternating sides of its middle. */
function points({ id, minX, maxX, minZ, maxZ }) {
  const count = Math.max(1, Math.round((maxX - minX) / 4));
  const corridor = id.startsWith('corridor');
  return Array.from({ length: count }, (_, i) => ({
    x: minX + ((i + 0.5) / count) * (maxX - minX),
    z: minZ + (corridor ? 0.5 : i % 2 ? 0.35 : 0.65) * (maxZ - minZ),
  }));
}

/** Every room and corridor on all storeys. It uses the stairs to get there, but does not wait on them. */
export const PATROL = Object.fromEntries(
  school.rooms.filter((r) => !/^(west|east)/.test(r.id)).map((r) => [r.id, points(r)]),
);
