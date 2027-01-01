import { LANE, wide } from '../core/lanes';
import { DoubleSide, MeshStandardMaterial, type Side } from 'three';
import { lit } from '../render/shared';
import { LAMP_SPACING } from './RoadNetwork';

/** For everything made with `Builder`: colour, roughness, metal and glow come from the vertices. */
export function propMaterial(side?: Side, key = 'prop') {
  return lit(new MeshStandardMaterial({ vertexColors: true, ...(side === undefined ? {} : { side }) }), {
    key,
    vertexPars: 'attribute vec4 aSurface; varying vec4 vSurface; varying vec3 vUp;',
    vertex: `vSurface=aSurface; vUp=normal;
      #ifdef USE_INSTANCING
        vUp=mat3(instanceMatrix)*vUp;
      #endif`,
    fragmentPars: 'varying vec4 vSurface; varying vec3 vUp; vec2 gBump, gAt; float gRough, gMetal;',
    color: /* glsl */`
    {
      vec3 P=vWorld+uOrigin; vec3 up=normalize(vUp);
      vec2 q=abs(up.y)>.7?P.xz:abs(up.x)>abs(up.z)?P.zy:P.xy; float near=smoothstep(70.,12.,length(vWorld-cameraPosition));
      gRough=vSurface.x; gMetal=vSurface.y; gBump=vec2(0.); gAt=q;

#ifdef LITE
      if(vSurface.w<0.) diffuseColor.rgb*=.62+.6*texture2D(tMacro,q/9.).b;
      else if(vSurface.w>0.){
        vec4 k=relief(CONCRETE,q/2.4); float grain=min(mod(vSurface.w,2.),1.); diffuseColor.rgb*=mix(1.,(.5+k.b*.85)*.97,grain); gOpen=mix(1.,.8,grain);
      }
      gSun=vSurface.w>1.9?0.:1.;
#else
      if(vSurface.w<0.){
        // Roof tiles: rows across the slope, each a wave of clay, with moss and new ones among the old
        vec2 fall=normalize(up.xz+1e-4); vec2 t=vec2(dot(P.xz,vec2(-fall.y,fall.x)),dot(P.xz,fall)/max(up.y,.3))/vec2(.24,.36); vec2 id=floor(t), f=fract(t);
        vec4 m=texture2D(tMacro,q/14.); float px=max(fwidth(t.x),fwidth(t.y)), fine=smoothstep(.7,.25,px); float odd=fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5);
        float wave=sin(f.x*6.2832); diffuseColor.rgb*=(.62+.62*m.r)*mix(1.,(.78+.44*odd)*(.82+.22*wave)*(1.-.45*smoothstep(.82,1.,f.y)),fine);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.088,.06),smoothstep(.55,.8,m.b)*.5); gBump=vec2(0.); gRough=.9;
      } else if(vSurface.w>0.){
        gAt=q/2.4; vec4 k=relief(CONCRETE,gAt), m=texture2D(tMacro,q/vec2(32.,16.)); vec3 kf=finish(CONCRETE,gAt).xyz;
        float grain=min(mod(vSurface.w,2.),1.);
        diffuseColor.rgb*=mix(1.,(.5+k.b*.85)*(.7+m.w*.55),grain);
        gBump=slope(k)*grain*near*1.1; gRough=mix(gRough,gRough*(kf.y/.84),grain); gOpen=mix(1.,kf.x,grain*near);
      } else if(vSurface.y>.35&&vSurface.z==0.){
        // Galvanised steel: posts, rails, gantries
        gAt=q/1.3; vec4 k=relief(STEEL,gAt); vec3 kf=finish(STEEL,gAt).xyz;
        diffuseColor.rgb*=.5+k.z*.9; diffuseColor.rgb=mix(vec3(.17,.075,.035)*(.6+k.z),diffuseColor.rgb,kf.z);
        gRough=mix(.85,clamp(gRough*kf.y*2.,.12,1.),kf.z); gMetal*=kf.z; gBump=slope(k)*near; gOpen=kf.x;
      } else if(vSurface.z==0.){
        // Painted things are never perfectly flat
        gAt=q/1.7; vec4 k=relief(PLASTER,gAt); diffuseColor.rgb*=.9+.16*k.z; gRough=clamp(gRough*(.82+.3*k.z),.05,1.); gBump=slope(k)*.16*near;
      }
#endif
      float snow=uSnow*smoothstep(.45,.8,up.y)*step(vSurface.z,.01);
      diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.25*uWet*step(.01,vSurface.w)),vec3(.82,.86,.92),snow*.9);
    }`,
    surface: 'roughnessFactor=mix(gRough,gRough*.45,uWet*step(vSurface.z,.01)); metalnessFactor=gMetal;',
    normal: 'normal=tilted(normal,gAt,gBump);',
    emissive: 'totalEmissiveRadiance+=vColor.rgb*(vSurface.z>0.?vSurface.z:-vSurface.z*uNight);',
    lit: `if(vSurface.w>1.9){ // inside a tunnel
      reflectedLight.indirectDiffuse=reflectedLight.indirectDiffuse*.03+diffuseColor.rgb*vec3(1.,.8,.55)*(.16+.1*max(-normalize(vUp).y,0.)); reflectedLight.indirectSpecular*=.12; }`,
    liteLit: 'if(vSurface.w>1.9) light=light*.03+vec3(1.,.8,.55)*(.16+.1*max(-N.y,0.))+vLamps; light*=1.-.4*gMetal*step(.35,gMetal);'
  });
}

