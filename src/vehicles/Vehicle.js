import * as THREE from 'three';
import { TRAILER_PALETTE } from '../data/archetypes.js';
import { buildVehicleShape, CHANNEL, CHANNEL_COUNT, GLOW, GLOW_COUNT, TIRE_FINISH } from './vehicleShapes.js';
import { createCarMaterial, createGlowMaterial } from './vehicleMaterial.js';
import { createHeadlightBeams } from './headlightBeams.js';

const UNDERGLOW_HEX = { cyan: 0x22d3ee, red: 0xef4444, green: 0x22c55e, violet: 0xa855f7, amber: 0xf59e0b };

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const wheelGeometry = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
const templates = new Map();

const matrix = new THREE.Matrix4();
const normalMatrix = new THREE.Matrix3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const vec = new THREE.Vector3();
const scale = new THREE.Vector3();
const color = new THREE.Color();

/** Collects transformed copies of simple shapes into one geometry. */
class GeometryBatch {
  constructor() {
    this.attributes = { position: [], normal: [], color: [], surface: [], part: [], wheel: [] };
    this.index = [];
  }

  add(source, surface, wheel = [0, 0, 0, 0]) {
    const { position, normal, color: colors, surface: surfaces, part, wheel: wheels } = this.attributes;
    const base = position.length / 3;
    const srcPos = source.attributes.position;
    const srcNormal = source.attributes.normal;
    normalMatrix.getNormalMatrix(matrix);
    color.setHex(surface.color);
    for (let i = 0; i < srcPos.count; i++) {
      vec.fromBufferAttribute(srcPos, i).applyMatrix4(matrix);
      position.push(vec.x, vec.y, vec.z);
      vec.fromBufferAttribute(srcNormal, i).applyMatrix3(normalMatrix).normalize();
      normal.push(vec.x, vec.y, vec.z);
      colors.push(color.r, color.g, color.b);
      surfaces.push(surface.roughness, surface.metalness, surface.clearcoat, surface.env);
      part.push(surface.channel, surface.unlit ? 1 : 0);
      wheels.push(...wheel);
    }
    for (let i = 0; i < source.index.count; i++) this.index.push(base + source.index.getX(i));
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    for (const [name, data] of Object.entries(this.attributes)) {
      const size = name === 'surface' || name === 'wheel' ? 4 : name === 'part' ? 2 : 3;
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    }
    geometry.setIndex(this.index);
    return geometry;
  }
}

function place(x, y, z, sx, sy, sz, rotX = 0, rotY = 0) {
  quaternion.setFromEuler(euler.set(rotX, rotY, 0));
  matrix.compose(vec.set(x, y, z), quaternion, scale.set(sx, sy, sz));
}

function buildGlowGeometry(shape, hasUnderglow) {
  const { length: L, width: W } = shape.spec;
  const quads = [{ channel: GLOW.SHADOW, x: 0, y: 0.025, z: 0, w: W * 1.24, l: L * 1.08 }];
  if (hasUnderglow) quads.push({ channel: GLOW.UNDERGLOW, x: 0, y: 0.036, z: 0, w: W * 1.42, l: L * 1.14 });
  const position = [];
  const corner = [];
  const uv = [];
  const channel = [];
  const index = [];
  for (const q of [...quads, ...shape.glows]) {
    const base = channel.length;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      position.push(q.x, q.y, q.z);
      if (q.size) corner.push(u * q.faces * q.size * 0.5, v * q.size * 0.5, 0);
      else corner.push(u * q.w * 0.5, 0, -v * q.l * 0.5);
      uv.push(u * 0.5 + 0.5, v * 0.5 + 0.5);
      channel.push(q.channel);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('channel', new THREE.Float32BufferAttribute(channel, 1));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), L);
  return geometry;
}

/** The geometry for one kind of car. Cars that look alike share it. */
function getTemplate(typeKey, custom, seated) {
  const { rim, tint, spoiler, stripe, underglow } = custom;
  const key = [typeKey, rim, tint, spoiler, stripe, underglow, seated].join('|');
  if (templates.has(key)) return templates.get(key);

  const shape = buildVehicleShape(typeKey, custom);
  const batches = { body: new GeometryBatch(), cabin: new GeometryBatch(), hood: new GeometryBatch() };
  if (!seated) batches.cabin = batches.body;
  for (const p of shape.parts) {
    if (p.part === 'hood' && !seated) continue;
    place(p.px, p.py, p.pz, p.sx, p.sy, p.sz, p.rotX, p.rotY);
    batches[p.part].add(boxGeometry, p.surface);
  }
  const { wheelRadius: r, wheelWidth: w, width } = shape.spec;
  for (const { z, steers } of shape.wheels) {
    for (const x of [-width * 0.46, width * 0.46]) {
      const pivot = [steers ? 2 : 1, x, r, z];
      place(x, r, z, w, r, r);
      batches.body.add(wheelGeometry, TIRE_FINISH, pivot);
      place(x, r, z, w * 1.03, r * 0.60, r * 0.60);
      batches.body.add(wheelGeometry, shape.rim, pivot);
    }
  }
  const template = {
    shape,
    body: batches.body.build(),
    cabin: seated ? batches.cabin.build() : null,
    hood: seated && batches.hood.index.length > 0 ? batches.hood.build() : null,
    glow: buildGlowGeometry(shape, UNDERGLOW_HEX[underglow] !== undefined)
  };
  templates.set(key, template);
  return template;
}

