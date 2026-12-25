// Where the monster starts and the places it likes to visit. Points are moved to the nearest free spot.

export const MONSTER_START = { x: 9.6, z: 0, facing: -Math.PI / 2 };
export const FAR_END = { x: 9.6, z: 0, facing: -Math.PI / 2 };

/** It stays out of this room at first, so the player can look around in peace. */
export const SAFE_ROOM = 'classA';
export const SAFE_SECONDS = 60;

export const PATROL = {
  corridor: [{ x: -9.4, z: -0.4 }, { x: -3.0, z: 0 }, { x: 3.0, z: 0 }, { x: 9.6, z: 0 }],
  classA: [{ x: -5.2, z: -6.8 }, { x: -9.9, z: -2.4 }],
  classB: [{ x: 2.8, z: -6.6 }, { x: -1.9, z: -2.4 }],
  science: [{ x: 8.1, z: -5.0 }, { x: 10.9, z: -7.4 }],
  classC: [{ x: -5.2, z: 6.6 }, { x: -9.9, z: 2.4 }],
  office: [{ x: 2.6, z: 6.2 }, { x: -0.6, z: 5.2 }],
  storage: [{ x: 7.5, z: 4.2 }, { x: 10.2, z: 6.6 }],
};
