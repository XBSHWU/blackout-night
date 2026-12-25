import * as THREE from 'three';
import { nearDimming } from '../logic/battery.js';
import { toWorld } from '../logic/floors.js';

const ANGLE = 0.56; // half the width of the beam
const MARGIN = 1.2; // how much wider the projected pattern is than the beam

/** The uneven pattern a cheap reflector throws: hot centre, rings, soft edge. */
function beamPattern() {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, n, n);
  const edge = ((n / 2) * Math.tan(ANGLE)) / Math.tan(ANGLE * MARGIN); // where the beam ends in the pattern
  const g = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, edge);
  for (const [at, v] of [[0, 255], [0.16, 250], [0.24, 185], [0.36, 150], [0.44, 168], [0.52, 120], [0.7, 85], [0.8, 95], [0.9, 40], [1, 0]]) {
    g.addColorStop(at, `rgb(${v}, ${v}, ${v})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Painted-on shading for the model in the hand, which would be blown out by its own beam. */
function handShading() {
  const n = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(n * 0.36, n * 0.28, 2, n * 0.5, n * 0.5, n * 0.52);
  g.addColorStop(0, '#fff3dc');
  g.addColorStop(0.35, '#a39a8b');
  g.addColorStop(1, '#25262b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const BEAM = 80;
const SPILL = 0.5;

export function createFlashlight(scene, camera, model, renderer, solids, spot) {
  // The flashlight as the player finds it, lying on a desk and still switched on.
  const rest = model.clone(true);
  const restDirection = new THREE.Vector3(spot.direction.x, spot.direction.y, spot.direction.z).normalize();
  rest.position.copy(toWorld(spot));
  rest.rotation.y = Math.atan2(restDirection.x, restDirection.z);
  rest.traverse((node) => (node.receiveShadow = true));
  scene.add(rest);

  const beam = new THREE.SpotLight(0xffe3b8, BEAM, 30, ANGLE, 0.35, 1.5);
  beam.map = beamPattern();
  beam.castShadow = true;
  beam.shadow.mapSize.set(1024, 1024);
  beam.shadow.camera.near = 0.1;
  beam.shadow.bias = -0.0005;
  beam.shadow.normalBias = 0.02;
  // The pattern must reach past the edge of the cone: light outside of it is not dimmed at all,
  // which showed up as bright slivers on close walls.
  beam.shadow.focus = MARGIN;
  // Light bounced back from whatever the beam hits. Fades out within a few steps.
  const spill = new THREE.PointLight(0xffdfb5, SPILL, 5, 2);
  scene.add(beam, beam.target, spill);

  model.rotation.y = Math.PI;
  const hand = new THREE.Group();
  hand.add(model);
  camera.add(hand);
  // Drawn last over a cleared depth buffer, so it never pokes into walls. It has to count as
  // transparent: those are drawn after everything solid, and anything transparent that came
  // after the clearing (such as the chalk writing) would show through walls.
  const matcap = handShading();
  const skins = [];
  model.traverse((node) => {
    if (!node.isMesh) return;
    const { name, color, map } = node.material;
    const base = name === 'rubber' ? new THREE.Color(0x4a4b4f) : color.clone();
    node.material = new THREE.MeshMatcapMaterial({ matcap, map, color: base, fog: false, transparent: true });
    // The part that is drawn first does the clearing.
    if (skins.length === 0) node.onBeforeRender = () => renderer.clearDepth();
    node.renderOrder = 1000 + skins.length;
    node.frustumCulled = false;
    skins.push({ material: node.material, base });
  });

  const aim = new THREE.Quaternion();
  const lag = new THREE.Quaternion();
  const direction = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  let dimming = 1;
  let ready = false;

  return {
    beam,
    spill,
    /** `held`: the player has it. `stowed`: it is out of sight for the moment. */
    update(dt, level, bobX, bobY, held, stowed) {
      hand.visible = held && !stowed;
      rest.visible = !held;
      camera.updateMatrixWorld();
      if (!ready) aim.copy(camera.quaternion);
      ready = true;
      // The hand follows the head a moment later.
      aim.slerp(camera.quaternion, 1 - Math.exp(-14 * dt));
      lag.copy(camera.quaternion).invert().multiply(aim);
      hand.position.set(0.25 + bobX * 0.5, -0.27 + bobY * 0.4, -0.52);
      hand.quaternion.copy(lag);
      for (const { material, base } of skins) material.color.copy(base).multiplyScalar(0.12 + 0.6 * level);

      if (held) {
        beam.position.set(0.14, -0.12, -0.05);
        camera.localToWorld(beam.position);
        direction.set(0, 0.015, -1).applyQuaternion(aim);
      } else {
        direction.copy(restDirection);
        beam.position.copy(rest.position).addScaledVector(direction, 0.14);
        beam.position.y += 0.035;
      }
      beam.target.position.copy(beam.position).addScaledVector(direction, 5);

      ray.set(beam.position, direction.normalize());
      ray.far = 3;
      const distance = ray.intersectObjects(solids, false)[0]?.distance ?? Infinity;
      dimming += (nearDimming(distance) - dimming) * (1 - Math.exp(-14 * dt));
      // Keep the bounced light on this side of whatever is in front.
      spill.position.copy(held ? camera.position : beam.position).addScaledVector(direction, Math.max(0, Math.min(0.4, distance - 0.5)));
      beam.intensity = BEAM * level * dimming;
      spill.intensity = SPILL * level * dimming;
    },
  };
}
