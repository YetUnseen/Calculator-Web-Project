import * as THREE from 'three';
import { createCanvas, makeCanvasTexture } from './canvasTexture.js';

export const signs = {
  makeSignCanvasTexture(line1, line2, bgColor, borderColor, textColor) {
    const { canvas: c, ctx } = createCanvas(512, 192);
    ctx.fillStyle = bgColor || '#0f5c3a';
    ctx.fillRect(0, 0, 512, 192);

    ctx.strokeStyle = borderColor || '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 172);

    ctx.fillStyle = textColor || '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 40px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(line1, 256, 80);
    ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(line2, 256, 138);

    return makeCanvasTexture(c, (this.gfx && this.gfx.anisotropy) || 2, false);
  },

  _buildGantryMesh(spanWidth, boardW, boardH, tex) {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.6 });
    const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });
    const g = new THREE.Group();

    const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.2, 8), steelMat);
    leftLeg.position.set(-spanWidth * 0.5, 4.1, 0);
    g.add(leftLeg);

    const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.2, 8), steelMat);
    rightLeg.position.set(spanWidth * 0.5, 4.1, 0);
    g.add(rightLeg);

    const trussTop = new THREE.Mesh(new THREE.BoxGeometry(spanWidth + 0.6, 0.35, 0.35), steelMat);
    trussTop.position.set(0, 8.15, 0);
    g.add(trussTop);

    const trussBot = new THREE.Mesh(new THREE.BoxGeometry(spanWidth + 0.6, 0.22, 0.35), steelMat);
    trussBot.position.set(0, 7.25, 0);
    g.add(trussBot);

    const boardMat = new THREE.MeshBasicMaterial({ map: tex });
    const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), boardMat);
    boardFace.position.set(0.6, 6.95, 0.19);
    g.add(boardFace);

    const boardBack = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.15, boardH + 0.15, 0.16), signBackMat);
    boardBack.position.set(0.6, 6.95, 0.08);
    g.add(boardBack);

    return { group: g, boardMat };
  },

  initGantriesAndSigns() {
    this.gantryStep = 840;
    const gantryLegends = [
      ['INTERSTATE 101 • EXPRESS', '4 LANES OPEN'],
      ['COASTAL CORRIDOR • NORTH', 'KEEP RIGHT FOR EXITS'],
      ['ROUTE 80 • METRO BYPASS', 'CLEAR ROAD AHEAD'],
      ['PACIFIC SKYWAY • 101', 'EXPRESS LANES OPEN']
    ];
    this.gantryTextures = gantryLegends.map((l) =>
      this.makeSignCanvasTexture(l[0], l[1], '#0d5b38', '#f8fafc', '#ffffff')
    );

    this.gantryPool = [];
    for (let i = 0; i < 2; i++) {
      const built = this._buildGantryMesh(21.4, 8.6, 3.0, this.gantryTextures[0]);
      this.staticGroup.add(built.group);
      this.gantryPool.push({ group: built.group, boardMat: built.boardMat, lastSlot: -1 });
    }

    // Roadside Speed Limit / Mile Marker Signs (every 260m, pool of 4)
    this.signStep = 260;
    const signLegends = [
      ['SPEED LIMIT', '110 KM/H', '#f8fafc', '#1e293b', '#0f172a'],
      ['HIGHWAY 101', 'STAY IN LANE', '#0d5b38', '#ffffff', '#ffffff'],
      ['KEEP RIGHT', 'EXCEPT TO PASS', '#f8fafc', '#1e293b', '#0f172a'],
      ['REST AREA', 'SERVICES AHEAD', '#1d4ed8', '#ffffff', '#ffffff']
    ];
    this.signTextures = signLegends.map((l) =>
      this.makeSignCanvasTexture(l[0], l[1], l[2], l[3], l[4])
    );

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.6 });
    const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });

    this.signPool = [];
    for (let i = 0; i < 4; i++) {
      const sg = new THREE.Group();
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.3, 6), steelMat);
      leg.position.set(0, 1.65, 0);
      sg.add(leg);

      const plateMat = new THREE.MeshBasicMaterial({ map: this.signTextures[i % this.signTextures.length] });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.15), plateMat);
      face.position.set(0, 3.2, 0.05);
      sg.add(face);

      const back = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.2, 0.06), signBackMat);
      back.position.set(0, 3.2, 0.01);
      sg.add(back);

      this.staticGroup.add(sg);
      this.signPool.push({ group: sg, plateMat, lastSlot: -1 });
    }
  },

  makeSpeedLimitTexture(limitKmh, isRadarWarning) {
    const { canvas: c, ctx } = createCanvas(512, 256);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 240);

    if (isRadarWarning) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(14, 14, 484, 54);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED RADAR AHEAD', 256, 52);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(14, 14, 484, 50);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED LIMIT', 256, 50);
    }

    const cx = 148;
    const cy = 160;
    const r = 74;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 58px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(limitKmh), cx, cy + 3);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'left';
    ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('KM/H', 250, 148);
    ctx.fillStyle = isRadarWarning ? '#b91c1c' : '#475569';
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(isRadarWarning ? 'RADAR PATROL' : 'OBEY LIMIT', 250, 192);

    return makeCanvasTexture(c, (this.gfx && this.gfx.anisotropy) || 2, false);
  },

  makeChevronTexture(dir) {
    const { canvas: c, ctx } = createCanvas(128, 128);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 118, 118);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 22;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    if (dir > 0) {
      ctx.moveTo(42, 24);
      ctx.lineTo(88, 64);
      ctx.lineTo(42, 104);
    } else {
      ctx.moveTo(86, 24);
      ctx.lineTo(40, 64);
      ctx.lineTo(86, 104);
    }
    ctx.stroke();

    return makeCanvasTexture(c, 2, false);
  },

  initCurveChevrons() {
    this.chevronStep = 28;
    this.chevronTexRight = this.makeChevronTexture(1);
    this.chevronTexLeft = this.makeChevronTexture(-1);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.5 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const postGeo = new THREE.CylinderGeometry(0.045, 0.055, 2.05, 6);
    postGeo.translate(0, 1.02, 0);
    const faceGeo = new THREE.PlaneGeometry(1.05, 1.05);
    const backGeo = new THREE.BoxGeometry(1.08, 1.08, 0.05);

    this.chevronPool = [];
    for (let i = 0; i < 20; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(postGeo, postMat));
      const mat = new THREE.MeshBasicMaterial({ map: this.chevronTexRight });
      const face = new THREE.Mesh(faceGeo, mat);
      face.position.set(0, 1.85, 0.035);
      g.add(face);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, 1.85, 0);
      g.add(back);
      g.visible = false;
      this.staticGroup.add(g);
      this.chevronPool.push({ group: g, mat, lastDir: 1 });
    }
  },

  _updateExitGantryTexture(slot, cityName, distMeters) {
    const rounded = Math.max(0, Math.round(distMeters / 50) * 50);
    const key = slot + ':' + cityName + ':' + rounded;
    if (this._lastExitGantryKey === key) return;
    this._lastExitGantryKey = key;

    const ctx = this.exitGantryCtx;
    ctx.fillStyle = '#0d5b38';
    ctx.fillRect(0, 0, 640, 224);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 620, 204);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(22, 22, 162, 46);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT ' + (slot + 1), 103, 55);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.font = 'bold 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(cityName.toUpperCase(), 205, 62);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const distText = rounded <= 50 ? 'EXIT NOW  ↗' : 'KEEP RIGHT  ' + rounded + ' M  ↗';
    ctx.fillText(distText, 320, 152);

    this.exitGantryTex.needsUpdate = true;
  }
};
