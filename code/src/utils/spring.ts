/**
 * Analytical damped harmonic oscillator ported from bilalgursen/liquid-glass (MIT)
 * with Emil Kowalski's quick UI motion budget (<= 260 ms, crisp deceleration, 100% interruptible).
 */
export interface SpringState {
  x: number;
  v: number;
}

export interface SpringParams {
  /** Angular frequency (rad/s) — higher = faster snap. */
  omega: number;
  /** Damping ratio (1 = critically damped, < 1 = subtle organic settle). */
  zeta: number;
}

/** Crisp sliding segmented-control pill (~210 ms settle, ~1% micro-settle, zero wobble). */
export const SLIDE_SPRING: SpringParams = { omega: 27, zeta: 0.86 };

/** Advance a 1D spring analytically by `dt` seconds. Returns true while still moving. */
export function stepSpring(s: SpringState, target: number, { omega, zeta }: SpringParams, dt: number): boolean {
  const d = s.x - target;
  if (zeta >= 0.9995) {
    const b = s.v + omega * d;
    const e = Math.exp(-omega * dt);
    s.x = target + (d + b * dt) * e;
    s.v = (s.v - omega * b * dt) * e;
  } else {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const b = (s.v + zeta * omega * d) / wd;
    const e = Math.exp(-zeta * omega * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    const x = (d * cos + b * sin) * e;
    s.x = target + x;
    s.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
  }
  const scale = Math.max(1, Math.abs(target));
  const settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale;
  if (settled) {
    s.x = target;
    s.v = 0;
  }
  return !settled;
}
