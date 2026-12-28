import { R } from './constants';
import type { Vec2 } from './ball';
import { firstClosing } from './polynomial';
import type { Table } from './table';

/** Position over time: p + v·t + ½a·t². */
export interface Path {
  p: Vec2;
  v: Vec2;
  a: Vec2;
}

/** How far a path can stray from its start within `t`. */
export function reach(m: Path, t: number): number {
  return Math.hypot(m.v.x, m.v.y) * t + 0.5 * Math.hypot(m.a.x, m.a.y) * t * t;
}

/** When two points moving on these paths first come within `d` of each other. */
export function timeToMeet(m: Path, k: Path, d: number, tMax: number): number | null {
  const px = m.p.x - k.p.x;
  const py = m.p.y - k.p.y;
  const range = d + reach(m, tMax) + reach(k, tMax) + 1e-6;
  if (px * px + py * py > range * range) return null;
  const vx = m.v.x - k.v.x;
  const vy = m.v.y - k.v.y;
  const ax = (m.a.x - k.a.x) / 2;
  const ay = (m.a.y - k.a.y) / 2;
  return firstClosing(
    [
      px * px + py * py - d * d,
      2 * (px * vx + py * vy),
      vx * vx + vy * vy + 2 * (px * ax + py * ay),
      2 * (vx * ax + vy * ay),
      ax * ax + ay * ay,
    ],
    tMax,
  );
}

const ZERO = { x: 0, y: 0 };
const fixed = (p: Vec2): Path => ({ p, v: ZERO, a: ZERO });

export type Obstacle =
  | { type: 'pocket'; t: number; pocket: number }
  | { type: 'cushion'; t: number; n: Vec2 };

/** The first pocket or cushion a moving ball reaches within `tMax`. */
export function firstObstacle(table: Table, m: Path, tMax: number): Obstacle | null {
  // Most of the cloth is out of reach of everything.
  const margin = reach(m, tMax) + R + 0.05;
  if (
    m.p.x > margin &&
    m.p.y > margin &&
    m.p.x < table.width - margin &&
    m.p.y < table.height - margin
  ) {
    return null;
  }

  let best: Obstacle | null = null;
  const limit = () => best?.t ?? tMax;

  for (const pocket of table.pockets) {
    const t = timeToMeet(m, fixed(pocket.c), pocket.r, limit());
    if (t !== null) best = { type: 'pocket', t, pocket: pocket.id };
  }

  for (const { a, b, n } of table.cushions) {
    const gap = (m.p.x - a.x) * n.x + (m.p.y - a.y) * n.y - R;
    if (gap < -1e-4) continue; // behind this face's line, so not facing it
    const t = firstClosing(
      [gap, m.v.x * n.x + m.v.y * n.y, (m.a.x * n.x + m.a.y * n.y) / 2],
      limit(),
    );
    if (t === null) continue;
    const x = m.p.x + m.v.x * t + 0.5 * m.a.x * t * t - a.x;
    const y = m.p.y + m.v.y * t + 0.5 * m.a.y * t * t - a.y;
    const s = x * (b.x - a.x) + y * (b.y - a.y);
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    if (s >= 0 && s <= len2) best = { type: 'cushion', t, n };
  }

  for (const c of table.corners) {
    const t = timeToMeet(m, fixed(c), R, limit());
    if (t === null) continue;
    const x = m.p.x + m.v.x * t + 0.5 * m.a.x * t * t - c.x;
    const y = m.p.y + m.v.y * t + 0.5 * m.a.y * t * t - c.y;
    const d = Math.hypot(x, y);
    best = { type: 'cushion', t, n: { x: x / d, y: y / d } };
  }
  return best;
}
