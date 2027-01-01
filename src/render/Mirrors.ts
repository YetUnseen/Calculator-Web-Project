import {
  HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, Scene, ShaderMaterial, Vector3, WebGLRenderTarget, type WebGLRenderer
} from 'three';
import type { PlayerCar } from '../vehicles/PlayerCar';
import { shared } from './shared';
import { screenTriangle } from './Sky';

const REAR = { width: 720, height: 176, fov: 17 };
const SIDE = { width: 256, height: 152, fov: 30 };
/** What is on the first of these layers is left out of mirrors, what is on the second shows nowhere else. */
export const LAYERS = { straight: 1, mirror: 2 } as const;

const target = ({ width, height }: { width: number; height: number }) =>
  new WebGLRenderTarget(width, height, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });

export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Live mirrors: one at the top of the screen, and three on the car when seen from the driver's seat. */
export class Mirrors {
  private readonly rear = target(REAR);
  private readonly left = target(SIDE);
  private readonly right = target(SIDE);
  readonly textures = { rear: this.rear.texture, left: this.left.texture, right: this.right.texture };
  private readonly camera = new PerspectiveCamera(REAR.fov, 1, 0.25, 900);
  private readonly overlay = new Scene();
  private readonly overlayUniforms = { tMap: { value: this.rear.texture }, uExposure: { value: 1 } };
  private readonly overlayCamera = new PerspectiveCamera();
  private frame = 0;
  private turn = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly scene: Scene) {
    this.camera.layers.enable(LAYERS.mirror);
    const quad = new Mesh(screenTriangle(), new ShaderMaterial({
      uniforms: this.overlayUniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D tMap; uniform float uExposure;
        const mat3 IN=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
        const mat3 OUT=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        void main(){ vec3 c=max(texture2D(tMap,vec2(1.-vUv.x,vUv.y)).rgb,0.)*uExposure*1.05; c=IN*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); c=clamp(OUT*c,0.,1.);
          gl_FragColor=vec4(mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)),1.); }`,
      depthTest: false, depthWrite: false
    }));
    quad.frustumCulled = false;
    this.overlay.add(quad);
  }

  /** Smaller pictures that show less of the distance, for slow computers. */
  setPlain(plain: boolean) {
    const share = plain ? 0.5 : 1;
    this.rear.setSize(REAR.width * share, REAR.height * share);
    for (const side of [this.left, this.right]) side.setSize(SIDE.width * share, SIDE.height * share);
    this.camera.far = plain ? 350 : 900;
  }

  /** Whether the next `update` will draw. */
  isDue(every: number) {
    return this.frame % every === 0;
  }

  /** Draw on the next update, whichever frame it falls on. */
  refresh() {
    this.frame = 0;
  }

  setExposure(exposure: number) {
    this.overlayUniforms.uExposure.value = exposure;
  }

  private draw(into: WebGLRenderTarget, { width, height, fov }: typeof REAR, car: PlayerCar, from: Vector3, to: Vector3) {
    const { camera, renderer } = this;
    camera.fov = fov;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.up.setFromMatrixColumn(car.ground, 1);
    camera.position.copy(from).applyMatrix4(car.ground);
    camera.lookAt(to.applyMatrix4(car.ground));
    camera.updateMatrixWorld();
    renderer.setRenderTarget(into);
    renderer.clear();
    renderer.render(this.scene, camera);
  }

  /**
   * @param inside the driver's own mirrors show, and take turns; otherwise only the one on the screen
   * @param every redraw once in so many frames
   */
  update(car: PlayerCar, inside: boolean, every: number) {
    if (this.frame++ % every !== 0) return;
    const { renderer } = this;
    const { autoUpdate } = renderer.shadowMap;
    const reflect = shared.uReflect.value;
    renderer.shadowMap.autoUpdate = false;
    shared.uReflect.value = 0;
    const cabin = car.cabin.visible;
    car.cabin.visible = false;
    const { shape } = car;
    const truck = shape.length > shape.z1 - shape.z0 + 1;
    const turn = inside ? this.turn++ % 4 : 0;
    if (turn % 2 === 0) {
      car.setVisible(false);
      const y = truck ? 2.7 : shape.height * 0.84;
      const z = truck ? shape.length / 2 : shape.z1 - 0.1;
      this.draw(this.rear, REAR, car, FROM.set(0, y, z), TO.set(0, y - 2, z + 60));
      car.setVisible(true);
    } else {
      const side = turn === 1 ? -1 : 1;
      const x = side * (shape.width / 2 + (truck ? 0.2 : 0.13)), y = truck ? 2.2 : shape.height * 0.66, z = shape.z0 + (truck ? 0.4 : shape.length * 0.33);
      this.draw(side < 0 ? this.left : this.right, SIDE, car, FROM.set(x, y, z), TO.set(x + side * 5.5, y - 1.4, z + 40));
    }
    car.cabin.visible = cabin;
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    shared.uReflect.value = reflect;
  }

  /** Copies the rear mirror to the screen; `rect` in CSS pixels, y counted from the bottom. */
  drawOnScreen(rect: ScreenRect) {
    const { renderer } = this;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.setViewport(rect.x, rect.y, rect.width, rect.height);
    renderer.setScissor(rect.x, rect.y, rect.width, rect.height);
    renderer.render(this.overlay, this.overlayCamera);
    renderer.setScissorTest(false);
  }
}

const FROM = new Vector3();
const TO = new Vector3();
