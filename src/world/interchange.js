import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { STEP, NUM_ROWS } from './layout.js';
import { createCanvas, makeCanvasTexture } from './canvasTexture.js';

export const interchange = {
  initInterchangeProps() {
    // 1. Dynamic Overhead Green Exit Gantry
    const { canvas: egc, ctx: egctx } = createCanvas(640, 224);
    this.exitGantryCanvas = egc;
    this.exitGantryCtx = egctx;
    this.exitGantryTex = makeCanvasTexture(egc, (this.gfx && this.gfx.anisotropy) || 2, false);
    const egBuilt = this._buildGantryMesh(24.6, 10.4, 3.3, this.exitGantryTex);
    egBuilt.group.visible = false;
    this.staticGroup.add(egBuilt.group);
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
    this.staticGroup.add(igBuilt.group);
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
      this.staticGroup.add(sg);
      this.exitSignPool.push({ group: sg, mat });
    }

    // 4. Diverging 3D Off-Ramp & Incoming On-Ramp Ribbons (visible when staying on highway)
    this.divergingRampGroup = this._buildCurvedRampGroup(1, 0x383e47);
    this.divergingRampGroup.visible = false;
    this.staticGroup.add(this.divergingRampGroup);

    this.incomingRampGroup = this._buildCurvedRampGroup(-1, 0x383e47);
    this.incomingRampGroup.visible = false;
    this.staticGroup.add(this.incomingRampGroup);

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
    this.staticGroup.add(this.goreNoseGroup);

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
    this.staticGroup.add(this.highwayBypassGroup);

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
      this.staticGroup.add(wm);
      this.soundWallPool.push(wm);
    }
  },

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
  },

  placeInterchange(s0) {
    const p = this.projOut;
    const exitInfo = this.route.getUpcomingExitInfo(s0);
    const currZone = this.route.getZoneInfo(s0);
    const { activeVisit } = this.route;

    // A. Dynamic Exit Gantry (positioned smoothly at exitS - 320 or exitS - 35 whichever is ahead)
    if (this.exitGantry) {
      if (exitInfo && currZone.zone === 'highway' && exitInfo.distToExit > -60 && exitInfo.distToExit < 660) {
        const gantryS = exitInfo.distToExit > 210 ? exitInfo.exitS - 290 : exitInfo.exitS - 30;
        if (gantryS >= s0 - 70 && gantryS <= s0 + 660) {
          this.exitGantry.group.visible = true;
          this._updateExitGantryTexture(exitInfo.slot, exitInfo.city.name, exitInfo.exitS - s0);
          this.projectStatic(gantryS, 1.5, p, 0);
          this.exitGantry.group.position.set(p.x, p.y, p.z);
          this.exitGantry.group.rotation.set(0, -p.yaw, 0);
          this.lightSign(this.exitGantry.boardMat, gantryS - s0);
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
          this.projectStatic(sp, dOff, p, 0);
          sObj.group.position.set(p.x, p.y, p.z);
          sObj.group.rotation.set(0, -p.yaw, 0);
          this.lightSign(sObj.mat, sp - s0);
        }
      }
    }

    // C. Diverging Off-Ramp & Incoming On-Ramp when staying on highway (not inside activeVisit)
    let nearbyHighwayExit = null;
    const candidate = this.route.findNextExit(Math.max(0, s0 - 450));
    if (candidate && Math.abs(candidate.exitS - s0) < 680) {
      nearbyHighwayExit = candidate;
    }
    const stayingOnHighway = !activeVisit && nearbyHighwayExit && currZone.zone === 'highway';

    if (this.divergingRampGroup) {
      const exS = nearbyHighwayExit ? nearbyHighwayExit.exitS : -9999;
      if (stayingOnHighway && exS + 15 >= s0 - 150 && exS + 15 <= s0 + 660) {
        this.divergingRampGroup.visible = true;
        this.projectStatic(exS + 15, 10.5, p, 0);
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
        this.projectStatic(exS + 18, 7.85, p, 0);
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
        this.projectStatic(exS + 180, 10.5, p, 0);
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
        this.projectStatic(activeVisit.forkS, -11.5, p, -0.05);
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
        this.projectStatic(gS, 0.35, p, 0);
        this.interstateGantry.group.position.set(p.x, p.y, p.z);
        this.interstateGantry.group.rotation.set(0, -p.yaw, 0);
        this.lightSign(this.interstateGantry.boardMat, gS - s0);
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
        this.projectStatic(ws, 13.8, p, -0.1);
        wR.position.set(p.x, p.y, p.z);
        wR.rotation.set(p.pitch, -p.yaw, 0);

        const wL = this.soundWallPool[wIdx++];
        wL.visible = true;
        this.projectStatic(ws, -27.2, p, -0.1);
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
        this.projectStatic(clampedS, anchorD, p, -1.5);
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
            tw.bldg.material = this.skylineTowerMats[matIdx % this.skylineTowerMats.length];
            const hScale = theme === 'downtown' ? 1.28 : theme === 'alpine' ? 0.78 : 1.0;
            tw.bldg.scale.y = hScale;
            tw.bldg.position.y = tw.baseH * hScale * 0.5 - 6;
            if (tw.spire) tw.spire.position.y = tw.baseH * hScale + 4;
            if (tw.strobe) tw.strobe.position.y = tw.baseH * hScale + 14;
          }
        }
      } else {
        this.skylineGroup.visible = false;
      }
    }

    // F. Inside-City Buildings, Cross-Streets & Skybridges
    this.placeCityBoulevard(s0, activeVisit);
  }
};
