import test from 'node:test';
import assert from 'node:assert/strict';
import school from './fixtures/one-storey/school.json' with { type: 'json' };
import { createSoundscape } from '../src/audio/soundscape.js';
import { wallColliders } from '../src/logic/collision.js';
import { onFloor, STOREY } from '../src/logic/floors.js';
import { fade, muffle, passes } from '../src/logic/hearing.js';

const walls = wallColliders(school);

/** A soundscape that writes down what it would play. */
function listenIn() {
  const played = [];
  const loops = {};
  const engine = {
    listen() {},
    cover: (covered) => (engine.covered = covered),
    play: (name, options) => played.push({ name, ...options }),
    loop(name) {
      const state = { gain: 0 };
      (loops[name] ??= []).push(state);
      return { set: (change) => Object.assign(state, change) };
    },
  };
  const soundscape = createSoundscape(engine, { walls, bounds: school.bounds, random: () => 0.5 });
  const player = { x: 0, z: 0, yaw: 0, corridor: true, inside: false, exertion: 0, fear: 0 };
  const monster = { x: 6, z: 0, state: 'patrol', speed: 1.2 };
  const now = { player, monster, monsterSounds: [], doors: [], lamps: [] };
  const update = (change = {}, dt = 1 / 60) => soundscape.update(dt, Object.assign(now, change));
  return { played, loops, engine, soundscape, player, monster, update, names: () => played.map((p) => p.name) };
}

test('sounds get quieter with distance until they are gone', () => {
  assert.equal(fade(0, 20), 1);
  assert.equal(fade(20, 20), 0);
  assert.equal(fade(30, 20), 0);
  for (let d = 1.5; d < 20; d += 0.5) assert.ok(fade(d + 0.5, 20) < fade(d, 20), `at ${d} m`);
});

test('walls dull a sound but never silence it', () => {
  const corridor = { x: -7, z: 0 };
  assert.equal(muffle(corridor, { x: 7, z: 0 }, walls).gain, 1);
  const room = muffle(corridor, { x: -9.5, z: -5 }, walls);
  const farther = muffle({ x: -9.5, z: 5 }, { x: -9.5, z: -5 }, walls);
  assert.ok(room.gain < 1 && room.cutoff < 5000);
  assert.ok(farther.gain < room.gain && farther.cutoff < room.cutoff);
  assert.ok(farther.gain > 0.3);
});

test('passes tells when a cycle goes past a point, once each time', () => {
  let count = 0;
  for (let i = 0; i < 1000; i++) if (passes(i * 0.01, (i + 1) * 0.01, 0.26)) count++;
  assert.equal(count, 10);
  assert.equal(passes(0.3, 0.3, 0.3), false);
});

test('its footsteps come from where it is, and can be heard 12 metres away through a wall', () => {
  const s = listenIn();
  s.update({ monsterSounds: ['heavyStep'], monster: { x: 6, z: 0, state: 'patrol', speed: 1.2 } });
  s.update({ monster: { x: 9, z: 5, state: 'patrol', speed: 1.2 }, player: { ...s.player, x: -1.5 } });
  const [near, far] = s.played;
  assert.deepEqual([near.at.x, near.at.z], [6, 0]);
  assert.deepEqual([far.at.x, far.at.z], [9, 5]);
  assert.ok(near.gain > far.gain * 2);
  assert.ok(far.gain > 0.03, `only ${far.gain.toFixed(3)} left`);
});

test('through a floor its footsteps sound dull and come from above or below; its breathing stays there', () => {
  const s = listenIn();
  const walking = (floor, x) => ({ ...onFloor(floor, { x, z: 0 }), state: 'patrol', speed: 1.2 });
  const on = (floor) => ({ ...s.player, ...onFloor(floor, { x: 0, z: 0 }) });
  s.update({ player: on(1), monsterSounds: ['heavyStep', 'crack'], monster: walking(1, 3) });
  assert.ok(s.loops.rasp[0].gain > 0);
  s.update({ player: on(1), monster: walking(2, 3) });
  assert.equal(s.loops.rasp[0].gain, 0);
  s.update({ player: on(1), monster: walking(0, 3) });
  s.update({ player: on(0), monster: walking(2, 3) });
  s.update({ player: on(0), monster: walking(1, 11) });
  assert.deepEqual(s.names(), ['heavyStep', 'crack', 'stepAbove', 'stepBelow', 'stepAbove', 'stepAbove']);
  const [same, , above, below, two, aside] = s.played;
  assert.deepEqual([above.at.x, above.at.z], [3, 0]);
  assert.ok(Math.abs(above.at.y - 2 * STOREY) < 0.2 && below.at.y < 0.2, 'at its real height');
  assert.ok(above.gain < same.gain && two.gain < above.gain && aside.gain < above.gain);
  assert.ok(two.gain > 0.03 && aside.gain > 0.03, `still audible: ${two.gain.toFixed(3)}, ${aside.gain.toFixed(3)}`);
});

