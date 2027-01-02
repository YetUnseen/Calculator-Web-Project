import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshDepthMaterial,
  MeshStandardMaterial, OrthographicCamera, RGBADepthPacking, Scene, ShaderMaterial, Sphere, Vector3, WebGLRenderTarget, type Material,
  type Texture, type WebGLRenderer
} from 'three';
import { send } from '../render/buffers';
import { clamp, smoothstep } from '../core/math';
import { LAYERS } from '../render/Mirrors';
import { lit, shared } from '../render/shared';
import type { Tier } from '../render/quality';
import { shadowsNearby } from './detail';
import type { Ground, Land } from './Land';
import { SEA_LEVEL } from './Land';
import type { Strand } from './RoadNetwork';
import { fbm, randomFrom } from './noise';
import { growPlants, paintFoliage, type PlantModel, type PlantName } from './plants';

const CELL = 96;
const PER_CELL = 78;
/** So much room there is at least between the pavement and the middle of a tree. */
const TRUNK = 1;
const REFILL_DISTANCE = 14;
const NEAR_CAPACITY = 420;
const FAR_CAPACITY = 16000;
const GRASS_STRIP = 24;

/** x, y, z, size, turn, model, tint */
const FIELDS = 7;

interface Cell {
  x: number;
  z: number;
  plants: Float32Array;
  usedAt: number;
}

const WIND = /* glsl */`
  attribute vec2 aSway;
  #ifndef USE_COLOR
  #endif
  void sway(inout vec3 p, vec3 at){
    float t=uTime*uWind;
    float gust=sin(t*.9+at.x*.045+at.z*.03)*.6+sin(t*2.3+at.x*.21)*.25;
    p.xz+=vec2(.62,.42)*gust*aSway.x*.55*uWind;
    p+=vec3(sin(t*4.1+p.y*3.+at.x),sin(t*3.3+p.x*4.),cos(t*3.7+p.z*3.+at.z))*.018*aSway.y*uWind;
  }`;

const DITHER = /* glsl */`
  float speckle(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }`;

/** Sunlight that comes through the leaves. */
const LITE_LEAVES = 'if(vLeaf>.5) light+=uSunlight*vec3(1.1,1.2,.5)*(pow(max(dot(normalize(vWorld-cameraPosition),uSunDir),0.),3.)*.3+.06)*(1.-uSnow*.8);';

/** Leaves and bark. `fade` is where the detailed plants give way to pictures. */
function plantMaterial(sheet: Texture, fade: { value: number }) {
  return lit(new MeshStandardMaterial({ map: sheet, vertexColors: true, roughness: 0.82, side: DoubleSide, alphaTest: 0.42 }), {
    key: 'plant',
    uniforms: { uFade: fade },
    vertexPars: `${WIND} varying float vLeaf; varying vec3 vRound;`,
    vertex: `vLeaf=aSway.y;
      #ifdef USE_INSTANCING
        vRound=mat3(instanceMatrix)*normal; sway(transformed,instanceMatrix[3].xyz);
      #else
        vRound=normal; sway(transformed,vec3(0.));
      #endif`,
    fragmentPars: `varying float vLeaf; varying vec3 vRound; uniform float uFade; vec2 gBump, gAt; float gBark; ${DITHER}`,
    color: /* glsl */`
      gBump=vec2(0.); gBark=0.; vec3 P=vWorld+uOrigin; gAt=vec2((P.x+P.z)*.9,P.y*.55);
      #ifdef LITE
      if(vLeaf<.5) diffuseColor.a=1.; else diffuseColor.rgb*=1.15;
      #else
      if(vLeaf<.5){
        diffuseColor.a=1.; vec4 k=relief(BARK,gAt); vec3 kf=finish(BARK,gAt).xyz; gBark=kf.y;
        diffuseColor.rgb*=.4+1.1*k.z; gBump=slope(k)*smoothstep(60.,10.,length(vWorld-cameraPosition)); gOpen=kf.x;
      }
      else diffuseColor.rgb*=1.15;
      #endif
      if(speckle()<smoothstep(uFade-14.,uFade,distance(vWorld,cameraPosition))) discard;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.84,.9),uSnow*smoothstep(-.1,.7,normalize(vRound).y)*.82);
      diffuseColor.rgb*=1.-.2*uWet;`,
    surface: 'if(gBark>0.) roughnessFactor=gBark;',
    normal: 'normal=tilted(normal,gAt,gBump); if(vLeaf>.5) normal=normalize((viewMatrix*vec4(normalize(vRound),0.)).xyz);',
    lit: /* glsl */`
    #if NUM_SUN_LIGHTS > 0
      if(vLeaf>.5){
        // Sunlight that comes through the leaves
        float through=pow(max(dot(normalize(vWorld-cameraPosition),uSunDir),0.),3.)*.55+.12;
        reflectedLight.directDiffuse+=sunLights[0].color*diffuseColor.rgb*vec3(1.1,1.2,.5)*through*.22*(1.-uSnow*.8);
      }
    #endif`,
    liteFacing: 'if(vLeaf>.5) N=normalize(vRound);',
    liteLit: LITE_LEAVES,
    lampDiffuse: 1
  });
}

