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

/** A screen that shows a picture every 1/60 s, and a card whose work goes up and down with the road. Gives how many pictures a minute come late, and how sharp they are. */
function onScreen(mode: string, card: number, seed: number, seconds = 180) {
  const quality = new Quality(mode, 'HIGH'), rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  quality.ratio = TIERS[mode as TierName].pixelRatio;
  const fixed = mode === 'ULTRA' ? 5.2 : 3.6, perMillion = mode === 'ULTRA' ? 2.9 : 2.3, a = rnd() * 6, b = rnd() * 6;
  let extra = 0, behind = 0, late = 0, counted = 0, sharp = 0, k = 0;
  quality.onSharpness = () => { extra = 0.012; };
  for (let t = 0; t < seconds;) {
    const scene = 1 + 0.13 * Math.sin(t / 9 + a) + 0.07 * Math.sin(t / 2.3 + b), mirror = k++ % 2 ? 1.05 : 0.95;
    const work = ((fixed + perMillion * 1.296 * (quality.ratio * quality.sharpness) ** 2) * scene * mirror * (0.95 + rnd() * 0.1)) / card / 1000 + extra;
    extra = 0;
    // A little too much work is caught up with, until it is too much
    behind = Math.max(0, behind + work - 1 / 60);
    let shown = 1 / 60;
    while (behind > 0.01) {
      behind = Math.max(0, behind - 1 / 60);
      shown += 1 / 60;
    }
    t += shown;
    if (t > 20) {
      counted += shown;
      sharp += quality.sharpness * shown;
      if (shown > 0.02) late++;
    }
    quality.reportFrame(shown);
  }
  return { late: (late / counted) * 60, sharp: sharp / counted };
}

test('hardly a picture comes late, on computers of any speed, and no more pixels are given up than that needs', () => {
  for (const mode of ['HIGH', 'ULTRA']) for (const card of [0.6, 0.7, 0.85, 1, 1.2, 1.5]) for (const seed of [977, 1954]) {
    const { late, sharp } = onScreen(mode, card, seed), fixed = mode === 'ULTRA' ? 5.2 : 3.6, all = (mode === 'ULTRA' ? 2.9 * 4 : 2.3 * 2.25) * 1.296;
    // What would be possible at the hardest part of the road
    const possible = Math.min(1, Math.sqrt(Math.max(0, (16.67 * card) / 1.25 - fixed) / all));
    assert.ok(late < 20, `${mode} ${card}: ${late} late pictures a minute`);
    assert.ok(sharp > possible * 0.85, `${mode} ${card}: ${sharp} sharp, ${possible} possible`);
  }
});

test('a hitch now and then, from something else, takes no pixels away', () => {
  const quality = new Quality('ULTRA', 'ULTRA');
  quality.ratio = 2;
  for (let i = 0; i < 60 * 120; i++) quality.reportFrame(i % 400 === 0 ? 0.05 : 1 / 60);
  assert.equal(quality.sharpness, 1);
});

test('where late pictures have another cause, the picture is not left blurred', () => {
  const quality = new Quality('ULTRA', 'ULTRA');
  quality.ratio = 2;
  let blurred = 0;
  for (let i = 0; i < 60 * 300; i++) {
    quality.reportFrame(i % 20 === 0 ? 0.034 : 1 / 60);
    if (quality.sharpness < 0.75) blurred++;
  }
  assert.ok(blurred < 60 * 30, `${blurred / 60} s blurred in five minutes`);
});

test('every level is a whole one', () => {
  for (const tier of Object.values(TIERS)) assert.ok(tier.shadowReach.length > 0 && tier.pixelRatio > 0, tier.name);
});
