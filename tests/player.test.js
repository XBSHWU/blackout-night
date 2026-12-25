import test from 'node:test';
import assert from 'node:assert/strict';
import { createStamina, updateStamina, moveSpeed, wishDirection } from '../src/logic/player.js';
import { createBattery, toggle, drain, brightness, nearDimming } from '../src/logic/battery.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('running lasts about 6 seconds, then stops', () => {
  let s = createStamina();
  let t = 0;
  while (t < 20) {
    s = updateStamina(s, true, 0.05);
    if (!s.running) break;
    t += 0.05;
  }
  assert.ok(t > 5.8 && t < 6.2, `ran for ${t}`);
});

test('after exhaustion the player must recover 2 seconds of stamina', () => {
  let s = { value: 0, exhausted: true, running: false };
  s = updateStamina(s, true, 0.5);
  assert.equal(s.running, false);
  while (s.exhausted) s = updateStamina(s, false, 0.05);
  assert.ok(s.value >= 2);
  assert.equal(updateStamina(s, true, 0.05).running, true);
});

test('running is faster than walking', () => {
  assert.ok(moveSpeed(true) > moveSpeed(false));
});

test('wish direction follows the view and is normalised', () => {
  const f = wishDirection({ forward: true }, 0);
  near(f.x, 0);
  near(f.z, -1);
  const west = wishDirection({ forward: true }, Math.PI / 2);
  near(west.x, -1);
  near(west.z, 0);
  const diag = wishDirection({ forward: true, right: true }, 0);
  near(Math.hypot(diag.x, diag.z), 1);
  assert.ok(diag.x > 0 && diag.z < 0);
  const none = wishDirection({ forward: true, back: true }, 0);
  near(Math.hypot(none.x, none.z), 0);
});

test('a full battery lasts 180 seconds and then goes dark', () => {
  let b = createBattery();
  b = drain(b, 179);
  assert.ok(b.on && b.charge > 0);
  b = drain(b, 2);
  assert.equal(b.charge, 0);
  assert.equal(b.on, false);
  assert.equal(brightness(b, 0), 0);
});

test('a switched-off flashlight does not use power, and an empty one stays off', () => {
  const off = toggle(createBattery());
  assert.equal(off.on, false);
  assert.equal(drain(off, 100).charge, 1);
  assert.equal(toggle({ charge: 0, on: false }).on, false);
});

test('the beam is dimmed close to a wall and at full strength further away', () => {
  assert.equal(nearDimming(2), 1);
  assert.equal(nearDimming(Infinity), 1);
  // The light reaching the wall (strength / distance ^ 1.5) stays the same instead of rising.
  near(nearDimming(0.4) / 0.4 ** 1.5, nearDimming(1.5) / 1.5 ** 1.5);
  assert.ok(nearDimming(0) > 0);
});

test('brightness is steady when charged and never negative when low', () => {
  assert.equal(brightness(createBattery(), 3), 1);
  for (let t = 0; t < 10; t += 0.01) {
    const v = brightness({ charge: 0.05, on: true }, t);
    assert.ok(v > 0 && v <= 1);
  }
});
