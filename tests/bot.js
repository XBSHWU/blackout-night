// A player that finishes the game by itself, for checking that it can be completed.
// In the browser console while the dev server runs and the game has been started:
//   const { playThrough } = await import('/tests/bot.js'); playThrough()
// It walks, looks and presses E through the same input as a person, only faster.
import school, { roomAt } from '../src/data/school.js';
import models from '../src/data/models.json';
import { createProps } from '../src/data/props.js';
import { FLASHLIGHT_SPOT } from '../src/data/spots.js';
import { wallColliders, gateCollider, propColliders, isFree } from '../src/logic/collision.js';
import { changeSheet, floorOf, stairColliders, toWorld } from '../src/logic/floors.js';

const CELL = 0.1;
const solid = [...wallColliders(school), ...stairColliders(), gateCollider(school), ...propColliders(createProps(), models)];
const key = (code, type = 'keydown') =>
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));

const solidOn = [0, 1, 2].map((floor) => solid.filter((r) => floorOf({ z: (r.minZ + r.maxZ) / 2 }) === floor));

function route(from, to, arrive) {
  const room = roomAt(to); // being close on the other side of a wall does not count
  const start = [Math.round(from.x / CELL), Math.round(from.z / CELL)];
  const id = ([i, j]) => `${i},${j}`;
  const previous = new Map([[id(start), null]]);
  let layer = [start];
  while (layer.length) {
    const next = [];
    for (const cell of layer) {
      const [x, z] = [cell[0] * CELL, cell[1] * CELL];
      if (Math.hypot(x - to.x, z - to.z) <= arrive && roomAt({ x, z }) === room) {
        const path = [];
        for (let c = cell; c; c = previous.get(id(c))) path.unshift({ x: c[0] * CELL, z: c[1] * CELL });
        return path;
      }
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const p = changeSheet({ x, z }, { x: x + a * CELL, z: z + b * CELL });
        const c = [Math.round(p.x / CELL), Math.round(p.z / CELL)];
        if (previous.has(id(c)) || !isFree(c[0] * CELL, c[1] * CELL, 0.33, solidOn[floorOf(p)])) continue;
        previous.set(id(c), cell);
        next.push(c);
      }
    }
    layer = next;
  }
  throw new Error(`no way to ${to.x}, ${to.z}`);
}

/** `monster: false` sends it to sleep, to check only the way through the game. */
export function playThrough({ until = () => false, monster = false } = {}) {
  const g = window.__game;
  g.sleep(!monster);
  const log = [];
  let clock = 0;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) g.step(1 / 60, (clock += 1 / 60));
    if (g.state.attack) throw new Error(`caught after ${g.state.seconds.toFixed(0)} s`);
  };
  const lookAt = (x, y, z) => {
    const [from, to] = [toWorld(g.player), toWorld({ x, y, z })];
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    g.input.yaw = Math.atan2(-dx, -dz);
    g.input.pitch = Math.atan2(to.y - from.y - 1.65, Math.hypot(dx, dz));
  };
  const use = (x, y, z, kind) => {
    lookAt(x, y, z);
    tick(2);
    if (g.state.target !== kind) throw new Error(`looking at ${g.state.target} instead of ${kind} at ${x}, ${z}`);
    key('KeyE');
    tick(2);
  };
  const openDoor = () => {
    const closed = g.things.doors.filter((d) => !d.opening).map((d) => {
      const [x, z] = d.axis === 'x' ? [d.center, d.at] : [d.at, d.center];
      return { d, x, z, distance: Math.hypot(x - g.player.x, z - g.player.z) };
    }).sort((a, b) => a.distance - b.distance)[0];
    if (!closed || closed.distance > 1.6) throw new Error(`stuck at ${g.player.x.toFixed(2)}, ${g.player.z.toFixed(2)}`);
    use(closed.x, 1.2, closed.z, 'door');
    tick(60);
    log.push('opened a door');
  };
  const goTo = (to, arrive) => {
    for (const p of route(g.player, to, arrive)) {
      let last = Infinity;
      let still = 0;
      for (;;) {
        const [here, there] = [toWorld(g.player), toWorld(p)];
        const distance = Math.hypot(there.x - here.x, there.z - here.z);
        if (distance < 0.09) break;
        still = distance > last - 0.002 ? still + 1 : 0;
        last = distance;
        if (still > 25) {
          key('KeyW', 'keyup');
          openDoor();
          still = 0;
          last = Infinity;
        }
        lookAt(p.x, 1.65, p.z);
        key('KeyW');
        tick();
      }
    }
    key('KeyW', 'keyup');
    tick(12);
  };

  key('KeyE'); // no need to wake up slowly
  tick(2);
  use(FLASHLIGHT_SPOT.x, FLASHLIGHT_SPOT.y, FLASHLIGHT_SPOT.z, 'flashlight');
  log.push('took the flashlight');
  for (const fuse of [...g.things.fuses].reverse()) { // from the top floor down
    const p = fuse.object.position;
    goTo(p, 0.95);
    use(p.x, p.y, p.z, 'fuse');
    log.push(`fuse in ${roomAt(p).name} on floor ${floorOf(p) + 1} after ${Math.round(g.state.seconds)} s`);
    if (until(g.state)) return { log, ...g.state };
  }
  goTo({ x: 14.8, z: 0 }, 0.3);
  use(15.4, 1.2, 0, 'gate');
  log.push(`gate without power: open=${g.state.quest.gateOpen}`);
  goTo({ x: -14.6, z: 0 }, 0.3);
  use(-15.2, 1.5, 0, 'fusebox');
  log.push(`installed=${g.state.quest.installed} power=${g.state.quest.power}`);
  use(-15.2, 1.5, 0, 'fusebox');
  tick(30);
  log.push(`power=${g.state.quest.power}`);
  if (until(g.state)) return { log, ...g.state };
  goTo({ x: 14.7, z: 0 }, 0.3);
  use(15.4, 1.2, 0, 'gate');
  tick(120);
  log.push(`gate open=${g.state.quest.gateOpen}`);
  if (until(g.state)) return { log, ...g.state };
  g.input.yaw = -Math.PI / 2;
  key('KeyW');
  tick(150);
  key('KeyW', 'keyup');
  return { log, ...g.state };
}
