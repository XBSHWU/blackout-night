// Waking up at a desk. After being caught it is much shorter.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);
const part = (t, from, to) => smooth(clamp((t - from) / (to - from), 0, 1));

const LONG = 5.4;
const SHORT = 1.3;
// [second, how far the eyes are open]
const EYES = [[0, 0], [1.1, 0], [1.7, 0.34], [2.1, 0.02], [2.6, 0.05], [3.3, 0.62], [3.55, 0.1], [4.1, 1]];

function between(points, t) {
  const i = points.findIndex(([at]) => at > t);
  if (i < 0) return points.at(-1)[1];
  if (i === 0) return points[0][1];
  const [[t0, a], [t1, b]] = [points[i - 1], points[i]];
  return a + (b - a) * smooth((t - t0) / (t1 - t0));
}

/** `awake`: the player has played before and only blinks. */
export function createIntro(awake) {
  const seconds = awake ? SHORT : LONG;
  let t = 0;
  return {
    get done() {
      return t >= seconds;
    },
    skip: () => (t = seconds),
    /** Returns how the player's head is held: `down` metres lower, `roll` on its side, `eyes` open from 0 to 1. */
    update(dt) {
      const before = t;
      t += dt;
      if (awake) return { eyes: part(t, 0.15, 1.2), down: 0, roll: 0, pitch: 0, says: null };
      const up = part(t, 3.2, 5.3);
      return {
        eyes: between(EYES, t),
        down: 0.62 * (1 - up),
        roll: 1.05 * (1 - part(t, 2.9, 4.9)),
        pitch: -0.12 * (1 - up),
        says: before < 1.8 && t >= 1.8 ? '……怎麼這麼暗？' : null,
      };
    },
  };
}
