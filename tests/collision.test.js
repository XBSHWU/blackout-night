// These rules are tested on the small school with one storey, see building.test.js for the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wallColliders, gateCollider, moveCircle } from '../src/logic/collision.js';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const school = load('./fixtures/one-storey/school.json');
const R = 0.3;
const walls = [...wallColliders(school), gateCollider(school)];

test('a wall stops the player at its surface', () => {
  const p = moveCircle({ x: -9, z: 0 }, 0, -3, R, walls);
  assert.ok(Math.abs(p.z - (-1.5 + 0.1 + R)) < 1e-6, `z=${p.z}`);
});

test('one huge move cannot tunnel through a wall', () => {
  const p = moveCircle({ x: -9, z: 0 }, 0, -50, R, walls);
  assert.ok(p.z > -1.5);
});

test('the player can walk through a doorway', () => {
  const p = moveCircle({ x: -5.1, z: 0 }, 0, -3, R, walls);
  assert.ok(Math.abs(p.z + 3) < 1e-6, `z=${p.z}`);
});

test('the gate and the windows are closed', () => {
  assert.ok(moveCircle({ x: 10, z: 0 }, 5, 0, R, walls).x < 12);
  assert.ok(moveCircle({ x: -10, z: -7 }, 0, -5, R, walls).z > -8.5);
});

test('walking diagonally into a wall slides along it', () => {
  const p = moveCircle({ x: -9, z: -1 }, 1, -1, R, walls);
  assert.ok(Math.abs(p.x + 8) < 1e-6, `x=${p.x}`);
  assert.ok(Math.abs(p.z - -1.1) < 1e-6, `z=${p.z}`);
});
