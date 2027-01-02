import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { clamp, damp, smoothstep } from '../core/math';
import type { Turnable } from '../input/LookControls';
import type { HighwayPlayer } from '../sim/player';
import type { Signal } from '../sim/types';
import type { PlayerCar } from '../vehicles/PlayerCar';
import type { Strand } from '../world/RoadNetwork';
import type { World } from '../world/World';

export const CAMERA_NAMES = ['Chase', 'Far Chase', 'Interior', 'Hood'];
export const CAMERA_INTERIOR = 2;
const CAMERA_FAR_CHASE = 1;
const CAMERA_HOOD = 3;

// On a tall phone screen a fixed vertical angle would leave a narrow slit, so the view is widened
// until at least this much of the road shows from side to side
const MIN_HORIZONTAL_FOV = 44;
const MAX_VERTICAL_FOV = 84;

export interface Seat {
  y: number;
  z: number;
  pitchDeg: number;
  fov: number;
}

/** Radians for each pixel the scene is dragged. */
const TURN = 0.0065;
/** A turned camera waits this long before it goes back behind a moving car. */
const RETURN_SECONDS = 2.2;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Places the camera for each view: behind the car, in the driver's seat or over the bonnet. The player can turn it away
 * from there, round the car or, sitting inside, like their head.
 */
export class CameraRig implements Turnable {
  shake = 0;
  /** How far the camera went since the last frame, not counting re-centring of the world. */
  readonly moved = new Vector3();
  readonly velocity = new Vector3();
  private readonly position = new Vector3();
  private readonly target = new Vector3();
  /** Where the camera would be if the player had not turned it. */
  private readonly base = new Vector3();
  private readonly baseTarget = new Vector3();
  private readonly middle = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly last = new Vector3();
  private fov = 52;
  private glance = 0;
  private time = 0;
  private lean = 0;
  /** How far the player has turned the camera, and where it is on the way there. */
  private readonly look = { yaw: 0, pitch: 0, zoom: 1, held: false, idle: 0 };
  private yaw = 0;
  private tilt = 0;
  private distance = 1;
  /** Where the right stick of a gamepad points, or null. */
  private stick: number | null = null;

  /** The road that the camera followed last, and by how much its view still differs from that of the one it follows now. */
  private along: Strand | null = null;
  private readonly fromBefore = new Vector3();
  private readonly toBefore = new Vector3();

  constructor(readonly camera: PerspectiveCamera, private readonly world: World) {}

  addShake(amount: number) {
    this.shake = Math.max(this.shake, amount);
  }

  turn(dx: number, dy: number) {
    this.look.yaw -= dx * TURN;
    this.look.pitch += dy * TURN * 0.8;
    this.look.idle = 0;
  }

  hold(on: boolean) {
    this.look.held = on;
    this.look.idle = 0;
  }

  zoom(factor: number) {
    this.look.zoom = clamp(this.look.zoom * factor, 0.62, 2.4);
  }

  release() {
    Object.assign(this.look, { yaw: 0, pitch: 0, zoom: 1, idle: 0 });
  }

  /** The direction of a gamepad's right stick: up is ahead, down looks back. Null lets go. */
  point(direction: number | null) {
    this.stick = direction;
  }

  /** Moves towards where the player turned it, and back once they have let go for a while and drive on. */
  private settle(dt: number, mode: number, speed: number, snap: boolean) {
    const { look } = this;
    const inside = mode === CAMERA_INTERIOR || mode === CAMERA_HOOD;
    if (look.held) look.idle = 0;
    else look.idle += dt;
    if (!look.held && look.idle > RETURN_SECONDS && Math.abs(speed) > 2) {
      look.yaw = wrap(look.yaw) * Math.exp(-3.2 * dt);
      look.pitch *= Math.exp(-3.2 * dt);
    }
    look.pitch = inside ? clamp(look.pitch, -0.75, 0.6) : clamp(look.pitch, -0.3, 1.05);
    // From the bonnet there is only the windscreen to see behind
    const most = mode === CAMERA_HOOD ? 1.5 : 2.5;
    if (inside) look.yaw = clamp(wrap(look.yaw), -most, most);
    const wanted = this.stick === null ? look.yaw : inside ? clamp(this.stick, -most, most) : -this.stick;
    const k = snap ? 1 : damp(this.stick === null ? 18 : 9, dt);
    this.yaw = wrap(this.yaw + wrap(wanted - this.yaw) * k);
    this.tilt += (look.pitch - this.tilt) * k;
    this.distance += (look.zoom - this.distance) * k;
  }

  /** How far the player looks to the right of the road, in radians. */
  get turned() {
    return this.yaw;
  }

  /** @param lift how far to move the picture up, as a share of the height, to leave room for controls at the bottom */
  setFrame(width: number, height: number, lift: number) {
    const { camera } = this;
    camera.aspect = width / height;
    if (lift > 0) camera.setViewOffset(width, height, 0, height * lift, width, height);
    else camera.clearViewOffset();
  }

