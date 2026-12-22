import * as THREE from 'three';
import { createCanvas } from '../world/canvasTexture.js';

const MODES = {
  long: { distance: 175, angle: Math.PI / 4.2, targetY: 0.25, targetZ: -55 },
  short: { distance: 82, angle: Math.PI / 5.4, targetY: 0.1, targetZ: -24 }
};

/** A beam seen from above: narrow and bright at the lamp, wide and faint far ahead, soft all round. */
function makeBeamTexture() {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const ahead = 1 - (y + 0.5) / size;
    const halfWidth = 0.12 + 0.38 * ahead;
    const strength = 0.92 * (1 - ahead) ** 2 * Math.min(1, ahead / 0.06);
    for (let x = 0; x < size; x++) {
      const aside = Math.min(1, Math.abs((x + 0.5) / size - 0.5) / halfWidth);
      const at = (y * size + x) * 4;
      image.data[at] = 215;
      image.data[at + 1] = 240;
      image.data[at + 2] = 255;
      image.data[at + 3] = 255 * strength * (1 - aside * aside) ** 2;
    }
  }
  ctx.putImageData(image, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

function beamMaterial(map, opacity, side) {
  return new THREE.MeshBasicMaterial({
    map, opacity, side, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
}

let beamTexture = null;
let planeGeometry = null;

/** Visible light cones, the pool of light on the road, and the spotlight that lights the scene. */
export function createHeadlightBeams({ lightX, lightY, frontZ }) {
  beamTexture = beamTexture || makeBeamTexture();
  planeGeometry = planeGeometry || new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const group = new THREE.Group();
  const shortBeams = new THREE.Group();
  const longBeams = new THREE.Group();
  group.add(shortBeams, longBeams);
  const materials = [];

  function addPlane(parent, material, width, length, x, y, z, rotX, rotZ) {
    const mesh = new THREE.Mesh(planeGeometry, material);
    mesh.scale.set(width, 1, length);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rotX, 0, rotZ);
    parent.add(mesh);
  }

  const add = (opacity, side) => {
    const material = beamMaterial(beamTexture, opacity, side);
    materials.push(material);
    return material;
  };
  const shortCone = add(0.09, THREE.DoubleSide);
  const shortPool = add(0.30, THREE.FrontSide);
  const longCone = add(0.16, THREE.DoubleSide);
  const longPool = add(0.54, THREE.FrontSide);
  for (const x of [-lightX, lightX]) {
    addPlane(shortBeams, shortCone, 2.0, 18, x, lightY - 0.16, frontZ - 9, 0.036, 0);
    addPlane(longBeams, longCone, 3.8, 42, x, lightY - 0.12, frontZ - 21, 0.015, 0);
    addPlane(longBeams, longCone, 2.5, 42, x, lightY - 0.06, frontZ - 21, 0, Math.PI / 2);
  }
  addPlane(shortBeams, shortPool, 5.4, 24, 0, 0.08, frontZ - 12, 0, 0);
  addPlane(longBeams, longPool, 7.6, 52, 0, 0.09, frontZ - 26, 0, 0);

  const spot = new THREE.SpotLight(0xeef7ff, 0, 175, MODES.long.angle, 0.48, 1.02);
  spot.position.set(0, lightY + 0.25, frontZ);
  group.add(spot, spot.target);

  return {
    group,
    setMode(mode, baseStrength) {
      shortBeams.visible = mode === 'short';
      longBeams.visible = mode === 'long';
      // Stays in the scene at zero strength: adding or removing a light recompiles every material
      spot.intensity = mode === 'long' ? 6.2 : mode === 'off' ? 0 : baseStrength > 0.7 ? 2.6 : 1.1;
      if (mode === 'off') return;
      const { distance, angle, targetY, targetZ } = MODES[mode];
      spot.distance = distance;
      spot.angle = angle;
      spot.target.position.set(0, targetY, frontZ + targetZ);
    },
    dispose() {
      for (const material of materials) material.dispose();
    }
  };
}
