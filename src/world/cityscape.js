import * as THREE from 'three';
import { hash01 } from '../core/math.js';
import { createCanvas, makeCanvasTexture } from './canvasTexture.js';

export const cityscape = {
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
    this.staticGroup.add(this.skylineGroup);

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
      this.staticGroup.add(bg);
      this.urbanBuildingPool.push({ group: bg, body, storefront, signBand, lastSlot: -1 });
    }

    // 3. Cross-Street Intersections & Overhead Traffic Light Gantries (every ~280m in city)
    const { canvas: cwC, ctx: cwCtx } = createCanvas(256, 64);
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
      this.staticGroup.add(cg);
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
      this.staticGroup.add(sb);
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
    this.staticGroup.add(this.monorailGroup);
  },

  placeCityBoulevard(s0, activeVisit) {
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
          this.projectStatic(s, dSide, p, 0);
          bObj.group.position.set(p.x, p.y, p.z);
          bObj.group.rotation.set(0, -p.yaw, 0);
          const hMult = theme === 'downtown' ? 1.35 : theme === 'mesa' ? 0.85 : theme === 'alpine' ? 0.78 : 1.0;
          bObj.body.scale.y = hMult;
          bObj.body.material = this.skylineTowerMats[matBase % this.skylineTowerMats.length];
          bObj.storefront.visible = this.isNight || theme === 'neon' || theme === 'downtown';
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
        this.projectStatic(cs, 0, p, 0);
        cObj.group.position.set(p.x, p.y, p.z);
        cObj.group.rotation.set(p.pitch, -p.yaw, 0);

        cObj.crossing = i;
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
        this.projectStatic(ss, 0, p, 0);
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
        this.projectStatic(ms, 0, p, 0);
        this.monorailGroup.position.set(p.x, p.y, p.z);
        this.monorailGroup.rotation.set(0, -p.yaw, 0);
      } else {
        this.monorailGroup.visible = false;
      }
    }
  },

  /** Traffic lights and skyline beacons. */
  animateCity(time) {
    for (let i = 0; i < this.crossStreetPool.length; i++) {
      const crossing = this.crossStreetPool[i];
      if (!crossing.group.visible) continue;
      // Mostly green, with a short amber phase staggered from one crossing to the next
      const amber = (time + crossing.crossing * 2.1) % 9.0 > 7.4;
      if (amber === crossing.amber) continue;
      crossing.amber = amber;
      for (let l = 0; l < crossing.greenMats.length; l++) {
        crossing.greenMats[l].color.setHex(amber ? 0x052e16 : 0x22c55e);
        crossing.amberMats[l].color.setHex(amber ? 0xf59e0b : 0x451a03);
      }
    }
    this.strobeMat.color.setHex(Math.sin(time * 3.8) > 0.2 ? 0xff2233 : 0x450a0a);
  }
};
