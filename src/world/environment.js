import * as THREE from 'three';
import { OPP_LANE_CENTERS, STEP, NUM_ROWS, REBASE_ROWS } from './layout.js';
import { WEATHER_PRESETS } from './weather.js';
import { CityRouteController } from '../sim/route.js';
import { RoadFeatures } from '../sim/roadFeatures.js';
import { sky } from './sky.js';
import { surfaceTextures } from './surfaceTextures.js';
import { roadSurface } from './roadSurface.js';
import { roadside } from './roadside.js';
import { signs } from './signs.js';
import { hazards } from './hazards.js';
import { interchange } from './interchange.js';
import { cityscape } from './cityscape.js';
import { landmarks } from './landmarks.js';
import { foliage } from './foliage.js';
import { precipitation } from './precipitation.js';
import { oncoming } from './oncoming.js';

const RADAR_FLASH_FADE = 2.8;
const RADAR_ALERT_SECONDS = 4;

/**
 * Everything around the car: road, scenery, sky, weather and oncoming traffic. The parts live in
 * their own files and are mixed in below; this class owns the state they share.
 *
 * Construct it, then run each of `buildSteps()` in order. They are separate so the caller can show
 * progress and keep the page responsive in between.
 */
export class HighwayEnvironment {
  constructor(scene, gfx) {
    this.scene = scene;
    this.gfx = gfx;
    this.route = new CityRouteController();
    this.features = new RoadFeatures(this.route);
    this.staticGroup = new THREE.Group();
    scene.add(this.staticGroup);

    this.lightingIndex = 0;
    this.isNight = false;
    this.beamMode = 'off';
    this.playerS = 0;
    this.time = 0;
    this.radarFlash = { slot: -1, flash: 0, alert: 0 };

    // Road layout, one entry per row, relative to the anchor row
    this.anchorS = 0;
    this.anchorIdx = null;
    this.layoutVersion = -1;
    this.layoutDirty = true;
    this.lutStartS = 0;
    this.lutX = new Float32Array(NUM_ROWS);
    this.lutY = new Float32Array(NUM_ROWS);
    this.lutZ = new Float32Array(NUM_ROWS);
    this.lutYaw = new Float32Array(NUM_ROWS);
    this.lutBank = new Float32Array(NUM_ROWS);

    this.tempObj = new THREE.Object3D();
    this.projOut = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
    this._lastExitGantryKey = '';
    this._lastSkylineCityId = '';
  }

  buildSteps() {
    return [
      () => this.initSkyAndFog(),
      () => this.initRoadTextures(),
      () => this.initRoadRibbons(),
      () => {
        this.initRoadsideProps();
        this.initGantriesAndSigns();
      },
      () => {
        this.initRadars();
        this.initShoulderHazards();
        this.initCurveChevrons();
      },
      () => this.initInterchangeProps(),
      () => this.initSkylineAndCityDistricts(),
      () => {
        this.initHighwayLandmarks();
        this.initFoliage();
        this.initPrecipitation();
      },
      () => {
        this.initOncomingTraffic();
        this.applyProfile(this.gfx);
        this.setWeather(0);
        this.update(0, 0, 0, 'off');
      }
    ];
  }

  get weather() {
    return WEATHER_PRESETS[this.lightingIndex];
  }

