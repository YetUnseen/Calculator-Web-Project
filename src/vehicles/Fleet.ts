import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere,
  Vector3, type Camera, type Material, type Scene
} from 'three';
import type { ArchetypeId } from '../data/archetypes';
import { Builder } from '../render/Builder';
import { ORDER } from '../render/shared';
import { buildShell, buildWells, Lines, PART } from './bodyGeometry';
import { blankSheets, paintBody, type BodySheets } from './bodyPaint';
import { buildParts, type Looks } from './bodyParts';
import { paintDesign } from './designPaint';
import { addModel, hasFullModel, MODEL, modelInfo, type Info } from './models';
import { addPlates, plateSheet } from './plates';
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

/** Any number of cars drawn at once from one geometry. */
class Batch {
  readonly mesh: InstancedMesh;
  private readonly paint: InstancedBufferAttribute;
  private readonly state: InstancedBufferAttribute;
  private readonly extra: InstancedBufferAttribute;
  count = 0;

  constructor(geometry: BufferGeometry, material: Material, private readonly capacity: number) {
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
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ORDER.car;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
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
    if (!mesh.visible) return;
    mesh.instanceMatrix.needsUpdate = true;
    this.paint.needsUpdate = this.state.needsUpdate = this.extra.needsUpdate = true;
  }
}

/**
 * `plain` and `show` are for slow computers: on the road the windows are painted on, in the garage one sees through them.
 * How finely a car is modelled: number of cross-sections, and of points around each.
 */
const DETAIL = { far: [14, 0.4], traffic: [52, 1], plain: [72, 1.4], show: [72, 1.4], full: [120, 2] } satisfies Record<string, [number, number]>;
export type Detail = Exclude<keyof typeof DETAIL, 'far'>;

/** A car model that can be drawn any number of times. */
export class BodyModel {
  readonly mesh: InstancedMesh;
  readonly lines: Lines;
  readonly uniforms: BodyUniforms;
  private readonly sheets: BodySheets;
  private readonly near: Batch;
  /** A much simpler model for cars in the distance, made when first needed. */
  private far: Batch | null = null;
  private readonly windows: InstancedMesh[] = [];
  private readonly plain: boolean;
  /** Made in Blender, rather than from curves and pictures. */
  readonly modelled: boolean;
  /** Where the number plates of a car among the traffic go: one's own car has them as things of their own. */
  private readonly plates: Info['plates'] | null;
  /** Whether nothing finer can be had: a full model that is still on its way is stood in for by its light version. */
  readonly whole: boolean;

  constructor(readonly id: ArchetypeId, readonly capacity: number, detail: Detail, sheetSize: number, private readonly looks?: Looks) {
    const lines = this.lines = new Lines(bodyOf(id));
    const b = new Builder();
    this.plain = detail === 'plain';
    const fine = detail !== 'traffic';
    const [sections, around] = DETAIL[detail];
    const info = modelInfo(id);
    this.modelled = info !== null;
    this.plates = fine ? null : info?.plates ?? null;
    this.whole = detail !== 'full' || hasFullModel(id);
    if (this.modelled) addModel(b, id, detail === 'full' ? MODEL.full : MODEL.light, lines.body.z0, looks);
    else {
      buildShell(b, lines, sections, around);
      buildWells(b, lines, detail === 'full' ? 28 : 14);
    }
    buildParts(b, lines, looks, fine, this.modelled);
    if (this.plates) addPlates(b, this.plates, lines.body.z0, id === 'taxi');
    this.sheets = this.modelled ? blankSheets() : lines.body.shape.design ? paintDesign(lines, sheetSize, looks) : paintBody(lines, sheetSize);
    this.uniforms = bodyUniforms(lines, this.sheets);
    if (this.modelled) this.uniforms.uReal.value = 1;
    if (this.plates) this.uniforms.tDecal.value = plateSheet();
    this.near = new Batch(b.build(), vehicleMaterial(this.uniforms), capacity);
    this.mesh = this.near.mesh;
  }

  /** Makes the windows see-through, for a car with a cabin of its own. Gives the glass, and the inside of the shell. */
  openWindows() {
    this.uniforms.uOpen.value = 1;
    const { geometry } = this.mesh;
    const { height } = this.lines.body;
    for (const kind of ['lining', 'glass'] as const) {
      const part = shellAbove(geometry, height * (kind === 'glass' ? 0.4 : 0.25), this.modelled ? kind : null);
      const mesh = new InstancedMesh(part, vehicleMaterial(this.uniforms, kind), this.capacity);
      mesh.instanceMatrix = this.mesh.instanceMatrix;
      mesh.frustumCulled = false;
      mesh.renderOrder = kind === 'glass' ? 12 : ORDER.car;
      mesh.count = 1;
      this.windows.push(mesh);
    }
    return this.windows;
  }

  /** The glass is for those outside; the driver sees the inside of the shell, and a windscreen of their own. */
  showWindows(outside: boolean, inside = false) {
    const [lining, glass] = this.windows;
    if (!glass) return;
    if (this.plain) {
      // Windows with a dark cabin painted on them, unless one sits inside
      this.uniforms.uOpen.value = inside ? 1 : 0;
      lining.visible = inside;
      glass.visible = false;
      return;
    }
    lining.visible = outside || inside;
    glass.visible = outside;
  }

