import { clamp, lerp } from '../core/math';
import { DRIVE_MODE_TUNING, type DriveModeTuning } from '../data/driveModes';
import type { CarSpecs } from './types';

/** The motion that the chassis moves. The player's car is one. */
export interface DrivenBody {
  s: number;
  d: number;
  speed: number;
  yawRel: number;
  yawRate: number;
  distanceMeters: number;
}

const GRAVITY = 9.81;
/** No blow makes a car spin faster than this, in radians a second. */
const FASTEST_SPIN = 9;
const SUBSTEPS = 4;

// Tyre: force rises with the slip angle, peaks at about 7 degrees and then fades
const TYRE_SHAPE = 1.35;
const TYRE_STIFFNESS = 19;
const PEAK_SLIP = Math.tan(Math.PI / 2 / TYRE_SHAPE) / TYRE_STIFFNESS;
/** Tyres grip harder along the car than across it. */
const LENGTHWISE_GRIP = 1.13;
const BASE_GRIP = 1.1;
/** Grip a wheel loses per doubling of its load. */
const LOAD_SENSITIVITY = 0.08;
const SHOULDER_GRIP = 0.84;
const LOCKED_WHEEL_GRIP = 0.72;

// The road's bends are far tighter than a real motorway's, so the tyres feel only part of them.
// At full strength, a bend that the traffic takes easily would throw a fast car off the road.
const BEND_STRENGTH = 0.45;

// With the keys released the car runs wide in a bend by this many seconds of turning, so bends
// have to be steered through
const RUN_WIDE = 0.14;

// Below this speed (m/s) slip angles stop making sense and the car simply follows its wheels
const ROLLING_SPEED = 3;
const SLIDING_SPEED = 7;

const MAX_STEER_ANGLE = 0.55;

// Handbrake: a locked tyre keeps this much of its hold across the car. A real one would keep almost
// none, and the car would be backwards before a key could be let go
const LOCKED_HOLD = 0.12;
/** Slide angles the stability control allows while the lever is up, in town and at motorway speed. */
const HANDBRAKE_SLIDE = [0.62, 0.26];
/** Seconds the stability control takes to come back after the lever goes down, and while power keeps the slide going. */
const SLIDE_MEMORY = 0.9;
const DRIFT_MEMORY = 2.6;
/** How much harder than usual the driver turns in with the lever up. */
const HANDBRAKE_TURN = 1.2;

function tyreForce(slip: number) {
  return Math.sin(TYRE_SHAPE * Math.atan(TYRE_STIFFNESS * slip));
}

/** The slip angle that gives this share (-1..1) of a tyre's grip. */
function slipForForce(share: number) {
  const s = clamp(share, -0.985, 0.985);
  return Math.tan(Math.asin(s) / TYRE_SHAPE) / TYRE_STIFFNESS;
}

/**
 * The car's body on four tyres. Every force that moves the car goes through the tyres, and each
 * tyre can only give what its load, the surface and its other work leave over.
 *
 * Positive is right for sideways movement, steering and turning, and forward for speed.
 */
export class Chassis {
  shoulderWheels: number;
  lockup: number;
  wheelspin: number;
  saturation: number;
  _leanSpeed: number;
  _squatSpeed: number;
  lean: number;
  squat: number;
  /** How much of the stability control the handbrake has switched off, 0 to 1. */
  loose: number;
  accelY: number;
  accelX: number;
  wheelAngle: number;
  slideSpeed: number;
  _frontRoll: number;
  _damping: number;
  _springRate: number;
  rollStiffness: number;
  steerResponse: number;
  gripMult: number;
  slipLoss: number;
  stiffness: number;
  slideAngle: number;
  downforce: number;
  yawInertia: number;
  rearDrive: number;
  height: number;
  track: number;
  toRear: number;
  toFront: number;
  wheelbase: number;
  mass: number;
  _loads: number[];
  _specs: CarSpecs;
  _mode: DriveModeTuning;
  controls: {
    steer: number; // -1..1, what the driver asks for
    steering: boolean; // whether a steering key is held
    drive: number; // m/s^2 the engine asks of the driven wheels, negative in reverse or when engine braking
    brake: number; // m/s^2 the brakes ask for, never negative
    resist: number; // m/s^2 of rolling and air resistance
    grade: number; // m/s^2 from the slope of the road
    gust: number; // m/s^2 sideways from other vehicles' air
    locked: boolean; // wheels locked after a crash
    handbrake: number; // 0..1, how hard the lever is pulled: 1 locks the rear wheels
  };

