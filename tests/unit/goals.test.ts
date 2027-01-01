import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOAL_IDS, GOALS } from '../../src/data/goals';
import { WEATHER_PRESETS } from '../../src/data/weather';
import { migrateSave, SaveFile } from '../../src/save/saveData';
import { Drive, type DriveEvents } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import { STEP } from './helpers';

test('every goal has steps that grow, and pay more', () => {
  assert.deepEqual(GOALS.map(({ id }) => id), [...GOAL_IDS]);
  for (const { steps } of GOALS) for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i][0] > steps[i - 1][0] && steps[i][1] > steps[i - 1][1]);
  }
});

test('an old save keeps everything, and what was driven before counts', () => {
  const old = { bank: 1234, totalDistanceKm: 62.5, ownedCars: ['x'], stats: { citiesVisited: 3 }, later: 'kept' };
  const state = migrateSave(old) as ReturnType<typeof migrateSave> & { later: string };
  assert.equal(state.bank, 1234);
  assert.equal(state.totalDistanceKm, 62.5);
  assert.equal(state.stats.citiesVisited, 3);
  assert.equal(state.later, 'kept');
  assert.deepEqual(state.goals.distance, { have: 62.5, paid: 0 });
  assert.deepEqual(state.goals.passes, { have: 0, paid: 0 });
  const again = migrateSave(JSON.parse(JSON.stringify({ ...state, goals: { ...state.goals, distance: { have: 70, paid: 2 }, tolls: { have: -4, paid: 99 }, clean: 'broken' } })));
  assert.deepEqual(again.goals.distance, { have: 70, paid: 2 });
  assert.deepEqual(again.goals.tolls, { have: 0, paid: 3 });
  assert.deepEqual(again.goals.clean, { have: 0, paid: 0 });
});

test('a step pays once', () => {
  const economy = new HighwayEconomy(new SaveFile(null)), bank = economy.getBank();
  for (let i = 0; i < 24; i++) assert.equal(economy.countGoal('passes'), null);
  assert.deepEqual([economy.countGoal('passes')].map((done) => [done!.goal.id, done!.target, done!.reward]), [['passes', 25, 500]]);
  assert.equal(economy.countGoal('passes'), null);
  assert.equal(economy.getBank(), bank + 500);
  // A speed is the highest one, not the sum
  economy.countGoal('speed', 150);
  economy.countGoal('speed', 120);
  assert.equal(economy.state.goals.speed.have, 150);
});

test('driving counts: how far, at night, in the rain, by hand and without a scratch', () => {
  const route = new CityRouteController(), economy = new HighwayEconomy(new SaveFile(null)), done: DriveEvents['goal'][] = [], touches: number[] = [0];
  const touch = () => touches.push(drive.player.distanceMeters / 1000);
  const drive: Drive = new Drive(route, new RoadFeatures(route), economy, { goal: (event) => done.push(event), barrier: touch, contact: touch, crash: touch }, 3);
  drive.setWeather(WEATHER_PRESETS[4]);
  drive.trafficLevel = 4;
  drive.restart();
  drive.player.transmissionMode = 'MANUAL';
  const { goals } = economy.state;
  let before = 0;
  for (let i = 0; i < 60 * 400 && goals.distance.have < 6; i++) {
    const { player, input } = drive;
    player.speed = 40;
    input.steer = Math.max(-1, Math.min(1, (2 - player.d) * 0.16 - player.yawRel * 2.4 + route.getCurvature(player.s + 12) * 30));
    drive.step(STEP);
    before = player.distanceMeters / 1000;
  }
  assert.ok(Math.abs(goals.distance.have - before) < 0.1, `${goals.distance.have} km counted of ${before}`);
  for (const id of ['night', 'weather', 'manual'] as const) assert.ok(Math.abs(goals[id].have - goals.distance.have) < 0.001, id);
  // The longest way between two touches
  const longest = Math.max(...[...touches, before].map((km, i, all) => km - (all[i - 1] ?? 0)));
  assert.ok(Math.abs(goals.clean.have - longest) < 0.11, `${goals.clean.have} km clean, really ${longest}`);
  assert.ok(goals.speed.have > 138 && goals.speed.have <= 146, `${goals.speed.have} km/h`);
  assert.deepEqual(done.map(({ goal }) => goal.id).sort(), goals.clean.have >= 5 ? ['clean', 'manual'] : ['manual']);
});
