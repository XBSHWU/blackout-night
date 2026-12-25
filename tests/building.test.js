// The school with three storeys: stairs, and whether everything in it can be reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import school, { roomAt } from '../src/data/school.js';
import { BOARDS } from '../src/data/boards.js';
import { createProps } from '../src/data/props.js';
import { FUSE_SPOTS, BATTERY_SPOTS, FLASHLIGHT_SPOT } from '../src/data/spots.js';
import { wallColliders, gateCollider, propColliders, moveCircle, isFree } from '../src/logic/collision.js';
import { createDoors, panelCollider } from '../src/logic/doors.js';
import { changeSheet, climbed, floorOf, FLOORS, onFloor, SHEET, STAIRS, stairColliders, STOREY, toWorld } from '../src/logic/floors.js';
import { REACH } from '../src/logic/interact.js';
import { createLockers } from '../src/logic/lockers.js';
import { EYE_HEIGHT, PLAYER_RADIUS as R } from '../src/logic/player.js';
import { BATTERIES_PER_FLOOR, pickOnEachFloor } from '../src/logic/quest.js';

const models = JSON.parse(readFileSync(new URL('../src/data/models.json', import.meta.url)));
const props = createProps();
const walls = [...wallColliders(school), ...stairColliders()];
const furniture = propColliders(props, models);
const all = [...walls, gateCollider(school), ...furniture];
const place = (p) => `${floorOf(p) + 1}F ${p.x.toFixed(2)}, ${(p.z - floorOf(p) * SHEET).toFixed(2)}`;

/** Walks along straight lines, given as places in one storey, and returns every step of the way. */
function walk(from, ways) {
  let p = from;
  const steps = [p];
  for (const [dx, dz] of ways) {
    const count = Math.ceil(Math.hypot(dx, dz) / 0.05);
    for (let i = 0; i < count; i++) {
      p = changeSheet(p, moveCircle(p, dx / count, dz / count, R, walls));
      steps.push(p);
    }
  }
  return steps;
}

const UP = (() => {
  const side = STAIRS.gap + 0.65;
  return [[0, -5.6], [2 * side, 0], [0, 5.6], [-2 * side, 0]]; // up on the left, down on the right, back to the left
})();

test('both staircases lead from the ground floor to the top without a jump', () => {
  for (const c of STAIRS.centers) {
    const start = { x: c - STAIRS.gap - 0.65, z: -2.2 };
    const steps = walk(start, [...UP, ...UP]);
    const end = steps.at(-1);
    assert.equal(floorOf(end), 2);
    assert.ok(Math.abs(toWorld(end).y - 2 * STOREY) < 1e-6);
    assert.ok(Math.abs(end.x - start.x) < 0.01 && Math.abs(end.z - 2 * SHEET - start.z) < 0.01);
    for (let i = 1; i < steps.length; i++) {
      const [a, b] = [toWorld(steps[i - 1]), toWorld(steps[i])];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.06 && Math.abs(a.y - b.y) < 0.06, `jump at ${place(steps[i])}`);
    }
    const down = walk(end, [...UP, ...UP].reverse().map(([dx, dz]) => [-dx, -dz])).at(-1);
    assert.equal(floorOf(down), 0);
    assert.ok(Math.hypot(down.x - start.x, down.z - start.z) < 0.05, 'and back down again');
  }
});

test('nobody gets to the roof, to the basement or over the railing', () => {
  for (const c of STAIRS.centers) {
    const up = walk(onFloor(2, { x: c - 0.9, z: -2.0 }), [[0, -6]]).at(-1);
    assert.ok(climbed(up) === 0, `up to ${climbed(up)}`);
    const down = walk({ x: c + 0.9, z: -2.0 }, [[0, -6]]).at(-1);
    assert.ok(climbed(down) === 0, `down to ${climbed(down)}`);
    const across = walk({ x: c - 0.9, z: -2.0 }, [[0, -2.5], [3, 0]]).at(-1);
    assert.ok(across.x < c && floorOf(across) === 0);
  }
});

const reached = (() => {
  const step = 0.1;
  const key = (p) => `${Math.round(p.x / step)},${Math.round(p.z / step)}`;
  const seen = new Map();
  const queue = [{ x: Math.round(school.start.x / step) * step, z: Math.round(school.start.z / step) * step }];
  seen.set(key(queue[0]), queue[0]);
  // Only what is close by matters for each cell.
  const near = new Map();
  const bin = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  for (const c of all) {
    for (let x = Math.floor(c.minX - 1); x <= c.maxX + 1; x++) {
      for (let z = Math.floor(c.minZ - 1); z <= c.maxZ + 1; z++) {
        if (!near.has(bin(x, z))) near.set(bin(x, z), []);
        near.get(bin(x, z)).push(c);
      }
    }
  }
  while (queue.length) {
    const p = queue.pop();
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const next = changeSheet(p, { x: p.x + dx, z: p.z + dz });
      if (seen.has(key(next)) || !isFree(next.x, next.z, R, near.get(bin(next.x, next.z)) ?? [])) continue;
      seen.set(key(next), next);
      queue.push(next);
    }
  }
  return [...seen.values()];
})();
const canStandAt = (x, z, d) => reached.some((p) => Math.hypot(p.x - x, p.z - z) <= d);

