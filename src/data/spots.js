// Where things to pick up can lie. y is the height of the surface they lie on, above the floor.
import { onFloor } from '../logic/floors.js';

const on = (floor, list) => list.map(([room, x, y, z]) => onFloor(floor, { room, x, y, z }));

const DESK = 0.75;
const TEACHER = 0.7675;
const TABLE = 0.85;
const SHELF = 1.0125;
const BOX = 0.3925;
const PIANO = 1.24;

/** One of these per storey holds a fuse. None in the room where the player wakes up. */
export const FUSE_SPOTS = [
  ...on(0, [
    ['health', -9.9, TEACHER, -2.75],
    ['meeting', 1.7, TABLE, -5.2],
    ['archive', 6.3, SHELF, -5.8],
    ['archive', 9.8, SHELF, -3.4],
    ['principal', -9.75, TEACHER, 5.6],
    ['office', -2.3, TEACHER, 6.25],
    ['storage', 8.6, SHELF, 5.65],
    ['guard', 14.95, TEACHER, 4.2],
  ]),
  ...on(1, [
    ['music', -9.8, PIANO, -8.08],
    ['library', 5.2, SHELF, -4.5],
    ['library', -1.7, SHELF, -5.7],
    ['library', 9.9, TABLE, -6.3],
    ['art', -6.1, TABLE, 6.1],
    ['media', -2.65, TEACHER, 4.0],
    ['cooking', 9.0, TABLE, 6.5],
    ['supplies', 15.1, SHELF, 5.4],
  ]),
  ...on(2, [
    ['classB', -2.65, TEACHER, -4.0],
    ['classB', 1.6, DESK, -5.8],
    ['science', 10.2, TABLE, -6.3],
    ['science', 11.65, SHELF, -3.6],
    ['classC', -10.65, TEACHER, 4.8],
    ['classD', 0.3, DESK, 3.0],
    ['club', 7.9, TABLE, 5.25],
    ['gear', 15.1, SHELF, 4.7],
  ]),
];

export const BATTERY_SPOTS = [
  ...on(0, [
    ['corridor1', 6.6, BOX, 1.15],
    ['meeting', -1.3, TABLE, -4.15],
    ['archive', 8.05, BOX, -4.6],
    ['principal', -7.0, TABLE, 5.4],
    ['office', 0.2, TEACHER, 3.85],
    ['storage', 5.25, BOX, 2.0],
  ]),
  ...on(1, [
    ['corridor2', -3.2, BOX, 1.15],
    ['library', 0.5, BOX, -4.6],
    ['library', 2.4, TEACHER, -5.45],
    ['art', -9.7, TABLE, 3.6],
    ['cooking', 6.5, TABLE, 3.8],
    ['supplies', 12.5, BOX, 3.3],
  ]),
  ...on(2, [
    ['corridor3', -8.2, BOX, 1.15],
    ['classA', -9.0, DESK, -5.8],
    ['classB', 0.3, DESK, -3.0],
    ['classC', -6.4, DESK, 4.4],
    ['science', 6.2, TABLE, -3.6],
    ['club', 4.5, BOX, 5.4],
  ]),
];

/** The flashlight lies switched on next to where the player wakes up, shining past the desks. */
export const FLASHLIGHT_SPOT = onFloor(2, { room: 'classA', x: -6.45, y: DESK, z: -5.85, direction: { x: -1, y: 0.06, z: -0.35 } });
