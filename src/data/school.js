// The layout of the school. The game uses it for walls and rooms, and Blender builds the model from it
// (npm run models -- school), so both always match.
//
// Every storey: a corridor along x, rooms to the north (-z) and to the south (+z), a staircase at both
// ends of the north side.
import { onFloor, SHEET, STAIRS, STOREY } from '../logic/floors.js';

const END = 15.4; // half the length of the building
const SIDE = 8.5; // half its depth
const HALL = 1.5; // half the width of the corridor
const INNER = 12; // the staircases and small rooms begin here

/**
 * From the ground floor up. Rooms: [id, name, from x, to x, doors to the corridor].
 * Doors: [middle, the way it slides (-1 or 1), open at first].
 * `through`: inner walls (x) with a door between the two rooms. `boarded`: windows (x) nailed shut.
 */
const PLAN = [
  {
    north: [
      ['health', '保健室', -12, -4, [[-5.1, -1]]],
      ['meeting', '會議室', -4, 4, [[2.9, -1, true]]],
      ['archive', '檔案室', 4, 12, [[5.2, 1]]],
    ],
    south: [
      ['toilet1', '廁所', -END, -12, [[-12.9, -1]]],
      ['principal', '校長室', -12, -4, [[-5.1, -1]]],
      ['office', '辦公室', -4, 4, [[2.9, -1]]],
      ['storage', '儲藏室', 4, 12, [[10.5, -1]]],
      ['guard', '警衛室', 12, END, [[14.5, -1]]],
    ],
    through: { north: [-4, 4], south: [-4, 4, 12] },
    boarded: { north: [-10, 2, 10], south: [-6, 6] },
    west: null, // the fuse box hangs there
    east: 'gate',
  },
  {
    north: [
      ['music', '音樂教室', -12, -4, [[-5.1, -1]]],
      ['library', '圖書室', -4, 12, [[2.9, -1], [10.5, -1, true]]],
    ],
    south: [
      ['toilet2', '廁所', -END, -12, [[-12.9, -1]]],
      ['art', '美術教室', -12, -4, [[-5.1, -1, true]]],
      ['media', '視聽教室', -4, 4, [[2.9, -1]]],
      ['cooking', '家政教室', 4, 12, [[10.5, -1]]],
      ['supplies', '準備室', 12, END, [[14.5, -1]]],
    ],
    through: { north: [-4], south: [-4, 4, 12] },
    boarded: { north: [-6, 10], south: [-2, 10] },
    west: 'window',
    east: 'window',
  },
  {
    north: [
      ['classA', '教室 A', -12, -4, [[-5.1, -1]]],
      ['classB', '教室 B', -4, 4, [[2.9, -1, true]]],
      ['science', '理科室', 4, 12, [[5.2, 1]]],
    ],
    south: [
      ['toilet3', '廁所', -END, -12, [[-12.9, -1]]],
      ['classC', '教室 C', -12, -4, [[-5.1, -1]]],
      ['classD', '教室 D', -4, 4, [[2.9, -1]]],
      ['club', '社團教室', 4, 12, [[10.5, -1]]],
      ['gear', '器材室', 12, END, [[14.5, -1]]],
    ],
    through: { north: [-4, 4], south: [-4, 4, 12] },
    boarded: { north: [-2, 6], south: [-10, 2, 10] },
    west: 'window',
    east: 'window',
  },
];

const pane = (center, width, bottom, top, boarded = false) => ({ type: 'window', center, width, bottom, top, boarded });

function windows(rooms, boarded) {
  return rooms.flatMap(([id, , from, to]) => {
    if (id.startsWith('toilet')) return [pane((from + to) / 2, 1.2, 1.9, 2.5)];
    if (to - from < 4) return [pane((from + to) / 2, 1.4, 1, 2.4)];
    const out = [];
    for (let x = from + 2; x < to; x += 4) out.push(pane(x, 2, 1, 2.4, boarded.includes(x)));
    return out;
  });
}

const doors = (rooms, side) =>
  rooms.flatMap(([room, , , , list]) =>
    list.map(([center, slide, open = false]) => ({ type: 'door', room, side, slide, open, center, width: 1.2, bottom: 0, top: 2.1 })));

