import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYER_CARS } from '../../src/data/cars';
import { SaveFile } from '../../src/save/saveData';
import { Drive, type DriveListener } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import { WEATHER_PRESETS } from '../../src/data/weather';
import type { PlayerEvent } from '../../src/sim/types';
import { STEP } from './helpers';

function makeDrive(listener?: DriveListener, carId?: string) {
  const economy = new HighwayEconomy(new SaveFile(null));
  if (carId) {
    economy.state.ownedCars.push(carId);
    economy.state.activeCarId = carId;
  }
  const route = new CityRouteController();
  const drive = new Drive(route, new RoadFeatures(route), economy, listener, 5);
  drive.setWeather(WEATHER_PRESETS[0]);
  drive.restart();
  return drive;
}

function randomSource(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('random driving in full traffic stays sound, and every crash can be restarted', () => {
  const random = randomSource(11);
  let crashes = 0;
  for (const { id } of PLAYER_CARS) {
    const drive = makeDrive({ crash: () => crashes++ }, id);
    const { player, input } = drive;
    drive.trafficLevel = 2;
    drive.restart();
    // Cars that break more easily than usual, for enough crashes
    player.damageScale = 2;
    player.applyCarSpecs(drive.economy.getActiveCarSpecs());
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 20 === 0) {
        input.throttle = random() < 0.8 ? 1 : 0;
        input.brake = random() < 0.15 ? 1 : 0;
        input.steer = random() < 0.3 ? (random() < 0.5 ? -1 : 1) : 0;
      }
      if (i % 900 === 0) drive.setWeather(WEATHER_PRESETS[Math.floor(random() * WEATHER_PRESETS.length)]);
      drive.step(STEP);
      for (const field of ['s', 'd', 'speed', 'yawRel', 'yawRate', 'pitch', 'roll', 'heaveY', 'rpm', 'damage'] as const) {
        assert.ok(Number.isFinite(player[field]), `${id} ${field} at step ${i}`);
      }
      assert.ok(player.d > -14 && player.d < 25, `${id} left the road at ${player.d}`);
      if (player.crashed && i % 300 === 0) {
        drive.restart();
        assert.equal(player.crashed, false);
        assert.equal(player.damage, 0);
        assert.equal(player.speed, 0);
      }
    }
  }
  assert.ok(crashes > 5, `${crashes} crashes`);
});

test('driving earns money, and a stop or the shoulder does not', () => {
  const drive = makeDrive();
  drive.traffic.vehicles.length = 0;
  drive.trafficLevel = -1;
  const { state } = drive.economy;
  for (let i = 0; i < 60 * 5; i++) drive.step(STEP);
  assert.equal(state.bank, 0);
  drive.input.throttle = 1;
  for (let i = 0; i < 60 * 8; i++) drive.step(STEP);
  const earned = state.bank;
  assert.ok(earned > 0);
  drive.player.d = 9.2;
  drive.player.yawRel = 0;
  drive.step(STEP);
  const before = state.bank;
  for (let i = 0; i < 30; i++) {
    drive.player.d = 9.2;
    drive.step(STEP);
  }
  assert.equal(state.bank, before);
});

test('nothing pays with a wheel on the shoulder, on either side, and no pass does just after', () => {
  const passes = (place: (t: number) => number, seconds: number) => {
    const drive = makeDrive(), { economy, player } = drive;
    drive.traffic.vehicles.length = 0;
    drive.trafficLevel = -1;
    for (let i = 0; i < seconds * 60; i++) {
      // The line as it is where the car will be by the end of the step
      const b = player._resolveBounds(player.s + 30 * STEP), at = place(i / 60), half = player.width / 2;
      // From -1 to 1 across the lanes, and as many metres over the line as it is more than that
      player.d = at < -1 ? b.shoulderLeftD + half + at + 1 : at > 1 ? b.shoulderRightD - half + at - 1 : at * 5;
      player.speed = 30;
      player.yawRel = 0;
      drive.step(STEP);
      if (i % 60 === 30) drive._handlePlayerEvent({ type: 'clean_pass', relSpeedKmh: 50, isClose: true, slipstream: true, npc: { driver: 'somebody' } } as unknown as PlayerEvent, 1);
      if (i % 60 === 45) drive._handlePlayerEvent({ type: 'thread_needle' }, 1);
    }
    return { earned: economy.sessionEarned, passes: economy.cleanPasses, km: economy.state.totalDistanceKm };
  };
  for (const over of [-3, -2, -1.5, 1.5, 2, 3]) assert.deepEqual(passes(() => over, 60), { earned: 0, passes: 0, km: passes(() => over, 60).km }, `${over}`);
  // Two seconds in a lane, two on the shoulder: the lane pays for its metres, but no pass does
  const dipping = passes((t) => (Math.floor(t / 2) % 2 ? -3 : -0.9), 60), lane = passes(() => -0.9, 60);
  assert.equal(dipping.passes, 0);
  assert.ok(lane.passes > 90 && dipping.earned < lane.earned / 3, `${dipping.earned} and ${lane.earned}`);
});

test('the headlight flash is instant, every quick tap shows, and traffic notices', () => {
  const drive = makeDrive();
  const FRAMES = 60;
  let flashes = 0;
  let before = drive.beamMode;
  for (let i = 0; i < FRAMES; i++) {
    // Ten taps a second, each held for two frames
    if (i % 6 === 0) drive.pressHeadlights();
    if (i % 6 === 2) drive.releaseHeadlights();
    drive.step(STEP);
    if (i === 0) assert.equal(drive.beamMode, 'long', 'the light is on in the first step');
    if (drive.beamMode === 'long' && before !== 'long') flashes++;
    before = drive.beamMode;
    assert.equal(drive._signals.highBeams, true, `traffic sees the flashing at step ${i}`);
  }
  assert.equal(flashes, 10);
  for (let i = 0; i < 6; i++) drive.step(STEP);
  assert.equal(drive.beamMode, 'off', 'the light goes out right after the last tap');
});
