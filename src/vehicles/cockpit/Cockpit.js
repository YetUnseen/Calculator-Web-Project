import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../../core/math.js';
import { createCanvas, makeCanvasTexture } from '../../world/canvasTexture.js';
import { InstrumentCluster } from './InstrumentCluster.js';
import { Infotainment } from './Infotainment.js';
import { WindshieldRain } from './WindshieldRain.js';

const CLUSTER_SECONDS = 0.04;
const INFOTAINMENT_SECONDS = 0.2;

/** Sweep speed and rest between sweeps, in seconds, for each wiper setting. */
const WIPER_SPEEDS = {
  slow: { rate: 2.7, pause: 1.35 },
  snow: { rate: 2.7, pause: 0.90 },
  rain: { rate: 4.3, pause: 0.32 },
  fast: { rate: 5.4, pause: 0.14 }
};
const WHEEL_TILT = -0.16;

const box = new THREE.BoxGeometry(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const PITCH_AXIS = new THREE.Vector3(1, 0, 0);

function wiperSpeed(mode, precip) {
  if (mode === 'LOW') return WIPER_SPEEDS.slow;
  if (mode === 'HIGH') return WIPER_SPEEDS.fast;
  if (mode === 'AUTO') return WIPER_SPEEDS[precip] || null;
  return null;
}

/** Collects parts that do not move against each other, and merges them into one mesh per material. */
class PartSet {
  constructor() {
    this._byMaterial = new Map();
    this._helper = new THREE.Object3D();
  }

  add(material, geometry, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
    const helper = this._helper;
    helper.position.set(x, y, z);
    helper.scale.set(sx, sy, sz);
    helper.rotation.set(rx, ry, rz);
    helper.updateMatrix();
    if (!this._byMaterial.has(material)) this._byMaterial.set(material, []);
    this._byMaterial.get(material).push(geometry.clone().applyMatrix4(helper.matrix));
    return this;
  }

  box(material, position, size, rotation) {
    return this.add(material, box, position, size, rotation);
  }

  addTo(parent) {
    for (const [material, parts] of this._byMaterial) {
      parent.add(new THREE.Mesh(BufferGeometryUtils.mergeBufferGeometries(parts), material));
    }
  }
}

function group(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/** A mirror shows its picture flipped left to right. */
function mirrorPlane(w, h) {
  const geometry = new THREE.PlaneGeometry(w, h);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  return geometry;
}

function makeWarningTexture() {
  const { canvas, ctx } = createCanvas(64, 64);
  const glow = ctx.createRadialGradient(32, 34, 2, 32, 34, 26);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  glow.addColorStop(0.55, 'rgba(255, 255, 255, 0.35)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(32, 12);
  ctx.lineTo(52, 48);
  ctx.lineTo(12, 48);
  ctx.closePath();
  ctx.fill();
  return makeCanvasTexture(canvas);
}

const standard = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** The view from the driver's seat: dashboard, live instruments, mirrors, wheel, hands and wipers. */
export class Cockpit {
  /**
   * @param {object} spec the car's archetype
   * @param {object} mirrors live mirror textures: rear, left and right
   */
  constructor({ spec, paint, carName, mirrors }) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this._cluster = new InstrumentCluster();
    this._infotainment = new Infotainment(carName);
    this._rain = new WindshieldRain();
    this._sinceCluster = CLUSTER_SECONDS;
    this._sinceInfotainment = INFOTAINMENT_SECONDS;
    this._wiperPhase = 0;
    this._wiperAngle = 0;
    this._wrist = new THREE.Vector3();
    this._arm = new THREE.Vector3();

    const { length: L, width: W, height: H, clearance } = spec;
    const isTruck = spec.id === 'big_rig';
    const sill = isTruck ? clearance + 1.68 : clearance + (H - clearance) * 0.48;
    const cowl = -L * 0.5 + (isTruck ? 1.95 : L * spec.hoodFrac);
    const driverX = -W * (isTruck ? 0.20 : 0.165);
    const eyeY = sill + 0.265;
    /** Where the driver's eyes are and the point they look at, inside the car. */
    this.eye = { x: driverX, y: eyeY, z: cowl + 0.98, lookY: eyeY - 2.35, lookZ: -38 };

    const leather = standard(0x101319, 0.65, 0.08);
    const trim = standard(0x64748b, 0.35, 0.68);
    const darkTrim = standard(0x1d2129, 0.68, 0.18);
    this._paint = standard(paint, 0.35, 0.35);
    this._ambient = standard(0x1e293b, 0.30, 0.45);
    this._ambient.emissive.setHex(0x38bdf8);
    this._ambient.emissiveIntensity = 0.08;

    this._buildCabin({ W, sill, cowl, eyeY, driverX, leather, trim, darkTrim, isTruck, mirrors });
    this._buildWheel({ driverX, sill, cowl, leather, trim });
    this._buildWipers(driverX, sill, cowl);
  }

  _buildCabin({ W, sill, cowl, eyeY, driverX, leather, trim, darkTrim, isTruck, mirrors }) {
    const ambient = this._ambient;
    const dash = standard(0x151820, 0.78, 0.12);
    const pillar = standard(0x1a1e26, 0.85, 0.05);
    const dashW = W * 0.86;
    const dashY = sill + 0.015;
    const dashZ = cowl + 0.14;
    const parts = new PartSet();

    parts.box(dash, [0, dashY - 0.06, dashZ], [dashW, 0.16, 0.36])
      .box(dash, [0, dashY - 0.20, dashZ + 0.14], [dashW, 0.24, 0.14])
      .box(trim, [0, dashY + 0.015, dashZ + 0.18], [dashW * 0.96, 0.020, 0.025])
      .box(ambient, [0, dashY + 0.002, dashZ + 0.185], [dashW * 0.94, 0.008, 0.014])
      .box(leather, [0, sill - 0.34, cowl + 0.56], [W * 0.90, 0.04, 1.05])
      // Console between the seats
      .box(dash, [0, sill - 0.18, cowl + 0.56], [0.26, 0.36, 0.86])
      .box(trim, [0, sill + 0.005, cowl + 0.58], [0.12, 0.015, 0.38]);
    for (const side of [-1, 1]) {
      parts.box(leather, [side * W * 0.44, sill - 0.14, cowl + 0.50], [0.06, 0.36, 1.02])
        .box(leather, [side * W * 0.43, sill + 0.02, cowl + 0.46], [0.09, 0.12, 0.92])
        .box(ambient, [side * 0.132, sill - 0.02, cowl + 0.56], [0.008, 0.008, 0.72])
        .box(ambient, [side * W * 0.388, sill + 0.055, cowl + 0.46], [0.008, 0.008, 0.82]);
    }

    // Windscreen pillars, roof edge and rear-view mirror
    const rise = eyeY + 0.25 - dashY;
    const pillarLength = Math.hypot(rise, 0.44);
    const pitch = Math.atan2(0.44, rise);
    const midY = (dashY + 0.03 + eyeY + 0.28) * 0.5;
    const midZ = cowl + 0.19;
    for (const side of [-1, 1]) {
      parts.box(pillar, [side * W * 0.39, midY, midZ], [0.044, pillarLength, 0.055], [pitch, 0, side * 0.14]);
    }
    parts.box(pillar, [0, eyeY + 0.29, cowl + 0.46], [W * 0.78, 0.06, 0.14])
      .box(leather, [0, eyeY + 0.19, cowl + 0.36], [0.26, 0.068, 0.032])
      .box(darkTrim, [0, eyeY + 0.24, cowl + 0.39], [0.02, 0.08, 0.025])
      .add(new THREE.MeshBasicMaterial({ map: mirrors.rear }), mirrorPlane(0.24, 0.054), [0, eyeY + 0.19, cowl + 0.378]);

    // Door mirrors, with a warning light for cars in the blind spot
    const warningTexture = makeWarningTexture();
    const warningPlane = new THREE.PlaneGeometry(0.026, 0.024);
    const doorMirror = (side, x, z, turn, stalkX, texture) => {
      const warning = new THREE.MeshBasicMaterial({
        map: warningTexture, color: 0xf59e0b, transparent: true, opacity: 0, depthWrite: false
      });
      const mirror = group(this.group, x, dashY + 0.085, z);
      mirror.rotation.y = turn;
      new PartSet()
        .box(this._paint, [0, 0, 0], [0.155, 0.090, 0.095])
        .add(new THREE.MeshBasicMaterial({ map: texture }), mirrorPlane(0.132, 0.070), [0, 0, 0.051])
        .add(warning, warningPlane, [side * 0.042, 0.019, 0.053])
        .addTo(mirror);
      parts.box(darkTrim, [stalkX, dashY + 0.078, z], [side < 0 ? 0.11 : 0.10, 0.030, 0.045])
        .add(warning, warningPlane, [side * W * 0.355, dashY + 0.135, cowl + 0.16], undefined, [0, side < 0 ? 0.18 : -0.35, 0]);
      return warning;
    };
    this._leftWarning = doorMirror(-1, -W * 0.468, cowl + 0.10, 0.16, -W * 0.415, mirrors.left);
    this._rightWarning = doorMirror(1, W * 0.432, cowl - 0.05, -0.30, W * 0.390, mirrors.right);

    // Screens
    parts.box(leather, [driverX, sill + 0.125, cowl + 0.251], [0.388, 0.162, 0.014], [-0.08, 0, 0])
      .add(
        new THREE.MeshBasicMaterial({ map: this._cluster.texture }), new THREE.PlaneGeometry(0.38, 0.155),
        [driverX, sill + 0.125, cowl + 0.26], undefined, [-0.08, 0, 0]
      )
      .addTo(this.group);
    const screen = group(this.group, isTruck ? 0.10 : 0.08, dashY + 0.105, dashZ + 0.205);
    screen.rotation.y = -0.18;
    new PartSet()
      .box(leather, [0, 0, 0], [0.23, 0.12, 0.024])
      .add(new THREE.MeshBasicMaterial({ map: this._infotainment.texture }), new THREE.PlaneGeometry(0.21, 0.10), [0, 0, 0.014])
      .addTo(screen);

    this._glass = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 0.78, pillarLength * 0.92),
      new THREE.MeshBasicMaterial({ map: this._rain.texture, transparent: true, depthWrite: false })
    );
    this._glass.position.set(0, midY, midZ - 0.015);
    this._glass.rotation.x = pitch;
    this.group.add(this._glass);
  }

  _buildWheel({ driverX, sill, cowl, leather, trim }) {
    const glove = standard(0x181c24, 0.62, 0.10);
    const cuff = standard(0x94a3b8, 0.45, 0.35);
    const sleeve = standard(0x1e293b, 0.80, 0.06);
    const cylinder = (top, bottom, height, sides) => new THREE.CylinderGeometry(top, bottom, height, sides);

    const mount = group(this.group, driverX, sill + 0.062, cowl + 0.64);
    mount.rotation.x = WHEEL_TILT;
    this._wheelMount = mount.position;
    new PartSet().add(leather, cylinder(0.024, 0.028, 0.30, 10), [0, -0.022, -0.15], undefined, [Math.PI / 2, 0, 0]).addTo(mount);

    this._wheel = group(mount, 0, 0, 0);
    const parts = new PartSet()
      .add(leather, new THREE.TorusGeometry(0.198, 0.013, 10, 32), [0, 0, 0])
      .add(leather, cylinder(0.040, 0.040, 0.026, 16), [0, 0, 0.005], undefined, [Math.PI / 2, 0, 0])
      .add(trim, cylinder(0.013, 0.013, 0.030, 12), [0, 0, 0.007], undefined, [Math.PI / 2, 0, 0])
      .box(trim, [-0.112, -0.024, 0], [0.135, 0.022, 0.014], [0, 0, 0.22])
      .box(trim, [0.112, -0.024, 0], [0.135, 0.022, 0.014], [0, 0, -0.22])
      .box(trim, [0, -0.112, 0], [0.024, 0.135, 0.014]);
    for (const side of [-1, 1]) {
      const x = side * 0.198;
      parts.box(glove, [x + side * 0.004, -0.004, 0.006], [0.036, 0.062, 0.044])
        .box(glove, [x - side * 0.014, -0.006, -0.011], [0.020, 0.052, 0.020])
        .box(glove, [x - side * 0.022, 0.014, 0.018], [0.032, 0.016, 0.018], [0, 0, -side * 0.44])
        .add(cuff, cylinder(0.022, 0.024, 0.024, 10), [x + side * 0.004, -0.020, 0.028], undefined, [Math.PI * 0.42, 0, 0]);
    }
    parts.addTo(this._wheel);

    const paddle = (side) => {
      const pivot = group(this._wheel, side * 0.105, -0.01, -0.025);
      new PartSet().box(trim, [side * 0.020, 0.014, 0], [0.026, 0.075, 0.008]).addTo(pivot);
      return pivot;
    };
    this._leftPaddle = paddle(-1);
    this._rightPaddle = paddle(1);

    const armGeometry = cylinder(0.025, 0.033, 1, 10);
    this._arms = [-1, 1].map((side) => {
      const mesh = new THREE.Mesh(armGeometry, sleeve);
      this.group.add(mesh);
      return { side, mesh, elbow: new THREE.Vector3(driverX + side * 0.18, sill - 0.145, cowl + 0.92) };
    });
    this._turnWheel(0);
  }

  _buildWipers(driverX, sill, cowl) {
    const base = group(this.group, 0, sill + 0.055, cowl + 0.03);
    base.rotation.x = 0.54;
    const blade = new THREE.BoxGeometry(0.56, 0.018, 0.014).translate(0.27, 0, 0);
    const material = standard(0x0f1218, 0.7, 0);
    this._wipers = [driverX - 0.16, 0.08].map((x) => {
      const pivot = group(base, x, 0, 0);
      pivot.add(new THREE.Mesh(blade, material));
      return pivot;
    });
  }

  setPaint(hex) {
    this._paint.color.setHex(hex);
  }

  /** Turns the wheel and keeps the driver's forearms attached to it. */
  _turnWheel(angle) {
    this._wheel.rotation.z = angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const { side, mesh, elbow } of this._arms) {
      const x = side * 0.202;
      const y = -0.020;
      this._wrist.set(x * cos - y * sin, x * sin + y * cos, 0.032).applyAxisAngle(PITCH_AXIS, WHEEL_TILT).add(this._wheelMount);
      this._arm.subVectors(this._wrist, elbow);
      const length = this._arm.length();
      mesh.position.addVectors(elbow, this._wrist).multiplyScalar(0.5);
      mesh.scale.y = length;
      mesh.quaternion.setFromUnitVectors(UP, this._arm.divideScalar(length));
    }
  }

  _warn(material, occupied, signalling, time, dt) {
    if (!occupied) {
      material.opacity = Math.max(0, material.opacity - 7 * dt);
      return;
    }
    material.color.setHex(signalling ? 0xef4444 : 0xf59e0b);
    const target = signalling ? 0.725 + 0.275 * Math.sin(time * 28) : 0.82;
    material.opacity += (target - material.opacity) * damp(21, dt);
  }

  _sweepWipers(dt, speed) {
    let sweeping = false;
    if (speed) {
      this._wiperPhase = (this._wiperPhase + dt * speed.rate) % (Math.PI * 2 + speed.pause * speed.rate);
      sweeping = this._wiperPhase < Math.PI * 2;
      this._wiperAngle = 0.08 + (sweeping ? 0.59 * (1 - Math.cos(this._wiperPhase)) : 0);
    } else {
      this._wiperAngle += (0.06 - this._wiperAngle) * damp(8.6, dt);
    }
    for (const wiper of this._wipers) wiper.rotation.z = this._wiperAngle;
    return sweeping;
  }

  /**
   * @param {Drive} drive
   * @param {Dashboard} dash
   */
  update(dt, drive, dash) {
    const { player, weather, zone } = drive;
    const time = player.elapsedSeconds;
    const { speedKmh } = player;

    const shake = speedKmh > 40 ? Math.sin(time * 38) * 0.004 : 0;
    const follow = clamp(drive.route.getCurvature(player.view.s) * Math.min(speedKmh, 180) * 2.2, -0.14, 0.14);
    this._turnWheel(clamp(shake - player.view.steer * 1.45 - follow, -1.05, 1.05));
    const pulling = player.paddleAnimTimer > 0 ? player.paddleAnimDir : 0;
    this._leftPaddle.rotation.y = pulling < 0 ? 0.28 : 0;
    this._rightPaddle.rotation.y = pulling > 0 ? -0.28 : 0;

    const inCity = zone.zone === 'city';
    const dark = weather.isNight || weather.headlightStrength > 0.72;
    const glow = zone.inTunnel ? 0.85 : dark ? 0.68 : inCity ? 0.28 : 0.08;
    this._ambient.emissive.setHex(zone.inTunnel ? 0xfb923c : inCity ? 0x22d3ee : 0x38bdf8);
    this._ambient.emissiveIntensity += (glow - this._ambient.emissiveIntensity) * damp(6.3, dt);

    this._warn(this._leftWarning, drive.blindSpot.left, drive.signal === -1, time, dt);
    this._warn(this._rightWarning, drive.blindSpot.right, drive.signal === 1, time, dt);

    const sweeping = this._sweepWipers(dt, wiperSpeed(drive.wiperMode, weather.precip));
    this._rain.update(dt, weather.precip, speedKmh, this._wiperAngle, sweeping);
    this._glass.visible = this._rain.visible;

    this._sinceCluster += dt;
    if (this._sinceCluster >= CLUSTER_SECONDS) {
      this._sinceCluster = 0;
      this._cluster.draw(dash);
    }
    this._sinceInfotainment += dt;
    if (this._sinceInfotainment >= INFOTAINMENT_SECONDS) {
      this._sinceInfotainment = 0;
      this._infotainment.draw(dash);
    }
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.traverse((child) => {
      if (!child.isMesh) return;
      child.geometry.dispose();
      child.material.dispose();
    });
    this._cluster.texture.dispose();
    this._infotainment.texture.dispose();
    this._rain.texture.dispose();
    this._leftWarning.map.dispose();
  }
}
