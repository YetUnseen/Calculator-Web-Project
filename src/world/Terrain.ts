import {
  BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Sphere, Vector3
} from 'three';
import { clamp, smoothstep } from '../core/math';
import { lit } from '../render/shared';
import { shadowsNearby } from './detail';
import { SEA_LEVEL, type Ground, type Land } from './Land';
import { fbm, noise } from './noise';

const CELLS = 32;
const SIDE = CELLS + 1;
const ROOT_SIZE = 4096;
const SMALLEST = 128;

type RGB = [number, number, number];

/** Ground colours for each biome: two kinds of growth, bare soil, and rock. Linear light. */
const PALETTES: { a: RGB; b: RGB; soil: RGB; rock: RGB }[] = [
  { a: [0.07, 0.115, 0.028], b: [0.135, 0.158, 0.045], soil: [0.15, 0.115, 0.065], rock: [0.23, 0.215, 0.19] },
  { a: [0.19, 0.165, 0.07], b: [0.105, 0.125, 0.04], soil: [0.28, 0.22, 0.14], rock: [0.3, 0.25, 0.19] },
  { a: [0.38, 0.19, 0.095], b: [0.27, 0.19, 0.095], soil: [0.42, 0.21, 0.1], rock: [0.4, 0.15, 0.068] },
  { a: [0.055, 0.092, 0.03], b: [0.1, 0.115, 0.045], soil: [0.12, 0.095, 0.065], rock: [0.185, 0.185, 0.19] }
];

/** The land around the real road: grass, mown and dry, and worn earth. */
const CITY_LAND: { a: RGB; b: RGB; soil: RGB } = { a: [0.036, 0.061, 0.017], b: [0.083, 0.088, 0.036], soil: [0.13, 0.105, 0.07] };

const mix3 = (out: RGB, a: RGB, b: RGB, t: number) => {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
};

