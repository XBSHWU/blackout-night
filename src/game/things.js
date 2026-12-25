import * as THREE from 'three';
import school from '../data/school.js';
import { FUSE_SPOTS, BATTERY_SPOTS, FLASHLIGHT_SPOT } from '../data/spots.js';
import { gateCollider } from '../logic/collision.js';
import { createLockers, HATCH_X } from '../logic/lockers.js';
import { createDoors, updateDoor, panelPosition, panelCollider, doorwayArea } from '../logic/doors.js';
import { floorOf, FLOORS } from '../logic/floors.js';
import { pickOnEachFloor, FUSES, BATTERIES_PER_FLOOR } from '../logic/quest.js';

const FUSE_BOX = { x: -15.2, y: 1, z: 0 };
const LEVER_OFF = 2.6;
const LEVER_ON = 0.45;
const GATE_SECONDS = 1.6;
const GATE_ANGLE = 1.75;
const HATCH_ANGLE = 1.9;

const upright = (r, minY, maxY) => ({ min: [r.minX, minY, r.minZ], max: [r.maxX, maxY, r.maxZ] });
const around = (p, d) => ({ min: [p.x - d, p.y - d, p.z - d], max: [p.x + d, p.y + d, p.z + d] });

function spawn(part) {
  const object = part.clone(true);
  object.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = node.material.name !== 'glass';
    node.receiveShadow = true;
  });
  return object;
}

/** Something small that lies flat and lights up a little while the player looks at it. */
function createItem(parent, part, length, radius) {
  const object = new THREE.Group();
  const model = spawn(part);
  model.position.y = -length / 2;
  object.add(model);
  const materials = [];
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.material = node.material.clone();
    node.material.emissive.set(0xffc27a);
    node.material.emissiveIntensity = 0;
    materials.push(node.material);
  });
  parent.add(object);
  return {
    object,
    lieAt(spot) {
      object.position.set(spot.x, spot.y + radius, spot.z);
      object.rotation.set(Math.PI / 2, Math.random() * Math.PI * 2, 0, 'YXZ');
      object.visible = true;
    },
    glow: (on) => materials.forEach((m) => (m.emissiveIntensity = on ? 0.22 : 0)),
  };
}

/**
 * Everything that moves or can be used: doors, lockers, gate, items and the inside of the fuse box.
 * All places are on the plan, see floors.js; the storeys of the world put them where they belong.
 */
