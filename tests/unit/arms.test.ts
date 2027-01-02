import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { Arms } from '../../src/cockpit/Arms';
import { BONE, BONES, CabinBuilder } from '../../src/cockpit/CabinBuilder';
import { partOf } from '../../src/cockpit/parts';
import type { Rim } from '../../src/cockpit/wheel';

const EYE = new Vector3(-0.36, 1.12, 2.1), PIVOT = new Vector3(0, 0.56, 1.86);

function seat(r: number, knob?: number) {
  const rim = { r, whole: true, at: (a: number) => [Math.sin(a) * r, Math.cos(a) * r], out: (a: number) => [Math.sin(a), Math.cos(a)] } as unknown as Rim;
  const arms = new Arms(rim, EYE, knob ?? 0), bones = Array.from({ length: BONES }, () => new Matrix4());
  arms.setStick(knob !== undefined);
  const mount = new Matrix4().makeRotationX(-0.38).setPosition(EYE.x, 0.84, 1.66), inverse = mount.clone().invert();
  const step = (gear: number, angle = 0, dt = 1 / 60) => {
    bones[BONE.wheel].copy(mount).multiply(new Matrix4().makeRotationZ(angle));
    arms.shift(dt, gear, true, bones[BONE.lever], PIVOT);
    arms.pose(bones, angle);
    assert.ok(bones.every(({ elements }) => elements.every(Number.isFinite)));
  };
  const hand = (bone: number) => new Vector3().setFromMatrixPosition(bones[bone]), off = (bone: number) => { const p = hand(bone).applyMatrix4(inverse); return Math.hypot(Math.hypot(p.x, p.y) - r, p.z); };
  return { bones, step, hand, off };
}

test('both hands stay on the rim however far it is turned, and nobody has to lean far', () => {
  for (const r of [0.158, 0.183, 0.225]) {
    const { bones, step, off } = seat(r);
    for (let angle = -1.7; angle <= 1.7; angle += 0.17) {
      step(3, angle);
      assert.ok(off(BONE.leftHand) < 1e-6 && off(BONE.rightHand) < 1e-6);
      for (const [bone, side] of [[BONE.leftShoulder, -1], [BONE.rightShoulder, 1]] as const) {
        const lean = new Vector3(0, 0, 0.31).applyMatrix4(bones[bone]).distanceTo(new Vector3(EYE.x + side * 0.185, EYE.y - 0.265, EYE.z + 0.07));
        assert.ok(lean < 0.14, `a shoulder moved by ${lean.toFixed(2)} m at ${angle.toFixed(2)}`);
      }
    }
  }
});

test('with a stick the right hand goes to it for every gear, moves it, and comes back', () => {
  const { bones, step, hand, off } = seat(0.183, 0.165);
  for (let i = 0; i < 60; i++) step(1);
  assert.ok(off(BONE.rightHand) < 1e-6, 'it starts on the wheel');
  for (const gear of [2, 3, 4, 5, 0, -1]) {
    const before = bones[BONE.lever].clone();
    let least = Infinity, moved = 0, away = 0;
    for (let i = 0; i < 90; i++) {
      step(gear);
      const knob = new Vector3(0, 0.165, 0).applyMatrix4(bones[BONE.lever]), gap = knob.distanceTo(hand(BONE.rightHand));
      least = Math.min(least, gap);
      const shift = new Vector3(0, 0.165, 0).applyMatrix4(before).distanceTo(knob);
      // The stick does not move by itself
      if (shift > moved + 1e-5) assert.ok(gap < 0.06, `the stick moves with the hand ${gap.toFixed(2)} m away`);
      moved = Math.max(moved, shift);
      if (off(BONE.rightHand) > 0.01) away++;
      assert.ok(off(BONE.leftHand) < 1e-6, 'the left hand holds the wheel');
    }
    assert.ok(least < 0.01 && moved > 0.01, `gear ${gear}: ${least.toFixed(3)} m from the knob, moved ${moved.toFixed(3)} m`);
    assert.ok(off(BONE.rightHand) < 1e-6 && away < 60, `it is back on the wheel after ${away} frames`);
  }
});

test('the gloves and sleeves are whole, and the left ones are the right ones in a mirror', () => {
  (globalThis as { HIGHWAY_CABIN?: string }).HIGHWAY_CABIN = readFileSync('data/cabin.bin').toString('base64');
  for (const name of ['glove', 'sleeve']) {
    for (const fine of [true, false]) {
      const part = partOf(name, fine)!, count = part.points.length / 3;
      assert.ok(part.points.every((v) => Math.abs(v) < 0.4) && part.index.every((i) => i < count) && part.index.length / 3 < (fine ? 5000 : 1000), name);
      const volume = (mirrored: boolean) => {
        const b = new CabinBuilder(), finishes = Array.from({ length: 20 }, () => ({ color: 0xffffff })), g = b.part(part, finishes, mirrored).build(), p = g.getAttribute('position'), index = g.index!;
        const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
        let sum = 0;
        for (let i = 0; i < index.count; i += 3) sum += x.fromBufferAttribute(p, index.getX(i)).dot(y.fromBufferAttribute(p, index.getX(i + 1)).cross(z.fromBufferAttribute(p, index.getX(i + 2)))) / 6;
        return sum;
      };
      // Turned inside out it would be negative
      assert.ok(volume(false) > 1e-4 && Math.abs(volume(false) - volume(true)) < 1e-9, `${name}: ${volume(false)}`);
    }
  }
});
