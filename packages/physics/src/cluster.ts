import { BALL_RESTITUTION, BALL_STIFFNESS, MIN_REBOUND, R } from './constants';
import { settleMotion, type Ball, type Vec2 } from './ball';
import { closingSpeed, collideBalls, pushApart } from './contact';

/** Balls this close count as touching: a hard hit compresses them further. */
const TOUCHING = 3e-4;
/** Softer hits barely compress the balls, so they are resolved in pairs. */
const SOFT_HIT = 0.05;
const STEP = 2e-6;
const MAX_TIME = 5e-3;

/** Damping that gives a Hertz contact the same restitution as a lone pair. */
const LOG_E = Math.log(BALL_RESTITUTION);
const DAMPING =
  (-LOG_E / Math.hypot(LOG_E, Math.PI)) * Math.sqrt(5) * Math.sqrt(BALL_STIFFNESS / 2);

/** Indices into the ball list, and the closing speed when they met. */
export interface Hit {
  a: number;
  b: number;
  speed: number;
}

/** Every ball joined to `first` through a chain of touching balls. */
function touchingGroup(balls: readonly Ball[], first: number): number[] {
  const group = [first];
  for (const i of group) {
    const p = balls[i]!.p;
    balls.forEach((o, j) => {
      if (o.motion === 'pocketed' || group.includes(j)) return;
      if (Math.hypot(o.p.x - p.x, o.p.y - p.y) < 2 * R + TOUCHING) group.push(j);
    });
  }
  return group;
}

/**
 * Resolves balls `a` and `b` meeting. If others touch them, as in a break, the
 * impact is shared: resolving pairs one after another would send it all to the
 * ends, like a Newton's cradle. Instead the balls act as stiff springs for the
 * fraction of a millisecond they are pressed together. The table's clock and
 * the balls' positions stand still meanwhile; only velocities change.
 */
export function collideCluster(balls: Ball[], a: number, b: number): Hit[] {
  const ba = balls[a]!;
  const bb = balls[b]!;
  const normal = (p: Vec2, q: Vec2, d: number) => ({ x: (q.x - p.x) / d, y: (q.y - p.y) / d });
  const n = normal(ba.p, bb.p, Math.hypot(bb.p.x - ba.p.x, bb.p.y - ba.p.y));
  const group = touchingGroup(balls, a);
  if (group.length === 2 || closingSpeed(ba, bb, n) < SOFT_HIT) {
    return [{ a, b, speed: collideBalls(ba, bb) }];
  }

  const at = new Map(group.map((i) => [i, { ...balls[i]!.p }]));
  const pairs: { i: number; j: number; hit: Hit | null }[] = [];
  for (const i of group) {
    for (const j of group) {
      if (j <= i) continue;
      const p = at.get(i)!;
      const q = at.get(j)!;
      if (Math.hypot(p.x - q.x, p.y - q.y) < 2.2 * R) pairs.push({ i, j, hit: null });
    }
  }

  const first: Hit = { a, b, speed: closingSpeed(ba, bb, n) };
  const hits = [first];
  pairs.find((k) => (k.i === a && k.j === b) || (k.i === b && k.j === a))!.hit = first;

  for (let t = 0; t < MAX_TIME; t += STEP) {
    for (const i of group) {
      const p = at.get(i)!;
      p.x += balls[i]!.v.x * STEP;
      p.y += balls[i]!.v.y * STEP;
    }
    let pressed = false;
    for (const pair of pairs) {
      const p = at.get(pair.i)!;
      const q = at.get(pair.j)!;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      const squash = 2 * R - d;
      if (squash <= 0) continue;
      pressed = true;
      const bi = balls[pair.i]!;
      const bj = balls[pair.j]!;
      const m = normal(p, q, d);
      const speed = closingSpeed(bi, bj, m);
      if (!pair.hit) {
        pair.hit = { a: pair.i, b: pair.j, speed: Math.max(0, speed) };
        hits.push(pair.hit);
      }
      const push = BALL_STIFFNESS * squash ** 1.5 + DAMPING * squash ** 0.25 * speed;
      if (push > 0) pushApart(bi, bj, m, push * STEP);
    }
    if (!pressed) break;
  }

  for (const hit of hits) {
    settleMotion(balls[hit.a]!);
    settleMotion(balls[hit.b]!);
  }
  // The pair that met must end up parting, or they would meet again at once.
  if (closingSpeed(ba, bb, n) > -MIN_REBOUND) collideBalls(ba, bb);
  return hits;
}
