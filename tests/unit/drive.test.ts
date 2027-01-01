import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYER_CARS } from '../../src/data/cars';
import { SaveFile } from '../../src/save/saveData';
import { Drive, type DriveListener } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import { WEATHER_PRESETS } from '../../src/data/weather';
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
