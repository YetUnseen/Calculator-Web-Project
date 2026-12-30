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
export function drawQuad(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null, layer = 0) {
  const before = renderer.getRenderTarget();
  const { autoClear } = renderer;
  renderer.autoClear = false;
  quad.material = material;
  renderer.setRenderTarget(target, layer);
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
