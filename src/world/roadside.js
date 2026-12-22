import * as THREE from 'three';
import { MEDIAN_CENTER_D, RIGHT_RAIL_D } from './layout.js';

const bounds = {};

export const roadside = {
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
    this.staticGroup.add(this.railPosts);

    // 2. Shoulder / Median Reflector Markers (every 24m)
    this.reflStep = 24;
    this.reflCount = 38;
    const reflGeo = new THREE.BoxGeometry(0.10, 0.16, 0.06);
    reflGeo.translate(0, 0.92, 0);
    const reflMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    this.medianReflectors = new THREE.InstancedMesh(reflGeo, reflMat, this.reflCount);
    this.medianReflectors.frustumCulled = false;
    this.staticGroup.add(this.medianReflectors);

    const whiteReflGeo = new THREE.BoxGeometry(0.10, 0.14, 0.06);
    whiteReflGeo.translate(0, 0.72, 0);
    const whiteReflMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    this.rightReflectors = new THREE.InstancedMesh(whiteReflGeo, whiteReflMat, this.reflCount);
    this.rightReflectors.frustumCulled = false;
    this.staticGroup.add(this.rightReflectors);

    // 2b. Glowing Cat's-Eye Reflective Lane Studs along lane dividers (every 16m, 3 dividers)
    this.studStep = 16;
    this.studRows = 32;
    this.studCount = this.studRows * 3;
    const studGeo = new THREE.BoxGeometry(0.12, 0.032, 0.18);
    studGeo.translate(0, 0.02, 0);
    this.studMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    this.catsEyeStuds = new THREE.InstancedMesh(studGeo, this.studMat, this.studCount);
    this.catsEyeStuds.frustumCulled = false;
    this.staticGroup.add(this.catsEyeStuds);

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
    this.staticGroup.add(this.lampPoles);

    const armGeo = new THREE.BoxGeometry(3.6, 0.10, 0.12);
    armGeo.translate(0, 9.05, 0);
    this.lampArms = new THREE.InstancedMesh(armGeo, poleMat, this.lampCount);
    this.lampArms.frustumCulled = false;
    this.staticGroup.add(this.lampArms);

    const bulbGeo = new THREE.BoxGeometry(0.55, 0.10, 0.28);
    this.lampBulbMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
    this.lampBulbs = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, this.lampCount * 2);
    this.lampBulbs.frustumCulled = false;
    this.staticGroup.add(this.lampBulbs);

    // 4. Dual-Arm Urban Streetlamps for City Boulevards (both sides every 36m)
    this.urbanLampStep = 36;
    this.urbanLampPairs = 22;
    const uPoleGeo = new THREE.CylinderGeometry(0.07, 0.10, 7.6, 8);
    uPoleGeo.translate(0, 3.8, 0);
    const uPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 });
    this.urbanLampPoles = new THREE.InstancedMesh(uPoleGeo, uPoleMat, this.urbanLampPairs * 2);
    this.urbanLampPoles.frustumCulled = false;
    this.staticGroup.add(this.urbanLampPoles);

    const uArmGeo = new THREE.BoxGeometry(2.2, 0.08, 0.10);
    uArmGeo.translate(0, 7.55, 0);
    this.urbanLampArms = new THREE.InstancedMesh(uArmGeo, uPoleMat, this.urbanLampPairs * 2);
    this.urbanLampArms.frustumCulled = false;
    this.staticGroup.add(this.urbanLampArms);

    const uBulbGeo = new THREE.BoxGeometry(0.50, 0.11, 0.26);
    this.urbanBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a3 });
    this.urbanLampBulbs = new THREE.InstancedMesh(uBulbGeo, this.urbanBulbMat, this.urbanLampPairs * 2);
    this.urbanLampBulbs.frustumCulled = false;
    this.staticGroup.add(this.urbanLampBulbs);

    this.roadsideInstances = [
      this.railPosts, this.medianReflectors, this.rightReflectors, this.catsEyeStuds,
      this.lampPoles, this.lampArms, this.lampBulbs,
      this.urbanLampPoles, this.urbanLampArms, this.urbanLampBulbs
    ];
  },

  /** Sets the brightness of a sign face from how directly the headlights hit it. */
  lightSign(mat, distance) {
    if (!this.isNight) {
      if (this.beamMode === 'long' && distance > 12 && distance < 130) mat.color.setRGB(1.06, 1.07, 1.09);
      else mat.color.setRGB(1, 1, 1);
      return;
    }
    let r = 0.62;
    let g = 0.63;
    let b = 0.66;
    if (this.beamMode === 'long' && distance > 10 && distance < 200) {
      const t = Math.max(0, 1 - Math.abs(distance - 70) / 130);
      r += 0.50 * t;
      g += 0.53 * t;
      b += 0.56 * t;
    } else if (this.beamMode === 'short' && distance > 6 && distance < 80) {
      const t = Math.max(0, 1 - Math.abs(distance - 34) / 46);
      r += 0.26 * t;
      g += 0.27 * t;
      b += 0.26 * t;
    }
    mat.color.setRGB(r, g, b);
  },

  /** Adds one instance facing along the road at the last projected point. */
  placeInstance(mesh, x, y, z, yaw, scaleX = 1, scaleZ = 1) {
    const obj = this.tempObj;
    obj.position.set(x, y, z);
    obj.rotation.set(0, -yaw, 0);
    obj.scale.set(scaleX, 1, scaleZ);
    obj.updateMatrix();
    mesh.setMatrixAt(mesh.count++, obj.matrix);
  },

  placeInstancedProps(s0) {
    const p = this.projOut;
    const instanced = this.roadsideInstances;
    for (let i = 0; i < instanced.length; i++) instanced[i].count = 0;

    const postBase = Math.floor((s0 - 120) / this.postStep) * this.postStep;
    for (let i = 0; i < this.postCount; i++) {
      const s = postBase + i * this.postStep;
      if (this.route.getZoneInfo(s).zone !== 'highway') continue;
      const railD = Math.max(RIGHT_RAIL_D, this.route.getRoadBounds(s, bounds).maxD + 0.42);
      this.projectStatic(s, railD + 0.14, p, 0);
      this.placeInstance(this.railPosts, p.x, p.y, p.z, p.yaw);
    }

    const reflBase = Math.floor((s0 - 100) / this.reflStep) * this.reflStep;
    for (let i = 0; i < this.reflCount; i++) {
      const s = reflBase + i * this.reflStep;
      if (this.route.getZoneInfo(s).zone !== 'highway') continue;
      this.projectStatic(s, MEDIAN_CENTER_D, p, 0);
      this.placeInstance(this.medianReflectors, p.x, p.y, p.z, p.yaw);
      const railD = Math.max(RIGHT_RAIL_D, this.route.getRoadBounds(s, bounds).maxD + 0.42);
      this.projectStatic(s, railD - 0.08, p, 0);
      this.placeInstance(this.rightReflectors, p.x, p.y, p.z, p.yaw);
    }

    const glow = this.isNight || this.route.getZoneInfo(s0).inTunnel;
    this.studMat.color.setHex(glow ? (this.beamMode === 'long' ? 0xffffff : 0xbae6fd) : 0x64748b);
    const studBase = Math.floor((s0 - 48) / this.studStep) * this.studStep;
    for (let r = 0; r < this.studRows; r++) {
      for (let lane = -1; lane <= 1; lane++) {
        this.projectStatic(studBase + r * this.studStep, lane * 3.7, p, 0);
        this.placeInstance(this.catsEyeStuds, p.x, p.y, p.z, p.yaw, glow ? 1.15 : 0.85, glow ? 1.25 : 0.9);
      }
    }

    const lampBase = Math.floor((s0 - 120) / this.lampStep) * this.lampStep;
    for (let i = 0; i < this.lampCount; i++) {
      const s = lampBase + i * this.lampStep;
      const { zone, inTunnel } = this.route.getZoneInfo(s);
      if (zone !== 'highway' || inTunnel) continue;
      this.projectStatic(s, MEDIAN_CENTER_D, p, 0);
      const armX = Math.cos(p.yaw) * 1.55;
      const armZ = Math.sin(p.yaw) * 1.55;
      this.placeInstance(this.lampPoles, p.x, p.y, p.z, p.yaw);
      this.placeInstance(this.lampArms, p.x, p.y, p.z, p.yaw);
      this.placeInstance(this.lampBulbs, p.x + armX, p.y + 8.95, p.z + armZ, p.yaw);
      this.placeInstance(this.lampBulbs, p.x - armX, p.y + 8.95, p.z - armZ, p.yaw);
    }

    const urbanBase = Math.floor((s0 - 120) / this.urbanLampStep) * this.urbanLampStep;
    for (let i = 0; i < this.urbanLampPairs; i++) {
      const s = urbanBase + i * this.urbanLampStep;
      const { zone, inTunnel } = this.route.getZoneInfo(s);
      if (zone !== 'city' || inTunnel) continue;
      for (let side = -1; side <= 1; side += 2) {
        this.projectStatic(s, side < 0 ? -9.2 : 9.8, p, 0.24);
        const armX = -side * Math.cos(p.yaw);
        const armZ = -side * Math.sin(p.yaw);
        this.placeInstance(this.urbanLampPoles, p.x, p.y, p.z, p.yaw);
        this.placeInstance(this.urbanLampArms, p.x + armX * 0.9, p.y, p.z + armZ * 0.9, p.yaw);
        this.placeInstance(this.urbanLampBulbs, p.x + armX * 1.75, p.y + 7.45, p.z + armZ * 1.75, p.yaw);
      }
    }

    for (let i = 0; i < instanced.length; i++) {
      instanced[i].visible = instanced[i].count > 0;
      instanced[i].instanceMatrix.needsUpdate = true;
    }
  },

  /** Positions everything beside the road. Runs when the road is laid out, not every frame. */
  placeProps(s0) {
    const p = this.projOut;
    this.placeInstancedProps(s0);

    // 4. Overhead Highway Gantries (every 840m, highway only)
    const gStartSlot = Math.floor((s0 - 60) / this.gantryStep);
    for (let i = 0; i < this.gantryPool.length; i++) {
      const slot = gStartSlot + i;
      const gObj = this.gantryPool[i];
      const s = slot * this.gantryStep + 420;
      const zi = this.route.getZoneInfo(s);
      const nearInt = this.route.isNearInterchange(s, 360, 120);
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
      this.projectStatic(s, 0.5, p, 0);
      gObj.group.position.set(p.x, p.y, p.z);
      gObj.group.rotation.set(0, -p.yaw, 0);
      this.lightSign(gObj.boardMat, s - s0);
    }

    // 5. Roadside Signs (every 260m)
    const sStartSlot = Math.floor((s0 - 80) / this.signStep);
    for (let i = 0; i < this.signPool.length; i++) {
      const slot = sStartSlot + i;
      const sObj = this.signPool[i];
      const s = slot * this.signStep + 140;
      const zi = this.route.getZoneInfo(s);
      const rb = this.route.getRoadBounds(s);
      if (s < s0 - 110 || s > s0 + 660 || slot < 0 || zi.inTunnel || rb.maxD > 10.2) {
        sObj.group.visible = false;
        continue;
      }
      sObj.group.visible = true;
      if (slot % 2 === 0) {
        const zoneLimit = this.features.getRadarInfo(s).limitKmh;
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
      this.projectStatic(s, dSign, p, zi.zone === 'city' ? 0.24 : 0);
      sObj.group.position.set(p.x, p.y, p.z);
      sObj.group.rotation.set(0, -p.yaw, 0);
      this.lightSign(sObj.plateMat, s - s0);
    }

    // 5b. Disguised Undercover Police Radar Cars & Warning Signs
    const rStartSlot = Math.max(0, this.features.getRadarInfo(Math.max(0, s0 - 120)).slot);
    for (let i = 0; i < this.radarPool.length; i++) {
      const slot = rStartSlot + i;
      const info = this.features.getRadarBySlot(slot);
      const rObj = this.radarPool[i];
      const zi = this.route.getZoneInfo(info.radarS);
      if (info.radarS < s0 - 120 || info.radarS > s0 + 660 || zi.zone !== 'highway') {
        rObj.group.visible = false;
      } else {
        rObj.group.visible = true;
        this.projectStatic(info.radarS, 9.15, p, 0);
        rObj.group.position.set(p.x, p.y, p.z);
        rObj.group.rotation.set(p.pitch, -p.yaw, 0);
        rObj.slot = slot;
        rObj.carMesh.setHeadlights(this.isNight ? 0.55 : 0.15);
      }

      const wObj = this.radarSignPool[i];
      const warnS = info.radarS - 300;
      const wZi = this.route.getZoneInfo(warnS);
      const wRb = this.route.getRoadBounds(warnS);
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
        const dWarn = wRb.maxD > 10.5 ? wRb.maxD + 0.95 : 11.4;
        this.projectStatic(warnS, dWarn, p, 0);
        wObj.group.position.set(p.x, p.y, p.z);
        wObj.group.rotation.set(0, -p.yaw, 0);
        this.lightSign(wObj.plateMat, warnS - s0);
      }
    }

    // 5c. Broken-Down Emergency Shoulder Vehicles
    const hStartSlot = Math.max(0, this.features.getShoulderHazardInfo(Math.max(0, s0 - 120)).slot);
    for (let i = 0; i < this.hazardPool.length; i++) {
      const info = this.features.getShoulderHazardBySlot(hStartSlot + i);
      const hObj = this.hazardPool[i];
      const zi = this.route.getZoneInfo(info.hazardS);
      if (info.hazardS < s0 - 120 || info.hazardS > s0 + 660 || zi.zone !== 'highway') {
        hObj.group.visible = false;
      } else {
        hObj.group.visible = true;
        this.projectStatic(info.hazardS, info.d, p, 0);
        hObj.group.position.set(p.x, p.y, p.z);
        hObj.group.rotation.set(p.pitch, -p.yaw, 0);
        hObj.carMesh.setHeadlights(this.isNight ? 0.35 : 0.08);
      }
    }

    // 5d. Outer-Bend Curve Chevrons (dense on ramps & curves)
    const cStartSlot = Math.floor((s0 - 40) / this.chevronStep);
    let poolIdx = 0;
    for (let sl = 0; sl < 26 && poolIdx < this.chevronPool.length; sl++) {
      const slot = cStartSlot + sl;
      const s = slot * this.chevronStep;
      if (s < s0 - 40 || s > s0 + 580) continue;
      const curv = this.route.getCurvature(s);
      const zi = this.route.getZoneInfo(s);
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
      const rb = this.route.getRoadBounds(s);
      const dPos = dir > 0 ? (zi.zone === 'highway' ? -9.95 : rb.minD - 0.6) : rb.maxD + 0.9;
      this.projectStatic(s, dPos, p, 0);
      cObj.group.position.set(p.x, p.y, p.z);
      cObj.group.rotation.set(0, -p.yaw, 0);
      this.lightSign(cObj.mat, s - s0);
    }
    for (let k = poolIdx; k < this.chevronPool.length; k++) {
      this.chevronPool[k].group.visible = false;
    }

    this.placeInterchange(s0);
    this.placeLandmarks(s0);
    this.placeFoliage(s0);
  },

  /** Lights and moving parts of roadside props. Runs every frame. */
  animateProps(dt, time) {
    for (let i = 0; i < this.radarPool.length; i++) {
      const radar = this.radarPool[i];
      if (!radar.group.visible) continue;
      radar.ledMat.color.setRGB(0.4 + 0.6 * Math.abs(Math.sin(time * 4.5 + i)), 0.06, 0.06);
      const caught = this.radarFlash.slot === radar.slot;
      radar.flashMat.opacity = caught ? this.radarFlash.flash : 0;
      const alerting = caught && this.radarFlash.alert > 0;
      const phase = Math.floor(time * 9.5) % 2 === 0;
      radar.redStrobeMat.opacity = alerting ? (phase ? 0.95 : 0.05) : 0;
      radar.blueStrobeMat.opacity = alerting ? (phase ? 0.05 : 0.95) : 0;
    }
    const blink = Math.floor(time * 2.4) % 2 === 0;
    for (let i = 0; i < this.hazardPool.length; i++) {
      if (this.hazardPool[i].group.visible) this.hazardPool[i].carMesh.setBlinker(2, blink);
    }
    this.animateCity(time);
    this.animateLandmarks(dt);
  }
};
