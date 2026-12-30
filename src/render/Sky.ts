import {
  BackSide, BufferAttribute, BufferGeometry, Color, Data3DTexture, HalfFloatType, LinearFilter, Mesh, PMREMGenerator,
  RedFormat, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector3, WebGLRenderTarget,
  type Texture, type WebGLRenderer
} from 'three';
import type { Look } from '../world/looks';
import { sunDirection } from '../world/looks';
import { drawQuad, quadMaterial } from './bake';
import { SKY_GLSL } from './glsl';
import { shared } from './shared';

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

/** Clouds as a picture of the sky above the horizon: turn across, height up (squared, for detail near the horizon). */
const CLOUD_FRAGMENT = /* glsl */`
precision highp sampler3D;
uniform sampler3D uBillow;
uniform vec4 uCover; // cover, density, seed, thickness
uniform vec3 uLight, uShade;
${SKY_GLSL}
const float LOW=1400., HIGH=3000.;
float shape(vec3 p, bool fine){
  float h=(p.y-LOW)/(HIGH-LOW);
  if(h<0.||h>1.) return 0.;
  vec3 q=p*.00011; q.xz+=uCover.z;
  float big=texture(uBillow,q).r;
  float wide=texture(uBillow,q*.27+.3).r;
  float body=big*.62+wide*.6;
  float cover=mix(.86,.3,uCover.x);
  float round=smoothstep(0.,.12,h)*(1.-smoothstep(.25,1.,h)*.55);
  float d=(body-cover)*round*2.4-smoothstep(.5,1.,h)*.25;
  if(fine&&d>-.25){ float f=texture(uBillow,q*5.3).r*.6+texture(uBillow,q*13.1).r*.4; d-=(1.-f)*.42; }
  return clamp(d,0.,1.);
}
void main(){
  float turn=vUv.x*6.2831853, up=vUv.y*vUv.y;
  float flat1=sqrt(max(1.-up*up,0.));
  vec3 d=vec3(sin(turn)*flat1,up,-cos(turn)*flat1);
  vec3 light=vec3(0.); float through=1.;
  if(up>.012){
    float from=LOW/up, to=min(HIGH/up,from+9000.);
    float stride=(to-from)/float(STEPS);
    float t=from+stride*hash12(gl_FragCoord.xy);
    float mu=dot(d,uSunDir);
    float phase=.55+.9*pow(max(mu,0.),5.)+.6*pow(max(mu,0.),40.);
    for(int i=0;i<STEPS;i++){
      vec3 p=d*t; float s=shape(p,true);
      if(s>.004){
        float shade=0.;
        vec3 toward=normalize(uSunDir+vec3(0.,.12,0.));
        for(int j=1;j<=LIGHT_STEPS;j++) shade+=shape(p+toward*(130.*float(j)*float(j)*.6),j<2);
        float h=(p.y-LOW)/(HIGH-LOW);
        float sun=exp(-shade*uCover.y*1.5)*(1.-.55*exp(-s*5.));
        vec3 c=mix(uShade*(.55+.75*h),uLight*phase,sun);
        float a=1.-exp(-s*stride*.0042*uCover.y);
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

const DOME_FRAGMENT = /* glsl */`
varying vec3 vDir;
uniform sampler2D uClouds, uCloudsBefore;
uniform float uCloudMix, uDrift, uStars, uDisc, uTime, uCityGlow;
uniform vec3 uDiscColor, uGround, uCityColor;
uniform bool uForEnvironment;
${SKY_GLSL}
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
    float turn=atan(d.x,-d.z)/6.2831853+uDrift; vec2 at=vec2(turn,sqrt(d.y));
    // The seam where the turn wraps would pick the smallest mipmap
    vec4 c=mix(textureLod(uCloudsBefore,at,0.),textureLod(uClouds,at,0.),uCloudMix);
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
  private readonly targets: WebGLRenderTarget[];
  private readonly pmrem: PMREMGenerator;
  private environmentTarget: WebGLRenderTarget | null = null;
  private current = 0;

  constructor(private readonly renderer: WebGLRenderer, cloudWidth: number, cloudSteps: number) {
    this.targets = [0, 1].map(() => {
      const target = new WebGLRenderTarget(cloudWidth, cloudWidth / 4, {
        type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter
      });
      target.texture.wrapS = RepeatWrapping;
      return target;
    });
    const sky = {
      uSunDir: shared.uSunDir, uZenith: shared.uZenith, uHorizon: shared.uHorizon, uGlow: shared.uGlow,
      uHalo: shared.uHalo, uAir: shared.uAir
    };
    this.cloudMaterial = quadMaterial(CLOUD_FRAGMENT, {
      ...sky,
      uBillow: { value: billowTexture() },
      uCover: { value: [0.5, 1, 0, 0] },
      uLight: { value: new Color() },
      uShade: { value: new Color() }
    }, { STEPS: String(cloudSteps), LIGHT_STEPS: cloudSteps > 30 ? '5' : '3' });
    this.uniforms = {
      ...sky,
      uTime: shared.uTime,
      uClouds: { value: this.targets[0].texture },
      uCloudsBefore: { value: this.targets[1].texture },
      uCloudMix: { value: 1 },
      uDrift: { value: 0 },
      uStars: { value: 0 },
      uDisc: { value: 1 },
      uDiscColor: { value: new Color() },
      uGround: { value: new Color() },
      uCityGlow: { value: 0 },
      uCityColor: { value: new Color(0.05, 0.034, 0.02) },
      uForEnvironment: { value: false }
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
    this.dome.renderOrder = -10;
    this.dome.matrixAutoUpdate = false;
    this.pmrem = new PMREMGenerator(renderer);
  }

  /** Changes to another look, redrawing the clouds and the light from the sky. */
  setLook(look: Look, instantly: boolean) {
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

    const { uCover, uLight, uShade } = this.cloudMaterial.uniforms;
    uCover.value = [look.cloudCover, look.cloudDensity, look.sunTurn * 0.013 + 0.2, 0];
    uLight.value.setRGB(...look.cloudLight);
    uShade.value.setRGB(...look.cloudShade);
    this.current = 1 - this.current;
    drawQuad(this.renderer, this.cloudMaterial, this.targets[this.current]);
    this.uniforms.uClouds.value = this.targets[this.current].texture;
    this.uniforms.uCloudsBefore.value = this.targets[1 - this.current].texture;
    this.uniforms.uCloudMix.value = instantly ? 1 : 0;
    this.renewEnvironment();
  }

  private renewEnvironment() {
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
  }

  /** `cityGlow` is how brightly a nearby town lights the air at night. */
  update(dt: number, cityGlow: number) {
    const { uCloudMix, uDrift, uCityGlow } = this.uniforms;
    uCloudMix.value = Math.min(1, uCloudMix.value + dt * 0.7);
    uDrift.value += dt * 0.00012;
    uCityGlow.value += (cityGlow - uCityGlow.value) * Math.min(1, dt * 1.5);
  }
}

/** One triangle that covers the screen. */
export function screenTriangle() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return geometry;
}
