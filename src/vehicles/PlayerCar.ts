import { Color, Euler, Group, Matrix4, Quaternion, Vector3, type Material, type Scene, type Texture } from 'three';
import { clamp, smoothstep } from '../core/math';
import { RIM_STYLES, STRIPE_STYLES, UNDERGLOW_STYLES, type StyleOption } from '../data/cars';
import type { Weather } from '../data/weather';
import { Cockpit } from '../cockpit/Cockpit';
import type { BeamMode, CarSpecs } from '../sim/types';
import type { CarGlow } from './TrafficView';
import { addWheels, BodyModel, type Detail, type Lights } from './Fleet';
import { bodyOf } from './shapes';
import { Wheels } from './wheels';

const TINTS: Record<string, [number, number, number]> = {
  light: [0.42, 0.46, 0.46], smoke: [0.13, 0.14, 0.15], limo: [0.018, 0.018, 0.02], cobalt: [0.08, 0.17, 0.36]
};
const colorOf = (styles: readonly StyleOption[], id: string) => {
  const hex = styles.find((style) => style.id === id)?.hex;
  return hex === null || hex === undefined ? null : new Color(hex);
};

export interface Pose {
  pitch: number;
  roll: number;
  heave: number;
  steer: number;
  speed: number;
}

/** The car the player drives, or shows in the garage: more detail, its own styling, and a cabin. */
export class PlayerCar {
  /** The car's place on the road, and the body's, which leans and bounces on its springs. */
  readonly ground = new Matrix4();
  readonly body = new Matrix4();
  readonly model: BodyModel;
  readonly wheels: Wheels;
  readonly cabin = new Group();
  readonly cockpit: Cockpit;
  readonly shape;
  readonly lights: Lights = { brake: 0, on: 0, left: 0, right: 0, beacon: 0 };
  private readonly paint = new Color();
  private readonly rim: Color;
  private readonly glow: Color | null;
  private turned = 0;
  private within = false;

  constructor(readonly scene: Scene, readonly specs: CarSpecs, sheetSize: number, mirrors?: { rear: Texture; left: Texture; right: Texture }, private readonly detail: Detail = 'full') {
    const { archetype, custom } = specs;
    this.shape = bodyOf(archetype);
    const { design } = this.shape.shape;
    this.wheels = new Wheels(48, detail === 'full' ? 48 : 24, design?.wheels);
    this.model = new BodyModel(archetype, 1, detail, sheetSize, custom.spoiler);
    const { uniforms } = this.model;
    uniforms.uTint.value.setRGB(...(TINTS[custom.tint] ?? TINTS.light));
    const stripe = colorOf(STRIPE_STYLES, custom.stripe);
    if (stripe) uniforms.uStripe.value.set(stripe.r, stripe.g, stripe.b, 1);
    this.rim = colorOf(RIM_STYLES, custom.rim) ?? new Color(0xd0d7e2);
    if (custom.rim === 'silver' && design?.wheels.color !== undefined) this.rim.setHex(design.wheels.color);
    this.glow = colorOf(UNDERGLOW_STYLES, custom.underglow);
    this.setPaint(specs.color);
    this.cabin.matrixAutoUpdate = false;
    scene.add(this.model.mesh, this.wheels.mesh, this.cabin);
    this.cockpit = new Cockpit(this.model.lines, archetype, specs.name, mirrors);
    this.cabin.add(this.cockpit.group);
    scene.add(...this.model.openWindows());
  }

  /** Colour of the light below the car, if it has one. */
  get glowColor() {
    return this.glow;
  }

  setPaint(hex: number) {
    this.paint.setHex(hex);
  }

  setWeather(weather: Weather) {
    this.cockpit.setWeather(weather);
  }

  /** Puts the car at `ground`, set beforehand. */
  place(dt: number, { pitch, roll, heave, steer, speed }: Pose) {
    const { shape, model, wheels, body, ground } = this;
    tilt.compose(spot.set(0, heave, 0), turn.setFromEuler(euler.set(pitch, 0, roll)), ONE);
    body.multiplyMatrices(ground, tilt);
    this.turned += (speed * dt) / shape.wheelRadius;
    model.begin();
    model.add(body, this.paint, this.lights, 0.35);
    model.end();
    wheels.begin();
    addWheels(wheels, model.id, ground, this.turned, steer, smoothstep(4, 14, Math.abs(speed)), this.rim);
    wheels.end();
    this.cabin.matrix.copy(body);
    this.cabin.matrixWorldNeedsUpdate = true;
  }

  /** @param night how dark it is, 0 to 1 */
  shine(glow: CarGlow, eye: Vector3, night: number, tailOnly: boolean) {
    glow.underneath(this.ground, this.shape, 0.85);
    if (!tailOnly) glow.lamps(this.body, this.shape, this.lights, eye, night);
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
      return design.exhaust.flatMap(({ x, y }) => (x ? [-x, x] : [0]).map((side) => new Vector3(side, y, shape.z1 + 0.05).applyMatrix4(body)));
    }
    const count = shape.shape.exhausts;
    if (!count) return [];
    const xs = count === 1 ? [-0.58] : [-0.56, 0.56];
    return xs.map((x) => new Vector3((x * shape.width) / 2, shape.clearance + 0.09, shape.z1 + 0.05).applyMatrix4(body));
  }

  setVisible(visible: boolean) {
    this.model.mesh.visible = this.wheels.mesh.visible = visible;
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
    return [...this.model.dispose(), ...this.cockpit.dispose(), this.wheels.mesh.material as Material];
  }
}

const tilt = new Matrix4();
const patch = new Matrix4();
const turn = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const spot = new Vector3();
const size = new Vector3();
const ONE = new Vector3(1, 1, 1);
