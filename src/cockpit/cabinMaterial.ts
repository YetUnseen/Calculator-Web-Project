import { Color, DoubleSide, MeshStandardMaterial, Vector3, Vector4 } from 'three';
import { lit } from '../render/shared';

/** What a surface inside the car is made of; the fourth number of `aSurface`. */
export const STUFF = { plain: 0, soft: 1, leather: 2, carbon: 3, suede: 4, wood: 5, brushed: 6 } as const;

/** Shared by everything in the cabin, so that sunlight falls in through the windows. */
export const cabinUniforms = () => ({
  uSunIn: { value: new Vector3(0, 1, 0) },
  /** Front and rear of the glasshouse, height of the window sills, and of the roof. */
  uHouse: { value: new Vector4() },
  /** Where the roof begins, half the width at the sills, half the width of the roof, and where the door pillar is. */
  uHouse2: { value: new Vector4() },
  uAmbient: { value: new Color(0x2aa8ff) }
});
export type CabinUniforms = ReturnType<typeof cabinUniforms>;

export function cabinMaterial(uniforms: CabinUniforms) {
  return lit(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide }), {
    key: 'cabin',
    uniforms,
    vertexPars: 'attribute vec4 aSurface; varying vec4 vSurface; varying vec3 vP, vN;',
    vertex: 'vSurface=aSurface; vP=position; vN=normal;',
    fragmentPars: /* glsl */`
      varying vec4 vSurface; varying vec3 vP, vN; uniform vec3 uSunIn, uAmbient; uniform vec4 uHouse, uHouse2;
      vec2 gGrain; float gR, gM;
      float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
      vec2 c2(vec2 p){ vec2 i=floor(p), f=fract(p); float a=9., b=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 r=o+vec2(h2(i+o),h2(i+o+7.7))-f; float d=dot(r,r); if(d<a){ b=a; a=d; } else b=min(b,d); } return sqrt(vec2(a,b)); }
      /** Whether the sun reaches a place through one of the windows. */
      float sunlit(vec3 p){
        vec3 d=uSunIn; if(d.y<-.02) return 0.;
        float belt=uHouse.z, roof=uHouse.w; float best=1e3, open=0.;
        // Side windows
        float half_=mix(uHouse2.y,uHouse2.z,.35); float t=((d.x>0.?half_:-half_)-p.x)/(abs(d.x)<1e-4?1e-4:d.x);
        if(t>0.){ best=t; vec3 h=p+d*t; open=smoothstep(belt+.01,belt+.03,h.y)*smoothstep(roof-.06,roof-.08,h.y)*smoothstep(uHouse.x+.14,uHouse.x+.18,h.z)*smoothstep(uHouse.y,uHouse.y-.04,h.z)*smoothstep(.05,.07,abs(h.z-uHouse2.w)); }
        // Windscreen
        vec3 n=vec3(0.,uHouse2.x-uHouse.x,-(roof-belt)); float k=dot(n,d); vec3 o=vec3(0.,belt,uHouse.x);
        if(abs(k)>1e-4){ t=dot(o-p,n)/k; if(t>0.&&t<best){ vec3 h=p+d*t; if(h.y<roof){ best=t; float w=mix(uHouse2.y,uHouse2.z,(h.y-belt)/(roof-belt))-.07; open=smoothstep(belt,belt+.02,h.y)*smoothstep(roof-.02,roof-.05,h.y)*smoothstep(w,w-.025,abs(h.x)); } } }
        t=(roof-p.y)/max(d.y,1e-4); if(t<best&&t>0.) open=0.;
        return open;
      }`,
    color: /* glsl */`
    {
      vec3 up=abs(vN); vec2 q=up.y>.6?vP.xz:up.x>.6?vP.zy:vP.xy; float stuff=vSurface.w; gGrain=vec2(0.); gR=vSurface.x; gM=vSurface.y;
      if(stuff<2.5||(stuff>3.5&&stuff<4.5)) diffuseColor.rgb*=2.6; float dist=length(vWorld-cameraPosition); float fine=smoothstep(1.6,.5,dist);
      if(stuff>.5&&stuff<2.5){
        float size=stuff<1.5?420.:300.; vec2 c=c2(q*size); float edge=smoothstep(.0,.35,c.y-c.x);
        diffuseColor.rgb*=mix(1.,.86+.2*edge,fine); gGrain=(vec2(n2(q*size),n2(q*size+31.))-.5)*.5*fine; gR+=(1.-edge)*.12*fine;
        diffuseColor.rgb*=.9+.2*n2(q*9.);
      } else if(stuff>2.5&&stuff<3.5){
        vec2 w=q*230.; float a=mod(floor(w.x)+floor(w.y),4.); vec2 f=fract(w); bool over=mod(floor(w.x)-floor(w.y),4.)<2.;
        float shine=over?abs(f.x-.5):abs(f.y-.5); diffuseColor.rgb=mix(vec3(.012),vec3(.05),1.-shine*1.6)*(over?1.25:.8); gGrain=over?vec2((f.x-.5)*.7,0.):vec2(0.,(f.y-.5)*.7); gGrain*=fine; gR=.2; gM=.2; a*=0.;
      } else if(stuff>3.5&&stuff<4.5){
        float n=n2(q*900.)*.5+n2(q*330.)*.3+n2(q*14.)*.4; diffuseColor.rgb*=.78+.36*n; gR=.97;
      } else if(stuff>4.5&&stuff<5.5){
        float n=n2(vec2(q.x*6.,q.y*150.)+n2(q*8.)*5.); float ring=.5+.5*sin((q.y+n2(q*vec2(3.,18.))*.05)*330.); diffuseColor.rgb=mix(vec3(.1,.035,.012),vec3(.3,.13,.045),n*.5+ring*.4); gR=.16;
      } else if(stuff>5.5){ float n=n2(vec2(q.x*14.,q.y*1900.)); diffuseColor.rgb*=.75+.45*n; gGrain=vec2(0.,(n-.5)*.35)*fine; }
    }`,
    surface: 'roughnessFactor=clamp(gR,.04,1.); metalnessFactor=gM;',
    normal: '{ vec3 t=normalize(cross(normal,vec3(.31,.9,.29))); normal=normalize(normal+t*gGrain.x+cross(normal,t)*gGrain.y); }',
    emissive: 'totalEmissiveRadiance+=vSurface.z>0.?vColor.rgb*vSurface.z:uAmbient*(-vSurface.z*(.05+uNight));',
    lit: /* glsl */`
    {
      float sun=sunlit(vP)*.82; reflectedLight.directDiffuse*=sun; reflectedLight.directSpecular*=sun;
      // The sky comes in through the windows only, mostly from ahead and above the sills
      float high=smoothstep(uHouse.z-.5,uHouse.z+.12,vP.y); vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.);
      float see=mix(.45,1.15,high)*(.5+.5*clamp(n.y*.35+.5+n.z*.0,0.,1.));
      reflectedLight.indirectDiffuse*=see; reflectedLight.indirectSpecular*=see*.75;
      // Light that comes back off the road and the seats
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(uAmbient*uNight*.012+vec3(.012,.014,.017)*uNight);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(uHorizon*.2+uZenith*.12)*(1.-uTunnel)*(.6+.4*high);
    }`,
    fog: false,
    lampDiffuse: 1
  });
}