  /** @param snap jump into place instead of gliding, after changing view or restarting */
  update(dt: number, mode: number, player: HighwayPlayer, car: PlayerCar, seat: Seat, signal: Signal, snap: boolean) {
    const { shift } = this.world;
    this.base.sub(shift);
    this.baseTarget.sub(shift);
    this.last.sub(shift);
    this.time += dt;
    const { view } = player;
    const speedShare = clamp(view.speed / Math.max(40, player.maxSpeedMs), 0, 1);
    let fov: number;
    this.up.set(0, 1, 0);
    this.settle(dt, mode, view.speed, snap);
    if (mode === CAMERA_INTERIOR) {
      fov = seat.fov * 0.86 + speedShare * 5;
      this.sit(dt, player, car, seat, signal, snap);
    } else if (mode === CAMERA_HOOD) {
      fov = 58 + speedShare * 12;
      this.rideOnBonnet(car);
    } else {
      fov = 48 + speedShare * 17;
      this.follow(dt, player, car, mode === CAMERA_FAR_CHASE, snap);
    }
    this.fov += (fov - this.fov) * (snap ? 1 : damp(4.5, dt));

    // Road noise, and the jolt of a collision
    const rumble = speedShare * speedShare * (mode === CAMERA_INTERIOR ? 0.0012 : 0.0055);
    const t = this.time;
    const jx = Math.sin(t * 31) * 0.6 + Math.sin(t * 47.3) * 0.4, jy = Math.sin(t * 37.7) * 0.6 + Math.sin(t * 58.1) * 0.4;
    const kick = this.shake * (mode === CAMERA_INTERIOR ? 0.25 : 1);
    const { camera } = this;
    camera.position.copy(this.position);
    camera.position.x += jx * rumble + (Math.random() - 0.5) * kick;
    camera.position.y += jy * rumble + (Math.random() - 0.5) * kick * 0.7;
    camera.up.copy(this.up);
    camera.lookAt(this.target);
    this.shake = this.shake > 0.002 ? this.shake * Math.exp(-6.9 * dt) : 0;
    this.applyFov(mode);
    camera.updateMatrixWorld();

    this.moved.subVectors(this.position, this.last);
    if (snap || this.moved.length() > 40) this.moved.set(0, 0, 0);
    this.last.copy(this.position);
    if (dt > 0) this.velocity.copy(this.moved).divideScalar(dt);
  }

