import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { SaveFile } from '../../src/save/saveData.ts';
import { Drive } from '../../src/sim/Drive.ts';
import { HighwayEconomy } from '../../src/sim/economy.ts';
import { RoadFeatures } from '../../src/sim/roadFeatures.ts';
import { CityRouteController } from '../../src/sim/route.ts';
import { Lobby, newClient, type Client } from '../../server/Lobby.ts';
import { cleanDriver, cleanRoom, cleanText, FLAG, MAX_DRIVERS, type ToGame } from '../../src/online/protocol.ts';
import { Session } from '../../src/online/Session.ts';
import { Track } from '../../src/online/Track.ts';

type Of<K extends ToGame['k']> = Extract<ToGame, { k: K }>;

function setUp() {
  let now = 0;
  const lobby = new Lobby(() => now);
  const enter = (name: string) => {
    const heard: ToGame[] = [];
    const client: Client = newClient((message) => heard.push(structuredClone(message)), name);
    lobby.enter(client);
    const last = <K extends ToGame['k']>(k: K) => heard.filter((message): message is Of<K> => message.k === k).at(-1);
    const say = (message: Record<string, unknown>) => lobby.handle(client, message);
    const stand = (s: number, flags = 0) => say({ k: 's', s: [now / 1000, s, 0, 20, 0, 0, 0, flags, -1] });
    return { client, heard, last, say, stand, driver: { name, car: 'sport_sedan', color: 0xff0000 } };
  };
  return { lobby, enter, pass: (ms: number) => { now += ms; } };
}

test('a room that somebody opens is seen by everybody, and gone once it is empty', () => {
  const { lobby, enter } = setUp();
  const host = enter('Ada'), guest = enter('Ben');
  const always = lobby.rooms.length;
  assert.ok(always > 0);
  host.say({ k: 'create', room: { name: 'Night run', weather: 2, password: 'secret' }, driver: host.driver });
  lobby.announce();
  const room = guest.last('rooms')!.rooms.find(({ name }) => name === 'Night run')!;
  assert.equal(room.drivers, 1);
  assert.equal(room.locked, true);
  assert.ok(!JSON.stringify(guest.heard).includes('secret'));

  guest.say({ k: 'join', id: room.id, password: 'wrong', driver: guest.driver });
  assert.match(guest.last('no')!.why, /password/i);
  guest.say({ k: 'join', id: room.id, password: 'secret', driver: guest.driver });
  assert.equal(guest.last('joined')!.drivers[0].name, 'Ada');
  assert.equal(host.last('in')!.driver.name, 'Ben');

  host.say({ k: 'leave' });
  assert.equal(guest.last('room')!.room.host, guest.client.id, 'the next driver becomes the host');
  lobby.leave(guest.client);
  assert.equal(lobby.rooms.length, always);
});

test('no more than fifteen drivers fit into a room', () => {
  const { lobby, enter } = setUp();
  const { id } = lobby.rooms[0];
  for (let i = 0; i < MAX_DRIVERS; i++) {
    const { say, driver, client } = enter(`Driver ${i}`);
    say({ k: 'join', id, driver });
    assert.ok(client.room);
  }
  const late = enter('Late');
  late.say({ k: 'join', id, driver: late.driver });
  assert.equal(late.client.room, null);
  assert.match(late.last('no')!.why, /full/i);
  assert.equal(MAX_DRIVERS, 15);
  assert.equal(cleanRoom({ slots: 90 }).slots, 15);
});

test('only the host changes a room or removes somebody, who stays out', () => {
  const { enter } = setUp();
  const host = enter('Ada'), guest = enter('Ben');
  host.say({ k: 'create', room: { name: 'Mine' }, driver: host.driver });
  const { id } = host.last('joined')!.room;
  guest.say({ k: 'join', id, driver: guest.driver });
  guest.say({ k: 'room', room: { name: 'Taken over' } });
  guest.say({ k: 'remove', id: host.client.id });
  assert.equal(host.client.room!.config.name, 'Mine');
  assert.equal(host.client.room!.clients.length, 2);
  host.say({ k: 'room', room: { name: 'Mine', weather: 5, slots: 2 } });
  assert.equal(guest.last('room')!.room.weather, 5);
  host.say({ k: 'remove', id: guest.client.id });
  assert.ok(guest.last('left'));
  guest.say({ k: 'join', id, driver: guest.driver });
  assert.equal(guest.client.room, null);
});

