// Where things to pick up can lie. y is the height of the surface they lie on.

export const FUSE_SPOTS = [
  { room: 'classA', x: -10.65, y: 0.7675, z: -4.0 },
  { room: 'classB', x: -2.65, y: 0.7675, z: -4.0 },
  { room: 'classB', x: 1.6, y: 0.75, z: -5.8 },
  { room: 'science', x: 10.2, y: 0.85, z: -6.3 },
  { room: 'science', x: 11.65, y: 1.0125, z: -3.6 },
  { room: 'office', x: -2.3, y: 0.7675, z: 6.25 },
  { room: 'storage', x: 8.6, y: 1.0125, z: 5.65 },
  { room: 'classC', x: -10.65, y: 0.7675, z: 4.8 },
];

export const BATTERY_SPOTS = [
  { room: 'classA', x: -9.0, y: 0.75, z: -5.8 },
  { room: 'classB', x: 0.3, y: 0.75, z: -3.0 },
  { room: 'classC', x: -6.4, y: 0.75, z: 4.4 },
  { room: 'office', x: 0.2, y: 0.7675, z: 3.85 },
  { room: 'storage', x: 5.25, y: 0.3925, z: 2.0 },
  { room: 'science', x: 6.2, y: 0.85, z: -3.6 },
  { room: 'corridor', x: -8.2, y: 0.3925, z: 1.15 },
];

/** The flashlight lies switched on next to where the player wakes up, shining past the desks. */
export const FLASHLIGHT_SPOT = { room: 'classA', x: -6.45, y: 0.75, z: -5.85, direction: { x: -1, y: 0.06, z: -0.35 } };
