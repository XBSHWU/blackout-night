// Blackboards: what they say at first, and what they say once the player has got further.
import { onFloor } from '../logic/floors.js';

const found = (quest) => quest.carried + quest.installed;

export const BOARDS = [
  { ...onFloor(2, { x: -11.86, z: -4.4 }), room: 'classA', first: '今天也要準時回家', later: '你還沒回家', changes: (q) => found(q) >= 1 },
  { ...onFloor(1, { x: -3.86, z: 4.4 }), room: 'media', first: '牠聽得見', later: '別出聲', changes: (q) => found(q) >= 2 },
  { ...onFloor(0, { x: -3.86, z: -4.4 }), room: 'meeting', first: '不要跑', later: '快跑', changes: (q) => q.power },
];