/** For streets that lie on the land: drawn as if a little nearer, so the coarse ground does not show through. */
export function streetMaterial() {
  const material = propMaterial();
  material.polygonOffset = true;
  material.polygonOffsetFactor = -3;
  material.polygonOffsetUnits = -6;
  return material;
}

export const doubleSidedPropMaterial = () => propMaterial(DoubleSide, 'prop2');

/** A width or a place across the road, for GLSL. */
const W = LANE.toFixed(3);
const at = (d: number) => `(${wide(d).toFixed(3)})`;

/** GLSL for the light that street lamps throw on the road, from the distance along it and across it. */
const LAMP_POOL = /* glsl */`
float lampPool(float s, float d, float urban){
  float k=(fract(s/${LAMP_SPACING.toFixed(1)}+.5)-.5)*${LAMP_SPACING.toFixed(1)};
  float a=abs(d-${at(-9.45)})-4.2;
  float along=1./(1.+k*k/110.); along*=along;
  float pool=along/(1.+max(a,0.)*max(a,0.)/70.);
  float r=(d-${at(8.4)})*1.; float ks=(fract(s/${LAMP_SPACING.toFixed(1)})-.5)*${LAMP_SPACING.toFixed(1)};
  float side=1./(1.+ks*ks/90.); side*=side;
  return pool+side/(1.+r*r/50.)*urban;
}`;

/** Finds what a wet road mirrors in the picture from the frame before. */
const ROAD_REFLECTION = /* glsl */`
uniform sampler2D uLastFrame; uniform mat4 uLastMatrix; uniform float uReflect;
vec4 mirrored(vec3 from, vec3 dir){
  float stride=.35+length(from-cameraPosition)*.02; vec3 p=from; float jitter=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
  p+=dir*stride*jitter;
  for(int i=0;i<26;i++){
    p+=dir*stride; stride*=1.17;
    vec4 c=uLastMatrix*vec4(p,1.); if(c.w<.1) break;
    vec2 at=c.xy/c.w*.5+.5;
    if(at.x<0.||at.x>1.||at.y<0.||at.y>1.) break;
    float gap=c.w-texture2D(uLastFrame,at).a;
    if(gap>0.&&gap<stride*2.2+.3){
      vec2 rim=smoothstep(vec2(0.),vec2(.12),at)*smoothstep(vec2(0.),vec2(.12),1.-at);
      return vec4(texture2D(uLastFrame,at).rgb,rim.x*rim.y);
    }
  }
  return vec4(0.);
}`;