/** The look of open ground: grass or sand on the level, rock where it is steep, and snow. */
export function groundMaterial(key = 'ground') {
  return lit(new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), {
    key,
    vertexPars: 'attribute vec4 aGround; varying vec4 vGround; varying vec3 vUp;',
    vertex: 'vGround=aGround; vUp=normal;',
    fragmentPars: `varying vec4 vGround; varying vec3 vUp; vec2 gBump; float gRough;`,
    color: /* glsl */`
    {
      vec3 P=vWorld+uOrigin; vec2 p=P.xz; float dist=length(vWorld-cameraPosition);
      vec3 up=normalize(vUp);
      #ifdef LITE
        vec4 m=texture2D(tMacro,p/128.), g=relief(GROUND,p/4.); float steep=1.-up.y, fine=smoothstep(90.,8.,dist);
        vec3 c=diffuseColor.rgb*(.55+mix(.42,g.b,.35+.5*fine)*1.12)*(.72+.56*m.r)*.98; c=mix(c,c*vec3(1.25,1.12,.76),smoothstep(.5,.75,m.g)*.45);
        float rocky=smoothstep(.16,.34,steep*(.7+.75*m.b)+vGround.x*.5+(g.a-.5)*.12);
        c=mix(c,mix(vec3(.2,.195,.185),vec3(.42,.165,.075),clamp(vGround.w,0.,1.))*(.5+g.b*.7),rocky);
        float town=clamp(-vGround.z,0.,1.), paved=max(vGround.z,0.); vec3 paving=vec3(.27,.262,.25)*(.6+g.b*.5)*(.75+.4*m.g);
        if(town>0.){ paving=mix(vec3(.1,.098,.095),vec3(.15,.13,.1),smoothstep(.42,.75,m.b))*(.65+g.b*.6)*(.85+.3*m.r); paved=smoothstep(.25,.9,town)*smoothstep(.5,.66,m.g)*.75; }
        c=mix(c,paving,paved); gRough=1.;
      #else
      vec4 m=texture2D(tMacro,p/128.), m2=texture2D(tMacro,p/512.+.37);
      vec4 g=relief(GROUND,p/4.), g2=relief(GROUND,p/32.+.21); vec3 gf=finish(GROUND,p/4.).xyz;
      float fine=smoothstep(90.,8.,dist);
      float tone=mix(g2.b,g.b,.35+.5*fine)*1.5;
      vec3 c=diffuseColor.rgb*(.55+tone*.75)*(.72+.56*m.r)*(.8+.4*m2.g);
      c=mix(c,c*vec3(1.25,1.12,.76),smoothstep(.5,.75,m.g)*.45);
      gBump=slope(g)*(.35+.65*fine)*.9+slope(g2)*.35; gRough=gf.y; gOpen=mix(1.,gf.x,fine);

      float steep=1.-up.y;
      vec2 across=abs(up.x)>abs(up.z)?vec2(P.z,P.y):vec2(P.x,P.y);
      vec4 r=relief(ROCK,across/16.), r2=relief(ROCK,across/64.+.4); vec3 rf=finish(ROCK,across/16.).xyz;
      float rocky=smoothstep(.16,.34,steep*(.7+.75*m.b)+vGround.x*.5+(r.a-.5)*.12);
      vec3 rock=vGround.w>0.?vec3(.42,.17,.08):vec3(.215,.2,.18);
      rock=mix(vec3(.2,.195,.185),vec3(.42,.165,.075),clamp(vGround.w,0.,1.));
      float strata=sin(P.y*.55+m.r*5.)*.5+.5;
      rock*=mix(1.,.72+.5*strata,vGround.w);
      rock*=(.35+r.b*.85)*(.6+r2.b*.8);
      c=mix(c,rock,rocky); gBump=mix(gBump,slope(r)*1.3+slope(r2)*.8,rocky); gRough=mix(gRough,rf.y,rocky); gOpen=mix(gOpen,rf.x,rocky);

      // Towns are paved
      vec4 k=relief(CONCRETE,p/8.); vec3 kf=finish(CONCRETE,p/8.).xyz;
      vec2 slab=abs(fract(p/4.)-.5); float joint=smoothstep(.49,.5,max(slab.x,slab.y))*fine;
      vec3 paving=vec3(.27,.262,.25)*(.5+k.b*.8)*(.75+.4*m.g)*(1.-.4*joint);
      // Between the houses of a real town lie grass, worn earth and gravel. It is marked by a value below zero
      float town=clamp(-vGround.z,0.,1.), paved=max(vGround.z,0.);
      if(town>0.){
        vec4 y=texture2D(tMacro,p/83.+.13), t=texture2D(tMacro,p/19.+.41);
        // Dry places, clover, and paths that people have worn
        c=mix(c,c*vec3(1.75,1.35,1.5)+vec3(.014,.009,.003),smoothstep(.42,.62,t.g*.55+y.r*.45)*.7); c=mix(c,c*vec3(.62,.82,.6),smoothstep(.54,.66,t.b)*.7);
        float path=abs(texture2D(tMacro,p/167.+.7).r-.5)*60.+(g.b-.5)*1.5; c=mix(c,vec3(.15,.125,.09)*(.5+g.b),smoothstep(1.1,.5,path)*.7);
        paving=mix(vec3(.1,.098,.095),vec3(.15,.13,.1),smoothstep(.42,.75,y.b))*(.6+k.b*.7)*(.85+.3*m.r); paved=smoothstep(.25,.9,town)*smoothstep(.48,.62,y.g+.16*(g.b-.5))*.75;
      }
      c=mix(c,paving,paved); gBump=mix(gBump,slope(k)*.4,paved); gRough=mix(gRough,kf.y,paved); gOpen=mix(gOpen,kf.x,paved);
      #endif

      float cap=max(vGround.y,uSnow*1.2);
      float snow=smoothstep(.35,.6,cap+(m.r-.5)*.5-steep*1.5+(g.a-.5)*.25*(1.-uSnow));
      c=mix(c,vec3(.8,.84,.9)*(.86+.14*m.g),snow); gBump*=1.-.75*snow; gRough=mix(gRough,.75,snow); gOpen=mix(gOpen,1.,snow*.8);
      c*=1.-.38*uWet; gRough=mix(gRough,.62,uWet*(1.-snow));
      diffuseColor.rgb=c;
    }`,
    surface: 'roughnessFactor=gRough;',
    normal: /* glsl */`
    {
      vec3 up=normalize(vUp);
      vec3 t=normalize(cross(up,vec3(0.,0.,1.))+vec3(1e-4,0.,0.)); vec3 b=cross(t,up);
      normal=normalize((viewMatrix*vec4(normalize(up+(t*gBump.x+b*gBump.y)),0.)).xyz);
    }`,
    lampDiffuse: 0.8
  });
}

interface Node {
  key: string;
  size: number;
  x: number;
  z: number;
  mesh: Mesh | null;
  minY: number;
  maxY: number;
  stale: boolean;
  usedAt: number;
}

/** A patch being made, and how far it has come. */
interface Job {
  node: Node;
  samples: ReturnType<Land['near']>;
  row: number;
  minY: number;
  maxY: number;
  geometry: BufferGeometry | null;
  /** Corners below the road in a tunnel, and above its roof. What joins the two would stand in its way. */
  below: Set<number>;
  above: Set<number>;
}

