import * as THREE from 'three';
import school, { roomAt } from './data/school.js';
import { FLASHLIGHT_SPOT } from './data/spots.js';
import { FAR_END, MONSTER_START, PATROL, SAFE_ROOM, SAFE_SECONDS } from './data/patrol.js';
import { loadWorld } from './game/world.js';
import { addNight } from './game/lights.js';
import { createFlashlight } from './game/flashlight.js';
import { createPower } from './game/power.js';
import { createThings } from './game/things.js';
import { createMonsterView } from './game/monster.js';
import { createInput } from './game/input.js';
import { createUi } from './game/ui.js';
import { createTitle } from './game/title.js';
import { createIntro } from './game/intro.js';
import { createEnding } from './game/ending.js';
import { createOutside } from './game/outside.js';
import { createAudio } from './audio/audio.js';
import { moveCircle } from './logic/collision.js';
import { createDoors, panelCollider, sightBlockers } from './logic/doors.js';
import { alongside, apart, changeSheet, floorOf, FLOORS, SHEET, STOREY, toWorld } from './logic/floors.js';
import { passes } from './logic/hearing.js';
import { findTarget, REACH } from './logic/interact.js';
import { climb, ENTER_SECONDS, LEAVE_SECONDS } from './logic/lockers.js';
import { createMonster, MONSTER_RADIUS } from './logic/monster.js';
import { createNavigation } from './logic/navigation.js';
import { glowSpot, wrap } from './logic/senses.js';
import { boardChanges, revealMonster } from './logic/scares.js';
import { EYE_HEIGHT, PLAYER_RADIUS, createStamina, updateStamina, exertion, moveSpeed, wishDirection } from './logic/player.js';
import { createBattery, toggle, drain, brightness } from './logic/battery.js';
import { createQuest, takeFuse, useFuseBox, useGate, takeBattery, FUSES } from './logic/quest.js';

const DEG = Math.PI / 180;
const OUTSIDE_X = 16.6; // past the gate
const FUSE_BOX = { x: -14.8, z: 0 };
const GATE = { x: 15.4, z: 0 };

// How far away the monster can hear things, in metres.
const NOISE = { run: 9, walk: 2.2, door: 4.5, locker: 2.5, fuses: 3, power: Infinity };
const RUN_STEP = 1.4; // metres between two sounds
const WALK_STEP = 0.8;

