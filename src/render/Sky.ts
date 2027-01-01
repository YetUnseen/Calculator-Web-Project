import {
  BackSide, BufferAttribute, BufferGeometry, Color, Data3DTexture, HalfFloatType, LinearFilter, Mesh, PMREMGenerator,
  RedFormat, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Texture, type WebGLRenderer
} from 'three';
import { LOOKS, sunDirection, type Look } from '../world/looks';
import { drawQuad, quadMaterial } from './bake';
import { SKY_GLSL } from './glsl';
import { isLite, readAmbient } from './lite';
import { ORDER, shared } from './shared';

const NOISE_SIZE = 48;

/** Soft billows that repeat, for clouds: a sum of inverted cell distances. */
function billowTexture() {
  const n = NOISE_SIZE;
  const data = new Uint8Array(n * n * n);
  const sum = new Float32Array(n * n * n);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const [cells, weight] of [[4, 0.55], [8, 0.3], [16, 0.15]]) {
    const points = new Float32Array(cells ** 3 * 3).map(random);
    const step = cells / n;
    for (let z = 0, at = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++, at++) {
          const px = x * step, py = y * step, pz = z * step;
          const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
          let nearest = 9;
          for (let c = 0; c < 27; c++) {
            const cx = ix + (c % 3) - 1, cy = iy + (Math.floor(c / 3) % 3) - 1, cz = iz + Math.floor(c / 9) - 1;
            const id = (((cz + cells) % cells) * cells + ((cy + cells) % cells)) * cells + ((cx + cells) % cells);
            const dx = cx + points[id * 3] - px, dy = cy + points[id * 3 + 1] - py, dz = cz + points[id * 3 + 2] - pz;
            nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
          }
          sum[at] += (1 - Math.min(1, Math.sqrt(nearest))) * weight;
        }
      }
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, sum[i] * 300);
  const texture = new Data3DTexture(data, n, n, n);
  texture.format = RedFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Where the clouds hang, in metres above the ground. */
const CLOUD_LOW = 1350, CLOUD_HIGH = 3300;
/** Height at which the clouds are taken to be when the picture of them is shifted. */
const CLOUD_MIDDLE = 1800;
/** Metres a second. */
const WIND = [9, 5] as const;
/** Width of the piece of land whose cloud shadows are known, and of the picture of them. */
const SHADE_SIZE = 16000, SHADE_PIXELS = 256;

const CLOUD_SHAPE = /* glsl */`
precision highp sampler3D;
uniform sampler3D uBillow;
uniform vec4 uCover; // cover, density, seed, slow change
uniform vec2 uFrom; // where in the clouds the eye is
const float LOW=${CLOUD_LOW.toFixed(1)}, HIGH=${CLOUD_HIGH.toFixed(1)};
/** How thick the cloud is at a place, from 0 to 1. Heaps with flat undersides that boil slowly. */
float shape(vec3 p, bool fine){
  float h=(p.y-LOW)/(HIGH-LOW);
  if(h<0.||h>1.) return 0.;
  vec3 q=vec3(p.x+uFrom.x,p.y,p.z+uFrom.y)*.00011; q.xz+=uCover.z; q.y+=uCover.w;
  float big=texture(uBillow,q).r;
  float wide=texture(uBillow,q*.27+.3).r;
  float body=big*.62+wide*.6;
  float cover=mix(.86,.3,uCover.x);
  float round=smoothstep(0.,.1,h)*(1.-smoothstep(.2,1.,h)*.6);
  float d=(body-cover)*round*2.6-smoothstep(.45,1.,h)*.25;
  if(fine&&d>-.3){
    float f=texture(uBillow,q*5.3+vec3(0.,uCover.w*3.,0.)).r*.52+texture(uBillow,q*12.7).r*.3+texture(uBillow,q*29.).r*.18;
    // Billows on top, torn wisps underneath
    d-=mix(f*.7,1.-f,smoothstep(.02,.22,h))*.46*(1.-.35*clamp(d,0.,1.));
  }
  return clamp(d,0.,1.);
}`;

/**
 * Marches through the clouds and draws them as a picture of the sky above the horizon: turn across,
 * height up (squared, for detail near the horizon).
 */