  private applyFov(mode: number) {
    const { camera } = this;
    let { fov } = this;
    if (camera.aspect < 1) {
      const needed = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(MIN_HORIZONTAL_FOV) / 2) / camera.aspect));
      fov = clamp(needed + this.fov - 52, fov, MAX_VERTICAL_FOV);
    }
    camera.fov = fov;
    camera.near = mode === CAMERA_INTERIOR ? 0.06 : 0.3;
    camera.updateProjectionMatrix();
  }

  private sit(dt: number, { view }: HighwayPlayer, car: PlayerCar, seat: Seat, signal: Signal, snap: boolean) {
    const { eye } = car.cockpit;
    const look = clamp(view.steer * 0.1 + (signal === 1 ? 0.09 : signal === -1 ? -0.09 : 0), -0.2, 0.2);
    this.glance += (look - this.glance) * (snap ? 1 : damp(6, dt));
    // The head is pushed about by the car's movements, and looks into bends
    this.position.set(eye.x - view.roll * 0.22, eye.y + seat.y * 0.6 - view.pitch * 0.12, eye.z + seat.z + clamp(view.camSurgeZ * 0.16, -0.08, 0.08));
    const pitch = MathUtils.degToRad(seat.pitchDeg - 7) + view.pitch * 0.3 + this.tilt;
    // To look back the driver leans past the headrest, towards the middle of the car
    const back = smoothstep(1.1, 2.2, Math.abs(this.yaw));
    this.position.x -= Math.sign(eye.x) * back * 0.2;
    this.position.z -= back * 0.1;
    const yaw = this.glance + this.yaw, flat = Math.cos(pitch) * 10;
    this.target.set(this.position.x + Math.sin(yaw + 0.05 * Math.cos(this.yaw)) * flat, this.position.y + Math.sin(pitch) * 10, this.position.z - Math.cos(yaw) * flat);
    this.position.applyMatrix4(car.body);
    this.target.applyMatrix4(car.body);
    this.up.setFromMatrixColumn(car.body, 1);
  }

  private rideOnBonnet(car: PlayerCar) {
    const { lines } = car.model;
    const t = lines.body.shape.cabin[0];
    const truck = lines.body.length > lines.body.z1 - lines.body.z0 + 1;
    this.position.set(0, lines.top(t) + (truck ? 0.6 : 0.2), lines.z(t) - (truck ? 0.1 : 0.12)).applyMatrix4(car.body);
    this.target.set(Math.sin(this.yaw) * 30, lines.top(t) - 1.1 + Math.tan(this.tilt) * 30, lines.z(t) - Math.cos(this.yaw) * 30).applyMatrix4(car.body);
    this.up.setFromMatrixColumn(car.body, 1);
  }

  private follow(dt: number, { view }: HighwayPlayer, car: PlayerCar, far: boolean, snap: boolean) {
    const { shape } = car;
    const long = Math.max(0, shape.length - 4.8), high = Math.max(0, shape.height - 1.5);
    const back = (far ? 9.6 + long * 0.8 : 6.1 + long * 0.7) + view.camSurgeZ * 1.1;
    const up = far ? 2.9 + high * 1.9 : 1.95 + high * 1.55;
    // Follows where the car is going, so a slide shows from the outside
    const swing = Math.sin(view.course);
    const strand = this.world.network.current;
    this.world.toScene(strand, view.s - back, view.d * 0.985 - swing * back * 0.42, up, this.from);
    this.world.toScene(strand, view.s + 14, view.d * 0.985 + swing * 5, 0.95 + high * 0.5, this.to);
    this.from.y += view.heaveY * 0.4;
    // Another road leads another way from here: the view swings over to it without haste
    if (snap || !this.along || (this.along !== strand && this.base.distanceTo(this.from) > 15)) {
      this.fromBefore.set(0, 0, 0);
      this.toBefore.set(0, 0, 0);
    } else if (this.along !== strand) {
      // From where it would have gone on to by now
      this.fromBefore.subVectors(this.base, this.from).addScaledVector(this.velocity, dt);
      this.toBefore.subVectors(this.baseTarget, this.to).addScaledVector(this.velocity, dt);
    }
    this.along = strand;
    const fades = Math.exp(-2.2 * dt);
    this.from.add(this.fromBefore.multiplyScalar(fades));
    this.to.add(this.toBefore.multiplyScalar(fades));
    if (snap) {
      this.base.copy(this.from);
      this.baseTarget.copy(this.to);
    } else {
      // Only the sideways and vertical part lags behind; along the road the camera keeps its distance
      const f = strand.path.frame(view.s - back);
      const ax = Math.sin(f.heading), az = -Math.cos(f.heading);
      for (const [now, goal, rate] of [[this.base, this.from, 9], [this.baseTarget, this.to, 11]] as const) {
        const k = damp(rate, dt);
        const dx = goal.x - now.x, dy = goal.y - now.y, dz = goal.z - now.z;
        const along = dx * ax + dz * az;
        now.x += along * ax + (dx - along * ax) * k;
        now.z += along * az + (dz - along * az) * k;
        now.y += dy * k;
      }
    }
    // Leans a little into bends
    const lean = clamp(strand.path.bank(view.s) * 0.5 - view.steer * 0.012, -0.05, 0.05);
    this.lean += (lean - this.lean) * (snap ? 1 : damp(3, dt));
    const f = strand.path.frame(view.s);
    this.up.set(Math.cos(f.heading) * this.lean, 1, Math.sin(f.heading) * this.lean).normalize();
    this.circle(car, f.heading, f.slope);
  }

  /** Takes the camera from its place behind the car to where the player turned it. */
  private circle(car: PlayerCar, heading: number, slope: number) {
    const { shape } = car;
    this.position.copy(this.base);
    this.target.copy(this.baseTarget);
    const away = Math.max(Math.abs(this.yaw), Math.abs(this.tilt) * 1.5, Math.abs(Math.log(this.distance)));
    if (away < 1e-4) return;
    const middle = this.middle.setFromMatrixPosition(car.ground);
    middle.y += shape.height * 0.5;
    const sin = Math.sin(heading), cos = -Math.cos(heading);
    const dx = this.base.x - middle.x, dz = this.base.z - middle.z;
    const along = dx * sin + dz * cos, across = dx * -cos + dz * sin;
    const up = this.base.y - middle.y - along * slope;
    const flat = Math.hypot(along, across);
    const reach = Math.max(Math.hypot(flat, up) * this.distance, shape.length * 0.5 + 1.1);
    const turn = Math.atan2(across, along) + this.yaw;
    // Never below the bumpers, where the road would be in the way
    const height = clamp(Math.atan2(up, flat) + this.tilt, Math.atan2(0.45 - shape.height * 0.5, reach), 1.35);
    const out = Math.cos(height) * reach;
    const a = Math.cos(turn) * out, b = Math.sin(turn) * out;
    this.position.set(middle.x + a * sin - b * cos, middle.y + Math.sin(height) * reach + a * slope, middle.z + a * cos + b * sin);
    // A long car is looked at in its middle, a turned camera looks at the car instead of the road ahead
    this.target.lerp(middle, smoothstep(0, 0.5, away));
  }
}