  constructor() {
    this.controls = {
      steer: 0, // -1..1, what the driver asks for
      steering: false, // whether a steering key is held
      drive: 0, // m/s^2 the engine asks of the driven wheels, negative in reverse or when engine braking
      brake: 0, // m/s^2 the brakes ask for, never negative
      resist: 0, // m/s^2 of rolling and air resistance
      grade: 0, // m/s^2 from the slope of the road
      gust: 0, // m/s^2 sideways from other vehicles' air
      locked: false, // wheels locked after a crash
      handbrake: 0 // 0..1, how hard the lever is pulled: 1 locks the rear wheels
    };
    this._loads = [0, 0, 0, 0];
    this._mode = DRIVE_MODE_TUNING.NORMAL;
    this.reset();
  }

  /** @param {object} specs from HighwayEconomy.getCarSpecs() */
  setSpecs(specs: CarSpecs, length: number, width: number) {
    const { chassis } = specs;
    this._specs = specs;
    this.mass = chassis.mass * specs.massMult;
    this.wheelbase = clamp(length * 0.60, 2.45, 5.6);
    this.toFront = this.wheelbase * (1 - chassis.frontWeight);
    this.toRear = this.wheelbase * chassis.frontWeight;
    this.track = width * 0.84;
    this.height = chassis.centerOfGravity;
    this.rearDrive = chassis.rearDrive;
    this.yawInertia = this.mass * this.toFront * this.toRear * 1.05;
    this.downforce = (chassis.downforce + specs.aeroLevel * 0.10) * GRAVITY / 10000;
    this.slideAngle = chassis.slideAngle;
    this.stiffness = chassis.stiffness;
    // Sideways grip lost by a wheel that spins or locks: cars built to slide let go more easily
    this.slipLoss = 0.2 + chassis.slideAngle * 1.6;
    this.gripMult = specs.gripMult;
    this.steerResponse = specs.steerResponseMult;
    this.rollStiffness = specs.rollStiffness;
    this._springRate = lerp(9.5, 19, chassis.stiffness);
    this._damping = lerp(0.55, 0.85, chassis.stiffness);
    // A stiffer front axle gives up a little earlier than the rear, which keeps road cars stable
    this._frontRoll = this.rearDrive === 0 ? 0.62 : 0.56;
  }

  /** What the drive mode changes, compared with the car as it is sold. */
  setMode(mode: DriveModeTuning) {
    const { chassis, gripMult, steerResponseMult } = this._specs;
    this._mode = mode;
    this.rearDrive = mode.rearOnly && chassis.rearDrive > 0 ? 1 : chassis.rearDrive;
    this.slideAngle = chassis.slideAngle * mode.slide;
    this.gripMult = gripMult * mode.grip;
    this.steerResponse = steerResponseMult * mode.steering;
    this._springRate = lerp(9.5, 19, chassis.stiffness) * Math.sqrt(mode.springs);
  }

  reset() {
    this.slideSpeed = 0; // sideways speed of the body, m/s
    this.wheelAngle = 0;
    this.accelX = 0; // m/s^2 felt in the car
    this.accelY = 0;
    // Weight moving over the suspension, as the acceleration it currently answers to
    this.squat = 0;
    this.lean = 0;
    this._squatSpeed = 0;
    this._leanSpeed = 0;
    this.saturation = 0; // how close the hardest-working tyre is to its peak, 1 is at it
    this.wheelspin = 0;
    this.lockup = 0;
    this.shoulderWheels = 0;
    this.loose = 0;
  }

  /** Acceleration in m/s^2 the driven wheels can pass on from standstill. */
  launchLimit(surfaceGrip: number) {
    const grip = BASE_GRIP * LENGTHWISE_GRIP * this.gripMult * surfaceGrip;
    const shift = grip * this.height / this.wheelbase;
    if (this.rearDrive === 0) return grip * GRAVITY * (this.toRear / this.wheelbase) / (1 + shift);
    if (this.rearDrive === 1) return grip * GRAVITY * (this.toFront / this.wheelbase) / (1 - shift);
    return grip * GRAVITY;
  }

  /** A blow, as changes in speed along the road, across it, and in turning speed. */
  push(car: DrivenBody, along: number, across: number, turn: number) {
    const cos = Math.cos(car.yawRel);
    const sin = Math.sin(car.yawRel);
    car.speed += along * cos + across * sin;
    this.slideSpeed += across * cos - along * sin;
    car.yawRate = clamp(car.yawRate + turn, -FASTEST_SPIN, FASTEST_SPIN);
  }

