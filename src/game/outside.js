import * as THREE from 'three';
import { textTexture } from './world.js';
import { MOON } from './lights.js';

// What can be seen through the windows and after getting out. In the pictures of the sky the middle
// is east (+x) and the horizon is half way up.

const WIDTH = 2048;
const HEIGHT = 1024;
const HORIZON = HEIGHT / 2;
const TREES_AT = 36; // metres from the middle of the building
const TREES_HIGH = 8; // hides the horizon from the lower storeys, but not from the top one
const DRIVE = 0.62; // half the angle without trees, east of the gate

/** Hills or trees: sums of waves that fit into the width, so the picture closes behind the player. */
function ridge(ctx, color, base, waves) {
  const { width: w, height: h } = ctx.canvas;
  const wave = (x) => waves.reduce((v, [n, a, shift]) => v + a * Math.sin((x / w) * Math.PI * 2 * n + shift), 0);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 2) ctx.lineTo(x, HORIZON - base - wave(x));
  ctx.lineTo(w, h);
  ctx.fill();
}

function stars(ctx, count, strength) {
  for (let i = 0; i < count; i++) {
    const y = Math.random() ** 1.4 * HORIZON * 0.8;
    ctx.fillStyle = `rgba(214, 226, 255, ${strength * Math.random() * (1 - y / HORIZON)})`;
    ctx.fillRect(Math.random() * WIDTH, y, 1.5, 1.5);
  }
}

function fillSky(ctx, colors) {
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
  colors.forEach(([at, color]) => sky.addColorStop(at, color));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawNight(ctx) {
  fillSky(ctx, [[0, '#03050b'], [0.6, '#070d1a'], [0.9, '#101b2c'], [1, '#18263a']]);
  stars(ctx, 900, 0.75);

  const x = (Math.atan2(MOON.z, -MOON.x) / (Math.PI * 2) + 1) * WIDTH;
  const y = (Math.acos(MOON.y) / Math.PI) * HEIGHT;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, 150);
  halo.addColorStop(0, 'rgba(150, 178, 226, 0.5)');
  halo.addColorStop(0.2, 'rgba(110, 140, 196, 0.2)');
  halo.addColorStop(1, 'rgba(90, 120, 180, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x - 150, y - 150, 300, 300);
  ctx.fillStyle = '#dfe8f7';
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fill();

  ridge(ctx, '#0a121d', 26, [[3, 12, 1], [7, 6, 2], [13, 3, 0.4]]);
  // The town has light. Only the school is dark.
  for (let i = 0; i < 420; i++) {
    const at = WIDTH / 2 + (Math.random() + Math.random() + Math.random() - 1.5) * WIDTH * 0.42;
    const warm = Math.random() < 0.8;
    ctx.fillStyle = `rgba(${warm ? '255, 196, 120' : '190, 214, 255'}, ${0.25 + 0.6 * Math.random()})`;
    ctx.fillRect(at, HORIZON - 1 + Math.random() ** 2 * 13, 1.6, 1.6);
  }
  ctx.fillStyle = '#04070b';
  ctx.fillRect(0, HORIZON + 14, WIDTH, HEIGHT);
}

/** The sky just before sunrise. */
function drawDawn(ctx) {
  fillSky(ctx, [[0, '#04070f'], [0.55, '#0d1a30'], [0.82, '#26384f'], [1, '#4b5a69']]);
  // The place where the sun will come up
  const glow = ctx.createRadialGradient(WIDTH / 2, HORIZON + 10, 0, WIDTH / 2, HORIZON + 10, 520);
  glow.addColorStop(0, 'rgba(236, 176, 120, 0.85)');
  glow.addColorStop(0.35, 'rgba(190, 132, 112, 0.4)');
  glow.addColorStop(1, 'rgba(90, 90, 110, 0)');
  ctx.save();
  ctx.translate(0, HORIZON * 0.62);
  ctx.scale(1, 0.38); // a wide band, not a ball
  ctx.fillStyle = glow;
  ctx.fillRect(0, -HORIZON, WIDTH, HEIGHT * 2);
  ctx.restore();
  stars(ctx, 260, 0.5);
  ridge(ctx, '#141d28', 34, [[3, 12, 1], [7, 6, 2], [13, 3, 0.4]]);
  ridge(ctx, '#070b11', 13, [[5, 5, 0.6], [31, 3, 1.1], [77, 2.4, 2.7], [143, 1.8, 0.2], [211, 1.4, 1.9]]);
}

/** Bare trees and bushes, cut out. */
function drawTrees(ctx, w, h) {
  ctx.fillStyle = ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  const branch = (x, y, angle, length, width) => {
    const [x2, y2] = [x + Math.sin(angle) * length, y - Math.cos(angle) * length];
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (width < 1.4) return;
    const count = width > 5 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      branch(x2, y2, angle * 0.8 + (Math.random() - 0.5) * 1.5, length * (0.62 + Math.random() * 0.2), width * 0.64);
    }
  };
  for (let x = 30; x < w - 40; x += 55 + Math.random() * 70) {
    if (Math.random() < 0.55) branch(x, h, (Math.random() - 0.5) * 0.1, h * (0.2 + Math.random() * 0.09), 9 + Math.random() * 4);
    else {
      // A cypress
      const [top, wide] = [h * (0.08 + Math.random() * 0.4), 14 + Math.random() * 14];
      ctx.beginPath();
      ctx.moveTo(x, top);
      for (let y = top; y <= h; y += 8) ctx.lineTo(x + wide * Math.sin(Math.min(1, (y - top) / (h * 0.45)) * 1.5) + Math.random() * 5, y);
      for (let y = h; y >= top; y -= 8) ctx.lineTo(x - wide * Math.sin(Math.min(1, (y - top) / (h * 0.45)) * 1.5) - Math.random() * 5, y);
      ctx.fill();
    }
  }
  for (let x = 0; x < w; x += 9) {
    const high = h * (0.1 + 0.05 * Math.sin((x / w) * Math.PI * 14) + 0.05 * Math.random());
    ctx.fillRect(x, h - high, 10, high);
  }
}

