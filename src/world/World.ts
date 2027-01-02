import { Group, Matrix4, Vector3, type Scene, type WebGLRenderer } from 'three';
import { Sun } from '../render/SunShadows';
import { lerp } from '../core/math';
import { WEATHER_PRESETS, type Weather } from '../data/weather';
import { MAX_LAMPS, shared } from '../render/shared';
import { Sky } from '../render/Sky';
import type { Tier } from '../render/quality';
import type { D100Map, Way } from '../sim/d100';
import type { CityRouteController } from '../sim/route';
import { LOOKS, mixLooks, type Look } from './looks';
import { CityBlock, type CityMaterials } from './City';
import { facadeMaterial } from './facade';
import { Forest } from './Forest';
import { Land } from './Land';
import { CHUNK_LENGTH, RoadChunk, type ChunkMaterials, type Lamp } from './RoadChunk';
import { RoadNetwork, Strand } from './RoadNetwork';
import { Roadside } from './Roadside';
import { Terrain } from './Terrain';
import { newFlow, type Flow } from '../sim/flow';
import { Water } from './Water';
import { IstanbulBlock, IstanbulSkyline, type RealMaterials } from './Istanbul';
import { IstanbulSigns } from './istanbulSigns';
import { propMaterial, roadMaterial, streetMaterial } from './materials';
import { Planes } from './planes';
import type { HighwayPlayer } from '../sim/player';
import type { PoliceStop } from '../sim/policeStop';
import type { Npc } from '../sim/types';
import { Cones } from './cones';
import { TollBarriers } from './tollPlaza';
import { signMaterial } from './signs';

const REBASE_DISTANCE = 2048;
const ORIGIN_GRID = 1024;
const BEHIND = 420;

/** Everything outside the cars: road, land, sea, sky, towns and the light on them. */
export class World {
  readonly group = new Group();
  /** Where the middle of the scene lies in the world. It moves along, to keep numbers small. */
  readonly origin = new Vector3();
  /** How far the last `update` moved the scene. */
  readonly shift = new Vector3();
  readonly network: RoadNetwork;
  readonly land = new Land();
  readonly terrain: Terrain;
  readonly forest: Forest;
  readonly sky: Sky;
  readonly sun = new Sun(0xffffff, 3);
  look: Look = LOOKS[0];
  private readonly water = new Water();
  private readonly chunks = new Map<string, RoadChunk>();
  private readonly roadsides = new Map<string, Roadside>();
  private readonly blocks = new Map<string, CityBlock | IstanbulBlock>();
  private unfinished: IstanbulBlock[] = [];
  /** Those beside a road that is not shown yet, whose trees are not either. */
  private readonly unplanted = new Set<IstanbulBlock>();
  /** What is still to be put beside new parts of the road, one thing a frame. */
  private readonly waiting: { key: string; make: () => void }[] = [];
  private readonly skylines = new Map<D100Map, IstanbulSkyline>();
  private readonly boards = { [1]: new Map<D100Map, IstanbulSigns>(), [-1]: new Map<D100Map, IstanbulSigns>() };
  private readonly materials: ChunkMaterials & CityMaterials & RealMaterials;
  private readonly lamps: Lamp[] = [];
  /** The barriers of the toll plaza that is nearest. */
  readonly barriers: TollBarriers;
  /** The cones of a police check. */
  readonly cones: Cones;
  readonly planes: Planes;
  /** How busy the road is. */
  flow: Flow = newFlow();

  constructor(renderer: WebGLRenderer, private readonly scene: Scene, private readonly route: CityRouteController, private tier: Tier) {
    this.network = new RoadNetwork(route, tier.viewDistance);
    this.terrain = new Terrain(this.land, tier.terrainDetail);
    this.forest = new Forest(renderer, this.land, tier);
    this.sky = new Sky(renderer, tier.cloudWidth, tier.cloudSteps);
    this.materials = { road: roadMaterial(), ground: this.terrain.material, prop: propMaterial(), facade: facadeMaterial(), sign: signMaterial(), street: streetMaterial() };
    this.group.add(this.terrain.group, this.forest.group, this.water.mesh);
    this.barriers = new TollBarriers(this.materials.prop);
    this.cones = new Cones(this.materials.prop);
    this.planes = new Planes(this.materials.prop, (mesh) => scene.add(mesh));
    scene.add(this.sky.dome, this.sun, this.group, this.barriers.mesh, this.cones.mesh);
    this.applyTier();
  }

