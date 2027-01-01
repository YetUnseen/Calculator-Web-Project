import { Group, Mesh, Vector3, type Material } from 'three';
import { hash01 } from '../core/math';
import { Builder } from '../render/Builder';
import { shared } from '../render/shared';
import { BLOCK_LENGTH, SEA_Y, type D100Map } from '../sim/d100';
import { ferry, freighter } from './bosphorus';
import { FLATS, PLAIN, STUCCO, TILED_TOP, TIMBER } from './facade';
import { Facades } from './houses';
import type { Strand } from './RoadNetwork';

/** The wooden mansions by the water, and the flats on the hills behind them. */
const MANSIONS = [0xf0ece2, 0xe9dcc0, 0xa8493c, 0xf2efe8, 0xd9b27a, 0xb9c8cf, 0xe6cfc4, 0xc9a78c];
const HILLS = [0xe6dfd0, 0xd9cdb8, 0xe9e6dd, 0xcfcac0, 0xdcc3a6, 0xc4b5a2, 0xe0d2b4, 0xbfc3c1, 0xd2b39c];
const REACH = 3900, RAYS = 900, SECTORS = 6;
const CELL = 60;
const cellOf = (x: number, z: number) => Math.round(x / CELL) * 100003 + Math.round(z / CELL);

/** What a view over the water is made for: the place on the road it is seen from, and the stretch where it is drawn. */
export interface View { at: number; from: number; to: number; ships: boolean }

interface Ship { mesh: Mesh; speed: number; side: number; offset: number }

/**
 * The city on the far side of the water, as it is seen from one bridge: hills full of houses, and a row of old mansions along
 * the shore. Nobody gets near them, so each house is one box. Made a little at a time when the bridge comes near.
 */
export class FarShore {
  readonly group = new Group();
  private readonly work: Iterator<void>;
  private done = false;
  private began = 0;
  private readonly ships: Ship[] = [];
  /** The middle of the water, every 200 m, and how wide it is there. */
  private readonly channel: { x: number; z: number; wide: number }[] = [];

  constructor(private readonly map: D100Map, private readonly strand: Strand, private readonly view: View, private readonly materials: { facade: Material; prop: Material }) {
    this.group.visible = false;
    this.work = this.build();
  }

  /** @param idle whether there is time to make more. Returns whether something is still missing. */
  update(playerS: number, idle: boolean) {
    const { from, to } = this.view, near = playerS > from && playerS < to;
    this.group.visible = near;
    if (!near) return false;
    if (!this.done && idle) {
      this.began = performance.now();
      this.done = this.work.next().done === true;
    }
    this.sail();
    return !this.done;
  }

  private get late() {
    return performance.now() - this.began > 1.5;
  }

