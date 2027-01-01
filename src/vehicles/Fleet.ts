import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedInterleavedBuffer, InstancedMesh,
  InterleavedBufferAttribute, Matrix4, Quaternion, Sphere, Vector3, type Camera, type Material, type Scene
} from 'three';
import type { ArchetypeId } from '../data/archetypes';
import { Builder } from '../render/Builder';
import { LAYERS } from '../render/Mirrors';
import { ORDER } from '../render/shared';
import { buildShell, buildWells, Lines, PART } from './bodyGeometry';
import { blankSheets, paintBody, type BodySheets } from './bodyPaint';
import { buildParts, type Looks } from './bodyParts';
import { Casters } from './Casters';
import { paintDesign } from './designPaint';
import { addModel, hasFullModel, MODEL, modelInfo } from './models';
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

/** Numbers that say where a car is and how it looks: its matrix, paint, the state of its lights, and its beacon and seed. */
const EACH = 25;

/** Any number of cars drawn at once from one geometry. */
class Batch {
  readonly mesh: InstancedMesh;
  private readonly cars: InstancedInterleavedBuffer;
  count = 0;
  /** Not drawn for now, whatever is in it. */
  hidden = false;

  constructor(geometry: BufferGeometry, material: Material, private readonly capacity: number) {
    if (geometry.hasAttribute('color')) {
      geometry.setAttribute('aColour', geometry.getAttribute('color') as BufferAttribute);
      geometry.deleteAttribute('color');
    }
    // All of it side by side, so that it goes to the graphics card in one piece
    const cars = this.cars = new InstancedInterleavedBuffer(new Float32Array(capacity * EACH), EACH);
    cars.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aPaint', new InterleavedBufferAttribute(cars, 3, 16));
    geometry.setAttribute('aState', new InterleavedBufferAttribute(cars, 4, 19));
    geometry.setAttribute('aExtra', new InterleavedBufferAttribute(cars, 2, 23));
    this.mesh = new InstancedMesh(geometry, material, 0);
    this.mesh.instanceMatrix = new InterleavedBufferAttribute(cars, 16, 0) as unknown as InstancedBufferAttribute;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ORDER.car;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  /** Another one of the same model, for cars of its own. */
  twin() {
    const { geometry, material } = this.mesh, copy = new BufferGeometry();
    for (const name of ['position', 'normal', 'aSurface', 'aColour']) copy.setAttribute(name, geometry.getAttribute(name));
    copy.setIndex(geometry.getIndex());
    return new Batch(copy, material as Material, this.capacity);
  }

  add(matrix: Matrix4, paint: Color, lights: Lights, seed: number) {
    if (this.count >= this.capacity) return;
    const array = this.cars.array as Float32Array, i = this.count++ * EACH;
    matrix.toArray(array, i);
    array[i + 16] = paint.r;
    array[i + 17] = paint.g;
    array[i + 18] = paint.b;
    array[i + 19] = lights.brake;
    array[i + 20] = lights.on;
    array[i + 21] = lights.left;
    array[i + 22] = lights.right;
    array[i + 23] = lights.beacon;
    array[i + 24] = seed;
  }

  end() {
    const { mesh, cars } = this;
    mesh.count = this.count;
    mesh.visible = this.count > 0 && !this.hidden;
    if (!this.count) return;
    cars.clearUpdateRanges();
    cars.addUpdateRange(0, this.count * EACH);
    cars.needsUpdate = true;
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
  /** A much simpler model for cars in the distance, and both models once more for mirrors: made when first needed. */
  private far: Batch | null = null;
  private nearBehind: Batch | null = null;
  private farBehind: Batch | null = null;
  /** The glass, and the inside of the shell: as the driver sees it, and a simpler one seen through the glass. */
  private readonly windows: InstancedMesh[] = [];
  private lining: Batch | null = null;
  private readonly plain: boolean;
  /** Made in Blender, rather than from curves and pictures. */
  readonly modelled: boolean;
  /** Whether nothing finer can be had: a full model that is still on its way is stood in for by its light version. */
  readonly whole: boolean;

  constructor(readonly id: ArchetypeId, readonly capacity: number, detail: Detail, sheetSize: number, private readonly looks?: Looks) {
    const lines = this.lines = new Lines(bodyOf(id));
    const b = new Builder();
    this.plain = detail === 'plain';
    const fine = detail !== 'traffic';
    const [sections, around] = DETAIL[detail];
    this.modelled = modelInfo(id) !== null;
    this.whole = detail !== 'full' || hasFullModel(id);
    if (this.modelled) addModel(b, id, detail === 'full' ? MODEL.full : MODEL.light, lines.body.z0, looks);
    else {
      buildShell(b, lines, sections, around);
      buildWells(b, lines, detail === 'full' ? 28 : 14);
    }
    buildParts(b, lines, looks, fine, this.modelled);
    this.sheets = this.modelled ? blankSheets() : lines.body.shape.design ? paintDesign(lines, sheetSize, looks) : paintBody(lines, sheetSize);
    this.uniforms = bodyUniforms(lines, this.sheets);
    if (this.modelled) this.uniforms.uReal.value = 1;
    this.near = new Batch(b.build(), vehicleMaterial(this.uniforms), capacity);
    this.mesh = this.near.mesh;
  }

  /** Makes the windows see-through, for a car with a cabin of its own. Gives the glass, and the inside of the shell. */
  openWindows() {
    this.uniforms.uOpen.value = 1;
    const { geometry } = this.mesh;
    const { height } = this.lines.body;
    if (this.modelled && !this.plain) {
      const b = new Builder();
      addModel(b, this.id, MODEL.light, this.lines.body.z0, this.looks);
      const lining = this.lining = new Batch(b.build(), vehicleMaterial(this.uniforms, 'lining', 0.012), this.capacity);
      lining.mesh.geometry.setIndex(shellAbove(lining.mesh.geometry, height * 0.25, 'lining').getIndex());
      lining.mesh.castShadow = false;
    }
    for (const kind of ['lining', 'glass'] as const) {
      const part = shellAbove(geometry, height * (kind === 'glass' ? 0.4 : 0.25), this.modelled ? kind : null);
      const mesh = new InstancedMesh(part, vehicleMaterial(this.uniforms, kind), 0);
      mesh.instanceMatrix = this.mesh.instanceMatrix;
      mesh.frustumCulled = false;
      mesh.renderOrder = kind === 'glass' ? 12 : ORDER.car;
      mesh.count = 1;
      this.windows.push(mesh);
    }
    return this.lining ? [...this.windows, this.lining.mesh] : this.windows;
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
    lining.visible = inside || (outside && !this.lining);
    if (this.lining) {
      this.lining.hidden = !outside;
      this.lining.mesh.visible = outside;
    }
    glass.visible = outside;
  }

  /** Puts a batch into the scene beside the first one. */
  private join(batch: Batch, layer?: number) {
    batch.mesh.castShadow = this.mesh.castShadow;
    batch.mesh.layers.mask = this.mesh.layers.mask;
    if (layer !== undefined) batch.mesh.layers.set(layer);
    this.mesh.parent?.add(batch.mesh);
    return batch;
  }

  /** Gives the simple model, the first time to be put into the scene. */
  private simple() {
    if (this.far) return this.far;
    const { lines, mesh } = this;
    const b = new Builder();
    if (this.modelled) addModel(b, this.id, MODEL.far, lines.body.z0, this.looks);
    else buildShell(b, lines, DETAIL.far[0], DETAIL.far[1]);
    buildParts(b, lines, this.looks, false, this.modelled);
    return this.far = this.join(new Batch(b.build(), mesh.material as Material, this.capacity));
  }

  private get batches() {
    return [this.near, this.far, this.nearBehind, this.farBehind, this.lining];
  }

  begin() {
    for (const batch of this.batches) if (batch) batch.count = 0;
  }

  add(matrix: Matrix4, paint: Color, lights: Lights, seed: number, distant = false) {
    (distant ? this.simple() : this.near).add(matrix, paint, lights, seed);
    this.lining?.add(matrix, paint, lights, seed);
  }

  /** Adds a car to what only mirrors show. */
  addBehind(matrix: Matrix4, paint: Color, lights: Lights, seed: number, distant: boolean) {
    const batch = distant
      ? this.farBehind ??= this.join(this.simple().twin(), LAYERS.mirror)
      : this.nearBehind ??= this.join(this.near.twin(), LAYERS.mirror);
    batch.add(matrix, paint, lights, seed);
  }

  end() {
    for (const batch of this.batches) batch?.end();
  }

  /** Frees the model, except for its materials, which it hands over: see `PlayerCar.dispose()`. */
  dispose(): Material[] {
    const { batches, windows } = this;
    for (const mesh of [...batches.flatMap((batch) => (batch ? [batch.mesh] : [])), ...windows]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    for (const texture of Object.values(this.sheets)) {
      texture.dispose();
      // Large pictures; not left for the collector to find
      (texture.image as HTMLCanvasElement).width = 0;
    }
    return [this.mesh, ...windows, ...(this.lining ? [this.lining.mesh] : [])].map(({ material }) => material as Material);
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

/** Further than this many metres from a wheel, its edge looks round enough with few corners. */
const ROUND_WHEELS = 40;

/** Models of every kind of car in traffic, made when first needed. */
export class Fleet {
  readonly models = new Map<ArchetypeId, BodyModel>();
  /** Nearby, far away, and in mirrors. */
  private readonly wheels: readonly [Wheels, Wheels, Wheels];
  private readonly casters: Casters;
  /** Beyond this many metres from the eye, cars are drawn from simple models; beyond the second number also in mirrors. */
  simpleFrom: readonly [number, number] = [150, 20];
  private readonly eye = new Vector3();
  private readonly view = new Frustum();
  private readonly around = new Sphere();
  /** How far outside the picture something may be and still matter by its shadow; infinite to draw everything. */
  private margin = Infinity;
  /** Where the mirrors are, and where they look; null if none is drawn. */
  private mirror: Matrix4 | null = null;
  private readonly mirrorAt = new Vector3();
  private readonly mirrorTo = new Vector3();

  constructor(private readonly scene: Scene, private readonly capacity: number, private readonly sheetSize: number) {
    this.wheels = [new Wheels(capacity * 12, 20), new Wheels(capacity * 12, 8), new Wheels(capacity * 12, 12)];
    this.wheels.forEach(({ mesh }, i) => {
      mesh.castShadow = false;
      mesh.layers.set(i === 2 ? LAYERS.mirror : LAYERS.straight);
      scene.add(mesh);
    });
    this.casters = new Casters(scene, capacity);
  }

  get(id: ArchetypeId) {
    let model = this.models.get(id);
    if (!model) {
      model = new BodyModel(id, this.capacity, 'traffic', this.sheetSize * (id === 'city_bus' ? 2 : 1));
      model.mesh.castShadow = false;
      model.mesh.layers.set(LAYERS.straight);
      this.models.set(id, model);
      this.scene.add(model.mesh);
      this.casters.know(id);
    }
    return model;
  }

  /**
   * Settles where the eye is, and which cars it can see.
   * @param margin as above
   * @param mirror the place of the car whose mirrors are drawn this time, or null
   */
  look(camera: Camera, margin: number, mirror: Matrix4 | null) {
    this.mirror = mirror;
    if (mirror) {
      this.mirrorAt.setFromMatrixPosition(mirror);
      this.mirrorTo.setFromMatrixColumn(mirror, 2);
    }
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.view.setFromProjectionMatrix(world.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.margin = margin;
  }

  /** Draws a car, unless it is out of sight. `ground` is its place on the road, `body` that of the body on its springs. */
  add(id: ArchetypeId, ground: Matrix4, body: Matrix4, paint: Color, lights: Lights, seed: number, roll: number, steer: number, blur: number, rim: Color) {
    const { length, z0, z1 } = bodyOf(id);
    const { around, eye, margin, simpleFrom } = this;
    const { center } = around.set(place.set(0, 1.5, (z0 + z1) / 2).applyMatrix4(ground), length / 2 + 2);
    const away = center.distanceTo(eye), model = this.get(id);
    const seen = this.view.intersectsSphere(around) || margin === Infinity;
    const behind = this.mirror !== null && place.copy(center).sub(this.mirrorAt).dot(this.mirrorTo) > -length / 2 - 2;
    if (seen) {
      model.add(body, paint, lights, seed, away > simpleFrom[0]);
      addWheels(this.wheels[away > ROUND_WHEELS ? 1 : 0], id, ground, roll, steer, blur, rim);
    }
    if (behind) {
      model.addBehind(body, paint, lights, seed, center.distanceTo(this.mirrorAt) > simpleFrom[1]);
      addWheels(this.wheels[2], id, ground, roll, steer, blur, rim);
    }
    around.radius += margin;
    const casts = seen || this.view.intersectsSphere(around);
    if (casts) this.casters.add(id, body, away);
    return casts || behind;
  }

  /** Readies the shadows for a map that reaches so many metres from the eye, or takes them away again with 0. */
  cast(reach: number) {
    this.casters.show(reach);
  }

  begin() {
    for (const wheels of this.wheels) wheels.begin();
    this.casters.begin();
    for (const model of this.models.values()) model.begin();
  }

  end() {
    for (const wheels of this.wheels) wheels.end();
    this.casters.end();
    for (const model of this.models.values()) model.end();
  }
}
