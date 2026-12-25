// Behind the start screen: the corridor under one bad lamp. Each time it goes out, the monster has moved.

const PLACES = [null, 6.2, 2.4, -1.1, -4.6]; // where it stands along the corridor, one after the other
const FACING = -Math.PI / 2;

const between = (lo, hi) => lo + Math.random() * (hi - lo);

export function createTitle({ camera, power, monster: view }) {
  const figure = { x: 0, z: 0.15, facing: FACING, head: 0, speed: 0, state: 'patrol', listening: 1 };
  let place = 0;
  let lamp = 'on'; // 'on' → 'off' → 'on' …
  let left = 3;

  function stand() {
    const x = PLACES[place];
    view.root.visible = x !== null;
    if (x !== null) figure.x = x;
    view.reset();
  }

  return {
    start() {
      place = 0;
      lamp = 'on';
      left = 3;
      stand();
    },
    stop() {
      view.root.visible = true;
      power.show(null);
    },
    /** Returns whether shadows have changed. */
    update(dt, time) {
      let moved = false;
      left -= dt;
      if (left < 0) {
        lamp = lamp === 'on' ? 'off' : 'on';
        if (lamp === 'on') left = between(3.5, 6);
        else {
          const wasClosest = place === PLACES.length - 1;
          place = (place + 1) % PLACES.length;
          left = wasClosest ? 1.8 : between(0.35, 0.6); // gone again after a longer darkness
          stand();
          moved = true;
        }
      }
      // A tube that is about to give up: it trembles a little, more so right before it goes out.
      const tremble = 0.06 * Math.sin(time * 47) * Math.sin(time * 13) - (left < 0.35 ? 0.35 * (Math.sin(time * 70) > 0 ? 1 : 0) : 0);
      power.show([0, lamp === 'on' ? 1 + tremble : 0, 0], true);
      figure.head = 0.25 * Math.sin(time * 0.4);
      if (view.root.visible && view.update(dt, figure, time)) moved = true;

      camera.position.set(-13.4 + 0.12 * Math.sin(time * 0.13), 1.42 + 0.02 * Math.sin(time * 0.9), 0.35);
      camera.rotation.set(-0.01, FACING + 0.24 + 0.012 * Math.sin(time * 0.21), 0);
      return moved;
    },
  };
}