test('every room, locker, the fuse box and the gate can be reached from where the player wakes up', () => {
  assert.ok(isFree(school.start.x, school.start.z, R, all));
  for (const r of school.rooms) {
    const inside = reached.filter((p) => roomAt(p) === r);
    assert.ok(inside.length > 250, `${r.id} ${r.name}: only ${inside.length} cells`);
  }
  for (const l of createLockers(props)) assert.ok(canStandAt(l.stand.x, l.stand.z, 0.12), `locker at ${place(l)}`);
  assert.ok(canStandAt(-15.1 + R + 0.1, 0, 0.12), 'fuse box');
  assert.ok(canStandAt(15.4 - R - 0.16, 0, 0.12), 'gate');
  for (const p of reached) assert.ok(roomAt(p) || Math.abs(p.z - floorOf(p) * SHEET) < 8.4, `outside at ${place(p)}`);
  assert.ok(reached.every((p) => p.x > -15.3 && p.x < 15.3), 'nobody leaves the building');
});

test('every classroom, every small room and every corridor has a locker', () => {
  const lockers = createLockers(props);
  for (const r of school.rooms.filter((room) => !/^(west|east)/.test(room.id))) {
    assert.ok(lockers.some((l) => roomAt(l) === r), `${r.id} ${r.name}`);
  }
});

test('no open door slides into furniture or another door, and no furniture stands in a doorway', () => {
  const doors = createDoors(school);
  const panels = doors.map((d) => panelCollider(d, 1));
  const hit = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  panels.forEach((p, i) => {
    const where = doors[i].axis === 'x' ? { x: doors[i].center, z: doors[i].at } : { x: doors[i].at, z: doors[i].center };
    assert.ok(!furniture.some((f) => hit(p, f)), `the door at ${place(where)} hits furniture`);
    assert.ok(!panels.some((q, j) => i !== j && hit(p, q)), `the door at ${place(where)} hits a door`);
    for (const side of [-0.45, 0.45]) {
      const [x, z] = doors[i].axis === 'x' ? [where.x, where.z + side] : [where.x + side, where.z];
      assert.ok(isFree(x, z, R, [...walls, ...furniture]), `something in front of the door at ${place(where)}`);
    }
  });
});

test('furniture stays in its room and does not stand inside other furniture', () => {
  const solid = props.filter((p) => p.solid);
  solid.forEach((p, i) => {
    const f = furniture[i];
    const small = { minX: f.minX + 0.03, maxX: f.maxX - 0.03, minZ: f.minZ + 0.03, maxZ: f.maxZ - 0.03 };
    for (const w of walls) {
      const inside = small.minX < w.maxX && small.maxX > w.minX && small.minZ < w.maxZ && small.maxZ > w.minZ;
      assert.ok(!inside, `${p.model} at ${place(p)} is in a wall`);
    }
    for (let j = i + 1; j < solid.length; j++) {
      if ([p.model, solid[j].model].some((m) => m === 'chair' || m === 'stool')) continue; // may stand under a table
      const g = furniture[j];
      const both = small.minX < g.maxX - 0.03 && small.maxX > g.minX + 0.03 && small.minZ < g.maxZ - 0.03 && small.maxZ > g.minZ + 0.03;
      assert.ok(!both, `${p.model} at ${place(p)} and ${solid[j].model} at ${place(solid[j])}`);
    }
  });
});

test('every item lies on furniture, inside its room and within reach of a place to stand', () => {
  const tops = { desk: 0.75, teacherdesk: 0.7675, labtable: 0.85, shelf: 1.0125, box: 0.3925, piano: 1.24 };
  for (const s of [...FUSE_SPOTS, ...BATTERY_SPOTS, FLASHLIGHT_SPOT]) {
    const name = `${s.room} ${place(s)}`;
    const support = props.find((p) => {
      if (tops[p.model] !== s.y || p.y !== 0) return false;
      const [w, , d] = models[p.model];
      const a = (p.ry * Math.PI) / 180;
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      const lx = dx * Math.cos(a) - dz * Math.sin(a);
      const lz = dx * Math.sin(a) + dz * Math.cos(a);
      return Math.abs(lx) < w / 2 - 0.05 && Math.abs(lz) < d / 2 - 0.05;
    });
    assert.ok(support, `${name} floats`);
    assert.equal(roomAt(s)?.id, s.room);
    const close = reached.some((p) => roomAt(p)?.id === s.room && Math.hypot(p.x - s.x, p.z - s.z, EYE_HEIGHT - s.y) < REACH - 0.2);
    assert.ok(close, `${name} is out of reach`);
  }
});

test('one fuse and two batteries on every storey, never a fuse where the player wakes up', () => {
  const used = new Set();
  for (let i = 0; i < 400; i++) {
    const fuses = pickOnEachFloor(FUSE_SPOTS, 1);
    assert.deepEqual(fuses.map(floorOf), [0, 1, 2]);
    fuses.forEach((s) => used.add(s));
    const batteries = pickOnEachFloor(BATTERY_SPOTS, BATTERIES_PER_FLOOR);
    assert.deepEqual(batteries.map(floorOf), [0, 0, 1, 1, 2, 2]);
    assert.equal(new Set(batteries.map((s) => s.room)).size, 6, 'in different rooms');
  }
  assert.equal(used.size, FUSE_SPOTS.length, 'every spot is used now and then');
  assert.ok(FUSE_SPOTS.every((s) => s.room !== roomAt(school.start).id));
});

test('names and blackboards belong to the right rooms', () => {
  assert.equal(new Set(school.rooms.map((r) => r.id)).size, school.rooms.length);
  assert.equal(school.storeys.length, FLOORS);
  for (const b of BOARDS) {
    assert.equal(roomAt(b)?.id, b.room);
    assert.ok(props.some((p) => p.model === 'blackboard' && Math.hypot(p.x - b.x, p.z - b.z) < 0.1), `no blackboard in ${b.room}`);
  }
});
