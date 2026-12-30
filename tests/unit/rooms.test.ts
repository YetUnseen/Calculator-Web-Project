import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Lobby, newClient, type Client } from '../../server/Lobby.ts';
import { cleanDriver, cleanRoom, cleanText, FLAG, MAX_DRIVERS, type ToGame } from '../../src/online/protocol.ts';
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
  assert.deepEqual(ben.last('s')!.s.map(([from]) => from).sort(), [ada.client.id, eve.client.id]);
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
