// The monster in the real school with three storeys. Its other rules are in monster.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import school, { roomAt } from '../src/data/school.js';
import { createProps } from '../src/data/props.js';
import { FAR_END, MONSTER_START, PATROL, SAFE_ROOM, SAFE_SECONDS } from '../src/data/patrol.js';
import { FUSE_SPOTS } from '../src/data/spots.js';
import { isFree, moveCircle, propColliders, wallColliders } from '../src/logic/collision.js';
import { createDoors, panelCollider, updateDoor } from '../src/logic/doors.js';
import { apart, changeSheet, climbed, floorOf, FLOORS, inReach, onFloor, SHEET, STAIRS, stairColliders, STOREY, toWorld } from '../src/logic/floors.js';
import { createLockers } from '../src/logic/lockers.js';
import { ARM_REACH, createMonster, MONSTER_RADIUS } from '../src/logic/monster.js';
import { createNavigation } from '../src/logic/navigation.js';
import { moveSpeed, PLAYER_RADIUS } from '../src/logic/player.js';
import { revealMonster } from '../src/logic/scares.js';
import { soundDistance } from '../src/logic/senses.js';

const models = JSON.parse(readFileSync(new URL('../src/data/models.json', import.meta.url)));
const props = createProps();
const walls = wallColliders(school);
const solids = [...walls, ...stairColliders(), ...propColliders(props, models)];
const tall = propColliders(props.filter((p) => models[p.model][1] > 1.65 && !p.fallen && p.solid), models);
const lockers = createLockers(props);
const openPanels = createDoors(school).map((d) => panelCollider(d, 1));
const nav = createNavigation(school.bounds, [...solids, ...openPanels], MONSTER_RADIUS, MONSTER_START, FLOORS);
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const place = (p) => `${floorOf(p) + 1}F ${p.x.toFixed(2)}, ${(p.z - floorOf(p) * SHEET).toFixed(2)}`;
const nobody = { x: 0, z: 0, hidden: true, lit: false };
const [WEST, EAST] = STAIRS.centers;

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function setup({ start = MONSTER_START, seed = 5, seconds = SAFE_SECONDS } = {}) {
  const doors = createDoors(school);
  const monster = createMonster({
    nav, rooms: school.rooms, patrol: PATROL, solids, walls, tall, lockers, start,
    safe: { room: SAFE_ROOM, seconds: SAFE_SECONDS }, random: seeded(seed),
  });
  const s = { monster, doors, seconds };
  s.run = (time, player, each = () => {}) => {
    for (let t = 0; t < time; t += 1 / 60) {
      s.seconds += 1 / 60;
      each(player, t);
      const bodies = [{ ...player, radius: PLAYER_RADIUS }, { ...monster, radius: MONSTER_RADIUS }];
      doors.forEach((d) => updateDoor(d, 1 / 60, bodies));
      const result = monster.update(1 / 60, { player, doors, seconds: s.seconds });
      if (result) return result;
    }
    return null;
  };
  return s;
}

/** Moves a player along a way of the grid, at a speed. Returns whether it has arrived. */
function follow(player, way, speed) {
  const there = way[0] && { ...way[0], z: way[0].z + (floorOf(player) - floorOf(way[0])) * SHEET };
  if (!there) return true;
  const length = gap(player, there);
  const step = Math.min(length, speed / 60);
  const next = moveCircle(player, ((there.x - player.x) / (length || 1)) * step, ((there.z - player.z) / (length || 1)) * step, 0.25, solids);
  Object.assign(player, changeSheet(player, next));
  if (gap(player, { ...there, z: there.z + (floorOf(player) - floorOf(there)) * SHEET }) < 0.1) way.shift();
  return !way.length;
}

