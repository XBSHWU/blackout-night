import { FUSES } from '../logic/quest.js';

const $ = (id) => document.getElementById(id);

/** All text and meters on top of the 3D view. */
export function createUi() {
  const el = {
    menu: $('menu'), message: $('message'), start: $('start'), hud: $('hud'), fade: $('fade'), danger: $('danger'),
    battery: $('battery'), fill: $('battery-fill'), fuses: $('fuses'), hint: $('hint'),
    prompt: $('prompt'), promptText: $('prompt-text'), volume: $('volume'), lids: $('lids'), skip: $('skip'), soundNote: $('sound-note'),
  };
  let hintTimer;
  let skipTimer;

  const hint = (text, seconds = 4) => {
    clearTimeout(hintTimer);
    el.hint.textContent = text;
    hintTimer = setTimeout(() => (el.hint.textContent = ''), seconds * 1000);
  };
  /** `scenic`: the menu leaves the scene behind it visible. */
  const showMenu = (message, button, scenic = false) => {
    el.menu.hidden = false;
    el.skip.hidden = true;
    el.menu.classList.toggle('scenic', scenic);
    el.hud.hidden = true;
    el.message.textContent = message;
    el.start.textContent = button;
  };

  const duration = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    return `${minutes > 0 ? `${minutes} 分 ` : ''}${Math.floor(seconds % 60)} 秒`;
  };
  const hideHud = () => {
    hint('');
    el.hud.hidden = true;
  };

  return {
    hint,
    hideHud,
    /** Says for a moment how to skip what is being shown. */
    skippable() {
      clearTimeout(skipTimer);
      el.skip.hidden = false;
      skipTimer = setTimeout(() => (el.skip.hidden = true), 2500);
    },
    /** The player's eyelids, from 0 (closed) to 1. */
    eyes(open) {
      el.lids.hidden = open >= 1;
      el.lids.style.setProperty('--open', open.toFixed(3));
    },
    onStart: (action) => el.start.addEventListener('click', action),
    /** `change` gets values from 0 to 1 while the slider moves, `done` is called when it is let go. */
    onVolume(value, change, done) {
      el.volume.value = Math.round(value * 100);
      el.volume.addEventListener('input', () => change(el.volume.value / 100));
      el.volume.addEventListener('change', done);
    },
    noSound() {
      el.volume.disabled = true;
      el.soundNote.textContent = '這個瀏覽器無法播放聲音，遊戲仍然可以玩：畫面邊緣泛紅就是牠靠近了';
    },
    loading: (part) => (el.start.textContent = `載入中… ${Math.round(part * 100)}%`),
    ready() {
      el.start.disabled = false;
      el.start.textContent = '開始';
    },
    playing() {
      el.menu.hidden = true;
      el.hud.hidden = false;
    },
    paused: () => showMenu('遊戲暫停。', '繼續'),
    busy: () => (el.message.textContent = '瀏覽器還沒準備好，請等一秒再按一次「繼續」。'),
    escaped({ seconds, hides, chases }) {
      const story = '你逃出來了。\n天亮後，警衛說昨晚學校沒有停電。';
      showMenu(`${story}\n\n花了 ${duration(seconds)}，躲了 ${hides} 次，被追了 ${chases} 次。`, '再玩一次', true);
    },
    /** The screen goes black, then the menu offers another try. `whenDark` can change the scene unseen. */
    caught({ seconds, fuses }, tip, whenDark) {
      hideHud();
      el.fade.classList.add('on');
      setTimeout(() => {
        whenDark();
        showMenu(`牠抓到你了。\n你撐了 ${duration(seconds)}，找到 ${fuses} 個保險絲。\n\n${tip}`, '再試一次', true);
        el.fade.classList.remove('on');
      }, 900);
    },
    /** Darkness closing in from the edges of the screen, from 0 to 1. */
    danger: (level) => (el.danger.style.opacity = level.toFixed(3)),
    failed(error) {
      console.error(error);
      showMenu(`遊戲無法開始：${error.message}。請重新整理頁面再試一次。`, '');
      el.message.classList.add('error');
      el.start.hidden = true;
    },
    prompt(text) {
      el.prompt.hidden = !text;
      if (el.promptText.textContent !== text) el.promptText.textContent = text;
    },
    /** `floor` counts from 0. */
    status(battery, quest, floor) {
      const percent = Math.ceil(battery.charge * 100);
      el.battery.hidden = !quest.hasFlashlight;
      el.fill.style.width = `${percent}%`;
      el.battery.setAttribute('aria-valuenow', percent);
      el.battery.classList.toggle('low', battery.charge < 0.15);
      el.battery.classList.toggle('off', !battery.on);
      const here = quest.searched.includes(floor) ? '，這層的找到了' : '';
      const fuses = `${floor + 1} 樓　保險絲 ${quest.carried + quest.installed}／${FUSES}${here}`;
      if (el.fuses.textContent !== fuses) el.fuses.textContent = fuses;
    },
  };
}
