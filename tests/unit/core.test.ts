import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameLoop } from '../../src/core/loop';
import { ACTIONS } from '../../src/input/actions';
import { shapeStick } from '../../src/input/Gamepad';
import { parseYouTubeInput } from '../../src/radio/youtubeLink';

function countSteps(fps: number, seconds: number) {
  let steps = 0;
  const loop = new GameLoop({ step: () => steps++, frame: () => {} });
  loop.running = true;
  for (let i = 0; i < fps * seconds; i++) loop.advance(1 / fps);
  return steps;
}

test('the game runs at the same speed on every screen', () => {
  for (const fps of [15, 30, 60, 75, 120, 144, 240]) {
    assert.ok(Math.abs(countSteps(fps, 10) - 600) <= 1, `${fps} fps: ${countSteps(fps, 10)} steps`);
  }
});

test('a long stall is skipped, not replayed', () => {
  let steps = 0;
  const loop = new GameLoop({ step: () => steps++, frame: () => {} });
  loop.running = true;
  loop.advance(30);
  assert.ok(steps <= 5);
});

test('no two actions share a key', () => {
  const keys = ACTIONS.flatMap(({ key, alternates = [] }) => [key, ...alternates]);
  assert.equal(new Set(keys).size, keys.length);
});

test('a resting stick is centred and a full one is full', () => {
  assert.equal(shapeStick(0.1) + 0, 0);
  assert.equal(shapeStick(-1), -1);
  assert.equal(shapeStick(1), 1);
  assert.ok(shapeStick(0.5) > 0.2 && shapeStick(0.5) < 0.5);
});

test('radio links are recognised, and nothing but YouTube is', () => {
  assert.equal(parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ')?.videoId, 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.videoId, 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeInput('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYouTubeInput(''), null);
});
