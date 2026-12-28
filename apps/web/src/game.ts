import {
  MAX_TIP_OFFSET,
  R,
  createTable,
  previewAim,
  rackEightBall,
  sampleTrack,
  type AimPreview,
  type Ball,
  type Vec2,
} from '@poolish/physics';
import { MIN_POWER, STRIKE_TIME, shotFrom, type Aim } from '@poolish/protocol';
import {
  legalTargets,
  newMatch,
  otherPlayer,
  placeCueBall,
  takeTurn,
  type MatchState,
  type Player,
  type Turn,
  type Verdict,
} from '@poolish/rules';

export type Mode = 'match' | 'practice';
/** `sent` is waiting for the server to play the shot. */
export type Phase = 'aiming' | 'sent' | 'striking' | 'rolling';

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

const FOULS = {
  scratch: 'Cue ball potted',
  'no-contact': 'No ball hit',
  'wrong-ball': 'Wrong ball hit first',
  'no-cushion': 'Nothing reached a cushion',
  'weak-break': 'Break too weak',
} as const;

export const playerName = (p: Player) => `Player ${p + 1}`;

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

  private shot: Turn | null = null;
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

  protected set(change: Partial<Hud>): void {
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
    return phase === 'aiming' && (match === null || match.winner === null) && this.mayAct;
  }

  /** Overridden online, where it may be the other player's turn. */
  protected get mayAct(): boolean {
    return true;
  }

  /** Whether to draw the cue, whoever is holding it. */
  get showsCue(): boolean {
    return this.hud.phase !== 'rolling' && this.hud.match?.winner == null;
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
    const spot = placeCueBall(this.table, this.hud.match, this.balls, p);
    if (spot) this.cue.p = spot;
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
    this.playShot(this.aim);
  }

  /** How the shot is lined up now. */
  get aim(): Aim {
    const { power, side, top } = this.hud;
    return { angle: this.angle, power, side, top, cue: { ...this.cue.p } };
  }

  protected playShot(aim: Aim): void {
    this.animate(aim, takeTurn(this.table, this.hud.match, this.balls, shotFrom(aim)));
  }

  /** Shows a shot whose outcome is already decided. */
  protected animate(aim: Aim, turn: Turn): void {
    this.shot = turn;
    this.balls = turn.tracks.map((k) => sampleTrack(k, -1));
    this.cue.p = { ...aim.cue };
    this.angle = aim.angle;
    this.clock = 0;
    const { power, side, top } = aim;
    this.set({ phase: 'striking', power, side, top, message: '', foul: false });
  }

  tick(dt: number): void {
    const { shot } = this;
    if (!shot) return;
    this.clock += dt;
    if (this.hud.phase === 'striking') {
      if (this.clock < STRIKE_TIME) return;
      this.clock -= STRIKE_TIME;
      this.set({ phase: 'rolling', power: 0 });
    }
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
    const e = this.hud.phase === 'rolling' && this.shot?.events.find((x) => x.type === 'pocket' && x.ball === id);
    return e && e.type === 'pocket' && e.t <= this.clock ? { pocket: e.pocket, age: this.clock - e.t } : null;
  }

  /** Drops any shot being shown, for a new start. */
  protected clearShot(): void {
    this.shot = null;
  }

  private finish({ verdict, events, balls }: Turn): void {
    this.balls = balls;
    this.shot = null;
    const potted = this.hud.potted.filter((id) => balls[id]!.motion === 'pocketed');

    let message = '';
    if (verdict) message = describe(verdict, this.hud.match!.turn);
    else if (events.some((e) => e.type === 'pocket' && e.ball === 0)) {
      message = 'Scratch. Drag the cue ball anywhere.';
    }
    if (!verdict && potted.length === 15) message = 'Table cleared!';
    this.set({
      phase: 'aiming',
      match: verdict?.state ?? null,
      side: 0,
      top: 0,
      potted,
      message,
      foul: verdict !== null && verdict.foul !== null,
    });
  }
}
