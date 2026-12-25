export const REACH = 2.1;
const SLACK = 0.3; // how far behind a surface something may be and still count as visible

/** Distance along a ray to a box { min: [x, y, z], max: [x, y, z] }, or null. dir must have length 1. */
export function rayBox(origin, dir, box) {
  let near = 0;
  let far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (origin[i] < box.min[i] || origin[i] > box.max[i]) return null;
      continue;
    }
    const a = (box.min[i] - origin[i]) / dir[i];
    const b = (box.max[i] - origin[i]) / dir[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}

/**
 * What the player is looking at. Targets are { box, priority }; a lower priority number wins, so a
 * fuse seen through an open doorway beats the doorway. `blockedAt` is the distance to the first
 * solid surface in the line of sight.
 */
export function findTarget(origin, dir, targets, blockedAt = Infinity) {
  let best = null;
  let bestDistance = Infinity;
  for (const target of targets) {
    const distance = rayBox(origin, dir, target.box);
    if (distance === null || distance > REACH || distance > blockedAt + SLACK) continue;
    const better = !best || target.priority < best.priority
      || (target.priority === best.priority && distance < bestDistance);
    if (better) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}
