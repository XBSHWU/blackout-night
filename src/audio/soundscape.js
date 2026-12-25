import { fade, passes, travel } from '../logic/hearing.js';
import { floorOf, SHEET, toWorld } from '../logic/floors.js';

// Decides what sounds when, how loud and from where. Places are on the plan (see floors.js) until they
// are handed to the engine, which needs to know where they really are.

// How loud each sound is, and how many metres it carries. Wind and drone are this faint on purpose:
// the footsteps must stay audible above them from 12 metres away, even through two walls.
export const LEVEL = {
  heavyStep: 1.4, stepAbove: 1.5, stepBelow: 1.5, drag: 0.5, crack: 0.34, rasp: 0.5, gasp: 0.75, scream: 0.8, wrench: 0.8,
  step: 0.13, run: 0.26, breath: 0.3, heart: 0.5,
  door: 0.5, pulledDoor: 0.8, locker: 0.34, gate: 0.8, power: 0.95,
  click: 0.3, snap: 0.3, clink: 0.25, install: 0.45, granted: 0.12,
  wind: 0.02, drone: 0.016, pipe: 0.3, drip: 0.22, buzz: 0.035, chase: 0.24,
  chalk: 0.4, bird: 0.2,
};
export const REACH = { heavyStep: 22, drag: 14, crack: 11, rasp: 8, gasp: 24, scream: 30, door: 18, buzz: 9, pipe: 26, drip: 26, chalk: 28 };

/** Loud enough to be heard through a floor. */
const CARRIES = new Set(['heavyStep', 'drag', 'door', 'gate', 'power', 'pipe']);

const EARS = 1.65;
const FEET = 0.1;
const HEAD = 1.95;
const HANDS = 1.1;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;