const far = /* glsl */`attribute vec4 aPicture; attribute vec3 aTint; varying vec3 vTint; varying vec2 vPicture; varying vec2 vCard; varying float vSize;`;

/** Pictures of plants for the distance, always turned to the camera. */
function pictureMaterial(atlas: Texture, fade: { value: number }, columns: number) {
  return lit(new MeshStandardMaterial({ roughness: 0.95, side: DoubleSide }), {
    key: 'plant-picture',
    uniforms: { uFade: fade, tAtlas: { value: atlas } },
    vertexPars: far,
    vertex: /* glsl */`
      {
        vec3 at=instanceMatrix[3].xyz; vec3 toEye=cameraPosition-(modelMatrix*vec4(at,1.)).xyz;
        vec2 f=normalize(toEye.xz+vec2(1e-4)); vec3 side=vec3(f.y,0.,-f.x);
        vCard=position.xy; vTint=aTint; vPicture=vec2((aPicture.x+position.x+.5)/${columns.toFixed(1)},position.y);
        transformed=side*position.x*aPicture.y+vec3(0.,position.y*aPicture.z,0.);
        objectNormal=vec3(f.x,.35,f.y); vSize=aPicture.z;
      }`,
    fragmentPars: `uniform sampler2D tAtlas; uniform float uFade; varying vec3 vTint; varying vec2 vPicture; varying vec2 vCard; varying float vSize; vec3 gRound; ${DITHER}`,
    color: /* glsl */`
      {
        vec4 t=texture2D(tAtlas,vPicture); if(t.a<.38) discard;
        if(speckle()>=smoothstep(uFade-14.,uFade,distance(vWorld,cameraPosition))) discard;
        diffuseColor.rgb=t.rgb/max(t.a,.05)*vTint; diffuseColor.rgb*=.55+t.g*2.4;
        vec3 toEye=normalize(vec3(cameraPosition.x-vWorld.x,0.,cameraPosition.z-vWorld.z)); vec3 side=vec3(toEye.z,0.,-toEye.x);
        float x=vCard.x*1.7, y=(vCard.y-.45)*1.5; gRound=normalize(side*x+vec3(0.,y+.25,0.)+toEye*sqrt(max(.08,1.-x*x-y*y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.84,.9),uSnow*smoothstep(-.1,.8,gRound.y+t.g)*.7);
        diffuseColor.rgb*=1.-.2*uWet;
      }`,
    normal: 'normal=normalize((viewMatrix*vec4(gRound,0.)).xyz);',
    lit: /* glsl */`
    #if NUM_SUN_LIGHTS > 0
      // The far side of a crown lies in its own shade
      reflectedLight.directDiffuse*=smoothstep(-.35,.6,dot(gRound,uSunDir));
      float through=pow(max(dot(normalize(vWorld-cameraPosition),uSunDir),0.),3.)*.4+.06;
      reflectedLight.directDiffuse+=sunLights[0].color*diffuseColor.rgb*vec3(1.1,1.2,.5)*through*.2*(1.-uSnow*.8);
    #endif`,
    liteFacing: 'N=gRound; const float vLeaf=1.;',
    liteLit: LITE_LEAVES,
    lamps: false
  });
}