test('drivers hear where the others are, and share the traffic of whoever was there first', () => {
  const { lobby, enter } = setUp();
  const { id } = lobby.rooms[0];
  const [ada, ben, eve] = ['Ada', 'Ben', 'Eve'].map(enter);
  for (const one of [ada, ben, eve]) one.say({ k: 'join', id, driver: one.driver });
  const move = (...at: number[]) => {
    [ada, ben, eve].forEach((one, i) => one.stand(at[i]));
    for (let i = 0; i < 10; i++) lobby.tick();
  };
  move(1000, 1200, 9000);
  const heardOf = new Set(ben.heard.flatMap((message) => (message.k === 's' ? message.s.map(([from]) => from) : [])));
  assert.deepEqual([...heardOf].sort(), [ada.client.id, eve.client.id]);
  assert.deepEqual([ada, ben, eve].map(({ client }) => client.lead), [0, ada.client.id, 0]);
  assert.equal(ada.last('lead')!.count, 1);
  ada.say({ k: 'n', t: 1, n: [[7, 0, 0xffffff, 1100, 2, 25, 0, 0]] });
  assert.equal(ben.last('n')!.n[0][0], 7);
  assert.equal(eve.last('n'), undefined);
  ben.say({ k: 'hit', id: 7, along: 1, across: 0, turn: 0 });
  assert.equal(ada.last('hit')!.id, 7);
  // Shared for a little longer than it takes to start, so it does not flicker
  move(1000, 1600, 9000);
  assert.equal(ben.client.lead, ada.client.id);
  move(1000, 1800, 9000);
  assert.equal(ben.client.lead, 0);
  // Nobody follows a driver who is in a menu
  move(1000, 1100, 9000);
  ada.stand(1000, FLAG.away);
  for (let i = 0; i < 10; i++) lobby.tick();
  assert.equal(ben.client.lead, 0);
});

test('the weather of a room moves on by itself', () => {
  const { lobby, enter, pass } = setUp();
  const { say, driver, last } = enter('Ada');
  say({ k: 'create', room: { weather: 5, change: 5 }, driver });
  pass(4 * 60000);
  lobby.tick();
  assert.equal(last('joined')!.room.weather, 5);
  pass(60000);
  lobby.tick();
  assert.equal(last('room')!.room.weather, 0);
});

test('a driver whose connection breaks keeps their seat for a moment', () => {
  const { lobby, enter, pass } = setUp();
  const token = 'a-secret-of-adas-own';
  const ada = enter('Ada'), ben = enter('Ben');
  ada.say({ k: 'create', room: { name: 'Mine', password: 'pw' }, driver: ada.driver, token });
  const { id } = ada.last('joined')!.room;
  ben.say({ k: 'join', id, password: 'pw', driver: ben.driver });
  const seat = ada.client.id;
  lobby.leave(ada.client);
  pass(3000);
  lobby.tick();
  const again = enter('Ada');
  again.say({ k: 'join', id, driver: again.driver, token });
  assert.deepEqual([again.last('joined')!.you, again.last('joined')!.again, again.last('joined')!.room.host], [seat, true, seat]);
  assert.equal(ben.last('out'), undefined, 'nobody else noticed');
  // The next connection may also be there before the old one is gone
  const third = enter('Ada');
  third.say({ k: 'join', id, driver: third.driver, token });
  lobby.leave(again.client);
  assert.equal(third.client.id, seat);
  assert.equal(lobby.rooms[0].clients.length, 2);

  lobby.leave(third.client);
  lobby.leave(ben.client);
  assert.equal(lobby.rooms[0].clients.length, 1, 'Ben has no token, so his seat is not kept');
  pass(13000);
  lobby.tick();
  assert.ok(!lobby.rooms.some((room) => room.id === id));
  // On a server that has never heard of the room it is opened again
  const back = enter('Ada');
  back.say({ k: 'join', id, password: 'pw', driver: back.driver, token, room: { name: 'Mine', password: 'pw' } });
  assert.equal(back.last('joined')!.room.id, id);
  const stranger = enter('Eve');
  stranger.say({ k: 'join', id, password: '', driver: stranger.driver });
  assert.match(stranger.last('no')!.why, /password/i);
});

