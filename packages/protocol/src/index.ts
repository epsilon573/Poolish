import { MAX_SHOT_SPEED, MAX_TIP_OFFSET, type Ball, type Shot, type Vec2 } from '@poolish/physics';
import type { MatchState, Player, Turn } from '@poolish/rules';

export const ROOM = 'match';

/** Time to play a shot, counted from when the balls stop. */
export const TURN_MS = 30_000;
/** Running out of time this often in a row loses the match. */
export const MAX_TIMEOUTS = 3;
/** How long a player who drops out has to come back. */
export const RECONNECT_MS = 60_000;
/** Seconds the cue takes to reach the ball. */
export const STRIKE_TIME = 0.08;
/** Below this a player is taken to have changed their mind. */
export const MIN_POWER = 0.03;

/** How a player is lining up, and all a client ever says about a shot. */
export interface Aim {
  angle: number;
  /** 0 to 1. */
  power: number;
  side: number;
  top: number;
  /** Cue ball position; only matters with ball in hand. */
  cue: Vec2;
}

/** Fine control at the soft end, a full break at the top. */
export function powerToSpeed(power: number): number {
  return 0.2 + (MAX_SHOT_SPEED - 0.2) * Math.min(1, Math.max(0, power)) ** 1.7;
}

export function shotFrom({ angle, power, side, top }: Aim): Shot {
  return { angle, speed: powerToSpeed(power), side, top };
}

/** Checks a message from a client, which could contain anything. */
export function parseAim(data: unknown): Aim | null {
  if (typeof data !== 'object' || data === null) return null;
  const { angle, power, side, top, cue } = data as Record<string, unknown>;
  const { x, y } = (typeof cue === 'object' && cue !== null ? cue : {}) as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!finite(angle) || !finite(power) || !finite(side) || !finite(top)) return null;
  if (!finite(x) || !finite(y)) return null;
  if (Math.abs(angle) > 1e4 || power < 0 || power > 1) return null;
  if (Math.hypot(side, top) > MAX_TIP_OFFSET + 1e-9) return null;
  return { angle, power, side, top, cue: { x, y } };
}

/** Why the match changed without a shot. */
export type Note = 'timeout' | 'timed-out' | 'left' | null;

/** Everything a client needs to show the match from scratch. */
export interface Sync {
  seat: Player;
  /** Null until both players have joined. */
  match: MatchState | null;
  balls: Ball[];
  potted: number[];
  /** Time left to shoot, including any balls still rolling. */
  turnMs: number;
  present: [boolean, boolean];
  rematch: [boolean, boolean];
  note: Note;
}

export interface ShotMessage {
  aim: Aim;
  turn: Turn;
  turnMs: number;
}

/** Messages the server accepts. */
export interface ClientMessages {
  /** Sent on every (re)connection; answered with `sync`. */
  hello: null;
  aim: Aim;
  shoot: Aim;
  rematch: null;
}

/** Messages the server sends. */
export interface ServerMessages {
  sync: Sync;
  /** The opponent is lining up a shot. */
  aim: Aim;
  shot: ShotMessage;
  players: Pick<Sync, 'present' | 'rematch'>;
}