/** The road surface: asphalt with painted lines, wear, puddles, snow and lamplight. */
export function roadMaterial() {
  return lit(new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), {
    key: 'road',
    vertexPars: 'attribute vec4 aRoad; attribute vec4 aLines; varying vec4 vRoad; varying vec4 vLines; varying vec3 vAlong;attribute vec3 aAlong;',
    vertex: 'vRoad=aRoad; vLines=aLines; vAlong=aAlong;',
    fragmentPars: /* glsl */`
      varying vec4 vRoad, vLines; varying vec3 vAlong;
      vec2 gBump; float gRough, gPuddle, gPool, gDeep;
      ${LAMP_POOL}
      #ifndef LITE
      ${ROAD_REFLECTION}
      #endif
      #ifdef LITE
      float gWide=.004;
      float strip(float x, float at, float width){ return clamp((width*.5+gWide-abs(x-at))/gWide,0.,1.); }
      #else
      float strip(float x, float at, float width){ float w=fwidth(x)+.004; return smoothstep(w,0.,abs(x-at)-width*.5); }
      #endif
      float dashes(float s, float on, float every){ float t=mod(s,every); float w=fwidth(s)+.01; return smoothstep(0.,w,t)*smoothstep(on+w,on,t); }`,
    color: /* glsl */`
    {
      float s=vRoad.x, d=vRoad.y, lampGain=vRoad.z, urban=vRoad.w;
      #ifdef LITE
        gWide=fwidth(d)+.004;
      #endif
      float lineL=vLines.x, lineR=vLines.y, extra=vLines.z, kind=vLines.w;
      float dist=length(vWorld-cameraPosition); float fine=smoothstep(60.,6.,dist);
      vec2 q=vec2(d,s);
      vec4 a=relief(ASPHALT,q/1.44), m=texture2D(tMacro,q/vec2(36.,72.)); vec3 P=vWorld+uOrigin;
      #ifdef LITE
        vec3 af=vec3(.9); vec4 m2=m.gbra, mw=m;
      #else
        vec3 af=finish(ASPHALT,q/1.44).xyz; vec4 m2=texture2D(tMacro,q/vec2(7.2,144.)+.4), mw=texture2D(tMacro,P.xz/256.);
      #endif
      float tone=mix(.5,a.b,.35+.65*fine);
      vec3 c=mix(vec3(.052,.053,.056),vec3(.092,.09,.086),mw.g)*(.45+tone*1.15)*(.78+.44*m.r);

      // Tyres polish and darken two tracks in every lane; oil drips between them
      float side=kind>.5?-1.:1.; float lane=kind>.5?d-${at(-18)}:d;
      float across=(fract(lane/${W}+(kind>.5?.5:0.))-.5)*${W};
      float inLanes=smoothstep(${at(7.6)},${at(7)},abs(kind>.5?lane*1.3:d));
      float rut=(abs(across)-.86)/.3; float tracks=exp(-rut*rut)*inLanes;
      float oil=exp(-across*across/.18)*inLanes*(.4+.6*m2.w);
      c*=1.-tracks*.2*(.5+m2.g)-oil*.22;
      // Joints between strips of paving, patches and cracks
      float seam=strip(fract(lane/${W}+.5)*${W},.12,.03)*inLanes*.55;

#ifndef LITE
      float patchy=smoothstep(.71,.73,texture2D(tMacro,floor(q/vec2(${W},9.))*.173).g)*inLanes*step(.5,fract(floor(s/18.)*.37));
      c*=1.-.24*patchy;
      float crack=smoothstep(.028,.0,abs(m2.b-.52)*fwidth(1.)+abs(texture2D(tMacro,q/vec2(5.,16.)).b-.5))*smoothstep(.55,.7,m.g);
      c*=1.-crack*.6*fine*.7;
      #endif
      c*=1.-seam*fine*.7;
      gRough=mix(.89,af.y,fine)-.07*tracks-.1*oil; gBump=slope(a)*(.12+.88*fine)*.5; gOpen=mix(1.,af.x,fine);

      // Paint
      float white=0., yellow=0.;
      if(kind<.5){
        float lanes=strip(d,-${W},.21)+strip(d,0.,.21)+strip(d,${W},.21);
        white=lanes*dashes(s,3.,12.);
        yellow=strip(d,lineL,.24);
        white+=strip(d,lineR,.24);
        white+=strip(d,${at(7.42)},.27)*dashes(s,1.2,4.)*smoothstep(.55,.75,extra);
      } else {
        white=(strip(d,${at(-16.15)},.21)+strip(d,${at(-19.85)},.21))*dashes(s,3.,12.)+strip(d,${at(-23.8)},.24);
        yellow=strip(d,${at(-12.3)},.24);
      }
      float wear=smoothstep(.12,.45,a.b*.5+m.b*.65-.12*tracks+(1.-fine)*.18);
      white*=wear; yellow*=wear;
      float studs=(kind<.5?strip(d,-${W},.1)+strip(d,0.,.1)+strip(d,${W},.1):strip(d,${at(-16.15)},.1)+strip(d,${at(-19.85)},.1))*dashes(s+4.45,.1,12.);
      c=mix(c,vec3(.72,.72,.69)*(.7+.35*a.b),min(white,1.)*.92);
      c=mix(c,vec3(.72,.4,.03)*(.7+.35*a.b),min(yellow,1.)*.92);
      gRough=mix(gRough,.62,min(white+yellow,1.));

      gPool=lampGain>0.&&uNight>0.?lampPool(s,d,urban)*lampGain:0.; gDeep=max(-lampGain,0.);
      #ifdef LITE
        gSun=1.-clamp(gDeep,0.,1.);
      #endif

      // Water gathers in the tracks and in hollows
      float wet=uWet*(1.-gDeep), snowy=uSnow*(1.-gDeep);
      
      #ifdef LITE
        float hollow=smoothstep(.5,.72,m.g*.62+m.r*.42+tracks*.12);
      #else
        float hollow=smoothstep(.5,.72,m.g*.62+texture2D(tMacro,P.xz/32.).r*.42+tracks*.12);
      #endif
      gPuddle=wet*hollow;
      c*=mix(1.,.55,wet*(.75+.25*hollow));

#ifndef LITE
      if(wet>0.){
        vec2 rain=(texture2D(tRipples,P.xz/2.+floor(uTime*9.)*.217).xy-.5+texture2D(tRipples,P.xz/2.8+floor(uTime*9.+.5)*.391).xy-.5)*fine;
        gBump=mix(gBump*.45,rain*.9,gPuddle);
        gRough=mix(mix(gRough,.34,wet),.035,gPuddle);
      }
#endif

      if(snowy>0.){
        float ruts=tracks*smoothstep(.2,.75,m2.w*.55+m.b*.6)+.35*exp(-across*across*2.2)*inLanes*m2.g;
        float drift=smoothstep(.2,.62,m.r*.45+mw.r*.35+.2+(a.a-.5)*.12-ruts*.62+(abs(d)>${at(7.3)}&&kind<.5?.35:0.));
        float cover=snowy*mix(.18,.96,drift);
        c=mix(c,vec3(.8,.84,.9)*(.85+.15*m.g),cover); gRough=mix(gRough,.7,cover); gBump*=1.-.6*cover;
      }
      diffuseColor.rgb=c;
    }`,
    surface: 'roughnessFactor=clamp(gRough,.03,1.);',
    normal: /* glsl */`
    {
      vec3 f=normalize((viewMatrix*vec4(vAlong,0.)).xyz); vec3 r=normalize(cross(f,normal));
      normal=normalize(normal+r*gBump.x+f*gBump.y);
    }`,
    lit: /* glsl */`
    {
      reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,diffuseColor.rgb*vec3(1.,.8,.55)*.5,gDeep);
      reflectedLight.indirectSpecular*=1.-.9*gDeep;
      reflectedLight.directDiffuse+=uLampColor*gPool*diffuseColor.rgb*uNight*5.;
      if(uReflect>0.&&(gRough<.5)){
        vec3 v=normalize(vWorld-cameraPosition); vec3 n=normalize(transformNormalByInverseViewMatrix(normal,viewMatrix));
        vec3 dir=reflect(v,normalize(mix(vec3(0.,1.,0.),n,.55)));
        float fres=.02+.98*pow(clamp(1.-dot(-v,n),0.,1.),5.);
        vec4 hit=mirrored(vWorld,normalize(dir));
        float mirrorish=smoothstep(.5,.05,gRough);
        reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,hit.rgb*fres*1.05,hit.a*uReflect*(.45+.55*mirrorish));
      }
    }`,
    liteLit: /* glsl */`
      light=mix(light,vec3(1.,.8,.55)*.5,gDeep)+uLampColor*gPool*uNight*5.;
      if(uWet>0.){ // the sky above, mirrored at a low angle
        vec3 v=normalize(vWorld-cameraPosition); float k=1.-clamp(-v.y,0.,1.); k*=k; k*=k*k; extra=skyBase(vec3(v.x,abs(v.y),v.z))*k*mix(.28,.85,gPuddle)*uWet*(1.-gDeep);
      }`,
    lampDiffuse: 0
  });
}

/** The strips of ground beside the road. They match the open ground they run into. */
export { groundMaterial } from './Terrain';
