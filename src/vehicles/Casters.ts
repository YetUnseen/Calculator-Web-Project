import {
  BufferAttribute, BufferGeometry, DataTexture, DataUtils, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshDepthMaterial, RGBAFormat, type Matrix4, type Scene
} from 'three';
import type { ArchetypeId } from '../data/archetypes';
import { send } from '../render/buffers';
import { Builder } from '../render/Builder';
import { buildShell, Lines } from './bodyGeometry';
import { buildParts, type Looks } from './bodyParts';
import { addModel, MODEL, modelInfo } from './models';
import { bodyOf } from './shapes';

/**
 * What throws the shadows of vehicles: much simpler models than those one sees, all drawn in one go. They are only in the scene
 * while the shadow maps are drawn, see `View`.
 */

/** Something to stand in for a vehicle, its wheels standing still. Gives all corners of its triangles, or with `b` adds them there. */
function standIn(id: ArchetypeId, fine: boolean, looks?: Looks, b = new Builder()) {
  const body = bodyOf(id), lines = new Lines(body), modelled = modelInfo(id) !== null;
  if (modelled) addModel(b, id, fine ? MODEL.light : MODEL.far, body.z0, looks);
  else buildShell(b, lines, fine ? 40 : 14, fine ? 0.8 : 0.4);
  // A trailer, or what was added in the garage
  if (looks || body.length > body.z1 - body.z0 + 1) buildParts(b, lines, looks, false, modelled);
  const sides = fine ? 20 : 8;
  for (const { z, tyre: [out, radius, width], twin } of body.axles) {
    for (const side of [1, -1]) {
      const outer = out + width / 2, inner = outer - width - (twin ? body.wheelWidth + 0.03 : 0);
      b.at(side > 0 ? outer : -inner, radius, z, () => b.lathe([[0, inner - outer], [radius, inner - outer], [radius, 0], [0, 0]], sides), 0, 0, -Math.PI / 2);
    }
  }
  return b;
}

const ROW = 1024;
/** Vehicles with more corners than this, such as lorries, are drawn apart, so that the others need not carry their number. */
const SMALL = 5100;

/** Vehicles drawn at once, though they differ: the corners of every kind lie in a picture, where each finds its own. */
class Shelf {
  readonly mesh: InstancedMesh;
  private readonly kind: InstancedBufferAttribute;
  /** Row of the picture at which each kind begins. */
  readonly kinds = new Map<ArchetypeId, number>();
  private readonly corners = new Map<ArchetypeId, Float32Array>();
  private readonly uniforms = { uShapes: { value: null as DataTexture | null } };
  private stale = false;
  count = 0;

  constructor(private readonly capacity: number) {
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aKind; uniform highp sampler2D uShapes;')
        .replace('#include <begin_vertex>', `int corner=int(position.x); vec3 transformed=texelFetch(uShapes,ivec2(corner%${ROW},int(aKind)+corner/${ROW}),0).xyz;`);
    };
    depth.customProgramCacheKey = () => 'caster';
    this.mesh = new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), capacity);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.kind = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.kind.setUsage(DynamicDrawUsage);
  }

  put(id: ArchetypeId, corners: Float32Array) {
    this.corners.set(id, corners);
    this.stale = true;
  }

  add(id: ArchetypeId, matrix: Matrix4) {
    if (this.count >= this.capacity) return;
    if (this.stale) this.draw();
    matrix.toArray(this.mesh.instanceMatrix.array, this.count * 16);
    this.kind.array[this.count++] = this.kinds.get(id)!;
  }

  end() {
    send(this.mesh.instanceMatrix, this.count);
    send(this.kind, this.count);
  }

  private draw() {
    this.stale = false;
    let rows = 0, most = 0;
    for (const [id, { length }] of this.corners) {
      this.kinds.set(id, rows);
      rows += Math.ceil(length / 3 / ROW);
      most = Math.max(most, length / 3);
    }
    // What one vehicle has less than another is left at a single point, and so draws nothing
    for (const [id, { length }] of this.corners) {
      const own = Math.ceil(length / 3 / ROW), room = Math.ceil(most / ROW);
      if (own < room && this.kinds.get(id)! + room > rows) rows = this.kinds.get(id)! + room;
    }
    const picture = new Uint16Array(ROW * rows * 4);
    for (const [id, corners] of this.corners) {
      const from = this.kinds.get(id)! * ROW * 4;
      for (let i = 0, at = from; i < corners.length; i += 3, at += 4) {
        for (let c = 0; c < 3; c++) picture[at + c] = DataUtils.toHalfFloat(corners[i + c]);
      }
    }
    this.uniforms.uShapes.value?.dispose();
    const texture = this.uniforms.uShapes.value = new DataTexture(picture, ROW, rows, RGBAFormat, HalfFloatType);
    texture.needsUpdate = true;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from({ length: most }, (_, i) => i), 1));
    geometry.setAttribute('aKind', this.kind);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
  }
}

