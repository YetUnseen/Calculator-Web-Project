import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECRET_TRUCK_ID } from '../../src/data/cars.js';
import { SaveFile } from '../../src/save/saveData.js';
import { HighwayEconomy } from '../../src/sim/economy.js';

const make = (bank = 0) => {
  const economy = new HighwayEconomy(new SaveFile(null));
  economy.state.bank = bank;
  return economy;
};

test('distance pays 120 a kilometre and builds the streak', () => {
  const economy = make();
  economy.awardDistance(400, 50, false, 1);
  assert.ok(Math.abs(economy.state.bank - 48) < 0.01);
  economy.awardDistance(100, 50, false, 1);
  assert.equal(economy.streakMult, 1.1);
});

test('the shoulder and crawling pay nothing', () => {
  const economy = make();
  economy.awardDistance(500, 100, true, 1);
  economy.awardDistance(500, 5, false, 1);
  assert.equal(economy.state.bank, 0);
});

test('passes pay more when close, and the streak stops at double', () => {
  const economy = make();
  assert.equal(economy.awardCleanPass(15, false, 1), 45);
  assert.equal(make().awardCleanPass(15, true, 1), 70);
  for (let i = 0; i < 40; i++) economy.awardCleanPass(60, true, 1);
  assert.equal(economy.streakMult, 2);
  economy.onCollision();
  assert.equal(economy.streakMult, 1);
});

test('fines never take the bank below zero', () => {
  const economy = make(30);
  assert.deepEqual(economy.applyFine(100), { ticket: 100, deducted: 30, bank: 0 });
});

test('cars and upgrades cost their price, once, and only if affordable', () => {
  const economy = make(3499);
  assert.equal(economy.buyCar('sport_sedan').ok, false);
  economy.state.bank = 4000;
  assert.equal(economy.buyCar('sport_sedan').purchased, true);
  assert.equal(economy.state.bank, 500);
  assert.equal(economy.state.activeCarId, 'sport_sedan');
  assert.equal(economy.buyCar('sport_sedan').owned, true);
  assert.equal(economy.state.bank, 500);
  assert.equal(economy.buyUpgrade('sport_sedan', 'brakes').ok, true);
  assert.equal(economy.state.bank, 0);
  assert.equal(economy.buyUpgrade('sport_sedan', 'brakes').reason, 'Insufficient funds');
  economy.state.bank = 1e6;
  for (let i = 0; i < 3; i++) economy.buyUpgrade('sport_sedan', 'brakes');
  assert.equal(economy.buyUpgrade('sport_sedan', 'brakes').reason, 'Already max level');
});

test('the secret truck is only won by crashing three times in a row', () => {
  const economy = make(1e6);
  assert.equal(economy.buyCar(SECRET_TRUCK_ID).ok, false);
  for (let i = 0; i < 2; i++) assert.equal(economy.recordCrash().unlockedCar, null);
  assert.equal(economy.recordCrash().unlockedCar.id, SECRET_TRUCK_ID);
  assert.equal(economy.recordCrash().unlockedCar, null);
});
