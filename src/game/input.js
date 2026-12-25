const MOVES = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run',
};
const SENSITIVITY = 0.0021;
const PITCH_LIMIT = 1.45;

/**
 * Keyboard and mouse. If the browser cannot capture the mouse, looking around
 * works by holding a mouse button and dragging instead.
 */
export function createInput(canvas, { onPlay, onPause, onFlashlight, onInteract, onBusy }) {
  const input = { keys: {}, yaw: 0, pitch: 0, playing: false, dragging: false };
  let captured = false; // the mouse was captured at least once, so capturing works here
  let held = false;

  const play = (dragging) => {
    input.dragging = dragging;
    input.playing = true;
    onPlay(dragging);
  };
  const pause = () => {
    if (!input.playing) return;
    input.playing = false;
    held = false;
    input.keys = {};
    onPause();
  };

  input.start = async () => {
    try {
      if (!canvas.requestPointerLock) throw new Error('unsupported');
      await canvas.requestPointerLock();
      captured = true;
      play(false);
    } catch {
      // Browsers refuse to capture again right after Esc; that is not a missing feature.
      if (captured) onBusy();
      else play(true);
    }
  };

  /** Ends play without showing the pause menu. */
  input.stop = () => {
    input.playing = false;
    input.keys = {};
    held = false;
    if (document.pointerLockElement) document.exitPointerLock();
  };

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== canvas && !input.dragging) pause();
  });
  window.addEventListener('blur', () => {
    input.keys = {};
    held = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    document.exitPointerLock?.();
    pause();
  });

  window.addEventListener('keydown', (e) => {
    if (!input.playing) return;
    if (MOVES[e.code]) {
      input.keys[MOVES[e.code]] = true;
      e.preventDefault();
    } else if (e.code === 'KeyF' && !e.repeat) onFlashlight();
    else if (e.code === 'KeyE' && !e.repeat) onInteract();
    else if (e.code === 'Escape') pause();
  });
  window.addEventListener('keyup', (e) => {
    if (MOVES[e.code]) input.keys[MOVES[e.code]] = false;
  });

  canvas.addEventListener('mousedown', () => (held = true));
  window.addEventListener('mouseup', () => (held = false));
  window.addEventListener('mousemove', (e) => {
    if (!input.playing || (input.dragging && !held)) return;
    // Some browsers report one huge jump when the mouse is captured.
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    input.yaw -= e.movementX * SENSITIVITY;
    input.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, input.pitch - e.movementY * SENSITIVITY));
  });
  return input;
}
