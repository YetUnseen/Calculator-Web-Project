import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ghost, crowd } from './crowd.ts';

const DT = 1 / 60;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

for (const road of ['D100', 'COAST'] as const) {
  test(`nobody rushes through the rush hour, ${road}`, () => {
    const speeds = (road === 'D100' ? [7, 14, 21] : [7, 14]).map((seed) => {
      const ghost = new Ghost(crowd({ level: 3, seed, road, start: 21000 + seed * 1100 }));
      const from = ghost.car.s;
      for (let i = 0; i < 120 * 60; i++) ghost.weave(DT, i);
      return ((ghost.car.s - from) / 120) * 3.6;
    });
    assert.ok(mean(speeds) < 45, `${mean(speeds)} km/h on average: ${speeds.map(Math.round)}`);
    assert.ok(Math.max(...speeds) < 65, `${speeds.map(Math.round)}`);
  });
}