/** Which plants grow in each biome, and how likely each is. */
const GROWTH: { name: PlantName; share: number; size: [number, number]; tint: [number, number, number] }[][] = [
  [
    { name: 'oak', share: 0.5, size: [0.75, 1.3], tint: [1, 1, 1] },
    { name: 'birch', share: 0.2, size: [0.75, 1.15], tint: [1.05, 1.02, 0.9] },
    { name: 'cypress', share: 0.04, size: [0.8, 1.2], tint: [1, 1, 1] },
    { name: 'shrub', share: 0.22, size: [0.7, 1.7], tint: [0.95, 1, 0.8] },
    { name: 'rock', share: 0.04, size: [0.3, 1.1], tint: [1, 1, 1] }
  ],
  [
    { name: 'pine', share: 0.3, size: [0.6, 1], tint: [1.1, 1.05, 0.9] },
    { name: 'cypress', share: 0.2, size: [0.7, 1.2], tint: [1, 1, 0.9] },
    { name: 'palm', share: 0.12, size: [0.75, 1.1], tint: [1, 1, 1] },
    { name: 'shrub', share: 0.3, size: [0.7, 1.6], tint: [1.15, 1, 0.62] },
    { name: 'rock', share: 0.08, size: [0.4, 1.8], tint: [1.25, 1.1, 0.9] }
  ],
  [
    { name: 'cactus', share: 0.14, size: [0.55, 1.15], tint: [1, 1, 1] },
    { name: 'shrub', share: 0.62, size: [0.5, 1.2], tint: [1.3, 1, 0.62] },
    { name: 'rock', share: 0.24, size: [0.3, 2.4], tint: [1.75, 0.8, 0.42] }
  ],
  [
    { name: 'spruce', share: 0.68, size: [0.6, 1.35], tint: [1, 1, 1] },
    { name: 'pine', share: 0.16, size: [0.7, 1.15], tint: [0.95, 1, 1] },
    { name: 'birch', share: 0.05, size: [0.6, 0.95], tint: [1.15, 0.95, 0.6] },
    { name: 'rock', share: 0.11, size: [0.4, 2], tint: [0.95, 0.97, 1] }
  ]
];
const DENSITY = [0.62, 0.42, 0.34, 1];

export interface FixedPlant {
  x: number;
  y: number;
  z: number;
  name: PlantName;
  size: number;
}

/** Trees, bushes, rocks and grass: detailed near the camera, pictures further away. */
export class Forest {
  readonly group = new Group();
  private readonly models: PlantModel[];
  private readonly byName = new Map<PlantName, number[]>();
  private readonly near: InstancedMesh[] = [];
  private readonly pictures: InstancedMesh;
  private readonly pictureInfo: InstancedBufferAttribute;
  private readonly pictureTint: InstancedBufferAttribute;
  private readonly cells = new Map<string, Cell>();
  private readonly fixed = new Map<unknown, FixedPlant[]>();
  private readonly fade = { value: 120 };
  private readonly filledAt = new Vector3(1e9, 0, 0);
  private readonly ground: Ground = { height: 0, offRoad: 0, biome: [0, 0, 0, 0], urban: 0, d: 0, s: 0 };
  private grass: Mesh<InstancedBufferGeometry> | null = null;
  private readonly sheet: Texture;
  private readonly strips = new Map<string, Float32Array>();
  /** The strip of grass being sown, a few tufts a frame. */
  private sowing: Sowing | null = null;
  /** What the places of the tufts are counted from, and where the player was last. */
  private readonly grassAt = new Vector3();
  private sownAt = Infinity;
  private tick = 0;
  private dirty = false;

  constructor(renderer: WebGLRenderer, private readonly land: Land, private tier: Tier) {
    const sheet = this.sheet = paintFoliage(tier.surfaceSize >= 512 ? 512 : 256);
    this.models = growPlants();
    this.models.forEach(({ name }, i) => this.byName.set(name, [...(this.byName.get(name) ?? []), i]));
    this.fade.value = 60 + 80 * tier.trees;
    const material = plantMaterial(sheet, this.fade);
    const depth = depthMaterial(sheet);
    for (const model of this.models) {
      const mesh = new InstancedMesh(model.geometry, material, NEAR_CAPACITY);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(NEAR_CAPACITY * 3).fill(1), 3);
      mesh.customDepthMaterial = depth;
      mesh.castShadow = true;
      shadowsNearby(mesh);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.near.push(mesh);
      this.group.add(mesh);
    }

