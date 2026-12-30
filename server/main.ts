// The room server: who is in which room, and where everyone is. `npm run build` bundles it into
// server/room-server.cjs, which needs nothing but Node: `node server/room-server.cjs`.
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_PORT, type ToGame } from '../src/online/protocol.ts';
import { Lobby, newClient } from './Lobby.ts';

const port = Number(process.env.PORT) || DEFAULT_PORT;
const MAX_CLIENTS = 400;
/** A whole school may share one address. */
const MAX_PER_ADDRESS = 80;
const MAX_MESSAGE = 16 * 1024;
/** Messages a second that a connection may send, and how many it may save up. */
const RATE = 40;
const BURST = 120;
const TICK_MS = 100;
const ALIVE_MS = 25000;
/** Bytes that may wait for a slow connection before it misses updates. */
const BACKLOG = 128 * 1024;

const started = Date.now();
const lobby = new Lobby(() => Date.now() - started);
const addresses = new Map<string, number>();
const alive = new WeakSet<WebSocket>();

const http = createServer((_request, response) => {
  response.setHeader('Content-Type', 'text/plain; charset=utf-8');
  response.end(`Highway Drive rooms: ${lobby.rooms.length} open, ${lobby.clients.size} drivers online\n`);
});
const sockets = new WebSocketServer({ server: http, maxPayload: MAX_MESSAGE, perMessageDeflate: false });

sockets.on('connection', (socket, request) => {
  // Behind a proxy the last address in the list is the one the proxy saw
  const address = String(request.headers['x-forwarded-for'] ?? request.socket.remoteAddress ?? '').split(',').pop()!.trim();
  const others = addresses.get(address) ?? 0;
  if (lobby.clients.size >= MAX_CLIENTS || others >= MAX_PER_ADDRESS) {
    socket.close(1013, 'Too many connections');
    return;
  }
  addresses.set(address, others + 1);
  alive.add(socket);

  const client = newClient((message: ToGame) => {
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > BACKLOG && (message.k === 's' || message.k === 'n')) return;
    socket.send(JSON.stringify(message));
  });
  let tokens = BURST;
  let since = Date.now();
  socket.on('pong', () => alive.add(socket));
  socket.on('message', (data) => {
    alive.add(socket);
    const now = Date.now();
    tokens = Math.min(BURST, tokens + ((now - since) / 1000) * RATE);
    since = now;
    if (tokens < 1) return;
    tokens--;
    let message: unknown;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (message === null || typeof message !== 'object') return;
    const { driver } = message as { driver?: { name?: unknown } };
    if (driver && typeof driver.name === 'string') client.key = `${address} ${driver.name.trim().toLowerCase()}`;
    lobby.handle(client, message as Record<string, unknown>);
  });
  socket.on('error', () => socket.terminate());
  socket.on('close', () => {
    lobby.leave(client);
    const left = (addresses.get(address) ?? 1) - 1;
    if (left > 0) addresses.set(address, left);
    else addresses.delete(address);
  });
  lobby.enter(client);
});

setInterval(() => lobby.tick(), TICK_MS);
setInterval(() => lobby.announce(), 1000);
setInterval(() => {
  for (const socket of sockets.clients) {
    if (!alive.has(socket)) {
      socket.terminate();
      continue;
    }
    alive.delete(socket);
    socket.ping();
  }
}, ALIVE_MS);

http.listen(port, () => console.log(`Rooms on port ${port}`));
