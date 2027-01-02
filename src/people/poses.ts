import { clamp, smoothstep } from '../core/math';
import type { Move } from '../sim/fight';
import { mix, rowOf, type Pose, type PoseRow } from './skeleton';

/** Where the ankle is above the ground. */
const A = 0.085;

const STAND: Pose = {
  hips: [0, 0.94, 0], hipTurn: 0, hipLean: 0, hipRoll: 0, turn: 0, lean: 0.03, roll: 0, look: 0, nod: 0, tilt: 0,
  fistR: [0.29, 0.93, 0.05], elbowR: [0.5, 0, -1], fistL: [-0.29, 0.93, 0.05], elbowL: [-0.5, 0, -1],
  footR: [0.13, A, 0], toeR: 0.18, heelR: 0, footL: [-0.13, A, 0], toeL: -0.18, heelL: 0
};
const like = (base: Pose, changes: Partial<Pose>): Pose => ({ ...base, ...changes });

/** Half turned, left foot and left fist ahead. */
const GUARD: Pose = {
  hips: [0.02, 0.86, -0.02], hipTurn: 0.75, hipLean: 0.06, hipRoll: 0, turn: 0.1, lean: 0.16, roll: 0.02, look: -0.72, nod: 0.02, tilt: 0,
  fistR: [0.1, 1.4, 0.26], elbowR: [0.55, -1, -0.15], fistL: [-0.08, 1.38, 0.43], elbowL: [-0.35, -1, 0.1],
  footR: [0.17, A, -0.27], toeR: 0.95, heelR: 0.12, footL: [-0.08, A, 0.25], toeL: 0.2, heelL: 0
};
const LEFT: Pose = like(GUARD, {
  hips: [0.02, 0.85, 0.07], hipTurn: 1.0, hipLean: 0.08, turn: 0.32, lean: 0.15, look: -1.15,
  fistL: [-0.02, 1.5, 0.79], elbowL: [-0.6, -0.8, 0], fistR: [0.07, 1.45, 0.27], footL: [-0.06, A, 0.36], heelR: 0.35
});
const RIGHT: Pose = like(GUARD, {
  hips: [-0.01, 0.84, 0.1], hipTurn: 0.02, hipLean: 0.1, turn: -0.5, lean: 0.17, look: 0.42,
  fistR: [-0.02, 1.49, 0.81], elbowR: [0.6, -0.75, 0], fistL: [-0.14, 1.44, 0.28], footL: [-0.1, A, 0.34], footR: [0.16, A + 0.03, -0.22], heelR: 0.55, toeR: 0.5
});
/** The third one, swung from behind. */
const SWING: Pose = like(RIGHT, { hips: [-0.02, 0.83, 0.15], hipTurn: -0.25, turn: -0.7, roll: -0.12, look: 0.8, fistR: [-0.1, 1.53, 0.76], elbowR: [1, 0.35, 0.1], heelR: 0.75 });
const DRAW_RIGHT: Pose = like(GUARD, { hipTurn: 0.95, turn: 0.35, look: -1.1, fistR: [0.27, 1.37, 0.03], elbowR: [0.8, -0.3, -0.7], hips: [0.03, 0.85, -0.06] });
const BLOCK: Pose = like(GUARD, {
  hips: [0.02, 0.83, -0.06], lean: 0.24, hipTurn: 0.6, look: -0.58, nod: 0.22, fistR: [0.07, 1.53, 0.2], elbowR: [0.4, -1, 0.35], fistL: [-0.06, 1.54, 0.26], elbowL: [-0.4, -1, 0.45]
});
const DUCK: Pose = like(GUARD, {
  hips: [0.05, 0.74, -0.24], hipTurn: 0.85, hipLean: -0.12, lean: -0.22, roll: 0.16, look: -0.85, nod: 0.2,
  fistR: [0.12, 1.22, 0.02], fistL: [-0.05, 1.24, 0.14], footR: [0.18, A, -0.36], footL: [-0.07, A, 0.16], heelL: -0.12
});
const HURT: Pose = like(GUARD, {
  hips: [0.03, 0.86, -0.13], hipLean: -0.12, lean: -0.24, turn: 0.35, look: -0.75, nod: -0.38, tilt: 0.2,
  fistR: [0.26, 1.2, 0.1], elbowR: [0.9, -0.5, -0.4], fistL: [-0.16, 1.16, 0.3], elbowL: [-0.7, -0.7, 0], footR: [0.18, A, -0.38], heelR: 0
});
const STAGGER: Pose = like(HURT, { hips: [0.05, 0.8, -0.25], hipLean: -0.1, lean: 0.1, nod: 0.3, fistR: [0.38, 1.05, -0.05], fistL: [-0.3, 1.02, 0.18], footR: [0.2, A, -0.5], footL: [-0.1, A, 0.05] });
/** On the ground, leaning on both hands. */
export const SIT: Pose = {
  hips: [0, 0.125, -0.3], hipTurn: 0.35, hipLean: -0.3, hipRoll: 0, turn: 0, lean: 0.12, roll: 0.03, look: -0.15, nod: 0.38, tilt: 0.06,
  fistR: [0.3, 0.09, -0.52], elbowR: [0.9, 0.1, -0.5], fistL: [-0.18, 0.1, -0.56], elbowL: [-0.9, 0.1, -0.4],
  footR: [0.2, A, 0.36], toeR: 0.55, heelR: -0.08, footL: [-0.12, A, 0.44], toeL: 0.05, heelL: -0.1
};
const KNEEL: Pose = like(SIT, { hips: [0.02, 0.42, -0.2], hipLean: 0.3, lean: 0.35, nod: 0.2, fistR: [0.34, 0.5, 0.1], fistL: [-0.24, 0.62, 0.2], elbowR: [0.9, 0.4, -0.4], elbowL: [-0.9, 0.4, -0.4], footR: [0.18, A, -0.25], footL: [-0.1, A, 0.25], heelR: 0.5 });
const CHEER: Pose = like(STAND, { hips: [0, 0.94, 0], lean: -0.1, nod: -0.2, fistR: [0.2, 2.02, 0.1], elbowR: [1, 0.1, 0.2], fistL: [-0.34, 1.06, 0.02], elbowL: [-1, 0, -0.5], footR: [0.19, A, -0.06], footL: [-0.17, A, 0.06] });
const HANDS_UP: Pose = like(STAND, { lean: -0.03, fistR: [0.37, 1.68, 0.12], elbowR: [0.8, -0.8, -0.2], fistL: [-0.37, 1.68, 0.12], elbowL: [-0.8, -0.8, -0.2] });
/** Angry, beside the car: a fist in the air. */
const SHAKE: Pose = like(STAND, { lean: 0.14, nod: 0.05, fistR: [0.22, 1.56, 0.3], elbowR: [0.8, -0.9, -0.1], fistL: [-0.27, 1.02, 0.12], elbowL: [-1, 0, -0.6], footL: [-0.14, A, 0.14] });
const POINT: Pose = like(STAND, { lean: 0.08, turn: -0.25, look: 0.2, fistR: [0.1, 1.4, 0.55], elbowR: [0.7, -0.9, 0], fistL: [-0.3, 0.98, 0.02], elbowL: [-1, 0, -0.5] });

