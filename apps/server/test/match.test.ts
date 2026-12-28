import { beforeEach, describe, expect, test } from 'vitest';
import { MAX_TIMEOUTS, TURN_MS, parseAim, type Aim } from '@poolish/protocol';
import { Match } from '../src/match';

const HEAD = { x: 0.635, y: 0.635 };
const aim = (a: Partial<Aim> = {}): Aim => ({ angle: 0, power: 1, side: 0, top: 0, cue: HEAD, ...a });

let match: Match;
beforeEach(() => {
  match = new Match();
  match.start(1, 0);
});

describe('shots', () => {
  test('only the player whose turn it is may shoot', () => {
    expect(match.shoot(1, aim(), 10)).toBeNull();
    expect(match.shoot(0, aim(), 10)).not.toBeNull();
  });
  test('not while the balls are rolling', () => {
    const { turn } = match.shoot(0, aim(), 0)!;
    const next = turn.verdict!.state.turn;
    expect(match.shoot(next, aim(), 1000)).toBeNull();
    expect(match.aim(next, aim(), 1000)).toBeNull();
    expect(match.shoot(next, aim(), turn.duration * 1000 + 100)).not.toBeNull();
  });
  test('not without power', () => {
    expect(match.shoot(0, aim({ power: 0 }), 10)).toBeNull();
  });
  test('the clock for the next turn starts when the balls stop', () => {
    const { turn } = match.shoot(0, aim(), 1000)!;
    expect(match.turnEndsAt).toBeCloseTo(1000 + 80 + turn.duration * 1000 + TURN_MS, 3);
  });
  test('a cue ball placed past the line goes on the line', () => {
    const played = match.shoot(0, aim({ cue: { x: 2, y: 0.4 } }), 0)!;
    expect(played.aim.cue).toEqual({ x: HEAD.x, y: 0.4 });
  });
  test('a cue ball that is not in hand cannot be moved', () => {
    const { turn } = match.shoot(0, aim(), 0)!;
    expect(turn.verdict!.state.ballInHand).toBe('no');
    const at = turn.balls[0]!.p;
    const seen = match.aim(turn.verdict!.state.turn, aim({ cue: { x: 0.2, y: 0.2 } }), 60_000)!;
    expect(seen.cue).toEqual(at);
  });
});

describe('time and leaving', () => {
  test('running out of time gives the other player ball in hand', () => {
    match.expireTurn(TURN_MS);
    expect(match.state).toMatchObject({ turn: 1, breaking: true, ballInHand: 'behind-line' });
    expect(match.note).toBe('timeout');
    expect(match.turnEndsAt).toBe(2 * TURN_MS);
  });
  test('doing it again and again loses', () => {
    for (let i = 0; i < 2 * MAX_TIMEOUTS - 2; i++) match.expireTurn(i);
    expect(match.running).toBe(true);
    match.expireTurn(99);
    expect(match.state!.winner).toBe(1);
    expect(match.note).toBe('timed-out');
  });
  test('leaving loses, and only matters while playing', () => {
    match.leave(0);
    expect(match.state!.winner).toBe(1);
    match.leave(1);
    expect(match.state!.winner).toBe(1);
  });
  test('a rematch needs both players and swaps the break', () => {
    expect(match.wantRematch(0)).toBe(false);
    expect(match.rematch).toEqual([false, false]);
    match.leave(0);
    expect(match.wantRematch(0)).toBe(false);
    expect(match.wantRematch(1)).toBe(true);
    match.start(2, 0);
    expect(match.state).toMatchObject({ turn: 1, winner: null });
  });
});

test('parseAim rejects anything malformed', () => {
  expect(parseAim(aim())).toEqual(aim());
  const bad = [
    null, 'x', 7, [], {}, aim({ power: 2 }), aim({ power: -1 }), aim({ angle: NaN }),
    aim({ angle: Infinity }), aim({ side: 0.4, top: 0.4 }), { ...aim(), cue: null },
    { ...aim(), cue: { x: '1', y: 0 } }, { ...aim(), angle: '0' },
  ];
  for (const b of bad) expect(parseAim(b)).toBeNull();
});
