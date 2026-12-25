// Plays the whole game many times without a screen, with a player that knows only what a person
// would know, and reports how hard and how fair the monster is. Not a test: nothing here can fail.
//
//   node tests/simulate.js                                  200 runs of every profile
//   node tests/simulate.js --runs 600 --profiles average
//   node tests/simulate.js --set SPEED.chase=3.0,RANGE_LIT=9   try other numbers (src stays untouched)
//   node tests/simulate.js --player places=9,cue=1             try another kind of player
//   node tests/simulate.js --one average:17                    tell the story of one run
//   further: --seed 1 (first seed), --fps 60, --no-monster, --brief or --line (short reports), --json file
//
// The rules come from a copy of src/logic and src/data made when it starts, in the folder for
// temporary files. How the player behaves is guesswork; see PROFILES.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const LIMIT = 900; // seconds of game time until a run counts as never finished
const HEARTBEAT = 8; // metres at which the game lets the player feel the monster
const BEAM_REACH = 9;
const BEAM_HALF = 0.6;
const DIM_REACH = 3.5; // how far a silhouette can be made out by moonlight
const VIEW_HALF = 0.85;
const EXIT_X = 13.2;

/**
 * places    how many spots it checks in a room      miss      chance to overlook a fuse there
 * lost      chance to walk into a room it already knows while looking for the next one
 * dither    chance to stop for a moment and look around between two spots
 * look      seconds at each of them                 settle    seconds of getting its bearings in a new room
 * react     seconds until it acts on something      skill     0 flees blindly … 1 picks the best way out
 * clumsy    bumps into something, per second of running
 * peek      looks left and right when it steps into the corridor
 * hide / hideChased / hideFirst   climbs into a locker: on a heartbeat / during a chase / before the final run
 * dark      switches the light off when it hides from something
 * wait      seconds without heartbeat before it comes out of a locker; patience: when it comes out anyway
 * unseen    what it does about a heartbeat without seeing anything (shares: carry on, wait in the dark, hide, leave)
 * spotted   what it does when it sees a monster that has not noticed it (carry on, sneak away, hide, run)
 */
const PROFILES = {
  careless: {
    places: 6, look: [0.8, 1.6], settle: [0.8, 1.6], miss: 0.18, lost: 0.25, dither: 0.1, react: 0.4, skill: 0.4, clumsy: 0.15,
    runs: true, peek: 0.1, hide: 0, hideChased: 0, hideFirst: 0, dark: 0, closeCalm: 0, closeChased: 0.08,
    wait: [1, 2], patience: 20, breath: [0.5, 1.5], locker: 0,
    unseen: { carry: 1, dark: 0, hide: 0, leave: 0 }, spotted: { carry: 0.2, sneak: 0, hide: 0, run: 0.8 },
  },
  average: {
    places: 7, look: [1, 2], settle: [1.5, 3], miss: 0.15, lost: 0.3, dither: 0.25, react: 0.4, skill: 0.6, clumsy: 0.12,
    runs: false, peek: 0.5, hide: 7, hideChased: 0.55, hideFirst: 0.1, dark: 0.45, closeCalm: 0.08, closeChased: 0.25,
    wait: [1.5, 4], patience: 45, breath: [1.5, 4],
    unseen: { carry: 0.45, dark: 0.2, hide: 0.2, leave: 0.15 }, spotted: { carry: 0.1, sneak: 0.4, hide: 0.25, run: 0.25 },
  },
  careful: {
    places: 7, look: [1, 2], settle: [2, 3.5], miss: 0.1, lost: 0.25, dither: 0.35, react: 0.35, skill: 0.85, clumsy: 0.08,
    runs: false, peek: 0.9, hide: 9, hideChased: 0.75, hideFirst: 0.5, dark: 0.85, closeCalm: 0.3, closeChased: 0.4,
    wait: [3, 6], patience: 90, breath: [3, 5],
    unseen: { carry: 0.12, dark: 0.28, hide: 0.45, leave: 0.15 }, spotted: { carry: 0, sneak: 0.45, hide: 0.5, run: 0.05 },
  },
};
/**
 * Signals the game gives. `cue`: the heartbeat jumps the moment the monster notices the player and stays
 * strong as long as it is chasing, at any distance (see danger() in src/main.js); 0: distance only.
 * `ears`: footsteps tell where it is, up to so many metres away (measured in step 4).
 */
const EXTRAS = { cue: 1, ears: 12, heartbeat: HEARTBEAT, runNoise: 9, walkNoise: 2.2, doorNoise: 4.5 };

// Numbers in the middle of an expression, which `--set` cannot find by the name of a constant.
const INLINE = {
  DRIFT_AFTER: ['monster.js', /(quiet > )([\d.]+)( && away)/],
  DRIFT_AWAY: ['monster.js', /(&& away < )([\d.]+)(\))/],
  DRIFT_WEIGHT: ['monster.js', /(away < [\d.]+\) weight \*= )([\d.]+)(;)/],
  CALM_POWER: ['monster.js', /(\(away \/ 10\) \*\* )([\d.]+)(\))/],
  VISITED_WEIGHT: ['monster.js', /(visited\.includes\(id\) \? )([\d.]+)( : 1)/],
  EAGER: ['monster.js', /(m\.state === 'investigate' \? )([\d.]+)( : 1;)/],
  FORGET: ['monster.js', /(m\.alert - dt \* )([\d.]+)(\))/],
  NOTICE_BASE: ['senses.js', /(return )([\d.]+)( \+ [\d.]+ \* Math\.min)/],
  NOTICE_RANGE: ['senses.js', /(return [\d.]+ \+ )([\d.]+)( \* Math\.min)/],
  SAFE_SECONDS: ['../data/patrol.js', /(SAFE_SECONDS = )([\d.]+)(;)/],
};

// ---------------------------------------------------------------- one game

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TRIED = ['desk', 'teacherdesk', 'labtable', 'shelf', 'box'];

