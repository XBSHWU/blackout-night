import * as THREE from 'three';
import { FLOORS, STOREY } from '../logic/floors.js';

/** Where the moon stands, seen from the building. */
export const MOON = new THREE.Vector3(-7, 11, -18).normalize();

const AMBIENT_LIT = 0.5; // eyes dazzled by the flashlight
const AMBIENT_DARK = 1.7; // eyes used to the dark: outlines only

/** Everything that still gives light when the flashlight is off: moonlight and a trace of ambient. */
export function addNight(scene) {
  scene.background = new THREE.Color(0x020305);
  scene.fog = new THREE.FogExp2(0x030507, 0.035);
  const ambient = new THREE.HemisphereLight(0x7f9bd0, 0x2a3140, AMBIENT_LIT);
  scene.add(ambient);

  const moon = new THREE.DirectionalLight(0x9db8ff, 2.4);
  moon.target.position.set(0, (FLOORS * STOREY) / 2, 0);
  moon.position.copy(MOON).multiplyScalar(32).add(moon.target.position);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.normalBias = 0.03;
  Object.assign(moon.shadow.camera, { left: -19, right: 19, top: 13, bottom: -13, near: 12, far: 52 });
  // Only doors can change what the moon reaches, see redrawShadows.
  moon.shadow.autoUpdate = false;
  moon.shadow.needsUpdate = true;
  scene.add(moon, moon.target);

  return {
    redrawShadows: () => (moon.shadow.needsUpdate = true),
    /** Eyes take a few seconds to get used to the dark, but are dazzled at once. */
    update(dt, flashlightLevel) {
      const target = AMBIENT_DARK + (AMBIENT_LIT - AMBIENT_DARK) * Math.min(1, flashlightLevel * 2);
      const rate = target > ambient.intensity ? 0.8 : 6;
      ambient.intensity += (target - ambient.intensity) * (1 - Math.exp(-rate * dt));
    },
  };
}
