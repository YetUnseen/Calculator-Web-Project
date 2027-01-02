import { Matrix4, Quaternion, Vector3 } from 'three';

/** The bones of a person, in the order that data/person.bin counts them. Same joints as in tools/person/person.py. */
export const BONES = ['hips', 'chest', 'head', 'armR', 'foreR', 'armL', 'foreL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL', 'halfR', 'swingR', 'halfL', 'swingL'] as const;

/**
 * How somebody stands, in metres and radians. Seen from the person: `x` to their right, `y` up from the ground, `f` ahead.
 * Arms and legs bend by themselves, so that fists and feet are where they are wanted.
 */
export interface Pose {
  hips: Spot; hipTurn: number; hipLean: number; hipRoll: number;
  turn: number; lean: number; roll: number;
  look: number; nod: number; tilt: number;
  fistR: Spot; elbowR: Spot; fistL: Spot; elbowL: Spot;
  footR: Spot; toeR: number; heelR: number; footL: Spot; toeL: number; heelL: number;
}
/** To the right, up, and ahead. */
export type Spot = readonly [x: number, y: number, f: number];

/** As one row of numbers, which are easy to mix. */
export type PoseRow = Float32Array;
export const POSE_SIZE = 34;

export function rowOf(p: Pose): PoseRow {
  return Float32Array.of(
    ...p.hips, p.hipTurn, p.hipLean, p.hipRoll, p.turn, p.lean, p.roll, p.look, p.nod, p.tilt,
    ...p.fistR, ...p.elbowR, ...p.footR, p.toeR, p.heelR, ...p.fistL, ...p.elbowL, ...p.footL, p.toeL, p.heelL
  );
}

/** Moves `row` towards `to` by a share of the way. */
export function mix(row: PoseRow, to: PoseRow, share: number) {
  for (let i = 0; i < POSE_SIZE; i++) row[i] += (to[i] - row[i]) * share;
  return row;
}

/** Where the numbers of the right arm and leg begin, and those of the left. */
const SIDE_R = 12, SIDE_L = 23;
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const HIPS = V(0, 0.95, 0), CHEST = V(0, 1.12, 0), NECK = V(0, 1.5, 0.02);
const SHOULDER = V(0.19, 1.43, 0.015), ELBOW = V(0.388, 1.232, 0.015), WRIST = V(0.568, 1.052, 0);
const THIGH = V(0.092, 0.9, 0), KNEE = V(0.108, 0.49, -0.008), ANKLE = V(0.116, 0.085, 0.02);

const mirrored = (v: Vector3, side: number) => V(v.x * side, v.y, v.z);

/** An arm or a leg as it was made: where its two bones begin, how long they are, and which way they are turned. */
function limb(from: Vector3, joint: Vector3, end: Vector3, back: number, side: number) {
  const a = mirrored(from, side), b = mirrored(joint, side), c = mirrored(end, side), pole = V(0, 0, back);
  const frame = (p: Vector3, q: Vector3) => {
    const along = q.clone().sub(p).normalize(), hinge = pole.clone().cross(along).normalize();
    return new Matrix4().makeBasis(along, hinge, along.clone().cross(hinge)).transpose();
  };
  return { from: a, joint: b, upper: a.distanceTo(b), lower: b.distanceTo(c), upperFrame: frame(a, b), lowerFrame: frame(b, c) };
}
const ARMS = { R: limb(SHOULDER, ELBOW, WRIST, 1, 1), L: limb(SHOULDER, ELBOW, WRIST, 1, -1) };
const LEGS = { R: limb(THIGH, KNEE, ANKLE, -1, 1), L: limb(THIGH, KNEE, ANKLE, -1, -1) };
const FEET = { R: mirrored(ANKLE, 1), L: mirrored(ANKLE, -1) };

const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const q = new Quaternion(), q2 = new Quaternion(), start = V(0, 0, 0), target = V(0, 0, 0), axis = V(0, 0, 0), pole = V(0, 0, 0);
const along = V(0, 0, 0), hinge = V(0, 0, 0), third = V(0, 0, 0), elbow = V(0, 0, 0), turned = new Matrix4();

/** Turned to the left by `turn`, leaning ahead by `lean`, and tipping to the right by `roll`. */
function angles(turn: number, lean: number, roll: number, out: Quaternion) {
  out.setFromAxisAngle(Y, turn).multiply(q2.setFromAxisAngle(X, -lean)).multiply(q2.setFromAxisAngle(Z, -roll));
  return out;
}

