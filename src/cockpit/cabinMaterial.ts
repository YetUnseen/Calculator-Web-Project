import { Color, DoubleSide, Matrix4, MeshStandardMaterial, Vector2, Vector3, Vector4 } from 'three';
import { lit } from '../render/shared';
import { BONES } from './CabinBuilder';

/** What a surface inside the car is made of; the fourth number of `aSurface`. */
export const STUFF = { plain: 0, soft: 1, leather: 2, carbon: 3, suede: 4, wood: 5, brushed: 6 } as const;

/** How many street lamps shine into the cabin at a time. */
export const LAMPS_INSIDE = 3;

/** Shared by everything in the cabin, so that light falls in through the windows. */
export const cabinUniforms = () => ({
  uSunIn: { value: new Vector3(0, 1, 0) },
  /** From the world to the car's own space. */
  uToCar: { value: new Matrix4() },
  /** Where the things that move are. */
  uBones: { value: Array.from({ length: BONES }, () => new Matrix4()) },
  /** Foot of the windscreen, foot of the rear window, height of the window sills, and of the roof. */
  uHouse: { value: new Vector4() },
  /** Where the roof begins, half the width at the sills, half the width of the roof, and where the door pillar is. */
  uHouse2: { value: new Vector4() },
  /** Height and edge of the dash, and where the roof ends. */
  uDeck: { value: new Vector3() },
  /** Where the wheels are, how far their arches reach, and how high the hubs are: nothing of the cabin shows in there. */
  uWells: { value: new Vector4(99, 99, 0, 0) },
  uWellSide: { value: 9 },
  uAccent: { value: new Color(0x2aa8ff) },
  /** 1 for the driver, whose eyes get used to the shade, 0 for those who look in from the bright street. */
  uInside: { value: 0 },
  /** The street lamps that shine in, in the car's own space, and how brightly. */
  uLampsIn: { value: Array.from({ length: LAMPS_INSIDE }, () => new Vector4()) },
  /** Where the instruments and the screen in the middle are. */
  uScreens: { value: [new Vector2(), new Vector2()] }
});
export type CabinUniforms = ReturnType<typeof cabinUniforms>;

/** The light inside, for both ways to draw. Needs `outside(way)`, the light from around in a direction of the world. */
const LIGHT = /* glsl */`
  /** What share of the light outside arrives at a surface that faces n, in the car's space. Eyes make more of little light. */
  float share(vec3 n){
    vec3 q=n*n; float open=dot(q,mix(vSkyB,vSkyA,step(vec3(0.),n))), around=dot(vSkyA+vSkyB,vec3(.0667));
    return sqrt(open+around+.0015);
  }
  /** The light of the sky and the road that a surface gets through the windows. */
  vec3 windowLight(vec3 n, vec3 world){
    vec3 ahead=-vec3(uToCar[0][2],uToCar[1][2],uToCar[2][2]);
    vec3 sky=outside(normalize(vec3(world.x,max(world.y,-.1)+.25,world.z)+ahead*.45));
    // Mostly the brightness: white balance follows the light
    sky=mix(vec3(dot(sky,vec3(.2126,.7152,.0722))),sky,.5);
    return sky*share(n)*mix(mix(1.1,4.6,uInside),mix(.6,1.3,uInside),uNight);
  }
  /** At night: the strips of light on dash and doors, and the glow of instruments and screen. */
  vec3 ownLight(vec3 n){
    if(uNight<=0.) return vec3(0.);
    float below=uDeck.x-.16-vCar.y; float strip=below>-.01?exp(-max(below,0.)*9.)*(.35+.65*clamp(.5-n.y*.5+abs(n.z)*.5,0.,1.)):0.;
    vec3 sum=uAccent*(strip*.16+.014)+vec3(.014,.015,.018);
    for(int i=0;i<2;i++){ vec3 v=vec3(uScreens[i],uDeck.y+.03)-vCar; v.y+=uDeck.x; float d2=dot(v,v); sum+=vec3(.75,.85,1.)*(max(dot(n,v)*inversesqrt(d2),0.)*.009/(d2+.02)); }
    return sum*uNight*(.3+.7*uInside);
  }`;

/** The light from around, read from the picture that everything glossy mirrors. */
const OUTSIDE = /* glsl */`
  vec3 outside(vec3 way){
    #ifdef ENVMAP_TYPE_PMREM
      return textureLod(envMap,envMapRotation*way,ENVMAP_MAX_LOD).rgb*envMapIntensity;
    #else
      return vec3(0.);
    #endif
  }`;