  private * build(): Generator<void> {
    const { map, strand, view } = this;
    const middle = strand.path.frame(view.at), eye = { x: middle.x, y: strand.route.getElevation(view.at) + 2, z: middle.z };
    const origin = new Vector3(Math.round(eye.x), 0, Math.round(eye.z));
    // Where the houses along the road stand
    const taken = new Set<number>();
    for (let k = Math.floor((view.at - 3600) / BLOCK_LENGTH); k < (view.at + 3600) / BLOCK_LENGTH; k++) {
      for (const { x, z } of map.buildings(k)) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) taken.add(cellOf(x + i * CELL, z + j * CELL));
      if (this.late) yield;
    }
    for (let sector = 0; sector < SECTORS; sector++) {
      const walls = new Facades();
      for (let ray = (sector * RAYS) / SECTORS; ray < ((sector + 1) * RAYS) / SECTORS; ray++) {
        this.look(ray, eye, origin, walls, taken);
        if (this.late) yield;
      }
      const mesh = walls.build(this.materials.facade);
      if (mesh) {
        mesh.castShadow = mesh.receiveShadow = false;
        mesh.position.copy(origin);
        this.group.add(mesh);
      }
      yield;
    }
    if (view.ships) yield* this.launch(middle);
  }

  /** Follows the land outward in one direction, and builds on what can be seen of it. */
  private look(ray: number, eye: { x: number; y: number; z: number }, origin: Vector3, walls: Facades, taken: Set<number>) {
    const { map } = this;
    const angle = (ray / RAYS) * Math.PI * 2, dx = Math.cos(angle), dz = Math.sin(angle);
    let hides = -Infinity, wet = false, before = 260, row = 0;
    for (let r = 260; r < REACH; r += 20 + r * 0.011, row++) {
      const x = eye.x + dx * r, z = eye.z + dz * r, y = map.ground(x, z);
      if (y < SEA_Y + 0.3) { wet = true; before = r; continue; }
      const gap = (r * Math.PI * 2) / RAYS, seen = (y + 14 - eye.y) / r > hides - 0.003;
      if (wet) {
        wet = false;
        const every = Math.max(1, Math.round(25 / gap));
        if (ray % every === 0) this.mansion(ray, before, r, eye, dx, dz, origin, walls, taken);
      }
      hides = Math.max(hides, (y + 7 - eye.y) / r);
      const space = 33 + r * 0.011, every = Math.max(1, Math.round(space / gap));
      if (!seen || (ray + row * 7) % every) continue;
      const pick = (k: number) => hash01(ray * 1.37 + row * 91.3 + k * 17.9);
      const px = x + (pick(1) - 0.5) * space * 0.5, pz = z + (pick(2) - 0.5) * space * 0.5;
      const built = map.built(px, pz);
      if (pick(3) > built * 1.05 - 0.12 || taken.has(cellOf(px, pz))) continue;
      const ground = map.ground(px, pz);
      if (ground < SEA_Y + 1.5) continue;
      // Rows along the slope
      const gx = map.ground(px + 14, pz) - map.ground(px - 14, pz), gz = map.ground(px, pz + 14) - map.ground(px, pz - 14);
      const turn = Math.hypot(gx, gz) > 1.2 ? Math.atan2(-gx, -gz) : Math.atan2(-dx, -dz) + (pick(4) - 0.5);
      const low = ground < SEA_Y + 25, h = low ? 8 + pick(5) * 8 : pick(5) > 0.95 ? 34 + pick(6) * 22 : 11 + pick(5) * 13;
      walls.add(px - origin.x, ground - 5, pz - origin.z, turn + (pick(7) - 0.5) * 0.3, space * (0.34 + pick(8) * 0.36), h + 5, 11 + pick(9) * 4,
        pick(10) < 0.72 ? FLATS : STUCCO, HILLS[Math.floor(pick(11) * HILLS.length)], Math.floor(pick(12) * 1024) / 1024, 0.2 + pick(13) * 0.3, -5, h < 30 && pick(14) < 0.66 ? TILED_TOP : 0);
    }
  }

  /** A house with its feet in the water, on a quay. */
  private mansion(ray: number, from: number, to: number, eye: { x: number; z: number }, dx: number, dz: number, origin: Vector3, walls: Facades, taken: Set<number>) {
    const { map } = this;
    for (let i = 0; i < 5; i++) {
      const half = (from + to) / 2;
      if (map.ground(eye.x + dx * half, eye.z + dz * half) < SEA_Y + 0.3) from = half;
      else to = half;
    }
    const x = eye.x + dx * to, z = eye.z + dz * to, pick = (k: number) => hash01(ray * 2.71 + k * 13.7);
    if (taken.has(cellOf(x, z))) return;
    const gx = map.ground(x + 22, z) - map.ground(x - 22, z), gz = map.ground(x, z + 22) - map.ground(x, z - 22), steep = Math.hypot(gx, gz);
    const ux = steep > 0.5 ? gx / steep : dx, uz = steep > 0.5 ? gz / steep : dz, turn = Math.atan2(-ux, -uz);
    walls.add(x + ux * 1.5 - origin.x, SEA_Y - 3, z + uz * 1.5 - origin.z, turn, 30, 4.3, 7, PLAIN, 0x8f8a7e, 0, 0, 0);
    if (pick(1) < 0.2) return;
    const w = 12 + pick(2) * 13, h = 7.5 + Math.floor(pick(3) * 2) * 3.1;
    walls.add(x + ux * 10 - origin.x, SEA_Y - 1.5, z + uz * 10 - origin.z, turn, w, h + 2.5, 11.5, pick(4) < 0.6 ? TIMBER : STUCCO, MANSIONS[Math.floor(pick(5) * MANSIONS.length)], Math.floor(pick(6) * 1024) / 1024, 0.3 + pick(7) * 0.4, -2.5, TILED_TOP);
  }

  private * launch({ x, z, heading }: { x: number; z: number; heading: number }): Generator<void> {
    const { map, channel } = this;
    // Follow the water both ways from under the bridge
    const along = [Math.cos(heading), Math.sin(heading)], across = [Math.sin(heading), -Math.cos(heading)];
    const width = (px: number, pz: number, way: number) => {
      let r = 0;
      while (r < 1500 && map.ground(px + across[0] * way * r, pz + across[1] * way * r) < SEA_Y - 2) r += 30;
      return r;
    };
    for (const way of [-1, 1]) {
      let [px, pz] = [x, z];
      for (let k = way > 0 ? 0 : 1; k < 14; k++) {
        const tx = px + along[0] * way * (k ? 200 : 0), tz = pz + along[1] * way * (k ? 200 : 0), a = width(tx, tz, -1), b = width(tx, tz, 1);
        if (a + b < 240) break;
        const shift = Math.max(-130, Math.min(130, (b - a) / 2));
        px = tx + across[0] * shift;
        pz = tz + across[1] * shift;
        const point = { x: px, z: pz, wide: a + b };
        if (way > 0) channel.push(point);
        else channel.unshift(point);
      }
    }
    yield;
    for (const [sort, speed, side, offset] of [[-1, 8, -0.3, 0.1], [0, 5.2, 0.14, 0.3], [-1, 7.5, 0.33, 0.55], [1, -5, -0.16, 0.42], [-1, -8.2, -0.36, 0.72], [2, -4.6, -0.1, 0.9]]) {
      const b = new Builder();
      if (sort < 0) ferry(b);
      else freighter(b, sort);
      const mesh = new Mesh(b.build(), this.materials.prop);
      this.ships.push({ mesh, speed, side, offset });
      this.group.add(mesh);
      yield;
    }
  }

  /** Moves the ships along the water. They leave the picture at one end and come back at the other. */
  private sail() {
    const { channel } = this, last = channel.length - 1;
    for (const { mesh, speed, side, offset } of this.ships) {
      const way = Math.sign(speed), t = ((((shared.uTime.value * speed) / (last * 200) + offset) % 1) + 1) % 1 * last;
      const i = Math.min(last - 1, Math.floor(t)), f = t - i, p = channel[i], q = channel[i + 1];
      const dx = q.x - p.x, dz = q.z - p.z, length = Math.hypot(dx, dz), off = side * (p.wide + (q.wide - p.wide) * f);
      mesh.position.set(p.x + dx * f - (dz / length) * off, SEA_Y, p.z + dz * f + (dx / length) * off);
      mesh.rotation.y = Math.atan2(-dx * way, -dz * way);
    }
  }

  dispose() {
    this.group.traverse((child) => { if (child instanceof Mesh) child.geometry.dispose(); });
  }
}
