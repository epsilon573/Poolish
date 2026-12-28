import { randomInt } from 'node:crypto';
import { Room, type Client } from '@colyseus/core';
import {
  RECONNECT_MS,
  parseAim,
  type ClientMessages,
  type ServerMessages,
} from '@poolish/protocol';
import { otherPlayer, type Player } from '@poolish/rules';
import { Match } from './match';

/** Someone waiting may switch apps to send the invite, so give them longer. */
const WAITING_RECONNECT_MS = 10 * 60_000;
/** Lets a shot sent in the last moment still arrive. */
const TURN_GRACE_MS = 700;

/** Connects two players to a Match: who sits where, timers and messages. */
export class MatchRoom extends Room {
  override maxClients = 2;
  override maxMessagesPerSecond = 60;

  private match = new Match();
  /** Session ids, in seat order. A seat is kept while its player reconnects. */
  private seats: string[] = [];
  private away = new Set<string>();
  private turnTimer: { clear(): void } | null = null;

  override async onCreate(): Promise<void> {
    await this.setPrivate(true);
    this.handle('hello', (client) => this.sync(client));
    this.handle('aim', (client, player, data) => {
      const aim = parseAim(data);
      const seen = aim && this.match.aim(player, aim, Date.now());
      if (seen) this.tell('aim', seen, client);
    });
    this.handle('shoot', (client, player, data) => this.shoot(client, player, data));
    this.handle('rematch', (_, player) => {
      if (this.match.wantRematch(player)) this.start();
      else this.tellPlayers();
    });
  }

  override onJoin(client: Client): void {
    this.seats.push(client.sessionId);
    if (this.seats.length < 2) return;
    // Locked for good, so nobody can take the seat of a player who leaves.
    void this.lock();
    this.start();
  }

  override onDrop(client: Client): void {
    this.away.add(client.sessionId);
    const wait = this.match.state ? RECONNECT_MS : WAITING_RECONNECT_MS;
    // If they don't make it back, onLeave follows.
    this.allowReconnection(client, wait / 1000).catch(() => {});
    this.tellPlayers();
  }

  override onReconnect(client: Client): void {
    this.away.delete(client.sessionId);
    this.tellPlayers();
  }

  override onLeave(client: Client): void {
    this.away.add(client.sessionId);
    const wasRunning = this.match.running;
    const player = this.playerOf(client);
    if (player !== null) this.match.leave(player);
    if (wasRunning) {
      this.turnTimer?.clear();
      this.syncAll();
    } else {
      this.tellPlayers();
    }
  }

  /** Without this, an error in a timer would take down every match. */
  override onUncaughtException(error: Error, where: string): void {
    console.error(`Match ${this.roomId}: ${where} failed`, error);
  }

  private start(): void {
    this.match.start(randomInt(2 ** 32), Date.now());
    this.syncAll();
    this.startTurnTimer();
  }

  private shoot(client: Client, player: Player, data: unknown): void {
    const aim = parseAim(data);
    const now = Date.now();
    const played = aim && this.match.shoot(player, aim, now);
    if (!played) {
      this.sync(client); // puts a client that got out of step right again
      return;
    }
    this.tell('shot', { ...played, turnMs: this.match.turnEndsAt - now });
    this.startTurnTimer();
  }

  private startTurnTimer(): void {
    this.turnTimer?.clear();
    if (!this.match.running) return;
    this.turnTimer = this.clock.setTimeout(
      () => {
        this.match.expireTurn(Date.now());
        this.syncAll();
        this.startTurnTimer();
      },
      this.match.turnEndsAt - Date.now() + TURN_GRACE_MS,
    );
  }

  private playerOf(client: Client): Player | null {
    const seat = this.seats.indexOf(client.sessionId);
    return seat === 0 || seat === 1 ? seat : null;
  }

  private get present(): [boolean, boolean] {
    const here = (p: Player) => this.seats[p] !== undefined && !this.away.has(this.seats[p]);
    return [here(0), here(otherPlayer(0))];
  }

  private handle<K extends keyof ClientMessages>(
    type: K,
    run: (client: Client, player: Player, data: unknown) => void,
  ): void {
    this.onMessage(type, (client: Client, data: unknown) => {
      const player = this.playerOf(client);
      if (player !== null) run(client, player, data);
    });
  }

  private tell<K extends keyof ServerMessages>(
    type: K,
    data: ServerMessages[K],
    except?: Client,
  ): void {
    this.broadcast(type, data, except ? { except } : undefined);
  }

  private tellPlayers(): void {
    this.tell('players', { present: this.present, rematch: this.match.rematch });
  }

  private syncAll(): void {
    for (const client of this.clients) this.sync(client);
  }

  private sync(client: Client): void {
    const seat = this.playerOf(client);
    if (seat === null) return;
    const message: ServerMessages['sync'] = {
      seat,
      present: this.present,
      ...this.match.view(Date.now()),
    };
    client.send('sync', message);
  }
}
