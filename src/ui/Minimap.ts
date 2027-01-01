import type { Drive } from '../sim/Drive';
import { BLOCK_LENGTH, type D100Map } from '../sim/d100';
import { clamp, damp } from '../core/math';
import { SEA_LEVEL, type Ground } from '../world/Land';
import { OPPOSING_INNER, OPPOSING_OUTER, type Strand } from '../world/RoadNetwork';
import type { World } from '../world/World';
import { byId } from './dom';

/** Metres shown ahead of the car: standing, and at full speed. */
const NEAR = 150, FAST = 330;
/** How much more a click on the map shows. */
const WIDE = 3.2;
/** Where the car stands on the map, as a share of its height. */
const CAR_AT = 0.7;
const STEP = 14;
/** Land and sea are kept as small pictures. */
const TILE = 512, TILE_CELLS = 32;
const REDRAW_SECONDS = 1 / 30;

const COLOURS = {
  land: '#333a36', sea: [46, 88, 122], wood: [44, 74, 50], house: '#4b5354', street: '#69706f', main: '#868d8a',
  edge: '#1c2022', ours: '#f0ece0', theirs: '#9ba19f', car: '#c6cccb', police: '#4f8dff', siren: '#ff4438', friend: '#ffb81c'
} as const;

interface Block { x: number; z: number; streets: Path2D; mains: Path2D; houses: Path2D }

const spot = { x: 0, y: 0, z: 0 };

/** The map in the corner: the road ahead, turned the way the car drives, with what is on it. */
export class Minimap {
  private readonly box = byId('hud-map-box');
  private readonly canvas = byId<HTMLCanvasElement>('hud-map');
  private readonly picture = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  private readonly blocks = new Map<number, Block>();
  private readonly tiles = new Map<string, HTMLCanvasElement>();
  private map: D100Map | null = null;
  private since = 1;
  private time = 0;
  private reach = NEAR;
  private heading = 0;
  private wide = false;
  private readonly ground: Ground = { height: 0, offRoad: 0, biome: [1, 0, 0, 0], urban: 0, d: 0, s: 0 };

  constructor(private readonly world: World) {
    this.box.addEventListener('click', () => {
      this.wide = !this.wide;
      this.since = 1;
    });
  }

  set visible(on: boolean) {
    this.box.hidden = !on;
    document.documentElement.classList.toggle('no-map', !on);
  }

