import * as THREE from 'three';

const MAX_SEGMENTS = 480;
const SEGMENT_METERS = 0.7;
const HEIGHT = 0.012;
const WHEELS = [
  { ahead: 1, side: -1 },
  { ahead: 1, side: 1 },
  { ahead: -1, side: -1 },
  { ahead: -1, side: 1 }
];

/** Rubber left on dry road by wheels that spin, lock or slide. The oldest marks are used again. */
export class SkidMarks {
  constructor(env) {
    this.env = env;
    // Per segment: s and d of both ends, half width, darkness at both ends
    this._segments = new Float32Array(MAX_SEGMENTS * 7);
    this._next = 0;
    this._used = 0;
    this._trails = WHEELS.map(() => ({ drawing: false, s: 0, d: 0, dark: 0 }));
    this._point = {};
    this._anchor = null;
    this._version = -1;

    this._positions = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 12), 3);
    this._colors = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 16), 4);
    const index = new Uint16Array(MAX_SEGMENTS * 6);
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const v = i * 4;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this._positions);
    geometry.setAttribute('color', this._colors);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    this.mesh.frustumCulled = false;
    env.staticGroup.add(this.mesh);
  }

  reset() {
    this._next = 0;
    this._used = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    this._lift();
  }

  _lift() {
    for (const trail of this._trails) trail.drawing = false;
  }

  update(player, isDry) {
    const { env } = this;
    if (env.anchorIdx !== this._anchor || env.layoutVersion !== this._version) {
      this._anchor = env.anchorIdx;
      this._version = env.layoutVersion;
      for (let i = 0; i < this._used; i++) this._place(i);
    }
    const { chassis, view } = player;
    if (!isDry || Math.abs(player.speed) + Math.abs(chassis.slideSpeed) < 2) {
      this._lift();
      return;
    }
    const sliding = player.crashed ? 1 : Math.max(0, chassis.saturation - 0.95) * 1.6;
    const locked = Math.max(0, chassis.lockup - 0.12);
    const cos = Math.cos(view.yawRel);
    const sin = Math.sin(view.yawRel);
    for (let i = 0; i < WHEELS.length; i++) {
      const { ahead, side } = WHEELS[i];
      const isDriven = ahead > 0 ? chassis.rearDrive < 1 : chassis.rearDrive > 0;
      const dark = Math.min(0.6, Math.max(sliding, locked, isDriven ? chassis.wheelspin : 0) * 0.7);
      const along = ahead > 0 ? chassis.toFront : -chassis.toRear;
      const across = side * chassis.track * 0.5;
      this._draw(this._trails[i], view.s + along * cos - across * sin, view.d + along * sin + across * cos, dark);
    }
  }

  _draw(trail, s, d, dark) {
    if (dark < 0.04) {
      trail.drawing = false;
      return;
    }
    if (!trail.drawing) {
      trail.drawing = true;
      trail.s = s;
      trail.d = d;
      trail.dark = 0;
      return;
    }
    const length = Math.hypot(s - trail.s, d - trail.d);
    if (length < SEGMENT_METERS) return;
    if (length < 8) {
      this._segments.set([trail.s, trail.d, s, d, 0.1, trail.dark, dark], this._next * 7);
      this._place(this._next);
      this._next = (this._next + 1) % MAX_SEGMENTS;
      this._used = Math.min(MAX_SEGMENTS, this._used + 1);
      this.mesh.geometry.setDrawRange(0, this._used * 6);
    }
    trail.s = s;
    trail.d = d;
    trail.dark = dark;
  }

  _place(i) {
    const [s0, d0, s1, d1, half, dark0, dark1] = this._segments.subarray(i * 7, i * 7 + 7);
    const length = Math.hypot(s1 - s0, d1 - d0) || 1;
    const ns = (-(d1 - d0) / length) * half;
    const nd = ((s1 - s0) / length) * half;
    this._vertex(i * 4, s0 - ns, d0 - nd, dark0);
    this._vertex(i * 4 + 1, s0 + ns, d0 + nd, dark0);
    this._vertex(i * 4 + 2, s1 - ns, d1 - nd, dark1);
    this._vertex(i * 4 + 3, s1 + ns, d1 + nd, dark1);
    this._positions.needsUpdate = true;
    this._colors.needsUpdate = true;
  }

  _vertex(v, s, d, dark) {
    const p = this.env.projectStatic(s, d, this._point, HEIGHT);
    this._positions.setXYZ(v, p.x, p.y, p.z);
    this._colors.setXYZW(v, 0.05, 0.05, 0.06, dark);
  }
}
