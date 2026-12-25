// The quiet scares. None of them comes with a sudden noise, and none lies about where the monster is.
import { inReach } from './floors.js';
import { clearLine } from './senses.js';

/** The lamps light up one after the other; the last one needs this long. */
export const REVEAL_SECONDS = 3.2;

/**
 * When the power comes back, the lamps reveal the monster at the `farEnd` of the corridor. That also
 * makes the last part fair: it never happens to be right next door. It is only moved if the player
 * cannot see it and it is not after the player already. Returns whether it was moved.
 */
export function revealMonster(monster, player, blockers, farEnd) {
  const hunting = monster.state === 'notice' || monster.state === 'chase';
  const there = inReach(player, monster);
  if (hunting || (there && clearLine(player, there, blockers))) return false;
  monster.appear(farEnd, REVEAL_SECONDS);
  return true;
}

/** Whether the writing on a blackboard (data/boards.js) may change now: only when it is time, and never before the player's eyes. */
export function boardChanges(board, quest, player, playerRoom, blockers) {
  return board.changes(quest) && playerRoom !== board.room && !clearLine(player, { x: board.x + 0.3, z: board.z }, blockers);
}
