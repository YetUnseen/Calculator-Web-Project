import * as THREE from 'three';

const REAR = { width: 320, height: 144, fov: 48 };
const SIDE = { width: 144, height: 112, fov: 44 };
const FRAMES_PER_UPDATE = 2;

const makeTarget = ({ width, height }) => new THREE.WebGLRenderTarget(width, height, {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  generateMipmaps: false
});

/** Live mirrors: one on the HUD, and three inside the car. */
export class Mirrors {
  constructor(renderer, scene, env) {
    this.renderer = renderer;
    this.scene = scene;
    this.env = env;
    this._rear = makeTarget(REAR);
    this._left = makeTarget(SIDE);
    this._right = makeTarget(SIDE);
    this.textures = { rear: this._rear.texture, left: this._left.texture, right: this._right.texture };
    this._camera = new THREE.PerspectiveCamera(REAR.fov, REAR.width / REAR.height, 0.3, 420);
    this._from = {};
    this._to = {};
    this._frame = 0;
    this._next = 0;

    const quad = new THREE.PlaneGeometry(2, 2);
    const { uv } = quad.attributes;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this._hudScene = new THREE.Scene();
    this._hudScene.add(new THREE.Mesh(quad, new THREE.MeshBasicMaterial({
      map: this.textures.rear, depthTest: false, depthWrite: false
    })));
    this._hudCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  }

  /** Redraw on the next update, whichever frame it falls on. */
  refresh() {
    this._frame = 0;
  }

  _draw(target, shape, view, fromS, fromD, height, toS, toD, toHeight) {
    const camera = this._camera;
    const aspect = shape.width / shape.height;
    if (camera.fov !== shape.fov || camera.aspect !== aspect) {
      camera.fov = shape.fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const from = this.env.project(view.s + fromS, view.d + fromD, this._from, height);
    camera.position.set(from.x, from.y, from.z);
    const to = this.env.project(view.s + toS, view.d + toD, this._to, toHeight);
    camera.lookAt(to.x, to.y, to.z);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, camera);
  }

  /**
   * Redraws the HUD mirror every other frame. Inside the car there are three, which take turns:
   * one a frame, the middle one twice as often as the others.
   * @param {boolean} inside also draw the side mirrors
   */
  update(view, car, inside) {
    if (this._frame++ % FRAMES_PER_UPDATE !== 0 && !inside) return;
    const { renderer } = this;
    const isTruck = car.spec.id === 'big_rig';
    const swing = Math.sin(view.yawRel);
    const autoShadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    car.group.visible = false;

    const slot = inside ? this._next++ % 4 : 0;
    if (slot % 2 === 0) {
      this._draw(this._rear, REAR, view, isTruck ? 3.5 : 0.5, 0, isTruck ? 2.55 : 1.38, -65, -swing * 55, isTruck ? 1.45 : 1.05);
    } else {
      const side = slot === 1 ? -1 : 1;
      const out = isTruck ? 1.48 : 1.15;
      this._draw(
        side < 0 ? this._left : this._right, SIDE, view,
        isTruck ? 4 : 0.1, side * out, isTruck ? 2.25 : 1.12,
        -45, side * (out + 3.1) - swing * 38, isTruck ? 1.35 : 0.95
      );
    }

    renderer.setRenderTarget(null);
    car.group.visible = true;
    renderer.shadowMap.autoUpdate = autoShadows;
  }

  /** Copies the rear mirror onto the screen. `rect`: x, y (from the bottom), width and height in CSS pixels. */
  drawOnScreen(rect) {
    const { renderer } = this;
    renderer.setScissorTest(true);
    renderer.setViewport(rect.x, rect.y, rect.width, rect.height);
    renderer.setScissor(rect.x, rect.y, rect.width, rect.height);
    renderer.render(this._hudScene, this._hudCamera);
    renderer.setScissorTest(false);
  }
}