/** A bone that turns about `pivot` of its parent. */
function hang(out: Matrix4, parent: Matrix4, pivot: Vector3, turn: Quaternion) {
  turned.makeRotationFromQuaternion(turn).setPosition(pivot);
  out.multiplyMatrices(parent, turned);
  return out.multiply(turned.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

function point(bone: Matrix4, from: Vector3, way: Vector3, frame: Matrix4, made: Vector3) {
  bone.makeBasis(way, hinge, third.crossVectors(way, hinge)).multiply(frame).setPosition(from);
  bone.multiply(turned.makeTranslation(-made.x, -made.y, -made.z));
}

/** Bends an arm or a leg so that it reaches for `target`, its joint pointing towards `pole`. `give` is how far a shoulder goes up and down with its arm. */
function reach(upper: Matrix4, lower: Matrix4, made: (typeof ARMS)['R'], parent: Matrix4, give = 0) {
  start.copy(made.from).applyMatrix4(parent);
  if (give) start.y += give * axis.subVectors(target, start).normalize().y;
  axis.subVectors(target, start);
  const most = (made.upper + made.lower) * 0.998, distance = Math.min(Math.max(axis.length(), 0.12), most);
  axis.normalize();
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  hinge.crossVectors(pole, axis).normalize();
  const a = (distance * distance + made.upper ** 2 - made.lower ** 2) / (2 * distance), out = Math.sqrt(Math.max(0, made.upper ** 2 - a * a));
  elbow.copy(start).addScaledVector(axis, a).addScaledVector(pole, out);
  point(upper, start, along.subVectors(elbow, start).normalize(), made.upperFrame, made.from);
  target.copy(start).addScaledVector(axis, distance);
  point(lower, elbow, along.subVectors(target, elbow).normalize(), made.lowerFrame, made.joint);
}

const held = new Quaternion(), swung = new Quaternion(), way = V(0, 0, 0);

/** The two steps between the chest and an upper arm that `reach` has just placed: half as far round as the arm, and all the way but without its turn about itself. */
function shoulder(half: Matrix4, swing: Matrix4, upper: Matrix4, chest: Matrix4, made: (typeof ARMS)['R']) {
  held.setFromRotationMatrix(chest);
  way.subVectors(made.joint, made.from).normalize();
  along.copy(way).transformDirection(upper);
  swung.setFromUnitVectors(way.applyQuaternion(held), along).multiply(held);
  start.copy(made.from).applyMatrix4(upper);
  for (const [bone, turn] of [[swing, swung], [half, held.slerp(swung, 0.5)]] as const) {
    bone.makeRotationFromQuaternion(turn).setPosition(start).multiply(turned.makeTranslation(-made.from.x, -made.from.y, -made.from.z));
  }
}

/** Works out where every bone is, in the person's own space: x to the right, y up, ahead is -z. `flip` swaps left and right. */
export function solve(row: PoseRow, flip: boolean, bones: Matrix4[]) {
  const s = flip ? -1 : 1, [hips, chest, head, armR, foreR, armL, foreL, thighR, shinR, footR, thighL, shinL, footL, halfR, swingR, halfL, swingL] = bones;
  turned.makeRotationFromQuaternion(angles(-row[3] * s, row[4], row[5] * s, q)).setPosition(row[0] * s, row[1], -row[2]);
  hips.copy(turned).multiply(turned.makeTranslation(-HIPS.x, -HIPS.y, -HIPS.z));
  hang(chest, hips, CHEST, angles(-row[6] * s, row[7], row[8] * s, q));
  hang(head, chest, NECK, angles(-row[9] * s, row[10], row[11] * s, q));
  for (const right of [true, false]) {
    // Whoever is flipped does with the left what the row says for the right
    const k = (flip ? !right : right) ? SIDE_R : SIDE_L, arm = right ? ARMS.R : ARMS.L, leg = right ? LEGS.R : LEGS.L;
    target.set(row[k] * s, row[k + 1], -row[k + 2]);
    pole.set(row[k + 3] * s, row[k + 4], -row[k + 5]);
    reach(right ? armR : armL, right ? foreR : foreL, arm, chest, 0.03);
    shoulder(right ? halfR : halfL, right ? swingR : swingL, right ? armR : armL, chest, arm);
    const toe = -row[k + 9] * s, foot = right ? footR : footL, ankle = right ? FEET.R : FEET.L;
    target.set(row[k + 6] * s, row[k + 7], -row[k + 8]);
    pole.set(Math.sin(-toe) * 1.1, 0, -Math.cos(toe));
    reach(right ? thighR : thighL, right ? shinR : shinL, leg, hips);
    foot.makeRotationFromQuaternion(angles(toe, row[k + 10], 0, q)).setPosition(target);
    foot.multiply(turned.makeTranslation(-ankle.x, -ankle.y, -ankle.z));
  }
}
