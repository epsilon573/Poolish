import { R } from './constants';
import { ballAt, type Ball, type Vec2 } from './ball';
import { isOnCloth, type Table } from './table';

/** Small seedable generator (mulberry32), so a rack can be replayed. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Cue ball on the head spot and an 8-ball rack: 8 in the middle, one solid and
 * one stripe in the back corners. Tiny random gaps make every break different.
 */
export function rackEightBall(table: Table, seed: number): Ball[] {
  const random = seededRandom(seed);
  const shuffle = (ids: number[]) => {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    return ids;
  };
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7]);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const backCorners = shuffle([solids.pop()!, stripes.pop()!]);
  const rest = shuffle([...solids, ...stripes]);

  const balls = [ballAt(0, table.headSpot)];
  const gap = 1e-4;
  const jitter = () => (random() - 0.5) * gap * 0.6;
  const pitch = 2 * R + gap;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      const id =
        row === 2 && k === 1
          ? 8
          : row === 4 && (k === 0 || k === 4)
            ? backCorners.pop()!
            : rest.pop()!;
      balls.push(
        ballAt(id, {
          x: table.footSpot.x + (row * pitch * Math.sqrt(3)) / 2 + jitter(),
          y: table.footSpot.y + (k - row / 2) * pitch + jitter(),
        }),
      );
    }
  }
  return balls.sort((a, b) => a.id - b.id);
}

/** Whether ball `id` may be put down at `p`. */
export function canPlace(table: Table, balls: readonly Ball[], id: number, p: Vec2): boolean {
  return (
    isOnCloth(table, p) &&
    balls.every(
      (b) =>
        b.id === id || b.motion === 'pocketed' || Math.hypot(b.p.x - p.x, b.p.y - p.y) > 2 * R,
    )
  );
}