function createRandom(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function loadGame(dir) {
  const from = (name) => import(pathToFileURL(path.join(dir, name)).href);
  const json = (name) => JSON.parse(readFileSync(path.join(dir, 'data', name), 'utf8'));
  const [collision, doors, navigation, lockersModule, senses, monster, player, battery, quest, scares, patrol, spots, propsModule] = await Promise.all([
    'logic/collision.js', 'logic/doors.js', 'logic/navigation.js', 'logic/lockers.js', 'logic/senses.js', 'logic/monster.js',
    'logic/player.js', 'logic/battery.js', 'logic/quest.js', 'logic/scares.js', 'data/patrol.js', 'data/spots.js', 'data/props.js',
  ].map(from));
  const [school, models] = [json('school.json'), json('models.json')];
  const props = propsModule.createProps();
  const walls = collision.wallColliders(school);
  const tall = collision.propColliders(props.filter((p) => models[p.model][1] > 1.8 && !p.fallen), models);
  const solids = [...walls, ...collision.propColliders(props, models)];
  const gate = collision.gateCollider(school);
  const openPanels = doors.createDoors(school).map((d) => doors.panelCollider(d, 1));
  const roomOf = (p) => school.rooms.find((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ)?.id;
  const middleOf = (id) => {
    const r = school.rooms.find((room) => room.id === id);
    return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
  };
  // Which rooms have a door in common.
  const links = Object.fromEntries(school.rooms.map((r) => [r.id, new Set()]));
  for (const d of doors.createDoors(school)) {
    const at = (s) => roomOf(d.axis === 'x' ? { x: d.center, z: d.at + s } : { x: d.at + s, z: d.center });
    links[at(0.4)].add(at(-0.4));
    links[at(-0.4)].add(at(0.4));
  }
  // Roughly how far it is to walk: straight within a room, otherwise from door to door.
  const gates = doors.createDoors(school).map((d) => {
    const at = (s) => (d.axis === 'x' ? { x: d.center, z: d.at + s } : { x: d.at + s, z: d.center });
    return { ...at(0), rooms: [roomOf(at(0.4)), roomOf(at(-0.4))] };
  });
  const table = gates.map((a) => gates.map((b) => (a.rooms.some((r) => b.rooms.includes(r)) ? distance(a, b) : Infinity)));
  gates.forEach((_, k) => gates.forEach((_, i) => gates.forEach((_, j) => (table[i][j] = Math.min(table[i][j], table[i][k] + table[k][j])))));
  const near = (p, r) => p.x > r.minX - 0.6 && p.x < r.maxX + 0.6 && p.z > r.minZ - 0.6 && p.z < r.maxZ + 0.6;
  const roomNear = (p) => roomOf(p) ?? school.rooms.find((r) => near(p, r))?.id;
  function walkDistance(a, b) {
    const [from, to] = [roomNear(a), roomNear(b)];
    if (from === to) return distance(a, b);
    let best = Infinity;
    gates.forEach((one, i) => one.rooms.includes(from) && gates.forEach((two, j) => {
      if (two.rooms.includes(to)) best = Math.min(best, distance(a, one) + table[i][j] + distance(two, b));
    }));
    return best;
  }
  // Places a step behind every door, on both sides: where somebody runs who wants to get out of a room.
  const beyond = doors.createDoors(school).flatMap((d) => [1.3, -1.3].map((s) => {
    const q = d.axis === 'x' ? { x: d.center, z: d.at + s } : { x: d.at + s, z: d.center };
    return { ...q, room: roomOf(q) };
  }));
  return {
    walkDistance, roomNear, beyond,
    ...collision, ...doors, ...lockersModule, ...senses, ...monster, ...player, ...battery, ...quest, ...scares, ...patrol, ...spots,
    school, props, walls, tall, solids, gate, roomOf, middleOf, links,
    lockers: lockersModule.createLockers(props),
    monsterNav: navigation.createNavigation(school.bounds, [...solids, ...openPanels], monster.MONSTER_RADIUS, patrol.MONSTER_START),
    playerNav: navigation.createNavigation(school.bounds, [...solids, gate, ...openPanels], player.PLAYER_RADIUS, school.start),
  };
}

function playGame(g, { profile, seed, fps = 60, monsterOn = true, extras = EXTRAS, trace = null }) {
  const { directionTo, wrap, clearLine, roomOf, roomNear, walkDistance, playerNav: nav } = g;
  const dt = 1 / fps;
  const layout = createRandom(seed * 4 + 1);
  const mind = createRandom(seed * 4 + 2);
  const between = ([a, b]) => a + (b - a) * mind();
  const chance = (p) => mind() < p;
  const choose = (shares) => {
    let pick = mind();
    for (const [name, share] of Object.entries(shares)) if ((pick -= share) < 0) return name;
    return Object.keys(shares)[0];
  };

  const doors = g.createDoors(g.school);
  const lockers = g.lockers.map((l) => ({ ...l }));
  const monster = g.createMonster({
    nav: g.monsterNav, rooms: g.school.rooms, patrol: g.PATROL, solids: g.solids, walls: g.walls, tall: g.tall, lockers,
    start: g.MONSTER_START, safe: { room: g.SAFE_ROOM, seconds: g.SAFE_SECONDS }, random: createRandom(seed * 4 + 3),
  });
  const fuses = g.pickSpots(g.FUSE_SPOTS, g.FUSES, layout).map((s) => ({ ...s, kind: 'fuse', taken: false }));
  const batteries = g.pickSpots(g.BATTERY_SPOTS, 4, layout).map((s) => ({ ...s, kind: 'battery', taken: false }));

  // The spots it will check: all where something can lie, plus other furniture that looks promising.
  const places = [];
  for (const room of g.school.rooms.filter((r) => r.id !== 'corridor')) {
    const own = [...g.FUSE_SPOTS, ...g.BATTERY_SPOTS].filter((s) => s.room === room.id).map(({ x, z }) => ({ x, z }));
    const others = g.props.filter((p) => TRIED.includes(p.model) && p.solid && roomOf(p) === room.id);
    while (own.length < profile.places && others.length) {
      const [p] = others.splice(Math.floor(layout() * others.length), 1);
      if (own.every((o) => distance(o, p) > 0.9)) own.push({ x: p.x, z: p.z });
    }
    for (const p of own) places.push({ ...p, room: room.id, stand: nav.snap(p), done: false });
  }

  const p = {
    x: g.school.start.x, z: g.school.start.z, look: Math.PI + (g.school.start.yawDegrees * Math.PI) / 180,
    hidden: false, entering: null, lit: false, glow: null, radius: g.PLAYER_RADIUS,
  };
  let stamina = g.createStamina();
  let battery = { ...g.createBattery(), on: false };
  let quest = g.createQuest();
  let t = 0;
  let gateSince = null;
  let round = 1;
  const known = new Set([roomOf(p), 'corridor']); // rooms it has been in
  const settled = new Set([roomOf(p)]);
  const knownLockers = new Set();

  // ---- what it notices
  const sense = { see: false, seeFor: 0, awareFor: 0, unseenFor: 99, beat: false, beatFor: 0, quietFor: 99, coveredFor: 0, seen: null, cueAt: -99 };
  const trail = []; // where it came from
  const before = []; // where the monster was during the last second, to feel the pulse quicken

  // ---- what it is doing
  let mode = 'task'; // task, flee, locker (on the way to one), climb, hidden, leave, wait
  let job = null;
  let way = null; // { points, run, to }
  let hold = 0; // seconds of standing still for some reason
  let after = null; // what happens when they are over
  let sweep = null; // looks around: { until, from, width }
  let flee = null;
  let locker = null;
  let climbing = 0;
  let climbFrom = null;
  let hiddenFor = 0;
  let waitUntil = 0;
  let ignoreUntil = 0; // has decided what to do about a heartbeat until then
  let panicAt = -99;
  let strongAt = -99;
  let ambush = null; // lets the monster come to the fuse box and leave again before the final run
  let stumble = 0;
  let closing = null; // a door it means to shut behind itself
  let doorAim = 0;
  let stuck = 0;
  let runStep = 0;
  let walkStep = 0;
  let hintAt = 0;

  // ---- what gets measured
  const log = {
    seed, outcome: 'timeout', time: LIMIT, fuses: 0, phase: 'start', firstBeat: null, firstSeen: null, firstNotice: null,
    notices: [], episodes: 0, still: [], unreached: [], longestHide: 0, hides: 0, beatTime: 0, longestQuiet: 0, playerStuck: 0,
    states: { patrol: 0, investigate: 0, notice: 0, chase: 0 }, inside: 0, waited: 0, flat: 0,
  };
  const phase = () => (quest.power ? 'final' : quest.hasFlashlight ? 'search' : 'start');
  const at = (o) => `(${o.x.toFixed(1)}, ${o.z.toFixed(1)})`;
  const say = (text) => trace?.(`${t.toFixed(1).padStart(6)}  ${text.padEnd(58)} player ${at(p)} monster ${at(monster)} ${monster.state} d=${distance(p, monster).toFixed(1)}`);
  const noise = (loudness, where = p) => monsterOn && monster.hear({ x: where.x, z: where.z, loudness });
  const panels = () => doors.map((d) => g.panelCollider(d));
  const screens = () => [...g.walls, ...g.tall, ...panels()];
  const lightOn = (on) => (battery = { ...battery, on: on && quest.hasFlashlight && battery.charge > 0 });

  // ---- finding ways
  const lengthOf = (points) => {
    let sum = 0;
    let last = p;
    for (const q of points) {
      sum += distance(last, q);
      last = q;
    }
    return sum;
  };
  /** Every half metre of a way, with the distance walked until there. */
  function samples(points, limit = 14) {
    const out = [];
    let walked = 0;
    let last = p;
    for (const q of points) {
      const length = distance(last, q);
      for (let s = 0.5; s < length + 0.5; s += 0.5) {
        const k = Math.min(1, s / Math.max(length, 1e-6));
        out.push({ x: last.x + (q.x - last.x) * k, z: last.z + (q.z - last.z) * k, walked: walked + length * k });
      }
      walked += length;
      last = q;
      if (walked > limit) break;
    }
    return out;
  }
  /** Where it thinks the monster is, or null. */
  function belief(maxAge = 10) {
    const age = sense.seen ? t - sense.seen.t : Infinity;
    if (sense.see || (monsterOn && distance(p, monster) < extras.ears)) return { x: monster.x, z: monster.z };
    if (age < 1.5) {
      // It has been coming closer since.
      const d = distance(sense.seen, p);
      const k = sense.seen.aware ? Math.min(0.8, (age * 3.2) / Math.max(d, 1)) : 0;
      return { x: sense.seen.x + (p.x - sense.seen.x) * k, z: sense.seen.z + (p.z - sense.seen.z) * k };
    }
    if (sense.beat) {
      const d = distance(p, monster); // the pulse tells how far, and it is probably coming from behind
      for (let i = trail.length - 1; i >= 0; i--) if (distance(trail[i], p) > d * 0.9) return trail[i];
    }
    return age < maxAge ? sense.seen : null;
  }
  /** How close (in metres) the monster could get to it on this way; negative: it would be cut off. */
  const margin = (points, danger, speed) =>
    Math.min(99, ...samples(points, 25).map((q) => walkDistance(danger, q) - (q.walked / speed) * (speed > 2.5 ? 3.2 : 1.9)));

  function go(to, run, avoidDanger = false) {
    let points = nav.path(p, to);
    const danger = avoidDanger && profile.skill > 0.5 ? belief(20) : null;
    if (points && danger) {
      const speed = g.moveSpeed(run);
      const rate = (q) => Math.min(...samples(q, 30).map((s) => distance(s, danger)));
      if (margin(points, danger, speed) < 1 || rate(points) < 3) {
        // Take the way round through other rooms if that keeps further away.
        let best = rate(points);
        for (const id of ['classA', 'classB', 'science', 'classC', 'office', 'storage']) {
          if (!known.has(id) && !g.links[roomOf(p) ?? 'corridor'].has(id)) continue;
          const first = nav.path(p, g.middleOf(id));
          const second = first && nav.path(first[first.length - 1], to);
          if (!second) continue;
          const all = [...first, ...second];
          const score = rate(all) - lengthOf(all) * 0.08;
          if (score > best + 0.5) [best, points] = [score, all];
        }
      }
    }
    way = points && { points: points.slice(1), run, to };
    return Boolean(way);
  }

  // ---- the task: searching, the fuse box, the gate
  function nextJob() {
    if (!quest.hasFlashlight) {
      return { to: { x: -5.75, z: -6.6 }, face: g.FLASHLIGHT_SPOT, hold: 2.4, done() {
        quest = { ...quest, hasFlashlight: true };
        battery = { ...battery, on: true };
        say('takes the flashlight');
      } };
    }
    if (quest.gateOpen) return null;
    if (quest.power) {
      return { to: { x: 11.3, z: 0 }, face: { x: 12, z: 0 }, hold: 0.35, final: true, done() {
        quest = g.useGate(quest).quest;
        gateSince = t;
        say('opens the gate');
      } };
    }
    if (quest.carried + quest.installed === g.FUSES) {
      const box = { to: { x: -11.2, z: 0 }, face: { x: -11.8, z: 0 } };
      if (quest.carried > 0) {
        return { ...box, hold: 1, done() {
          quest = g.useFuseBox(quest).quest;
          noise(3);
          say('installs the fuses');
        } };
      }
      return { ...box, hold: 1.8, done() {
        quest = g.useFuseBox(quest).quest;
        noise(Infinity);
        if (monsterOn) g.revealMonster(monster, p, screens(), g.FAR_END);
        say('pulls the main switch');
        log.powerAt = t;
        ignoreUntil = t + 3;
        if (chance(profile.hideFirst) && startHiding(12, 'hides before the final run')) ambush = { met: false };
      } };
    }
    // Something seen earlier that is needed now.
    if (battery.charge < 0.2) {
      const near = batteries.find((b) => !b.taken && b.seen && distance(b, p) < 10);
      if (near) return { to: nav.snap(near), face: near, hold: 0.6, done: () => pickUp(near) };
    }
    const here = roomOf(p);
    let open = places.filter((q) => q.room === here && !q.done);
    if (!open.length) {
      let left = [...new Set(places.filter((q) => !q.done).map((q) => q.room))];
      if (!left.length) {
        round += 1;
        say(`starts search round ${round}`);
        places.forEach((q) => (q.done = false));
        left = [...new Set(places.map((q) => q.room))].filter((id) => id !== here);
      }
      const danger = belief(20);
      const weights = left.map((id) => {
        let weight = 1 / (3 + distance(p, g.middleOf(id)));
        if (danger && roomOf(danger) === id) weight *= 1 - 0.9 * profile.skill;
        return weight;
      });
      let pick = mind() * weights.reduce((a, b) => a + b, 0);
      const id = left.find((_, i) => (pick -= weights[i]) <= 0) ?? left[0];
      open = places.filter((q) => q.room === id && !q.done);
      say(`heads for ${id}`);
      // Finding the right door in the dark takes a first-time player a moment, or a detour.
      const wrong = [...known].filter((r) => r !== here && r !== id && r !== 'corridor' && g.links[here ?? 'corridor'].has(r));
      const lookAbout = () => (sweep = { until: t + 1, from: p.look, width: 1.3 });
      if (wrong.length && chance(profile.lost)) {
        const to = nav.snap(g.middleOf(wrong[Math.floor(mind() * wrong.length)]));
        return { to, face: g.middleOf(id), hold: 1 + mind(), done: lookAbout };
      }
    }
    if (chance(profile.dither)) {
      const seconds = 1 + 1.5 * mind();
      sweep = { until: t + seconds, from: p.look, width: 1.2 };
      return { to: { x: p.x, z: p.z }, face: null, hold: seconds, done() {} };
    }
    const next = open.map((q) => ({ q, cost: distance(q.stand, p) * (0.6 + 0.8 * mind()) })).sort((a, b) => a.cost - b.cost)[0].q;
    return { to: next.stand, face: next, hold: between(profile.look), done() {
      next.done = true;
      const dim = battery.on ? 1 : 2;
      for (const item of [...fuses, ...batteries]) {
        if (item.taken || roomOf(item) !== roomOf(p) || distance(item, p) > 2) continue;
        const direct = distance(item, next) < 0.1;
        if (chance((direct ? profile.miss : 0.55) * dim * (round > 1 ? 0.5 : 1))) continue;
        pickUp(item);
      }
    } };
  }

  function pickUp(item) {
    if (item.kind === 'fuse') {
      item.taken = true;
      quest = g.takeFuse(quest, quest.searched.length).quest;
      log.fuses += 1;
      hold = 0.6;
      say(`finds fuse ${log.fuses} in ${item.room}`);
      return;
    }
    item.seen = true;
    const result = g.takeBattery(battery);
    if (!result.taken) return;
    item.taken = true;
    battery = { ...result.battery, on: true };
    say('takes a battery');
  }

  // ---- getting away
  function planFlight() {
    const danger = belief();
    const here = roomNear(p);
    const screen = screens();
    const speed = g.moveSpeed(flee.run);
    const options = [];
    const reachable = (id) => known.has(id) || g.links[here].has(id);
    const haunted = danger && roomNear(danger);
    for (const q of g.beyond) {
      if (!reachable(q.room) || distance(q, p) < 1.5 || walkDistance(p, q) > 16) continue;
      const found = nav.path(p, q);
      if (!found) continue;
      const list = found.slice(1);
      const length = lengthOf(list);
      let score = (mind() - 0.5) * 16 * (1 - profile.skill) - 0.1 * length - (q.room === here ? 4 : 0);
      if (q.room === haunted && haunted !== here) score -= haunted === 'corridor' ? 2 : 7;
      if (danger) {
        const room = margin(list, danger, speed);
        if (room < 1.2) score -= 8 * (1.2 - Math.max(-2, room));
        const cover = samples(list).find((s) => !clearLine(danger, s, screen));
        score += cover ? 4 - 0.5 * cover.walked : -1;
        score += 0.4 * Math.min(12, walkDistance(danger, q) - (length / speed) * 3.2); // the lead it will have there
      }
      options.push({ score, list, q });
    }
    if (quest.power && !quest.gateOpen) {
      const found = nav.path(p, { x: 11.3, z: 0 });
      const list = found.slice(1);
      const need = (lengthOf(list) / g.moveSpeed(true) + 1.6) * 3.2;
      if (!danger || (margin(list, danger, g.moveSpeed(true)) > 1 && distance(danger, { x: 11.3, z: 0 }) > need)) {
        options.push({ score: 20, list, gate: true });
      }
    }
    const best = options.sort((a, b) => b.score - a.score)[0];
    if (!best) return;
    flee.planned = t;
    if (best.gate) {
      say('makes a dash for the gate');
      startTask();
      ignoreUntil = t + 4;
      return;
    }
    way = { points: best.list, run: flee.run, to: best.q };
    say(`${flee.run ? 'runs' : 'sneaks'} to ${at(best.q)}`);
  }

  function startFlight(run, why) {
    say(why);
    job = null;
    hold = 0;
    sweep = null;
    closing = null;
    mode = 'flee';
    flee = { run, planned: t, since: t, hideAsked: -99, darkAsked: false };
    if (!run && chance(profile.dark)) lightOn(false);
    if (run) hold = 0.15;
    planFlight();
  }

  function nearLocker(limit) {
    const options = [];
    const danger = belief();
    const care = 1.2 + 2.2 * profile.skill * mind(); // seconds of lead it wants to have
    for (const l of lockers) {
      if (!knownLockers.has(l) || distance(l.stand, p) > limit) continue;
      const found = nav.path(p, l.stand);
      const list = found && found.slice(1);
      if (!list || lengthOf(list) > limit) continue;
      // Is there time to get in before it comes round the corner?
      if (danger && mode === 'flee'
        && walkDistance(danger, l.stand) / 3.2 < lengthOf(list) / g.moveSpeed(flee.run) + care) continue;
      if (danger && margin(list, danger, 2.6) < 0.8) continue;
      options.push({ l, length: lengthOf(list) });
    }
    return options.sort((a, b) => a.length - b.length)[0] ?? null;
  }

  function startHiding(limit, why, run = false) {
    const found = nearLocker(limit);
    if (!found) return false;
    say(why);
    job = null;
    hold = 0;
    sweep = null;
    closing = null;
    locker = found.l;
    mode = 'locker';
    go(locker.stand, run);
    return true;
  }

  function startWaiting(seconds, dark) {
    job = null;
    way = null;
    mode = 'wait';
    waitUntil = t + seconds;
    if (dark) lightOn(false);
  }

  function startTask() {
    mode = 'task';
    job = null;
    way = null;
    flee = null;
    if (!battery.on) lightOn(true);
  }

  // ---- deciding
  function perceive() {
    const d = distance(p, monster);
    const angle = Math.abs(wrap(directionTo(p, monster) - p.look));
    const bright = quest.power && roomOf(monster) === 'corridor';
    const reach = bright ? 24 : battery.on && angle < BEAM_HALF ? BEAM_REACH : DIM_REACH;
    const half = p.hidden ? 0.6 : VIEW_HALF;
    sense.see = monsterOn && d < reach && angle < half && clearLine(p, monster, screens());
    sense.seeFor = sense.see ? sense.seeFor + dt : 0;
    sense.unseenFor = sense.see ? 0 : sense.unseenFor + dt;
    const aware = monster.state === 'notice' || monster.state === 'chase';
    sense.awareFor = sense.see && aware ? sense.awareFor + dt : 0;
    if (sense.see) sense.seen = { x: monster.x, z: monster.z, t, aware };
    sense.beat = monsterOn && (d < extras.heartbeat || (Boolean(extras.cue) && aware));
    sense.beatFor = sense.beat ? sense.beatFor + dt : 0;
    sense.quietFor = sense.beat ? 0 : sense.quietFor + dt;
    // Whether it is behind a corner; a person can tell that quite well while running away.
    sense.coveredFor = clearLine(p, monster, screens()) ? 0 : sense.coveredFor + dt;
    before.push({ x: monster.x, z: monster.z });
    if (before.length > fps) before.shift();
    const here = roomOf(p);
    if (here) known.add(here);
    if (Math.floor(t * fps) % 12 === 0) {
      for (const l of lockers) if (!knownLockers.has(l) && roomOf(l.stand) === here && distance(l, p) < 7) knownLockers.add(l);
    }
  }

  /** The pulse races: it is coming closer much faster than it would by walking about. */
  const pulseRaces = () =>
    sense.beat && before.length === fps && distance(p, monster) < 6.5 && distance(p, before[0]) - distance(p, monster) > 2.1;

  function think() {
    if (mode === 'climb' || mode === 'leave') return;
    if (mode === 'hidden') {
      hiddenFor += dt;
      const nothing = Math.min(sense.quietFor, hiddenFor) > waitUntil && !(ambush && hiddenFor < 25 && !ambush.met);
      if (ambush && sense.beat) ambush.met = true;
      const impatient = hiddenFor > profile.patience && !sense.see && distance(p, monster) > 4;
      if (nothing || impatient || (extras.heartbeat === 0 && hiddenFor > 15)) {
        say(`leaves the locker after ${hiddenFor.toFixed(0)} s${nothing ? '' : ' (out of patience)'}`);
        log.longestHide = Math.max(log.longestHide, hiddenFor);
        noise(2.5);
        mode = 'leave';
        climbing = 0;
        p.hidden = false;
        ambush = null;
      }
      return;
    }

    const told = extras.cue && t - sense.cueAt > profile.react && t - sense.cueAt < 1.5;
    const located = sense.see || distance(p, monster) < extras.ears;
    const chased = sense.awareFor > profile.react || (told && located);
    if (mode === 'flee' && !quest.gateOpen) {
      if (!flee.run && chased) startFlight(true, 'is noticed while sneaking and runs');
      else if (!flee.run && (told || pulseRaces())) mode = 'task'; // looks round first, see below
    }
    if (mode === 'flee') {
      if (sense.coveredFor > 0.5) {
        if (!flee.darkAsked) {
          flee.darkAsked = true;
          if (chance(profile.dark)) lightOn(false);
        }
        if (profile.hide && t - flee.hideAsked > 4 && distance(p, monster) > 3) {
          flee.hideAsked = t;
          if (chance(profile.hideChased) && startHiding(profile.hide, 'slips away to a locker', flee.run)) return;
        }
      }
      const calm = quest.power ? 1.5 : 2.5;
      if (sense.quietFor > calm && sense.unseenFor > calm && t - sense.cueAt > 4) {
        say('has got away');
        if (quest.power) startTask();
        else startWaiting(between(profile.breath), false);
        return;
      }
      const ahead = sense.see && way?.points.length && t - flee.planned > 0.8
        && margin(way.points, monster, g.moveSpeed(flee.run)) < 0.5;
      if ((!way || !way.points.length || ahead) && t - flee.planned > 0.3) {
        if (!flee.run && sense.coveredFor > 1) {
          startWaiting(4 + mind() * 6, true);
          return;
        }
        planFlight();
      }
      return;
    }

    if (mode === 'locker') {
      const left = way ? lengthOf(way.points) : 0;
      if ((chased || (way && !way.run && (told || pulseRaces()))) && left > 1.2) {
        const danger = belief();
        const intime = !sense.see && danger && walkDistance(danger, locker.stand) / 3.2 > left / g.moveSpeed(true) + 1.2 + profile.skill;
        if (intime) way.run = true;
        else startFlight(true, 'is seen on the way to the locker');
      }
      else if (way && (!way.points.length || (distance(p, locker.stand) < 1.2 && clearLine(p, locker.stand, g.solids)))) {
        if (sense.see && sense.awareFor > 0 && chance(profile.skill)) {
          startFlight(true, 'does not dare to climb in');
          return;
        }
        noise(2.5);
        mode = 'climb';
        climbing = -0.25; // aiming at the door
        climbFrom = { x: p.x, z: p.z };
        way = null;
      } else if (!way) startTask();
      return;
    }

    // task or wait
    if (quest.gateOpen) return;
    if (chased) {
      startFlight(true, told && sense.awareFor === 0 ? 'hears that it was noticed and runs' : 'sees it coming and runs');
      return;
    }
    // Turns round to see what is coming; if there is nothing to see, it runs all the same.
    if (t - panicAt < 1.2) {
      if (sense.see) {
        sweep = null;
        lookTo(directionTo(p, monster), 8);
      } else if (!sweep) {
        panicAt = -99;
        if (sense.beat || told) startFlight(true, 'runs without having seen it');
      }
      return;
    }
    if ((pulseRaces() || told) && !(quest.power && way?.run)) {
      say(told ? 'hears that it was noticed and looks round' : 'feels its pulse race and looks round');
      panicAt = t;
      if (!sense.see) sweep = { until: t + 0.9, spin: true };
      return;
    }
    if (sense.see && sense.seeFor > profile.react && t > ignoreUntil) {
      // Seeing it standing at the far end of the corridor is no reason to turn round.
      const path = way?.points;
      const harmless = quest.power && path && margin(path, monster, g.moveSpeed(true)) > 1.5
        && distance(monster, { x: 11.3, z: 0 }) > (lengthOf(path) / g.moveSpeed(true) + 1.6) * 3.2;
      if (harmless) return;
      ignoreUntil = t + 5 + 3 * mind();
      const plan = choose(profile.spotted);
      if (plan === 'carry') say('sees it and carries on');
      else if (plan === 'hide' && startHiding(profile.hide, 'sees it and hides')) return;
      else startFlight(plan === 'run', plan === 'run' ? 'sees it and runs away' : 'sees it and sneaks away');
      return;
    }
    if (mode === 'wait') {
      if (t > waitUntil || (sense.quietFor > 1.5 && sense.quietFor < 90 && !battery.on && t > waitUntil - 4)) {
        ignoreUntil = Math.max(ignoreUntil, t + 5);
        startTask();
      }
      return;
    }
    // It thinks again when the heartbeat gets really strong.
    const strong = sense.beat && distance(p, monster) < 4 && t - strongAt > 8;
    if (strong || (sense.beatFor > profile.react && t > ignoreUntil)) {
      if (strong) strongAt = t;
      ignoreUntil = t + 5 + 4 * mind();
      let plan = quest.power ? (chance(0.8) ? 'carry' : choose(profile.unseen)) : choose(profile.unseen);
      if (strong && plan === 'carry') plan = choose(profile.unseen);
      if (plan === 'dark' && roomNear(p) === 'corridor' && chance(profile.skill)) plan = 'leave';
      if (plan === 'dark') {
        say('stops and switches the light off');
        startWaiting(4 + 5 * mind(), true);
      } else if (plan === 'hide') startHiding(profile.hide, 'hides from the heartbeat');
      else if (plan === 'leave') startFlight(false, 'leaves because of the heartbeat');
    }
  }

  // ---- moving
  function lookTo(angle, rate) {
    p.look = wrap(p.look + clamp(wrap(angle - p.look), -rate * dt, rate * dt));
  }

  function doorOnTheWay() {
    let from = p;
    let left = 1.3 + 0.6 * profile.skill;
    for (const q of way.points) {
      const length = distance(from, q);
      const k = Math.min(1, left / Math.max(length, 1e-6));
      const to = { x: from.x + (q.x - from.x) * k, z: from.z + (q.z - from.z) * k };
      const door = doors.find((d) => d.amount < 0.95 && g.crossing(from, to, g.doorwayArea(d)) !== null);
      if (door) return door;
      left -= length;
      if (left <= 0) return null;
      from = q;
    }
    return null;
  }
  const acrossOf = (d) => (d.axis === 'x' ? p.z - d.at : p.x - d.at);
  const alongOf = (d) => (d.axis === 'x' ? p.x : p.z) - d.center;

  function act() {
    p.entering = null;
    if (mode === 'climb') {
      climbing += dt / g.ENTER_SECONDS;
      lookTo(directionTo(locker.stand, locker.inside), 8);
      if (climbing < 0) return;
      p.entering = locker;
      const { way: k } = g.climb(Math.min(1, climbing));
      const step = Math.min(1, climbing / 0.3); // to the front of the locker first, like the game does
      p.x = climbFrom.x + (locker.stand.x - climbFrom.x) * step + (locker.inside.x - locker.stand.x) * k;
      p.z = climbFrom.z + (locker.stand.z - climbFrom.z) * step + (locker.inside.z - locker.stand.z) * k;
      if (climbing >= 1) {
        Object.assign(p, { hidden: true, entering: null, look: locker.facing });
        lightOn(false);
        mode = 'hidden';
        hiddenFor = 0;
        waitUntil = between(profile.wait);
        log.hides += 1;
        say('is hidden');
      }
      return;
    }
    if (mode === 'leave') {
      climbing += dt / g.LEAVE_SECONDS;
      const { way: k } = g.climb(Math.min(1, climbing));
      p.x = locker.inside.x + (locker.stand.x - locker.inside.x) * k;
      p.z = locker.inside.z + (locker.stand.z - locker.inside.z) * k;
      if (climbing >= 1) {
        ignoreUntil = t + 4;
        startTask();
      }
      return;
    }
    if (mode === 'hidden') return;

    // Out through the gate.
    if (quest.gateOpen) {
      const free = t - gateSince > 1.6 * 0.6; // the leaves stop being in the way then, see game/things.js
      lookTo(Math.PI / 2, 6);
      if (free) p.x += g.moveSpeed(true) * dt;
      return;
    }

    if (mode === 'task' && !job) {
      job = nextJob();
      if (mode !== 'task' || !job) return;
      const run = profile.runs || Boolean(job.final);
      if (!go(job.to, run, true)) throw new Error(`no way to ${at(job.to)}`);
    }

    if (sweep) {
      if (sweep.spin) p.look = wrap(p.look + 7 * dt);
      else lookTo(sweep.from + Math.sin((sweep.until - t) * 4) * sweep.width, 7);
      if (t > sweep.until) sweep = null;
    }
    if (hold > 0) {
      hold -= dt;
      if (hold <= 0 && after) {
        const f = after;
        after = null;
        f();
      }
      return;
    }

    const here = roomOf(p);
    if (mode === 'task' && here && !settled.has(here)) {
      settled.add(here);
      if (here !== 'corridor' && !quest.power) {
        hold = between(profile.settle);
        sweep = { until: t + hold, from: p.look, width: 1.1 };
        return;
      }
    }

    // Close the door behind it?
    if (closing && Math.abs(acrossOf(closing)) > 0.6) {
      const door = closing;
      closing = null;
      if (door.opening && Math.abs(acrossOf(door)) < 1.5 && !(mode === 'flee' && distance(p, monster) < 2.5)) {
        hold = 0.45;
        after = () => {
          if (door.grabbed) return;
          door.opening = false;
          noise(extras.doorNoise);
          say('closes the door');
        };
        const c = door.axis === 'x' ? { x: door.center, z: door.at } : { x: door.at, z: door.center };
        p.look = directionTo(p, c);
        return;
      }
    }

    if (!way) return;
    while (way.points.length && distance(p, way.points[0]) < (way.points.length > 1 ? 0.15 : 0.08)) way.points.shift();
    if (!way.points.length) {
      if (mode === 'task' && job) {
        if (job.face) lookTo(directionTo(p, job.face), 6);
        const current = job;
        hold = job.hold;
        after = () => {
          if (job !== current) return;
          job = null;
          current.done();
        };
      }
      return;
    }

    const towards = directionTo(p, way.points[0]);
    if (!sweep) {
      const calm = mode === 'task' && !stamina.running;
      lookTo(towards + (calm ? 0.45 * Math.sin(t * 1.1 + seed) : 0), 6);
    }

    let wantsRun = way.run;
    const door = doorOnTheWay();
    if (door) {
      if (!door.opening) {
        doorAim += dt;
        if (doorAim > (mode === 'flee' ? 0.2 : 0.35)) {
          door.opening = true;
          doorAim = 0;
          noise(extras.doorNoise);
        }
      }
      if (Math.abs(acrossOf(door)) < 0.55 && door.amount < 0.75) {
        stamina = g.updateStamina(stamina, false, dt);
        log.waited += dt;
        return;
      }
    } else doorAim = 0;

    stamina = g.updateStamina(stamina, wantsRun, dt);
    if (stamina.running && stumble <= 0 && chance(profile.clumsy * dt)) stumble = 0.45;
    stumble -= dt;
    const turned = clamp(0.4 + 0.6 * Math.cos(wrap(towards - p.look)), 0.3, 1);
    const speed = g.moveSpeed(stamina.running) * (stumble > 0 ? 0.25 : 1) * (sweep ? 1 : turned);
    const step = Math.min(speed * dt, distance(p, way.points[0]));
    const sides = doors.map((d) => (Math.abs(alongOf(d)) < d.width / 2 ? Math.sign(acrossOf(d)) : 0));
    const next = g.moveCircle(p, Math.sin(towards) * step, Math.cos(towards) * step, p.radius, [...g.solids, ...panels(), g.gate]);
    const moved = distance(p, next);
    p.x = next.x;
    p.z = next.z;
    if (moved < step * 0.3) {
      stuck += dt;
      if (stuck > 0.6) {
        const { to, run } = way;
        stuck = 0;
        log.playerStuck += 1;
        go(to, run);
      }
    } else stuck = 0;

    if (stamina.running) runStep += moved;
    else walkStep += moved;
    if (runStep >= 1.4) {
      runStep = 0;
      noise(extras.runNoise);
    }
    if (walkStep >= 0.8) {
      walkStep = 0;
      noise(extras.walkNoise);
    }
    if (!trail.length || distance(trail[trail.length - 1], p) > 0.5) {
      trail.push({ x: p.x, z: p.z });
      if (trail.length > 60) trail.shift();
    }
    doors.forEach((d, i) => {
      if (!sides[i] || !Math.sign(acrossOf(d)) || sides[i] === Math.sign(acrossOf(d))) return;
      if (chance(mode === 'flee' ? profile.closeChased : quest.power ? 0 : profile.closeCalm)) closing = d;
      if (mode === 'task' && roomOf(p) === 'corridor' && !quest.power && chance(profile.peek)) {
        sweep = { until: t + 1.5, from: d.axis === 'x' && d.at < 0 ? 0 : Math.PI, width: 1.7 };
        hold = 0.7;
      }
    });
  }

  // ---- measuring
  let warnedSince = null;
  let warnedLast = -99;
  let stateBefore = monster.state;
  let episode = null;
  let anchor = { x: monster.x, z: monster.z, t: 0 };
  let near = 0;
  let quiet = 0;
  function measure() {
    log.states[monster.state] += dt;
    const warned = sense.beat || sense.see || (monsterOn && distance(p, monster) < extras.ears);
    if (warned) {
      if (t - warnedLast > 3) warnedSince = t;
      warnedLast = t;
      quiet = 0;
      log.beatTime += dt;
    } else quiet += dt;
    log.longestQuiet = Math.max(log.longestQuiet, quiet);
    if (sense.beat) log.firstBeat ??= t;
    if (sense.see) log.firstSeen ??= t;
    if (battery.charge <= 0) log.flat += dt;
    if (monster.state !== stateBefore) {
      if (monster.state === 'notice') {
        log.firstNotice ??= t;
        const d = distance(p, monster);
        const lead = t - warnedLast <= 3 ? t - warnedSince : 0;
        if (!episode) {
          log.episodes += 1;
          episode = { t, lead };
        }
        log.notices.push({
          t, d, lead, episode: log.episodes, seen: sense.see, beat: sense.beat, lit: p.lit, cause: monster.cause,
          phase: phase(), from: stateBefore, mode, x: p.x, z: p.z, mx: monster.x, mz: monster.z,
        });
        sense.cueAt = t;
        say(`NOTICED (${monster.cause}, warned for ${lead.toFixed(1)} s${sense.see ? ', sees it' : ''})`);
      } else say(`monster: ${stateBefore} -> ${monster.state}`);
      if (monster.state === 'patrol') episode = null;
      stateBefore = monster.state;
    }
    if (distance(monster, anchor) > 0.5) {
      if (t - anchor.t > 15) log.still.push({ from: anchor.t, seconds: t - anchor.t, x: anchor.x, z: anchor.z, state: monster.state, mode });
      anchor = { x: monster.x, z: monster.z, t };
    }
    // Within arm's reach of somebody it is chasing, without catching.
    near = monster.state === 'chase' && !p.hidden && distance(p, monster) < 1.5 ? near + dt : 0;
    if (near > 2 && near - dt <= 2) log.unreached.push({ t, x: p.x, z: p.z, mx: monster.x, mz: monster.z });
    if (Math.floor(t * fps) % fps === 0 && !g.isFree(monster.x, monster.z, g.MONSTER_RADIUS - 0.03, g.solids)) log.inside += 1;
  }

  while (t < LIMIT) {
    t += dt;
    perceive();
    think();
    act();
    if (quest.hasFlashlight) {
      const wasOn = battery.on;
      battery = g.drain(battery, dt);
      if (wasOn && !battery.on) say('the flashlight is empty');
    }
    const shining = quest.hasFlashlight && battery.on && !p.hidden;
    p.lit = shining || (quest.power && roomOf(p) === 'corridor');
    p.glow = shining ? g.glowSpot(p, p.look, 0, screens()) : null;
    const bodies = [{ x: p.x, z: p.z, radius: p.radius }, { x: monster.x, z: monster.z, radius: g.MONSTER_RADIUS }];
    for (const d of doors) g.updateDoor(d, dt, bodies);
    const result = monsterOn ? monster.update(dt, { player: p, doors, seconds: t }) : null;
    measure();
    if (trace && t - hintAt > (monster.state === 'chase' ? 0.5 : 15)) {
      hintAt = t;
      say(`… ${mode}, battery ${(battery.charge * 100).toFixed(0)} %, stamina ${stamina.value.toFixed(1)}`);
    }
    if (result) {
      const last = log.notices[log.notices.length - 1];
      Object.assign(log, {
        outcome: result, cause: monster.cause, warnedFor: t - warnedLast <= 3 ? t - warnedSince : 0,
        lead: episode?.lead, sinceNotice: t - last.t, sinceEpisode: t - episode.t, room: roomOf(p), doing: mode, catchDistance: last.d,
      });
      break;
    }
    if (quest.gateOpen && p.x > EXIT_X) {
      log.outcome = 'escaped';
      break;
    }
  }
  if (t - anchor.t > 15 && monsterOn) log.still.push({ from: anchor.t, seconds: t - anchor.t, x: anchor.x, z: anchor.z, state: monster.state, mode });
  log.time = Math.min(t, LIMIT);
  log.phase = phase();
  log.longestHide = Math.max(log.longestHide, mode === 'hidden' ? hiddenFor : 0);
  log.chases = log.notices.length;
  say(`END: ${log.outcome}`);
  return log;
}

// ---------------------------------------------------------------- many games

function parseArguments(list) {
  const o = { runs: 200, seed: 1, fps: 60, profiles: Object.keys(PROFILES), set: {}, player: {}, monsterOn: true, brief: false };
  const pairs = (text) => Object.fromEntries(text.split(',').map((s) => {
    const [name, value] = s.split('=');
    if (!Number.isFinite(Number(value))) throw new Error(`not a number: ${s}`);
    return [name.trim(), Number(value)];
  }));
  for (let i = 0; i < list.length; i++) {
    const next = () => list[++i];
    if (list[i] === '--runs') o.runs = Number(next());
    else if (list[i] === '--seed') o.seed = Number(next());
    else if (list[i] === '--fps') o.fps = Number(next());
    else if (list[i] === '--profiles') o.profiles = next().split(',');
    else if (list[i] === '--set') Object.assign(o.set, pairs(next()));
    else if (list[i] === '--player') Object.assign(o.player, pairs(next()));
    else if (list[i] === '--one') {
      const [profile, seed] = next().split(':');
      Object.assign(o, { one: true, profiles: [profile], seed: Number(seed), runs: 1 });
    } else if (list[i] === '--no-monster') o.monsterOn = false;
    else if (list[i] === '--brief') o.brief = true;
    else if (list[i] === '--line') o.line = true;
    else if (list[i] === '--json') o.json = next();
    else throw new Error(`unknown argument ${list[i]}`);
  }
  for (const name of o.profiles) if (!PROFILES[name]) throw new Error(`no profile ${name}`);
  return o;
}

/** Copies the rules to a temporary folder and changes numbers there. */
function snapshot(changes) {
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const dir = mkdtempSync(path.join(tmpdir(), 'blackout-sim-'));
  for (const part of ['logic', 'data']) cpSync(path.join(src, part), path.join(dir, part), { recursive: true });
  // For now the simulated player only knows the old school with one storey.
  cpSync(fileURLToPath(new URL('./fixtures/one-storey/', import.meta.url)), path.join(dir, 'data'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
  const files = ['monster.js', 'senses.js', 'lockers.js', 'doors.js', 'player.js', 'battery.js'];
  for (const [name, value] of Object.entries(changes)) {
    const [object, field] = name.split('.');
    let done = false;
    const tries = INLINE[name] ? [INLINE[name]] : files.map((file) => [file, field
      ? new RegExp(`(const ${object} = \\{[^}]*\\b${field}: )([\\d.]+)()`)
      : new RegExp(`(const ${name} = )([\\d.]+)(;)`)]);
    for (const [file, pattern] of tries) {
      const full = path.join(dir, 'logic', file);
      const text = readFileSync(full, 'utf8');
      if (!pattern.test(text)) continue;
      writeFileSync(full, text.replace(pattern, (_, a, old, b) => a + value + b));
      done = true;
      break;
    }
    if (!done) throw new Error(`cannot find ${name} in src/logic`);
  }
  return dir;
}

const withOverrides = (name, changes) => {
  const profile = { ...PROFILES[name] };
  const extras = { ...EXTRAS };
  for (const [key, value] of Object.entries(changes)) {
    if (key in extras) extras[key] = value;
    else if (typeof profile[key] === 'number') profile[key] = value;
    else throw new Error(`the player has no number called ${key}`);
  }
  return { profile, extras };
};

if (!isMainThread) {
  const { dir, jobs, options } = workerData;
  const g = await loadGame(dir);
  for (const { name, seed } of jobs) {
    const { profile, extras } = withOverrides(name, options.player);
    try {
      parentPort.postMessage({ name, log: playGame(g, { profile, extras, seed, fps: options.fps, monsterOn: options.monsterOn }) });
    } catch (error) {
      parentPort.postMessage({ name, error: `seed ${seed}: ${error.stack}` });
    }
  }
} else {
  const options = parseArguments(process.argv.slice(2));
  const dir = snapshot(options.set);
  try {
    if (options.one) {
      const { profile, extras } = withOverrides(options.profiles[0], options.player);
      const log = playGame(await loadGame(dir), { profile, extras, seed: options.seed, fps: options.fps, monsterOn: options.monsterOn, trace: console.log });
      console.log(JSON.stringify({ ...log, notices: log.notices.length }));
    } else {
      const results = await runAll(dir, options);
      if (options.json) writeFileSync(options.json, JSON.stringify(results));
      report(results, options);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runAll(dir, options) {
  const jobs = Array.from({ length: options.runs }, (_, i) => options.profiles.map((name) => ({ name, seed: options.seed + i }))).flat();
  const count = Math.max(1, Math.min(jobs.length, availableParallelism() - 3));
  const results = Object.fromEntries(options.profiles.map((name) => [name, []]));
  const plain = { player: options.player, fps: options.fps, monsterOn: options.monsterOn };
  return Promise.all(Array.from({ length: count }, (_, k) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { dir, options: plain, jobs: jobs.filter((_, i) => i % count === k) },
      argv: [],
    });
    worker.on('message', ({ name, log, error }) => (error ? console.error(name, error) : results[name].push(log)));
    worker.on('error', reject);
    worker.on('exit', resolve);
  }))).then(() => {
    for (const list of Object.values(results)) list.sort((a, b) => a.seed - b.seed);
    return results;
  });
}

// ---------------------------------------------------------------- the report

function report(results, options) {
  const percent = (n, of) => (of ? `${((100 * n) / of).toFixed(0)} %` : '-');
  const quantile = (list, q) => {
    if (!list.length) return NaN;
    const s = [...list].sort((a, b) => a - b);
    const i = (s.length - 1) * q;
    return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i % 1);
  };
  const clock = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '-');
  const spread = (list, f = clock) => (list.length ? `${f(quantile(list, 0.5))} (${f(quantile(list, 0.1))}–${f(quantile(list, 0.9))})` : '-');
  const one = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
  const interval = (n, of) => { // Wilson, 95 %
    const [z, r] = [1.96, n / of];
    const c = (r + (z * z) / (2 * of)) / (1 + (z * z) / of);
    const h = (z / (1 + (z * z) / of)) * Math.sqrt((r * (1 - r)) / of + (z * z) / (4 * of * of));
    return `${(100 * (c - h)).toFixed(0)}–${(100 * (c + h)).toFixed(0)}`;
  };
  const seeds = (list) => (list.length ? `  [seeds ${list.slice(0, 8).map((r) => r.seed).join(', ')}${list.length > 8 ? ', …' : ''}]` : '');

  const rows = {};
  const row = (label, value) => (rows[label] ??= []).push(value);
  for (const [name, runs] of Object.entries(results)) {
    const n = runs.length;
    const escaped = runs.filter((r) => r.outcome === 'escaped');
    const caught = runs.filter((r) => r.outcome === 'caught' || r.outcome === 'locker');
    const notices = runs.flatMap((r) => r.notices);
    const count = (list, f) => list.filter(f).length;
    row('profile', name);
    row('runs', String(n));
    row('escaped', `${percent(escaped.length, n)} (${interval(escaped.length, n)})`);
    row('time to escape', spread(escaped.map((r) => r.time)));
    row('time to be caught', spread(caught.map((r) => r.time)));
    row('first heartbeat', spread(runs.filter((r) => r.firstBeat).map((r) => r.firstBeat)));
    row('first seen', spread(runs.filter((r) => r.firstSeen).map((r) => r.firstSeen)));
    row('first noticed', spread(runs.filter((r) => r.firstNotice).map((r) => r.firstNotice)));
    row('runs without a chase', percent(count(runs, (r) => !r.chases), n));
    row('chases per run', `${mean(runs.map((r) => r.episodes)).toFixed(1)} (${spread(runs.map((r) => r.episodes), (v) => v.toFixed(0)).split('(')[1]}`);
    row('chases per escape', mean(escaped.map((r) => r.episodes)).toFixed(1));
    row('chases that end in a catch', percent(caught.length, runs.reduce((a, r) => a + r.episodes, 0)));
    row('notices per run', mean(runs.map((r) => r.chases)).toFixed(1));
    row('last notice to catch, s', spread(caught.map((r) => r.sinceNotice), one));
    row('chase start to catch, s', spread(caught.map((r) => r.sinceEpisode), one));
    row('caught before 1:30', percent(count(caught, (r) => r.time < 90), n));
    row('caught while searching', percent(count(caught, (r) => r.phase !== 'final'), n));
    row('caught in the final run', percent(count(caught, (r) => r.phase === 'final'), n));
    row('final run survived', percent(escaped.length, count(runs, (r) => r.phase === 'final')));
    for (const cause of ['sight', 'light', 'sound']) row(`cause: ${cause}`, percent(count(caught, (r) => r.outcome === 'caught' && r.cause === cause), caught.length));
    row('dragged out of a locker', percent(count(caught, (r) => r.outcome === 'locker'), caught.length));
    row('caught < 2 s warning', `${percent(count(caught, (r) => r.lead < 2), caught.length)} of catches`);
    row('  of those, chased < 5 s', percent(count(caught, (r) => r.lead < 2 && r.sinceEpisode < 5), caught.length));
    row('noticed < 2 s warning', percent(count(notices, (r) => r.lead < 2), notices.length));
    row('noticed from > 8 m', percent(count(notices, (r) => r.d > 8), notices.length));
    row('warning before notice, s', spread(notices.map((r) => r.lead), one));
    row('distance at notice, m', spread(notices.map((r) => r.d), one));
    row('heartbeat, share of time', percent(mean(runs.map((r) => r.beatTime / r.time)) * 100, 100));
    row('longest calm stretch', spread(runs.map((r) => r.longestQuiet)));
    row('times hidden per run', mean(runs.map((r) => r.hides)).toFixed(1));
    row('longest time in a locker', spread(runs.filter((r) => r.hides).map((r) => r.longestHide)));
    row('never finished', percent(count(runs, (r) => r.outcome === 'timeout'), n));
    row('monster still > 15 s', percent(count(runs, (r) => r.still.length), n));
    row('empty flashlight, s', mean(runs.map((r) => r.flat)).toFixed(0));
  }
  const short = ['profile', 'escaped', 'time to escape', 'chases per run', 'chases that end in a catch', 'chase start to catch, s', 'caught while searching', 'caught in the final run',
    'final run survived', 'caught < 2 s warning', 'noticed < 2 s warning', 'heartbeat, share of time', 'never finished'];
  const width = Math.max(...Object.keys(rows).map((k) => k.length)) + 2;
  const cell = Math.max(24, ...Object.values(rows).flat().map((v) => v.length + 2));
  const changed = [...Object.entries(options.set), ...Object.entries(options.player)].map(([k, v]) => `${k}=${v}`).join(', ');
  if (options.line) {
    rows.profile.forEach((name, i) => {
      const [escaped, time, chases, caught, last, final] = ['escaped', 'time to escape', 'chases per run', 'chases that end in a catch', 'caught < 2 s warning', 'final run survived']
        .map((label) => rows[label][i]);
      console.log(`${name.padEnd(9)} esc ${escaped.padEnd(13)} in ${time.padEnd(18)} chases ${chases.padEnd(10)} lethal ${caught.padEnd(5)} final ${final.padEnd(6)} unwarned ${last.padEnd(16)} | ${changed || 'current'}`);
    });
    return;
  }
  console.log(`\n${changed || 'current numbers'}${options.monsterOn ? '' : ', without the monster'}`);
  for (const [label, values] of Object.entries(rows)) {
    if (!options.brief || short.includes(label)) console.log(label.padEnd(width) + values.map((v) => v.padEnd(cell)).join(''));
  }
  if (options.brief) return;
  console.log('\nOdd runs');
  for (const [name, runs] of Object.entries(results)) {
    const odd = {
      'never finished': runs.filter((r) => r.outcome === 'timeout'),
      'monster stood still > 15 s': runs.filter((r) => r.still.length),
      'monster next to the player for > 2 s without a catch': runs.filter((r) => r.unreached.length),
      'monster inside something': runs.filter((r) => r.inside),
      'more than 90 s in a locker': runs.filter((r) => r.longestHide > 90),
      'caught with less than 2 s of warning': runs.filter((r) => r.lead < 2),
      'caught within 90 s': runs.filter((r) => r.outcome !== 'escaped' && r.time < 90),
      'simulated player got stuck': runs.filter((r) => r.playerStuck > 3),
    };
    for (const [what, list] of Object.entries(odd)) if (list.length) console.log(`  ${name}: ${what}: ${list.length}${seeds(list)}`);
  }
}