test('a closed door muffles, an open one does not', () => {
  const s = listenIn();
  const door = { x: -7, z: -1.5, amount: 0, grabbed: false, panel: { minX: -7.6, maxX: -6.4, minZ: -1.4, maxZ: -1.3 } };
  const at = { player: { ...s.player, x: -7, z: 0 }, monster: { x: -7, z: -4, state: 'patrol', speed: 1.2 }, monsterSounds: ['heavyStep'] };
  // Doors do not stand in the way of the gap in the wall, wherever that gap is.
  const gap = school.walls.find((w) => w.axis === 'x' && w.at === -1.5).openings.find((o) => o.type === 'door');
  Object.assign(door, { x: gap.center, panel: { minX: gap.center - 0.6, maxX: gap.center + 0.6, minZ: -1.4, maxZ: -1.3 } });
  at.player.x = at.monster.x = gap.center;
  s.update({ ...at, doors: [door] });
  s.update({ ...at, doors: [{ ...door, amount: 1 }] });
  const steps = s.played.filter((p) => p.name === 'heavyStep');
  assert.ok(steps[0].cutoff < 5000 && steps[1].cutoff > 5000);
});

test('a door makes one sound each time it starts to move', () => {
  const s = listenIn();
  const door = { x: 2, z: 1.5, amount: 0, grabbed: false, panel: { minX: 1.4, maxX: 2.6, minZ: 1.3, maxZ: 1.4 } };
  const slide = (from, to) => {
    for (let i = 0; i <= 40; i++) s.update({ doors: [{ ...door, amount: from + ((to - from) * i) / 40 }] });
    for (let i = 0; i < 60; i++) s.update({ doors: [{ ...door, amount: to }] });
  };
  slide(0, 1);
  assert.equal(s.names().filter((n) => n === 'door').length, 1);
  slide(1, 0);
  assert.equal(s.names().filter((n) => n === 'door').length, 2);
});

test('a new game does not play the doors falling shut', () => {
  const s = listenIn();
  const door = { x: 2, z: 1.5, amount: 1, grabbed: false, panel: { minX: 1.4, maxX: 2.6, minZ: 1.3, maxZ: 1.4 } };
  s.update({ doors: [door] });
  s.soundscape.reset();
  s.update({ doors: [{ ...door, amount: 0 }] });
  assert.deepEqual(s.names(), []);
});

test('it gasps once when it notices the player, and the pounding lasts as long as the chase', () => {
  const s = listenIn();
  const as = (state, frames) => {
    for (let i = 0; i < frames; i++) s.update({ monster: { x: 5, z: 0, state, speed: 1 } });
  };
  as('patrol', 5);
  as('notice', 60);
  as('chase', 60);
  assert.equal(s.names().filter((n) => n === 'gasp').length, 1);
  assert.ok(s.loops.chase[0].gain > 0);
  as('investigate', 1);
  assert.equal(s.loops.chase[0].gain, 0);
});

test('breathing: silent at rest, audible after running and inside a locker', () => {
  const breaths = (change) => {
    const s = listenIn();
    for (let i = 0; i < 60 * 10; i++) s.update({ player: { ...s.player, fear: 0.5, ...change } });
    return s.names().filter((n) => n === 'inhale' || n === 'exhale').length;
  };
  assert.equal(breaths({}), 0);
  assert.ok(breaths({ exertion: 1 }) >= 14);
  const hidden = breaths({ inside: true });
  assert.ok(hidden >= 5 && hidden <= 12, String(hidden));
});

test('sounds of the building stay away from the player and stop when the monster is near', () => {
  const s = listenIn();
  for (let i = 0; i < 60 * 120; i++) s.update({ monster: null });
  const calm = s.played.filter((p) => ['pipe', 'drip'].includes(p.name));
  assert.ok(calm.length >= 4);
  for (const { at } of calm) assert.ok(Math.hypot(at.x, at.z) >= 6);
  const before = s.played.length;
  for (let i = 0; i < 60 * 60; i++) s.update({ player: { ...s.player, fear: 0.6 } });
  assert.equal(s.played.length, before);
});

test('a sleeping monster is silent', () => {
  const s = listenIn();
  s.update({ monster: { x: 1, z: 0, state: 'chase', speed: 2 } });
  s.update({ monster: null });
  assert.equal(s.loops.rasp[0].gain, 0);
  assert.equal(s.loops.chase[0].gain, 0);
});
