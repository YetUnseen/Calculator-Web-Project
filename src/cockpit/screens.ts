import { CanvasTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, type Texture } from 'three';
import { clamp } from '../core/math';
import type { Dashboard } from '../ui/Dashboard';
import type { ClusterStyle } from './cabins';

const FACE = '"Barlow Condensed", "Arial Narrow", sans-serif';
const WHITE = '#f2f5f7';
const GREY = '#8d979f';
const FAINT = 'rgba(200,214,224,.16)';
const RED = '#ff4a3d';
const AMBER = '#ffb02e';
const GREEN = '#3ddc84';
const SIGNAL = '#2dff7e';
const BLUE = '#4aa8ff';

type G = CanvasRenderingContext2D;

/** Live brightness of all screens in the car, so that they read equally well by day and by night. */
export const screenBrightness = { value: 1 };

/** A picture that shines, behind a sheet of dark glass. */
export function screenMesh(map: Texture, w: number, h: number, mirrored = false) {
  const mesh = new Mesh(new PlaneGeometry(w, h), new ShaderMaterial({
    uniforms: { tMap: { value: map }, uBright: mirrored ? { value: 1 } : screenBrightness, uFlip: { value: mirrored ? 1 : 0 }, uWarn: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv; uniform sampler2D tMap; uniform float uBright, uFlip, uWarn;
      void main(){ vec2 uv=vUv; if(uFlip>.5) uv.x=1.-uv.x; vec3 c=texture2D(tMap,uv).rgb*uBright;
        if(uFlip>.5){ vec2 e=abs(vUv-.5)*2.; c*=.86*smoothstep(1.,.93,max(e.x,e.y)); float w=length((vUv-vec2(uWarn<0.?.12:.88,.82))*vec2(1.7,1.)); c=mix(c,vec3(3.,1.1,.05),smoothstep(.075,.06,w)*min(abs(uWarn),1.)); }
        gl_FragColor=vec4(c,1.); }`,
    side: DoubleSide
  }));
  return mesh;
}

class Screen {
  readonly texture: CanvasTexture;
  protected readonly g: G;

  constructor(protected readonly w: number, protected readonly h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    this.g = canvas.getContext('2d') as G;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 4;
  }

  protected text(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 600) {
    const { g } = this;
    g.font = `${weight} ${size}px ${FACE}`;
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  protected clear(color: string) {
    this.g.fillStyle = color;
    this.g.fillRect(0, 0, this.w, this.h);
  }
}

/** Where the lamps are between the instruments. */
interface Places {
  left: [x: number, y: number];
  right: [x: number, y: number];
  beam: [x: number, y: number];
  parked: [x: number, y: number];
  limit: [x: number, y: number, r: number];
}
const DIGITAL: Places = { left: [340, 240], right: [684, 240], beam: [430, 336], parked: [594, 336], limit: [812, 292, 37] };
const DIALS: Places = { left: [404, 170], right: [620, 170], beam: [428, 304], parked: [596, 304], limit: [512, 304, 34] };
const RACING: Places = { left: [322, 372], right: [702, 372], beam: [480, 288], parked: [544, 288], limit: [190, 314, 27] };

const START = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;

/** The instruments behind the steering wheel. */
export class Cluster extends Screen {
  /** @param bare only the dials, on nothing: for the display outside the car */
  constructor(private readonly bare = false, private readonly style: ClusterStyle = { face: '#0b0e12', ink: WHITE, needle: '#ff5a3c', accent: BLUE }) {
    super(1024, 416);
    // Something to see before the first drawing
    this.clear('#050709');
  }

  get canvas() {
    return this.texture.image as HTMLCanvasElement;
  }

  draw(dash: Dashboard) {
    if (this.bare) {
      this.g.clearRect(0, 0, this.w, this.h);
      this.analog(dash);
      return;
    }
    this.clear('#050709');
    const { style } = this;
    if (dash.analog || style.analog) {
      if (style.centre) this.racing(dash);
      else this.analog(dash);
    } else this.digital(dash);
    this.texture.needsUpdate = true;
  }

  /** One of the turn signals. They are large, as they have to be seen without looking for them. */
  private arrow(x: number, y: number, way: number, on: boolean) {
    const { g } = this;
    g.beginPath();
    for (const [i, [px, py]] of [[36, 0], [3, -32], [3, -14], [-34, -14], [-34, 14], [3, 14], [3, 32]].entries()) {
      if (i) g.lineTo(x + px * way, y + py);
      else g.moveTo(x + px * way, y + py);
    }
    g.closePath();
    g.save();
    g.fillStyle = on ? SIGNAL : FAINT;
    if (on) {
      g.shadowColor = SIGNAL;
      g.shadowBlur = 22;
    }
    g.fill();
    g.restore();
  }

  private beam(x: number, y: number, slant: number, color: string) {
    const { g } = this;
    g.fillStyle = g.strokeStyle = color;
    g.lineWidth = 3.4;
    g.beginPath();
    g.arc(x + 4, y, 11, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
    g.beginPath();
    for (const dy of [-8, 0, 8]) {
      g.moveTo(x - 3, y + dy);
      g.lineTo(x - 21, y + dy + slant);
    }
    g.stroke();
  }

  private parked(x: number, y: number) {
    const { g } = this;
    g.strokeStyle = RED;
    g.lineWidth = 3.2;
    g.beginPath();
    g.arc(x, y, 12.5, 0, 7);
    g.stroke();
    for (const way of [0, Math.PI]) {
      g.beginPath();
      g.arc(x, y, 18.5, way - 0.8, way + 0.8);
      g.stroke();
    }
    this.text('P', x, y + 6.5, 18, RED);
  }

  /** Battery, oil and engine, as they light up with the key: below the dials, where the rim of the wheel does not hide them. */
  private checks() {
    const { g } = this;
    const shape = (x: number, color: string, points: number[][]) => {
      g.strokeStyle = g.fillStyle = color;
      g.beginPath();
      for (const [i, [px, py]] of points.entries()) {
        if (i) g.lineTo(x + px, 388 + py);
        else g.moveTo(x + px, 388 + py);
      }
      g.closePath();
      g.stroke();
    };
    g.lineWidth = 4;
    g.lineJoin = 'round';
    shape(430, RED, [[-22, -11], [22, -11], [22, 15], [-22, 15]]);
    for (const x of [-16, 7]) g.fillRect(430 + x, 388 - 19, 9, 8);
    this.text('−  +', 430, 397, 21, RED);
    shape(512, RED, [[-26, -6], [-6, -6], [6, 1], [24, -10], [4, 15], [-26, 15]]);
    g.fillRect(512 - 18, 388 - 15, 4, 8);
    shape(594, AMBER, [[-22, -6], [-13, -6], [-7, -14], [11, -14], [16, -6], [22, -6], [22, 12], [14, 17], [-13, 17], [-22, 8]]);
  }

  /**
   * Turn signals, lights, handbrake and the speed limit. Each kind of instruments has its own places for them, all low
   * enough: in most cars the rim of the wheel hides the upper quarter.
   */
  private lamps(dash: Dashboard, at: Places) {
    this.arrow(...at.left, -1, dash.leftLit);
    this.arrow(...at.right, 1, dash.rightLit);
    if (dash.beamMode !== 'off') this.beam(...at.beam, dash.beamMode === 'long' ? 0 : 7, dash.beamMode === 'long' ? BLUE : GREEN);
    if (dash.handbrakeOn) this.parked(...at.parked);
    if (dash.checkLit) this.checks();
    this.limit(dash, ...at.limit);
  }

  /** The speed limit, as on the signs. Whoever is too fast sees another ring round it, and a new one is larger for a moment. */
  private limit({ limit, speeding, limitNew }: Dashboard, x: number, y: number, size: number) {
    const { g } = this, r = size * (1 + 0.3 * limitNew);
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = '#f4f4f2';
    g.fill();
    g.lineWidth = r * 0.24;
    g.strokeStyle = '#c62a22';
    g.stroke();
    if (speeding) {
      g.beginPath();
      g.arc(x, y, r * 1.27, 0, 7);
      g.lineWidth = r * 0.12;
      g.strokeStyle = RED;
      g.stroke();
    }
    this.text(String(limit), x, y + r * 0.4, r * (limit > 99 ? 1.02 : 1.2), '#111', 'center', 700);
  }

  /** The line at the foot of the instruments: a fine, or the speed that is kept. */
  private foot(dash: Dashboard, otherwise = '') {
    if (dash.checkLit) return;
    if (dash.fineText) this.text(`Fine ${dash.fineText}`, 512, 400, 30, RED);
    else if (dash.assistText) this.text(dash.assistText, 512, 400, 30, dash.assistMode === 'limit' ? AMBER : GREEN);
    else if (otherwise) this.text(otherwise, 512, 400, 26, GREY);
  }

  private dial(cx: number, share: number, value: string, label: string, labels: string[], redFrom: number, cy = 222, r = 176) {
    const { g, style } = this;
    const { ink } = style, k = r / 176;
    const face = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    face.addColorStop(0, style.face);
    face.addColorStop(0.86, style.face);
    face.addColorStop(0.97, '#262d34');
    face.addColorStop(1, '#07090b');
    g.beginPath();
    g.arc(cx, cy, r, 0, 7);
    g.fillStyle = face;
    g.fill();
    if (redFrom < 1) {
      g.beginPath();
      g.arc(cx, cy, r - 14, START + SWEEP * redFrom, START + SWEEP);
      g.lineWidth = 9;
      g.strokeStyle = '#c9281f';
      g.stroke();
    }
    const steps = (labels.length - 1) * 5;
    for (let i = 0; i <= steps; i++) {
      const a = START + (SWEEP * i) / steps, main = i % 5 === 0;
      const r0 = r - (main ? 34 : 25);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * (r - 13), cy + Math.sin(a) * (r - 13));
      g.lineWidth = main ? 5 : 2;
      g.strokeStyle = i / steps >= redFrom ? RED : ink;
      g.stroke();
      if (main) this.text(labels[i / 5], cx + Math.cos(a) * (r - 58 * k), cy + Math.sin(a) * (r - 58 * k) + 10 * k, 30 * k, ink);
    }
    this.text(value, cx, cy + 112 * k, 50 * k, ink, 'center', 700);
    this.text(label, cx, cy + 142 * k, 22 * k, ink);
    const a = START + SWEEP * clamp(share, 0, 1.02);
    g.save();
    g.translate(cx, cy);
    g.rotate(a);
    g.shadowColor = style.needle;
    g.shadowBlur = 14;
    g.beginPath();
    g.moveTo(-26, -5);
    g.lineTo(r - 22, -1.6);
    g.lineTo(r - 22, 1.6);
    g.lineTo(-26, 5);
    g.closePath();
    g.fillStyle = style.needle;
    g.fill();
    g.restore();
    g.beginPath();
    g.arc(cx, cy, 21, 0, 7);
    g.fillStyle = '#1b2026';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#3a434c';
    g.stroke();
  }

  private analog(dash: Dashboard) {
    this.dial(190, dash.rpm / 8000, (dash.rpm / 1000).toFixed(1), 'x1000 rpm', ['0', '1', '2', '3', '4', '5', '6', '7', '8'], 0.82);
    const step = dash.dialMax / 8;
    this.dial(834, dash.speed / dash.dialMax, String(dash.speed), dash.unit.toLowerCase(), Array.from({ length: 9 }, (_, i) => String(Math.round(i * step))), 1);
    if (this.bare) {
      this.limit(dash, 512, 94, 70);
      this.text(dash.gear, 512, 272, 100, dash.redline ? RED : WHITE, 'center', 700);
      this.note(dash, 308);
      this.text(dash.distanceText, 512, 350, 28, GREY);
      this.text(dash.bankText, 512, 384, 30, WHITE);
      return;
    }
    this.text(dash.gear, 512, 214, 118, dash.redline ? RED : WHITE, 'center', 700);
    this.note(dash, 252);
    if (!dash.checkLit) this.text(dash.distanceText, 512, 366, 28, GREY);
    this.lamps(dash, DIALS);
    this.foot(dash);
  }

  /** One big rev counter in the middle with the speed in it, and small dials beside it. */
  private racing(dash: Dashboard) {
    const { style } = this;
    this.dial(512, dash.rpm / 8000, '', '', ['0', '1', '2', '3', '4', '5', '6', '7', '8'], 0.82, 236, 176);
    const step = dash.dialMax / 6;
    this.dial(190, dash.speed / dash.dialMax, '', dash.unit.toLowerCase(), Array.from({ length: 7 }, (_, i) => String(Math.round(i * step))), 1, 246, 136);
    this.dial(834, clamp(dash.boost, 0, 1), dash.boost.toFixed(1), 'boost', ['0', '', '1', '', '2'], 1, 246, 136);
    this.text(String(dash.speed), 512, 366, 66, style.ink, 'center', 700);
    this.text(dash.gear, 512, 190, 72, dash.redline ? RED : style.accent, 'center', 700);
    this.lamps(dash, RACING);
    this.foot(dash, dash.driveMode !== 'NORMAL' ? dash.driveModeName : '');
  }

  private note(dash: Dashboard, y: number) {
    const text = dash.engine !== 'ON' ? (dash.engine === 'OFF' ? 'Engine off' : 'Starting') : dash.clutchPressed ? 'Clutch' : dash.shiftPrompt > 0 ? 'Shift up' : dash.shiftPrompt < 0 ? 'Shift down' : dash.driveMode !== 'NORMAL' ? dash.driveModeName : dash.transmission === 'AUTO' ? 'Automatic' : dash.transmission === 'SEMI' ? 'Paddles' : 'Manual';
    this.text(text, 512, y, 28, dash.clutchPressed || dash.shiftPrompt ? AMBER : GREY);
  }

  private digital(dash: Dashboard) {
    const { g } = this;
    // The engine's revs as a band that sweeps over the whole width
    const arc = (from: number, to: number, color: string | CanvasGradient, width: number) => {
      g.beginPath();
      g.ellipse(512, 560, 520, 452, 0, Math.PI * (1.09 + 0.82 * from), Math.PI * (1.09 + 0.82 * to));
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke();
    };
    arc(0, 1, '#171c21', 42);
    arc(0.86, 1, '#4a1512', 42);
    const sweep = g.createLinearGradient(0, 0, 1024, 0);
    sweep.addColorStop(0.1, '#28323c');
    sweep.addColorStop(0.62, this.style.accent);
    sweep.addColorStop(0.78, dash.redline ? RED : AMBER);
    sweep.addColorStop(0.9, RED);
    arc(0, clamp(dash.rpmNorm, 0.01, 1), sweep, 42);
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (1.09 + (0.82 * i) / 8);
      this.text(String(i), 512 + Math.cos(a) * 462, 566 + Math.sin(a) * 398, 26, i > 6 ? RED : GREY);
    }
    this.text(String(dash.speed), 512, 306, 176, WHITE, 'center', 700);
    this.text(dash.unit.toLowerCase(), 512, 346, 32, GREY);
    this.text(dash.gear, 236, 332, 108, dash.redline ? RED : WHITE, 'center', 700);
    const note = dash.engine !== 'ON' ? (dash.engine === 'OFF' ? 'Engine off' : 'Starting') : dash.clutchPressed ? 'Clutch' : dash.shiftPrompt > 0 ? 'Shift up' : dash.shiftPrompt < 0 ? 'Shift down' : dash.driveModeName;
    this.text(note, 236, 366, 28, dash.clutchPressed || dash.shiftPrompt ? AMBER : GREY);
    if (dash.condition < 100) this.text(`Condition ${dash.condition}%`, 812, 376, 30, dash.condition < 35 ? RED : AMBER);
    else this.text(dash.distanceText, 812, 376, 32, GREY);
    this.lamps(dash, DIGITAL);
    this.foot(dash);
    if (dash.boost > 0.04) {
      g.fillStyle = '#171c21';
      g.fillRect(412, 362, 200, 7);
      g.fillStyle = BLUE;
      g.fillRect(412, 362, 200 * dash.boost, 7);
    }
  }
}

/** Where the road goes, seen from above, with the car in the middle and its way pointing up. */
export interface MapView {
  /** The road being driven, and those that turn off it: x and y in metres, y ahead. */
  roads: { points: number[]; main: boolean }[];
}

/** The screen in the middle of the dashboard: a map with what comes next, and how the drive is going. */
export class MapScreen extends Screen {
  constructor() {
    super(768, 480);
  }

  /** Text that gets smaller until it fits in so many pixels. */
  private fit(text: string, x: number, y: number, size: number, width: number, color: string, weight = 600) {
    const { g } = this;
    let s = size;
    do g.font = `${weight} ${s}px ${FACE}`; while (g.measureText(text).width > width && --s > 16);
    this.text(text, x, y, s, color, 'left', weight);
  }

  /** A figure of this drive under its name, in a box of its own. */
  private figure(name: string, value: string, y: number, height: number, size: number, color: string) {
    const { g } = this;
    g.fillStyle = '#242c33';
    g.beginPath();
    g.roundRect(482, y, 274, height, 16);
    g.fill();
    this.text(name, 500, y + 38, 32, '#a9b4bc', 'left');
    this.fit(value, 500, y + height - 18, size, 238, color, 700);
  }

  draw(dash: Dashboard, map: MapView, night: boolean) {
    const { g } = this;
    const { nav } = dash;
    this.clear(night ? '#0b1014' : '#aab3b2');
    g.save();
    g.beginPath();
    g.rect(0, 0, 470, 480);
    g.clip();
    g.translate(235, 392);
    const scale = 0.62;
    // Fields
    g.fillStyle = night ? '#101a17' : '#9cac9b';
    for (let i = 0; i < 9; i++) g.fillRect(-300 + ((i * 157) % 520), -410 + ((i * 97) % 480), 120, 80);
    const trace = (points: number[]) => {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) {
        if (i) g.lineTo(points[i] * scale, -points[i + 1] * scale);
        else g.moveTo(points[i] * scale, -points[i + 1] * scale);
      }
    };
    g.lineCap = g.lineJoin = 'round';
    for (const { points, main } of [...map.roads].sort((a, b) => Number(a.main) - Number(b.main))) {
      trace(points);
      g.lineWidth = main ? 24 : 15;
      g.strokeStyle = night ? '#2b3740' : '#ffffff';
      g.stroke();
      trace(points);
      g.lineWidth = main ? 12 : 7;
      g.strokeStyle = main ? (night ? '#2f86d8' : '#2478cf') : night ? '#46545e' : '#f0c35a';
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, -25);
    g.lineTo(17, 19);
    g.lineTo(0, 9);
    g.lineTo(-17, 19);
    g.closePath();
    g.fillStyle = '#ff5a2a';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.restore();

    // What comes next
    g.fillStyle = nav.exit ? '#157a4a' : '#161c21';
    g.fillRect(0, 0, 470, 108);
    this.fit(nav.exit ? `Exit ${nav.exit} ${nav.next}` : nav.inCity ? nav.road : nav.next, 18, 50, 46, 434, WHITE, 700);
    const soft = nav.exit ? '#cfe9dc' : '#a9b4bc';
    if (nav.distance) this.text(nav.distance, 452, 92, 36, WHITE, 'right');
    g.font = `600 36px ${FACE}`;
    this.fit(nav.inCity ? `City pay ${nav.cityMult.toFixed(2)}x` : nav.road, 18, 92, 34, nav.distance ? 412 - g.measureText(nav.distance).width : 434, soft);
    if (nav.caution) {
      g.fillStyle = '#d9780f';
      g.fillRect(0, 428, 470, 52);
      this.fit(nav.caution, 18, 466, 38, 434, '#fff');
    }

    g.fillStyle = '#161c21';
    g.fillRect(470, 0, 298, 480);
    this.figure('Streak', dash.streakText || '1.0x', 12, 146, 92, dash.streakText ? AMBER : WHITE);
    this.figure('Money', dash.bankText, 168, 118, 62, WHITE);
    this.figure('Distance', dash.distanceText, 296, 118, 62, WHITE);
    const wipers = dash.wiperMode === 'AUTO' ? 'automatic' : dash.wiperMode.toLowerCase();
    if (dash.condition < 100) this.fit(`Condition ${dash.condition}%`, 500, 458, 36, 238, dash.condition < 35 ? RED : AMBER);
    else this.fit(`Wipers ${wipers}`, 500, 458, 32, 238, '#a9b4bc');
    this.texture.needsUpdate = true;
  }
}
