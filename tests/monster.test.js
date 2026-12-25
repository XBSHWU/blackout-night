// These rules are tested on the small school with one storey, see building.test.js for the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wallColliders, propColliders, isFree } from '../src/logic/collision.js';
import { createDoors, panelCollider, sightBlockers, updateDoor } from '../src/logic/doors.js';
import { createNavigation } from '../src/logic/navigation.js';
import { createLockers, climb } from '../src/logic/lockers.js';
import { canSee, clearLine, crossing, glowSpot, soundDistance } from '../src/logic/senses.js';
import { createMonster, MONSTER_RADIUS, SPEED, ARM_REACH } from '../src/logic/monster.js';
import { moveSpeed, PLAYER_RADIUS } from '../src/logic/player.js';
import { boardChanges, REVEAL_SECONDS, revealMonster } from '../src/logic/scares.js';
import { BOARDS } from './fixtures/one-storey/boards.js';
import { createProps } from './fixtures/one-storey/props.js';
import { FAR_END, MONSTER_START, PATROL, SAFE_ROOM, SAFE_SECONDS } from './fixtures/one-storey/patrol.js';
import { FUSE_SPOTS } from './fixtures/one-storey/spots.js';
import { createQuest } from '../src/logic/quest.js';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const school = load('./fixtures/one-storey/school.json');
const models = load('../src/data/models.json');
const props = createProps();
const walls = wallColliders(school);
const furniture = propColliders(props, models);
const tall = propColliders(props.filter((p) => models[p.model][1] > 1.8 && !p.fallen), models);
const solids = [...walls, ...furniture];
const lockers = createLockers(props);
const openPanels = createDoors(school).map((d) => panelCollider(d, 1));
const nav = createNavigation(school.bounds, [...solids, ...openPanels], MONSTER_RADIUS, MONSTER_START);
const roomOf = (p) => school.rooms.find((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ)?.id;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nobody = { x: 100, z: 100, hidden: true, lit: false };

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** The monster in the real school. `seconds` starts after the quiet beginning unless told otherwise. */
function setup({ start = MONSTER_START, seed = 5, seconds = SAFE_SECONDS } = {}) {
  const doors = createDoors(school);
  const monster = createMonster({
    nav, rooms: school.rooms, patrol: PATROL, solids, walls, tall, lockers, start,
    safe: { room: SAFE_ROOM, seconds: SAFE_SECONDS }, random: seeded(seed),
  });
  const s = { monster, doors, seconds };
  /** Runs for a while; `each` may change the player. Stops at a result. */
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

test('speeds: patrol < player walking < chase < player running', () => {
  assert.ok(SPEED.patrol < moveSpeed(false) && SPEED.investigate < moveSpeed(false));
  assert.ok(moveSpeed(false) < SPEED.chase && SPEED.chase < moveSpeed(true));
});

test('it can walk to every patrol point, locker, fuse and to the player', () => {
  const places = [
    ...Object.values(PATROL).flat(), ...lockers.map((l) => l.stand), { x: -11.2, z: 0 }, { x: 11.4, z: 0 }, school.start,
  ];
  for (const p of places) {
    const way = nav.path(MONSTER_START, p);
    assert.ok(way, `no way to ${p.x}, ${p.z}`);
    assert.ok(gap(way[way.length - 1], p) < 0.45, `ends too far from ${p.x}, ${p.z}`);
    assert.equal(roomOf(way[way.length - 1]), roomOf(p), `other side of a wall: ${p.x}, ${p.z}`);
    for (let i = 1; i < way.length; i++) {
      for (let t = 0; t <= 1; t += 0.02) {
        const x = way[i - 1].x + (way[i].x - way[i - 1].x) * t;
        const z = way[i - 1].z + (way[i].z - way[i - 1].z) * t;
        assert.ok(isFree(x, z, MONSTER_RADIUS - 0.08, solids), `walks through something at ${x}, ${z}`);
      }
    }
  }
  for (const s of FUSE_SPOTS) assert.ok(gap(nav.snap(s), s) < 1.2, `cannot get near the fuse in ${s.room}`);
});

test('there is no place to stand where it cannot reach the player', () => {
  const bad = [];
  for (let x = -11.7; x < 11.8; x += 0.15) {
    for (let z = -8.2; z < 8.3; z += 0.15) {
      if (!isFree(x, z, PLAYER_RADIUS, solids)) continue;
      const spot = nav.snap({ x, z });
      if (gap(spot, { x, z }) > ARM_REACH - 0.15) bad.push([x.toFixed(2), z.toFixed(2)]);
    }
  }
  // Pockets that the player cannot get into either are fine.
  const playerNav = createNavigation(school.bounds, solids, PLAYER_RADIUS - 0.02, school.start);
  const real = bad.filter(([x, z]) => gap(playerNav.snap({ x: +x, z: +z }), { x: +x, z: +z }) < 0.1);
  assert.deepEqual(real, []);
});

test('every locker can be entered and left: free space in front, view faces the room', () => {
  assert.ok(lockers.length >= 8);
  for (const room of school.rooms) assert.ok(lockers.some((l) => roomOf(l) === room.id), `no locker in ${room.id}`);
  for (const l of lockers) {
    assert.ok(isFree(l.stand.x, l.stand.z, PLAYER_RADIUS, [...solids, ...openPanels]), `blocked: ${l.x}, ${l.z}`);
    assert.equal(roomOf(l.stand), roomOf(l));
    const ahead = { x: l.inside.x + Math.sin(l.facing), z: l.inside.z + Math.cos(l.facing) };
    assert.ok(gap(ahead, l.stand) < 0.3);
  }
  assert.deepEqual([climb(0), climb(1)], [{ way: 0, hatch: 0 }, { way: 1, hatch: 0 }]);
  assert.equal(climb(0.5).hatch, 1);
});

test('sight: walls, distance, darkness, direction', () => {
  const wall = [{ minX: -1, maxX: 1, minZ: 1.9, maxZ: 2.1 }];
  const eye = { x: 0, z: 0 };
  assert.ok(canSee(eye, 0, { x: 0, z: 4, lit: false }, []));
  assert.ok(!canSee(eye, 0, { x: 0, z: 4, lit: false }, wall));
  assert.ok(!canSee(eye, 0, { x: 0, z: 8, lit: false }, []), 'dark and far');
  assert.ok(canSee(eye, 0, { x: 0, z: 8, lit: true }, []), 'the flashlight gives you away');
  assert.ok(!canSee(eye, Math.PI, { x: 0, z: 4, lit: true }, []), 'behind its back');
  assert.ok(canSee(eye, Math.PI, { x: 0, z: 1, lit: false }, []), 'close enough to touch');
  assert.equal(crossing(eye, { x: 0, z: 3.8 }, wall[0]), 0.5);
  assert.equal(soundDistance(eye, { x: 0, z: 4 }, wall), 5.5);
  assert.ok(Math.abs(glowSpot(eye, 0, 0, wall).z - 1.75) < 1e-6);
});

test('patrol visits all rooms, opens doors, and never gets stuck', () => {
  for (const seed of [3, 99, 1234]) {
    const s = setup({ seed });
    const rooms = new Set();
    let still = 0;
    let last = { ...s.monster };
    let longest = 0;
    s.run(420, nobody, () => {
      rooms.add(roomOf(s.monster));
      still = gap(s.monster, last) > 0.3 ? 0 : still + 1 / 60;
      if (still === 0) last = { x: s.monster.x, z: s.monster.z };
      longest = Math.max(longest, still);
      assert.ok(isFree(s.monster.x, s.monster.z, MONSTER_RADIUS - 0.03, solids), 'inside something');
    });
    assert.equal(rooms.size, school.rooms.length, `seed ${seed} saw only ${[...rooms]}`);
    assert.ok(longest < 8, `stood still for ${longest.toFixed(1)} s`);
  }
});

test('it stays out of the first classroom for a minute, whatever happens', () => {
  for (const seed of [1, 2, 3]) {
    const s = setup({ seconds: 0, seed });
    const player = { x: -6, z: -7.2, hidden: false, lit: true };
    s.run(SAFE_SECONDS - 0.1, player, (_, t) => {
      if (Math.floor(t * 60) % 60 === 0) s.monster.hear({ x: player.x, z: player.z, loudness: 30 });
      assert.notEqual(roomOf(s.monster), SAFE_ROOM);
    });
  }
});

test('a running player is heard, a walking one is not', () => {
  const near = { x: 3.6, z: 0 };
  const s = setup();
  s.monster.hear({ ...near, loudness: 2.2 });
  assert.equal(s.monster.state, 'patrol');
  s.monster.hear({ ...near, loudness: 9 });
  assert.equal(s.monster.state, 'investigate');
  s.run(8, nobody);
  assert.ok(gap(s.monster, near) < 2.5, 'goes to where the sound was');
  s.run(15, nobody);
  assert.equal(s.monster.state, 'patrol', 'gives up');
});

test('the main switch is heard everywhere', () => {
  const s = setup({ start: { x: 10.2, z: 6.6, facing: 0 } });
  s.monster.hear({ x: -11.2, z: 0, loudness: Infinity });
  s.run(16, nobody);
  assert.ok(gap(s.monster, { x: -11.2, z: 0 }) < 2.5, `only got to ${s.monster.x}, ${s.monster.z}`);
});

test('it investigates the spot of light on a wall', () => {
  const s = setup();
  s.run(1, { ...nobody, glow: { x: 5, z: -1.2 } });
  assert.equal(s.monster.state, 'investigate');
  assert.equal(s.monster.cause, 'light');
});

test('seeing the player leads to a chase with a head start, and standing still to being caught', () => {
  const s = setup();
  const player = { x: 3.5, z: 0, hidden: false, lit: true };
  const times = {};
  const result = s.run(12, player, (_, t) => (times[s.monster.state] ??= t));
  assert.equal(result, 'caught');
  assert.ok(times.chase - times.notice > 0.6, 'freezes before it runs');
});

test('a walking player is caught, a running one gets away', () => {
  const flee = (speed, time) => {
    const s = setup({ start: { x: 9.6, z: 0, facing: -Math.PI / 2 } });
    const player = { x: 5.5, z: 0, hidden: false, lit: true };
    const result = s.run(time, player, () => {
      if (s.monster.state === 'chase' || s.monster.state === 'notice') player.x = Math.max(-11.5, player.x - speed / 60);
    });
    return { result, lead: gap(s.monster, player) };
  };
  assert.ok(flee(moveSpeed(true), 5).lead > 6);
  assert.equal(flee(moveSpeed(false), 25).result, 'caught');
});

test('hiding works unless it watched', () => {
  const locker = lockers.find((l) => roomOf(l) === 'corridor' && l.x > 0);
  const hide = (watched) => {
    const s = setup({ start: { x: 2, z: 0, facing: watched ? Math.PI / 2 : -Math.PI / 2 } });
    const player = { ...locker.stand, hidden: false, lit: true, entering: null };
    if (watched) {
      s.run(3, player, () => (s.monster.state === 'chase' && !player.entering ? (player.entering = locker) : null));
      assert.ok(player.entering, 'was being chased');
    } else s.monster.hear({ x: player.x, z: player.z, loudness: 9 });
    Object.assign(player, locker.inside, { hidden: true, entering: null, lit: false });
    let closest = Infinity;
    const result = s.run(20, player, () => (closest = Math.min(closest, gap(s.monster, locker.stand))));
    return { result, closest, state: s.monster.state };
  };
  assert.equal(hide(true).result, 'locker');
  const safe = hide(false);
  assert.equal(safe.result, null);
  assert.ok(safe.closest < 2, 'it comes and has a look');
  assert.equal(safe.state, 'patrol', 'and leaves again');
});

test('it only pulls the player out of a locker it stands in front of', () => {
  // During the first minute it may not enter the classroom, so it cannot get to the locker there.
  const locker = lockers.find((l) => roomOf(l) === SAFE_ROOM);
  const s = setup({ start: { x: -5.1, z: -0.9, facing: Math.PI }, seconds: 0 });
  const door = s.doors.find((d) => d.axis === 'x' && d.at < 0 && d.center < -5);
  Object.assign(door, { amount: 1, opening: true });
  const player = { ...locker.stand, hidden: false, lit: true, entering: null };
  let watched = false;
  const result = s.run(30, player, () => {
    if (s.monster.state !== 'chase' || player.hidden) return;
    if (player.entering) {
      Object.assign(player, locker.inside, { hidden: true, entering: null });
      watched = true;
    } else player.entering = locker;
  });
  assert.ok(watched, 'it watched the player hide');
  assert.equal(result, null, `pulled out from ${gap(s.monster, locker.stand).toFixed(1)} m away`);
});

test('nobody can look past the edge of a closed door', () => {
  const doors = createDoors(school).map((d) => Object.assign(d, { amount: 0, opening: false }));
  for (const door of doors) {
    const spot = (along, across) => (door.axis === 'x'
      ? { x: door.center + along, z: door.at + across } : { x: door.at + across, z: door.center + along });
    for (let a = -3; a <= 3; a += 0.1) {
      for (let b = -3; b <= 3; b += 0.1) {
        for (const depth of [0.4, 1, 2]) {
          const [from, to] = [spot(a, -depth), spot(b, depth)];
          if (!roomOf(from) || !roomOf(to)) continue; // outside the building
          const open = clearLine(from, to, [...walls, ...sightBlockers(doors)]);
          assert.ok(!open, `gap at the door ${door.center}, ${door.at}`);
        }
      }
    }
  }
});

test('losing sight ends the chase after a while', () => {
  const s = setup();
  const player = { x: 5.5, z: 0, hidden: false, lit: true };
  s.run(4, player, () => {
    if (s.monster.state === 'chase') player.hidden = true;
  });
  assert.ok(['chase', 'investigate'].includes(s.monster.state));
  s.run(25, player);
  assert.equal(s.monster.state, 'patrol');
});

test('a closed door holds it up for about a second and cannot be held shut', () => {
  const s = setup({ start: { x: 5.2, z: 0, facing: Math.PI } });
  const door = s.doors.find((d) => d.axis === 'x' && d.at < 0 && d.center > 5);
  assert.equal(door.opening, false);
  s.monster.hear({ x: 5.2, z: -2.4, loudness: 9 });
  let arrived = null;
  let through = null;
  s.run(12, { x: 5.2, z: -7, hidden: true }, (_, t) => {
    if (arrived === null && s.monster.z < -0.75) arrived = t;
    if (through === null && s.monster.z < -1.5) through = t;
  });
  assert.ok(through !== null, 'gets through');
  assert.ok(through - arrived > 0.7 && through - arrived < 2.2, `took ${through - arrived}`);
  // Somebody standing in the way does not stop a door the monster pulls.
  const blocked = createDoors(school)[0];
  Object.assign(blocked, { opening: true, grabbed: true });
  assert.ok(updateDoor(blocked, 0.1, [{ x: blocked.center, z: blocked.at + blocked.side * 0.4, radius: PLAYER_RADIUS }]));
});

test('while searching it looks into a locker for a moment, without finding the player inside', () => {
  const locker = lockers.find((l) => roomOf(l) === 'classB') ?? lockers.find((l) => roomOf(l) !== 'corridor' && roomOf(l) !== SAFE_ROOM);
  const room = school.rooms.find((r) => r.id === roomOf(locker));
  const middle = { x: (room.minX + room.maxX) / 2, z: (room.minZ + room.maxZ) / 2 };
  const s = setup({ start: { ...nav.snap(middle), facing: 0 } });
  s.monster.hear({ x: middle.x, z: middle.z, loudness: 20 });
  let looked = 0;
  let nearest = Infinity;
  const inside = { ...locker.inside, hidden: true, lit: false };
  const result = s.run(25, inside, () => {
    if (!s.monster.peer) return;
    looked += 1 / 60;
    nearest = Math.min(nearest, gap(s.monster, s.monster.peer.inside));
  });
  assert.equal(result, null);
  assert.ok(looked > 2.5 && looked < 4, `looked for ${looked.toFixed(1)} s`);
  assert.ok(nearest < 1.2);
  assert.equal(s.monster.peer, null);
});

test('from far away it cannot tell which locker the player climbs into', () => {
  const pulledOut = (away) => {
    const locker = lockers.find((l) => roomOf(l) === 'corridor' && l.x < -8);
    const s = setup({ start: { x: locker.stand.x + away, z: 0, facing: -Math.PI / 2 } });
    const player = { ...locker.stand, hidden: false, lit: true, entering: null };
    return s.run(30, player, () => {
      if (s.monster.state !== 'chase' || player.hidden) return;
      if (player.entering) Object.assign(player, locker.inside, { hidden: true, entering: null });
      else if (gap(s.monster, player) < away - 0.2) player.entering = locker;
    });
  };
  assert.equal(pulledOut(4), 'locker');
  assert.equal(pulledOut(8), null);
});

test('the power reveals it at the far end, and it takes its time before it comes', () => {
  const s = setup({ start: { x: 0, z: 5, facing: 0 } });
  const player = { x: -11.2, z: 0, hidden: false, lit: false };
  s.monster.hear({ x: -11.4, z: 0, loudness: Infinity });
  assert.equal(revealMonster(s.monster, player, walls, FAR_END), true);
  s.run(REVEAL_SECONDS - 0.1, { ...player, hidden: true });
  assert.ok(gap(s.monster, FAR_END) < 0.05, 'it stands still at first');
  s.run(10, { ...player, hidden: true });
  assert.ok(s.monster.x < -8, `it only got to ${s.monster.x.toFixed(1)}`);
});

test('it is never moved while the player can see it or while it is hunting', () => {
  const player = { x: -11.2, z: 0, hidden: false, lit: false };
  const visible = setup({ start: { x: 2, z: 0, facing: 0 } });
  assert.equal(revealMonster(visible.monster, player, walls, FAR_END), false);
  assert.equal(visible.monster.x, 2);
  const hunting = setup({ start: { x: 0, z: 5, facing: 0 } });
  hunting.monster.state = 'chase';
  assert.equal(revealMonster(hunting.monster, player, walls, FAR_END), false);
});

test('blackboards change once it is time, but never before the eyes of the player', () => {
  const [a] = BOARDS;
  const quest = createQuest();
  const elsewhere = { x: 8, z: 5 };
  assert.equal(boardChanges(a, quest, elsewhere, 'storage', walls), false);
  const found = { ...quest, carried: 1 };
  assert.equal(boardChanges(a, found, elsewhere, 'storage', walls), true);
  assert.equal(boardChanges(a, found, { x: -6, z: -4.4 }, 'classA', walls), false);
  assert.equal(boardChanges(a, found, { x: -9, z: -4.4 }, 'corridor', walls), false);
  for (const board of BOARDS) assert.equal(roomOf(board), board.room);
});
