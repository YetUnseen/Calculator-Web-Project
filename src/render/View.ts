import { wide } from '../core/lanes';
import {
  Matrix4, NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer, WebGLRenderTarget, HalfFloatType, type Object3D, type Material, type Texture
} from 'three';
import type { MapView } from '../cockpit/screens';
import { smoothstep } from '../core/math';
import { falling, mixWeather, WEATHER_PRESETS, type Weather } from '../data/weather';
import type { Drive } from '../sim/Drive';
import { RoadFeatures } from '../sim/roadFeatures';
import { CityRouteController } from '../sim/route';
import type { CarSpecs } from '../sim/types';
import type { Dashboard } from '../ui/Dashboard';
import { Fleet } from '../vehicles/Fleet';
import { loadFullModel } from '../vehicles/models';
import { PlayerCar } from '../vehicles/PlayerCar';
import type { Other } from '../online/Session';
import { OtherCars } from '../vehicles/OtherCars';
import { CarGlow, TrafficView } from '../vehicles/TrafficView';
import { World } from '../world/World';
import { People } from '../people/People';
import { CAMERA_INTERIOR, CameraRig, type Seat } from './CameraRig';
import { LAYERS, Mirrors, type ScreenRect } from './Mirrors';
import { Particles } from './Particles';
import { PhotoCamera } from './PhotoCamera';
import { Post } from './Post';
import { Precipitation } from './Precipitation';
import { refilter } from './filtering';
import { keepFull, refreshMaterials, setLite } from './lite';
import { guessTier, isPhone, Quality, type TierName } from './quality';
import { shared } from './shared';
import { GARAGE_LOOK, Showroom, type FreeArea } from './Showroom';
import { SkidMarks } from './SkidMarks';
import { bakeTextures } from './textures';

const RADAR_FLASH_SECONDS = 0.32;

export interface DrawOptions {
  cameraMode: number;
  seat: Seat;
  motionBlur: boolean;
}

