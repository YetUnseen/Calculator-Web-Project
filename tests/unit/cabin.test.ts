import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { Arms } from '../../src/cockpit/Arms';
import { BONE, BONES, CabinBuilder, SECTIONS } from '../../src/cockpit/CabinBuilder';
import { cabinOf } from '../../src/cockpit/cabins';
import { glassOf } from '../../src/cockpit/glass';
import { buildInterior, planWipers } from '../../src/cockpit/interior';
import { Room } from '../../src/cockpit/Room';
import { Rim } from '../../src/cockpit/wheel';
import { ARCHETYPES, type ArchetypeId } from '../../src/data/archetypes';
import { Lines } from '../../src/vehicles/bodyGeometry';
import { bodyOf } from '../../src/vehicles/shapes';
import { windowLight, windowSpots, type Glasshouse } from '../../src/cockpit/windowLight';

const HOUSE: Glasshouse = {
  foot: 1.5, brow: 2.1, pillar: 2.5, crown: 3.4, back: 4, floor: 0.25, belt: 0.95, roof: 1.4, sill: 0.75, top: 0.55, deck: { y: 0.9, z: 1.7 }
};

test('daylight in a cabin comes in through the windows, and hardly reaches the footwell', () => {
  const spots = windowSpots(HOUSE);
  const light = (x: number, y: number, z: number) => { const out = new Float32Array(6); windowLight(HOUSE, spots, x, y, z, out); return out; };
  const dash = light(0, 0.92, 1.6), feet = light(0, 0.3, 1.4), seat = light(-0.3, 0.6, 2.3);
  assert.ok(dash[1] > 0.3 && dash[1] <= 1, `the top of the dash lies in the light: ${dash[1]}`);
  assert.ok(feet[1] < dash[1] * 0.15, `the footwell is dark: ${feet[1]}`);
  assert.ok(seat[1] > feet[1] && seat[1] < dash[1], 'a seat is in between');
  // The same on both sides of the car
  const left = light(-0.4, 0.8, 2), right = light(0.4, 0.8, 2);
  assert.ok(Math.abs(left[0] - right[3]) < 1e-5 && Math.abs(left[1] - right[1]) < 1e-5);
  // Nothing comes up through the floor, where there are no windows
  assert.equal(light(0, 0.9, 2.2)[4], 0);
});

// The bodies modelled in Blender, as tools/build.mjs hands them to the game: cabins are fitted to their windscreens
(globalThis as { HIGHWAY_CARS?: Record<string, string> }).HIGHWAY_CARS = Object.fromEntries(readdirSync('data/cars').filter((name) => name.endsWith('.bin')).map((name) => {
  const bytes = readFileSync(`data/cars/${name}`), start = 4 + bytes.readUInt32LE(0), end = start + (JSON.parse(bytes.toString('utf8', 4, start)) as { parts: number[] }).parts[0];
  return [name.slice(0, -4), Buffer.concat([bytes.subarray(0, start), bytes.subarray(end)]).toString('base64')];
}));

/** The cabin of a car without its screens. */
function cabin(id: ArchetypeId, fine: boolean) {
  const lines = new Lines(bodyOf(id)), design = cabinOf(id), room = new Room(lines, design, glassOf(id, lines)), rim = new Rim(design, room.truck), b = new CabinBuilder(fine);
  return { room, rim, b, fixtures: buildInterior(b, room, design, rim, planWipers(room)) };
}

const finite = (numbers: ArrayLike<number>) => { for (let i = 0; i < numbers.length; i++) if (!Number.isFinite(numbers[i])) return false; return true; };

test('every cabin is made of real numbers, and small enough', () => {
  for (const id of Object.keys(ARCHETYPES) as ArchetypeId[]) {
    for (const fine of [true, false]) {
      const { b, fixtures } = cabin(id, fine), geometry = b.build(), index = geometry.index!;
      for (const name of ['position', 'normal', 'aSurface']) assert.ok(finite(geometry.getAttribute(name).array), `${id}: ${name}`);
      assert.ok(fixtures.wipers.every(({ elements }) => finite(elements)), `${id}: wipers`);
      assert.ok(Number.isFinite(geometry.boundingSphere!.radius), id);
      let most = 0;
      for (let i = 0; i < index.count; i++) most = Math.max(most, index.getX(i));
      assert.ok(most < geometry.getAttribute('position').count);
      const seen = (from: (typeof SECTIONS)[number], to: (typeof SECTIONS)[number]) => geometry.groups.slice(SECTIONS.indexOf(from), SECTIONS.indexOf(to) + 1).reduce((sum, { count }) => sum + count / 3, 0);
      assert.ok(seen('own', 'both') < (fine ? 60000 : 20000), `${id}: ${seen('own', 'both')} triangles for the driver`);
      assert.ok(seen('hands', 'person') < (fine ? 60000 : 20000), `${id}: ${seen('hands', 'person')} triangles for others`);
    }
  }
});

test('the hands stay on the wheel and the shoulders in the seat, however far it is turned', () => {
  for (const id of Object.keys(ARCHETYPES) as ArchetypeId[]) {
    const { room, rim, fixtures } = cabin(id, false), arms = new Arms(rim, room.eye, fixtures.knob), bones = Array.from({ length: BONES }, () => new Matrix4()), pivot = new Vector3(fixtures.lever.x, fixtures.lever.y, fixtures.lever.z);
    const mount = new Matrix4().makeRotationX(room.wheel.tilt).setPosition(room.wheel.x, room.wheel.y, room.wheel.z);
    for (let angle = -1.7; angle <= 1.7; angle += 0.17) {
      bones[BONE.wheel].copy(mount).multiply(new Matrix4().makeRotationZ(angle));
      arms.shift(0.05, angle > 0 ? 3 : 2, true, bones[BONE.lever], pivot);
      arms.pose(bones, angle);
      assert.ok(bones.every(({ elements }) => finite(elements)), `${id}: bones at ${angle}`);
      const left = new Vector3().setFromMatrixPosition(bones[BONE.leftHand]).applyMatrix4(new Matrix4().copy(mount).invert());
      assert.ok(Math.abs(left.z) < 1e-6 && left.length() < rim.r * 1.1, `${id}: the left hand is on the rim`);
      for (const [bone, side] of [[BONE.leftShoulder, -1], [BONE.rightShoulder, 1]] as const) {
        // Who reaches for something may lean over, but not by much
        const shoulder = new Vector3(0, 0, 0.31).applyMatrix4(bones[bone]), lean = shoulder.distanceTo(new Vector3(room.eye.x + side * 0.185, room.eye.y - 0.265, room.eye.z + 0.07));
        assert.ok(lean < 0.1, `${id}: a shoulder moved by ${lean.toFixed(2)} at ${angle.toFixed(2)}`);
      }
    }
  }
});
