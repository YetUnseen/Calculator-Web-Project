import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import { BONE, type Bone } from './CabinBuilder';
import type { Rim } from './wheel';

/** From shoulder to elbow, from elbow to wrist, and how far the two reach. */
export const UPPER = 0.31;
const LOWER = 0.275, REACHES = (UPPER + LOWER) * 0.985;
/** Where the hands hold the wheel: this far from its top on either side. */
const GRIP = 1.44;
/** How far the hands go with the wheel: the more it turns, the more they let it slide through. */
const SLIDE = 1.3;
/** Seconds to get from the wheel to the gear lever, and how long the hand stays there. */
const REACH = 0.2, STAY = 0.24;

/**
 * The right wrist in the space of its hand. A hand's space begins in the middle of what it holds: x is where the back of
 * the hand is, y runs along the rim to the thumb's side, z back to the driver. For the left hand x is turned round.
 */
export const WRIST = new Vector3(0.03, -0.014, 0.098);

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
const wrist = new Vector3(), elbow = new Vector3(), shoulder = new Vector3(), way = new Vector3(), side = new Vector3();
const place = new Matrix4(), from = new Vector3(), to = new Vector3(), turnA = new Quaternion(), turnB = new Quaternion(), size = new Vector3();

/** A space at `at` whose z points to `end`. */
function aim(out: Matrix4, at: Vector3, end: Vector3) {
  Z.subVectors(end, at).normalize();
  X.crossVectors(UP, Z).normalize();
  Y.crossVectors(Z, X);
  return out.makeBasis(X, Y, Z).setPosition(at);
}

const HANDS = [
  { side: -1, hand: BONE.leftHand, arm: BONE.leftArm, upper: BONE.leftShoulder },
  { side: 1, hand: BONE.rightHand, arm: BONE.rightArm, upper: BONE.rightShoulder }
] as const;

/** The driver's arms: the hands on the rim, or the right one on the gear lever, and the elbows where they have to be for that. */
export class Arms {
  /** Whether there is a stick to hold. */
  private stick = false;
  /** How the right hand lies on the gear lever's knob, in the lever's space. */
  private readonly onKnob = new Matrix4();
  private reach = 0;
  private stay = 0;
  private gear: number | null = null;

  private readonly rim: Rim;
  private readonly eye: Vector3;

  /** @param knob how high the knob of the gear lever is over its pivot */
  constructor(rim: Rim, eye: Vector3, knob: number) {
    this.rim = rim;
    this.eye = eye;
    X.set(0.3, 0.95, 0.06).normalize();
    Z.set(0.1, 0, 1).addScaledVector(X, -X.dot(Z)).normalize();
    this.onKnob.makeBasis(X, Y.crossVectors(Z, X), Z).setPosition(0, knob + 0.004, 0);
  }

  /** With a stick the hand has something to do. */
  setStick(there: boolean) {
    this.stick = there;
    this.stay = this.reach = 0;
    this.gear = null;
  }

  /** How far the lever is moved over to a gear: across and along the car, in radians. */
  private gate(gear: number): readonly [number, number] {
    if (gear === 0) return [0, 0];
    const column = gear < 0 ? 2 : Math.floor((gear - 1) / 2) - 1;
    return [column * 0.11, gear < 0 ? 0.17 : gear % 2 ? -0.17 : 0.17];
  }

  private readonly lean: [number, number] = [0, 0];

  /**
   * Moves the gear lever, and the right hand to it when another gear is wanted.
   * @param gear -1 for reverse, 0 for none @param byHand whether the lever waits for the hand @param pivot where the lever turns
   */
  shift(dt: number, gear: number, byHand: boolean, lever: Matrix4, pivot: Vector3) {
    if (!this.stick) return;
    if (this.gear === null) [this.lean[0], this.lean[1]] = this.gate(gear);
    else if (gear !== this.gear && byHand) this.stay = STAY;
    this.gear = gear;
    const wanted = this.stay > 0 ? 1 : 0;
    this.reach = clamp(this.reach + clamp(wanted - this.reach, -dt / (REACH * 1.5), dt / REACH), 0, 1);
    // It only moves once the hand is there
    if (this.reach > 0.94 || !byHand) {
      this.stay = Math.max(0, this.stay - dt);
      const gate = this.gate(gear), k = Math.min(1, dt * 16);
      this.lean[0] += (gate[0] - this.lean[0]) * k;
      this.lean[1] += (gate[1] - this.lean[1]) * k;
    }
    X.set(1, 0, 0);
    lever.makeRotationAxis(X, this.lean[1]).premultiply(place.makeRotationAxis(Z.set(0, 0, 1), -this.lean[0])).setPosition(pivot);
  }

  /** @param angle how far the wheel is turned, to the left */
  pose(bones: Matrix4[], angle: number) {
    const { rim, eye } = this;
    const slide = rim.whole ? angle - SLIDE * Math.tanh(angle / SLIDE) : 0;
    for (const { side: s, hand, arm, upper } of HANDS) {
      const a = s * GRIP + slide, [x, y] = rim.at(a), [ox, oy] = rim.out(a), held = bones[hand as Bone];
      held.makeBasis(X.set(s * ox, s * oy, 0), Y.set(-s * oy, s * ox, 0), Z.set(0, 0, 1)).setPosition(x, y, 0).premultiply(bones[BONE.wheel]);
      if (s > 0 && this.reach > 0) {
        // On its way to the gear lever, in a slight curve
        const t = smoothstep(0, 1, this.reach);
        held.decompose(from, turnA, size);
        place.multiplyMatrices(bones[BONE.lever], this.onKnob).decompose(to, turnB, size);
        from.lerp(to, t);
        from.y += 0.045 * Math.sin(t * Math.PI);
        from.z += 0.05 * Math.sin(t * Math.PI);
        held.compose(from, turnA.slerp(turnB, t), ONE);
      }
      wrist.copy(WRIST).setX(s * WRIST.x).applyMatrix4(held);
      shoulder.set(eye.x + s * 0.185, eye.y - 0.265, eye.z + 0.07);
      // Who reaches far leans over with the shoulder; the elbow hangs down and out
      way.subVectors(wrist, shoulder);
      let far = way.length();
      way.divideScalar(far);
      if (far > REACHES) {
        shoulder.addScaledVector(way, far - REACHES);
        far = REACHES;
      }
      const along = (UPPER * UPPER - LOWER * LOWER + far * far) / (2 * far), high = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
      side.set(s * 0.5, -1, 0).addScaledVector(way, -side.dot(way)).normalize();
      elbow.copy(shoulder).addScaledVector(way, along).addScaledVector(side, high);
      aim(bones[arm as Bone], wrist, elbow);
      aim(bones[upper as Bone], elbow, shoulder);
    }
  }
}
