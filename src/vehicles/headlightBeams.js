import * as THREE from 'three';
import { createCanvas } from '../world/canvasTexture.js';

const MODES = {
  long: { distance: 175, angle: Math.PI / 4.2, targetY: 0.25, targetZ: -55 },
  short: { distance: 82, angle: Math.PI / 5.4, targetY: 0.1, targetZ: -24 }
};

function makeBeamTexture() {
  const { canvas, ctx } = createCanvas(128, 128);

  // Draw tapered volumetric beam cone: narrow & bright at bottom (uv.y=0, headlight), wide & soft at top (uv.y=1, far ahead)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(52, 128);
  ctx.lineTo(76, 128);
  ctx.lineTo(126, 0);
  ctx.lineTo(2, 0);
  ctx.closePath();
  ctx.clip();

  const vGrad = ctx.createLinearGradient(0, 128, 0, 0);
  vGrad.addColorStop(0.0, 'rgba(235, 248, 255, 0.92)');
  vGrad.addColorStop(0.28, 'rgba(220, 244, 255, 0.56)');
  vGrad.addColorStop(0.68, 'rgba(195, 232, 255, 0.18)');
  vGrad.addColorStop(1.0, 'rgba(180, 224, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 128);

  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(0, 0, 0, 1)');
  hGrad.addColorStop(0.18, 'rgba(0, 0, 0, 0)');
  hGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0)');
  hGrad.addColorStop(1.0, 'rgba(0, 0, 0, 1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();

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