export function cabinMaterial(uniforms: CabinUniforms) {
  const material = lit(new MeshStandardMaterial({ side: DoubleSide }), {
    key: 'cabin',
    uniforms,
    vertexPars: `attribute vec4 aSurface, aColour, aSkyA, aSkyB; varying vec4 vSurface, vTint; varying vec3 vP, vN, vCar, vSkyA, vSkyB; uniform mat4 uBones[${BONES}];`,
    vertexNormal: 'mat4 bone=uBones[int(aSkyA.w*255.+.5)]; objectNormal=mat3(bone)*objectNormal;',
    vertex: 'vSurface=aSurface; vTint=vec4(aColour.rgb*aColour.rgb,aColour.a); vP=position; vN=normal; vSkyA=aSkyA.xyz*aSkyA.xyz; vSkyB=aSkyB.xyz*aSkyB.xyz; vCar=transformed=(bone*vec4(position,1.)).xyz;',
    fragmentPars: /* glsl */`
      varying vec4 vSurface, vTint; varying vec3 vP, vN, vCar, vSkyA, vSkyB; uniform mat4 uToCar; uniform vec3 uSunIn, uAccent, uDeck; uniform vec4 uHouse, uHouse2, uWells; uniform float uWellSide, uInside;
      uniform vec4 uLampsIn[${LAMPS_INSIDE}]; uniform vec2 uScreens[2];
      vec2 gGrain, gBump, gAt; float gR, gM;
      float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
      /**
       * How much one sees of the outside from a place in the cabin: 1 through a window, 0 where the roof, a door, a pillar or the dash is.
       * The window is the one that the line leaves the glasshouse by. e: how soft its edges are.
       */
      float through(vec3 p, vec3 d, float e){
        float belt=uHouse.z, high=uHouse.w-belt; vec3 from=p-vec3(0.,belt,0.); float near=1e3, open=0.;
        if(d.y>1e-4) near=(high-from.y)/d.y;
        float s=d.x>0.?1.:-1., lean=(uHouse2.y-uHouse2.z)/high, k=d.x*s+lean*d.y, t=k>1e-4?(uHouse2.y-lean*from.y-p.x*s)/k:1e3;
        if(t<near){ near=t; vec3 h=from+d*t; float v=clamp(h.y/high,0.,1.);
          open=smoothstep(.0,.03+e,h.y)*smoothstep(high-.045,high-.065-e,h.y)*smoothstep(.1,.13+e,h.z-mix(uHouse.x,uHouse2.x,v))*smoothstep(.1,.13+e,mix(uHouse.y,uDeck.z,v)-h.z)*smoothstep(.045,.06+e,abs(h.z-uHouse2.w)); }
        float run=uHouse2.x-uHouse.x; k=run*d.y-high*d.z; t=k>1e-4?-(run*from.y-high*(p.z-uHouse.x))/k:1e3;
        if(t<near){ near=t; vec3 h=from+d*t; open=smoothstep(.0,.02+e,h.y)*smoothstep(high-.02,high-.045-e,h.y)*smoothstep(.065,.09+e,mix(uHouse2.y,uHouse2.z,clamp(h.y/high,0.,1.))-abs(h.x)); }
        run=uHouse.y-uDeck.z; k=run*d.y+high*d.z; t=k>1e-4?-(run*from.y+high*(p.z-uHouse.y))/k:1e3;
        if(t<near){ vec3 h=from+d*t; open=smoothstep(.0,.03+e,h.y)*smoothstep(high-.03,high-.06-e,h.y)*smoothstep(.1,.13+e,mix(uHouse2.y,uHouse2.z,clamp(h.y/high,0.,1.))-abs(h.x)); }
        if(p.y<uDeck.x&&d.y>1e-3) open*=smoothstep(-.02-e,.02+e,p.z+d.z*(uDeck.x-p.y)/d.y-uDeck.y);
        return open;
      }
      #ifdef LITE
        vec3 outside(vec3 way){ return ambientOn(way)*uAmbient; }
        ${LIGHT}
      #endif`,
    color: /* glsl */`
    {
      if(abs(vCar.x)>uWellSide&&min(distance(vCar.zy,uWells.xw),distance(vCar.zy,uWells.yw))<uWells.z) discard;
      diffuseColor.rgb*=vTint.rgb;
      vec3 up=abs(vN); vec2 q=up.y>.6?vP.xz:up.x>.6?vP.zy:vP.xy; float stuff=vSurface.w; gGrain=vec2(0.); gBump=vec2(0.); gAt=q; gR=vSurface.x; gM=vSurface.y;
      // Nothing in a real cabin is blacker than dark grey
      if(gM<.5&&(stuff<2.5||(stuff>3.5&&stuff<4.5))) diffuseColor.rgb=diffuseColor.rgb*mix(2.1,1.12,smoothstep(.02,.16,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))))+(stuff<.5?.012:.026);
      float dist=length(vWorld-cameraPosition); float fine=smoothstep(1.6,.5,dist);
      if(stuff>.5&&stuff<2.5){
        gAt=q*(stuff<1.5?22.:17.); vec4 k=relief(LEATHER,gAt); vec3 kf=finish(LEATHER,gAt).xyz;
        diffuseColor.rgb*=mix(.92,.62+.6*k.z,fine); gBump=slope(k)*fine*(stuff<1.5?.55:.8); gR=mix(gR,gR*(.55+.8*kf.y),fine); gOpen=mix(1.,kf.x,fine*.8);
        #ifndef LITE
          diffuseColor.rgb*=.92+.16*n2(q*9.);
        #endif
      } else if(stuff>2.5&&stuff<3.5){
        vec2 w=q*230.; float a=mod(floor(w.x)+floor(w.y),4.); vec2 f=fract(w); bool over=mod(floor(w.x)-floor(w.y),4.)<2.;
        float shine=over?abs(f.x-.5):abs(f.y-.5); diffuseColor.rgb=mix(vec3(.016),vec3(.06),1.-shine*1.6)*(over?1.25:.8); gGrain=over?vec2((f.x-.5)*.7,0.):vec2(0.,(f.y-.5)*.7); gGrain*=fine; gR=.2; gM=.2; a*=0.;
      } else if(stuff>3.5&&stuff<4.5){
        float n=n2(q*900.)*.5+n2(q*330.)*.3+n2(q*14.)*.4; diffuseColor.rgb*=.78+.36*n; gR=.97;
      } else if(stuff>4.5&&stuff<5.5){
        float n=n2(vec2(q.x*6.,q.y*150.)+n2(q*8.)*5.); float ring=.5+.5*sin((q.y+n2(q*vec2(3.,18.))*.05)*330.); diffuseColor.rgb=mix(vec3(.1,.035,.012),vec3(.3,.13,.045),n*.5+ring*.4); gR=.16;
      } else if(stuff>5.5){ float n=n2(vec2(q.x*14.,q.y*1900.)); diffuseColor.rgb*=.92+.14*n; gGrain=vec2(0.,(n-.5)*.045)*fine; gAt=q*4.; gR*=.8+.4*relief(STEEL,gAt).z; }
      gOpen*=vTint.a;
    }`,
    surface: 'roughnessFactor=clamp(gR,.04,1.); metalnessFactor=gM;',
    normal: '{ normal=tilted(normal,gAt,gBump); vec3 t=normalize(cross(normal,vec3(.31,.9,.29))); normal=normalize(normal+t*gGrain.x+cross(normal,t)*gGrain.y); }',
    emissive: 'totalEmissiveRadiance+=vSurface.z>0.?vTint.rgb*vSurface.z:uAccent*(-vSurface.z*(.05+uNight));',
    lit: /* glsl */`
    {
      vec3 world=normalize((vec4(normal,0.)*viewMatrix).xyz), n=normalize(mat3(uToCar)*world), matt=diffuseColor.rgb*(1.-metalnessFactor);
      // Eyes used to the shade make more of dark things than of a light headlining
      vec3 seen=matt/(1.+2.4*dot(matt,vec3(.2126,.7152,.0722)));
      // The sun, where it finds a way in
      float sun=through(vCar,uSunIn,.0)*mix(1.,2.2,uInside*(1.-uNight)); reflectedLight.directDiffuse*=sun; reflectedLight.directSpecular*=sun;
      reflectedLight.indirectDiffuse=seen*gOpen*(windowLight(n,world)+ownLight(n));
      // Street lamps that pass by
      for(int i=0;i<${LAMPS_INSIDE};i++){
        vec4 L=uLampsIn[i]; if(L.w<=0.) continue;
        vec3 v=normalize(L.xyz-vCar); float facing=dot(n,v); if(facing<=0.) continue;
        reflectedLight.directDiffuse+=matt*uLampColor*(L.w*facing*through(vCar,v,.02));
      }
      // Glossy things mirror the windows; dull ones only get a sheen
      vec3 mirrored=reflect(normalize(vWorld-cameraPosition),world); float dull=smoothstep(.3,.8,roughnessFactor);
      float clear=mix(through(vCar,normalize(mat3(uToCar)*mirrored),.01+roughnessFactor*.22),share(n)*.55,dull);
      reflectedLight.indirectSpecular*=(.02+clear)*mix(1.,mix(2.,1.2,uNight),uInside);
    }`,
    liteLit: /* glsl */`
      vec3 n=normalize(mat3(uToCar)*N);
      light=(windowLight(n,N)*gOpen+ownLight(n))/(1.+2.4*dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)))+uSunlight*(max(dot(N,uSunDir),0.)*through(vCar,uSunIn,.0)*mix(1.,2.2,uInside*(1.-uNight)));
      for(int i=0;i<${LAMPS_INSIDE};i++) light+=uLampColor*(uLampsIn[i].w*max(dot(n,normalize(uLampsIn[i].xyz-vCar)),0.)*share(n));
      if(gR<.5){ vec3 mirrored=reflect(normalize(vWorld-cameraPosition),N); extra=mix(vec3(.04),diffuseColor.rgb,gM)*mirrorOf(mirrored,gR)*((1.-gR)*(.05+through(vCar,mat3(uToCar)*mirrored,.1))*mix(1.,1.8,uInside)); }`,
    fog: false,
    lamps: false
  });
  // The picture of the surroundings is only known further down in the built-in shader
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${OUTSIDE}${LIGHT}`);
  };
  return material;
}
