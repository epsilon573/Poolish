import { describe, expect, test } from 'vitest';
import {
  G,
  MASS,
  MAX_SHOT_SPEED,
  MU_ROLL,
  MU_SLIDE,
  R,
  ballAt,
  canPlace,
  cloneBall,
  createTable,
  isValidShot,
  kineticEnergy,
  previewAim,
  rackEightBall,
  sampleTrack,
  seededRandom,
  simulate,
  simulateShot,
  type Ball,
  type Shot,
  type ShotResult,
} from '../src';
import { firstClosing } from '../src/polynomial';

const table = createTable();
const shot = (s: Partial<Shot>): Shot => ({ angle: 0, speed: 2, side: 0, top: 0, ...s });
const MID = table.height / 2;
const finalBall = (r: ShotResult, id: number) => r.balls.find((b) => b.id === id)!;
const totalEnergy = (balls: Ball[]) => balls.reduce((e, b) => e + kineticEnergy(b), 0);

/** Checks states throughout a shot, not only at the end. */
function checkInvariants(r: ShotResult) {
  // Collected rather than asserted one by one: there are millions of checks.
  const problems: string[] = [];
  let energy = Infinity;
  const steps = 400;
  for (let i = 0; i <= steps; i++) {
    const t = (r.duration * i) / steps;
    const balls = r.tracks.map((k) => sampleTrack(k, t)).filter((b) => b.motion !== 'pocketed');
    for (const b of balls) {
      const inside =
        b.p.x > -0.1 && b.p.x < table.width + 0.1 && b.p.y > -0.1 && b.p.y < table.height + 0.1;
      if (!inside) problems.push(`ball ${b.id} left the table at ${t}`);
      for (const o of balls) {
        if (o.id <= b.id) continue;
        const d = Math.hypot(b.p.x - o.p.x, b.p.y - o.p.y);
        if (!(d > 2 * R - 1e-6)) problems.push(`balls ${b.id} and ${o.id} overlap at ${t}`);
      }
    }
    const e = totalEnergy(balls);
    if (!(e <= energy + 1e-5)) problems.push(`energy rose from ${energy} to ${e} at ${t}`);
    energy = e;
  }
  for (const b of r.balls) {
    if (b.motion !== 'still' && b.motion !== 'pocketed') problems.push(`ball ${b.id} still moving`);
    if (b.motion === 'still' && !nearRailOrPocket(b)) problems.push(`ball ${b.id} is in a rail`);
  }
  expect(problems).toEqual([]);
}
/** Balls may rest against a rail or in a pocket mouth. */
function nearRailOrPocket(b: Ball) {
  const dx = Math.min(b.p.x, table.width - b.p.x);
  const dy = Math.min(b.p.y, table.height - b.p.y);
  const inMouth = table.pockets.some((k) => Math.hypot(b.p.x - k.c.x, b.p.y - k.c.y) < k.r + 0.08);
  return inMouth || Math.min(dx, dy) > R - 1e-6;
}

describe('firstClosing', () => {
  test('finds the first falling root only', () => {
    // (t - 1)(t - 2)(t - 3) rises through 1, falls through 2, rises through 3.
    expect(firstClosing([-6, 11, -6, 1], 5)).toBeCloseTo(2, 12);
    expect(firstClosing([-6, 11, -6, 1], 1.5)).toBeNull();
  });
  test('ignores touching objects that separate, reports ones that close', () => {
    expect(firstClosing([0, 1], 5)).toBeNull();
    expect(firstClosing([0, -1], 5)).toBe(0);
  });
});

describe('one ball on the cloth', () => {
  test('skids, then rolls at 5/7 of its speed, then stops where theory says', () => {
    const v = 1;
    const r = simulateShot(table, [ballAt(0, { x: 0.2, y: MID })], shot({ speed: v }));
    const [, rolling] = r.tracks[0]!;
    const slideTime = (2 * v) / (7 * MU_SLIDE * G);
    const slideDistance = (12 * v * v) / (49 * MU_SLIDE * G);
    expect(rolling!.ball.motion).toBe('rolling');
    expect(rolling!.t).toBeCloseTo(slideTime, 10);
    expect(rolling!.ball.v.x).toBeCloseTo((5 / 7) * v, 10);
    expect(rolling!.ball.p.x).toBeCloseTo(0.2 + slideDistance, 10);
  });
  test('rolls the distance theory says', () => {
    // Struck at 2/5 R above centre, a ball rolls from the start.
    const v = 0.5;
    const r = simulateShot(table, [ballAt(0, { x: 0.2, y: MID })], shot({ speed: v, top: 0.4 }));
    expect(r.tracks[0]![0]!.ball.motion).toBe('rolling');
    expect(finalBall(r, 0).p.x).toBeCloseTo(0.2 + (v * v) / (2 * MU_ROLL * G), 8);
  });
});

