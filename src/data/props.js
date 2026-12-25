// Where everything stands. ry is in degrees; at ry 0 a model's front faces +z
// (south), at 90 it faces +x (east, towards the gate).
//
// The places are written down storey by storey and end up on the plan, see floors.js.
import { onFloor, STAIRS } from '../logic/floors.js';

const N = -1; // rooms to the north and to the south of the corridor
const S = 1;

/** Small repeatable pseudo-random generator, so the room looks the same every time. */
function createRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function board(add, x0, side) {
  add('blackboard', x0 + 0.12, side * 4.4, 90, { y: 1.0, solid: false });
}

function classroom(add, x0, side, seed, { missing, fallen }) {
  const random = createRandom(seed);
  const jitter = (amount) => (random() - 0.5) * 2 * amount;
  board(add, x0, side);
  add('teacherdesk', x0 + 1.3, side * 4.4, 90);
  let i = 0;
  for (const dx of [3.0, 4.3, 5.6]) {
    for (const dz of [3.0, 4.4, 5.8]) {
      const n = i++;
      if (n === missing) continue;
      const x = x0 + dx + jitter(0.05);
      const z = side * dz + jitter(0.05);
      add('desk', x, z, 90 + jitter(5));
      if (n === fallen) add('chair', x + 0.45, z, -90 + jitter(12), { fallen: true });
      else add('chair', x + 0.5, z + jitter(0.04), -90 + jitter(10));
    }
  }
}

/** Rows of chairs that face west. */
function audience(add, seed, columns, rows, { missing = [], fallen }) {
  const random = createRandom(seed);
  const jitter = (amount) => (random() - 0.5) * 2 * amount;
  let i = 0;
  for (const x of columns) {
    for (const z of rows) {
      const n = i++;
      if (missing.includes(n)) continue;
      add('chair', x + jitter(0.08), z + jitter(0.05), -90 + jitter(9), { fallen: n === fallen });
    }
  }
}

/** Four big tables with two stools each. */
function workshop(add, xs, zs) {
  for (const x of xs) {
    for (const z of zs) {
      add('labtable', x, z);
      add('stool', x - 0.5, z + 0.72);
      add('stool', x + 0.45, z - 0.75);
    }
  }
}

function toilet(add) {
  for (const z of [4.3, 5.3, 6.3]) add('stall', -14.63, z, 90);
  for (const z of [3.4, 4.3, 5.2]) add('sink', -12.34, z, -90);
  add('locker', -12.75, 8.1, 180);
}

/** Desks and chairs piled up on the stairs to the roof. What blocks the way is in stairColliders. */
function barricade(add) {
  const loose = { solid: false };
  for (const c of STAIRS.centers) {
    const x = c - STAIRS.half;
    add('desk', x + 0.36, -2.92, 4, loose);
    add('desk', x + 1.0, -2.9, -3, loose);
    add('desk', x + 0.42, -2.95, -9, { ...loose, y: 1.5, rz: 180 });
    add('desk', x + 1.02, -2.98, 80, { ...loose, y: 1.08, rx: 90 });
    add('chair', x + 0.3, -2.9, 25, { ...loose, y: 1.5 });
    add('chair', x + 0.95, -3.0, -50, { ...loose, y: 1.52, rz: 158, rx: 12 });
    add('chair', x + 0.35, -3.55, 170, { ...loose, y: 0.45, rx: -14 });
    add('chair', x + 1.0, -3.6, 30, { ...loose, y: 0.6, rz: 24 });
    add('desk', x + 0.7, -4.0, 12, { ...loose, y: 0.62, rx: -22 });
  }
}

