import { createLiveTexture } from '../../world/canvasTexture.js';
import { clamp } from '../../core/math.js';

const WIDTH = 640;
const HEIGHT = 280;
const GREEN = '#22c55e';
const AMBER = '#fbbf24';
const BLUE = '#38bdf8';
const DIM = 'rgba(148, 163, 184, 0.44)';

const conditionColor = (percent) => (percent > 60 ? GREEN : percent > 30 ? '#f59e0b' : '#ef4444');

/** The instruments behind the steering wheel, drawn digital or analog to match the HUD. */
export class InstrumentCluster {
  constructor() {
    const { texture, ctx } = createLiveTexture(WIDTH, HEIGHT);
    this.texture = texture;
    this.ctx = ctx;
  }

  _text(text, x, y, size, color, align = 'center') {
    const { ctx } = this;
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  }

  _box(x, y, w, h, fill, stroke) {
    const { ctx } = this;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.strokeRect(x, y, w, h);
  }

  _arrow(x, y, dir, color) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x + dir * 13, y);
    ctx.lineTo(x + dir, y - 9);
    ctx.lineTo(x + dir, y - 4);
    ctx.lineTo(x - dir * 12, y - 4);
    ctx.lineTo(x - dir * 12, y + 4);
    ctx.lineTo(x + dir, y + 4);
    ctx.lineTo(x + dir, y + 9);
    ctx.closePath();
    ctx.fillStyle = color || DIM;
    ctx.fill();
  }

  _headlight(x, y, slant, color) {
    const { ctx } = this;
    ctx.fillStyle = color || DIM;
    ctx.strokeStyle = color || DIM;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x + 3, y, 7.5, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    for (let dy = -5; dy <= 5; dy += 5) {
      ctx.moveTo(x - 2, y + dy);
      ctx.lineTo(x - 14, y + dy + slant);
    }
    ctx.stroke();
  }

  _hazard(x, y, color) {
    const { ctx } = this;
    ctx.strokeStyle = color || DIM;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y - 9);
    ctx.lineTo(x + 10, y + 8);
    ctx.lineTo(x - 10, y + 8);
    ctx.closePath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + 5, y + 5);
    ctx.lineTo(x - 5, y + 5);
    ctx.closePath();
    ctx.stroke();
  }

  _speedLimit(x, y, dash) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = dash.radarSpeeding ? 5 : 3.4;
    ctx.strokeStyle = dash.radarSpeeding ? '#ff2424' : '#dc2626';
    ctx.stroke();
    this._text(String(dash.limit), x, y + 4, dash.limit > 99 ? 11 : 12, '#0f172a');
  }

  _indicators(y, dash) {
    const x = 190;
    const width = 260;
    const signal = dash.hazardLit ? AMBER : GREEN;
    this._arrow(x + width * 0.10, y, -1, dash.leftLit && signal);
    this._headlight(x + width * 0.27, y, 4.2, dash.beamMode === 'short' && GREEN);
    this._headlight(x + width * 0.43, y, 0, dash.beamMode === 'long' && BLUE);
    this._hazard(x + width * 0.58, y, dash.hazardLit && AMBER);
    this._speedLimit(x + width * 0.74, y, dash);
    this._arrow(x + width * 0.90, y, 1, dash.rightLit && signal);
  }

  _dial(cx, color, title, value, frac, redFrom) {
    const { ctx } = this;
    const cy = 174;
    const r = 86;
    const start = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0b101b';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.stroke();
    if (redFrom < 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 9, start + sweep * redFrom, start + sweep);
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }
    for (let i = 0; i <= 10; i++) {
      const angle = start + (i / 10) * sweep;
      const inner = r - (i % 2 === 0 ? 20 : 13);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * (r - 5), cy + Math.sin(angle) * (r - 5));
      ctx.lineWidth = i % 2 === 0 ? 3 : 1.5;
      ctx.strokeStyle = i / 10 >= redFrom ? '#f87171' : '#cbd5e1';
      ctx.stroke();
    }
    this._text(title, cx, cy - 26, 13, '#94a3b8');
    this._text(value, cx, cy + 48, 26, '#f8fafc');

    const needle = start + clamp(frac, 0, 1) * sweep;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(needle) * 12, cy - Math.sin(needle) * 12);
    ctx.lineTo(cx + Math.cos(needle) * (r - 14), cy + Math.sin(needle) * (r - 14));
    ctx.lineWidth = 4;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
  }

  /** What to say about the gearbox, if anything. */
  _gearNote(dash) {
    if (dash.clutchPressed) return 'CLUTCH';
    return dash.shiftPrompt === 1 ? 'SHIFT ▲' : dash.shiftPrompt === -1 ? 'DOWN ▼' : '';
  }

  _radarNote(dash) {
    if (dash.fineText) return `FINE ${dash.fineText}`;
    if (!dash.radarNearby) return '';
    return dash.radarSpeeding ? `⚠ SLOW ${dash.radarDistance}m` : `RADAR ${dash.radarDistance}m`;
  }

  draw(dash) {
    this.ctx.fillStyle = '#070b14';
    this.ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (dash.analog) this._drawAnalog(dash);
    else this._drawDigital(dash);
    this.texture.needsUpdate = true;
  }

  _drawAnalog(dash) {
    const alert = dash.clutchPressed ? AMBER : dash.redline ? '#ef4444' : BLUE;
    this._indicators(44, dash);
    this._dial(158, '#f43f5e', 'RPM', (dash.rpm / 1000).toFixed(1), dash.rpmNorm, 0.85);
    this._dial(482, BLUE, dash.unit, String(dash.speed), dash.speed / dash.dialMax, 1);

    this._box(292, 90, 56, 52, dash.clutchPressed ? '#78350f' : dash.redline ? '#991b1b' : '#0f172a', alert);
    this._text(dash.gear, 320, 126, 26, '#ffffff');
    const note = this._gearNote(dash);
    this._text(note || dash.distanceText, 320, 164, 13, note ? AMBER : '#94a3b8');
    this._text(dash.bankText, 320, 188, 15, '#4ade80');

    const radar = this._radarNote(dash);
    if (radar) this._text(radar, 320, 216, 13, dash.fineText || dash.radarSpeeding ? '#f87171' : AMBER);
    if (dash.hornOn) this._text('HORN', 320, 242, 12, '#fde68a');
    else if (dash.condition < 100) this._text(`COND ${dash.condition}%`, 320, 242, 12, conditionColor(dash.condition));
    if (dash.assistText) this._text(dash.assistText, 320, 264, 12, dash.assistMode === 'limit' ? AMBER : '#2dd4bf');
  }

  _drawDigital(dash) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 620, 260);

    for (let i = 0; i < 20; i++) {
      const lit = i / 20 < dash.rpmNorm;
      ctx.fillStyle = !lit ? 'rgba(255,255,255,0.10)' : i >= 17 ? '#ef4444' : i >= 13 ? '#f59e0b' : BLUE;
      ctx.fillRect(123 + i * 20, 16, 14, 12);
    }
    this._indicators(52, dash);

    const radar = this._radarNote(dash);
    if (radar) {
      const red = dash.fineText || dash.radarSpeeding;
      this._box(235, 76, 170, 24, red ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.18)', red ? '#ef4444' : '#f59e0b');
      this._text(radar, 320, 92, 13, red ? '#fecaca' : '#fde68a');
    }

    this._box(
      40, 100, 110, 96,
      dash.clutchPressed ? 'rgba(245,158,11,0.28)' : dash.redline ? 'rgba(239,68,68,0.28)' : 'rgba(56,189,248,0.16)',
      dash.clutchPressed ? AMBER : dash.redline ? '#ef4444' : BLUE
    );
    this._text(dash.gear, 95, 162, 46, '#e0f2fe');
    this._text(this._gearNote(dash), 95, 218, 14, AMBER);
    if (dash.hornOn) {
      this._box(42, 232, 106, 24, 'rgba(245, 158, 11, 0.24)', AMBER);
      this._text('HORN', 95, 249, 12, '#fde68a');
    }

    this._text(String(dash.speed), 336, 192, 90, dash.radarSpeeding ? '#fca5a5' : '#ffffff');
    this._text(dash.unit, 336, 220, 20, BLUE);
    if (dash.boost > 0.04) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(256, 236, 160, 7);
      ctx.fillStyle = dash.boost > 0.78 ? '#f59e0b' : BLUE;
      ctx.fillRect(256, 236, 160 * dash.boost, 7);
    }

    if (dash.assistText) {
      this._text(dash.assistText, 598, 94, 15, dash.assistMode === 'limit' ? AMBER : '#2dd4bf', 'right');
    }
    this._text(dash.transmission, 598, 122, 17, '#94a3b8', 'right');
    this._text(dash.distanceText, 598, 160, 28, '#f8fafc', 'right');
    this._text(dash.bankText, 598, 194, 20, '#4ade80', 'right');
    if (dash.streakText) this._text(`${dash.streakText} STREAK`, 598, 224, 16, '#fde047', 'right');
    if (dash.condition < 100) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(468, 240, 130, 8);
      ctx.fillStyle = conditionColor(dash.condition);
      ctx.fillRect(468, 240, 1.3 * dash.condition, 8);
    }
  }
}
