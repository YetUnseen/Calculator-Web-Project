import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGE_SECONDS, falling, mixWeather, WeatherCycle, WEATHER_PRESETS } from '../../src/data/weather';
import { migrateSave } from '../../src/save/saveData';
import { LOOKS, mixLooks } from '../../src/world/looks';

test('a day goes by: every weather comes, and day and night take turns with a low sun in between', () => {
  let seed = 7;
  const cycle = new WeatherCycle(() => (seed = (seed * 16807) % 2147483647) / 2147483647), seen = [0];
  for (let s = 0; s < 3600 * 40; s++) {
    const next = cycle.step(1);
    if (next !== null) seen.push(next);
  }
  assert.deepEqual([...new Set(seen)].sort(), [0, 1, 2, 3, 4, 5]);
  const dark = (i: number) => WEATHER_PRESETS[i].isNight;
  for (let i = 1; i < seen.length; i++) {
    assert.notEqual(seen[i], seen[i - 1]);
    if (dark(seen[i]) !== dark(seen[i - 1])) assert.ok(seen[i] === 1 || seen[i - 1] === 1, `${seen[i - 1]} to ${seen[i]}`);
    // After the night the sun comes up and does not set at once
    if (seen[i] === 1 && dark(seen[i - 1]) && i + 1 < seen.length) assert.equal(seen[i + 1], 0);
  }
  assert.ok(seen.length > 400 && seen.length < 1000, `${seen.length} changes`);
  assert.ok(CHANGE_SECONDS < 60);
});

test('a change begins and ends with the two weathers, and nothing jumps on the way', () => {
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
    if (a === b) continue;
    const from = WEATHER_PRESETS[a], to = WEATHER_PRESETS[b];
    assert.equal(mixWeather(from, to, 1).name, to.name);
    assert.equal(mixWeather(from, to, 1).grip, to.grip);
    assert.equal(mixWeather(from, to, 0).grip, from.grip);
    assert.equal(falling(from, to, 0), from.precip === 'none' ? 0 : 1);
    assert.equal(falling(from, to, 1), to.precip === 'none' ? 0 : 1);
    let before = mixLooks(LOOKS[a], LOOKS[b], 0, from.isNight, to.isNight);
    for (const key of ['sunHeight', 'sunPower', 'exposure', 'ambient'] as const) assert.ok(Math.abs(before[key] - LOOKS[a][key]) < 1e-9, key);
    for (let t = 0.01; t <= 1.0001; t += 0.01) {
      const now = mixLooks(LOOKS[a], LOOKS[b], Math.min(1, t), from.isNight, to.isNight);
      assert.ok(Math.abs(now.sunPower - before.sunPower) < 0.3 && Math.abs(now.exposure - before.exposure) < 0.03, `${a} to ${b} at ${t}`);
      assert.ok(now.sunHeight > 0 && now.sight > 500);
      // The sun only jumps to where the moon stands while neither shines
      if (Math.abs(now.sunHeight - before.sunHeight) > 2) assert.ok(now.sunPower < 0.3 && before.sunPower < 0.3);
      before = now;
    }
  }
});

test('whoever had picked a weather keeps it, everyone else gets a day that goes by', () => {
  const settings = (weather: number, more = {}) => migrateSave({ settings: { weather, ...more } }).settings;
  assert.equal(settings(3).weatherChanges, false);
  assert.equal(settings(3).weather, 3);
  assert.equal(settings(0).weatherChanges, true);
  assert.equal(settings(0, { weatherChanges: false }).weatherChanges, false);
  assert.equal(settings(4, { weatherChanges: true }).weatherChanges, true);
});
