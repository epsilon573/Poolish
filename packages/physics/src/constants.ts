/** SI units throughout: metres, seconds, kilograms, radians. */
export const G = 9.81;
/** Ball radius (2.25 inch diameter). */
export const R = 0.028575;
export const MASS = 0.17;

/** Cloth friction while the ball is skidding. */
export const MU_SLIDE = 0.2;
/** Cloth resistance once the ball rolls. */
export const MU_ROLL = 0.01;
/** How fast side spin dies on the cloth, rad/s². */
export const SPIN_DECEL = 10.9;

export const BALL_RESTITUTION = 0.95;
export const BALL_FRICTION = 0.05;
/**
 * Hertz contact stiffness over ball mass, for phenolic resin (E = 5.8 GPa,
 * Poisson's ratio 0.34). Gives contacts of about 0.3 ms.
 */
export const BALL_STIFFNESS = 3.07e9;
export const CUSHION_RESTITUTION = 0.8;
export const CUSHION_FRICTION = 0.2;

/** Fastest cue ball speed a shot may ask for, m/s. A hard break is about 9. */
export const MAX_SHOT_SPEED = 9;
/** Furthest the tip may strike from the ball's centre, as a fraction of R. */
export const MAX_TIP_OFFSET = 0.5;

/**
 * Slowest separation after any contact, m/s. Without it, a ball being pushed
 * into another by its own spin would bounce infinitely often in finite time.
 */
export const MIN_REBOUND = 0.002;
