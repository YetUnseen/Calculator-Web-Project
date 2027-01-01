import { Color, Euler, Group, Matrix4, Quaternion, Vector3, type Material, type Mesh, type MeshStandardMaterial, type PlaneGeometry, type Scene, type Texture } from 'three';
import { clamp, smoothstep } from '../core/math';
import { STYLING, styleHex, type CustomStyle, type StyleField } from '../data/styling';
import type { Weather } from '../data/weather';
import { Cockpit } from '../cockpit/Cockpit';
import type { BeamMode, CarSpecs } from '../sim/types';
import type { CarGlow } from './TrafficView';
import { OwnCaster } from './Casters';
import { addWheels, BodyModel, type Detail, type Lights } from './Fleet';
import { bodyOf } from './shapes';
import { modelInfo } from './models';
import { buildPlates } from './plates';
import { plateNumber } from './bodyPaint';
import { chosenRim } from './rims';
import { FINISHES, type BodyUniforms } from './vehicleMaterial';
import { Wheels } from './wheels';

const TINTS: Record<string, [number, number, number]> = {
  light: [0.42, 0.46, 0.46], smoke: [0.13, 0.14, 0.15], limo: [0.018, 0.018, 0.02], cobalt: [0.08, 0.17, 0.36],
  bronze: [0.3, 0.19, 0.1], emerald: [0.1, 0.27, 0.19], clear: [0.8, 0.84, 0.84]
};
/** How far the body sits below or above where it was built, in metres. */
const RIDE: Record<string, number> = { low: -0.022, slammed: -0.042, high: 0.045 };
const ROOF_KIND: Record<string, number> = { carbon: 2, paint: 3 };

const colorOf = (field: StyleField, id: string) => {
  const hex = styleHex(field, id);
  return hex === null ? null : new Color(hex);
};

/** Gives a body the looks chosen in the garage, and tells what else they come with. */
export function dress(uniforms: BodyUniforms, custom: CustomStyle, ownRim: number | undefined) {
  uniforms.uTint.value.setRGB(...(TINTS[custom.tint] ?? TINTS.light));
  const stripe = colorOf('stripe', custom.stripe);
  if (stripe) uniforms.uStripe.value.set(stripe.r, stripe.g, stripe.b, 1);
  uniforms.uFinish.value.fromArray(FINISHES[custom.finish as keyof typeof FINISHES] ?? FINISHES.stock);
  const roof = colorOf('roof', custom.roof) ?? new Color();
  if (custom.roof !== 'stock') uniforms.uRoof.value.set(roof.r, roof.g, roof.b, ROOF_KIND[custom.roof] ?? 1);
  uniforms.uLook.value.set(
    custom.trim === 'black' ? 1 : 0, custom.taillights === 'smoke' ? 1 : custom.taillights === 'clear' ? 2 : 0,
    Math.max(0, STYLING.stripeForm.options.findIndex(({ id }) => id === custom.stripeForm)), custom.finish === 'flip' ? 2 : custom.finish === 'pearl' ? 1 : 0
  );
  const lamp = colorOf('headlights', custom.headlights);
  const beam: [number, number, number] = lamp ? [lamp.r * 1.05, lamp.g * 1.05, lamp.b * 1.05] : [1, 0.95, 0.86];
  uniforms.uHeadlight.value.set(...beam);
  const rim = colorOf('rim', custom.rim) ?? new Color(0xd0d7e2);
  if (custom.rim === 'silver' && ownRim !== undefined) rim.setHex(ownRim);
  return { beam, rim, ride: RIDE[custom.ride] ?? 0, glow: colorOf('underglow', custom.underglow) };
}

export interface Pose {
  pitch: number;
  roll: number;
  heave: number;
  steer: number;
  speed: number;
  /** How far the handbrake holds the rear wheels, 0 to 1. */
  locked?: number;
}

/** The car the player drives, or shows in the garage: more detail, its own styling, and a cabin. */
export class PlayerCar {
  /** The car's place on the road, and the body's, which leans and bounces on its springs. */
  readonly ground = new Matrix4();
  readonly body = new Matrix4();
  readonly model: BodyModel;
  readonly wheels: Wheels;
  readonly cabin = new Group();
  /** Throws its shadow on the road; there is none in the garage. */
  private readonly caster: OwnCaster | null = null;
  private readonly plates: Group;
  readonly cockpit: Cockpit;
  readonly shape;
  readonly lights: Lights = { brake: 0, on: 0, left: 0, right: 0, beacon: 0 };
  private readonly paint = new Color();
  private readonly rim: Color;
  /** Colour of the light its headlamps throw. */
  readonly beam: readonly [number, number, number];
  private readonly ride: number;
  private readonly glow: Color | null;
  private turned = 0;
  private rearTurned = 0;
  private within = false;

  constructor(readonly scene: Scene, readonly specs: CarSpecs, sheetSize: number, mirrors?: { rear: Texture; left: Texture; right: Texture }, private readonly detail: Detail = 'full') {
    const { archetype, custom } = specs;
    this.shape = bodyOf(archetype);
    const { design } = this.shape.shape;
    this.wheels = new Wheels(48, detail === 'full' ? 48 : 24, design && chosenRim(design.wheels, custom.wheels, custom.rimSize, styleHex('caliper', custom.caliper)));
    this.model = new BodyModel(archetype, 1, detail, sheetSize, custom);
    const { beam, ride, rim, glow } = dress(this.model.uniforms, custom, design?.wheels.color);
    this.beam = beam;
    this.ride = ride;
    this.rim = rim;
    this.glow = glow;
    this.setPaint(specs.color);
    this.cabin.matrixAutoUpdate = false;
    this.plates = buildPlates(modelInfo(archetype)?.plates ?? {}, this.shape.z0, custom.plateText || plateNumber(archetype), custom);
    this.plates.matrixAutoUpdate = false;
    scene.add(this.model.mesh, this.wheels.mesh, this.cabin, this.plates);
    this.cockpit = new Cockpit(this.model.lines, archetype, specs.name, mirrors, custom, specs.gearbox);
    this.cabin.add(this.cockpit.group);
    scene.add(...this.model.openWindows());
    this.model.mesh.castShadow = this.wheels.mesh.castShadow = false;
    if (!mirrors) return;
    this.caster = new OwnCaster(archetype, custom);
    scene.add(this.caster.mesh);
  }

