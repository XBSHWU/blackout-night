import { wrap } from '../logic/senses.js';

// The player walks out into the yard, looks back, and the lamps go out one after the other.
// No sudden noise: what is left standing under the last lamp is enough.

const EYES = 1.65;
const OUT = { x: 21.8, z: 0 };
const EAST = -Math.PI / 2; // yaw towards the sunrise
const BACK = Math.PI / 2;

const WALK = 3.4; // seconds
const TURN = [3.7, 5.5];
const LAMPS_OUT = [6.3, 7.2, 9.4]; // from the far end towards the gate
const GATE_SHUTS = 10.1;
const MORNING = [10.5, 14];
const DONE = 13.6;
const STEP = 0.62;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);
const part = (t, from, to) => smooth(clamp((t - from) / (to - from), 0, 1));
const mix = (a, b, t) => a + (b - a) * t;

/**
 * `from` { x, z, yaw, pitch } is where the player crossed the gate. `lamps` are their places.
 * `on` is told what happens: step, stand (the monster appears), lamp (index), gate, bird, done.
 * They get `true` as the last argument if the player skips the ending, and should be silent then.
 */
export function createEnding({ from, lampCount, on }) {
  let t = 0;
  let steps = 0;
  let skipped = false;
  const once = new Set();
  const at = (second, name, action) => {
    if (t < second || once.has(name)) return;
    once.add(name);
    action(skipped);
  };

  return {
    skip() {
      if (t >= DONE) return;
      skipped = true;
      t = DONE;
    },
    get done() {
      return once.has('done');
    },
    update(dt) {
      t += dt;
      const way = part(t, 0, WALK);
      if (t < WALK - 0.3 && t > steps * STEP + 0.2) {
        steps += 1;
        on.step();
      }
      at(TURN[0], 'stand', on.stand);
      const levels = Array.from({ length: lampCount }, (_, i) => {
        at(LAMPS_OUT[i], `lamp ${i}`, (quiet) => on.lamp(i, quiet));
        if (t >= LAMPS_OUT[i]) return 0;
        // The last one struggles before it dies.
        const struggling = i === lampCount - 1 && t > LAMPS_OUT[i] - 1.3;
        return struggling && Math.sin(t * 37) * Math.sin(t * 11) > 0.1 ? 0.12 : 0.9;
      });
      at(GATE_SHUTS, 'gate', on.gate);
      at(2.2, 'bird 1', on.bird);
      at(11.4, 'bird 2', on.bird);
      at(12.6, 'bird 3', on.bird);
      at(DONE, 'done', on.done);

      const bob = (1 - part(t, WALK - 0.8, WALK)) * Math.sin((t / STEP) * Math.PI * 2) * 0.02;
      const yaw = EAST - wrap(EAST - from.yaw) * (1 - part(t, 0, 1.6));
      return {
        x: mix(from.x, OUT.x, way),
        y: EYES + bob,
        z: mix(from.z, OUT.z, way),
        yaw: mix(yaw, BACK, part(t, ...TURN)), // turns left, past the trees
        pitch: mix(from.pitch, 0.02, part(t, 0, 1.6)),
        levels,
        morning: 0.25 * part(t, 0, 3) + 0.75 * part(t, ...MORNING),
      };
    },
  };
}
