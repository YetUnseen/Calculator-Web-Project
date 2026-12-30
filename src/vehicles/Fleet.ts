import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3, type Material, type Scene } from 'three';
import type { ArchetypeId } from '../data/archetypes';
import { Builder } from '../render/Builder';
import { buildShell, buildWells, Lines } from './bodyGeometry';
import { paintBody, type BodySheets } from './bodyPaint';
import { buildParts } from './bodyParts';
import { paintDesign } from './designPaint';
import { bodyOf } from './shapes';
import { bodyUniforms, vehicleMaterial, type BodyUniforms } from './vehicleMaterial';
import { rimStyle, Wheels } from './wheels';

export interface Lights {
  brake: number;
  on: number;
  left: number;
  right: number;
  beacon: number;
}

/** A car model that can be drawn any number of times. */
export class BodyModel {
  readonly mesh: InstancedMesh;
  readonly lines: Lines;
  readonly uniforms: BodyUniforms;
  private readonly sheets: BodySheets;
  private readonly paint: InstancedBufferAttribute;
  private readonly state: InstancedBufferAttribute;
  private readonly extra: InstancedBufferAttribute;
  private readonly windows: InstancedMesh[] = [];
  count = 0;

  constructor(readonly id: ArchetypeId, readonly capacity: number, detail: 1 | 2, sheetSize: number, spoiler?: string) {
    const lines = this.lines = new Lines(bodyOf(id));
    const b = new Builder();
    buildShell(b, lines, detail === 2 ? 120 : 52, detail);
    buildWells(b, lines, detail === 2 ? 28 : 14);
    buildParts(b, lines, spoiler, detail === 2);
    const geometry = b.build();
    geometry.setAttribute('aColour', geometry.getAttribute('color') as BufferAttribute);
    geometry.deleteAttribute('color');
    const instanced = (size: number) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attribute.setUsage(DynamicDrawUsage);
      return attribute;
    };
    geometry.setAttribute('aPaint', this.paint = instanced(3));
    geometry.setAttribute('aState', this.state = instanced(4));
    geometry.setAttribute('aExtra', this.extra = instanced(2));
    this.sheets = lines.body.shape.design ? paintDesign(lines, sheetSize) : paintBody(lines, sheetSize);
    this.uniforms = bodyUniforms(lines, this.sheets);
    this.mesh = new InstancedMesh(geometry, vehicleMaterial(this.uniforms), capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  /** Makes the windows see-through, for a car with a cabin of its own. Gives the glass, and the inside of the shell. */
  openWindows() {
    this.uniforms.uOpen.value = 1;
    for (const kind of ['lining', 'glass'] as const) {
      const mesh = new InstancedMesh(this.mesh.geometry, vehicleMaterial(this.uniforms, kind), this.capacity);
      mesh.instanceMatrix = this.mesh.instanceMatrix;
      mesh.frustumCulled = false;
      mesh.renderOrder = kind === 'glass' ? 12 : 0;
      mesh.count = 1;
      this.windows.push(mesh);
    }
    return this.windows;
  }

  /** The glass is for those outside; the driver sees the inside of the shell, and a windscreen of their own. */
  showWindows(outside: boolean, inside = false) {
    const [lining, glass] = this.windows;
    if (!glass) return;
    lining.visible = outside || inside;
    glass.visible = outside;
  }

  begin() {
    this.count = 0;
  }

  add(matrix: Matrix4, paint: Color, lights: Lights, seed: number) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    matrix.toArray(this.mesh.instanceMatrix.array, i * 16);
    this.paint.setXYZ(i, paint.r, paint.g, paint.b);
    this.state.setXYZW(i, lights.brake, lights.on, lights.left, lights.right);
    this.extra.setXY(i, lights.beacon, seed);
  }

  end() {
    const { mesh } = this;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    this.paint.needsUpdate = this.state.needsUpdate = this.extra.needsUpdate = true;
  }

  /** Frees the model, except for its materials, which it hands over: see `PlayerCar.dispose()`. */
  dispose(): Material[] {
    for (const mesh of [this.mesh, ...this.windows]) mesh.removeFromParent();
    this.mesh.geometry.dispose();
    for (const texture of Object.values(this.sheets)) {
      texture.dispose();
      // Large pictures; not left for the collector to find
      (texture.image as HTMLCanvasElement).width = 0;
    }
    return [this.mesh, ...this.windows].map(({ material }) => material as Material);
  }
}

const local = new Matrix4();
const world = new Matrix4();
const place = new Vector3();
const turn = new Quaternion();
const lean = new Quaternion();
const size = new Vector3();
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);

/**
 * Puts a vehicle's wheels on the road.
 * @param ground the car's place on the road, without the body's own movements
 */
export function addWheels(wheels: Wheels, id: ArchetypeId, ground: Matrix4, roll: number, steer: number, blur: number, rim: Color, drop?: (axle: number, side: number) => number) {
  const body = bodyOf(id);
  const style = rimStyle(id);
  body.axles.forEach((axle, i) => {
    for (const side of [1, -1]) {
      for (const inset of axle.twin ? [0, body.wheelWidth + 0.03] : [0]) {
        place.set(side * (body.track - inset), body.wheelRadius + (drop?.(i, side) ?? 0), axle.z);
        turn.setFromAxisAngle(Y_AXIS, (side > 0 ? 0 : Math.PI) - (axle.steers ? steer : 0));
        lean.setFromAxisAngle(X_AXIS, side > 0 ? -roll : roll);
        turn.multiply(lean);
        size.set(body.wheelWidth, body.wheelRadius, body.wheelRadius);
        world.multiplyMatrices(ground, local.compose(place, turn, size));
        wheels.add(world.elements, rim, blur, style, side);
      }
    }
  });
}

/** Models of every kind of car in traffic, made when first needed. */
export class Fleet {
  readonly models = new Map<ArchetypeId, BodyModel>();
  readonly wheels: Wheels;

  constructor(private readonly scene: Scene, private readonly capacity: number, private readonly sheetSize: number) {
    this.wheels = new Wheels(capacity * 12, 20);
    scene.add(this.wheels.mesh);
  }

  get(id: ArchetypeId) {
    let model = this.models.get(id);
    if (!model) {
      model = new BodyModel(id, this.capacity, 1, this.sheetSize * (id === 'city_bus' ? 2 : 1));
      this.models.set(id, model);
      this.scene.add(model.mesh);
    }
    return model;
  }

  begin() {
    this.wheels.begin();
    for (const model of this.models.values()) model.begin();
  }

  end() {
    this.wheels.end();
    for (const model of this.models.values()) model.end();
  }
}