function hexVector(hex) {
  color.setHex(hex);
  return new THREE.Vector3(color.r, color.g, color.b);
}

/** Frees geometry of cars nobody shows any more, such as earlier garage customisations. */
export function releaseTemplate(vehicle) {
  for (const [key, template] of templates) {
    if (template !== vehicle.template) continue;
    template.body.dispose();
    template.glow.dispose();
    if (template.cabin) template.cabin.dispose();
    if (template.hood) template.hood.dispose();
    templates.delete(key);
  }
}

/** A car on screen: two draw calls for traffic, a few more for the player's own car. */
export class Vehicle {
  /**
   * @param {object} options
   * @param {string} options.archetype key into ARCHETYPES
   * @param {number} options.color paint colour
   * @param {object} [options.custom] rim, tint, spoiler, stripe and underglow choices
   * @param {boolean} [options.driven] the player's car: has headlight beams and an interior view
   * @param {boolean} [options.glossy] clear coat on paint and glass
   * @param {boolean} [options.castShadow]
   */
  constructor({ archetype, color: paint, custom = {}, driven = false, glossy = true, castShadow = false }) {
    this.archetype = archetype;
    this.template = getTemplate(archetype, custom, driven);
    const { shape } = this.template;
    this.spec = shape.spec;
    this.exhaustTips = shape.exhaustTips;

    const channels = [];
    for (let i = 0; i < CHANNEL_COUNT; i++) channels.push(new THREE.Vector3());
    const glows = [];
    for (let i = 0; i < GLOW_COUNT; i++) glows.push(new THREE.Vector4(1, 1, 1, 0));
    this.channels = channels;
    this.glows = glows;
    this.tilt = new THREE.Matrix3();
    this.wheelTurn = new THREE.Vector2();
    this.headlightScale = { value: 1 };
    const tilt = { value: this.tilt };

    this.material = createCarMaterial(
      { uChannels: { value: channels }, uTilt: tilt, uWheel: { value: this.wheelTurn } },
      glossy
    );
    this.glowMaterial = createGlowMaterial({
      uGlows: { value: glows }, uTilt: tilt, uHeadlightScale: this.headlightScale
    });

    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.body = new THREE.Mesh(this.template.body, this.material);
    this.body.castShadow = castShadow;
    this.group.add(this.body);
    this.cabin = this._addPart(this.template.cabin, castShadow);
    this.hood = this._addPart(this.template.hood, castShadow);
    if (this.hood) this.hood.visible = false;
    this.glow = new THREE.Mesh(this.template.glow, this.glowMaterial);
    this.glow.renderOrder = 1;
    this.group.add(this.glow);

    glows[GLOW.SHADOW].set(6 / 255, 8 / 255, 12 / 255, 0.82);
    glows[GLOW.HEADLIGHT].set(1, 248 / 255, 225 / 255, 0);
    glows[GLOW.BRAKE].set(1, 45 / 255, 45 / 255, 0);
    glows[GLOW.LEFT].set(1, 175 / 255, 25 / 255, 0);
    glows[GLOW.RIGHT].copy(glows[GLOW.LEFT]);
    if (UNDERGLOW_HEX[custom.underglow] !== undefined) {
      const c = hexVector(UNDERGLOW_HEX[custom.underglow]);
      glows[GLOW.UNDERGLOW].set(c.x, c.y, c.z, 0.68);
    }

    // Things that lean with the body but are not part of its mesh
    this.tiltGroup = new THREE.Group();
    this.beams = null;
    if (driven) {
      this.beams = createHeadlightBeams(shape);
      this.tiltGroup.add(this.beams.group);
      this.group.add(this.tiltGroup);
    }
    this.setPaint(paint);
    this.reset();
  }

  _addPart(geometry, castShadow) {
    if (!geometry) return null;
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.castShadow = castShadow;
    this.group.add(mesh);
    return mesh;
  }

  _light(channel, hex) {
    color.setHex(hex);
    this.channels[channel].set(color.r, color.g, color.b);
  }

  /** Lights off and wheels straight, as if newly built. */
  reset() {
    this._braking = null;
    this._signal = null;
    this._headlights = null;
    this._beamMode = 'off';
    this._baseStrength = 0.1;
    this._beacons = null;
    this.wheelTurn.set(0, 0);
    this.setTilt(0, 0);
    this._light(CHANNEL.DAYLIGHT, this.archetype === 'ev_hyper' ? 0xdbeafe : 0xeef8ff);
    this.setBeacons(0);
    this.setBraking(false);
    this.setBlinker(0, false);
    this.setHeadlights(0.1);
  }

