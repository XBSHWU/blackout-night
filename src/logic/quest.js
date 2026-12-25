// The rules for getting out: three fuses, the fuse box, the gate.
// Every action returns { quest, hint } and leaves the old quest unchanged.
import { floorOf, FLOORS } from './floors.js';

export const FUSES = FLOORS; // one on every storey
export const BATTERIES_PER_FLOOR = 2;
const BATTERY_CHARGE = 0.5;
const NEARLY_FULL = 0.9;

/** Picks `count` spots, each in a different room. */
export function pickSpots(spots, count, random = Math.random) {
  const pool = [...spots];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const rooms = new Set();
  const picked = pool.filter((s) => !rooms.has(s.room) && rooms.add(s.room)).slice(0, count);
  if (picked.length < count) throw new Error(`only ${picked.length} rooms for ${count} items`);
  return picked;
}

/** Picks `count` spots on every storey, from the ground floor up. */
export const pickOnEachFloor = (spots, count, random) =>
  Array.from({ length: FLOORS }, (_, floor) => pickSpots(spots.filter((s) => floorOf(s) === floor), count, random)).flat();

export const createQuest = () => ({
  hasFlashlight: false,
  carried: 0, // fuses in the pocket
  searched: [], // storeys whose fuse has been found
  installed: 0, // fuses in the box
  power: false,
  gateOpen: false,
  escaped: false,
});

export function takeFuse(quest, floor) {
  const searched = [...quest.searched, floor];
  const left = Array.from({ length: FLOORS }, (_, i) => i).filter((i) => !searched.includes(i));
  const hint = left.length === 0
    ? '三個保險絲都找到了。配電箱在 1 樓走廊的盡頭'
    : `找到 ${floor + 1} 樓的保險絲了，${left.reverse().map((i) => i + 1).join('、')} 樓還有`;
  return { quest: { ...quest, carried: quest.carried + 1, searched }, hint };
}

export function useFuseBox(quest) {
  if (quest.power) return { quest, hint: '' };
  if (quest.carried > 0) {
    const installed = quest.installed + quest.carried;
    const hint = installed === FUSES ? '保險絲裝好了，可以拉起總開關' : `還缺 ${FUSES - installed} 個保險絲`;
    return { quest: { ...quest, installed, carried: 0 }, hint };
  }
  if (quest.installed < FUSES) return { quest, hint: `還缺 ${FUSES - quest.installed} 個保險絲` };
  return { quest: { ...quest, power: true }, hint: '電力恢復了' };
}

export function useGate(quest) {
  if (quest.gateOpen) return { quest, hint: '' };
  if (!quest.power) return { quest, hint: '電子鎖打不開，要先恢復電力' };
  return { quest: { ...quest, gateOpen: true }, hint: '' };
}

/** Adds a battery to the flashlight, unless most of it would go to waste. */
export function takeBattery(battery) {
  if (battery.charge > NEARLY_FULL) return { battery, taken: false, hint: '手電筒的電還很滿，先留著' };
  const hint = battery.charge <= 0 ? '換上電池了，按 F 打開手電筒' : '換上電池了';
  return { battery: { ...battery, charge: Math.min(1, battery.charge + BATTERY_CHARGE) }, taken: true, hint };
}
