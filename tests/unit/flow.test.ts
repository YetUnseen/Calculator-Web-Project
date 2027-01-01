import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ghost, crowd, inLane, overlaps } from './crowd.ts';
import { EMPTY } from '../../src/sim/flow.ts';
import { LANE_CENTERS } from '../../src/sim/traffic.ts';

const DT = 1 / 60;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

for (const road of ['D100', 'COAST'] as const) {
  test(`the rush hour is a dense queue that stops and goes, ${road}`, () => {
    const found = [3, 13].map((seed) => {
      const drive = crowd({ level: 3, seed, road, start: 9000 + seed * 1100 });
      const { traffic } = drive, ghost = new Ghost(drive);
      // It begins in the middle of it
      for (let lane = 0; lane < 4; lane++) {
        const ahead = traffic.vehicles.filter((npc) => npc.lane === lane && npc.s > ghost.car.s && npc.s < ghost.car.s + 100);
        assert.ok(ahead.length >= 5 && Math.min(...ahead.map(({ s }) => s)) - ghost.car.s < 22, `lane ${lane}: ${ahead.length}`);
      }
      const known = new Set(traffic.vehicles.map(({ id }) => id));
      let cars = 0, speed = 0, standing = 0, looks = 0, stood = 0, rolled = 0;
      for (let i = 0; i < 150 * 60; i++) {
        ghost.follow(DT);
        for (const { id, s } of traffic.vehicles) {
          if (known.has(id)) continue;
          known.add(id);
          assert.ok(s < ghost.car.s - 90 || s > ghost.car.s + 190, `a car turned up at ${s - ghost.car.s} m`);
        }
        if (i % 60) continue;
        looks++;
        const near = traffic.vehicles.filter(({ s, lane }) => lane < 4 && Math.abs(s - ghost.car.s) < 150);
        cars += near.length;
        for (const { v } of near) {
          speed += v * 3.6;
          if (v < 0.3) standing++;
        }
        if (ghost.car.speed < 1) stood++;
        if (ghost.car.speed > 7) rolled++;
      }
      assert.ok(stood > 2 && rolled > 15, `it stops and goes: ${stood} and ${rolled} of ${looks} s`);
      return { perKm: cars / looks / 1.2, speed: speed / cars, standing: standing / cars };
    });
    const perKm = mean(found.map((f) => f.perKm)), speed = mean(found.map((f) => f.speed)), standing = mean(found.map((f) => f.standing));
    assert.ok(perKm > 50 && perKm < 95, `${perKm} cars in each kilometre of a lane`);
    assert.ok(speed > 15 && speed < 30, `${speed} km/h`);
    assert.ok(standing > 0.04 && standing < 0.3, `${standing} of them stand`);
  });
}

test('there are only two or three cars every 500 m on an empty road, and they are quick', () => {
  for (const road of ['D100', 'COAST'] as const) {
    const counts: number[] = [], speeds: number[] = [];
    for (const seed of [1, 2]) {
      const drive = crowd({ level: EMPTY, seed, road });
      const ghost = new Ghost(drive);
      for (let i = 0; i < 120 * 60; i++) {
        ghost.follow(DT, 33);
        if (i % 60) continue;
        const near = drive.traffic.vehicles.filter(({ s }) => s > ghost.car.s - 50 && s < ghost.car.s + 450);
        counts.push(near.length);
        assert.ok(near.length <= 5, `${near.length} at once`);
        for (const { v, isHeavy } of near) if (!isHeavy) speeds.push(v * 3.6);
      }
    }
    assert.ok(mean(counts) >= 1.8 && mean(counts) <= 3.2, `${road}: ${mean(counts)}`);
    assert.ok(mean(speeds) > 105, `${road}: ${mean(speeds)} km/h`);
  }
});

test('each level is busier and slower than the one before', () => {
  const found = [EMPTY, 0, 1, 2, 3].map((level) => {
    const drive = crowd({ level, seed: 5 });
    const ghost = new Ghost(drive);
    for (let i = 0; i < 60 * 60; i++) ghost.follow(DT);
    const { vehicles } = drive.traffic;
    return [vehicles.length, mean(vehicles.map(({ v }) => v * 3.6))];
  });
  for (let i = 1; i < found.length; i++) {
    assert.ok(found[i][0] > found[i - 1][0] * 1.25, `${found}`);
    assert.ok(found[i][1] < found[i - 1][1] + 3, `${found}`);
  }
  assert.ok(found[3][1] > 55 && found[3][1] < 92, `heavy traffic moves: ${found[3]}`);
});

