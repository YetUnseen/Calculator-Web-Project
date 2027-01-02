import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quality, TIERS, type TierName } from '../../src/render/quality';

/** A computer that needs so many milliseconds for each million pixels, and so many besides, on a screen that shows a frame every 1/60 s. */
function play(mode: string, best: TierName, screen: number, seconds: number, cost: (t: number) => { perMillion: number; fixed: number }) {
  const quality = new Quality(mode, best), POINTS = 1.3, log: { t: number; fps: number; ratio: number }[] = [];
  let changes = 0;
  quality.onSharpness = quality.onChange = () => { changes++; };
  for (let t = 0; t < seconds;) {
    quality.ratio = Math.min(screen, quality.tier.pixelRatio);
    const ratio = quality.ratio * quality.sharpness, { perMillion, fixed } = cost(t);
    const frame = Math.max(1 / 60, (perMillion * POINTS * ratio * ratio + fixed) / 1000);
    quality.reportFrame(frame);
    t += frame;
    log.push({ t, fps: 1 / frame, ratio });
  }
  return { quality, log, changes };
}

test('ultra keeps its effects on a slower computer and gets to a smooth drive in a few seconds', () => {
  // At full size this one would do 24 frames a second
  const { quality, log } = play('ULTRA', 'HIGH', 2, 120, () => ({ perMillion: 7.4, fixed: 3 }));
  assert.equal(quality.tierName, 'ULTRA');
  assert.ok(log.filter(({ t }) => t > 6).every(({ ratio }) => ratio >= 1));
  const smooth = log.filter(({ t, fps }) => t > 6 && fps > 53).length / log.filter(({ t }) => t > 6).length;
  assert.ok(smooth > 0.93, `smooth ${smooth} of the time`);
});

test('a fast computer draws every pixel, and nothing changes', () => {
  const { quality, changes } = play('ULTRA', 'ULTRA', 2, 60, () => ({ perMillion: 2, fixed: 3 }));
  assert.equal(quality.sharpness, 1);
  assert.equal(changes, 0);
});

test('the picture gets sharp again when the hard part of the road is over', () => {
  const { log } = play('HIGH', 'HIGH', 2, 200, (t) => ({ perMillion: t < 40 ? 12 : 4, fixed: 2 }));
  assert.ok(log.find(({ t }) => t > 30)!.ratio < 1.2);
  assert.ok(log.at(-1)!.ratio > 1.45);
});

test('it does not hunt up and down at the limit', () => {
  const { changes } = play('ULTRA', 'ULTRA', 2, 300, () => ({ perMillion: 4.2, fixed: 2 }));
  assert.ok(changes < 16, `${changes} changes in five minutes`);
});

test('where fewer pixels do not help, the picture stays as it was', () => {
  const { quality } = play('ULTRA', 'ULTRA', 2, 60, () => ({ perMillion: 0.1, fixed: 33 }));
  assert.equal(quality.sharpness, 1);
  assert.equal(quality.tierName, 'ULTRA');
});

test('on AUTO a level is given up when fewer pixels are not enough, other modes keep theirs', () => {
  const cost = () => ({ perMillion: 30, fixed: 4 });
  assert.notEqual(play('AUTO', 'ULTRA', 2, 60, cost).quality.tierName, 'ULTRA');
  const { quality } = play('ULTRA', 'ULTRA', 2, 60, cost);
  assert.equal(quality.tierName, 'ULTRA');
  assert.ok(quality.ratio * quality.sharpness >= 0.59 && quality.sharpness < 0.6);
});

test('every level is a whole one', () => {
  for (const tier of Object.values(TIERS)) assert.ok(tier.shadowReach.length > 0 && tier.pixelRatio > 0, tier.name);
});