const HEARTBEAT_RANGE = 8; // metres
const BEAT = 0.26; // part of a heartbeat after which the second thump follows
const WALK_STRIDE = 4.2; // radians per metre; a step is half a turn
const RUN_STRIDE = 2.9;
const PEEK = { yaw: 0.6, pitch: 0.3 }; // how far one can turn inside a locker
const ATTACK_SECONDS = 1.05;
const BOARD_SECONDS = 2.5; // the writing on a blackboard changes this long after it could
const TITLE_PLACE = { x: -13.4, z: 0 };
const UPRIGHT = { down: 0, roll: 0, pitch: 0 };
const TIPS = {
  locker: '牠看到你躲進櫃子，就會把你拉出來。先跑出牠的視線再躲。',
  sound: '奔跑和開門的聲音會把牠引來。',
  light: '開著手電筒時，牠在很遠的地方就看得到你。',
  sight: '被追的時候，跑出牠的視線再躲進櫃子。',
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

const ui = createUi();
const audio = createAudio();

async function main() {
  const canvas = document.getElementById('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  const night = addNight(scene);

  const resize = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const [world, hasSound] = await Promise.all([loadWorld(scene, ui.loading), audio.load()]);
  const things = createThings(world);
  const power = createPower(scene);
  const flashlight = createFlashlight(scene, camera, world.parts.flashlight, renderer, world.solids, FLASHLIGHT_SPOT);
  const monsterView = createMonsterView(scene, world.parts.monster, world.everywhere);
  const title = createTitle({ camera, power, monster: monsterView });
  const outside = createOutside(scene);
  const openPanels = createDoors(school).map((door) => panelCollider(door, 1));
  const nav = createNavigation(school.bounds, [...world.colliders, ...openPanels], MONSTER_RADIUS, MONSTER_START, FLOORS);

  let player, stamina, battery, quest, seconds, monster;
  let hiding = null; // { locker, stage: 'in' | 'inside' | 'out', t, from, relight }
  let attack = null; // { t, how, from }
  let target = null;
  let mode = 'title'; // 'title' → 'play' → 'title' or 'ending'
  let intro = null;
  let ending = null;
  let playedBefore = false;
  let head = UPRIGHT; // how the player's head is held while waking up
  let counts = { hides: 0, chases: 0 };
  let boardTimers = [];
  let revealHint = null; // seconds until the hint after the power is back
  let heart = 0;
  let peerGlow = 0; // light on its face while it looks into the locker
  let warned = {};
  let asleep = false; // for walking around in peace while checking something

  const input = createInput(canvas, {
    onPlay(dragging) {
      if (mode !== 'play') begin();
      ui.playing(dragging);
      audio.resume();
    },
    onPause() {
      ui.paused();
      audio.pause();
    },
    onBusy: ui.busy,
    onInteract: interact,
    onFlashlight() {
      if (!quest.hasFlashlight || hiding) return;
      audio.use('click');
      if (battery.charge <= 0) ui.hint('手電筒沒電了');
      battery = toggle(battery);
    },
  });

  function newGame() {
    const { x, z, yawDegrees, pitchDegrees } = world.start;
    player = { x, z, vx: 0, vz: 0, stride: 0, sway: 0, sinceNoise: 0, radius: PLAYER_RADIUS };
    input.yaw = yawDegrees * DEG;
    input.pitch = pitchDegrees * DEG;
    stamina = createStamina();
    battery = createBattery();
    quest = createQuest();
    seconds = 0;
    hiding = null;
    attack = null;
    target = null;
    warned = {};
    intro = null;
    ending = null;
    head = UPRIGHT;
    counts = { hides: 0, chases: 0 };
    boardTimers = world.boards.map(() => BOARD_SECONDS);
    revealHint = null;
    world.boards.forEach((board) => board.write(board.first, (Math.random() - 0.5) * 0.08));
    outside.dawn(null);
    things.reset();
    power.reset();
    monster = createMonster({
      nav,
      rooms: school.rooms,
      patrol: PATROL,
      solids: world.colliders,
      walls: world.walls,
      tall: world.tall,
      lockers: things.lockers,
      start: MONSTER_START,
      safe: { room: SAFE_ROOM, seconds: SAFE_SECONDS },
    });
    monsterView.reset();
    monsterView.root.visible = !asleep;
    audio.reset();
    lookAround(player);
    night.redrawShadows();
  }

  /** Shows and lights the storeys around a place. */
  function lookAround(place, inYard = false) {
    power.moveTo(floorOf(place));
    if (!world.look(place, inYard)) return;
    night.redrawShadows();
    power.redrawShadows();
  }

  function begin() {
    title.stop();
    newGame();
    mode = 'play';
    intro = createIntro(playedBefore);
    playedBefore = true;
    ui.eyes(0);
  }

  function showTitle() {
    newGame();
    mode = 'title';
    title.start();
    lookAround(TITLE_PLACE);
    night.redrawShadows();
  }

  const unlockSound = () => audio.unlock({ walls: world.walls, bounds: school.bounds });
  ui.onVolume(audio.volume, audio.setVolume, () => {
    unlockSound();
    audio.preview();
  });
  if (!hasSound) ui.noSound();

  ui.onStart(() => {
    unlockSound();
    input.start();
  });
  // Only a deliberate key skips the ending: E and W are often still held down when it starts.
  window.addEventListener('keydown', (e) => {
    if (mode !== 'ending' || ending.done || e.repeat) return;
    if (['Space', 'Enter', 'Escape'].includes(e.code)) ending.skip();
    else ui.skippable();
  });
  canvas.addEventListener('pointerdown', () => mode === 'ending' && !ending.done && ui.skippable());

  const PROMPTS = {
    flashlight: () => '撿起手電筒',
    fuse: () => '撿起保險絲',
    battery: () => '撿起電池',
    locker: () => '躲進櫃子',
    leave: () => '離開櫃子',
    door: ({ door }) => (door.opening ? '關門' : '開門'),
    gate: () => '打開大門',
    fusebox: () => {
      if (quest.carried > 0) return '裝上保險絲';
      return quest.installed === FUSES ? '拉起總開關' : '檢查配電箱';
    },
  };

  const makeNoise = (loudness, { x, z } = player) => monster.hear({ x, z, loudness });

  function apply(result) {
    quest = result.quest;
    if (result.hint) ui.hint(result.hint);
  }

  function interact() {
    if (intro) intro.skip();
    if (!target) return;
    const { kind, thing, door, locker } = target;
    if (kind === 'door') {
      if (door.grabbed) {
        ui.hint('門被牠拉住了！');
        audio.use('snap');
        return;
      }
      door.opening = !door.opening;
      makeNoise(NOISE.door);
    } else if (kind === 'locker') {
      const from = { x: player.x, z: player.z, yaw: input.yaw, pitch: input.pitch };
      hiding = { locker, stage: 'in', t: 0, from, relight: quest.hasFlashlight && battery.on };
      counts.hides += 1;
      audio.use('locker', 1);
      makeNoise(NOISE.locker);
    } else if (kind === 'leave') {
      hiding.stage = 'out';
      hiding.t = 0;
      audio.use('locker', ENTER_SECONDS / LEAVE_SECONDS);
      makeNoise(NOISE.locker);
    } else if (kind === 'flashlight') {
      audio.use('snap');
      quest = { ...quest, hasFlashlight: true };
    } else if (kind === 'fuse') {
      audio.use('clink');
      thing.object.visible = false;
      apply(takeFuse(quest, floorOf(thing.object.position)));
    } else if (kind === 'battery') {
      if (!quest.hasFlashlight) {
        ui.hint('先找到手電筒');
        return;
      }
      const result = takeBattery(battery);
      battery = result.battery;
      if (result.taken) {
        thing.object.visible = false;
        audio.use('snap');
      }
      ui.hint(result.hint);
    } else if (kind === 'gate') {
      apply(useGate(quest));
      if (quest.gateOpen) {
        audio.use('granted', 1);
        audio.event('gate', GATE);
        outside.dawn(0.1);
      } else audio.use('click');
    } else if (kind === 'fusebox') {
      const before = quest;
      apply(useFuseBox(quest));
      if (quest.installed > before.installed) {
        audio.use('install');
        makeNoise(NOISE.fuses);
      } else if (quest.power && !before.power) {
        power.switchOn();
        audio.event('power', FUSE_BOX);
        makeNoise(NOISE.power, FUSE_BOX);
        if (!asleep && revealMonster(monster, player, sightLines(), FAR_END)) monsterView.reset();
        revealHint = 2.6;
      } else audio.use('click');
    }
    target = null;
  }

  const sight = new THREE.Raycaster();
  sight.far = REACH + 0.5;
  const look = new THREE.Vector3();
  function findLookedAt() {
    if (hiding) return hiding.stage === 'inside' ? { kind: 'leave' } : null;
    camera.updateMatrixWorld();
    camera.getWorldDirection(look);
    sight.set(camera.position, look);
    const blockedAt = sight.intersectObjects(world.solids, false)[0]?.distance;
    const { x, y, z } = camera.position;
    const floor = floorOf(player);
    return findTarget([x, y - floor * STOREY, z + floor * SHEET], look.toArray(), things.targets(quest), blockedAt);
  }

  function walk(dt) {
    const wish = wishDirection(input.keys, input.yaw);
    const moving = wish.x !== 0 || wish.z !== 0;
    const wasExhausted = stamina.exhausted;
    stamina = updateStamina(stamina, Boolean(input.keys.run) && moving, dt);
    if (stamina.exhausted && !wasExhausted) ui.hint('喘不過氣了，先用走的', 2.5);
    const speed = moveSpeed(stamina.running);
    const ease = 1 - Math.exp(-11 * dt);
    player.vx += (wish.x * speed - player.vx) * ease;
    player.vz += (wish.z * speed - player.vz) * ease;
    const solid = [...world.colliders, ...things.colliders()];
    const next = moveCircle(player, player.vx * dt, player.vz * dt, PLAYER_RADIUS, solid);
    const walked = Math.hypot(next.x - player.x, next.z - player.z);
    Object.assign(player, changeSheet(player, next));
    // Bob with the distance really covered, so pushing against a wall does not shake the view.
    const before = player.stride;
    player.stride += walked * (stamina.running ? RUN_STRIDE : WALK_STRIDE);
    // The view is lowest when a foot comes down.
    if (passes(before / Math.PI, player.stride / Math.PI, -0.25)) audio.footstep(stamina.running);
    const sway = Math.min(1, walked / Math.max(dt, 1e-4) / moveSpeed(false)) * (stamina.running ? 1.7 : 1);
    player.sway += (sway - player.sway) * (1 - Math.exp(-8 * dt));
    player.sinceNoise += walked;
    if (player.sinceNoise > (stamina.running ? RUN_STEP : WALK_STEP)) {
      player.sinceNoise = 0;
      makeNoise(stamina.running ? NOISE.run : NOISE.walk);
    }
  }

  /** Climbing into a locker, looking out of it, climbing out again. */
  function hide(dt) {
    const { locker, stage, from } = hiding;
    const outwards = locker.facing + Math.PI; // the yaw that looks out through the slits
    Object.assign(player, { vx: 0, vz: 0, sway: player.sway * Math.exp(-8 * dt) });
    if (stage === 'inside') {
      input.yaw = outwards + clamp(wrap(input.yaw - outwards), -PEEK.yaw, PEEK.yaw);
      input.pitch = clamp(input.pitch, -PEEK.pitch, PEEK.pitch);
      return;
    }
    hiding.t = Math.min(1, hiding.t + dt / (stage === 'in' ? ENTER_SECONDS : LEAVE_SECONDS));
    const { way, hatch } = climb(hiding.t);
    locker.hatch = hatch;
    if (stage === 'in') {
      const step = smooth(Math.min(1, hiding.t / 0.3)); // to the front of the locker first
      const front = { x: mix(from.x, locker.stand.x, step), z: mix(from.z, locker.stand.z, step) };
      player.x = mix(front.x, locker.inside.x, way);
      player.z = mix(front.z, locker.inside.z, way);
      const turn = smooth(clamp((hiding.t - 0.15) / 0.7, 0, 1));
      input.yaw = from.yaw + wrap(outwards - from.yaw) * turn;
      input.pitch = mix(from.pitch, 0, turn);
      if (hiding.t > 0.6) battery = { ...battery, on: false };
      if (hiding.t === 1) hiding.stage = 'inside';
      return;
    }
    player.x = mix(locker.inside.x, locker.stand.x, way);
    player.z = mix(locker.inside.z, locker.stand.z, way);
    if (hiding.t === 1) {
      battery = { ...battery, on: hiding.relight && battery.charge > 0 };
      hiding = null;
    }
  }

  const roomId = () => roomAt(player)?.id ?? '';
  const inCorridor = () => roomId().startsWith('corridor');
  const echoing = () => /^(corridor|west|east)/.test(roomId());
  const sightLines = () => [...world.walls, ...sightBlockers(things.doors)];

  /** The quiet scares that belong to no other moment, see scares.js. */
  function haunt(dt, fear) {
    if (revealHint !== null && (revealHint -= dt) <= 0) {
      revealHint = null;
      const waiting = !asleep && Math.abs(monster.z) < 1.5 && monster.x > 4 && monster.state === 'investigate';
      if (waiting) ui.hint('牠就在走廊的另一頭！躲起來，或是從教室繞過去', 5);
      else if (monster.state !== 'chase') ui.hint('快去大門！');
    }
    world.boards.forEach((board, i) => {
      if (boardTimers[i] <= 0 || fear > 0.1 || !boardChanges(board, quest, player, roomId(), sightLines())) return;
      boardTimers[i] -= dt;
      if (boardTimers[i] > 0) return;
      board.write(board.later, (Math.random() - 0.5) * 0.24);
      audio.event('chalk', board);
    });
  }

  function moveMonster(dt) {
    if (asleep) return;
    const doors = things.doors;
    const stateBefore = monster.state;
    const shining = quest.hasFlashlight && battery.on;
    const blockers = [...world.walls, ...world.tall, ...sightBlockers(doors)];
    const result = monster.update(dt, {
      doors,
      seconds,
      player: {
        x: player.x,
        z: player.z,
        hidden: hiding?.stage === 'inside',
        entering: hiding?.stage === 'in' ? hiding.locker : null,
        lit: shining || (hiding?.stage === 'in' && hiding.relight) || (power.on && inCorridor()),
        glow: shining && !hiding ? glowSpot(player, input.yaw + Math.PI, input.pitch, blockers) : null,
      },
    });
    if (monster.state === 'chase' && stateBefore !== 'chase') counts.chases += 1;
    if (!result) return;
    attack = { t: 0, how: result, from: alongside(player, { x: monster.x, z: monster.z }), told: false };
    input.stop();
    ui.prompt('');
    audio.attack(result === 'locker', monster);
  }

  /** The monster has got hold of the player. */
  const face = new THREE.Vector3();
  function struggle(dt) {
    attack.t += dt;
    const { t, how, from } = attack;
    const dragged = how === 'locker';
    const away = dragged ? hiding.locker.facing : Math.atan2(from.x - player.x, from.z - player.z);
    const close = smooth(clamp(t / 0.4, 0, 1));
    const reach = dragged ? 0.92 : 0.8;
    // On the stairs the two may be on different sheets of the plan.
    Object.assign(monster, changeSheet(player, {
      x: mix(from.x, player.x + Math.sin(away) * reach, close),
      z: mix(from.z, player.z + Math.cos(away) * reach, close),
    }));
    monster.facing = away + Math.PI;
    monster.head = 0;
    if (dragged) hiding.locker.hatch = close;
    // The view is pulled towards its face.
    face.copy(monsterView.face());
    const eyes = toWorld({ ...player, y: EYE_HEIGHT });
    const yaw = Math.atan2(eyes.x - face.x, eyes.z - face.z);
    const pitch = Math.atan2(face.y - eyes.y, Math.hypot(face.x - eyes.x, face.z - eyes.z));
    const pull = 1 - Math.exp(-13 * dt);
    input.yaw += wrap(yaw - input.yaw) * pull;
    input.pitch += (pitch - input.pitch) * pull;
    if (t > ATTACK_SECONDS && !attack.told) {
      attack.told = true;
      ui.caught({ seconds, fuses: quest.carried + quest.installed }, TIPS[dragged ? 'locker' : monster.cause], showTitle);
      audio.pause(1.2);
    }
  }

  /** How close the danger feels, from 0 to 1. */
  function danger() {
    if (asleep) return 0;
    const { flat, up, slabs } = apart(player, monster);
    const distance = slabs ? Infinity : Math.hypot(flat, up); // not through a floor
    const near = clamp(1 - (distance - 1.5) / (HEARTBEAT_RANGE - 1.5), 0, 1);
    const hunted = monster.state === 'chase' || monster.state === 'notice';
    return hunted ? Math.max(near, 0.55) : near;
  }

  function warn(level) {
    if (monster.state === 'chase' && !warned.chase) {
      warned = { chase: true, near: true };
      ui.hint('牠看到你了！跑出牠的視線，再躲起來', 5);
    } else if (level > 0.15 && !warned.near) {
      warned.near = true;
      ui.hint('心跳加快了……牠就在附近', 5);
    } else if (!warned.floor && !asleep && monsterView.sounds.includes('heavyStep')) {
      const { flat, up, slabs } = apart(player, monster);
      if (slabs !== 1 || flat > 7) return;
      warned.floor = true;
      ui.hint(up > 0 ? '天花板傳來腳步聲……牠在樓上' : '地板下傳來腳步聲……牠在樓下', 5);
    }
  }

  function updateHeart(dt, level) {
    const before = heart;
    heart += dt * (0.95 + 1.3 * level);
    if (input.playing && level > 0.02) {
      if (passes(before, heart)) audio.heartbeat('lub', level ** 0.8);
      if (passes(before, heart, BEAT)) audio.heartbeat('dub', level ** 0.8 * 0.7);
    }
    const beat = heart % 1;
    const pulse = Math.exp(-beat * 7) + 0.6 * Math.exp(-((beat + 1 - BEAT) % 1) * 9);
    ui.danger(input.playing ? level ** 0.7 * (0.3 + 0.7 * Math.min(1, pulse)) : 0);
  }

  const placeOf = (d) => (d.axis === 'x' ? { x: d.center, z: d.at } : { x: d.at, z: d.center });

  /** It ducks under door frames. */
  function stoop() {
    const nearest = Math.min(...things.doors.map((d) => {
      const { x, z } = placeOf(d);
      return Math.hypot(x - monster.x, z - monster.z);
    }));
    return clamp((1.1 - nearest) / 0.5, 0, 1);
  }

  function updateSound(dt, fear) {
    audio.update(dt, {
      player: {
        x: player.x,
        z: player.z,
        yaw: input.yaw,
        corridor: echoing(),
        inside: hiding?.stage === 'inside' && !attack,
        exertion: exertion(stamina),
        fear,
      },
      monster: asleep ? null : monster,
      monsterSounds: monsterView.sounds,
      doors: things.doors.map((d) => ({ ...placeOf(d), amount: d.amount, grabbed: d.grabbed, panel: panelCollider(d) })),
      lamps: power.lamps,
    });
  }

  function wakeUp(dt) {
    const { yawDegrees, pitchDegrees } = world.start;
    Object.assign(input, { yaw: yawDegrees * DEG, pitch: pitchDegrees * DEG });
    head = intro.update(dt);
    ui.eyes(head.eyes);
    if (head.says) ui.hint(head.says, 3);
    if (!intro.done) return;
    intro = null;
    head = UPRIGHT;
    ui.eyes(1);
    ui.hint(`${input.dragging ? '按住滑鼠拖曳來轉視角。' : ''}桌上有手電筒，看著它按 E`, 6);
  }

  function escape() {
    quest = { ...quest, escaped: true };
    mode = 'ending';
    input.stop();
    ui.hideHud();
    monsterView.root.visible = false;
    ending = createEnding({
      from: { x: player.x, z: player.z, yaw: input.yaw, pitch: input.pitch },
      lampCount: power.lamps.length,
      on: {
        step: () => audio.footstep(false),
        stand() {
          Object.assign(monster, { x: FAR_END.x, z: FAR_END.z, facing: -FAR_END.facing, head: 0, speed: 0, state: 'patrol', peer: null });
          monsterView.reset();
          monsterView.root.visible = true;
          power.redrawShadows();
        },
        lamp: (i, quiet) => !quiet && audio.event('snap', { ...power.lamps[i], y: 2.9 }),
        gate(quiet) {
          quest = { ...quest, gateOpen: false };
          if (!quiet) audio.event('gate', GATE);
        },
        bird: (quiet) => !quiet && audio.event('bird', { x: 24 + Math.random() * 6, y: 5, z: (Math.random() - 0.5) * 16 }),
        done() {
          ui.escaped({ seconds, ...counts });
          audio.pause(7);
        },
      },
    });
  }

  /** The start screen and the ending: nobody plays, the camera follows a script. */
  function stepScene(dt, time) {
    if (mode === 'title') {
      if (title.update(dt, time)) power.redrawShadows();
    } else {
      const view = ending.update(dt);
      Object.assign(player, { x: view.x, z: view.z });
      camera.position.set(view.x, view.y, view.z);
      camera.rotation.set(view.pitch, view.yaw, 0);
      power.show(view.levels, true);
      outside.dawn(view.morning);
      lookAround(view, true);
      const gateMoved = things.update(dt, quest, []);
      if (monsterView.root.visible && monsterView.update(dt, monster, time)) power.redrawShadows();
      if (gateMoved) {
        night.redrawShadows();
        power.redrawShadows();
      }
      audio.update(dt, {
        player: { x: view.x, z: view.z, yaw: view.yaw, corridor: false, inside: false, outside: true, exertion: 0, fear: 0 },
        monster: null,
        monsterSounds: [],
        doors: [],
        lamps: power.lamps,
      });
    }
    outside.follow(camera.position);
    ui.danger(0);
    night.update(dt, 0);
    flashlight.update(dt, 0, 0, 0, true, true);
  }

  function step(dt, time) {
    if (mode !== 'play') {
      stepScene(dt, time);
      return;
    }
    let shadowsMoved = false;
    if (input.playing || attack) {
      const bodies = [player];
      if (!asleep) bodies.push({ x: monster.x, z: monster.z, radius: MONSTER_RADIUS });
      shadowsMoved = things.update(dt, quest, bodies);
      power.update(dt);
    }
    if (input.playing && intro) wakeUp(dt);
    else if (input.playing) {
      seconds += dt;
      if (hiding) hide(dt);
      else walk(dt);
      if (quest.hasFlashlight) {
        const wasLit = battery.on;
        battery = drain(battery, dt);
        if (wasLit && !battery.on && battery.charge <= 0) ui.hint('手電筒沒電了');
      }
      moveMonster(dt);
    }
    if (attack) struggle(dt);
    if (!asleep && (input.playing || attack)) {
      const grab = attack ? smooth(clamp(attack.t / 0.45, 0, 1)) : 0;
      const moved = monsterView.update(dt, monster, time, { grab, stoop: attack ? 0 : stoop() });
      if (moved && monsterView.root.visible) shadowsMoved = true;
    }
    lookAround(player);
    monsterView.root.visible = !asleep && world.shows(monster);
    if (shadowsMoved) {
      night.redrawShadows();
      if (power.on) power.redrawShadows();
    }

    const fear = danger();
    if (input.playing && !intro) {
      warn(fear);
      haunt(dt, fear);
    }
    updateHeart(dt, fear);
    if (input.playing || attack) updateSound(dt, fear);

    const shake = attack ? 0.02 * Math.exp(-attack.t * 1.5) : 0;
    const bobX = Math.sin(player.stride) * 0.018 * player.sway;
    const bobY = Math.sin(player.stride * 2) * 0.022 * player.sway + (hiding ? Math.sin(time * 2.4) * 0.004 : 0);
    camera.rotation.set(input.pitch + head.pitch + Math.sin(time * 61) * shake, input.yaw + Math.sin(time * 47) * shake, head.roll);
    const { x, y, z } = toWorld(player);
    camera.position.set(x + Math.cos(input.yaw) * bobX, y + EYE_HEIGHT + bobY - head.down, z - Math.sin(input.yaw) * bobX);
    outside.follow(camera.position);
    let level = brightness(battery, time);
    // Its presence disturbs the flashlight.
    if (fear > 0.35 && Math.sin(time * 37) * Math.sin(time * 11.3) * Math.sin(time * 5.1) > 0.75 - 0.4 * fear) level *= 0.3;
    const stowed = Boolean(attack) || (hiding && (hiding.stage !== 'in' || hiding.t > 0.45));
    flashlight.update(dt, level, bobX, bobY, quest.hasFlashlight, stowed);
    if (attack) {
      // Enough light to make out what has got hold of you, even with the flashlight off.
      flashlight.spill.position.copy(camera.position);
      flashlight.spill.position.y -= 0.35;
      flashlight.spill.intensity = Math.max(flashlight.spill.intensity, 1.1);
    }
    // Just enough moonlight on its face to see it through the slits.
    const peered = hiding?.stage === 'inside' && monster.peer === hiding.locker && !attack;
    peerGlow += ((peered ? 1 : 0) - peerGlow) * (1 - Math.exp(-1.6 * dt));
    if (hiding && !attack && peerGlow > 0.01) {
      const { inside, facing } = hiding.locker;
      flashlight.spill.position.copy(toWorld({ x: inside.x + Math.sin(facing) * 0.5, y: 1.2, z: inside.z + Math.cos(facing) * 0.5 }));
      flashlight.spill.intensity = 0.55 * peerGlow;
    }
    night.update(dt, quest.hasFlashlight ? level : 0);

    if (input.playing && !intro) {
      target = findLookedAt();
      things.highlight(target);
      const staredAt = target?.kind === 'leave' && monster.peer === hiding.locker; // nothing in front of its face
      ui.prompt(target && !staredAt ? PROMPTS[target.kind](target) : '');
      if (quest.gateOpen && player.x > OUTSIDE_X) escape();
    }
    ui.status(battery, quest, floorOf(player));
  }

  newGame();
  things.update(0, quest, [player]);
  monsterView.update(0, monster, 0);
  // Everything goes to the graphics card now, so that nothing stutters later.
  world.showAll();
  outside.dawn(0);
  scene.traverse(({ material }) => [material].flat().forEach((m) => [m?.map, m?.normalMap].forEach((t) => t && renderer.initTexture(t))));
  power.warmUp(renderer, camera);
  showTitle();

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    step(dt, now / 1000);
    renderer.render(scene, camera);
  });
  ui.ready();

  if (import.meta.env.DEV) {
    // For checking the game from the browser console.
    window.__game = {
      THREE, renderer, scene, camera, input, things, world, outside, step, monsterView, night, power, nav, audio,
      get player() { return player; },
      get monster() { return monster; },
      get state() { return { mode, intro: Boolean(intro), counts, stamina, battery, quest, seconds, hiding, attack, target: target?.kind }; },
      setBattery: (charge, on = true) => (battery = { charge, on }),
      setQuest: (change) => (quest = { ...quest, ...change }),
      sleep(value) {
        asleep = value;
        monsterView.root.visible = !asleep;
      },
      showTitle, title,
    };
  }
}

main().catch(ui.failed);