/** The police: the baton up to wave somebody out, or across to wave them on, and bent down to a window with the papers. */
const WAVE_IN: Pose = like(STAND, { lean: 0.02, turn: 0.1, fistR: [0.34, 1.86, 0.26], elbowR: [1, -0.2, -0.1], fistL: [-0.66, 1.34, 0.24], elbowL: [-0.5, -1, -0.2], footR: [0.17, A, 0.02], footL: [-0.17, A, 0] });
const WAVE_ON: Pose = like(STAND, { lean: 0.05, turn: -0.1, fistR: [0.36, 1.22, 0.42], elbowR: [0.8, -0.8, -0.2], fistL: [-0.22, 1.0, 0.1], elbowL: [-1, 0, -0.6], footR: [0.17, A, 0.02], footL: [-0.17, A, 0] });
const PAPERS: Pose = like(STAND, { hips: [0, 0.9, -0.1], hipLean: 0.2, lean: 0.3, nod: 0.16, fistR: [0.13, 1.16, 0.4], elbowR: [0.9, -0.7, -0.3], fistL: [-0.13, 1.13, 0.42], elbowL: [-0.9, -0.7, -0.3], footR: [0.14, A, -0.05], footL: [-0.14, A, 0.08] });
/** Beside a car that does not go any more: both arms for somebody to stop, and phoning. */
const HELP: Pose = like(STAND, { lean: -0.02, nod: -0.05, fistR: [0.36, 1.9, 0.12], elbowR: [1, -0.1, 0], fistL: [-0.36, 1.9, 0.12], elbowL: [-1, -0.1, 0], footR: [0.18, A, 0], footL: [-0.18, A, 0] });
const PHONE: Pose = like(STAND, { nod: 0.1, tilt: 0.14, fistR: [0.14, 1.6, 0.02], elbowR: [0.9, -0.8, 0.2], fistL: [-0.24, 1.0, 0.06], elbowL: [-1, 0, -0.6] });