/** Draws the drive: owns the 3D scene and everything in it. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly quality: Quality;
  readonly route = new CityRouteController();
  readonly features = new RoadFeatures(this.route);
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(52, 1, 0.3, 9000);
  /** What the browser took away and may give back: nothing can be drawn meanwhile. */
  lost = false;
  weather: Weather = WEATHER_PRESETS[0];
  world: World;
  rig: CameraRig;
  car: PlayerCar | null = null;
  /** Materials of the car before this one. */
  private worn: Material[] = [];
  post: Post;
  showroom: Showroom;
  private inGarage = false;
  private fleet: Fleet;
  private glow: CarGlow;
  private mirrors: Mirrors;
  private particles: Particles;
  people: People;
  /** How dark the game wants the picture for a moment, from 0 to 1. */
  blink = 0;
  /** Somebody drove through the cones of a police check, at so many metres a second. */
  onKnock: ((speed: number) => void) | null = null;
  private skids: SkidMarks;
  private rain: Precipitation;
  private traffic: TrafficView | null = null;
  private drive: Drive;
  /** Everyone else in the room, or null when driving alone. */
  others: ReadonlyMap<number, Other> | null = null;
  private otherCars: OtherCars;
  private weatherIndex = 0;
  readonly photo = new PhotoCamera();
  private takesPhotos = false;
  private saving = false;
  /** The weather on its way to another one. */
  private change: { from: number; to: number; t: number; seconds: number; renewed: number } | null = null;
  private snap = true;
  private width = 0;
  private height = 0;
  private lift = 0;
  private mirrorRect: ScreenRect | null = null;
  private flash = { time: 0, at: new Vector3() };
  private sprayDue = 0;
  private smokeDue = 0;
  private blur = 0;
  /** Whether the last picture was of a fight. */
  private fought = false;

  /** @throws if the browser has no working WebGL */
  constructor(readonly canvas: HTMLCanvasElement, qualityMode: string) {
    const renderer = this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // What stands in for the vehicles in the shadow maps is only there while these are drawn
    const { shadowMap } = renderer, { render } = shadowMap;
    shadowMap.render = (...args) => {
      const shadow = this.world?.sun.shadow;
      if (!shadow || !shadowMap.autoUpdate) return render.apply(shadowMap, args);
      shadow.drawing = true;
      render.apply(shadowMap, args);
      shadow.drawing = false;
      this.fleet?.cast(0);
      this.car?.cast(-1);
    };
    renderer.toneMapping = NoToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    this.quality = new Quality(qualityMode, guessTier(renderer.getContext() as WebGL2RenderingContext), isPhone());

    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      // Whatever was drawn once and kept has to be drawn again
      for (const step of bakeTextures(renderer, this.quality.tier.surfaceSize)) void step;
      this.setWeather(this.weatherIndex);
      this.showroom.refresh();
      this.post.cut();
    });
  }

  /** The work of building the scene, in pieces, so a loading bar can move in between. */
  * build(): Generator<void> {
    this.camera.layers.enable(LAYERS.straight);
    const { renderer, scene, quality } = this;
    const { tier } = quality;
    setLite(!!tier.lite);
    yield* bakeTextures(renderer, tier.surfaceSize);
    this.world = new World(renderer, scene, this.route, tier);
    yield;
    this.world.setWeather(0, this.weather, true);
    yield;
    yield* this.world.prepare(this.route.startS);
    this.fleet = new Fleet(scene, 80, tier.surfaceSize >= 512 ? 1024 : 512);
    for (const type of TrafficView.types) {
      this.fleet.get(type);
      yield;
    }
    this.world.sun.shadow.onMap = (map) => {
      // A bit further than the map itself, for shadows that fall into it and the corners of the picture
      this.fleet.cast(this.world.sun.shadow.reach[map] * 1.35 + 15);
      this.car?.cast(map);
    };
    this.glow = new CarGlow(scene);
    this.otherCars = new OtherCars(scene, this.world, this.glow);
    this.rig = new CameraRig(this.camera, this.world);
    this.mirrors = new Mirrors(renderer, scene);
    this.particles = new Particles();
    this.skids = new SkidMarks(this.world);
    this.rain = new Precipitation(tier.rain);
    this.people = new People(scene, this.world);
    scene.add(this.particles.mesh, this.skids.mesh, this.rain.mesh);
    this.showroom = new Showroom(renderer);
    keepFull(this.showroom.scene);
    yield;
    this.post = new Post(renderer, scene, this.camera, this.world.sun);
    this.applyTier();
    quality.onChange = () => {
      if (setLite(!!quality.tier.lite)) {
        refreshMaterials(scene);
        refreshMaterials(this.showroom.scene);
        refilter(renderer);
        if (this.car) this.setCar(this.car.specs);
        this.otherCars.clear();
      }
      this.world.setTier(quality.tier);
      this.applyTier();
    };
    quality.onSharpness = () => {
      if (this.width) this.resize(this.width, this.height, this.lift);
    };
    yield;
  }

  private applyTier() {
    const { tier } = this.quality;
    const { renderer } = this;
    renderer.setPixelRatio(this.pixelRatio());
    if (this.width) renderer.setSize(this.width, this.height, false);
    this.post.rebuild(tier, this.width || 1, this.height || 1, this.fullRatio());
    this.post.setSharpening(this.inGarage ? 1 : this.quality.sharpness);
    this.post.setLook(this.inGarage ? GARAGE_LOOK : this.world.look);
    this.rain.resize(tier.rain);
    this.mirrors.setPlain(!!tier.lite);
    this.particles.setPlain(!!tier.lite);
    this.showroom.setPlain(!!tier.lite);
    this.fleet.simpleFrom = tier.lite ? [24, 0] : [150, 20];
    this.limitTraffic();
  }

  /** A queue ends sooner where drawing it would take too long. */
  private limitTraffic() {
    const { tier } = this.quality;
    if (this.drive) this.drive.traffic.queueReach = tier.lite ? [110, 220] : tier.surfaceSize < 512 ? [140, 270] : tier.surfaceSize < 1024 ? [190, 340] : [230, 400];
  }

  /** Pixels for each point of the screen while driving, as long as the game runs fast enough. */
  private fullRatio() {
    const { quality } = this, pixelRatio = quality.tier.pixelRatio * (quality.isPhone ? 1.5 : 1);
    return quality.ratio = pixelRatio < 1 ? pixelRatio : Math.min(window.devicePixelRatio || 1, pixelRatio);
  }

  private pixelRatio() {
    const { quality } = this;
    const screen = window.devicePixelRatio || 1;
    // A phone's points are small and held close, so it needs more pixels for each of them
    const pixelRatio = quality.tier.pixelRatio * (quality.isPhone ? 1.5 : 1);
    // The garage is a small room, so even the low qualities can afford to show the car sharply
    // A picture to keep is as sharp as the screen can show it, however long that one takes
    if (this.saving) return Math.max(this.fullRatio(), Math.min(2, screen));
    if (this.inGarage) return Math.min(screen, Math.max(pixelRatio, Math.min(1.5, quality.tier.pixelRatio * 2)));
    return this.fullRatio() * quality.sharpness;
  }

  /** Traffic less than `reach` metres along the road from a place. */
  * carsAround(s: number, reach: number) {
    if (this.traffic) yield* this.traffic.around(s, reach);
  }

  /** The barrier of a toll gate was driven through, in the lane at `d`. */
  breakBarrier(d: number, speed: number) {
    return this.world.barriers.break(d, speed);
  }

  /** Shows a drive. The road it uses must be this view's `route` and `features`. */
  setDrive(drive: Drive) {
    this.drive = drive;
    this.world.flow = drive.flow;
    this.limitTraffic();
    this.traffic = new TrafficView(this.world, this.fleet, this.glow, drive.traffic);
  }

  /**
   * Prepares the shaders in advance, so the first seconds of driving do not stutter.
   * Yields between parts: all at once would block the page.
   */
  * warmUp(): Generator<void> {
    // Programs differ by what they draw into, so prepare them for a picture like the real one
    const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
    for (const scene of [this.scene, this.showroom.scene]) {
      const users = new Map<unknown, Object3D>();
      scene.traverse((object) => {
        const { material } = object as { material?: unknown };
        if (material) users.set(material, object);
      });
      for (const object of new Set(users.values())) {
        this.renderer.setRenderTarget(target);
        this.renderer.compile(object, this.camera, scene);
        this.renderer.setRenderTarget(null);
        yield;
      }
      // Every picture goes to the graphics card now, and not when the first car of its kind or the first sign comes into sight
      const sent = new Set<unknown>();
      for (const material of [...users.keys(), ...(scene === this.scene ? this.world.signMaterials() : [])]) for (const one of [material].flat()) {
        const { uniforms } = this.renderer.properties.get(one) as { uniforms?: Record<string, { value: unknown }> };
        for (const value of [...Object.values(one as object), ...Object.values(uniforms ?? {}).map((uniform) => uniform?.value)]) {
          const texture = value as Texture | null;
          if (!texture?.isTexture || texture.isRenderTargetTexture || sent.has(texture)) continue;
          sent.add(texture);
          this.renderer.initTexture(texture);
          yield;
        }
      }
    }
    target.dispose();
    yield;
    this.post.warmUp();
    this.post.setSharpening(this.inGarage ? 1 : this.quality.sharpness);
  }

  /** Sizes in CSS pixels. See CameraRig.setFrame() for `lift`. */
  resize(width: number, height: number, lift: number) {
    this.width = width;
    this.height = height;
    this.lift = lift;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.post.setSharpening(this.inGarage ? 1 : this.quality.sharpness);
    this.rig.setFrame(width, height, this.takesPhotos ? 0 : this.lift);
    this.post.cut();
  }

  /** From now on the scene stands still and the camera goes wherever the player turns it, or no longer. */
  setPhotos(on: boolean) {
    this.takesPhotos = on;
    if (on) this.photo.release();
    else this.rig.release();
    this.rig.setFrame(this.width, this.height, on ? 0 : this.lift);
    this.snapCamera();
    this.post.cut();
  }

  /** The picture as a file, or null. `draw` has to draw one frame. */
  async takePhoto(draw: () => void): Promise<Blob | null> {
    const { width, height, lift } = this;
    this.saving = true;
    this.resize(width, height, lift);
    // What is built from the frame before is there with the second one
    draw();
    draw();
    const photo = new Promise<Blob | null>((done) => this.canvas.toBlob(done, 'image/jpeg', 0.93));
    this.saving = false;
    this.resize(width, height, lift);
    draw();
    return photo;
  }

  /** Where on screen the HUD mirror goes, in CSS pixels with y from the bottom, or null for none. */
  setHudMirror(rect: ScreenRect | null) {
    if (rect && !this.mirrorRect) this.mirrors.refresh();
    this.mirrorRect = rect;
  }

  setCar(specs: CarSpecs) {
    const worn = this.car?.dispose() ?? [];
    for (const material of this.worn) material.dispose();
    this.worn = worn;
    this.car = new PlayerCar(this.scene, specs, this.quality.tier.surfaceSize >= 512 ? 2048 : 1024, this.mirrors.textures, this.quality.tier.lite ? 'plain' : 'full');
    this.car.setWeather(this.weather);
    this.snap = true;
    const { car } = this;
    if (car.model.whole) return;
    void loadFullModel(specs.archetype).then((loaded) => {
      if (loaded && this.car === car) this.setCar(specs);
    });
  }

  /** Where the names of the others go on the screen. */
  get nameTags() {
    return this.otherCars.tags;
  }

  /** Moves to the garage, or back to the road. */
  setGarage(open: boolean) {
    if (open === this.inGarage) return;
    this.inGarage = open;
    const { post, showroom } = this;
    if (open) {
      showroom.enter();
      post.show(showroom.scene, showroom.camera, null);
      post.setLook(GARAGE_LOOK);
    } else {
      showroom.leave();
      post.grade.set('uFade', 0);
      post.show(this.scene, this.camera, this.world.sun);
      post.setLook(this.world.look);
      this.snap = true;
    }
    if (this.width && this.renderer.getPixelRatio() !== this.pixelRatio()) this.resize(this.width, this.height, this.lift);
  }

  /** Puts a car in the garage. It is not the one on the road until `setCar()`. */
  setGarageCar(specs: CarSpecs) {
    this.showroom.setCar(specs, this.quality.tier.surfaceSize >= 512 ? 2048 : 1024);
    keepFull(this.showroom.scene);
  }

  /** Which part of the screen the garage's menus leave free. */
  setGarageFrame(area: FreeArea) {
    this.showroom.setFrame(this.width, this.height, area);
  }

  drawGarage(dt: number) {
    if (this.lost || !this.width) return;
    const { showroom, post } = this;
    showroom.update(dt);
    post.grade.set('uFade', showroom.fade * showroom.fade);
    post.setSharpBoxes(0, () => {});
    post.render(dt, 0, STILL);
  }

  setWeather(index: number, instantly = false) {
    this.change = null;
    this.weatherIndex = index;
    this.weather = WEATHER_PRESETS[index];
    this.world.setWeather(index, this.weather, instantly);
    this.post.setLook(this.world.look);
    this.mirrors.setExposure(this.world.look.exposure);
    this.rain.set(this.weather.precip);
    this.car?.setWeather(this.weather);
  }

  /** Goes over to another weather bit by bit, within so many seconds. */
  changeWeather(index: number, seconds: number) {
    if (index === this.weatherIndex) return;
    // What was still on its way has to arrive first
    if (this.change) this.setWeather(this.weatherIndex);
    this.change = { from: this.weatherIndex, to: index, t: 0, seconds, renewed: 0 };
    this.weatherIndex = index;
  }

  private goOverToWeather(dt: number) {
    const { change, drive } = this;
    if (!change || dt <= 0) return;
    change.t = Math.min(1, change.t + dt / change.seconds);
    change.renewed += dt;
    const { from, to } = change, a = WEATHER_PRESETS[from], b = WEATHER_PRESETS[to], t = smoothstep(0, 1, change.t), last = change.t >= 1;
    const renew = last || change.renewed > (this.quality.tier.lite ? 5 : 2.5);
    if (renew) change.renewed = 0;
    this.world.blendWeather(from, to, t, renew);
    this.post.setLook(this.world.look);
    this.mirrors.setExposure(this.world.look.exposure);
    const before = this.weather, now = this.weather = last ? b : mixWeather(a, b, t);
    if (now.precip !== before.precip) {
      this.rain.set(now.precip);
      this.car?.setWeather(now);
    }
    this.rain.setAmount(falling(a, b, t));
    if (now.isNight !== before.isNight) drive.setWeather(now);
    else drive.weather = now;
    if (last) this.change = null;
  }

  /** The camera jumps to its place on the next frame instead of gliding there. */
  snapCamera() {
    this.rig.release();
    this.snap = true;
  }

  /** Back to the start of the road. Building it again may take a moment. */
  restart() {
    this.world.reset();
    for (const step of this.world.prepare(this.drive.player.s)) void step;
    this.traffic?.reset();
    this.particles.clear();
    this.skids.reset();
    this.rig.shake = 0;
    this.flash.time = 0;
    this.snap = true;
  }

  emitBackfire(intensity: number) {
    const { car, particles } = this;
    if (!car) return;
    BACK.setFromMatrixColumn(car.body, 2);
    const v = this.drive.player.view.speed;
    for (const tip of car.exhausts()) {
      const count = Math.ceil(5 + intensity * 7);
      for (let i = 0; i < count; i++) {
        const out = 2.5 + Math.random() * 5.5;
        // The flame keeps most of the speed of the car
        particles.add('flame', tip.x, tip.y, tip.z, BACK.x * (out - v) + rand(0.6), rand(0.5), BACK.z * (out - v) + rand(0.6), 0.7 + intensity * 0.7);
      }
    }
  }

  /** The flash of a speed camera beside the road. */
  triggerRadarFlash(radarS: number) {
    const strand = this.world.network.current;
    this.world.toScene(strand, radarS, wide(strand.row(radarS).right + 1.5), 4.2, this.flash.at);
    this.flash.time = RADAR_FLASH_SECONDS;
  }

  /** The roads near the car, turned so that its way points up. */
  private map = (): MapView => {
    const { network } = this.world;
    const { view } = this.drive.player;
    const { path } = network.current;
    const here = path.frame(view.s);
    const c = Math.cos(here.heading), s = Math.sin(here.heading);
    path.point(view.s, view.d, 0, P);
    const { x: px, z: pz } = P;
    return {
      roads: network.strands.map((strand) => {
        const points: number[] = [];
        const from = Math.max(strand.from, view.s - 260), to = Math.min(strand.to, view.s + 700);
        for (let at = from; at < to; at += 20) {
          strand.path.point(at, 0, 0, P);
          const dx = P.x - px, dz = P.z - pz;
          points.push(dx * c + dz * s, dx * s - dz * c);
        }
        return { points, main: strand === network.current };
      })
    };
  };

  private effects(dt: number, dry: boolean, wet: boolean, inside: boolean) {
    const { car, drive, particles, traffic } = this;
    const { player } = drive;
    const { view } = player;
    const { shape } = car!;
    this.skids.update(player, dry);
    if (dt <= 0) return;
    BACK.setFromMatrixColumn(car!.body, 2);
    SIDE.setFromMatrixColumn(car!.body, 0);
    const axle = shape.axles[shape.axles.length - 1].z + shape.wheelRadius * 0.7;
    // Tyre smoke
    const slip = Math.max(Math.abs(player.lateralSlip) - 0.55, (player.chassis.wheelspin - 0.35) * 1.4, player.crashed ? 0.8 : 0, (player.chassis.lockup - 0.3) * 1.5);
    if (dry && slip > 0 && Math.abs(view.speed) > 1.5) {
      this.smokeDue += dt * (18 + 34 * Math.min(1, slip));
      while (this.smokeDue > 1) {
        this.smokeDue--;
        const side = Math.random() < 0.5 ? -1 : 1;
        P.set(side * shape.track, 0.14, axle).applyMatrix4(car!.ground);
        const v = view.speed * 0.45;
        particles.add('smoke', P.x + rand(0.15), P.y, P.z + rand(0.15), -BACK.x * v + rand(1.4), 0.5 + Math.random(), -BACK.z * v + rand(1.4), 0.7 + Math.min(1, slip) * 0.6);
      }
    }
    if (!wet) return;
    // Spray from the wheels of every car nearby
    this.sprayDue += dt * 60;
    if (this.sprayDue < 1) return;
    this.sprayDue %= 1;
    const spray = (at: Matrix4, body: typeof shape, speed: number, wheels: number) => {
      if (speed < 12 || Math.random() > Math.min(1, speed / 45)) return;
      BACK.setFromMatrixColumn(at, 2);
      for (let i = 0; i < wheels; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        P.set(side * body.track * (0.85 + Math.random() * 0.3), 0.2, body.axles[body.axles.length - 1].z + body.wheelRadius).applyMatrix4(at);
        const v = speed * (0.55 + Math.random() * 0.25);
        particles.add('spray', P.x, P.y, P.z, -BACK.x * v + rand(1.6), 1 + Math.random() * 1.6, -BACK.z * v + rand(1.6), (0.5 + speed / 50) * (body.width / 1.9));
      }
    };
    if (!inside) spray(car!.ground, shape, view.speed, 2);
    for (const near of traffic!.near) spray(near.matrix, near.body, near.speed, 1);
  }

  /** The player's headlights light everything ahead of the car. */
  private aimBeams(strength: number) {
    const { car, drive } = this;
    const { uBeam, uBeamAhead, uBeamRight, uBeamHigh } = shared;
    const { shape } = car!;
    const on = drive.beamMode === 'off' ? 0 : 1;
    P.set(0, shape.shape.headAt * shape.height, shape.z0).applyMatrix4(car!.body);
    uBeam.value.set(P.x, P.y, P.z, on * strength);
    uBeamAhead.value.setFromMatrixColumn(car!.body, 2).negate();
    uBeamRight.value.setFromMatrixColumn(car!.body, 0);
    shared.uBeamColor.value.set(...car!.beam);
    uBeamHigh.value = drive.beamMode === 'long' ? 1 : 0;
  }

  /** Tells the air which other cars shine their headlights into it. */
  private lightAir() {
    const { air } = this.post;
    if (!air) return;
    let count = 0;
    for (const { matrix, body, on } of this.traffic!.lit) {
      if (count >= air.carLimit) break;
      P.set(0, body.shape.headAt * body.height, body.z0).applyMatrix4(matrix);
      air.cars[count].set(P.x, P.y, P.z, on * 0.28);
      air.carsAhead[count++].setFromMatrixColumn(matrix, 2).negate();
    }
    air.carCount = count;
  }

  /**
   * Draws one frame.
   * @param dt seconds since the last frame, 0 while paused
   * @param alpha how far to blend from the previous simulation step to the current one
   */
  draw(dt: number, alpha: number, dashboard: Dashboard, { cameraMode, seat, motionBlur }: DrawOptions) {
    const { drive, world, car, traffic, renderer, fleet, glow, camera } = this;
    if (this.lost || !car || !traffic || !this.width) return;
    this.goOverToWeather(dt);
    const { player, weather } = drive;
    player.updateView(alpha);
    const { view } = player;
    world.update(dt, view.s, camera.position);
    const strand = world.network.current;
    const { value: tunnel } = shared.uTunnel;
    const night = Math.max(shared.uNight.value, tunnel * 0.8);
    const fights = drive.fight !== null;
    const inside = cameraMode === CAMERA_INTERIOR && !fights;
    const wet = weather.wetRoad && tunnel < 0.5;
    const tier = this.quality.tier;

    const mirrored = (inside || this.mirrorRect !== null) && this.mirrors.isDue(tier.mirrorEvery);
    world.carMatrix(strand, view.s, view.d, view.yawRel, car.ground);
    // Cars out of sight are left out, but for those that a mirror shows, or whose shadow may be seen
    fleet.look(camera, this.snap ? Infinity : tier.shadowSize ? 30 : 1, mirrored ? car.ground : null);
    fleet.begin();
    glow.begin();
    const { lights } = car;
    lights.brake = player.braking ? 1 : 0;
    const blink = drive.blinkOn ? 1 : 0;
    lights.left = drive.signal === -1 || drive.signal === 2 ? blink : 0;
    lights.right = drive.signal === 1 || drive.signal === 2 ? blink : 0;
    car.setBeams(drive.beamMode, weather.headlightStrength, night);
    car.place(dt, {
      pitch: view.pitch, roll: view.roll + strand.path.bank(view.s) * 0.72, heave: view.heaveY, steer: view.frontWheelAngle, speed: view.speed, locked: player.handbrake
    });
    car.setInside(inside, true);
    car.shine(glow, camera.position, night, inside);
    // A flash has to be seen in broad daylight too
    this.aimBeams(Math.max(weather.headlightStrength * 0.35, night, drive.beamMode === 'long' ? 1.6 : 0));
    this.people.prepare(drive);
    traffic.curtain = this.people.curtain;
    world.moveBarriers(dt, view.s, traffic.everyone(), drive.player);
    const knocked = world.moveCones(dt, drive.features.stop, drive.player, drive.traffic.vehicles);
    if (knocked > 2) this.onKnock?.(knocked);
    traffic.stop = drive.features.stop;
    traffic.dazzled = drive.beamMode === 'long' && night > 0.5;
    traffic.update(dt, alpha, view.s, Math.max(weather.headlightStrength, tunnel), night, camera.position);
    this.otherCars.update(this.others, dt, alpha, view.s, night, camera.position, traffic, tier.surfaceSize >= 512 ? 1024 : 512);
    world.planes.update(dt, strand.route.map, view.s, view.speed, world.origin, camera.position, night, glow.glares);
    if (this.flash.time > 0) {
      this.flash.at.sub(world.shift);
      const k = this.flash.time / RADAR_FLASH_SECONDS;
      glow.glares.add(this.flash.at, 5, 26 * k, 27 * k, 30 * k);
      this.flash.time -= dt;
    }
    this.people.update(dt, drive, strand, glow);
    glow.end();
    fleet.end();

    if (fights !== this.fought) {
      this.fought = fights;
      this.snap = true;
    }
    if (this.takesPhotos) this.photo.place(camera, car.ground);
    else if (fights) this.people.aim(camera, drive, strand, dt);
    else this.rig.update(dt, cameraMode, player, car, seat, drive.signal, this.snap);
    if (this.others) this.otherCars.name(camera, view.s);
    if (this.snap) this.post.cut();
    this.snap = false;
    const toSun = P.copy(shared.uSunDir.value).transformDirection(TO_CAR.copy(car.body).invert());
    if (inside) car.cockpit.update(dt, drive, dashboard, toSun, this.map);
    else {
      car.cockpit.setGearbox(player.transmissionMode);
      car.cockpit.glance(toSun, player.view.steer);
    }
    this.effects(dt, !weather.wetRoad && !weather.snowy, wet, inside);
    this.particles.update(dt, world.shift);
    this.rain.update(dt, fights ? STILL : this.rig.moved, fights ? STILL : this.rig.velocity, inside);

    shared.uReflect.value = 0;
    if (inside || this.mirrorRect) this.mirrors.update(car, inside, tier.mirrorEvery);
    shared.uReflect.value = tier.roadReflections && weather.wetRoad ? 1 : 0;

    this.lightAir();
    this.post.setSharpBoxes(1 + traffic.near.length, (i, toLocal, half) => {
      const matrix = i ? traffic.near[i - 1].matrix : car.body;
      const { width, height, z0, z1 } = i ? traffic.near[i - 1].body : car.shape;
      toLocal.makeTranslation(0, height / 2, (z0 + z1) / 2).premultiply(matrix).invert();
      half.set(width / 2 + 0.3, height / 2 + 0.12, (z1 - z0) / 2 + 0.12);
    });
    const speed = Math.abs(view.speed) / Math.max(40, player.maxSpeedMs);
    this.blur += (smoothstep(0.08, 0.7, speed) * 1.25 - this.blur) * 0.1;
    this.post.grade.set('uFade', Math.max(this.people.fade, this.blink));
    this.post.render(dt, motionBlur && !fights ? this.blur : 0, world.shift);
    if (this.mirrorRect && !inside) this.mirrors.drawOnScreen(this.mirrorRect);
    renderer.setViewport(0, 0, this.width, this.height);
  }
}

const rand = (size: number) => (Math.random() - 0.5) * size;
const STILL = new Vector3();
const BACK = new Vector3();
const SIDE = new Vector3();
const P = new Vector3();
const TO_CAR = new Matrix4();
export type { TierName };
