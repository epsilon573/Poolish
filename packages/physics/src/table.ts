import { R } from './constants';
import type { Vec2 } from './ball';

/** A straight cushion face. `n` points towards the cloth. */
export interface Cushion {
  a: Vec2;
  b: Vec2;
  n: Vec2;
}

export interface Pocket {
  id: number;
  c: Vec2;
  /** A ball drops once its centre is this close to `c`. */
  r: number;
}

/** Origin is the bottom-left nose corner; x runs along the table, y is up. */
export interface Table {
  width: number;
  height: number;
  cushions: Cushion[];
  /** Nose corners at the pocket mouths. */
  corners: Vec2[];
  pockets: Pocket[];
  headSpot: Vec2;
  footSpot: Vec2;
}

const CORNER_CUT = 0.085; // nose corner to the table corner, along the rail
const SIDE_HALF_MOUTH = 0.066;
const deg = Math.PI / 180;
const CORNER_FACING = { angle: 38 * deg, length: 0.1 };
const SIDE_FACING = { angle: 76 * deg, length: 0.06 };

function facingEnd(from: Vec2, towards: 1 | -1, facing: { angle: number; length: number }): Vec2 {
  return {
    x: from.x + towards * Math.cos(facing.angle) * facing.length,
    y: from.y - Math.sin(facing.angle) * facing.length,
  };
}

/** Nine-foot table: 100 x 50 inches between cushion noses. */
export function createTable(): Table {
  const W = 2.54;
  const H = 1.27;

  // Two rail shapes along y = 0, running left to right with the cloth above.
  const longRail = (() => {
    const p1 = { x: CORNER_CUT, y: 0 };
    const p2 = { x: W / 2 - SIDE_HALF_MOUTH, y: 0 };
    return [facingEnd(p1, -1, CORNER_FACING), p1, p2, facingEnd(p2, 1, SIDE_FACING)];
  })();
  const shortRail = (() => {
    const p1 = { x: CORNER_CUT, y: 0 };
    const p2 = { x: H - CORNER_CUT, y: 0 };
    return [facingEnd(p1, -1, CORNER_FACING), p1, p2, facingEnd(p2, 1, CORNER_FACING)];
  })();

  const mirrorX = (ps: Vec2[]) => ps.map((p) => ({ x: W - p.x, y: p.y })).reverse();
  const mirrorY = (ps: Vec2[]) => ps.map((p) => ({ x: p.x, y: H - p.y })).reverse();
  const longRight = mirrorX(longRail);
  // Rotating y = 0 onto x = W keeps the cloth on the left of travel.
  const right = shortRail.map((p) => ({ x: W - p.y, y: p.x }));
  const rails = [
    longRail,
    longRight,
    right,
    mirrorY(longRight),
    mirrorY(longRail),
    mirrorX(right),
  ];

  const cushions: Cushion[] = [];
  const corners: Vec2[] = [];
  for (const rail of rails) {
    for (let i = 0; i + 1 < rail.length; i++) {
      const a = rail[i]!;
      const b = rail[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      cushions.push({ a, b, n: { x: -(b.y - a.y) / len, y: (b.x - a.x) / len } });
    }
    corners.push(rail[1]!, rail[2]!);
  }

  const cd = 0.018;
  const cr = 0.06;
  const sd = 0.045;
  const sr = 0.055;
  const pockets = [
    { x: -cd, y: -cd, r: cr },
    { x: W / 2, y: -sd, r: sr },
    { x: W + cd, y: -cd, r: cr },
    { x: W + cd, y: H + cd, r: cr },
    { x: W / 2, y: H + sd, r: sr },
    { x: -cd, y: H + cd, r: cr },
  ].map(({ x, y, r }, id) => ({ id, c: { x, y }, r }));

  return {
    width: W,
    height: H,
    cushions,
    corners,
    pockets,
    headSpot: { x: W / 4, y: H / 2 },
    footSpot: { x: (3 * W) / 4, y: H / 2 },
  };
}

/** Whether a ball centred at `p` sits on the cloth, clear of the cushions. */
export function isOnCloth(table: Table, p: Vec2): boolean {
  return (
    p.x >= R &&
    p.y >= R &&
    p.x <= table.width - R &&
    p.y <= table.height - R &&
    table.pockets.every((k) => Math.hypot(p.x - k.c.x, p.y - k.c.y) > k.r)
  );
}
