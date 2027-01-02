import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowd, Ghost, overlaps } from './crowd.ts';
import { LANE_CENTERS } from '../../src/sim/traffic.ts';
import type { Npc } from '../../src/sim/types.ts';

const STEP = 1 / 60;
type Inner = { vex(npc: Npc, amount: number, sure?: number): void; tail: Npc | null };
type Driven = { advance(speed: number, d: number, dt: number): void };

test('drivers flash at a slow car in the fast lane, and thank whoever lets them in', () => {
  let flashed = 0, moods = new Set<string>(), letIn = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const drive = crowd({ level: 1, seed, start: 12000 + seed * 5000, listener: { mood: ({ mood }) => moods.add(mood), letIn: () => letIn++ } }), ghost = new Ghost(drive);
    ghost.car.d = LANE_CENTERS[0];
    const lit = new Set<Npc>();
    for (let tick = 0; tick < 60 * 120; tick++) {
      ghost.follow(STEP, 17);
      for (const npc of drive.traffic.vehicles) if (npc.flashTimer > 0 && npc.s < ghost.car.s) lit.add(npc);
    }
    flashed += lit.size;
    assert.ok(drive.traffic.stats.npcCollisions <= 1, `seed ${seed}: ${drive.traffic.stats.npcCollisions}`);
  }
  assert.ok(flashed >= 6, `${flashed} drivers flashed`);
  assert.ok(moods.size >= 2, [...moods].join());
});

test('an angry driver follows the player, stops behind them on the shoulder and gets out', () => {
  let out = 0, behind = 0, tries = 0, worst = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const drive = crowd({ level: 1, seed, start: 9000 + seed * 5300 }), { traffic } = drive, inner = traffic as unknown as Inner;
    const ghost = new Ghost(drive), { car } = ghost, go = ghost as unknown as Driven;
    car.d = LANE_CENTERS[2];
    let angry: Npc | null = null, since = 0;
    for (let tick = 0; tick < 60 * 130; tick++) {
      if (!angry && tick > 60 * 40) {
        angry = traffic.vehicles.filter((npc) => npc.s < car.s - 8 && npc.s > car.s - 90 && !npc.isHeavy && npc.typeKey !== 'police' && npc.typeKey !== 'bus' && npc.lane < 4).pop() ?? null;
        for (let k = 0; angry && k < 20 && !inner.tail; k++) {
          angry.settled = false;
          inner.vex(angry, 0.4, 2);
        }
      }
      if (angry) since += STEP;
      if (since > 9) go.advance(Math.max(0, car.speed - (car.d > LANE_CENTERS[3] * 1.3 ? 3.8 : 1.2) * STEP), Math.min(LANE_CENTERS[3] * 1.5, car.d + (car.speed > 2 ? 1.9 : 0) * STEP), STEP);
      else ghost.follow(STEP, 26);
      if (tick % 30 === 0) worst = Math.max(worst, overlaps(drive));
      if (angry?.feud === 'out') break;
    }
    tries++;
    if (angry?.feud === 'out') {
      out++;
      if (angry.s < car.s) behind++;
      assert.ok(Math.abs(angry.s - car.s) < 41, `${angry.s - car.s} m away`);
    }
  }
  assert.ok(out >= tries / 2, `${out} of ${tries} got out`);
  assert.ok(behind >= 1);
  assert.ok(worst < 0.05, `${worst}`);
});

test('angry drivers let it go as soon as the police are busy with the player', () => {
  const drive = crowd({ level: 1, seed: 2, start: 20000 }), { traffic } = drive, inner = traffic as unknown as Inner, ghost = new Ghost(drive);
  ghost.car.d = LANE_CENTERS[2];
  for (let tick = 0; tick < 60 * 30; tick++) ghost.follow(STEP, 24);
  const npc = traffic.vehicles.filter((one) => one.s < ghost.car.s - 8 && !one.isHeavy && one.typeKey !== 'police').pop()!;
  for (let k = 0; k < 20 && !inner.tail; k++) {
    npc.settled = false;
    inner.vex(npc, 0.4, 2);
  }
  assert.equal(npc.feud, 'tails');
  traffic.lawful = true;
  for (let tick = 0; tick < 60; tick++) ghost.follow(STEP, 24);
  assert.equal(npc.feud, '');
});

test('whoever stops beside a stranded driver helps them, once each', () => {
  const helped: number[] = [], drive = crowd({ level: 0, seed: 4, start: 15000, listener: { helped: ({ earned }) => helped.push(earned) } });
  const { player, features, economy } = drive;
  economy.state.bank = 1000;
  let s = player.s, hazard = features.getShoulderHazardInfo(s);
  while (!features.isStranded(hazard.slot)) hazard = features.getShoulderHazardInfo(s = hazard.hazardS + 30);
  Object.assign(player, { s: hazard.hazardS - 13, prevS: hazard.hazardS - 13, d: LANE_CENTERS[3] * 1.5, speed: 0, ignition: 'ON' });
  drive.traffic.vehicles.length = 0;
  drive.input.handbrake = true;
  assert.ok(drive.needsHelp(hazard.slot));
  for (let tick = 0; tick < 60 * 14; tick++) drive.step(STEP);
  assert.equal(helped.length, 1);
  assert.ok(helped[0] >= 200 && economy.state.bank >= 1200);
  assert.ok(!drive.needsHelp(hazard.slot));
});
