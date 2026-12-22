import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { createCanvas } from '../world/canvasTexture.js';

function makeSoftPuffTexture() {
  const { canvas: c, ctx } = createCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  g.addColorStop(0.45, 'rgba(245, 250, 255, 0.45)');
  g.addColorStop(1.0, 'rgba(240, 248, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function makeFlameTexture() {
  const { canvas: c, ctx } = createCanvas(64, 128);
  ctx.clearRect(0, 0, 64, 128);

  const outer = ctx.createRadialGradient(32, 92, 4, 32, 66, 56);
  outer.addColorStop(0.0, 'rgba(255, 245, 210, 1.0)');
  outer.addColorStop(0.28, 'rgba(255, 165, 35, 0.92)');
  outer.addColorStop(0.65, 'rgba(245, 85, 15, 0.45)');
  outer.addColorStop(1.0, 'rgba(220, 40, 10, 0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.quadraticCurveTo(58, 70, 44, 118);
  ctx.quadraticCurveTo(32, 126, 20, 118);
  ctx.quadraticCurveTo(6, 70, 32, 6);
  ctx.closePath();
  ctx.fill();

  const core = ctx.createRadialGradient(32, 98, 2, 32, 90, 24);
  core.addColorStop(0.0, 'rgba(235, 250, 255, 1.0)');
  core.addColorStop(0.5, 'rgba(70, 185, 255, 0.85)');
  core.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.ellipse(32, 92, 14, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  return new THREE.CanvasTexture(c);
}

export class DrivingParticles {
  constructor(scene, profile) {
    this.scene = scene;
    // Buffers are sized for the best quality; lower settings use the front part of each pool
    this.puffCap = 180;
    this.streakCap = 48;
    this.flameCap = 16;
    this.applyProfile(profile);

    this._puffCursor = 0;
    this._streakCursor = 0;
    this._flameCursor = 0;
    this._smokeEmitAcc = 0;
    this._sprayEmitAcc = 0;
    this._windEmitAcc = 0;
    this._randSeed = 1337;

    // Pre-allocated typed arrays for zero-GC puff simulation
    this._pPos = new Float32Array(this.puffCap * 3);
    this._pVel = new Float32Array(this.puffCap * 3);
    this._pCol = new Float32Array(this.puffCap * 3);
    this._pSize = new Float32Array(this.puffCap);
    this._pAlpha = new Float32Array(this.puffCap);
    this._pAge = new Float32Array(this.puffCap);
    this._pMaxAge = new Float32Array(this.puffCap);
    this._pGrowth = new Float32Array(this.puffCap);
    this._pActive = new Uint8Array(this.puffCap);

    // Pre-allocated typed arrays for zero-GC wind streaks
    this._sLinePos = new Float32Array(this.streakCap * 6);
    this._sLineCol = new Float32Array(this.streakCap * 6);
    this._sOrigin = new Float32Array(this.streakCap * 3);
    this._sVel = new Float32Array(this.streakCap * 3);
    this._sLen = new Float32Array(this.streakCap);
    this._sAge = new Float32Array(this.streakCap);
    this._sMaxAge = new Float32Array(this.streakCap);
    this._sActive = new Uint8Array(this.streakCap);

    // Backfire flame pool state
    this._flames = [];

    this._puffTex = makeSoftPuffTexture();
    this._flameTex = makeFlameTexture();

    // 1) Pooled Puff Points (tire smoke + wet spray mist)
    const puffGeo = new THREE.BufferGeometry();
    puffGeo.setAttribute('position', new THREE.BufferAttribute(this._pPos, 3));
    puffGeo.setAttribute('aColor', new THREE.BufferAttribute(this._pCol, 3));
    puffGeo.setAttribute('aSize', new THREE.BufferAttribute(this._pSize, 1));
    puffGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this._pAlpha, 1));

    const puffMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: this._puffTex },
        uScale: { value: 360.0 }
      },
      vertexShader: [
        'attribute float aSize;',
        'attribute float aAlpha;',
        'attribute vec3 aColor;',
        'varying float vAlpha;',
        'varying vec3 vColor;',
        'uniform float uScale;',
        'void main() {',
        '  vAlpha = aAlpha;',
        '  vColor = aColor;',
        '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
        '  float zDist = max(-mvPosition.z, 0.5);',
        '  gl_PointSize = aAlpha > 0.002 ? clamp(aSize * (uScale / zDist), 1.0, 96.0) : 0.0;',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying float vAlpha;',
        'varying vec3 vColor;',
        'uniform sampler2D uMap;',
        'void main() {',
        '  if (vAlpha <= 0.002) discard;',
        '  gl_FragColor = vec4(vColor, vAlpha * texture2D(uMap, gl_PointCoord).a);',
        '}'
      ].join('\n')
    });

    this._puffPoints = new THREE.Points(puffGeo, puffMat);
    this._puffPoints.frustumCulled = false;
    this.scene.add(this._puffPoints);

    // 2) Pooled High-Speed Wind Streaks
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(this._sLinePos, 3));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(this._sLineCol, 3));
    const streakMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this._streakLines = new THREE.LineSegments(streakGeo, streakMat);
    this._streakLines.frustumCulled = false;
    this.scene.add(this._streakLines);

    // 3) Pooled Backfire Exhaust Flames (crossed flame planes + core sprite)
    this._flameGroup = new THREE.Group();
    this.scene.add(this._flameGroup);

    const flamePlaneGeo = new THREE.PlaneGeometry(0.42, 0.92);
    // Shift so base sits at local origin and tip shoots along +Z (rearward)
    flamePlaneGeo.rotateX(Math.PI / 2);
    flamePlaneGeo.translate(0, 0, 0.44);

    const glowPlaneGeo = new THREE.PlaneGeometry(0.55, 0.55);
    const glowTex = this._puffTex;

    for (let i = 0; i < this.flameCap; i++) {
      const g = new THREE.Group();
      g.visible = false;

      const matA = new THREE.MeshBasicMaterial({
        map: this._flameTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending
      });

      const planeH = new THREE.Mesh(flamePlaneGeo, matA);
      const planeV = new THREE.Mesh(flamePlaneGeo, matA);
      planeV.rotation.z = Math.PI / 2;
      g.add(planeH);
      g.add(planeV);

      const glowMat = new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0x60a5fa,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending
      });
      const coreGlow = new THREE.Mesh(glowPlaneGeo, glowMat);
      coreGlow.position.set(0, 0, 0.08);
      g.add(coreGlow);

      this._flameGroup.add(g);
      this._flames.push({
        group: g,
        mat: matA,
        glowMat,
        active: false,
        age: 0,
        maxAge: 0.14,
        baseScale: 1.0
      });
    }
  }

  applyProfile(profile) {
    this.puffLimit = clamp(Math.round(profile.particleCount * 1.5), 24, this.puffCap);
    this.streakLimit = clamp(Math.round(profile.particleCount * 0.45), 12, this.streakCap);
  }

  _rand() {
    this._randSeed = (this._randSeed * 1664525 + 1013904223) >>> 0;
    return this._randSeed / 4294967296;
  }

  _spawnPuff(px, py, pz, vx, vy, vz, r, g, b, size, growth, maxAge, alpha) {
    const idx = this._puffCursor;
    this._puffCursor = (this._puffCursor + 1) % this.puffLimit;

    const i3 = idx * 3;
    this._pPos[i3] = px;
    this._pPos[i3 + 1] = py;
    this._pPos[i3 + 2] = pz;
    this._pVel[i3] = vx;
    this._pVel[i3 + 1] = vy;
    this._pVel[i3 + 2] = vz;
    this._pCol[i3] = r;
    this._pCol[i3 + 1] = g;
    this._pCol[i3 + 2] = b;
    this._pSize[idx] = size;
    this._pAlpha[idx] = alpha;
    this._pAge[idx] = 0;
    this._pMaxAge[idx] = maxAge;
    this._pGrowth[idx] = growth;
    this._pActive[idx] = 1;
  }

  _spawnStreak(px, py, pz, vx, vy, vz, len, maxAge) {
    const idx = this._streakCursor;
    this._streakCursor = (this._streakCursor + 1) % this.streakLimit;

    const i3 = idx * 3;
    this._sOrigin[i3] = px;
    this._sOrigin[i3 + 1] = py;
    this._sOrigin[i3 + 2] = pz;
    this._sVel[i3] = vx;
    this._sVel[i3 + 1] = vy;
    this._sVel[i3 + 2] = vz;
    this._sLen[idx] = len;
    this._sAge[idx] = 0;
    this._sMaxAge[idx] = maxAge;
    this._sActive[idx] = 1;
  }

  /** Shoots a flame from each exhaust tip in `tips` (scene positions). */
  emitBackfire(yaw, intensity, tips) {
    const inten = clamp(intensity, 0.25, 1.4);
    for (let i = 0; i < tips.length; i++) {
      const slot = this._flames[this._flameCursor];
      this._flameCursor = (this._flameCursor + 1) % this._flames.length;

      slot.active = true;
      slot.age = 0;
      slot.maxAge = 0.09 + 0.07 * inten + this._rand() * 0.04;
      slot.baseScale = 0.65 + inten * 0.62 + this._rand() * 0.22;

      slot.group.position.copy(tips[i]);
      slot.group.rotation.set(0, -yaw + (this._rand() - 0.5) * 0.14, this._rand() * Math.PI * 2);
      slot.group.scale.set(slot.baseScale * 0.78, slot.baseScale * 0.78, slot.baseScale);
      slot.mat.opacity = 0.96;
      slot.glowMat.opacity = 0.85;
      slot.group.visible = true;
    }
  }

  /** `car`: pos, yaw, speedMs, lateralSlip, slipstream, wetRoad, width, length. */
  update(dt, car) {
    if (dt <= 0) return;
    const { pos, yaw, speedMs, wetRoad } = car;
    const lateralSlip = Math.abs(car.lateralSlip);
    const slipstream = clamp(car.slipstream, 0, 1);

    const rx = Math.cos(yaw);
    const rz = Math.sin(yaw);
    const fwdX = Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rearX = -fwdX;
    const rearZ = -fwdZ;

    const halfW = car.width * 0.44;
    const axleZ = car.length * 0.30;

    // 1) Tire slip smoke (lateralSlip > 0.55)
    if (lateralSlip > 0.55 && speedMs > 6) {
      const slipIntensity = clamp((lateralSlip - 0.55) / 1.1, 0.25, 1.0);
      this._smokeEmitAcc += dt * (26 + 34 * slipIntensity);
      while (this._smokeEmitAcc >= 1) {
        this._smokeEmitAcc -= 1;
        for (let side = -1; side <= 1; side += 2) {
          const wx = pos.x + rx * (side * halfW) + rearX * axleZ + (this._rand() - 0.5) * 0.16;
          const wy = pos.y + 0.14;
          const wz = pos.z + rz * (side * halfW) + rearZ * axleZ + (this._rand() - 0.5) * 0.16;
          const shade = 0.80 + this._rand() * 0.14;
          this._spawnPuff(
            wx,
            wy,
            wz,
            rearX * (3.5 + speedMs * 0.14) + (this._rand() - 0.5) * 1.8,
            0.7 + this._rand() * 0.9,
            rearZ * (3.5 + speedMs * 0.14) + (this._rand() - 0.5) * 1.8,
            shade,
            shade,
            shade + 0.02,
            0.55 + slipIntensity * 0.35,
            1.65,
            0.55 + this._rand() * 0.30,
            0.34 + 0.22 * slipIntensity
          );
        }
      }
    } else {
      this._smokeEmitAcc = 0;
    }

    // 2) Wet-road wheel spray mist (wetRoad && speedMs > 12)
    if (wetRoad && speedMs > 12) {
      const sprayRate = clamp((speedMs - 12) / 48, 0.15, 1.0);
      this._sprayEmitAcc += dt * (18 + 26 * sprayRate);
      while (this._sprayEmitAcc >= 1) {
        this._sprayEmitAcc -= 1;
        const side = this._rand() < 0.5 ? -1 : 1;
        const isRear = this._rand() < 0.65;
        const zOff = isRear ? axleZ + 0.35 : -axleZ + 0.30;
        const wx = pos.x + rx * (side * (halfW + 0.04)) + rearX * zOff;
        const wy = pos.y + 0.16 + this._rand() * 0.18;
        const wz = pos.z + rz * (side * (halfW + 0.04)) + rearZ * zOff;
        this._spawnPuff(
          wx,
          wy,
          wz,
          rearX * (speedMs * 0.28 + 3) + rx * (side * (0.6 + this._rand() * 0.7)),
          0.9 + sprayRate * 1.2 + this._rand() * 0.7,
          rearZ * (speedMs * 0.28 + 3) + rz * (side * (0.6 + this._rand() * 0.7)),
          0.78,
          0.85,
          0.94,
          0.48 + sprayRate * 0.42,
          1.9,
          0.42 + this._rand() * 0.24,
          0.22 + 0.18 * sprayRate
        );
      }
    } else {
      this._sprayEmitAcc = 0;
    }

    // 3) High-speed wind streaks (speedMs > 58)
    if (speedMs > 58) {
      const windFrac = clamp((speedMs - 58) / 45, 0.15, 1.0);
      this._windEmitAcc += dt * (18 + 28 * windFrac + slipstream * 14);
      while (this._windEmitAcc >= 1) {
        this._windEmitAcc -= 1;
        const side = (this._rand() - 0.5) * 2.0;
        const latD = (Math.abs(side) * 1.15 + 0.95) * (side < 0 ? -1 : 1);
        const fwdOff = 2.6 + this._rand() * 4.5;
        const heightOff = 0.35 + this._rand() * 1.15;
        const sx = pos.x + rx * latD + fwdX * fwdOff;
        const sy = pos.y + heightOff;
        const sz = pos.z + rz * latD + fwdZ * fwdOff;
        const relSpeed = speedMs * (0.72 + this._rand() * 0.25);
        this._spawnStreak(
          sx,
          sy,
          sz,
          rearX * relSpeed,
          0,
          rearZ * relSpeed,
          1.6 + windFrac * 2.8,
          0.16 + this._rand() * 0.12
        );
      }
    } else {
      this._windEmitAcc = 0;
    }

    // Advance puff pool
    let puffsDirty = false;
    for (let i = 0; i < this.puffCap; i++) {
      if (!this._pActive[i]) continue;
      puffsDirty = true;
      const age = this._pAge[i] + dt;
      const maxAge = this._pMaxAge[i];
      if (age >= maxAge) {
        this._pActive[i] = 0;
        this._pAlpha[i] = 0;
        continue;
      }
      this._pAge[i] = age;
      const i3 = i * 3;
      this._pPos[i3] += this._pVel[i3] * dt;
      this._pPos[i3 + 1] += this._pVel[i3 + 1] * dt;
      this._pPos[i3 + 2] += this._pVel[i3 + 2] * dt;
      const drag = Math.max(0, 1 - 1.8 * dt);
      this._pVel[i3] *= drag;
      this._pVel[i3 + 2] *= drag;
      this._pSize[i] += this._pGrowth[i] * dt;
      const lifeFrac = age / maxAge;
      this._pAlpha[i] *= Math.max(0.85, 1 - lifeFrac * 2.8 * dt);
    }

    this._puffPoints.visible = puffsDirty;
    if (puffsDirty) {
      const g = this._puffPoints.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.aColor.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aAlpha.needsUpdate = true;
    }

    // Advance wind streaks pool
    let streaksDirty = false;
    for (let i = 0; i < this.streakCap; i++) {
      if (!this._sActive[i]) continue;
      streaksDirty = true;
      const age = this._sAge[i] + dt;
      const maxAge = this._sMaxAge[i];
      const i6 = i * 6;
      if (age >= maxAge) {
        this._sActive[i] = 0;
        this._sLinePos[i6] = 0;
        this._sLinePos[i6 + 1] = -999;
        this._sLinePos[i6 + 2] = 0;
        this._sLinePos[i6 + 3] = 0;
        this._sLinePos[i6 + 4] = -999;
        this._sLinePos[i6 + 5] = 0;
        continue;
      }
      this._sAge[i] = age;
      const i3 = i * 3;
      const ox = this._sOrigin[i3] + this._sVel[i3] * dt;
      const oy = this._sOrigin[i3 + 1] + this._sVel[i3 + 1] * dt;
      const oz = this._sOrigin[i3 + 2] + this._sVel[i3 + 2] * dt;
      this._sOrigin[i3] = ox;
      this._sOrigin[i3 + 1] = oy;
      this._sOrigin[i3 + 2] = oz;

      const vLen = Math.hypot(this._sVel[i3], this._sVel[i3 + 2]) || 1;
      const dx = (this._sVel[i3] / vLen) * this._sLen[i];
      const dz = (this._sVel[i3 + 2] / vLen) * this._sLen[i];

      this._sLinePos[i6] = ox;
      this._sLinePos[i6 + 1] = oy;
      this._sLinePos[i6 + 2] = oz;
      this._sLinePos[i6 + 3] = ox - dx;
      this._sLinePos[i6 + 4] = oy;
      this._sLinePos[i6 + 5] = oz - dz;

      const fade = Math.sin((age / maxAge) * Math.PI);
      const cHead = 0.85 * fade;
      const cTail = 0.15 * fade;
      this._sLineCol[i6] = cHead;
      this._sLineCol[i6 + 1] = cHead * 0.96;
      this._sLineCol[i6 + 2] = cHead;
      this._sLineCol[i6 + 3] = cTail;
      this._sLineCol[i6 + 4] = cTail;
      this._sLineCol[i6 + 5] = cTail;
    }

    this._streakLines.visible = streaksDirty;
    if (streaksDirty) {
      const sg = this._streakLines.geometry;
      sg.attributes.position.needsUpdate = true;
      sg.attributes.color.needsUpdate = true;
    }

    // Advance backfire flame pool
    for (let i = 0; i < this._flames.length; i++) {
      const slot = this._flames[i];
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      const t = slot.age / slot.maxAge;
      const env = 1 - t;
      const flicker = 0.85 + 0.25 * Math.sin(slot.age * 110 + i * 2.1);
      const sc = slot.baseScale * (0.72 + 0.48 * env) * flicker;
      slot.group.scale.set(sc * 0.72, sc * 0.72, sc * (0.9 + 0.4 * env));
      slot.mat.opacity = 0.95 * env;
      slot.glowMat.opacity = 0.75 * env * env;
    }
  }

  reset() {
    this._smokeEmitAcc = 0;
    this._sprayEmitAcc = 0;
    this._windEmitAcc = 0;

    for (let i = 0; i < this.puffCap; i++) {
      this._pActive[i] = 0;
      this._pAlpha[i] = 0;
      this._pAge[i] = 0;
    }
    this._puffPoints.visible = false;

    for (let i = 0; i < this.streakCap; i++) this._sActive[i] = 0;
    this._streakLines.visible = false;

    for (let i = 0; i < this._flames.length; i++) {
      this._flames[i].active = false;
      this._flames[i].group.visible = false;
    }
  }
}
