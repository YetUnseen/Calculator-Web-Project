import * as THREE from 'three';
import { hash01 } from '../core/math.js';
import { getBiomeInfo, terrainHeightOffset } from './terrain.js';

export const foliage = {
  initFoliage() {
    this.treeStep = 22;
    this.treeSlots = 40;
    this.treeTotal = this.treeSlots * 3;

    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4d3a2b });
    // 1. Conifer Pines
    const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6);
    pineTrunkGeo.translate(0, 1.6, 0);
    this.pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, this.treeTotal);
    this.pineTrunks.frustumCulled = false;
    this.staticGroup.add(this.pineTrunks);

    const pineCrownGeo = new THREE.ConeGeometry(2.1, 5.8, 7);
    pineCrownGeo.translate(0, 5.2, 0);
    this.crownMat = new THREE.MeshLambertMaterial({ color: 0x355e3b });
    this.pineCrowns = new THREE.InstancedMesh(pineCrownGeo, this.crownMat, this.treeTotal);
    this.pineCrowns.frustumCulled = false;
    this.staticGroup.add(this.pineCrowns);

    // 2. Coastal / Sunbelt Palms
    const palmCount = Math.max(8, Math.round(this.treeTotal * 0.45));
    const palmTrunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 6.4, 6);
    palmTrunkGeo.translate(0, 3.2, 0);
    this.palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b5344 }), palmCount);
    this.palmTrunks.frustumCulled = false;
    this.staticGroup.add(this.palmTrunks);

    const palmHeadGeo = new THREE.ConeGeometry(2.6, 1.4, 6);
    palmHeadGeo.rotateX(Math.PI);
    palmHeadGeo.translate(0, 6.3, 0);
    this.palmCrownMat = new THREE.MeshLambertMaterial({ color: 0x4d7c38 });
    this.palmCrowns = new THREE.InstancedMesh(palmHeadGeo, this.palmCrownMat, palmCount);
    this.palmCrowns.frustumCulled = false;
    this.staticGroup.add(this.palmCrowns);

    // 3. Deciduous Trees & Shrubs
    const decCount = Math.max(8, Math.round(this.treeTotal * 0.45));
    this.decTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, decCount);
    this.decTrunks.frustumCulled = false;
    this.staticGroup.add(this.decTrunks);

    const decCrownGeo = new THREE.DodecahedronGeometry(2.2, 0);
    decCrownGeo.translate(0, 4.6, 0);
    this.decCrownMat = new THREE.MeshLambertMaterial({ color: 0x4a7838 });
    this.decCrowns = new THREE.InstancedMesh(decCrownGeo, this.decCrownMat, decCount);
    this.decCrowns.frustumCulled = false;
    this.staticGroup.add(this.decCrowns);

    const shrubGeo = new THREE.DodecahedronGeometry(0.95, 0);
    shrubGeo.translate(0, 0.55, 0);
    this.shrubMesh = new THREE.InstancedMesh(shrubGeo, this.decCrownMat, decCount);
    this.shrubMesh.frustumCulled = false;
    this.staticGroup.add(this.shrubMesh);

    this.foliageMeshes = [
      this.pineTrunks, this.pineCrowns, this.palmTrunks, this.palmCrowns,
      this.decTrunks, this.decCrowns, this.shrubMesh
    ];
  },

  /** `density` is 0 to 1, from the graphics quality. */
  setFoliageDensity(density) {
    this.treesPerSlot = Math.max(1, Math.round(3 * density));
    const total = this.treeSlots * this.treesPerSlot;
    this.palmLimit = this.decLimit = Math.max(8, Math.round(total * 0.45));
    this.pineLimit = total;
  },

  placeFoliage(s0) {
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
        const zi = this.route.getZoneInfo(s);

        // In cities, only place neat boulevard palms/trees behind sidewalks; suppress on ramps/tunnels
        if (zi.inTunnel || zi.zone === 'ramp_in' || zi.zone === 'ramp_out') continue;

        const rb = this.route.getRoadBounds(s);
        const minRight = zi.zone === 'city' ? 14.5 : Math.max(18.5, rb.maxD + 6.0);
        const distOut = minRight + hash01(seed + 3) * (zi.zone === 'city' ? 4.0 : 80);
        const d = rSide > 0.42 ? distOut : -(zi.zone === 'city' ? 13.8 + hash01(seed + 3) * 3.5 : 27.0 + distOut * 0.8);
        const yOff = zi.zone === 'city' ? 0.24 : terrainHeightOffset(s, d, zi.zone);
        const scale = 0.72 + hash01(seed + 4) * 0.82;

        this.projectStatic(s, d, p, yOff - 0.15);
        obj.position.set(p.x, p.y, p.z);
        obj.rotation.set(0, hash01(seed + 5) * Math.PI * 2, 0);
        obj.scale.set(scale, scale * (0.9 + hash01(seed + 6) * 0.35), scale);
        obj.updateMatrix();

        const biome = getBiomeInfo(s, Math.abs(d));
        const speciesRoll = hash01(seed + 9);
        const usePalm =
          (zi.city && (zi.city.theme === 'bay' || zi.city.theme === 'mesa')) ||
          (!zi.city && biome.coastal > 0.65 && speciesRoll < 0.65);

        if (usePalm && palmIdx < this.palmLimit) {
          this.palmTrunks.setMatrixAt(palmIdx, obj.matrix);
          this.palmCrowns.setMatrixAt(palmIdx, obj.matrix);
          palmIdx++;
        } else if (speciesRoll < 0.32 && decIdx < this.decLimit) {
          this.decTrunks.setMatrixAt(decIdx, obj.matrix);
          this.decCrowns.setMatrixAt(decIdx, obj.matrix);
          decIdx++;
        } else if (speciesRoll > 0.86 && shrubIdx < this.decLimit && zi.zone === 'highway') {
          this.shrubMesh.setMatrixAt(shrubIdx++, obj.matrix);
        } else if (pineIdx < this.pineLimit) {
          this.pineTrunks.setMatrixAt(pineIdx, obj.matrix);
          this.pineCrowns.setMatrixAt(pineIdx, obj.matrix);
          pineIdx++;
        }
      }
    }

    this.pineTrunks.count = this.pineCrowns.count = pineIdx;
    this.palmTrunks.count = this.palmCrowns.count = palmIdx;
    this.decTrunks.count = this.decCrowns.count = decIdx;
    this.shrubMesh.count = shrubIdx;
    for (let i = 0; i < this.foliageMeshes.length; i++) {
      const mesh = this.foliageMeshes[i];
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
};