  /** Changes how much is drawn while the world stands. Clouds and the ground keep the detail they started with. */
  setTier(tier: Tier) {
    this.tier = tier;
    this.network.viewDistance = tier.viewDistance;
    this.forest.setTier(tier);
    this.sky.measure();
    this.applyTier();
  }

  private applyTier() {
    const { shadowSize, shadowReach } = this.tier;
    this.sun.castShadow = shadowSize > 0;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(shadowSize || 1, shadowSize || 1);
    this.sun.shadow.setReach(shadowReach);
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 1.6;
  }

  setWeather(index: number, weather: Weather, instantly = false) {
    this.look = LOOKS[index];
    this.sky.setLook(this.look, instantly);
    this.scene.environment = this.sky.environment;
    this.light(weather.isNight ? 1 : 0, weather.wetRoad ? 1 : 0, weather.snowy ? 1 : 0, weather.precip === 'rain' ? 1 : 0);
  }

  /** Lets one weather go over into another, `t` from 0 to 1. The light from the sky takes some work, so it is renewed now and then. */
  blendWeather(from: number, to: number, t: number, renew: boolean) {
    const a = WEATHER_PRESETS[from], b = WEATHER_PRESETS[to];
    const share = (is: (weather: Weather) => boolean) => lerp(is(a) ? 1 : 0, is(b) ? 1 : 0, t);
    this.look = mixLooks(LOOKS[from], LOOKS[to], t, a.isNight, b.isNight);
    this.sky.tint(this.look);
    if (renew) {
      this.sky.renewEnvironment();
      this.scene.environment = this.sky.environment;
    }
    this.light(share((weather) => weather.isNight), share((weather) => weather.wetRoad), share((weather) => weather.snowy), share((weather) => weather.precip === 'rain'));
  }

  private light(night: number, wet: number, snow: number, rain: number) {
    const { look } = this;
    this.scene.environmentIntensity = look.ambient;
    this.sun.position.copy(shared.uSunDir.value).multiplyScalar(100);
    this.sun.color.setRGB(...look.sunColor);
    this.sun.intensity = look.sunPower;
    shared.uSunlight.value.set(...look.sunColor).multiplyScalar(look.sunPower / Math.PI);
    shared.uNight.value = night;
    shared.uWet.value = wet;
    shared.uSnow.value = snow;
    shared.uWind.value = 1 + rain * 0.8;
    this.scene.updateMatrixWorld();
  }

  /** Starts over at the beginning of the road. */
  reset() {
    this.planes.reset();
    for (const chunk of this.chunks.values()) chunk.dispose();
    this.chunks.clear();
    for (const block of this.blocks.values()) block.dispose();
    this.blocks.clear();
    this.unfinished = [];
    this.unplanted.clear();
    this.waiting.length = 0;
    for (const roadside of this.roadsides.values()) roadside.dispose();
    this.roadsides.clear();
    this.land.reset();
    this.land.map = this.route.map;
    this.terrain.reset();
    this.forest.reset();
    this.network.reset();
    this.origin.set(0, 0, 0);
    this.group.position.set(0, 0, 0);
    const { map } = this.route;
    for (const [raw, skyline] of this.skylines) {
      if (map && (raw === map.raw || raw === map.where(-Infinity).raw)) continue;
      skyline.dispose();
      this.skylines.delete(raw);
    }
  }

  /** The road goes on as another one, or the player took the exit to one: its towers join those that are there already. */
  private changeMap() {
    const { map } = this.route;
    this.land.map = map;
    if (map) this.addSkyline(map.raw);
  }

