// Where everything stands. ry is in degrees; at ry 0 a model's front faces +z
// (south), at 90 it faces +x (east, towards the gate).

/** Small repeatable pseudo-random generator, so the room looks the same every time. */
function createRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function classroom(add, x0, side, seed, { missing, fallen }) {
  const random = createRandom(seed);
  const jitter = (amount) => (random() - 0.5) * 2 * amount;
  add('blackboard', x0 + 0.12, side * 4.4, 90, { y: 1.0, solid: false });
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

export function createProps() {
  const props = [];
  const add = (model, x, z, ry = 0, extra = {}) =>
    props.push({ model, x, y: 0, z, ry, solid: true, fallen: false, ...extra });

  // Classrooms
  classroom(add, -12, -1, 11, { missing: 7, fallen: 2 });
  classroom(add, -4, -1, 47, { missing: 4, fallen: 6 });
  classroom(add, -12, 1, 83, { missing: 0, fallen: 5 });
  add('locker', -4.4, -4.6, -90);
  add('locker', 3.6, -4.6, -90);
  add('locker', -4.4, 4.6, -90);

  // Science room
  add('blackboard', 4.12, -4.4, 90, { y: 1.0, solid: false });
  for (const [x, z] of [[6.7, -3.7], [9.6, -3.7], [6.7, -6.2], [9.6, -6.2]]) {
    add('labtable', x, z);
    add('stool', x - 0.5, z + 0.72);
    add('stool', x + 0.45, z - 0.75);
  }
  add('shelf', 11.7, -2.6, -90);
  add('shelf', 11.7, -3.9, -90);
  add('locker', 11.6, -5.4, -90);

  // Office
  for (const [x, z] of [[-1.9, 3.9], [0.6, 3.9], [-1.9, 6.3], [0.6, 6.3]]) {
    add('teacherdesk', x, z);
    add('chair', x + 0.1, z - 0.65, 8);
  }
  add('shelf', -3.7, 3.0, 90);
  add('shelf', -3.7, 4.3, 90);
  add('locker', 3.6, 4.8, -90);

  // Storage room
  for (const [x, z] of [[6.4, 3.4], [6.4, 4.7], [8.6, 3.4], [8.6, 4.7], [8.6, 6.0]]) add('shelf', x, z, 90);
  add('box', 4.6, 2.1, 5);
  add('box', 5.15, 2.05, -12);
  add('box', 4.8, 2.08, 20, { y: 0.4, solid: false });
  add('box', 11.5, 7.9, 0);
  add('box', 10.9, 7.95, 14);
  add('box', 7.4, 8.0, -8);
  add('locker', 11.6, 4.8, -90);

  // Corridor
  add('locker', -1.0, -1.1, 0);
  add('locker', 7.6, 1.1, 180);
  add('locker', -10.3, 1.1, 180); // a way out when the noise of the main switch draws the monster
  add('box', -8.2, 1.15, 9);
  add('chair', 0.3, 1.0, 60, { fallen: true });
  add('fusebox', -11.8, 0, 90, { y: 1.0, solid: false });

  // Dead ceiling lamps
  const lamp = (x, z, ry = 0) => add('lamp', x, z, ry, { y: 2.88, solid: false });
  for (const x of [-9, -3, 3, 9]) lamp(x, 0);
  for (const x of [-8, 0, 8]) {
    for (const z of [-5, 5]) {
      lamp(x - 1.7, z, 90);
      lamp(x + 1.7, z, 90);
    }
  }
  return props;
}
