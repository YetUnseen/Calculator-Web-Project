import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaveFile } from '../../src/save/saveData';
import { Drive, type DriveEvents } from '../../src/sim/Drive';
import { HighwayEconomy } from '../../src/sim/economy';
import { RoadFeatures } from '../../src/sim/roadFeatures';
import { CityRouteController } from '../../src/sim/route';
import type { TransmissionMode } from '../../src/sim/types';

const STEP = 1 / 60;

function park(car: string, gearbox: TransmissionMode = 'AUTO') {
  const route = new CityRouteController(), economy = new HighwayEconomy(new SaveFile(null)), turns: string[] = [];
  economy.state.bank = 1e6;
  assert.ok(economy.buyCar(car).ok && economy.setTransmission(gearbox));
  const drive = new Drive(route, new RoadFeatures(route), economy, { key: ({ turn }: DriveEvents['key']) => turns.push(turn) }, 3);
  drive.trafficLevel = 4;
  drive.restart();
  drive.player.stall();
  const go = (seconds: number, input: Partial<Drive['input']> = {}) => {
    Object.assign(drive.input, { throttle: 0, brake: 0, clutch: false, handbrake: false, ...input });
    for (let i = 0; i < seconds / STEP; i++) drive.step(STEP);
  };
  return { drive, player: drive.player, turns, go };
}

test('without the engine no pedal moves the car, and its needle lies at rest', () => {
  for (const car of ['starter_hatch', 'm5_v8', 'volt_plaid']) {
    const { player, go } = park(car);
    go(3, { throttle: 1 });
    assert.ok(Math.abs(player.speed) < 0.05, `${car} rolls at ${player.speed}`);
    assert.equal(player.rpm, 0);
    go(3, { brake: 1 });
    assert.ok(Math.abs(player.speed) < 0.05, `${car} backs up at ${player.speed}`);
  }
});

test('an automatic starts with the brake held, and does not back up because of it', () => {
  const { drive, player, turns, go } = park('m5_v8');
  assert.equal(player.getGearDisplay(), 'P');
  drive.turnKey();
  assert.equal(player.ignition, 'OFF');
  go(0.1, { brake: 1 });
  drive.turnKey();
  assert.equal(player.ignition, 'STARTING');
  go(2, { brake: 1 });
  assert.equal(player.ignition, 'ON');
  assert.ok(Math.abs(player.speed) < 0.05 && player.gear === 1, `gear ${player.gear} at ${player.speed}`);
  assert.ok(player.rpm > 500 && player.rpm < 1200, `${player.rpm} rpm`);
  go(0.2);
  go(1.5, { brake: 1 });
  assert.equal(player.gear, -1, 'the brake pressed again is reverse, as ever');
  go(4, { throttle: 1 });
  assert.ok(player.speed > 8);
  drive.turnKey();
  assert.equal(player.ignition, 'ON', 'not while driving');
  assert.deepEqual(turns, ['brake', 'starts', 'moving']);
});

test('a manual starts with the clutch down or in neutral', () => {
  const { drive, player, turns, go } = park('starter_hatch', 'MANUAL');
  go(0.1, { brake: 1 });
  drive.turnKey();
  assert.equal(player.ignition, 'OFF');
  go(0.1, { clutch: true });
  drive.turnKey();
  go(1.5, { clutch: true });
  assert.equal(player.ignition, 'ON');
  drive.turnKey();
  assert.equal(player.ignition, 'OFF');
  go(0.1, { clutch: true });
  drive.shift(-1);
  go(0.2);
  assert.equal(player.gear, 0);
  drive.turnKey();
  go(1.5);
  assert.equal(player.ignition, 'ON');
  assert.deepEqual(turns, ['clutch', 'starts', 'stops', 'starts']);
});

test('a crash stops the engine, and it runs again for whoever starts over', () => {
  const { drive, player, go } = park('m5_v8');
  go(0.1, { brake: 1 });
  drive.turnKey();
  go(2);
  drive.restart();
  assert.equal(player.ignition, 'ON');
  player.crashed = true;
  go(0.5);
  assert.equal(player.ignition, 'OFF');
  drive.restart();
  assert.equal(player.ignition, 'ON');
  go(3, { throttle: 1 });
  assert.ok(player.speed > 5, 'and drives at once');
  // An engine that was never started is not running just because one starts over
  player.speed = 0;
  player.stall();
  drive.restart();
  assert.equal(player.ignition, 'OFF');
  assert.equal(player.rpm, 0);
});