  private addSkyline(raw: D100Map) {
    if (this.skylines.has(raw)) return;
    const skyline = new IstanbulSkyline(raw, new Strand(this.route.fork(null, raw), null, -Infinity, null, 0), this.materials);
    this.group.add(skyline.group);
    this.skylines.set(raw, skyline);
  }

  /** Draws those far things that are only drawn when they come near. Returns whether something is still missing. */
  private updateSkylines(playerS: number, idle: boolean) {
    const at = this.route.map?.where(playerS);
    return (at && this.skylines.get(at.raw)?.update(at.s, idle)) ?? false;
  }

  /** Makes everything near the start at once. Yields between parts, so the page stays alive. */
  * prepare(playerS: number) {
    const { map } = this.route;
    this.land.map = map;
    if (map && !this.skylines.has(map.raw)) {
      this.addSkyline(map.raw);
      yield;
      // Painted now, so that the picture does not stutter at the exit
      // Those for the way back are for after a turn. Painting them then would be felt, but not every device has the room
      const ways: Way[] = this.tier.surfaceSize >= 1024 ? [1, -1] : [1];
      for (const way of ways) for (const each of [map.raw, map.raw.partner]) if (each) {
        this.signsOf(each, way);
        yield;
      }
    }
    this.network.update(playerS);
    this.updateLand(playerS);
    yield;
    const at = this.network.current.path.point(playerS, 0, 3, new Vector3());
    while (this.terrain.update(at.x, at.y, at.z, 14) > 0) yield;
    while (this.updateChunks(playerS, 3)) yield;
    while (this.forest.update(at, this.network.current, playerS, 24)) yield;
    while (this.updateSkylines(playerS, true)) yield;
  }

  private updateLand(playerS: number) {
    const { land, network } = this;
    land.update(network.strands, network.current, playerS);
    if (land.changes.length === 0) return;
    this.terrain.markStale(land.changes);
    this.forest.markStale(land.changes);
    land.changes = [];
  }

  /** The materials of all signs painted so far. */
  * signMaterials() {
    for (const boards of Object.values(this.boards)) for (const { material } of boards.values()) yield material;
  }

  /** The signs of a surveyed road, for one of the ways along it. */
  private signsOf(raw: D100Map, way: Way) {
    const boards = this.boards[way];
    let signs = boards.get(raw);
    if (!signs) boards.set(raw, signs = new IstanbulSigns(raw, way));
    return signs;
  }

  private build(key: string, strand: Strand, from: number, to: number) {
    const { map } = strand.route;
    if (map) {
      const { raw, way } = map.where((from + to) / 2);
      const real = new IstanbulBlock(strand, map, this.land, this.signsOf(raw, way), from, to, this.materials);
      this.blocks.set(key, real);
      this.group.add(real.group);
      this.unfinished.push(real);
      return;
    }
    const { city, urban } = strand.row((from + to) / 2);
    if (!city || urban < 0.9) return;
    const block = new CityBlock(strand, from, city, this.materials, this.land);
    this.blocks.set(key, block);
    this.group.add(block.group);
    this.forest.plant(block, block.trees);
  }

