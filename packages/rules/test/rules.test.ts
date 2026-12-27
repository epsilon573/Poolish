import { describe, expect, test } from 'vitest';
import type { ShotEvent } from '@poolish/physics';
import { judgeShot, legalTargets, newMatch, type MatchState } from '../src';

const ALL = [...Array(16).keys()];
const without = (...gone: number[]) => ALL.filter((b) => !gone.includes(b));

/** Builds events: hit(a) is the cue ball touching ball a, and so on. */
const hit = (b: number, a = 0): ShotEvent => ({ type: 'ball', t: 0, a, b, speed: 1 });
const rail = (ball: number): ShotEvent => ({ type: 'cushion', t: 0, ball, speed: 1 });
const pot = (ball: number): ShotEvent => ({ type: 'pocket', t: 0, ball, pocket: 0 });

const open: MatchState = { ...newMatch(0), breaking: false, ballInHand: 'no' };
const solids: MatchState = { ...open, groups: ['solids', 'stripes'] };
const FOULED = { turn: 1, ballInHand: 'anywhere', winner: null };

describe('the break', () => {
  const start = newMatch(0);
  test('starts with the cue ball in hand behind the line', () => {
    expect(start).toMatchObject({ turn: 0, breaking: true, ballInHand: 'behind-line' });
  });
  test('four balls to a cushion is legal and passes the turn', () => {
    const v = judgeShot(start, ALL, [hit(1), rail(1), rail(2), rail(3), rail(4)]);
    expect(v.foul).toBeNull();
    expect(v.state).toMatchObject({ turn: 1, breaking: false, ballInHand: 'no' });
  });
  test('three balls to a cushion is not, however often they touch it', () => {
    const v = judgeShot(start, ALL, [hit(1), rail(1), rail(2), rail(3), rail(3), rail(0)]);
    expect(v.foul).toBe('weak-break');
    expect(v.state).toMatchObject(FOULED);
  });
  test('a pot keeps the turn but leaves the table open', () => {
    const v = judgeShot(start, ALL, [hit(1), pot(3)]);
    expect(v.state).toMatchObject({ turn: 0, groups: null });
    expect(v.claimed).toBeNull();
  });
  test('the 8 is put back and the breaker plays on', () => {
    const v = judgeShot(start, ALL, [hit(1), pot(8)]);
    expect(v).toMatchObject({ respotEight: true, state: { turn: 0, winner: null } });
  });
  test('the 8 with a scratch is put back, as a foul', () => {
    const v = judgeShot(start, ALL, [hit(1), pot(8), pot(0)]);
    expect(v).toMatchObject({ respotEight: true, foul: 'scratch', state: FOULED });
  });
});

describe('fouls', () => {
  test.each([
    ['scratch', [hit(1), pot(0)]],
    ['no-contact', [rail(0)]],
    ['no-contact', []],
    ['wrong-ball', [hit(9), rail(9)]],
    ['wrong-ball', [hit(8), rail(8)]],
    ['no-cushion', [hit(1)]],
    ['no-cushion', [rail(0), hit(1)]],
  ] as [string, ShotEvent[]][])('%s: %j', (foul, events) => {
    const v = judgeShot(solids, ALL, events);
    expect(v.foul).toBe(foul);
    expect(v.state).toMatchObject(FOULED);
  });
  test('only the first ball the cue ball touches matters', () => {
    expect(judgeShot(solids, ALL, [hit(1), hit(9), hit(8, 1), rail(9)]).foul).toBeNull();
  });
  test('any ball reaching a cushion after contact is enough', () => {
    expect(judgeShot(solids, ALL, [hit(1), rail(0)]).foul).toBeNull();
    expect(judgeShot(solids, ALL, [hit(1), hit(12, 1), rail(12)]).foul).toBeNull();
  });
  test('potting your own ball does not excuse a foul', () => {
    expect(judgeShot(solids, ALL, [hit(9), pot(1)]).state).toMatchObject(FOULED);
  });
  test('on an open table the 8 may not be hit first', () => {
    expect(judgeShot(open, ALL, [hit(8), rail(8)]).foul).toBe('wrong-ball');
    expect(judgeShot(open, ALL, [hit(12), rail(12)]).foul).toBeNull();
  });
});

describe('groups and turns', () => {
  test('the first ball potted decides the groups', () => {
    const v = judgeShot(open, ALL, [hit(1), pot(11), pot(2)]);
    expect(v).toMatchObject({ claimed: 'stripes', state: { turn: 0, groups: ['stripes', 'solids'] } });
  });
  test('it works the same for player 2', () => {
    const v = judgeShot({ ...open, turn: 1 }, ALL, [hit(1), pot(2)]);
    expect(v.state).toMatchObject({ turn: 1, groups: ['stripes', 'solids'] });
  });
  test('a pot on a foul decides nothing', () => {
    expect(judgeShot(open, ALL, [hit(1), pot(1), pot(0)]).state.groups).toBeNull();
  });
  test('potting your own keeps the turn; a miss or only theirs loses it', () => {
    expect(judgeShot(solids, ALL, [hit(1), pot(9), pot(1)]).state.turn).toBe(0);
    expect(judgeShot(solids, ALL, [hit(1), pot(9)]).state).toMatchObject({ turn: 1, ballInHand: 'no' });
    expect(judgeShot(solids, ALL, [hit(1), rail(1)]).state).toMatchObject({ turn: 1, ballInHand: 'no' });
  });
});

describe('the 8 ball', () => {
  const cleared = without(1, 2, 3, 4, 5, 6, 7);
  test('becomes the only target once the group is gone', () => {
    expect(legalTargets(solids, ALL)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(legalTargets(solids, cleared)).toEqual([8]);
    expect(judgeShot(solids, cleared, [hit(9), rail(9)]).foul).toBe('wrong-ball');
  });
  test('potted legally, wins', () => {
    expect(judgeShot(solids, cleared, [hit(8), pot(8)]).state.winner).toBe(0);
  });
  test.each([
    ['too early', ALL, [hit(1), pot(8)]],
    ['with the last ball of the group', without(1, 2, 3, 4, 5, 6), [hit(7), pot(7), pot(8)]],
    ['with a scratch', cleared, [hit(8), pot(8), pot(0)]],
    ['after hitting the wrong ball', cleared, [hit(9), hit(8, 9), pot(8)]],
  ] as [string, number[], ShotEvent[]][])('potted %s, loses', (_, table, events) => {
    expect(judgeShot(solids, table, events).state.winner).toBe(1);
  });
  test('potted on an open table after the break, loses', () => {
    expect(judgeShot(open, ALL, [hit(1), pot(8)]).state.winner).toBe(1);
  });
  test('ends the match', () => {
    const { state } = judgeShot(solids, cleared, [hit(8), pot(8)]);
    expect(() => judgeShot(state, [0], [])).toThrow();
  });
});

test('judging does not change the state it was given', () => {
  const before = structuredClone(solids);
  judgeShot(solids, ALL, [hit(9), pot(0)]);
  expect(solids).toEqual(before);
});
