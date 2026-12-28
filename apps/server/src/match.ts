import { createTable, rackEightBall, type Ball } from '@poolish/physics';
import {
  MAX_TIMEOUTS,
  MIN_POWER,
  STRIKE_TIME,
  TURN_MS,
  shotFrom,
  type Aim,
  type Note,
  type Sync,
} from '@poolish/protocol';
import {
  concede,
  newMatch,
  otherPlayer,
  placeCueBall,
  takeTurn,
  timeOut,
  type MatchState,
  type Player,
  type Turn,
} from '@poolish/rules';

/** A client's clock may run slightly ahead when it thinks the balls have stopped. */
const EARLY_MS = 300;

/**
 * The server's copy of a match, and the only one that counts. Knows nothing
 * about connections or timers: callers pass in the time.
 */
export class Match {
  private readonly table = createTable();
  private breaker: Player = 1;
  private balls: Ball[] = [];
  private potted: number[] = [];
  /** When the last shot's balls stop rolling. */
  private stillAt = 0;
  private timeouts = [0, 0];

  state: MatchState | null = null;
  turnEndsAt = 0;
  rematch: [boolean, boolean] = [false, false];
  note: Note = null;

  start(seed: number, now: number): void {
    this.breaker = otherPlayer(this.breaker);
    this.state = newMatch(this.breaker);
    this.balls = rackEightBall(this.table, seed);
    this.potted = [];
    this.timeouts = [0, 0];
    this.rematch = [false, false];
    this.note = null;
    this.stillAt = now;
    this.turnEndsAt = now + TURN_MS;
  }

  get running(): boolean {
    return this.state !== null && this.state.winner === null;
  }

  private mayAct(player: Player, now: number): boolean {
    return this.running && this.state!.turn === player && now >= this.stillAt - EARLY_MS;
  }

  /** Follows the player lining up. Returns what the opponent should see. */
  aim(player: Player, aim: Aim, now: number): Aim | null {
    if (!this.mayAct(player, now)) return null;
    this.moveCueBall(aim);
    return { ...aim, cue: { ...this.balls[0]!.p } };
  }

  /** Plays a shot, or returns null if this player may not play it. */
  shoot(player: Player, aim: Aim, now: number): { aim: Aim; turn: Turn } | null {
    if (!this.mayAct(player, now) || aim.power < MIN_POWER) return null;
    this.moveCueBall(aim);
    const played = { ...aim, cue: { ...this.balls[0]!.p } };
    const turn = takeTurn(this.table, this.state, this.balls, shotFrom(played));

    this.balls = turn.balls;
    this.state = turn.verdict!.state;
    for (const e of turn.events) if (e.type === 'pocket') this.potted.push(e.ball);
    this.potted = this.potted.filter((id) => this.balls[id]!.motion === 'pocketed');
    this.timeouts[player] = 0;
    this.note = null;
    this.stillAt = now + (STRIKE_TIME + turn.duration) * 1000;
    this.turnEndsAt = this.stillAt + TURN_MS;
    return { aim: played, turn };
  }

  /** Ends the current turn for lack of time. */
  expireTurn(now: number): void {
    if (!this.running) return;
    const { turn } = this.state!;
    this.timeouts[turn]!++;
    if (this.timeouts[turn]! >= MAX_TIMEOUTS) {
      this.state = concede(this.state!, turn);
      this.note = 'timed-out';
      return;
    }
    this.state = timeOut(this.state!);
    this.note = 'timeout';
    this.stillAt = now;
    this.turnEndsAt = now + TURN_MS;
  }

  /** A player has gone for good. */
  leave(player: Player): void {
    if (!this.running) return;
    this.state = concede(this.state!, player);
    this.note = 'left';
  }

  /** Returns true once both players want another game. */
  wantRematch(player: Player): boolean {
    if (this.state?.winner == null) return false;
    this.rematch[player] = true;
    return this.rematch[0] && this.rematch[1];
  }

  view(now: number): Omit<Sync, 'seat' | 'present'> {
    return {
      match: this.state,
      balls: this.balls,
      potted: this.potted,
      turnMs: Math.max(0, this.turnEndsAt - now),
      rematch: this.rematch,
      note: this.note,
    };
  }

  private moveCueBall(aim: Aim): void {
    const spot = placeCueBall(this.table, this.state, this.balls, aim.cue);
    if (spot) this.balls[0]!.p = spot;
  }
}
