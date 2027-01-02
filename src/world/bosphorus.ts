import { Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { Builder, type Point2 } from '../render/Builder';
import { lit } from '../render/shared';
import { SEA_Y, type D100Map } from '../sim/d100';
import type { Strand } from './RoadNetwork';

type Point = [number, number, number];

/** Where the cables hang, across the road, clear of both roadways. */
const CABLES = [-29, 13.4] as const;
const TOP = SEA_Y + 165;
/** How far the side spans reach beyond the towers, in Asia and in Europe. */
const SPANS = [235, 255] as const;
const HANGERS = 18;
const PAINT = { color: 0x9fa9af, rough: 0.5, metal: 0.25 };

/** What `grain` says about a part of the bridge: steel plates, some of them lit at night, or a thin rope. Lamps say 1 and where they are, from 0 to 1. */
const PLATES = 0.3, LIT_PLATES = 0.6, ROPE = -1;

/**
 * Painted steel with the joints of its plates. At night lamps run along the cables and change their colours, now and then to
 * those of the flag. Ropes and lamps never get thinner than the picture can show.
 */
function bridgeMaterial() {
  return lit(new MeshStandardMaterial({ vertexColors: true }), {
    key: 'bridge',
    vertexPars: 'attribute vec4 aSurface; varying vec4 vSurface; uniform float uNight;',
    vertex: /* glsl */`
      vSurface=aSurface;
      if(aSurface.w>.9||aSurface.w<-.5) {
        float far=length((modelMatrix*vec4(transformed,1.)).xyz-cameraPosition); transformed+=normal*(aSurface.w>.9?(.035+far*.0004)*uNight:far*.00013);
      }`,
    fragmentPars: 'varying vec4 vSurface;',
    color: /* glsl */`
      if(vSurface.w>.2&&vSurface.w<.9){
        vec3 P=vWorld+uOrigin; vec2 f=vec2(abs(fract(P.y/5.)-.5)*5.,abs(fract((P.x+P.z)/2.6)-.5)*2.6); float far=length(vWorld-cameraPosition);
        vec4 m=texture2D(tMacro,vec2(P.x+P.z,P.y)/vec2(13.,37.)); diffuseColor.rgb*=(.8+.34*m.r)*(1.-.3*smoothstep(2.47,2.5,f.x)*smoothstep(260.,60.,far)-.1*smoothstep(1.27,1.3,f.y)*smoothstep(120.,30.,far));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.11,.07),smoothstep(.66,.85,m.b)*.35);
      }`,
    surface: 'roughnessFactor=mix(vSurface.x,.3,uWet*.6); metalnessFactor=vSurface.y;',
    emissive: /* glsl */`
      if(vSurface.w>.9){
        float t=vSurface.w-1., wave=.5+.5*sin(t*17.-uTime*.55); vec3 lamp=wave<.5?mix(vec3(.04,.2,1.),vec3(.4,.05,1.),wave*2.):mix(vec3(.4,.05,1.),vec3(1.,.05,.3),wave*2.-1.);
        float turn=fract(uTime/80.), flag=smoothstep(.6,.64,turn)*smoothstep(1.,.96,turn); lamp=mix(lamp,mix(vec3(1.,.015,.02),vec3(.85),step(abs(t-.5),.13)),flag);
        totalEmissiveRadiance+=lamp*uNight*4.5;
      } else if(vSurface.w>.5){
        // Lamps on the deck shine up the towers
        float up=(vWorld+uOrigin).y-52.; float k=exp(-abs(up)/65.); vec3 tone=mix(vec3(.5,.42,1.),vec3(.25,.4,1.),smoothstep(0.,90.,up));
        totalEmissiveRadiance+=diffuseColor.rgb*tone*k*uNight*1.1;
      } else totalEmissiveRadiance+=vColor.rgb*max(-vSurface.z,0.)*uNight;`
  });
}

/** An upright of steel that gets thinner towards the top, with its corners cut off. */
function leg(b: Builder, from: number, to: number, [w0, d0]: Point2, [w1, d1]: Point2) {
  const ring = (w: number, d: number, y: number): Point[] => {
    const c = 0.16 * w, x = w / 2, z = d / 2;
    return [[x, y, z - c], [x - c, y, z], [c - x, y, z], [-x, y, z - c], [-x, y, c - z], [c - x, y, -z], [x - c, y, -z], [x, y, c - z]];
  };
  const a = ring(w0, d0, from), z = ring(w1, d1, to);
  for (let k = 0; k < 8; k++) b.face(a[(k + 1) % 8], a[k], z[k], z[(k + 1) % 8]);
}

/** The bridge over the Bosphorus from end to end: towers, cables, and the long box of steel that carries the road. */
export function bosphorusBridge(map: D100Map, strand: Strand) {
  const b = new Builder();
  const [start, end] = map.meta.bosphorus!;
  const towers = [start + 20, end - 20] as const, [a, z] = towers;
  const first = a - SPANS[0], last = z + SPANS[1];
  const middle = strand.path.frame((a + z) / 2);
  const origin = new Vector3(Math.round(middle.x), 0, Math.round(middle.z));
  const deck = (s: number) => strand.route.getElevation(s);
  const place = (s: number, d: number, up: number): Point => {
    const p = strand.point(s, d, up, { x: 0, y: 0, z: 0 });
    return [p.x - origin.x, p.y, p.z - origin.z];
  };

  // The deck. Its top lies under the asphalt, and shows on the footways on both sides
  const rows = Math.round((last - first) / 24);
  const along = (i: number, d: number, up: number) => place(first + ((last - first) * i) / rows, d, up);
  b.use({ ...PAINT, rough: 0.7, metal: 0, grain: PLATES }).sweep([[-31, 0], [-31, -0.6], [-23, -3.3], [7, -3.3], [15.4, -0.6], [15.4, 0]], rows + 1, along);
  b.use({ color: 0x55585a, rough: 0.95 }).sweep([[15.4, 0], [10.9, 0], [10.9, -0.3], [-26.4, -0.3], [-26.4, 0], [-31, 0]], rows + 1, along);

  for (const s of towers) {
    const turn = -strand.route.getHeading(s), y = deck(s);
    for (const d of CABLES) {
      const [x, , w] = place(s, d, 0);
      const foot = Math.min(map.ground(x + origin.x, w + origin.z), SEA_Y) - 6;
      b.use({ ...PAINT, grain: LIT_PLATES }).at(x, 0, w, () => {
        leg(b, foot, y, [4.6, 7.4], [4.4, 7]);
        leg(b, y, TOP, [4.4, 7], [3.2, 5.4]);
        // The saddle that the cable lies in
        b.at(0, TOP + 1, 0, () => b.box(3.8, 2.4, 7.4, 0.5));
      }, 0, turn);
      b.use({ color: 0x8d8b84, rough: 0.9 }).at(x, SEA_Y + 0.5, w, () => b.box(11, 5, 14, 0.6), 0, turn);
      b.use({ color: 0xff2a1f, glow: -14 }).at(x, TOP + 3, w, () => b.box(0.9, 0.9, 0.9, 0.2));
    }
    // Beams between the legs: at the top, half way up, and under the deck
    const [x, , w] = place(s, (CABLES[0] + CABLES[1]) / 2, 0), wide = Math.hypot(...[0, 2].map((k) => place(s, CABLES[1], 0)[k] - place(s, CABLES[0], 0)[k]) as [number, number]);
    for (const [at, high] of [[TOP - 4.5, 6.5], [(TOP + y) / 2 + 8, 6], [y - 8.2, 7]]) {
      b.use({ ...PAINT, grain: LIT_PLATES }).at(x, at, w, () => {
        b.box(wide - 3, high, 4.2, 0.3);
        for (const side of [-1, 1]) {
          const edge = side * (wide / 2 - 1.8), low = -high / 2;
          for (const front of [-1, 1]) {
            const corner: Point[] = [[edge, low - 5, front * 1.6], [edge - side * 5, low + 0.1, front * 1.6], [edge, low + 0.1, front * 1.6]];
            if (side * front > 0) corner.reverse();
            b.face(corner[0], corner[1], corner[2], corner[2]);
          }
          const [p, q] = [[edge, low - 5], [edge - side * 5, low + 0.1]];
          const slope: Point[] = [[p[0], p[1], -1.6], [p[0], p[1], 1.6], [q[0], q[1], 1.6], [q[0], q[1], -1.6]];
          if (side < 0) slope.reverse();
          b.face(slope[0], slope[1], slope[2], slope[3]);
        }
      }, 0, turn);
    }
  }

  const lowest = deck((a + z) / 2) + 4;
  const height = (s: number) => {
    if (s < a) { const t = (s - first) / (a - first), y = deck(first) + 1; return y + (TOP - y) * t - Math.sin(t * Math.PI) * 3; }
    if (s > z) { const t = (last - s) / (last - z), y = deck(last) + 1; return y + (TOP - y) * t - Math.sin(t * Math.PI) * 3; }
    return lowest + (TOP - lowest) * ((2 * (s - a)) / (z - a) - 1) ** 2;
  };
  const lamp = (s: number) => ({ color: 0x6d7478, rough: 0.6, grain: 1 + (s - first) / (last - first) });
  const cable = (from: number, to: number, hang: boolean) => {
    const count = Math.round((to - from) / HANGERS);
    for (const d of CABLES) {
      const out = d < 0 ? -0.62 : 0.62;
      let before = from;
      for (let k = 0; k <= count; k++) {
        const s = from + ((to - from) * k) / count;
        const at = (s: number, across: number, lift: number): Point => { const [x, , w] = place(s, d + across, 0); return [x, height(s) + lift, w]; };
        if (k) {
          b.use({ color: 0xa4acb0, rough: 0.45, metal: 0.4 }).bar(at(before, 0, 0), at(s, 0, 0), 0.36, 8);
          // One row of lamps for those on the road, one for those on the shore
          b.use(lamp(s));
          for (const [across, lift] of [[-out * 0.6, 0], [out * 0.5, 0.25]]) b.bar(at(before, across, lift), at(s, across, lift), 0.03, 4);
        }
        if (hang && k && k < count) {
          const top = at(s, 0, 0), foot = deck(s) + 0.1;
          if (top[1] - foot > 1.5) {
            for (const way of [-0.35, 0.35]) { const [x, , w] = place(s + way, d, 0); b.use({ color: 0x8f979b, rough: 0.5, metal: 0.4, grain: ROPE }).bar([x, foot, w], [x, top[1], w], 0.045, 4); }
            const [x, , w] = place(s, d + out * 0.3, 0);
            b.use(lamp(s)).bar([x, foot + 1.2, w], [x, top[1] - 0.4, w], 0.025, 4);
          }
        }
        before = s;
      }
    }
  };
  cable(a, z, true);
  cable(first, a, false);
  cable(z, last, false);
  // What the cables pull at
  for (const s of [first, last]) {
    for (const d of CABLES) {
      const [x, y, w] = place(s, d + (d < 0 ? -0.6 : 1), 0), foot = Math.min(map.ground(x + origin.x, w + origin.z), y - 2) - 3;
      b.use({ color: 0x9b988f, rough: 0.9 }).at(x, (y + 2.4 + foot) / 2, w, () => b.box(3.4, y + 2.4 - foot, 9, 0.5), 0, -strand.route.getHeading(s));
    }
  }
  const mesh = new Mesh(b.build(), bridgeMaterial());
  mesh.position.copy(origin);
  return mesh;
}

/** Whether the road is carried by this bridge here, so that it needs no concrete of its own. */
export function onBosphorusBridge(map: D100Map, s: number) {
  if (!map.meta.bosphorus) return false;
  const [start, end] = map.meta.bosphorus;
  return s > start + 20 - SPANS[0] && s < end - 20 + SPANS[1];
}

/** A hull with a pointed bow, along -z, as sections from the stern to the bow. */
function hull(b: Builder, length: number, width: number, high: number, paint: number, below: number) {
  const sections = [[-0.5, 0.82, 1], [-0.42, 1, 1], [0.2, 1, 1], [0.36, 0.74, 1.08], [0.45, 0.36, 1.2], [0.5, 0.04, 1.32]];
  const at = (i: number, x: number, y: number): Point => [x * width * 0.5 * sections[i][1], y > 0.5 ? y * high * sections[i][2] : y * high, -sections[i][0] * length + (y > 0.5 && i === 5 ? -length * 0.02 : 0)];
  b.use({ color: below, rough: 0.6 }).sweep([[-0.94, 0.3], [-0.86, -0.25], [0.86, -0.25], [0.94, 0.3]], 6, at);
  b.use({ color: paint, rough: 0.5 }).sweep([[-1, 1], [-0.94, 0.3]], 6, at).sweep([[0.94, 0.3], [1, 1]], 6, at);
  for (let i = 0; i < 5; i++) b.face(at(i, -1, 0.9), at(i, 1, 0.9), at(i + 1, 1, 0.9), at(i + 1, -1, 0.9));
  b.face(at(0, 1, 1), at(0, -1, 1), at(0, -0.9, -0.25), at(0, 0.9, -0.25));
}

const GLASS = { color: 0x1c2a33, rough: 0.15, metal: 0.3, glow: 0 };
const WARM = { color: 0xffd9a0, rough: 0.4, glow: -1.5 };

/** One of the white ferries between the two sides of the city, with a yellow funnel. */
export function ferry(b: Builder) {
  hull(b, 62, 12, 3.4, 0xe9e9e4, 0x23262b);
  const storey = (y: number, w: number, d: number, back: number) => {
    b.use({ color: 0xeeeeea, rough: 0.5 }).at(0, y + 1.35, back, () => b.box(w, 2.7, d, 0.15));
    b.use(GLASS).at(0, y + 1.6, back, () => b.box(w + 0.1, 1.15, d - 2));
    b.use(WARM).at(0, y + 2.32, back, () => b.box(w + 0.14, 0.16, d - 2));
  };
  storey(3, 10.4, 44, 3);
  storey(5.7, 9.4, 36, 5);
  storey(8.4, 6, 8, -8);
  b.use({ color: 0xe2a51d, rough: 0.5 }).at(0, 8.4, 10, () => b.post(1.7, 1.5, 6, 12));
  b.use({ color: 0x1b1b1c, rough: 0.6 }).at(0, 14.4, 10, () => b.post(1.52, 1.5, 1.3, 12));
  b.use({ color: 0xd8d8d4, rough: 0.5 }).at(0, 11, -8, () => b.post(0.18, 0.1, 9, 6));
}

/** A ship on its way between the seas, with its bridge at the stern. */
export function freighter(b: Builder, sort: number) {
  const long = 130 + sort * 24, wide = 21;
  hull(b, long, wide, 8.5, [0x7d2a22, 0x1f3550, 0x24292c][sort % 3], 0x6b2a22);
  const back = long * 0.38;
  b.use({ color: 0xe6e6e0, rough: 0.5 }).at(0, 14, back, () => b.box(16, 13, 13, 0.3));
  b.use(GLASS).at(0, 18.4, back - 0.2, () => b.box(18, 1.4, 12.8));
  for (const y of [10.5, 13.2, 15.9]) b.use(WARM).at(0, y, back - 0.1, () => b.box(13, 0.7, 13));
  b.use({ color: 0xc98d22, rough: 0.5 }).at(0, 20.5, back + 3, () => b.box(4, 6, 5, 0.4));
  if (sort % 2) {
    const colors = [0xa63a2a, 0x2c5f8a, 0xc9c4b6, 0x3f6b4a, 0xb9782c, 0x7a7f82];
    for (let k = 0; k < 7; k++) for (let j = 0; j < 3; j++) {
      const up = 1 + ((k * 7 + j * 5 + sort) % 3);
      for (let i = 0; i < up; i++) b.use({ color: colors[(k * 5 + j * 3 + i * 2 + sort) % 6], rough: 0.7 }).at((j - 1) * 5.6, 9.2 + i * 2.6, back - 15 - k * 12.6, () => b.box(5.3, 2.5, 12));
    }
  } else {
    b.use({ color: 0x8c5a3c, rough: 0.7 }).at(0, 8.6, -long * 0.06, () => b.box(13, 2, long * 0.66, 0.2));
    for (const at of [-0.28, 0, 0.2]) {
      b.use({ color: 0xd8c48a, rough: 0.5 }).at(0, 8, long * at, () => b.post(0.8, 0.6, 15, 8));
      b.bar([0, 21, long * at], [0, 15, long * at - 15], 0.35, 5);
    }
  }
  b.use({ color: 0xffffff, glow: -12 }).at(0, 25, back, () => b.box(0.7, 0.7, 0.7));
}
