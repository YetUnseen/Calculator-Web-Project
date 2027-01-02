import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector4, type Scene } from 'three';
import { damp } from '../core/math';
import { lit, ORDER } from '../render/shared';
import { act, type Act } from './poses';
import { BONES, mix, POSE_SIZE, solve, type PoseRow } from './skeleton';

/** What somebody looks like, as colours: skin, top, trousers, shoes, hair, cap. */
export interface PersonLooks {
  skin: number; top: number; trousers: number; shoes: number; hair: number; cap: number;
  head: 'short' | 'long' | 'cap' | 'shaved';
  /** 0 to 1. */
  beard: number;
  /** Sleeves that end above the elbow. */
  bare: boolean;
}

const KINDS = 7;
let shape: BufferGeometry | null = null;

/** Unpacks the person made by tools/person/person.py. */
function geometry() {
  if (shape) return shape;
  const scope = globalThis as { HIGHWAY_PERSON?: string };
  // Without the file there is nobody, and the rest of the game goes on
  const bytes = scope.HIGHWAY_PERSON ? Uint8Array.from(atob(scope.HIGHWAY_PERSON), (c) => c.charCodeAt(0)) : new Uint8Array(8);
  delete scope.HIGHWAY_PERSON;
  const view = new DataView(bytes.buffer), count = view.getUint32(0, true), triangles = view.getUint32(4, true);
  const places = new Float32Array(count * 3);
  for (let i = 0, from = new Int16Array(bytes.buffer, 8, count * 3); i < from.length; i++) places[i] = from[i] * 1e-4;
  let at = 8 + count * 6;
  const faces = new Uint16Array(bytes.buffer.slice(at, at += triangles * 6));
  const facing = new Float32Array(count * 3);
  for (let i = 0, from = new Int8Array(bytes.buffer, at, count * 3); i < from.length; i++) facing[i] = from[i] / 127;
  at += count * 3;
  shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(places, 3));
  shape.setAttribute('normal', new BufferAttribute(facing, 3));
  shape.setAttribute('aPart', new BufferAttribute(bytes.slice(at, at + count * 4), 4));
  shape.setIndex(new BufferAttribute(faces, 1));
  return shape;
}

/** Moves a place by its two bones, and folds away what is not worn. */
const SKIN = {
  pars: `attribute vec4 aPart; uniform mat4 uBones[${BONES.length}]; uniform float uWorn[${KINDS}];`,
  bone: 'mat4 bone=uBones[int(aPart.y+.5)]*(aPart.w/255.)+uBones[int(aPart.z+.5)]*(1.-aPart.w/255.);',
  // The belt stays below the shirt, however somebody bends
  place: 'vec3 rest=position; if(aPart.x>1.5&&aPart.x<2.5) rest.xz*=1.-.14*smoothstep(.91,.96,rest.y); transformed=(bone*vec4(rest,1.)).xyz; if(uWorn[int(aPart.x+.5)]<.5) transformed=(uBones[0]*vec4(0.,1.,0.,1.)).xyz;'
};

/** Somebody on foot. */
export class Person {
  readonly mesh: Mesh;
  /** Whether there is anything to see, as the file with the model may not have arrived. */
  readonly exists: boolean;
  private readonly uniforms = {
    uBones: { value: BONES.map(() => new Matrix4()) },
    uWorn: { value: new Float32Array(KINDS).fill(1) },
    uTones: { value: Array.from({ length: KINDS }, () => new Color()) },
    /** How much beard, whether the head is shaved, and whether the arms are bare. */
    uFace: { value: new Vector4() }
  };
  private readonly pose: PoseRow = new Float32Array(POSE_SIZE);
  private readonly wanted: PoseRow = new Float32Array(POSE_SIZE);
  private fresh = true;

