// Computes every sound in the game as plain sample arrays. Nothing is recorded or downloaded.
// Each entry of the bank is { channels: [Float32Array, …], loop }.

export const RATE = 44100;
const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;

function seeded(seed) {
  let s = (seed * 7919 + 17) % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ---------- building blocks ----------

const silence = (seconds) => new Float32Array(Math.round(seconds * RATE));

/** Fills an array from a function of the time in seconds. */
function wave(seconds, f) {
  const out = silence(seconds);
  for (let i = 0; i < out.length; i++) out[i] = f(i / RATE, i);
  return out;
}

const noise = (seconds, random) => wave(seconds, () => random() * 2 - 1);

/** Low-, band- or high-pass. `frequency` may be a function of time. */
function filter(x, mode, frequency, q = 0.7) {
  const out = new Float32Array(x.length);
  const moving = typeof frequency === 'function';
  const k = 1 / q;
  let [a, b, a1, a2, a3] = [0, 0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    if (i === 0 || (moving && i % 32 === 0)) {
      const f = clamp(moving ? frequency(i / RATE) : frequency, 10, RATE * 0.45);
      const g = Math.tan((Math.PI * f) / RATE);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v3 = x[i] - b;
    const band = a1 * a + a2 * v3;
    const low = b + a2 * a + a3 * v3;
    a = 2 * band - a;
    b = 2 * low - b;
    out[i] = mode === 'low' ? low : mode === 'band' ? band * k : x[i] - k * band - low;
  }
  return out;
}

/** Multiplies by an envelope, a function of time. */
function shape(x, envelope) {
  return x.map((v, i) => v * envelope(i / RATE));
}

/** Adds `part` into `out`, starting at a time in seconds. */
function add(out, part, gain = 1, at = 0) {
  const start = Math.round(at * RATE);
  for (let i = 0; i < part.length && start + i < out.length; i++) out[start + i] += part[i] * gain;
  return out;
}

const decay = (seconds, attack = 0.001) => (t) => Math.min(1, t / attack) * Math.exp(-t / seconds);
/** Swells up to `top` (0 to 1 of the length) and fades again. */
const swell = (seconds, top = 0.5, power = 1) => (t) => {
  const p = t / seconds;
  return p >= 1 ? 0 : Math.sin((p < top ? p / top : 1 + (p - top) / (1 - top)) * (Math.PI / 2)) ** power;
};

/** A sine that slides from one pitch to another, for thuds and drips. */
function slide(seconds, from, to, speed) {
  let phase = 0;
  return wave(seconds, (t) => {
    phase += (to + (from - to) * Math.exp(-t / speed)) / RATE;
    return Math.sin(phase * TAU);
  });
}

/** Struck metal, glass or ceramic: partials [frequency, loudness, seconds] that die away. */
function strike(seconds, partials) {
  const out = silence(seconds);
  for (const [f, gain, fall] of partials) {
    add(out, wave(seconds, (t) => Math.sin(t * f * TAU) * Math.exp(-t / fall) * Math.min(1, t / 0.0006)), gain);
  }
  return out;
}

const burst = (seconds, random, mode, frequency, q, fall) =>
  shape(filter(noise(seconds, random), mode, frequency, q), decay(fall, 0.0008));

/** Single irregular pulses: creaking hinges, and the rattle in the monster's throat. */
function pulses(seconds, rate, random, jitter = 0.3) {
  const out = silence(seconds);
  let t = 0;
  while (t < seconds) {
    const i = Math.floor(t * RATE);
    const strength = 0.55 + 0.45 * random();
    for (let k = 0; k < 24 && i + k < out.length; k++) out[i + k] += strength * (1 - k / 24);
    t += (1 + (random() - 0.5) * 2 * jitter) / Math.max(2, rate(t));
  }
  return out;
}

/** Sends a sound through resonances [frequency, sharpness, loudness]. */
function resonate(x, resonances) {
  const out = new Float32Array(x.length);
  for (const [f, q, gain] of resonances) add(out, filter(x, 'band', f, q), gain);
  return out;
}

function finish(x, peak = 1) {
  // No rumble below hearing, no click at the end.
  const out = filter(x, 'high', 22);
  const fade = Math.min(out.length / 4, 0.006 * RATE);
  let max = 1e-9;
  for (let i = 0; i < out.length; i++) {
    if (out.length - 1 - i < fade) out[i] *= (out.length - 1 - i) / fade;
    max = Math.max(max, Math.abs(out[i]));
  }
  return out.map((v) => (v * peak) / max);
}

/** Overlaps the end with the beginning, so that the sound can repeat without a seam. */
function seamless(x, seconds) {
  const n = Math.round(seconds * RATE);
  const out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    out[i] = x[i] * Math.sqrt(t) + x[x.length - n + i] * Math.sqrt(1 - t);
  }
  return out;
}

function normal(channels, peak = 1) {
  let max = 1e-9;
  for (const c of channels) for (const v of c) max = Math.max(max, Math.abs(v));
  return channels.map((c) => c.map((v) => (v * peak) / max));
}

// ---------- the player ----------

/** Rubber sole on old tiles. */
function step(random, hard) {
  const out = silence(0.26);
  add(out, shape(slide(0.2, 120, 62, 0.02), decay(hard ? 0.05 : 0.035, 0.002)), hard ? 0.9 : 0.55);
  add(out, burst(0.1, random, 'band', 1500 + random() * 700, 1.2, hard ? 0.012 : 0.008), 0.9);
  add(out, burst(0.2, random, 'band', 750 + random() * 250, 0.8, 0.035), hard ? 0.8 : 0.45, 0.018);
  add(out, shape(filter(noise(0.16, random), 'high', 3800), swell(0.16, 0.3, 2)), 0.1, 0.03); // grit
  return finish(out);
}

function breath(random, inwards, seconds) {
  const air = noise(seconds, random);
  const out = resonate(air, inwards ? [[1500, 1.1, 1], [2900, 2, 0.5]] : [[800, 1, 1], [1700, 1.6, 0.5]]);
  return finish(shape(out, swell(seconds, inwards ? 0.65 : 0.25, 1.5)));
}

/** Two halves of a heartbeat. The overtone keeps it audible on small speakers. */
function thump(pitch) {
  const out = shape(slide(0.36, pitch * 1.5, pitch, 0.03), decay(0.075, 0.009));
  add(out, shape(slide(0.3, pitch * 3.2, pitch * 2.1, 0.03), decay(0.04, 0.007)), 0.35);
  return finish(out);
}

// ---------- the monster ----------

/** A long bare foot: heavy, a wet slap, then claws on the tiles. */
function heavyStep(random) {
  const out = silence(0.5);
  add(out, shape(slide(0.45, 95, 43, 0.03), decay(0.085, 0.002)), 0.62);
  add(out, burst(0.2, random, 'band', 620 + random() * 260, 0.9, 0.03), 1.5);
  add(out, burst(0.12, random, 'band', 2200 + random() * 600, 1.1, 0.016), 2.1, 0.004);
  let at = 0.035 + random() * 0.02;
  for (let i = 0; i < 4; i++) {
    const f = 2500 + random() * 1800;
    add(out, strike(0.05, [[f, 1, 0.006], [f * 1.61, 0.5, 0.004]]), 0.62 - i * 0.09, at);
    at += 0.016 + random() * 0.026;
  }
  return finish(out);
}

/** The same foot on the storey above: a dull knock, and the lamp housings on the ceiling rattle. */
function stepAbove(random) {
  const out = silence(0.6);
  add(out, shape(slide(0.5, 130, 62, 0.035), decay(0.1, 0.003)), 0.9);
  add(out, resonate(burst(0.4, random, 'band', 260, 0.8, 0.07), [[190, 5, 1], [330, 6, 0.8], [520, 6, 0.4]]), 1.6);
  let at = 0.03 + random() * 0.02;
  for (let i = 0; i < 5; i++) {
    const f = 1500 + random() * 1500;
    add(out, strike(0.06, [[f, 1, 0.01], [f * 1.47, 0.5, 0.006]]), 0.13 - i * 0.02, at);
    at += 0.02 + random() * 0.04;
  }
  return finish(out);
}

/** … and on the storey below: hardly more than a boom in the floor. */
function stepBelow(random) {
  const out = silence(0.75);
  add(out, shape(slide(0.7, 88, 47, 0.05), decay(0.14, 0.008)), 0.9);
  add(out, shape(slide(0.5, 190, 120, 0.04), decay(0.07, 0.006)), 0.5);
  add(out, burst(0.4, random, 'band', 210 + random() * 60, 1.5, 0.06), 0.9);
  return finish(out);
}

/** The bad leg being pulled along the floor. */
function drag(random) {
  const seconds = 0.42;
  const scrape = filter(noise(seconds, random), 'band', (t) => 1700 - 1500 * t, 1.3);
  const rough = pulses(seconds, (t) => 75 - 60 * t, random, 0.5);
  const out = shape(scrape, (t) => 0.55 + 0.45 * Math.sin(t * 190 + Math.sin(t * 61) * 2));
  add(out, resonate(rough, [[1200, 3, 1], [2700, 4, 0.7]]), 1.4);
  return finish(shape(out, swell(seconds, 0.35, 1.2)));
}

/** Joints that do not fit. */
function crack(random) {
  const out = silence(0.45);
  let at = 0.004;
  const count = 3 + Math.floor(random() * 4);
  for (let i = 0; i < count; i++) {
    add(out, burst(0.05, random, 'band', 1100 + random() * 2100, 3, 0.005), 0.5 + random() * 0.5, at);
    add(out, shape(slide(0.05, 420, 240, 0.01), decay(0.008)), 0.4, at);
    at += 0.018 + random() * 0.075;
  }
  return finish(out);
}

const THROAT = [[430, 5, 1], [1050, 7, 0.8], [2350, 8, 0.5]];

/** Slow breathing with a rattle, repeated for as long as the monster is there. */
function rasp(random) {
  const out = silence(5.2);
  const inhale = resonate(noise(1.7, random), [[1150, 2.2, 0.7], [2600, 3, 0.4]]);
  add(inhale, resonate(pulses(1.7, (t) => 19 + 9 * t, random, 0.35), THROAT), 1.7);
  add(out, shape(inhale, swell(1.7, 0.7, 1.4)), 0.75, 0.15);
  const exhale = resonate(noise(2.3, random), [[620, 1.8, 0.7], [1500, 2.5, 0.3]]);
  add(exhale, resonate(pulses(2.3, (t) => 27 - 7 * t, random, 0.45), THROAT), 2.2);
  add(out, shape(exhale, swell(2.3, 0.2, 1.2)), 1, 2.25);
  return finish(out);
}

/** It has noticed the player: a hoarse breath drawn in, rising. */
function gasp(random) {
  const seconds = 1.15;
  const voice = pulses(seconds, (t) => mix(60, 210, (t / seconds) ** 1.6), random, 0.22);
  const out = resonate(voice, [[760, 5, 1], [1450, 6, 0.9], [2900, 7, 0.6]]);
  add(out, resonate(noise(seconds, random), [[1400, 1.6, 0.35], [3000, 2.5, 0.25]]), 1);
  return finish(shape(out, (t) => Math.min(1, (t / 0.85) ** 1.5) * Math.min(1, (seconds - t) / 0.12)));
}

/** The attack. */
function scream(random) {
  const seconds = 1.5;
  const phases = [0, 0, 0];
  let wobble = 0;
  const voice = wave(seconds, (t) => {
    wobble += (random() - 0.5) * 0.09 - wobble * 0.002;
    const pitch = mix(330, 540, Math.min(1, t / 0.16)) * (1 - 0.32 * clamp((t - 0.7) / 0.8, 0, 1)) * (1 + 0.06 * wobble);
    let v = 0;
    [1, 1.071, 1.49].forEach((ratio, i) => {
      phases[i] = (phases[i] + (pitch * ratio) / RATE) % 1;
      v += phases[i] * 2 - 1;
    });
    return Math.tanh(v * 1.2) + (random() - 0.5) * 0.9;
  });
  const out = resonate(voice, [[900, 2.4, 1], [1900, 3, 1], [3300, 4, 0.7]]);
  const formed = shape(out.map((v) => Math.tanh(v * 1.6)), (t) => Math.min(1, t / 0.02) * Math.min(1, ((seconds - t) / 0.75) ** 1.5));
  add(formed, shape(slide(0.9, 110, 34, 0.07), decay(0.24, 0.003)), 1.3);
  return finish(formed);
}

/** Low pounding while it hunts. Stays below its footsteps, which must be heard. */
function chase() {
  const seconds = 4.8; // twelve beats
  const beats = silence(seconds + 0.6);
  for (let i = 0; i < 12; i++) {
    add(beats, shape(slide(0.4, 90, 41, 0.03), decay(0.09, 0.006)), i % 3 === 0 ? 1 : 0.6, i * 0.4);
  }
  // Whole numbers of cycles, so that it repeats without a seam
  const hum = wave(seconds, (t) => {
    const slow = 0.6 + 0.4 * Math.sin((t / seconds) * TAU);
    return 0.16 * slow * (Math.sin(t * TAU * (264 / 4.8)) + Math.sin(t * TAU * (279 / 4.8)) + 0.5 * Math.sin(t * TAU * (560 / 4.8)));
  });
  const out = hum.map((v, i) => v + beats[i]);
  for (let i = out.length; i < beats.length; i++) out[i - out.length] += beats[i];
  return normal([out])[0];
}

// ---------- the building ----------

/** Wind around the house. The gusts repeat after a whole loop. */
function wind(random) {
  const seconds = 16;
  const overlap = 2;
  const cycle = (t, times, shift) => Math.sin((t / seconds) * TAU * times + shift);
  const gust = (t) => 0.5 + 0.26 * cycle(t, 1, 0.4) + 0.16 * cycle(t, 3, 2) + 0.08 * cycle(t, 5, 4);
  const side = () => {
    const air = noise(seconds + overlap, random);
    const out = shape(filter(filter(air, 'band', (t) => 210 + 260 * gust(t), 0.8), 'low', 900), (t) => 0.25 + gust(t));
    add(out, shape(filter(air, 'band', (t) => 560 + 170 * gust(t), 16), (t) => gust(t) ** 3), 0.5); // whistles in gaps
    return seamless(out, overlap);
  };
  return normal([side(), side()]);
}

/** The sound of a big empty room. */
function drone(random) {
  const seconds = 12;
  const tone = (cycles, times, shift) => (t) =>
    Math.sin((t / seconds) * TAU * cycles) * (0.6 + 0.4 * Math.sin((t / seconds) * TAU * times + shift));
  const [a, b, c] = [tone(588, 1, 0), tone(661, 2, 1.5), tone(1177, 3, 3)];
  const air = seamless(filter(noise(seconds + 1, random), 'low', 170), 1);
  return normal([wave(seconds, (t, i) => a(t) + 0.8 * b(t) + 0.22 * c(t) + air[i] * 2.4)])[0];
}

/** Somebody else's water pipes. */
function pipe(random) {
  const out = silence(2.4);
  const f = 170 + random() * 110;
  let at = 0;
  const knocks = 1 + Math.floor(random() * 3);
  for (let i = 0; i < knocks; i++) {
    const partials = [[f, 1, 0.35], [f * 2.76, 0.6, 0.22], [f * 5.4, 0.35, 0.12], [f * 8.93, 0.16, 0.06]];
    add(out, strike(1.5, partials), 1 - i * 0.25, at);
    at += 0.16 + random() * 0.32;
  }
  return finish(out);
}

function drip(random) {
  const pitch = 900 + random() * 500;
  const out = shape(slide(0.5, pitch, pitch * 1.75, 0.05), decay(0.035, 0.002));
  add(out, shape(slide(0.3, pitch * 1.3, pitch * 2, 0.04), decay(0.02, 0.002)), 0.35, 0.11);
  return finish(out);
}

/** Classroom door rolling on its rail, then hitting the frame. */
function slidingDoor(random) {
  const out = silence(1.1);
  const roll = resonate(noise(0.72, random), [[170, 0.9, 1.2], [520, 1.4, 0.6], [1500, 2, 0.16]]);
  add(roll, resonate(pulses(0.72, () => 31, random, 0.12), [[340, 3, 1], [1150, 4, 0.5]]), 1.3);
  add(out, shape(roll, swell(0.72, 0.3, 0.7)), 0.8);
  add(out, shape(slide(0.3, 190, 92, 0.03), decay(0.06)), 0.9, 0.69);
  add(out, burst(0.2, random, 'band', 900, 1, 0.025), 1.1, 0.69);
  add(out, burst(0.2, random, 'band', 2300, 2, 0.02), 0.4, 0.71); // the pane rattles
  return finish(out);
}

const TIN = [[317, 1, 0.12], [742, 0.8, 0.1], [1290, 0.6, 0.07], [2143, 0.4, 0.05], [3370, 0.2, 0.03]];

/** Locker: latch, hinge, and shut again. */
function locker(random) {
  const out = silence(1.25);
  add(out, strike(0.3, TIN), 0.35, 0.01);
  const hinge = resonate(pulses(0.34, (t) => 65 + 190 * t, random, 0.1), [[880, 9, 1], [1930, 11, 0.8], [3150, 12, 0.5]]);
  add(out, shape(hinge, swell(0.34, 0.6)), 1.3, 0.08);
  add(out, strike(0.4, TIN), 0.8, 0.84);
  add(out, burst(0.15, random, 'low', 420, 0.8, 0.03), 1.2, 0.84);
  return finish(out);
}

/** The monster tears the locker open. */
function wrench(random) {
  const out = silence(0.9);
  add(out, strike(0.7, TIN.map(([f, g, d]) => [f * 0.86, g, d * 2.4])), 1);
  add(out, burst(0.4, random, 'band', 700, 0.7, 0.09), 1.6);
  add(out, shape(slide(0.5, 130, 48, 0.04), decay(0.13)), 1.2);
  return finish(out);
}

/** Half of the gate swinging open. */
function gate(random) {
  const out = silence(2.1);
  const groan = pulses(1.6, (t) => 34 + 26 * Math.sin(t * 2.2), random, 0.12);
  add(out, shape(resonate(groan, [[205, 7, 1], [545, 9, 0.9], [1240, 11, 0.5], [2480, 12, 0.25]]), swell(1.6, 0.35, 0.8)), 1.2);
  add(out, shape(filter(noise(1.6, random), 'low', 240), swell(1.6, 0.4)), 0.9);
  add(out, strike(0.6, [[148, 1, 0.2], [391, 0.6, 0.15], [903, 0.3, 0.08]]), 0.6, 1.5);
  return finish(out);
}

/** Chalk on a board: a few hurried strokes. */
function chalk(random) {
  const out = silence(1.9);
  let at = 0.02;
  while (at < 1.55) {
    const seconds = 0.07 + random() * 0.16;
    const scrape = filter(noise(seconds, random), 'band', (t) => 2300 + 1500 * (t / seconds) * (random() < 0.5 ? 1 : 0.6), 2.2);
    add(out, burst(0.04, random, 'band', 1700, 1.6, 0.004), 0.9, at); // the chalk hits the board
    add(out, shape(scrape, swell(seconds, 0.25, 0.8)), 0.55 + random() * 0.3, at + 0.004);
    at += seconds + 0.03 + random() * 0.12;
  }
  return finish(out);
}

/** A small bird before sunrise. */
function bird(random) {
  const out = silence(1.5);
  let at = 0.02;
  const base = 3000 + random() * 900;
  const count = 4 + Math.floor(random() * 4);
  for (let i = 0; i < count && at < 1.25; i++) {
    const seconds = 0.06 + random() * 0.09;
    const from = base * (0.9 + random() * 0.5);
    add(out, shape(slide(seconds, from, from * (0.72 + random() * 0.6), 0.03), swell(seconds, 0.3, 1.5)), 0.6 + random() * 0.4, at);
    at += seconds + 0.04 + random() * 0.14;
  }
  return finish(out);
}

// ---------- things to use ----------

const clicks = (random, list) => {
  const out = silence(0.25);
  for (const [at, f, gain] of list) add(out, burst(0.05, random, 'band', f, 2, 0.004), gain, at);
  return finish(out);
};

const clink = (random) => {
  const out = strike(0.35, [[2380, 1, 0.06], [3910, 0.7, 0.04], [6120, 0.35, 0.03]]);
  add(out, strike(0.2, [[2710, 1, 0.04], [4420, 0.5, 0.03]]), 0.5, 0.07 + random() * 0.02);
  return finish(out);
};

/** A fuse snapping into its socket. */
const install = (random) => {
  const out = silence(0.5);
  for (const at of [0, 0.13, 0.27]) {
    add(out, strike(0.2, [[430, 1, 0.03], [985, 0.7, 0.03], [1720, 0.5, 0.02]]), 0.8, at);
    add(out, burst(0.08, random, 'band', 2600, 1.5, 0.006), 1, at);
  }
  return finish(out);
};

/** The main switch. Loud on purpose: the whole building hears it. */
function power(random) {
  const out = silence(3.2);
  add(out, shape(slide(1.4, 120, 36, 0.06), decay(0.34, 0.002)), 1.2);
  add(out, burst(0.5, random, 'low', 700, 0.8, 0.07), 1.6);
  add(out, strike(1.2, [[205, 1, 0.3], [533, 0.7, 0.2], [1120, 0.5, 0.12], [2210, 0.3, 0.06]]), 0.7);
  [0.34, 0.47, 0.55, 0.9, 1.35].forEach((at) => add(out, burst(0.1, random, 'band', 1500, 1.5, 0.01), 0.7, at)); // relays
  const hum = wave(3, (t) => [1, 2, 3, 4, 6].reduce((v, n) => v + Math.sin(t * TAU * 60 * n) / n, 0));
  add(out, shape(hum, swell(3, 0.35)), 0.16, 0.2);
  return finish(out);
}

/** Fluorescent tube. A whole number of cycles in two seconds. */
function buzz(random) {
  const seconds = 2;
  const gains = Array.from({ length: 24 }, (_, i) => (0.4 + 0.6 * random()) / (1 + i * 0.22));
  const air = seamless(filter(noise(seconds + 0.3, random), 'band', 3600, 1.2), 0.3);
  return normal([wave(seconds, (t, i) => {
    const teeth = gains.reduce((v, g, n) => v + g * Math.sin(t * TAU * 120 * (n + 1) + n * n), 0);
    return teeth * 0.3 + air[i] * 0.35 * (0.5 + 0.5 * Math.sin(t * TAU * 120));
  })])[0];
}

const tone = (seconds, f, harmonics) => shape(
  wave(seconds, (t) => harmonics.reduce((v, g, n) => v + g * Math.sin(t * TAU * f * (n + 1)), 0)),
  (t) => Math.min(1, t / 0.005, (seconds - t) / 0.01),
);
const granted = () => finish(add(add(silence(0.5), tone(0.1, 880, [1, 0.2])), tone(0.22, 1318, [1, 0.2]), 1, 0.13));

/** Echo of a long tiled corridor, for a ConvolverNode. */
export function corridorEcho() {
  const random = seeded(77);
  const side = () => {
    const tail = shape(filter(noise(1.9, random), 'low', (t) => 5200 * Math.exp(-t * 2.1) + 500), (t) => Math.exp(-t / 0.36));
    for (let i = 0; i < 9; i++) tail[Math.round((0.007 + i * 0.011 + random() * 0.008) * RATE)] += (0.9 - i * 0.08) * (random() < 0.5 ? -1 : 1);
    return tail;
  };
  return { channels: normal([side(), side()], 0.9), loop: false };
}

// ---------- the bank ----------

const variants = (count, seed, make) => Array.from({ length: count }, (_, i) => make(seeded(seed + i)));

/** All sounds by name, each a list of variations. */
export function createBank() {
  const mono = (list) => list.map((samples) => ({ channels: [samples], loop: false }));
  const loop = (...channels) => [{ channels, loop: true }];
  return {
    step: mono(variants(6, 100, (r) => step(r, false))),
    run: mono(variants(6, 120, (r) => step(r, true))),
    inhale: mono(variants(3, 140, (r) => breath(r, true, 0.6))),
    exhale: mono(variants(3, 150, (r) => breath(r, false, 0.75))),
    lub: mono([thump(52)]),
    dub: mono([thump(64)]),

    heavyStep: mono(variants(6, 200, heavyStep)),
    stepAbove: mono(variants(6, 206, stepAbove)),
    stepBelow: mono(variants(6, 212, stepBelow)),
    drag: mono(variants(4, 220, drag)),
    crack: mono(variants(5, 240, crack)),
    rasp: loop(rasp(seeded(260))),
    gasp: mono(variants(2, 270, gasp)),
    scream: mono(variants(1, 280, scream)),
    chase: loop(chase()),

    wind: loop(...wind(seeded(300))),
    drone: loop(drone(seeded(310))),
    pipe: mono(variants(4, 320, pipe)),
    drip: mono(variants(4, 330, drip)),
    door: mono(variants(3, 340, slidingDoor)),
    locker: mono(variants(2, 350, locker)),
    wrench: mono(variants(1, 360, wrench)),
    gate: mono(variants(1, 370, gate)),
    buzz: loop(buzz(seeded(380))),
    chalk: mono(variants(3, 390, chalk)),
    bird: mono(variants(4, 395, bird)),

    click: mono(variants(2, 400, (r) => clicks(r, [[0, 2100, 1], [0.034, 3100, 0.7]]))),
    snap: mono(variants(2, 410, (r) => clicks(r, [[0, 1300, 1], [0.07, 1900, 0.8], [0.085, 2800, 0.5]]))),
    clink: mono(variants(2, 420, clink)),
    install: mono(variants(1, 430, install)),
    power: mono(variants(1, 440, power)),
    granted: mono([granted()]),
  };
}
