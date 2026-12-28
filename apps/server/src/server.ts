import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM } from '@poolish/protocol';
import { MatchRoom } from './room';

export function createServer(): Server {
  const server = new Server({
    greet: false,
    // Clients only ever send small messages.
    transport: new WebSocketTransport({ maxPayload: 4096, pingInterval: 5000, pingMaxRetries: 2 }),
  });
  server.define(ROOM, MatchRoom);
  return server;
}
