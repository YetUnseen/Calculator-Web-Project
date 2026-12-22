import * as THREE from 'three';
import { HighwayEnvironment } from '../world/environment.js';
import { Vehicle, releaseTemplate } from '../vehicles/Vehicle.js';
import { Cockpit } from '../vehicles/cockpit/Cockpit.js';
import { CameraRig, CAMERA_INTERIOR } from './CameraRig.js';
import { EnvironmentReflector } from './reflector.js';
import { Mirrors } from './Mirrors.js';
import { DrivingParticles } from './particles.js';
import { PostFXPipeline } from './postfx.js';
import { QualityManager, detectDevice } from './quality.js';
import { SkidMarks } from './SkidMarks.js';
import { TrafficView } from './TrafficView.js';

/** Edge smoothing can only be chosen when the canvas is set up, before the graphics card is known. */
function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: (navigator.hardwareConcurrency || 4) > 2,
    powerPreference: 'high-performance'
  });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputEncoding = THREE.sRGBEncoding;
  return renderer;
}

/** Draws the drive: owns the 3D scene and everything in it. */
export class View {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {string} qualityMode
   * @throws if the browser has no working WebGL
   */
  constructor(canvas, qualityMode) {
    this.canvas = canvas;
    this.renderer = createRenderer(canvas);
    this.quality = new QualityManager(detectDevice(this.renderer), qualityMode);
    const { profile } = this.quality;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.12, profile.maxDrawDist);
    this.env = new HighwayEnvironment(this.scene, profile);
    this.rig = new CameraRig(this.camera, this.env);
    this.car = null;
    this.cockpit = null;
    this.lost = false;
    this._inCity = false;
    this._point = {};
    this._tips = [];
    this._particleCar = { pos: null, yaw: 0, speedMs: 0, lateralSlip: 0, slipstream: 0, wetRoad: false, width: 0, length: 0 };
    this._fx = {};
    this._snap = true;
    this._width = 0;
    this._height = 0;
    this._hudMirrorRect = null;

    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.reflector.forget();
      this._reflect();
      this.renderer.shadowMap.needsUpdate = true;
    });
  }

  /** The work of building the scene, in pieces, so a loading bar can move in between. */
  buildSteps() {
    return [
      ...this.env.buildSteps(),
      () => {
        this.reflector = new EnvironmentReflector(this.renderer, this.scene);
        this.mirrors = new Mirrors(this.renderer, this.scene, this.env);
        this.skidMarks = new SkidMarks(this.env);
        this.particles = new DrivingParticles(this.scene, this.quality.profile);
        this.postFX = new PostFXPipeline(this.renderer, this.scene, this.camera, this.quality.profile);
        this._applyProfile(this.quality.profile);
        this.quality.onChange = (profile) => this._applyProfile(profile);
      }
    ];
  }

  /** Shows a drive. The road it uses must be this view's `env.route` and `env.features`. */
  setDrive(drive) {
    this.drive = drive;
    this.trafficView = new TrafficView(this.scene, this.env, drive.traffic);
    this.trafficView.pool.glossy = this.quality.profile.glossy;
    this.trafficView.setShadows(this.quality.profile.shadowsEnabled);
  }

  /**
   * Prepares the shaders in advance, so the first seconds of driving do not stutter.
   * Call it for each `part` of `parts`: all at once would block the page.
   */
  warmUp(part, parts) {
    if (part === 0) {
      const users = new Map();
      this.scene.traverse((object) => {
        for (const material of [object.material].flat()) if (material) users.set(material, object);
      });
      this._toWarmUp = [...new Set(users.values())];
    }
    const objects = this._toWarmUp;
    const share = objects.slice(Math.floor(part * objects.length / parts), Math.floor((part + 1) * objects.length / parts));
    // The whole scene decides on lights and fog, but only these objects are prepared
    const partialScene = Object.create(this.scene, {
      traverse: { value: (visit) => share.forEach(visit) }
    });
    this.postFX.prepareScene((renderer, scene, camera) => renderer.compile(partialScene, camera));
    if (part === parts - 1) this._toWarmUp = null;
  }

  _applyProfile(profile) {
    const { renderer } = this;
    renderer.shadowMap.enabled = profile.shadowsEnabled;
    this.env.applyProfile(profile);
    this.particles.applyProfile(profile);
    this.postFX.applyProfile(profile);
    this.rig.setViewDistance(profile.maxDrawDist);
    if (this.trafficView) this.trafficView.setShadows(profile.shadowsEnabled);
    if (this.car) this.car.setShadow(profile.shadowsEnabled);
    if (this._width) this.resize(this._width, this._height, this._lift);
  }

  /** Sizes in CSS pixels. See CameraRig.setFrame() for `lift`. */
  resize(width, height, lift) {
    this._lift = lift;
    this._width = width;
    this._height = height;
    const { pixelRatio } = this.quality.profile;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.postFX.setSize(width, height, pixelRatio);
    this.rig.setFrame(width, height, lift);
  }

  /** Where on screen the HUD mirror goes, or null for none. */
  setHudMirror(rect) {
    if (rect && !this._hudMirrorRect) this.mirrors.refresh();
    this._hudMirrorRect = rect;
  }

  setCar(specs) {
    const { profile } = this.quality;
    const previous = this.car;
    this.car = new Vehicle({
      archetype: specs.archetype,
      color: specs.color,
      custom: specs.custom,
      driven: true,
      glossy: profile.glossy,
      castShadow: profile.shadowsEnabled
    });
    if (this.cockpit) this.cockpit.dispose();
    this.cockpit = new Cockpit({
      spec: this.car.spec, paint: specs.color, carName: specs.name, mirrors: this.mirrors.textures
    });
    this.car.tiltGroup.add(this.cockpit.group);
    this.scene.add(this.car.group);
    if (previous) {
      previous.dispose();
      if (previous.template !== this.car.template) releaseTemplate(previous);
    }
    this._snap = true;
  }

  setPaint(hex) {
    this.car.setPaint(hex);
    this.cockpit.setPaint(hex);
  }

  setWeather(index) {
    this.env.setWeather(index);
    this._reflect();
  }

  _reflect() {
    this.reflector.update(this.env.weather, this._inCity);
  }

  /** The camera jumps to its place on the next frame instead of gliding there. */
  snapCamera() {
    this._snap = true;
  }

  restart() {
    this.env.reset();
    this.particles.reset();
    this.skidMarks.reset();
    this.rig.shake = 0;
    this._snap = true;
  }

  emitBackfire(intensity) {
    this.particles.emitBackfire(this.car.group.rotation.y, intensity, this._exhaustPoints());
  }

  _exhaustPoints() {
    const { exhaustTips, group } = this.car;
    while (this._tips.length < exhaustTips.length) this._tips.push(new THREE.Vector3());
    this._tips.length = exhaustTips.length;
    group.updateMatrixWorld(true);
    exhaustTips.forEach((tip, i) => group.localToWorld(this._tips[i].set(tip.x, tip.y, tip.z)));
    return this._tips;
  }

  _placeCar(dt, cameraMode) {
    const { car, cockpit, drive } = this;
    const { player, weather } = drive;
    const { view } = player;
    const p = this.env.project(view.s, view.d, this._point, 0);
    car.group.position.set(p.x, p.y + view.heaveY, p.z);
    car.group.rotation.set(p.pitch, -(p.yaw + view.yawRel), 0);
    car.setTilt(view.pitch, view.roll);
    car.rollWheels(view.speed * dt, view.frontWheelAngle);
    car.setBraking(player.braking);
    const strength = Math.max(0.12, weather.headlightStrength);
    car.setHeadlights(strength);
    car.setBeamMode(drive.beamMode, strength);
    car.setBlinker(drive.signal, drive.blinkOn);
    car.setBeacons(player.elapsedSeconds);
    const inside = cameraMode === CAMERA_INTERIOR;
    car.setInteriorView(inside);
    cockpit.group.visible = inside;
  }

  /**
   * Draws one frame.
   * @param {number} dt seconds since the last frame, 0 while paused
   * @param {number} alpha how far to blend from the previous simulation step to the current one
   * @param {{ cameraMode: number, seat: object }} options
   */
  draw(dt, alpha, dashboard, { cameraMode, seat }) {
    if (this.lost) return;
    const { drive, env, renderer } = this;
    const { player, weather, zone } = drive;
    player.updateView(alpha);
    const { view } = player;
    const inCity = zone.zone === 'city';
    if (inCity !== this._inCity) {
      this._inCity = inCity;
      this._reflect();
    }

    env.update(view.s, dt, view.speed, drive.beamMode);
    this.trafficView.update(dt, alpha, view.s, weather.headlightStrength);
    this._placeCar(dt, cameraMode);
    const inside = cameraMode === CAMERA_INTERIOR;
    if (inside) this.cockpit.update(dt, drive, dashboard);
    this.rig.update(dt, cameraMode, player, this.car, this.cockpit, seat, drive.signal, this._snap);
    this._snap = false;

    const wetRoad = weather.wetRoad || weather.precip === 'rain';
    const isDry = !wetRoad && !weather.snowy;
    this.skidMarks.update(player, isDry);
    const smoke = this._particleCar;
    smoke.pos = this.car.group.position;
    smoke.yaw = this.car.group.rotation.y;
    smoke.speedMs = view.speed;
    smoke.lateralSlip = isDry ? player.lateralSlip : 0; // cold, wet tyres do not smoke
    smoke.slipstream = player.slipstream;
    smoke.wetRoad = wetRoad;
    smoke.width = this.car.spec.width;
    smoke.length = this.car.spec.length;
    this.particles.update(dt, smoke);

    if (inside || this._hudMirrorRect) this.mirrors.update(view, this.car, inside);

    const fx = this._fx;
    fx.speedFrac = view.speed / Math.max(40, player.maxSpeedMs);
    fx.slipstream = player.slipstream;
    fx.isNight = weather.isNight;
    fx.inCity = inCity;
    fx.inTunnel = zone.inTunnel;
    fx.wetRoad = wetRoad;
    this.postFX.render(fx);
    if (this._hudMirrorRect && !inside) this.mirrors.drawOnScreen(this._hudMirrorRect);
    renderer.setViewport(0, 0, this._width, this._height);
  }
}