test('it finds a way over the stairs to every room, locker and fuse, and never through a floor', () => {
  const places = [...Object.values(PATROL).flat().map((p) => nav.snap(p)), ...lockers.map((l) => l.stand), school.start];
  for (const from of [MONSTER_START, school.start]) {
    for (const p of places) {
      const way = nav.path(from, p);
      assert.ok(way, `no way to ${place(p)}`);
      assert.ok(gap(way.at(-1), p) < 0.45, `ends too far from ${place(p)}`);
      for (let i = 1; i < way.length; i++) {
        const [a, b] = [way[i - 1], way[i]];
        if (floorOf(a) === floorOf(b)) {
          for (let t = 0; t <= 1; t += 0.05) {
            const q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
            assert.ok(isFree(q.x, q.z, MONSTER_RADIUS - 0.08, solids), `walks through something at ${place(q)}`);
          }
        }
        const [c, d] = [toWorld(a), toWorld(b)];
        const rise = Math.abs(d.y - c.y);
        if (floorOf(a) !== floorOf(b)) assert.ok(gap(c, d) < 0.2 && rise < 0.01, `jumps from ${place(a)} to ${place(b)}`);
        else assert.ok(rise < 1.7, `straight through a floor from ${place(a)} to ${place(b)}`);
      }
    }
  }
  for (const s of FUSE_SPOTS) assert.ok(gap(nav.snap(s), s) < 1.2, `cannot get near the fuse in ${place(s)}`);
  for (const [id, points] of Object.entries(PATROL)) {
    for (const p of points) assert.equal(roomAt(nav.snap(p))?.id, id, `patrol point outside its room: ${place(p)}`);
  }
});

