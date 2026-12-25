const FULL_SECONDS = 180;
const LOW = 0.15;

export const createBattery = () => ({ charge: 1, on: true });

export const toggle = (b) => ({ ...b, on: !b.on && b.charge > 0 });

export function drain(b, dt) {
  if (!b.on) return b;
  const charge = Math.max(0, b.charge - dt / FULL_SECONDS);
  return { charge, on: charge > 0 };
}

const COMFORTABLE = 1.9; // metres

/** Factor for the beam when it hits something close by, so that a wall in front of your nose is not pure white. */
export const nearDimming = (distance) => Math.min(1, Math.max(0.15, distance) / COMFORTABLE) ** 1.5;

/** Light strength from 0 to 1. Below 15 % charge it dims and flickers. */
export function brightness(b, time) {
  if (!b.on || b.charge <= 0) return 0;
  if (b.charge >= LOW) return 1;
  const base = 0.45 + 0.55 * (b.charge / LOW);
  const flicker = Math.sin(time * 23) * Math.sin(time * 7.3) * Math.sin(time * 3.1);
  return flicker > 0.45 ? base * 0.25 : base;
}