export function createSoundscape(engine, { walls, bounds, random = Math.random }) {
  let ear = { x: 0, z: 0 };
  let blockers = walls;
  let doorsBefore = [];
  let stateBefore = 'patrol';
  let peering = false;
  let breath = 0;
  let untilAmbience = 8;
  let loops = null;

  const between = (lo, hi) => lo + random() * (hi - lo);

  function heard(name, at, reach = REACH[name] ?? 18) {
    const { distance, up, slabs, gain, cutoff } = travel(ear, at, blockers);
    // Through a floor, a footstep turns into something else.
    const as = slabs && name === 'heavyStep' ? (up > 0 ? 'stepAbove' : 'stepBelow') : name;
    return {
      as,
      gain: slabs && !CARRIES.has(name) ? 0 : gain * fade(distance, reach) * LEVEL[as],
      cutoff,
      echo: 0.12 + 0.4 * Math.min(1, distance / 14),
    };
  }

  /** A sound somewhere in the building. */
  function emit(name, at, { louder = 1, reach, rate = 1 } = {}) {
    const { as, gain, ...rest } = heard(name, at, reach);
    if (gain > 0) engine.play(as, { at: toWorld(at), gain: gain * louder, rate: rate * between(0.95, 1.05), ...rest });
  }

  /** A sound of the player's own body or hands. */
  const own = (name, gain = LEVEL[name], rate = between(0.95, 1.05)) => engine.play(name, { gain, rate, echo: 0.1 });

  function startLoops() {
    loops = {
      wind: engine.loop('wind'),
      drone: engine.loop('drone'),
      chase: engine.loop('chase'),
      rasp: engine.loop('rasp', { at: { x: 0, y: HEAD, z: 0 }, echo: 0.2 }),
      lamps: [],
    };
  }

  function updateDoors(dt, doors) {
    blockers = [...walls, ...doors.filter((d) => d.amount < 0.5).map((d) => d.panel)];
    doorsBefore = doors.map((door, i) => {
      const before = doorsBefore[i] ?? { amount: door.amount, way: 0, still: 1 };
      const way = Math.sign(door.amount - before.amount);
      if (way && (way !== before.way || before.still > 0.4)) {
        // One can hear that something strong pulls the door open.
        const pulled = door.grabbed ? { louder: LEVEL.pulledDoor / LEVEL.door, rate: 0.82 } : {};
        emit('door', { x: door.x, y: HANDS, z: door.z }, pulled);
      }
      return { amount: door.amount, way: way || before.way, still: way ? 0 : before.still + dt };
    });
  }

  function updateMonster(monster, sounds) {
    if (!monster) {
      loops.rasp.set({ gain: 0 });
      loops.chase.set({ gain: 0 });
      return;
    }
    const { x, z, state } = monster;
    for (const name of sounds) emit(name, { x, y: name === 'crack' ? HEAD : FEET, z });
    if (state === 'notice' && stateBefore !== 'notice') emit('gasp', { x, y: HEAD, z });
    stateBefore = state;
    if (monster.peer && !peering) emit('crack', { x, y: HEAD, z });
    peering = Boolean(monster.peer);
    const excited = state === 'notice' || state === 'chase';
    const { gain, cutoff } = heard('rasp', monster);
    // Louder while it stands and listens: then there are no footsteps to give it away.
    const still = peering ? 2.2 : monster.speed < 0.2 ? 1.5 : 1;
    loops.rasp.set({ gain: gain * still, cutoff, rate: excited ? 1.6 : 1, at: toWorld({ x, y: HEAD, z }) });
    loops.chase.set({ gain: state === 'chase' ? LEVEL.chase : 0 }, state === 'chase' ? 0.25 : 0.9);
  }

  /** Out of breath after running; quiet and quick breaths inside a locker. */
  function updateBreath(dt, { exertion, inside, fear }) {
    const effort = clamp((exertion - 0.1) / 0.7, 0, 1);
    const hush = inside ? 0.22 + 0.33 * fear : 0;
    const level = Math.max(effort, hush);
    const before = breath;
    breath += dt / Math.min(mix(2.6, 1.05, effort), inside ? mix(3.4, 1.9, fear) : 9);
    if (level < 0.04) return;
    if (passes(before, breath)) own('inhale', LEVEL.breath * level);
    if (passes(before, breath, 0.47)) own('exhale', LEVEL.breath * level);
  }

  /** Pipes and drops somewhere in the building, never close by: they are not meant to startle. */
  function updateAmbience(dt, calm) {
    untilAmbience -= dt;
    if (untilAmbience > 0) return;
    untilAmbience = between(9, 24);
    if (!calm) return;
    const angle = between(0, Math.PI * 2);
    const distance = between(8, 14);
    const sheet = floorOf(ear) * SHEET;
    const at = {
      x: clamp(ear.x + Math.sin(angle) * distance, bounds.minX, bounds.maxX),
      y: 2.7,
      z: clamp(ear.z + Math.cos(angle) * distance, sheet + bounds.minZ, sheet + bounds.maxZ),
    };
    if (Math.hypot(at.x - ear.x, at.z - ear.z) < 6) return;
    emit(random() < 0.6 ? 'pipe' : 'drip', at);
  }

  function updateLamps(lamps) {
    lamps.forEach((lamp, i) => {
      if (!loops.lamps[i] && lamp.level === 0) return;
      const place = { x: lamp.x, y: 2.9, z: lamp.z };
      const at = toWorld(place);
      loops.lamps[i] ??= engine.loop('buzz', { at });
      const { gain, cutoff } = heard('buzz', place);
      loops.lamps[i].set({ gain: gain * lamp.level, cutoff, at }, 0.02);
    });
  }

  return {
    /** Forgets what happened before, for a new game. */
    reset() {
      doorsBefore = [];
      stateBefore = 'patrol';
      breath = 0;
      untilAmbience = 8;
    },

    /**
     * Once per frame.
     * player: { x, z, yaw, corridor, inside (a locker), outside (in the yard), exertion, fear }
     * monster: { x, z, state, speed } or null; monsterSounds: names, see createMonsterView
     * doors: [{ x, z, amount, grabbed, panel }]; lamps: [{ x, z, level }]
     */
    update(dt, { player, monster, monsterSounds, doors, lamps }) {
      if (!loops) startLoops();
      ear = player;
      engine.listen({ ...toWorld({ x: player.x, y: EARS, z: player.z }), yaw: player.yaw });
      engine.cover(player.inside);
      loops.wind.set({ gain: LEVEL.wind * (player.outside ? 2 : player.corridor ? 0.55 : 1) }, 0.6);
      loops.drone.set({ gain: LEVEL.drone * (player.outside ? 0 : player.corridor ? 1 : 0.7) }, 0.6);
      updateDoors(dt, doors);
      updateMonster(monster, monsterSounds);
      updateBreath(dt, player);
      updateAmbience(dt, player.fear < 0.1);
      updateLamps(lamps);
    },

    footstep: (running) => own(running ? 'run' : 'step'),
    heartbeat: (part, level) => own(part, LEVEL.heart * level, 1),
    /** Something the player does: click, snap, clink, install, locker, granted. */
    use: (name, rate) => own(name, LEVEL[name], rate),
    /** Something that happens somewhere else: power, gate, chalk, bird, snap (a lamp goes out). */
    event: (name, at) => emit(name, { y: HANDS, ...at }, { reach: REACH[name] ?? 60 }),

    /** The monster has caught the player. */
    attack(dragged, { x, z }) {
      if (dragged) emit('wrench', { x, y: HANDS, z });
      emit('scream', { x, y: HEAD, z });
    },
  };
}
