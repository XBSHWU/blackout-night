import { moveCircle } from './collision.js';
import { doorwayArea, panelCollider, sightBlockers } from './doors.js';
import { alongside, apart, changeSheet, floorOf, inReach, walkingDistance } from './floors.js';
import { canSee, canSeeGlow, clearLine, crossing, directionTo, noticeTime, soundDistance, wrap } from './senses.js';

// The monster's mind and body, without anything visible.
//   patrol → wanders from room to room and stops to listen
//   investigate → goes to a sound or a light and searches there
//   notice → freezes for a moment when it has made out the player
//   chase → runs after the player

export const MONSTER_RADIUS = 0.25;
export const SPEED = { patrol: 1.2, investigate: 1.9, alarm: 2.6, chase: 2.7 };
export const ARM_REACH = 1.1;

const NOTICE_SECONDS = 1.2; // the player's head start
const LOSE_SECONDS = 5;
const GRAB_DISTANCE = 0.6; // from the place in front of a locker
const LOCKER_SIGHT = 5; // from farther away it cannot make out which locker the player climbs into
const PEER_SECONDS = 3; // how long it looks through the slits of a locker while searching
const HUNCH_SECONDS = 0.8; // it still guesses right for a moment after losing sight
const SEARCH_SECONDS = 8;
const DOOR_SECONDS = 0.4; // plus the time the door takes to slide open
const DOOR_DISTANCE = 0.7;
const CALM_SECONDS = 25; // after a failed search it looks for the player elsewhere
const SUSPICIOUS = 0.45;
const GIVE_UP_SECONDS = 90; // for getting to the place of a sound, which may be two storeys away
const OTHER_STOREY = 0.12; // how much it is drawn to rooms on other storeys: it looks around on one for a while
const DRIFT_STOREY = 6; // … and how much more to the player's storey when nothing has happened for long

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** On the plan: places on different storeys are always far apart. */
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** The same across the middle of a landing, where the plan has a jump. */
const stepsTo = (a, b) => distance(a, alongside(a, b));
const inside = (r, p) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ;

/**
 * @param nav     navigation for MONSTER_RADIUS
 * @param rooms   [{ id, minX, … }]
 * @param patrol  { roomId: [{ x, z }] }
 * @param solids  everything it bumps into, except doors
 * @param walls   what blocks sound and its arms
 * @param tall    furniture it cannot look over
 * @param lockers from createLockers
 * @param safe    { room, seconds }: it does not enter this room at first
 */
