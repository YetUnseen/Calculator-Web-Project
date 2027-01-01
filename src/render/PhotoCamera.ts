import { MathUtils, Vector3, type Matrix4, type PerspectiveCamera } from 'three';
import { clamp } from '../core/math';
import type { Turnable } from '../input/LookControls';

const TURN = 0.0055;
/** How close to the road the camera may come, in metres. */
const LOWEST = 0.22;

const ahead = new Vector3(), side = new Vector3(), middle = new Vector3();

/** What the sliders of the photo mode set. */
export interface PhotoFrame {
  /** Opening of the lens from top to bottom, in degrees. */
  lens: number;
  /** Metres by which the picture is moved to the side and up. */
  across: number;
  up: number;
  /** Degrees by which the camera is held askew. */
  tilt: number;
}

export const PHOTO_FRAME: Readonly<PhotoFrame> = { lens: 38, across: 0, up: 0, tilt: 0 };

/** The camera of the photo mode. It goes round the standing car wherever it is turned to. */
export class PhotoCamera implements Turnable {
  readonly frame: PhotoFrame = { ...PHOTO_FRAME };
  private yaw = 0;
  private pitch = 0;
  private distance = 0;

  constructor() {
    this.release();
  }

  turn(dx: number, dy: number) {
    // With a long lens the same turn moves the picture further
    const slow = clamp(this.frame.lens / 45, 0.35, 1);
    this.yaw -= dx * TURN * slow;
    this.pitch = clamp(this.pitch + dy * TURN * 0.8 * slow, -0.25, 1.5);
  }

  hold() {}

  zoom(factor: number) {
    this.distance = clamp(this.distance * factor, 1.6, 60);
  }

  /** From the front at an angle, the way cars are photographed. */
  release() {
    this.yaw = Math.PI - 0.62;
    this.pitch = 0.1;
    this.distance = 7.4;
  }

  /** @param ground where the car stands, and which way it points */
  place(camera: PerspectiveCamera, ground: Matrix4) {
    const { yaw, pitch, distance, frame } = this;
    const flat = Math.cos(pitch);
    ahead.set(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat).transformDirection(ground);
    side.set(0, 1, 0).cross(ahead).normalize();
    middle.setFromMatrixPosition(ground);
    const road = middle.y;
    middle.y += 0.62 + frame.up;
    middle.addScaledVector(side, frame.across);
    camera.position.copy(middle).addScaledVector(ahead, distance);
    camera.position.y = Math.max(camera.position.y, road + LOWEST);
    camera.up.set(0, 1, 0);
    camera.lookAt(middle);
    camera.rotateZ(MathUtils.degToRad(frame.tilt));
    // Upright screens show less to the sides, so they get a wider lens
    camera.fov = camera.aspect < 1 ? Math.min(100, MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(frame.lens) / 2) / Math.sqrt(camera.aspect)))) : frame.lens;
    camera.near = 0.15;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