  /** Sideways speed over the road, m/s. */
  acrossSpeed(car: DrivenBody) {
    return car.speed * Math.sin(car.yawRel) + this.slideSpeed * Math.cos(car.yawRel);
  }

  /**
   * Moves `car` (its s, d, speed, yawRel and yawRate).
   * @param {number} surfaceGrip 1 on a dry road
   * @param {number} brakeControl how much of the tyres' grip the brakes can use
   * @param {{ curvature: number, bank: number, left: number, right: number }} road where the shoulders begin
   */
  advance(dt: number, car: DrivenBody, surfaceGrip: number, brakeControl: number, road: { curvature: number; bank: number; left: number; right: number; }) {
    const h = dt / SUBSTEPS;
    this.saturation = 0;
    this.wheelspin = 0;
    this.lockup = 0;
    for (let i = 0; i < SUBSTEPS; i++) this._substep(h, car, surfaceGrip, brakeControl, road);
  }

  _substep(h: number, car: DrivenBody, surfaceGrip: number, brakeControl: number, road: { curvature: number; bank: number; left: number; right: number; }) {
    const { controls, mass, toFront, toRear, wheelbase, _loads: loads } = this;
    const v = car.speed;
    const absV = Math.abs(v);
    const bend = road.curvature * BEND_STRENGTH * v;

    this._loadWheels(v);
    const frontLoad = loads[0] + loads[1];
    const grip = BASE_GRIP * this.gripMult * surfaceGrip;
    const sliding = clamp((v - ROLLING_SPEED) / (SLIDING_SPEED - ROLLING_SPEED), 0, 1);

    const turnRate = this._wantedTurnRate(car, v, bend, grip * (frontLoad / (mass * GRAVITY * toRear / wheelbase)));
    this._steer(h, car, v, turnRate, grip * frontLoad, road.bank, sliding);

    // Slip angles of the axles
    const rollingV = Math.max(absV, 4);
    const steered = this.wheelAngle;
    const frontSlip = steered - Math.atan2(this.slideSpeed + toFront * car.yawRate, rollingV);
    const rearSlip = -Math.atan2(this.slideSpeed - toRear * car.yawRate, rollingV);
    const frontShare = tyreForce(frontSlip);
    const rearShare = tyreForce(rearSlip);

    const direction = v < 0 ? -1 : 1;
    const handbrake = controls.handbrake;
    const powered = controls.steering && controls.drive * this.rearDrive > 1.5;
    this.loose = Math.max(handbrake, this._mode.loose, this.loose - h / (powered ? DRIFT_MEMORY : SLIDE_MEMORY));
    const totalLoad = frontLoad + loads[2] + loads[3];
    const halfTrack = this.track / 2;
    let frontX = 0;
    let frontY = 0;
    let rearX = 0;
    let rearY = 0;
    let twist = 0;
    let onShoulder = 0;

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const side = i % 2 === 0 ? -1 : 1;
      const load = loads[i];
      const wheelD = car.d + side * halfTrack;
      let surface = grip;
      if (wheelD < road.left || wheelD > road.right) {
        surface *= SHOULDER_GRIP;
        onShoulder++;
      }
      surface *= 1 - LOAD_SENSITIVITY * (load * 4 / (mass * GRAVITY) - 1);
      const available = Math.max(1, surface * load);

      let along;
      let across;
      if (controls.locked) {
        // Locked wheels only drag against the way the car is sliding
        const slideX = v - side * halfTrack * car.yawRate;
        const slideY = this.slideSpeed + (isFront ? toFront : -toRear) * car.yawRate;
        const slide = Math.max(0.6, Math.hypot(slideX, slideY));
        along = -LOCKED_WHEEL_GRIP * available * slideX / slide;
        across = -LOCKED_WHEEL_GRIP * available * slideY / slide;
      } else {
        const share = isFront ? frontShare : rearShare;
        const limit = available * LENGTHWISE_GRIP;
        const driven = controls.drive * mass * (isFront ? 1 - this.rearDrive : this.rearDrive) / 2;
        const braked = -direction * controls.brake * mass * (load / totalLoad);
        const wanted = driven + braked;
        const free = Math.sqrt(1 - 0.5 * share * share) * (controls.brake > 0 ? brakeControl : 1);
        const cap = limit * Math.min(free, 1.12);
        along = clamp(wanted, -cap, cap);
        let left = 1;
        const excess = Math.abs(wanted) / cap - 1;
        if (excess > 0) {
          if (controls.brake > 0) this.lockup = Math.max(this.lockup, Math.min(1, excess * 2));
          else this.wheelspin = Math.max(this.wheelspin, Math.min(1, excess));
          left = 1 - this.slipLoss * Math.min(1, excess);
        }
        const used = Math.min(0.94, Math.abs(along) / limit);
        across = available * share * Math.sqrt(1 - used * used) * left * (isFront ? 1 : this._mode.rearHold);
        if (handbrake > 0 && !isFront) {
          // The lever locks the rear wheels: they drag against the way they slide
          const slideX = v - side * halfTrack * car.yawRate;
          const slideY = this.slideSpeed - toRear * car.yawRate;
          const slide = Math.max(0.6, Math.hypot(slideX, slideY));
          const drag = LOCKED_WHEEL_GRIP * available;
          along = lerp(along, -drag * slideX / slide, handbrake);
          across = lerp(across, across * LOCKED_HOLD - drag * (1 - LOCKED_HOLD) * slideY / slide, handbrake);
        }
      }

      if (isFront) {
        frontX += along;
        frontY += across;
      } else {
        rearX += along;
        rearY += across;
      }
      twist -= side * halfTrack * along;
    }
    this.shoulderWheels = onShoulder;

