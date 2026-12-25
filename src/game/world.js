import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import school from '../data/school.js';
import models from '../data/models.json';
import { createProps } from '../data/props.js';
import { BOARDS } from '../data/boards.js';
import { wallColliders, propColliders } from '../logic/collision.js';
import { floorOf, FLOORS, nearStairs, SHEET, STAIRS, stairColliders, STOREY } from '../logic/floors.js';
import { EYE_HEIGHT } from '../logic/player.js';

const DEG = Math.PI / 180;

/** Models that move or can be picked up; placed by things.js instead of here. */
const PARTS = ['flashlight', 'door', 'gateleaf', 'fuse', 'battery', 'lever', 'lockerdoor', 'monster'];

function propMatrix(p) {
  const depth = models[p.model][2];
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler((p.rx ?? (p.fallen ? -90 : 0)) * DEG, p.ry * DEG, (p.rz ?? 0) * DEG, 'YXZ'));
  const position = new THREE.Vector3(p.x, p.y + (p.fallen ? depth / 2 : 0), p.z);
  return new THREE.Matrix4().compose(position, turn, new THREE.Vector3(1, 1, 1));
}

/** One InstancedMesh per material, so forty chairs cost as much to draw as one. */
function placeProps({ contents, solids }, gltf, props) {
  const matrices = props.map(propMatrix);
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const mesh = new THREE.InstancedMesh(node.geometry, node.material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m.clone().multiply(node.matrixWorld)));
    prepare(mesh);
    contents.add(mesh);
    solids.push(mesh);
  });
}

function prepare(mesh) {
  // Moonlight has to pass through the panes, and so do glances.
  const pane = mesh.material.name === 'glass';
  if (pane) Object.assign(mesh.material, { transparent: true, opacity: 0.3, depthWrite: false });
  mesh.castShadow = !pane;
  mesh.receiveShadow = true;
  for (const map of [mesh.material.map, mesh.material.normalMap]) if (map) map.anisotropy = 8;
}

export function textTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Writing in the middle of a sign, in letters that fit. */
function lettering(ctx, text, w, h, size) {
  ctx.font = `600 ${size}px "Microsoft JhengHei", "PingFang TC", sans-serif`;
  ctx.font = ctx.font.replace(/[\d.]+px/, `${Math.min(size, (size * w * 0.86) / ctx.measureText(text).width)}px`);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 3);
}

/** Name plates that stick out into the corridor above the doors and the stairs. */
function addNamePlates(storeys) {
  const names = new Map(school.rooms.map((r) => [r.id, r.name]));
  const plate = (floor, text, x, y, z) => {
    const texture = textTexture(256, 112, (ctx, w, h) => {
      ctx.fillStyle = '#b9b49c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#4b4636';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#26251f';
      lettering(ctx, text, w, h, 58);
    });
    const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x4b4636, roughness: 0.8 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.22, 0.5), [face, face, edge, edge, edge, edge]);
    sign.position.set(x, y, z);
    sign.castShadow = true;
    storeys[floor].contents.add(sign);
  };
  for (const wall of school.walls) {
    for (const o of wall.openings) {
      if (o.room) plate(wall.floor, names.get(o.room), o.center, 2.42, wall.at - o.side * 0.36);
      if (o.type === 'arch') plate(wall.floor, '樓梯', o.center, 2.76, wall.at + 0.36);
    }
  }
}

/** Painted on the walls: which storey this is, and on the landings where the stairs lead. */
function addStoreyNumbers(scene, storeys) {
  const paint = (parent, text, width, height, [x, y, z], turn) => {
    const texture = textTexture(512, Math.round((512 * height) / width), (ctx, w, h) => {
      ctx.fillStyle = 'rgba(150, 44, 34, 0.86)';
      lettering(ctx, text, w, h, h * 0.86);
      // Worn off in places
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(0, 0, 0, ${Math.random() * 0.6})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 7, 1 + Math.random() * 3);
      }
    });
    const material = new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.9, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  for (let floor = 0; floor < FLOORS; floor++) {
    // Straight ahead for whoever comes out of the stairwell, between the doors
    for (const x of [-14.45, 12.95]) paint(storeys[floor].contents, `${floor + 1}F`, 1.3, 1, [x, 1.65, floor * SHEET + 1.395], Math.PI);
    if (floor === FLOORS - 1) continue;
    for (const c of STAIRS.centers) {
      const y = (floor + 0.5) * STOREY + 1.65;
      paint(scene, `↓${floor + 1}F`, 0.6, 0.3, [c - 1.25, y, STAIRS.end + 0.005], 0);
      paint(scene, `↑${floor + 2}F`, 0.6, 0.3, [c + 1.25, y, STAIRS.end + 0.005], 0);
    }
  }
}