  setPaint(hex) {
    this.paint = hex;
    this._light(CHANNEL.PAINT, hex);
    this._light(CHANNEL.TRAILER, TRAILER_PALETTE[hex % TRAILER_PALETTE.length]);
  }

  setShadow(on) {
    this.body.castShadow = on;
    if (this.cabin) this.cabin.castShadow = on;
    if (this.hood) this.hood.castShadow = on;
  }

  setBraking(on) {
    if (on === this._braking) return;
    this._braking = on;
    this._light(CHANNEL.BRAKE, on ? 0xff2424 : 0x5c0d12);
    this.glows[GLOW.BRAKE].w = on ? 0.75 : 0;
  }

  /** `dir`: -1 left, 1 right, 2 both, 0 off. */
  setBlinker(dir, lit) {
    const signal = lit ? dir : 0;
    if (signal === this._signal) return;
    this._signal = signal;
    const left = signal === -1 || signal === 2;
    const right = signal === 1 || signal === 2;
    this._light(CHANNEL.LEFT, left ? 0xffae19 : 0x452b08);
    this._light(CHANNEL.RIGHT, right ? 0xffae19 : 0x452b08);
    this.glows[GLOW.LEFT].w = left ? 0.85 : 0;
    this.glows[GLOW.RIGHT].w = right ? 0.85 : 0;
  }

  setHeadlights(strength) {
    this._baseStrength = strength;
    if (this._beamMode !== 'off') return;
    const step = Math.round(strength * 10);
    if (step === this._headlights) return;
    this._headlights = step;
    const on = strength > 0.3;
    this._light(CHANNEL.HEADLIGHT, on ? 0xffffff : 0xf1f5f9);
    this._light(CHANNEL.TAIL, on ? 0xdc2626 : 0x8f141b);
    this.glows[GLOW.HEADLIGHT].w = on ? strength * 0.65 : 0;
    this.headlightScale.value = 1;
  }

  /** 'off', 'short' (low beam) or 'long' (high beam). */
  setBeamMode(mode, baseStrength) {
    this._baseStrength = baseStrength;
    this.beams.setMode(mode, baseStrength);
    if (mode === this._beamMode) return;
    this._beamMode = mode;
    if (mode === 'off') {
      this._headlights = null;
      this.setHeadlights(baseStrength);
      return;
    }
    const long = mode === 'long';
    this._light(CHANNEL.HEADLIGHT, long ? 0xffffff : 0xfef9e7);
    this._light(CHANNEL.TAIL, 0xdc2626);
    this.glows[GLOW.HEADLIGHT].w = long ? 1 : 0.62;
    this.headlightScale.value = (long ? 1.38 : 0.88) / 0.65;
  }

  /** Flashes the police light bar. Other cars have no beacon parts, so nothing shows. */
  setBeacons(time) {
    if (this.archetype !== 'police') return;
    const red = Math.floor(time * 5) % 2 === 0;
    if (red === this._beacons) return;
    this._beacons = red;
    this._light(CHANNEL.BEACON_RED, red ? 0xff2a2a : 0x450a0a);
    this._light(CHANNEL.BEACON_BLUE, red ? 0x172554 : 0x3b82f6);
  }

  rollWheels(distance, steerAngle) {
    this.wheelTurn.x = (this.wheelTurn.x - distance / Math.max(this.spec.wheelRadius, 0.25)) % (Math.PI * 2);
    this.wheelTurn.y = -steerAngle;
  }

  setTilt(pitch, roll) {
    const cx = Math.cos(pitch);
    const sx = Math.sin(pitch);
    const cz = Math.cos(roll);
    const sz = Math.sin(roll);
    this.tilt.set(cz, -sz, 0, cx * sz, cx * cz, -sx, sx * sz, sx * cz, cx);
    if (this.beams) this.tiltGroup.rotation.set(pitch, 0, roll);
  }

  /** Seen from the driver's seat, only the hood of the player's own car shows. */
  setInteriorView(inside) {
    this.cabin.visible = !inside;
    if (this.hood) this.hood.visible = inside;
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.material.dispose();
    this.glowMaterial.dispose();
    if (this.beams) this.beams.dispose();
  }
}

/** Reuses car meshes, so traffic can come and go without building anything. */
export class VehiclePool {
  constructor(scene) {
    this.scene = scene;
    this._free = new Map();
    this.glossy = true;
    this.castShadow = false;
  }

  acquire(archetype, paint) {
    const free = this._free.get(archetype);
    let vehicle = free && free.pop();
    if (vehicle) {
      vehicle.reset();
      vehicle.setPaint(paint);
      vehicle.body.castShadow = this.castShadow;
      vehicle.group.visible = true;
    } else {
      vehicle = new Vehicle({ archetype, color: paint, glossy: this.glossy, castShadow: this.castShadow });
      this.scene.add(vehicle.group);
    }
    return vehicle;
  }

  release(vehicle) {
    vehicle.group.visible = false;
    if (!this._free.has(vehicle.archetype)) this._free.set(vehicle.archetype, []);
    this._free.get(vehicle.archetype).push(vehicle);
  }
}
