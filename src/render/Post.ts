import {
  BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, FXAAEffect, KernelSize, Pass,
  RenderPass, SMAAEffect, SMAAPreset
} from 'postprocessing';
import {
  Camera, HalfFloatType, LinearFilter, Matrix4, PerspectiveCamera, Scene, ShaderMaterial, Uniform, Vector2, Vector3,
  Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer
} from 'three';
import { N8AOPostPass } from 'n8ao';
import type { Sun } from './SunShadows';
import type { Look } from '../world/looks';
import { AirEffect } from './Air';
import { FILM_GLSL } from './glsl';
import { LitePicture } from './lite';
import { shared } from './shared';
import type { Tier } from './quality';

const MAX_BOXES = 10;

/** Keeps the finished picture of the road, with distances, for the next frame's reflections. */
class KeepFramePass extends Pass {
  readonly target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly material: ShaderMaterial;

  constructor(private readonly view: PerspectiveCamera) {
    super('KeepFramePass');
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.fullscreenMaterial = this.material = new ShaderMaterial({
      uniforms: { tColor: new Uniform(null), tDepth: new Uniform(null), uPlanes: new Uniform(new Vector2()) },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,1.,1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D tColor, tDepth; uniform vec2 uPlanes;
        void main(){ float z=texture2D(tDepth,vUv).r*2.-1.;
          float w=2.*uPlanes.x*uPlanes.y/(uPlanes.y+uPlanes.x-z*(uPlanes.y-uPlanes.x));
          gl_FragColor=vec4(min(texture2D(tColor,vUv).rgb,vec3(30.)),min(w,6e4)); }`,
      depthTest: false, depthWrite: false
    });
  }

  override setDepthTexture(texture: Texture) {
    this.material.uniforms.tDepth.value = texture;
  }

  override setSize(width: number, height: number) {
    this.target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }

  override render(renderer: WebGLRenderer, input: WebGLRenderTarget) {
    const { view, material, target } = this;
    material.uniforms.tColor.value = input.texture;
    material.uniforms.uPlanes.value.set(view.near, view.far);
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    shared.uLastFrame.value = target.texture;
    shared.uLastMatrix.value.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
  }

  override dispose() {
    super.dispose();
    this.target.dispose();
  }
}

/** Smears what rushes past. Cars near the camera move with it, so they stay sharp. */
class SpeedBlurEffect extends Effect {
  readonly toWorld = new Matrix4();
  readonly before = new Matrix4();
  readonly boxes = Array.from({ length: MAX_BOXES }, () => new Matrix4());
  readonly halves = Array.from({ length: MAX_BOXES }, () => new Vector3());

  constructor(samples: number) {
    super('SpeedBlurEffect', /* glsl */`
      uniform mat4 uToWorld, uBefore; uniform mat4 uBoxes[${MAX_BOXES}]; uniform vec3 uHalves[${MAX_BOXES}];
      uniform float uAmount; uniform int uBoxCount;
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        if(uAmount<=0.){ outputColor=inputColor; return; }
        vec4 world=uToWorld*vec4(uv*2.-1.,depth*2.-1.,1.); world/=world.w;
        for(int i=0;i<${MAX_BOXES};i++){
          if(i>=uBoxCount) break;
          vec3 p=(uBoxes[i]*vec4(world.xyz,1.)).xyz;
          if(all(lessThan(abs(p),uHalves[i]))){ outputColor=inputColor; return; }
        }
        vec4 was=uBefore*vec4(world.xyz,1.);
        vec2 move=(uv-(was.xy/was.w*.5+.5))*uAmount;
        float size=length(move*vec2(aspect,1.)); move*=min(1.,.07/max(size,1e-5));
        if(size<.0008){ outputColor=inputColor; return; }
        float jitter=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5;
        vec4 sum=vec4(0.); float weight=0.;
        for(int i=0;i<${samples};i++){
          float t=(float(i)+.5+jitter)/${samples}.-.5; vec2 at=uv+move*t;
          // The middle counts most, which leaves a hint of the sharp picture as a real shutter does
          float w=1.-abs(t)*.9; sum+=min(texture2D(inputBuffer,at),vec4(24.,24.,24.,41.))*w; weight+=w;
        }
        outputColor=sum/weight;
      }`, {
      blendFunction: BlendFunction.SRC,
      attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['uToWorld', new Uniform(new Matrix4())], ['uBefore', new Uniform(new Matrix4())],
        ['uAmount', new Uniform(0)], ['uBoxCount', new Uniform(0)]
      ])
    });
    this.uniforms.set('uToWorld', new Uniform(this.toWorld));
    this.uniforms.set('uBefore', new Uniform(this.before));
    this.uniforms.set('uBoxes', new Uniform(this.boxes));
    this.uniforms.set('uHalves', new Uniform(this.halves));
  }

  set(name: 'uAmount' | 'uBoxCount', value: number) {
    this.uniforms.get(name)!.value = value;
  }
}

/** Exposure, film-like tones, colour and a soft dark edge. Also light shafts from a low sun. */
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */`
      uniform vec4 uGrade; uniform float uFade; uniform float uVignette; uniform vec3 uTint;
      ${FILM_GLSL}
      float grain(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c=graded(inputColor.rgb,uv,aspect);
        c+=(grain(gl_FragCoord.xy+fract(time)*97.)-.5)*.0035;
        outputColor=vec4(c,1.);
      }`, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform>([
        ['uGrade', new Uniform(new Vector4(1, 1, 1, 0))], ['uFade', new Uniform(0)], ['uVignette', new Uniform(0.5)],
        ['uTint', new Uniform(new Vector3(1, 1, 1))]
      ])
    });
  }

  setLook({ exposure, saturation, contrast }: Look) {
    this.uniforms.get('uGrade')!.value.set(exposure, saturation, contrast, 0);
  }

  set(name: 'uFade' | 'uVignette', value: number) {
    this.uniforms.get(name)!.value = value;
  }
}

/**
 * What the bloom grows from. Lamps, screens, neon and the sun write how brightly they shine into the picture's alpha,
 * so they glow in proportion, while a white car in the sun does not. Only blinding reflections add a little.
 */
const SHINING = /* glsl */`
uniform mediump sampler2D inputBuffer; varying vec2 vUv;
void main(){
  vec4 c=texture2D(inputBuffer,vUv); float l=max(dot(c.rgb,vec3(.2126,.7152,.0722)),1e-4);
  float own=max(c.a-1.,0.); float share=clamp(own/l,0.,1.)*smoothstep(.12,.7,own);
  float glint=smoothstep(3.,9.,l)*.4;
  gl_FragColor=vec4(min(c.rgb,vec3(30.))*max(share,glint),1.);
}`;

/**
 * Corners darken within two metres, which is right for a street. Inside a car everything is that near to everything
 * else, and would turn black: close to the camera only what nearly touches darkens.
 */
function keepShadeSmallNearby(pass: N8AOPostPass) {
  type Quad = { material: ShaderMaterial };
  const inner = pass as unknown as { configureAOPass(...options: unknown[]): void; configureDenoisePass(...options: unknown[]): void; effectShaderQuad: Quad; poissonBlurQuad: Quad };
  const change = ({ material }: Quad) => {
    material.fragmentShader = material.fragmentShader.replace(/\) : (radius|worldRadius);/, ') : $1*mix(.07,1.,smoothstep(1.3,3.6,length(worldPos)));');
    material.needsUpdate = true;
  };
  for (const [name, quad] of [['configureAOPass', 'effectShaderQuad'], ['configureDenoisePass', 'poissonBlurQuad']] as const) {
    const before = inner[name].bind(pass);
    // It makes a new material every time
    inner[name] = (...options) => {
      before(...options);
      change(inner[quad]);
    };
    change(inner[quad]);
  }
}

/** Brings back the edges of a picture that is drawn with fewer pixels than the screen has, without bright or dark rims: no pixel gets beyond its neighbours. */
class SharpenEffect extends Effect {
  constructor() {
    super('SharpenEffect', /* glsl */`
      uniform float uSharpen;
      // Roughly as the eye sees brightness
      vec3 seen(vec2 at){ return sqrt(clamp(texture2D(inputBuffer,at).rgb,0.,1.)); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c=sqrt(clamp(inputColor.rgb,0.,1.));
        vec3 n=seen(uv+vec2(0.,texelSize.y)), s=seen(uv-vec2(0.,texelSize.y)), e=seen(uv+vec2(texelSize.x,0.)), w=seen(uv-vec2(texelSize.x,0.));
        vec3 least=min(min(n,s),min(e,w)), most=max(max(n,s),max(e,w));
        vec3 low=min(least,c)/(4.*most+1e-3), high=(1.-max(most,c))/(4.*least-4.-1e-3);
        vec3 room=max(-low,high); float share=max(-.1875,min(max(room.r,max(room.g,room.b)),0.))*uSharpen;
        vec3 o=(share*(n+s+e+w)+c)/(4.*share+1.);
        outputColor=vec4(o*o,inputColor.a);
      }`, {
      blendFunction: BlendFunction.SRC, attributes: EffectAttribute.CONVOLUTION, uniforms: new Map([['uSharpen', new Uniform(0)]])
    });
  }

  set amount(value: number) {
    this.uniforms.get('uSharpen')!.value = value;
  }
}

/** Everything that happens to the picture between drawing the scene and showing it. */
export class Post {
  readonly grade = new GradeEffect();
  private composer: EffectComposer | null = null;
  /** Takes the place of the composer and its effects at the lowest quality. */
  private lite: LitePicture | null = null;
  private bloom: BloomEffect | null = null;
  private blur: SpeedBlurEffect | null = null;
  private blurPass: EffectPass | null = null;
  private sharpen: SharpenEffect | null = null;
  private sharpenPass: EffectPass | null = null;
  private keep: KeepFramePass | null = null;
  private occlusion: N8AOPostPass | null = null;
  /** Light in the air, if this quality level has it. */
  air: AirEffect | null = null;
  private readonly matrix = new Matrix4();
  private readonly world = new Vector3();
  private fresh = true;
  private bloomLevel = 0.5;

  constructor(private readonly renderer: WebGLRenderer, private scene: Scene, private camera: PerspectiveCamera, private sun: Sun | null) {}

  /**
   * Puts the passes together for a quality level.
   * @param density pixels for each of the screen's points. On a dense screen soft things need not be worked out for every pixel
   */
  rebuild(tier: Tier, width: number, height: number, density = 1) {
    this.composer?.dispose();
    this.lite?.dispose();
    this.composer = this.bloom = this.lite = null;
    this.keep = this.occlusion = this.blur = this.air = null;
    this.blurPass = this.sharpenPass = this.sharpen = null;
    this.fresh = true;
    shared.uLastFrame.value = null;
    const { renderer, scene, camera } = this;
    if (tier.lite) {
      const uniform = (name: string) => this.grade.uniforms.get(name)!;
      this.lite = new LitePicture(renderer, { uGrade: uniform('uGrade'), uFade: uniform('uFade'), uVignette: uniform('uVignette'), uTint: uniform('uTint') });
      this.setSize(width, height);
      return;
    }
    const composer = this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    if (tier.roadReflections) {
      this.keep = new KeepFramePass(camera);
      this.keep.enabled = false;
      composer.addPass(this.keep);
    }
    if (tier.ambientOcclusion !== 'off') {
      const pass = this.occlusion = new N8AOPostPass(scene, camera, width, height);
      Object.assign(pass.configuration, {
        aoRadius: 1.9, distanceFalloff: 0.7, intensity: 2.4, halfRes: tier.ambientOcclusion === 'half' || density >= 1.5,
        aoSamples: 16, denoiseSamples: 6, denoiseRadius: 10, gammaCorrection: false, transparencyAware: false
      });
      (pass as unknown as { autoDetectTransparency: boolean }).autoDetectTransparency = false;
      keepShadeSmallNearby(pass);
      composer.addPass(pass);
    }
    if (tier.motionBlur > 0) {
      this.blur = new SpeedBlurEffect(tier.motionBlur);
      composer.addPass(this.blurPass = new EffectPass(camera, this.blur));
    }
    const effects: Effect[] = [];
    if (tier.air) {
      this.air = new AirEffect({ ...tier.air, scale: tier.air.scale * Math.min(1, 1.4 / density) });
      this.air.camera = camera;
      this.air.sun = this.sun;
      effects.push(this.air);
    }
    this.bloom = new BloomEffect({
      blendFunction: BlendFunction.ADD, mipmapBlur: true, levels: tier.bloomLevels,
      intensity: this.bloomLevel, radius: 0.74, kernelSize: KernelSize.MEDIUM
    });
    this.bloom.luminanceMaterial.fragmentShader = SHINING;
    this.bloom.luminancePass.resolution.scale = 0.5;
    effects.push(this.bloom);
    effects.push(this.grade);
    composer.addPass(new EffectPass(camera, ...effects));
    if (tier.antialias === 'smaa') composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    else if (tier.antialias === 'fast') composer.addPass(new EffectPass(camera, new FXAAEffect()));
    if (tier.antialias !== 'off') composer.addPass(this.sharpenPass = new EffectPass(camera, this.sharpen = new SharpenEffect()));
    this.setSharpening(1);
    this.setSize(width, height);
  }

  setSize(width: number, height: number) {
    this.composer?.setSize(width, height, false);
    if (!this.lite) return;
    const ratio = this.renderer.getPixelRatio();
    this.lite.setSize(Math.max(1, Math.floor(width * ratio)), Math.max(1, Math.floor(height * ratio)));
  }

  /** @param sharpness the share of its full number of pixels across that the picture is drawn with */
  setSharpening(sharpness: number) {
    const { sharpen, sharpenPass, composer } = this;
    if (!sharpen || !sharpenPass || !composer) return;
    const on = sharpness < 0.97;
    sharpen.amount = Math.min(1, 0.35 + (1 - sharpness) * 1.6);
    sharpenPass.enabled = sharpenPass.renderToScreen = on;
    // Whichever comes last draws on the screen
    composer.passes[composer.passes.length - 2].renderToScreen = !on;
  }

  /** Prepares the passes that are off at first, and the two ways to end: with and without sharpening. The size has to be set again after this. */
  warmUp() {
    const { composer, renderer } = this;
    if (!composer) return;
    // The page may not have a size yet, and nothing can be drawn into a picture without one
    this.setSize(64, 64);
    for (const sharpness of [0.9, 1]) {
      this.setSharpening(sharpness);
      for (const pass of composer.passes) if (pass instanceof EffectPass) pass.render(renderer, composer.inputBuffer, composer.outputBuffer, 1 / 60, false);
    }
    renderer.setRenderTarget(null);
    this.cut();
  }

  setLook(look: Look) {
    this.grade.setLook(look);
    this.air?.setLook(look);
    this.bloomLevel = look.bloom;
    if (this.bloom) this.bloom.intensity = look.bloom;
  }

  /** Draws another scene from now on. */
  show(scene: Scene, camera: PerspectiveCamera, sun: Sun | null) {
    this.scene = scene;
    this.camera = camera;
    this.sun = sun;
    if (this.air) {
      this.air.sun = sun;
      this.air.camera = camera;
      this.air.carCount = 0;
    }
    this.composer?.setMainScene(scene);
    this.composer?.setMainCamera(camera as Camera as never);
    if (this.occlusion) {
      this.occlusion.scene = scene;
      this.occlusion.camera = camera;
    }
    this.fresh = true;
  }

  /** The next frame has nothing to do with the last: do not blur between them. */
  cut() {
    this.fresh = true;
  }

  /** Marks the cars that stay sharp: `toLocal` takes a place in the world into the box's own space. */
  setSharpBoxes(count: number, fill: (index: number, toLocal: Matrix4, half: Vector3) => void) {
    if (!this.blur) return;
    const n = Math.min(count, MAX_BOXES);
    for (let i = 0; i < n; i++) fill(i, this.blur.boxes[i], this.blur.halves[i]);
    this.blur.set('uBoxCount', n);
  }

  /** @param shift how far the world was moved since the last frame, to keep the camera near its origin */
  render(dt: number, blur: number, shift: Vector3) {
    const { camera } = this;
    camera.updateMatrixWorld();
    if (this.blur) {
      const { toWorld, before } = this.blur;
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      toWorld.copy(this.matrix).invert();
      if (this.fresh) before.copy(this.matrix);
      else if (shift.lengthSq() > 0) before.multiply(new Matrix4().makeTranslation(this.world.copy(shift)));
      const amount = this.fresh || dt <= 0 ? 0 : blur * Math.min(1.6, (1 / 60) / dt);
      this.blur.set('uAmount', amount);
      this.blurPass!.enabled = amount > 0.002;
    }
    if (this.keep) {
      // Only a wet road shows the frame before, and right after the rain began there is none yet
      const wet = shared.uReflect.value > 0;
      if (wet && !this.keep.enabled) shared.uReflect.value = 0;
      this.keep.enabled = wet;
    }
    if (this.fresh) shared.uReflect.value = 0;
    if (this.lite) this.lite.render(this.scene, camera);
    else this.composer?.render(Math.max(dt, 1e-4));
    if (this.blur) this.blur.before.copy(this.matrix);
    this.fresh = false;
  }

  dispose() {
    this.composer?.dispose();
    this.lite?.dispose();
  }
}
