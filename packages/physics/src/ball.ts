import { G, MASS, MU_ROLL, MU_SLIDE, R, SPIN_DECEL } from './constants';

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 extends Vec2 {
  z: number;
}

/** `spinning` means turning on the spot. */
export type Motion = 'still' | 'spinning' | 'rolling' | 'sliding' | 'pocketed';

export interface Ball {
  id: number;
  motion: Motion;
  p: Vec2;
  v: Vec2;
  /** Angular velocity; positive z is anticlockwise seen from above. */
  w: Vec3;
}

export function ballAt(id: number, p: Vec2): Ball {
  return { id, motion: 'still', p: { ...p }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 } };
}

export function cloneBall(b: Ball): Ball {
  return { id: b.id, motion: b.motion, p: { ...b.p }, v: { ...b.v }, w: { ...b.w } };
}

/** Velocity of the ball's lowest point relative to the cloth. */
export function slip(b: Ball): Vec2 {
  return { x: b.v.x - R * b.w.y, y: b.v.y + R * b.w.x };
}

/** Works out the motion after a contact has changed the velocities. */
export function settleMotion(b: Ball): void {
  const s = slip(b);
  if (Math.hypot(s.x, s.y) > 1e-6) {
    b.motion = 'sliding';
  } else if (Math.hypot(b.v.x, b.v.y) > 1e-6) {
    b.motion = 'rolling';
    lockRoll(b);
  } else {
    b.v = { x: 0, y: 0 };
    b.w.x = 0;
    b.w.y = 0;
    b.motion = Math.abs(b.w.z) > 1e-4 ? 'spinning' : 'still';
    if (b.motion === 'still') b.w.z = 0;
  }
}

function lockRoll(b: Ball): void {
  b.w.x = -b.v.y / R;
  b.w.y = b.v.x / R;
}

/** Acceleration, constant until the motion next changes. */
export function acceleration(b: Ball): Vec2 {
  if (b.motion === 'sliding') {
    const s = slip(b);
    const k = (-MU_SLIDE * G) / Math.hypot(s.x, s.y);
    return { x: k * s.x, y: k * s.y };
  }
  if (b.motion === 'rolling') {
    const k = (-MU_ROLL * G) / Math.hypot(b.v.x, b.v.y);
    return { x: k * b.v.x, y: k * b.v.y };
  }
  return { x: 0, y: 0 };
}

/** Time until sliding, rolling or spinning ends by itself. */
export function timeToTransition(b: Ball): number {
  switch (b.motion) {
    case 'sliding': {
      const s = slip(b);
      return (2 * Math.hypot(s.x, s.y)) / (7 * MU_SLIDE * G);
    }
    case 'rolling':
      return Math.hypot(b.v.x, b.v.y) / (MU_ROLL * G);
    case 'spinning':
      return Math.abs(b.w.z) / SPIN_DECEL;
    default:
      return Infinity;
  }
}

/** Moves a ball forward within its current motion. */
export function advance(b: Ball, dt: number): void {
  if (dt <= 0 || b.motion === 'still' || b.motion === 'pocketed') return;
  const a = acceleration(b);
  b.p.x += b.v.x * dt + 0.5 * a.x * dt * dt;
  b.p.y += b.v.y * dt + 0.5 * a.y * dt * dt;
  b.v.x += a.x * dt;
  b.v.y += a.y * dt;
  if (b.motion === 'sliding') {
    // Friction at the cloth turns the ball as it slows it.
    b.w.x += (5 / (2 * R)) * a.y * dt;
    b.w.y -= (5 / (2 * R)) * a.x * dt;
  } else if (b.motion === 'rolling') {
    lockRoll(b);
  }
  b.w.z = Math.sign(b.w.z) * Math.max(0, Math.abs(b.w.z) - SPIN_DECEL * dt);
}

/** Applies the change a ball reaches at `timeToTransition`. */
export function transition(b: Ball): void {
  if (b.motion === 'sliding') {
    if (Math.hypot(b.v.x, b.v.y) > 1e-6) {
      b.motion = 'rolling';
      lockRoll(b);
      return;
    }
  }
  if (b.motion === 'spinning') b.w.z = 0;
  b.v = { x: 0, y: 0 };
  b.w.x = 0;
  b.w.y = 0;
  b.motion = Math.abs(b.w.z) > 1e-4 ? 'spinning' : 'still';
  if (b.motion === 'still') b.w.z = 0;
}

export function kineticEnergy(b: Ball): number {
  const inertia = 0.4 * MASS * R * R;
  return (
    0.5 * MASS * (b.v.x ** 2 + b.v.y ** 2) +
    0.5 * inertia * (b.w.x ** 2 + b.w.y ** 2 + b.w.z ** 2)
  );
}