const HOLES = {
  gate: { type: 'gate', center: 0, width: 2, bottom: 0, top: 2.3 },
  window: pane(0, 2, 1, 2.4),
};

/** Walls of one storey. `shaft`: belongs to a staircase and is built together with the stairs. */
function buildWalls({ north, south, through, boarded, west, east }) {
  const alongX = (at, from, to, openings, extra) => ({ axis: 'x', at, from, to, openings, ...extra });
  const alongZ = (at, from, to, openings, extra) => ({ axis: 'z', at, from, to, openings, ...extra });
  const arches = STAIRS.centers.map((center) => ({ type: 'arch', center, width: 2.8, bottom: 0, top: 2.5 }));
  const inner = (rooms, side) =>
    rooms.slice(1).map(([, , x]) => {
      const has = through[side < 0 ? 'north' : 'south'].includes(x);
      const door = { type: 'door', side: -1, slide: -side, open: false, center: side * 7.4, width: 1.2, bottom: 0, top: 2.1 };
      return side < 0 ? alongZ(x, -SIDE, -HALL, has ? [door] : []) : alongZ(x, HALL, SIDE, has ? [door] : []);
    });
  return [
    alongX(-SIDE, -INNER, INNER, windows(north, boarded.north), { outer: true }),
    alongX(SIDE, -END, END, windows(south, boarded.south), { outer: true }),
    alongX(-SIDE, -END, -INNER, [], { shaft: true }),
    alongX(-SIDE, INNER, END, [], { shaft: true }),
    alongX(-HALL, -END, END, [...arches, ...doors(north, -1)]),
    alongX(HALL, -END, END, doors(south, 1)),
    alongZ(-END, -SIDE, SIDE, west ? [HOLES[west]] : [], { outer: true }),
    alongZ(END, -SIDE, SIDE, east ? [HOLES[east]] : [], { outer: true }),
    alongZ(-INNER, -SIDE, -HALL, [], { outer: true }),
    alongZ(INNER, -SIDE, -HALL, [], { outer: true }),
    ...inner(north, -1),
    ...inner(south, 1),
  ];
}

function buildRooms({ north, south }, floor) {
  const n = floor + 1;
  const room = (id, name, minX, maxX, minZ, maxZ) => ({ id, name, minX, maxX, minZ, maxZ });
  return [
    ...north.map(([id, name, from, to]) => room(id, name, from, to, -SIDE, -HALL)),
    ...south.map(([id, name, from, to]) => room(id, name, from, to, HALL, SIDE)),
    room(`corridor${n}`, '走廊', -END, END, -HALL, HALL),
    room(`west${n}`, '樓梯', -END, -INNER, -SIDE, -HALL),
    room(`east${n}`, '樓梯', INNER, END, -SIDE, -HALL),
  ];
}

/** Each storey by itself, as Blender builds it. */
const storeys = PLAN.map((plan, floor) => ({ name: `${floor + 1} 樓`, rooms: buildRooms(plan, floor), walls: buildWalls(plan) }));

function wallOnSheet(wall, floor) {
  const z = floor * SHEET;
  if (wall.axis === 'x') return { ...wall, floor, at: wall.at + z };
  return { ...wall, floor, from: wall.from + z, to: wall.to + z, openings: wall.openings.map((o) => ({ ...o, center: o.center + z })) };
}

const school = {
  wallHeight: 3,
  wallThickness: 0.2,
  storey: STOREY,
  stairs: STAIRS,
  storeys,
  /** One storey. The others have the same size, further along z. */
  bounds: { minX: -END, maxX: END, minZ: -SIDE, maxZ: SIDE },
  start: { ...onFloor(2, { x: -5.2, z: -6.6 }), yawDegrees: 112, pitchDegrees: -16 },
  // All storeys on the plan, see floors.js
  rooms: storeys.flatMap(({ rooms }, floor) =>
    rooms.map((r) => ({ ...r, floor, minZ: r.minZ + floor * SHEET, maxZ: r.maxZ + floor * SHEET }))),
  walls: storeys.flatMap(({ walls }, floor) => walls.map((w) => wallOnSheet(w, floor))),
};

export default school;

export const roomAt = ({ x, z }) => school.rooms.find((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
