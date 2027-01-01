import { randomBytes, randomInt, timingSafeEqual, createHash } from 'node:crypto';
import {
  cleanDriver, cleanHit, cleanRoom, cleanState, cleanTraffic, FLAG, isNumber, roomCars,
  type CarState, type RoomConfig, type RoomDriver, type RoomInfo, type ToGame
} from '../src/online/protocol.ts';
import { WEATHER_PRESETS } from '../src/data/weather.ts';

const MAX_ROOMS = 60;
/** Within this many metres a driver starts to see the traffic of another, and beyond the second one stops. */
const SHARE_WITHIN = 450;
const SHARE_UNTIL = 700;
/** Drivers further away than this only need to be heard of now and then. */
const NEAR = 1500;
const FAR_EVERY = 10;
const LEAD_EVERY = 5;
/** How long a seat is kept for someone who lost the connection. */
const KEEP_MS = 12000;
const ROOM_ID = /^[0-9a-f]{12}$/;

/** Someone connected, and how to reach them. */
export interface Client {
  send(message: ToGame): void;
  room: Room | null;
  /** Within a room. */
  id: number;
  driver: RoomDriver | null;
  state: CarState | null;
  /** The state has not been passed on yet. */
  fresh: boolean;
  /** Whose traffic this driver sees, 0 for their own. */
  lead: number;
  /** How many see this driver's traffic. */
  followers: number;
  /** Something that stays the same when they come back, to keep out who was removed. */
  key: string;
  /** A secret of this driver's, which gets them back into their seat after the connection was lost. */
  token: string;
  /** When the connection was lost, or null. */
  lostAt: number | null;
}

export const newClient = (send: Client['send'], key = ''): Client => ({ send, room: null, id: 0, driver: null, state: null, fresh: false, lead: 0, followers: 0, key, token: '', lostAt: null });

const digest = (text: string) => createHash('sha256').update(text).digest();

export class Room {
  readonly id: string;
  readonly clients: Client[] = [];
  config: RoomConfig;
  /** Stays when everyone has left. */
  readonly lasting: boolean;
  /** 0 for the rooms that are always there. */
  host = 0;
  private nextId = 1;
  private ticks = 0;
  private weatherAt: number;
  private seed = randomInt(2 ** 31);
  private readonly removed = new Set<string>();

  constructor(config: RoomConfig, now: number, id = '', lasting = false) {
    this.config = config;
    this.id = id || randomBytes(6).toString('hex');
    this.lasting = lasting;
    this.weatherAt = now;
  }

  get info(): RoomInfo {
    const { password, ...open } = this.config;
    return { ...open, id: this.id, locked: password !== '', drivers: this.clients.length, host: this.host, seed: this.seed };
  }

  send(message: ToGame, except?: Client) {
    for (const client of this.clients) if (client !== except) client.send(message);
  }

  /** Why someone may not come in, or an empty string. */
  refusal(client: Client, password: unknown) {
    if (this.removed.has(client.key)) return 'The host removed you from this room.';
    if (this.clients.length >= this.config.slots) return 'This room is full.';
    if (this.config.password && !timingSafeEqual(digest(this.config.password), digest(String(password ?? '')))) return 'Wrong password.';
    return '';
  }

  add(client: Client, rawDriver: unknown) {
    client.room = this;
    client.id = this.nextId++;
    client.state = null;
    client.fresh = false;
    client.lead = client.followers = 0;
    client.driver = { ...this.driver(rawDriver), id: client.id };
    this.clients.push(client);
    if (!this.lasting && !this.host) this.host = client.id;
    this.greet(client, false);
    this.send({ k: 'in', driver: client.driver }, client);
    this.send({ k: 'room', room: this.info }, client);
  }

  private greet(client: Client, again: boolean) {
    const drivers = this.clients.filter((other) => other !== client).map(({ driver }) => driver as RoomDriver);
    client.send({ k: 'joined', you: client.id, room: this.info, drivers, again });
  }

  /** Gives a driver who comes over a new connection the seat they had. */
  resume(client: Client, rawDriver: unknown) {
    const at = this.clients.findIndex(({ token }) => token !== '' && token === client.token);
    if (at < 0) return false;
    const before = this.clients[at];
    const { id, driver, state, lead, followers } = before;
    Object.assign(client, { room: this, id, driver, state, lead, followers });
    this.clients[at] = client;
    before.room = null;
    this.greet(client, true);
    client.send({ k: 'lead', id: lead, count: followers });
    const news = JSON.stringify(driver);
    if (JSON.stringify({ ...this.driver(rawDriver, client), id }) !== news) this.redress(client, rawDriver);
    return true;
  }

