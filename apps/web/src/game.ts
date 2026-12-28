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
import {
  EIGHT,
  judgeShot,
  legalTargets,
  newMatch,
  otherPlayer,
  type MatchState,
  type Player,
  type Verdict,
} from '@poolish/rules';

export type Mode = 'match' | 'practice';
export type Phase = 'aiming' | 'striking' | 'rolling';

/** The part of the game the React controls show. */
export interface Hud {
  phase: Phase;
  /** The two-player match, or null when practising. */
  match: MatchState | null;
  power: number;
  side: number;
  top: number;
  /** Potted ball ids, in the order they dropped. */
  potted: number[];
  message: string;
  foul: boolean;
}

/** Below this the player is taken to have changed their mind. */
const MIN_POWER = 0.03;
/** Seconds the cue takes to reach the ball. */
export const STRIKE_TIME = 0.08;

/** Fine control at the soft end, a full break at the top. */
export function powerToSpeed(power: number): number {
  return 0.2 + (MAX_SHOT_SPEED - 0.2) * Math.min(1, Math.max(0, power)) ** 1.7;
}

const FOULS = {
  scratch: 'Cue ball potted',
  'no-contact': 'No ball hit',
  'wrong-ball': 'Wrong ball hit first',
  'no-cushion': 'Nothing reached a cushion',
  'weak-break': 'Break too weak',
} as const;

const playerName = (p: Player) => `Player ${p + 1}`;

function describe({ state, foul, claimed, respotEight }: Verdict, shooter: Player): string {
  if (state.winner !== null) {
    const how =
      state.winner === shooter
        ? 'potted the 8'
        : `wins: ${playerName(shooter)} potted the 8 ${foul ? 'on a foul' : 'too early'}`;
    return `${playerName(state.winner)} ${how}.`;
  }
  const next = playerName(state.turn);
  if (foul) return `Foul: ${FOULS[foul]}. ${next} can place the cue ball anywhere.`;
  if (claimed) return `${playerName(shooter)} has ${claimed}.`;
  if (respotEight) return `The 8 goes back on the table. ${next} plays on.`;
  if (state.turn !== shooter) return `${next} to play.`;
  return state.groups ? `${next} plays on.` : `${next} plays on. The table is still open.`;
}

/** The table, for two players on one screen or one practising. Knows nothing about drawing or the DOM. */
export class PoolGame {
  readonly table = createTable();
  /** Balls as they should be drawn now. */
  balls: Ball[] = [];
  angle = 0;
  /** Seconds since the strike or the roll began. */
  clock = 0;
  hud: Hud = {
    phase: 'aiming',
    match: null,
    power: 0,
    side: 0,
    top: 0,
    potted: [],
    message: '',
    foul: false,
  };

  private shot: ShotResult | null = null;
  private strikePower = 0;
  private breaker: Player = 1;
  private listeners = new Set<() => void>();

  constructor(seed: number, mode: Mode = 'match') {
    this.start(mode, seed);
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

  /** Racks up a new game. Players take turns to break. */
  start(mode: Mode, seed: number): void {
    this.balls = rackEightBall(this.table, seed);
    this.shot = null;
    this.angle = 0;
    if (mode === 'match') this.breaker = otherPlayer(this.breaker);
    this.set({
      phase: 'aiming',
      match: mode === 'match' ? newMatch(this.breaker) : null,
      power: 0,
      side: 0,
      top: 0,
      potted: [],
      message:
        mode === 'match'
          ? `${playerName(this.breaker)} to break. Drag the cue ball to place it behind the line.`
          : '',
      foul: false,
    });
  }

  /** Whether the player may aim and shoot now. */
  get ready(): boolean {
    const { phase, match } = this.hud;
    return phase === 'aiming' && (match === null || match.winner === null);
  }

  /** Whether the cue ball may be picked up now. */
  get inHand(): boolean {
    return this.ready && this.hud.match?.ballInHand !== 'no';
  }

  /** Whether hitting this ball first would be legal. */
  isTarget(id: number): boolean {
    const { match } = this.hud;
    return match === null || legalTargets(match, this.onTable()).includes(id);
  }

  private onTable(): number[] {
    return this.balls.filter((b) => b.motion !== 'pocketed').map((b) => b.id);
  }

  aimAt(p: Vec2): void {
    const dx = p.x - this.cue.p.x;
    const dy = p.y - this.cue.p.y;
    if (this.ready && Math.hypot(dx, dy) > R) this.angle = Math.atan2(dy, dx);
  }

  turn(radians: number): void {
    if (this.ready) this.angle += radians;
  }

  moveCueBall(p: Vec2): void {
    if (!this.inHand) return;
    const x =
      this.hud.match?.ballInHand === 'behind-line' ? Math.min(p.x, this.table.headSpot.x) : p.x;
    if (canPlace(this.table, this.balls, 0, { x, y: p.y })) this.cue.p = { x, y: p.y };
  }

  setPower(power: number): void {
    if (this.ready) this.set({ power: Math.min(1, Math.max(0, power)) });
  }

  setSpin(side: number, top: number): void {
    if (!this.ready) return;
    const over = Math.max(1, Math.hypot(side, top) / MAX_TIP_OFFSET);
    this.set({ side: side / over, top: top / over });
  }

  preview(): AimPreview {
    return previewAim(this.table, this.balls, this.cue.p, this.angle);
  }

  /** Plays the shot at the current power, or cancels it if that is near zero. */
  shoot(): void {
    if (!this.ready) return;
    if (this.hud.power < MIN_POWER) {
      this.set({ power: 0 });
      return;
    }
    this.strikePower = this.hud.power;
    this.clock = 0;
    this.set({ phase: 'striking', message: '', foul: false });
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
    const onTable = shot.tracks
      .filter((k) => k[0]!.ball.motion !== 'pocketed')
      .map((k) => k[0]!.ball.id);
    this.balls = shot.balls;
    this.shot = null;

    const { match } = this.hud;
    const scratched = this.cue.motion === 'pocketed';
    let message = '';
    let foul = false;
    let state = match;
    if (match) {
      const verdict = judgeShot(match, onTable, shot.events);
      state = verdict.state;
      foul = verdict.foul !== null;
      message = describe(verdict, match.turn);
      if (verdict.respotEight) this.respot(EIGHT, this.table.footSpot);
    } else if (scratched) {
      message = 'Scratch. Drag the cue ball anywhere.';
    }
    if (scratched) this.respot(0, this.table.headSpot);

    const potted = this.hud.potted.filter((id) => this.balls[id]!.motion === 'pocketed');
    if (!match && potted.length === 15) message = 'Table cleared!';
    this.set({ phase: 'aiming', match: state, side: 0, top: 0, potted, message, foul });
  }

  /** Puts a ball on a spot, or the nearest clear place found by spiralling out. */
  private respot(id: number, spot: Vec2): void {
    let p = spot;
    for (let i = 1; i < 5000 && !canPlace(this.table, this.balls, id, p); i++) {
      const r = 0.002 * i ** 0.75;
      p = { x: spot.x + r * Math.cos(i * 2.4), y: spot.y + r * Math.sin(i * 2.4) };
    }
    this.balls[id] = ballAt(id, p);
  }
}
