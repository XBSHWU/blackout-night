import * as THREE from 'three';
import { textTexture } from './world.js';
import { SHEET, STOREY } from '../logic/floors.js';

// Three of the five lamps in each corridor still work, one of them badly. Only the storey the player
// is on is really lit: the lamps move along.
const LAMPS = [
  { x: -12, delay: 0.5, faulty: false },
  { x: 0, delay: 1.1, faulty: true },
  { x: 12, delay: 1.9, faulty: false },
];
const LAMP_STRENGTH = 16;

function lampLevel(lamp, time) {
  const t = time - lamp.delay;
  if (t < 0) return 0;
  // Tubes stutter before they catch.
  if (t < 1.1) return Math.sin(t * 41) * Math.sin(t * 17) > 0.15 ? 0.7 : 0.04;
  if (lamp.faulty) return Math.sin(t * 31) * Math.sin(t * 2.3) * Math.sin(t * 0.9) > 0.35 ? 0.08 : 0.8;
  return 1;
}

/** Corridor lamps and the exit sign, dark until the fuse box is switched on. */
export function createPower(scene) {
  const lights = new THREE.Group();
  const tubeShape = new THREE.CylinderGeometry(0.02, 0.02, 1.18, 10).rotateZ(Math.PI / 2);
  const lamps = LAMPS.map((lamp) => {
    const light = new THREE.SpotLight(0xe4f0e2, 0, 11, 1.2, 0.6, 1.6);
    light.position.set(lamp.x, 2.84, 0);
    light.target.position.set(lamp.x, 0, 0);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.normalBias = 0.03;
    light.shadow.camera.near = 0.1;
    // Only doors can change these shadows, see redrawShadows.
    light.shadow.autoUpdate = false;
    const glow = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const z of [-0.06, 0.06]) {
      const tube = new THREE.Mesh(tubeShape, glow);
      tube.position.set(lamp.x, 2.925, z);
      lights.add(tube);
    }
    lights.add(light, light.target);
    return { ...lamp, light, glow };
  });
  const exitGlow = new THREE.PointLight(0x4dff9a, 1.2, 4, 2);
  exitGlow.position.set(14.9, 2.4, 0);
  lights.add(exitGlow);
  scene.add(lights);

  const texture = textTexture(256, 112, (ctx, w, h) => {
    ctx.fillStyle = '#0d5c33';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e9fff2';
    ctx.font = '600 72px "Microsoft JhengHei", "PingFang TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('出口', w / 2, h / 2 + 4);
  });
  const face = new THREE.MeshStandardMaterial({
    map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x1b2620 });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.55), [edge, face, edge, edge, edge, edge]);
  sign.position.set(15.26, 2.56, 0);
  scene.add(sign);

  let on = false;
  let since = 0;
  let floor = 0;
  function light(levels, sign) {
    lamps.forEach((lamp, i) => {
      const level = levels[i];
      lamp.light.intensity = LAMP_STRENGTH * level;
      lamp.glow.color.setRGB(0.9 * level + 0.1, 1.0 * level + 0.1, 0.92 * level + 0.1);
    });
    face.emissiveIntensity = sign ? 1.3 : 0;
    exitGlow.intensity = sign && floor === 0 ? 1.2 : 0;
  }
  const redrawShadows = () => lamps.forEach(({ light }) => (light.shadow.needsUpdate = true));

  return {
    get on() {
      return on;
    },
    redrawShadows,
    /** Takes the lamps to another storey. */
    moveTo(next) {
      if (next === floor) return;
      floor = next;
      lights.position.y = floor * STOREY;
      redrawShadows();
    },
    /** Where the lamps are on the plan and how bright they burn (0 to 1), for their buzzing. */
    get lamps() {
      return lamps.map((lamp) => ({ x: lamp.x, z: floor * SHEET, level: on ? lamp.light.intensity / LAMP_STRENGTH : 0 }));
    },
    /** Draws one frame with everything lit, so switching on later does not make the game stutter. */
    warmUp(renderer, camera) {
      lights.visible = true;
      redrawShadows();
      renderer.render(scene, camera);
      lights.visible = false;
    },
    /** For the start screen and the ending: sets every lamp by hand (0 to 1). null puts them all out. */
    show(levels, sign = false) {
      lights.visible = levels !== null;
      light(levels ?? lamps.map(() => 0), sign);
    },
    reset() {
      on = false;
      lights.visible = false;
      face.emissiveIntensity = 0;
    },
    switchOn() {
      on = true;
      since = 0;
      lights.visible = true;
      redrawShadows();
    },
    update(dt) {
      if (!on) return;
      since += dt;
      light(lamps.map((lamp) => lampLevel(lamp, since)), since > 0.2);
    },
  };
}
