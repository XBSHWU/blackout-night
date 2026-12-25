// A page for listening to every sound on its own: http://localhost:5180/sounds.html
import { createAudio } from './audio/audio.js';
import { LEVEL, REACH } from './audio/soundscape.js';
import { fade, muffle } from './logic/hearing.js';

const audio = createAudio();
const here = { x: 0, z: 0 };
const WALL = [{ minX: -50, maxX: 50, minZ: -2.1, maxZ: -1.9 }];

const play = (name, options = {}) => audio.engine.play(name, { gain: LEVEL[name], echo: 0.1, ...options });

/** A sound at a place, exactly as loud as in the game. */
function at(name, x, z, { delay = 0, walls = [] } = {}) {
  const { gain, cutoff } = muffle(here, { x, z }, walls);
  const loud = LEVEL[name] * gain * fade(Math.hypot(x, z), REACH[name]);
  audio.engine.play(name, { at: { x, y: 0.1, z }, gain: loud, cutoff, echo: 0.3, delay });
}

const walk = (points, seconds, options) => points.forEach(([x, z], i) => {
  at('heavyStep', x, z, { ...options, delay: 0.05 + i * seconds });
  if (i % 2 && seconds > 0.4) at('drag', x, z, { ...options, delay: 0.05 + (i + 0.55) * seconds });
});

const DEMOS = [
  ['從左邊走到右邊', () => walk(Array.from({ length: 11 }, (_, i) => [i * 1.2 - 6, -1.5]), 0.5)],
  ['繞著你走一圈', () => walk(Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return [-Math.sin(a) * 3, -Math.cos(a) * 3];
  }), 0.5)],
  ['從 14 公尺外走到你面前', () => walk(Array.from({ length: 20 }, (_, i) => [0, i * 0.66 - 14]), 0.5)],
  ['在牆的另一邊，從左到右', () => walk(Array.from({ length: 11 }, (_, i) => [i * 1.2 - 6, -4]), 0.5, { walls: WALL })],
  ['追過來', () => walk(Array.from({ length: 14 }, (_, i) => [0.6, 14.5 - i * 1.02]), 0.41)],
];

const one = (name) => () => play(name);
const GROUPS = [
  ['怪物', '巡邏時的腳步聲分得出左右和遠近，是整個遊戲最重要的聲音。', [
    ['腳步', one('heavyStep')], ['樓上的腳步', one('stepAbove')], ['樓下的腳步', one('stepBelow')], ['拖腳', one('drag')], ['關節', one('crack')], ['發現你', one('gasp')], ['抓到你（大聲）', one('scream')],
    ['拉開櫃子', one('wrench')], ['呼吸聲', 'rasp'], ['追逐時的鼓聲', 'chase'],
  ]],
  ['你自己', '', [
    ['走路', () => [0, 0.37, 0.74, 1.11].forEach((delay) => play('step', { delay }))],
    ['奔跑', () => [0, 0.26, 0.52, 0.78, 1.04].forEach((delay) => play('run', { delay }))],
    ['喘氣', () => [0, 1.05, 2.1].forEach((d) => { play('inhale', { delay: d, gain: LEVEL.breath }); play('exhale', { delay: d + 0.5, gain: LEVEL.breath }); })],
    ['心跳', () => [0, 0.62, 1.24, 1.86].forEach((d) => { play('lub', { delay: d, gain: LEVEL.heart }); play('dub', { delay: d + 0.16, gain: LEVEL.heart * 0.7 }); })],
  ]],
  ['學校', '', [
    ['風', 'wind'], ['空曠的低鳴', 'drone'], ['水管', one('pipe')], ['水滴', one('drip')], ['拉門', one('door')],
    ['躲進櫃子', one('locker')], ['日光燈', 'buzz'], ['大門', one('gate')],
    ['粉筆', one('chalk')], ['清晨的鳥', one('bird')],
  ]],
  ['機關', '', [
    ['手電筒', one('click')], ['撿保險絲', one('clink')], ['裝保險絲', one('install')], ['拉起總開關（大聲）', one('power')], ['門鎖打開', one('granted')],
  ]],
];

const loops = {};
function button(label, action) {
  const b = document.createElement('button');
  b.textContent = label;
  const repeats = typeof action === 'string';
  if (repeats) b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    audio.unlock({ walls: [], bounds: {} });
    audio.resume();
    audio.engine.listen({ ...here, yaw: 0 });
    if (!repeats) {
      action();
      return;
    }
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    loops[action] ??= audio.engine.loop(action);
    loops[action].set({ gain: on ? LEVEL[action] : 0 });
  });
  return b;
}

function group([title, note, buttons]) {
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = title;
  const row = document.createElement('div');
  row.className = 'row';
  row.append(...buttons.map(([label, action]) => button(label, action)));
  section.append(heading);
  if (note) {
    const p = document.createElement('p');
    p.textContent = note;
    section.append(p);
  }
  section.append(row);
  return section;
}

const volume = document.getElementById('volume');
volume.value = audio.volume * 100;
volume.addEventListener('input', () => audio.setVolume(volume.value / 100));

const status = document.getElementById('status');
if (await audio.load()) {
  status.textContent = '';
  document.getElementById('groups').append(
    group(['方向和遠近', '閉上眼睛聽，你應該分得出牠在哪一邊、是靠近還是遠離。', DEMOS]),
    ...GROUPS.map(group),
  );
} else status.textContent = '這個瀏覽器無法播放聲音。';

if (import.meta.env.DEV) window.__audio = audio;
