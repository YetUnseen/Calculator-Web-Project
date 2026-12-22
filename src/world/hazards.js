import * as THREE from 'three';
import { createCanvas } from './canvasTexture.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { RADAR_LIMITS_KMH } from '../sim/roadFeatures.js';

export const hazards = {
  initRadars() {
    this.radarSignTextures = {};
    this.limitSignTextures = {};
    const uniq = Array.from(new Set(RADAR_LIMITS_KMH.concat([70, 75, 80, 85])));
    for (let i = 0; i < uniq.length; i++) {
      const lim = uniq[i];
      this.radarSignTextures[lim] = this.makeSpeedLimitTexture(lim, true);
      this.limitSignTextures[lim] = this.makeSpeedLimitTexture(lim, false);
    }

    const { canvas: fc, ctx: fctx } = createCanvas(64, 64);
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
      const carMesh = new Vehicle({
        archetype: isSuv ? 'suv' : 'sedan',
        color: isSuv ? 0x2b3442 : 0xdbe2ea,
        custom: { tint: 'limo' }
      });
      carMesh.group.rotation.y = 0.05;
      carMesh.setHeadlights(0.20);
      rg.add(carMesh.group);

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

      this.staticGroup.add(rg);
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

      this.staticGroup.add(sg);
      this.radarSignPool.push({ group: sg, plateMat, lastSlot: -1 });
    }
  },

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
      const carMesh = new Vehicle({
        archetype: isSuv ? 'suv' : 'sedan',
        color: isSuv ? 0x991b1b : 0x475569
      });
      carMesh.group.rotation.y = 0.05;
      carMesh.setHeadlights(0.15);
      hg.add(carMesh.group);

      for (let c = 0; c < 3; c++) {
        const cg = new THREE.Group();
        cg.position.set(-0.35 + c * 0.12, 0, 5.2 + c * 5.2);
        cg.add(new THREE.Mesh(coneGeo, coneMat));
        cg.add(new THREE.Mesh(stripGeo, coneStripMat));
        cg.add(new THREE.Mesh(coneBaseGeo, coneBaseMat));
        hg.add(cg);
      }

      this.staticGroup.add(hg);
      this.hazardPool.push({ group: hg, carMesh });
    }
  }
};
