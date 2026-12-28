import {
  ballAt,
  canPlace,
  simulateShot,
  type Ball,
  type Keyframe,
  type Shot,
  type ShotEvent,
  type Table,
  type Vec2,
} from '@poolish/physics';
import { EIGHT, judgeShot, type MatchState, type Verdict } from './index';

/** One shot, played and judged. Plain data, so a server can send it. */
export interface Turn {
  duration: number;
  events: ShotEvent[];
  tracks: Keyframe[][];
  /** The referee's decision, or null when practising. */
  verdict: Verdict | null;
  /** The balls ready for the next shot, with any respotted. */
  balls: Ball[];
}

/** Plays a shot. The online server and the local game both go through here. */
export function takeTurn(
  table: Table,
  match: MatchState | null,
  balls: readonly Ball[],
  shot: Shot,
): Turn {
  const { duration, events, tracks, balls: after } = simulateShot(table, balls, shot);
  const onTable = balls.filter((b) => b.motion !== 'pocketed').map((b) => b.id);
  const verdict = match && judgeShot(match, onTable, events);
  if (verdict?.respotEight) respot(table, after, EIGHT, table.footSpot);
  if (after[0]!.motion === 'pocketed') respot(table, after, 0, table.headSpot);
  return { duration, events, tracks, verdict, balls: after };
}

/** Puts a ball on a spot, or the nearest clear place found by spiralling out. */
function respot(table: Table, balls: Ball[], id: number, spot: Vec2): void {
  let p = spot;
  for (let i = 1; i < 5000 && !canPlace(table, balls, id, p); i++) {
    const r = 0.002 * i ** 0.75;
    p = { x: spot.x + r * Math.cos(i * 2.4), y: spot.y + r * Math.sin(i * 2.4) };
  }
  balls[id] = ballAt(id, p);
}

/**
 * Where the cue ball ends up if the player puts it at `p`, or null if they may
 * not. Behind the line, it stops at the line. Practice has no match and no limits.
 */
export function placeCueBall(
  table: Table,
  match: MatchState | null,
  balls: readonly Ball[],
  p: Vec2,
): Vec2 | null {
  if (match && (match.ballInHand === 'no' || match.winner !== null)) return null;
  const x = match?.ballInHand === 'behind-line' ? Math.min(p.x, table.headSpot.x) : p.x;
  return canPlace(table, balls, 0, { x, y: p.y }) ? { x, y: p.y } : null;
}
