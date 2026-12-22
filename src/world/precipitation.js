import * as THREE from 'three';
import { hash01 } from '../core/math.js';
import { createCanvas } from './canvasTexture.js';

const RAIN_MAX = 480;
const SNOW_MAX = 560;

export const precipitation = {
  initPrecipitation() {
    this.rainPositions = new Float32Array(RAIN_MAX * 6);
    this.rainSeeds = new Float32Array(RAIN_MAX * 3);
    for (let i = 0; i < RAIN_MAX; i++) {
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

    const { canvas: flakeCanvas, ctx: fctx } = createCanvas(32, 32);
    const fgrad = fctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    fgrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    fgrad.addColorStop(0.5, 'rgba(240, 248, 255, 0.7)');
    fgrad.addColorStop(1.0, 'rgba(240, 248, 255, 0.0)');
    fctx.fillStyle = fgrad;
    fctx.fillRect(0, 0, 32, 32);
    const flakeTex = new THREE.CanvasTexture(flakeCanvas);

    this.snowPositions = new Float32Array(SNOW_MAX * 3);
    for (let i = 0; i < SNOW_MAX; i++) {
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
  },

  updatePrecipitation(dt, speed) {
    const { precip } = this.weather;
    const sheltered = precip !== 'none' && this.route.getZoneInfo(this.playerS).inTunnel;
    this.rainLines.visible = precip === 'rain' && !sheltered;
    this.snowPoints.visible = precip === 'snow' && !sheltered;
    const spd = Math.max(0, speed);

    if (this.rainLines.visible) {
      const streakZ = Math.min(1.85, 0.22 + spd * 0.032);
      const count = this.gfx.reducedParticles ? 220 : RAIN_MAX;
      const pos = this.rainPositions;
      const seeds = this.rainSeeds;
      for (let i = 0; i < count; i++) {
        const sIdx = i * 3;
        const x = seeds[sIdx];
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
      this.rainLines.geometry.setDrawRange(0, count * 2);
    }

    if (this.snowPoints.visible) {
      const t = this.time;
      const count = this.gfx.reducedParticles ? 260 : SNOW_MAX;
      const pos = this.snowPositions;
      for (let i = 0; i < count; i++) {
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
      this.snowPoints.geometry.setDrawRange(0, count);
    }
  }
};