function groundFloor(add) {
  // Sick room
  for (const x of [-11.2, -9.3, -7.4]) add('bed', x, -7.3);
  add('teacherdesk', -9.6, -2.7, 180);
  add('chair', -9.6, -2.05, 172);
  add('stool', -8.4, -3.3);
  add('shelf', -11.7, -3.2, 90);
  add('sink', -11.66, -4.6, 90);
  add('locker', -4.4, -4.6, -90);

  // Meeting room
  board(add, -4, N);
  for (const x of [-0.9, 1.1]) for (const z of [-4.2, -5.1]) add('labtable', x, z);
  for (const x of [-1.4, -0.2, 1.0]) {
    add('chair', x + 0.1, -3.45, 180 + x * 6);
    add('chair', x, -5.85, -x * 5);
  }
  add('chair', -2.3, -4.7, 80);
  add('chair', 2.5, -3.2, 20, { fallen: true });
  add('locker', 3.6, -4.6, -90);

  // Archive
  for (const x of [6.3, 8.1, 9.8]) {
    for (const z of [-3.6, -4.8, -6.0]) if (x !== 8.1 || z !== -4.8) add('shelf', x, z, 90);
  }
  add('box', 8.05, -4.6, 24);
  add('box', 4.45, -3.4, 90);
  add('box', 4.45, -4.0, 82);
  add('box', 4.45, -3.7, 96, { y: 0.4, solid: false });
  add('locker', 11.6, -4.6, -90);

  // Principal
  add('teacherdesk', -9.8, 5.2, 90);
  add('chair', -10.6, 5.2, 84);
  add('shelf', -11.7, 3.4, 90);
  add('shelf', -11.7, 6.9, 90);
  add('labtable', -7.0, 5.0, 90);
  for (const z of [4.4, 5.5]) {
    add('chair', -7.85, z, 95);
    add('chair', -6.15, z, -86);
  }
  add('locker', -4.4, 3.4, -90);

  // Office
  for (const [x, z] of [[-1.9, 3.9], [0.6, 3.9], [-1.9, 6.3], [0.6, 6.3]]) {
    add('teacherdesk', x, z);
    add('chair', x + 0.1, z - 0.65, 8);
  }
  add('shelf', -3.7, 3.0, 90);
  add('shelf', -3.7, 4.3, 90);
  add('locker', 3.6, 4.6, -90);

  // Storage room
  for (const [x, z] of [[6.4, 3.4], [6.4, 4.7], [8.6, 3.4], [8.6, 4.7], [8.6, 6.0]]) add('shelf', x, z, 90);
  add('box', 4.6, 2.1, 5);
  add('box', 5.15, 2.05, -12);
  add('box', 4.8, 2.08, 20, { y: 0.4, solid: false });
  add('box', 7.4, 8.0, -8);
  add('box', 6.8, 7.95, 14);
  add('locker', 11.6, 4.3, -90);

  // Guard
  add('teacherdesk', 14.9, 4.6, 90);
  add('chair', 14.25, 4.6, 96);
  add('shelf', 12.3, 3.4, 90);
  add('locker', 14.9, 7.4, -90);

  // Corridor
  add('locker', -1.0, -1.1, 0);
  add('locker', 7.6, 1.1, 180);
  add('locker', -10.3, 1.1, 180); // a way out when the noise of the main switch draws the monster
  add('box', 6.6, 1.15, 9);
  add('fusebox', -15.2, 0, 90, { y: 1.0, solid: false });
}

