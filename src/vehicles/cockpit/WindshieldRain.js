import { createLiveTexture } from '../../world/canvasTexture.js';

const WIDTH = 384;
const HEIGHT = 192;
const MAX_DROPS = 44;
const TICK_SECONDS = 0.045;
const WIPER_X = [92, 238];
const WIPER_Y = 188;

const between = (low, high) => low + Math.random() * (high - low);

/** Raindrops and snow on the windscreen, cleared by the wipers. */
export class WindshieldRain {
  constructor() {
    const { texture, ctx } = createLiveTexture(WIDTH, HEIGHT);
    this.texture = texture;
    this.ctx = ctx;
    this.visible = false;
    this._drops = Array.from({ length: MAX_DROPS }, () => ({ active: false }));
    this._active = 0;
    this._sinceTick = 0;
    this._lastAngle = 0;
  }

  update(dt, precip, speedKmh, wiperAngle, sweeping) {
    this._sinceTick += dt;
    if (this._sinceTick < TICK_SECONDS) return;
    const elapsed = this._sinceTick;
    this._sinceTick = 0;
    const falling = precip === 'rain' || precip === 'snow';
    if (!falling && this._active === 0) {
      this.visible = false;
      this._lastAngle = wiperAngle;
      return;
    }
    this.visible = true;

    const wiping = sweeping && Math.abs(wiperAngle - this._lastAngle) > 0.008;
    const from = Math.min(this._lastAngle, wiperAngle) - 0.10;
    const to = Math.max(this._lastAngle, wiperAngle) + 0.10;
    this._lastAngle = wiperAngle;

    // Chances are per second, so the amount does not depend on the frame rate
    let toSpawn = falling ? (precip === 'rain' ? 28.9 : 10) * elapsed : 0;
    const { ctx } = this;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (wiping) this._drawWiperTrace(wiperAngle);

    for (const drop of this._drops) {
      if (!drop.active) {
        if (toSpawn > 0 && Math.random() < toSpawn) this._spawn(drop, precip, speedKmh);
        toSpawn--;
        continue;
      }
      drop.age += elapsed;
      drop.x += drop.vx * elapsed;
      drop.y += drop.vy * elapsed;
      const gone = drop.age >= drop.life || drop.y < 2 || drop.y > 190 || drop.x < 4 || drop.x > 380;
      if (gone || (wiping && this._isWiped(drop, from, to))) {
        drop.active = false;
        this._active--;
      } else {
        this._draw(drop);
      }
    }
    this.texture.needsUpdate = true;
  }

  _spawn(drop, precip, speedKmh) {
    const rain = precip === 'rain';
    drop.active = true;
    drop.rain = rain;
    drop.x = between(18, 366);
    drop.y = between(12, 168);
    drop.radius = rain ? between(1.5, 2.9) : between(1.7, 3.2);
    drop.length = rain ? between(2.5, 7) : 0;
    drop.alpha = (rain ? 0.18 : 0.22) + Math.random() * 0.14;
    drop.vx = between(-4, 4);
    drop.vy = rain ? -(3 + speedKmh * 0.16) : between(14, 26);
    drop.age = 0;
    drop.life = rain ? between(2.4, 4) : between(1.9, 3.2);
    this._active++;
  }

  _isWiped(drop, from, to) {
    return WIPER_X.some((x) => {
      const dx = drop.x - x;
      const dy = WIPER_Y - drop.y;
      const distance = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      return distance >= 16 && distance <= 158 && angle >= from && angle <= to;
    });
  }

  _drawWiperTrace(angle) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(220, 238, 255, 0.05)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const x of WIPER_X) {
      ctx.moveTo(x, WIPER_Y);
      ctx.lineTo(x + Math.cos(angle) * 150, WIPER_Y - Math.sin(angle) * 150);
    }
    ctx.stroke();
  }

  _draw(drop) {
    const { ctx } = this;
    ctx.globalAlpha = drop.alpha * (0.4 + 0.6 * (1 - drop.age / drop.life));
    if (drop.rain) {
      ctx.strokeStyle = 'rgb(210, 232, 255)';
      ctx.lineWidth = Math.max(1.1, drop.radius * 0.65);
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x + drop.vx * 0.03, drop.y + drop.length);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgb(232, 245, 255)';
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, drop.rain ? drop.radius * 0.72 : drop.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