/** A blackboard to write on. Boards hang on west walls, so the text faces +x. */
function addBoard(storeys, { x, z }) {
  let draw;
  const texture = textTexture(1024, 384, (ctx) => (draw = ctx));
  const write = (text, tilt = 0) => {
    const ctx = draw;
    const [w, h] = [ctx.canvas.width, ctx.canvas.height];
    const size = Math.min(250, 832 / text.length);
    ctx.reset();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(tilt);
    ctx.fillStyle = 'rgba(214, 218, 208, 0.8)';
    ctx.font = `${size}px "DFKai-SB", "BiauKai", "Microsoft JhengHei", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    // Rub out flecks so it looks like chalk instead of print.
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.random() * 0.7})`;
      ctx.fillRect((Math.random() - 0.5) * w, (Math.random() - 0.5) * h, 1 + Math.random() * 5, 1.5);
    }
    texture.needsUpdate = true;
  };
  const chalk = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 1.05),
    new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 1, depthWrite: false }),
  );
  chalk.position.set(x, 1.67, z);
  chalk.rotation.y = Math.PI / 2;
  chalk.receiveShadow = true;
  storeys[floorOf({ x, z })].contents.add(chalk);
  return write;
}

/** Loads all models into the scene and returns what the game needs to know about them. */
export async function loadWorld(scene, onProgress) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_, done, total) => onProgress(done / total);
  const loader = new GLTFLoader(manager);
  const load = (name) =>
    loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).catch((cause) => {
      throw new Error(`模型「${name}」載入失敗`, { cause });
    });

  const props = createProps();
  const names = [...new Set(props.map((p) => p.model))];
  const [building, ...loaded] = await Promise.all(['school', ...PARTS, ...names].map(load));
  const parts = Object.fromEntries(PARTS.map((name, i) => [name, loaded[i].scene]));
  const furniture = loaded.slice(PARTS.length);

  // `building` is the storey itself. `contents` is everything in it; there, things have the same
  // places as on the plan, see floors.js.
  const storeys = Array.from({ length: FLOORS }, (_, i) => {
    const [structure, contents] = [building.scene.getObjectByName(`floor${i + 1}`), new THREE.Group()];
    structure.position.y = i * STOREY;
    contents.position.set(0, i * STOREY, -i * SHEET);
    scene.add(structure, contents);
    const solids = [];
    structure.traverse((node) => node.isMesh && solids.push(node));
    return { building: structure, contents, solids };
  });
  const stairs = building.scene.getObjectByName('stairs');
  const everywhere = []; // solid things that belong to no storey
  STAIRS.centers.forEach((x) => {
    const flight = stairs.clone(true);
    flight.position.x = x;
    flight.traverse((node) => node.isMesh && everywhere.push(node));
    scene.add(flight);
  });
  scene.add(building.scene.getObjectByName('yard'));
  scene.traverse((node) => node.isMesh && !Array.isArray(node.material) && prepare(node));

  storeys.forEach((storey, i) => {
    names.forEach((name, k) => {
      const here = props.filter((p) => p.model === name && floorOf(p) === i);
      if (here.length) placeProps(storey, furniture[k], here);
    });
  });
  addNamePlates(storeys);
  addStoreyNumbers(scene, storeys);
  const boards = BOARDS.map((board) => ({ ...board, write: addBoard(storeys, board) }));

  const solids = []; // everything around the player that a beam of light can hit
  let shown = '';
  const walls = wallColliders(school); // one can look through the railings, but not walk through them
  return {
    start: school.start,
    parts,
    storeys,
    boards, // see data/boards.js; write(text, tilt)
    props,
    solids,
    everywhere,
    walls,
    tall: propColliders(props.filter((p) => !p.fallen && p.solid && models[p.model][1] > EYE_HEIGHT), models),
    colliders: [...walls, ...stairColliders(), ...propColliders(props, models)],

    /**
     * Shows the storeys that can be seen from a place on the plan. `outside`: from the yard.
     * Returns whether that changed; then shadows have to be redrawn.
     */
    look(p, outside = false) {
      const floor = floorOf(p);
      const open = outside || nearStairs(p);
      const key = `${floor} ${open} ${outside}`;
      if (key === shown) return false;
      shown = key;
      solids.length = 0;
      solids.push(...everywhere);
      storeys.forEach((storey, i) => {
        const close = i === floor || (open && !outside && Math.abs(i - floor) === 1);
        storey.building.visible = i === floor || open;
        storey.contents.visible = close;
        if (close) solids.push(...storey.solids);
      });
      return true;
    },
    /** Whether the storey of somebody else is being shown. */
    shows: (p) => storeys[floorOf(p)].contents.visible,
    showAll() {
      shown = '';
      for (const storey of storeys) storey.building.visible = storey.contents.visible = true;
    },
  };
}
