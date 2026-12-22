import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import {
  ROAD_MIN_D, ROAD_MAX_D, OPP_MIN_D, OPP_MAX_D, RIGHT_RAIL_D, SLIP_MIN_D, SLIP_MAX_D,
  STEP, ROW_BEHIND, NUM_ROWS, TEX_LEN
} from './layout.js';
import { getBiomeInfo, terrainHeightOffset } from './terrain.js';
import { WEATHER_PRESETS } from './weather.js';

// Cross-sections as [distance from road centre, height] pairs
const MEDIAN_PROFILE = [[-10.42, -0.10], [-10.30, 0.35], [-10.14, 1.02], [-9.86, 1.02], [-9.70, 0.35], [-9.58, -0.10]];
const RAIL_PROFILE = [[0, 0.54], [-0.04, 0.70], [0, 0.86], [0.12, 0.86], [0.12, 0.54]];
const LEFT_SIDEWALK = [[-15.4, 0.24], [-8.38, 0.24], [-8.25, 0]];
const RIGHT_SIDEWALK = [[8.95, 0], [9.08, 0.24], [16.0, 0.24]];
const LEFT_PARAPET = [[-0.45, -0.2], [-0.35, 1.05], [0, 1.05], [0.1, -0.2]];
const RIGHT_PARAPET = [[-0.1, -0.2], [0, 1.05], [0.35, 1.05], [0.45, -0.2]];
const RIGHT_TERRAIN_D = [10.35, 13.8, 24.0, 54.0, 108.0, 200.0];
const LEFT_TERRAIN_D = [-200.0, -108.0, -54.0, -34.0, -27.5, -25.65];
const CITY_ROAD_MIN_D = -8.45;
const CITY_ROAD_MAX_D = 9.15;

const biome = {};
const bounds = {};
const row = { cx: 0, cy: 0, cz: 0, rx: 1, rz: 0, bank: 0 };

/** Writes one vertex at `d` across the current row. Unbanked parts pass `bank` as 0. */
function put(pos, i, d, y, bank) {
  pos[i] = row.cx + row.rx * d;
  pos[i + 1] = row.cy - d * bank + y;
  pos[i + 2] = row.cz + row.rz * d;
}

/** Folds a strip's row into a hidden line below the road. */
function collapse(strip, r, d, y) {
  for (let c = 0; c < strip.colCount; c++) put(strip.pos, (r * strip.colCount + c) * 3, d, y, 0);
}

function putFlat(strip, r, dMin, dMax, y) {
  put(strip.pos, r * 6, dMin, y, row.bank);
  put(strip.pos, r * 6 + 3, dMax, y, row.bank);
  strip.used = true;
}

function putProfile(strip, r, profile, dBase) {
  for (let c = 0; c < profile.length; c++) {
    put(strip.pos, (r * strip.colCount + c) * 3, dBase + profile[c][0], profile[c][1], row.bank);
  }
  strip.used = true;
}

function putTerrain(strip, r, c, s, d, zone, snowy, distOut) {
  const i = (r * 6 + c) * 3;
  put(strip.pos, i, d, terrainHeightOffset(s, d, zone), 0);
  if (snowy) {
    strip.cols[i] = 0.84;
    strip.cols[i + 1] = 0.88;
    strip.cols[i + 2] = 0.92;
  } else if (zone !== 'highway') {
    strip.cols[i] = 0.22;
    strip.cols[i + 1] = 0.25;
    strip.cols[i + 2] = 0.28;
  } else {
    getBiomeInfo(s, distOut, biome);
    strip.cols[i] = biome.r;
    strip.cols[i + 1] = biome.g;
    strip.cols[i + 2] = biome.b;
  }
}

/**
 * The road and everything standing beside it are laid out in a frame anchored to one road row and
 * parented to `staticGroup`. Driving moves that group; the layout itself is only redone every
 * few rows, or when the route or weather changes.
 */
