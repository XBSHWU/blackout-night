// Lockers to hide in. The right half (seen from the inside: the left) has a door with real slits.

export const HATCH_X = 0.222; // middle of that door, along the front of the locker
const INSIDE_Z = 0.0;
const STAND_Z = 0.82;
export const ENTER_SECONDS = 0.95;
export const LEAVE_SECONDS = 0.7;

const smooth = (t) => t * t * (3 - 2 * t);
const part = (t, from, to) => smooth(Math.min(1, Math.max(0, (t - from) / (to - from))));

export const createLockers = (props) =>
  props.filter((p) => p.model === 'locker').map((p) => {
    const a = (p.ry * Math.PI) / 180;
    const place = (x, z) => ({ x: p.x + x * Math.cos(a) + z * Math.sin(a), z: p.z - x * Math.sin(a) + z * Math.cos(a) });
    return {
      x: p.x,
      z: p.z,
      facing: a, // the way the front looks
      inside: place(HATCH_X, INSIDE_Z),
      stand: place(HATCH_X, STAND_Z),
      hatch: 0, // 0 closed, 1 open
    };
  });

/** Climbing in or out: which part of the way is done, and how far the door is open, at `t` from 0 to 1. */
export const climb = (t) => ({ way: part(t, 0.25, 0.75), hatch: part(t, 0, 0.35) - part(t, 0.65, 1) });
