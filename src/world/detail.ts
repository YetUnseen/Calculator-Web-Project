import { BufferAttribute, BufferGeometry, Vector3, type Camera, type InstancedMesh, type Mesh, type OrthographicCamera } from 'three';
import type { Builder } from '../render/Builder';

/** Up to how many metres away things are drawn: what is big always, what is smaller only nearer. */
export const REACH = [Infinity, 430, 170] as const;
export type Level = 0 | 1 | 2;

const middle = new Vector3(), eye = new Vector3();
const isWidest = (shadowCamera: Camera) => (shadowCamera as OrthographicCamera).right > 240;

/**
 * Leaves small things out of a mesh where nobody would see them: far away, and in the widest of the shadow maps.
 * `show` is told how many levels to draw, just before the mesh is drawn. Costs no draw calls of its own.
 */
function thinOut(mesh: Mesh, show: (levels: number) => void) {
  const levels = (camera: Camera) => {
    const far = middle.setFromMatrixPosition(mesh.matrixWorld).distanceTo(eye.setFromMatrixPosition(camera.matrixWorld)) - 72;
    return far < REACH[2] ? 3 : far < REACH[1] ? 2 : 1;
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => show(levels(camera));
  mesh.onBeforeShadow = (_renderer, _object, camera, shadowCamera) => show(Math.min(levels(camera), isWidest(shadowCamera) ? 1 : 3));
}

/** `ends` says where each level ends in the list of instances. */
export function thinInstances(mesh: InstancedMesh, ends: readonly number[]) {
  thinOut(mesh, (levels) => { mesh.count = ends[levels - 1]; });
}

/** Joins builders into one geometry, the first on top of the list. `ends` says where each ends in the index. */
export function layered(builders: readonly Builder[]) {
  const total = builders.reduce((sum, b) => sum + b.vertexCount, 0);
  const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), colors = new Float32Array(total * 3), surface = new Float32Array(total * 4);
  const index = new (total > 65535 ? Uint32Array : Uint16Array)(builders.reduce((sum, b) => sum + b.index.length, 0));
  const ends: number[] = [];
  let vertex = 0, at = 0;
  for (const b of builders) {
    position.set(b.positions, vertex * 3);
    normal.set(b.normals, vertex * 3);
    colors.set(b.colors, vertex * 3);
    surface.set(b.surfaces, vertex * 4);
    for (const i of b.index) index[at++] = i + vertex;
    vertex += b.vertexCount;
    ends.push(at);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setAttribute('aSurface', new BufferAttribute(surface, 4));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return { geometry, ends };
}

export function thinGeometry(mesh: Mesh, ends: readonly number[]) {
  thinOut(mesh, (levels) => mesh.geometry.setDrawRange(0, ends[Math.min(levels, ends.length) - 1]));
}

/** Keeps a mesh out of the widest shadow map, where its shadow would be a few dots at best. */
export function shadowsNearby(mesh: Mesh | InstancedMesh) {
  let count = 0;
  const instanced = 'isInstancedMesh' in mesh;
  mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
    count = instanced ? mesh.count : mesh.geometry.drawRange.count;
    if (!isWidest(shadowCamera)) return;
    if (instanced) mesh.count = 0;
    else mesh.geometry.setDrawRange(0, 0);
  };
  mesh.onAfterShadow = () => {
    if (instanced) mesh.count = count;
    else mesh.geometry.setDrawRange(0, count);
  };
}