const CLOUD_FRAGMENT = /* glsl */`
uniform vec3 uLight, uShade; uniform float uJitter;
${SKY_GLSL}
${CLOUD_SHAPE}
void main(){
  float turn=vUv.x*6.2831853, up=vUv.y*vUv.y;
  float flat1=sqrt(max(1.-up*up,0.));
  vec3 d=vec3(sin(turn)*flat1,up,-cos(turn)*flat1);
  vec3 light=vec3(0.); float through=1.;
  if(up>.012){
    float from=LOW/up, to=min(HIGH/up,from+9000.);
    float stride=(to-from)/float(STEPS);
    float t=from+stride*fract(hash12(gl_FragCoord.xy)+uJitter);
    float mu=dot(d,uSunDir);
    float phase=.55+.8*pow(max(mu,0.),5.)+1.1*pow(max(mu,0.),40.);
    vec3 toward=normalize(uSunDir+vec3(0.,.12,0.));
    for(int i=0;i<STEPS;i++){
      vec3 p=d*t; float s=shape(p,true);
      if(s>.004){
        float shade=0.;
        for(int j=1;j<=LIGHT_STEPS;j++) shade+=shape(p+toward*(70.*float(j)*float(j)),j<3)*(.4+.3*float(j));
        float h=(p.y-LOW)/(HIGH-LOW);
        // Light that has bounced around inside reaches deeper than light that comes straight through
        float deep=shade*uCover.y; float sun=(exp(-deep*1.5)*.74+exp(-deep*.36)*.3)*(1.-.6*exp(-s*6.));
        vec3 c=uShade*(.45+.85*h)*(1.-.35*s)+uLight*phase*sun;
        float a=1.-exp(-s*stride*.0052*uCover.y);
        light+=through*a*c; through*=1.-a;
        if(through<.02) break;
      }
      t+=stride;
    }
    float far=exp(-max(from-7000.,0.)*.00005);
    light=mix(skyBase(d)*(1.-through),light,far);
    float edge=smoothstep(.012,.07,up);
    light*=edge; through=mix(1.,through,edge);
  }
  gl_FragColor=vec4(light,through);
}`;

/** How much sunlight the clouds let through to each place on the land below. */
const SHADE_FRAGMENT = /* glsl */`
uniform vec3 uSunDir;
${CLOUD_SHAPE}
void main(){
  vec2 at=(vUv-.5)*${SHADE_SIZE.toFixed(1)}; vec3 sun=uSunDir; sun.y=max(sun.y,.12); float sum=0.;
  for(int i=0;i<9;i++){ float y=mix(LOW,HIGH,(float(i)+.5)/12.); sum+=shape(vec3(at.x,0.,at.y)+sun*(y/sun.y),i<3); }
  gl_FragColor=vec4(vec3(exp(-max(sum-.85,0.)*uCover.y*1.3)),1.);
}`;

