import { Color, Euler, Matrix4, Quaternion, Vector3, type Camera, type Group, type Material, type Mesh, type MeshStandardMaterial, type Scene } from 'three';
import { clamp, lerp, smoothstep } from '../core/math';
import { styleHex } from '../data/styling';
import { FLAG } from '../online/protocol';
import type { Other } from '../online/Session';
import type { World } from '../world/World';
import { plateNumber } from './bodyPaint';
import { addWheels, BodyModel, type Lights } from './Fleet';
import { modelInfo } from './models';
import { buildPlates } from './plates';
import { dress } from './PlayerCar';
import { chosenRim } from './rims';
import { bodyOf } from './shapes';
import type { CarGlow, TrafficView } from './TrafficView';
import { Wheels } from './wheels';

const BEHIND = -400;
const AHEAD = 900;
const SIMPLE_FROM = 120;
/** Making a car takes a moment, so no two are made right after each other. */
const PAUSE = 0.35;
const TAGS_WITHIN = 420;

const tilt = new Matrix4();
const patch = new Matrix4();
const spot = new Vector3();
const turn = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const size = new Vector3();
const ONE = new Vector3(1, 1, 1);

/** The car of someone else in the room, with the looks they gave it. */
class OtherCar {
  readonly ground = new Matrix4();
  readonly body = new Matrix4();
  readonly shape;
  readonly model: BodyModel;
  private readonly wheels: Wheels;
  private readonly plates: Group;
  private readonly paint: Color;
  private readonly looks;
  private readonly lights: Lights = { brake: 0, on: 0, left: 0, right: 0, beacon: 0 };
  private roll = 0;
  /** In the frame being drawn. */
  shown = false;

  constructor(scene: Scene, readonly other: Other, sheetSize: number) {
    const { type, info: { color, custom } } = other;
    this.shape = bodyOf(type);
    const { design } = this.shape.shape;
    this.model = new BodyModel(type, 1, 'plain', sheetSize, custom);
    this.wheels = new Wheels(48, 24, design && chosenRim(design.wheels, custom.wheels, custom.rimSize, styleHex('caliper', custom.caliper)));
    this.looks = dress(this.model.uniforms, custom, design?.wheels.color);
    this.paint = new Color(color);
    if (custom.rim === 'body') this.looks.rim.setHex(color);
    this.plates = buildPlates(modelInfo(type)?.plates ?? {}, this.shape.z0, custom.plateText || plateNumber(type), custom);
    this.plates.matrixAutoUpdate = false;
    scene.add(this.model.mesh, this.wheels.mesh, this.plates);
  }

  draw(world: World, strand: World['network']['current'], alpha: number, dt: number, night: number, eye: Vector3, glow: CarGlow, blink: boolean, playerS: number) {
    const { other, shape, lights, looks, model, wheels, ground, body } = this;
    const { npc, flags } = other;
    const s = lerp(npc.prevS, npc.s, alpha);
    const has = (flag: number) => (flags & flag ? 1 : 0);
    lights.brake = has(FLAG.brake);
    lights.on = has(FLAG.lights) || has(FLAG.highBeams) ? 1 : 0.12;
    lights.left = blink ? has(FLAG.left) : 0;
    lights.right = blink ? has(FLAG.right) : 0;
    world.carMatrix(strand, s, lerp(npc.prevD, npc.d, alpha), lerp(npc.prevYaw, npc.yaw, alpha), ground);
    tilt.compose(spot.set(0, looks.ride, 0), turn.setFromEuler(euler.set(clamp(npc.accel * 0.004, -0.03, 0.03), 0, 0)), ONE);
    body.multiplyMatrices(ground, tilt);
    this.roll += (npc.v * dt) / shape.wheelRadius;
    const far = spot.setFromMatrixPosition(ground).distanceTo(eye) > SIMPLE_FROM;
    model.begin();
    model.add(body, this.paint, lights, 0.35, far);
    model.end();
    wheels.begin();
    addWheels(wheels, model.id, ground, this.roll, other.steer, smoothstep(4, 14, Math.abs(npc.v)), looks.rim);
    wheels.end();
    this.plates.matrix.copy(body);
    this.plates.matrixWorldNeedsUpdate = true;
    this.plates.visible = !far;
    glow.underneath(ground, shape, 0.85);
    if (lights.on > 0.4) glow.beams(ground, shape, (flags & FLAG.highBeams ? 1.6 : 1) * (0.012 + night * 0.075));
    glow.lamps(body, shape, lights, eye, night, looks.beam);
    if (looks.glow) {
      const { r, g, b } = looks.glow;
      const k = 0.1 + night * 0.16;
      patch.compose(spot.set(0, 0.02, 0), turn.identity(), size.set(shape.width * 1.5, 1, shape.length * 0.9));
      glow.light.add(patch.premultiply(ground), r * k, g * k, b * k, 0);
    }
    return s - playerS;
  }

