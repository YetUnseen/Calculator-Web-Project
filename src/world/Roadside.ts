import { Group, Mesh, Vector3, type Material } from 'three';
import { hash01 } from '../core/math';
import { Builder } from '../render/Builder';
import { ORDER } from '../render/shared';
import { FORK_AFTER_EXIT, splitAt } from '../sim/route';
import { MEDIAN_D, type Strand } from './RoadNetwork';
import { SignBuilder, SIGNS, type SignCell } from './signs';

const STEEL = { color: 0x8d949a, rough: 0.45, metal: 0.8 };
const BACK = { color: 0x70767b, rough: 0.55, metal: 0.6 };
const BILLBOARD_STEP = 760;

export interface RoadsideMaterials {
  prop: Material;
  sign: Material;
}

/** Signs, speed cameras, billboards and warning cones along one stretch of road. */
export class Roadside {
  readonly group = new Group();
  private readonly props = new Builder();
  private readonly signs = new SignBuilder();
  private readonly origin = new Vector3();

  constructor(private readonly strand: Strand, private readonly from: number, private readonly to: number, materials: RoadsideMaterials) {
    const start = strand.path.frame(from);
    this.origin.set(start.x, 0, start.z);
    this.group.position.copy(this.origin);
    const { route, features } = strand;

    const exit = route.findNextExit(from - 400);
    for (const next of [exit, route.findNextExit(exit.exitS + 10)]) {
      // The real road has signs of its own
      if (route.map) continue;
      const { exitS, city } = next;
      if (exitS < to) this.when(exitS + FORK_AFTER_EXIT + splitAt(next).nose + 14, (s) => this.roadSign(s, strand.row(s).right + 2.6, 1.7, 1.7, SIGNS.gore));
      this.when(exitS - 1000, (s) => this.gantry(s, SIGNS.advance(city.id), null));
      this.when(exitS - 430, (s) => this.gantry(s, SIGNS.advance(city.id), SIGNS.through));
      this.when(exitS - 60, (s) => this.gantry(s, SIGNS.exit(city.id), SIGNS.through));
    }
    const visit = route.visits[route.visits.length - 1];
    if (visit) {
      this.when(visit.rampInEndS - 120, (s) => this.board(s, strand.row(s).right + 3.4, 1.4, 6.4, 3.2, SIGNS.welcome(visit.city.id), 0.9));
      this.when(visit.rampInEndS - 60, (s) => this.roadSign(s, strand.row(s).right + 1.3, 0.9, 0.9, SIGNS.limit(visit.city.speedLimitKmh)));
    }

    for (const radar of features.radarSites(from - 20, to + 500)) {
      if (!this.isFree(radar.s)) continue;
      if (radar.trap) this.when(radar.s, (s) => this.camera(s));
      this.when(radar.s - 380, (at) => {
        const s = this.freeFrom(at), { right } = strand.row(s);
        this.roadSign(s, right + 1.2, 1.15, 1.15, SIGNS.limit(radar.limitKmh), 2.35);
        if (radar.trap) this.roadSign(s, right + 1.2, 0.95, 0.95, SIGNS.camera, 1.2, false);
      });
      if (radar.trap) this.when(radar.s - 120, (at) => { const s = this.freeFrom(at); this.roadSign(s, strand.row(s).right + 1.2, 1.15, 1.15, SIGNS.limit(radar.limitKmh)); });
    }
    for (let slot = Math.max(0, features.hazardSlotBefore(from) - 4); ; slot++) {
      const hazard = features.getShoulderHazardBySlot(slot);
      if (hazard.hazardS > to + 60) break;
      // The road that one joins has been looked at without the ramp that comes to it
      if (hazard.hazardS < from - 60 || !this.isFree(hazard.hazardS)) continue;
      this.cones(hazard.hazardS, hazard.d);
    }
    for (let k = Math.floor(from / BILLBOARD_STEP); k * BILLBOARD_STEP < to; k++) {
      const s = k * BILLBOARD_STEP + hash01(k * 5.7 + 2.2) * 300;
      this.when(s, () => {
        const row = strand.row(s);
        if (row.tunnel || row.urban > 0 || row.zone !== 'highway' || route.isNearInterchange(s, 520, 420) || route.getHighwayTunnelAt(s + 60) || route.getHighwayTunnelAt(s - 60)) return;
        const side = hash01(k * 9.1) < 0.7 ? 1 : -1;
        if (route.map && [-6, 0, 6].some((k) => { const p = strand.point(s + k, side > 0 ? 21 : -38, 0, { x: 0, y: 0, z: 0 }); return route.map!.occupied(p.x, p.z, s, 5) || route.map!.onStreet(p.x, p.z, s, 1) || route.map!.bridgeAt(s); })) return;
        this.billboard(s, side > 0 ? 21 : -38, SIGNS.ad(hash01(k * 3.3 + 0.7) * SIGNS.ads));
      });
    }
    this.chevrons();
    const { map } = route;
    if (map) {
      const sign = (s: number) => {
        const limit = SIGNS.limit(map.limitAt(s + 1));
        s = this.freeFrom(s);
        this.roadSign(s, strand.row(s).right + 1.2, 1.05, 1.05, limit, 2.1);
      };
      for (let s = from; s < to; s += 8) if (map.limitAt(s) !== map.limitAt(s - 8) && !map.tunnelAt(s) && !map.turnAt(s)) sign(s);
      for (const place of map.places) this.when(place.s + 420, (s) => { if (!map.tunnelAt(s) && !map.turnAt(s)) sign(s); });
    }

    for (const [builder, material] of [[this.props, materials.prop], [this.signs, materials.sign]] as const) {
      if (builder instanceof Builder ? !builder.vertexCount : builder.isEmpty) continue;
      const mesh = new Mesh(builder.build(), material);
      mesh.renderOrder = ORDER.prop;
      mesh.castShadow = builder === this.props;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Whether there is a verge on the right, and not another road. Where the two have just parted the strip between them is too narrow for anything. */
  private isFree(s: number) {
    return [-40, 0, 40].every((along) => {
      const { railRight, vergeRight, urban } = this.strand.row(s + along);
      return vergeRight && (railRight || urban >= 0.5);
    });
  }

  /** Where a ramp leaves or joins, a sign would stand in that. Then it comes after it. */
  private freeFrom(s: number) {
    for (let k = 0; k < 60 && !this.isFree(s); k++) s += 8;
    return s;
  }

  private when(s: number, draw: (s: number) => void) {
    if (s >= this.from && s < this.to) draw(s);
  }

  private place(s: number, d: number, up: number): [number, number, number] {
    const p = this.strand.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - this.origin.x, p.y, p.z - this.origin.z];
  }

  /** Runs `draw` at a place on the road, with x to the right and -z along it. */
  private at(s: number, d: number, up: number, draw: (b: Builder) => void) {
    const [x, y, z] = this.place(s, d, up);
    this.props.at(x, y, z, draw, 0, -this.strand.route.getHeading(s));
  }

  /** A picture facing the oncoming driver, whose lower left corner is at `d`. */
  private picture(s: number, d: number, up: number, w: number, h: number, cell: SignCell, glow = 0.32) {
    this.signs.add(cell, [this.place(s, d, up), this.place(s, d + w, up), this.place(s, d + w, up + h), this.place(s, d, up + h)], glow);
  }

  private roadSign(s: number, d: number, w: number, h: number, cell: SignCell, up = 1.9, post = true) {
    this.picture(s, d - w / 2, up, w, h, cell);
    this.at(s, d, 0, (b) => {
      if (post) b.use(STEEL).at(0, 0, -0.09, () => b.post(0.045, 0.045, up + h - 0.05, 8));
      b.use(BACK).at(0, up + h / 2, -0.035, () => b.box(w, h, 0.05, 0.01));
    });
  }

  private board(s: number, d: number, up: number, w: number, h: number, cell: SignCell, glow: number) {
    this.picture(s, d, up, w, h, cell, glow);
    this.at(s, d + w / 2, 0, (b) => {
      b.use(BACK).at(0, up + h / 2, -0.08, () => b.box(w + 0.12, h + 0.12, 0.13, 0.03));
      for (const side of [-1, 1]) b.use(STEEL).at(side * w * 0.34, -0.8, -0.24, () => b.post(0.1, 0.1, up + h * 0.8 + 0.8, 10));
    });
  }

  /** A bridge of signs right across our side of the road. */
  private gantry(s: number, main: SignCell, second: SignCell | null) {
    const row = this.strand.row(s);
    if (row.tunnel) return;
    const left = MEDIAN_D;
    const right = row.right + 1.1;
    const width = right - left;
    this.at(s, (left + right) / 2, 0, (b) => {
      b.use(STEEL);
      for (const side of [-1, 1]) {
        const x = (side * width) / 2;
        b.at(x, side < 0 ? 0.8 : -0.4, 0, () => b.post(0.21, 0.17, side < 0 ? 7.5 : 8.7, 12));
        b.at(x, side < 0 ? 0.8 : 0, 0, () => b.box(0.62, 0.12, 0.62, 0.02));
      }
      for (const y of [6.95, 8.05]) for (const z of [-0.42, 0.42]) b.bar([-width / 2, y, z], [width / 2, y, z], 0.07, 8);
      const bays = Math.round(width / 1.5);
      for (let i = 0; i < bays; i++) {
        const a = -width / 2 + (width * i) / bays, c = a + width / bays;
        const flip = i % 2 === 0;
        for (const z of [-0.42, 0.42]) b.bar([a, flip ? 6.95 : 8.05, z], [c, flip ? 8.05 : 6.95, z], 0.032, 5);
        b.bar([a, 6.95, flip ? -0.42 : 0.42], [c, 6.95, flip ? 0.42 : -0.42], 0.028, 5);
      }
      // A walkway with lamps that light the signs from below
      b.use(BACK).at(0, 5.78, 0.75, () => b.box(width * 0.9, 0.05, 0.6));
    });
    const h = 2.7, w = h * 2;
    const place = (d: number, cell: SignCell) => {
      this.picture(s - 0.56, d, 6.15, w, h, cell, 0.62);
      this.at(s, d + w / 2, 6.15 + h / 2, (b) => b.use(BACK).at(0, 0, 0.5, () => b.box(w, h, 0.07, 0.02)));
    };
    place(right - w - 0.7, main);
    if (second) place(right - w * 2 - 1.5, second);
  }

  private camera(s: number) {
    const d = this.strand.row(s).right + 1.5;
    this.at(s, d, 0, (b) => {
      b.use({ color: 0x4b5258, rough: 0.5, metal: 0.6 }).at(0, -0.6, 0, () => b.post(0.12, 0.1, 4.2, 12));
      b.at(0, 3.95, 0, () => {
        b.use({ color: 0xe8a21a, rough: 0.45 }).box(0.62, 0.86, 0.5, 0.05);
        b.use({ color: 0x15181b, rough: 0.2 }).at(0, 0.18, 0.252, () => b.box(0.42, 0.3, 0.01));
        b.at(0, 0.18, 0.26, () => b.lathe([[0.1, -0.04], [0.1, 0.06], [0, 0.06]], 16, true), Math.PI / 2);
        b.at(0, -0.22, 0.252, () => b.use({ color: 0xcdd6dc, rough: 0.15 }).box(0.42, 0.2, 0.015));
        for (const y of [-0.05, -0.38]) b.use({ color: 0x17191b, rough: 0.7 }).at(0, y, 0.255, () => b.box(0.6, 0.03, 0.012));
        b.use({ color: 0xff2718, rough: 0.4, glow: 3 }).at(0.22, 0.36, 0.255, () => b.box(0.035, 0.035, 0.01));
      }, 0, 0.12);
    });
  }

  /** Cones and a warning triangle behind a broken-down car. */
  private cones(hazardS: number, d: number) {
    for (let k = 0; k < 6; k++) {
      this.when(hazardS - 5 - k * 4.6, (s) => this.at(s, d - 1.15 + k * 0.38, 0, (b) => {
        b.use({ color: 0x20211f, rough: 0.8 }).at(0, 0.02, 0, () => b.box(0.4, 0.04, 0.4, 0.01));
        const cone = (y0: number, y1: number, color: number, glow = 0) => {
          const r = (y: number) => 0.155 - y * 0.17;
          b.use({ color, rough: 0.55, glow }).lathe([[r(y0), y0], [r(y1), y1]], 14);
        };
        cone(0.04, 0.24, 0xe8500f);
        cone(0.24, 0.38, 0xf2f2ee, -0.35);
        cone(0.38, 0.5, 0xe8500f);
        cone(0.5, 0.6, 0xf2f2ee, -0.35);
        cone(0.6, 0.74, 0xe8500f);
      }));
    }
    this.when(hazardS - 36, (s) => this.at(s, d, 0.04, (b) => {
      b.use({ color: 0xe01a14, rough: 0.35, glow: -1.2 });
      const corner = [[-0.28, 0], [0.28, 0], [0, 0.48]];
      corner.forEach((p, i) => {
        const q = corner[(i + 1) % 3];
        b.bar([p[0], p[1] + 0.03, 0], [q[0], q[1] + 0.03, 0], 0.03, 6);
      });
    }));
  }

  private billboard(s: number, d: number, cell: SignCell) {
    const w = 14, h = 7, up = 6.5;
    const f = this.strand.path.frame(s);
    // Turned a little towards the road
    const turn = -f.heading + (d > 0 ? -0.22 : 0.22);
    const [x, y, z] = this.place(s, d, 0);
    this.props.at(x, y, z, (b) => {
      b.use(STEEL).at(0, -9, -0.6, () => b.post(0.5, 0.42, up + 9.5, 16));
      b.use({ color: 0x2b2f33, rough: 0.6 }).at(0, up + h / 2, -0.4, () => b.box(w + 0.4, h + 0.4, 0.7, 0.05));
      b.use(BACK).at(0, up - 0.35, 0.6, () => b.box(w, 0.07, 1.1));
      for (const k of [-0.33, 0, 0.33]) {
        b.use(BACK).bar([k * w, up - 0.35, 1.1], [k * w, up + 0.1, 1.9], 0.04, 6);
        b.use({ color: 0xfff0d0, glow: -5 }).at(k * w, up + 0.12, 1.92, () => b.box(0.9, 0.12, 0.25, 0.02), -0.5);
      }
    }, 0, turn);
    const c = Math.cos(turn), n = Math.sin(turn);
    const corner = (cx: number, cy: number) => [x + cx * c - 0.02 * n, y + cy, z - cx * n - 0.02 * c];
    this.signs.add(cell, [corner(-w / 2, up), corner(w / 2, up), corner(w / 2, up + h), corner(-w / 2, up + h)], 1.15);
  }

  /** Arrows on the outside of tight bends. */
  private chevrons() {
    const { strand } = this;
    const { route } = strand;
    for (let s = Math.ceil(this.from / 24) * 24; s < this.to; s += 24) {
      const bend = (route.getHeading(s + 12) - route.getHeading(s - 12)) / 24;
      const row = strand.row(s);
      if (row.tunnel || row.urban > 0.3 || row.zone === 'highway' || bend > -0.0024) continue;
      this.roadSign(s, row.right + 1.0, 0.8, 0.8, mirror(SIGNS.curve), 1.1);
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const child of this.group.children) if (child instanceof Mesh) child.geometry.dispose();
  }
}

const mirror = ([x0, y0, x1, y1]: SignCell): SignCell => [x1, y0, x0, y1];

