import * as THREE from 'three';
import { REST_AREA_FIRST_S, REST_AREA_STEP, BILLBOARD_FIRST_S, BILLBOARD_STEP, TURBINE_FIRST_S, TURBINE_STEP } from './layout.js';
import { terrainHeightOffset } from './terrain.js';

export const landmarks = {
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
      this.staticGroup.add(og);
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
      this.staticGroup.add(tg);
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
    this.staticGroup.add(restGrp);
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
      this.staticGroup.add(tg);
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
      this.staticGroup.add(bg);
      this.billboardPool.push({ group: bg, bMat });
    }
  },

  placeLandmarks(s0) {
    const p = this.projOut;

    // 1. Overpass Bridges (exitS + 95 when staying on highway, plus periodic highway overpasses)
    if (this.overpassPool) {
      const bridgeList = [];
      if (!this.route.activeVisit) {
        const ex = this.route.findNextExit(Math.max(0, s0 - 250));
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
        if ((this.route.isNearInterchange(bs, 350, 450) || this.route.isInsideAnyVisit(bs, 220, 220) || this.route.getHighwayTunnelAt(bs))) {
          continue;
        }
        bridgeList.push(bs);
      }
      for (let i = 0; i < this.overpassPool.length; i++) {
        const og = this.overpassPool[i];
        if (i < bridgeList.length) {
          og.visible = true;
          this.projectStatic(bridgeList[i], 0, p, 0);
          og.position.set(p.x, p.y, p.z);
          og.rotation.set(0, -p.yaw, 0);
        } else {
          og.visible = false;
        }
      }
    }

    // 2. Cut-and-Cover Tunnels (highway every ~3.4km + spire_core underpass)
    if (this.tunnelPool) {
      const tunnels = this.route.getNearbyHighwayTunnel(s0, 680, 260);
      for (let i = 0; i < this.tunnelPool.length; i++) {
        const tObj = this.tunnelPool[i];
        if (i < tunnels.length) {
          const tun = tunnels[i];
          const len = tun.endS - tun.startS;
          tObj.group.visible = true;
          this.projectStatic(tun.startS, 0, p, 0);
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
      const zi = this.route.getZoneInfo(rs);
      const blocked = (this.route.isNearInterchange(rs, 420, 480) || this.route.isInsideAnyVisit(rs, 200, 200) || this.route.getHighwayTunnelAt(rs));
      if (rs >= s0 - 110 && rs <= s0 + 620 && zi.zone === 'highway' && !blocked) {
        this.restAreaGroup.visible = true;
        this.projectStatic(rs, 24.5, p, -0.1);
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
        const zi = this.route.getZoneInfo(ts);
        if (zi.zone !== 'highway') continue;
        for (let sub = 0; sub < 2; sub++) {
          const tb = this.turbinePool[tIdx++];
          tb.group.visible = true;
          const dOff = sub === 0 ? 78 + (k % 2) * 24 : -(82 + (k % 2) * 26);
          this.projectStatic(ts + sub * 85, dOff, p, terrainHeightOffset(ts, dOff, 'highway') - 0.5);
          tb.group.position.set(p.x, p.y, p.z);
          tb.group.rotation.set(0, -p.yaw + (sub === 0 ? -0.4 : 0.4), 0);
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
        const zi = this.route.getZoneInfo(bs);
        const rb = this.route.getRoadBounds(bs);
        if (bs < s0 - 90 || bs > s0 + 640 || zi.inTunnel || zi.zone !== 'highway' || rb.maxD > 10.5) {
          bObj.group.visible = false;
          continue;
        }
        bObj.group.visible = true;
        this.projectStatic(bs, 18.5, p, 0);
        bObj.group.position.set(p.x, p.y, p.z);
        bObj.group.rotation.set(0, -p.yaw - 0.14, 0);
        this.lightSign(bObj.bMat, bs - s0);
      }
    }
  },

  animateLandmarks(dt) {
    for (let i = 0; i < this.turbinePool.length; i++) {
      const turbine = this.turbinePool[i];
      if (turbine.group.visible) turbine.hub.rotation.z += dt * (1.35 + ((i + 1) % 3) * 0.25);
    }
  }
};
