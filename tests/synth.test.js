import test from 'node:test';
import assert from 'node:assert/strict';
import { RATE, corridorEcho, createBank } from '../src/audio/synth.js';

const bank = createBank();
const every = Object.entries(bank).flatMap(([name, list]) => list.map((sound, i) => ({ name: `${name} ${i}`, ...sound })));

test('every sound is clean: no broken values, no clipping, not silent', () => {
  for (const { name, channels } of [...every, { name: 'echo', ...corridorEcho() }]) {
    for (const samples of channels) {
      let peak = 0;
      for (const v of samples) {
        assert.ok(Number.isFinite(v), `${name} has a broken value`);
        peak = Math.max(peak, Math.abs(v));
      }
      assert.ok(peak <= 1.0001, `${name} clips at ${peak}`);
      assert.ok(peak > 0.5, `${name} is almost silent (${peak})`);
    }
  }
});

test('single sounds end in silence, so they do not click', () => {
  for (const { name, channels, loop } of every) {
    if (!loop) assert.ok(Math.abs(channels[0].at(-1)) < 0.01, `${name} ends at ${channels[0].at(-1)}`);
  }
});

test('repeating sounds have no jump where they start over', () => {
  for (const { name, channels, loop } of every) {
    if (!loop) continue;
    for (const s of channels) {
      let largest = 0;
      for (let i = 1; i < s.length; i++) largest = Math.max(largest, Math.abs(s[i] - s[i - 1]));
      assert.ok(Math.abs(s[0] - s.at(-1)) <= largest * 1.05, `${name} jumps`);
    }
  }
});

test('the same sounds come out every time', () => {
  const again = createBank();
  for (const name of ['heavyStep', 'scream', 'wind']) assert.deepEqual(again[name][0].channels[0], bank[name][0].channels[0]);
});

test('variations of a footstep differ', () => {
  for (const name of ['step', 'run', 'heavyStep']) {
    const [a, b] = bank[name].map((s) => s.channels[0]);
    assert.ok(a.some((v, i) => Math.abs(v - b[i]) > 0.1), name);
  }
});

test('the heavy footstep has enough high notes to tell its direction', () => {
  // Ears tell left from right mainly by what lies above 1.5 kHz.
  for (const { channels } of bank.heavyStep) {
    const s = channels[0];
    const a = Math.exp((-2 * Math.PI * 1500) / RATE);
    let [low, high, all] = [0, 0, 0];
    for (const v of s) {
      low = low * a + v * (1 - a);
      high += (v - low) ** 2;
      all += v * v;
    }
    assert.ok(high / all > 0.08, `only ${((high / all) * 100).toFixed(1)} % above 1.5 kHz`);
  }
});
