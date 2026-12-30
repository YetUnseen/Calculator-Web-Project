import { DataArrayTexture, type Texture, type WebGLRenderer } from 'three';
import { isLite } from './lite';

/** Textures that stay crisp when seen at a slant, and by how much. */
const slanted = new Map<Texture, number>();
const now = (amount: number) => (isLite() ? 1 : amount);

/**
 * Keeps a texture crisp where it is seen at a slant, except when drawing the cheap way: there it would take about as
 * much work as everything else on the screen together.
 */
export function crisp(texture: Texture, amount: number) {
  slanted.set(texture, amount);
  texture.anisotropy = now(amount);
  texture.addEventListener('dispose', () => slanted.delete(texture));
}

/** To be called after the way of drawing changed. Textures that were already sent are told where they are. */
export function refilter(renderer: WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const extension = gl.getExtension('EXT_texture_filter_anisotropic');
  if (!extension) return;
  const most = renderer.capabilities.getMaxAnisotropy();
  for (const [texture, amount] of slanted) {
    texture.anisotropy = now(amount);
    const { __webglTexture: sent } = renderer.properties.get(texture) as { __webglTexture?: WebGLTexture };
    if (!sent) continue;
    const kind = texture instanceof DataArrayTexture ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    renderer.state.bindTexture(kind, sent);
    gl.texParameterf(kind, extension.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(texture.anisotropy, most));
  }
  renderer.state.unbindTexture();
}