function sharedIndex() {
  const index: number[] = [];
  const at = (x: number, z: number) => z * SIDE + x;
  for (let z = 0; z < CELLS; z++) {
    for (let x = 0; x < CELLS; x++) {
      const a = at(x, z), b = at(x + 1, z), c = at(x, z + 1), d = at(x + 1, z + 1);
      if ((x + z) % 2) index.push(a, c, b, b, c, d);
      else index.push(a, c, d, a, d, b);
    }
  }
  // Skirts hide the cracks between patches of different detail
  const rim = SIDE * SIDE;
  const edge = (from: (i: number) => number, start: number, flip: boolean) => {
    for (let i = 0; i < CELLS; i++) {
      const a = from(i), b = from(i + 1), c = start + i, d = start + i + 1;
      if (flip) index.push(a, b, c, b, d, c);
      else index.push(a, c, b, b, c, d);
    }
  };
  edge((i) => at(i, 0), rim, true);
  edge((i) => at(i, CELLS), rim + SIDE, false);
  edge((i) => at(0, i), rim + SIDE * 2, false);
  edge((i) => at(CELLS, i), rim + SIDE * 3, true);
  return new BufferAttribute(new Uint16Array(index), 1);
}

const heights = new Float64Array((SIDE + 2) * (SIDE + 2));
const tint: RGB = [0, 0, 0];
const tint2: RGB = [0, 0, 0];

/** The colour of bare or grassy ground somewhere. Returns a shared list. */
export function groundTint(x: number, z: number, biome: Ground['biome'], offRoad: number, real = false): RGB {
  const wide = fbm(x * 0.006, z * 0.006, 4, 21) * 0.9 + 0.5;
  const patch = smoothstep(0.35, 0.75, fbm(x * 0.017, z * 0.017, 3, 27) + 0.42);
  const verge = smoothstep(14, 2, offRoad);
  if (real) {
    mix3(tint, CITY_LAND.a, CITY_LAND.b, clamp(wide, 0, 1));
    mix3(tint, tint, CITY_LAND.soil, clamp(patch * 0.34, 0, 1));
    return tint;
  }
  let r = 0, g = 0, b = 0;
  for (let k = 0; k < 4; k++) {
    if (biome[k] === 0) continue;
    const palette = PALETTES[k];
    mix3(tint2, palette.a, palette.b, clamp(wide, 0, 1));
    mix3(tint2, tint2, palette.soil, clamp(patch * (k === 2 ? 0.7 : 0.16) + verge * 0.2, 0, 1));
    r += tint2[0] * biome[k];
    g += tint2[1] * biome[k];
    b += tint2[2] * biome[k];
  }
  tint[0] = r;
  tint[1] = g;
  tint[2] = b;
  return tint;
}

/** The ground out to the horizon, in patches that get finer towards the camera. */
export class Terrain {
  readonly group = new Group();
  readonly material = groundMaterial();
  private readonly nodes = new Map<string, Node>();
  private readonly index = sharedIndex();
  private queue: Node[] = [];
  private job: Job | null = null;
  private tick = 0;
  private readonly ground: Ground = { height: 0, offRoad: 0, biome: [0, 0, 0, 0], urban: 0, d: 0, s: 0 };

  constructor(private readonly land: Land, private readonly detail: number) {}

  reset() {
    for (const node of this.nodes.values()) this.drop(node);
    this.nodes.clear();
    this.job = null;
  }

  private drop(node: Node) {
    if (!node.mesh) return;
    this.group.remove(node.mesh);
    node.mesh.geometry.dispose();
    node.mesh = null;
  }

  private node(size: number, ix: number, iz: number) {
    const key = `${size}/${ix}/${iz}`;
    let node = this.nodes.get(key);
    if (!node) {
      node = { key, size, x: (ix + 0.5) * size, z: (iz + 0.5) * size, mesh: null, minY: -40, maxY: 200, stale: false, usedAt: 0 };
      this.nodes.set(key, node);
    }
    node.usedAt = this.tick;
    return node;
  }

  /** Asks for the land around these places to be shaped again. */
  markStale(changes: { x: number; z: number }[]) {
    for (const spot of changes) {
      for (const node of this.nodes.values()) {
        const reach = node.size / 2 + 420;
        if (Math.abs(node.x - spot.x) < reach && Math.abs(node.z - spot.z) < reach) node.stale = true;
      }
    }
  }

