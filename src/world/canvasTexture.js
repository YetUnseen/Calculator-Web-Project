import * as THREE from 'three';

export function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

export function makeCanvasTexture(canvas, aniso, repeatY) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (aniso) tex.anisotropy = aniso;
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

/** A texture whose canvas is redrawn while the game runs. Without mipmaps, updating it is cheap. */
export function createLiveTexture(w, h) {
  const { canvas, ctx } = createCanvas(w, h);
  const texture = makeCanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { texture, ctx };
}
