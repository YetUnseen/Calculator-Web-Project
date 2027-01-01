import { STYLING } from '../../src/data/styling';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import sounds from '../../data/sounds/index.json' with { type: 'json' };
import { voiceOf } from '../../src/audio/voices';
import { cabinOf } from '../../src/cockpit/cabins';
import { ARCHETYPES } from '../../src/data/archetypes';
import { PLAYER_CARS } from '../../src/data/cars';
import { Builder } from '../../src/render/Builder';
import { buildShell, buildWells, Lines } from '../../src/vehicles/bodyGeometry';
import { buildParts } from '../../src/vehicles/bodyParts';
import { bodyOf } from '../../src/vehicles/shapes';

const SOUNDS = new URL('../../data/sounds/', import.meta.url);

test('every car is drawn after a real one, at its size', () => {
  const models = PLAYER_CARS.filter(({ id, model }) => id === model);
  assert.equal(new Set(models.map(({ after }) => after)).size, models.length);
  for (const { id, archetype } of PLAYER_CARS) {
    const body = bodyOf(archetype), { design } = body.shape;
    assert.ok(design, `${id} has a design`);
    assert.ok(cabinOf(archetype), `${id} has a cabin`);
    const [length, width, height] = (design as unknown as { size: number[] }).size;
    assert.ok(Math.abs(body.z1 - body.z0 - length) < 1e-6 && body.width === width && body.height === height, `${id} is as large as its design`);
    // What the simulation collides with is what one sees
    assert.equal(ARCHETYPES[archetype].width, width, id);
  }
});

test('bodies are whole, stay within their size and cover their wheels', () => {
  for (const { id, archetype } of PLAYER_CARS) {
    const lines = new Lines(bodyOf(archetype)), { body } = lines;
    const shell = new Builder();
    buildShell(shell, lines, 60, 1);
    buildWells(shell, lines, 12);
    const { array } = shell.build().getAttribute('position');
    let high = 0, wide = 0, front = Infinity, rear = -Infinity;
    for (let i = 0; i < array.length; i += 3) {
      assert.ok(Number.isFinite(array[i] + array[i + 1] + array[i + 2]), `${id} has no broken corner`);
      wide = Math.max(wide, Math.abs(array[i]));
      high = Math.max(high, array[i + 1]);
      front = Math.min(front, array[i + 2]);
      rear = Math.max(rear, array[i + 2]);
    }
    assert.ok(wide <= body.width / 2 + 0.03, `${id} is ${wide} wide`);
    assert.ok(Math.abs(high - body.height) < 0.06, `${id} is ${high} high`);
    // The rest is about cars: a lorry has its rear axles behind the cab, and guards over its wheels
    if (body.length > 8) continue;
    assert.ok(front > body.z0 - 0.03 && rear < body.z1 + 0.05, `${id} runs from ${front} to ${rear}`);
    for (const { z } of body.axles) assert.ok(lines.top(lines.t(z)) > body.wheelRadius * 2, `${id} covers its wheels`);
  }
});

test('mirrors, wings and pipes can be built for every car and every wing', () => {
  for (const { id, archetype } of PLAYER_CARS) {
    for (const { id: wing } of STYLING.spoiler.options) {
      const parts = new Builder();
      buildParts(parts, new Lines(bodyOf(archetype)), { spoiler: wing, mirrors: 'carbon' }, true);
      const { array } = parts.build().getAttribute('position');
      assert.ok(array.length > 100 && array.every(Number.isFinite), `${id} with ${wing}`);
    }
  }
});

test('every engine has its recordings, from idle to the red line', () => {
  const banks = sounds.banks as Record<string, { file: string; rpm: number; loop: number[] }[]>;
  for (const { id } of PLAYER_CARS) {
    const voice = voiceOf(id);
    assert.ok(voice, `${id} has a voice`);
    if (!voice.bank) continue;
    const loops = banks[voice.bank];
    assert.ok(loops.length >= 3, `${id} has enough loops`);
    // A loop played at more than twice or under half its own speed no longer sounds like an engine
    const speeds = loops.map(({ rpm }) => rpm);
    assert.ok(speeds.every((rpm, i) => !i || rpm > speeds[i - 1]), `${id} is sorted`);
    assert.ok(voice.idle > speeds[0] * 0.5 && voice.idle < speeds[0] * 2, `${id} at idle`);
    assert.ok(voice.red < speeds[speeds.length - 1] * 2.1, `${id} at ${voice.red}`);
    for (const { loop: [from, to] } of loops) assert.ok(to - from > 0.3, id);
  }
});

test('every recording is there and credited', () => {
  const credits = readFileSync(new URL('CREDITS.md', SOUNDS), 'utf8');
  const files = [...JSON.stringify(sounds).matchAll(/"file":"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(files.length > 80);
  for (const file of files) {
    assert.ok(existsSync(new URL(file, SOUNDS)), file);
    assert.ok(credits.includes(`\`${file}\``), `${file} is credited`);
  }
});
