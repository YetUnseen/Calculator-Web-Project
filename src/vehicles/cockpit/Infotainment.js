import { createLiveTexture } from '../../world/canvasTexture.js';

const WIDTH = 384;
const HEIGHT = 192;

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The centre screen: map, next exit, city bonus and radio. Redrawn only when something on it changes. */
export class Infotainment {
  constructor(carName) {
    const { texture, ctx } = createLiveTexture(WIDTH, HEIGHT);
    this.texture = texture;
    this.ctx = ctx;
    this.carName = carName;
    this._shown = '';
  }

  _text(text, x, y, size, color, align = 'left') {
    this.ctx.font = `bold ${size}px sans-serif`;
    this.ctx.fillStyle = color;
    this.ctx.textAlign = align;
    this.ctx.fillText(text, x, y);
  }

  _shape(points, color) {
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }

  _chip(text, x, width, fill, stroke, color) {
    const { ctx } = this;
    ctx.fillStyle = fill;
    ctx.fillRect(x, 94, width, 22);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, 94, width, 22);
    this._text(text, x + 8, 109, 12, color);
  }

  draw(dash) {
    const { nav, weatherName, wiperMode, radioTitle, radioPlaying } = dash;
    const drafting = dash.slipstream > 0.22;
    const key = [weatherName, wiperMode, radioTitle, radioPlaying, nav.zoneName, nav.prompt, nav.inCity, drafting].join('|');
    if (key === this._shown) return;
    this._shown = key;

    const { ctx } = this;
    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = nav.inCity ? '#22d3ee' : '#1e293b';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, WIDTH - 4, HEIGHT - 4);
    this._drawMap(nav);

    this._text(`${this.carName} · ${weatherName}`, 132, 28, 12, '#94a3b8');
    this._text(clip(nav.zoneName, 22), 132, 56, 19, nav.inCity ? '#22d3ee' : '#f8fafc');
    this._text(clip(nav.prompt, 28), 132, 82, 14, nav.inCity ? '#67e8f9' : '#4ade80');
    if (nav.inCity) {
      this._chip(`${nav.cityMult.toFixed(2)}x CITY`, 132, 86, 'rgba(34, 211, 238, 0.22)', '#22d3ee', '#67e8f9');
    }
    if (drafting) {
      this._chip('SLIPSTREAM', nav.inCity ? 226 : 132, 96, 'rgba(250, 204, 21, 0.20)', '#facc15', '#fde047');
    }

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(12, 150, 360, 30);
    const showWipers = wiperMode !== 'AUTO';
    if (radioTitle) {
      const title = clip(radioTitle, showWipers ? 24 : 34);
      this._text(`${radioPlaying ? '♪' : '❚❚'} ${title}`, 20, 170, 13, radioPlaying ? '#5eead4' : '#94a3b8');
    } else {
      this._text('♪ RADIO STANDBY', 20, 170, 12, '#94a3b8');
    }
    if (showWipers) this._text(`WIPER: ${wiperMode}`, 364, 170, 12, '#94a3b8', 'right');
    this.texture.needsUpdate = true;
  }

  _drawMap({ inCity }) {
    const { ctx } = this;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(12, 14, 108, 128);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(12, 14, 108, 128);
    this._shape([[42, 140], [54, 24], [78, 24], [90, 140]], '#1e293b');

    ctx.strokeStyle = inCity ? '#22d3ee' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(66, 134);
    if (inCity) ctx.quadraticCurveTo(66, 84, 86, 36);
    else ctx.lineTo(66, 30);
    ctx.stroke();
    if (!inCity) {
      ctx.strokeStyle = '#4ade80';
      ctx.beginPath();
      ctx.moveTo(66, 92);
      ctx.quadraticCurveTo(80, 74, 104, 52);
      ctx.stroke();
      this._shape([[108, 48], [96, 50], [104, 58]], '#4ade80');
    }
    this._shape([[66, 106], [74, 122], [58, 122]], '#f8fafc');
  }
}
