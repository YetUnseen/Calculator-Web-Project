import {
  BackSide, BoxGeometry, CanvasTexture, Color, DirectionalLight, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, Scene, SRGBColorSpace, Vector3, type ShaderMaterial, type WebGLRenderer, type WebGLRenderTarget, type Material
} from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { clamp } from '../core/math';
import type { CarSpecs } from '../sim/types';
import { loadFullModel } from '../vehicles/models';
import { PlayerCar } from '../vehicles/PlayerCar';
import { CarGlow } from '../vehicles/TrafficView';
import type { Look } from '../world/looks';
import { LOOKS } from '../world/looks';
import { propMaterial } from '../world/materials';
import { Builder } from './Builder';
import { SAFE_GLSL } from './glsl';
import { readAmbient } from './lite';
import { shared } from './shared';
import { SURFACE_GLSL } from './surfaceNames';

/** Half the size of the hall, its height, and how high the lights hang. */
const HALL = 34;
const CEILING = 5.6;
const TUBES = 5;
const TUBE_ROWS = [-7.5, -2.5, 2.5, 7.5];
const COLUMN_GRID = 10;

export const GARAGE_LOOK: Look = {
  ...LOOKS[0], ambient: 1, haze: [0, 0, 0.5], exposure: 1.05, saturation: 1.04, contrast: 1.06, bloom: 0.4
};

