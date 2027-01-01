import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOf } from '../../src/data/daily';
import { HighwayEconomy } from '../../src/sim/economy';
import { migrateSave, SaveFile } from '../../src/save/saveData';

test('each day pays once, more for days in a row, and anew after a day off', () => {
  const economy = new HighwayEconomy(new SaveFile(null)), claim = (day: string) => economy.claimDay(day)?.reward ?? null;
  const before = economy.state.bank;
  assert.equal(claim('2027-02-27'), 500);
  assert.equal(claim('2027-02-27'), null);
  assert.equal(claim('2027-02-28'), 750);
  assert.equal(claim('2027-03-01'), 1000);
  // A clock that was put back pays nothing
  assert.equal(claim('2027-02-20'), null);
  assert.equal(claim('2027-03-03'), 500);
  assert.equal(economy.state.bank, before + 2750);
  for (let d = 4; d <= 12; d++) claim(dayOf(new Date(2027, 2, d)));
  assert.deepEqual(economy.state.daily, { day: '2027-03-12', row: 10 });
  assert.equal(claim('2027-03-13'), 3000);
});

test('saves without days, or with nonsense in their place, stay good', () => {
  assert.deepEqual(migrateSave({ bank: 70 }).daily, { day: '', row: 0 });
  for (const daily of [7, 'x', { day: '2027-99-99', row: 3 }, { day: 5, row: 2 }]) assert.deepEqual(migrateSave({ bank: 70, daily }).daily, { day: '', row: 0 });
  assert.deepEqual(migrateSave({ daily: { day: '2027-03-12', row: 'many' } }).daily, { day: '2027-03-12', row: 1 });
  assert.equal(migrateSave({ bank: 70 }).bank, 70);
});