test('on no storey is there a place to stand where it cannot reach the player', () => {
  const playerNav = createNavigation(school.bounds, solids, PLAYER_RADIUS - 0.02, school.start, FLOORS);
  const bad = [];
  for (let floor = 0; floor < FLOORS; floor++) {
    for (let x = -15.2; x < 15.3; x += 0.15) {
      for (let z = -8.3; z < 8.4; z += 0.15) {
        const p = onFloor(floor, { x, z });
        if (!isFree(p.x, p.z, PLAYER_RADIUS, solids) || gap(playerNav.snap(p), p) > 0.1) continue;
        if (gap(nav.snap(p), p) > ARM_REACH - 0.15) bad.push(place(p));
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('patrol: it wanders over all storeys without getting stuck, and moves evenly on the stairs', () => {
  for (const seed of [3, 99]) {
    const s = setup({ seed });
    const rooms = new Set();
    let last = { ...toWorld(s.monster) };
    let anchor = last;
    let still = 0;
    let longest = 0;
    s.run(900, { ...nobody, ...onFloor(1, { x: 0, z: 0 }) }, () => {
      const now = toWorld(s.monster);
      assert.ok(Math.hypot(now.x - last.x, now.z - last.z) < 0.06 && Math.abs(now.y - last.y) < 0.03, `jumps at ${place(s.monster)}`);
      assert.ok(s.monster.speed < 3, `speed ${s.monster.speed} at ${place(s.monster)}`);
      assert.ok(isFree(s.monster.x, s.monster.z, MONSTER_RADIUS - 0.03, solids), `inside something at ${place(s.monster)}`);
      last = now;
      rooms.add(roomAt(s.monster)?.id);
      still = Math.hypot(now.x - anchor.x, now.y - anchor.y, now.z - anchor.z) > 0.3 ? 0 : still + 1 / 60;
      if (still === 0) anchor = now;
      longest = Math.max(longest, still);
    });
    assert.ok(longest < 8, `stood still for ${longest.toFixed(1)} s`);
    for (let floor = 1; floor <= FLOORS; floor++) assert.ok(rooms.has(`corridor${floor}`), `never on floor ${floor}`);
    assert.ok(rooms.size > 15, `seed ${seed} saw only ${rooms.size} rooms`);
  }
});

test('after a quiet while it turns up on the storey of the player', () => {
  for (const floor of [0, 1, 2]) {
    let there = 0;
    for (const seed of [1, 2]) {
      const s = setup({ seed });
      const player = { ...nobody, ...onFloor(floor, { x: 0, z: 0 }) };
      s.run(480, player, () => (there += floorOf(s.monster) === floor ? 1 / 60 / 960 : 0));
    }
    assert.ok(there > 0.3 && there < 0.85, `${(there * 100).toFixed(0)} % of the time on floor ${floor + 1}`);
  }
});

test('it stays out of the first classroom for a minute', () => {
  const s = setup({ seconds: 0 });
  s.run(SAFE_SECONDS - 0.1, { ...school.start, hidden: false, lit: true }, (player, t) => {
    if (Math.floor(t * 60) % 60 === 0) s.monster.hear({ x: player.x, z: player.z, loudness: 40 });
    assert.notEqual(roomAt(s.monster)?.id, SAFE_ROOM);
  });
});

test('sounds: a floor muffles more than a wall, an open stairwell does not', () => {
  const [below, above] = [{ x: 2, z: 0 }, onFloor(1, { x: 2, z: 0 })];
  assert.deepEqual([apart(below, above).slabs, apart(below, onFloor(2, below)).slabs], [1, 2]);
  assert.ok(Math.abs(apart(below, above).up - STOREY) < 1e-6 && apart(above, below).up < 0);
  assert.ok(Math.abs(soundDistance(below, above, walls) - (STOREY + 3)) < 1e-6);
  const [foot, top] = [{ x: WEST, z: -2 }, onFloor(1, { x: WEST, z: -2 })];
  assert.equal(apart(foot, top).slabs, 0);
  assert.equal(soundDistance(foot, top, walls), STOREY);
  assert.equal(apart(foot, onFloor(1, { x: EAST, z: -2 })).slabs, 1, 'the other staircase does not count');
});

test('it hears somebody running above it and comes up; walking does not carry through the floor', () => {
  const s = setup({ start: { x: 0, z: 0, facing: 0 } });
  const noise = onFloor(1, { x: 2, z: 0 });
  s.monster.hear({ ...noise, loudness: 2.2 });
  s.monster.hear({ ...noise, loudness: 4.5 });
  assert.equal(s.monster.state, 'patrol');
  s.monster.hear({ ...onFloor(1, { x: 9, z: 0 }), loudness: 9 });
  assert.equal(s.monster.state, 'patrol', 'too far to the side');
  s.monster.hear({ ...noise, loudness: 9 });
  assert.equal(s.monster.state, 'investigate');
  let nearest = Infinity;
  s.run(45, nobody, () => (nearest = Math.min(nearest, gap(s.monster, noise))));
  assert.ok(nearest < 2.5, `only got within ${nearest.toFixed(1)} m`);
});

test('the main switch brings it down from the top floor', () => {
  const s = setup({ start: { ...PATROL.club.map((p) => nav.snap(p))[0], facing: 0 } });
  s.monster.hear({ x: -14.8, z: 0, loudness: Infinity });
  let nearest = Infinity;
  s.run(45, nobody, () => (nearest = Math.min(nearest, gap(s.monster, { x: -14.8, z: 0 }))));
  assert.ok(nearest < 2.5, `only got within ${nearest.toFixed(1)} m`);
});

test('it neither sees nor touches anybody through a floor', () => {
  const s = setup({ start: { x: 3, z: 0, facing: 0 } });
  const above = { ...onFloor(1, { x: 3.2, z: 0 }), hidden: false, lit: true };
  s.monster.state = 'chase';
  const result = s.run(1 / 60, above);
  assert.equal(result, null);
  assert.equal(s.monster.sees, false);
  // The two halves of a landing are next to each other on the plan, but a storey apart.
  const [up, down] = [-0.4, 0.4].map((dx) => onFloor(1, { x: WEST + dx, z: -7.4 }));
  assert.ok(climbed(up) > 1.6 && climbed(down) < -1.6);
  assert.equal(inReach(up, down), null);
  assert.ok(gap(inReach(up, onFloor(2, { x: down.x, z: -7.4 })), up) < 0.9, 'the same landing, seen from the storey above');
});

test('on the stairs it sees and catches somebody who stands on the other sheet of the plan', () => {
  // Standing at the foot of the stairs it looks up to the landing.
  const s = setup({ start: { x: WEST - 0.9, z: -3.4, facing: Math.PI } });
  const player = { ...onFloor(1, { x: WEST + 0.05, z: -7.4 }), hidden: false, lit: true };
  const seen = [];
  const result = s.run(10, player, () => seen.push(s.monster.state));
  assert.ok(seen.includes('notice') && seen.includes('chase'));
  assert.equal(result, 'caught');
});

test('it sees somebody through the railing but cannot reach across it', () => {
  const s = setup({ start: { x: WEST - 0.56, z: -4, facing: Math.PI / 2 } });
  const player = { x: WEST + 0.58, z: -4, hidden: false, lit: false };
  assert.ok(Math.abs(climbed(player) - climbed(s.monster)) < 1.8);
  s.run(1, player);
  assert.equal(s.monster.sees, true);
  s.monster.state = 'chase';
  assert.equal(s.run(1 / 60, player), null);
});

test('up the stairs: a walking player is caught, a running one gets away', () => {
  const flee = (speed) => {
    const s = setup({ start: { x: WEST + 4.5, z: 0, facing: -Math.PI / 2 } });
    const player = { x: WEST + 0.4, z: 0, hidden: false, lit: true };
    const way = nav.path(player, onFloor(2, { x: EAST - 2, z: 0 }));
    let farthest = 0;
    let since = 0;
    let steps = 0;
    const result = s.run(26, player, () => {
      if (s.monster.state !== 'patrol') since += 1 / 60;
      if (since) follow(player, way, speed);
      if (speed > 3 && since && (steps += speed / 60) > 1.4) {
        steps = 0;
        s.monster.hear({ x: player.x, z: player.z, loudness: 9 });
      }
      farthest = Math.max(farthest, floorOf(s.monster));
    });
    return { result, farthest, player };
  };
  const walking = flee(moveSpeed(false));
  assert.equal(walking.result, 'caught');
  assert.ok(floorOf(walking.player) >= 1, `caught only at ${place(walking.player)}, on the stairs`);
  const running = flee(moveSpeed(true));
  assert.equal(running.result, null);
  assert.ok(running.farthest >= 1, 'but it follows up the stairs');
});

test('a locker right above it is not in front of it', () => {
  const locker = lockers.find((l) => roomAt(l)?.id === 'corridor2');
  const s = setup({ start: { ...locker.stand, z: locker.stand.z - SHEET, facing: 0 } });
  s.monster.state = 'chase';
  const player = { ...locker.stand, hidden: false, entering: locker, lit: false };
  s.run(0.5, player);
  Object.assign(player, locker.inside, { hidden: true, entering: null });
  assert.equal(s.run(3, player), null);
});

test('when the power is back it is only moved out of sight, also from the stairs', () => {
  const player = { x: -14.8, z: 0, hidden: false, lit: false };
  const onStairs = setup({ start: { x: WEST - 0.9, z: -4.5, facing: 0 } });
  assert.equal(revealMonster(onStairs.monster, player, walls, FAR_END), false, 'visible on the stairs');
  const upstairs = setup({ start: { ...onFloor(2, { x: 3, z: 0 }), facing: 0 } });
  assert.equal(revealMonster(upstairs.monster, player, walls, FAR_END), true);
  assert.equal(floorOf(upstairs.monster), 0);
});

test('finding a way across the whole building does not make the game stutter', () => {
  const [from, to] = [{ x: 8, z: 5 }, onFloor(2, { x: -8, z: 5 })];
  nav.path(from, to);
  const start = performance.now();
  for (let i = 0; i < 10; i++) nav.path(from, to);
  const each = (performance.now() - start) / 10;
  assert.ok(each < 60, `${each.toFixed(0)} ms`);
  console.log(`# a way across three storeys: ${each.toFixed(1)} ms`);
});