    const cos = Math.cos(steered);
    const sin = Math.sin(steered);
    const frontAlong = controls.locked ? frontX : frontX * cos - frontY * sin;
    const frontAcross = controls.locked ? frontY : frontY * cos + frontX * sin;
    this.accelX = (frontAlong + rearX) / mass;
    this.accelY = (frontAcross + rearY) / mass;

    // Forwards
    const resist = controls.resist * direction;
    const slides = controls.locked ? 1 : sliding;
    // The car turns under its own movement, which neither gains nor loses by that, however fast it spins
    const turned = car.yawRate * h, same = Math.cos(turned) - 1, swapped = Math.sin(turned);
    let speed = v + (this.accelX - (absV > 0 ? resist : 0) + controls.grade) * h + (same * v + swapped * this.slideSpeed) * slides;
    const pulls = controls.drive !== 0;
    if (!pulls && v * speed <= 0 && (controls.brake > 0 || controls.resist > 0)) speed = 0;

    // Sideways and turning
    if (slides > 0) {
      this.slideSpeed += (this.accelY + GRAVITY * road.bank + controls.gust) * h + same * this.slideSpeed - swapped * v;
      car.yawRate += (toFront * frontAcross - toRear * rearY + twist) / this.yawInertia * h;
      if (!controls.locked) this._stabilise(h, car, rollingV);
    }
    if (slides < 1) {
      const rolled = v * Math.tan(steered) / wheelbase;
      const blend = slides === 0 ? 1 : Math.min(1, (1 - slides) * 30 * h);
      car.yawRate += (rolled - car.yawRate) * blend;
      this.slideSpeed += (toRear * rolled * 0.5 - this.slideSpeed) * blend;
    }

    const yaw = car.yawRel;
    const meters = (v * Math.cos(yaw) - this.slideSpeed * Math.sin(yaw)) * h;
    car.s += meters;
    car.d += (v * Math.sin(yaw) + this.slideSpeed * Math.cos(yaw)) * h;
    if (meters > 0) car.distanceMeters += meters;
    car.yawRel = yaw + (car.yawRate - bend) * h;
    car.speed = speed;