export function createMonster({ nav, rooms, patrol, solids, walls, tall, lockers, start, safe, random = Math.random }) {
  const safeArea = rooms.find((r) => r.id === safe.room);
  const m = {
    x: start.x,
    z: start.z,
    facing: start.facing,
    head: 0, // where the head points, relative to the body
    speed: 0,
    state: 'patrol',
    alert: 0, // 0 unaware … 1 certain
    sees: false,
    listening: 0, // seconds left of standing still on patrol
    cause: 'sight',
    peer: null, // the locker it is looking into while searching
  };
  let clock = 0;
  let goal = null;
  let path = null;
  let pathGoal = null;
  let pathAge = 0;
  let stuck = 0;
  let doorTimer = 0;
  let calm = 0;
  let quiet = 0; // seconds since it last had a trace of the player
  let visited = [];
  let lost = 0;
  let seenAt = null;
  let lockerSeen = null; // it watched the player climb in here
  let timer = 0;
  let pace = SPEED.investigate;
  let searching = false;
  let strolled = false;
  let suspect = null; // a locker it is going to look into
  let peerLeft = 0;
  let lastHeard = -Infinity;
  let panels = [];
  let doors = [];
  let avoid = null;

  const roomOf = (p) => rooms.find((r) => inside(r, p));
  const middle = (r) => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });
  const heading = (p) => directionTo(m, alongside(m, p));

  function setGoal(p) {
    goal = nav.snap(p, avoid);
  }

  function choosePatrol(player) {
    const here = roomOf(m)?.id;
    const choices = Object.keys(patrol).filter((id) => id !== here && !(avoid && id === safe.room));
    const apartFromPlayer = floorOf(m) !== floorOf(player);
    const weights = choices.map((id) => {
      const there = middle(rooms.find((r) => r.id === id));
      const away = walkingDistance(there, player);
      let weight = visited.includes(id) ? 0.25 : 1;
      if (floorOf(there) !== floorOf(m)) weight *= OTHER_STOREY;
      if (calm > 0) weight *= Math.min(15, (away / 10) ** 3);
      else if (quiet > 40 && away < 9) weight *= 2.5; // drifts closer when nothing happens
      if (calm <= 0 && quiet > 40 && apartFromPlayer && floorOf(there) === floorOf(player)) weight *= DRIFT_STOREY;
      return weight;
    });
    let pick = random() * weights.reduce((a, b) => a + b, 0);
    const id = choices.find((_, i) => (pick -= weights[i]) <= 0) ?? choices[choices.length - 1];
    visited = [id, ...visited].slice(0, Math.floor(rooms.length / 3));
    const points = patrol[id];
    setGoal(points[Math.floor(random() * points.length)]);
  }

  function startPatrol(pause) {
    m.state = 'patrol';
    m.peer = null;
    m.listening = pause;
    goal = null;
  }

  function investigate(p, { delay = 0, speed = SPEED.investigate, cause } = {}) {
    m.state = 'investigate';
    m.peer = null;
    suspect = null;
    if (cause) m.cause = cause;
    quiet = 0;
    timer = -delay; // counts up; negative while it is still standing and listening
    pace = speed;
    searching = false;
    strolled = false;
    setGoal(p);
  }

  function noticePlayer(player) {
    m.state = 'notice';
    m.peer = null;
    m.alert = 1;
    timer = 0;
    quiet = 0;
    lost = 0;
    lockerSeen = null;
    seenAt = { x: player.x, z: player.z };
  }

  const turnTo = (angle, rate, dt) => {
    m.facing = wrap(m.facing + clamp(wrap(angle - m.facing), -rate * dt, rate * dt));
  };
  const lookTowards = (angle, dt, rate = 5) => {
    m.head += (clamp(wrap(angle), -1.25, 1.25) - m.head) * (1 - Math.exp(-rate * dt));
  };
  const lookAround = (dt) => lookTowards(Math.sin(clock * 1.3) * 1.2, dt, 3);

  /** A closed door on the next stretch of the path, or null. */
  function doorAhead() {
    let from = m;
    let left = DOOR_DISTANCE;
    for (const corner of path) {
      if (floorOf(corner) !== floorOf(from)) return null; // there are no doors on the stairs
      const length = distance(from, corner);
      const t = Math.min(1, left / Math.max(length, 1e-6));
      const to = { x: from.x + (corner.x - from.x) * t, z: from.z + (corner.z - from.z) * t };
      const door = doors.find((d) => d.amount < 0.95 && crossing(from, to, doorwayArea(d)) !== null);
      if (door) return door;
      left -= length;
      if (left <= 0) return null;
      from = corner;
    }
    return null;
  }

  /** Walks towards the goal. Returns true on arrival. */
  function walk(speed, dt) {
    pathAge += dt;
    const moved = !pathGoal || distance(goal, pathGoal) > 0.05;
    // Looking for a way across storeys takes long enough to notice, so that one is kept until it is walked.
    const old = pathAge > 2 && floorOf(goal) === floorOf(m);
    if (!path || (moved && pathAge > 0.25) || old) {
      path = nav.straight(m, goal, avoid) < Infinity ? [goal] : nav.path(m, goal, avoid);
      pathGoal = goal;
      pathAge = 0;
    }
    if (!path) return true; // nowhere to go
    while (path.length && stepsTo(m, path[0]) < 0.12) path.shift();
    if (!path.length) {
      path = null;
      return true;
    }

    const door = doorAhead();
    if (door) {
      turnTo(heading(path[0]), 6, dt);
      doorTimer += dt;
      if (doorTimer >= DOOR_SECONDS) {
        door.opening = true;
        door.grabbed = true;
      }
      return false;
    }
    doorTimer = 0;

    const towards = heading(path[0]);
    turnTo(towards, m.state === 'chase' ? 7 : 3.5, dt);
    const step = Math.min(speed * dt * Math.max(0, Math.cos(wrap(towards - m.facing))), stepsTo(m, path[0]));
    const next = moveCircle(m, Math.sin(towards) * step, Math.cos(towards) * step, MONSTER_RADIUS, [...solids, ...panels]);
    stuck = distance(m, next) < step * 0.3 ? stuck + dt : 0;
    Object.assign(m, changeSheet(m, next));
    if (stuck > 0.6) path = null;
    if (stuck > 2.5) {
      stuck = 0;
      return true;
    }
    return false;
  }

  const actions = {
    patrol(dt, player) {
      if (m.listening > 0) {
        m.listening -= dt;
        lookAround(dt);
        return;
      }
      if (!goal) choosePatrol(player);
      lookTowards(Math.sin(clock * 0.8) * 0.45, dt, 2);
      if (walk(SPEED.patrol, dt)) startPatrol(2 + random() * 2.5);
    },

    investigate(dt) {
      timer += dt;
      if (timer < 0) {
        turnTo(heading(goal), 2.5, dt);
        lookTowards(heading(goal) - m.facing, dt);
        return;
      }
      if (!searching) {
        lookTowards(0, dt);
        if (walk(pace, dt) || timer > GIVE_UP_SECONDS) {
          searching = true;
          timer = 0;
        }
        return;
      }
      if (m.peer) {
        turnTo(directionTo(m, m.peer.inside), 4, dt);
        lookTowards(0, dt);
        peerLeft -= dt;
        if (peerLeft > 0) return;
        calm = CALM_SECONDS;
        startPatrol(0);
        return;
      }
      lookAround(dt);
      if (timer > 2.6 && !strolled) {
        // Have a closer look around: in front of a locker if there is one here.
        strolled = true;
        const area = roomOf(m);
        const near = lockers.filter((l) => area && inside(area, l) && distance(l, m) < 6)
          .sort((a, b) => distance(a, m) - distance(b, m))[0];
        if (near) {
          suspect = near;
          setGoal(near.stand);
        }
      }
      if (strolled && walk(SPEED.patrol, dt) && suspect) {
        if (distance(m, suspect.stand) < GRAB_DISTANCE) {
          m.peer = suspect;
          peerLeft = PEER_SECONDS;
        }
        suspect = null;
      }
      if (timer > SEARCH_SECONDS && !m.peer) {
        calm = CALM_SECONDS;
        startPatrol(0);
      }
    },

    notice(dt, player) {
      timer += dt;
      turnTo(heading(player), 5, dt);
      lookTowards(heading(player) - m.facing, dt, 12);
      if (timer >= NOTICE_SECONDS) m.state = 'chase';
    },

    chase(dt, player) {
      quiet = 0;
      const target = lockerSeen ? lockerSeen.stand : seenAt;
      setGoal(target);
      lookTowards(heading(target) - m.facing, dt, 10);
      const arrived = walk(SPEED.chase, dt);
      if (lockerSeen) {
        turnTo(directionTo(m, lockerSeen.inside), arrived ? 8 : 0, dt);
        return player.hidden && arrived && distance(m, lockerSeen.stand) < GRAB_DISTANCE ? 'locker' : null;
      }
      if (lost > LOSE_SECONDS || (arrived && lost > HUNCH_SECONDS)) investigate(seenAt);
      return null;
    },
  };

  function sense(dt, player) {
    const blockers = [...walls, ...tall, ...sightBlockers(doors)];
    const looking = m.facing + m.head;
    // On the stairs the player may be on another sheet of the plan and still right in front of it.
    const there = inReach(m, player);
    m.sees = !player.hidden && Boolean(there) && canSee(m, looking, there, blockers);
    const aware = m.state === 'notice' || m.state === 'chase';
    if (aware) {
      m.alert = 1;
      if (m.sees) {
        lost = 0;
        if (player.entering && distance(m, player) < LOCKER_SIGHT) lockerSeen = player.entering;
      } else lost += dt;
      if (!player.hidden && !player.entering) lockerSeen = null;
      if (!player.hidden && lost < HUNCH_SECONDS) seenAt = { x: player.x, z: player.z };
      return;
    }
    if (m.sees) {
      const eager = m.state === 'investigate' ? 1.5 : 1;
      m.alert += (dt * eager) / noticeTime(distance(m, there), player.lit);
      if (m.alert >= 1) {
        if (m.state !== 'investigate' || m.cause === 'sight') m.cause = player.lit ? 'light' : 'sight';
        noticePlayer(player);
      } else if (m.alert > SUSPICIOUS && m.state === 'patrol') investigate(player, { delay: 0.8, cause: 'sight' });
      return;
    }
    m.alert = Math.max(0, m.alert - dt * 0.4);
    if (m.state === 'patrol' && player.glow && canSeeGlow(m, looking, player.glow, blockers)) {
      investigate(player.glow, { delay: 0.8, cause: 'light' });
    }
  }

  /** Something made a sound. `loudness` is the distance in metres at which it can still be heard. */
  m.hear = ({ x, z, loudness }) => {
    const muffled = loudness === Infinity ? 0 : soundDistance(m, { x, z }, [...walls, ...panels]);
    if (muffled > loudness) return;
    const { flat, up } = apart(m, { x, z });
    const away = Math.hypot(flat, up);
    const blur = Math.min(1.5, away * 0.12);
    const guess = { x: x + (random() - 0.5) * 2 * blur, z: z + (random() - 0.5) * 2 * blur };
    if (m.state === 'chase') {
      if (!m.sees && !lockerSeen) {
        seenAt = guess;
        lost = Math.min(lost, HUNCH_SECONDS + 0.1);
      }
    } else if (m.state === 'patrol' || (m.state === 'investigate' && clock - lastHeard > 0.5)) {
      const alarm = loudness === Infinity;
      const delay = alarm ? 1.5 : m.state === 'patrol' ? 0.6 : 0;
      investigate(alarm ? { x, z } : guess, { delay, speed: alarm ? SPEED.alarm : SPEED.investigate, cause: 'sound' });
      lastHeard = clock;
    }
  };

  /** Puts it somewhere else, where it stands still for `wait` seconds before it goes on with its errand. */
  m.appear = ({ x, z, facing }, wait) => {
    Object.assign(m, { x, z, facing, head: 0, speed: 0, alert: 0, peer: null });
    path = null;
    stuck = 0;
    if (m.state === 'investigate') timer = Math.min(timer, -wait);
    else m.listening = Math.max(m.listening, wait);
  };

  /**
   * Moves everything one step.
   * player: { x, z, hidden, entering (locker being climbed into), lit, glow (where its light falls) }
   * Returns null, 'caught' or 'locker' (dragged out of a locker).
   */
  m.update = (dt, { player, doors: allDoors, seconds }) => {
    clock += dt;
    calm = Math.max(0, calm - dt);
    quiet += dt;
    doors = allDoors;
    panels = doors.map((d) => panelCollider(d));
    avoid = seconds < safe.seconds ? safeArea : null;
    const before = { x: m.x, z: m.z };
    sense(dt, player);
    const result = actions[m.state](dt, player);
    const speed = dt > 0 ? stepsTo(m, before) / dt : 0;
    m.speed += (speed - m.speed) * (1 - Math.exp(-10 * dt));
    for (const door of doors) {
      const a = doorwayArea(door);
      if (door.grabbed && distance(m, middle(a)) > 1.3) door.grabbed = false;
    }
    if (result) return result;
    const near = m.state === 'chase' && !player.hidden && inReach(m, player);
    return near && distance(m, near) < ARM_REACH && clearLine(m, near, [...walls, ...sightBlockers(doors)]) ? 'caught' : null;
  };

  startPatrol(4);
  return m;
}
