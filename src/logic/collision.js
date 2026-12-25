// Collision on the floor plan: the player is a circle, everything solid is an
// axis-aligned rectangle { minX, maxX, minZ, maxZ }.

/** Rectangles for all walls. Doors and the gate are holes here; what closes them is added separately. */
export function wallColliders(school) {
  const half = school.wallThickness / 2;
  const out = [];
  for (const wall of school.walls) {
    const doors = wall.openings
      .filter((o) => o.type !== 'window')
      .sort((a, b) => a.center - b.center);
    let from = wall.from;
    const spans = [];
    for (const d of doors) {
      spans.push([from, d.center - d.width / 2]);
      from = d.center + d.width / 2;
    }
    spans.push([from, wall.to]);
    for (const [a, b] of spans) {
      out.push(
        wall.axis === 'x'
          ? { minX: a, maxX: b, minZ: wall.at - half, maxZ: wall.at + half }
          : { minX: wall.at - half, maxX: wall.at + half, minZ: a, maxZ: b },
      );
    }
  }
  return out;
}

/** The closed gate. */
export function gateCollider(school) {
  const wall = school.walls.find((w) => w.openings.some((o) => o.type === 'gate'));
  const gate = wall.openings.find((o) => o.type === 'gate');
  return {
    minX: wall.at - 0.06, maxX: wall.at + 0.06,
    minZ: gate.center - gate.width / 2, maxZ: gate.center + gate.width / 2,
  };
}

/** Rectangles for furniture. A fallen prop lies on its back, so its height points along local -z. */
export function propColliders(props, models) {
  return props
    .filter((p) => p.solid)
    .map((p) => {
      const [w, h, d] = models[p.model];
      const z0 = p.fallen ? -h : -d / 2;
      const z1 = p.fallen ? 0 : d / 2;
      const a = (p.ry * Math.PI) / 180;
      const xs = [];
      const zs = [];
      for (const lx of [-w / 2, w / 2]) {
        for (const lz of [z0, z1]) {
          xs.push(p.x + lx * Math.cos(a) + lz * Math.sin(a));
          zs.push(p.z - lx * Math.sin(a) + lz * Math.cos(a));
        }
      }
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    });
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function isFree(x, z, radius, colliders) {
  return colliders.every((c) => {
    const dx = x - clamp(x, c.minX, c.maxX);
    const dz = z - clamp(z, c.minZ, c.maxZ);
    return dx * dx + dz * dz >= (radius - 1e-6) ** 2;
  });
}

function pushOut(p, radius, c) {
  const nx = clamp(p.x, c.minX, c.maxX);
  const nz = clamp(p.z, c.minZ, c.maxZ);
  const dx = p.x - nx;
  const dz = p.z - nz;
  const dist = Math.hypot(dx, dz);
  if (dist >= radius) return false;
  if (dist > 1e-9) {
    p.x = nx + (dx / dist) * radius;
    p.z = nz + (dz / dist) * radius;
    return true;
  }
  // Centre is inside the rectangle: leave through the nearest side.
  const exits = [
    [p.x - c.minX, () => (p.x = c.minX - radius)],
    [c.maxX - p.x, () => (p.x = c.maxX + radius)],
    [p.z - c.minZ, () => (p.z = c.minZ - radius)],
    [c.maxZ - p.z, () => (p.z = c.maxZ + radius)],
  ];
  exits.sort((a, b) => a[0] - b[0])[0][1]();
  return true;
}

/** Moves a circle by (dx, dz), sliding along anything solid. Split into short steps so nothing is skipped. */
export function moveCircle(pos, dx, dz, radius, colliders) {
  const p = { x: pos.x, z: pos.z };
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
  for (let i = 0; i < steps; i++) {
    const before = { x: p.x, z: p.z };
    p.x += dx / steps;
    p.z += dz / steps;
    let touching = true;
    for (let pass = 0; pass < 4 && touching; pass++) {
      touching = false;
      for (const c of colliders) if (pushOut(p, radius, c)) touching = true;
    }
    // Wedged between two things that cannot both be satisfied: stay put.
    if (touching && !isFree(p.x, p.z, radius, colliders)) return before;
  }
  return p;
}
