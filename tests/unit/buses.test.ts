import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARCHETYPES } from '../../src/data/archetypes';
import { BUS_LINES, busAt, isBus, lineOf } from '../../src/data/buses';
import { pickPaint } from '../../src/sim/traffic';

test('every city bus is a real kind of vehicle, in the colours of its line', () => {
  assert.equal(new Set(BUS_LINES.map(({ id }) => id)).size, BUS_LINES.length);
  for (const { id, start, end, paint } of BUS_LINES) {
    assert.ok(ARCHETYPES[id] && isBus(id) && end > start, id);
    assert.equal(pickPaint(id, () => 0.5), paint);
  }
  assert.ok(isBus('bus') && !isBus('semi') && lineOf('bus') === undefined);
});

test('buses only run where their line does, and there is always more than one kind up to Beylikdüzü', () => {
  for (let s = 0; s < 115000; s += 500) {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => busAt(s, () => i / 200)));
    for (const id of seen) {
      const line = lineOf(id);
      if (line) assert.ok(s >= line.start && s < line.end, `${id} at ${s}`);
    }
    assert.ok(seen.has('bus'));
    assert.equal(seen.size, 1 + BUS_LINES.filter(({ start, end }) => s >= start && s < end).length);
    if (s < 76500) assert.ok(seen.size > 1, `only coaches at ${s}`);
  }
});