  /** What a driver says about themselves, under a name nobody else here has. */
  private driver(raw: unknown, self?: Client) {
    const driver = cleanDriver(raw);
    const cars = roomCars(this.config);
    if (cars.length && !cars.includes(driver.car)) driver.car = cars[0];
    const taken = new Set(this.clients.filter((other) => other !== self).map((other) => other.driver?.name));
    const { name } = driver;
    for (let i = 2; taken.has(driver.name); i++) driver.name = `${name.slice(0, 15)} ${i}`;
    return driver;
  }

  drop(client: Client) {
    const at = this.clients.indexOf(client);
    if (at < 0) return;
    this.clients.splice(at, 1);
    // Whoever comes next finds other speed traps
    if (!this.clients.length) this.seed = randomInt(2 ** 31);
    client.room = null;
    client.driver = null;
    this.send({ k: 'out', id: client.id });
    if (this.host === client.id) this.host = this.clients[0]?.id ?? 0;
    this.send({ k: 'room', room: this.info });
    this.shareTraffic();
  }

  change(raw: unknown, now: number) {
    const next = cleanRoom(raw);
    // Nobody is sent away because the room became smaller
    next.slots = Math.max(next.slots, this.clients.length);
    this.config = next;
    this.weatherAt = now;
    this.send({ k: 'room', room: this.info });
  }

  remove(id: number) {
    const client = this.clients.find((other) => other.id === id);
    if (!client || id === this.host) return;
    if (client.key) this.removed.add(client.key);
    this.drop(client);
    client.send({ k: 'left', why: 'The host removed you from the room.' });
  }

  redress(client: Client, raw: unknown) {
    client.driver = { ...this.driver(raw, client), id: client.id };
    this.send({ k: 'driver', driver: client.driver }, client);
  }

  /** Passes on who is where. Call ten times a second. */
  tick(now: number) {
    this.ticks++;
    for (const client of [...this.clients]) if (client.lostAt !== null && now - client.lostAt > KEEP_MS) this.drop(client);
    const { change, weather } = this.config;
    if (change && now - this.weatherAt >= change * 60000) {
      this.weatherAt = now;
      this.config.weather = (weather + 1) % WEATHER_PRESETS.length;
      this.send({ k: 'room', room: this.info });
    }
    if (this.ticks % LEAD_EVERY === 0) this.shareTraffic();
    const round = this.ticks % FAR_EVERY === 0;
    for (const client of this.clients) {
      const seen: [number, ...CarState][] = [];
      for (const other of this.clients) {
        if (other === client || !other.state) continue;
        const near = client.state !== null && Math.abs(other.state[1] - client.state[1]) < NEAR;
        if (near ? other.fresh : round) seen.push([other.id, ...other.state]);
      }
      if (seen.length) client.send({ k: 's', s: seen });
    }
    for (const client of this.clients) client.fresh = false;
  }

  /** Drivers close together see the same traffic: that of whoever among them has been here longest. */
  private shareTraffic() {
    const leads = new Map<Client, number>();
    const placed = new Set<Client>();
    const drives = (client: Client) => client.state !== null && client.lostAt === null && !(client.state[7] & FLAG.away);
    for (const client of this.clients) {
      if (placed.has(client) || !drives(client)) continue;
      placed.add(client);
      for (const other of this.clients) {
        if (placed.has(other) || !drives(other)) continue;
        const [, s, , , , , , , visit] = other.state as CarState;
        const own = client.state as CarState;
        if (visit !== own[8] || Math.abs(s - own[1]) > (other.lead === client.id ? SHARE_UNTIL : SHARE_WITHIN)) continue;
        placed.add(other);
        leads.set(other, client.id);
      }
    }
    for (const client of this.clients) {
      const lead = leads.get(client) ?? 0;
      let followers = 0;
      for (const id of leads.values()) if (id === client.id) followers++;
      if (lead === client.lead && followers === client.followers) continue;
      client.lead = lead;
      client.followers = followers;
      client.send({ k: 'lead', id: lead, count: followers });
    }
  }
}

/** Rooms that are there even when nobody has opened one. */
const LASTING: Partial<RoomConfig>[] = [
  { name: 'D-100 open road', about: 'The whole way from Tuzla to Silivri, with ordinary traffic.', traffic: 1, change: 20 },
  { name: 'Istanbul by night', about: 'Lights on, a little more traffic, everyone welcome.', weather: 2, start: 4, traffic: 2 },
  { name: 'Empty road meet', about: 'No traffic and no damage, to drive together and show your cars.', traffic: -1, damage: 0, contact: false }
];