  hide() {
    if (!this.model.mesh.visible && !this.wheels.mesh.visible) return;
    this.model.begin();
    this.model.end();
    this.wheels.begin();
    this.wheels.end();
    this.plates.visible = false;
  }

  dispose() {
    this.wheels.mesh.removeFromParent();
    this.wheels.mesh.geometry.dispose();
    this.plates.removeFromParent();
    for (const part of this.plates.children) {
      const { geometry, material } = part as Mesh & { material: MeshStandardMaterial };
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
    }
    for (const material of [...this.model.dispose(), this.wheels.mesh.material as Material]) material.dispose();
  }
}

/** Where a name stands on the screen, in shares of it from the top left. */
export interface NameTag {
  id: number;
  name: string;
  metres: number;
  x: number;
  y: number;
}

/** Draws everyone else in the room. */
export class OtherCars {
  readonly tags: NameTag[] = [];
  private readonly cars = new Map<number, OtherCar>();
  private pause = 0;

  constructor(private readonly scene: Scene, private readonly world: World, private readonly glow: CarGlow) {}

  update(others: ReadonlyMap<number, Other> | null, dt: number, alpha: number, playerS: number, night: number, eye: Vector3, traffic: TrafficView, sheetSize: number) {
    const { cars } = this;
    for (const [id, car] of cars) {
      if (others?.get(id) === car.other) continue;
      car.dispose();
      cars.delete(id);
    }
    if (!others) return;
    this.pause -= dt;
    const strand = this.world.network.current;
    const blink = Math.floor(performance.now() / 1000 * 2.7) % 2 === 0;
    for (const [id, other] of others) {
      const ahead = other.npc.s - playerS;
      const near = other.here && ahead > BEHIND && ahead < AHEAD;
      let car = cars.get(id);
      if (near && !car && this.pause <= 0) {
        car = new OtherCar(this.scene, other, sheetSize);
        cars.set(id, car);
        this.pause = PAUSE;
      }
      if (!car) continue;
      car.shown = near;
      if (!near) {
        car.hide();
        continue;
      }
      const at = car.draw(this.world, strand, alpha, dt, night, eye, this.glow, blink, playerS);
      if (Math.abs(at) < 70) traffic.near.push({ matrix: car.body, body: car.shape, speed: other.npc.v, ahead: at });
    }
  }

  /** Works out where the names go, once the camera is in its place. */
  name(camera: Camera, playerS: number) {
    const { tags } = this;
    tags.length = 0;
    for (const [id, car] of this.cars) {
      if (!car.shown) continue;
      const { npc, info } = car.other;
      spot.set(0, car.shape.height + 0.45, 0).applyMatrix4(car.ground);
      const metres = spot.distanceTo(eyeAt.setFromMatrixPosition(camera.matrixWorld));
      if (metres > TAGS_WITHIN) continue;
      spot.project(camera);
      if (spot.z > 1 || Math.abs(spot.x) > 1.05 || Math.abs(spot.y) > 1.05) continue;
      tags.push({ id, name: info.name, metres: Math.abs(npc.s - playerS), x: spot.x / 2 + 0.5, y: 0.5 - spot.y / 2 });
    }
  }

  clear() {
    for (const car of this.cars.values()) car.dispose();
    this.cars.clear();
  }
}

const eyeAt = new Vector3();