const DOME_FRAGMENT = /* glsl */`
varying vec3 vDir;
uniform sampler2D uClouds, uCloudsBefore;
uniform float uCloudMix, uStars, uDisc, uTime, uCityGlow;
uniform vec3 uDiscColor, uGround, uCityColor;
uniform bool uForEnvironment, uPlain;
uniform vec4 uMoved; // how far the eye has moved through the clouds since each picture was drawn
uniform vec2 uFrom;
precision highp sampler3D; uniform sampler3D uBillow;
${SKY_GLSL}
vec4 cloudsIn(sampler2D picture, vec3 d, vec2 moved){
  vec3 p=d*(${CLOUD_MIDDLE.toFixed(1)}/max(d.y,.02)); p.xz+=moved; p=normalize(p);
  // The seam where the turn wraps would pick the smallest mipmap
  return textureLod(picture,vec2(atan(p.x,-p.z)/6.2831853,sqrt(max(p.y,0.))),0.);
}
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float stars(vec3 d){
  vec3 p=d*210.; vec3 i=floor(p), f=fract(p)-.5; float n=hash13(i);
  if(n<.982) return 0.;
  vec3 o=(vec3(hash13(i+3.),hash13(i+7.),hash13(i+11.))-.5)*.6;
  float size=.05+.11*pow(fract(n*917.),6.);
  float twinkle=.75+.25*sin(uTime*3.+n*4000.);
  return smoothstep(size,0.,length(f-o))*(.35+fract(n*3371.))*twinkle;
}
void main(){
  vec3 d=normalize(vDir);
  vec3 sky=skyBase(d);
  float mu=dot(d,uSunDir);
  if(uStars>0.&&d.y>0.){
    float milky=pow(max(1.-abs(dot(d,normalize(vec3(.6,.35,.7)))),0.),5.);
    sky+=(stars(d)*vec3(.85,.92,1.15)*1.3+milky*vec3(.008,.009,.014))*uStars*smoothstep(0.,.25,d.y);
  }
  float shine=0.;
  if(uDisc>0.&&!uForEnvironment){
    float disc=smoothstep(.99985,.99993,mu);
    sky+=uDiscColor*disc*uDisc; shine=dot(uDiscColor,vec3(.2126,.7152,.0722))*disc*uDisc;
  }
  if(d.y>0.){
    vec4 c=cloudsIn(uClouds,d,uMoved.zw); if(uCloudMix<1.) c=mix(cloudsIn(uCloudsBefore,d,uMoved.xy),c,uCloudMix);
    float covered=1.-c.a;
    if(!uPlain&&!uForEnvironment&&covered>.01&&covered<.995){
      // Finer edges than the picture can hold
      vec3 p=vec3(d.xz*(${CLOUD_MIDDLE.toFixed(1)}/max(d.y,.05))+uFrom,0.).xzy*.0011;
      float n=texture(uBillow,p).r*.6+texture(uBillow,p*2.7+.4).r*.4;
      float torn=clamp(covered-(1.-n)*.75*covered*(1.-covered)*2.,0.,1.); c.rgb*=torn/covered; c.a=1.-torn;
    }
    sky=sky*c.a+c.rgb; shine*=c.a;
  }
  sky+=uCityColor*uCityGlow*exp(-max(d.y,0.)*7.);
  if(d.y<0.) sky=uForEnvironment?mix(uHorizon*.7,uGround,smoothstep(0.,-.12,d.y)):skyBase(vec3(d.x,0.,d.z));
  gl_FragColor=vec4(max(sky,0.),1.+shine);
}`;

/** The sky: colour, sun or moon, stars and clouds, and the light it casts on everything. */
export class Sky {
  readonly dome: Mesh;
  environment: Texture | null = null;
  private readonly uniforms;
  private readonly cloudMaterial: ShaderMaterial;
  private readonly shadeMaterial: ShaderMaterial;
  private readonly shade: WebGLRenderTarget;
  /** Pictures of the clouds: the last one fades into the current one while the next is being drawn. */
  private readonly pictures: { target: WebGLRenderTarget; from: Vector2 }[];
  private readonly pmrem: PMREMGenerator;
  private environmentTarget: WebGLRenderTarget | null = null;
  /** Where the eye is in the clouds, which drift with the wind. */
  private readonly place = new Vector2();
  private readonly shadeFrom = new Vector2();
  private time = 0;
  /** Which strip of the next picture is drawn next. */
  private strip = 0;
  private changing = false;
  private shadeStrength = 0;
  private look: Look = LOOKS[0];
  /** Which part of the endless clouds is seen. It stays the same while the day goes by. */
  private seed = 0;

