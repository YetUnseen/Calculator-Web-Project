import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';
import type { HighwayPlayer } from '../sim/player';
import type { World } from '../world/World';

const SEGMENTS = 700;
const STEP = 0.35;
const WHEELS = [[1, -1], [1, 1], [-1, -1], [-1, 1]] as const;

interface Trail {
  drawing: boolean;
  s: number;
  d: number;
  dark: number;
  left: Vector3;
  right: Vector3;
}

/** Rubber left on the road by wheels that spin, lock or slide. The oldest marks are used again. */
export class SkidMarks {
  readonly mesh: Mesh;
  private readonly positions = new BufferAttribute(new Float32Array(SEGMENTS * 12), 3);
  private readonly marks = new BufferAttribute(new Float32Array(SEGMENTS * 8), 2);
  private next = 0;
  private used = 0;
  private readonly trails: Trail[] = WHEELS.map(() => ({ drawing: false, s: 0, d: 0, dark: 0, left: new Vector3(), right: new Vector3() }));

  constructor(private readonly world: World) {
    const geometry = new BufferGeometry();
    this.positions.setUsage(DynamicDrawUsage);
    this.marks.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('aMark', this.marks);
    const index = new Uint16Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
    geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      vertexShader: 'attribute vec2 aMark; varying vec2 vM; varying vec3 vW; void main(){ vM=aMark; vW=position; vec4 v=viewMatrix*vec4(position,1.); v.xyz*=.999; gl_Position=projectionMatrix*v; }',
      fragmentShader: `varying vec2 vM; varying vec3 vW; float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        void main(){ float e=smoothstep(1.,.6,abs(vM.x)); float tread=.72+.28*smoothstep(.2,.5,abs(fract(vM.x*2.)-.5)); float a=vM.y*e*tread*(.75+.25*h(floor(vW.xz*60.))); gl_FragColor=vec4(vec3(.008),a); }`,
      transparent: true, depthWrite: false, side: DoubleSide
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    geometry.setDrawRange(0, 0);
  }

  reset() {
    this.next = this.used = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    for (const trail of this.trails) trail.drawing = false;
  }

  update(player: HighwayPlayer, dry: boolean) {
    const { shift } = this.world;
    if (shift.lengthSq() > 0) {
      const { array } = this.positions;
      for (let i = 0; i < this.used * 12; i += 3) {
        array[i] -= shift.x;
        array[i + 1] -= shift.y;
        array[i + 2] -= shift.z;
      }
      this.positions.needsUpdate = true;
      for (const { left, right } of this.trails) {
        left.sub(shift);
        right.sub(shift);
      }
    }
    const { chassis, view } = player;
    if (!dry || Math.abs(player.speed) + Math.abs(chassis.slideSpeed) < 2) {
      for (const trail of this.trails) trail.drawing = false;
      return;
    }
    const sliding = player.crashed ? 1 : Math.max(0, chassis.saturation - 0.95) * 1.6;
    const locked = Math.max(0, chassis.lockup - 0.12);
    const cos = Math.cos(view.yawRel), sin = Math.sin(view.yawRel);
    WHEELS.forEach(([ahead, side], i) => {
      const driven = ahead > 0 ? chassis.rearDrive < 1 : chassis.rearDrive > 0;
      const dark = Math.min(0.8, Math.max(sliding, locked, ahead > 0 ? 0 : player.handbrake, driven ? chassis.wheelspin : 0) * 0.85);
      const along = ahead > 0 ? chassis.toFront : -chassis.toRear;
      const across = side * chassis.track * 0.5;
      this.draw(this.trails[i], view.s + along * cos - across * sin, view.d + along * sin + across * cos, dark);
    });
  }

  private draw(trail: Trail, s: number, d: number, dark: number) {
    if (dark < 0.04) {
      trail.drawing = false;
      return;
    }
    const ds = s - trail.s, dd = d - trail.d;
    const moved = Math.hypot(ds, dd);
    if (trail.drawing && moved < STEP) return;
    const strand = this.world.network.current;
    const wide = 0.115;
    const [ns, nd] = trail.drawing ? [(-dd / moved) * wide, (ds / moved) * wide] : [0, wide];
    const left = this.world.toScene(strand, s - ns, d - nd, 0.012, new Vector3());
    const right = this.world.toScene(strand, s + ns, d + nd, 0.012, new Vector3());
    if (trail.drawing && moved < 6) {
      const i = this.next;
      this.next = (i + 1) % SEGMENTS;
      this.used = Math.min(SEGMENTS, this.used + 1);
      [trail.left, trail.right, left, right].forEach((p, k) => {
        this.positions.setXYZ(i * 4 + k, p.x, p.y, p.z);
        this.marks.setXY(i * 4 + k, k % 2 ? 1 : -1, k < 2 ? trail.dark : dark);
      });
      this.positions.needsUpdate = this.marks.needsUpdate = true;
      this.mesh.geometry.setDrawRange(0, this.used * 6);
    }
    Object.assign(trail, { drawing: true, s, d, dark, left, right });
  }
}
