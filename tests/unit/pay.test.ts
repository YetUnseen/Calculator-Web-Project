import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HighwayEconomy } from '../../src/sim/economy';
import { TrafficPay, worthOf } from '../../src/sim/pay';
import { SaveFile } from '../../src/save/saveData';

const row = (perKm: number, count = 400) => Array.from({ length: count }, (_, i) => ({ s: (i - count / 2) * (1000 / perKm) }));

/** What an hour earns at a steady speed among so many cars, with some passes and a streak that has grown. */
function hour(perKm: number, kmh: number, passes: number, freeLane = -1) {
  const economy = new HighwayEconomy(new SaveFile(null)), pay = new TrafficPay();
  pay.step(1, 0, { vehicles: row(perKm), freeLane });
  economy.streakMult = 2;
  const meters = kmh / 3.6 / 60;
  for (let i = 0; i < 6000; i++) economy.awardDistance(meters, kmh, false, pay.share, pay.forTime(meters, kmh));
  const driven = (economy.sessionEarned / 100) * 3600;
  let passed = 0;
  for (let i = 0; i < passes; i++) {
    passed += economy.awardCleanPass(50, i % 3 === 0, pay.share * pay.takePass());
    for (let t = 0; t < 3600 / passes; t += 0.4) pay.step(0.4, 0, { vehicles: row(perKm), freeLane });
  }
  return driven + passed;
}

test('the busier the road, the more an hour on it earns, though one gets on more slowly', () => {
  // The speeds, cars and passes that a good driver really meets at each level, from empty to rush hour
  const hours = [[5, 147, 23], [18, 143, 80], [34, 136, 169], [100, 94, 148], [280, 26, 4]].map(([cars, kmh, passes]) => hour(cars, kmh, passes));
  for (let i = 1; i < hours.length; i++) assert.ok(hours[i] > hours[i - 1] * 1.02, hours.map(Math.round).join(' '));
  assert.ok(hours[4] < 200000 && hours[0] > 10000, hours.map(Math.round).join(' '));
  for (let cars = 0; cars < 500; cars++) assert.ok(worthOf(cars + 1).share >= worthOf(cars).share && worthOf(cars + 1).hourly >= worthOf(cars).hourly);
});

test('standing, racing past a queue in a free lane and a hundred passes at once are no way to get rich', () => {
  const pay = new TrafficPay();
  pay.step(1, 0, { vehicles: row(280), freeLane: -1 });
  assert.equal(pay.forTime(0, 0), 0);
  // Ten metres are never worth more than at a walking pace in a queue
  assert.ok(pay.forTime(10, 200) < pay.forTime(10, 15) && pay.forTime(10, 15) === pay.forTime(10, 5));
  assert.ok(hour(280, 165, 8000, 2) < hour(280, 26, 4) * 0.6);
  let sum = 0;
  for (let i = 0; i < 100; i++) sum += pay.takePass();
  assert.ok(sum <= 6.001, `${sum}`);
  for (let s = 0; s < 8; s++) pay.step(1, 0, { vehicles: [], freeLane: -1 });
  assert.ok(Math.abs(pay.takePass() - 1) < 1e-9);
});

test('the pay follows the traffic gradually, and starts anew with each drive', () => {
  const pay = new TrafficPay();
  pay.step(0.1, 0, { vehicles: row(280), freeLane: -1 });
  const busy = pay.share;
  pay.step(1, 0, { vehicles: [], freeLane: -1 });
  assert.ok(pay.share > busy * 0.9);
  for (let s = 0; s < 120; s++) pay.step(1, 0, { vehicles: [], freeLane: -1 });
  assert.ok(pay.share < 0.45 && pay.hourly < 200);
  pay.reset();
  pay.step(0.1, 0, { vehicles: row(280), freeLane: -1 });
  assert.equal(pay.share, busy);
});