const FLOOR_SHADER = {
  name: 'GarageFloor',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tSurf: { value: null }, tMacro: { value: null }, tRipples: { value: null },
    uGlowColor: { value: new Color(0, 0, 0) }, uCar: { value: new Vector3(1, 1, 2.4) }
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vP;
    void main(){ vUv=textureMatrix*vec4(position,1.); vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: /* glsl */`
    #ifdef PLAIN
      #define SAMPLES 5
    #else
      #define SAMPLES 16
    #endif
    ${SURFACE_GLSL} uniform sampler2D tDiffuse; uniform vec3 uGlowColor, uCar; varying vec4 vUv; varying vec3 vP;
    float line(float x,float at,float half_){ float w=fwidth(x)+.004; return smoothstep(half_+w,half_-w,abs(x-at)); }
    void main(){
      vec4 k=relief(CONCRETE,vP.xz/3.4), kf=finish(CONCRETE,vP.xz/3.4), m=texture2D(tMacro,vP.xz/vec2(23.,17.));
      float wear=clamp(m.w*.8+k.b*.5,0.,1.);
      vec3 base=vec3(.082,.086,.09)*(.6+wear*.75)*kf.x;
      // Bays, painted on the floor
      float bay=abs(mod(vP.x+2.5,5.)-0.); bay=min(bay,5.-bay);
      float paint=line(bay,0.,.055)*step(abs(vP.z),3.4);
      paint=max(paint,line(abs(vP.z),3.4,.055)*step(abs(vP.x),2.5));
      paint*=mix(.6,1.,smoothstep(.15,.55,wear));
      base=mix(base,vec3(.62,.6,.54),paint*.85);
      // Pools of light below the tubes
      float light=.05;
      for(int i=0;i<4;i++){ float dx=vP.x-(-7.5+float(i)*5.); light+=.34*4.6/(4.6+dx*dx); }
      light*=.75+.25*cos(vP.z*.785); light*=exp(-dot(vP.xz,vP.xz)*.0022);
      vec3 c=base*light*2.3;
      vec2 toCar=max(abs(vP.xz)-uCar.xz,0.); c+=uGlowColor*exp(-dot(toCar,toCar)*2.2)*(.3+base*3.);
      // What the polish mirrors, blurred by the finish
      vec3 eye=normalize(cameraPosition-vP); float f=.045+.7*pow(1.-max(eye.y,0.),4.);
      vec2 uv=vUv.xy/vUv.w+slope(k)*.006;
      float spread=.004+.022*kf.y*wear; vec3 seen=vec3(0.);
      // Every sample stands for its share of the blurred spot: a coarser level of the mirror's picture, so that no pattern shows
      float level=max(0.,log2(spread*float(textureSize(tDiffuse,0).x)*2.2/sqrt(float(SAMPLES))));
      for(int i=0;i<SAMPLES;i++){ float r=sqrt((float(i)+.5)/float(SAMPLES))*spread, a=float(i)*2.4;
        seen+=min(textureLod(tDiffuse,uv+vec2(cos(a),sin(a)*1.8)*r,level).rgb,vec3(2.4)); }
      c+=seen/float(SAMPLES)*f*mix(1.,.55,wear)*(1.-paint*.5);
      gl_FragColor=vec4(c,1.); ${SAFE_GLSL}
    }`
};

/** The number painted on the walls. */
function muralTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#e9e6dc';
  g.font = '800 470px Overpass, sans-serif';
  g.textAlign = 'center';
  g.fillText('101', 512, 420);
  // Paint wears off concrete
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1500; i++) {
    g.globalAlpha = Math.random() * 0.5;
    g.fillRect(Math.random() * 1024, Math.random() * 512, Math.random() * 7, Math.random() * 3);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The part of the screen that is free for the car, in CSS pixels from the top left. */
export interface FreeArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The garage: a parking level where the player's car stands under rows of lights. */
export class Showroom {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(28, 1, 0.2, 160);
  car: PlayerCar | null = null;
  /** Materials of the car before this one. */
  private worn: Material[] = [];
  private readonly glow: CarGlow;
  private readonly floor: Reflector;
  private readonly near: Mesh;
  private environment: WebGLRenderTarget | null = null;
  private angle = 0.72;
  private height = 0.13;
  private spin = 0;
  private spinUp = 0;
  private idle = 0;
  private distance = 9;
  private restore: (() => void) | null = null;
  private plain = false;
  private frame = 0;
  /** The hall's light from six sides, for drawing the cheap way. */
  private readonly ambient = Array.from({ length: 6 }, () => new Vector3());
  private area: FreeArea = { left: 0, top: 0, right: 1, bottom: 1 };
  private size = { width: 1, height: 1 };
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 1 when the car has just been swapped, falling to 0. */
  fade = 0;

  constructor(private readonly renderer: WebGLRenderer) {
    const { scene } = this;
    scene.background = new Color(0.004, 0.0045, 0.005);
    const material = propMaterial();
    // The hall may be drawn the cheap way, the car may not
    material.userData.full = false;
    const hall = new Mesh(buildHall(false), material);
    this.near = new Mesh(buildHall(true), material);
    const mural = new MeshBasicMaterial({ map: muralTexture(), transparent: true, color: new Color(0.13, 0.13, 0.125), depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const sign = new Mesh(new PlaneGeometry(9, 4.5), mural);
      const a = (i * Math.PI) / 2;
      sign.position.set(Math.sin(a) * -(HALL - 0.06), 2.6, Math.cos(a) * -(HALL - 0.06));
      sign.rotation.y = a;
      scene.add(sign);
    }
    this.floor = new Reflector(new PlaneGeometry(HALL * 2, HALL * 2), { textureWidth: 1024, textureHeight: 576, shader: FLOOR_SHADER, multisample: 0 });
    this.floor.rotation.x = -Math.PI / 2;
    const seen = this.floor.getRenderTarget().texture;
    seen.generateMipmaps = true;
    seen.minFilter = LinearMipmapLinearFilter;
    // The floor keeps copies of its uniforms, so these are handed over afterwards
    Object.assign((this.floor.material as ShaderMaterial).uniforms, { tSurf: shared.tSurf, tMacro: shared.tMacro, tRipples: shared.tRipples });
    const key = new DirectionalLight(0xfff4e6, 0.9);
    key.position.set(-4, 9, -6);
    scene.add(hall, this.near, this.floor, key);
    const mirror = this.floor.onBeforeRender;
    this.floor.onBeforeRender = (...args) => {
      if (this.frame++ % (this.plain ? 3 : 1) === 0) mirror.apply(this.floor, args);
    };
    this.glow = new CarGlow(scene);
    this.refresh();
  }

  /** Draws the light the hall casts. Also needed again after the browser took the graphics away. */
  refresh() {
    const scene = new Scene();
    const paint = (r: number, g: number, b: number, side = BackSide) => new MeshBasicMaterial({ color: new Color(r, g, b), side });
    const room = new Mesh(new BoxGeometry(60, 6, 60), [
      paint(0.1, 0.1, 0.1), paint(0.1, 0.1, 0.1), paint(0.035, 0.036, 0.04), paint(0.055, 0.055, 0.057), paint(0.12, 0.118, 0.115), paint(0.08, 0.08, 0.085)
    ]);
    room.position.y = 2;
    scene.add(room);
    for (const x of TUBE_ROWS) {
      for (let k = -3; k <= 3; k++) {
        const tube = new Mesh(new BoxGeometry(0.55, 0.05, 6.4), paint(17, 16.4, 15.4, undefined));
        tube.position.set(x, TUBES - 0.6, k * 8);
        scene.add(tube);
      }
    }
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment?.dispose();
    this.environment = pmrem.fromScene(scene, 0, 0.1, 100, { size: 256 });
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    if (this.plain) readAmbient(this.renderer, this.environment.texture, this.ambient);
  }

  /** A coarser mirror in the floor and simpler walls, for slow computers. */
  setPlain(plain: boolean) {
    if (plain === this.plain) return;
    this.plain = plain;
    this.frame = 0;
    const floor = this.floor.material as ShaderMaterial;
    floor.defines = plain ? { PLAIN: '' } : {};
    floor.needsUpdate = true;
    this.floor.getRenderTarget().setSize(plain ? 512 : 1024, plain ? 288 : 576);
    if (plain && this.environment) readAmbient(this.renderer, this.environment.texture, this.ambient);
  }

  /** Lends the shared light to the garage until `leave()`. */
  enter() {
    if (this.restore) return;
    const { uZenith, uHorizon, uGlow, uHalo, uAir, uNight, uWet, uSnow, uTunnel, uLampCount, uLampColor, uLamps, uBeam, uOrigin, uSunDir, uReflect, uAmbient, uAmbientCube, uSunlight } = shared;
    const colors = [uZenith, uHorizon, uGlow, uHalo, uLampColor].map((u) => [u.value, u.value.clone()] as const);
    const vectors = [uAir, uBeam, ...uLamps.value.map((value) => ({ value }))].map((u) => [u.value, u.value.clone()] as const);
    const places = [uOrigin, uSunDir, uSunlight, ...uAmbientCube.value.map((value) => ({ value }))].map((u) => [u.value, u.value.clone()] as const);
    const numbers = [uNight, uWet, uSnow, uTunnel, uLampCount, uReflect, uAmbient].map((u) => [u, u.value] as const);
    this.restore = () => {
      for (const [now, before] of colors) now.copy(before);
      for (const [now, before] of vectors) now.copy(before);
      for (const [now, before] of places) now.copy(before);
      for (const [uniform, before] of numbers) uniform.value = before;
    };
    uZenith.value.setRGB(0.11, 0.11, 0.115);
    uHorizon.value.setRGB(0.06, 0.062, 0.066);
    uGlow.value.setRGB(0, 0, 0);
    uHalo.value.setRGB(0, 0, 0);
    uAir.value.set(0, 3, 1 / 90, 0);
    for (const uniform of [uNight, uWet, uSnow, uTunnel, uReflect]) uniform.value = 0;
    uBeam.value.w = 0;
    uOrigin.value.set(0, 0, 0);
    uSunDir.value.set(0, 1, 0);
    uSunlight.value.set(1, 0.9, 0.79).multiplyScalar(0.26);
    uAmbient.value = 1;
    uAmbientCube.value.forEach((side, i) => side.copy(this.ambient[i]).multiplyScalar(1.5));
    uLampColor.value.setRGB(1, 0.95, 0.87);
    let count = 0;
    for (const x of TUBE_ROWS) for (const z of [-4, 4]) uLamps.value[count++].set(x, TUBES, z, 0.16);
    uLampCount.value = count;
    this.idle = 0;
  }

  leave() {
    this.restore?.();
    this.restore = null;
  }

  setCar(specs: CarSpecs, sheetSize: number) {
    const swapped = this.car && this.car.specs.name !== specs.name;
    const worn = this.car?.dispose() ?? [];
    for (const material of this.worn) material.dispose();
    this.worn = worn;
    const car = this.car = new PlayerCar(this.scene, specs, sheetSize, undefined, this.plain ? 'show' : 'full');
    const { shape } = car;
    car.setInside(false, false);
    car.ground.makeTranslation(0, 0, -(shape.z0 + shape.z1) / 2);
    this.near.visible = shape.length < 8;
    const uniforms = (this.floor.material as unknown as typeof FLOOR_SHADER).uniforms;
    uniforms.uCar.value.set(shape.width / 2 - 0.1, 1, shape.length / 2 - 0.2);
    const { glowColor } = car;
    if (glowColor) uniforms.uGlowColor.value.copy(glowColor).multiplyScalar(0.55);
    else uniforms.uGlowColor.value.setRGB(0, 0, 0);
    if (swapped && !this.calm) {
      this.fade = 1;
      this.spin = -1.6;
    }
    this.fit();
    if (car.model.whole) return;
    void loadFullModel(specs.archetype).then((loaded) => {
      if (loaded && this.car === car) this.setCar(specs, sheetSize);
    });
  }

  setFrame(width: number, height: number, area: FreeArea) {
    this.size = { width, height };
    this.area = area;
    this.fit();
  }

  private fit() {
    const { camera, area, car } = this;
    const { width, height } = this.size;
    camera.aspect = width / height;
    const freeWidth = Math.max(80, area.right - area.left), freeHeight = Math.max(80, area.bottom - area.top);
    camera.setViewOffset(width, height, width / 2 - (area.left + area.right) / 2, height / 2 - (area.top + area.bottom) / 2, width, height);
    if (!car) return;
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const { length, height: tall } = car.shape;
    this.distance = Math.max((length * 0.56) / ((half * freeWidth) / height), (tall * 0.95) / ((half * freeHeight) / height)) + length * 0.12;
  }

  /** Turns the car with a finger or the mouse, in CSS pixels. */
  turn(dx: number, dy: number) {
    this.angle -= dx * 0.007;
    this.spin = -dx * 0.12;
    this.height = clamp(this.height + dy * 0.003, 0.03, 0.62);
    this.spinUp = 0;
    this.idle = -3;
  }

  /** Places everything for the next frame. */
  update(dt: number) {
    const { car, camera, glow } = this;
    if (!car) return;
    this.idle += dt;
    if (this.idle > 0 && !this.calm) this.spinUp = Math.min(1, this.spinUp + dt * 0.5);
    this.spin *= Math.exp(-dt * 3.2);
    this.angle += (this.spin + this.spinUp * 0.07) * dt;
    this.fade = Math.max(0, this.fade - dt * 2.8);
    const { shape } = car;
    const lookAt = shape.height * 0.46;
    // Never through a wall, however long the car
    const reach = Math.min(this.distance, HALL - 3);
    camera.position.set(
      Math.sin(this.angle) * Math.cos(this.height) * reach,
      Math.min(lookAt + Math.sin(this.height) * reach + 0.25, TUBES - 1.3),
      -Math.cos(this.angle) * Math.cos(this.height) * reach
    );
    camera.lookAt(0, lookAt, 0);
    camera.updateMatrixWorld();
    shared.uTime.value = (shared.uTime.value + dt) % 3600;
    glow.begin();
    car.lights.on = 0.22;
    car.place(0, { pitch: 0, roll: 0, heave: 0, steer: 0.36, speed: 0 });
    glow.underneath(car.ground, shape, 0.97);
    glow.lamps(car.body, shape, car.lights, camera.position, 0.2);
    glow.end();
  }
}

/** Floor plan of the parking level. `near` is only the columns closest to the car. */
function buildHall(near: boolean) {
  const b = new Builder();
  const concrete = { color: 0x8b8c8a, rough: 0.86, grain: 1 };
  const green = { color: 0x0b5a40, rough: 0.55, grain: 0.35 };
  const white = { color: 0xd8d6cc, rough: 0.6, grain: 0.35 };
  const column = (x: number, z: number) => b.at(x, 0, z, () => {
    b.use(concrete).at(0, CEILING / 2, 0, () => b.box(0.62, CEILING, 0.62, 0.04));
    b.use(green).at(0, 0.62, 0, () => b.box(0.64, 1.24, 0.64, 0.04));
    b.use(white).at(0, 1.29, 0, () => b.box(0.645, 0.1, 0.645, 0.02));
    b.use({ color: 0x17181a, rough: 0.7 }).at(0, 0.09, 0, () => b.box(0.66, 0.18, 0.66, 0.02));
  });
  const grid = [-25, -15, -5, 5, 15, 25];
  for (const x of grid) {
    for (const z of grid) {
      const isNear = Math.abs(x) < COLUMN_GRID && Math.abs(z) < COLUMN_GRID;
      // The bays around the car stay open, so nothing stands in the way of the camera
      if (isNear) continue;
      if (near === (Math.hypot(x, z) < 17)) column(x, z);
    }
  }
  if (near) return b.build();

  for (let i = 0; i < 4; i++) {
    b.at(0, 0, 0, () => {
      b.use(concrete).face([-HALL, 0, -HALL], [HALL, 0, -HALL], [HALL, CEILING, -HALL], [-HALL, CEILING, -HALL]);
      b.use(green).face([-HALL, 0, -HALL + 0.02], [HALL, 0, -HALL + 0.02], [HALL, 1.24, -HALL + 0.02], [-HALL, 1.24, -HALL + 0.02]);
      b.use(white).face([-HALL, 1.24, -HALL + 0.02], [HALL, 1.24, -HALL + 0.02], [HALL, 1.34, -HALL + 0.02], [-HALL, 1.34, -HALL + 0.02]);
    }, 0, (i * Math.PI) / 2, 0);
  }
  b.use({ color: 0x4d4e4e, rough: 0.92, grain: 1 }).face([-HALL, CEILING, -HALL], [HALL, CEILING, -HALL], [HALL, CEILING, HALL], [-HALL, CEILING, HALL]);
  b.use({ color: 0x6a6b6a, rough: 0.9, grain: 1 });
  for (const z of grid) b.at(0, CEILING - 0.22, z, () => b.box(HALL * 2, 0.44, 0.5, 0.03));
  // Pipes and cable trays
  b.use({ color: 0x9b2b22, rough: 0.45, metal: 0.1 });
  b.bar([-10.4, CEILING - 0.62, -HALL], [-10.4, CEILING - 0.62, HALL], 0.075, 10);
  b.use({ color: 0x8f9498, rough: 0.35, metal: 0.8 });
  for (const x of [10.2, 10.5]) b.bar([x, CEILING - 0.6, -HALL], [x, CEILING - 0.6, HALL], 0.06, 10);
  b.at(0, CEILING - 0.55, 0, () => b.box(0.34, 0.07, HALL * 2, 0.01));
  for (const x of [-22.5, -17.5, -12.5, ...TUBE_ROWS, 12.5, 17.5, 22.5]) {
    for (let k = -4; k <= 4; k++) {
      b.at(x, TUBES, k * 8, () => {
        b.use({ color: 0x25282b, rough: 0.5, metal: 0.4 }).at(0, 0.05, 0, () => b.box(0.2, 0.07, 6.2, 0.01));
        b.use({ color: 0xfff3e0, rough: 0.4, glow: 7 }).at(0, -0.01, 0, () => b.box(0.1, 0.06, 6.0, 0.02));
        b.use({ color: 0x25282b, rough: 0.5 });
        for (const z of [-2.6, 2.6]) b.at(0, 0.32, z, () => b.box(0.015, 0.55, 0.015));
      });
    }
  }
  return b.build();
}
