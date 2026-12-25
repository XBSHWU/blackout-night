// These rules are tested on the small school with one storey, see building.test.js for the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wallColliders, moveCircle, isFree } from '../src/logic/collision.js';
import { createDoors, panelCollider, updateDoor } from '../src/logic/doors.js';
import { rayBox, findTarget } from '../src/logic/interact.js';
import { pickSpots, createQuest, takeFuse, useFuseBox, useGate, takeBattery } from '../src/logic/quest.js';
import { PLAYER_RADIUS as R } from '../src/logic/player.js';
import { FUSE_SPOTS } from './fixtures/one-storey/spots.js';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const school = load('./fixtures/one-storey/school.json');
const walls = wallColliders(school);
const doorOf = (room) => {
  const i = school.walls.flatMap((w) => w.openings.filter((o) => o.type === 'door')).findIndex((o) => o.room === room);
  return createDoors(school)[i];
};
const finish = (door, body) => {
  for (let i = 0; i < 100; i++) updateDoor(door, 0.02, [body]);
};
const far = { x: 100, z: 100, radius: R };

test('a closed door blocks the way and an open one does not', () => {
  const door = doorOf('classA');
  const walk = () => moveCircle({ x: -5.1, z: 0 }, 0, -3, R, [...walls, panelCollider(door)]).z;
  assert.ok(walk() > -1.5, 'closed');
  door.opening = true;
  finish(door, far);
  assert.equal(door.amount, 1);
  assert.ok(Math.abs(walk() + 3) < 1e-6, 'open');
});

test('a door stops instead of squeezing the player', () => {
  const door = doorOf('classA');
  door.opening = true;
  finish(door, far);
  door.opening = false;
  const player = { x: -5.1, z: -1.5, radius: R };
  finish(door, player);
  assert.ok(door.amount > 0.2, `amount ${door.amount}`);
  assert.ok(isFree(player.x, player.z, R, [panelCollider(door)]));
  finish(door, far);
  assert.equal(door.amount, 0);
});

test('items are drawn from different rooms', () => {
  const used = new Set();
  for (let i = 0; i < 500; i++) {
    const picked = pickSpots(FUSE_SPOTS, 3);
    assert.equal(new Set(picked.map((s) => s.room)).size, 3);
    picked.forEach((s) => used.add(s));
  }
  assert.equal(used.size, FUSE_SPOTS.length, 'every spot is used now and then');
});

test('rayBox measures the distance and misses what is beside or behind', () => {
  const box = { min: [-1, 0, -3], max: [1, 2, -2] };
  assert.equal(rayBox([0, 1, 0], [0, 0, -1], box), 2);
  assert.equal(rayBox([0, 1, 0], [0, 0, 1], box), null);
  assert.equal(rayBox([5, 1, 0], [0, 0, -1], box), null);
  assert.equal(rayBox([0, 1, -2.5], [0, 0, -1], box), 0);
});

test('targets need to be close, in sight, and items win over doorways', () => {
  const at = (z, priority) => ({ priority, box: { min: [-0.1, 0.9, z - 0.1], max: [0.1, 1.1, z + 0.1] } });
  const look = (targets, blocked) => findTarget([0, 1, 0], [0, 0, -1], targets, blocked);
  const door = at(-0.8, 2);
  const fuse = at(-1.6, 0);
  assert.equal(look([door, fuse]), fuse);
  assert.equal(look([door]), door);
  assert.equal(look([at(-3, 0)]), null);
  assert.equal(look([fuse], 0.8), null, 'behind a wall');
});

test('the whole way out: fuses, fuse box, switch, gate', () => {
  let q = createQuest();
  assert.equal(useGate(q).quest.gateOpen, false);
  assert.match(useFuseBox(q).hint, /3/);
  let hint;
  ({ quest: q, hint } = takeFuse(q, 2));
  assert.match(hint, /3 樓.*2、1 樓/);
  q = useFuseBox(q).quest;
  assert.deepEqual([q.installed, q.carried, q.power], [1, 0, false]);
  assert.equal(useFuseBox(q).quest.power, false, 'one fuse is not enough');
  ({ quest: q, hint } = takeFuse(takeFuse(q, 0).quest, 1));
  assert.match(hint, /配電箱/);
  assert.deepEqual(q.searched, [2, 0, 1]);
  q = useFuseBox(q).quest;
  assert.deepEqual([q.installed, q.power], [3, false], 'the switch is a separate step');
  assert.equal(useGate(q).quest.gateOpen, false);
  q = useFuseBox(q).quest;
  assert.equal(q.power, true);
  assert.equal(useGate(q).quest.gateOpen, true);
});

test('a battery adds half a charge and is not wasted on a full flashlight', () => {
  assert.equal(takeBattery({ charge: 0.2, on: true }).battery.charge, 0.7);
  assert.equal(takeBattery({ charge: 0.8, on: true }).battery.charge, 1);
  assert.equal(takeBattery({ charge: 0.95, on: true }).taken, false);
  const empty = takeBattery({ charge: 0, on: false });
  assert.deepEqual([empty.taken, empty.battery.charge], [true, 0.5]);
});
