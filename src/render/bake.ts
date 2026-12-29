import {
  ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RepeatWrapping,
  Scene, ShaderMaterial, UnsignedByteType, WebGLRenderTarget, type IUniform, type Texture, type TextureDataType,
  type WebGLRenderer
} from 'three';
import { NOISE_GLSL } from './glsl';

const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new Mesh(new PlaneGeometry(2, 2));
quad.frustumCulled = false;
const scene = new Scene();
scene.add(quad);

/** Draws a full-size quad into `target`. */
export function drawQuad(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null) {
  const before = renderer.getRenderTarget();
  const { autoClear } = renderer;
  renderer.autoClear = false;
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(before);
  renderer.autoClear = autoClear;
}

export const quadMaterial = (fragment: string, uniforms: Record<string, IUniform> = {}, defines: Record<string, string> = {}) => new ShaderMaterial({
  uniforms,
  defines,
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `varying vec2 vUv;\n${NOISE_GLSL}\n${fragment}`,
  depthTest: false,
  depthWrite: false,
  toneMapped: false
});

export interface BakeOptions {
  repeat?: boolean;
  type?: TextureDataType;
  anisotropy?: number;
  uniforms?: Record<string, IUniform>;
}

/** Computes a texture on the graphics card. `body` assigns `gl_FragColor` from `vUv`. */
export function bake(renderer: WebGLRenderer, width: number, height: number, body: string, options: BakeOptions = {}): Texture {
  const { repeat = true, type = UnsignedByteType, anisotropy = 8, uniforms } = options;
  const target = new WebGLRenderTarget(width, height, {
    type,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    wrapS: repeat ? RepeatWrapping : ClampToEdgeWrapping,
    wrapT: repeat ? RepeatWrapping : ClampToEdgeWrapping,
    anisotropy: Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy())
  });
  const material = quadMaterial(body, uniforms);
  drawQuad(renderer, material, target);
  material.dispose();
  return target.texture;
}

/** A surface texture: normal in red and green, brightness in blue, height in alpha. `height` and `tone` are GLSL functions of `vec2 p`. */
export function bakeSurface(renderer: WebGLRenderer, size: number, functions: string, bump: number) {
  return bake(renderer, size, size, `${functions}
    void main(){
      float e=1./${size.toFixed(1)};
      float h=height(vUv), hx=height(vUv+vec2(e,0.)), hy=height(vUv+vec2(0.,e));
      vec2 n=vec2(h-hx,h-hy)*${(bump * size).toFixed(2)};
      n/=sqrt(1.+dot(n,n));
      gl_FragColor=vec4(n*.5+.5,tone(vUv),h);
    }`);
}