test('nonsense from outside does no harm', () => {
  const { lobby, enter } = setUp();
  const { say, client, driver } = enter('Mallory');
  for (const message of [
    {}, { k: 'join' }, { k: 'join', id: {} }, { k: 'create' }, { k: 'room', room: [] }, { k: 's', s: ['a'] }, { k: 's', s: [0, 1e99, 0, 0, 0, 0, 0, 0, 0] },
    { k: 'n', t: 0, n: [[1]] }, { k: 'remove', id: 'x' }, { k: 'driver', driver: { name: 5, car: '__proto__', custom: { plate: 9 } } }, { k: 'hit' }, { k: 'toString' }
  ]) say(message);
  lobby.tick();
  assert.equal(client.driver!.car, cleanDriver({}).car);
  assert.equal(client.state, null);
  say({ k: 'driver', driver: { ...driver, name: 'a\u202Eb\u0000\n<b>\u0301' } });
  assert.equal(client.driver!.name, 'ab <b>');
  assert.equal(cleanText('  too   long for this  ', 8), 'too long');
  assert.deepEqual(cleanRoom({ cars: ['nothing', 'sport_sedan'] }).cars, ['sport_sedan']);
});

test('two drivers of the same name can be told apart', () => {
  const { lobby, enter } = setUp();
  const [a, b] = [enter('Ada'), enter('Ada')];
  for (const { say, driver } of [a, b]) say({ k: 'join', id: lobby.rooms[0].id, driver });
  assert.equal(b.client.driver!.name, 'Ada 2');
});

test('a car heard of ten times a second is shown close to where it really is', () => {
  const track = new Track();
  let worst = 0, step = 0, before = 0;
  const at = (t: number) => 30 * t + 40 * Math.sin(t / 2);
  const queue: [arrives: number, t: number][] = [];
  for (let i = 0; i < 60 * 20; i++) {
    const t = i / 60;
    // News takes between 40 and 110 ms
    if (i % 6 === 0) queue.push([t + 0.04 + 0.07 * Math.abs(Math.sin(i)), t]);
    while (queue.length && queue[0][0] <= t) {
      const [, sent] = queue.shift()!;
      track.tell(sent, at(sent), 0, 30 + 20 * Math.cos(sent / 2), 0, 0);
    }
    track.advance(1 / 60, t);
    if (t > 1) {
      worst = Math.max(worst, Math.abs(track.s - at(t)));
      step = Math.max(step, Math.abs((track.s - before) * 60 - (30 + 20 * Math.cos(t / 2))));
    }
    before = track.s;
  }
  assert.ok(worst < 0.7, `off by ${worst}`);
  assert.ok(step < 3, `jerks of ${step} m/s`);
});