export const roadSurface = {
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
    this.staticGroup.add(mesh);

    const strip = { mesh, geo, pos, cols, colCount, used: false };
    this.strips.push(strip);
    return strip;
  },

  initRoadRibbons() {
    this.strips = [];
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
    this.medianStrip = this.buildStripMesh(6, medianMat, { receiveShadow: true, castShadow: true });

    // Continuous W-Beam Right Steel Guardrail
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xc2ccd8,
      roughness: 0.42,
      metalness: 0.18,
      side: THREE.DoubleSide
    });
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
    this.rightTerrainStrip = this.buildStripMesh(RIGHT_TERRAIN_D.length, terrainMat, {
      vertexColors: true,
      receiveShadow: true
    });
    this.leftTerrainStrip = this.buildStripMesh(LEFT_TERRAIN_D.length, terrainMat, {
      vertexColors: true,
      receiveShadow: false
    });
  },

  /** Lays out road rows around `baseIdx`, relative to that row. */
  layOutRows(baseIdx) {
    const startS = (baseIdx - ROW_BEHIND) * STEP;
    this.lutStartS = startS;
    this.anchorS = baseIdx * STEP;
    this.anchorHeading = this.route.getHeading(this.anchorS);
    this.anchorElevation = this.route.getElevation(this.anchorS);

    this.lutX[ROW_BEHIND] = 0;
    this.lutZ[ROW_BEHIND] = 0;
    for (let i = ROW_BEHIND - 1; i >= 0; i--) {
      const yaw = this.route.getHeading(startS + (i + 0.5) * STEP) - this.anchorHeading;
      this.lutX[i] = this.lutX[i + 1] - Math.sin(yaw) * STEP;
      this.lutZ[i] = this.lutZ[i + 1] + Math.cos(yaw) * STEP;
    }
    for (let i = ROW_BEHIND + 1; i < NUM_ROWS; i++) {
      const yaw = this.route.getHeading(startS + (i - 0.5) * STEP) - this.anchorHeading;
      this.lutX[i] = this.lutX[i - 1] + Math.sin(yaw) * STEP;
      this.lutZ[i] = this.lutZ[i - 1] - Math.cos(yaw) * STEP;
    }
    for (let i = 0; i < NUM_ROWS; i++) {
      const s = startS + i * STEP;
      this.lutY[i] = this.route.getElevation(s) - this.anchorElevation;
      this.lutYaw[i] = this.route.getHeading(s) - this.anchorHeading;
      this.lutBank[i] = this.route.getRoadBounds(s, bounds).bankAngle;
    }
  },

  /** Puts the player's position on the road at the origin, facing -Z. */
  movePlayerFrame(s0) {
    const heading = this.route.getHeading(s0);
    const back = this.anchorS - s0;
    const midYaw = this.route.getHeading((s0 + this.anchorS) * 0.5) - heading;
    const turn = this.anchorHeading - heading;
    this.frameX = Math.sin(midYaw) * back;
    this.frameY = this.anchorElevation - this.route.getElevation(s0);
    this.frameZ = -Math.cos(midYaw) * back;
    this.frameTurn = turn;
    this.frameCos = Math.cos(turn);
    this.frameSin = Math.sin(turn);
    this.staticGroup.position.set(this.frameX, this.frameY, this.frameZ);
    this.staticGroup.rotation.y = -turn;
    return heading;
  },

  /** Road coordinates (s along, d across, height) to a position inside `staticGroup`. */
  projectStatic(s, d, out, yOffset) {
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
    const yaw = lerp(this.lutYaw[i0], this.lutYaw[i0 + 1], frac);
    const bank = lerp(this.lutBank[i0], this.lutBank[i0 + 1], frac);
    out.x = lerp(this.lutX[i0], this.lutX[i0 + 1], frac) + Math.cos(yaw) * d;
    out.y = lerp(this.lutY[i0], this.lutY[i0 + 1], frac) - d * bank + (yOffset || 0);
    out.z = lerp(this.lutZ[i0], this.lutZ[i0 + 1], frac) + Math.sin(yaw) * d;
    out.yaw = yaw;
    out.pitch = Math.atan2(this.lutY[i0 + 1] - this.lutY[i0], STEP);
    out.bank = bank;
    return out;
  },

  /** Road coordinates to a scene position, relative to the player's place on the road. */
  project(s, d, out, yOffset) {
    this.projectStatic(s, d, out, yOffset);
    const { x, z } = out;
    out.x = this.frameX + x * this.frameCos - z * this.frameSin;
    out.y += this.frameY;
    out.z = this.frameZ + z * this.frameCos + x * this.frameSin;
    out.yaw += this.frameTurn;
    return out;
  },

  layOutRoad(baseIdx) {
    const { snowy } = WEATHER_PRESETS[this.lightingIndex];
    for (let i = 0; i < this.strips.length; i++) this.strips[i].used = false;

    for (let r = 0; r < NUM_ROWS; r++) {
      const s = this.lutStartS + r * STEP;
      row.cx = this.lutX[r];
      row.cy = this.lutY[r];
      row.cz = this.lutZ[r];
      row.rx = Math.cos(this.lutYaw[r]);
      row.rz = Math.sin(this.lutYaw[r]);
      row.bank = this.lutBank[r];

      const { zone, city } = this.route.getZoneInfo(s);
      const { minD, maxD } = this.route.getRoadBounds(s, bounds);

      if (zone === 'highway') {
        putFlat(this.mainStrip, r, ROAD_MIN_D, ROAD_MAX_D, 0);
        putFlat(this.oppStrip, r, OPP_MIN_D, OPP_MAX_D, 0);
        putProfile(this.medianStrip, r, MEDIAN_PROFILE, 0);
        putProfile(this.railStrip, r, RAIL_PROFILE, Math.max(RIGHT_RAIL_D, maxD + 0.42));
        collapse(this.cityRoadStrip, r, 0, -0.6);
      } else {
        collapse(this.mainStrip, r, 0, -0.6);
        collapse(this.oppStrip, r, -18, -4.0);
        collapse(this.medianStrip, r, -10, -1.5);
        collapse(this.railStrip, r, 9.5, -1.5);
        putFlat(this.cityRoadStrip, r, CITY_ROAD_MIN_D, CITY_ROAD_MAX_D, 0.015);
      }

      if (maxD > 10.05) {
        putFlat(this.slipLaneStrip, r, SLIP_MIN_D, clamp(maxD + 0.35, 10.4, SLIP_MAX_D), 0.022);
      } else {
        collapse(this.slipLaneStrip, r, 0, -0.6);
      }

      if (zone === 'city') {
        putProfile(this.leftSidewalkStrip, r, LEFT_SIDEWALK, 0);
        putProfile(this.rightSidewalkStrip, r, RIGHT_SIDEWALK, 0);
      } else {
        collapse(this.leftSidewalkStrip, r, 0, -1.5);
        collapse(this.rightSidewalkStrip, r, 0, -1.5);
      }

      if (zone === 'ramp_in' || zone === 'ramp_out') {
        putProfile(this.leftViaductStrip, r, LEFT_PARAPET, minD - 0.15);
        putProfile(this.rightViaductStrip, r, RIGHT_PARAPET, Math.max(9.2, maxD + 0.15));
      } else {
        collapse(this.leftViaductStrip, r, 0, -1.8);
        collapse(this.rightViaductStrip, r, 0, -1.8);
      }

      const coastal = zone === 'highway' && getBiomeInfo(s, 20, biome).coastal > 0.55;
      if (coastal || (city && city.id === 'bayview')) {
        put(this.bayWaterStrip.pos, r * 6, 42, -4.4, 0);
        put(this.bayWaterStrip.pos, r * 6 + 3, 235, -4.4, 0);
        this.bayWaterStrip.used = true;
      } else {
        collapse(this.bayWaterStrip, r, 60, -28);
      }

      for (let c = 0; c < 6; c++) {
        let d = RIGHT_TERRAIN_D[c];
        if (c === 0) d = Math.max(d, maxD + 0.15);
        else if (c === 1) d = Math.max(d, maxD + 3.5);
        putTerrain(this.rightTerrainStrip, r, c, s, d, zone, snowy, d - 10.5);

        const dLeft = zone !== 'highway' && c === 5 ? -8.6 : LEFT_TERRAIN_D[c];
        putTerrain(this.leftTerrainStrip, r, c, s, dLeft, zone, snowy, -dLeft - 25.5);
      }
    }
    this.rightTerrainStrip.used = true;
    this.leftTerrainStrip.used = true;

    for (let i = 0; i < this.strips.length; i++) {
      const { mesh, geo, used } = this.strips[i];
      mesh.visible = used;
      if (!used) continue;
      geo.attributes.position.needsUpdate = true;
      if (geo.attributes.color) geo.attributes.color.needsUpdate = true;
      geo.computeVertexNormals();
    }

    // Slide the textures along so markings stay put on the road
    const uvOffset = ((((baseIdx - ROW_BEHIND) % 6) + 6) % 6) / 6;
    this.mainRoadTex.offset.y = uvOffset;
    this.oppRoadTex.offset.y = uvOffset;
    this.snowRoadTex.offset.y = uvOffset;
    this.oppSnowRoadTex.offset.y = uvOffset;
    this.medianTex.offset.y = uvOffset;
    this.slipLaneTex.offset.y = uvOffset;
    this.cityRoadTex.offset.y = uvOffset;
    this.sidewalkTex.offset.y = uvOffset;
  }
};
