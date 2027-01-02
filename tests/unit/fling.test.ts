import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flung, flightOf } from '../../src/sim/fling';

const fly = (speedKmh: number, chance: number, step = 1 / 60) => {
  const bar = new Flung(1.08, speedKmh / 3.6, chance), said = { height: flightOf(1.08, speedKmh / 3.6), airtime: bar.airtime };
  let down = 0, time = 0, atTop = { along: 0, time: 0 };
  while (!bar.lies && time < 20) {
    const { top } = bar;
    bar.step(step);
    time += step;
    if (bar.top > top) atTop = { along: bar.along, time };
    if (!down && bar.landed) down = time;
  }
  return { bar, said, down, time, atTop };
};

test('a rammed barrier flies high, higher the faster the car is, and ends up lying flat on the road', () => {
  let before = 0;
  for (const kmh of [71, 100, 140, 200]) {
    const { bar, said, down, time, atTop } = fly(kmh, 0.4);
    assert.ok(bar.top > 6 && bar.top < 17, `${bar.top} m at ${kmh} km/h`);
    assert.ok(bar.top > before, `no higher at ${kmh} km/h`);
    before = bar.top;
    assert.ok(Math.abs(bar.top - said.height) < 0.3, `${said.height} m said, ${bar.top} m it was`);
    assert.ok(Math.abs(down - said.airtime) < 0.1, `${said.airtime} s said, ${down} s it was`);
    // In sight of whoever hit it while it goes up
    assert.ok(atTop.along > (kmh / 3.6) * atTop.time + 8 && atTop.along < (kmh / 3.6) * atTop.time + 30);
    assert.ok(time < 9 && bar.up === 0, `still moving after ${time} s`);
    assert.ok(Math.abs(Math.sin(bar.roll)) < 1e-9);
    assert.ok(Math.abs(bar.across) < 12);
  }
});

test('it flies the same way where pictures take longer', () => {
  const a = fly(110, 0.7).bar, b = fly(110, 0.7, 1 / 30).bar;
  assert.ok(Math.abs(a.top - b.top) < 0.4 && Math.abs(a.along - b.along) < 4);
});