  /** Readies its shadow for one of the shadow maps, or takes it away again with -1. */
  cast(map: number) {
    this.caster?.show(map);
  }

  /** Colour of the light below the car, if it has one. */
  get glowColor() {
    return this.glow;
  }

  setPaint(hex: number) {
    this.paint.setHex(hex);
    if (this.specs.custom.rim === 'body') this.rim.setHex(hex);
  }

  setWeather(weather: Weather) {
    this.cockpit.setWeather(weather);
  }

  /** Puts the car at `ground`, set beforehand. */
  place(dt: number, { pitch, roll, heave, steer, speed, locked = 0 }: Pose) {
    const { shape, model, wheels, body, ground } = this;
    tilt.compose(spot.set(0, heave + this.ride, 0), turn.setFromEuler(euler.set(pitch, 0, roll)), ONE);
    body.multiplyMatrices(ground, tilt);
    this.turned += (speed * dt) / shape.wheelRadius;
    this.rearTurned += (speed * dt * (1 - locked)) / shape.wheelRadius;
    model.begin();
    model.add(body, this.paint, this.lights, 0.35);
    model.end();
    const blur = smoothstep(4, 14, Math.abs(speed));
    wheels.begin();
    addWheels(wheels, model.id, ground, this.turned, steer, blur, this.rim, this.rearTurned, blur * (1 - locked));
    wheels.end();
    this.cabin.matrix.copy(body);
    this.cabin.matrixWorldNeedsUpdate = true;
    this.plates.matrix.copy(body);
    this.plates.matrixWorldNeedsUpdate = true;
    if (!this.caster) return;
    this.caster.mesh.matrix.copy(body);
    this.caster.mesh.matrixWorldNeedsUpdate = true;
  }

  /** @param night how dark it is, 0 to 1 */
  shine(glow: CarGlow, eye: Vector3, night: number, tailOnly: boolean) {
    glow.underneath(this.ground, this.shape, 0.85);
    if (!tailOnly) glow.lamps(this.body, this.shape, this.lights, eye, night, this.beam);
    if (this.glow) {
      const { r, g, b } = this.glow;
      const k = 0.1 + night * 0.16;
      patch.compose(spot.set(0, 0.02, 0), turn.identity(), size.set(this.shape.width * 1.5, 1, this.shape.length * 0.9));
      glow.light.add(patch.premultiply(this.ground), r * k, g * k, b * k, 0);
    }
  }

  setBeams(mode: BeamMode, strength: number, night: number) {
    this.lights.on = Math.max(mode === 'off' ? 0 : 1, clamp(strength, 0.12, 1)) * (mode === 'off' && night < 0.5 ? 0.35 : 1);
  }

  /** The ends of the exhaust pipes in the scene. */
  exhausts(): Vector3[] {
    const { shape, body } = this;
    const { design } = shape.shape;
    if (design) {
      return design.exhaust.flatMap(({ x, y, side }) => (side ? [side * x] : x ? [-x, x] : [0]).map((at) => new Vector3(at, y, shape.z1 + 0.05).applyMatrix4(body)));
    }
    const count = shape.shape.exhausts;
    if (!count) return [];
    const xs = count === 1 ? [-0.58] : [-0.56, 0.56];
    return xs.map((x) => new Vector3((x * shape.width) / 2, shape.clearance + 0.09, shape.z1 + 0.05).applyMatrix4(body));
  }

  setVisible(visible: boolean) {
    this.model.mesh.visible = this.wheels.mesh.visible = this.plates.visible = visible;
    this.model.showWindows(visible && !this.within, visible && this.within);
  }

  /** Shows the car to its driver, or to everyone else. */
  setInside(inside: boolean, driven: boolean) {
    this.within = inside;
    this.model.showWindows(!inside, inside);
    this.cockpit.look(inside, driven);
    if (this.detail === 'plain') this.cabin.visible = inside;
  }

  /**
   * Frees the car, and hands over its materials. Whoever swaps it for another should keep these until the other has
   * been drawn once: the last material to go takes its shaders along, and compiling them again takes a moment.
   */
  dispose(): Material[] {
    this.wheels.mesh.removeFromParent();
    this.wheels.mesh.geometry.dispose();
    this.cabin.removeFromParent();
    this.plates.removeFromParent();
    this.caster?.dispose();
    const plates = this.plates.children.map((part) => {
      const { geometry, material } = part as Mesh<PlaneGeometry, MeshStandardMaterial>;
      geometry.dispose();
      material.map?.dispose();
      return material;
    });
    return [...this.model.dispose(), ...this.cockpit.dispose(), ...plates, this.wheels.mesh.material as Material];
  }
}

const tilt = new Matrix4();
const patch = new Matrix4();
const turn = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const spot = new Vector3();
const size = new Vector3();
const ONE = new Vector3(1, 1, 1);