function middleFloor(add) {
  // Music
  board(add, -12, N);
  add('piano', -10.2, -7.98);
  add('chair', -10.2, -7.3, 172);
  audience(add, 29, [-8.9, -7.6, -6.3], [-2.9, -3.8, -4.7, -5.6], { missing: [5], fallen: 1 });
  add('locker', -4.4, -4.6, -90);

  // Library, twice as wide as the other rooms
  for (const [x, zs] of [[-1.5, [-3.5, -4.7, -5.9]], [0.4, [-3.5, -5.9]], [5.0, [-3.5, -4.7, -5.9]], [7.0, [-3.5, -4.7]]]) {
    for (const z of zs) {
      add('shelf', x - 0.2, z, -90);
      add('shelf', x + 0.2, z, 90);
    }
  }
  add('teacherdesk', 2.8, -5.4);
  add('chair', 2.8, -6.05, 4);
  for (const z of [-3.6, -6.2]) {
    add('labtable', 9.4, z);
    add('chair', 9.0, z - 0.75, 6);
    add('chair', 9.9, z + 0.75, 176);
  }
  add('box', 0.5, -4.6, 31);
  add('locker', 11.6, -4.8, -90);
  add('locker', -3.6, -3.4, 90);

  // Art
  board(add, -12, S);
  workshop(add, [-9.4, -6.6], [3.7, 6.2]);
  add('locker', -4.4, 4.6, -90);

  // Audio-visual room
  board(add, -4, S);
  add('teacherdesk', -2.7, 4.4, 90);
  audience(add, 61, [-1.0, 0.1, 1.2, 2.3], [2.9, 3.7, 4.5, 5.3, 6.1], { missing: [3, 12, 16], fallen: 8 });
  add('locker', 3.6, 4.4, -90);

  // Cookery
  workshop(add, [6.8, 9.4], [3.9, 6.4]);
  for (const z of [3.3, 4.2, 5.1]) add('sink', 4.34, z, 90);
  add('shelf', 11.7, 2.9, -90);
  add('locker', 11.6, 4.4, -90);

  // Teaching aids
  for (const z of [3.9, 5.2]) add('shelf', 15.1, z, -90);
  add('box', 12.5, 3.3, 88);
  add('box', 12.5, 3.9, 97);
  add('box', 12.48, 3.6, 80, { y: 0.4, solid: false });
  add('locker', 12.4, 5.2, 90);

  // Corridor
  add('locker', -8.6, -1.1, 0);
  add('locker', 0.4, 1.1, 180);
  add('locker', 6.9, -1.1, 0);
  add('box', -3.2, 1.15, 12);
  add('box', -3.8, 1.2, -6);
  add('chair', 8.6, 1.0, 20, { fallen: true });
}

function topFloor(add) {
  // Classrooms
  classroom(add, -12, N, 11, { missing: 7, fallen: 2 });
  classroom(add, -4, N, 47, { missing: 4, fallen: 6 });
  classroom(add, -12, S, 83, { missing: 0, fallen: 5 });
  classroom(add, -4, S, 129, { missing: 4, fallen: 6 });
  add('locker', -4.4, -4.6, -90);
  add('locker', 3.6, -4.6, -90);
  add('locker', -4.4, 4.6, -90);
  add('locker', 3.6, 4.6, -90);

  // Science room
  board(add, 4, N);
  workshop(add, [6.7, 9.6], [-3.7, -6.2]);
  add('shelf', 11.7, -2.6, -90);
  add('shelf', 11.7, -3.9, -90);
  add('locker', 11.6, -5.4, -90);

  // Club room
  add('labtable', 7.4, 4.3);
  add('labtable', 7.4, 5.2);
  for (const x of [6.8, 8.0]) {
    add('chair', x, 3.55, 185 - x);
    add('chair', x + 0.1, 5.95, x);
  }
  add('chair', 5.9, 6.6, 40, { fallen: true });
  add('shelf', 4.3, 3.0, 90);
  add('shelf', 4.3, 4.3, 90);
  add('box', 4.5, 5.4, 84);
  add('locker', 11.6, 3.8, -90);

  // Sports equipment
  for (const z of [3.6, 4.9]) add('shelf', 15.1, z, -90);
  add('box', 12.5, 4.0, 93);
  add('box', 12.5, 4.6, 85);
  add('locker', 14.98, 7.0, -90);

  // Corridor
  add('locker', -1.0, -1.1, 0);
  add('locker', 7.6, 1.1, 180);
  add('locker', -9.6, -1.1, 0);
  add('box', -8.2, 1.15, 9);
  add('chair', 0.3, 1.0, 60, { fallen: true });
  barricade(add);
}

export function createProps() {
  const props = [];
  [groundFloor, middleFloor, topFloor].forEach((furnish, floor) => {
    const add = (model, x, z, ry = 0, extra = {}) =>
      props.push(onFloor(floor, { model, x, y: 0, z, ry, solid: true, fallen: false, ...extra }));
    furnish(add);
    toilet(add);
    // Ceiling lamps
    const lamp = (x, z, ry = 0) => add('lamp', x, z, ry, { y: 2.88, solid: false });
    for (const x of [-12, -6, 0, 6, 12]) lamp(x, 0);
    for (const x of [-13.7, 13.7]) lamp(x, 5, 90);
    for (const x of [-8, 0, 8]) {
      for (const z of [-5, 5]) {
        lamp(x - 1.7, z, 90);
        lamp(x + 1.7, z, 90);
      }
    }
  });
  return props;
}