const ROWS = Object.fromEntries(Object.entries({
  WAVE_IN, WAVE_ON, PAPERS, HELP, PHONE, STAND, GUARD, LEFT, RIGHT, SWING, DRAW_RIGHT, BLOCK, DUCK, HURT, STAGGER, SIT, KNEEL, CHEER, HANDS_UP, SHAKE, POINT
}).map(([name, pose]) => [name, rowOf(pose)])) as Record<string, PoseRow>;
type Name = 'WAVE_IN' | 'WAVE_ON' | 'PAPERS' | 'HELP' | 'PHONE' | 'STAND' | 'GUARD' | 'LEFT' | 'RIGHT' | 'SWING' | 'DRAW_RIGHT' | 'BLOCK' | 'DUCK' | 'HURT' | 'STAGGER' | 'SIT' | 'KNEEL' | 'CHEER' | 'HANDS_UP' | 'SHAKE' | 'POINT';

/** What a person does, for the picture only. `t` is how long already, in seconds. */
export type Act = Move | 'stand' | 'rise' | 'angry' | 'stroll' | 'wave in' | 'wave on' | 'papers' | 'help' | 'phone';

/** When somebody is in which pose: between them one goes over into the other. */
const MOVES: Partial<Record<Act, readonly (readonly [at: number, pose: Name])[]>> = {
  left: [[0, 'GUARD'], [0.1, 'LEFT'], [0.17, 'LEFT'], [0.34, 'GUARD']],
  right: [[0, 'DRAW_RIGHT'], [0.04, 'DRAW_RIGHT'], [0.14, 'RIGHT'], [0.21, 'RIGHT'], [0.4, 'GUARD']],
  swing: [[0, 'DRAW_RIGHT'], [0.11, 'DRAW_RIGHT'], [0.24, 'SWING'], [0.34, 'SWING'], [0.62, 'GUARD']],
  draw: [[0, 'GUARD'], [0.16, 'DRAW_RIGHT']],
  block: [[0, 'GUARD'], [0.07, 'BLOCK']],
  duck: [[0, 'GUARD'], [0.09, 'DUCK'], [0.28, 'DUCK'], [0.44, 'GUARD']],
  hurt: [[0, 'GUARD'], [0.06, 'HURT'], [0.16, 'HURT'], [0.36, 'GUARD']],
  fall: [[0, 'HURT'], [0.2, 'STAGGER'], [0.55, 'KNEEL'], [0.95, 'SIT']],
  sit: [[0, 'SIT']],
  papers: [[0, 'STAND'], [0.5, 'PAPERS']],
  phone: [[0, 'STAND'], [0.5, 'PHONE']],
  rise: [[0, 'SIT'], [0.55, 'SIT'], [1.15, 'KNEEL'], [1.8, 'STAND']],
  cheer: [[0, 'GUARD'], [0.4, 'CHEER']],
  'give up': [[0, 'GUARD'], [0.35, 'HANDS_UP']],
  stand: [[0, 'STAND']],
  guard: [[0, 'GUARD']]
};

/** Places of hips, chest and fists that go up and down together. */
const HEIGHTS = [1, 13, 24];

