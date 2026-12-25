import { isFree } from './collision.js';

// Sliding doors hang on a rail on one side of the wall, so they never swing into anything.
const OFFSET = 0.155; // from the middle of the wall to the middle of the panel
const TRAVEL = 1.2;
const PANEL_WIDTH = 1.26;
const PANEL_THICKNESS = 0.05;
const SECONDS = 0.7;

export function createDoors(school) {
  return school.walls.flatMap((wall) =>
    wall.openings
      .filter((o) => o.type === 'door')
      .map((o) => ({
        axis: wall.axis,
        at: wall.at,
        center: o.center,
        width: o.width,
        top: o.top,
        side: o.side,
        slide: o.slide,
        amount: o.open ? 1 : 0, // 0 closed, 1 open
        opening: Boolean(o.open),
        grabbed: false, // the monster is pulling it open
      })),
  );
}

const place = (door, along, across) => (door.axis === 'x' ? { x: along, z: across } : { x: across, z: along });

function rect(door, along, halfLength, across, halfThickness) {
  const a = place(door, along - halfLength, across - halfThickness);
  const b = place(door, along + halfLength, across + halfThickness);
  return { minX: a.x, maxX: b.x, minZ: a.z, maxZ: b.z };
}

/** Middle of the panel on the floor plan, for an opening amount between 0 and 1. */
export const panelPosition = (door, amount = door.amount) =>
  place(door, door.center + door.slide * TRAVEL * amount, door.at + door.side * OFFSET);

export const panelCollider = (door, amount = door.amount) =>
  rect(door, door.center + door.slide * TRAVEL * amount, PANEL_WIDTH / 2, door.at + door.side * OFFSET, PANEL_THICKNESS / 2);

/**
 * What the doors hide from sight. The panel hangs a little in front of the wall; the doorway is
 * added so that nobody can look through that gap at an angle while the door is closed.
 */
export const sightBlockers = (doors) =>
  doors.flatMap((door) => (door.amount < 0.05 ? [panelCollider(door), doorwayArea(door)] : [panelCollider(door)]));

/** The hole in the wall, used to aim at a door that has slid out of sight. */
export const doorwayArea = (door) => rect(door, door.center, door.width / 2, door.at, 0.05);

/**
 * Slides the door towards its goal. It waits while somebody stands in its way, unless the monster
 * pulls it. Returns whether it moved.
 */
export function updateDoor(door, dt, bodies) {
  const goal = door.opening ? 1 : 0;
  if (door.amount === goal) return false;
  const change = Math.min(Math.abs(goal - door.amount), dt / SECONDS);
  const next = door.amount + Math.sign(goal - door.amount) * change;
  const panel = panelCollider(door, next);
  if (!door.grabbed && !bodies.every((b) => isFree(b.x, b.z, b.radius, [panel]))) return false;
  door.amount = next;
  return true;
}