/** Two games in one room, with news that takes 60 ms each way. Every run of the test is the same. */
function twoGames(t: TestContext, room: Record<string, unknown>) {
  let now = 0, state = 20270101;
  t.mock.method(Math, 'random', () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  });
  const lobby = new Lobby(() => now * 1000);
  const mail: [at: number, deliver: () => void][] = [];
  const later = (deliver: () => void) => mail.push([now + 0.06, deliver]);
  const crashes: string[] = [];
  const games = ['Ada', 'Ben'].map((name) => {
    const route = new CityRouteController();
    const game = { name, session: null as Session | null, drive: null as unknown as Drive, client: null as unknown as Client };
    game.drive = new Drive(route, new RoadFeatures(route), new HighwayEconomy(new SaveFile(null)), { crash: () => crashes.push(name) });
    game.drive.trafficLevel = room.traffic as number;
    game.drive.restart();
    game.client = newClient((message) => later(() => {
      if (message.k === 'joined') game.session = new Session({ get now() { return now; }, send: (out) => later(() => lobby.handle(game.client, structuredClone(out))) }, game.drive, message.you, message.room, message.drivers, () => false);
      else game.session?.hear(message);
    }));
    lobby.enter(game.client);
    return game;
  });
  const [ada, ben] = games;
  lobby.handle(ada.client, { k: 'create', room, driver: { name: 'Ada' } });
  lobby.handle(ben.client, { k: 'join', id: ada.client.room!.id, driver: { name: 'Ben' } });
  const run = (seconds: number, each: () => void = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      now += 1 / 60;
      while (mail.length && mail[0][0] <= now) mail.shift()![1]();
      each();
      for (const { session, drive } of games) {
        session?.before(1 / 60);
        drive.step(1 / 60);
        session?.after(1 / 60);
      }
      if (i % 6 === 0) lobby.tick();
    }
  };
  // The sessions' timers would keep a test that failed from ending
  t.after(() => games.forEach(({ session }) => session?.close()));
  return { ada, ben, run, crashes };
}

/** Holds a car in the middle of a lane. */
function steer({ player, input }: Drive, d: number) {
  input.steer = Math.max(-1, Math.min(1, (d - player.d) * 0.25 - player.yawRel * 3));
}

test('running into someone else in the room pushes both cars, unless the room says no', (t) => {
  for (const contact of [true, false]) {
    const { ada, ben, run } = twoGames(t, { traffic: -1, contact });
    run(1);
    ben.drive.player.s = ada.drive.player.s - 60;
    ben.drive.player.speed = 9;
    run(14, () => {
      ben.drive.input.throttle = 0.4;
      for (const { drive } of [ada, ben]) steer(drive, ada.drive.player.d);
    });
    const bumps = [ada, ben].map(({ drive }) => drive.player.collisionCount);
    if (contact) {
      assert.ok(bumps[0] > 0 && bumps[1] > 0, `felt by both, not ${bumps}`);
      assert.ok(ben.drive.player.damage > 0 || ben.drive.player.crashed);
    } else {
      assert.deepEqual(bumps, [0, 0]);
      assert.ok(ben.drive.player.s > ada.drive.player.s + 20, 'drives through');
    }
    t.mock.restoreAll();
  }
});

test('people who drive together see the same traffic', (t) => {
  const { ada, ben, run } = twoGames(t, { traffic: 1, damage: 0 });
  ben.drive.player.s = ada.drive.player.s + 40;
  run(25, () => {
    for (const { drive } of [ada, ben]) {
      drive.player.damage = 0;
      drive.input.throttle = drive.player.speed < 24 ? 1 : 0.1;
      steer(drive, ada.drive === drive ? -2 : 2);
    }
  });
  assert.equal(ben.drive.traffic.led, true);
  const own = ada.drive.traffic.vehicles, seen = ben.drive.traffic.vehicles;
  assert.ok(own.length > 8 && Math.abs(own.length - seen.length) <= 2, `${own.length} and ${seen.length}`);
  for (const car of seen) {
    const twin = own.find((other) => Math.abs(other.s - car.s) < 3 && Math.abs(other.d - car.d) < 1);
    assert.ok(twin || car.s > ada.drive.player.s + 560 || car.s < ada.drive.player.s - 100, `a ${car.typeKey} at ${car.s} that only one of them sees`);
  }
  // Whoever stays alone keeps the cars that are there, and they drive on by themselves
  const near = seen.filter(({ s }) => s > ben.drive.player.s - 60 && s < ben.drive.player.s + 250);
  ada.session!.stepAway();
  ada.drive.player.s += 5000;
  run(3);
  assert.equal(ben.drive.traffic.led, false);
  const left = near.filter((car) => ben.drive.traffic.vehicles.includes(car));
  assert.ok(near.length > 2 && left.length === near.length, `${left.length} of ${near.length} are left`);
});