test('the others never drive through each other, at any level and in any weather', () => {
  for (const road of ['D100', 'COAST'] as const) {
    for (const level of [EMPTY, 0, 1, 2, 3]) {
      for (const weather of [0, 4, 5].filter((w) => road === 'D100' || !w)) {
        const drive = crowd({ level, seed: 11 + level + weather, road, weather, start: 30000 });
        const ghost = new Ghost(drive);
        let held = 0;
        for (let i = 0; i < 80 * 60; i++) {
          ghost.follow(DT);
          if (i % 40 === 0) assert.ok(overlaps(drive) < 0.12, `${road}, level ${level}, weather ${weather}, after ${i / 60} s: ${overlaps(drive)} m`);
          held = drive.traffic.stats.npcCollisions;
        }
        assert.ok(held < 60, `${road}, level ${level}, weather ${weather}: held back for ${held} steps`);
      }
    }
  }
});

test('the lane that is to stay free does, at every level', () => {
  for (const road of ['D100', 'COAST'] as const) {
    for (const level of [EMPTY, 0, 2, 3]) {
      for (const freeLane of road === 'D100' ? [0, 1, 2, 3] : [0, 3]) {
        const drive = crowd({ level, seed: 20 + level, road, freeLane, start: 40000 });
        const ghost = new Ghost(drive);
        // In the lane that nobody else uses, as fast as it likes
        ghost.car.d = LANE_CENTERS[freeLane];
        let inside = 0;
        for (let i = 0; i < 70 * 60; i++) {
          ghost.follow(DT, 36);
          // Beside an exit people cross the right lane to get there
          for (const { d, s, wantsExit, mergeEndS, laneState } of drive.traffic.vehicles) {
            if (inLane(d, freeLane) && Math.abs(s - ghost.car.s) < 300 && !(freeLane === 3 && (wantsExit || mergeEndS !== null || laneState !== 'KEEP'))) inside++;
          }
        }
        assert.ok(inside < 60, `${road}, level ${level}, lane ${freeLane}: ${inside}`);
        assert.ok(road === 'COAST' || ghost.top > 115, `level ${level}, lane ${freeLane}: ${ghost.top} km/h`);
      }
    }
  }
});

test('a lane that is set free during a drive empties', () => {
  const drive = crowd({ level: 2, seed: 9 });
  const ghost = new Ghost(drive);
  for (let i = 0; i < 20 * 60; i++) ghost.follow(DT);
  drive.traffic.freeLane = 1;
  for (let i = 0; i < 40 * 60; i++) ghost.follow(DT);
  const left = drive.traffic.vehicles.filter(({ d }) => inLane(d, 1)).length;
  assert.ok(left <= 1, `${left} still there`);
});

test('choosing another level in the middle of a drive changes what is ahead, and not what is close', () => {
  const left: number[] = [];
  for (const seed of [4, 5, 6, 7]) {
    const drive = crowd({ level: 1, seed });
    const ghost = new Ghost(drive);
    for (let i = 0; i < 20 * 60; i++) ghost.follow(DT);
    const close = new Set(drive.traffic.vehicles.filter(({ s }) => s > ghost.car.s - 60 && s < ghost.car.s + 150).map(({ id }) => id));
    drive.trafficLevel = 3;
    for (let i = 0; i < 30; i++) ghost.follow(DT);
    for (const npc of drive.traffic.vehicles) if (npc.s > ghost.car.s - 60 && npc.s < ghost.car.s + 150) assert.ok(close.has(npc.id), `${npc.s - ghost.car.s}`);
    for (let i = 0; i < 90 * 60; i++) ghost.follow(DT);
    assert.ok(drive.traffic.vehicles.length > 90, `${drive.traffic.vehicles.length}`);
    assert.ok(ghost.car.speed < 17);
    drive.trafficLevel = EMPTY;
    for (let i = 0; i < 90 * 60; i++) ghost.follow(DT, 36);
    left.push(drive.traffic.vehicles.length);
  }
  // The queue around the player dissolves bit by bit
  assert.ok(mean(left) < 17, `${left}`);
});
