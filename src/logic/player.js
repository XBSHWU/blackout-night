export const EYE_HEIGHT = 1.65;
export const PLAYER_RADIUS = 0.3;

const WALK_SPEED = 2.0;
const RUN_SPEED = 4.2;
const MAX_STAMINA = 6; // seconds of running
const RECOVERY = 0.8; // stamina seconds regained per second
const MIN_AFTER_EXHAUSTION = 2;

export const createStamina = () => ({ value: MAX_STAMINA, exhausted: false, running: false });

export function updateStamina(s, wantsRun, dt) {
  const running = wantsRun && !s.exhausted && s.value > 0;
  const value = running
    ? Math.max(0, s.value - dt)
    : Math.min(MAX_STAMINA, s.value + RECOVERY * dt);
  const exhausted = value === 0 || (s.exhausted && value < MIN_AFTER_EXHAUSTION);
  return { value, exhausted, running };
}

/** How much out of breath, from 0 to 1. */
export const exertion = (s) => 1 - s.value / MAX_STAMINA;

export const moveSpeed = (running) => (running ? RUN_SPEED : WALK_SPEED);

/** Unit vector on the floor for the pressed keys. yaw 0 looks towards -z, positive turns left. */
export function wishDirection(keys, yaw) {
  const f = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const r = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const len = Math.hypot(f, r);
  if (len === 0) return { x: 0, z: 0 };
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { x: (-sin * f + cos * r) / len, z: (-cos * f - sin * r) / len };
}
