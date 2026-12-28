import { MAX_SHOT_SPEED, MAX_TIP_OFFSET, R } from './constants';
import {
  acceleration,
  advance,
  cloneBall,
  settleMotion,
  timeToTransition,
  transition,
  type Ball,
} from './ball';
import { collideCushion } from './contact';
import { collideCluster } from './cluster';
import { firstObstacle, timeToMeet, type Path } from './detect';
import type { Table } from './table';

export interface Shot {
  /** Direction of travel in radians, anticlockwise from +x. */
  angle: number;
  /** Cue ball speed off the tip, m/s. */
  speed: number;
  /** Tip offset as a fraction of R: right of centre as the shooter sees it. */
  side: number;
  /** Tip offset as a fraction of R: above centre follows, below draws. */
  top: number;
}

/** Everything the rules and sound need to know about a shot, in order. */
export type ShotEvent =
  | { type: 'ball'; t: number; a: number; b: number; speed: number }
  | { type: 'cushion'; t: number; ball: number; speed: number }
  | { type: 'pocket'; t: number; ball: number; pocket: number };

/** The ball's state at time `t`, valid until its next keyframe. */
export interface Keyframe {
  t: number;
  ball: Ball;
}

/** Plain data, so a server can send it as JSON. */
export interface ShotResult {
  duration: number;
  events: ShotEvent[];
  /** Keyframes for each ball, in the order the balls were given. */
  tracks: Keyframe[][];
  balls: Ball[];
}

const MAX_STEPS = 50_000;

export function isValidShot(shot: Shot): boolean {
  return (
    [shot.angle, shot.speed, shot.side, shot.top].every(Number.isFinite) &&
    shot.speed > 0 &&
    shot.speed <= MAX_SHOT_SPEED &&
    Math.hypot(shot.side, shot.top) <= MAX_TIP_OFFSET + 1e-9
  );
}

/** Sets the cue ball moving, as struck by a level cue. */
export function strike(ball: Ball, shot: Shot): void {
  if (!isValidShot(shot)) throw new RangeError('Invalid shot');
  const c = Math.cos(shot.angle);
  const s = Math.sin(shot.angle);
  const k = (5 * shot.speed) / (2 * R);
  ball.v = { x: shot.speed * c, y: shot.speed * s };
  ball.w = { x: -s * k * shot.top, y: c * k * shot.top, z: k * shot.side };
  settleMotion(ball);
}

/** Strikes ball `cueId` and runs the table until everything stops. */
export function simulateShot(
  table: Table,
  balls: readonly Ball[],
  shot: Shot,
  cueId = 0,
): ShotResult {
  const start = balls.map(cloneBall);
  const cue = start.find((b) => b.id === cueId);
  if (!cue || cue.motion === 'pocketed') throw new Error('Cue ball is not on the table');
  strike(cue, shot);
  return simulate(table, start);
}

type Next =
  | { type: 'transition'; t: number; ball: number }
  | { type: 'ball'; t: number; a: number; b: number }
  | { type: 'pocket'; t: number; ball: number; pocket: number }
  | { type: 'cushion'; t: number; ball: number; n: { x: number; y: number } };

/**
 * Event-driven: finds the exact time of the next contact or change of motion,
 * jumps there, resolves it, and repeats. Nothing can tunnel, at any speed.
 */
export function simulate(table: Table, initial: readonly Ball[]): ShotResult {
  const balls = initial.map(cloneBall);
  const tracks: Keyframe[][] = balls.map((b) => [{ t: 0, ball: cloneBall(b) }]);
  const events: ShotEvent[] = [];
  let now = 0;

  for (let step = 0; ; step++) {
    if (step > MAX_STEPS) throw new Error('Simulation did not settle');
    const next = findNext(table, balls);
    if (!next) break;

    now += next.t;
    for (const b of balls) advance(b, next.t);

    const touched: number[] = [];
    if (next.type === 'ball') {
      for (const hit of collideCluster(balls, next.a, next.b)) {
        events.push({
          type: 'ball',
          t: now,
          a: balls[hit.a]!.id,
          b: balls[hit.b]!.id,
          speed: hit.speed,
        });
        for (const i of [hit.a, hit.b]) if (!touched.includes(i)) touched.push(i);
      }
    } else {
      const b = balls[next.ball]!;
      touched.push(next.ball);
      if (next.type === 'transition') {
        transition(b);
      } else if (next.type === 'cushion') {
        const speed = collideCushion(b, next.n);
        events.push({ type: 'cushion', t: now, ball: b.id, speed });
      } else {
        b.motion = 'pocketed';
        b.v = { x: 0, y: 0 };
        b.w = { x: 0, y: 0, z: 0 };
        events.push({ type: 'pocket', t: now, ball: b.id, pocket: next.pocket });
      }
    }
    for (const i of touched) tracks[i]!.push({ t: now, ball: cloneBall(balls[i]!) });
  }

  return { duration: now, events, tracks, balls };
}

function findNext(table: Table, balls: Ball[]): Next | null {
  let best: Next | null = null;
  for (let i = 0; i < balls.length; i++) {
    const t = timeToTransition(balls[i]!);
    if (t < (best?.t ?? Infinity)) best = { type: 'transition', t, ball: i };
  }
  if (!best) return null;
  let found: Next = best;

  const paths: Path[] = balls.map((b) => ({ p: b.p, v: b.v, a: acceleration(b) }));
  const travels = (b: Ball) => b.motion === 'sliding' || b.motion === 'rolling';

  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i]!;
    if (ball.motion === 'pocketed') continue;
    const moving = travels(ball);
    if (moving) {
      const hit = firstObstacle(table, paths[i]!, found.t);
      if (hit) found = { ...hit, ball: i };
    }
    for (let j = i + 1; j < balls.length; j++) {
      const other = balls[j]!;
      if (other.motion === 'pocketed' || (!moving && !travels(other))) continue;
      const t = timeToMeet(paths[i]!, paths[j]!, 2 * R, found.t);
      if (t !== null) found = { type: 'ball', t, a: i, b: j };
    }
  }
  return found;
}

/** The ball's state at time `t` of a track. */
export function sampleTrack(track: readonly Keyframe[], t: number): Ball {
  let lo = 0;
  let hi = track.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track[mid]!.t <= t) lo = mid;
    else hi = mid - 1;
  }
  const key = track[lo]!;
  const ball = cloneBall(key.ball);
  const end = track[lo + 1]?.t ?? key.t;
  advance(ball, Math.min(t, end) - key.t);
  return ball;
}