  /** Gives the simple model, the first time to be put into the scene. */
  private simple() {
    if (this.far) return this.far;
    const { lines, mesh } = this;
    const b = new Builder();
    if (this.modelled) addModel(b, this.id, MODEL.far, lines.body.z0, this.looks);
    else buildShell(b, lines, DETAIL.far[0], DETAIL.far[1]);
    buildParts(b, lines, this.looks, false, this.modelled);
    if (this.plates) addPlates(b, this.plates, lines.body.z0, this.id === 'taxi');
    this.far = new Batch(b.build(), mesh.material as Material, this.capacity);
    mesh.parent?.add(this.far.mesh);
    return this.far;
  }

  begin() {
    this.near.count = 0;
    if (this.far) this.far.count = 0;
  }

  add(matrix: Matrix4, paint: Color, lights: Lights, seed: number, distant = false) {
    (distant ? this.simple() : this.near).add(matrix, paint, lights, seed);
  }

  end() {
    this.near.end();
    this.far?.end();
  }

  /** Frees the model, except for its materials, which it hands over: see `PlayerCar.dispose()`. */
  dispose(): Material[] {
    for (const mesh of [this.mesh, ...this.windows]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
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
export function addWheels(wheels: Wheels, id: ArchetypeId, ground: Matrix4, roll: number, steer: number, blur: number, rim: Color, rearRoll = roll, rearBlur = blur) {
  const body = bodyOf(id);
  const style = rimStyle(id);
  body.axles.forEach((axle, i) => {
    const turned = i > 0 ? rearRoll : roll, [out, radius, width] = axle.tyre;
    for (const side of [1, -1]) {
      for (const inset of axle.twin ? [0, body.wheelWidth + 0.03] : [0]) {
        place.set(side * (out - inset), radius, axle.z);
        turn.setFromAxisAngle(Y_AXIS, (side > 0 ? 0 : Math.PI) - (axle.steers ? steer : 0));
        lean.setFromAxisAngle(X_AXIS, side > 0 ? -turned : turned);
        turn.multiply(lean);
        size.set(width, radius, radius);
        world.multiplyMatrices(ground, local.compose(place, turn, size));
        wheels.add(world.elements, rim, i > 0 ? rearBlur : blur, style, side);
      }
    }
  });
}

/** The part of a car's shell above some height, without the parts mounted on it. Shares its points with the whole. */
function shellAbove(geometry: BufferGeometry, height: number, modelled: 'lining' | 'glass' | null) {
  const index = geometry.getIndex()!, position = geometry.getAttribute('position'), surface = geometry.getAttribute('aSurface');
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const kind = surface.getW(corners[0]);
    if ((modelled === 'glass' ? kind >= PART.window : modelled ? kind < PART.cover : kind >= PART.shell) && corners.some((k) => position.getY(k) > height)) kept.push(...corners);
  }
  const part = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
  part.setIndex(kept);
  return part;
}

/** Models of every kind of car in traffic, made when first needed. */
export class Fleet {
  readonly models = new Map<ArchetypeId, BodyModel>();
  private readonly wheels: Wheels;
  private readonly farWheels: Wheels;
  /** Whether cars that only a mirror shows are drawn from simple models. */
  simpleInMirrors = false;
  /** Beyond this many metres from the eye, cars are drawn from simple models. */
  simpleFrom = 150;
  private readonly eye = new Vector3();
  private readonly view = new Frustum();
  private readonly around = new Sphere();
  /** How far outside the picture something may be and still matter, such as by its shadow; infinite to draw everything. */
  private margin = Infinity;
  private mirrored = false;

  constructor(private readonly scene: Scene, private readonly capacity: number, private readonly sheetSize: number) {
    this.wheels = new Wheels(capacity * 12, 20);
    this.farWheels = new Wheels(capacity * 12, 8);
    scene.add(this.wheels.mesh, this.farWheels.mesh);
  }

  get(id: ArchetypeId) {
    let model = this.models.get(id);
    if (!model) {
      model = new BodyModel(id, this.capacity, 'traffic', this.sheetSize * (id === 'city_bus' ? 2 : 1));
      this.models.set(id, model);
      this.scene.add(model.mesh);
    }
    return model;
  }

  /** Settles where the eye is, and which cars it can see. `margin` as above; `mirrored` if a mirror is drawn too. */
  look(camera: Camera, margin: number, mirrored: boolean) {
    this.mirrored = mirrored;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.view.setFromProjectionMatrix(world.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.margin = margin;
  }

  /** Draws a car, unless it is out of sight. `ground` is its place on the road, `body` that of the body on its springs. */
  add(id: ArchetypeId, ground: Matrix4, body: Matrix4, paint: Color, lights: Lights, seed: number, roll: number, steer: number, blur: number, rim: Color) {
    const { length, z0, z1 } = bodyOf(id);
    const { around, eye } = this;
    around.center.set(0, 1.5, (z0 + z1) / 2).applyMatrix4(ground);
    around.radius = length / 2 + 2 + (this.mirrored ? 0 : this.margin);
    const seen = this.view.intersectsSphere(around);
    if (!seen && !this.mirrored && this.margin < Infinity) return false;
    // Small mirrors do not show how simple a model is
    const distant = around.center.distanceTo(eye) > this.simpleFrom || (this.simpleInMirrors && this.mirrored && !seen);
    this.get(id).add(body, paint, lights, seed, distant);
    addWheels(distant ? this.farWheels : this.wheels, id, ground, roll, steer, blur, rim);
    return true;
  }

  begin() {
    this.wheels.begin();
    this.farWheels.begin();
    for (const model of this.models.values()) model.begin();
  }

  end() {
    this.wheels.end();
    this.farWheels.end();
    for (const model of this.models.values()) model.end();
  }
}
