import * as THREE from 'three';
import { passes } from '../logic/hearing.js';
import { toWorld } from '../logic/floors.js';

// Moves the bones of the monster. All angles are given in the model's own axes (x to its left,
// y up, z forward), so a positive turn around x bends forward whatever way a bone points.

const HIP_STANDING = 1.075;
const HIP_WALKING = 1.0; // bent knees leave room for long steps
const ANKLE_HEIGHT = 0.08;
const DOOR_STOOP = 0.2;
const LIMP = 0.05; // part of a step by which the left foot is out of time
const SIDES = [['L', 1], ['R', -1]];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

/** Where a foot is in its step: `z` from 0.5 (front) to -0.5 (back), `lift` from 0 to 1. */
function footCycle(phase, stance) {
  const p = phase - Math.floor(phase);
  if (p < stance) return { z: 0.5 - p / stance, lift: 0, toe: 0 };
  const t = (p - stance) / (1 - stance);
  return { z: smooth(t) - 0.5, lift: Math.sin(Math.PI * t), toe: Math.sin(Math.PI * Math.min(1, t * 1.4)) };
}

export function createMonsterView(scene, model, solids) {
  const bones = {};
  let skin = null;
  model.traverse((node) => {
    if (node.isBone) bones[node.name] = { node };
    if (node.isSkinnedMesh) skin = node;
  });
  skin.castShadow = true;
  skin.receiveShadow = true;
  skin.frustumCulled = false; // its reach changes with the pose
  const root = new THREE.Group();
  root.add(model);
  scene.add(root);

  // The pose it was modelled in, relative to the model.
  model.updateMatrixWorld(true);
  const toModel = root.matrixWorld.clone().invert();
  for (const bone of Object.values(bones)) {
    const matrix = toModel.clone().multiply(bone.node.matrixWorld);
    bone.place = new THREE.Vector3().setFromMatrixPosition(matrix);
    bone.rest = new THREE.Quaternion().setFromRotationMatrix(matrix);
  }
  for (const bone of Object.values(bones)) {
    bone.parentInverse = (bones[bone.node.parent.name]?.rest.clone() ?? new THREE.Quaternion()).invert();
  }
  const hipsHome = bones.hips.node.position.clone();
  const thigh = bones.thighL.place.distanceTo(bones.shinL.place);
  const shin = bones.shinL.place.distanceTo(bones.footL.place);

  const euler = new THREE.Euler();
  const turn = new THREE.Quaternion();
  function pose(name, x, y = 0, z = 0) {
    const bone = bones[name];
    turn.setFromEuler(euler.set(x, y, z, 'YXZ'));
    bone.node.quaternion.copy(bone.parentInverse).multiply(turn).multiply(bone.rest);
  }

  // Light and glances end on this instead of on thousands of moving triangles.
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 2, 8), new THREE.MeshBasicMaterial());
  proxy.visible = false;
  scene.add(proxy);
  solids.push(proxy);

  let phase = 0;
  let twitch = 0;
  let nextTwitch = 3;
  const s = { walk: 0, chase: 0, notice: 0, grab: 0, stoop: 0, peer: 0, headTilt: 0 }; // blended states
  const last = { x: NaN, z: NaN }; // in the world, where the storeys do not lie side by side
  const headPoint = new THREE.Vector3();
  let sounds = []; // what its body did in the last step

  return {
    root,
    skin,
    /** Names of the sounds its body made in the last update: heavyStep, drag, crack. */
    get sounds() {
      return sounds;
    },
    reset() {
      Object.assign(s, { walk: 0, chase: 0, notice: 0, grab: 0, stoop: 0, peer: 0, headTilt: 0 });
      last.x = NaN;
    },

    /** Middle of the face in the world. */
    face() {
      return bones.head.node.localToWorld(headPoint.set(0, 0.14, 0));
    },

    /** `grab` from 0 to 1 is the attack; `stoop` from 0 to 1 how much it ducks under a door frame. */
    update(dt, m, time, { grab = 0, stoop = 0, aimHeight = 1.65 } = {}) {
      sounds = [];
      const { x, y, z } = toWorld(m);
      const moved = Number.isNaN(last.x) ? 0 : Math.hypot(x - last.x, z - last.z);
      Object.assign(last, { x, z });
      const ease = (key, goal, rate) => (s[key] += (goal - s[key]) * (1 - Math.exp(-rate * dt)));
      ease('walk', clamp(m.speed / 0.6, 0, 1), 7);
      ease('chase', m.state === 'chase' ? 1 : 0, 5);
      ease('notice', m.state === 'notice' ? 1 : 0, 9);
      ease('stoop', stoop, 6);
      ease('peer', m.peer ? 1 : 0, 2.6);
      s.grab = grab;
      // Now and then the head jerks to one side and stays there for a while.
      nextTwitch -= dt;
      if (nextTwitch < 0) {
        nextTwitch = m.state === 'chase' ? 0.5 + Math.random() * 0.8 : 2 + Math.random() * 5;
        const before = twitch;
        twitch = (Math.random() - 0.5) * (m.listening > 0 || m.state === 'notice' ? 1.3 : 0.6);
        if (Math.abs(twitch - before) > 0.3) sounds.push('crack');
      }
      ease('headTilt', twitch, 16);

      const cycle = mix(1.25, 2.1, s.chase);
      const phaseBefore = phase;
      phase += moved / cycle;
      const stance = mix(0.62, 0.52, s.chase);
      if (s.walk > 0.2) {
        // The feet touch the floor at these points of footCycle; the left one is dragged there.
        if (passes(phaseBefore, phase, -LIMP) || passes(phaseBefore, phase, 0.5)) sounds.push('heavyStep');
        if (s.chase < 0.5 && passes(phaseBefore, phase, stance - LIMP)) sounds.push('drag');
      }
      const a = phase * Math.PI * 2;
      const breath = Math.sin(time * mix(1.6, 5, Math.max(s.chase, s.notice)));

      root.position.set(x, y, z);
      root.rotation.y = m.facing;
      proxy.position.set(x, y + 1, z);

      // Hips: lower when running or ducking, rolling a little with every step.
      const bob = Math.cos(a * 2) * 0.022 * s.walk;
      const height = mix(HIP_STANDING, HIP_WALKING, s.walk) - 0.05 * s.chase - DOOR_STOOP * s.stoop - 0.1 * s.grab - 0.3 * s.peer + bob;
      const swayX = Math.sin(a) * 0.03 * s.walk;
      bones.hips.node.position.set(hipsHome.x + swayX, hipsHome.y - bones.hips.place.y + height + 0.02, hipsHome.z);
      const hipTurn = Math.sin(a) * 0.12 * s.walk;
      pose('hips', 0, hipTurn, 0);

      // Back: hunched, more so when it runs, ducks or reaches for the player.
      const lean = 0.2 + 0.3 * s.chase + 0.42 * s.stoop + 0.28 * s.grab + 0.44 * s.peer - 0.12 * s.notice + 0.012 * breath;
      pose('spine', lean * 0.5, -hipTurn, Math.sin(a) * 0.03 * s.walk);
      pose('chest', lean * 0.5 + 0.02 * breath, -Math.sin(a) * 0.16 * s.walk, 0);
      pose('neck', 0.38 + 0.1 * s.stoop - 0.25 * s.notice, m.head * 0.4, 0);
      // The head stays upright and turns to what it looks at.
      const pitch = grab > 0 ? clamp((1.95 - aimHeight) * 0.5, -0.4, 0.5) : 0.06;
      const level = -(lean + 0.38 + 0.1 * s.stoop - 0.25 * s.notice) + pitch;
      pose('head', level, m.head * 0.6, s.headTilt + 0.04 * Math.sin(time * 0.7));

      for (const [tag, side] of SIDES) {
        const own = side > 0 ? 0 : 0.5;
        // One leg drags: it is lifted less and later.
        const foot = footCycle(phase + own + (side > 0 ? LIMP : 0), stance);
        const amount = s.walk;
        const stride = cycle * stance * 0.94;
        const z = foot.z * stride * amount + (side > 0 ? 0.05 : -0.06) * (1 - amount);
        const lift = foot.lift * mix(side > 0 ? 0.06 : 0.11, 0.2, s.chase) * amount;
        const down = height - ANKLE_HEIGHT - lift - foot.toe * 0.03 * amount;
        const reach = clamp(Math.hypot(z, down), 0.3, (thigh + shin) * 0.999);
        const swing = Math.atan2(z, down);
        const knee = Math.PI - Math.acos(clamp((thigh ** 2 + shin ** 2 - reach ** 2) / (2 * thigh * shin), -1, 1));
        const lead = Math.acos(clamp((thigh ** 2 + reach ** 2 - shin ** 2) / (2 * thigh * reach), -1, 1));
        const up = -(swing + lead);
        pose(`thigh${tag}`, up, -hipTurn, side * 0.02);
        pose(`shin${tag}`, knee);
        pose(`foot${tag}`, -(up + knee) + foot.toe * 0.55 * amount);

        // Arms hang from the bent back and swing against the legs; in a chase they reach out.
        const beat = Math.sin(a + (side > 0 ? 0 : Math.PI));
        const hang = -lean - 0.08 + beat * 0.2 * s.walk;
        const chasing = -lean - 1.0 + beat * 0.28;
        const grabbing = -lean - 1.62;
        // Looking into a locker, it leans on it with both hands.
        const raised = mix(mix(mix(hang, chasing, s.chase), grabbing, s.grab), -lean - 1.35, s.peer) - 0.25 * s.notice;
        const spread = 0.05 + 0.1 * s.notice + 0.08 * s.chase + 0.1 * s.grab + 0.16 * s.peer;
        pose(`upperarm${tag}`, raised, 0, side * spread);
        const bend = mix(mix(-0.22 - Math.max(0, -beat) * 0.15 * s.walk, -0.62, s.chase), -0.22, s.grab) - 0.35 * s.notice - 0.9 * s.peer;
        pose(`forearm${tag}`, bend, 0, -side * (0.1 + 0.18 * s.chase + 0.3 * s.grab));
        pose(`hand${tag}`, mix(0.18, -0.5, Math.max(s.chase, s.grab)) + 0.05 * Math.sin(time * 2.1 + side), 0, 0);
        const claw = 0.28 + 0.12 * Math.sin(time * 1.7 + side * 2) + 0.35 * s.notice;
        pose(`fingers${tag}`, mix(-claw, 0.15 - 0.5 * s.grab, s.chase), 0, 0);
      }
      root.updateMatrixWorld(true);
      return moved > 0.0005 || s.walk > 0.02 || grab > 0;
    },
  };
}
