import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import traffic, { forget } from '../../server/traffic.ts';
import { liveNote, readCityIndex, readLiveAnswer, typicalIndex } from '../../src/sim/live.ts';
import { flowAt, LEVELS_IN_ORDER, LIVE, newFlow, TRAFFIC_LEVELS } from '../../src/sim/flow.ts';
import { cleanRoom, DEFAULT_ROOM } from '../../src/online/protocol.ts';
import { createDefaultState, migrateSave } from '../../src/save/saveData.ts';
import { crowd } from './crowd.ts';

const MINUTE = 60000;
/** A Friday, 18:00 in Istanbul. */
const FRIDAY = Date.UTC(2026, 9, 9, 15, 0);

test('the index of the city is read, and anything that is not one is refused', () => {
  assert.equal(readCityIndex({ TI: 45, TI_Av: 32 }, FRIDAY), 45);
  assert.equal(readCityIndex([{ TI: 12 }, { TI: '61' }], FRIDAY), 61);
  assert.equal(readCityIndex({ TrafficIndex: 7.6 }, FRIDAY), 8);
  assert.equal(readCityIndex({ TI: 45, TrafficIndexDate: '2026-10-09T17:50:00' }, FRIDAY), 45);
  assert.equal(readCityIndex({ TI: 45, TrafficIndexDate: '2026-10-09T12:00:00' }, FRIDAY), null, 'measured hours ago');
  for (const bad of [null, undefined, 45, 'TI', [], {}, { TI: null }, { TI: 0 }, { TI: 140 }, { TI: -3 }, { TI: NaN }, { TI: 'x' }, { TI: {} }, { error: 'x' }]) {
    assert.equal(readCityIndex(bad, FRIDAY), null, JSON.stringify(bad));
  }
});

test('the answer of our own server has to be fresh and make sense', () => {
  assert.deepEqual(readLiveAnswer({ index: 63, at: FRIDAY - 3 * MINUTE }, FRIDAY), { index: 63, at: FRIDAY - 3 * MINUTE });
  for (const bad of [null, '<html>', { index: null, at: FRIDAY }, { index: 63 }, { index: 300, at: FRIDAY }, { index: 63, at: FRIDAY - 30 * MINUTE }, { index: 63, at: FRIDAY + 60 * MINUTE }]) {
    assert.equal(readLiveAnswer(bad, FRIDAY), null, JSON.stringify(bad));
  }
});

test('the player is told truthfully whether it is live', () => {
  assert.deepEqual(liveNote({ index: 63, at: FRIDAY - MINUTE }, FRIDAY), { index: 63, isLive: true, text: 'Live now: 63 % busy' });
  const typical = liveNote(null, FRIDAY);
  assert.equal(typical.isLive, false);
  assert.equal(typical.text, `Typical for Friday 18:00: ${typical.index} % busy`);
  assert.deepEqual(liveNote({ index: 63, at: FRIDAY - 40 * MINUTE }, FRIDAY), typical, 'too old');
});

test('what is usual follows the clock in Istanbul', () => {
  const night = typicalIndex(FRIDAY + 10 * 60 * MINUTE), sunday = typicalIndex(FRIDAY + 38 * 60 * MINUTE);
  assert.ok(typicalIndex(FRIDAY) >= 75 && night < 12 && sunday < 20, `${typicalIndex(FRIDAY)} ${night} ${sunday}`);
  for (let t = 0; t < 7 * 24 * 4; t++) {
    const now = typicalIndex(FRIDAY + t * 15 * MINUTE), next = typicalIndex(FRIDAY + (t + 1) * 15 * MINUTE);
    assert.ok(now >= 1 && now <= 99 && Math.abs(next - now) <= 9, `${t}: ${now} ${next}`);
  }
});

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

async function ask() {
  const headers: Record<string, string> = {};
  let body = '';
  const response = { statusCode: 0, setHeader: (name: string, value: string) => { headers[name] = value; }, end: (text: string) => { body = text; } };
  await traffic({} as IncomingMessage, response as unknown as ServerResponse);
  assert.equal(response.statusCode, 200);
  return { answer: JSON.parse(body), headers };
}

test('the server asks the city once for everybody, and never fails', async () => {
  let asked = 0;
  const say = (body: string, ok = true) => {
    forget();
    asked = 0;
    globalThis.fetch = (async () => { asked++; return new Response(body, { status: ok ? 200 : 503 }); }) as typeof fetch;
  };
  say('{"TI":58,"TI_Av":41}');
  const [{ answer }, other] = await Promise.all([ask(), ask()]);
  assert.equal(answer.index, 58);
  assert.ok(Math.abs(Date.now() - answer.at) < 5000);
  assert.deepEqual(other.answer, answer);
  await ask();
  assert.equal(asked, 1);
  for (const [body, ok] of [['<html>closed</html>', true], ['', true], ['{"TI":58}', false], [`{"TI":58,"x":"${'y'.repeat(30000)}"}`, true]] as const) {
    say(body, ok);
    assert.equal((await ask()).answer.index, null, body.slice(0, 20));
  }
  forget();
  globalThis.fetch = (async () => { throw new TypeError('no network'); }) as typeof fetch;
  assert.equal((await ask()).answer.index, null);
});

test('the busier the city, the busier the road', () => {
  const cars = [5, 25, 45, 62, 85].map((index) => {
    const drive = crowd({ level: LIVE, seed: 8 });
    drive.liveIndex = index;
    drive.restart();
    return drive.traffic.vehicles.length;
  });
  for (let i = 1; i < cars.length; i++) assert.ok(cars[i] > cars[i - 1], `${cars}`);
  const out = newFlow();
  let last = 0;
  for (let index = 1; index <= 99; index++) {
    const { busy, density } = flowAt(5000, LIVE, 0.2, null, out, index);
    assert.ok(busy >= last && density > 0);
    last = busy;
  }
});

test('old saves and rooms keep their traffic, and nonsense becomes ordinary', () => {
  const settings = (raw: object) => migrateSave({ ...createDefaultState(), settings: raw }).settings;
  for (let level = 0; level < 4; level++) {
    const { traffic: kept, freeLane } = settings({ traffic: level });
    assert.deepEqual([kept, freeLane], [level, -1]);
    const room = cleanRoom({ traffic: level });
    assert.deepEqual([room.traffic, room.freeLane], [level, -1]);
  }
  assert.deepEqual(TRAFFIC_LEVELS.slice(0, 4), ['Light', 'Normal', 'Heavy', 'Rush hour']);
  assert.deepEqual([...LEVELS_IN_ORDER].sort(), [0, 1, 2, 3, 4, 5]);
  assert.equal(settings({ traffic: 5, freeLane: 2 }).freeLane, 2);
  assert.equal(settings({ traffic: 99 }).traffic, 5);
  assert.equal(settings({ traffic: 'x', freeLane: 'x' }).traffic, 1);
  assert.equal(settings({ freeLane: 9 }).freeLane, 3);
  const odd = cleanRoom({ traffic: 77, freeLane: 'left' });
  assert.ok(odd.traffic <= 5);
  assert.equal(odd.freeLane, DEFAULT_ROOM.freeLane);
});
