import { DEFAULT_PORT, type ToGame, type ToServer } from './protocol';

/** Where the page itself comes from also runs the rooms: see `server/vercel.ts`. */
const PATH = '/api/rooms';
const PING_MS = 2500;
const RETRY_MS = [250, 1500, 3000, 6000, 12000];
/** A connection to Vercel ends after 5 minutes, so a new one takes over before that. */
const RENEW_MS = 4 * 60000;
const RENEW_AGAIN_MS = 10000;

/** The address of the room server: `?rooms=` in the address of the page, this computer while developing, or the website the game is on. */
export function serverAddress(): string | null {
  const { hostname, host, protocol, search } = window.location;
  const asked = new URLSearchParams(search).get('rooms');
  if (asked && /^wss?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(asked)) return asked;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return `ws://${hostname}:${DEFAULT_PORT}`;
  if (!/^https?:$/.test(protocol)) return null;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}${PATH}`;
}

export type Link = 'off' | 'opening' | 'open';

/** The line to the room server. Opens again by itself for as long as it is wanted. */
export class Connection {
  link: Link = 'off';
  /** Milliseconds to the server and back, once known. */
  ping: number | null = null;
  private socket: WebSocket | null = null;
  private wanted = false;
  private tries = 0;
  private retry = 0;
  private pinging = 0;
  private renewing = 0;
  /** Which server answered. */
  private server = '';
  /** Add to `performance.now()` for the server's clock, in milliseconds. */
  private offset = 0;
  private samples: { trip: number; offset: number }[] = [];

  constructor(private readonly on: { message(message: ToGame): void; link(link: Link): void }) {}

  open() {
    if (this.wanted) return;
    this.wanted = true;
    this.tries = 0;
    this.connect();
  }

  close() {
    this.wanted = false;
    clearTimeout(this.retry);
    this.socket?.close();
    this.drop();
  }

  /** The server's clock, in seconds. */
  get now() {
    return (performance.now() + this.offset) / 1000;
  }

  send(message: ToServer) {
    if (this.link === 'open' && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private set(link: Link) {
    if (link === this.link) return;
    this.link = link;
    this.on.link(link);
  }

  private drop() {
    clearInterval(this.pinging);
    clearTimeout(this.renewing);
    this.socket = null;
    this.ping = null;
    this.samples = [];
    this.set('off');
  }

  private connect() {
    const address = serverAddress();
    if (!address) {
      this.on.link('off');
      return;
    }
    this.set('opening');
    let socket: WebSocket;
    try {
      socket = this.socket = new WebSocket(address);
    } catch {
      this.wanted = false;
      this.drop();
      return;
    }
    socket.onopen = () => {
      this.renewing = window.setTimeout(() => this.renew(), RENEW_MS);
      this.set('open');
      const ask = () => this.send({ k: 'ping', t: performance.now() });
      ask();
      setTimeout(ask, 300);
      setTimeout(ask, 700);
      this.pinging = window.setInterval(ask, PING_MS);
    };
    this.listen(socket);
  }

  /** Opens the next connection while this one still works, and changes over once it leads to the same server. */
  private renew() {
    const address = serverAddress();
    const later = () => {
      clearTimeout(this.renewing);
      this.renewing = window.setTimeout(() => this.renew(), RENEW_AGAIN_MS);
    };
    if (!address || this.link !== 'open') return;
    const before = this.socket;
    const next = new WebSocket(address);
    later();
    next.onmessage = ({ data }) => {
      const message = JSON.parse(String(data)) as ToGame;
      if (this.socket !== before || message.k !== 'rooms' || message.server !== this.server) {
        next.close();
        return;
      }
      clearTimeout(this.renewing);
      this.renewing = window.setTimeout(() => this.renew(), RENEW_MS);
      this.socket = next;
      this.listen(next);
      this.on.link('open');
      before?.close();
    };
  }

  private listen(socket: WebSocket) {
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      let message: ToGame;
      try {
        message = JSON.parse(String(data)) as ToGame;
      } catch {
        return;
      }
      if (message.k === 'rooms') {
        this.server = message.server;
        this.tries = 0;
      }
      if (message.k === 'pong') this.measure(message.t, message.now);
      else this.on.message(message);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.drop();
      if (!this.wanted) return;
      this.retry = window.setTimeout(() => this.connect(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
    };
  }

  /** The quickest answers tell the clocks apart best. */
  private measure(sent: number, server: number) {
    const now = performance.now(), trip = now - sent;
    this.samples.push({ trip, offset: server + trip / 2 - now });
    if (this.samples.length > 8) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.trip < a.trip ? b : a));
    this.offset = best.offset;
    this.ping = Math.round(best.trip);
  }
}