const cleanToken = (raw: unknown) => (typeof raw === 'string' && /^[\w-]{16,64}$/.test(raw) ? raw : '');

/** All rooms, and everyone connected. Knows nothing of sockets, so it can run in a test. */
export class Lobby {
  readonly rooms: Room[] = [];
  readonly clients = new Set<Client>();
  private changed = true;
  private readonly now: () => number;
  private readonly name = randomBytes(4).toString('hex');

  constructor(now: () => number) {
    this.now = now;
    LASTING.forEach((room, i) => this.rooms.push(new Room(cleanRoom(room), now(), `always-${i + 1}`, true)));
  }

  enter(client: Client) {
    this.clients.add(client);
    client.send(this.list());
  }

  /** The connection is gone. A driver in a room may come back over another one. */
  leave(client: Client) {
    if (client.room && client.token) {
      client.lostAt = this.now();
      client.send = () => {};
    } else {
      this.quit(client);
    }
    this.clients.delete(client);
    this.changed = true;
  }

  private list(): ToGame {
    return { k: 'rooms', rooms: this.rooms.map(({ info }) => info), online: this.clients.size, server: this.name };
  }

  private quit(client: Client) {
    const { room } = client;
    if (!room) return;
    room.drop(client);
    this.tidy();
  }

  private tidy() {
    for (let i = this.rooms.length - 1; i >= 0; i--) if (!this.rooms[i].lasting && !this.rooms[i].clients.length) this.rooms.splice(i, 1);
    this.changed = true;
  }

  /** Tells everyone who is choosing a room what changed. Call every second or so. */
  announce() {
    if (!this.changed) return;
    this.changed = false;
    const list = this.list();
    for (const client of this.clients) if (!client.room) client.send(list);
  }

  tick() {
    const now = this.now();
    let empty = false;
    for (const room of this.rooms) {
      const { length } = room.clients;
      if (!length) continue;
      room.tick(now);
      if (room.clients.length === length) continue;
      this.changed = true;
      if (!room.clients.length) empty = true;
    }
    if (empty) this.tidy();
  }

  handle(client: Client, message: Record<string, unknown>) {
    const { room } = client;
    const hosts = room !== null && room.host === client.id;
    switch (message.k) {
      case 'ping':
        if (isNumber(message.t)) client.send({ k: 'pong', t: message.t, now: this.now() });
        break;
      case 'list':
        client.send(this.list());
        break;
      case 'create': {
        if (this.rooms.length >= MAX_ROOMS) {
          client.send({ k: 'no', why: 'There are too many rooms already. Join one of them.' });
          break;
        }
        this.quit(client);
        client.token = cleanToken(message.token);
        const made = new Room(cleanRoom(message.room), this.now());
        this.rooms.unshift(made);
        made.add(client, message.driver);
        this.changed = true;
        break;
      }
      case 'join': {
        client.token = cleanToken(message.token);
        let wanted = this.rooms.find(({ id }) => id === message.id);
        // The room was on a server that is gone: whoever gets here first opens it again
        if (!wanted && message.room && typeof message.id === 'string' && ROOM_ID.test(message.id) && this.rooms.length < MAX_ROOMS) {
          wanted = new Room(cleanRoom(message.room), this.now(), message.id);
          this.rooms.unshift(wanted);
        }
        if (wanted && wanted !== room && wanted.resume(client, message.driver)) break;
        const why = !wanted ? 'This room has closed.' : wanted === room ? '' : wanted.refusal(client, message.password);
        if (!wanted || why) client.send({ k: 'no', why });
        else if (wanted !== room) {
          this.quit(client);
          wanted.add(client, message.driver);
          this.changed = true;
        }
        break;
      }
      case 'leave':
        this.quit(client);
        client.send(this.list());
        break;
      case 'room':
        if (hosts) room.change(message.room, this.now());
        this.changed = true;
        break;
      case 'remove':
        if (hosts && isNumber(message.id)) room.remove(message.id);
        this.changed = true;
        break;
      case 'driver':
        room?.redress(client, message.driver);
        break;
      case 's': {
        const state = room && cleanState(message.s);
        if (!state) break;
        client.state = state;
        client.fresh = true;
        break;
      }
      case 'n': {
        if (!room || !client.followers || !isNumber(message.t)) break;
        const cars = cleanTraffic(message.n);
        if (cars) for (const other of room.clients) if (other.lead === client.id) other.send({ k: 'n', id: client.id, t: message.t, n: cars });
        break;
      }
      case 'hit': {
        const hit = room && client.lead && cleanHit(message);
        if (hit) room.clients.find(({ id }) => id === client.lead)?.send({ k: 'hit', ...hit });
        break;
      }
      default:
    }
  }
}
