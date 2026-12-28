import { describe, expect, test } from 'vitest';
import { MAX_SHOT_SPEED, R, isValidShot, previewAim, simulateShot } from '@poolish/physics';
import { powerToSpeed } from '@poolish/protocol';
import { PoolGame } from '../src/game';

/** Runs the clock until the table is still. */
function play(game: PoolGame, power: number) {
  game.setPower(power);
  game.shoot();
  for (let i = 0; i < 60 * 60 && game.hud.phase !== 'aiming'; i++) game.tick(1 / 60);
  expect(game.hud.phase).toBe('aiming');
}

describe('any game', () => {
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
  test('the table ignores input while balls are rolling', () => {
    const game = new PoolGame(1);
    game.setPower(0.5);
    game.shoot();
    game.tick(0.5);
    const { angle } = game;
    game.turn(1);
    game.setSpin(0.3, 0);
    game.moveCueBall({ x: 0.3, y: 0.3 });
    expect(game.angle).toBe(angle);
    expect(game.hud).toMatchObject({ phase: 'rolling', side: 0 });
  });
});

describe('practice', () => {
  test('a scratch puts the cue ball back on a clear spot', () => {
    const game = new PoolGame(1, 'practice');
    game.aimAt(game.table.pockets[0]!.c);
    play(game, 0.4);
    expect(game.cue.motion).toBe('still');
    expect(game.cue.p).toEqual(game.table.headSpot);
    expect(game.hud.message).toMatch(/Scratch/);
    expect(game.hud.potted).toEqual([]);
  });
  test('potted balls are listed once and stay down', () => {
    const game = new PoolGame(1, 'practice');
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
});

/** Leaves only these balls on the table, at these places. */
function setUp(game: PoolGame, places: Record<number, [number, number]>) {
  for (const b of game.balls) {
    const at = places[b.id];
    b.motion = at ? 'still' : 'pocketed';
    if (at) b.p = { x: at[0], y: at[1] };
  }
}

describe('two-player match', () => {
  test('the breaker places the cue ball, but only behind the line', () => {
    const game = new PoolGame(1);
    const line = game.table.headSpot.x;
    game.moveCueBall({ x: 1, y: 0.4 });
    expect(game.cue.p).toEqual({ x: line, y: 0.4 });
    game.moveCueBall({ x: 0.3, y: 0.5 });
    expect(game.cue.p).toEqual({ x: 0.3, y: 0.5 });
  });
  test('a foul gives the other player the cue ball', () => {
    const game = new PoolGame(1);
    game.aimAt({ x: 0, y: game.cue.p.y });
    play(game, 0.1);
    expect(game.hud).toMatchObject({ foul: true, match: { turn: 1, ballInHand: 'anywhere' } });
    expect(game.hud.message).toMatch(/^Foul: No ball hit\. Player 2/);
    game.moveCueBall({ x: 1, y: 0.4 });
    expect(game.cue.p).toEqual({ x: 1, y: 0.4 });
  });
  test('the cue ball cannot be moved after a legal shot', () => {
    const game = new PoolGame(1);
    play(game, 0.95);
    expect(game.hud.foul).toBe(false);
    const p = { ...game.cue.p };
    game.moveCueBall({ x: p.x + 0.01, y: p.y });
    expect(game.cue.p).toEqual(p);
  });
  test('potting the 8 last wins, and stops play', () => {
    const game = new PoolGame(1);
    game.hud.match = { ...game.hud.match!, breaking: false, groups: ['solids', 'stripes'] };
    setUp(game, { 0: [0.5, 0.5], 8: [0.2, 0.2], 9: [2, 1] });
    game.aimAt({ x: 0.2, y: 0.2 });
    game.setSpin(0, -0.5);
    play(game, 0.35);
    expect(game.hud.match).toMatchObject({ winner: 0 });
    expect(game.hud.message).toBe('Player 1 potted the 8.');
    game.setPower(0.5);
    expect(game.hud.power).toBe(0);
  });
  test('an 8 potted on the break comes back to the foot spot', () => {
    const game = new PoolGame(1);
    setUp(game, { 0: [0.5, 0.5], 8: [0.2, 0.2], 9: [2, 1] });
    game.aimAt({ x: 0.2, y: 0.2 });
    game.setSpin(0, -0.5);
    play(game, 0.35);
    expect(game.balls[8]).toMatchObject({ motion: 'still', p: game.table.footSpot });
    expect(game.hud.potted).toEqual([]);
    expect(game.hud.match).toMatchObject({ winner: null, turn: 0 });
  });
  test('players take turns to break', () => {
    const game = new PoolGame(1);
    expect(game.hud.match!.turn).toBe(0);
    game.start('match', 2);
    expect(game.hud.match!.turn).toBe(1);
  });

  test('whole matches play through to a winner', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const game = new PoolGame(seed);
      let shots = 0;
      while (game.hud.match!.winner === null && shots++ < 200) {
        const power = botAim(game);
        game.setPower(power);
        game.shoot();
        game.tick(1000);
        expect(game.hud.phase).toBe('aiming');
        expect(game.cue.motion).toBe('still');
        const down = game.balls.filter((b) => b.motion === 'pocketed').map((b) => b.id);
        expect([...game.hud.potted].sort((a, b) => a - b)).toEqual(down);
      }
      expect(game.hud.match!.winner, `seed ${seed}`).not.toBeNull();
      expect(game.hud.potted).toContain(8);
    }
  });
});

/** A plain pot-seeking player: tries every target and pocket, keeps what works. */
function botAim(game: PoolGame): number {
  if (game.hud.match!.breaking) return 1;
  const { cue, balls, table } = game;
  let fallback = 0;
  for (const b of balls) {
    if (b.motion === 'pocketed' || b.id === 0 || !game.isTarget(b.id)) continue;
    const direct = Math.atan2(b.p.y - cue.p.y, b.p.x - cue.p.x);
    if (previewAim(table, balls, cue.p, direct).hit?.ball === b.id) fallback = direct;
    for (const k of table.pockets) {
      const d = Math.hypot(k.c.x - b.p.x, k.c.y - b.p.y);
      const ghost = {
        x: b.p.x - ((k.c.x - b.p.x) / d) * 2 * R,
        y: b.p.y - ((k.c.y - b.p.y) / d) * 2 * R,
      };
      const angle = Math.atan2(ghost.y - cue.p.y, ghost.x - cue.p.x);
      if (previewAim(table, balls, cue.p, angle).hit?.ball !== b.id) continue;
      const r = simulateShot(table, balls, { angle, speed: powerToSpeed(0.5), side: 0, top: 0 });
      const down = r.events.flatMap((e) => (e.type === 'pocket' ? [e.ball] : []));
      if (down.includes(b.id) && !down.includes(0)) {
        game.angle = angle;
        return 0.5;
      }
    }
  }
  game.angle = fallback;
  return 0.5;
}
