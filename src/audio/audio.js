import { createEngine } from './engine.js';
import { createSoundscape } from './soundscape.js';
import { RATE } from './synth.js';

const STORED = 'blackout-night-volume';

function storedVolume() {
  try {
    const value = parseFloat(localStorage.getItem(STORED));
    return value >= 0 && value <= 1 ? value : 0.8;
  } catch {
    return 0.8; // storage is switched off
  }
}

/**
 * Everything the game needs for sound. If sound does not work, the game goes on without it.
 * Browsers only allow sound after a click, so nothing plays before unlock().
 */
export function createAudio() {
  let data = null;
  let engine = null;
  let soundscape = null;
  let playing = false;
  let volume = storedVolume();
  let sleeping;

  const rest = (seconds) => {
    clearTimeout(sleeping);
    sleeping = setTimeout(() => !playing && engine.context.suspend(), seconds * 1000);
  };
  const tell = (method) => (...args) => soundscape?.[method](...args);

  const audio = {
    get volume() {
      return volume;
    },
    get engine() {
      return engine;
    },

    /** Computes the sounds. Resolves to whether that worked. */
    load() {
      return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./synth.worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = (e) => {
          data = e.data;
          worker.terminate();
          resolve(true);
        };
        worker.onerror = (e) => reject(new Error(e.message || 'the worker did not start'));
      }).catch((error) => {
        console.warn('No sound:', error);
        return false;
      });
    },

    /** Call this from a click. `building`: { walls, bounds } */
    unlock(building) {
      if (!data) return;
      if (!engine) {
        try {
          engine = createEngine(new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }), data);
        } catch (error) {
          console.warn('No sound:', error);
          data = null;
          return;
        }
        engine.setVolume(volume);
        engine.fadeGame(0, 0.001);
        soundscape = createSoundscape(engine, building);
      }
      engine.context.resume();
    },

    resume() {
      if (!engine) return;
      playing = true;
      clearTimeout(sleeping);
      engine.context.resume();
      engine.fadeGame(1, 0.08);
    },

    /** Fades out and then stops using the sound card. */
    pause(seconds = 0.15) {
      if (!engine) return;
      playing = false;
      engine.fadeGame(0, seconds / 3);
      rest(seconds + 0.3);
    },

    setVolume(value) {
      volume = value;
      engine?.setVolume(value);
      try {
        localStorage.setItem(STORED, String(value));
      } catch {
        // storage is switched off
      }
    },

    /** Its footsteps from left to right, to set the volume and check the headphones. */
    preview() {
      if (!engine || playing) return;
      engine.context.resume();
      engine.listen({ x: 0, z: 0, yaw: 0 });
      [-3, -1, 1, 3].forEach((x, i) =>
        engine.play('heavyStep', { at: { x, y: 0.1, z: -1 }, gain: 0.45, delay: 0.05 + i * 0.5, echo: 0.1, bus: 'menu' }));
      rest(2.8);
    },
  };
  for (const method of ['reset', 'update', 'footstep', 'heartbeat', 'use', 'event', 'attack']) audio[method] = tell(method);
  return audio;
}
