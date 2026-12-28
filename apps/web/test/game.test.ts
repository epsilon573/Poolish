import { describe, expect, test } from 'vitest';
import { MAX_SHOT_SPEED, isValidShot } from '@poolish/physics';
import { PoolGame, powerToSpeed } from '../src/game';

/** Runs the clock until the table is still. */
function play(game: PoolGame, power: number) {
  game.setPower(power);
  game.shoot();
  for (let i = 0; i < 60 * 60 && game.hud.phase !== 'aiming'; i++) game.tick(1 / 60);
  expect(game.hud.phase).toBe('aiming');
}

describe('practice table', () => {
  test('every power setting is a legal shot', () => {
    for (let p = 0; p <= 1; p += 0.05) {
      expect(isValidShot({ angle: 0, speed: powerToSpeed(p), side: 0, top: 0 })).toBe(true);
    }
    expect(powerToSpeed(1)).toBeCloseTo(MAX_SHOT_SPEED);
  });
  test('a break moves the rack and hands control back', () => {
    const game = new PoolGame(1);
    const start = game.balls.map((b) => ({ ...b.p }));
    play(game, 1);
    expect(game.balls[8]!.p).not.toEqual(start[8]);
    expect(game.hud.power).toBe(0);
  });
  test('letting go at almost no power cancels', () => {
    const game = new PoolGame(1);
    game.setPower(0.01);
    game.shoot();
    expect(game.hud.phase).toBe('aiming');
  });
  test('a scratch puts the cue ball back on a clear spot', () => {
    const game = new PoolGame(1);
    game.aimAt(game.table.pockets[0]!.c);
    play(game, 0.4);
    expect(game.cue.motion).toBe('still');
    expect(game.cue.p).toEqual(game.table.headSpot);
    expect(game.hud.message).toMatch(/Scratch/);
    expect(game.hud.potted).toEqual([]);
  });
  test('potted balls are listed once and stay down', () => {
    const game = new PoolGame(1);
    // Clear the rack away, leaving the 3 in front of a corner pocket.
    for (const b of game.balls.slice(1)) if (b.id !== 3) b.motion = 'pocketed';
    game.balls[3]!.p = { x: 0.2, y: 0.2 };
    game.aimAt({ x: 0.2, y: 0.2 });
    game.moveCueBall({ x: 0.5, y: 0.5 });
    game.aimAt({ x: 0.2, y: 0.2 });
    game.setSpin(0, -0.5);
    play(game, 0.35);
    expect(game.hud.potted).toEqual([3]);
    expect(game.balls[3]!.motion).toBe('pocketed');
  });
  test('the table ignores input while balls are rolling', () => {
    const game = new PoolGame(1);
    game.setPower(0.5);
    game.shoot();
    game.tick(0.5);
    const { angle } = game;
    game.turn(1);
    game.setSpin(0.3, 0);
    game.moveCueBall({ x: 1, y: 1 });
    expect(game.angle).toBe(angle);
    expect(game.hud).toMatchObject({ phase: 'rolling', side: 0 });
  });
});