  constructor(scene: Scene) {
    const { uniforms } = this;
    const material = lit(new MeshStandardMaterial({ roughness: 0.85 }), {
      key: 'person',
      uniforms,
      vertexPars: `${SKIN.pars} varying vec3 vRest; varying float vKind;`,
      vertexNormal: `${SKIN.bone} objectNormal=mat3(bone)*objectNormal;`,
      vertex: `vRest=position; vKind=aPart.x; ${SKIN.place}`,
      fragmentPars: /* glsl */`varying vec3 vRest; varying float vKind; uniform vec3 uTones[${KINDS}]; uniform vec4 uFace; float gRough;
        float weave(vec2 p){ vec2 q=fract(vec2(p.x*.1031,p.y*.1137)); q+=dot(q,q.yx+33.33); return fract((q.x+q.y)*q.x); }`,
      color: /* glsl */`{
        int kind=int(vKind+.5); vec3 P=vRest; vec3 tone=uTones[kind]; gRough=.88; float side=abs(P.x), fine=smoothstep(5.,1.5,distance(vWorld,cameraPosition));
        if(kind==0){
          gRough=.56; vec3 skin=tone;
          if(P.y>1.56){
            // Warmer where the blood is, a shade of beard, then lips, brows and eyes
            float cheek=exp(-pow(length(vec3(side-.043,P.y-1.655,P.z+.07)/vec3(.03,.026,.05)),2.)), ear=smoothstep(.074,.086,side), nose=exp(-pow(length(vec2(side,P.y-1.653)/vec2(.018,.018)),2.))*step(P.z,-.08);
            tone=mix(tone,tone*vec3(1.12,.8,.74),clamp(cheek*.5+ear*.45+nose*.4,0.,.7));
            float jaw=smoothstep(1.652,1.628,P.y-max(0.,side-.045)*.9)*smoothstep(.035,.0,P.z)*smoothstep(1.555,1.585,P.y), lash=smoothstep(.014,.008,abs(P.y-1.634))*smoothstep(.04,.03,side)*step(P.z,-.07);
            tone=mix(tone,uTones[4]*.8+tone*.12,clamp(max(jaw,lash)*uFace.x,0.,.92));
            float lips=smoothstep(1.,.55,length(vec2(side/.027,(P.y-1.6155)/.0088)))*step(P.z,-.07); tone=mix(tone,skin*vec3(.86,.52,.5),lips*.75); tone*=1.-.55*smoothstep(.0022,.0008,abs(P.y-1.6158))*step(side,.022)*step(P.z,-.074);
            float brow=smoothstep(.006,.0035,abs(P.y-(1.7045+side*.05)))*smoothstep(.0105,.014,side)*smoothstep(.053,.046,side)*step(P.z,-.055); tone=mix(tone,uTones[4]*.7,brow*.9);
            vec2 e=vec2(side-.031,P.y-1.6855); float eye=smoothstep(1.,.86,length(e/vec2(.0125,.0064)))*step(P.z,-.07);
            vec3 ball=mix(vec3(.62,.6,.57),vec3(.045,.028,.02),smoothstep(.0062,.0052,length(e))); tone=mix(tone,ball,eye); gRough=mix(gRough,.25,eye); tone*=1.-.5*smoothstep(.0035,.0005,abs(length(e/vec2(.0125,.0064))-1.05)*.0064)*step(P.z,-.07)*(1.-eye);
            // Shaved to a shadow, above a line round the head
            float line=P.z<-.03?1.748:P.z<.035?1.70:1.62; tone=mix(tone,uTones[4]*.6+tone*.25,smoothstep(line-.006,line+.006,P.y)*uFace.y*(1.-ear)*.85);
          }
        } else if(kind==1){
          float arm=dot(vec2(side-.19,1.43-P.y),vec2(.7071)), sleeve=step(.19,side)*step(P.y,1.46);
          if(uFace.z>.5&&sleeve>.5&&arm>.19){ tone=uTones[0]; gRough=.56; }
          else {
            float n=weave(floor(P.xy*520.)+floor(P.zz*520.)); tone*=mix(1.,.9+.2*n,fine);
            // The collar, and a zip down the front
            tone*=1.-.35*smoothstep(1.492,1.5,P.y)*step(side,.1);
            if(uFace.z<.5) tone=mix(tone,tone*.45+.03,smoothstep(.006,.003,side)*step(P.z,0.)*step(.872,P.y));
            if(uFace.z>.5&&arm>.18&&sleeve>.5) tone*=.72;
            if(uFace.z<.5&&arm>.5) tone*=.7;
          }
        } else if(kind==2){
          float n=weave(floor(vec2(P.x+P.z,P.y)*700.)); tone*=mix(1.,.86+.28*n,fine);
          tone*=1.-.3*smoothstep(.004,.001,abs(P.z-.004))*step(.1,side);
          if(P.y>.965) tone=vec3(.016,.013,.011);
        } else if(kind==3){
          gRough=.6; tone=mix(tone,vec3(.55),smoothstep(.026,.021,P.y));
        } else if(kind==4||kind==6){
          float a=atan(P.x,P.z); float s=.5+.5*sin(a*46.+sin(P.y*70.)*1.6); tone*=mix(1.,.62+.6*s,fine); gRough=.55;
        } else if(kind==5) tone*=1.-.25*smoothstep(.0016,.0005,abs(fract(atan(P.x,P.z-.012)*.95493)-.5)*.1)*step(1.75,P.y);
        diffuseColor.rgb=tone*(1.-.18*uWet*step(.5,vKind));
        gOpen=.62+.38*smoothstep(.0,.5,P.y+.22);
      }`,
      surface: 'roughnessFactor=gRough*(1.-.25*uWet);',
      // Never quite dark, or nobody could see where the fists are
      lit: 'reflectedLight.directDiffuse+=diffuseColor.rgb*(.05+.16*uNight)*(.6+.4*normal.z);',
      liteLit: 'light+=vec3(.05+.16*uNight);',
      lamps: true
    });
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uBones: uniforms.uBones, uWorn: uniforms.uWorn });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SKIN.pars}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${SKIN.bone} ${SKIN.place}`);
    };
    depth.customProgramCacheKey = () => 'person-depth';
    this.mesh = new Mesh(geometry(), material);
    this.exists = geometry().index!.count > 0;
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = this.mesh.visible = this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = ORDER.prop;
    scene.add(this.mesh);
  }

  dress({ skin, top, trousers, shoes, hair, cap, head, beard, bare }: PersonLooks) {
    const { uTones, uWorn, uFace } = this.uniforms;
    [skin, top, trousers, shoes, hair, cap, hair].forEach((tone, i) => uTones.value[i].setHex(tone));
    uWorn.value.set([1, 1, 1, 1, head === 'short' || head === 'long' ? 1 : 0, head === 'cap' ? 1 : 0, head === 'long' ? 1 : 0]);
    uFace.value.set(beard, head === 'cap' || head === 'shaved' ? 1 : 0, bare ? 1 : 0, 0);
  }

  /**
   * @param at where they stand and which way they look
   * @param t seconds since they began with what they do, `clock` seconds that always go on
   * @param flip whether left and right are swapped, so that two who fight both turn their chest to the camera
   */
  show(at: Matrix4, what: Act, t: number, clock: number, pace: number, flip: boolean, dt: number) {
    act(what, t, clock, pace, this.wanted);
    // From one thing to the next without a jump, yet quick enough for a punch
    mix(this.pose, this.wanted, this.fresh ? 1 : damp(what === 'walk' || what === 'guard' || what === 'cheer' ? 14 : 34, dt));
    this.fresh = false;
    solve(this.pose, flip, this.uniforms.uBones.value);
    this.mesh.matrix.copy(at);
    this.mesh.matrixWorldNeedsUpdate = true;
    this.mesh.visible = true;
  }

  hide() {
    this.mesh.visible = false;
    this.fresh = true;
  }
}
