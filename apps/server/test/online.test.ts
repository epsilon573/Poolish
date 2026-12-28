import { afterAll, beforeAll, expect, test } from 'vitest';
import type { AddressInfo } from 'node:net';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { ROOM, type Aim, type ServerMessages, type ShotMessage, type Sync } from '@poolish/protocol';
import type { Match } from '../src/match';
import { createServer } from '../src/server';

// Real clients over real sockets, as a browser would connect.
let server: Server;
let client: Client;

beforeAll(async () => {
  server = createServer();
  await server.listen(0);
  const http = server.transport.server as unknown as { address(): AddressInfo };
  client = new Client(`http://localhost:${http.address().port}`);
});
afterAll(() => server.gracefullyShutdown(false));

/** Collects a room's messages so tests can wait for the next of a kind. */
class Player {
  private queue: { type: string; data: unknown }[] = [];
  private wake = () => {};
  constructor(readonly room: Room) {
    for (const type of ['sync', 'aim', 'shot', 'players']) {
      room.onMessage(type, (data: unknown) => {
        this.queue.push({ type, data });
        this.wake();
      });
    }
  }
  async next<K extends keyof ServerMessages>(
    type: K,
    want: (data: ServerMessages[K]) => boolean = () => true,
  ): Promise<ServerMessages[K]> {
    for (;;) {
      const i = this.queue.findIndex((m) => m.type === type && want(m.data as ServerMessages[K]));
      if (i >= 0) return this.queue.splice(0, i + 1).at(-1)!.data as ServerMessages[K];
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
  has(type: string) {
    return this.queue.some((m) => m.type === type);
  }
}

async function twoPlayers() {
  const a = new Player(await client.create(ROOM));
  a.room.send('hello', null);
  const waiting = await a.next('sync');
  const b = new Player(await client.joinById(a.room.roomId));
  b.room.send('hello', null);
  const started = (s: Sync) => s.match !== null;
  return { a, b, waiting, syncA: await a.next('sync', started), syncB: await b.next('sync', started) };
}

const breakShot: Aim = { angle: 0, power: 1, side: 0, top: 0, cue: { x: 0.5, y: 0.6 } };

test('an invite fills both seats with the same table', async () => {
  const { a, b, waiting, syncA, syncB } = await twoPlayers();
  expect(waiting).toMatchObject({ seat: 0, match: null, present: [true, false] });
  expect(syncA).toMatchObject({ seat: 0, present: [true, true], match: { turn: 0 } });
  expect(syncB.seat).toBe(1);
  expect(syncB.balls).toEqual(syncA.balls);
  await expect(client.joinById(a.room.roomId)).rejects.toThrow();
  await Promise.all([a.room.leave(), b.room.leave()]);
});

test('both players get the same shot, and aiming reaches only the opponent', async () => {
  const { a, b } = await twoPlayers();
  a.room.send('aim', { ...breakShot, power: 0.4 });
  expect(await b.next('aim')).toMatchObject({ power: 0.4, cue: breakShot.cue });
  a.room.send('shoot', breakShot);
  const [sa, sb]: ShotMessage[] = await Promise.all([a.next('shot'), b.next('shot')]);
  expect(sa).toEqual(sb);
  expect(sa!.turn.events[0]).toMatchObject({ type: 'ball', a: 0 });
  expect(a.has('aim')).toBe(false);
  await Promise.all([a.room.leave(), b.room.leave()]);
});

test('cheating and junk get the true state back, not a shot', async () => {
  const { a, b, syncB } = await twoPlayers();
  b.room.send('shoot', breakShot);
  expect((await b.next('sync')).balls).toEqual(syncB.balls);
  a.room.send('shoot', { ...breakShot, power: 50 });
  a.room.send('shoot', 'junk');
  a.room.send('aim', { angle: null });
  expect((await a.next('sync')).match).toMatchObject({ turn: 0, breaking: true });
  expect(b.has('shot') || b.has('aim')).toBe(false);
  await Promise.all([a.room.leave(), b.room.leave()]);
});

test('after a page refresh, a player gets their seat and the table back', async () => {
  const { a, b } = await twoPlayers();
  a.room.send('shoot', breakShot);
  const { turn } = await a.next('shot');

  const token = a.room.reconnectionToken;
  a.room.reconnection.enabled = false; // the old page is gone
  await a.room.leave(false);
  expect((await b.next('players', (p) => !p.present[0])).present).toEqual([false, true]);

  const back = new Player(await client.reconnect(token));
  back.room.send('hello', null);
  const sync = await back.next('sync');
  expect(sync).toMatchObject({ seat: 0, present: [true, true], match: turn.verdict!.state });
  expect(sync.balls).toEqual(turn.balls);
  expect((await b.next('players', (p) => p.present[0])).present).toEqual([true, true]);
  await Promise.all([back.room.leave(), b.room.leave()]);
});

test('leaving hands the other player the match, and the seat stays closed', async () => {
  const { a, b } = await twoPlayers();
  await a.room.leave();
  const sync = await b.next('sync', (s) => s.match?.winner != null);
  expect(sync).toMatchObject({ note: 'left', match: { winner: 1 }, present: [false, true] });
  await expect(client.joinById(b.room.roomId)).rejects.toThrow();
  await b.room.leave();
});

test('a dropped connection comes back by itself with the seat kept', async () => {
  const { a, b } = await twoPlayers();
  a.room.reconnection.minUptime = 0;
  const back = new Promise<void>((resolve) => a.room.onReconnect.once(() => resolve()));
  await dropConnection(a.room);
  expect((await b.next('players', (p) => !p.present[0])).present).toEqual([false, true]);
  await back;
  a.room.send('hello', null);
  expect(await a.next('sync')).toMatchObject({ seat: 0, present: [true, true] });
  await Promise.all([a.room.leave(), b.room.leave()]);
});

/** Cuts the socket without telling the room, as a lost network would. */
async function dropConnection(room: Room) {
  (room.connection as unknown as { close(code?: number): void }).close();
}

test('a rematch starts once both have asked, with the other player breaking', async () => {
  const { a, b } = await twoPlayers();
  const { match } = matchMaker.getLocalRoomById(a.room.roomId) as unknown as { match: Match };
  match.leave(1); // ends the match without having to play it
  a.room.send('rematch', null);
  expect((await b.next('players')).rematch).toEqual([true, false]);
  b.room.send('rematch', null);
  const fresh = (s: Sync) => s.match?.winner === null && s.match.turn === 1;
  expect((await a.next('sync', fresh)).rematch).toEqual([false, false]);
  await b.next('sync', fresh);
  await Promise.all([a.room.leave(), b.room.leave()]);
});
