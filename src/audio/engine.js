import { RATE } from './synth.js';

// Plays the sounds of the bank through the Web Audio API.
//
//   sound → muffling → loudness → direction (HRTF) → ears ─┐
//                          └────→ echo ──────────────→ ears ┴→ game → volume → limiter → headphones
//
// `ears` turns dull inside a locker; `game` is faded out while the game is paused.

const OPEN = 20000; // Hz: lets everything through
const HEAD = 1.65;

/** `context` can also be an OfflineAudioContext, for measuring. */
export function createEngine(context, { bank, echo }) {
  const toBuffer = ({ channels }) => {
    const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: RATE });
    channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
    return buffer;
  };
  const buffers = Object.fromEntries(Object.entries(bank).map(([name, list]) => [name, list.map(toBuffer)]));
  const node = (Type, options, target) => {
    const made = new Type(context, options);
    made.connect(target);
    return made;
  };

  // The limiter raises everything a little by itself; this takes it back and keeps the peaks below 1.
  const output = node(GainNode, { gain: 0.95 }, context.destination);
  const limiter = node(DynamicsCompressorNode, { threshold: -9, knee: 6, ratio: 20, attack: 0.002, release: 0.2 }, output);
  const volume = node(GainNode, { gain: 1 }, limiter);
  const game = node(GainNode, { gain: 1 }, volume);
  const ears = node(BiquadFilterNode, { type: 'lowpass', frequency: OPEN, Q: -3 }, game);
  const echoes = node(ConvolverNode, { buffer: toBuffer(echo) }, ears);
  const buses = { world: ears, own: game, menu: volume };

  const glide = (param, value, seconds) => param.setTargetAtTime(value, context.currentTime, seconds);

  function place(panner, { x, y = HEAD, z }) {
    panner.positionX.value = x;
    panner.positionY.value = y;
    panner.positionZ.value = z;
  }

  function voice(buffer, { at = null, gain = 1, rate = 1, cutoff = OPEN, echo: wet = 0, bus = at ? 'world' : 'own', loop = false }) {
    // Distance is part of `gain` already, so the panner only gives the direction.
    const target = at ? node(PannerNode, { panningModel: 'HRTF', rolloffFactor: 0 }, buses[bus]) : buses[bus];
    if (at) place(target, at);
    const level = node(GainNode, { gain }, target);
    const send = wet > 0 ? node(GainNode, { gain: wet }, echoes) : null;
    if (send) level.connect(send);
    const tone = node(BiquadFilterNode, { type: 'lowpass', frequency: cutoff, Q: -3 }, level);
    const source = node(AudioBufferSourceNode, { buffer, playbackRate: rate, loop }, tone);
    return { source, tone, level, target };
  }

  const lastPick = {};
  function pick(name) {
    const list = buffers[name];
    if (!list) throw new Error(`no sound called ${name}`);
    let i = Math.floor(Math.random() * list.length);
    if (i === lastPick[name]) i = (i + 1) % list.length; // never the same footstep twice in a row
    lastPick[name] = i;
    return list[i];
  }

  return {
    context,

    /** Plays a sound once. `at` { x, y, z } gives it a direction; without it, it is inside the head. */
    play(name, { delay = 0, ...options } = {}) {
      voice(pick(name), options).source.start(context.currentTime + delay);
    },

    /** Starts a repeating sound, silent at first. */
    loop(name, options = {}) {
      const v = voice(buffers[name][0], { ...options, gain: 0, loop: true });
      v.source.start();
      return {
        set({ gain, cutoff, rate, at }, seconds = 0.08) {
          if (gain !== undefined) glide(v.level.gain, gain, seconds);
          if (cutoff !== undefined) glide(v.tone.frequency, cutoff, seconds);
          if (rate !== undefined) glide(v.source.playbackRate, rate, seconds);
          if (at) place(v.target, at);
        },
      };
    },

    /** yaw 0 looks towards -z, a positive yaw to the left. */
    listen({ x, y = HEAD, z, yaw }) {
      const l = context.listener;
      const forward = [-Math.sin(yaw), 0, -Math.cos(yaw)];
      if (l.positionX) {
        [l.positionX.value, l.positionY.value, l.positionZ.value] = [x, y, z];
        [l.forwardX.value, l.forwardY.value, l.forwardZ.value] = forward;
      } else {
        l.setPosition(x, y, z); // older Firefox
        l.setOrientation(...forward, 0, 1, 0);
      }
    },

    /** Dulls everything outside, for sitting in a locker. */
    cover: (covered) => glide(ears.frequency, covered ? 3000 : OPEN, 0.12),
    setVolume: (value) => glide(volume.gain, value ** 2, 0.03),
    fadeGame: (value, seconds) => glide(game.gain, value, seconds),
  };
}