  /**
   * @param x where the camera is
   * @param budget how many patches may be made now; while driving 0, for a little time a frame instead
   * @returns how many are still missing
   */
  update(x: number, y: number, z: number, budget: number) {
    this.tick++;
    for (const node of this.nodes.values()) if (node.mesh) node.mesh.visible = false;
    this.queue = [];
    const rx = Math.floor(x / ROOT_SIZE - 0.5);
    const rz = Math.floor(z / ROOT_SIZE - 0.5);
    for (let iz = rz - 1; iz <= rz + 2; iz++) {
      for (let ix = rx - 1; ix <= rx + 2; ix++) this.visit(ROOT_SIZE, ix, iz, x, y, z);
    }
    const urgency = (node: Node) => (node.mesh ? 1 : 0) * 3 + Math.hypot(node.x - x, node.z - z) / node.size;
    this.queue.sort((a, b) => urgency(a) - urgency(b));
    if (budget) {
      this.job = null;
      for (let i = 0; i < Math.min(budget, this.queue.length); i++) this.shape(this.begin(this.queue[i]), Infinity);
    } else {
      // A patch takes a few thousandths of a second, which one would feel: so it is made a few rows at a time
      const until = performance.now() + (this.queue.length > 8 ? 3 : 1.2);
      const next = this.queue[Symbol.iterator]();
      do {
        if (!this.job) {
          let { value } = next.next();
          while (value?.mesh && !value.stale) ({ value } = next.next());
          if (!value) break;
          this.job = this.begin(value);
        }
        if (this.shape(this.job, until)) this.job = null;
      } while (performance.now() < until);
    }
    if (this.tick % 60 === 0) {
      for (const node of this.nodes.values()) {
        if (this.tick - node.usedAt < 180) continue;
        this.drop(node);
        this.nodes.delete(node.key);
      }
    }
    return this.queue.length - budget;
  }

  /** Shows the finest patches that are ready. */
  private visit(size: number, ix: number, iz: number, x: number, y: number, z: number): boolean {
    const node = this.node(size, ix, iz);
    if (!node.mesh || node.stale) this.queue.push(node);
    const dx = Math.max(0, Math.abs(node.x - x) - size / 2);
    const dz = Math.max(0, Math.abs(node.z - z) - size / 2);
    const dy = Math.max(0, y - node.maxY, node.minY - y);
    const close = Math.hypot(dx, dy, dz) < size * this.detail * (size > 1024 ? 1.6 : 1);
    if (close && size > SMALLEST) {
      const half = size / 2;
      let ready = true;
      const before = new Set<Node>();
      for (let k = 0; k < 4; k++) {
        const child = this.node(half, ix * 2 + (k & 1), iz * 2 + (k >> 1));
        before.add(child);
        if (!child.mesh) ready = false;
      }
      if (ready || !node.mesh) {
        for (let k = 0; k < 4; k++) this.visit(half, ix * 2 + (k & 1), iz * 2 + (k >> 1), x, y, z);
        return ready;
      }
      for (const child of before) if (!child.mesh) this.queue.push(child);
    }
    if (node.mesh) node.mesh.visible = true;
    return !!node.mesh;
  }

  private begin(node: Node): Job {
    // It may be asked for again while it is being made
    node.stale = false;
    return { node, samples: this.land.near(node.x, node.z, node.size * 0.71), row: 0, minY: Infinity, maxY: -Infinity, geometry: null, below: new Set(), above: new Set() };
  }

  /** The corners of a patch's triangles, but for those across the mouth of a tunnel. */
  private open({ below, above }: Job) {
    const all = this.index.array, kept: number[] = [];
    for (let i = 0; i < all.length; i += 3) {
      const corners = [all[i], all[i + 1], all[i + 2]];
      if (!corners.some((v) => below.has(v)) || !corners.some((v) => above.has(v))) kept.push(...corners);
    }
    return new BufferAttribute(new Uint16Array(kept), 1);
  }

