import {
  BALL_FRICTION,
  BALL_RESTITUTION,
  CUSHION_FRICTION,
  CUSHION_RESTITUTION,
  MIN_REBOUND,
  R,
} from './constants';
import { settleMotion, type Ball, type Vec2 } from './ball';

/** Turns a unit-mass impulse at the contact point `R·n` into spin. */
function addSpin(b: Ball, n: Vec2, jx: number, jy: number, jz: number): void {
  const k = 5 / (2 * R);
  b.w.x += k * n.y * jz;
  b.w.y -= k * n.x * jz;
  b.w.z += k * (n.x * jy - n.y * jx);
}

/** Surface velocity of a ball at the contact point `R·n`, from spin alone. */
function surface(b: Ball, n: Vec2): { x: number; y: number; z: number } {
  return {
    x: -R * b.w.z * n.y,
    y: R * b.w.z * n.x,
    z: R * (b.w.x * n.y - b.w.y * n.x),
  };
}

/** Speed at which `a` closes on `b` along `n`, the unit vector from a to b. */
export function closingSpeed(a: Ball, b: Ball, n: Vec2): number {
  return (a.v.x - b.v.x) * n.x + (a.v.y - b.v.y) * n.y;
}

/**
 * Pushes two balls apart with normal impulse `jn` (per unit mass) plus the
 * friction it allows, which gives throw and passes on a little spin. Balls are
 * kept on the cloth, so vertical impulses only change spin.
 */
export function pushApart(a: Ball, b: Ball, n: Vec2, jn: number): void {
  const m = { x: -n.x, y: -n.y };
  const sa = surface(a, n);
  const sb = surface(b, m);
  const along = closingSpeed(a, b, n);
  const tx = a.v.x - b.v.x - along * n.x + sa.x - sb.x;
  const ty = a.v.y - b.v.y - along * n.y + sa.y - sb.y;
  const tz = sa.z - sb.z;
  const rub = Math.hypot(tx, ty, tz);
  const jt = rub > 1e-12 ? Math.min(BALL_FRICTION * jn, rub / 7) / rub : 0;

  a.v.x -= jn * n.x + jt * tx;
  a.v.y -= jn * n.y + jt * ty;
  b.v.x += jn * n.x + jt * tx;
  b.v.y += jn * n.y + jt * ty;
  addSpin(a, n, -jt * tx, -jt * ty, -jt * tz);
  addSpin(b, m, jt * tx, jt * ty, jt * tz);
}

/** Two balls collide with nothing else touching them. Returns the closing speed. */
export function collideBalls(a: Ball, b: Ball): number {
  const dx = b.p.x - a.p.x;
  const dy = b.p.y - a.p.y;
  const dist = Math.hypot(dx, dy);
  const n = { x: dx / dist, y: dy / dist };

  // Remove rounding overlap so it cannot build up over many contacts.
  const push = (2 * R - dist) / 2;
  if (push > 0) {
    a.p.x -= n.x * push;
    a.p.y -= n.y * push;
    b.p.x += n.x * push;
    b.p.y += n.y * push;
  }

  const along = closingSpeed(a, b, n);
  const closing = Math.max(0, along);
  // Ends with the balls separating at `rebound`, whatever they were doing.
  const rebound = Math.max(BALL_RESTITUTION * closing, MIN_REBOUND);
  pushApart(a, b, n, Math.max(0, (along + rebound) / 2));
  settleMotion(a);
  settleMotion(b);
  return closing;
}

/**
 * A ball meets a cushion whose face normal is `n` (pointing at the ball).
 * Contact is treated as level with the ball's centre. Returns the closing speed.
 */
export function collideCushion(b: Ball, n: Vec2): number {
  const along = b.v.x * n.x + b.v.y * n.y;
  const closing = Math.max(0, -along);
  const jn = closing + Math.max(CUSHION_RESTITUTION * closing, MIN_REBOUND);

  const m = { x: -n.x, y: -n.y };
  const s = surface(b, m);
  const tx = b.v.x - along * n.x + s.x;
  const ty = b.v.y - along * n.y + s.y;
  const rub = Math.hypot(tx, ty, s.z);
  const jt = rub > 1e-12 ? Math.min(CUSHION_FRICTION * jn, (2 * rub) / 7) / rub : 0;

  b.v.x += jn * n.x - jt * tx;
  b.v.y += jn * n.y - jt * ty;
  addSpin(b, m, -jt * tx, -jt * ty, -jt * s.z);
  settleMotion(b);
  return closing;
}
