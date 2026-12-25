// Finds ways around walls and furniture on a fine grid. Doors count as open: whoever walks
// the path has to open them. Every storey has a grid of its own; they are joined in the middle of
// the landings, see floors.js.
import { landingSide, SHEET, STAIRS } from './floors.js';

const CELL = 0.1;
const COMFORT = 0.5; // paths keep this distance from things where there is room for it
const SQRT2 = Math.SQRT2;
const NEIGHBOURS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]];

const contains = (area, x, z) => x > area.minX && x < area.maxX && z > area.minZ && z < area.maxZ;

/**
 * `bounds` are those of the ground floor. `from` is any place that can be reached; everything cut off
 * from it counts as blocked.
 */
export function createNavigation(bounds, solids, radius, from, floors = 1) {
  const columns = Math.round((bounds.maxX - bounds.minX) / CELL) + 1;
  const rows = Math.round((bounds.maxZ - bounds.minZ) / CELL) + 1;
  const size = columns * rows; // cells of one storey
  const count = size * floors;
  const floorAt = (z) => Math.min(floors - 1, Math.max(0, Math.round(z / SHEET)));
  const xOf = (i) => bounds.minX + (i % columns) * CELL;
  const zOf = (i) => bounds.minZ + (Math.floor(i / columns) % rows) * CELL + Math.floor(i / size) * SHEET;
  const column = (x) => Math.round((x - bounds.minX) / CELL);
  const row = (z, floor) => Math.round((z - floor * SHEET - bounds.minZ) / CELL);
  const inGrid = (c, r) => c >= 0 && c < columns && r >= 0 && r < rows;

  // Distance from every cell to the nearest solid thing, as far as it matters.
  const room = new Float32Array(count).fill(COMFORT);
  for (const s of solids) {
    const [c0, c1] = [Math.max(0, column(s.minX - COMFORT)), Math.min(columns - 1, column(s.maxX + COMFORT))];
    const floor = floorAt((s.minZ + s.maxZ) / 2);
    const [r0, r1] = [Math.max(0, row(s.minZ - COMFORT, floor)), Math.min(rows - 1, row(s.maxZ + COMFORT, floor))];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = floor * size + r * columns + c;
        const x = xOf(i);
        const z = zOf(i);
        const d = Math.hypot(Math.max(s.minX - x, 0, x - s.maxX), Math.max(s.minZ - z, 0, z - s.maxZ));
        if (d < room[i]) room[i] = d;
      }
    }
  }
  const cost = new Float32Array(count); // 0 means blocked
  for (let i = 0; i < count; i++) {
    if (room[i] >= radius) cost[i] = 1 + 2 * (1 - (room[i] - radius) / (COMFORT - radius));
  }

  // The halves of the landings: a step from one to the other leads to the next storey.
  const side = new Int8Array(count);
  if (floors > 1) for (let i = 0; i < count; i++) if (cost[i]) side[i] = landingSide(xOf(i), zOf(i));

  /** The cell next to `i`, or -1. */
  function beside(i, dc, dr) {
    if (!inGrid((i % columns) + dc, (Math.floor(i / columns) % rows) + dr)) return -1;
    const n = i + dc + dr * columns;
    if (!side[i] || !side[n] || side[i] === side[n]) return n;
    if (dr) return -1;
    const there = n - side[i] * size;
    return there >= 0 && there < count ? there : -1;
  }

  function nearest(x, z, avoid = null) {
    const floor = floorAt(z);
    const c0 = column(x);
    const r0 = row(z, floor);
    const half = floors > 1 ? landingSide(x, z) : 0;
    let best = -1;
    let bestDistance = Infinity;
    // Rings around the cell. Once something is found, one more ring settles the corners.
    for (let ring = 0; ring < Math.max(columns, rows) && ring * CELL <= bestDistance + CELL; ring++) {
      for (let r = r0 - ring; r <= r0 + ring; r++) {
        const edge = r === r0 - ring || r === r0 + ring;
        for (let c = c0 - ring; c <= c0 + ring; c += edge ? 1 : Math.max(1, 2 * ring)) {
          if (!inGrid(c, r)) continue;
          const i = floor * size + r * columns + c;
          if (half * side[i] < 0) continue; // the other half of the landing is a storey further
          if (!cost[i] || (avoid && contains(avoid, xOf(i), zOf(i)))) continue;
          const d = Math.hypot(xOf(i) - x, zOf(i) - z);
          if (d < bestDistance) [best, bestDistance] = [i, d];
        }
      }
    }
    return best;
  }

  // Block pockets nobody can walk into.
  const reached = new Uint8Array(count);
  const stack = [nearest(from.x, from.z)];
  reached[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop();
    for (const [dc, dr] of NEIGHBOURS.slice(0, 4)) {
      const n = beside(i, dc, dr);
      if (n < 0 || reached[n] || !cost[n]) continue;
      reached[n] = 1;
      stack.push(n);
    }
  }
  for (let i = 0; i < count; i++) if (!reached[i]) cost[i] = 0;

  /** Effort of walking straight from a to b; Infinity if something is in the way. */
  function straight(a, b, avoid = null) {
    const floor = floorAt(a.z);
    if (floorAt(b.z) !== floor) return Infinity;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / (CELL / 2)));
    let total = 0;
    let half = 0;
    for (let k = 0; k <= steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const z = a.z + ((b.z - a.z) * k) / steps;
      const c = column(x);
      const r = row(z, floor);
      const i = floor * size + r * columns + c;
      if (!inGrid(c, r) || !cost[i] || (avoid && contains(avoid, x, z))) return Infinity;
      if (side[i]) {
        const now = landingSide(x, z);
        if (half * now < 0) return Infinity;
        half = now;
      }
      total += cost[i];
    }
    return (total / (steps + 1)) * length;
  }

  const effort = new Float32Array(count);
  const previous = new Int32Array(count);

  /** Effort from the middle of a landing to every cell. */
  function spread(sources) {
    const field = new Float32Array(count).fill(Infinity);
    const queue = createQueue();
    for (const i of sources) {
      field[i] = 0;
      queue.push(i, 0);
    }
    while (queue.size()) {
      const [i, soFar] = queue.pop();
      if (soFar > field[i] + 1e-3) continue;
      for (const [dc, dr, length] of NEIGHBOURS) {
        const n = beside(i, dc, dr);
        if (n < 0 || !cost[n]) continue;
        const e = field[i] + (length * (cost[i] + cost[n])) / 2;
        if (e >= field[n] - 1e-4) continue;
        field[n] = e;
        queue.push(n, e);
      }
    }
    return field;
  }
  // For each storey the ways up from it, one per staircase. Whoever wants to get to another storey has
  // to pass one of them, so these fields tell almost exactly how far it is.
  const ways = Array.from({ length: floors - 1 }, (_, floor) => STAIRS.centers.map((x) => {
    const sources = [];
    for (let i = floor * size; i < (floor + 1) * size; i++) {
      if (side[i] < 0 && Math.abs(xOf(i) - x) < 1 && beside(i, 1, 0) >= (floor + 1) * size) sources.push(i, beside(i, 1, 0));
    }
    return spread(sources);
  }));

  /** Never more than the effort from a cell to the goal; that makes the search look in the right direction. */
  function estimateTo(goal) {
    const [gc, gr, goalFloor] = [goal % columns, Math.floor(goal / columns) % rows, Math.floor(goal / size)];
    const landmarks = ways.flat();
    return (i) => {
      const floor = Math.floor(i / size);
      if (floor !== goalFloor) {
        const [west, east] = ways[floor < goalFloor ? floor : floor - 1];
        return Math.min(west[i] + west[goal], east[i] + east[goal]);
      }
      const [dx, dz] = [Math.abs((i % columns) - gc), Math.abs((Math.floor(i / columns) % rows) - gr)];
      let least = Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
      for (const field of landmarks) least = Math.max(least, Math.abs(field[i] - field[goal]));
      return least;
    };
  }

  /**
   * Corner points of a way from `a` to the reachable place nearest to `b`, or null.
   * `avoid` is an area that must not be entered.
   */
  function path(a, b, avoid = null) {
    const start = nearest(a.x, a.z);
    const goal = nearest(b.x, b.z, avoid);
    if (start < 0 || goal < 0) return null;
    effort.fill(Infinity);
    effort[start] = 0;
    previous[start] = -1;
    const estimate = estimateTo(goal);
    const queue = createQueue();
    queue.push(start, estimate(start));
    const startsInside = avoid && contains(avoid, xOf(start), zOf(start));
    const open = (i) => cost[i] > 0 && (!avoid || startsInside || !contains(avoid, xOf(i), zOf(i)));
    while (queue.size()) {
      const [i, priority] = queue.pop();
      if (i === goal) break;
      if (priority > effort[i] + estimate(i) + 1e-3) continue; // a better way here was found since
      for (const [dc, dr, length] of NEIGHBOURS) {
        const n = beside(i, dc, dr);
        if (n < 0 || !open(n)) continue;
        if (dc && dr && (!open(i + dc) || !open(i + dr * columns))) continue; // no cutting corners
        const e = effort[i] + (length * (cost[i] + cost[n])) / 2;
        if (e >= effort[n] - 1e-4) continue;
        effort[n] = e;
        previous[n] = i;
        queue.push(n, e + estimate(n));
      }
    }
    if (effort[goal] === Infinity) return null;

    const cells = [];
    for (let i = goal; i >= 0; i = previous[i]) cells.push(i);
    cells.reverse();
    const points = cells.map((i) => ({ x: xOf(i), z: zOf(i) }));
    // Pull the string tight: skip points as long as walking straight is no harder.
    const corners = [points[0]];
    let anchor = 0;
    for (let k = 2; k < points.length; k++) {
      const along = (effort[cells[k]] - effort[cells[anchor]]) * CELL;
      if (straight(points[anchor], points[k], startsInside ? null : avoid) <= along * 1.03 + 0.02) continue;
      anchor = k - 1;
      corners.push(points[anchor]);
    }
    if (points.length > 1) corners.push(points[points.length - 1]);
    return corners;
  }

  return {
    path,
    straight,
    snap(p, avoid = null) {
      const i = nearest(p.x, p.z, avoid);
      return { x: xOf(i), z: zOf(i) };
    },
  };
}

/** Binary heap: smallest priority first. */
function createQueue() {
  const items = [];
  const priorities = [];
  const swap = (a, b) => {
    [items[a], items[b]] = [items[b], items[a]];
    [priorities[a], priorities[b]] = [priorities[b], priorities[a]];
  };
  return {
    size: () => items.length,
    push(item, priority) {
      let i = items.push(item) - 1;
      priorities.push(priority);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (priorities[parent] <= priorities[i]) break;
        swap(i, parent);
        i = parent;
      }
    },
    pop() {
      swap(0, items.length - 1);
      const result = [items.pop(), priorities.pop()];
      let i = 0;
      for (;;) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < items.length && priorities[child] < priorities[least]) least = child;
        }
        if (least === i) return result;
        swap(i, least);
        i = least;
      }
    },
  };
}