    this.saturation = Math.max(
      this.saturation,
      sliding * Math.max(Math.abs(frontSlip), Math.abs(rearSlip)) / PEAK_SLIP
    );
    this._moveWeight(h);
  }

  /** Weight on each wheel: front left, front right, rear left, rear right. */
  _loadWheels(v: number) {
    const { mass, wheelbase, height, _loads: loads } = this;
    const pressed = mass * this.downforce * v * v;
    const lengthwise = mass * this.squat * height / wheelbase;
    const front = Math.max(0, (mass * GRAVITY + pressed) * this.toRear / wheelbase - lengthwise);
    const rear = Math.max(0, (mass * GRAVITY + pressed) * this.toFront / wheelbase + lengthwise);
    const sideways = mass * this.lean * height / this.track;
    const frontShift = clamp(sideways * this._frontRoll, -front / 2, front / 2);
    const rearShift = clamp(sideways * (1 - this._frontRoll), -rear / 2, rear / 2);
    loads[0] = front / 2 + frontShift;
    loads[1] = front / 2 - frontShift;
    loads[2] = rear / 2 + rearShift;
    loads[3] = rear / 2 - rearShift;
  }

  /**
   * How fast the driver wants the car to turn. With the keys released they roughly
   * follow the road; a held key asks for as hard a turn as the tyres will take.
   */
  _wantedTurnRate(car: DrivenBody, v: number, bend: number, grip: number) {
    const { controls } = this;
    const absV = Math.abs(v);
    const limit = Math.min(
      grip * GRAVITY * 0.94 / Math.max(absV, 5.5),
      absV * Math.tan(MAX_STEER_ANGLE) / this.wheelbase
    );
    // Letting go turns the wheel straight back: what is left of the old lock does not count
    const asked = controls.steering ? Math.sign(controls.steer) * Math.pow(Math.abs(controls.steer), 1.28) : 0;
    const follow = (controls.steering ? 1.7 * (1 - this.loose) : 6.5) * clamp(absV / 2.2, 0, 1);
    const wide = controls.steering ? 0 : (bend / BEND_STRENGTH) * RUN_WIDE;
    const wanted = bend + asked * limit * (0.9 + HANDBRAKE_TURN * this.loose) * (v < -0.05 ? -1 : 1) - (this._heading(car) + wide) * follow;
    const most = limit * (1 + HANDBRAKE_TURN * (controls.steering ? this.loose : 0));
    return clamp(wanted, -most, most);
  }

  /** Where the car is going compared with the road. While turning in, the driver also goes by where it points. */
  _heading(car: DrivenBody) {
    return car.yawRel + (this.controls.steering ? 0.5 : 1) * Math.atan2(this.slideSpeed, Math.max(Math.abs(car.speed), 4));
  }

  /**
   * Turns the front wheels to get that turn rate, never past the angle where they grip best.
   * Measured from where the wheels are travelling, so the driver steers into a slide by themself.
   */
  _steer(h: number, car: DrivenBody, v: number, turnRate: number, frontGrip: number, bank: number, sliding: number) {
    const { mass, toFront, toRear, wheelbase } = this;
    let angle = 0;
    if (sliding > 0) {
      const force = (toRear * mass * (v * turnRate - GRAVITY * bank) + this.yawInertia * 12 * (turnRate - car.yawRate)) / wheelbase;
      angle = Math.atan2(this.slideSpeed + toFront * car.yawRate, v) + slipForForce(force / Math.max(1, frontGrip));
    }
    if (sliding < 1) {
      const rolling = Math.abs(v) > 0.3 ? Math.atan(turnRate * wheelbase / v) : this.controls.steer * MAX_STEER_ANGLE;
      angle = lerp(rolling, angle, sliding);
    }
    angle = clamp(angle, -MAX_STEER_ANGLE, MAX_STEER_ANGLE);
    const most = lerp(3.2, 2.2, clamp(Math.abs(v) / 60, 0, 1)) * this.steerResponse * h;
    this.wheelAngle += clamp(angle - this.wheelAngle, -most, most);
  }

  /** Stability control: brakes single wheels to turn the car back once it slides too far. */
  _stabilise(h: number, car: DrivenBody, rollingV: number) {
    const slide = Math.atan2(this.slideSpeed, rollingV);
    const [slow, fast] = HANDBRAKE_SLIDE;
    const allowed = lerp(slow, fast, clamp((rollingV - 15) / 35, 0, 1));
    const excess = Math.abs(slide) - lerp(this.slideAngle, Math.max(this.slideAngle, allowed), this.loose);
    if (excess <= 0) return;
    car.yawRate += clamp(Math.sign(slide) * excess * 34 - car.yawRate * 1.6, -6, 6) * h;
    car.speed -= Math.min(4, excess * 16) * h;
  }

  /** The body squats, dives and leans on its springs; the load on the wheels follows it. */
  _moveWeight(h: number) {
    const rate = this._springRate;
    const damping = 2 * this._damping * rate;
    this._squatSpeed += (rate * rate * (this.accelX - this.squat) - damping * this._squatSpeed) * h;
    this.squat += this._squatSpeed * h;
    this._leanSpeed += (rate * rate * (this.accelY - this.lean) - damping * this._leanSpeed) * h;
    this.lean += this._leanSpeed * h;
  }
}
