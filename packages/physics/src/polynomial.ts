/** Coefficients in ascending order: c[0] + c[1]t + c[2]t² + … */
export type Poly = readonly number[];

/** Drops below this (m²) are rounding noise from balls that merely touch. */
const NOISE = 1e-10;

export function evalPoly(c: Poly, t: number): number {
  let y = 0;
  for (let i = c.length - 1; i >= 0; i--) y = y * t + c[i]!;
  return y;
}

function derivative(c: Poly): number[] {
  const d: number[] = [];
  for (let i = 1; i < c.length; i++) d.push(i * c[i]!);
  return d;
}

/** Root of a monotone stretch whose ends have opposite signs. */
function bracketedRoot(c: Poly, lo: number, hi: number): number {
  const d = derivative(c);
  const loPositive = evalPoly(c, lo) > 0;
  let t = (lo + hi) / 2;
  for (let i = 0; i < 80; i++) {
    const y = evalPoly(c, t);
    if (y === 0) return t;
    if (y > 0 === loPositive) lo = t;
    else hi = t;
    // Newton when it stays in the bracket, bisection otherwise.
    const step = y / evalPoly(d, t);
    if (Math.abs(step) < 1e-15) return t;
    const newton = t - step;
    const next = newton > lo && newton < hi ? newton : (lo + hi) / 2;
    if (hi - lo < 1e-15) return next;
    t = next;
  }
  return t;
}

/** All sign-changing roots in (lo, hi), ascending. */
function rootsBetween(c: Poly, lo: number, hi: number): number[] {
  if (c.length <= 1) return [];
  if (c.length === 2) {
    const t = -c[0]! / c[1]!;
    return t > lo && t < hi ? [t] : [];
  }
  const stops = [lo, ...rootsBetween(derivative(c), lo, hi), hi];
  const roots: number[] = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (evalPoly(c, a) > 0 !== evalPoly(c, b) > 0) roots.push(bracketedRoot(c, a, b));
  }
  return roots;
}

/**
 * First time in [0, tMax] at which a gap closes: the polynomial reaches zero
 * while falling. A gap that is already closed counts only if it is closing
 * further, so balls that touch while separating are not a collision.
 */
export function firstClosing(c: Poly, tMax: number): number | null {
  const stops = [0, ...rootsBetween(derivative(c), 0, tMax), tMax];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    const fa = evalPoly(c, a);
    const fb = evalPoly(c, b);
    if (fb < fa && fb < -NOISE) return fa <= 0 ? a : bracketedRoot(c, a, b);
  }
  return null;
}