  private updateChunks(playerS: number, budget: number) {
    const { chunks, network } = this;
    const wanted: { key: string; strand: Strand; from: number; to: number; dist: number }[] = [];
    const keep = new Set<string>();
    network.strands.forEach((strand) => {
      const start = Math.max(strand.from, strand.since, playerS - BEHIND);
      const index0 = Math.floor(start / CHUNK_LENGTH);
      for (let k = index0; k * CHUNK_LENGTH < strand.to; k++) {
        const from = Math.max(k * CHUNK_LENGTH, strand.from);
        if (strand.hides(from)) continue;
        // Roads that have not begun are drawn by the one they split from
        const to = (k + 1) * CHUNK_LENGTH;
        const key = `${this.nameOf(strand)}/${k}`;
        keep.add(key);
        if (!chunks.has(key)) wanted.push({ key, strand, from, to, dist: Math.abs((from + to) / 2 - playerS) });
      }
    });
    // Behind a fork the chunks still belong to the road the car came from
    for (const [key, chunk] of chunks) {
      if (keep.has(key)) continue;
      const parentPart = chunk.strand === network.current.parent && !chunk.strand.gone && chunk.from < network.current.from + CHUNK_LENGTH && chunk.to > playerS - BEHIND;
      if (parentPart) continue;
      chunk.dispose();
      chunks.delete(key);
      this.roadsides.get(key)?.dispose();
      this.roadsides.delete(key);
      const block = this.blocks.get(key);
      if (block) {
        this.blocks.delete(key);
        this.unplanted.delete(block as IstanbulBlock);
        this.forest.plant(block, null);
        block.dispose();
        this.unfinished = this.unfinished.filter((other) => other !== block);
      }
    }
    wanted.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < (budget > 1 ? 12 : 1) && this.waiting.length; i++) {
      const { key, make } = this.waiting.shift()!;
      if (chunks.has(key)) make();
      if (budget === 1) return wanted.length + this.waiting.length + 1;
    }
    // Houses that were begun come first, a part at a time
    for (let i = 0; i < (budget > 1 ? 12 : 1) && this.unfinished.length; i++) if (this.unfinished[0].advance()) {
      const done = this.unfinished.shift()!;
      if (done.from < done.strand.waits) this.forest.plant(done, done.trees);
      else this.unplanted.add(done);
    }
    if (this.unfinished.length && budget === 1) return wanted.length + 1;
    for (const { key, strand, from, to } of wanted.slice(0, budget)) {
      const chunk = new RoadChunk(strand, from, to, this.materials);
      chunks.set(key, chunk);
      this.group.add(chunk.group);
      // What stands beside the road follows in the next frames
      this.waiting.push({ key, make: () => {
        const roadside = new Roadside(strand, from, to, this.materials);
        this.roadsides.set(key, roadside);
        this.group.add(roadside.group);
      } }, { key, make: () => this.build(key, strand, from, to) });
    }
    return Math.max(0, wanted.length - budget) + this.waiting.length + this.unfinished.length;
  }

  /** Shows what was built in advance, once its road is there. */
  private showWaiting() {
    for (const [key, { strand, from, group }] of this.chunks) {
      const shown = from < strand.waits;
      if (group.visible === shown && shown) continue;
      for (const part of [group, this.roadsides.get(key)?.group, this.blocks.get(key)?.group]) if (part) part.visible = shown;
    }
    for (const block of this.unplanted) if (block.from < block.strand.waits) {
      this.unplanted.delete(block);
      this.forest.plant(block, block.trees);
    }
  }

  private readonly names = new WeakMap<Strand, number>();
  private nameCount = 0;
  private nameOf(strand: Strand) {
    let name = this.names.get(strand);
    if (name === undefined) this.names.set(strand, name = this.nameCount++);
    return name;
  }

  /** @param eye where the camera is in the scene */
  update(dt: number, playerS: number, eye: Vector3) {
    const { network, origin, shift } = this;
    network.update(playerS);
    if (this.land.map !== this.route.map) this.changeMap();
    this.updateLand(playerS);

    const at = network.current.path.point(playerS, 0, 0, new Vector3());
    shift.set(0, 0, 0);
    if (Math.hypot(at.x - origin.x, at.z - origin.z) > REBASE_DISTANCE) {
      shift.copy(origin);
      origin.set(Math.round(at.x / ORIGIN_GRID) * ORIGIN_GRID, 0, Math.round(at.z / ORIGIN_GRID) * ORIGIN_GRID);
      shift.sub(origin).negate();
      this.group.position.copy(origin).negate();
    }
    this.terrain.update(at.x, at.y + 2, at.z, 0);
    const busy = this.updateChunks(playerS, 1) > 0;
    network.settled = !busy;
    this.showWaiting();
    this.updateSkylines(playerS, !busy);
    this.forest.update(at, network.current, playerS, 1);

    this.water.mesh.position.set(at.x, this.water.mesh.position.y, at.z);
    shared.uTime.value = (shared.uTime.value + dt) % 3600;
    this.placeLamps(eye);

    const zone = network.current.route.getZoneInfo(playerS);
    const inTunnel = zone.inTunnel ? 1 : 0;
    shared.uTunnel.value += (inTunnel - shared.uTunnel.value) * Math.min(1, dt * 4);
    this.scene.environmentIntensity = this.look.ambient * (1 - shared.uTunnel.value * 0.9);
    shared.uAmbient.value = this.scene.environmentIntensity;
    const nextExit = network.current.route.findNextExit(playerS - 200).exitS - playerS;
    this.sky.update(dt, at, origin, shared.uNight.value * (zone.city ? 1.2 : this.land.map ? 0.25 + this.land.map.built(at.x, at.z) : Math.max(0.12, 1 - Math.abs(nextExit) / 1600)));
  }

  /** Gives the shaders the street lamps nearest to the camera. */
  private placeLamps(eye: Vector3) {
    const { origin, lamps } = this;
    const night = shared.uNight.value > 0 || shared.uTunnel.value > 0.02;
    lamps.length = 0;
    if (night) {
      for (const chunk of this.chunks.values()) {
        if (chunk.group.visible) for (const lamp of chunk.lamps) {
          const dist = Math.hypot(lamp.x - origin.x - eye.x, lamp.z - origin.z - eye.z);
          if (dist < 130) lamps.push(lamp);
        }
      }
      const far = (lamp: Lamp) => Math.hypot(lamp.x - origin.x - eye.x, lamp.z - origin.z - eye.z);
      lamps.sort((a, b) => far(a) - far(b));
    }
    const count = Math.min(lamps.length, this.tier.lamps, MAX_LAMPS);
    for (let i = 0; i < count; i++) {
      const lamp = lamps[i];
      shared.uLamps.value[i].set(lamp.x - origin.x, lamp.y, lamp.z - origin.z, lamp.power);
    }
    shared.uLampCount.value = count;
  }

  /** Opens the barriers of a toll plaza near the player, for whoever comes. */
  moveBarriers(dt: number, playerS: number, others: Iterable<{ s: number; d: number }>, player: { s: number; d: number; speed: number }) {
    const { current } = this.network, gate = current.route.gateNear(playerS, 900);
    this.barriers.update(dt, gate, gate ? [...others, player] : [], (s, d, up, out) => this.toScene(current, s, d, up, out), gate ? current.route.getHeading(gate.s) : 0);
  }

  /** Moves the cones that somebody drove through. Gives how fast the one was who has just hit some, or 0. */
  moveCones(dt: number, stop: PoliceStop | null, player: HighwayPlayer, others: readonly Npc[]) {
    const { current } = this.network;
    this.cones.update(dt, stop, player, stop ? others : [], (s, d, up, out) => this.toScene(current, s, d, up, out), stop ? current.route.getHeading(stop.s) : 0);
    return this.cones.hit;
  }

  /** Turns a place on a road into one in the scene. */
  toScene(strand: Strand, s: number, d: number, up: number, out: Vector3) {
    strand.path.point(s, d, up, out);
    return out.sub(this.origin);
  }

  /** The car's place and direction on a road, as a matrix. Forward is -z. */
  carMatrix(strand: Strand, s: number, d: number, yaw: number, out: Matrix4) {
    const f = strand.path.frame(s);
    const right = [Math.cos(f.heading), -Math.tan(f.bank), Math.sin(f.heading)];
    const ahead = [Math.sin(f.heading), f.slope, -Math.cos(f.heading)];
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    X.set(right[0] * c - ahead[0] * sn, right[1] * c - ahead[1] * sn, right[2] * c - ahead[2] * sn).normalize();
    Z.set(-right[0] * sn - ahead[0] * c, -right[1] * sn - ahead[1] * c, -right[2] * sn - ahead[2] * c).normalize();
    Y.crossVectors(Z, X).normalize();
    Z.crossVectors(X, Y);
    out.makeBasis(X, Y, Z);
    this.toScene(strand, s, d, 0, X);
    return out.setPosition(X);
  }
}

const X = new Vector3();
const Y = new Vector3();
const Z = new Vector3();