  /** Applies a graphics quality profile. */
  applyProfile(gfx) {
    this.gfx = gfx;
    this.sunLight.castShadow = gfx.shadowsEnabled;
    const { shadow } = this.sunLight;
    if (shadow.mapSize.x !== gfx.shadowMapSize) {
      shadow.mapSize.set(gfx.shadowMapSize, gfx.shadowMapSize);
      if (shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
    }
    this.fitSkyToView(gfx.maxDrawDist);
    this.setFoliageDensity(gfx.foliageMult);
    this.layoutDirty = true;
  }

  /** Back to the start of the highway, after the route itself was reset. */
  reset() {
    this.radarFlash.slot = -1;
    this.radarFlash.flash = 0;
    this.radarFlash.alert = 0;
    this._lastExitGantryKey = '';
    this._lastSkylineCityId = '';
    for (let i = 0; i < this.oncomingCars.length; i++) {
      const car = this.oncomingCars[i];
      car.s = 60 + i * 78;
      car.d = OPP_LANE_CENTERS[i % OPP_LANE_CENTERS.length];
      car.flashBackTimer = 0;
      car.flashBackCooldown = 0;
    }
    this.update(0, 0, 0, 'off');
  }

  triggerRadarFlash(slot) {
    this.radarFlash.slot = slot;
    this.radarFlash.flash = 1;
    this.radarFlash.alert = RADAR_ALERT_SECONDS;
  }

  /** Switches weather and time of day. */
  setWeather(index) {
    const count = WEATHER_PRESETS.length;
    this.lightingIndex = ((index % count) + count) % count;
    const p = this.weather;
    this.isNight = p.isNight;
    this.layoutDirty = true;

    this.scene.fog.color.setHex(p.fogColor);
    this.scene.fog.near = p.fogNear;
    this.scene.fog.far = p.fogFar;
    this.scene.background.setHex(p.fogColor);

    this.skyUniforms.uTopColor.value.setHex(p.skyTop);
    this.skyUniforms.uHorizonColor.value.setHex(p.skyHorizon);
    this.skyUniforms.uSunColor.value.setHex(p.sunColor);
    this.skyUniforms.uCloudColor.value.setHex(p.cloudTint);
    this.skyUniforms.uCloudAlpha.value = p.cloudAlpha;
    this.skyUniforms.uStarAlpha.value = p.starAlpha;

    this.ambientLight.color.setHex(p.ambientColor);
    this.ambientLight.intensity = p.ambientIntensity;
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.mountainMat.color.setHex(p.mountainColor);
    this.lampBulbMat.color.setHex(p.lampGlow);

    for (let i = 0; i < this.skylineTowerMats.length; i++) {
      this.skylineTowerMats[i].emissiveIntensity = p.isNight ? 0.95 : 0.35;
    }
    this.urbanBulbMat.color.setHex(p.isNight ? 0xffe6a6 : 0x64748b);

    const targetMainTex = p.snowy ? this.snowRoadTex : this.mainRoadTex;
    const targetOppTex = p.snowy ? this.oppSnowRoadTex : this.oppRoadTex;
    if (this.mainMat.map !== targetMainTex) {
      this.mainMat.map = targetMainTex;
      this.mainMat.needsUpdate = true;
    }
    if (this.oppMat.map !== targetOppTex) {
      this.oppMat.map = targetOppTex;
      this.oppMat.needsUpdate = true;
    }
    this.mainMat.roughness = p.wetRoad ? 0.28 : p.snowy ? 0.65 : 0.88;
    this.mainMat.metalness = p.wetRoad ? 0.18 : 0.04;
    this.oppMat.roughness = p.wetRoad ? 0.32 : 0.90;
    if (this.cityRoadMat) {
      this.cityRoadMat.roughness = p.wetRoad ? 0.26 : p.snowy ? 0.62 : 0.78;
      this.cityRoadMat.metalness = p.wetRoad ? 0.22 : 0.08;
    }
    if (this.slipMat) {
      this.slipMat.roughness = this.mainMat.roughness;
      this.slipMat.metalness = this.mainMat.metalness;
    }

    this.crownMat.color.setHex(p.snowy ? 0xaec2cf : 0x355e3b);
    this.palmCrownMat.color.setHex(p.snowy ? 0x9bb5c7 : 0x4d7c38);
    this.decCrownMat.color.setHex(p.snowy ? 0xb4c7d6 : 0x4a7838);

    for (let i = 0; i < this.oncomingCars.length; i++) {
      this.oncomingCars[i].car.setHeadlights(Math.max(0.35, p.headlightStrength));
    }
  }

  /** Lays the road out again if the player has moved on or something about it changed. */
  _refreshLayout(s0) {
    const row = Math.floor(s0 / STEP);
    const moved = this.anchorIdx === null || row < this.anchorIdx || row >= this.anchorIdx + REBASE_ROWS;
    if (!moved && !this.layoutDirty && this.layoutVersion === this.route.version) return false;
    this.anchorIdx = Math.floor(row / REBASE_ROWS) * REBASE_ROWS;
    this.layoutVersion = this.route.version;
    this.layoutDirty = false;
    this.layOutRows(this.anchorIdx);
    this.layOutRoad(this.anchorIdx);
    return true;
  }

  /** Per-frame update for a player at distance `s0`. */
  update(s0, dt, playerSpeedMs, beamMode) {
    this.playerS = s0;
    this.time += dt;
    this.skyUniforms.uTime.value = this.time;
    this.waterTex.offset.y = (this.waterTex.offset.y + dt * 0.08) % 1;
    this.waterTex.offset.x = (this.waterTex.offset.x + dt * 0.03) % 1;
    this.radarFlash.flash = Math.max(0, this.radarFlash.flash - dt * RADAR_FLASH_FADE);
    this.radarFlash.alert = Math.max(0, this.radarFlash.alert - dt);

    if (beamMode !== this.beamMode) {
      this.beamMode = beamMode;
      this.layoutDirty = true;
    }
    const relaid = this._refreshLayout(s0);
    const heading = this.movePlayerFrame(s0);
    if (relaid) this.placeProps(s0);
    this.animateProps(dt, this.time);
    this.updatePrecipitation(dt, playerSpeedMs);
    this.updateOncomingTraffic(s0, dt, beamMode);

    // Sky, mountains and sun keep their compass direction as the road turns
    this.mountainRing.rotation.y = heading;
    const [sx, sy, sz] = this.weather.sunDir;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const x = sx * cos + sz * sin;
    const z = sz * cos - sx * sin;
    this.skyUniforms.uSunDir.value.set(x, sy, z).normalize();
    this.sunLight.position.set(x * 240, Math.max(40, sy * 240), z * 240 - 45);
  }
}

Object.assign(
  HighwayEnvironment.prototype,
  sky, surfaceTextures, roadSurface, roadside, signs, hazards, interchange, cityscape, landmarks,
  foliage, precipitation, oncoming
);