  /** @param strips over how many frames each new picture of the clouds is spread */
  constructor(private readonly renderer: WebGLRenderer, cloudWidth: number, cloudSteps: number, private readonly strips = 100) {
    this.pictures = [0, 1, 2].map(() => {
      const target = new WebGLRenderTarget(cloudWidth, cloudWidth / 4, {
        type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter
      });
      target.texture.wrapS = RepeatWrapping;
      return { target, from: new Vector2() };
    });
    this.shade = new WebGLRenderTarget(SHADE_PIXELS, SHADE_PIXELS, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    const sky = {
      uSunDir: shared.uSunDir, uZenith: shared.uZenith, uHorizon: shared.uHorizon, uGlow: shared.uGlow,
      uHalo: shared.uHalo, uAir: shared.uAir
    };
    const clouds = { uBillow: { value: billowTexture() }, uCover: { value: [0.5, 1, 0, 0] }, uFrom: { value: new Vector2() } };
    this.cloudMaterial = quadMaterial(CLOUD_FRAGMENT, {
      ...sky,
      ...clouds,
      uLight: { value: new Color() },
      uShade: { value: new Color() },
      uJitter: { value: 0 }
    }, { STEPS: String(cloudSteps), LIGHT_STEPS: cloudSteps > 30 ? '5' : '3' });
    this.shadeMaterial = quadMaterial(SHADE_FRAGMENT, { uSunDir: shared.uSunDir, ...clouds });
    shared.tCloudShade.value = this.shade.texture;
    this.uniforms = {
      ...sky,
      uTime: shared.uTime,
      uBillow: clouds.uBillow,
      uFrom: { value: this.place },
      uMoved: { value: new Vector4() },
      uClouds: { value: this.pictures[1].target.texture },
      uCloudsBefore: { value: this.pictures[0].target.texture },
      uCloudMix: { value: 1 },
      uStars: { value: 0 },
      uDisc: { value: 1 },
      uDiscColor: { value: new Color() },
      uGround: { value: new Color() },
      uCityGlow: { value: 0 },
      uCityColor: { value: new Color(0.05, 0.034, 0.02) },
      uForEnvironment: { value: false },
      /** Leaves out the fine edges of the clouds. */
      uPlain: { value: false }
    };
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec3 vDir;
        void main(){ vDir=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*100.,1.); gl_Position=p.xyww; }`,
      fragmentShader: DOME_FRAGMENT,
      side: BackSide,
      depthWrite: false
    });
    this.dome = new Mesh(new SphereGeometry(1, 48, 32), material);
    this.dome.frustumCulled = false;
    // Last of what is solid, so that it is only worked out where nothing hides it
    this.dome.renderOrder = ORDER.sky;
    this.dome.matrixAutoUpdate = false;
    this.pmrem = new PMREMGenerator(renderer);
  }

  /** Changes to another look, redrawing the clouds and the light from the sky. */
  setLook(look: Look, instantly: boolean) {
    this.tint(look);
    this.seed = look.sunTurn * 0.013 + 0.2;
    this.begin();
    drawQuad(this.renderer, this.cloudMaterial, this.pictures[2].target);
    this.turnOver();
    this.changing = !instantly;
    if (instantly) this.uniforms.uCloudMix.value = 1;
    this.follow();
    this.renewEnvironment();
  }

  /** Changes the look a little, as the day goes by. The clouds follow with their next picture, the light from the sky with `renewEnvironment`. */
  tint(look: Look) {
    const [x, y, z] = sunDirection(look);
    shared.uSunDir.value.set(x, y, z);
    shared.uZenith.value.setRGB(...look.zenith);
    shared.uHorizon.value.setRGB(...look.horizon);
    shared.uGlow.value.setRGB(...look.glow);
    shared.uHalo.value.setRGB(...look.halo);
    shared.uAir.value.set(look.glowAmount, look.skyFall, 1 / look.sight, look.mist);
    this.uniforms.uStars.value = look.stars;
    this.uniforms.uDisc.value = look.sunDisc;
    this.uniforms.uDiscColor.value.setRGB(...look.sunColor).multiplyScalar(look.sunPower > 1 ? 60 : 5);
    this.uniforms.uGround.value.setRGB(...look.ground);

    // Under a weak sun there are no shadows to speak of
    this.shadeStrength = 0.72 * Math.max(0, Math.min(1, (look.sunPower - 1.4) / 2));
    this.look = look;
  }

  /** Settles what the next picture shows, and what shadows go with it. */
  private begin() {
    const { uFrom, uCover, uJitter, uLight, uShade } = this.cloudMaterial.uniforms, { look } = this;
    uCover.value = [look.cloudCover, look.cloudDensity, this.seed, this.time * 0.0009];
    uLight.value.setRGB(...look.cloudLight);
    uShade.value.setRGB(...look.cloudShade);
    this.pictures[2].from.copy(this.place);
    uFrom.value.copy(this.place);
    uJitter.value = (uJitter.value + 0.618) % 1;
    this.strip = 0;
    this.shadeMaterial.uniforms.uCover.value = uCover.value;
    this.shadeMaterial.uniforms.uFrom.value.copy(this.place);
    drawQuad(this.renderer, this.shadeMaterial, this.shade);
    this.shadeFrom.copy(this.place);
  }

  /** The next picture is done: the current one starts to fade into it. */
  private turnOver() {
    const [before, current, next] = this.pictures;
    this.pictures.splice(0, 3, current, next, before);
    this.uniforms.uCloudsBefore.value = current.target.texture;
    this.uniforms.uClouds.value = next.target.texture;
    this.uniforms.uCloudMix.value = 0;
    this.strip = this.strips;
  }

  /** Shifts the pictures by how far the eye has come since they were drawn. */
  private follow() {
    const [before, current] = this.pictures;
    const { place } = this;
    this.uniforms.uMoved.value.set(place.x - before.from.x, place.y - before.from.y, place.x - current.from.x, place.y - current.from.y);
  }

  private drawStrip() {
    const { target } = this.pictures[2];
    const { width, height } = target;
    const y0 = Math.floor((height * this.strip) / this.strips), y1 = Math.floor((height * (this.strip + 1)) / this.strips);
    target.scissorTest = true;
    target.scissor.set(0, y0, width, y1 - y0);
    drawQuad(this.renderer, this.cloudMaterial, target);
    target.scissorTest = false;
    target.scissor.set(0, 0, width, height);
    this.strip++;
  }

  renewEnvironment() {
    const { uForEnvironment, uCloudMix, uCityGlow } = this.uniforms;
    const mix = uCloudMix.value;
    const glow = uCityGlow.value;
    uForEnvironment.value = true;
    uCloudMix.value = 1;
    uCityGlow.value = 0;
    const scene = new Scene();
    scene.add(this.dome.clone());
    const target = this.pmrem.fromScene(scene, 0, 0.1, 200, { size: 256, position: new Vector3() });
    uForEnvironment.value = false;
    uCloudMix.value = mix;
    uCityGlow.value = glow;
    this.environmentTarget?.dispose();
    this.environmentTarget = target;
    this.environment = target.texture;
    this.measure();
  }

  /** Works out the plain light that the cheap way of drawing needs. */
  measure() {
    this.uniforms.uPlain.value = isLite();
    if (isLite() && this.environment) readAmbient(this.renderer, this.environment, shared.uAmbientCube.value);
  }

  /**
   * @param at where the player is in the world, and `origin` where the scene's own middle is
   * @param cityGlow how brightly a nearby town lights the air at night
   */
  update(dt: number, at: { x: number; z: number }, origin: { x: number; z: number }, cityGlow: number) {
    const { uCloudMix, uCityGlow } = this.uniforms;
    uCityGlow.value += (cityGlow - uCityGlow.value) * Math.min(1, dt * 1.5);
    this.time += dt;
    const x = at.x + WIND[0] * this.time, z = at.z + WIND[1] * this.time;
    // The start of another drive may lie far away
    const jumped = Math.hypot(x - this.place.x, z - this.place.y) > 1500;
    this.place.set(x, z);
    if (dt > 0 || jumped) {
      if (jumped) {
        this.begin();
        for (const picture of this.pictures) picture.from.copy(this.place);
        drawQuad(this.renderer, this.cloudMaterial, this.pictures[2].target);
        this.turnOver();
        uCloudMix.value = 1;
        this.changing = true;
      }
      if (this.changing) {
        uCloudMix.value = Math.min(1, uCloudMix.value + dt * 0.7);
        if (uCloudMix.value >= 1) this.changing = false;
      } else {
        if (this.strip >= this.strips) this.begin();
        this.drawStrip();
        if (this.strip >= this.strips) this.turnOver();
        // Two pictures at once cost more, so a slow computer gets over with it soon
        else if (uCloudMix.value < 1) uCloudMix.value = Math.min(1, (this.strip / this.strips) * (isLite() ? 4 : 1));
      }
    }
    this.follow();
    const { shadeFrom, place } = this;
    shared.uCloudShade.value.set(
      place.x - shadeFrom.x - (at.x - origin.x), place.y - shadeFrom.y - (at.z - origin.z), 1 / SHADE_SIZE, this.shadeStrength * (1 - shared.uTunnel.value)
    );
  }
}

/** One triangle that covers the screen. */
export function screenTriangle() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return geometry;
}
