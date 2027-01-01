import { Frustum, Matrix4, OrthographicCamera, Plane, ShaderChunk, Vector3, Vector4, type Light, type PerspectiveCamera } from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { SunLightShadow } from 'three/examples/jsm/lights/SunLightShadow.js';

/** Most maps the shaders look at: one near and sharp, the next ones wider and coarser. */
export const MAX_CASCADES = 3;
/** Part of each map's depth in which it gives way to the next. */
const FADE = 0.12;
/** Softness of each map's edges in texels. The near ones have small texels, so they need more for the same width. */
const SOFTNESS = '(i==0?2.4:i==1?1.5:1.)';

ShaderChunk.shadowmap_pars_fragment = ShaderChunk.shadowmap_pars_fragment
  .replace('#define SUN_LIGHT_CASCADES 2', `#define SUN_LIGHT_CASCADES ${MAX_CASCADES}`)
  .replace(/sunLightShadow\.shadowRadius,(\s*sunShadowMatrix)/, `sunLightShadow.shadowRadius*${SOFTNESS},$1`);

/** What three keeps to itself, but has to know about one more map. */
interface Internals {
  _cameras: OrthographicCamera[];
  _matrices: Matrix4[];
  _frustums: Frustum[];
  _cascadeData: Vector4[];
  _viewports: Vector4[];
  _viewportCount: number;
  _frameExtents: { set(x: number, y: number): void };
  _updateMatrix(camera: OrthographicCamera, matrix: Matrix4, frustum: Frustum, viewport: Vector4): void;
}

const NOWHERE = new Frustum(...Array.from({ length: 6 }, () => new Plane(new Vector3(0, 1, 0), -1e9)));

const orientation = new Matrix4(), toLight = new Matrix4();
const direction = new Vector3(), up = new Vector3(), center = new Vector3();
const near4 = [0, 1, 2, 3].map(() => new Vector3()), far4 = [0, 1, 2, 3].map(() => new Vector3());
const corners = Array.from({ length: 8 }, () => new Vector3());

/** Shadows of the sun in up to three maps, each fitted to a slice of the view. */
export class SunShadow extends SunLightShadow {
  /** How far each map reaches, in metres from the eye. */
  reach: readonly number[] = [30, 200];
  /** Whether the maps are being drawn just now; called before each of them. */
  drawing = false;
  onMap: ((index: number) => void) | null = null;

  constructor() {
    super();
    const own = this as unknown as Internals;
    while (own._cameras.length < MAX_CASCADES) {
      own._cameras.push(new OrthographicCamera());
      own._matrices.push(new Matrix4());
      own._frustums.push(new Frustum());
      own._cascadeData.push(new Vector4());
      own._viewports.push(new Vector4());
    }
    own._viewportCount = MAX_CASCADES;
  }

  setReach(reach: readonly number[]) {
    this.reach = reach;
    (this as unknown as Internals)._frameExtents.set(Math.max(1, reach.length), 1);
  }

  override getFrustum(index = 0): Frustum {
    if (this.drawing) this.onMap?.(index);
    return index < this.reach.length ? super.getFrustum(index) : NOWHERE;
  }

  /** The shaders know of all maps, but only those in use are drawn. */
  override getViewportCount() {
    return this.drawing ? this.reach.length : MAX_CASCADES;
  }

  override updateMatrices(light: Light, view?: PerspectiveCamera) {
    if (!view) return;
    const own = this as unknown as Internals;
    const { reach, camera, mapSize } = this;
    const inset = Math.min(0.25, (Math.ceil(this.radius * 2.4) + 1) / mapSize.x);
    const resolution = mapSize.x * (1 - 2 * inset);
    const nearest = view.near, furthest = reach[reach.length - 1];

    direction.setFromMatrixPosition(light.matrixWorld).negate().normalize();
    up.set(0, 1, 0);
    if (Math.abs(up.dot(direction)) > 0.99) up.set(0, 0, 1);
    orientation.lookAt(center.set(0, 0, 0), direction, up);
    toLight.copy(orientation).transpose().multiply(view.matrixWorld);

    let ceiling = -Infinity;
    for (let i = 0; i < 4; i++) {
      const corner = near4[i].set(i < 2 ? 1 : -1, i % 3 ? -1 : 1, -1).applyMatrix4(view.projectionMatrixInverse);
      far4[i].copy(corner).multiplyScalar(furthest / nearest).applyMatrix4(toLight);
      corner.applyMatrix4(toLight);
      ceiling = Math.max(ceiling, corner.z, far4[i].z);
    }
    // Whatever stands between the sun and the view casts into it, too
    ceiling += Math.max(260, furthest * 0.6);

    for (let i = 0; i < MAX_CASCADES; i++) {
      const data = own._cascadeData[i];
      if (i >= reach.length) {
        data.set(1e11, 1e11, 1e11, 0);
        own._viewports[i].set(0, 0, 0, 0);
        continue;
      }
      own._viewports[i].set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset);
      const from = i ? own._cascadeData[i - 1].z : nearest, to = reach[i];
      data.set(i ? from : -1e10, to, to - FADE * (to - (i ? reach[i - 1] : nearest)), 0);

      // A ball around the slice, so the map does not change size as the view turns
      const a = (from - nearest) / (furthest - nearest), b = (to - nearest) / (furthest - nearest);
      center.set(0, 0, 0);
      for (let j = 0; j < 4; j++) {
        center.add(corners[j * 2].lerpVectors(near4[j], far4[j], a)).add(corners[j * 2 + 1].lerpVectors(near4[j], far4[j], b));
      }
      center.multiplyScalar(1 / 8);
      let radius = 0, lowest = Infinity;
      for (const corner of corners) {
        radius = Math.max(radius, corner.distanceTo(center));
        lowest = Math.min(lowest, corner.z);
      }
      // Moves in whole texels, or the edges would shimmer
      radius /= 1 - 1 / resolution;
      const texel = (2 * radius) / resolution;
      center.x = Math.round(center.x / texel) * texel;
      center.y = Math.round(center.y / texel) * texel;
      center.z = ceiling + camera.near;
      center.applyMatrix4(orientation);

      const eye = own._cameras[i];
      eye.position.copy(center);
      eye.quaternion.setFromRotationMatrix(orientation);
      eye.left = eye.bottom = -radius;
      eye.right = eye.top = radius;
      eye.near = camera.near;
      eye.far = ceiling - lowest + 2 * camera.near + 40;
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
      own._updateMatrix(eye, own._matrices[i], own._frustums[i], own._viewports[i]);
    }
  }

  /** For shaders of our own: the maps' matrices, and between which depths each is used. */
  get cascades() {
    const { _matrices, _cascadeData } = this as unknown as Internals;
    return { matrices: _matrices, depths: _cascadeData };
  }
}

/** The sun, or the moon. */
export class Sun extends SunLight {
  override shadow = new SunShadow();
}