  /** Works on a patch until it is done, or the time is up. Gives whether it is done. */
  private shape(job: Job, until: number) {
    const { node, samples } = job;
    // Nobody wants it any more
    if (this.nodes.get(node.key) !== node) return true;
    const { size } = node;
    const cell = size / CELLS;
    const x0 = node.x - size / 2;
    const z0 = node.z - size / 2;
    const count = SIDE * SIDE + SIDE * 4;
    const geometry = job.geometry ??= node.mesh?.geometry ?? new BufferGeometry();
    if (!geometry.index) {
      geometry.setIndex(this.index);
      for (const [name, width] of [['position', 3], ['normal', 3], ['color', 3], ['aGround', 4]] as const) {
        geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * width), width));
      }
    }
    const positions = geometry.getAttribute('position').array as Float32Array;
    const normals = geometry.getAttribute('normal').array as Float32Array;
    const colors = geometry.getAttribute('color').array as Float32Array;
    const grounds = geometry.getAttribute('aGround').array as Float32Array;
    const { ground } = this;
    const margin = Math.max(0, cell - 4) * 0.7 + 1.5;
    const wide = SIDE + 2;
    let { minY, maxY } = job;
    for (let j = job.row; j < wide; j++) {
      if (j > job.row && performance.now() > until) {
        Object.assign(job, { row: j, minY, maxY });
        return false;
      }
      for (let i = 0; i < wide; i++) {
        const x = x0 + (i - 1) * cell;
        const z = z0 + (j - 1) * cell;
        this.land.ground(x, z, samples, margin, ground);
        heights[j * wide + i] = ground.height;
        if (i === 0 || j === 0 || i === wide - 1 || j === wide - 1) continue;
        const v = (j - 1) * SIDE + i - 1;
        if (ground.bore) (ground.bore === 1 ? job.below : job.above).add(v);
        const y = ground.height;
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        positions[v * 3] = x - node.x;
        positions[v * 3 + 1] = y;
        positions[v * 3 + 2] = z - node.z;
        groundTint(x, z, ground.biome, ground.offRoad, !!this.land.map);
        colors[v * 3] = tint[0];
        colors[v * 3 + 1] = tint[1];
        colors[v * 3 + 2] = tint[2];
        const [, coast, mesa, alpine] = ground.biome;
        const cap = alpine * smoothstep(210, 420, y + noise(x * 0.01, z * 0.01, 7) * 60)
          + ground.biome[0] * smoothstep(330, 520, y + noise(x * 0.01, z * 0.01, 7) * 60);
        const beach = coast * smoothstep(SEA_LEVEL + 6, SEA_LEVEL + 1, y);
        grounds[v * 4] = beach > 0 ? -beach : 0;
        grounds[v * 4 + 1] = cap;
        grounds[v * 4 + 2] = this.land.map ? -(0.25 + 0.75 * smoothstep(0.12, 0.5, ground.urban)) : ground.urban * smoothstep(70, 45, ground.offRoad);
        grounds[v * 4 + 3] = clamp(mesa * 1.0 + coast * 0.35, 0, 1);
      }
    }
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const v = j * SIDE + i;
        const h = (j + 1) * wide + i + 1;
        const nx = heights[h - 1] - heights[h + 1];
        const nz = heights[h - wide] - heights[h + wide];
        const length = Math.hypot(nx, 2 * cell, nz);
        normals[v * 3] = nx / length;
        normals[v * 3 + 1] = (2 * cell) / length;
        normals[v * 3 + 2] = nz / length;
      }
    }
    // Skirts
    const drop = cell * 1.2 + 0.5;
    for (let i = 0; i < SIDE; i++) {
      const sources = [i, CELLS * SIDE + i, i * SIDE, i * SIDE + CELLS];
      for (let side = 0; side < 4; side++) {
        const from = sources[side];
        const to = SIDE * SIDE + side * SIDE + i;
        for (let c = 0; c < 3; c++) {
          positions[to * 3 + c] = positions[from * 3 + c] - (c === 1 ? drop : 0);
          normals[to * 3 + c] = normals[from * 3 + c];
          colors[to * 3 + c] = colors[from * 3 + c];
        }
        for (let c = 0; c < 4; c++) grounds[to * 4 + c] = grounds[from * 4 + c];
      }
    }
    geometry.setIndex(job.below.size && job.above.size ? this.open(job) : this.index);
    for (const name of ['position', 'normal', 'color', 'aGround']) geometry.getAttribute(name).needsUpdate = true;
    node.minY = minY;
    node.maxY = maxY;
    geometry.boundingSphere = new Sphere(new Vector3(0, (minY + maxY) / 2, 0), Math.hypot(size * 0.72, (maxY - minY) / 2 + drop));
    if (!node.mesh) {
      node.mesh = new Mesh(geometry, this.material);
      node.mesh.position.set(node.x, 0, node.z);
      node.mesh.receiveShadow = true;
      node.mesh.castShadow = size <= 256;
      // In the city there are houses enough to throw long shadows
      if (this.land.map) shadowsNearby(node.mesh);
      node.mesh.visible = false;
      this.group.add(node.mesh);
    }
    return true;
  }
}