    const atlas = this.takePictures(renderer, sheet);
    const card = new BufferGeometry();
    card.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    card.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    card.setIndex([0, 1, 2, 0, 2, 3]);
    this.pictureInfo = new InstancedBufferAttribute(new Float32Array(FAR_CAPACITY * 4), 4);
    this.pictureTint = new InstancedBufferAttribute(new Float32Array(FAR_CAPACITY * 3), 3);
    card.setAttribute('aPicture', this.pictureInfo);
    card.setAttribute('aTint', this.pictureTint);
    card.boundingSphere = new Sphere(new Vector3(), 1e5);
    this.pictures = new InstancedMesh(card, pictureMaterial(atlas, this.fade, this.models.length), FAR_CAPACITY);
    this.pictures.frustumCulled = false;
    this.pictures.receiveShadow = true;
    this.pictures.count = 0;
    this.group.add(this.pictures);

    this.sow();
  }

  private sow() {
    const { tier, grass } = this;
    if (grass) {
      grass.removeFromParent();
      grass.geometry.dispose();
      (grass.material as Material).dispose();
      this.grass = null;
    }
    this.strips.clear();
    this.sowing = null;
    if (tier.grass === 0) return;
    const mesh = this.grass = new Mesh(tuft(tier.grass), grassMaterial(this.sheet));
    // Too small to be seen in a mirror
    mesh.layers.set(LAYERS.straight);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  setTier(tier: Tier) {
    const denser = tier.trees !== this.tier.trees;
    this.tier = tier;
    this.fade.value = 60 + 80 * tier.trees;
    this.sow();
    if (denser) this.cells.clear();
    this.filledAt.x = 1e9;
  }

  /** Photographs every plant from the side. */
  private takePictures(renderer: WebGLRenderer, sheet: Texture) {
    const count = this.models.length;
    const height = this.tier.surfaceSize >= 512 ? 512 : 256;
    const width = height / 2;
    const target = new WebGLRenderTarget(width * count, height, {
      generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4
    });
    const material = new ShaderMaterial({
      side: DoubleSide,
      uniforms: { tSheet: { value: sheet } },
      vertexShader: 'attribute vec2 aSway; attribute vec3 color; varying vec2 vUv; varying vec3 vC; varying vec3 vN; varying float vLeaf; void main(){ vUv=uv; vC=color; vN=normal; vLeaf=aSway.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tSheet; varying vec2 vUv; varying vec3 vC; varying vec3 vN; varying float vLeaf;
        void main(){ vec4 t=vLeaf>.5?texture2D(tSheet,vUv):vec4(1.); if(t.a<.42) discard;
          gl_FragColor=vec4(t.rgb*vC*(.8+.3*max(normalize(vN).y,0.)),1.); }`
    });
    const scene = new Scene();
    scene.add(new AmbientLight());
    const camera = new OrthographicCamera(-0.5, 0.5, 1, 0, 0.1, 200);
    const before = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.clear();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    this.models.forEach((model, i) => {
      const mesh = new Mesh(model.geometry, material);
      scene.add(mesh);
      Object.assign(camera, { left: -model.width / 2, right: model.width / 2, bottom: 0, top: model.height });
      camera.position.set(0, 0, 100);
      camera.updateProjectionMatrix();
      target.viewport.set(i * width, 0, width, height);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      scene.remove(mesh);
    });
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;
    material.dispose();
    return target.texture;
  }

  reset() {
    this.cells.clear();
    this.fixed.clear();
    this.strips.clear();
    this.sowing = null;
    this.sownAt = Infinity;
    this.filledAt.x = 1e9;
  }

  /** Trees somebody planted, for as long as `owner` stands. Whoever plants looks at their own road only, and another may lie there too. */
  plant(owner: unknown, plants: FixedPlant[] | null) {
    if (plants) this.fixed.set(owner, this.besideRoads(plants));
    else this.fixed.delete(owner);
    this.dirty = true;
  }

  private besideRoads(plants: FixedPlant[]) {
    return plants.filter(({ x, y, z }) => !this.land.paved(x, y, z, TRUNK));
  }

  markStale(changes: { x: number; z: number }[]) {
    // Where a road has been added, trees may have been standing already
    for (const [owner, plants] of this.fixed) {
      if (plants.length && changes.some(({ x, z }) => Math.abs(plants[0].x - x) < 400 && Math.abs(plants[0].z - z) < 400)) this.fixed.set(owner, this.besideRoads(plants));
    }
    for (const { x, z } of changes) {
      for (const [key, cell] of this.cells) {
        if (Math.abs(cell.x - x) < 170 && Math.abs(cell.z - z) < 170) this.cells.delete(key);
      }
    }
  }

  private grow(ix: number, iz: number): Cell {
    const random = randomFrom(ix * 73856093 ^ iz * 19349663);
    const { land, ground } = this;
    const x0 = ix * CELL, z0 = iz * CELL;
    const samples = land.near(x0 + CELL / 2, z0 + CELL / 2, CELL * 0.71);
    const out: number[] = [];
    const slope: Ground = { height: 0, offRoad: 0, biome: [0, 0, 0, 0], urban: 0, d: 0, s: 0 };
    for (let k = 0; k < PER_CELL; k++) {
      const x = x0 + random() * CELL, z = z0 + random() * CELL;
      const pick = random(), chance = random(), sizeAt = random(), turn = random() * 6.28;
      if (random() > this.tier.trees) continue;
      land.ground(x, z, samples, 0, ground);
      const { biome, offRoad, height, urban } = ground;
      if (offRoad < 11 || height < SEA_LEVEL + 2 || (!land.map && urban > 0.05 && offRoad < 130)) continue;
      if (land.map && (chance > land.map.trees(x, z) * 0.9 + 0.035 || land.map.occupied(x, z, ground.s, 1.2))) continue;
      if (land.map && (ground.offBridge! < 8 || land.map.onStreet(x, z, ground.s, 1.6))) continue;
      let kind = 0;
      for (let b = 1, r = random() - biome[0]; b < 4 && r > 0; b++) {
        kind = b;
        r -= biome[b];
      }
      const woods = fbm(x * 0.0062, z * 0.0062, 3, 91) + 0.5;
      const density = DENSITY[kind] * smoothstep(0.3, 0.68, woods + (kind === 3 ? 0.22 : 0)) + 0.1;
      if (!land.map && chance > density * (kind === 2 ? 1 : smoothstep(9, 30, offRoad) * 0.75 + 0.25)) continue;
      land.ground(x + 2, z + 2, samples, 0, slope);
      const steep = Math.abs(slope.height - height) / 2.8;
      if (steep > 0.75 || height > 330) continue;
      let r = pick;
      const list = GROWTH[kind];
      const choice = list.find(({ share }) => (r -= share) < 0) ?? list[0];
      if (offRoad < 14 && !['shrub', 'rock'].includes(choice.name)) continue;
      const models = this.byName.get(choice.name)!;
      const [low, high] = choice.size;
      const shade = 0.82 + random() * 0.36;
      out.push(x, height - 0.15, z, low + (high - low) * sizeAt * sizeAt, turn, models[Math.floor(random() * models.length)], kind * 10 + shade);
    }
    return { x: x0 + CELL / 2, z: z0 + CELL / 2, plants: new Float32Array(out), usedAt: this.tick };
  }

  /**
   * @param at the camera's place in the world, not the scene
   * @returns whether cells are still missing
   */
  update(at: Vector3, strand: Strand, playerS: number, budget: number) {
    this.tick++;
    const { cells, tier } = this;
    const reach = Math.ceil(tier.treeDistance / CELL);
    const cx = Math.floor(at.x / CELL), cz = Math.floor(at.z / CELL);
    let missing = 0;
    const wanted: { ix: number; iz: number; far: number }[] = [];
    for (let iz = cz - reach; iz <= cz + reach; iz++) {
      for (let ix = cx - reach; ix <= cx + reach; ix++) {
        const distance = Math.hypot(ix - cx, iz - cz);
        if (distance > reach) continue;
        const cell = cells.get(`${ix},${iz}`);
        if (cell) cell.usedAt = this.tick;
        else wanted.push({ ix, iz, far: distance });
      }
    }
    wanted.sort((a, b) => a.far - b.far);
    missing = wanted.length;
    for (const { ix, iz } of wanted.slice(0, budget)) {
      cells.set(`${ix},${iz}`, this.grow(ix, iz));
      missing--;
      this.dirty = true;
    }
    if (this.tick % 120 === 0) {
      for (const [key, cell] of cells) if (this.tick - cell.usedAt > 240) cells.delete(key);
    }
    const moved = Math.hypot(at.x - this.filledAt.x, at.z - this.filledAt.z);
    if (moved > REFILL_DISTANCE || (this.dirty && moved > 2) || this.filledAt.x > 1e8) {
      this.filledAt.copy(at);
      this.dirty = false;
      this.fill(at);
    }
    if (this.grass && this.growGrass(this.grass, strand, playerS)) missing++;
    return missing > 0;
  }

  private fill(at: Vector3) {
    const { near, models, pictures, pictureInfo, pictureTint, group } = this;
    // Instances are kept relative to the group, which moves along with the camera
    group.position.set(Math.round(at.x), 0, Math.round(at.z));
    const { x: ox, z: oz } = group.position;
    const counts = new Array<number>(models.length).fill(0);
    let pictured = 0;
    const nearLimit = this.fade.value + REFILL_DISTANCE;
    const farLimit = this.tier.treeDistance;
    const put = (x: number, y: number, z: number, size: number, turn: number, model: number, r: number, g: number, b: number) => {
      const distance = Math.hypot(x - at.x, z - at.z);
      const small = models[model].height < 2 ? 0.45 : 1;
      if (distance > farLimit * small) return;
      if (distance < nearLimit && counts[model] < NEAR_CAPACITY) {
        const i = counts[model]++;
        const c = Math.cos(turn) * size, s = Math.sin(turn) * size;
        const e = near[model].instanceMatrix.array;
        const o = i * 16;
        e[o] = c; e[o + 1] = 0; e[o + 2] = -s; e[o + 3] = 0;
        e[o + 4] = 0; e[o + 5] = size; e[o + 6] = 0; e[o + 7] = 0;
        e[o + 8] = s; e[o + 9] = 0; e[o + 10] = c; e[o + 11] = 0;
        e[o + 12] = x - ox; e[o + 13] = y; e[o + 14] = z - oz; e[o + 15] = 1;
        const color = near[model].instanceColor!.array;
        color[i * 3] = r; color[i * 3 + 1] = g; color[i * 3 + 2] = b;
      }
      if (distance > this.fade.value - 14 - REFILL_DISTANCE && pictured < FAR_CAPACITY) {
        const i = pictured++;
        const e = pictures.instanceMatrix.array;
        const o = i * 16;
        e[o] = 1; e[o + 5] = 1; e[o + 10] = 1; e[o + 15] = 1;
        e[o + 12] = x - ox; e[o + 13] = y; e[o + 14] = z - oz;
        pictureInfo.setXYZW(i, model, models[model].width * size, models[model].height * size, 0);
        pictureTint.setXYZ(i, r, g, b);
      }
    };
    for (const { plants } of this.cells.values()) {
      for (let i = 0; i < plants.length; i += FIELDS) {
        const code = plants[i + 6];
        const kind = Math.floor(code / 10);
        const shade = code - kind * 10;
        const name = models[plants[i + 5]].name;
        const tint = GROWTH[kind].find((entry) => entry.name === name)!.tint;
        put(plants[i], plants[i + 1], plants[i + 2], plants[i + 3], plants[i + 4], plants[i + 5],
          tint[0] * shade, tint[1] * shade, tint[2] * shade);
      }
    }
    for (const list of this.fixed.values()) {
      for (const { x, y, z, name, size } of list) {
        const options = this.byName.get(name)!;
        const pick = Math.abs(Math.floor(x * 7.3 + z * 3.1));
        if ((pick % 101) / 101 > this.tier.trees + 0.2) continue;
        const shade = 0.84 + ((pick % 37) / 37) * 0.32, warm = ((pick % 23) / 23 - 0.5) * 0.14;
        put(x, y, z, size, pick % 6.28, options[pick % options.length], shade * (1 + warm), shade, shade * (1 - warm));
      }
    }
    near.forEach((mesh, i) => {
      mesh.count = counts[i];
      mesh.visible = counts[i] > 0;
      if (!counts[i]) return;
      send(mesh.instanceMatrix, counts[i]);
      send(mesh.instanceColor!, counts[i]);
    });
    pictures.count = pictured;
    for (const attribute of [pictures.instanceMatrix, pictureInfo, pictureTint]) send(attribute, pictured);
  }

  /**
   * Grass on both sides of the road, in strips that are worked out once: a few tufts a frame, well before the strip comes near.
   * @returns whether some is still missing
   */
  private growGrass(mesh: Mesh<InstancedBufferGeometry>, strand: Strand, playerS: number) {
    const moved = Math.abs(playerS - this.sownAt);
    this.sownAt = playerS;
    // Strips at most `GRASS_REACH` away, and the next one in the direction of travel
    const middle = Math.floor((playerS + 26) / GRASS_STRIP), first = middle - GRASS_REACH, last = middle + GRASS_REACH + 1;
    const perStrip = Math.floor(this.tier.grass / (last - first + 1));
    let changed = false, missing = 0;
    for (const key of this.strips.keys()) {
      const [from, k] = key.split('/');
      if (from === `${strand.from}` && Number(k) >= first && Number(k) <= last) continue;
      this.strips.delete(key);
      changed = true;
    }
    // At a jump everything at once
    let work = moved > GRASS_STRIP ? Infinity : clamp((perStrip * moved * 1.7) / GRASS_STRIP, 40, 400);
    for (let k = first; k <= last; k++) {
      const key = `${strand.from}/${k}`;
      if (this.strips.has(key)) continue;
      if (work <= 0) { missing++; continue; }
      if (this.sowing?.key !== key) this.sowing = this.startStrip(strand, k, key, perStrip);
      work -= this.sowSome(strand, this.sowing, work);
      if (this.sowing.left) { missing++; continue; }
      this.strips.set(key, new Float32Array(this.sowing.out));
      this.sowing = null;
      changed = true;
    }
    if (changed) {
      const { geometry } = mesh, tufts = (geometry.getAttribute('aTuft') as InterleavedBufferAttribute).data, array = tufts.array as Float32Array;
      this.grassAt.set(Math.round(this.filledAt.x), 0, Math.round(this.filledAt.z));
      let at = 0;
      for (const strip of this.strips.values()) {
        if (at + strip.length > array.length) break;
        array.set(strip, at);
        for (let i = at; i < at + strip.length; i += TUFT) { array[i] -= this.grassAt.x; array[i + 2] -= this.grassAt.z; }
        at += strip.length;
      }
      geometry.instanceCount = at / TUFT;
      mesh.visible = at > 0;
      send(tufts, at / TUFT);
    }
    mesh.position.copy(this.grassAt).sub(this.group.position);
    return missing > 0;
  }

  private startStrip(strand: Strand, k: number, key: string, count: number): Sowing {
    const middle = strand.point((k + 0.5) * GRASS_STRIP, 0, 0, new Vector3());
    return { key, s0: k * GRASS_STRIP, left: count, random: randomFrom(k * 7919 + 13), samples: this.land.near(middle.x, middle.z, -640), out: [] };
  }

  /** Sows up to `most` more tufts of a strip, and says how many it tried. */
  private sowSome(strand: Strand, sowing: Sowing, most: number) {
    const { s0, random, samples, out } = sowing, p = SPOT, tried = Math.min(sowing.left, Math.ceil(most));
    sowing.left -= tried;
    for (let i = 0; i < tried; i++) {
      const s = s0 + random() * GRASS_STRIP;
      const row = strand.row(s);
      const right = random() < 0.62;
      const out1 = 1.3 + random() * random() * 21;
      if (row.urban > 0 || row.tunnel || row.bridge || (right ? !row.railRight : !row.railLeft && !row.opposing)) continue;
      const d = right ? row.right + out1 : (row.opposing ? -25.9 : row.left) - out1;
      strand.point(s, d, 0, p);
      this.land.ground(p.x, p.z, samples, 0, this.ground);
      const { biome, height, offRoad } = this.ground;
      if (offRoad < 1 || out1 < (right ? Math.max(row.openRight, row.platform) : row.openLeft) + 0.4 || this.land.map?.onStreet(p.x, p.z, s, 0.4)) continue;
      const verge = out1 < 3 ? -0.05 - (out1 - 0.9) * 0.129 : -0.32 - (out1 - 3) * 0.347;
      const y = Math.max(height, p.y + verge);
      const kind = biome[2] > 0.5 ? 2 : biome[1] > 0.5 ? 1 : biome[3] > 0.5 ? 3 : 0;
      if (kind === 2 && random() < 0.72) continue;
      const size = 0.45 + random() * 0.5, turn = random() * 6.28, high = (0.26 + random() * 0.4) * clamp(0.5 + out1 * 0.12, 0.5, 1.25);
      const shade = 0.75 + random() * 0.5, [r, g, b] = GRASS_TINTS[kind];
      out.push(p.x, y - 0.03, p.z, turn, size, high, r * shade, g * shade, b * shade);
    }
    return tried;
  }
}

/** Numbers that describe a tuft: its place, how far it is turned, how wide and high it is, and its colour. */
const TUFT = 9;
/** How many strips of grass there are on both sides of the one where the player is. */
const GRASS_REACH = 3;
const SPOT = new Vector3();

interface Sowing {
  key: string;
  s0: number;
  /** Tufts still to try. */
  left: number;
  random: () => number;
  samples: ReturnType<Land['near']>;
  out: number[];
}

const GRASS_TINTS = [[0.66, 0.68, 0.42], [1.15, 0.84, 0.5], [1.3, 0.82, 0.5], [0.52, 0.58, 0.42]];

/** Two crossed cards of grass, one metre high, and room for so many of them. */
function tuft(most: number) {
  const geometry = new InstancedBufferGeometry();
  const position: number[] = [], normal: number[] = [], uv: number[] = [], sway: number[] = [], index: number[] = [];
  for (let k = 0; k < 2; k++) {
    const turn = (k * Math.PI) / 2 + 0.3;
    const x = Math.cos(turn) * 0.6, z = Math.sin(turn) * 0.6;
    const at = position.length / 3;
    for (const [side, up] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      position.push(x * side, up, z * side);
      normal.push(0, 1, 0);
      uv.push(0.504 + ((side + 1) / 2) * 0.492, 0.504 + (1 - up) * 0.492);
      sway.push(up * 0.55, 1);
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('aSway', new BufferAttribute(new Float32Array(sway), 2));
  geometry.setIndex(index);
  const tufts = new InstancedInterleavedBuffer(new Float32Array(most * TUFT), TUFT);
  tufts.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aTuft', new InterleavedBufferAttribute(tufts, 4, 0));
  geometry.setAttribute('aSize', new InterleavedBufferAttribute(tufts, 2, 4));
  geometry.setAttribute('aTint', new InterleavedBufferAttribute(tufts, 3, 6));
  geometry.instanceCount = 0;
  geometry.boundingSphere = new Sphere(new Vector3(), 1e4);
  return geometry;
}

function grassMaterial(sheet: Texture) {
  return lit(new MeshStandardMaterial({ map: sheet, roughness: 0.9, side: DoubleSide, alphaTest: 0.34 }), {
    key: 'grass',
    vertexPars: `${WIND} attribute vec4 aTuft; attribute vec2 aSize; attribute vec3 aTint; varying float vTip; varying vec3 vTint;`,
    vertex: `vTip=position.y; vTint=aTint;
      {
        float away=distance((modelMatrix*vec4(aTuft.xyz,1.)).xyz,cameraPosition);
        transformed*=1.-smoothstep(55.,88.,away); sway(transformed,aTuft.xyz);
        float c=cos(aTuft.w)*aSize.x, s=sin(aTuft.w)*aSize.x;
        transformed=aTuft.xyz+vec3(c*transformed.x+s*transformed.z,aSize.y*transformed.y,c*transformed.z-s*transformed.x);
      }`,
    fragmentPars: 'varying float vTip; varying vec3 vTint;',
    color: `diffuseColor.rgb*=vTint*(.42+.75*vTip); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.84,.9),uSnow*(.35+.6*vTip)); diffuseColor.rgb*=1.-.2*uWet;`,
    normal: 'normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);',
    liteFacing: 'N=vec3(0.,1.,0.);'
  });
}

/** Shadows with the shape of the leaves. */
function depthMaterial(sheet: Texture) {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: sheet, alphaTest: 0.42, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: shared.uTime, uWind: shared.uWind });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uWind; varying float vLeaf; ${WIND}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeaf=aSway.y;
        #ifdef USE_INSTANCING
          sway(transformed,instanceMatrix[3].xyz);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLeaf;')
      .replace('#include <alphatest_fragment>', 'if(vLeaf>.5&&diffuseColor.a<alphaTest) discard;');
  };
  material.customProgramCacheKey = () => 'plant-depth';
  return material;
}