  /** @param slow draw less often, on a slow computer */
  update(dt: number, drive: Drive, slow: boolean) {
    this.since += dt;
    this.time += dt;
    if (this.box.hidden || (dt > 0 && this.since < REDRAW_SECONDS * (slow ? 2 : 1))) return;
    const passed = this.since;
    this.since = 0;
    const { canvas } = this;
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth) return;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(clientWidth * sharp), height = Math.round(clientHeight * sharp);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    this.draw(passed, drive, width, height, sharp);
  }

  private draw(dt: number, drive: Drive, width: number, height: number, sharp: number) {
    const { picture: c, world } = this;
    const { view } = drive.player;
    const strand = world.network.current;
    const { map } = strand.route;
    if (map !== this.map) {
      this.map = map;
      this.blocks.clear();
      this.tiles.clear();
    }
    const speed = clamp(Math.abs(view.speed) / 60, 0, 1);
    const wanted = (NEAR + (FAST - NEAR) * speed) * (this.wide ? WIDE : 1);
    this.reach += (wanted - this.reach) * (dt > 0.5 ? 1 : damp(2.5, dt));
    const scale = (height * CAR_AT) / this.reach;
    const turned = strand.route.getHeading(view.s);
    const off = Math.atan2(Math.sin(turned - this.heading), Math.cos(turned - this.heading));
    this.heading += off * (dt > 0.5 ? 1 : damp(6, dt));
    strand.point(view.s, view.d, 0, spot);
    const { x, z } = spot;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = COLOURS.land;
    c.fillRect(0, 0, width, height);
    const cos = Math.cos(this.heading) * scale, sin = Math.sin(this.heading) * scale;
    const ox = width / 2, oy = height * CAR_AT;
    /** From here on things are drawn in metres, relative to a place in the world. */
    const from = (px: number, pz: number) => {
      const dx = px - x, dz = pz - z;
      c.setTransform(cos, -sin, sin, cos, ox + dx * cos + dz * sin, oy - dx * sin + dz * cos);
    };
    const all = Math.hypot(width / 2, height * CAR_AT) / scale;
    this.drawLand(x, z, all, from);
    c.lineCap = c.lineJoin = 'round';
    /** As wide as in reality, but never too thin to see. */
    const line = (metres: number, pixels: number) => { c.lineWidth = Math.max(metres, (pixels * sharp) / scale); };
    if (map && !this.wide) this.drawStreets(map, view.s, all, from, line);

    from(x, z);
    for (const other of world.network.strands) {
      if (other !== strand) this.drawRoad(other, Math.max(other.from, view.s - all), Math.min(other.to, view.s + all), x, z, line);
    }
    this.drawRoad(strand, view.s - all * 0.6, view.s + all * 1.05, x, z, line);

    // What is on the road, in pixels again
    c.setTransform(1, 0, 0, 1, 0, 0);
    const at = (s: number, d: number) => {
      strand.point(s, d, 0, spot);
      const dx = spot.x - x, dz = spot.z - z;
      return [ox + dx * cos + dz * sin, oy - dx * sin + dz * cos] as const;
    };
    const dot = (s: number, d: number, size: number, colour: string) => {
      const [px, py] = at(s, d);
      if (px < -9 || py < -9 || px > width + 9 || py > height + 9) return;
      c.fillStyle = colour;
      c.beginPath();
      c.arc(px, py, size * sharp, 0, Math.PI * 2);
      c.fill();
    };
    const { traffic, radar } = drive;
    if (!this.wide) {
      for (const car of traffic.vehicles) if (car.typeKey !== 'police') dot(car.s, car.d, car.isHeavy ? 2.3 : 1.7, COLOURS.car);
    }
    for (const car of traffic.vehicles) {
      if (car.typeKey !== 'police') continue;
      dot(car.s, car.d, 4.6, COLOURS.edge);
      dot(car.s, car.d, 3.5, car.code3Active && this.time % 0.5 < 0.25 ? COLOURS.siren : COLOURS.police);
    }
    for (const friend of traffic.others) {
      dot(friend.s, friend.d, 5, COLOURS.edge);
      dot(friend.s, friend.d, 3.9, COLOURS.friend);
    }
    if (radar.distToRadar > -20 && radar.distToRadar < all) {
      const s = view.s + radar.distToRadar;
      dot(s, 11, 6, '#c62a22');
      dot(s, 11, 4, '#f4f4f2');
      dot(s, 11, 1.7, '#15181a');
    }
    const next = map?.places[map.nextPlace(view.s)];
    if (next && next.s > view.s && next.s < view.s + all) {
      const [px, py] = at(next.s, 24);
      c.font = `600 ${11 * sharp}px Barlow, system-ui, sans-serif`;
      c.textAlign = 'center';
      const half = c.measureText(next.name).width / 2 + 5 * sharp;
      const tx = clamp(px, half, width - half), ty = Math.max(py, 16 * sharp);
      c.lineWidth = 3 * sharp;
      c.strokeStyle = COLOURS.edge;
      c.fillStyle = '#fff';
      c.strokeText(next.name, tx, ty);
      c.fillText(next.name, tx, ty);
    }
    this.drawNorth(width, height, ox, oy, sharp);
    this.drawArrow(ox, oy, turned + view.yawRel - this.heading, sharp);
  }

  private drawLand(x: number, z: number, all: number, from: (x: number, z: number) => void) {
    const { picture: c, tiles } = this;
    let made = 0;
    c.imageSmoothingEnabled = true;
    for (let iz = Math.floor((z - all) / TILE); iz * TILE < z + all; iz++) {
      for (let ix = Math.floor((x - all) / TILE); ix * TILE < x + all; ix++) {
        const key = `${ix}/${iz}`;
        let tile = tiles.get(key);
        if (!tile) {
          // The others follow with the next pictures
          if (made++) continue;
          if (tiles.size > 60) tiles.clear();
          tiles.set(key, tile = this.makeTile(ix, iz));
        }
        from(ix * TILE, iz * TILE);
        // One more row than the tile is wide, or a seam would show
        const cell = TILE / TILE_CELLS;
        c.drawImage(tile, -cell / 2, -cell / 2, TILE + cell, TILE + cell);
      }
    }
  }

  /** Water and woods in one square of the world, seen from above. */
  private makeTile(ix: number, iz: number) {
    const tile = document.createElement('canvas');
    const size = tile.width = tile.height = TILE_CELLS + 1;
    const c = tile.getContext('2d') as CanvasRenderingContext2D;
    const image = c.createImageData(size, size);
    const { map, world: { land }, ground } = this;
    const samples = map ? null : land.near((ix + 0.5) * TILE, (iz + 0.5) * TILE, TILE * 0.72);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = (ix + i / TILE_CELLS) * TILE, z = (iz + j / TILE_CELLS) * TILE;
        const height = map ? map.ground(x, z) : (land.ground(x, z, samples!, 8, ground), ground.height);
        const sea = clamp((SEA_LEVEL - height) * 1.2 + 0.5, 0, 1);
        const wood = map ? map.trees(x, z) * 0.8 : 0;
        const [r, g, b] = sea > 0 ? COLOURS.sea : COLOURS.wood;
        image.data.set([r, g, b, 255 * Math.max(sea, wood)], (j * size + i) * 4);
      }
    }
    c.putImageData(image, 0, 0);
    return tile;
  }

  private drawStreets(map: D100Map, s: number, all: number, from: (x: number, z: number) => void, line: (metres: number, pixels: number) => void) {
    const { picture: c, blocks } = this;
    const shown: Block[] = [];
    let made = 0;
    for (let k = Math.floor((s - all * 0.6) / BLOCK_LENGTH); k * BLOCK_LENGTH < s + all; k++) {
      let block = blocks.get(k);
      if (!block) {
        if (made++) continue;
        if (blocks.size > 40) blocks.clear();
        blocks.set(k, block = this.makeBlock(map, k));
      }
      shown.push(block);
    }
    c.fillStyle = COLOURS.house;
    for (const { x, z, houses } of shown) {
      from(x, z);
      c.fill(houses);
    }
    for (const [kind, colour, metres, pixels] of [['streets', COLOURS.street, 6, 1.1], ['mains', COLOURS.main, 11, 2]] as const) {
      c.strokeStyle = colour;
      line(metres, pixels);
      for (const block of shown) {
        from(block.x, block.z);
        c.stroke(block[kind]);
      }
    }
  }

  private makeBlock(map: D100Map, k: number): Block {
    const middle = { x: 0, z: 0 };
    map.position((k + 0.5) * BLOCK_LENGTH, middle);
    const { x, z } = middle;
    const block: Block = { x, z, streets: new Path2D(), mains: new Path2D(), houses: new Path2D() };
    for (const { points, main } of map.streetsAt(k)) {
      const path = main ? block.mains : block.streets;
      path.moveTo(points[0] - x, points[1] - z);
      for (let p = 2; p < points.length; p += 2) path.lineTo(points[p] - x, points[p + 1] - z);
    }
    for (const house of map.buildings(k)) {
      const cos = Math.cos(house.turn), sin = Math.sin(house.turn), w = house.w / 2, d = house.d / 2;
      [[-w, -d], [w, -d], [w, d], [-w, d]].forEach(([a, b], i) => {
        const px = house.x - x + a * cos + b * sin, pz = house.z - z - a * sin + b * cos;
        if (i) block.houses.lineTo(px, pz);
        else block.houses.moveTo(px, pz);
      });
      block.houses.closePath();
    }
    return block;
  }

  /** Both sides of a road, the other direction first. Drawn relative to the car, in metres. */
  private drawRoad(strand: Strand, s0: number, s1: number, x: number, z: number, line: (metres: number, pixels: number) => void) {
    if (s1 <= s0) return;
    const { picture: c } = this;
    const step = this.wide ? STEP * 3 : STEP;
    const trace = (d: number) => {
      c.beginPath();
      // On a fixed grid, or bends would tremble
      for (let s = Math.floor(s0 / step) * step; s < s1 + step; s += step) {
        strand.point(clamp(s, s0, s1), d, 0, spot);
        c.lineTo(spot.x - x, spot.z - z);
      }
    };
    const sides: [d: number, metres: number, pixels: number, colour: string][] = [[0, 17, 4, COLOURS.ours]];
    if (strand.row(clamp(s0 + 60, strand.from, s1)).opposing) sides.unshift([(OPPOSING_INNER + OPPOSING_OUTER) / 2, 15, 3, COLOURS.theirs]);
    for (const [d, metres, pixels, colour] of sides) {
      trace(d);
      line(metres + 5, pixels + 2);
      c.strokeStyle = COLOURS.edge;
      c.stroke();
      line(metres, pixels);
      c.strokeStyle = colour;
      c.stroke();
    }
  }

  private drawNorth(width: number, height: number, ox: number, oy: number, sharp: number) {
    const { picture: c } = this;
    const edge = 11 * sharp;
    const dx = -Math.sin(this.heading), dy = -Math.cos(this.heading);
    const reach = Math.min(dx ? (dx > 0 ? width - edge - ox : ox - edge) / Math.abs(dx) : Infinity, dy ? (dy > 0 ? height - edge - oy : oy - edge) / Math.abs(dy) : Infinity);
    c.font = `700 ${11 * sharp}px Barlow, system-ui, sans-serif`;
    c.textAlign = 'center';
    c.lineWidth = 3 * sharp;
    c.strokeStyle = COLOURS.edge;
    c.fillStyle = '#fff';
    const px = ox + dx * reach, py = oy + dy * reach + 4 * sharp;
    c.strokeText('N', px, py);
    c.fillText('N', px, py);
  }

  private drawArrow(x: number, y: number, turn: number, sharp: number) {
    const { picture: c } = this;
    c.translate(x, y);
    c.rotate(turn);
    c.scale(sharp, sharp);
    c.beginPath();
    c.moveTo(0, -9);
    c.lineTo(6.4, 7);
    c.lineTo(0, 3.6);
    c.lineTo(-6.4, 7);
    c.closePath();
    c.lineWidth = 3.4;
    c.strokeStyle = COLOURS.edge;
    c.stroke();
    c.fillStyle = '#5ab4ff';
    c.fill();
  }
}