describe('ball contacts', () => {
  const pair = () => [ballAt(0, { x: 0.6, y: MID }), ballAt(1, { x: 0.9, y: MID })];
  const cueTravel = (top: number) => {
    const r = simulateShot(table, pair(), shot({ speed: 2, top }));
    const hit = r.events.find((e) => e.type === 'ball')!;
    const at = sampleTrack(r.tracks[0]!, hit.t).p.x;
    return sampleTrack(r.tracks[0]!, hit.t + 0.6).p.x - at;
  };

  test('draw comes back, follow goes on, and a centre hit nearly stops', () => {
    expect(cueTravel(-0.5)).toBeLessThan(-0.1);
    expect(cueTravel(0.4)).toBeGreaterThan(0.1);
    expect(Math.abs(cueTravel(0))).toBeLessThan(0.08);
  });
  test('momentum is conserved', () => {
    const balls = [ballAt(0, { x: 0.6, y: 0.6 }), ballAt(1, { x: 0.9, y: 0.63 })];
    const r = simulateShot(table, balls, shot({ speed: 3, side: 0.3, top: 0.2 }));
    const hit = r.events[0]!;
    const before = sampleTrack(r.tracks[0]!, hit.t - 1e-9).v;
    const [a, b] = r.tracks.map((k) => sampleTrack(k, hit.t).v);
    expect(a!.x + b!.x).toBeCloseTo(before.x, 6);
    expect(a!.y + b!.y).toBeCloseTo(before.y, 6);
  });
  test('the fastest shot cannot pass through a ball', () => {
    const r = simulateShot(table, pair(), shot({ speed: MAX_SHOT_SPEED }));
    expect(r.events[0]).toMatchObject({ type: 'ball', a: 0, b: 1 });
  });
  test('the cue ball can be shot away from, or into, a frozen ball', () => {
    const frozen = [ballAt(0, { x: 1, y: MID }), ballAt(1, { x: 1 + 2 * R, y: MID })];
    const away = simulateShot(table, frozen, shot({ angle: Math.PI, speed: 0.5 }));
    expect(away.events.filter((e) => e.type === 'ball')).toHaveLength(0);
    const into = simulateShot(table, frozen, shot({ speed: 1, top: 0.5 }));
    expect(into.events[0]).toMatchObject({ type: 'ball', a: 0, b: 1 });
    expect(into.events[0]!.t).toBeCloseTo(0, 12);
    checkInvariants(into);
  });
  test('a hit on touching balls conserves momentum and is shared', () => {
    const x = 1 + Math.sqrt(3) * R;
    const balls = [
      ballAt(0, { x: 1 - 2 * R, y: MID }),
      ballAt(1, { x: 1, y: MID }),
      ballAt(2, { x, y: MID - R - 5e-5 }),
      ballAt(3, { x, y: MID + R + 5e-5 }),
    ];
    const r = simulateShot(table, balls, shot({ speed: 5 }));
    const after = r.tracks.map((k) => sampleTrack(k, 1e-9).v);
    expect(after.reduce((sum, v) => sum + v.x, 0)).toBeCloseTo(5, 6);
    expect(after.reduce((sum, v) => sum + v.y, 0)).toBeCloseTo(0, 6);
    expect(after[2]!.x).toBeCloseTo(after[3]!.x, 2);
    checkInvariants(r);
  });
  test('following into a ball frozen on the cushion settles', () => {
    const y = 0.4;
    const balls = [ballAt(0, { x: 1.5, y }), ballAt(1, { x: table.width - R, y })];
    checkInvariants(simulateShot(table, balls, shot({ speed: 6, top: 0.5 })));
  });
});

describe('cushions and pockets', () => {
  test('side spin bends the rebound to the side it was put on', () => {
    const rebound = (side: number) => {
      const r = simulateShot(table, [ballAt(0, { x: 1.8, y: MID })], shot({ speed: 2, side }));
      return sampleTrack(r.tracks[0]!, r.events[0]!.t + 1e-6).v.y;
    };
    expect(rebound(0)).toBeCloseTo(0, 9);
    // Right side: going away along +x the shooter's right is -y; it rebounds there.
    expect(rebound(0.5)).toBeLessThan(-0.1);
    expect(rebound(-0.5)).toBeGreaterThan(0.1);
  });
  test('every pocket takes a ball aimed at it', () => {
    for (const k of table.pockets) {
      const from = { x: table.width / 2, y: MID };
      const angle = Math.atan2(k.c.y - from.y, k.c.x - from.x);
      const r = simulateShot(table, [ballAt(0, from)], shot({ angle, speed: 2 }));
      expect(r.events).toMatchObject([{ type: 'pocket', ball: 0, pocket: k.id }]);
    }
  });
  test('a ball running along the rail passes the side pocket and drops in the corner', () => {
    const r = simulateShot(table, [ballAt(0, { x: 0.5, y: R + 0.001 })], shot({ speed: 3 }));
    expect(r.events.at(-1)).toMatchObject({ type: 'pocket', pocket: 2 });
  });
  test('the table is the same in all four quarters', () => {
    const angles = [0.7, Math.PI - 0.7, -0.7, Math.PI + 0.7];
    const ends = angles.map((angle) => {
      const p = { x: table.width / 2, y: MID };
      const b = simulateShot(table, [ballAt(0, p)], shot({ angle, speed: 4 })).balls[0]!;
      return [Math.abs(b.p.x - p.x), Math.abs(b.p.y - p.y)];
    });
    for (const e of ends) {
      expect(e[0]).toBeCloseTo(ends[0]![0]!, 6);
      expect(e[1]).toBeCloseTo(ends[0]![1]!, 6);
    }
  });
});