/** Writes the pose of somebody at a moment into `out`. @param pace how fast they walk, in metres per second, ahead or back @param clock runs on for breathing */
export function act(what: Act, t: number, clock: number, pace: number, out: PoseRow) {
  if (what === 'angry') {
    const k = (clock * 0.28) % 1, points = smoothstep(0.55, 0.62, k) * (1 - smoothstep(0.93, 1, k));
    mix(out.fill(0), ROWS.SHAKE, 1);
    mix(out, ROWS.POINT, points);
    const shake = Math.sin(clock * 15);
    out[13] += shake * 0.05 * (1 - points);
    out[14] += shake * 0.035 + points * 0.02;
    out[10] += Math.sin(clock * 5) * 0.05;
    breathe(out, clock, 0.006);
    return out;
  }
  if (what === 'stroll') {
    // The arms swing against the legs
    mix(out.fill(0), ROWS.STAND, 1);
    const swing = Math.sin(clock * 2.3 * Math.PI * 2) * 0.16 * clamp(Math.abs(pace) / 1.5, 0, 1);
    out[14] += swing + 0.06;
    out[25] += 0.06 - swing;
    return step(out, clock, pace * 1.35, 1);
  }
  if (what === 'wave in' || what === 'wave on') {
    const on = what === 'wave on', swing = Math.sin(clock * (on ? 7.5 : 6));
    mix(out.fill(0), on ? ROWS.WAVE_ON : ROWS.WAVE_IN, 1);
    out[12] += swing * (on ? 0.3 : 0.24);
    out[13] -= Math.abs(swing) * 0.05;
    breathe(out, clock, 0.004);
    return out;
  }
  if (what === 'help') {
    mix(out.fill(0), ROWS.HELP, 1);
    const swing = Math.sin(clock * 8) * 0.2;
    out[12] += swing;
    out[23] -= swing;
    return out;
  }
  if (what === 'walk') {
    mix(out.fill(0), ROWS.GUARD, 1);
    return step(out, clock, pace, 1);
  }
  const keys = MOVES[what]!;
  let k = 0;
  while (k < keys.length - 1 && keys[k + 1][0] <= t) k++;
  mix(out.fill(0), ROWS[keys[k][1]], 1);
  if (k < keys.length - 1) mix(out, ROWS[keys[k + 1][1]], smoothstep(0, 1, (t - keys[k][0]) / (keys[k + 1][0] - keys[k][0])));
  if (what === 'guard') bounce(out, clock);
  else if (what === 'cheer') out[13] += Math.abs(Math.sin(clock * 7)) * 0.07 * smoothstep(0.3, 0.5, t);
  else breathe(out, clock, what === 'sit' ? 0.012 : 0.004);
  return out;
}

function breathe(row: PoseRow, clock: number, size: number) {
  const up = Math.sin(clock * 2.6) * size;
  for (const i of HEIGHTS) row[i] += up;
  row[7] -= up * 2;
}

/** Nobody stands still in a fight. */
function bounce(row: PoseRow, clock: number) {
  const up = Math.abs(Math.sin(clock * 5.2)) * 0.022;
  for (const i of HEIGHTS) row[i] += up;
  row[2] += Math.sin(clock * 2.6) * 0.02;
  row[14] += Math.sin(clock * 3.1) * 0.018;
  row[25] += Math.sin(clock * 3.1 + 1) * 0.022;
  row[24] += Math.sin(clock * 4.3) * 0.015;
}

/** One foot after the other, without crossing them. */
function step(row: PoseRow, clock: number, pace: number, share: number) {
  const way = clamp(pace / 1.5, -1, 1), phase = (clock * 2.3) % 1, reach = 0.15 * way * share;
  for (const [at, k] of [[18, phase], [29, (phase + 0.5) % 1]] as const) {
    // On the ground the foot goes back with it, in the air it comes ahead
    const lifted = k > 0.5, u = lifted ? (k - 0.5) * 2 : k * 2;
    row[at + 2] += lifted ? -reach + 2 * reach * smoothstep(0, 1, u) : reach - 2 * reach * u;
    if (lifted) row[at + 1] += Math.sin(u * Math.PI) * 0.055 * Math.abs(way) * share;
  }
  const up = Math.abs(Math.sin(phase * Math.PI * 2)) * 0.02;
  for (const i of HEIGHTS) row[i] += up;
  row[2] += way * 0.03;
  return row;
}