export function createThings({ parts, storeys, props }) {
  /** Puts something on its storey. */
  function add(object, place, solid = true) {
    const storey = storeys[floorOf(place)];
    storey.contents.add(object);
    if (solid) object.traverse((node) => node.isMesh && storey.solids.push(node));
  }

  let doors = createDoors(school);
  const panels = doors.map((door) => {
    const panel = spawn(parts.door);
    panel.rotation.y = door.axis === 'x' ? 0 : Math.PI / 2;
    add(panel, panelPosition(door));
    return panel;
  });

  const lockers = createLockers(props);
  const hatches = lockers.map((locker) => {
    const body = new THREE.Group();
    body.position.set(locker.x, 0, locker.z);
    body.rotation.y = locker.facing;
    const hinge = new THREE.Group();
    hinge.position.set(HATCH_X + 0.21, 0, 0.265);
    const hatch = spawn(parts.lockerdoor);
    hatch.position.x = -0.21;
    hinge.add(hatch);
    body.add(hinge);
    add(body, locker);
    return hinge;
  });
  const lockerArea = (l) => ({ min: [l.x - 0.34, 0.1, l.z - 0.34], max: [l.x + 0.34, 2, l.z + 0.34] });

  const gateRect = gateCollider(school);
  const gateX = (gateRect.minX + gateRect.maxX) / 2;
  const leaves = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(gateX, 0, side);
    const leaf = spawn(parts.gateleaf);
    leaf.position.z = -side * 0.5;
    leaf.rotation.y = -Math.PI / 2;
    leaf.scale.x = -side; // the second half is a mirror image
    hinge.add(leaf);
    add(hinge, { x: gateX, z: side });
    return { hinge, side };
  });

  const fuses = storeys.map(({ contents }) => createItem(contents, parts.fuse, 0.19, 0.022));
  const batteries = Array.from({ length: FLOORS * BATTERIES_PER_FLOOR }, (_, i) =>
    createItem(storeys[Math.floor(i / BATTERIES_PER_FLOOR)].contents, parts.battery, 0.105, 0.0225));

  const box = new THREE.Group();
  box.position.set(FUSE_BOX.x, FUSE_BOX.y, FUSE_BOX.z);
  box.rotation.y = Math.PI / 2;
  const slots = [-0.18, 0, 0.18].map((x) => {
    const fuse = spawn(parts.fuse);
    fuse.position.set(x, 0.445, -0.04);
    box.add(fuse);
    return fuse;
  });
  const lever = spawn(parts.lever);
  lever.position.set(0, 0.2, -0.035);
  box.add(lever);
  add(box, FUSE_BOX, false);

  let gateAmount = 0;
  const fuseBoxArea = {
    min: [FUSE_BOX.x - 0.12, FUSE_BOX.y, FUSE_BOX.z - 0.37],
    max: [FUSE_BOX.x + 0.12, FUSE_BOX.y + 1, FUSE_BOX.z + 0.37],
  };

  return {
    fuses,
    batteries,
    lockers,
    get doors() {
      return doors;
    },

    reset() {
      doors = createDoors(school);
      gateAmount = 0;
      lockers.forEach((l) => (l.hatch = 0));
      lever.rotation.x = LEVER_OFF;
      pickOnEachFloor(FUSE_SPOTS, 1).forEach((spot, i) => fuses[i].lieAt(spot));
      pickOnEachFloor(BATTERY_SPOTS, BATTERIES_PER_FLOOR).forEach((spot, i) => batteries[i].lieAt(spot));
    },

    /** Moves everything one step. Returns true if shadows cast by doors have changed. */
    update(dt, quest, bodies) {
      let moved = false;
      doors.forEach((door, i) => {
        if (updateDoor(door, dt, bodies)) moved = true;
        const p = panelPosition(door);
        panels[i].position.set(p.x, 0.005, p.z);
      });
      hatches.forEach((hinge, i) => {
        const angle = lockers[i].hatch * HATCH_ANGLE;
        if (hinge.rotation.y !== angle) moved = true;
        hinge.rotation.y = angle;
      });
      const gateGoal = quest.gateOpen ? 1 : 0;
      if (gateAmount !== gateGoal) {
        const change = Math.min(Math.abs(gateGoal - gateAmount), dt / GATE_SECONDS);
        gateAmount += Math.sign(gateGoal - gateAmount) * change;
        moved = true;
      }
      const swing = gateAmount * gateAmount * (3 - 2 * gateAmount) * GATE_ANGLE;
      for (const { hinge, side } of leaves) hinge.rotation.y = -side * swing;
      slots.forEach((fuse, i) => (fuse.visible = i < quest.installed));
      const goal = quest.power ? LEVER_ON : LEVER_OFF;
      lever.rotation.x += (goal - lever.rotation.x) * (1 - Math.exp(-16 * dt));
      return moved;
    },

    colliders() {
      const closed = doors.map((door) => panelCollider(door));
      if (gateAmount < 0.6) closed.push(gateRect);
      return closed;
    },

    /** What can be used right now. The boxes are on the plan, with heights above the floor. */
    targets(quest) {
      const list = [];
      const item = (kind, thing) =>
        thing.object.visible && list.push({ kind, thing, priority: 0, box: around(thing.object.position, 0.12) });
      if (!quest.hasFlashlight) list.push({ kind: 'flashlight', priority: 0, box: around(FLASHLIGHT_SPOT, 0.16) });
      fuses.forEach((f) => item('fuse', f));
      batteries.forEach((b) => item('battery', b));
      if (!quest.power) list.push({ kind: 'fusebox', priority: 1, box: fuseBoxArea });
      if (!quest.gateOpen) list.push({ kind: 'gate', priority: 1, box: upright(gateRect, 0, 2.3) });
      for (const locker of lockers) list.push({ kind: 'locker', locker, priority: 2, box: lockerArea(locker) });
      for (const door of doors) {
        list.push({ kind: 'door', door, priority: 2, box: upright(doorwayArea(door), 0, door.top) });
        list.push({ kind: 'door', door, priority: 2, box: upright(panelCollider(door), 0, door.top) });
      }
      return list;
    },

    highlight(target) {
      for (const thing of [...fuses, ...batteries]) thing.glow(target?.thing === thing);
    },
  };
}