describe('whole shots', () => {
  test('a break spreads the rack, repeats exactly, and is JSON-safe', () => {
    const rack = rackEightBall(table, 1);
    const hard = shot({ speed: 8.5 });
    const r = simulateShot(table, rack, hard);
    checkInvariants(r);
    expect(simulateShot(table, rack, hard)).toEqual(r);
    expect(JSON.parse(JSON.stringify(r)).events).toEqual(r.events);
    expect(rack).toEqual(rackEightBall(table, 1));
  });
  test('breaks open the rack instead of only firing off the corner balls', () => {
    let moved = 0;
    for (let seed = 0; seed < 20; seed++) {
      const rack = rackEightBall(table, seed);
      const r = simulateShot(table, rack, shot({ speed: 8.5, angle: 0.006 }));
      moved += r.balls.filter(
        (b, i) => b.id > 0 && Math.hypot(b.p.x - rack[i]!.p.x, b.p.y - rack[i]!.p.y) > 0.1,
      ).length;
    }
    expect(moved / 20).toBeGreaterThan(11);
  });
  test('random games keep every ball on the table, apart, and losing energy', () => {
    const random = seededRandom(7);
    let slowest = 0;
    let steps = 0;
    for (let game = 0; game < 25; game++) {
      let balls = rackEightBall(table, game);
      for (let turn = 0; turn < 8; turn++) {
        const spin = random() * 0.5;
        const dir = random() * 2 * Math.PI;
        const s = shot({
          angle: turn === 0 ? 0 : random() * 2 * Math.PI,
          speed: turn === 0 ? 9 : 0.2 + random() * 8.8,
          side: spin * Math.cos(dir),
          top: spin * Math.sin(dir),
        });
        const began = performance.now();
        const r = simulateShot(table, balls, s);
        slowest = Math.max(slowest, performance.now() - began);
        steps = Math.max(steps, r.events.length);
        checkInvariants(r);
        balls = r.balls;
        const cue = balls[0]!;
        if (cue.motion === 'pocketed') {
          let p = { ...table.headSpot };
          while (!canPlace(table, balls, 0, p)) {
            p = { x: random() * table.width, y: random() * table.height };
          }
          balls = [ballAt(0, p), ...balls.slice(1)];
        }
      }
    }
    console.log(`slowest shot ${slowest.toFixed(1)} ms, most contacts ${steps}`);
    expect(slowest).toBeLessThan(500);
  }, 60_000);
  test('a still table stays still', () => {
    const r = simulate(table, rackEightBall(table, 3));
    expect(r.duration).toBe(0);
  });
  test('kinetic energy of a struck ball matches ½mv² plus spin', () => {
    const b = cloneBall(ballAt(0, table.headSpot));
    b.v.x = 2;
    expect(kineticEnergy(b)).toBeCloseTo(0.5 * MASS * 4, 12);
  });
});

describe('shot input and setup', () => {
  test('rejects shots no player could make', () => {
    expect(isValidShot(shot({}))).toBe(true);
    for (const bad of [{ speed: 0 }, { speed: -1 }, { speed: 99 }, { angle: NaN }, { side: 0.4, top: 0.4 }]) {
      expect(isValidShot(shot(bad))).toBe(false);
    }
  });
  test('racks have the 8 in the middle and mixed back corners', () => {
    for (let seed = 0; seed < 50; seed++) {
      const balls = rackEightBall(table, seed);
      expect(balls.map((b) => b.id)).toEqual([...Array(16).keys()]);
      expect(balls[8]!.p.y).toBeCloseTo(MID, 3);
      const back = balls.filter((b) => b.p.x > table.footSpot.x + 3.5 * R * Math.sqrt(3));
      const corners = back.sort((a, b) => a.p.y - b.p.y).filter((_, i) => i === 0 || i === 4);
      expect(corners.filter((b) => b.id < 8)).toHaveLength(1);
      for (const b of balls) expect(canPlace(table, balls, b.id, b.p)).toBe(true);
    }
  });
  test('the aim preview agrees with the simulation', () => {
    const balls = [ballAt(0, { x: 0.6, y: 0.5 }), ballAt(3, { x: 1.5, y: 0.7 })];
    const angle = Math.atan2(0.21, 0.9);
    const aim = previewAim(table, balls, balls[0]!.p, angle);
    const r = simulateShot(table, balls, shot({ angle, speed: 3 }));
    const hit = r.events[0]!;
    expect(aim.hit?.ball).toBe(3);
    const at = sampleTrack(r.tracks[0]!, hit.t).p;
    expect(at.x).toBeCloseTo(aim.contact.x, 6);
    expect(at.y).toBeCloseTo(aim.contact.y, 6);
  });
});
