import type { ShotEvent } from '@poolish/physics';

export * from './turn';

export type Player = 0 | 1;
export type Group = 'solids' | 'stripes';

export type Foul =
  | 'scratch'
  | 'no-contact'
  | 'wrong-ball'
  | 'no-cushion'
  /** Nothing potted and fewer than four balls driven to a cushion. */
  | 'weak-break';

export interface MatchState {
  turn: Player;
  /** Nothing but the break has its own rules, so it is the only stage flagged. */
  breaking: boolean;
  /** Each player's group, or null while the table is open. */
  groups: [Group, Group] | null;
  /** Whether the player at the table may place the cue ball, and where. */
  ballInHand: 'no' | 'behind-line' | 'anywhere';
  winner: Player | null;
}

export interface Verdict {
  state: MatchState;
  foul: Foul | null;
  /** The shooter's group, if this shot decided it. */
  claimed: Group | null;
  /** The 8 went down on the break and goes back on the table. */
  respotEight: boolean;
}

export const EIGHT = 8;
const BREAK_CUSHIONS = 4;

export const otherPlayer = (p: Player): Player => (p === 0 ? 1 : 0);

export function groupOf(ball: number): Group | null {
  if (ball >= 1 && ball <= 7) return 'solids';
  return ball >= 9 && ball <= 15 ? 'stripes' : null;
}

export function newMatch(breaker: Player): MatchState {
  return {
    turn: breaker,
    breaking: true,
    groups: null,
    ballInHand: 'behind-line',
    winner: null,
  };
}

/**
 * Balls the player at the table may hit first, given what is on the table.
 * The 8 becomes the target once the player's own group is gone.
 */
export function legalTargets(state: MatchState, onTable: readonly number[]): number[] {
  const objects = onTable.filter((b) => b !== 0);
  if (state.breaking) return objects;
  if (!state.groups) return objects.filter((b) => b !== EIGHT);
  const own = objects.filter((b) => groupOf(b) === state.groups![state.turn]);
  return own.length > 0 ? own : [EIGHT];
}

function findFoul(targets: number[], breaking: boolean, events: readonly ShotEvent[]): Foul | null {
  if (events.some((e) => e.type === 'pocket' && e.ball === 0)) return 'scratch';

  const contact = events.findIndex((e) => e.type === 'ball' && (e.a === 0 || e.b === 0));
  const first = events[contact];
  if (first?.type !== 'ball') return 'no-contact';
  if (!targets.includes(first.a === 0 ? first.b : first.a)) return 'wrong-ball';

  const after = events.slice(contact);
  if (after.some((e) => e.type === 'pocket')) return null;
  if (breaking) {
    const railed = new Set(
      after.flatMap((e) => (e.type === 'cushion' && e.ball !== 0 ? [e.ball] : [])),
    );
    return railed.size < BREAK_CUSHIONS ? 'weak-break' : null;
  }
  return after.some((e) => e.type === 'cushion') ? null : 'no-cushion';
}

/**
 * Applies a finished shot to the match.
 *
 * @param onTable ids of the balls on the table before the shot
 * @param events what happened, in order, as reported by the simulation
 */
export function judgeShot(
  state: MatchState,
  onTable: readonly number[],
  events: readonly ShotEvent[],
): Verdict {
  if (state.winner !== null) throw new Error('The match is over');

  const { turn, breaking } = state;
  const targets = legalTargets(state, onTable);
  const foul = findFoul(targets, breaking, events);
  const potted = events.flatMap((e) => (e.type === 'pocket' && e.ball !== 0 ? [e.ball] : []));
  const next: MatchState = { ...state, breaking: false, ballInHand: 'no' };

  const eightDown = potted.includes(EIGHT);
  if (eightDown && !breaking) {
    // Wins only as a legal shot by a player who had nothing else left to pot.
    const won = !foul && targets.includes(EIGHT);
    next.winner = won ? turn : otherPlayer(turn);
    return { state: next, foul, claimed: null, respotEight: false };
  }

  if (foul) {
    next.turn = otherPlayer(turn);
    next.ballInHand = 'anywhere';
    return { state: next, foul, claimed: null, respotEight: eightDown };
  }

  // Balls potted on the break leave the table open.
  let claimed: Group | null = null;
  if (!breaking && !state.groups && potted.length > 0) {
    claimed = groupOf(potted[0]!)!;
    const rest: Group = claimed === 'solids' ? 'stripes' : 'solids';
    next.groups = turn === 0 ? [claimed, rest] : [rest, claimed];
  }

  const own = next.groups?.[turn];
  const stays = own ? potted.some((b) => groupOf(b) === own) : potted.length > 0;
  if (!stays) next.turn = otherPlayer(turn);
  return { state: next, foul: null, claimed, respotEight: eightDown };
}

/** The player at the table ran out of time. */
export function timeOut(state: MatchState): MatchState {
  return {
    ...state,
    turn: otherPlayer(state.turn),
    ballInHand: state.breaking ? 'behind-line' : 'anywhere',
  };
}

/** A player gives up, leaves or is timed out of the match. */
export function concede(state: MatchState, loser: Player): MatchState {
  return { ...state, winner: otherPlayer(loser) };
}
