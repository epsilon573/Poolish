import { Client, type Room } from '@colyseus/sdk';
import {
  ROOM,
  type Aim,
  type ClientMessages,
  type Note,
  type ServerMessages,
  type ShotMessage,
  type Sync,
} from '@poolish/protocol';
import { otherPlayer, type Player } from '@poolish/rules';
import { PoolGame, playerName } from './game';

/** What the page shows about an online match besides the table. */
export interface OnlineStatus {
  matchId: string;
  seat: Player;
  /** False while our own connection is down. */
  connected: boolean;
  /** Set when we can't get back in. */
  lost: boolean;
  present: [boolean, boolean];
  rematch: [boolean, boolean];
  /** When the turn runs out, on the `performance.now()` clock. */
  turnEndsAt: number;
}

/** Seconds between updates of our aim to the opponent. */
const AIM_INTERVAL = 0.07;

function explain(note: Note, sync: Sync): string {
  const { match } = sync;
  if (!match) return 'Waiting for the other player.';
  if (match.winner !== null) {
    const loser = playerName(otherPlayer(match.winner));
    if (note === 'left') return `${loser} left the match.`;
    if (note === 'timed-out') return `${loser} ran out of time too often.`;
    return `${playerName(match.winner)} won.`;
  }
  const next = playerName(match.turn);
  if (note === 'timeout') return `Out of time. ${next} can place the cue ball.`;
  if (match.breaking) return `${next} to break.`;
  return `${next} to play.`;
}

/**
 * A match played through the server. It sends how we line up and shoot, and
 * shows what the server says happened; it never works out a result itself.
 */
export class OnlineGame extends PoolGame {
  status: OnlineStatus;
  private statusListeners = new Set<() => void>();
  /** The opponent's latest aim, which the drawn cue glides towards. */
  private theirAim: Aim | null = null;
  private sinceSent = 0;
  private lastSent = '';

  constructor(private room: Room) {
    super(0);
    this.status = {
      matchId: room.roomId,
      seat: 0,
      connected: true,
      lost: false,
      present: [true, false],
      rematch: [false, false],
      turnEndsAt: 0,
    };
    this.set({ message: 'Waiting for the other player.' });

    this.on('sync', (sync) => this.applySync(sync));
    this.on('shot', (shot) => this.applyShot(shot));
    this.on('aim', (aim) => (this.theirAim = aim));
    this.on('players', (players) => this.setStatus(players));
    room.onDrop(() => this.setStatus({ connected: false }));
    room.onReconnect(() => {
      saveToken(room);
      this.setStatus({ connected: true });
      this.say('hello', null);
    });
    room.onLeave(() => this.setStatus({ connected: false, lost: true }));
    this.say('hello', null);
  }

  subscribeStatus = (listener: () => void): (() => void) => {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  };
  getStatus = (): OnlineStatus => this.status;

  private setStatus(change: Partial<OnlineStatus>): void {
    this.status = { ...this.status, ...change };
    this.statusListeners.forEach((f) => f());
  }

  protected override get mayAct(): boolean {
    const { connected, seat, turnEndsAt } = this.status;
    return connected && turnEndsAt > 0 && this.hud.match?.turn === seat;
  }

  protected override playShot(aim: Aim): void {
    this.say('shoot', aim);
    this.set({ phase: 'sent' });
  }

  askForRematch(): void {
    this.say('rematch', null);
  }

  /** Gives up the seat for good. */
  leave(): void {
    forgetToken(this.room.roomId);
    this.statusListeners.clear();
    void this.room.leave();
  }

  override tick(dt: number): void {
    super.tick(dt);
    if (this.hud.phase !== 'aiming') return;
    if (this.ready) this.shareAim(dt);
    else if (this.theirAim) this.followAim(this.theirAim, dt);
  }

  private shareAim(dt: number): void {
    this.sinceSent += dt;
    if (this.sinceSent < AIM_INTERVAL) return;
    const aim = this.aim;
    const key = JSON.stringify(aim);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.sinceSent = 0;
    this.say('aim', aim);
  }

  private followAim(to: Aim, dt: number): void {
    const k = 1 - Math.exp(-dt * 18);
    const turn = Math.atan2(Math.sin(to.angle - this.angle), Math.cos(to.angle - this.angle));
    this.angle += turn * k;
    this.cue.p.x += (to.cue.x - this.cue.p.x) * k;
    this.cue.p.y += (to.cue.y - this.cue.p.y) * k;
    const { power, side, top } = to;
    const { hud } = this;
    if (hud.power !== power || hud.side !== side || hud.top !== top) this.set({ power, side, top });
  }

