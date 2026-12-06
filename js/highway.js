/* ==========================================================================
   HIGHWAY ENVIRONMENT — SEAMLESS INTERSTATE, INTERCHANGES & 5 CITY DISTRICTS
   - Smooth curvilinear coordinates (s, d) with local-tangent projection
   - Continuous seam-free 4-lane highway, 5th exit/merge slip-lanes & ramps
   - 5 Distinct 3D City Skylines & Drivable Urban Boulevards (via cities.js)
   - Overpass Bridges, Cut-and-Cover Tunnels, Rest Areas, Wind Turbines,
     Billboards, Sound Walls, Multi-Species Foliage & Cat's-Eye Lane Studs
   - 6 Weather / Lighting Presets: Afternoon, Sunset, Night, Rain, Night Rain, Snow
   ========================================================================== */

(function (root) {
  'use strict';

  const HighwayCities =
    (typeof window !== 'undefined' && window.HighwayCities) ||
    (root && root.HighwayCities) ||
    (typeof require === 'function' ? require('./cities.js') : null);

  const LANE_WIDTH = 3.7;
  const LANE_CENTERS = [-5.55, -1.85, 1.85, 5.55];
  const OPP_LANE_CENTERS = [-14.3, -18.0, -21.7];

  const ROAD_MIN_D = -9.5;
  const ROAD_MAX_D = 10.5;
  const ROAD_WIDTH = ROAD_MAX_D - ROAD_MIN_D; // 20.0m

  const OPP_MIN_D = -25.8;
  const OPP_MAX_D = -10.5;
  const OPP_WIDTH = OPP_MAX_D - OPP_MIN_D; // 15.3m

  const MEDIAN_CENTER_D = -10.0;
  const RIGHT_RAIL_D = 10.75;

  const SLIP_MIN_D = 7.36;
  const SLIP_MAX_D = 13.6;

  const STEP = 4.0;
  const ROW_BEHIND = 40; // 160m behind player
  const ROW_AHEAD = 175; // 700m ahead of player
  const NUM_ROWS = ROW_BEHIND + ROW_AHEAD + 1; // 216 rows
  const TEX_LEN = 24.0; // 6 * STEP (exact multiple of STEP = 4m)

  const WEATHER_PRESETS = [
    {
      id: 'afternoon',
      name: 'Afternoon',
      skyTop: 0x2563eb,
      skyHorizon: 0xbfe0f7,
      fogColor: 0xb9daef,
      fogNear: 195,
      fogFar: 575,
      sunColor: 0xfff8e7,
      sunIntensity: 1.45,
      hemiSky: 0xdbeafe,
      hemiGround: 0x475548,
      hemiIntensity: 0.92,
      ambientColor: 0x9fb8d4,
      ambientIntensity: 0.45,
      sunDir: [0.42, 0.72, -0.55],
      mountainColor: 0x7c97b0,
      headlightStrength: 0.08,
      lampGlow: 0x475569,
      cloudTint: 0xffffff,
      cloudAlpha: 0.34,
      starAlpha: 0.0,
      precip: 'none',
      wetRoad: false,
      snowy: false,
      isNight: false,
      grip: 1.0,
      weatherMult: 1.0
    },
    {
      id: 'sunset',
      name: 'Sunset',
      skyTop: 0x1e2b58,
      skyHorizon: 0xf59e6c,
      fogColor: 0xe29972,
      fogNear: 175,
      fogFar: 545,
      sunColor: 0xffb36b,
      sunIntensity: 1.55,
      hemiSky: 0xfdba74,
      hemiGround: 0x3b2f38,
      hemiIntensity: 0.78,
      ambientColor: 0x8b6e7f,
      ambientIntensity: 0.42,
      sunDir: [0.62, 0.19, -0.76],
      mountainColor: 0x6a5768,
      headlightStrength: 0.65,
      lampGlow: 0xffd27d,
      cloudTint: 0xffd1b0,
      cloudAlpha: 0.28,
      starAlpha: 0.15,
      precip: 'none',
      wetRoad: false,
      snowy: false,
      isNight: false,
      grip: 1.0,
      weatherMult: 1.05
    },
    {
      id: 'dusk',
      name: 'Night',
      skyTop: 0x050914,
      skyHorizon: 0x182548,
      fogColor: 0x131d38,
      fogNear: 155,
      fogFar: 495,
      sunColor: 0x9cb4ff,
      sunIntensity: 0.42,
      hemiSky: 0x3b4d7c,
      hemiGround: 0x141824,
      hemiIntensity: 0.56,
      ambientColor: 0x2c3858,
      ambientIntensity: 0.44,
      sunDir: [-0.45, 0.26, -0.85],
      mountainColor: 0x172038,
      headlightStrength: 1.0,
      lampGlow: 0xffd98a,
      cloudTint: 0x455885,
      cloudAlpha: 0.14,
      starAlpha: 0.90,
      precip: 'none',
      wetRoad: false,
      snowy: false,
      isNight: true,
      grip: 1.0,
      weatherMult: 1.15
    },
    {
      id: 'rain',
      name: 'Rain',
      skyTop: 0x354759,
      skyHorizon: 0x7b8d9e,
      fogColor: 0x738494,
      fogNear: 115,
      fogFar: 420,
      sunColor: 0xcbd5e1,
      sunIntensity: 0.85,
      hemiSky: 0x94a3b8,
      hemiGround: 0x334155,
      hemiIntensity: 0.78,
      ambientColor: 0x64748b,
      ambientIntensity: 0.50,
      sunDir: [0.30, 0.55, -0.60],
      mountainColor: 0x526170,
      headlightStrength: 0.72,
      lampGlow: 0xffe099,
      cloudTint: 0x64748b,
      cloudAlpha: 0.52,
      starAlpha: 0.0,
      precip: 'rain',
      wetRoad: true,
      snowy: false,
      isNight: false,
      grip: 0.78,
      weatherMult: 1.25
    },
    {
      id: 'night_rain',
      name: 'Night Rain',
      skyTop: 0x070b17,
      skyHorizon: 0x1e2942,
      fogColor: 0x172036,
      fogNear: 95,
      fogFar: 385,
      sunColor: 0x7c93c4,
      sunIntensity: 0.48,
      hemiSky: 0x334166,
      hemiGround: 0x111521,
      hemiIntensity: 0.58,
      ambientColor: 0x293552,
      ambientIntensity: 0.45,
      sunDir: [-0.35, 0.35, -0.80],
      mountainColor: 0x151c2e,
      headlightStrength: 1.0,
      lampGlow: 0xffe29a,
      cloudTint: 0x2a3652,
      cloudAlpha: 0.35,
      starAlpha: 0.0,
      precip: 'rain',
      wetRoad: true,
      snowy: false,
      isNight: true,
      grip: 0.75,
      weatherMult: 1.35
    },
    {
      id: 'snow',
      name: 'Snow',
      skyTop: 0x7a90a8,
      skyHorizon: 0xd5e1eb,
      fogColor: 0xcad8e4,
      fogNear: 110,
      fogFar: 410,
      sunColor: 0xf1f5f9,
      sunIntensity: 1.05,
      hemiSky: 0xe2e8f0,
      hemiGround: 0x94a3b8,
      hemiIntensity: 0.95,
      ambientColor: 0xb0c2d4,
      ambientIntensity: 0.58,
      sunDir: [0.32, 0.58, -0.62],
      mountainColor: 0x9badbf,
      headlightStrength: 0.70,
      lampGlow: 0xffe6a6,
      cloudTint: 0xe2e8f0,
      cloudAlpha: 0.45,
      starAlpha: 0.0,
      precip: 'snow',
      wetRoad: false,
      snowy: true,
      isNight: false,
      grip: 0.56,
      weatherMult: 1.40
    }
  ];
  const LIGHTING_PRESETS = WEATHER_PRESETS;

  const RADAR_FIRST_S = 1850;
  const RADAR_STEP = 2850;
  const RADAR_WARN_DIST = 380;
  const RADAR_LIMITS_KMH = [110, 130, 100, 120, 90, 140];

  const HAZARD_FIRST_S = 680;
  const HAZARD_STEP = 1120;

  const REST_AREA_FIRST_S = 2250;
  const REST_AREA_STEP = 2900;

  const BILLBOARD_FIRST_S = 520;
  const BILLBOARD_STEP = 1280;

  const TURBINE_FIRST_S = 1480;
  const TURBINE_STEP = 2100;

  function hash01(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Headless-safe Canvas helper so HighwayEnvironment also constructs cleanly in Node.js
  function createSafeCanvas(w, h) {
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return { canvas: c, ctx: c.getContext('2d'), isStub: false };
    }
    const noop = () => {};
    const stubGrad = { addColorStop: noop };
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      fillRect: noop,
      strokeRect: noop,
      clearRect: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      drawImage: noop,
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      createRadialGradient: () => stubGrad,
      createLinearGradient: () => stubGrad
    };
    return { canvas: { width: w, height: h, getContext: () => ctx }, ctx, isStub: true };
  }

  function makeCanvasTexture(canvas, aniso, repeatY) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = repeatY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    if (aniso) tex.anisotropy = aniso;
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // Fallback route controller when no HighwayEnvironment has been instantiated yet
  const fallbackRouteController = HighwayCities ? new HighwayCities.CityRouteController() : null;
  let activeEnvInstance = null;

  function activeCtrl() {
    if (activeEnvInstance && activeEnvInstance.routeController) {
      return activeEnvInstance.routeController;
    }
    return fallbackRouteController;
  }

  function isShoulderSpotBlocked(ctrl, s) {
    if (!ctrl) return false;
    if (ctrl.isNearInterchange && ctrl.isNearInterchange(s, 360, 480)) return true;
    if (ctrl.isInsideAnyVisit && ctrl.isInsideAnyVisit(s, 140, 140)) return true;
    if (ctrl.getHighwayTunnelAt && ctrl.getHighwayTunnelAt(s)) return true;
    return false;
  }

  function computeRadarBySlot(slot, ctrl) {
    const k = Math.max(0, Math.floor(slot || 0));
    const jitter = k === 0 ? 0 : Math.round((hash01(k * 17.3 + 5.1) - 0.5) * 600);
    let radarS = RADAR_FIRST_S + k * RADAR_STEP + jitter;
    let guard = 0;
    while (ctrl && isShoulderSpotBlocked(ctrl, radarS) && guard < 12) {
      radarS += 460;
      guard++;
    }
    const limitKmh = RADAR_LIMITS_KMH[k % RADAR_LIMITS_KMH.length];
    return { slot: k, radarS, limitKmh };
  }

  function computeRadarInfo(s, ctrl) {
    const currS = s || 0;
    let slot = currS <= RADAR_FIRST_S - 400 ? 0 : Math.max(0, Math.floor((currS - RADAR_FIRST_S) / RADAR_STEP) - 1);
    let info = computeRadarBySlot(slot, ctrl);
    while (info.radarS < currS) {
      slot++;
      info = computeRadarBySlot(slot, ctrl);
    }
    const distToRadar = info.radarS - currS;
    const zoneInfo = ctrl ? ctrl.getZoneInfo(currS) : { zone: 'highway', city: null };

    if (zoneInfo.zone === 'city' && zoneInfo.city) {
      return {
        slot: info.slot,
        radarS: info.radarS,
        distToRadar,
        limitKmh: zoneInfo.city.speedLimitKmh,
        nearby: false
      };
    }
    if (zoneInfo.zone === 'ramp_in' || zoneInfo.zone === 'ramp_out') {
      return {
        slot: info.slot,
        radarS: info.radarS,
        distToRadar,
        limitKmh: 80,
        nearby: false
      };
    }

    return {
      slot: info.slot,
      radarS: info.radarS,
      distToRadar,
      limitKmh: info.limitKmh,
      nearby: distToRadar <= RADAR_WARN_DIST
    };
  }

  function computeShoulderHazardBySlot(slot, ctrl) {
    const k = Math.max(0, Math.floor(slot || 0));
    const jitter = Math.round((hash01(k * 29.7 + 3.4) - 0.5) * 260);
    let hazardS = HAZARD_FIRST_S + k * HAZARD_STEP + jitter;
    let guard = 0;
    while (guard < 12) {
      const nearRadar = computeRadarInfo(Math.max(0, hazardS - 200), ctrl);
      const tooCloseToRadar = nearRadar && Math.abs(hazardS - nearRadar.radarS) < 180;
      if (!tooCloseToRadar && !isShoulderSpotBlocked(ctrl, hazardS)) break;
      hazardS += 380;
      guard++;
    }
    return { slot: k, hazardS, d: 8.72, length: 4.65, width: 1.86 };
  }

  function computeShoulderHazardInfo(s, ctrl) {
    const currS = s || 0;
    let slot =
      currS <= HAZARD_FIRST_S - 260
        ? 0
        : Math.max(0, Math.floor((currS - HAZARD_FIRST_S) / HAZARD_STEP) - 1);
    let info = computeShoulderHazardBySlot(slot, ctrl);
    while (info.hazardS < currS - 12) {
      slot++;
      info = computeShoulderHazardBySlot(slot, ctrl);
    }
    return {
      slot: info.slot,
      hazardS: info.hazardS,
      distToHazard: info.hazardS - currS,
      d: info.d,
      length: info.length,
      width: info.width
    };
  }

  // Static delegations to latest active HighwayEnvironment (or fallback controller)
  function getCurvature(s) {
    if (activeEnvInstance) return activeEnvInstance.getCurvature(s);
    return fallbackRouteController ? fallbackRouteController.getCurvature(s) : 0;
  }

  function getHeading(s) {
    if (activeEnvInstance) return activeEnvInstance.getHeading(s);
    return fallbackRouteController ? fallbackRouteController.getHeading(s) : 0;
  }

  function getElevation(s) {
    if (activeEnvInstance) return activeEnvInstance.getElevation(s);
    return fallbackRouteController ? fallbackRouteController.getElevation(s) : 0;
  }

  function getSlope(s) {
    if (activeEnvInstance) return activeEnvInstance.getSlope(s);
    return fallbackRouteController ? fallbackRouteController.getSlope(s) : 0;
  }

  function getRadarBySlot(slot) {
    return computeRadarBySlot(slot, activeCtrl());
  }

  function getRadarInfo(s) {
    return computeRadarInfo(s, activeCtrl());
  }

  function getShoulderHazardBySlot(slot) {
    return computeShoulderHazardBySlot(slot, activeCtrl());
  }

  function getShoulderHazardInfo(s) {
    return computeShoulderHazardInfo(s, activeCtrl());
  }

  function getZoneInfo(s) {
    if (activeEnvInstance) return activeEnvInstance.getZoneInfo(s);
    return fallbackRouteController ? fallbackRouteController.getZoneInfo(s) : { zone: 'highway', city: null, progress01: 0, inTunnel: false, underOverpass: false };
  }

  function getUpcomingExitInfo(s) {
    if (activeEnvInstance) return activeEnvInstance.getUpcomingExitInfo(s);
    return fallbackRouteController ? fallbackRouteController.getUpcomingExitInfo(s) : null;
  }

  function getRoadBounds(s) {
    if (activeEnvInstance) return activeEnvInstance.getRoadBounds(s);
    return fallbackRouteController ? fallbackRouteController.getRoadBounds(s) : null;
  }

  function checkExitCommit(playerS, playerD) {
    if (activeEnvInstance) return activeEnvInstance.checkExitCommit(playerS, playerD);
    return fallbackRouteController ? fallbackRouteController.checkExitCommit(playerS, playerD) : { entered: false, city: null };
  }

  function consumeRouteEvents(playerS) {
    if (activeEnvInstance) return activeEnvInstance.consumeRouteEvents(playerS);
    return fallbackRouteController ? fallbackRouteController.consumeRouteEvents(playerS) : [];
  }

  function resetRoute() {
    if (activeEnvInstance) return activeEnvInstance.resetRoute();
    if (fallbackRouteController) fallbackRouteController.resetRoute();
  }

  // Subtle biome color interpolation every ~3.2 km (no jarring biome seams)
  const BIOME_COLORS = [
    { grass: [0.27, 0.37, 0.21], hill: [0.32, 0.39, 0.25], coastal: 0.4 }, // Valley Foothills
    { grass: [0.34, 0.39, 0.25], hill: [0.40, 0.42, 0.30], coastal: 1.0 }, // Coastal Bluffs
    { grass: [0.47, 0.38, 0.26], hill: [0.54, 0.39, 0.28], coastal: 0.0 }, // High Mesa
    { grass: [0.24, 0.35, 0.23], hill: [0.29, 0.37, 0.26], coastal: 0.2 }  // Green Outskirts
  ];

  function getBiomeInfo(s, distOut) {
    const segLen = 3200;
    const u = Math.max(0, s) / segLen;
    const idx0 = Math.floor(u) % BIOME_COLORS.length;
    const idx1 = (idx0 + 1) % BIOME_COLORS.length;
    const frac = u - Math.floor(u);
    const blend = smoothstep(0.7, 1.0, frac);
    const b0 = BIOME_COLORS[idx0];
    const b1 = BIOME_COLORS[idx1];
    const hFactor = Math.min(1, distOut / 110);
    return {
      r: lerp(lerp(b0.grass[0], b1.grass[0], blend), lerp(b0.hill[0], b1.hill[0], blend), hFactor),
      g: lerp(lerp(b0.grass[1], b1.grass[1], blend), lerp(b0.hill[1], b1.hill[1], blend), hFactor),
      b: lerp(lerp(b0.grass[2], b1.grass[2], blend), lerp(b0.hill[2], b1.hill[2], blend), hFactor),
      coastal: lerp(b0.coastal, b1.coastal, blend),
      biomeIdx: idx0
    };
  }

  function terrainHeightOffset(s, d, zone) {
    if (zone && zone !== 'highway') {
      const absD = Math.abs(d);
      if (absD < 17) return -0.35;
      const fade = Math.min(1, (absD - 17) / 36);
      const gentle = Math.sin(s * 0.009 + d * 0.025) * 1.4;
      return -0.35 + fade * Math.max(0, gentle * 0.4);
    }
    const absD = d >= 0 ? d - 11.0 : -d - 26.0;
    if (absD <= 1.5) return -0.22;
    const fade = Math.min(1, (absD - 1.5) / 28);
    const wave =
      Math.sin(s * 0.011 + d * 0.032) * 3.8 +
      Math.cos(s * 0.023 - d * 0.021) * 2.1 +
      Math.sin(s * 0.0055 + 1.4) * 4.2;
    return -0.22 + fade * (0.45 + Math.max(-0.5, wave) * (0.4 + 0.6 * fade));
  }

  class HighwayEnvironment {
    constructor(scene, gfxProfile) {
      this.scene = scene;
      this.gfx = gfxProfile || { anisotropy: 4, foliageMult: 0.78, shadowsEnabled: true, cityDetailMult: 0.82 };
      this.routeController = HighwayCities ? new HighwayCities.CityRouteController() : null;
      activeEnvInstance = this;

      this.lightingIndex = 0;
      this.lastBaseIdx = null;
      this.s0 = 0;

      // Local tangent LUT relative to player s0
      this.lutStartS = 0;
      this.lutX = new Float32Array(NUM_ROWS);
      this.lutY = new Float32Array(NUM_ROWS);
      this.lutZ = new Float32Array(NUM_ROWS);
      this.lutYaw = new Float32Array(NUM_ROWS);
      this.lutBank = new Float32Array(NUM_ROWS);

      this.tempObj = new THREE.Object3D();
      this.tempVec = new THREE.Vector3();
      this.projOut = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
      this._lastExitGantryKey = '';
      this._lastSkylineCityId = '';

      this.initSkyAndFog();
      this.initRoadTextures();
      this.initRoadRibbons();
      this.initRoadsideProps();
      this.initGantriesAndSigns();
      this.radarFlashes = {};
      this.radarAlerts = {};
      this.initRadars();
      this.initShoulderHazards();
      this.initCurveChevrons();
      this.initInterchangeProps();
      this.initSkylineAndCityDistricts();
      this.initHighwayLandmarks();
      this.initFoliage();
      this.initPrecipitation();
      this.initOncomingTraffic();

      this.applyLightingPreset(0);
      this.update(0, 0, 0);
    }

    resetRoute() {
      if (this.routeController) {
        this.routeController.resetRoute();
      }
      this.lastBaseIdx = null;
      this.radarFlashes = {};
      this.radarAlerts = {};
      this._lastExitGantryKey = '';
      this._lastSkylineCityId = '';
      if (this.oncomingCars) {
        for (let i = 0; i < this.oncomingCars.length; i++) {
          this.oncomingCars[i].s = 60 + i * 78;
          this.oncomingCars[i].d = OPP_LANE_CENTERS[i % OPP_LANE_CENTERS.length];
          this.oncomingCars[i].flashBackTimer = 0;
          this.oncomingCars[i].flashBackCooldown = 0;
        }
      }
      this.update(0, 0, 0);
    }

    getCurvature(s) {
      return this.routeController ? this.routeController.getCurvature(s) : 0;
    }

    getHeading(s) {
      return this.routeController ? this.routeController.getHeading(s) : 0;
    }

    getElevation(s) {
      return this.routeController ? this.routeController.getElevation(s) : 0;
    }

    getSlope(s) {
      return this.routeController ? this.routeController.getSlope(s) : 0;
    }

    getZoneInfo(s) {
      return this.routeController
        ? this.routeController.getZoneInfo(s)
        : { zone: 'highway', city: null, progress01: 0, inTunnel: false, underOverpass: false };
    }

    getUpcomingExitInfo(s) {
      return this.routeController ? this.routeController.getUpcomingExitInfo(s) : null;
    }

    getRoadBounds(s) {
      return this.routeController ? this.routeController.getRoadBounds(s) : null;
    }

    checkExitCommit(playerS, playerD) {
      return this.routeController ? this.routeController.checkExitCommit(playerS, playerD) : { entered: false, city: null };
    }

    consumeRouteEvents(playerS) {
      return this.routeController ? this.routeController.consumeRouteEvents(playerS) : [];
    }

    getRadarInfo(s) {
      return computeRadarInfo(s, this.routeController);
    }

    getRadarBySlot(slot) {
      return computeRadarBySlot(slot, this.routeController);
    }

    getShoulderHazardInfo(s) {
      return computeShoulderHazardInfo(s, this.routeController);
    }

    getShoulderHazardBySlot(slot) {
      return computeShoulderHazardBySlot(slot, this.routeController);
    }

    triggerRadarFlash(slot) {
      this.radarFlashes[slot] = 1.0;
      if (this.radarAlerts) this.radarAlerts[slot] = 4.0;
    }

    initSkyAndFog() {
      const preset = LIGHTING_PRESETS[0];
      this.scene.fog = new THREE.Fog(preset.fogColor, preset.fogNear, preset.fogFar);
      this.scene.background = new THREE.Color(preset.fogColor);

      const skyGeo = new THREE.SphereGeometry(880, 32, 20);
      this.skyUniforms = {
        uTopColor: { value: new THREE.Color(preset.skyTop) },
        uHorizonColor: { value: new THREE.Color(preset.skyHorizon) },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
        uCloudColor: { value: new THREE.Color(preset.cloudTint) },
        uCloudAlpha: { value: preset.cloudAlpha },
        uStarAlpha: { value: preset.starAlpha },
        uSunDir: { value: new THREE.Vector3(...preset.sunDir).normalize() },
        uTime: { value: 0 }
      };

      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.skyUniforms,
        vertexShader: [
          'varying vec3 vWorldDir;',
          'void main() {',
          '  vWorldDir = normalize(position);',
          '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uTopColor;',
          'uniform vec3 uHorizonColor;',
          'uniform vec3 uSunColor;',
          'uniform vec3 uCloudColor;',
          'uniform float uCloudAlpha;',
          'uniform float uStarAlpha;',
          'uniform vec3 uSunDir;',
          'uniform float uTime;',
          'varying vec3 vWorldDir;',
          'float hash(vec2 p) {',
          '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);',
          '}',
          'float noise(vec2 p) {',
          '  vec2 i = floor(p);',
          '  vec2 f = fract(p);',
          '  f = f * f * (3.0 - 2.0 * f);',
          '  float a = hash(i);',
          '  float b = hash(i + vec2(1.0, 0.0));',
          '  float c = hash(i + vec2(0.0, 1.0));',
          '  float d = hash(i + vec2(1.0, 1.0));',
          '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
          '}',
          'void main() {',
          '  vec3 dir = normalize(vWorldDir);',
          '  float h = clamp(dir.y, 0.0, 1.0);',
          '  vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.56));',
          '  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);',
          '  col += uSunColor * pow(sunDot, 12.0) * 0.28;',
          '  col += uSunColor * smoothstep(0.9978, 0.9994, sunDot) * 1.15;',
          '  if (dir.y > 0.03) {',
          '    vec2 uv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.008, uTime * 0.003);',
          '    float n = noise(uv) * 0.6 + noise(uv * 2.2) * 0.4;',
          '    float cMask = smoothstep(0.54, 0.80, n) * smoothstep(0.03, 0.22, dir.y);',
          '    col = mix(col, uCloudColor, cMask * uCloudAlpha);',
          '  }',
          '  if (uStarAlpha > 0.01 && dir.y > 0.08) {',
          '    vec2 starCoord = vec2(atan(dir.z, dir.x) * 90.0, asin(clamp(dir.y, -1.0, 1.0)) * 180.0);',
          '    vec2 starCell = floor(starCoord);',
          '    vec2 starFrac = fract(starCoord) - 0.5;',
          '    float rnd = hash(starCell);',
          '    vec2 jitter = vec2(hash(starCell + 13.7), hash(starCell + 41.3)) - 0.5;',
          '    float dist = length(starFrac - jitter * 0.55);',
          '    float star = step(0.982, rnd) * smoothstep(0.24, 0.03, dist) * smoothstep(0.08, 0.35, dir.y);',
          '    col += vec3(0.88, 0.92, 1.0) * star * uStarAlpha;',
          '  }',
          '  gl_FragColor = vec4(col, 1.0);',
          '}'
        ].join('\n')
      });
      this.skyDome = new THREE.Mesh(skyGeo, skyMat);
      this.skyDome.frustumCulled = false;
      this.scene.add(this.skyDome);

      // Distant horizon mountain silhouette ring with snow-capped ridge vertex shading
      const segs = 96;
      const rad = 740;
      const mPos = [];
      const mCols = [];
      const mIdx = [];
      this.mountainBaseHeights = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const ridge =
          22 +
          Math.sin(ang * 5.0 + 0.4) * 16 +
          Math.cos(ang * 11.0 + 1.2) * 10 +
          Math.sin(ang * 19.0) * 6;
        this.mountainBaseHeights.push(ridge);
        mPos.push(x, -35, z);
        mPos.push(x, ridge, z);
        // Base rock vs snow-capped peak vertex colors (modulated by mountainMat color)
        mCols.push(0.58, 0.62, 0.68);
        const snowCap = smoothstep(26, 44, ridge);
        mCols.push(lerp(0.88, 1.38, snowCap), lerp(0.90, 1.40, snowCap), lerp(0.95, 1.46, snowCap));
        if (i < segs) {
          const b = i * 2;
          mIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const mGeo = new THREE.BufferGeometry();
      mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
      mGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCols, 3));
      mGeo.setIndex(mIdx);
      this.mountainMat = new THREE.MeshBasicMaterial({
        color: preset.mountainColor,
        vertexColors: true,
        side: THREE.DoubleSide,
        fog: true
      });
      this.mountainRing = new THREE.Mesh(mGeo, this.mountainMat);
      this.mountainRing.frustumCulled = false;
      this.scene.add(this.mountainRing);

      // Lights
      this.ambientLight = new THREE.AmbientLight(preset.ambientColor, preset.ambientIntensity);
      this.scene.add(this.ambientLight);

      this.hemiLight = new THREE.HemisphereLight(
        preset.hemiSky,
        preset.hemiGround,
        preset.hemiIntensity
      );
      this.scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
      this.sunLight.position.set(140, 220, -160);
      this.sunLight.castShadow = !!(this.gfx && this.gfx.shadowsEnabled);
      const smSize = (this.gfx && this.gfx.shadowMapSize) || 1024;
      this.sunLight.shadow.mapSize.set(smSize, smSize);
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 360;
      this.sunLight.shadow.camera.left = -56;
      this.sunLight.shadow.camera.right = 56;
      this.sunLight.shadow.camera.top = 90;
      this.sunLight.shadow.camera.bottom = -25;
      this.sunLight.shadow.bias = -0.0002;
      this.sunLight.shadow.normalBias = 0.04;
      this.scene.add(this.sunLight);
      this.scene.add(this.sunLight.target);
      this.sunLight.target.position.set(0, 0, -45);
    }

    initRoadTextures() {
      const aniso = (this.gfx && this.gfx.anisotropy) || 4;

      // 1. Main 4-Lane Carriageway + Shoulders (width = 20m, length = 24m)
      const { canvas: c, ctx } = createSafeCanvas(1024, 1024);
      const dToX = (d) => ((d - ROAD_MIN_D) / ROAD_WIDTH) * 1024;
      const mToPxX = (m) => (m / ROAD_WIDTH) * 1024;

      ctx.fillStyle = '#383e47';
      ctx.fillRect(0, 0, 1024, 1024);

      ctx.fillStyle = '#444b55';
      ctx.fillRect(0, 0, dToX(-7.4), 1024);
      ctx.fillRect(dToX(7.4), 0, 1024 - dToX(7.4), 1024);

      ctx.fillStyle = 'rgba(20, 23, 28, 0.12)';
      for (let i = 0; i < LANE_CENTERS.length; i++) {
        const lc = LANE_CENTERS[i];
        ctx.fillRect(dToX(lc - 1.05), 0, mToPxX(0.55), 1024);
        ctx.fillRect(dToX(lc + 0.50), 0, mToPxX(0.55), 1024);
      }

      for (let i = 0; i < 16000; i++) {
        const rx = hash01(i * 1.37) * 1024;
        const ry = hash01(i * 2.91) * 1024;
        const bright = hash01(i * 4.13) > 0.5;
        ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
        ctx.fillRect(rx, ry, 2, 2);
      }

      ctx.fillStyle = 'rgba(20, 23, 28, 0.45)';
      const rumbleCount = 48;
      for (let r = 0; r < rumbleCount; r++) {
        const y = (r / rumbleCount) * 1024;
        ctx.fillRect(dToX(-7.75), y, mToPxX(0.22), 7);
        ctx.fillRect(dToX(7.55), y, mToPxX(0.22), 7);
      }

      const edgeW = Math.max(4, mToPxX(0.16));
      ctx.fillStyle = '#f5b82e';
      ctx.fillRect(dToX(-7.4) - edgeW * 0.5, 0, edgeW, 1024);

      ctx.fillStyle = '#edf2f7';
      ctx.fillRect(dToX(7.4) - edgeW * 0.5, 0, edgeW, 1024);

      const dashW = Math.max(4, mToPxX(0.14));
      const dashH = Math.round((3.2 / TEX_LEN) * 1024);
      ctx.fillStyle = '#f1f5f9';
      const dividers = [-3.7, 0.0, 3.7];
      for (let dIdx = 0; dIdx < dividers.length; dIdx++) {
        const px = dToX(dividers[dIdx]) - dashW * 0.5;
        ctx.fillRect(px, 80, dashW, dashH);
        ctx.fillRect(px, 592, dashW, dashH);
      }
      this.mainRoadTex = makeCanvasTexture(c, aniso, true);

      // 2. Opposite 3-Lane Carriageway Texture
      const { canvas: oc, ctx: octx } = createSafeCanvas(512, 512);
      const odToX = (d) => ((d - OPP_MIN_D) / OPP_WIDTH) * 512;
      octx.fillStyle = '#383e47';
      octx.fillRect(0, 0, 512, 512);
      octx.fillStyle = '#444b55';
      octx.fillRect(0, 0, odToX(-23.55), 512);
      octx.fillRect(odToX(-12.45), 0, 512 - odToX(-12.45), 512);

      octx.fillStyle = '#edf2f7';
      octx.fillRect(odToX(-23.55) - 2, 0, 4, 512);
      octx.fillStyle = '#f5b82e';
      octx.fillRect(odToX(-12.45) - 2, 0, 4, 512);

      octx.fillStyle = '#e2e8f0';
      const odashH = Math.round((3.2 / TEX_LEN) * 512);
      [-16.15, -19.85].forEach((dv) => {
        const px = odToX(dv) - 2;
        octx.fillRect(px, 40, 4, odashH);
        octx.fillRect(px, 296, 4, odashH);
      });
      this.oppRoadTex = makeCanvasTexture(oc, aniso, true);

      // 3. Concrete Median Barrier Texture
      const { canvas: mc, ctx: mctx } = createSafeCanvas(128, 256);
      mctx.fillStyle = '#9aa3af';
      mctx.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 1200; i++) {
        mctx.fillStyle = hash01(i * 3.1) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
        mctx.fillRect(hash01(i * 5.7) * 128, hash01(i * 7.3) * 256, 2, 2);
      }
      mctx.fillStyle = 'rgba(30, 35, 42, 0.45)';
      for (let j = 0; j < 4; j++) {
        mctx.fillRect(0, j * 64, 128, 3);
      }
      this.medianTex = makeCanvasTexture(mc, aniso, true);

      // 4. Snow-Dusted 4-Lane & Opposite Road Textures
      const { canvas: sc, ctx: sctx } = createSafeCanvas(1024, 1024);
      sctx.drawImage(c, 0, 0);
      sctx.fillStyle = 'rgba(226, 234, 244, 0.78)';
      sctx.fillRect(0, 0, dToX(-7.5), 1024);
      sctx.fillRect(dToX(7.5), 0, 1024 - dToX(7.5), 1024);
      sctx.fillStyle = 'rgba(218, 228, 238, 0.24)';
      [-7.4, -3.7, 0.0, 3.7, 7.4].forEach((edgeD) => {
        sctx.fillRect(dToX(edgeD) - 18, 0, 36, 1024);
      });
      this.snowRoadTex = makeCanvasTexture(sc, aniso, true);

      const { canvas: osc, ctx: osctx } = createSafeCanvas(512, 512);
      osctx.drawImage(oc, 0, 0);
      osctx.fillStyle = 'rgba(226, 234, 244, 0.78)';
      osctx.fillRect(0, 0, odToX(-23.65), 512);
      osctx.fillRect(odToX(-12.35), 0, 512 - odToX(-12.35), 512);
      this.oppSnowRoadTex = makeCanvasTexture(osc, aniso, true);

      // 5. 5th Exit / Merge Slip-Lane Texture (d = 7.36 .. 13.6, center 9.25)
      const { canvas: slc, ctx: slctx } = createSafeCanvas(512, 512);
      const slipW = SLIP_MAX_D - SLIP_MIN_D;
      const slToX = (d) => ((d - SLIP_MIN_D) / slipW) * 512;
      slctx.fillStyle = '#363c46';
      slctx.fillRect(0, 0, 512, 512);
      slctx.fillStyle = '#444b55';
      slctx.fillRect(slToX(11.15), 0, 512 - slToX(11.15), 512);

      // Thick short exit/merge dashes along d = 7.42
      slctx.fillStyle = '#f8fafc';
      for (let k = 0; k < 4; k++) {
        slctx.fillRect(slToX(7.42), k * 128 + 20, 14, 68);
      }
      // Solid white outer edge at d = 11.15
      slctx.fillRect(slToX(11.15) - 4, 0, 9, 512);
      // Painted arrow & EXIT marking at lane center d = 9.25
      const cx = slToX(9.25);
      slctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
      slctx.beginPath();
      slctx.moveTo(cx, 120);
      slctx.lineTo(cx + 26, 175);
      slctx.lineTo(cx + 10, 175);
      slctx.lineTo(cx + 10, 265);
      slctx.lineTo(cx - 10, 265);
      slctx.lineTo(cx - 10, 175);
      slctx.lineTo(cx - 26, 175);
      slctx.closePath();
      slctx.fill();
      this.slipLaneTex = makeCanvasTexture(slc, aniso, true);

      // 6. City Boulevard 4-Lane Asphalt Texture (width = 17.6m, d = -8.45 .. +9.15)
      const { canvas: cc, ctx: cctx } = createSafeCanvas(1024, 1024);
      const cityMin = -8.45;
      const cityW = 17.6;
      const cToX = (d) => ((d - cityMin) / cityW) * 1024;
      cctx.fillStyle = '#2d333d';
      cctx.fillRect(0, 0, 1024, 1024);
      // Granite gutter bands near curbs
      cctx.fillStyle = '#3f4754';
      cctx.fillRect(0, 0, cToX(-7.45), 1024);
      cctx.fillRect(cToX(7.45), 0, 1024 - cToX(7.45), 1024);
      for (let i = 0; i < 8000; i++) {
        cctx.fillStyle = hash01(i * 2.13) > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
        cctx.fillRect(hash01(i * 3.7) * 1024, hash01(i * 5.9) * 1024, 2, 2);
      }
      // Curb lines
      cctx.fillStyle = '#f8fafc';
      cctx.fillRect(cToX(-7.42), 0, 10, 1024);
      cctx.fillRect(cToX(7.42) - 10, 0, 10, 1024);
      // Urban lane dashes at -3.7, 0.0, 3.7
      cctx.fillStyle = '#e2e8f0';
      [-3.7, 0.0, 3.7].forEach((dv) => {
        const px = cToX(dv) - 5;
        cctx.fillRect(px, 64, 10, 160);
        cctx.fillRect(px, 576, 10, 160);
      });
      this.cityRoadTex = makeCanvasTexture(cc, aniso, true);

      // 7. Sidewalk & Concrete Acoustic Sound Wall Textures
      const { canvas: swc, ctx: swctx } = createSafeCanvas(256, 256);
      swctx.fillStyle = '#94a3b8';
      swctx.fillRect(0, 0, 256, 256);
      swctx.strokeStyle = '#64748b';
      swctx.lineWidth = 3;
      for (let y = 0; y < 256; y += 64) {
        swctx.beginPath();
        swctx.moveTo(0, y);
        swctx.lineTo(256, y);
        swctx.stroke();
      }
      for (let x = 0; x < 256; x += 64) {
        swctx.beginPath();
        swctx.moveTo(x, 0);
        swctx.lineTo(x, 256);
        swctx.stroke();
      }
      this.sidewalkTex = makeCanvasTexture(swc, aniso, true);

      const { canvas: wtc, ctx: wtctx } = createSafeCanvas(256, 256);
      const wg = wtctx.createLinearGradient(0, 0, 256, 256);
      wg.addColorStop(0, '#0c4a6e');
      wg.addColorStop(0.5, '#0369a1');
      wg.addColorStop(1, '#075985');
      wtctx.fillStyle = wg;
      wtctx.fillRect(0, 0, 256, 256);
      wtctx.fillStyle = 'rgba(186, 230, 253, 0.28)';
      for (let i = 0; i < 48; i++) {
        const wx = hash01(i * 4.1) * 230;
        const wy = hash01(i * 7.3) * 246;
        wtctx.fillRect(wx, wy, 18 + hash01(i * 2.9) * 22, 3);
      }
      this.waterTex = makeCanvasTexture(wtc, aniso, true);
      this.waterTex.wrapS = THREE.RepeatWrapping;

      // 8. Procedural Building Window Facade Textures (4 themes)
      this.buildingTextures = [
        this._makeBuildingFacadeTex('#1e293b', '#38bdf8', '#e0f2fe', 'glass'),
        this._makeBuildingFacadeTex('#131129', '#e879f9', '#22d3ee', 'neon'),
        this._makeBuildingFacadeTex('#3b2718', '#fbbf24', '#fef3c7', 'deco'),
        this._makeBuildingFacadeTex('#1f2c27', '#34d399', '#fde68a', 'nordic')
      ];
    }

    _makeBuildingFacadeTex(baseCol, accentA, accentB, style) {
      const { canvas, ctx } = createSafeCanvas(256, 512);
      ctx.fillStyle = baseCol;
      ctx.fillRect(0, 0, 256, 512);

      // Vertical curtain mullions
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let x = 0; x < 256; x += 32) {
        ctx.fillRect(x, 0, 2, 512);
      }

      // Lit window grid
      const cols = 8;
      const rows = 24;
      const cw = 256 / cols;
      const rh = 512 / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const rnd = hash01(r * 31.7 + c * 17.3 + style.length * 7.1);
          if (rnd < 0.28) continue;
          ctx.fillStyle = rnd > 0.72 ? accentA : rnd > 0.45 ? accentB : 'rgba(148,163,184,0.45)';
          ctx.fillRect(c * cw + 5, r * rh + 4, cw - 10, rh - 8);
        }
      }
      if (style === 'neon') {
        ctx.fillStyle = accentA;
        ctx.fillRect(0, 24, 256, 8);
        ctx.fillStyle = accentB;
        ctx.fillRect(0, 248, 256, 6);
      }
      return makeCanvasTexture(canvas, 2, false);
    }

    buildStripMesh(colCount, material, opts) {
      const o = opts || {};
      const vertCount = NUM_ROWS * colCount;
      const pos = new Float32Array(vertCount * 3);
      const uvs = new Float32Array(vertCount * 2);
      const cols = o.vertexColors ? new Float32Array(vertCount * 3) : null;
      const indices = [];

      for (let r = 0; r < NUM_ROWS; r++) {
        for (let c = 0; c < colCount; c++) {
          const idx = r * colCount + c;
          uvs[idx * 2] = c / Math.max(1, colCount - 1);
          uvs[idx * 2 + 1] = (r * STEP) / TEX_LEN;
          if (cols) {
            cols[idx * 3] = 0.3;
            cols[idx * 3 + 1] = 0.4;
            cols[idx * 3 + 2] = 0.25;
          }
        }
      }

      for (let r = 0; r < NUM_ROWS - 1; r++) {
        for (let c = 0; c < colCount - 1; c++) {
          const a = r * colCount + c;
          const b = a + 1;
          const d = (r + 1) * colCount + c;
          const e = d + 1;
          indices.push(a, b, d, b, e, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      if (cols) geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.setIndex(indices);

      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.receiveShadow = !!o.receiveShadow;
      mesh.castShadow = !!o.castShadow;
      this.scene.add(mesh);

      return { mesh, geo, pos, uvs, cols, colCount };
    }

    initRoadRibbons() {
      this.mainMat = new THREE.MeshStandardMaterial({
        map: this.mainRoadTex,
        roughness: 0.88,
        metalness: 0.04
      });
      this.mainStrip = this.buildStripMesh(2, this.mainMat, { receiveShadow: true });

      this.oppMat = new THREE.MeshStandardMaterial({
        map: this.oppRoadTex,
        roughness: 0.90,
        metalness: 0.04
      });
      this.oppStrip = this.buildStripMesh(2, this.oppMat, { receiveShadow: false });

      // 5th Exit / Merge Slip-Lane Ribbon
      this.slipMat = new THREE.MeshStandardMaterial({
        map: this.slipLaneTex,
        roughness: 0.84,
        metalness: 0.05
      });
      this.slipLaneStrip = this.buildStripMesh(2, this.slipMat, { receiveShadow: true });

      // City & Ramp Boulevard Overlay Ribbon
      this.cityRoadMat = new THREE.MeshStandardMaterial({
        map: this.cityRoadTex,
        roughness: 0.78,
        metalness: 0.08
      });
      this.cityRoadStrip = this.buildStripMesh(2, this.cityRoadMat, { receiveShadow: true });

      // City Raised Sidewalks & Curbs (left & right, 3 cross-section vertices: curb base, curb top, outer sidewalk)
      const sidewalkMat = new THREE.MeshStandardMaterial({
        map: this.sidewalkTex,
        roughness: 0.88,
        metalness: 0.04
      });
      this.leftSidewalkStrip = this.buildStripMesh(3, sidewalkMat, { receiveShadow: true });
      this.rightSidewalkStrip = this.buildStripMesh(3, sidewalkMat, { receiveShadow: true });

      // Ramp Viaduct Concrete Parapet Walls (4 cross-section vertices)
      const viaductMat = new THREE.MeshStandardMaterial({
        map: this.medianTex,
        roughness: 0.88,
        metalness: 0.04
      });
      this.leftViaductStrip = this.buildStripMesh(4, viaductMat, { receiveShadow: true });
      this.rightViaductStrip = this.buildStripMesh(4, viaductMat, { receiveShadow: true });

      // Concrete Jersey Median Barrier
      const medianMat = new THREE.MeshStandardMaterial({
        map: this.medianTex,
        roughness: 0.92,
        metalness: 0.02
      });
      this.medianProfile = [
        { d: -10.42, y: -0.10 },
        { d: -10.30, y: 0.35 },
        { d: -10.14, y: 1.02 },
        { d: -9.86, y: 1.02 },
        { d: -9.70, y: 0.35 },
        { d: -9.58, y: -0.10 }
      ];
      this.medianStrip = this.buildStripMesh(6, medianMat, { receiveShadow: true, castShadow: true });

      // Continuous W-Beam Right Steel Guardrail
      const railMat = new THREE.MeshStandardMaterial({
        color: 0xc2ccd8,
        roughness: 0.42,
        metalness: 0.18,
        side: THREE.DoubleSide
      });
      this.railProfile = [
        { d: 0.0, y: 0.54 },
        { d: -0.04, y: 0.70 },
        { d: 0.0, y: 0.86 },
        { d: 0.12, y: 0.86 },
        { d: 0.12, y: 0.54 }
      ];
      this.railStrip = this.buildStripMesh(5, railMat, { receiveShadow: true });

      // Coastal Bay Water Shimmer Plane (right side coastal & Bayview segments)
      this.waterMat = new THREE.MeshStandardMaterial({
        map: this.waterTex,
        color: 0x38bdf8,
        roughness: 0.14,
        metalness: 0.55,
        transparent: true,
        opacity: 0.92
      });
      this.bayWaterStrip = this.buildStripMesh(2, this.waterMat, { receiveShadow: false });

      // Left & Right Continuous Roadside Terrain Skirts
      const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      this.rightTerrainOffsets = [10.35, 13.8, 24.0, 54.0, 108.0, 200.0];
      this.leftTerrainOffsets = [-200.0, -108.0, -54.0, -34.0, -27.5, -25.65];
      this.rightTerrainStrip = this.buildStripMesh(this.rightTerrainOffsets.length, terrainMat, {
        vertexColors: true,
        receiveShadow: true
      });
      this.leftTerrainStrip = this.buildStripMesh(this.leftTerrainOffsets.length, terrainMat, {
        vertexColors: true,
        receiveShadow: false
      });
    }

    initRoadsideProps() {
      // 1. Right Guardrail Support Posts (every 8m)
      this.postStep = 8;
      this.postCount = 110;
      const postGeo = new THREE.BoxGeometry(0.11, 0.90, 0.14);
      postGeo.translate(0, 0.42, 0);
      const postMat = new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.55,
        metalness: 0.5
      });
      this.railPosts = new THREE.InstancedMesh(postGeo, postMat, this.postCount);
      this.railPosts.frustumCulled = false;
      this.scene.add(this.railPosts);

      // 2. Shoulder / Median Reflector Markers (every 24m)
      this.reflStep = 24;
      this.reflCount = 38;
      const reflGeo = new THREE.BoxGeometry(0.10, 0.16, 0.06);
      reflGeo.translate(0, 0.92, 0);
      const reflMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      this.medianReflectors = new THREE.InstancedMesh(reflGeo, reflMat, this.reflCount);
      this.medianReflectors.frustumCulled = false;
      this.scene.add(this.medianReflectors);

      const whiteReflGeo = new THREE.BoxGeometry(0.10, 0.14, 0.06);
      whiteReflGeo.translate(0, 0.72, 0);
      const whiteReflMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      this.rightReflectors = new THREE.InstancedMesh(whiteReflGeo, whiteReflMat, this.reflCount);
      this.rightReflectors.frustumCulled = false;
      this.scene.add(this.rightReflectors);

      // 2b. Glowing Cat's-Eye Reflective Lane Studs along lane dividers (every 16m, 3 dividers)
      this.studStep = 16;
      this.studRows = 32;
      this.studCount = this.studRows * 3;
      const studGeo = new THREE.BoxGeometry(0.12, 0.032, 0.18);
      studGeo.translate(0, 0.02, 0);
      this.studMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
      this.catsEyeStuds = new THREE.InstancedMesh(studGeo, this.studMat, this.studCount);
      this.catsEyeStuds.frustumCulled = false;
      this.scene.add(this.catsEyeStuds);

      // 3. Highway Median Streetlights (every 56m)
      this.lampStep = 56;
      this.lampCount = 16;
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 8.6, 8);
      poleGeo.translate(0, 4.8, 0);
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.45,
        metalness: 0.62
      });
      this.lampPoles = new THREE.InstancedMesh(poleGeo, poleMat, this.lampCount);
      this.lampPoles.frustumCulled = false;
      this.scene.add(this.lampPoles);

      const armGeo = new THREE.BoxGeometry(3.6, 0.10, 0.12);
      armGeo.translate(0, 9.05, 0);
      this.lampArms = new THREE.InstancedMesh(armGeo, poleMat, this.lampCount);
      this.lampArms.frustumCulled = false;
      this.scene.add(this.lampArms);

      const bulbGeo = new THREE.BoxGeometry(0.55, 0.10, 0.28);
      this.lampBulbMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
      this.lampBulbsR = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, this.lampCount);
      this.lampBulbsR.frustumCulled = false;
      this.scene.add(this.lampBulbsR);

      this.lampBulbsL = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, this.lampCount);
      this.lampBulbsL.frustumCulled = false;
      this.scene.add(this.lampBulbsL);

      // 4. Dual-Arm Urban Streetlamps for City Boulevards (both sides every 36m)
      this.urbanLampStep = 36;
      this.urbanLampPairs = 22;
      const uPoleGeo = new THREE.CylinderGeometry(0.07, 0.10, 7.6, 8);
      uPoleGeo.translate(0, 3.8, 0);
      const uPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 });
      this.urbanLampPoles = new THREE.InstancedMesh(uPoleGeo, uPoleMat, this.urbanLampPairs * 2);
      this.urbanLampPoles.frustumCulled = false;
      this.scene.add(this.urbanLampPoles);

      const uArmGeo = new THREE.BoxGeometry(2.2, 0.08, 0.10);
      uArmGeo.translate(0, 7.55, 0);
      this.urbanLampArms = new THREE.InstancedMesh(uArmGeo, uPoleMat, this.urbanLampPairs * 2);
      this.urbanLampArms.frustumCulled = false;
      this.scene.add(this.urbanLampArms);

      const uBulbGeo = new THREE.BoxGeometry(0.50, 0.11, 0.26);
      this.urbanBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a3 });
      this.urbanLampBulbs = new THREE.InstancedMesh(uBulbGeo, this.urbanBulbMat, this.urbanLampPairs * 2);
      this.urbanLampBulbs.frustumCulled = false;
      this.scene.add(this.urbanLampBulbs);
    }

    makeSignCanvasTexture(line1, line2, bgColor, borderColor, textColor) {
      const { canvas: c, ctx } = createSafeCanvas(512, 192);
      ctx.fillStyle = bgColor || '#0f5c3a';
      ctx.fillRect(0, 0, 512, 192);

      ctx.strokeStyle = borderColor || '#ffffff';
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, 492, 172);

      ctx.fillStyle = textColor || '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 40px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(line1, 256, 80);
      ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(line2, 256, 138);

      return makeCanvasTexture(c, (this.gfx && this.gfx.anisotropy) || 2, false);
    }

    _buildGantryMesh(spanWidth, boardW, boardH, tex) {
      const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.6 });
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });
      const g = new THREE.Group();

      const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.2, 8), steelMat);
      leftLeg.position.set(-spanWidth * 0.5, 4.1, 0);
      g.add(leftLeg);

      const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.2, 8), steelMat);
      rightLeg.position.set(spanWidth * 0.5, 4.1, 0);
      g.add(rightLeg);

      const trussTop = new THREE.Mesh(new THREE.BoxGeometry(spanWidth + 0.6, 0.35, 0.35), steelMat);
      trussTop.position.set(0, 8.15, 0);
      g.add(trussTop);

      const trussBot = new THREE.Mesh(new THREE.BoxGeometry(spanWidth + 0.6, 0.22, 0.35), steelMat);
      trussBot.position.set(0, 7.25, 0);
      g.add(trussBot);

      const boardMat = new THREE.MeshBasicMaterial({ map: tex });
      const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), boardMat);
      boardFace.position.set(0.6, 6.95, 0.19);
      g.add(boardFace);

      const boardBack = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.15, boardH + 0.15, 0.16), signBackMat);
      boardBack.position.set(0.6, 6.95, 0.08);
      g.add(boardBack);

      return { group: g, boardMat };
    }

    initGantriesAndSigns() {
      this.gantryStep = 840;
      const gantryLegends = [
        ['INTERSTATE 101 • EXPRESS', '4 LANES OPEN'],
        ['COASTAL CORRIDOR • NORTH', 'KEEP RIGHT FOR EXITS'],
        ['ROUTE 80 • METRO BYPASS', 'CLEAR ROAD AHEAD'],
        ['PACIFIC SKYWAY • 101', 'EXPRESS LANES OPEN']
      ];
      this.gantryTextures = gantryLegends.map((l) =>
        this.makeSignCanvasTexture(l[0], l[1], '#0d5b38', '#f8fafc', '#ffffff')
      );

      this.gantryPool = [];
      for (let i = 0; i < 2; i++) {
        const built = this._buildGantryMesh(21.4, 8.6, 3.0, this.gantryTextures[0]);
        this.scene.add(built.group);
        this.gantryPool.push({ group: built.group, boardMat: built.boardMat, lastSlot: -1 });
      }

      // Roadside Speed Limit / Mile Marker Signs (every 260m, pool of 4)
      this.signStep = 260;
      const signLegends = [
        ['SPEED LIMIT', '110 KM/H', '#f8fafc', '#1e293b', '#0f172a'],
        ['HIGHWAY 101', 'STAY IN LANE', '#0d5b38', '#ffffff', '#ffffff'],
        ['KEEP RIGHT', 'EXCEPT TO PASS', '#f8fafc', '#1e293b', '#0f172a'],
        ['REST AREA', 'SERVICES AHEAD', '#1d4ed8', '#ffffff', '#ffffff']
      ];
      this.signTextures = signLegends.map((l) =>
        this.makeSignCanvasTexture(l[0], l[1], l[2], l[3], l[4])
      );

      const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.6 });
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });

      this.signPool = [];
      for (let i = 0; i < 4; i++) {
        const sg = new THREE.Group();
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.3, 6), steelMat);
        leg.position.set(0, 1.65, 0);
        sg.add(leg);

        const plateMat = new THREE.MeshBasicMaterial({ map: this.signTextures[i % this.signTextures.length] });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.15), plateMat);
        face.position.set(0, 3.2, 0.05);
        sg.add(face);

        const back = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.2, 0.06), signBackMat);
        back.position.set(0, 3.2, 0.01);
        sg.add(back);

        this.scene.add(sg);
        this.signPool.push({ group: sg, plateMat, lastSlot: -1 });
      }
    }

    makeSpeedLimitTexture(limitKmh, isRadarWarning) {
      const { canvas: c, ctx } = createSafeCanvas(512, 256);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 512, 256);

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, 496, 240);

      if (isRadarWarning) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(14, 14, 484, 54);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SPEED RADAR AHEAD', 256, 52);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(14, 14, 484, 50);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SPEED LIMIT', 256, 50);
      }

      const cx = 148;
      const cy = 160;
      const r = 74;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 15;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 58px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(limitKmh), cx, cy + 3);
      ctx.textBaseline = 'alphabetic';

      ctx.fillStyle = '#1e293b';
      ctx.textAlign = 'left';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('KM/H', 250, 148);
      ctx.fillStyle = isRadarWarning ? '#b91c1c' : '#475569';
      ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(isRadarWarning ? 'RADAR PATROL' : 'OBEY LIMIT', 250, 192);

      return makeCanvasTexture(c, (this.gfx && this.gfx.anisotropy) || 2, false);
    }

    initRadars() {
      this.radarSignTextures = {};
      this.limitSignTextures = {};
      const uniq = Array.from(new Set(RADAR_LIMITS_KMH.concat([70, 75, 80, 85])));
      for (let i = 0; i < uniq.length; i++) {
        const lim = uniq[i];
        this.radarSignTextures[lim] = this.makeSpeedLimitTexture(lim, true);
        this.limitSignTextures[lim] = this.makeSpeedLimitTexture(lim, false);
      }

      const { canvas: fc, ctx: fctx } = createSafeCanvas(64, 64);
      const fgrad = fctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      fgrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      fgrad.addColorStop(0.35, 'rgba(235, 248, 255, 0.85)');
      fgrad.addColorStop(1.0, 'rgba(220, 240, 255, 0.0)');
      fctx.fillStyle = fgrad;
      fctx.fillRect(0, 0, 64, 64);
      const flashTex = new THREE.CanvasTexture(fc);

      const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, metalness: 0.65 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.3 });
      const lensMat = new THREE.MeshStandardMaterial({ color: 0x05080f, roughness: 0.15, metalness: 0.8 });

      this.radarPool = [];
      for (let i = 0; i < 2; i++) {
        const rg = new THREE.Group();
        const isSuv = i % 2 === 1;
        let carMesh = null;
        if (root.HighwayVehicles && root.HighwayVehicles.createVehicleMesh) {
          carMesh = root.HighwayVehicles.createVehicleMesh({
            archetype: isSuv ? 'suv' : 'sedan',
            color: isSuv ? 0x2b3442 : 0xdbe2ea,
            custom: { tint: 'limo' },
            castShadow: false
          });
          carMesh.group.rotation.y = 0.05;
          carMesh.setHeadlights(0.20);
          rg.add(carMesh.group);
        } else {
          const fallbackBody = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.38, 4.5), darkMat);
          fallbackBody.position.set(0, 0.74, 0);
          rg.add(fallbackBody);
        }

        const camY = isSuv ? 1.38 : 1.12;
        const camZ = isSuv ? 1.24 : 0.92;
        const roofY = isSuv ? 1.72 : 1.44;
        const antZ = isSuv ? 1.05 : 0.72;

        const radarBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.22), darkMat);
        radarBox.position.set(0, camY, camZ);
        rg.add(radarBox);

        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10), lensMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(0, camY, camZ + 0.12);
        rg.add(lens);

        const ledMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), ledMat);
        led.position.set(0.08, camY, camZ + 0.13);
        rg.add(led);

        const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.44, 5), poleMat);
        antenna.position.set(0, roofY + 0.22, antZ);
        rg.add(antenna);

        const redStrobeMat = new THREE.MeshBasicMaterial({
          color: 0xff1e2d,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const blueStrobeMat = new THREE.MeshBasicMaterial({
          color: 0x1e88ff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const strobeGeo = new THREE.PlaneGeometry(0.28, 0.075);
        const redStrobe = new THREE.Mesh(strobeGeo, redStrobeMat);
        redStrobe.position.set(-0.24, camY + 0.06, camZ + 0.08);
        rg.add(redStrobe);

        const blueStrobe = new THREE.Mesh(strobeGeo, blueStrobeMat);
        blueStrobe.position.set(0.24, camY + 0.06, camZ + 0.08);
        rg.add(blueStrobe);

        const flashMat = new THREE.MeshBasicMaterial({
          map: flashTex,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0.0
        });
        const flashSprite = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), flashMat);
        flashSprite.position.set(0, camY + 0.06, camZ + 0.28);
        rg.add(flashSprite);

        this.scene.add(rg);
        this.radarPool.push({
          group: rg,
          carMesh,
          ledMat,
          flashMat,
          redStrobeMat,
          blueStrobeMat,
          lastSlot: -1
        });
      }

      this.radarSignPool = [];
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });
      for (let i = 0; i < 2; i++) {
        const sg = new THREE.Group();
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.4, 6), poleMat);
        leg.position.set(0, 1.7, 0);
        sg.add(leg);

        const plateMat = new THREE.MeshBasicMaterial({ map: this.radarSignTextures[RADAR_LIMITS_KMH[0]] });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 1.25), plateMat);
        face.position.set(0, 3.35, 0.05);
        sg.add(face);

        const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.3, 0.06), signBackMat);
        back.position.set(0, 3.35, 0.01);
        sg.add(back);

        this.scene.add(sg);
        this.radarSignPool.push({ group: sg, plateMat, lastSlot: -1 });
      }
    }

    initShoulderHazards() {
      this.hazardPool = [];
      const coneGeo = new THREE.ConeGeometry(0.18, 0.52, 8);
      coneGeo.translate(0, 0.26, 0);
      const coneBaseGeo = new THREE.BoxGeometry(0.36, 0.05, 0.36);
      coneBaseGeo.translate(0, 0.025, 0);
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
      const coneStripMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.8 });
      const stripGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.12, 8);
      stripGeo.translate(0, 0.30, 0);

      for (let i = 0; i < 2; i++) {
        const hg = new THREE.Group();
        const isSuv = i % 2 === 1;
        let carMesh = null;
        if (root.HighwayVehicles && root.HighwayVehicles.createVehicleMesh) {
          carMesh = root.HighwayVehicles.createVehicleMesh({
            archetype: isSuv ? 'suv' : 'sedan',
            color: isSuv ? 0x991b1b : 0x475569,
            castShadow: false
          });
          carMesh.group.rotation.y = 0.05;
          carMesh.setHeadlights(0.15);
          hg.add(carMesh.group);
        }

        for (let c = 0; c < 3; c++) {
          const cg = new THREE.Group();
          cg.position.set(-0.35 + c * 0.12, 0, 5.2 + c * 5.2);
          cg.add(new THREE.Mesh(coneGeo, coneMat));
          cg.add(new THREE.Mesh(stripGeo, coneStripMat));
          cg.add(new THREE.Mesh(coneBaseGeo, coneBaseMat));
          hg.add(cg);
        }

        this.scene.add(hg);
        this.hazardPool.push({ group: hg, carMesh });
      }
    }

    makeChevronTexture(dir) {
      const { canvas: c, ctx } = createSafeCanvas(128, 128);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, 118, 118);

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 22;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      if (dir > 0) {
        ctx.moveTo(42, 24);
        ctx.lineTo(88, 64);
        ctx.lineTo(42, 104);
      } else {
        ctx.moveTo(86, 24);
        ctx.lineTo(40, 64);
        ctx.lineTo(86, 104);
      }
      ctx.stroke();

      return makeCanvasTexture(c, 2, false);
    }

    initCurveChevrons() {
      this.chevronStep = 28;
      this.chevronTexRight = this.makeChevronTexture(1);
      this.chevronTexLeft = this.makeChevronTexture(-1);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.5 });
      const backMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
      const postGeo = new THREE.CylinderGeometry(0.045, 0.055, 2.05, 6);
      postGeo.translate(0, 1.02, 0);
      const faceGeo = new THREE.PlaneGeometry(1.05, 1.05);
      const backGeo = new THREE.BoxGeometry(1.08, 1.08, 0.05);

      this.chevronPool = [];
      for (let i = 0; i < 20; i++) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(postGeo, postMat));
        const mat = new THREE.MeshBasicMaterial({ map: this.chevronTexRight });
        const face = new THREE.Mesh(faceGeo, mat);
        face.position.set(0, 1.85, 0.035);
        g.add(face);
        const back = new THREE.Mesh(backGeo, backMat);
        back.position.set(0, 1.85, 0);
        g.add(back);
        g.visible = false;
        this.scene.add(g);
        this.chevronPool.push({ group: g, mat, lastDir: 1 });
      }
    }

    initInterchangeProps() {
      // 1. Dynamic Overhead Green Exit Gantry
      const { canvas: egc, ctx: egctx } = createSafeCanvas(640, 224);
      this.exitGantryCanvas = egc;
      this.exitGantryCtx = egctx;
      this.exitGantryTex = makeCanvasTexture(egc, (this.gfx && this.gfx.anisotropy) || 2, false);
      const egBuilt = this._buildGantryMesh(24.6, 10.4, 3.3, this.exitGantryTex);
      egBuilt.group.visible = false;
      this.scene.add(egBuilt.group);
      this.exitGantry = egBuilt;

      // 2. INTERSTATE 101 On-Ramp Gantry (on ramp_out)
      this.interstateGantryTex = this.makeSignCanvasTexture(
        'INTERSTATE 101 ↗',
        'EXPRESSWAY MERGE AHEAD',
        '#0d5b38',
        '#ffffff',
        '#ffffff'
      );
      const igBuilt = this._buildGantryMesh(18.6, 8.2, 2.8, this.interstateGantryTex);
      igBuilt.group.visible = false;
      this.scene.add(igBuilt.group);
      this.interstateGantry = igBuilt;

      // 3. Roadside Exit Countdown & Gore Signs (EXIT ↗)
      const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.6 });
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
      this.exitGoreTex = this.makeSignCanvasTexture('EXIT ↗', 'KEEP RIGHT', '#0d5b38', '#ffffff', '#ffffff');
      this.exit250Tex = this.makeSignCanvasTexture('EXIT 250M ↗', 'RIGHT LANE EXIT', '#0d5b38', '#ffffff', '#ffffff');

      this.exitSignPool = [];
      for (let i = 0; i < 3; i++) {
        const sg = new THREE.Group();
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.6, 6), steelMat);
        leg.position.set(0, 1.8, 0);
        sg.add(leg);
        const mat = new THREE.MeshBasicMaterial({ map: i === 2 ? this.exitGoreTex : this.exit250Tex });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), mat);
        face.position.set(0, 3.45, 0.05);
        sg.add(face);
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.4, 0.06), signBackMat);
        back.position.set(0, 3.45, 0.01);
        sg.add(back);
        sg.visible = false;
        this.scene.add(sg);
        this.exitSignPool.push({ group: sg, mat });
      }

      // 4. Diverging 3D Off-Ramp & Incoming On-Ramp Ribbons (visible when staying on highway)
      this.divergingRampGroup = this._buildCurvedRampGroup(1, 0x383e47);
      this.divergingRampGroup.visible = false;
      this.scene.add(this.divergingRampGroup);

      this.incomingRampGroup = this._buildCurvedRampGroup(-1, 0x383e47);
      this.incomingRampGroup.visible = false;
      this.scene.add(this.incomingRampGroup);

      // Gore attenuator barrels at exitS + 18
      this.goreNoseGroup = new THREE.Group();
      const barrelMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
      const capMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
      const barrelGeo = new THREE.CylinderGeometry(0.42, 0.44, 0.95, 10);
      barrelGeo.translate(0, 0.48, 0);
      const capGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.14, 10);
      capGeo.translate(0, 0.92, 0);
      const barrelOffsets = [[0, 0], [-0.45, -1.3], [0.45, -1.3], [0, -2.5]];
      for (let i = 0; i < barrelOffsets.length; i++) {
        const bg = new THREE.Group();
        bg.position.set(barrelOffsets[i][0], 0, barrelOffsets[i][1]);
        bg.add(new THREE.Mesh(barrelGeo, barrelMat));
        bg.add(new THREE.Mesh(capGeo, capMat));
        this.goreNoseGroup.add(bg);
      }
      this.goreNoseGroup.visible = false;
      this.scene.add(this.goreNoseGroup);

      // 5. Straight Highway Continuation Stub (shown to the left when taking an off-ramp)
      this.highwayBypassGroup = new THREE.Group();
      const stubDeck = new THREE.Mesh(
        new THREE.PlaneGeometry(20, 220),
        new THREE.MeshStandardMaterial({ map: this.mainRoadTex, roughness: 0.85 })
      );
      stubDeck.rotation.x = -Math.PI * 0.5;
      stubDeck.position.set(0, 0.02, -110);
      this.highwayBypassGroup.add(stubDeck);
      this.highwayBypassGroup.visible = false;
      this.scene.add(this.highwayBypassGroup);

      // 6. Concrete Sound Walls near Interchanges (pool of 4 segments of 72m)
      const wallMat = new THREE.MeshStandardMaterial({
        map: this.medianTex,
        color: 0x9ca3af,
        roughness: 0.9,
        metalness: 0.05
      });
      const wallGeo = new THREE.BoxGeometry(0.45, 3.4, 72);
      wallGeo.translate(0, 1.7, 0);
      this.soundWallPool = [];
      for (let i = 0; i < 4; i++) {
        const wm = new THREE.Mesh(wallGeo, wallMat);
        wm.visible = false;
        this.scene.add(wm);
        this.soundWallPool.push(wm);
      }
    }

    _buildCurvedRampGroup(dirSign, asphaltHex) {
      // dirSign === 1: off-ramp peeling right (+X) and forward (-Z)
      // dirSign === -1: on-ramp sweeping in from right (+X) backward (+Z) into merge lane
      const g = new THREE.Group();
      const segs = 22;
      const len = 185;
      const width = 6.2;
      const pos = [];
      const uvs = [];
      const idx = [];
      const wallPos = [];
      const wallIdx = [];

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const dist = t * len;
        const curveAngle = t * t * 0.65;
        const cx = Math.pow(t, 1.85) * 44;
        const cz = dirSign > 0 ? -dist * 0.92 : dist * 0.92;
        const cy = -Math.pow(t, 1.4) * 3.8;
        const nx = Math.cos(curveAngle);
        const nz = dirSign > 0 ? Math.sin(curveAngle) : -Math.sin(curveAngle);

        pos.push(cx - nx * width * 0.5, cy, cz - nz * width * 0.5);
        pos.push(cx + nx * width * 0.5, cy, cz + nz * width * 0.5);
        uvs.push(0, t * 8, 1, t * 8);

        wallPos.push(cx + nx * (width * 0.5 + 0.15), cy, cz + nz * (width * 0.5 + 0.15));
        wallPos.push(cx + nx * (width * 0.5 + 0.15), cy + 1.15, cz + nz * (width * 0.5 + 0.15));

        if (i < segs) {
          const b = i * 2;
          if (dirSign > 0) {
            idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            wallIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          } else {
            idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
            wallIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: asphaltHex, roughness: 0.85, side: THREE.DoubleSide });
      g.add(new THREE.Mesh(geo, mat));

      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
      wGeo.setIndex(wallIdx);
      wGeo.computeVertexNormals();
      const wMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, side: THREE.DoubleSide });
      g.add(new THREE.Mesh(wGeo, wMat));
      return g;
    }

    _updateExitGantryTexture(slot, cityName, distMeters) {
      const rounded = Math.max(0, Math.round(distMeters / 50) * 50);
      const key = slot + ':' + cityName + ':' + rounded;
      if (this._lastExitGantryKey === key) return;
      this._lastExitGantryKey = key;

      const ctx = this.exitGantryCtx;
      ctx.fillStyle = '#0d5b38';
      ctx.fillRect(0, 0, 640, 224);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, 620, 204);

      ctx.fillStyle = '#facc15';
      ctx.fillRect(22, 22, 162, 46);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('EXIT ' + (slot + 1), 103, 55);

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.font = 'bold 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(cityName.toUpperCase(), 205, 62);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const distText = rounded <= 50 ? 'EXIT NOW  ↗' : 'KEEP RIGHT  ' + rounded + ' M  ↗';
      ctx.fillText(distText, 320, 152);

      this.exitGantryTex.needsUpdate = true;
    }

    initSkylineAndCityDistricts() {
      // 1. Distant 3D City Skyline Cluster
      this.skylineGroup = new THREE.Group();
      this.skylineTowers = [];
      this.skylineStrobes = [];
      this.skylineLandmarks = {};

      const towerMats = this.buildingTextures.map(
        (tex) =>
          new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.35,
            metalness: 0.45,
            emissive: new THREE.Color(0x0b1628),
            emissiveMap: tex,
            emissiveIntensity: 0.55
          })
      );
      this.skylineTowerMats = towerMats;
      const spireMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.8 });
      this.strobeMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });

      for (let i = 0; i < 20; i++) {
        const w = 14 + hash01(i * 3.1 + 1) * 16;
        const d = 14 + hash01(i * 4.7 + 2) * 16;
        const h = 44 + hash01(i * 6.3 + 3) * 96;
        const mat = towerMats[i % towerMats.length];
        const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        const dx = 62 + (i % 4) * 34 + hash01(i * 5.1) * 20;
        const dz = -190 + i * 24 + (hash01(i * 2.3) - 0.5) * 18;
        bldg.position.set(dx, h * 0.5 - 6, dz);
        this.skylineGroup.add(bldg);

        let spire = null;
        let strobe = null;
        if (i % 2 === 0 || h > 95) {
          const spH = 14 + hash01(i * 9.1) * 22;
          spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.65, spH, 6), spireMat);
          spire.position.set(dx, h - 6 + spH * 0.5, dz);
          this.skylineGroup.add(spire);

          strobe = new THREE.Mesh(new THREE.SphereGeometry(0.95, 6, 6), this.strobeMat);
          strobe.position.set(dx, h - 6 + spH + 0.5, dz);
          this.skylineGroup.add(strobe);
          this.skylineStrobes.push(strobe);
        }
        this.skylineTowers.push({ bldg, spire, strobe, baseH: h, baseDx: dx, baseDz: dz });
      }

      // City-specific Skyline Landmarks attached to skylineGroup:
      // A) Bayview Suspension Bridge Towers
      const bridgeGrp = new THREE.Group();
      const bayPylonMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.5 });
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      [-32, 85].forEach((pz) => {
        const tL = new THREE.Mesh(new THREE.BoxGeometry(3.2, 68, 3.2), bayPylonMat);
        tL.position.set(82, 28, pz);
        const tR = new THREE.Mesh(new THREE.BoxGeometry(3.2, 68, 3.2), bayPylonMat);
        tR.position.set(106, 28, pz);
        const cross = new THREE.Mesh(new THREE.BoxGeometry(28, 3.0, 2.6), bayPylonMat);
        cross.position.set(94, 52, pz);
        const bcn = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 8), beaconMat);
        bcn.position.set(94, 63, pz);
        bridgeGrp.add(tL, tR, cross, bcn);
      });
      this.skylineGroup.add(bridgeGrp);
      this.skylineLandmarks.bay = bridgeGrp;

      // B) Neon Harbor Cranes & Monorail Arch & Neon Billboards
      const neonGrp = new THREE.Group();
      const craneMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4, metalness: 0.6 });
      const magentaMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
      const cyanMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      for (let c = 0; c < 3; c++) {
        const mast = new THREE.Mesh(new THREE.BoxGeometry(2.4, 54, 2.4), craneMat);
        mast.position.set(78 + c * 22, 22, -60 + c * 68);
        const boom = new THREE.Mesh(new THREE.BoxGeometry(34, 2.0, 2.0), craneMat);
        boom.position.set(66 + c * 22, 46, -60 + c * 68);
        boom.rotation.z = 0.25;
        const glowBar = new THREE.Mesh(new THREE.BoxGeometry(16, 4.5, 0.8), c % 2 === 0 ? magentaMat : cyanMat);
        glowBar.position.set(70 + c * 18, 32, -30 + c * 52);
        neonGrp.add(mast, boom, glowBar);
      }
      this.skylineGroup.add(neonGrp);
      this.skylineLandmarks.neon = neonGrp;

      // C) Gold Coast Mesa Red-Rock Cliffs & Stadium Floodlights
      const mesaGrp = new THREE.Group();
      const mesaMat = new THREE.MeshLambertMaterial({ color: 0xb45309 });
      for (let m = 0; m < 4; m++) {
        const cliff = new THREE.Mesh(new THREE.CylinderGeometry(28 + m * 6, 42 + m * 8, 52 + m * 10, 7), mesaMat);
        cliff.position.set(145 + (m % 2) * 28, 18, -140 + m * 92);
        mesaGrp.add(cliff);
      }
      const floodMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      [-40, 40].forEach((fz) => {
        const stPole = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.4, 48, 6), spireMat);
        stPole.position.set(74, 20, fz);
        const stHead = new THREE.Mesh(new THREE.BoxGeometry(10, 4.5, 2.0), floodMat);
        stHead.position.set(74, 44, fz);
        mesaGrp.add(stPole, stHead);
      });
      this.skylineGroup.add(mesaGrp);
      this.skylineLandmarks.mesa = mesaGrp;

      // D) Northport Oaks Clock/Observation Tower
      const alpineGrp = new THREE.Group();
      const timberMat = new THREE.MeshStandardMaterial({ color: 0x785032, roughness: 0.75 });
      const obsShaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.8, 84, 12), timberMat);
      obsShaft.position.set(76, 38, 10);
      const obsDeck = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 8.5, 7, 16), spireMat);
      obsDeck.position.set(76, 76, 10);
      const clockRing = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
      clockRing.position.set(76, 78, 10);
      const obsNeedle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.4, 28, 8), spireMat);
      obsNeedle.position.set(76, 94, 10);
      alpineGrp.add(obsShaft, obsDeck, clockRing, obsNeedle);
      this.skylineGroup.add(alpineGrp);
      this.skylineLandmarks.alpine = alpineGrp;

      this.skylineGroup.visible = false;
      this.scene.add(this.skylineGroup);

      // 2. Urban Boulevard Building Pool (26 buildings lining both left & right sidewalks in city)
      this.urbanStep = 44;
      this.urbanBuildingPool = [];
      const storefrontColors = [0x38bdf8, 0xf472b6, 0xfbbf24, 0x34d399, 0x60a5fa];
      this.storefrontMats = storefrontColors.map((col) => new THREE.MeshBasicMaterial({ color: col }));
      for (let i = 0; i < 26; i++) {
        const bg = new THREE.Group();
        const w = 13 + hash01(i * 4.3 + 2) * 9;
        const d = 14 + hash01(i * 5.7 + 4) * 12;
        const h = 24 + hash01(i * 8.1 + 1) * 58;
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), towerMats[i % towerMats.length]);
        body.position.set(0, h * 0.5, 0);
        bg.add(body);

        // Ground-floor illuminated storefront & neon sign band
        const sfMat = this.storefrontMats[i % this.storefrontMats.length];
        const storefront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 3.6, d + 0.3), sfMat);
        storefront.position.set(0, 2.0, 0);
        bg.add(storefront);

        const signBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.9, d + 0.5), sfMat);
        signBand.position.set(0, 5.1, 0);
        bg.add(signBand);

        bg.visible = false;
        this.scene.add(bg);
        this.urbanBuildingPool.push({ group: bg, body, storefront, signBand, lastSlot: -1 });
      }

      // 3. Cross-Street Intersections & Overhead Traffic Light Gantries (every ~280m in city)
      const { canvas: cwC, ctx: cwCtx } = createSafeCanvas(256, 64);
      cwCtx.fillStyle = 'rgba(0,0,0,0)';
      cwCtx.clearRect(0, 0, 256, 64);
      cwCtx.fillStyle = '#f8fafc';
      for (let x = 8; x < 252; x += 28) {
        cwCtx.fillRect(x, 6, 15, 52);
      }
      const cwTex = makeCanvasTexture(cwC, 2, false);
      const cwMat = new THREE.MeshBasicMaterial({ map: cwTex, transparent: true, depthWrite: false });
      const crossAsphaltMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, roughness: 0.85 });
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 });
      const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });

      this.crossStreetPool = [];
      for (let i = 0; i < 3; i++) {
        const cg = new THREE.Group();
        const crossDeck = new THREE.Mesh(new THREE.PlaneGeometry(86, 13.5), crossAsphaltMat);
        crossDeck.rotation.x = -Math.PI * 0.5;
        crossDeck.position.set(0, 0.04, 0);
        cg.add(crossDeck);

        const cwFront = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 2.8), cwMat);
        cwFront.rotation.x = -Math.PI * 0.5;
        cwFront.position.set(0.3, 0.055, -8.2);
        cg.add(cwFront);

        const cwBack = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 2.8), cwMat);
        cwBack.rotation.x = -Math.PI * 0.5;
        cwBack.position.set(0.3, 0.055, 8.2);
        cg.add(cwBack);

        // Dual-arm overhead traffic signal gantry
        const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.8, 8), poleMat);
        pL.position.set(-8.6, 3.4, -7.2);
        const pR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.8, 8), poleMat);
        pR.position.set(9.2, 3.4, -7.2);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.22, 0.22), poleMat);
        arm.position.set(0.3, 6.6, -7.2);
        cg.add(pL, pR, arm);

        const greenMats = [];
        const amberMats = [];
        [-4.2, 0.2, 4.4].forEach((lx) => {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 0.45), housingMat);
          box.position.set(lx, 6.0, -7.05);
          cg.add(box);
          const gMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
          const gLight = new THREE.Mesh(new THREE.CircleGeometry(0.16, 10), gMat);
          gLight.position.set(lx, 5.65, -6.81);
          cg.add(gLight);
          greenMats.push(gMat);

          const aMat = new THREE.MeshBasicMaterial({ color: 0x451a03 });
          const aLight = new THREE.Mesh(new THREE.CircleGeometry(0.16, 10), aMat);
          aLight.position.set(lx, 6.02, -6.81);
          cg.add(aLight);
          amberMats.push(aMat);
        });

        cg.visible = false;
        this.scene.add(cg);
        this.crossStreetPool.push({ group: cg, greenMats, amberMats });
      }

      // 4. Overhead Glass & Steel Skybridges spanning across urban boulevard
      const sbGlassMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        roughness: 0.18,
        metalness: 0.65,
        transparent: true,
        opacity: 0.72
      });
      const sbSteelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.75 });
      this.skybridgePool = [];
      for (let i = 0; i < 3; i++) {
        const sb = new THREE.Group();
        const span = new THREE.Mesh(new THREE.BoxGeometry(36, 3.6, 5.2), sbGlassMat);
        span.position.set(0.3, 11.2, 0);
        const frameTop = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.45, 5.5), sbSteelMat);
        frameTop.position.set(0.3, 13.1, 0);
        const frameBot = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.55, 5.5), sbSteelMat);
        frameBot.position.set(0.3, 9.2, 0);
        const pierL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 10.5, 2.2), sbSteelMat);
        pierL.position.set(-15.5, 5.2, 0);
        const pierR = new THREE.Mesh(new THREE.BoxGeometry(1.6, 10.5, 2.2), sbSteelMat);
        pierR.position.set(16.1, 5.2, 0);
        sb.add(span, frameTop, frameBot, pierL, pierR);
        sb.visible = false;
        this.scene.add(sb);
        this.skybridgePool.push(sb);
      }

      // 5. Elevated Monorail Arch (featured in Neon Harbor city boulevard)
      this.monorailGroup = new THREE.Group();
      const monoBeam = new THREE.Mesh(new THREE.BoxGeometry(28, 1.4, 2.2), sbSteelMat);
      monoBeam.position.set(0.3, 9.4, 0);
      const monoGlow = new THREE.Mesh(new THREE.BoxGeometry(27.8, 0.28, 2.3), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      monoGlow.position.set(0.3, 8.75, 0);
      const mPierL = new THREE.Mesh(new THREE.BoxGeometry(1.3, 9.5, 1.6), sbSteelMat);
      mPierL.position.set(-12.5, 4.75, 0);
      const mPierR = new THREE.Mesh(new THREE.BoxGeometry(1.3, 9.5, 1.6), sbSteelMat);
      mPierR.position.set(13.1, 4.75, 0);
      this.monorailGroup.add(monoBeam, monoGlow, mPierL, mPierR);
      this.monorailGroup.visible = false;
      this.scene.add(this.monorailGroup);
    }

    initHighwayLandmarks() {
      const concreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, metalness: 0.05 });
      const darkConcMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });

      // 1. Concrete Highway Overpass Bridges (pool of 2)
      this.overpassPool = [];
      for (let i = 0; i < 2; i++) {
        const og = new THREE.Group();
        const deck = new THREE.Mesh(new THREE.BoxGeometry(62, 1.6, 11.5), concreteMat);
        deck.position.set(-7.5, 7.6, 0);
        const parapetA = new THREE.Mesh(new THREE.BoxGeometry(62, 1.1, 0.45), darkConcMat);
        parapetA.position.set(-7.5, 8.9, -5.5);
        const parapetB = new THREE.Mesh(new THREE.BoxGeometry(62, 1.1, 0.45), darkConcMat);
        parapetB.position.set(-7.5, 8.9, 5.5);
        const pierL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7.6, 2.2), darkConcMat);
        pierL.position.set(-28.0, 3.8, 0);
        const pierM = new THREE.Mesh(new THREE.BoxGeometry(1.1, 7.6, 2.0), darkConcMat);
        pierM.position.set(-10.0, 3.8, 0);
        const pierR = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7.6, 2.2), darkConcMat);
        pierR.position.set(14.5, 3.8, 0);
        og.add(deck, parapetA, parapetB, pierL, pierM, pierR);
        og.visible = false;
        this.scene.add(og);
        this.overpassPool.push(og);
      }

      // 2. Lit Cut-and-Cover Tunnel Portals & Ceiling Strips (pool of 2)
      const tunWallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.86, side: THREE.DoubleSide });
      const tunRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9, side: THREE.DoubleSide });
      const tunLightMat = new THREE.MeshBasicMaterial({ color: 0xffedd5 });
      this.tunnelPool = [];
      for (let i = 0; i < 2; i++) {
        const tg = new THREE.Group();
        // Segment mesh scaled dynamically to tunnel length in updateProps
        const roof = new THREE.Mesh(new THREE.BoxGeometry(40, 1.1, 1), tunRoofMat);
        roof.position.set(-7.5, 6.8, -0.5);
        const wallL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7.2, 1), tunWallMat);
        wallL.position.set(-27.0, 3.6, -0.5);
        const wallR = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7.2, 1), tunWallMat);
        wallR.position.set(12.0, 3.6, -0.5);
        const portalArch = new THREE.Mesh(new THREE.BoxGeometry(41.5, 2.4, 2.4), concreteMat);
        portalArch.position.set(-7.5, 7.4, 0);
        const lightStripL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 1), tunLightMat);
        lightStripL.position.set(-2.5, 6.18, -0.5);
        const lightStripR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 1), tunLightMat);
        lightStripR.position.set(4.5, 6.18, -0.5);
        tg.add(roof, wallL, wallR, portalArch, lightStripL, lightStripR);
        tg.visible = false;
        this.scene.add(tg);
        this.tunnelPool.push({ group: tg, roof, wallL, wallR, portalArch, lightStripL, lightStripR });
      }

      // 3. Roadside Rest Area / Gas Station with Glowing Canopy
      const restGrp = new THREE.Group();
      const pad = new THREE.Mesh(new THREE.BoxGeometry(24, 0.25, 58), darkConcMat);
      pad.position.set(0, 0.02, 0);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(13, 0.9, 22), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
      canopy.position.set(-2, 5.2, 0);
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.55, 22.2), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      fascia.position.set(-2, 5.3, 0);
      [-8, 0, 8].forEach((pz) => {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.2, 0.55), concreteMat);
        col.position.set(-2, 2.6, pz);
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.7), new THREE.MeshStandardMaterial({ color: 0xef4444 }));
        pump.position.set(-2, 0.75, pz + 2.2);
        restGrp.add(col, pump);
      });
      const store = new THREE.Mesh(new THREE.BoxGeometry(9.5, 4.4, 18), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 }));
      store.position.set(7.2, 2.2, -2);
      const storeWin = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      storeWin.rotation.y = -Math.PI * 0.5;
      storeWin.position.set(2.4, 2.1, -2);
      restGrp.add(pad, canopy, fascia, store, storeWin);
      restGrp.visible = false;
      this.scene.add(restGrp);
      this.restAreaGroup = restGrp;

      // 4. Spinning Distant Wind Turbines (pool of 6)
      this.turbinePool = [];
      const turbMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
      const bladeGeo = new THREE.BoxGeometry(0.7, 13.5, 0.18);
      bladeGeo.translate(0, 6.75, 0);
      for (let i = 0; i < 6; i++) {
        const tg = new THREE.Group();
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.95, 34, 8), turbMat);
        mast.position.set(0, 17, 0);
        const nacelle = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 3.2), turbMat);
        nacelle.position.set(0, 34, 0.4);
        const hub = new THREE.Group();
        hub.position.set(0, 34, 2.1);
        for (let b = 0; b < 3; b++) {
          const bl = new THREE.Mesh(bladeGeo, turbMat);
          bl.rotation.z = (b * Math.PI * 2) / 3;
          hub.add(bl);
        }
        tg.add(mast, nacelle, hub);
        tg.visible = false;
        this.scene.add(tg);
        this.turbinePool.push({ group: tg, hub });
      }

      // 5. Commercial Billboards (pool of 3)
      const adLegends = [
        ['VOLT PLAID GT', '0-100 IN 1.9S • ZERO EMISSIONS', '#0f172a', '#38bdf8', '#f8fafc'],
        ['APEX FUEL 98', 'HIGH OCTANE PERFORMANCE', '#7c2d12', '#fbbf24', '#ffffff'],
        ['SILVIA S-SPEC', 'TWIN-TURBO STREET EDITION', '#3b0764', '#e879f9', '#ffffff']
      ];
      this.billboardTex = adLegends.map((l) => this.makeSignCanvasTexture(l[0], l[1], l[2], l[3], l[4]));
      this.billboardPool = [];
      const bLegMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.6 });
      for (let i = 0; i < 3; i++) {
        const bg = new THREE.Group();
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 7.2, 8), bLegMat);
        post.position.set(0, 3.6, 0);
        const bMat = new THREE.MeshBasicMaterial({ map: this.billboardTex[i % this.billboardTex.length] });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 4.5), bMat);
        face.position.set(0, 8.6, 0.16);
        const back = new THREE.Mesh(new THREE.BoxGeometry(11.7, 4.7, 0.25), bLegMat);
        back.position.set(0, 8.6, 0);
        bg.add(post, face, back);
        bg.visible = false;
        this.scene.add(bg);
        this.billboardPool.push({ group: bg, bMat });
      }
    }

    initFoliage() {
      const fMult = this.gfx && this.gfx.foliageMult !== undefined ? this.gfx.foliageMult : 0.75;
      this.treeStep = 22;
      this.treeSlots = 40;
      this.treesPerSlot = Math.max(1, Math.round(3 * fMult));
      this.treeTotal = this.treeSlots * this.treesPerSlot;

      const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4d3a2b });
      // 1. Conifer Pines
      const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6);
      pineTrunkGeo.translate(0, 1.6, 0);
      this.pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, this.treeTotal);
      this.pineTrunks.frustumCulled = false;
      this.scene.add(this.pineTrunks);

      const pineCrownGeo = new THREE.ConeGeometry(2.1, 5.8, 7);
      pineCrownGeo.translate(0, 5.2, 0);
      this.crownMat = new THREE.MeshLambertMaterial({ color: 0x355e3b });
      this.pineCrowns = new THREE.InstancedMesh(pineCrownGeo, this.crownMat, this.treeTotal);
      this.pineCrowns.frustumCulled = false;
      this.scene.add(this.pineCrowns);

      // 2. Coastal / Sunbelt Palms
      const palmCount = Math.max(8, Math.round(this.treeTotal * 0.45));
      this.palmTotal = palmCount;
      const palmTrunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 6.4, 6);
      palmTrunkGeo.translate(0, 3.2, 0);
      this.palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b5344 }), palmCount);
      this.palmTrunks.frustumCulled = false;
      this.scene.add(this.palmTrunks);

      const palmHeadGeo = new THREE.ConeGeometry(2.6, 1.4, 6);
      palmHeadGeo.rotateX(Math.PI);
      palmHeadGeo.translate(0, 6.3, 0);
      this.palmCrownMat = new THREE.MeshLambertMaterial({ color: 0x4d7c38 });
      this.palmCrowns = new THREE.InstancedMesh(palmHeadGeo, this.palmCrownMat, palmCount);
      this.palmCrowns.frustumCulled = false;
      this.scene.add(this.palmCrowns);

      // 3. Deciduous Trees & Shrubs
      const decCount = Math.max(8, Math.round(this.treeTotal * 0.45));
      this.decTotal = decCount;
      this.decTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, decCount);
      this.decTrunks.frustumCulled = false;
      this.scene.add(this.decTrunks);

      const decCrownGeo = new THREE.DodecahedronGeometry(2.2, 0);
      decCrownGeo.translate(0, 4.6, 0);
      this.decCrownMat = new THREE.MeshLambertMaterial({ color: 0x4a7838 });
      this.decCrowns = new THREE.InstancedMesh(decCrownGeo, this.decCrownMat, decCount);
      this.decCrowns.frustumCulled = false;
      this.scene.add(this.decCrowns);

      const shrubGeo = new THREE.DodecahedronGeometry(0.95, 0);
      shrubGeo.translate(0, 0.55, 0);
      this.shrubMesh = new THREE.InstancedMesh(shrubGeo, this.decCrownMat, decCount);
      this.shrubMesh.frustumCulled = false;
      this.scene.add(this.shrubMesh);
    }

    initPrecipitation() {
      const tier = (this.gfx && this.gfx.tier) || 'HIGH';
      const isLow = tier === 'LOW' || tier === 'I5_FAST';

      this.rainCount = isLow ? 220 : 480;
      this.rainPositions = new Float32Array(this.rainCount * 6);
      this.rainSeeds = new Float32Array(this.rainCount * 3);
      for (let i = 0; i < this.rainCount; i++) {
        this.rainSeeds[i * 3] = (hash01(i * 1.73 + 1) - 0.5) * 44;
        this.rainSeeds[i * 3 + 1] = hash01(i * 2.41 + 2) * 15;
        this.rainSeeds[i * 3 + 2] = -44 + hash01(i * 3.17 + 3) * 54;
      }
      const rainGeo = new THREE.BufferGeometry();
      rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
      const rainMat = new THREE.LineBasicMaterial({
        color: 0xcbe0f5,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
      this.rainLines.frustumCulled = false;
      this.rainLines.visible = false;
      this.scene.add(this.rainLines);

      const { canvas: flakeCanvas, ctx: fctx } = createSafeCanvas(32, 32);
      const fgrad = fctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      fgrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      fgrad.addColorStop(0.5, 'rgba(240, 248, 255, 0.7)');
      fgrad.addColorStop(1.0, 'rgba(240, 248, 255, 0.0)');
      fctx.fillStyle = fgrad;
      fctx.fillRect(0, 0, 32, 32);
      const flakeTex = new THREE.CanvasTexture(flakeCanvas);

      this.snowCount = isLow ? 260 : 560;
      this.snowPositions = new Float32Array(this.snowCount * 3);
      for (let i = 0; i < this.snowCount; i++) {
        this.snowPositions[i * 3] = (hash01(i * 4.19 + 5) - 0.5) * 48;
        this.snowPositions[i * 3 + 1] = hash01(i * 5.03 + 6) * 14;
        this.snowPositions[i * 3 + 2] = -46 + hash01(i * 6.11 + 7) * 56;
      }
      const snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
      const snowMat = new THREE.PointsMaterial({
        map: flakeTex,
        size: 0.28,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      this.snowPoints = new THREE.Points(snowGeo, snowMat);
      this.snowPoints.frustumCulled = false;
      this.snowPoints.visible = false;
      this.scene.add(this.snowPoints);
    }

    updatePrecipitation(dt, playerSpeedMs) {
      const preset = WEATHER_PRESETS[this.lightingIndex];
      const spd = Math.max(0, playerSpeedMs || 0);

      if (this.rainLines) {
        const zInfo = this.getZoneInfo(this.s0);
        const showRain = preset.precip === 'rain' && !(zInfo && zInfo.inTunnel);
        this.rainLines.visible = showRain;
        if (showRain) {
          const streakZ = Math.min(1.85, 0.22 + spd * 0.032);
          const pos = this.rainPositions;
          const seeds = this.rainSeeds;
          for (let i = 0; i < this.rainCount; i++) {
            const sIdx = i * 3;
            let x = seeds[sIdx];
            let y = seeds[sIdx + 1] - 26 * dt;
            let z = seeds[sIdx + 2] + spd * dt;
            if (y < 0) y += 15;
            if (z > 10) z -= 54;
            seeds[sIdx + 1] = y;
            seeds[sIdx + 2] = z;

            const pIdx = i * 6;
            pos[pIdx] = x;
            pos[pIdx + 1] = y;
            pos[pIdx + 2] = z;
            pos[pIdx + 3] = x - 0.08;
            pos[pIdx + 4] = y - 0.92;
            pos[pIdx + 5] = z - streakZ;
          }
          this.rainLines.geometry.attributes.position.needsUpdate = true;
        }
      }

      if (this.snowPoints) {
        const zInfo = this.getZoneInfo(this.s0);
        const showSnow = preset.precip === 'snow' && !(zInfo && zInfo.inTunnel);
        this.snowPoints.visible = showSnow;
        if (showSnow) {
          const t = this.skyUniforms.uTime.value;
          const pos = this.snowPositions;
          for (let i = 0; i < this.snowCount; i++) {
            const idx = i * 3;
            let x = pos[idx] + Math.sin(t * 1.4 + i) * 1.3 * dt;
            let y = pos[idx + 1] - 3.6 * dt;
            let z = pos[idx + 2] + spd * dt;
            if (x > 24) x -= 48;
            else if (x < -24) x += 48;
            if (y < 0) y += 14;
            if (z > 10) z -= 56;
            pos[idx] = x;
            pos[idx + 1] = y;
            pos[idx + 2] = z;
          }
          this.snowPoints.geometry.attributes.position.needsUpdate = true;
        }
      }
    }

    initOncomingTraffic() {
      this.oncomingCars = [];
      if (!root.HighwayVehicles) return;
      const types = ['sedan', 'hatchback', 'semi', 'suv', 'van', 'bus', 'pickup', 'taxi'];
      for (let i = 0; i < types.length; i++) {
        const meshObj = root.HighwayVehicles.createVehicleMesh({
          archetype: types[i],
          castShadow: false
        });
        meshObj.setHeadlights(0.45);
        this.scene.add(meshObj.group);
        this.oncomingCars.push({
          s: 60 + i * 78,
          d: OPP_LANE_CENTERS[i % OPP_LANE_CENTERS.length],
          speed: 24 + (i % 4) * 3.2,
          meshObj
        });
      }
    }

    cycleLightingPreset() {
      const next = (this.lightingIndex + 1) % LIGHTING_PRESETS.length;
      this.applyLightingPreset(next);
      return LIGHTING_PRESETS[this.lightingIndex];
    }

    applyLightingPreset(index) {
      this.lightingIndex = ((index % WEATHER_PRESETS.length) + WEATHER_PRESETS.length) % WEATHER_PRESETS.length;
      const p = WEATHER_PRESETS[this.lightingIndex];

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

      if (this.skylineTowerMats) {
        for (let i = 0; i < this.skylineTowerMats.length; i++) {
          this.skylineTowerMats[i].emissiveIntensity = p.isNight ? 0.95 : 0.35;
        }
      }
      if (this.urbanBulbMat) {
        this.urbanBulbMat.color.setHex(p.isNight ? 0xffe6a6 : 0x64748b);
      }

      if (this.mainMat && this.oppMat) {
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
      }

      if (this.crownMat) this.crownMat.color.setHex(p.snowy ? 0xaec2cf : 0x355e3b);
      if (this.palmCrownMat) this.palmCrownMat.color.setHex(p.snowy ? 0x9bb5c7 : 0x4d7c38);
      if (this.decCrownMat) this.decCrownMat.color.setHex(p.snowy ? 0xb4c7d6 : 0x4a7838);

      for (let i = 0; i < this.oncomingCars.length; i++) {
        this.oncomingCars[i].meshObj.setHeadlights(Math.max(0.35, p.headlightStrength));
      }
    }

    getCurrentLightingPreset() {
      return WEATHER_PRESETS[this.lightingIndex];
    }

    updateFrameLUT(s0) {
      this.s0 = s0;
      const baseIdx = Math.floor(s0 / STEP);
      const startIdx = baseIdx - ROW_BEHIND;
      const startS = startIdx * STEP;
      this.lutStartS = startS;

      const h0 = this.getHeading(s0);
      const e0 = this.getElevation(s0);

      const anchorOffset = s0 - startS;
      const anchorRow = Math.floor(anchorOffset / STEP);

      let curX = 0;
      let curZ = 0;
      const anchorS = startS + anchorRow * STEP;
      const midBackYaw = this.getHeading((s0 + anchorS) * 0.5) - h0;
      const backDs = anchorS - s0;
      curX += Math.sin(midBackYaw) * backDs;
      curZ += -Math.cos(midBackYaw) * backDs;
      this.lutX[anchorRow] = curX;
      this.lutZ[anchorRow] = curZ;
      this.lutY[anchorRow] = this.getElevation(anchorS) - e0;
      this.lutYaw[anchorRow] = this.getHeading(anchorS) - h0;
      const bAnchor = this.getRoadBounds(anchorS);
      this.lutBank[anchorRow] = bAnchor ? bAnchor.bankAngle : 0;

      for (let i = anchorRow - 1; i >= 0; i--) {
        const sA = startS + (i + 1) * STEP;
        const sB = startS + i * STEP;
        const midYaw = this.getHeading((sA + sB) * 0.5) - h0;
        curX -= Math.sin(midYaw) * STEP;
        curZ -= -Math.cos(midYaw) * STEP;
        this.lutX[i] = curX;
        this.lutZ[i] = curZ;
        this.lutY[i] = this.getElevation(sB) - e0;
        this.lutYaw[i] = this.getHeading(sB) - h0;
        const rb = this.getRoadBounds(sB);
        this.lutBank[i] = rb ? rb.bankAngle : 0;
      }

      curX = this.lutX[anchorRow];
      curZ = this.lutZ[anchorRow];
      for (let i = anchorRow + 1; i < NUM_ROWS; i++) {
        const sA = startS + (i - 1) * STEP;
        const sB = startS + i * STEP;
        const midYaw = this.getHeading((sA + sB) * 0.5) - h0;
        curX += Math.sin(midYaw) * STEP;
        curZ += -Math.cos(midYaw) * STEP;
        this.lutX[i] = curX;
        this.lutZ[i] = curZ;
        this.lutY[i] = this.getElevation(sB) - e0;
        this.lutYaw[i] = this.getHeading(sB) - h0;
        const rb = this.getRoadBounds(sB);
        this.lutBank[i] = rb ? rb.bankAngle : 0;
      }

      return baseIdx;
    }

    /**
     * Project curvilinear (s, d, yOff) into local 3D scene space around player s0.
     */
    project(s, d, out, yOffset) {
      const target = out || this.projOut;
      const f = (s - this.lutStartS) / STEP;
      let i0 = Math.floor(f);
      let frac = f - i0;
      if (i0 < 0) {
        i0 = 0;
        frac = 0;
      } else if (i0 >= NUM_ROWS - 1) {
        i0 = NUM_ROWS - 2;
        frac = 1;
      }

      const cx = lerp(this.lutX[i0], this.lutX[i0 + 1], frac);
      const cy = lerp(this.lutY[i0], this.lutY[i0 + 1], frac);
      const cz = lerp(this.lutZ[i0], this.lutZ[i0 + 1], frac);
      const yaw = lerp(this.lutYaw[i0], this.lutYaw[i0 + 1], frac);
      const bank = lerp(this.lutBank[i0], this.lutBank[i0 + 1], frac);

      const rx = Math.cos(yaw);
      const rz = Math.sin(yaw);
      target.x = cx + rx * d;
      target.y = cy - d * bank + (yOffset || 0);
      target.z = cz + rz * d;
      target.yaw = yaw;
      target.pitch = Math.atan2(this.lutY[i0 + 1] - this.lutY[i0], STEP);
      target.bank = bank;
      return target;
    }

    updateRibbons(baseIdx) {
      const mainPos = this.mainStrip.pos;
      const oppPos = this.oppStrip.pos;
      const slipPos = this.slipLaneStrip.pos;
      const cityPos = this.cityRoadStrip.pos;
      const lSwPos = this.leftSidewalkStrip.pos;
      const rSwPos = this.rightSidewalkStrip.pos;
      const lViPos = this.leftViaductStrip.pos;
      const rViPos = this.rightViaductStrip.pos;
      const medPos = this.medianStrip.pos;
      const railPos = this.railStrip.pos;
      const waterPos = this.bayWaterStrip.pos;
      const rtPos = this.rightTerrainStrip.pos;
      const rtCol = this.rightTerrainStrip.cols;
      const ltPos = this.leftTerrainStrip.pos;
      const ltCol = this.leftTerrainStrip.cols;

      const medProf = this.medianProfile;
      const railProf = this.railProfile;
      const rtOff = this.rightTerrainOffsets;
      const ltOff = this.leftTerrainOffsets;
      const isSnowy = WEATHER_PRESETS[this.lightingIndex].snowy;

      for (let r = 0; r < NUM_ROWS; r++) {
        const sRow = this.lutStartS + r * STEP;
        const cx = this.lutX[r];
        const cy = this.lutY[r];
        const cz = this.lutZ[r];
        const yaw = this.lutYaw[r];
        const bank = this.lutBank[r];
        const rx = Math.cos(yaw);
        const rz = Math.sin(yaw);

        const zInfo = this.getZoneInfo(sRow);
        const bounds = this.getRoadBounds(sRow);
        const zone = zInfo.zone;
        const inHighway = zone === 'highway';
        const inCity = zone === 'city';
        const inRamp = zone === 'ramp_in' || zone === 'ramp_out';

        const mBase = r * 6;
        // Main 4-lane highway deck
        if (inHighway) {
          mainPos[mBase] = cx + rx * ROAD_MIN_D;
          mainPos[mBase + 1] = cy - ROAD_MIN_D * bank;
          mainPos[mBase + 2] = cz + rz * ROAD_MIN_D;
          mainPos[mBase + 3] = cx + rx * ROAD_MAX_D;
          mainPos[mBase + 4] = cy - ROAD_MAX_D * bank;
          mainPos[mBase + 5] = cz + rz * ROAD_MAX_D;
        } else {
          // Collapse cleanly below road surface when city/ramp overlay is active
          mainPos[mBase] = cx;
          mainPos[mBase + 1] = cy - 0.6;
          mainPos[mBase + 2] = cz;
          mainPos[mBase + 3] = cx;
          mainPos[mBase + 4] = cy - 0.6;
          mainPos[mBase + 5] = cz;
        }

        // City / Ramp Boulevard Deck
        if (!inHighway) {
          const cMin = -8.45;
          const cMax = 9.15;
          cityPos[mBase] = cx + rx * cMin;
          cityPos[mBase + 1] = cy - cMin * bank + 0.015;
          cityPos[mBase + 2] = cz + rz * cMin;
          cityPos[mBase + 3] = cx + rx * cMax;
          cityPos[mBase + 4] = cy - cMax * bank + 0.015;
          cityPos[mBase + 5] = cz + rz * cMax;
        } else {
          cityPos[mBase] = cx;
          cityPos[mBase + 1] = cy - 0.6;
          cityPos[mBase + 2] = cz;
          cityPos[mBase + 3] = cx;
          cityPos[mBase + 4] = cy - 0.6;
          cityPos[mBase + 5] = cz;
        }

        // 5th Exit / Merge Slip-Lane Ribbon (when maxD > 10.0)
        const wideD = bounds ? bounds.maxD : 9.55;
        if (wideD > 10.05) {
          const slipOuter = clamp(wideD + 0.35, 10.4, SLIP_MAX_D);
          slipPos[mBase] = cx + rx * SLIP_MIN_D;
          slipPos[mBase + 1] = cy - SLIP_MIN_D * bank + 0.022;
          slipPos[mBase + 2] = cz + rz * SLIP_MIN_D;
          slipPos[mBase + 3] = cx + rx * slipOuter;
          slipPos[mBase + 4] = cy - slipOuter * bank + 0.022;
          slipPos[mBase + 5] = cz + rz * slipOuter;
        } else {
          slipPos[mBase] = cx;
          slipPos[mBase + 1] = cy - 0.6;
          slipPos[mBase + 2] = cz;
          slipPos[mBase + 3] = cx;
          slipPos[mBase + 4] = cy - 0.6;
          slipPos[mBase + 5] = cz;
        }

        // Opposite 3-lane highway deck (peels away smoothly at ramp_in/ramp_out edges)
        if (inHighway) {
          oppPos[mBase] = cx + rx * OPP_MIN_D;
          oppPos[mBase + 1] = cy - OPP_MIN_D * bank;
          oppPos[mBase + 2] = cz + rz * OPP_MIN_D;
          oppPos[mBase + 3] = cx + rx * OPP_MAX_D;
          oppPos[mBase + 4] = cy - OPP_MAX_D * bank;
          oppPos[mBase + 5] = cz + rz * OPP_MAX_D;
        } else {
          oppPos[mBase] = cx - rx * 18;
          oppPos[mBase + 1] = cy - 4.0;
          oppPos[mBase + 2] = cz - rz * 18;
          oppPos[mBase + 3] = cx - rx * 18;
          oppPos[mBase + 4] = cy - 4.0;
          oppPos[mBase + 5] = cz - rz * 18;
        }

        // Median Barrier (highway only)
        for (let c = 0; c < 6; c++) {
          const idx = (r * 6 + c) * 3;
          const pt = medProf[c];
          if (inHighway) {
            medPos[idx] = cx + rx * pt.d;
            medPos[idx + 1] = cy - pt.d * bank + pt.y;
            medPos[idx + 2] = cz + rz * pt.d;
          } else {
            medPos[idx] = cx - rx * 10;
            medPos[idx + 1] = cy - 1.5;
            medPos[idx + 2] = cz - rz * 10;
          }
        }

        // Right Steel Guardrail (follows widened slip-lane edge on highway, collapsed in city/ramps)
        const railEdgeD = Math.max(RIGHT_RAIL_D, wideD + 0.42);
        for (let c = 0; c < 5; c++) {
          const idx = (r * 5 + c) * 3;
          const pt = railProf[c];
          if (inHighway) {
            const dPt = railEdgeD + pt.d;
            railPos[idx] = cx + rx * dPt;
            railPos[idx + 1] = cy - dPt * bank + pt.y;
            railPos[idx + 2] = cz + rz * dPt;
          } else {
            railPos[idx] = cx + rx * 9.5;
            railPos[idx + 1] = cy - 1.5;
            railPos[idx + 2] = cz + rz * 9.5;
          }
        }

        // City Raised Sidewalks & Curbs (3 cols per side)
        const lSwCols = [
          { d: -15.4, y: 0.24 },
          { d: -8.38, y: 0.24 },
          { d: -8.25, y: 0.0 }
        ];
        const rSwCols = [
          { d: 8.95, y: 0.0 },
          { d: 9.08, y: 0.24 },
          { d: 16.0, y: 0.24 }
        ];
        for (let c = 0; c < 3; c++) {
          const idx = (r * 3 + c) * 3;
          if (inCity) {
            const lp = lSwCols[c];
            lSwPos[idx] = cx + rx * lp.d;
            lSwPos[idx + 1] = cy - lp.d * bank + lp.y;
            lSwPos[idx + 2] = cz + rz * lp.d;

            const rp = rSwCols[c];
            rSwPos[idx] = cx + rx * rp.d;
            rSwPos[idx + 1] = cy - rp.d * bank + rp.y;
            rSwPos[idx + 2] = cz + rz * rp.d;
          } else {
            lSwPos[idx] = cx;
            lSwPos[idx + 1] = cy - 1.5;
            lSwPos[idx + 2] = cz;
            rSwPos[idx] = cx;
            rSwPos[idx + 1] = cy - 1.5;
            rSwPos[idx + 2] = cz;
          }
        }

        // Ramp Viaduct Concrete Parapet Walls (4 cols per side)
        const vL = bounds ? bounds.minD - 0.15 : -8.5;
        const vR = bounds ? Math.max(9.2, bounds.maxD + 0.15) : 9.2;
        const lViCols = [
          { d: vL - 0.45, y: -0.2 },
          { d: vL - 0.35, y: 1.05 },
          { d: vL, y: 1.05 },
          { d: vL + 0.1, y: -0.2 }
        ];
        const rViCols = [
          { d: vR - 0.1, y: -0.2 },
          { d: vR, y: 1.05 },
          { d: vR + 0.35, y: 1.05 },
          { d: vR + 0.45, y: -0.2 }
        ];
        for (let c = 0; c < 4; c++) {
          const idx = (r * 4 + c) * 3;
          if (inRamp) {
            const lp = lViCols[c];
            lViPos[idx] = cx + rx * lp.d;
            lViPos[idx + 1] = cy - lp.d * bank + lp.y;
            lViPos[idx + 2] = cz + rz * lp.d;

            const rp = rViCols[c];
            rViPos[idx] = cx + rx * rp.d;
            rViPos[idx + 1] = cy - rp.d * bank + rp.y;
            rViPos[idx + 2] = cz + rz * rp.d;
          } else {
            lViPos[idx] = cx;
            lViPos[idx + 1] = cy - 1.8;
            lViPos[idx + 2] = cz;
            rViPos[idx] = cx;
            rViPos[idx + 1] = cy - 1.8;
            rViPos[idx + 2] = cz;
          }
        }

        // Coastal Water Shimmer Plane (coastal biome or Metro Bayview)
        const biomeRight = getBiomeInfo(sRow, 20);
        const showWater =
          (zInfo.city && zInfo.city.id === 'bayview') ||
          (inHighway && biomeRight.coastal > 0.55);
        if (showWater) {
          waterPos[mBase] = cx + rx * 42;
          waterPos[mBase + 1] = cy - 4.4;
          waterPos[mBase + 2] = cz + rz * 42;
          waterPos[mBase + 3] = cx + rx * 235;
          waterPos[mBase + 4] = cy - 4.4;
          waterPos[mBase + 5] = cz + rz * 235;
        } else {
          waterPos[mBase] = cx + rx * 60;
          waterPos[mBase + 1] = cy - 28;
          waterPos[mBase + 2] = cz + rz * 60;
          waterPos[mBase + 3] = cx + rx * 60;
          waterPos[mBase + 4] = cy - 28;
          waterPos[mBase + 5] = cz + rz * 60;
        }

        // Right terrain skirt (pushed clear of slip lane or sidewalks)
        for (let c = 0; c < 6; c++) {
          const idx = (r * 6 + c) * 3;
          const d = c === 0 ? Math.max(rtOff[0], wideD + 0.15) : c === 1 ? Math.max(rtOff[1], wideD + 3.5) : rtOff[c];
          rtPos[idx] = cx + rx * d;
          rtPos[idx + 1] = cy + terrainHeightOffset(sRow, d, zone);
          rtPos[idx + 2] = cz + rz * d;
          if (isSnowy) {
            rtCol[idx] = 0.84;
            rtCol[idx + 1] = 0.88;
            rtCol[idx + 2] = 0.92;
          } else if (!inHighway) {
            rtCol[idx] = 0.22;
            rtCol[idx + 1] = 0.25;
            rtCol[idx + 2] = 0.28;
          } else {
            const tint = getBiomeInfo(sRow, d - 10.5);
            rtCol[idx] = tint.r;
            rtCol[idx + 1] = tint.g;
            rtCol[idx + 2] = tint.b;
          }
        }

        // Left terrain skirt
        for (let c = 0; c < 6; c++) {
          const idx = (r * 6 + c) * 3;
          const d = !inHighway && c === 5 ? -8.6 : ltOff[c];
          ltPos[idx] = cx + rx * d;
          ltPos[idx + 1] = cy + terrainHeightOffset(sRow, d, zone);
          ltPos[idx + 2] = cz + rz * d;
          if (isSnowy) {
            ltCol[idx] = 0.84;
            ltCol[idx + 1] = 0.88;
            ltCol[idx + 2] = 0.92;
          } else if (!inHighway) {
            ltCol[idx] = 0.22;
            ltCol[idx + 1] = 0.25;
            ltCol[idx + 2] = 0.28;
          } else {
            const tint = getBiomeInfo(sRow, -d - 25.5);
            ltCol[idx] = tint.r;
            ltCol[idx + 1] = tint.g;
            ltCol[idx + 2] = tint.b;
          }
        }
      }

      const strips = [
        this.mainStrip,
        this.oppStrip,
        this.slipLaneStrip,
        this.cityRoadStrip,
        this.leftSidewalkStrip,
        this.rightSidewalkStrip,
        this.leftViaductStrip,
        this.rightViaductStrip,
        this.medianStrip,
        this.railStrip,
        this.bayWaterStrip,
        this.rightTerrainStrip,
        this.leftTerrainStrip
      ];
      for (let i = 0; i < strips.length; i++) {
        strips[i].geo.attributes.position.needsUpdate = true;
      }
      this.rightTerrainStrip.geo.attributes.color.needsUpdate = true;
      this.leftTerrainStrip.geo.attributes.color.needsUpdate = true;

      if (baseIdx !== this.lastBaseIdx) {
        this.lastBaseIdx = baseIdx;
        for (let i = 0; i < strips.length; i++) {
          strips[i].geo.computeVertexNormals();
        }
        const phase = (((baseIdx - ROW_BEHIND) % 6) + 6) % 6;
        const uvOffset = phase / 6;
        this.mainRoadTex.offset.y = uvOffset;
        this.oppRoadTex.offset.y = uvOffset;
        this.snowRoadTex.offset.y = uvOffset;
        this.oppSnowRoadTex.offset.y = uvOffset;
        this.medianTex.offset.y = uvOffset;
        this.slipLaneTex.offset.y = uvOffset;
        this.cityRoadTex.offset.y = uvOffset;
        this.sidewalkTex.offset.y = uvOffset;
      }
    }

    updateProps(s0, beamMode, dt) {
      const obj = this.tempObj;
      const p = this.projOut;
      const activePreset = WEATHER_PRESETS[this.lightingIndex];
      const isNight = !!(activePreset && activePreset.isNight);
      const bMode = beamMode || 'off';
      const tNow = this.skyUniforms ? this.skyUniforms.uTime.value : 0;

      const applyReflect = (mat, ds) => {
        if (!mat || !mat.color) return;
        if (!isNight) {
          if (bMode === 'long' && ds > 12 && ds < 130) mat.color.setRGB(1.06, 1.07, 1.09);
          else mat.color.setRGB(1.0, 1.0, 1.0);
          return;
        }
        let r = 0.62;
        let g = 0.63;
        let b = 0.66;
        if (bMode === 'long' && ds > 10 && ds < 200) {
          const t = Math.max(0, 1 - Math.abs(ds - 70) / 130);
          r += 0.50 * t;
          g += 0.53 * t;
          b += 0.56 * t;
        } else if (bMode === 'short' && ds > 6 && ds < 80) {
          const t = Math.max(0, 1 - Math.abs(ds - 34) / 46);
          r += 0.26 * t;
          g += 0.27 * t;
          b += 0.26 * t;
        }
        mat.color.setRGB(r, g, b);
      };

      // 1. Guardrail Posts (highway only, following widened slip lane)
      const postBase = Math.floor((s0 - 120) / this.postStep) * this.postStep;
      for (let i = 0; i < this.postCount; i++) {
        const s = postBase + i * this.postStep;
        const zi = this.getZoneInfo(s);
        if (zi.zone !== 'highway') {
          obj.position.set(0, -50, 0);
          obj.scale.set(0.01, 0.01, 0.01);
          obj.updateMatrix();
          this.railPosts.setMatrixAt(i, obj.matrix);
          continue;
        }
        const rb = this.getRoadBounds(s);
        const rEdge = Math.max(RIGHT_RAIL_D, (rb ? rb.maxD : 9.55) + 0.42);
        this.project(s, rEdge + 0.14, p, 0);
        obj.position.set(p.x, p.y, p.z);
        obj.rotation.set(0, -p.yaw, 0);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();
        this.railPosts.setMatrixAt(i, obj.matrix);
      }
      this.railPosts.instanceMatrix.needsUpdate = true;

      // 2. Median & Shoulder Reflector Markers (highway only)
      const reflBase = Math.floor((s0 - 100) / this.reflStep) * this.reflStep;
      for (let i = 0; i < this.reflCount; i++) {
        const s = reflBase + i * this.reflStep;
        const zi = this.getZoneInfo(s);
        if (zi.zone !== 'highway') {
          obj.position.set(0, -50, 0);
          obj.scale.set(0.01, 0.01, 0.01);
          obj.updateMatrix();
          this.medianReflectors.setMatrixAt(i, obj.matrix);
          this.rightReflectors.setMatrixAt(i, obj.matrix);
          continue;
        }
        this.project(s, MEDIAN_CENTER_D, p, 0);
        obj.position.set(p.x, p.y, p.z);
        obj.rotation.set(0, -p.yaw, 0);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();
        this.medianReflectors.setMatrixAt(i, obj.matrix);

        const rb = this.getRoadBounds(s);
        const rEdge = Math.max(RIGHT_RAIL_D, (rb ? rb.maxD : 9.55) + 0.42);
        this.project(s, rEdge - 0.08, p, 0);
        obj.position.set(p.x, p.y, p.z);
        obj.rotation.set(0, -p.yaw, 0);
        obj.updateMatrix();
        this.rightReflectors.setMatrixAt(i, obj.matrix);
      }
      this.medianReflectors.instanceMatrix.needsUpdate = true;
      this.rightReflectors.instanceMatrix.needsUpdate = true;

      // 2b. Glowing Cat's-Eye Reflective Lane Studs
      if (this.catsEyeStuds) {
        const studBase = Math.floor((s0 - 48) / this.studStep) * this.studStep;
        const playerZone = this.getZoneInfo(s0);
        const glowOn = isNight || playerZone.inTunnel;
        this.studMat.color.setHex(glowOn ? (bMode === 'long' ? 0xffffff : 0xbae6fd) : 0x64748b);
        const studDivs = [-3.7, 0.0, 3.7];
        let sIdx = 0;
        for (let r = 0; r < this.studRows; r++) {
          const s = studBase + r * this.studStep;
          for (let dI = 0; dI < 3; dI++) {
            this.project(s, studDivs[dI], p, 0);
            obj.position.set(p.x, p.y, p.z);
            obj.rotation.set(0, -p.yaw, 0);
            obj.scale.set(glowOn ? 1.15 : 0.85, 1, glowOn ? 1.25 : 0.9);
            obj.updateMatrix();
            this.catsEyeStuds.setMatrixAt(sIdx++, obj.matrix);
          }
        }
        this.catsEyeStuds.instanceMatrix.needsUpdate = true;
      }

      // 3. Median Streetlights (highway) & Dual-Arm Urban Streetlamps (city)
      const lampBase = Math.floor((s0 - 120) / this.lampStep) * this.lampStep;
      for (let i = 0; i < this.lampCount; i++) {
        const s = lampBase + i * this.lampStep;
        const zi = this.getZoneInfo(s);
        if (zi.zone !== 'highway' || zi.inTunnel) {
          obj.position.set(0, -50, 0);
          obj.scale.set(0.01, 0.01, 0.01);
          obj.updateMatrix();
          this.lampPoles.setMatrixAt(i, obj.matrix);
          this.lampArms.setMatrixAt(i, obj.matrix);
          this.lampBulbsR.setMatrixAt(i, obj.matrix);
          this.lampBulbsL.setMatrixAt(i, obj.matrix);
          continue;
        }
        this.project(s, MEDIAN_CENTER_D, p, 0);
        obj.position.set(p.x, p.y, p.z);
        obj.rotation.set(0, -p.yaw, 0);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();
        this.lampPoles.setMatrixAt(i, obj.matrix);
        this.lampArms.setMatrixAt(i, obj.matrix);

        const rx = Math.cos(p.yaw);
        const rz = Math.sin(p.yaw);
        obj.position.set(p.x + rx * 1.55, p.y + 8.95, p.z + rz * 1.55);
        obj.updateMatrix();
        this.lampBulbsR.setMatrixAt(i, obj.matrix);

        obj.position.set(p.x - rx * 1.55, p.y + 8.95, p.z - rz * 1.55);
        obj.updateMatrix();
        this.lampBulbsL.setMatrixAt(i, obj.matrix);
      }
      this.lampPoles.instanceMatrix.needsUpdate = true;
      this.lampArms.instanceMatrix.needsUpdate = true;
      this.lampBulbsR.instanceMatrix.needsUpdate = true;
      this.lampBulbsL.instanceMatrix.needsUpdate = true;

      if (this.urbanLampPoles) {
        const uBase = Math.floor((s0 - 120) / this.urbanLampStep) * this.urbanLampStep;
        let uIdx = 0;
        for (let i = 0; i < this.urbanLampPairs; i++) {
          const s = uBase + i * this.urbanLampStep;
          const zi = this.getZoneInfo(s);
          const showU = zi.zone === 'city' && !zi.inTunnel;
          for (let side = 0; side < 2; side++) {
            if (!showU) {
              obj.position.set(0, -50, 0);
              obj.scale.set(0.01, 0.01, 0.01);
              obj.updateMatrix();
              this.urbanLampPoles.setMatrixAt(uIdx, obj.matrix);
              this.urbanLampArms.setMatrixAt(uIdx, obj.matrix);
              this.urbanLampBulbs.setMatrixAt(uIdx, obj.matrix);
              uIdx++;
              continue;
            }
            const dSide = side === 0 ? -9.2 : 9.8;
            this.project(s, dSide, p, 0.24);
            obj.position.set(p.x, p.y, p.z);
            obj.rotation.set(0, -p.yaw, 0);
            obj.scale.set(1, 1, 1);
            obj.updateMatrix();
            this.urbanLampPoles.setMatrixAt(uIdx, obj.matrix);
            const rx = Math.cos(p.yaw);
            const rz = Math.sin(p.yaw);
            const armDir = side === 0 ? 1 : -1;
            obj.position.set(p.x + rx * armDir * 0.9, p.y, p.z + rz * armDir * 0.9);
            obj.updateMatrix();
            this.urbanLampArms.setMatrixAt(uIdx, obj.matrix);
            obj.position.set(p.x + rx * armDir * 1.75, p.y + 7.45, p.z + rz * armDir * 1.75);
            obj.updateMatrix();
            this.urbanLampBulbs.setMatrixAt(uIdx, obj.matrix);
            uIdx++;
          }
        }
        this.urbanLampPoles.instanceMatrix.needsUpdate = true;
        this.urbanLampArms.instanceMatrix.needsUpdate = true;
        this.urbanLampBulbs.instanceMatrix.needsUpdate = true;
      }

      // 4. Overhead Highway Gantries (every 840m, highway only)
      const gStartSlot = Math.floor((s0 - 60) / this.gantryStep);
      for (let i = 0; i < this.gantryPool.length; i++) {
        const slot = gStartSlot + i;
        const gObj = this.gantryPool[i];
        const s = slot * this.gantryStep + 420;
        const zi = this.getZoneInfo(s);
        const nearInt = this.routeController ? this.routeController.isNearInterchange(s, 360, 120) : null;
        if (s < s0 - 130 || s > s0 + 680 || slot < 0 || zi.zone !== 'highway' || zi.inTunnel || nearInt) {
          gObj.group.visible = false;
          continue;
        }
        gObj.group.visible = true;
        if (gObj.lastSlot !== slot) {
          gObj.lastSlot = slot;
          gObj.boardMat.map = this.gantryTextures[slot % this.gantryTextures.length];
          gObj.boardMat.needsUpdate = true;
        }
        this.project(s, 0.5, p, 0);
        gObj.group.position.set(p.x, p.y, p.z);
        gObj.group.rotation.set(0, -p.yaw, 0);
        applyReflect(gObj.boardMat, s - s0);
      }

      // 5. Roadside Signs (every 260m)
      const sStartSlot = Math.floor((s0 - 80) / this.signStep);
      for (let i = 0; i < this.signPool.length; i++) {
        const slot = sStartSlot + i;
        const sObj = this.signPool[i];
        const s = slot * this.signStep + 140;
        const zi = this.getZoneInfo(s);
        const rb = this.getRoadBounds(s);
        if (s < s0 - 110 || s > s0 + 660 || slot < 0 || zi.inTunnel || (rb && rb.maxD > 10.2)) {
          sObj.group.visible = false;
          continue;
        }
        sObj.group.visible = true;
        if (slot % 2 === 0 && this.limitSignTextures) {
          const zoneLimit = this.getRadarInfo(s).limitKmh;
          const tex = this.limitSignTextures[zoneLimit];
          if (tex && sObj.plateMat.map !== tex) {
            sObj.plateMat.map = tex;
            sObj.plateMat.needsUpdate = true;
          }
          sObj.lastSlot = slot;
        } else if (sObj.lastSlot !== slot) {
          sObj.lastSlot = slot;
          sObj.plateMat.map = this.signTextures[slot % this.signTextures.length];
          sObj.plateMat.needsUpdate = true;
        }
        const dSign = zi.zone === 'city' ? 9.8 : 11.75;
        this.project(s, dSign, p, zi.zone === 'city' ? 0.24 : 0);
        sObj.group.position.set(p.x, p.y, p.z);
        sObj.group.rotation.set(0, -p.yaw, 0);
        applyReflect(sObj.plateMat, s - s0);
      }

      // 5b. Disguised Undercover Police Radar Cars & Warning Signs
      if (this.radarPool && this.radarSignPool) {
        const rStartSlot = Math.max(0, this.getRadarInfo(Math.max(0, s0 - 120)).slot);
        for (let i = 0; i < this.radarPool.length; i++) {
          const slot = rStartSlot + i;
          const info = this.getRadarBySlot(slot);
          const rObj = this.radarPool[i];
          const zi = this.getZoneInfo(info.radarS);
          if (info.radarS < s0 - 120 || info.radarS > s0 + 660 || zi.zone !== 'highway') {
            rObj.group.visible = false;
          } else {
            rObj.group.visible = true;
            this.project(info.radarS, 9.15, p, 0);
            rObj.group.position.set(p.x, p.y, p.z);
            rObj.group.rotation.set(p.pitch, -p.yaw, 0);
            if (rObj.carMesh) {
              rObj.carMesh.setHeadlights(isNight ? 0.55 : 0.15);
            }
            const pulse = 0.4 + 0.6 * Math.abs(Math.sin(tNow * 4.5 + i));
            rObj.ledMat.color.setRGB(pulse, 0.06, 0.06);
            rObj.flashMat.opacity = this.radarFlashes[slot] || 0;

            const alerting = !!(this.radarAlerts && this.radarAlerts[slot] > 0);
            if (rObj.redStrobeMat && rObj.blueStrobeMat) {
              if (alerting) {
                const phase = Math.floor(tNow * 9.5) % 2 === 0;
                rObj.redStrobeMat.opacity = phase ? 0.95 : 0.05;
                rObj.blueStrobeMat.opacity = phase ? 0.05 : 0.95;
              } else {
                rObj.redStrobeMat.opacity = 0;
                rObj.blueStrobeMat.opacity = 0;
              }
            }
          }

          const wObj = this.radarSignPool[i];
          const warnS = info.radarS - 300;
          const wZi = this.getZoneInfo(warnS);
          const wRb = this.getRoadBounds(warnS);
          if (warnS < s0 - 110 || warnS > s0 + 660 || wZi.zone !== 'highway') {
            wObj.group.visible = false;
          } else {
            wObj.group.visible = true;
            if (wObj.lastSlot !== slot) {
              wObj.lastSlot = slot;
              const tex = this.radarSignTextures[info.limitKmh];
              if (tex) {
                wObj.plateMat.map = tex;
                wObj.plateMat.needsUpdate = true;
              }
            }
            const dWarn = wRb && wRb.maxD > 10.5 ? wRb.maxD + 0.95 : 11.4;
            this.project(warnS, dWarn, p, 0);
            wObj.group.position.set(p.x, p.y, p.z);
            wObj.group.rotation.set(0, -p.yaw, 0);
            applyReflect(wObj.plateMat, warnS - s0);
          }
        }
      }

      // 5c. Broken-Down Emergency Shoulder Vehicles
      if (this.hazardPool) {
        const hStartSlot = Math.max(0, this.getShoulderHazardInfo(Math.max(0, s0 - 120)).slot);
        const hazBlink = Math.floor(tNow * 2.4) % 2 === 0;
        for (let i = 0; i < this.hazardPool.length; i++) {
          const info = this.getShoulderHazardBySlot(hStartSlot + i);
          const hObj = this.hazardPool[i];
          const zi = this.getZoneInfo(info.hazardS);
          if (info.hazardS < s0 - 120 || info.hazardS > s0 + 660 || zi.zone !== 'highway') {
            hObj.group.visible = false;
          } else {
            hObj.group.visible = true;
            this.project(info.hazardS, info.d, p, 0);
            hObj.group.position.set(p.x, p.y, p.z);
            hObj.group.rotation.set(p.pitch, -p.yaw, 0);
            if (hObj.carMesh) {
              hObj.carMesh.setHeadlights(isNight ? 0.35 : 0.08);
              hObj.carMesh.setBlinker(2, hazBlink);
            }
          }
        }
      }

      // 5d. Outer-Bend Curve Chevrons (dense on ramps & curves)
      if (this.chevronPool) {
        const cStartSlot = Math.floor((s0 - 40) / this.chevronStep);
        let poolIdx = 0;
        for (let sl = 0; sl < 26 && poolIdx < this.chevronPool.length; sl++) {
          const slot = cStartSlot + sl;
          const s = slot * this.chevronStep;
          if (s < s0 - 40 || s > s0 + 580) continue;
          const curv = this.getCurvature(s);
          const zi = this.getZoneInfo(s);
          const thresh = zi.zone === 'ramp_in' || zi.zone === 'ramp_out' ? 0.0014 : 0.00185;
          if (Math.abs(curv) < thresh || zi.inTunnel) continue;
          const dir = curv > 0 ? 1 : -1;
          const cObj = this.chevronPool[poolIdx++];
          cObj.group.visible = true;
          if (cObj.lastDir !== dir) {
            cObj.lastDir = dir;
            cObj.mat.map = dir > 0 ? this.chevronTexRight : this.chevronTexLeft;
            cObj.mat.needsUpdate = true;
          }
          const rb = this.getRoadBounds(s);
          const dPos = dir > 0 ? (zi.zone === 'highway' ? -9.95 : (rb ? rb.minD - 0.6 : -9.0)) : (rb ? rb.maxD + 0.9 : 11.25);
          this.project(s, dPos, p, 0);
          cObj.group.position.set(p.x, p.y, p.z);
          cObj.group.rotation.set(0, -p.yaw, 0);
          applyReflect(cObj.mat, s - s0);
        }
        for (let k = poolIdx; k < this.chevronPool.length; k++) {
          this.chevronPool[k].group.visible = false;
        }
      }

      // 6. Interchange Signs, Diverging/Merging Ramps, Exit Gantry, Sound Walls
      this._updateInterchangeAndCityProps(s0, isNight, tNow, applyReflect);

      // 7. Highway Overpasses, Tunnels, Rest Areas, Wind Turbines, Billboards
      this._updateHighwayLandmarks(s0, dt || 0, isNight, applyReflect);

      // 8. Multi-Species Roadside Foliage
      this._updateFoliage(s0);
    }

    _updateInterchangeAndCityProps(s0, isNight, tNow, applyReflect) {
      const p = this.projOut;
      const ctrl = this.routeController;
      const exitInfo = this.getUpcomingExitInfo(s0);
      const currZone = this.getZoneInfo(s0);
      const activeVisit = ctrl ? ctrl.activeVisit : null;

      // A. Dynamic Exit Gantry (positioned smoothly at exitS - 320 or exitS - 35 whichever is ahead)
      if (this.exitGantry) {
        if (exitInfo && currZone.zone === 'highway' && exitInfo.distToExit > -60 && exitInfo.distToExit < 660) {
          const gantryS = exitInfo.distToExit > 210 ? exitInfo.exitS - 290 : exitInfo.exitS - 30;
          if (gantryS >= s0 - 70 && gantryS <= s0 + 660) {
            this.exitGantry.group.visible = true;
            this._updateExitGantryTexture(exitInfo.slot, exitInfo.city.name, exitInfo.exitS - s0);
            this.project(gantryS, 1.5, p, 0);
            this.exitGantry.group.position.set(p.x, p.y, p.z);
            this.exitGantry.group.rotation.set(0, -p.yaw, 0);
            applyReflect(this.exitGantry.boardMat, gantryS - s0);
          } else {
            this.exitGantry.group.visible = false;
          }
        } else {
          this.exitGantry.group.visible = false;
        }
      }

      // B. Exit Countdown & Gore Signs
      if (this.exitSignPool) {
        const showExitSigns = exitInfo && currZone.zone === 'highway' && exitInfo.distToExit > -80 && exitInfo.distToExit < 680;
        const signPositions = showExitSigns
          ? [exitInfo.exitS - 275, exitInfo.exitS - 135, exitInfo.exitS + 16]
          : [];
        for (let i = 0; i < this.exitSignPool.length; i++) {
          const sObj = this.exitSignPool[i];
          const sp = signPositions[i];
          if (!showExitSigns || sp < s0 - 60 || sp > s0 + 650) {
            sObj.group.visible = false;
          } else {
            sObj.group.visible = true;
            const dOff = i === 2 ? 7.65 : 14.2;
            this.project(sp, dOff, p, 0);
            sObj.group.position.set(p.x, p.y, p.z);
            sObj.group.rotation.set(0, -p.yaw, 0);
            applyReflect(sObj.mat, sp - s0);
          }
        }
      }

      // C. Diverging Off-Ramp & Incoming On-Ramp when staying on highway (not inside activeVisit)
      let nearbyHighwayExit = null;
      if (ctrl) {
        const candidate = ctrl._findNextValidSlot(Math.max(0, s0 - 450));
        if (candidate && Math.abs(candidate.exitS - s0) < 680) {
          nearbyHighwayExit = candidate;
        }
      }
      const stayingOnHighway = !activeVisit && nearbyHighwayExit && currZone.zone === 'highway';

      if (this.divergingRampGroup) {
        const exS = nearbyHighwayExit ? nearbyHighwayExit.exitS : -9999;
        if (stayingOnHighway && exS + 15 >= s0 - 150 && exS + 15 <= s0 + 660) {
          this.divergingRampGroup.visible = true;
          this.project(exS + 15, 10.5, p, 0);
          this.divergingRampGroup.position.set(p.x, p.y, p.z);
          this.divergingRampGroup.rotation.set(p.pitch, -p.yaw, 0);
        } else {
          this.divergingRampGroup.visible = false;
        }
      }

      if (this.goreNoseGroup) {
        const exS = nearbyHighwayExit ? nearbyHighwayExit.exitS : -9999;
        if (stayingOnHighway && exS + 18 >= s0 - 60 && exS + 18 <= s0 + 540) {
          this.goreNoseGroup.visible = true;
          this.project(exS + 18, 7.85, p, 0);
          this.goreNoseGroup.position.set(p.x, p.y, p.z);
          this.goreNoseGroup.rotation.set(0, -p.yaw, 0);
        } else {
          this.goreNoseGroup.visible = false;
        }
      }

      if (this.incomingRampGroup) {
        const exS = nearbyHighwayExit ? nearbyHighwayExit.exitS : -9999;
        if (stayingOnHighway && exS + 180 >= s0 - 150 && exS + 180 <= s0 + 660) {
          this.incomingRampGroup.visible = true;
          this.project(exS + 180, 10.5, p, 0);
          this.incomingRampGroup.position.set(p.x, p.y, p.z);
          this.incomingRampGroup.rotation.set(p.pitch, -p.yaw, 0);
        } else {
          this.incomingRampGroup.visible = false;
        }
      }

      // Straight Highway Bypass Stub on the left when entering ramp_in
      if (this.highwayBypassGroup) {
        if (activeVisit && s0 >= activeVisit.forkS - 180 && s0 <= activeVisit.forkS + 260) {
          this.highwayBypassGroup.visible = true;
          this.project(activeVisit.forkS, -11.5, p, -0.05);
          this.highwayBypassGroup.position.set(p.x, p.y, p.z);
          this.highwayBypassGroup.rotation.set(0, -p.yaw, 0);
        } else {
          this.highwayBypassGroup.visible = false;
        }
      }

      // INTERSTATE 101 On-Ramp Gantry on ramp_out
      if (this.interstateGantry) {
        if (activeVisit && s0 >= activeVisit.cityEndS - 260 && s0 <= activeVisit.endS + 60) {
          const gS = activeVisit.cityEndS + 140;
          this.interstateGantry.group.visible = true;
          this.project(gS, 0.35, p, 0);
          this.interstateGantry.group.position.set(p.x, p.y, p.z);
          this.interstateGantry.group.rotation.set(0, -p.yaw, 0);
          applyReflect(this.interstateGantry.boardMat, gS - s0);
        } else {
          this.interstateGantry.group.visible = false;
        }
      }

      // D. Concrete Sound Walls flanking interchanges
      if (this.soundWallPool) {
        const wallTargetS = [];
        if (nearbyHighwayExit && currZone.zone === 'highway') {
          wallTargetS.push(nearbyHighwayExit.exitS - 340, nearbyHighwayExit.exitS + 490);
        }
        let wIdx = 0;
        for (let t = 0; t < wallTargetS.length && wIdx + 1 < this.soundWallPool.length; t++) {
          const ws = wallTargetS[t];
          if (ws < s0 - 110 || ws > s0 + 640) continue;
          const wR = this.soundWallPool[wIdx++];
          wR.visible = true;
          this.project(ws, 13.8, p, -0.1);
          wR.position.set(p.x, p.y, p.z);
          wR.rotation.set(p.pitch, -p.yaw, 0);

          const wL = this.soundWallPool[wIdx++];
          wL.visible = true;
          this.project(ws, -27.2, p, -0.1);
          wL.position.set(p.x, p.y, p.z);
          wL.rotation.set(p.pitch, -p.yaw, 0);
        }
        for (let k = wIdx; k < this.soundWallPool.length; k++) {
          this.soundWallPool[k].visible = false;
        }
      }

      // E. Distant 3D City Skyline Cluster (visible approaching interchange [exitS - 720, exitS + 250] or during city visit!)
      if (this.skylineGroup) {
        let skyCity = null;
        let anchorS = 0;
        let anchorD = 0;
        if (activeVisit && s0 < activeVisit.endS) {
          skyCity = activeVisit.city;
          anchorS = clamp(s0 + 180, activeVisit.forkS + 80, activeVisit.cityEndS);
          anchorD = 90;
        } else if (exitInfo && exitInfo.distToExit <= 720 && exitInfo.distToExit >= -250) {
          skyCity = exitInfo.city;
          anchorS = exitInfo.exitS + 80;
          anchorD = 68;
        } else if (nearbyHighwayExit && Math.abs(nearbyHighwayExit.exitS - s0) <= 260) {
          skyCity = nearbyHighwayExit.city;
          anchorS = nearbyHighwayExit.exitS + 80;
          anchorD = 68;
        }

        if (skyCity) {
          this.skylineGroup.visible = true;
          const clampedS = clamp(anchorS, this.lutStartS + 12, this.lutStartS + (NUM_ROWS - 3) * STEP);
          this.project(clampedS, anchorD, p, -1.5);
          this.skylineGroup.position.set(p.x, p.y, p.z);
          this.skylineGroup.rotation.set(0, -p.yaw, 0);

          if (this._lastSkylineCityId !== skyCity.id) {
            this._lastSkylineCityId = skyCity.id;
            const theme = skyCity.theme;
            if (this.skylineLandmarks.bay) this.skylineLandmarks.bay.visible = theme === 'bay';
            if (this.skylineLandmarks.neon) this.skylineLandmarks.neon.visible = theme === 'neon';
            if (this.skylineLandmarks.mesa) this.skylineLandmarks.mesa.visible = theme === 'mesa';
            if (this.skylineLandmarks.alpine) this.skylineLandmarks.alpine.visible = theme === 'alpine';

            const matIdx = theme === 'bay' ? 0 : theme === 'neon' ? 1 : theme === 'mesa' ? 2 : theme === 'alpine' ? 3 : 0;
            for (let t = 0; t < this.skylineTowers.length; t++) {
              const tw = this.skylineTowers[t];
              tw.bldg.material = this.skylineTowerMats[(matIdx + (t % 2 === 0 ? 0 : 0)) % this.skylineTowerMats.length];
              const hScale = theme === 'downtown' ? 1.28 : theme === 'alpine' ? 0.78 : 1.0;
              tw.bldg.scale.y = hScale;
              tw.bldg.position.y = tw.baseH * hScale * 0.5 - 6;
              if (tw.spire) tw.spire.position.y = tw.baseH * hScale + 4;
              if (tw.strobe) tw.strobe.position.y = tw.baseH * hScale + 14;
            }
          }

          // Pulsing red aviation strobes
          const strobeOn = Math.sin(tNow * 3.8) > 0.2;
          this.strobeMat.color.setHex(strobeOn ? 0xff2233 : 0x450a0a);
        } else {
          this.skylineGroup.visible = false;
        }
      }

      // F. Inside-City Buildings, Cross-Streets & Skybridges
      this._updateCityBoulevardProps(s0, activeVisit, tNow, isNight);
    }

    _updateCityBoulevardProps(s0, activeVisit, tNow, isNight) {
      const p = this.projOut;
      if (!activeVisit || s0 < activeVisit.forkS - 80 || s0 > activeVisit.endS + 60) {
        if (this.urbanBuildingPool) {
          for (let i = 0; i < this.urbanBuildingPool.length; i++) this.urbanBuildingPool[i].group.visible = false;
        }
        if (this.crossStreetPool) {
          for (let i = 0; i < this.crossStreetPool.length; i++) this.crossStreetPool[i].group.visible = false;
        }
        if (this.skybridgePool) {
          for (let i = 0; i < this.skybridgePool.length; i++) this.skybridgePool[i].visible = false;
        }
        if (this.monorailGroup) this.monorailGroup.visible = false;
        return;
      }

      const city = activeVisit.city;
      const cityStart = activeVisit.rampInEndS;
      const cityEnd = activeVisit.cityEndS;
      const theme = city.theme;
      const matBase = theme === 'bay' ? 0 : theme === 'neon' ? 1 : theme === 'mesa' ? 2 : theme === 'alpine' ? 3 : 0;

      // Urban Buildings on BOTH sides along [cityStart, cityEnd]
      if (this.urbanBuildingPool) {
        const uStartSlot = Math.floor((s0 - 90) / this.urbanStep);
        let bIdx = 0;
        for (let sl = 0; sl < 13 && bIdx + 1 < this.urbanBuildingPool.length; sl++) {
          const slot = uStartSlot + sl;
          const s = slot * this.urbanStep;
          if (s < cityStart + 15 || s > cityEnd - 15) continue;
          // Leave intersection gaps near cross-streets
          const rel = s - cityStart;
          const nearestCross = Math.round((rel - 180) / 280) * 280 + 180;
          if (Math.abs(rel - nearestCross) < 20) continue;

          for (let side = 0; side < 2; side++) {
            const bObj = this.urbanBuildingPool[bIdx++];
            bObj.group.visible = true;
            const dSide = side === 0 ? -24.5 : 25.0;
            this.project(s, dSide, p, 0);
            bObj.group.position.set(p.x, p.y, p.z);
            bObj.group.rotation.set(0, -p.yaw, 0);
            const hMult = theme === 'downtown' ? 1.35 : theme === 'mesa' ? 0.85 : theme === 'alpine' ? 0.78 : 1.0;
            bObj.body.scale.y = hMult;
            bObj.body.material = this.skylineTowerMats[(matBase + ((slot + side) % 2 === 0 ? 0 : 0)) % this.skylineTowerMats.length];
            bObj.storefront.visible = isNight || theme === 'neon' || theme === 'downtown';
          }
        }
        for (let k = bIdx; k < this.urbanBuildingPool.length; k++) {
          this.urbanBuildingPool[k].group.visible = false;
        }
      }

      // Cross-Street Intersections every 280m in city
      if (this.crossStreetPool) {
        const crossOffsets = [180, 460, 740, 1020, 1300];
        let cIdx = 0;
        for (let i = 0; i < crossOffsets.length && cIdx < this.crossStreetPool.length; i++) {
          const cs = cityStart + crossOffsets[i];
          if (cs < s0 - 90 || cs > s0 + 580) continue;
          const cObj = this.crossStreetPool[cIdx++];
          cObj.group.visible = true;
          this.project(cs, 0, p, 0);
          cObj.group.position.set(p.x, p.y, p.z);
          cObj.group.rotation.set(p.pitch, -p.yaw, 0);

          // Green-wave traffic lights (amber caution pulse periodically)
          const cycle = (tNow + i * 2.1) % 9.0;
          const isAmber = cycle > 7.4;
          for (let l = 0; l < cObj.greenMats.length; l++) {
            cObj.greenMats[l].color.setHex(isAmber ? 0x052e16 : 0x22c55e);
            cObj.amberMats[l].color.setHex(isAmber ? 0xf59e0b : 0x451a03);
          }
        }
        for (let k = cIdx; k < this.crossStreetPool.length; k++) {
          this.crossStreetPool[k].group.visible = false;
        }
      }

      // Overhead Skybridges
      if (this.skybridgePool) {
        const skyOffsets = theme === 'downtown' ? [260, 860, 1180] : [440, 1020];
        let sbIdx = 0;
        for (let i = 0; i < skyOffsets.length && sbIdx < this.skybridgePool.length; i++) {
          const ss = cityStart + skyOffsets[i];
          if (ss < s0 - 80 || ss > s0 + 580) continue;
          const sb = this.skybridgePool[sbIdx++];
          sb.visible = true;
          this.project(ss, 0, p, 0);
          sb.position.set(p.x, p.y, p.z);
          sb.rotation.set(0, -p.yaw, 0);
        }
        for (let k = sbIdx; k < this.skybridgePool.length; k++) {
          this.skybridgePool[k].visible = false;
        }
      }

      // Elevated Monorail Arch in Neon Harbor
      if (this.monorailGroup) {
        const ms = cityStart + 620;
        if (theme === 'neon' && ms >= s0 - 90 && ms <= s0 + 580) {
          this.monorailGroup.visible = true;
          this.project(ms, 0, p, 0);
          this.monorailGroup.position.set(p.x, p.y, p.z);
          this.monorailGroup.rotation.set(0, -p.yaw, 0);
        } else {
          this.monorailGroup.visible = false;
        }
      }
    }

    _updateHighwayLandmarks(s0, dt, isNight, applyReflect) {
      const p = this.projOut;
      const ctrl = this.routeController;

      // 1. Overpass Bridges (exitS + 95 when staying on highway, plus periodic highway overpasses)
      if (this.overpassPool) {
        const bridgeList = [];
        if (ctrl && !ctrl.activeVisit) {
          const ex = ctrl._findNextValidSlot(Math.max(0, s0 - 250));
          if (ex && ex.exitS + 95 >= s0 - 90 && ex.exitS + 95 <= s0 + 640) {
            bridgeList.push(ex.exitS + 95);
          }
        }
        const firstOv = 1720;
        const stepOv = 1700;
        const ovStart = Math.max(0, Math.floor((s0 - 120 - firstOv) / stepOv));
        for (let k = ovStart; k <= ovStart + 1; k++) {
          const bs = firstOv + k * stepOv;
          if (bs < s0 - 90 || bs > s0 + 640) continue;
          if (ctrl && (ctrl.isNearInterchange(bs, 350, 450) || ctrl.isInsideAnyVisit(bs, 220, 220) || ctrl.getHighwayTunnelAt(bs))) {
            continue;
          }
          bridgeList.push(bs);
        }
        for (let i = 0; i < this.overpassPool.length; i++) {
          const og = this.overpassPool[i];
          if (i < bridgeList.length) {
            og.visible = true;
            this.project(bridgeList[i], 0, p, 0);
            og.position.set(p.x, p.y, p.z);
            og.rotation.set(0, -p.yaw, 0);
          } else {
            og.visible = false;
          }
        }
      }

      // 2. Cut-and-Cover Tunnels (highway every ~3.4km + spire_core underpass)
      if (this.tunnelPool && ctrl) {
        const tunnels = ctrl.getNearbyHighwayTunnel(s0, 680, 260);
        for (let i = 0; i < this.tunnelPool.length; i++) {
          const tObj = this.tunnelPool[i];
          if (i < tunnels.length) {
            const tun = tunnels[i];
            const len = tun.endS - tun.startS;
            tObj.group.visible = true;
            this.project(tun.startS, 0, p, 0);
            tObj.group.position.set(p.x, p.y, p.z);
            tObj.group.rotation.set(0, -p.yaw, 0);
            const tCenterOffset = tun.urban ? 0.3 : -7.5;
            const tWidth = tun.urban ? 20.5 : 40.0;
            tObj.roof.position.set(tCenterOffset, 6.8, -len * 0.5);
            tObj.roof.scale.set(tWidth / 40.0, 1, len);
            tObj.portalArch.position.set(tCenterOffset, 7.4, 0);
            tObj.portalArch.scale.set(tWidth / 40.0, 1, 1);
            tObj.wallL.position.set(tun.urban ? -9.4 : -27.0, 3.6, -len * 0.5);
            tObj.wallL.scale.set(1, 1, len);
            tObj.wallR.position.set(tun.urban ? 10.0 : 12.0, 3.6, -len * 0.5);
            tObj.wallR.scale.set(1, 1, len);
            tObj.lightStripL.position.set(-2.5, 6.18, -len * 0.5);
            tObj.lightStripL.scale.set(1, 1, len);
            tObj.lightStripR.position.set(4.5, 6.18, -len * 0.5);
            tObj.lightStripR.scale.set(1, 1, len);
          } else {
            tObj.group.visible = false;
          }
        }
      }

      // 3. Roadside Rest Area / Gas Station
      if (this.restAreaGroup) {
        const rSlot = Math.max(0, Math.floor((s0 - 140 - REST_AREA_FIRST_S) / REST_AREA_STEP) + 1);
        const rs = REST_AREA_FIRST_S + rSlot * REST_AREA_STEP;
        const zi = this.getZoneInfo(rs);
        const blocked = ctrl && (ctrl.isNearInterchange(rs, 420, 480) || ctrl.isInsideAnyVisit(rs, 200, 200) || ctrl.getHighwayTunnelAt(rs));
        if (rs >= s0 - 110 && rs <= s0 + 620 && zi.zone === 'highway' && !blocked) {
          this.restAreaGroup.visible = true;
          this.project(rs, 24.5, p, -0.1);
          this.restAreaGroup.position.set(p.x, p.y, p.z);
          this.restAreaGroup.rotation.set(0, -p.yaw, 0);
        } else {
          this.restAreaGroup.visible = false;
        }
      }

      // 4. Spinning Wind Turbines
      if (this.turbinePool) {
        const tSlotStart = Math.max(0, Math.floor((s0 - 120 - TURBINE_FIRST_S) / TURBINE_STEP));
        let tIdx = 0;
        for (let k = 0; k < 3 && tIdx + 1 < this.turbinePool.length; k++) {
          const ts = TURBINE_FIRST_S + (tSlotStart + k) * TURBINE_STEP;
          if (ts < s0 - 120 || ts > s0 + 660) continue;
          const zi = this.getZoneInfo(ts);
          if (zi.zone !== 'highway') continue;
          for (let sub = 0; sub < 2; sub++) {
            const tb = this.turbinePool[tIdx++];
            tb.group.visible = true;
            const dOff = sub === 0 ? 78 + (k % 2) * 24 : -(82 + (k % 2) * 26);
            this.project(ts + sub * 85, dOff, p, terrainHeightOffset(ts, dOff, 'highway') - 0.5);
            tb.group.position.set(p.x, p.y, p.z);
            tb.group.rotation.set(0, -p.yaw + (sub === 0 ? -0.4 : 0.4), 0);
            tb.hub.rotation.z += dt * (1.35 + (tIdx % 3) * 0.25);
          }
        }
        for (let k = tIdx; k < this.turbinePool.length; k++) {
          this.turbinePool[k].group.visible = false;
        }
      }

      // 5. Commercial Billboards
      if (this.billboardPool) {
        const bStartSlot = Math.max(0, Math.floor((s0 - 90 - BILLBOARD_FIRST_S) / BILLBOARD_STEP));
        for (let i = 0; i < this.billboardPool.length; i++) {
          const slot = bStartSlot + i;
          const bs = BILLBOARD_FIRST_S + slot * BILLBOARD_STEP;
          const bObj = this.billboardPool[i];
          const zi = this.getZoneInfo(bs);
          const rb = this.getRoadBounds(bs);
          if (bs < s0 - 90 || bs > s0 + 640 || zi.inTunnel || zi.zone !== 'highway' || (rb && rb.maxD > 10.5)) {
            bObj.group.visible = false;
            continue;
          }
          bObj.group.visible = true;
          this.project(bs, 18.5, p, 0);
          bObj.group.position.set(p.x, p.y, p.z);
          bObj.group.rotation.set(0, -p.yaw - 0.14, 0);
          applyReflect(bObj.bMat, bs - s0);
        }
      }
    }

    _updateFoliage(s0) {
      const obj = this.tempObj;
      const p = this.projOut;
      const tSlotStart = Math.floor((s0 - 140) / this.treeStep);
      let pineIdx = 0;
      let palmIdx = 0;
      let decIdx = 0;
      let shrubIdx = 0;

      for (let sl = 0; sl < this.treeSlots; sl++) {
        const slotId = tSlotStart + sl;
        for (let k = 0; k < this.treesPerSlot; k++) {
          const seed = slotId * 37 + k * 13;
          const rSide = hash01(seed + 1);
          const s = slotId * this.treeStep + hash01(seed + 2) * (this.treeStep * 0.85);
          const zi = this.getZoneInfo(s);

          // In cities, only place neat boulevard palms/trees behind sidewalks; suppress on ramps/tunnels
          if (zi.inTunnel || zi.zone === 'ramp_in' || zi.zone === 'ramp_out') continue;

          const rb = this.getRoadBounds(s);
          const minRight = zi.zone === 'city' ? 14.5 : Math.max(18.5, (rb ? rb.maxD : 9.55) + 6.0);
          const distOut = minRight + hash01(seed + 3) * (zi.zone === 'city' ? 4.0 : 80);
          const d = rSide > 0.42 ? distOut : -(zi.zone === 'city' ? 13.8 + hash01(seed + 3) * 3.5 : 27.0 + distOut * 0.8);
          const yOff = zi.zone === 'city' ? 0.24 : terrainHeightOffset(s, d, zi.zone);
          const scale = 0.72 + hash01(seed + 4) * 0.82;

          this.project(s, d, p, yOff - 0.15);
          obj.position.set(p.x, p.y, p.z);
          obj.rotation.set(0, hash01(seed + 5) * Math.PI * 2, 0);
          obj.scale.set(scale, scale * (0.9 + hash01(seed + 6) * 0.35), scale);
          obj.updateMatrix();

          const biome = getBiomeInfo(s, Math.abs(d));
          const speciesRoll = hash01(seed + 9);
          const usePalm =
            (zi.city && (zi.city.theme === 'bay' || zi.city.theme === 'mesa')) ||
            (!zi.city && biome.coastal > 0.65 && speciesRoll < 0.65);

          if (usePalm && palmIdx < this.palmTotal) {
            this.palmTrunks.setMatrixAt(palmIdx, obj.matrix);
            this.palmCrowns.setMatrixAt(palmIdx, obj.matrix);
            palmIdx++;
          } else if (speciesRoll < 0.32 && decIdx < this.decTotal) {
            this.decTrunks.setMatrixAt(decIdx, obj.matrix);
            this.decCrowns.setMatrixAt(decIdx, obj.matrix);
            decIdx++;
          } else if (speciesRoll > 0.86 && shrubIdx < this.decTotal && zi.zone === 'highway') {
            this.shrubMesh.setMatrixAt(shrubIdx++, obj.matrix);
          } else if (pineIdx < this.treeTotal) {
            this.pineTrunks.setMatrixAt(pineIdx, obj.matrix);
            this.pineCrowns.setMatrixAt(pineIdx, obj.matrix);
            pineIdx++;
          }
        }
      }

      // Park unused instances cleanly out of view
      obj.position.set(0, -60, 0);
      obj.scale.set(0.01, 0.01, 0.01);
      obj.updateMatrix();
      while (pineIdx < this.treeTotal) {
        this.pineTrunks.setMatrixAt(pineIdx, obj.matrix);
        this.pineCrowns.setMatrixAt(pineIdx, obj.matrix);
        pineIdx++;
      }
      while (palmIdx < this.palmTotal) {
        this.palmTrunks.setMatrixAt(palmIdx, obj.matrix);
        this.palmCrowns.setMatrixAt(palmIdx, obj.matrix);
        palmIdx++;
      }
      while (decIdx < this.decTotal) {
        this.decTrunks.setMatrixAt(decIdx, obj.matrix);
        this.decCrowns.setMatrixAt(decIdx, obj.matrix);
        decIdx++;
      }
      while (shrubIdx < this.decTotal) {
        this.shrubMesh.setMatrixAt(shrubIdx++, obj.matrix);
      }

      this.pineTrunks.instanceMatrix.needsUpdate = true;
      this.pineCrowns.instanceMatrix.needsUpdate = true;
      this.palmTrunks.instanceMatrix.needsUpdate = true;
      this.palmCrowns.instanceMatrix.needsUpdate = true;
      this.decTrunks.instanceMatrix.needsUpdate = true;
      this.decCrowns.instanceMatrix.needsUpdate = true;
      this.shrubMesh.instanceMatrix.needsUpdate = true;
    }

    updateOncomingTraffic(s0, dt, beamMode) {
      const p = this.projOut;
      const preset = WEATHER_PRESETS[this.lightingIndex];
      const isNight = !!(preset && preset.isNight);
      const baseHl = Math.max(0.35, preset ? preset.headlightStrength : 0.45);
      for (let i = 0; i < this.oncomingCars.length; i++) {
        const oc = this.oncomingCars[i];
        oc.s -= oc.speed * dt;
        if (oc.s < s0 - 140) {
          oc.s = s0 + 500 + (i * 41) % 140;
          oc.d = OPP_LANE_CENTERS[(i + Math.floor(s0 * 0.01)) % OPP_LANE_CENTERS.length];
          oc.flashBackTimer = 0;
          oc.flashBackCooldown = 0;
        } else if (oc.s > s0 + 660) {
          oc.s -= 620;
        }
        if (oc.flashBackCooldown > 0) oc.flashBackCooldown = Math.max(0, oc.flashBackCooldown - dt);
        const ds = oc.s - s0;
        const zInfo = this.getZoneInfo(oc.s);
        const visible = ds > -135 && ds < 590 && zInfo.zone === 'highway';
        if (visible && isNight && beamMode === 'long' && ds > 28 && ds < 105 && (oc.flashBackCooldown || 0) <= 0) {
          oc.flashBackTimer = 0.44;
          oc.flashBackCooldown = 9.0;
        }
        oc.meshObj.group.visible = visible;
        if (visible) {
          this.project(oc.s, oc.d, p, 0);
          oc.meshObj.group.position.set(p.x, p.y, p.z);
          oc.meshObj.group.rotation.set(-p.pitch, -p.yaw + Math.PI, 0);
          oc.meshObj.updateWheels(oc.speed, dt, 0);
          if (oc.flashBackTimer > 0) {
            oc.flashBackTimer = Math.max(0, oc.flashBackTimer - dt);
            const pulse = Math.floor((0.44 - oc.flashBackTimer) * 9.0) % 2 === 0;
            oc.meshObj.setHeadlights(pulse ? 2.15 : 0.90);
            if (oc.flashBackTimer === 0) {
              oc.meshObj.setHeadlights(baseHl);
            }
          }
        } else if (oc.flashBackTimer > 0) {
          oc.flashBackTimer = 0;
          oc.meshObj.setHeadlights(baseHl);
        }
      }
    }

    update(s0, dt, playerSpeedMs, beamMode) {
      const stepDt = dt || 0;
      this.skyUniforms.uTime.value += stepDt;
      if (this.waterTex) {
        this.waterTex.offset.y = (this.waterTex.offset.y + stepDt * 0.08) % 1;
        this.waterTex.offset.x = (this.waterTex.offset.x + stepDt * 0.03) % 1;
      }
      if (this.radarFlashes) {
        const keys = Object.keys(this.radarFlashes);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          const nextVal = this.radarFlashes[k] - stepDt * 2.8;
          if (nextVal <= 0) delete this.radarFlashes[k];
          else this.radarFlashes[k] = nextVal;
        }
      }
      if (this.radarAlerts) {
        const aKeys = Object.keys(this.radarAlerts);
        for (let i = 0; i < aKeys.length; i++) {
          const k = aKeys[i];
          const nextA = this.radarAlerts[k] - stepDt;
          if (nextA <= 0) delete this.radarAlerts[k];
          else this.radarAlerts[k] = nextA;
        }
      }
      const baseIdx = this.updateFrameLUT(s0);
      this.updateRibbons(baseIdx);
      this.updateProps(s0, beamMode, stepDt);
      this.updatePrecipitation(stepDt, playerSpeedMs || 0);
      this.updateOncomingTraffic(s0, stepDt, beamMode);

      // Keep sky, distant mountains, and sun locked in compass orientation
      const heading = this.getHeading(s0);
      this.mountainRing.rotation.y = heading;

      const preset = WEATHER_PRESETS[this.lightingIndex];
      const sx = preset.sunDir[0];
      const sy = preset.sunDir[1];
      const sz = preset.sunDir[2];
      const cH = Math.cos(heading);
      const sH = Math.sin(heading);
      const lx = sx * cH + sz * sH;
      const lz = -sx * sH + sz * cH;
      this.skyUniforms.uSunDir.value.set(lx, sy, lz).normalize();
      this.sunLight.position.set(lx * 240, Math.max(40, sy * 240), lz * 240 - 45);
    }
  }

  const api = {
    HighwayEnvironment,
    LANE_WIDTH,
    LANE_CENTERS,
    OPP_LANE_CENTERS,
    WEATHER_PRESETS,
    LIGHTING_PRESETS,
    RADAR_FIRST_S,
    RADAR_STEP,
    RADAR_WARN_DIST,
    RADAR_LIMITS_KMH,
    getCurvature,
    getHeading,
    getElevation,
    getSlope,
    getRadarInfo,
    getRadarBySlot,
    getShoulderHazardInfo,
    getShoulderHazardBySlot,
    getZoneInfo,
    getUpcomingExitInfo,
    getRoadBounds,
    checkExitCommit,
    consumeRouteEvents,
    resetRoute
  };

  if (typeof window !== 'undefined') {
    window.HighwayEnv = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && (typeof window === 'undefined' || root !== window)) {
    root.HighwayEnv = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