interface Car { id: ArchetypeId; matrix: Matrix4; away: number }

/** The shadows of all cars in traffic. */
export class Casters {
  private readonly small: Shelf;
  private readonly large: Shelf;
  private readonly shelves = new Map<ArchetypeId, Shelf>();
  private readonly cars: Car[] = [];
  private count = 0;

  constructor(scene: Scene, capacity: number) {
    this.small = new Shelf(capacity);
    this.large = new Shelf(capacity);
    scene.add(this.small.mesh, this.large.mesh);
  }

  /** Gets a kind of vehicle ready. */
  know(id: ArchetypeId) {
    if (this.shelves.has(id)) return;
    const { positions, index } = standIn(id, false);
    const corners: number[] = [], at = (k: number) => positions.slice(index[k] * 3, index[k] * 3 + 3);
    for (let i = 0; i < index.length; i += 3) {
      const a = at(i), b = at(i + 1), c = at(i + 2);
      if ([0, 1, 2].some((k) => a[k] !== b[k]) && [0, 1, 2].some((k) => b[k] !== c[k]) && [0, 1, 2].some((k) => a[k] !== c[k])) corners.push(...a, ...b, ...c);
    }
    const shelf = corners.length > SMALL * 3 ? this.large : this.small;
    shelf.put(id, new Float32Array(corners));
    this.shelves.set(id, shelf);
  }

  begin() {
    this.count = 0;
  }

  /** @param away how far it is from the eye */
  add(id: ArchetypeId, matrix: Matrix4, away: number) {
    const car = this.cars[this.count++] ??= { id, matrix: matrix.clone(), away };
    car.id = id;
    car.away = away;
    car.matrix.copy(matrix);
  }

  /** The nearest come first, so that a map which does not reach far draws only the first few. */
  end() {
    this.cars.length = this.count;
    this.cars.sort(byDistance);
    this.small.count = this.large.count = 0;
    for (const { id, matrix } of this.cars) this.shelves.get(id)!.add(id, matrix);
    this.small.end();
    this.large.end();
  }

  /** Readies the cars whose shadows a map can show, if it reaches so many metres from the eye; 0 takes them all away. */
  show(reach: number) {
    let small = 0, large = 0;
    for (const { id, away } of this.cars) {
      if (away > reach) break;
      if (this.shelves.get(id) === this.small) small++;
      else large++;
    }
    for (const [{ mesh }, count] of [[this.small, small], [this.large, large]] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
    }
  }
}

const byDistance = (a: Car, b: Car) => a.away - b.away;

/** The shadow of the player's own car: a good likeness for the map of what is near, a rough one for the others. */
export class OwnCaster {
  readonly mesh: Mesh;
  private readonly fine: number;

  constructor(id: ArchetypeId, looks: Looks) {
    const b = standIn(id, true, looks);
    this.fine = b.index.length;
    standIn(id, false, looks, b);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(b.positions), 3));
    geometry.setIndex(b.index);
    this.mesh = new Mesh(geometry, new MeshBasicMaterial());
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = this.mesh.visible = this.mesh.matrixAutoUpdate = false;
  }

  /** @param map which shadow map comes next; -1 for none */
  show(map: number) {
    const { mesh, fine } = this;
    mesh.visible = map >= 0;
    mesh.geometry.setDrawRange(map > 0 ? fine : 0, map > 0 ? Infinity : fine);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}