  private applySync(sync: Sync): void {
    this.clearShot();
    this.theirAim = null;
    this.lastSent = '';
    if (sync.balls.length > 0) this.balls = sync.balls;
    if (sync.match?.breaking) this.angle = 0;
    this.setStatus({
      seat: sync.seat,
      present: sync.present,
      rematch: sync.rematch,
      turnEndsAt: sync.match ? performance.now() + sync.turnMs : 0,
    });
    this.set({
      phase: 'aiming',
      match: sync.match ?? this.hud.match,
      power: 0,
      side: 0,
      top: 0,
      potted: sync.potted,
      message: explain(sync.note, sync),
      foul: sync.note === 'timeout',
    });
  }

  private applyShot({ aim, turn, turnMs }: ShotMessage): void {
    this.theirAim = null;
    this.setStatus({ turnEndsAt: performance.now() + turnMs });
    this.animate(aim, turn);
  }

  private say<K extends keyof ClientMessages>(type: K, data: ClientMessages[K]): void {
    this.room.send(type, data);
  }

  private on<K extends keyof ServerMessages>(
    type: K,
    listener: (data: ServerMessages[K]) => void,
  ): void {
    this.room.onMessage(type, listener);
  }
}

// The token that gets a player back into their seat. This tab's own copy comes
// first, so two tabs in one browser can hold a seat each; the shared copy is
// for reopening the link after closing the tab.
const tokenKey = (matchId: string) => `poolish:${matchId}`;

function saveToken(room: Room): void {
  sessionStorage.setItem(tokenKey(room.roomId), room.reconnectionToken);
  localStorage.setItem(tokenKey(room.roomId), room.reconnectionToken);
}

function forgetToken(matchId: string): void {
  sessionStorage.removeItem(tokenKey(matchId));
  localStorage.removeItem(tokenKey(matchId));
}

// The server lets a token take over a seat that is in use, so a second tab has
// to ask the others first, or opening your own invite would throw you out.
const tabs = new BroadcastChannel('poolish');

/** Answers other tabs that ask which seats are taken. Returns a way to stop. */
function claimSeat(room: Room): () => void {
  const answer = (e: MessageEvent) => {
    if (e.data?.ask === room.roomId) tabs.postMessage({ held: room.reconnectionToken });
  };
  tabs.addEventListener('message', answer);
  return () => tabs.removeEventListener('message', answer);
}

async function tokensInOtherTabs(matchId: string): Promise<Set<string>> {
  const held = new Set<string>();
  const listen = (e: MessageEvent) => {
    if (typeof e.data?.held === 'string') held.add(e.data.held);
  };
  tabs.addEventListener('message', listen);
  tabs.postMessage({ ask: matchId });
  await new Promise((resolve) => setTimeout(resolve, 200));
  tabs.removeEventListener('message', listen);
  return held;
}

const client = () => new Client(`${location.origin}/colyseus`);

function enter(room: Room): OnlineGame {
  // The server holds a seat for a minute; keep trying for at least that long.
  room.reconnection.maxRetries = 30;
  room.reconnection.maxDelay = 3000;
  room.reconnection.minUptime = 0;
  saveToken(room);
  room.onLeave(claimSeat(room));
  return new OnlineGame(room);
}

export async function createMatch(): Promise<OnlineGame> {
  return enter(await client().create(ROOM));
}

/** Goes back to our seat if we had one, otherwise takes the free one. */
export async function openMatch(matchId: string): Promise<OnlineGame> {
  const key = tokenKey(matchId);
  const tokens = new Set([sessionStorage.getItem(key), localStorage.getItem(key)]);
  tokens.delete(null);
  const held = tokens.size > 0 ? await tokensInOtherTabs(matchId) : new Set();
  for (const token of tokens) {
    if (token === null || held.has(token)) continue;
    try {
      return enter(await client().reconnect(token));
    } catch {
      // Too late: the seat has been given up.
    }
  }
  return enter(await client().joinById(matchId));
}

export const inviteLink = (matchId: string): string =>
  `${location.origin}${location.pathname}?match=${encodeURIComponent(matchId)}`;

export const matchInUrl = (): string | null => new URLSearchParams(location.search).get('match');
