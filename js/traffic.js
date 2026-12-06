/* ==========================================================================
   HIGHWAY TRAFFIC SIMULATION — COGNITIVE NPC DRIVER AI & MULTI-ZONE TRAFFIC
   - Pure curvilinear (s, d) simulation; runs headless in Node.js or in 3D
   - IDM car-following + 2-vehicle forward lookahead (brake-wave anticipation)
   - Autobahn mirror & TTC safety check with smooth mid-maneuver aborts
   - Player turn-signal cooperative yielding & courtesy headlight flashes
   - Move-Over law for shoulder hazards/radars + radar speed-trap compliance
   - Highway exit-taking & on-ramp zipper merging
   - Curve/ramp lateral-G cornering, body roll & urban city traffic behavior
   - Code-3 emergency cruiser priority in Lane 0
   ========================================================================== */

(function (root) {
  'use strict';

  const VehiclesMod =
    typeof window !== 'undefined' && window.HighwayVehicles
      ? window.HighwayVehicles
      : typeof require === 'function'
      ? require('./vehicles.js')
      : null;

  const ARCHETYPES = VehiclesMod
    ? VehiclesMod.ARCHETYPES
    : {
        hatchback: { id: 'hatchback', length: 4.10, width: 1.78, minSpeedKmh: 82, maxSpeedKmh: 118 },
        sedan: { id: 'sedan', length: 4.65, width: 1.84, minSpeedKmh: 88, maxSpeedKmh: 132 },
        wagon: { id: 'wagon', length: 4.78, width: 1.86, minSpeedKmh: 90, maxSpeedKmh: 134 },
        suv: { id: 'suv', length: 4.82, width: 1.94, minSpeedKmh: 86, maxSpeedKmh: 128 },
        coupe: { id: 'coupe', length: 4.55, width: 1.88, minSpeedKmh: 102, maxSpeedKmh: 142 },
        pickup: { id: 'pickup', length: 5.38, width: 2.00, minSpeedKmh: 78, maxSpeedKmh: 112 },
        van: { id: 'van', length: 6.35, width: 2.16, minSpeedKmh: 74, maxSpeedKmh: 98 },
        taxi: { id: 'taxi', length: 4.66, width: 1.84, minSpeedKmh: 86, maxSpeedKmh: 122 },
        semi: { id: 'semi', length: 12.20, width: 2.42, minSpeedKmh: 68, maxSpeedKmh: 90 },
        bus: { id: 'bus', length: 11.40, width: 2.45, minSpeedKmh: 72, maxSpeedKmh: 94 },
        police: { id: 'police', length: 4.74, width: 1.88, minSpeedKmh: 98, maxSpeedKmh: 132 }
      };

  const LANE_CENTERS = [-5.55, -1.85, 1.85, 5.55];
  const EXIT_LANE_CENTER_D = 9.25;
  const LANE_SPEED_BANDS_KMH = [
    [118, 138], // Lane 0: fast passing lane
    [104, 122], // Lane 1: brisk cruise
    [88, 108],  // Lane 2: moderate cruise
    [72, 92]    // Lane 3: heavy trucks, buses & slower cruisers
  ];

  const PERSONALITIES = {
    calm: { speedBiasKmh: -4, headway: 1.75, minGap: 7.8, accelScale: 0.88, decel: 2.3, politeness: 0.56, lcThreshold: 0.58 },
    commuter: { speedBiasKmh: 0, headway: 1.50, minGap: 6.8, accelScale: 1.00, decel: 2.7, politeness: 0.44, lcThreshold: 0.48 },
    brisk: { speedBiasKmh: 6, headway: 1.32, minGap: 6.0, accelScale: 1.15, decel: 3.1, politeness: 0.34, lcThreshold: 0.42 },
    spirited: { speedBiasKmh: 11, headway: 1.18, minGap: 5.4, accelScale: 1.28, decel: 3.4, politeness: 0.24, lcThreshold: 0.32 },
    heavy: { speedBiasKmh: -2, headway: 2.05, minGap: 9.5, accelScale: 0.68, decel: 2.1, politeness: 0.65, lcThreshold: 0.66 }
  };

  const KMH_TO_MS = 1 / 3.6;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function createRng(seed) {
    let state = (seed >>> 0) || 190311;
    return function next() {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function getWeatherModifiers(weather) {
    if (!weather) {
      return { speedScale: 1.0, headwayScale: 1.0, accelScale: 1.0, decelScale: 1.0, lcScale: 1.0, latGripScale: 1.0 };
    }
    if (weather.precip === 'snow') {
      return { speedScale: 0.76, headwayScale: 1.42, accelScale: 0.70, decelScale: 0.72, lcScale: 1.38, latGripScale: 0.68 };
    }
    if (weather.precip === 'rain') {
      return { speedScale: 0.88, headwayScale: 1.22, accelScale: 0.85, decelScale: 0.85, lcScale: 1.15, latGripScale: 0.85 };
    }
    return { speedScale: 1.0, headwayScale: 1.0, accelScale: 1.0, decelScale: 1.0, lcScale: 1.0, latGripScale: 1.0 };
  }

  function createEmptyStats() {
    return {
      spawned: 0,
      despawned: 0,
      laneChangesStarted: 0,
      laneChangesCompleted: 0,
      laneChangesAborted: 0,
      ttcAborts: 0,
      npcCollisions: 0,
      hornYields: 0,
      cooperativeYields: 0,
      moveOvers: 0,
      exitsTaken: 0,
      onRampMerges: 0
    };
  }

  class HighwayTraffic {
    constructor(scene, env, options) {
      this.scene = scene || null;
      this.env = env || null;
      const opts = options || {};

      this.targetCount = opts.targetCount !== undefined ? opts.targetCount : 20;
      this.rng = opts.seed !== undefined ? createRng(opts.seed) : Math.random;
      this.castShadow = !!opts.castShadow;

      this.vehicles = [];
      this.nextId = 1;
      this.simTime = 0;

      this.laneBuckets = [[], [], [], []];
      this.stats = createEmptyStats();
    }

    pickArchetypeForLane(lane, isCity) {
      const r = this.rng();
      const hasEv = !!ARCHETYPES.ev_hyper;
      const hasDrift = !!ARCHETYPES.drift_coupe;

      if (isCity) {
        if (lane === 3) {
          if (r < 0.24) return 'taxi';
          if (r < 0.42) return 'bus';
          if (r < 0.58) return 'van';
          if (r < 0.76) return 'hatchback';
          if (r < 0.90) return 'sedan';
          return 'suv';
        }
        if (lane === 2) {
          if (r < 0.24) return 'taxi';
          if (r < 0.36) return 'bus';
          if (r < 0.54) return 'hatchback';
          if (r < 0.74) return 'sedan';
          if (r < 0.88) return 'suv';
          if (r < 0.96) return 'van';
          return 'police';
        }
        if (lane === 1) {
          if (r < 0.20) return 'taxi';
          if (r < 0.40) return 'sedan';
          if (r < 0.58) return 'hatchback';
          if (r < 0.74) return 'suv';
          if (r < 0.86) return 'coupe';
          if (r < 0.91 && hasEv) return 'ev_hyper';
          if (r < 0.95 && hasDrift) return 'drift_coupe';
          return 'police';
        }
        // City Lane 0
        if (r < 0.16) return 'taxi';
        if (r < 0.40) return 'sedan';
        if (r < 0.58) return 'coupe';
        if (r < 0.72) return 'suv';
        if (r < 0.82) return 'hatchback';
        if (r < 0.89 && hasEv) return 'ev_hyper';
        if (r < 0.95 && hasDrift) return 'drift_coupe';
        return 'police';
      }

      if (lane === 3) {
        if (r < 0.18) return 'semi';
        if (r < 0.26) return 'bus';
        if (r < 0.40) return 'van';
        if (r < 0.56) return 'pickup';
        if (r < 0.74) return 'hatchback';
        if (r < 0.84) return 'wagon';
        if (r < 0.92) return 'taxi';
        return 'suv';
      }
      if (lane === 2) {
        if (r < 0.05) return 'semi';
        if (r < 0.09) return 'bus';
        if (r < 0.15) return 'van';
        if (r < 0.25) return 'pickup';
        if (r < 0.42) return 'hatchback';
        if (r < 0.66) return 'sedan';
        if (r < 0.78) return 'wagon';
        if (r < 0.90) return 'suv';
        return 'taxi';
      }
      if (lane === 1) {
        if (r < 0.03) return 'police';
        if (r < 0.09) return 'pickup';
        if (r < 0.21) return 'hatchback';
        if (r < 0.50) return 'sedan';
        if (r < 0.65) return 'wagon';
        if (r < 0.82) return 'suv';
        if (r < 0.88) return 'taxi';
        if (r < 0.92 && hasEv) return 'ev_hyper';
        if (r < 0.95 && hasDrift) return 'drift_coupe';
        return 'coupe';
      }
      // Lane 0 (fast passing lane)
      if (r < 0.04) return 'police';
      if (r < 0.34) return 'coupe';
      if (r < 0.66) return 'sedan';
      if (r < 0.80) return 'wagon';
      if (r < 0.86 && hasEv) return 'ev_hyper';
      if (r < 0.91 && hasDrift) return 'drift_coupe';
      return 'suv';
    }

    pickPersonality(typeKey) {
      if (typeKey === 'semi' || typeKey === 'bus' || typeKey === 'van') return 'heavy';
      if (typeKey === 'coupe' || typeKey === 'police' || typeKey === 'ev_hyper' || typeKey === 'drift_coupe') {
        const r = this.rng();
        if (r < 0.32) return 'spirited';
        return r < 0.78 ? 'brisk' : 'commuter';
      }
      const r = this.rng();
      if (r < 0.24) return 'calm';
      if (r < 0.66) return 'commuter';
      if (r < 0.88) return 'brisk';
      return typeKey === 'sedan' || typeKey === 'suv' || typeKey === 'wagon' ? 'spirited' : 'brisk';
    }

    createNPC(s, lane, initialSpeedMs, forcedTypeKey) {
      const safeLane = clamp(lane !== undefined ? lane : 2, 0, 3);
      const zoneInfo = this.env && typeof this.env.getZoneInfo === 'function' ? this.env.getZoneInfo(s) : null;
      const isCity = !!(zoneInfo && zoneInfo.zone === 'city');

      const typeKey = forcedTypeKey || this.pickArchetypeForLane(safeLane, isCity);
      const spec = ARCHETYPES[typeKey] || ARCHETYPES.sedan;
      const personalityName = this.pickPersonality(typeKey);
      const pProfile = PERSONALITIES[personalityName];
      const band = LANE_SPEED_BANDS_KMH[safeLane];

      const specMin = spec.minSpeedKmh > 0 ? spec.minSpeedKmh : 76;
      const specMax = spec.maxSpeedKmh > 0 ? Math.min(spec.maxSpeedKmh, 152) : 142;

      const randBandKmh = band[0] + this.rng() * (band[1] - band[0]);
      const clampedKmh = clamp(
        randBandKmh + pProfile.speedBiasKmh + (this.rng() - 0.5) * 5,
        specMin,
        specMax
      );
      const desiredSpeed = clampedKmh * KMH_TO_MS;
      const laneOffsetBias = (this.rng() - 0.5) * 0.20;

      let preferredLane = safeLane;
      if (typeKey === 'semi' || typeKey === 'bus') {
        preferredLane = 3;
      } else if (typeKey === 'van' || typeKey === 'pickup') {
        preferredLane = this.rng() < 0.78 ? 3 : 2;
      } else if (typeKey === 'coupe' || typeKey === 'police' || typeKey === 'ev_hyper' || typeKey === 'drift_coupe') {
        preferredLane = this.rng() < 0.55 ? 1 : 2;
      } else {
        preferredLane = clamp(safeLane + (this.rng() < 0.38 ? 1 : 0), 1, 3);
      }

      let meshObj = null;
      if (this.scene && VehiclesMod && VehiclesMod.createVehicleMesh) {
        meshObj = VehiclesMod.createVehicleMesh({
          archetype: typeKey,
          color: VehiclesMod.pickColor(typeKey, this.rng),
          castShadow: this.castShadow
        });
        this.scene.add(meshObj.group);
      }

      const baseAccel =
        typeKey === 'coupe' || typeKey === 'ev_hyper' || typeKey === 'drift_coupe'
          ? 2.25
          : typeKey === 'semi'
          ? 0.92
          : typeKey === 'bus'
          ? 1.05
          : typeKey === 'van'
          ? 1.25
          : 1.55;

      const code3Active = typeKey === 'police' && safeLane === 0 && this.rng() < 0.65;

      const npc = {
        id: this.nextId++,
        isPlayer: false,
        typeKey,
        personality: personalityName,
        isHeavy: typeKey === 'semi' || typeKey === 'bus' || typeKey === 'van',
        length: spec.length || 4.65,
        width: spec.width || 1.84,
        s,
        d: LANE_CENTERS[safeLane] + laneOffsetBias,
        lane: safeLane,
        preferredLane,
        laneOffsetBias,

        // Longitudinal IDM dynamics
        v: initialSpeedMs !== undefined ? initialSpeedMs : desiredSpeed,
        accel: 0,
        desiredSpeed: code3Active ? Math.max(desiredSpeed, 134 * KMH_TO_MS) : desiredSpeed,
        timeHeadway: pProfile.headway + (this.rng() - 0.5) * 0.25,
        minGap: pProfile.minGap + (this.rng() - 0.5) * 1.4,
        maxAccel: baseAccel * pProfile.accelScale + this.rng() * 0.25,
        comfortDecel: pProfile.decel + (this.rng() - 0.5) * 0.4,

        // MOBIL lane-changing traits
        politeness: pProfile.politeness + (this.rng() - 0.5) * 0.10,
        lcThreshold: pProfile.lcThreshold + (this.rng() - 0.5) * 0.10,
        decisionTimer: 0.25 + this.rng() * 0.85,
        laneChangeCooldown:
          personalityName === 'spirited' ? 3.5 + this.rng() * 5.5 : 5.0 + this.rng() * 10.0,
        passingBoostTimer: 0,

        // Lane-change state machine
        laneState: 'KEEP',
        targetLane: safeLane,
        signalTimer: 0,
        blinkerDir: 0,
        startD: LANE_CENTERS[safeLane] + laneOffsetBias,
        targetD: LANE_CENTERS[safeLane] + laneOffsetBias,
        changeElapsed: 0,
        changeDuration: 2.8,

        // Cognitive behaviors: exit-taking, ramp merging, cooperative yield, Code-3
        wantsExit: !isCity && !code3Active && this.rng() < 0.22,
        exitingState: 'NONE',
        exitedExitS: null,
        exitCountedSlot: -1,
        mergeEndS: null,
        mergeCenterD: EXIT_LANE_CENTER_D,
        mergeCounted: false,
        coopYieldTimer: 0,
        coopYieldCooldown: 0,
        courtesyFlashTimer: 0,
        hazardFlashTimer: 0,
        emergencyYieldTimer: 0,
        movedOverKey: null,
        code3Active,

        // Visuals & interaction
        yaw: 0,
        roll: 0,
        steerAngle: 0,
        bumpLatVel: 0,
        braking: false,
        collisionTimer: 0,
        hitCooldown: 0,
        hornUrgencyTimer: 0,
        hornYielding: false,
        glareAccum: 0,
        glareFlashTimer: 0,
        glareCooldown: 0,
        passedByPlayer: false,
        meshObj
      };

      if (isCity) {
        const citySpeedMs = this.getCityLaneDesiredMs(npc, zoneInfo);
        if (initialSpeedMs === undefined) {
          npc.v = citySpeedMs;
        }
      }

      this.vehicles.push(npc);
      this.stats.spawned++;
      return npc;
    }

    removeNPCAt(index) {
      const npc = this.vehicles[index];
      if (!npc) return;
      if (npc.meshObj && this.scene) {
        this.scene.remove(npc.meshObj.group);
      }
      this.vehicles.splice(index, 1);
      this.stats.despawned++;
    }

    reset(playerS, playerLane, weather) {
      for (let i = this.vehicles.length - 1; i >= 0; i--) {
        if (this.vehicles[i].meshObj && this.scene) {
          this.scene.remove(this.vehicles[i].meshObj.group);
        }
      }
      this.vehicles.length = 0;
      this.simTime = 0;
      this.stats = createEmptyStats();

      const pS = playerS || 0;
      const pLane = playerLane !== undefined ? playerLane : 2;
      const speedScale = getWeatherModifiers(weather).speedScale;

      const initialTarget = Math.min(this.targetCount, 17);
      let attempts = 0;
      while (this.vehicles.length < initialTarget && attempts < 160) {
        attempts++;
        const lane = Math.floor(this.rng() * 4);
        const minAhead = lane === pLane ? 115 : 48;
        const s = pS + minAhead + this.rng() * 425;
        this.trySpawnAt(s, lane, pS, true, speedScale);
      }
    }

    trySpawnAt(s, lane, playerS, ignoreSpeedMatch, weatherSpeedScale) {
      const zoneInfo = this.env && typeof this.env.getZoneInfo === 'function' ? this.env.getZoneInfo(s) : null;
      const isCity = !!(zoneInfo && zoneInfo.zone === 'city');
      const typeKey = this.pickArchetypeForLane(lane, isCity);
      const spec = ARCHETYPES[typeKey] || ARCHETYPES.sedan;
      const halfNewL = (spec.length || 4.65) * 0.5;
      const wScale = weatherSpeedScale !== undefined ? weatherSpeedScale : 1.0;

      let lanesOccupiedInSlice = 0;
      const laneOccupiedMask = [false, false, false, false];
      let nearestAhead = null;
      let nearestAheadDist = Infinity;

      for (let i = 0; i < this.vehicles.length; i++) {
        const other = this.vehicles[i];
        const absDs = Math.abs(other.s - s);
        const halfSum = other.length * 0.5 + halfNewL;

        if (absDs < halfSum + 22) {
          if (!laneOccupiedMask[other.lane]) {
            laneOccupiedMask[other.lane] = true;
            lanesOccupiedInSlice++;
          }
          if (other.laneState !== 'KEEP' && other.targetLane !== undefined && !laneOccupiedMask[other.targetLane]) {
            laneOccupiedMask[other.targetLane] = true;
            lanesOccupiedInSlice++;
          }
        }

        const inSameLane =
          other.lane === lane || (other.laneState !== 'KEEP' && other.targetLane === lane);
        if (inSameLane) {
          if (absDs < halfSum + 38) return null;
          if (other.s > s && other.s - s < nearestAheadDist) {
            nearestAheadDist = other.s - s;
            nearestAhead = other;
          }
        }
      }

      if (lanesOccupiedInSlice >= 3 && !laneOccupiedMask[lane]) {
        return null;
      }

      if (Math.abs(s - playerS) < halfNewL + 52) return null;

      const npc = this.createNPC(s, lane, undefined, typeKey);
      if (isCity) {
        npc.v = Math.min(npc.v, this.getCityLaneDesiredMs(npc, zoneInfo) * wScale);
      } else {
        npc.v = npc.desiredSpeed * wScale;
      }
      if (nearestAhead && nearestAheadDist < (ignoreSpeedMatch ? 85 : 95)) {
        npc.v = Math.min(npc.v, nearestAhead.v);
      }
      return npc;
    }

    trySpawnMergeNPC(exitInfo, playerS, weatherSpeedScale) {
      if (!exitInfo || !exitInfo.inMergeWindow) return null;
      const baseExitS = exitInfo.mergeExitS != null ? exitInfo.mergeExitS : exitInfo.exitS;
      if (baseExitS == null) return null;
      const mergeCenterD = exitInfo.mergeLaneCenterD || EXIT_LANE_CENTER_D;
      const mergeStartS = baseExitS + 185;
      const mergeEndS = baseExitS + 420;
      const minS = Math.max(mergeStartS, playerS + 45);
      const maxS = Math.min(baseExitS + 350, playerS + 360);
      if (minS >= maxS) return null;

      const spawnS = minS + this.rng() * (maxS - minS);
      if (Math.abs(spawnS - playerS) < 42) return null;

      let activeMergeCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const other = this.vehicles[i];
        if (other.laneState === 'MERGING') activeMergeCount++;
        if (other.d > 7.0 && Math.abs(other.s - spawnS) < 42) return null;
      }
      if (activeMergeCount >= 2) return null;

      const r = this.rng();
      const typeKey = r < 0.34 ? 'sedan' : r < 0.62 ? 'hatchback' : r < 0.82 ? 'suv' : 'pickup';
      const mergeV = (66 + this.rng() * 5) * KMH_TO_MS * (weatherSpeedScale || 1.0);

      const npc = this.createNPC(spawnS, 3, mergeV, typeKey);
      npc.wantsExit = false;
      npc.d = mergeCenterD;
      npc.laneState = 'MERGING';
      npc.targetLane = 3;
      npc.blinkerDir = -1;
      npc.mergeEndS = mergeEndS;
      npc.mergeCenterD = mergeCenterD;
      npc.desiredSpeed = clamp(npc.desiredSpeed, 80 * KMH_TO_MS, 96 * KMH_TO_MS);
      return npc;
    }

    getCityLaneDesiredMs(npc, zoneInfo) {
      const cityLimit = (zoneInfo && zoneInfo.city && zoneInfo.city.speedLimitKmh) || 78;
      const laneScale = [1.03, 0.95, 0.86, 0.78][npc.lane] || 0.88;
      const pBias =
        npc.personality === 'spirited'
          ? 1.06
          : npc.personality === 'brisk'
          ? 1.02
          : npc.personality === 'calm'
          ? 0.94
          : npc.personality === 'heavy'
          ? 0.92
          : 0.98;
      let targetKmh = clamp(cityLimit * laneScale * pBias, 54, Math.max(85, cityLimit + 5));

      // Gently moderate speed near cross-street intersections (~every 280m)
      const crossMod = ((npc.s % 280) + 280) % 280;
      if (crossMod < 24 || crossMod > 256) {
        targetKmh *= 0.86;
      }
      return targetKmh * KMH_TO_MS;
    }

    computeIDMAccel(v, desiredSpeed, timeHeadway, minGap, maxAccel, comfortDecel, gap, leaderV) {
      const vRatio = Math.pow(Math.max(0, v) / Math.max(desiredSpeed, 1), 4);
      if (gap === null || gap > 220) {
        return clamp(maxAccel * (1 - vRatio), -4.5, maxAccel * 1.15);
      }
      const effGap = Math.max(0.35, gap);
      const dv = v - leaderV;
      const sStar =
        minGap +
        Math.max(0, v * timeHeadway + (v * dv) / (2 * Math.sqrt(maxAccel * comfortDecel)));
      const ratio = sStar / effGap;
      return clamp(maxAccel * (1 - vRatio - ratio * ratio), -8.8, maxAccel * 1.15);
    }

    rebuildLaneBuckets(player) {
      for (let l = 0; l < 4; l++) {
        this.laneBuckets[l].length = 0;
      }

      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v.laneState === 'MERGING') continue;
        if (v.laneState === 'EXITING' && v.d > 7.45) continue;

        this.laneBuckets[v.lane].push(v);
        if (v.laneState !== 'KEEP' && v.laneState !== 'EXITING' && v.targetLane !== v.lane) {
          this.laneBuckets[v.targetLane].push(v);
        }
      }

      if (player) {
        const pWrap = {
          id: -1,
          isPlayer: true,
          s: player.s,
          d: player.d,
          v: Math.max(0, player.speed || 0),
          accel: player.accel || 0,
          braking: !!(player.braking || (player.accel !== undefined && player.accel < -1.2)),
          length: player.length || 4.58,
          width: player.width || 1.88
        };
        for (let l = 0; l < 4; l++) {
          if (Math.abs(player.d - LANE_CENTERS[l]) < 2.38) {
            this.laneBuckets[l].push(pWrap);
          }
        }
      }

      for (let l = 0; l < 4; l++) {
        this.laneBuckets[l].sort((a, b) => a.s - b.s);
      }
    }

    findNeighborsInLane(lane, s, length, selfId) {
      const list = this.laneBuckets[lane];
      let leader = null;
      let leader2 = null;
      let follower = null;

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item.id === selfId) continue;
        if (item.s >= s) {
          if (!leader) {
            leader = item;
          } else {
            leader2 = item;
            break;
          }
        } else {
          follower = item;
        }
      }

      const halfSelf = length * 0.5;
      const gapAhead = leader ? leader.s - leader.length * 0.5 - (s + halfSelf) : null;
      const gapAhead2 = leader2 ? leader2.s - leader2.length * 0.5 - (s + halfSelf) : null;
      const gapBehind = follower ? s - halfSelf - (follower.s + follower.length * 0.5) : null;

      return { leader, leader2, follower, gapAhead, gapAhead2, gapBehind };
    }

    findSlipLaneLeader(npc) {
      let best = null;
      let bestGap = Infinity;
      const halfSelf = npc.length * 0.5;
      for (let i = 0; i < this.vehicles.length; i++) {
        const other = this.vehicles[i];
        if (other.id === npc.id) continue;
        if (other.d <= 7.25) continue;
        if (other.s > npc.s) {
          const gap = other.s - other.length * 0.5 - (npc.s + halfSelf);
          if (gap < bestGap) {
            bestGap = gap;
            best = other;
          }
        }
      }
      return { leader: best, gapAhead: best ? bestGap : null };
    }

    computeTargetLaneMinTTC(npc, targetLane, player) {
      const list = this.laneBuckets[targetLane];
      const halfSelf = npc.length * 0.5;
      let minTTC = Infinity;
      let seenPlayer = false;

      const evalRearItem = (item) => {
        if (!item || item.id === npc.id) return;
        const halfOther = (item.length || 4.6) * 0.5;
        if (item.s <= npc.s + halfSelf + halfOther) {
          const gapBehind = npc.s - halfSelf - (item.s + halfOther);
          if (gapBehind <= 0) {
            if (item.s <= npc.s + 0.5) minTTC = 0;
            return;
          }
          const closingSpeed = (item.v || 0) - npc.v;
          if (closingSpeed > 0.5) {
            const ttc = gapBehind / closingSpeed;
            if (ttc < minTTC) minTTC = ttc;
          }
        }
      };

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item.isPlayer) seenPlayer = true;
        evalRearItem(item);
      }

      if (player && !seenPlayer && Math.abs((player.d || 0) - LANE_CENTERS[targetLane]) < 2.55) {
        evalRearItem({
          id: -1,
          isPlayer: true,
          s: player.s || 0,
          v: Math.max(0, player.speed || 0),
          length: player.length || 4.58
        });
      }

      return minTTC;
    }

    hasReservationConflict(targetLane, s, selfLength, selfId) {
      const halfL = (selfLength || 5.0) * 0.5;
      for (let i = 0; i < this.vehicles.length; i++) {
        const other = this.vehicles[i];
        if (other.id === selfId) continue;
        if (
          other.laneState !== 'KEEP' &&
          other.laneState !== 'MERGING' &&
          other.laneState !== 'EXITING' &&
          other.targetLane === targetLane
        ) {
          if (Math.abs(other.s - s) < halfL + other.length * 0.5 + 22) return true;
        }
      }
      return false;
    }

    evaluateLaneChange(npc, targetLane, aSelfCurr, weatherMod, player, exitBiasRight) {
      if (targetLane < 0 || targetLane > 3) return null;
      if (this.hasReservationConflict(targetLane, npc.s, npc.length, npc.id)) return null;

      // Heavy vehicles (semi, bus, van) stay out of the leftmost fast passing lane
      if (npc.isHeavy && targetLane === 0) return null;
      if ((npc.typeKey === 'semi' || npc.typeKey === 'bus') && targetLane === 1) return null;

      const { leader, follower, gapAhead, gapBehind } = this.findNeighborsInLane(
        targetLane,
        npc.s,
        npc.length,
        npc.id
      );

      const minFrontGap = Math.max(12.5, npc.v * 0.95 * weatherMod.headwayScale);
      if (gapAhead !== null && gapAhead < minFrontGap) return null;

      // Autobahn Mirror & TTC safety check: block lane change when TTC < 4.2s
      const minRearTTC = this.computeTargetLaneMinTTC(npc, targetLane, player);
      if (minRearTTC < 4.2) return null;

      if (follower) {
        const minRearGap = Math.max(14.0, follower.v * 0.95 * weatherMod.headwayScale);
        if (gapBehind < minRearGap) return null;
        if (follower.v > npc.v) {
          const closingExtra = (follower.v - npc.v) * 3.1 + 12.0;
          if (gapBehind < closingExtra) return null;
        }
      }

      const effV0 = npc.desiredSpeed * weatherMod.speedScale;
      const effT = npc.timeHeadway * weatherMod.headwayScale;
      const effA = npc.maxAccel * weatherMod.accelScale;
      const effB = npc.comfortDecel * weatherMod.decelScale;

      const aSelfNew = this.computeIDMAccel(
        npc.v,
        effV0,
        effT,
        npc.minGap,
        effA,
        effB,
        gapAhead,
        leader ? leader.v : 0
      );

      let followerDecelPenalty = 0;
      if (follower) {
        const { leader: fCurrLeader, gapAhead: fOldGap } = this.findNeighborsInLane(
          targetLane,
          follower.s,
          follower.length,
          follower.id
        );
        const fT = (follower.timeHeadway || 1.4) * weatherMod.headwayScale;
        const fS0 = follower.minGap || 7.0;
        const fA = (follower.maxAccel || 1.8) * weatherMod.accelScale;
        const fB = (follower.comfortDecel || 2.6) * weatherMod.decelScale;
        const fV0 = (follower.desiredSpeed || Math.max(follower.v, 30)) * weatherMod.speedScale;

        const aFold = this.computeIDMAccel(
          follower.v,
          fV0,
          fT,
          fS0,
          fA,
          fB,
          fOldGap,
          fCurrLeader ? fCurrLeader.v : 0
        );
        const aFnew = this.computeIDMAccel(
          follower.v,
          fV0,
          fT,
          fS0,
          fA,
          fB,
          gapBehind,
          npc.v
        );

        if (aFnew < -2.0) return null;
        followerDecelPenalty = Math.max(0, aFold - aFnew);
      }

      const effThreshold = npc.lcThreshold * weatherMod.lcScale;
      const movingRight = targetLane > npc.lane;

      if (movingRight) {
        // Fast-lane courtesy yield if faster vehicle approaches behind in Lane 0 or 1
        let courtesyBonus = 0;
        if (npc.lane === 0 || npc.lane === 1) {
          const { follower: rearInCurr, gapBehind: rearGapCurr } = this.findNeighborsInLane(
            npc.lane,
            npc.s,
            npc.length,
            npc.id
          );
          if (rearInCurr && rearInCurr.v > npc.v + 4.0) {
            const dynRange = Math.min(130, 48 + Math.max(0, rearInCurr.v - npc.v) * 2.5);
            if (rearGapCurr < dynRange) {
              courtesyBonus = npc.lane === 0 ? 0.54 : 0.34;
            }
          }
        }

        const exitUrgency = exitBiasRight || 0;
        const minRightAhead =
          exitUrgency > 0 || courtesyBonus > 0 ? Math.max(20, npc.v * 1.05) : Math.max(52, npc.v * 2.3);
        if (gapAhead !== null && gapAhead < minRightAhead) return null;

        const rightBias = targetLane <= npc.preferredLane ? 0.34 : 0.16;
        const incentive =
          aSelfNew - aSelfCurr - npc.politeness * followerDecelPenalty + rightBias + courtesyBonus + exitUrgency;
        if (incentive > effThreshold && aSelfNew > (exitUrgency > 0 ? -0.9 : -0.25)) {
          return incentive;
        }
        return null;
      } else {
        // Exiters preparing to exit do not change left away from the exit
        if (exitBiasRight > 0) return null;

        const { leader: currLeader, gapAhead: currGap } = this.findNeighborsInLane(
          npc.lane,
          npc.s,
          npc.length,
          npc.id
        );
        if (!currLeader || currGap > 95) return null;
        const impeded = currLeader.v < effV0 * 0.93 || currLeader.v < 12;
        if (!impeded) return null;

        const incentive = aSelfNew - aSelfCurr - npc.politeness * followerDecelPenalty;
        const threshold = currLeader.v < 8 && currGap < 55 ? 0.24 : effThreshold;
        if (incentive > threshold) {
          return incentive;
        }
        return null;
      }
    }

    isTargetLaneSafeToEnter(npc, weatherMod, player) {
      if (this.hasReservationConflict(npc.targetLane, npc.s, npc.length, npc.id)) return { safe: false, ttcSurge: false };
      const { follower, gapAhead, gapBehind } = this.findNeighborsInLane(
        npc.targetLane,
        npc.s,
        npc.length,
        npc.id
      );
      const minRearTTC = this.computeTargetLaneMinTTC(npc, npc.targetLane, player);
      if (minRearTTC < 2.6) {
        return { safe: false, ttcSurge: true };
      }
      if (gapAhead !== null && gapAhead < Math.max(10.5, npc.v * 0.85 * weatherMod.headwayScale)) {
        return { safe: false, ttcSurge: false };
      }
      if (follower) {
        if (gapBehind < Math.max(12.0, follower.v * 0.85 * weatherMod.headwayScale)) {
          return { safe: false, ttcSurge: false };
        }
        if (follower.v > npc.v && gapBehind < (follower.v - npc.v) * 2.6 + 10.0) {
          return { safe: false, ttcSurge: true };
        }
      }
      return { safe: true, ttcSurge: false };
    }

    isYieldLaneSafe(npc, targetLane, weatherMod, player) {
      if (targetLane < 0 || targetLane > 3) return false;
      if (this.hasReservationConflict(targetLane, npc.s, npc.length, npc.id)) return false;
      const { follower, gapAhead, gapBehind } = this.findNeighborsInLane(
        targetLane,
        npc.s,
        npc.length,
        npc.id
      );
      const minRearTTC = this.computeTargetLaneMinTTC(npc, targetLane, player);
      if (minRearTTC < 2.8) return false;
      if (gapAhead !== null && gapAhead < Math.max(8.5, npc.v * 0.65 * weatherMod.headwayScale)) {
        return false;
      }
      if (follower) {
        if (gapBehind < Math.max(9.0, follower.v * 0.65 * weatherMod.headwayScale)) return false;
        if (follower.v > npc.v + 1 && gapBehind < (follower.v - npc.v) * 1.9 + 8.0) return false;
      }
      return true;
    }

    abortLaneChangeTTC(npc) {
      npc.laneState = 'KEEP';
      npc.targetLane = npc.lane;
      npc.blinkerDir = 0;
      npc.hornYielding = false;
      npc.hazardFlashTimer = 0.9;
      npc.decisionTimer = 1.15;
      npc.laneChangeCooldown = 2.5;
      this.stats.ttcAborts++;
      this.stats.laneChangesAborted++;
    }

    applyPlayerSignalYield(player, playerSignalMode) {
      if (!player) return;
      const sig = playerSignalMode !== undefined ? playerSignalMode : player.signalMode || 0;
      if (sig !== -1 && sig !== 1) return;

      const playerS = player.s || 0;
      const playerD = player.d || 0;
      let targetLane = -1;

      if (playerD > 7.4 && sig === -1) {
        targetLane = 3;
      } else if (playerD < -7.4 && sig === 1) {
        targetLane = 0;
      } else {
        let pLane = 2;
        let bestDist = Infinity;
        for (let l = 0; l < 4; l++) {
          const dist = Math.abs(playerD - LANE_CENTERS[l]);
          if (dist < bestDist) {
            bestDist = dist;
            pLane = l;
          }
        }
        targetLane = pLane + sig;
      }

      if (targetLane < 0 || targetLane > 3) return;

      for (let i = 0; i < this.vehicles.length; i++) {
        const npc = this.vehicles[i];
        if (npc.coopYieldCooldown > 0 || npc.coopYieldTimer > 0) continue;
        const inTarget =
          npc.lane === targetLane || (npc.laneState !== 'KEEP' && npc.targetLane === targetLane);
        if (!inTarget) continue;

        const isPolite =
          npc.personality === 'calm' || npc.personality === 'commuter' || npc.politeness >= 0.48;
        if (!isPolite) continue;

        const ds = npc.s - playerS;
        if (ds >= -28 && ds <= -3) {
          npc.coopYieldTimer = 3.0;
          npc.coopYieldCooldown = 7.0;
          npc.courtesyFlashTimer = 0.55;
          this.stats.cooperativeYields++;
        }
      }
    }

    applyCode3Priority() {
      for (let i = 0; i < this.vehicles.length; i++) {
        const cruiser = this.vehicles[i];
        if (cruiser.typeKey !== 'police' || !cruiser.code3Active || cruiser.lane !== 0) continue;

        for (let j = 0; j < this.vehicles.length; j++) {
          if (i === j) continue;
          const other = this.vehicles[j];
          if (other.lane !== 0 || other.laneState !== 'KEEP') continue;
          if (other.typeKey === 'police' && other.code3Active) continue;
          const ds = other.s - cruiser.s;
          if (ds > 0 && ds < 135) {
            other.emergencyYieldTimer = Math.max(other.emergencyYieldTimer || 0, 1.5);
          }
        }
      }
    }

    triggerHornYield(player, maxRange) {
      if (!player) return null;
      let closest = null;
      let minDs = Infinity;
      const range = maxRange || 95;
      const playerS = player.s || 0;
      const playerD = player.d || 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const npc = this.vehicles[i];
        const ds = npc.s - playerS;
        const dd = Math.abs(npc.d - playerD);
        if (dd < 2.25 && ds >= 4 && ds <= range && ds < minDs) {
          minDs = ds;
          closest = npc;
        }
      }
      if (closest) {
        closest.hornUrgencyTimer = 3.5;
      }
      return closest;
    }

    getBlindSpotState(player) {
      if (!player) return { left: false, right: false, leftClose: false, rightClose: false };
      let left = false;
      let right = false;
      let leftClose = false;
      let rightClose = false;
      const ps = player.s || 0;
      const pd = player.d || 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const npc = this.vehicles[i];
        const ds = npc.s - ps;
        const halfL = (npc.length || 4.6) * 0.5;
        if (ds > -(halfL + 8.5) && ds < halfL + 3.2) {
          const dd = npc.d - pd;
          if (dd < -2.1 && dd > -5.4) {
            left = true;
            if (Math.abs(ds) < 4.5) leftClose = true;
          } else if (dd > 2.1 && dd < 5.4) {
            right = true;
            if (Math.abs(ds) < 4.5) rightClose = true;
          }
        }
      }
      return { left, right, leftClose, rightClose };
    }

    onPlayerCollision(npc, impactSpeedMs, pushLateral) {
      npc.collisionTimer = 0.95;
      npc.hitCooldown = 0.5;
      npc.hornYielding = false;
      npc.hornUrgencyTimer = 0;
      npc.v = Math.max(4, npc.v - Math.min(10, impactSpeedMs * 0.35));
      npc.accel = -3.0;
      if (pushLateral) {
        npc.bumpLatVel = clamp(pushLateral * 3.0, -1.8, 1.8);
      }
      if (
        npc.laneState === 'SIGNALING' ||
        npc.laneState === 'CHANGING' ||
        npc.laneState === 'EXITING' ||
        npc.laneState === 'MERGING'
      ) {
        if (npc.laneState === 'CHANGING') {
          const approxD = npc.d + (pushLateral || 0);
          let bestLane = npc.lane;
          let bestDist = Infinity;
          for (let l = 0; l < LANE_CENTERS.length; l++) {
            const dist = Math.abs(approxD - LANE_CENTERS[l]);
            if (dist < bestDist) {
              bestDist = dist;
              bestLane = l;
            }
          }
          npc.lane = bestLane;
          npc.targetLane = bestLane;
        } else {
          npc.targetLane = npc.lane;
        }
        npc.laneState = 'KEEP';
        npc.exitingState = 'NONE';
        npc.blinkerDir = 0;
        npc.yaw = 0;
        npc.roll = 0;
        npc.laneChangeCooldown = 5.0;
      }
    }

    step(dt, player, headlightStrength, weather, hornActive, highBeamsActive, playerSignalMode) {
      if (!dt || dt <= 0) return;
      const clampedDt = Math.min(dt, 0.05);
      this.simTime += clampedDt;

      const weatherMod = getWeatherModifiers(weather);
      const playerS = player ? player.s : 0;
      const playerV = player ? Math.max(0, player.speed || 0) : 0;
      const hasZone = !!(this.env && typeof this.env.getZoneInfo === 'function');
      const hasExit = !!(this.env && typeof this.env.getUpcomingExitInfo === 'function');
      const hasCurv = !!(this.env && typeof this.env.getCurvature === 'function');
      const hasRadar = !!(this.env && typeof this.env.getRadarInfo === 'function');
      const hasHazard = !!(this.env && typeof this.env.getShoulderHazardInfo === 'function');
      const hasBounds = !!(this.env && typeof this.env.getRoadBounds === 'function');

      const playerZoneInfo = hasZone ? this.env.getZoneInfo(playerS) : null;
      const playerZone = playerZoneInfo ? playerZoneInfo.zone : 'highway';

      // 1. Despawn out-of-range NPCs and off-ramp exiters when player remains on highway
      for (let i = this.vehicles.length - 1; i >= 0; i--) {
        const npc = this.vehicles[i];
        const ds = npc.s - playerS;
        if (ds < -145 || ds > 590) {
          this.removeNPCAt(i);
          continue;
        }
        if (npc.exitedExitS !== null && npc.d > 7.5 && npc.s > npc.exitedExitS + 25) {
          const playerTakingExit =
            player && player.d >= 7.35 && Math.abs(playerS - npc.exitedExitS) < 180;
          if (playerZone === 'highway' && !playerTakingExit) {
            this.removeNPCAt(i);
            continue;
          }
        }
      }

      // 2. Top up traffic ahead (or behind when driving slowly/stopped) + on-ramp merge spawns
      let spawnTries = 0;
      while (this.vehicles.length < this.targetCount && spawnTries < 12) {
        spawnTries++;
        const lane = Math.floor(this.rng() * 4);
        const spawnBehind = playerV < 22 && this.rng() < 0.25;
        const s = spawnBehind
          ? playerS - 115 - this.rng() * 28
          : playerS + 445 + this.rng() * 105;
        this.trySpawnAt(s, lane, playerS, false, weatherMod.speedScale);
      }

      if (hasExit && playerZone === 'highway' && this.targetCount > 0) {
        const exitProbeA = this.env.getUpcomingExitInfo(playerS);
        const exitProbeB = this.env.getUpcomingExitInfo(playerS + 220);
        const mergeExit =
          exitProbeA && exitProbeA.inMergeWindow
            ? exitProbeA
            : exitProbeB && exitProbeB.inMergeWindow
            ? exitProbeB
            : null;
        if (mergeExit && this.vehicles.length < this.targetCount + 2 && this.rng() < 0.35) {
          this.trySpawnMergeNPC(mergeExit, playerS, weatherMod.speedScale);
        }
      }

      // 3. Build sorted lane neighbor tables
      this.rebuildLaneBuckets(player);

      // Break up 4-lane rolling roadblocks ahead of player so there's always an overtake pocket
      if (player) {
        let minClusterS = Infinity;
        let maxClusterS = -Infinity;
        let lane0Front = null;
        let allLanesBlocked = true;
        for (let l = 0; l < 4; l++) {
          const list = this.laneBuckets[l];
          let firstAhead = null;
          for (let j = 0; j < list.length; j++) {
            const item = list[j];
            if (!item.isPlayer && item.s - playerS > 18 && item.s - playerS < 210) {
              firstAhead = item;
              break;
            }
          }
          if (!firstAhead) {
            allLanesBlocked = false;
            break;
          }
          if (firstAhead.s < minClusterS) minClusterS = firstAhead.s;
          if (firstAhead.s > maxClusterS) maxClusterS = firstAhead.s;
          if (l === 0) lane0Front = firstAhead;
        }
        if (allLanesBlocked && lane0Front && maxClusterS - minClusterS < 20) {
          lane0Front.passingBoostTimer = 3.0;
        }
      }

      if ((hornActive || highBeamsActive) && player) {
        this.triggerHornYield(player, highBeamsActive ? 130 : 95);
      }

      this.applyPlayerSignalYield(player, playerSignalMode);
      this.applyCode3Priority();

      // 4. Longitudinal IDM + Lateral MOBIL & Cognitive AI update per NPC
      const blinkOn = Math.floor(this.simTime * 2.7) % 2 === 0;
      const hlStrength = headlightStrength !== undefined ? headlightStrength : 0.1;

      for (let i = 0; i < this.vehicles.length; i++) {
        const npc = this.vehicles[i];
        if (npc.hitCooldown > 0) npc.hitCooldown = Math.max(0, npc.hitCooldown - clampedDt);
        if (npc.collisionTimer > 0) npc.collisionTimer = Math.max(0, npc.collisionTimer - clampedDt);
        if (npc.hornUrgencyTimer > 0) npc.hornUrgencyTimer = Math.max(0, npc.hornUrgencyTimer - clampedDt);
        if (npc.glareFlashTimer > 0) npc.glareFlashTimer = Math.max(0, npc.glareFlashTimer - clampedDt);
        if (npc.glareCooldown > 0) npc.glareCooldown = Math.max(0, npc.glareCooldown - clampedDt);
        if (npc.passingBoostTimer > 0) npc.passingBoostTimer = Math.max(0, npc.passingBoostTimer - clampedDt);
        if (npc.coopYieldTimer > 0) npc.coopYieldTimer = Math.max(0, npc.coopYieldTimer - clampedDt);
        if (npc.coopYieldCooldown > 0) npc.coopYieldCooldown = Math.max(0, npc.coopYieldCooldown - clampedDt);
        if (npc.courtesyFlashTimer > 0) npc.courtesyFlashTimer = Math.max(0, npc.courtesyFlashTimer - clampedDt);
        if (npc.hazardFlashTimer > 0) npc.hazardFlashTimer = Math.max(0, npc.hazardFlashTimer - clampedDt);
        if (npc.emergencyYieldTimer > 0) npc.emergencyYieldTimer = Math.max(0, npc.emergencyYieldTimer - clampedDt);
        if (npc.laneChangeCooldown > 0) {
          npc.laneChangeCooldown = Math.max(0, npc.laneChangeCooldown - clampedDt);
        }

        const dsPlayer = npc.s - playerS;
        const ddPlayer = player ? Math.abs(npc.d - player.d) : 99;
        const isNightWeather = !!(weather && weather.isNight);
        if (highBeamsActive && player && ddPlayer < 2.25 && dsPlayer >= 7 && dsPlayer <= 65) {
          npc.glareAccum = (npc.glareAccum || 0) + clampedDt * (isNightWeather ? 1.25 : 0.75);
          if (npc.glareAccum >= 1.05 && (npc.glareCooldown || 0) <= 0) {
            npc.glareFlashTimer = 0.78;
            npc.glareCooldown = 6.5;
            npc.glareAccum = 0;
          }
        } else if (npc.glareAccum > 0) {
          npc.glareAccum = Math.max(0, npc.glareAccum - clampedDt * 1.4);
        }

        const zoneInfo = hasZone ? this.env.getZoneInfo(npc.s) : null;
        const zone = zoneInfo ? zoneInfo.zone : 'highway';
        const exitInfo = hasExit && zone === 'highway' ? this.env.getUpcomingExitInfo(npc.s) : null;
        const radarInfo = hasRadar ? this.env.getRadarInfo(npc.s) : null;
        const hazardInfo = hasHazard ? this.env.getShoulderHazardInfo(npc.s) : null;
        const roadBounds = hasBounds ? this.env.getRoadBounds(npc.s) : null;

        const curv = hasCurv ? this.env.getCurvature(npc.s) || 0 : 0;
        const curvAhead = hasCurv
          ? this.env.getCurvature(npc.s + Math.max(25, npc.v * 1.4)) || 0
          : 0;

        // Effective desired speed calculation across highway, radar, move-over, exits, curves & city
        const boostV = npc.passingBoostTimer > 0 ? 1.18 : 1.0;
        const boostA = npc.passingBoostTimer > 0 ? 1.35 : 1.0;
        let effV0 = npc.desiredSpeed * weatherMod.speedScale * boostV;
        const effT = npc.timeHeadway * weatherMod.headwayScale;
        const effA = npc.maxAccel * weatherMod.accelScale * boostA;
        const effB = npc.comfortDecel * weatherMod.decelScale;

        let speedCapActive = false;

        // Player turn-signal cooperative yield
        if (npc.coopYieldTimer > 0) {
          effV0 *= 0.84;
          speedCapActive = true;
        }

        // Move-over law check: Lane 3 within 190m of shoulder hazard or parked radar car
        let moveOverBlockedSlow = false;
        let hazardKey = null;
        if (
          hazardInfo &&
          hazardInfo.distToHazard >= -10 &&
          hazardInfo.distToHazard <= 190
        ) {
          hazardKey = 'H:' + hazardInfo.slot;
        } else if (
          radarInfo &&
          zone === 'highway' &&
          radarInfo.distToRadar >= -10 &&
          radarInfo.distToRadar <= 190
        ) {
          hazardKey = 'R:' + radarInfo.slot;
        }

        if (
          hazardKey &&
          npc.lane === 3 &&
          npc.laneState === 'KEEP' &&
          !(npc.wantsExit && exitInfo && exitInfo.inExitLaneWindow)
        ) {
          if (this.isYieldLaneSafe(npc, 2, weatherMod, player)) {
            if (npc.movedOverKey !== hazardKey) {
              npc.laneState = 'SIGNALING';
              npc.targetLane = 2;
              npc.signalTimer = 0.36;
              npc.blinkerDir = -1;
              npc.hornYielding = false;
              npc.laneChangeCooldown = 0;
              npc.movedOverKey = hazardKey;
              this.stats.laneChangesStarted++;
              this.stats.moveOvers++;
            }
          } else {
            moveOverBlockedSlow = true;
          }
        }
        if (moveOverBlockedSlow) {
          effV0 *= 0.82;
          speedCapActive = true;
        }

        // Radar speed-trap compliance for faster brisk/spirited NPCs within 290m
        if (
          radarInfo &&
          radarInfo.limitKmh &&
          radarInfo.distToRadar >= -10 &&
          radarInfo.distToRadar <= 290 &&
          (npc.personality === 'spirited' || npc.personality === 'brisk' || npc.desiredSpeed > radarInfo.limitKmh * KMH_TO_MS)
        ) {
          const radarCapMs = radarInfo.limitKmh * KMH_TO_MS * 0.98;
          if (radarCapMs < effV0) {
            effV0 = radarCapMs;
            speedCapActive = true;
          }
        }

        // City & ramp zone speed adaptation
        if (zone === 'city') {
          effV0 = Math.min(effV0, this.getCityLaneDesiredMs(npc, zoneInfo) * weatherMod.speedScale);
          speedCapActive = true;
        } else if (zone === 'ramp_in' || zone === 'ramp_out') {
          effV0 = Math.min(effV0, 80 * KMH_TO_MS * weatherMod.speedScale);
          speedCapActive = true;
        }

        // Curve / ramp lateral-G cornering speed cap
        const maxAbsCurv = Math.max(Math.abs(curv), Math.abs(curvAhead));
        if (maxAbsCurv > 0.0025) {
          const aLatComfort =
            (npc.isHeavy ? 3.1 : npc.personality === 'spirited' ? 4.4 : 3.7) * weatherMod.latGripScale;
          const vCurveCap = Math.sqrt(aLatComfort / maxAbsCurv);
          if (vCurveCap < effV0) {
            effV0 = Math.max(9.0, vCurveCap);
            speedCapActive = true;
          }
        }

        // Exit deceleration when committed to off-ramp slip lane
        if (npc.laneState === 'EXITING' || npc.exitingState === 'EXITING') {
          effV0 = Math.min(effV0, 72 * KMH_TO_MS * weatherMod.speedScale);
          speedCapActive = true;
        } else if (
          npc.wantsExit &&
          exitInfo &&
          exitInfo.distToExit >= -15 &&
          exitInfo.distToExit <= 220 &&
          npc.lane < 3
        ) {
          effV0 = Math.min(effV0, 86 * KMH_TO_MS * weatherMod.speedScale);
          speedCapActive = true;
        }

        // Longitudinal car-following (IDM + 2-vehicle forward lookahead)
        let l1 = null;
        let l1_2 = null;
        let g1 = null;
        let g1_2 = null;

        if (npc.laneState === 'MERGING' || (npc.laneState === 'EXITING' && npc.d > 7.45)) {
          const slip = this.findSlipLaneLeader(npc);
          l1 = slip.leader;
          g1 = slip.gapAhead;
        } else {
          const n1 = this.findNeighborsInLane(npc.lane, npc.s, npc.length, npc.id);
          l1 = n1.leader;
          l1_2 = n1.leader2;
          g1 = n1.gapAhead;
          g1_2 = n1.gapAhead2;
        }

        // On-ramp zipper merge speed-matching with Lane 3
        if (npc.laneState === 'MERGING') {
          const lane3N = this.findNeighborsInLane(3, npc.s, npc.length, npc.id);
          if (lane3N.follower && lane3N.gapBehind < 26 && lane3N.follower.v > npc.v) {
            effV0 = clamp(Math.max(effV0, lane3N.follower.v + 2.5), 18, 28);
          } else if (lane3N.leader && lane3N.gapAhead !== null && lane3N.gapAhead < 45) {
            effV0 = clamp(lane3N.leader.v * 0.96, 16, 26);
          } else {
            effV0 = Math.max(effV0, 23 * weatherMod.speedScale);
          }
        }

        let targetAccel = this.computeIDMAccel(
          npc.v,
          effV0,
          effT,
          npc.minGap,
          effA,
          effB,
          g1,
          l1 ? l1.v : 0
        );

        // Smooth anticipatory braking when slowing for speed caps (courtesy yield, move-over, radar, curve, city)
        if (speedCapActive && npc.v > effV0 + 0.5) {
          const capDecel = -Math.min(effB * 0.88, Math.max(0.8, (npc.v - effV0) * 0.6));
          if (capDecel < targetAccel) targetAccel = capDecel;
        }
        if (speedCapActive && (g1 === null || g1 > 65) && targetAccel < -effB * 1.15) {
          targetAccel = -effB * 1.15;
        }

        // 2-vehicle forward lookahead (brake-wave anticipation)
        if (l1_2 && g1_2 !== null && g1_2 < 220) {
          const l2Braking = !!(l1_2.braking || (l1_2.accel !== undefined && l1_2.accel < -1.2));
          const l2Slower = !!(l1 && l1_2.v < l1.v - 3.5);
          if (l2Braking || l2Slower) {
            const waveGap = Math.max(1.0, g1_2 - (l1 ? l1.length + npc.minGap * 0.45 : 0));
            const waveTargetV = l2Braking ? Math.max(0, l1_2.v - 1.5) : l1_2.v;
            const aLookahead = this.computeIDMAccel(
              npc.v,
              effV0,
              effT,
              npc.minGap,
              effA,
              effB,
              waveGap,
              waveTargetV
            );
            const smoothWaveAccel = Math.max(aLookahead, -effB * 1.25);
            if (smoothWaveAccel < targetAccel) {
              targetAccel = smoothWaveAccel;
            }
          }
        }

        let effectiveLeader = l1;
        let effectiveGap = g1;

        if (npc.laneState !== 'KEEP' && npc.laneState !== 'EXITING' && npc.laneState !== 'MERGING' && npc.targetLane !== npc.lane) {
          const { leader: l2, gapAhead: g2 } = this.findNeighborsInLane(
            npc.targetLane,
            npc.s,
            npc.length,
            npc.id
          );
          const a2 = this.computeIDMAccel(
            npc.v,
            effV0,
            effT,
            npc.minGap,
            effA,
            effB,
            g2,
            l2 ? l2.v : 0
          );
          if (a2 < targetAccel) targetAccel = a2;
          if (g2 !== null && (effectiveGap === null || g2 < effectiveGap)) {
            effectiveGap = g2;
            effectiveLeader = l2;
          }
        }

        // Jerk limiting
        const urgentClosing =
          effectiveGap !== null &&
          effectiveGap < Math.max(7.0, npc.v * 0.5) &&
          effectiveLeader &&
          npc.v > effectiveLeader.v + 1.5;
        const maxJerkUp = 3.2 * weatherMod.accelScale;
        const maxJerkDown = urgentClosing ? 14.0 : 4.4;

        const dAccel = targetAccel - npc.accel;
        if (dAccel > 0) {
          npc.accel += Math.min(dAccel, maxJerkUp * clampedDt);
        } else {
          npc.accel += Math.max(dAccel, -maxJerkDown * clampedDt);
        }

        if (npc.collisionTimer > 0) {
          npc.accel = Math.min(npc.accel, -1.5);
        }

        npc.v = Math.max(0, npc.v + npc.accel * clampedDt);
        npc.s += npc.v * clampedDt;

        // Safety separation floor against NPC leaders
        if (effectiveLeader && !effectiveLeader.isPlayer && effectiveGap !== null) {
          const minPhysicalS =
            effectiveLeader.s - (effectiveLeader.length + npc.length) * 0.5 - 0.8;
          if (npc.s > minPhysicalS) {
            npc.s = minPhysicalS;
            npc.v = Math.min(npc.v, effectiveLeader.v * 0.96);
            npc.accel = Math.min(npc.accel, -3.5);
            this.stats.npcCollisions++;
          }
        }

        // Brake light hysteresis
        if (npc.accel < -1.15) {
          npc.braking = true;
        } else if (npc.accel > -0.55) {
          npc.braking = false;
        }

        const curveRoll = clamp(curv * npc.v * npc.v * 0.003, -0.042, 0.042);

        // Lateral Lane-Change, Exit-Taking & Zipper-Merge State Machine
        const dsFromPlayer = npc.s - playerS;
        if (npc.laneState === 'KEEP') {
          npc.decisionTimer -= clampedDt;
          npc.yaw *= Math.max(0, 1 - 8 * clampedDt);
          npc.steerAngle *= Math.max(0, 1 - 8 * clampedDt);

          if (Math.abs(npc.bumpLatVel) > 0.01) {
            const minClamp = roadBounds ? roadBounds.minD + npc.width * 0.5 : -6.8;
            const maxClamp = roadBounds ? roadBounds.maxD - npc.width * 0.5 : 6.8;
            npc.d = clamp(npc.d + npc.bumpLatVel * clampedDt, minClamp, maxClamp);
            npc.bumpLatVel *= Math.max(0, 1 - 5.5 * clampedDt);
            npc.roll += (curveRoll - npc.roll) * Math.min(1, 8 * clampedDt);
          } else {
            const desiredD = LANE_CENTERS[npc.lane] + npc.laneOffsetBias;
            const latErr = desiredD - npc.d;
            const latRate = Math.abs(latErr) > 0.06 ? 3.2 : 2.4;
            const dStep = latErr * Math.min(1, latRate * clampedDt);
            npc.d += dStep;
            if (Math.abs(latErr) > 0.08) {
              const retVd = dStep / Math.max(clampedDt, 0.001);
              npc.yaw = Math.atan2(retVd, Math.max(npc.v, 6));
              npc.steerAngle = clamp(npc.yaw * 1.4, -0.18, 0.18);
              npc.roll = clamp(retVd * 0.014 + curveRoll, -0.045, 0.045);
            } else {
              npc.roll += (curveRoll - npc.roll) * Math.min(1, 8 * clampedDt);
            }
          }

          // Code-3 emergency yield right from Lane 0
          if (npc.emergencyYieldTimer > 0 && npc.lane === 0 && npc.v > 5) {
            if (this.isYieldLaneSafe(npc, 1, weatherMod, player)) {
              npc.laneState = 'SIGNALING';
              npc.targetLane = 1;
              npc.signalTimer = 0.25;
              npc.blinkerDir = 1;
              npc.hornYielding = true;
              npc.emergencyYieldTimer = 0;
              npc.laneChangeCooldown = 0;
              this.stats.laneChangesStarted++;
            }
          }

          // Horn / High-Beam urgent yield
          if (npc.laneState === 'KEEP' && npc.hornUrgencyTimer > 0 && npc.v > 5) {
            const minLane =
              npc.typeKey === 'semi' || npc.typeKey === 'bus' ? 2 : npc.isHeavy ? 1 : 0;
            const candidates = [npc.lane + 1, npc.lane - 1].filter(
              (l) => l >= minLane && l <= 3
            );
            let yieldLane = -1;
            for (let c = 0; c < candidates.length; c++) {
              if (this.isYieldLaneSafe(npc, candidates[c], weatherMod, player)) {
                yieldLane = candidates[c];
                break;
              }
            }
            if (yieldLane !== -1) {
              npc.laneState = 'SIGNALING';
              npc.targetLane = yieldLane;
              npc.signalTimer = 0.28;
              npc.blinkerDir = yieldLane < npc.lane ? -1 : 1;
              npc.hornYielding = true;
              npc.hornUrgencyTimer = 0;
              npc.laneChangeCooldown = 0;
              this.stats.laneChangesStarted++;
              this.stats.hornYields++;
            }
          }

          // Highway Exit-Taking: Lane 3 exiter inside exit slip window glides to exitLaneCenterD
          const exitApproach =
            npc.wantsExit && exitInfo && exitInfo.distToExit >= -25 && exitInfo.distToExit <= 420;
          if (
            npc.laneState === 'KEEP' &&
            exitApproach &&
            npc.lane === 3 &&
            exitInfo.inExitLaneWindow
          ) {
            const slipAhead = this.findSlipLaneLeader(npc);
            if (!slipAhead.leader || slipAhead.gapAhead > 12) {
              npc.laneState = 'EXITING';
              npc.exitingState = 'EXITING';
              npc.exitedExitS = exitInfo.exitS;
              npc.blinkerDir = 1;
              npc.startD = npc.d;
              npc.targetD = exitInfo.exitLaneCenterD || EXIT_LANE_CENTER_D;
              npc.changeElapsed = 0;
              npc.changeDuration = 2.1;
              if (npc.exitCountedSlot !== exitInfo.slot) {
                npc.exitCountedSlot = exitInfo.slot;
                this.stats.exitsTaken++;
              }
            }
          }

          // Shorten cooldown when an exiter is trying to reach Lane 3 within 420m of exit
          if (exitApproach && npc.lane < 3) {
            npc.laneChangeCooldown = Math.min(npc.laneChangeCooldown, 0.45);
          }

          // Normal MOBIL lane-change evaluation
          if (
            npc.laneState === 'KEEP' &&
            npc.decisionTimer <= 0 &&
            npc.laneChangeCooldown <= 0 &&
            npc.v > 9 &&
            dsFromPlayer > -70 &&
            dsFromPlayer < 430
          ) {
            npc.decisionTimer = 0.45 + this.rng() * 0.45;
            const exitBiasRight =
              exitApproach && npc.lane < 3
                ? 0.85 + (1 - clamp(exitInfo.distToExit / 420, 0, 1)) * 0.9
                : 0;

            let leftScore = null;
            let rightScore = null;
            if (exitBiasRight > 0) {
              rightScore = this.evaluateLaneChange(npc, npc.lane + 1, targetAccel, weatherMod, player, exitBiasRight);
            } else {
              leftScore = this.evaluateLaneChange(npc, npc.lane - 1, targetAccel, weatherMod, player, 0);
              if (leftScore === null) {
                rightScore = this.evaluateLaneChange(npc, npc.lane + 1, targetAccel, weatherMod, player, 0);
              }
            }

            const chosenLane =
              leftScore !== null ? npc.lane - 1 : rightScore !== null ? npc.lane + 1 : -1;

            if (chosenLane !== -1) {
              npc.laneState = 'SIGNALING';
              npc.targetLane = chosenLane;
              npc.signalTimer = exitBiasRight > 0 ? 0.48 : 0.72 + this.rng() * 0.25;
              npc.blinkerDir = chosenLane < npc.lane ? -1 : 1;
              this.stats.laneChangesStarted++;
            }
          }
        } else if (npc.laneState === 'SIGNALING') {
          npc.signalTimer -= clampedDt;
          npc.roll += (curveRoll - npc.roll) * Math.min(1, 8 * clampedDt);
          const safety = npc.hornYielding
            ? {
                safe: this.isYieldLaneSafe(npc, npc.targetLane, weatherMod, player),
                ttcSurge: this.computeTargetLaneMinTTC(npc, npc.targetLane, player) < 2.6
              }
            : this.isTargetLaneSafeToEnter(npc, weatherMod, player);

          if (!safety.safe) {
            if (safety.ttcSurge) {
              this.abortLaneChangeTTC(npc);
            } else {
              npc.laneState = 'KEEP';
              npc.targetLane = npc.lane;
              npc.blinkerDir = 0;
              npc.hornYielding = false;
              npc.decisionTimer = 1.1;
              npc.laneChangeCooldown = 2.0;
              this.stats.laneChangesAborted++;
            }
          } else if (npc.signalTimer <= 0) {
            npc.laneState = 'CHANGING';
            npc.startD = npc.d;
            npc.targetD = LANE_CENTERS[npc.targetLane] + npc.laneOffsetBias;
            npc.changeElapsed = 0;
            npc.changeDuration = npc.hornYielding
              ? npc.isHeavy
                ? 2.4
                : 1.75
              : npc.isHeavy
              ? 3.5 + this.rng() * 0.8
              : 2.55 + this.rng() * 0.75;
          }
        } else if (npc.laneState === 'CHANGING') {
          npc.changeElapsed += clampedDt;
          const u = clamp(npc.changeElapsed / npc.changeDuration, 0, 1);

          // Mid-maneuver TTC safety check during early CHANGING (u < 0.38)
          if (u < 0.38) {
            const minRearTTC = this.computeTargetLaneMinTTC(npc, npc.targetLane, player);
            if (minRearTTC < 2.6) {
              if (npc.lane === npc.targetLane && npc.d > 7.4 && npc.mergeEndS && npc.s < npc.mergeEndS - 50) {
                npc.laneState = 'MERGING';
                npc.blinkerDir = -1;
                npc.hazardFlashTimer = 0.9;
                this.stats.ttcAborts++;
                this.stats.laneChangesAborted++;
              } else {
                this.abortLaneChangeTTC(npc);
              }
            }
          }

          if (npc.laneState === 'CHANGING') {
            const q = u * u * u * (10 + u * (-15 + 6 * u));
            const dq = 30 * u * u * (1 - u) * (1 - u);

            npc.d = npc.startD + (npc.targetD - npc.startD) * q;
            const vd = ((npc.targetD - npc.startD) / npc.changeDuration) * dq;
            npc.yaw = Math.atan2(vd, Math.max(npc.v, 6));
            npc.steerAngle = clamp(npc.yaw * 1.4, -0.18, 0.18);
            npc.roll = clamp(vd * 0.014 + curveRoll, -0.045, 0.045);

            if (u > 0.85) {
              npc.blinkerDir = 0;
            }
            if (u >= 1.0) {
              npc.lane = npc.targetLane;
              npc.d = npc.targetD;
              npc.laneState = 'KEEP';
              npc.yaw = 0;
              npc.steerAngle = 0;
              npc.roll = curveRoll;
              npc.blinkerDir = 0;
              npc.hornYielding = false;
              npc.laneChangeCooldown = 9.5 + this.rng() * 9.0;
              npc.decisionTimer = 0.7;
              this.stats.laneChangesCompleted++;
            }
          }
        } else if (npc.laneState === 'EXITING') {
          npc.changeElapsed += clampedDt;
          const u = clamp(npc.changeElapsed / npc.changeDuration, 0, 1);
          const q = u * u * u * (10 + u * (-15 + 6 * u));
          const dq = 30 * u * u * (1 - u) * (1 - u);

          npc.d = npc.startD + (npc.targetD - npc.startD) * q;
          const vd = ((npc.targetD - npc.startD) / npc.changeDuration) * dq;
          npc.yaw = Math.atan2(vd, Math.max(npc.v, 6));
          npc.steerAngle = clamp(npc.yaw * 1.4, -0.18, 0.18);
          npc.roll = clamp(vd * 0.014 + curveRoll, -0.045, 0.045);
          npc.blinkerDir = u < 0.92 ? 1 : 0;

          // If player entered ramp too, transition smoothly back into city Lane 3 as ramp narrows
          if (zone === 'ramp_in' || zone === 'city') {
            npc.laneState = 'KEEP';
            npc.lane = 3;
            npc.targetLane = 3;
            npc.exitingState = 'RAMP_FLOW';
            npc.wantsExit = false;
            npc.blinkerDir = 0;
          }
        } else if (npc.laneState === 'MERGING') {
          npc.blinkerDir = -1;
          npc.d += (npc.mergeCenterD - npc.d) * Math.min(1, 3.0 * clampedDt);
          npc.yaw *= Math.max(0, 1 - 8 * clampedDt);
          npc.steerAngle *= Math.max(0, 1 - 8 * clampedDt);
          npc.roll += (curveRoll - npc.roll) * Math.min(1, 8 * clampedDt);

          const { follower: l3Follower, gapAhead: l3GapAhead, gapBehind: l3GapBehind } =
            this.findNeighborsInLane(3, npc.s, npc.length, npc.id);
          const l3TTC = this.computeTargetLaneMinTTC(npc, 3, player);
          const gapSafe =
            (l3GapAhead === null || l3GapAhead > Math.max(10.5, npc.v * 0.72)) &&
            (!l3Follower || (l3GapBehind > Math.max(10.5, l3Follower.v * 0.65) && l3TTC >= 2.6));
          const forceZipper =
            npc.mergeEndS !== null &&
            npc.s >= npc.mergeEndS - 48 &&
            (l3GapAhead === null || l3GapAhead > 4.5) &&
            (!l3Follower || l3GapBehind > 4.5);

          if (gapSafe || forceZipper) {
            npc.laneState = 'CHANGING';
            npc.lane = 3;
            npc.targetLane = 3;
            npc.startD = npc.d;
            npc.targetD = LANE_CENTERS[3] + npc.laneOffsetBias;
            npc.changeElapsed = 0;
            npc.changeDuration = 2.0;
            npc.blinkerDir = -1;
            this.stats.laneChangesStarted++;
            if (!npc.mergeCounted) {
              npc.mergeCounted = true;
              this.stats.onRampMerges++;
            }
          } else if (npc.mergeEndS !== null && npc.s > npc.mergeEndS + 25) {
            // Failsafe if acceleration lane ended with no safe gap: force merge cleanly
            npc.laneState = 'KEEP';
            npc.lane = 3;
            npc.targetLane = 3;
            npc.blinkerDir = 0;
            if (!npc.mergeCounted) {
              npc.mergeCounted = true;
              this.stats.onRampMerges++;
            }
          }
        }

        // Enforce road bounds clamp if provided (keeps ramp/city vehicles inside walls/curbs)
        if (roadBounds && npc.laneState !== 'EXITING' && npc.laneState !== 'MERGING') {
          const minD = roadBounds.minD + npc.width * 0.5;
          const maxD = roadBounds.maxD - npc.width * 0.5;
          if (npc.d < minD) npc.d = minD;
          else if (npc.d > maxD) npc.d = maxD;
        }

        // Update 3D mesh transform, blinkers, hazards & special patrol lights
        if (npc.meshObj && this.env) {
          const p = this.env.project(npc.s, npc.d, null, 0);
          const group = npc.meshObj.group;
          const visible = dsFromPlayer > -135 && dsFromPlayer < 575;
          group.visible = visible;
          if (visible) {
            group.position.set(p.x, p.y, p.z);
            group.rotation.set(p.pitch, -(p.yaw + npc.yaw), 0);
            npc.meshObj.setBodyTilt(clamp(npc.accel * 0.009, -0.032, 0.026), npc.roll);
            npc.meshObj.updateWheels(npc.v, clampedDt, npc.steerAngle);
            const glareTapBrake = npc.glareFlashTimer > 0.58;
            npc.meshObj.setBraking(npc.braking || glareTapBrake);

            const glareBlink = Math.floor(this.simTime * 5.2) % 2 === 0;
            const hazard =
              npc.hazardFlashTimer > 0 ||
              (npc.laneState === 'KEEP' &&
                (npc.collisionTimer > 0 || npc.accel < -4.5 || npc.glareFlashTimer > 0));
            const hazardBlink =
              npc.glareFlashTimer > 0
                ? glareBlink
                : npc.hazardFlashTimer > 0
                ? Math.floor(this.simTime * 4.2) % 2 === 0
                : blinkOn;
            npc.meshObj.setBlinker(hazard ? 2 : npc.blinkerDir, hazardBlink);

            const courtesyBeam =
              npc.courtesyFlashTimer > 0 && Math.floor(this.simTime * 8.0) % 2 === 0 ? 0.95 : 0;
            npc.meshObj.setHeadlights(Math.max(hlStrength, courtesyBeam));
            if (npc.meshObj.updateSpecialLights) {
              npc.meshObj.updateSpecialLights(this.simTime);
            }
          }
        }
      }
    }

    getTelemetry() {
      const perLaneCounts = [0, 0, 0, 0];
      const perLaneSpeedSum = [0, 0, 0, 0];
      const typeCounts = {};
      let minSameLaneGap = Infinity;

      this.rebuildLaneBuckets(null);
      for (let l = 0; l < 4; l++) {
        const list = this.laneBuckets[l];
        for (let i = 0; i < list.length; i++) {
          const v = list[i];
          if (v.lane === l) {
            perLaneCounts[l]++;
            perLaneSpeedSum[l] += v.v * 3.6;
            typeCounts[v.typeKey] = (typeCounts[v.typeKey] || 0) + 1;
          }
          if (i > 0) {
            const prev = list[i - 1];
            const gap = v.s - v.length * 0.5 - (prev.s + prev.length * 0.5);
            if (gap < minSameLaneGap) minSameLaneGap = gap;
          }
        }
      }

      const avgSpeedByLaneKmh = perLaneCounts.map((c, idx) =>
        c > 0 ? Math.round((perLaneSpeedSum[idx] / c) * 10) / 10 : null
      );

      return {
        activeCount: this.vehicles.length,
        avgSpeedByLaneKmh,
        typeCounts,
        minSameLaneGap: minSameLaneGap === Infinity ? null : Math.round(minSameLaneGap * 100) / 100,
        stats: Object.assign({}, this.stats)
      };
    }
  }

  const api = {
    HighwayTraffic,
    LANE_CENTERS,
    EXIT_LANE_CENTER_D,
    LANE_SPEED_BANDS_KMH,
    PERSONALITIES
  };

  if (typeof window !== 'undefined') {
    window.HighwayTraffic = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && (typeof window === 'undefined' || root !== window)) {
    root.HighwayTraffic = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
