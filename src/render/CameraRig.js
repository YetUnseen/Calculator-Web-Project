import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';

export const CAMERA_NAMES = ['Chase', 'Far Chase', 'Interior', 'Hood'];
export const CAMERA_INTERIOR = 2;
const CAMERA_FAR_CHASE = 1;
const CAMERA_HOOD = 3;

// On a tall phone screen a fixed vertical angle would leave a narrow slit, so the view is
// widened until at least this much of the road shows from side to side
const MIN_HORIZONTAL_FOV = 44;
const MAX_VERTICAL_FOV = 84;

const toRadians = THREE.MathUtils.degToRad;

/** Places the camera for each view: behind the car, in the driver's seat or on the hood. */
export class CameraRig {
  constructor(camera, env) {
    this.camera = camera;
    this.env = env;
    this.shake = 0;
    this._position = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._from = {};
    this._to = {};
    this._fov = 58;
    this._appliedFov = 0;
    this._glance = 0;
  }

  addShake(amount) {
    this.shake = Math.max(this.shake, amount);
  }

  /**
   * @param {number} lift how far to move the picture up, as a share of the height, to leave room
   *   for controls at the bottom
   */
  setFrame(width, height, lift) {
    const { camera } = this;
    camera.aspect = width / height;
    if (lift > 0) camera.setViewOffset(width, height, 0, height * lift, width, height);
    else camera.clearViewOffset();
    this._appliedFov = 0;
  }

  setViewDistance(distance) {
    this.camera.far = distance;
    this._appliedFov = 0;
  }

  /**
   * @param {boolean} snap jump into place instead of gliding, after changing view or restarting
   */
  update(dt, mode, player, car, cockpit, seat, signal, snap) {
    const speedFrac = clamp(player.view.speed / Math.max(40, player.maxSpeedMs), 0, 1);
    let fov;
    if (mode === CAMERA_INTERIOR) {
      fov = seat.fov + speedFrac * 6;
      this._sitInside(dt, player.view, car, cockpit.eye, seat, signal, snap);
    } else if (mode === CAMERA_HOOD) {
      fov = 62 + speedFrac * 9;
      this._rideOnHood(player.view, car.spec);
    } else {
      fov = 58 + speedFrac * 10;
      this._followBehind(dt, player.view, car.spec, mode === CAMERA_FAR_CHASE, snap);
    }
    this._fov += (fov - this._fov) * (snap ? 1 : damp(6.3, dt));
    this._applyFov();

    const { x, y, z } = this._position;
    this.camera.position.set(
      x + (Math.random() - 0.5) * this.shake,
      y + (Math.random() - 0.5) * this.shake * 0.7,
      z
    );
    this.camera.lookAt(this._target);
    this.shake = this.shake > 0.002 ? this.shake * Math.exp(-6.9 * dt) : 0;
  }

  _applyFov() {
    const { camera } = this;
    let fov = this._fov;
    const { aspect } = camera;
    if (aspect < 1) {
      const needed = 2 * Math.atan(Math.tan(toRadians(MIN_HORIZONTAL_FOV) / 2) / aspect);
      fov = clamp(THREE.MathUtils.radToDeg(needed) + this._fov - 58, fov, MAX_VERTICAL_FOV);
    }
    if (Math.abs(fov - this._appliedFov) < 0.02) return;
    this._appliedFov = fov;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  _sitInside(dt, view, car, eye, seat, signal, snap) {
    const z = eye.z + seat.z;
    const lookDistance = Math.abs(z - eye.lookZ);
    const glance = clamp(view.steer * 0.055 + (signal === 1 ? 0.085 : signal === -1 ? -0.045 : 0), -0.10, 0.13);
    this._glance += (glance - this._glance) * (snap ? 1 : damp(8, dt));
    car.group.updateMatrixWorld(true);
    this._position.set(
      eye.x - view.roll * 0.25,
      eye.y + seat.y - view.pitch * 0.14,
      z + view.camSurgeZ * 0.22
    );
    this._target.set(
      eye.x + Math.tan(this._glance) * lookDistance,
      eye.lookY + seat.y + Math.tan(toRadians(seat.pitchDeg)) * lookDistance + view.pitch * 0.35,
      eye.lookZ
    );
    car.group.localToWorld(this._position);
    car.group.localToWorld(this._target);
  }

  _rideOnHood(view, spec) {
    const isTruck = spec.id === 'big_rig';
    const ahead = isTruck ? spec.length * 0.5 - 1.55 : spec.length * 0.18;
    const height = isTruck
      ? spec.clearance + 1.95
      : Math.max(1.14, spec.clearance + (spec.height - spec.clearance) * 0.48 + 0.32);
    const from = this.env.project(view.s + ahead, view.d, this._from, height);
    this._position.set(from.x, from.y + view.heaveY * 0.75, from.z);
    const to = this.env.project(view.s + 54, view.d + Math.sin(view.yawRel) * 35, this._to, isTruck ? 1.55 : 1.04);
    this._target.set(to.x, to.y, to.z);
  }

  _followBehind(dt, view, spec, far, snap) {
    const extraLength = Math.max(0, spec.length - 4.8);
    const extraHeight = Math.max(0, spec.height - 1.5);
    const back = (far ? 10.2 + extraLength * 0.80 : 7 + extraLength * 0.68) + view.camSurgeZ * 1.15;
    const height = far ? 3.55 + extraHeight * 1.12 : 2.55 + extraHeight * 1.05;
    // Follows where the car is going, so a slide shows from the outside
    const swing = Math.sin(view.course);

    const from = this.env.project(view.s - back, view.d * 0.97 - swing * back * 0.44, this._from, height);
    const to = this.env.project(view.s + 38, view.d * 0.95 + swing * 9.5, this._to, 1.15 + extraHeight * 0.45);
    const k = snap ? 1 : damp(10.9, dt);
    const { _position: position, _target: target } = this;
    position.x += (from.x - position.x) * k;
    position.y += (from.y + view.heaveY * 0.45 - position.y) * k;
    position.z += (from.z - position.z) * k;
    target.x += (to.x - target.x) * k;
    target.y += (to.y - target.y) * k;
    target.z += (to.z - target.z) * k;
  }
}
