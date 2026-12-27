import {
  MAX_SHOT_SPEED,
  MAX_TIP_OFFSET,
  R,
  ballAt,
  canPlace,
  createTable,
  previewAim,
  rackEightBall,
  sampleTrack,
  simulateShot,
  type AimPreview,
  type Ball,
  type ShotResult,
  type Vec2,
} from '@poolish/physics';

export type Phase = 'aiming' | 'striking' | 'rolling';

/** The part of the game the React controls show. */
export interface Hud {
  phase: Phase;
  power: number;
  side: number;
  top: number;
  /** Potted ball ids, in the order they dropped. */
  potted: number[];
  message: string;
}

/** Below this the player is taken to have changed their mind. */
const MIN_POWER = 0.03;
/** Seconds the cue takes to reach the ball. */
export const STRIKE_TIME = 0.08;

/** Fine control at the soft end, a full break at the top. */
export function powerToSpeed(power: number): number {
  return 0.2 + (MAX_SHOT_SPEED - 0.2) * Math.min(1, Math.max(0, power)) ** 1.7;
}

/** One-player practice table. Knows nothing about drawing or the DOM. */
export class PoolGame {
  readonly table = createTable();
  /** Balls as they should be drawn now. */
  balls: Ball[] = [];
  angle = 0;
  /** Seconds since the strike or the roll began. */
  clock = 0;
  hud: Hud = { phase: 'aiming', power: 0, side: 0, top: 0, potted: [], message: '' };

  private shot: ShotResult | null = null;
  private strikePower = 0;
  private listeners = new Set<() => void>();

  constructor(seed: number) {
    this.rack(seed);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getHud = (): Hud => this.hud;

  private set(change: Partial<Hud>): void {
    this.hud = { ...this.hud, ...change };
    this.listeners.forEach((f) => f());
  }

  get cue(): Ball {
    return this.balls[0]!;
  }

  rack(seed: number): void {
    this.balls = rackEightBall(this.table, seed);
    this.shot = null;
    this.angle = 0;
    this.set({ phase: 'aiming', power: 0, side: 0, top: 0, potted: [], message: '' });
  }

  aimAt(p: Vec2): void {
    const dx = p.x - this.cue.p.x;
    const dy = p.y - this.cue.p.y;
    if (this.hud.phase === 'aiming' && Math.hypot(dx, dy) > R) this.angle = Math.atan2(dy, dx);
  }

  turn(radians: number): void {
    if (this.hud.phase === 'aiming') this.angle += radians;
  }

  moveCueBall(p: Vec2): void {
    if (this.hud.phase === 'aiming' && canPlace(this.table, this.balls, 0, p)) this.cue.p = { ...p };
  }

  setPower(power: number): void {
    if (this.hud.phase === 'aiming') this.set({ power: Math.min(1, Math.max(0, power)) });
  }

  setSpin(side: number, top: number): void {
    if (this.hud.phase !== 'aiming') return;
    const over = Math.max(1, Math.hypot(side, top) / MAX_TIP_OFFSET);
    this.set({ side: side / over, top: top / over });
  }

  preview(): AimPreview {
    return previewAim(this.table, this.balls, this.cue.p, this.angle);
  }

  /** Plays the shot at the current power, or cancels it if that is near zero. */
  shoot(): void {
    if (this.hud.phase !== 'aiming') return;
    if (this.hud.power < MIN_POWER) {
      this.set({ power: 0 });
      return;
    }
    this.strikePower = this.hud.power;
    this.clock = 0;
    this.set({ phase: 'striking', message: '' });
  }

  tick(dt: number): void {
    if (this.hud.phase === 'aiming') return;
    this.clock += dt;
    if (this.hud.phase === 'striking') {
      if (this.clock < STRIKE_TIME) return;
      this.clock -= STRIKE_TIME;
      // Online, this result will come from the server instead.
      this.shot = simulateShot(this.table, this.balls, {
        angle: this.angle,
        speed: powerToSpeed(this.strikePower),
        side: this.hud.side,
        top: this.hud.top,
      });
      this.set({ phase: 'rolling', power: 0 });
    }
    const shot = this.shot!;
    this.balls = shot.tracks.map((k) => sampleTrack(k, this.clock));

    const before = this.hud.potted.length;
    const potted = [...this.hud.potted];
    for (const e of shot.events) {
      if (e.type === 'pocket' && e.t <= this.clock && e.ball !== 0 && !potted.includes(e.ball)) {
        potted.push(e.ball);
      }
    }
    if (potted.length > before) this.set({ potted });
    if (this.clock >= shot.duration) this.finish(shot);
  }

  /** Where a ball went down and how long ago, while a shot is running. */
  drop(id: number): { pocket: number; age: number } | null {
    const e = this.shot?.events.find((x) => x.type === 'pocket' && x.ball === id);
    return e?.type === 'pocket' && e.t <= this.clock ? { pocket: e.pocket, age: this.clock - e.t } : null;
  }

  private finish(shot: ShotResult): void {
    this.balls = shot.balls;
    this.shot = null;
    let message = '';
    if (this.cue.motion === 'pocketed') {
      this.balls[0] = ballAt(0, this.freeSpot());
      message = 'Scratch. Drag the cue ball anywhere.';
    }
    if (this.hud.potted.length === 15) message = 'Table cleared!';
    this.set({ phase: 'aiming', side: 0, top: 0, message });
  }

  /** The head spot, or the nearest clear place found by spiralling out. */
  private freeSpot(): Vec2 {
    const { headSpot } = this.table;
    for (let i = 0; i < 5000; i++) {
      const r = 0.002 * i ** 0.75;
      const p = { x: headSpot.x + r * Math.cos(i * 2.4), y: headSpot.y + r * Math.sin(i * 2.4) };
      if (canPlace(this.table, this.balls, 0, p)) return p;
    }
    return { ...headSpot };
  }
}
