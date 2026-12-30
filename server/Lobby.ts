import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import {
  cleanDriver, cleanHit, cleanRoom, cleanState, cleanTraffic, FLAG, isNumber,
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
}

export const newClient = (send: Client['send'], key = ''): Client => ({ send, room: null, id: 0, driver: null, state: null, fresh: false, lead: 0, followers: 0, key });

const digest = (text: string) => createHash('sha256').update(text).digest();

export class Room {
  readonly id = randomBytes(6).toString('hex');
  readonly clients: Client[] = [];
  config: RoomConfig;
  /** Stays when everyone has left. */
  readonly lasting: boolean;
  /** 0 for the rooms that are always there. */
  host = 0;
  private nextId = 1;
  private ticks = 0;
  private weatherAt: number;
  private readonly removed = new Set<string>();

  constructor(config: RoomConfig, lasting: boolean, now: number) {
    this.config = config;
    this.lasting = lasting;
    this.weatherAt = now;
  }

  get info(): RoomInfo {
    const { password, ...open } = this.config;
    return { ...open, id: this.id, locked: password !== '', drivers: this.clients.length, host: this.host };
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
    client.send({ k: 'joined', you: client.id, room: this.info, drivers: this.clients.filter((other) => other !== client).map(({ driver }) => driver as RoomDriver) });
    this.send({ k: 'in', driver: client.driver }, client);
    this.send({ k: 'room', room: this.info }, client);
  }

  /** What a driver says about themselves, under a name nobody else here has. */
  private driver(raw: unknown, self?: Client) {
    const driver = cleanDriver(raw);
    const { cars } = this.config;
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
    const drives = (client: Client) => client.state !== null && !(client.state[7] & FLAG.away);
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

/** All rooms, and everyone connected. Knows nothing of sockets, so it can run in a test. */
export class Lobby {
  readonly rooms: Room[] = [];
  readonly clients = new Set<Client>();
  private changed = true;
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
    for (const room of LASTING) this.rooms.push(new Room(cleanRoom(room), true, now()));
  }

  enter(client: Client) {
    this.clients.add(client);
    client.send(this.list());
  }

  leave(client: Client) {
    this.quit(client);
    this.clients.delete(client);
    this.changed = true;
  }

  private list(): ToGame {
    return { k: 'rooms', rooms: this.rooms.map(({ info }) => info), online: this.clients.size };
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
    for (const room of this.rooms) if (room.clients.length) room.tick(now);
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
        const made = new Room(cleanRoom(message.room), false, this.now());
        this.rooms.unshift(made);
        made.add(client, message.driver);
        this.changed = true;
        break;
      }
      case 'join': {
        const wanted = this.rooms.find(({ id }) => id === message.id);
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