export function createOutside(scene) {
  const night = textTexture(WIDTH, HEIGHT, drawNight);
  const dawn = textTexture(WIDTH, HEIGHT, drawDawn);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(42, 48, 24),
    new THREE.MeshBasicMaterial({ map: night, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }),
  );
  sky.renderOrder = -1; // everything else is in front of it
  sky.frustumCulled = false;
  scene.add(sky);

  const bark = textTexture(2048, 512, drawTrees);
  bark.wrapS = THREE.RepeatWrapping;
  bark.repeat.x = 3;
  const trees = new THREE.Mesh(
    new THREE.CylinderGeometry(TREES_AT, TREES_AT, TREES_HIGH, 64, 1, true, Math.PI / 2 + DRIVE, Math.PI * 2 - 2 * DRIVE),
    new THREE.MeshBasicMaterial({ map: bark, color: 0x04070b, alphaTest: 0.5, side: THREE.DoubleSide, fog: false, toneMapped: false }),
  );
  trees.position.y = TREES_HIGH / 2 - 0.1;
  scene.add(trees);

  // Always there, at strength 0: adding a light later would make the game stutter.
  const glow = new THREE.HemisphereLight(0xb7a7a0, 0x232a35, 0);
  scene.add(glow);

  return {
    /** The horizon stays at the height of the player's eyes. */
    follow: (eyes) => sky.position.copy(eyes),
    /** null is night; from 0 to 1: how much of the morning has come. */
    dawn(part) {
      sky.material.map = part === null ? night : dawn;
      sky.material.color.setScalar(part === null ? 1 : 0.55 + 0.45 * part);
      glow.intensity = 1.1 * (part ?? 0);
    },
  };
}
