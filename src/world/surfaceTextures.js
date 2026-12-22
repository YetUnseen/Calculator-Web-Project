import * as THREE from 'three';
import { hash01 } from '../core/math.js';
import { LANE_CENTERS } from '../sim/traffic.js';
import { ROAD_MIN_D, ROAD_MAX_D, OPP_MIN_D, OPP_MAX_D, SLIP_MIN_D, SLIP_MAX_D, TEX_LEN } from './layout.js';
import { createCanvas, makeCanvasTexture } from './canvasTexture.js';

const ROAD_WIDTH = ROAD_MAX_D - ROAD_MIN_D;
const OPP_WIDTH = OPP_MAX_D - OPP_MIN_D;

export const surfaceTextures = {
  initRoadTextures() {
    const aniso = (this.gfx && this.gfx.anisotropy) || 4;

    // 1. Main 4-Lane Carriageway + Shoulders (width = 20m, length = 24m)
    const { canvas: c, ctx } = createCanvas(1024, 1024);
    const dToX = (d) => ((d - ROAD_MIN_D) / ROAD_WIDTH) * 1024;
    const mToPxX = (m) => (m / ROAD_WIDTH) * 1024;

    ctx.fillStyle = '#383e47';
    ctx.fillRect(0, 0, 1024, 1024);

    ctx.fillStyle = '#444b55';
    ctx.fillRect(0, 0, dToX(-7.4), 1024);
    ctx.fillRect(dToX(7.4), 0, 1024 - dToX(7.4), 1024);

    ctx.fillStyle = 'rgba(20, 23, 28, 0.12)';
    for (let i = 0; i < LANE_CENTERS.length; i++) {
      const lc = LANE_CENTERS[i];
      ctx.fillRect(dToX(lc - 1.05), 0, mToPxX(0.55), 1024);
      ctx.fillRect(dToX(lc + 0.50), 0, mToPxX(0.55), 1024);
    }

    for (let i = 0; i < 16000; i++) {
      const rx = hash01(i * 1.37) * 1024;
      const ry = hash01(i * 2.91) * 1024;
      const bright = hash01(i * 4.13) > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
      ctx.fillRect(rx, ry, 2, 2);
    }

    ctx.fillStyle = 'rgba(20, 23, 28, 0.45)';
    const rumbleCount = 48;
    for (let r = 0; r < rumbleCount; r++) {
      const y = (r / rumbleCount) * 1024;
      ctx.fillRect(dToX(-7.75), y, mToPxX(0.22), 7);
      ctx.fillRect(dToX(7.55), y, mToPxX(0.22), 7);
    }

    const edgeW = Math.max(4, mToPxX(0.16));
    ctx.fillStyle = '#f5b82e';
    ctx.fillRect(dToX(-7.4) - edgeW * 0.5, 0, edgeW, 1024);

    ctx.fillStyle = '#edf2f7';
    ctx.fillRect(dToX(7.4) - edgeW * 0.5, 0, edgeW, 1024);

    const dashW = Math.max(4, mToPxX(0.14));
    const dashH = Math.round((3.2 / TEX_LEN) * 1024);
    ctx.fillStyle = '#f1f5f9';
    const dividers = [-3.7, 0.0, 3.7];
    for (let dIdx = 0; dIdx < dividers.length; dIdx++) {
      const px = dToX(dividers[dIdx]) - dashW * 0.5;
      ctx.fillRect(px, 80, dashW, dashH);
      ctx.fillRect(px, 592, dashW, dashH);
    }
    this.mainRoadTex = makeCanvasTexture(c, aniso, true);

    // 2. Opposite 3-Lane Carriageway Texture
    const { canvas: oc, ctx: octx } = createCanvas(512, 512);
    const odToX = (d) => ((d - OPP_MIN_D) / OPP_WIDTH) * 512;
    octx.fillStyle = '#383e47';
    octx.fillRect(0, 0, 512, 512);
    octx.fillStyle = '#444b55';
    octx.fillRect(0, 0, odToX(-23.55), 512);
    octx.fillRect(odToX(-12.45), 0, 512 - odToX(-12.45), 512);

    octx.fillStyle = '#edf2f7';
    octx.fillRect(odToX(-23.55) - 2, 0, 4, 512);
    octx.fillStyle = '#f5b82e';
    octx.fillRect(odToX(-12.45) - 2, 0, 4, 512);

    octx.fillStyle = '#e2e8f0';
    const odashH = Math.round((3.2 / TEX_LEN) * 512);
    [-16.15, -19.85].forEach((dv) => {
      const px = odToX(dv) - 2;
      octx.fillRect(px, 40, 4, odashH);
      octx.fillRect(px, 296, 4, odashH);
    });
    this.oppRoadTex = makeCanvasTexture(oc, aniso, true);

    // 3. Concrete Median Barrier Texture
    const { canvas: mc, ctx: mctx } = createCanvas(128, 256);
    mctx.fillStyle = '#9aa3af';
    mctx.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 1200; i++) {
      mctx.fillStyle = hash01(i * 3.1) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
      mctx.fillRect(hash01(i * 5.7) * 128, hash01(i * 7.3) * 256, 2, 2);
    }
    mctx.fillStyle = 'rgba(30, 35, 42, 0.45)';
    for (let j = 0; j < 4; j++) {
      mctx.fillRect(0, j * 64, 128, 3);
    }
    this.medianTex = makeCanvasTexture(mc, aniso, true);

    // 4. Snow-Dusted 4-Lane & Opposite Road Textures
    const { canvas: sc, ctx: sctx } = createCanvas(1024, 1024);
    sctx.drawImage(c, 0, 0);
    sctx.fillStyle = 'rgba(226, 234, 244, 0.78)';
    sctx.fillRect(0, 0, dToX(-7.5), 1024);
    sctx.fillRect(dToX(7.5), 0, 1024 - dToX(7.5), 1024);
    sctx.fillStyle = 'rgba(218, 228, 238, 0.24)';
    [-7.4, -3.7, 0.0, 3.7, 7.4].forEach((edgeD) => {
      sctx.fillRect(dToX(edgeD) - 18, 0, 36, 1024);
    });
    this.snowRoadTex = makeCanvasTexture(sc, aniso, true);

    const { canvas: osc, ctx: osctx } = createCanvas(512, 512);
    osctx.drawImage(oc, 0, 0);
    osctx.fillStyle = 'rgba(226, 234, 244, 0.78)';
    osctx.fillRect(0, 0, odToX(-23.65), 512);
    osctx.fillRect(odToX(-12.35), 0, 512 - odToX(-12.35), 512);
    this.oppSnowRoadTex = makeCanvasTexture(osc, aniso, true);

    // 5. 5th Exit / Merge Slip-Lane Texture (d = 7.36 .. 13.6, center 9.25)
    const { canvas: slc, ctx: slctx } = createCanvas(512, 512);
    const slipW = SLIP_MAX_D - SLIP_MIN_D;
    const slToX = (d) => ((d - SLIP_MIN_D) / slipW) * 512;
    slctx.fillStyle = '#363c46';
    slctx.fillRect(0, 0, 512, 512);
    slctx.fillStyle = '#444b55';
    slctx.fillRect(slToX(11.15), 0, 512 - slToX(11.15), 512);

    // Thick short exit/merge dashes along d = 7.42
    slctx.fillStyle = '#f8fafc';
    for (let k = 0; k < 4; k++) {
      slctx.fillRect(slToX(7.42), k * 128 + 20, 14, 68);
    }
    // Solid white outer edge at d = 11.15
    slctx.fillRect(slToX(11.15) - 4, 0, 9, 512);
    // Painted arrow & EXIT marking at lane center d = 9.25
    const cx = slToX(9.25);
    slctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    slctx.beginPath();
    slctx.moveTo(cx, 120);
    slctx.lineTo(cx + 26, 175);
    slctx.lineTo(cx + 10, 175);
    slctx.lineTo(cx + 10, 265);
    slctx.lineTo(cx - 10, 265);
    slctx.lineTo(cx - 10, 175);
    slctx.lineTo(cx - 26, 175);
    slctx.closePath();
    slctx.fill();
    this.slipLaneTex = makeCanvasTexture(slc, aniso, true);

    // 6. City Boulevard 4-Lane Asphalt Texture (width = 17.6m, d = -8.45 .. +9.15)
    const { canvas: cc, ctx: cctx } = createCanvas(1024, 1024);
    const cityMin = -8.45;
    const cityW = 17.6;
    const cToX = (d) => ((d - cityMin) / cityW) * 1024;
    cctx.fillStyle = '#2d333d';
    cctx.fillRect(0, 0, 1024, 1024);
    // Granite gutter bands near curbs
    cctx.fillStyle = '#3f4754';
    cctx.fillRect(0, 0, cToX(-7.45), 1024);
    cctx.fillRect(cToX(7.45), 0, 1024 - cToX(7.45), 1024);
    for (let i = 0; i < 8000; i++) {
      cctx.fillStyle = hash01(i * 2.13) > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      cctx.fillRect(hash01(i * 3.7) * 1024, hash01(i * 5.9) * 1024, 2, 2);
    }
    // Curb lines
    cctx.fillStyle = '#f8fafc';
    cctx.fillRect(cToX(-7.42), 0, 10, 1024);
    cctx.fillRect(cToX(7.42) - 10, 0, 10, 1024);
    // Urban lane dashes at -3.7, 0.0, 3.7
    cctx.fillStyle = '#e2e8f0';
    [-3.7, 0.0, 3.7].forEach((dv) => {
      const px = cToX(dv) - 5;
      cctx.fillRect(px, 64, 10, 160);
      cctx.fillRect(px, 576, 10, 160);
    });
    this.cityRoadTex = makeCanvasTexture(cc, aniso, true);

    // 7. Sidewalk & Concrete Acoustic Sound Wall Textures
    const { canvas: swc, ctx: swctx } = createCanvas(256, 256);
    swctx.fillStyle = '#94a3b8';
    swctx.fillRect(0, 0, 256, 256);
    swctx.strokeStyle = '#64748b';
    swctx.lineWidth = 3;
    for (let y = 0; y < 256; y += 64) {
      swctx.beginPath();
      swctx.moveTo(0, y);
      swctx.lineTo(256, y);
      swctx.stroke();
    }
    for (let x = 0; x < 256; x += 64) {
      swctx.beginPath();
      swctx.moveTo(x, 0);
      swctx.lineTo(x, 256);
      swctx.stroke();
    }
    this.sidewalkTex = makeCanvasTexture(swc, aniso, true);

    const { canvas: wtc, ctx: wtctx } = createCanvas(256, 256);
    const wg = wtctx.createLinearGradient(0, 0, 256, 256);
    wg.addColorStop(0, '#0c4a6e');
    wg.addColorStop(0.5, '#0369a1');
    wg.addColorStop(1, '#075985');
    wtctx.fillStyle = wg;
    wtctx.fillRect(0, 0, 256, 256);
    wtctx.fillStyle = 'rgba(186, 230, 253, 0.28)';
    for (let i = 0; i < 48; i++) {
      const wx = hash01(i * 4.1) * 230;
      const wy = hash01(i * 7.3) * 246;
      wtctx.fillRect(wx, wy, 18 + hash01(i * 2.9) * 22, 3);
    }
    this.waterTex = makeCanvasTexture(wtc, aniso, true);
    this.waterTex.wrapS = THREE.RepeatWrapping;

    // 8. Procedural Building Window Facade Textures (4 themes)
    this.buildingTextures = [
      this._makeBuildingFacadeTex('#1e293b', '#38bdf8', '#e0f2fe', 'glass'),
      this._makeBuildingFacadeTex('#131129', '#e879f9', '#22d3ee', 'neon'),
      this._makeBuildingFacadeTex('#3b2718', '#fbbf24', '#fef3c7', 'deco'),
      this._makeBuildingFacadeTex('#1f2c27', '#34d399', '#fde68a', 'nordic')
    ];
  },

  _makeBuildingFacadeTex(baseCol, accentA, accentB, style) {
    const { canvas, ctx } = createCanvas(256, 512);
    ctx.fillStyle = baseCol;
    ctx.fillRect(0, 0, 256, 512);

    // Vertical curtain mullions
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < 256; x += 32) {
      ctx.fillRect(x, 0, 2, 512);
    }

    // Lit window grid
    const cols = 8;
    const rows = 24;
    const cw = 256 / cols;
    const rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const rnd = hash01(r * 31.7 + c * 17.3 + style.length * 7.1);
        if (rnd < 0.28) continue;
        ctx.fillStyle = rnd > 0.72 ? accentA : rnd > 0.45 ? accentB : 'rgba(148,163,184,0.45)';
        ctx.fillRect(c * cw + 5, r * rh + 4, cw - 10, rh - 8);
      }
    }
    if (style === 'neon') {
      ctx.fillStyle = accentA;
      ctx.fillRect(0, 24, 256, 8);
      ctx.fillStyle = accentB;
      ctx.fillRect(0, 248, 256, 6);
    }
    return makeCanvasTexture(canvas, 2, false);
  }
};
