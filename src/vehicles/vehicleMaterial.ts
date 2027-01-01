import { BackSide, Color, CustomBlending, MeshPhysicalMaterial, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, Vector2, Vector3, Vector4, type IUniform } from 'three';
import { lit } from '../render/shared';
import { Lines } from './bodyGeometry';
import { LAYOUT, type BodySheets } from './bodyPaint';

export const MAX_AXLES = 6;

/** Roughness, metal, clear coat and flakes of each paint finish. */
export const FINISHES = {
  stock: [0.42, 0.32, 1, 1], metallic: [0.32, 0.6, 1, 2.2], pearl: [0.4, 0.4, 1, 1.4], satin: [0.38, 0.35, 0.12, 0.4],
  matte: [0.72, 0.1, 0, 0], chrome: [0.06, 1, 0.3, 0], flip: [0.36, 0.5, 1, 1.6]
} as const satisfies Record<string, readonly [number, number, number, number]>;

const f = (x: number) => x.toFixed(4);

const PARS = /* glsl */`
varying vec3 vP, vEye, vColour; varying vec4 vSurface; varying vec3 vPaint; varying vec4 vState; varying vec2 vExtra; varying vec3 vN;
uniform sampler2D tMaterial, tLamps, tDecal;
uniform vec4 uBox, uCabin, uSeats; uniform vec3 uTint; uniform vec4 uStripe; uniform float uAxles[${MAX_AXLES}]; uniform vec4 uArch; uniform vec4 uReach; uniform vec3 uWrap; uniform float uOpen, uReal;
/** Roughness, metal, clear coat and flakes of the paint; colour and kind of a roof of its own; where that is; what else was chosen in the garage. */
uniform vec4 uFinish, uRoof, uLook; uniform vec2 uRoofSpan; uniform vec3 uHeadlight;
vec3 gGlow; float gSeen=0.; float gRough, gMetal, gCoat; vec2 gBump, gAt; float gDeep=0., gFlat=0.; bool gGone=false; float gClear=0.;
float hash31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
#ifndef LITE
/** Where a ray meets a cushion; -1 when it misses. */
float cushion(vec3 o, vec3 d, vec3 c, vec3 r, out vec3 n){
  vec3 q=(o-c)/r, e=d/r; float a=dot(e,e), b=dot(q,e), h=b*b-a*(dot(q,q)-1.); if(h<0.){ n=vec3(0.); return -1.; }
  float t=(-b-sqrt(h))/a; n=normalize((q+e*t)/r); return t;
}
/** What is to be seen through the windows: seats, a driver, and out at the other side. */
vec3 inside(vec3 o, vec3 d, vec3 worldDir, vec3 through){
  float belt=uCabin.z, roof=uCabin.w; vec3 best=vec3(.012,.012,.014); float near=1e3; vec3 n, hitN=vec3(0.,1.,0.); vec3 cloth=vec3(0.);
  for(int row=0;row<2;row++){
    float z=row==0?uSeats.x:uSeats.y; if(z>90.) break;
    for(int s=0;s<2;s++){
      float x=(s==0?-1.:1.)*uSeats.z;
      float t=cushion(o,d,vec3(x,belt-.16,z),vec3(.25,.4,.11),n); if(t>0.&&t<near){ near=t; hitN=n; cloth=vec3(.045,.045,.05); }
      t=cushion(o,d,vec3(x,belt+.27,z+.03),vec3(.135,.1,.06),n); if(t>0.&&t<near){ near=t; hitN=n; cloth=vec3(.045,.045,.05); }
      if(row==0&&(s==0||vExtra.y>.62)){
        t=cushion(o,d,vec3(x,belt+.23,z-.14),vec3(.085,.12,.1),n); if(t>0.&&t<near){ near=t; hitN=n; cloth=vec3(.3,.19,.13); }
        t=cushion(o,d,vec3(x,belt+.3,z-.12),vec3(.095,.075,.11),n); if(t>0.&&t<near){ near=t; hitN=n; cloth=vec3(.05,.035,.025); }
        t=cushion(o,d,vec3(x,belt-.14,z-.17),vec3(.23,.24,.13),n); if(t>0.&&t<near){ near=t; hitN=n; cloth=mix(vec3(.05,.07,.13),vec3(.32,.3,.27),fract(vExtra.y*7.3)); }
      }
    }
  }
  if(near<1e2) return cloth*(uZenith*(.35+.65*hitN.y)+uHorizon*.35)*.9;
  float tx=((d.x>0.?uBox.y*.42:-uBox.y*.42)-o.x)/(abs(d.x)<1e-4?1e-4:d.x);
  float tz=((d.z>0.?uCabin.y:uCabin.x)-o.z)/(abs(d.z)<1e-4?1e-4:d.z);
  float y=o.y+d.y*min(max(tx,0.),max(tz,0.));
  float open=smoothstep(belt-.02,belt+.04,y)*(1.-smoothstep(roof-.1,roof-.02,y));
  vec3 out_=mix(uHorizon*.32,skyBase(worldDir),smoothstep(-.03,.03,worldDir.y));
  return mix(best*(uZenith+uHorizon)*.6,out_*through,open);
}
/** People standing and sitting in a lit bus, in front of its far wall. */
vec3 busLight(vec3 P, vec3 d){
  if(uSeats.w<=0.) return vec3(0.);
  float t=.9/max(abs(d.x),.2); vec3 q=P+d*t; float n=floor(q.z/.62), k=fract(sin(n*12.99)*43758.5), x=fract(q.z/.62)-.5-(k-.5)*.3;
  float head=uCabin.z+.12+k*.42; float body=step(abs(x),.3-.1*step(head-.12,q.y))*step(q.y,head)*step(length(vec2(x*.62,max(q.y-head+.13,0.))),.13+.3*step(q.y,head-.2))*step(.3,fract(k*7.));
  float lamp=smoothstep(uCabin.z-.3,uCabin.w,q.y); float ribs=.85+.15*step(.08,fract(q.z/1.6));
  return vec3(1.,.93,.78)*uSeats.w*(.03+.97*uNight)*(.25+.75*lamp*lamp)*ribs*mix(1.,.12,body);
}
#endif
vec4 sideOr(sampler2D t, vec2 a, vec2 b, float top){
  #ifdef LITE
    vec2 ax=dFdx(a), ay=dFdy(a), bx=dFdx(b), by=dFdy(b);
    return top>.5?textureGrad(t,b,bx,by):textureGrad(t,a,ax,ay);
  #else
    return mix(texture2D(t,a),texture2D(t,b),top);
  #endif
}
`;

const COLOUR = /* glsl */`
{
  gGlow=vec3(0.); gBump=vec2(0.); gAt=vP.xz; float close=length(vEye); gRough=vSurface.x; gMetal=vSurface.y; gCoat=0.;
  float part=vSurface.w; vec3 paint=vPaint;
  float brake=vState.x, on=vState.y;
  vec3 redLight=vec3(1.,.035,.015), whiteLight=uHeadlight, amberLight=vec3(1.,.42,.03);
  if(uLook.w>.5){
    // Paint that changes as one walks round the car
    float facing=abs(dot(normalize(vEye),normalize(vN))), away=smoothstep(.95,.25,facing);
    paint=uLook.w>1.5?mix(paint,paint.gbr*1.05+dot(paint,vec3(.333))*vec3(.12,.02,.25),away):paint+(vec3(.2,.17,.26)-paint*.15)*away;
  }
  if(uFinish.y>.9) paint=paint*.6+.38;
  if(part>19.5){
    float top=part>21.5?step(.62,normalize(vN).y):step(.5,part-20.); float L=uBox.x, W=uBox.y, H=uBox.z, z0=uBox.w; vec3 P=vP;
    #ifndef LINING
    for(int i=0;i<${MAX_AXLES};i++){ if(uAxles[i]>90.) break; if(uReal<.5&&abs(P.x)>uArch.x&&distance(P.zy,vec2(uAxles[i],uArch.y))<uArch.z) discard; }
    #endif
    float u=clamp((P.z-z0)/L,.001,.999); float v=clamp(P.y/H,.004,.996);
    vec2 sideAt=vec2(u,${f(LAYOUT.side[0])}+${f(LAYOUT.side[1])}*(1.-v)), topAt=vec2(u,${f(LAYOUT.top[0])}+${f(LAYOUT.top[1])}*(1.-clamp(abs(P.x)/W*2.,.01,.99)));
    float across=clamp(P.x/W,-.498,.498);
    float isRear=step(0.,P.z-(z0+L*.5));
    vec2 endAt=vec2(isRear>.5?.75+.5*across:.25-.5*across,${f(LAYOUT.ends[0])}+${f(LAYOUT.ends[1])}*(1.-v));
    vec3 m, l; vec4 decal=vec4(0.); float near=0.;
    if(uReal>.5){ m=part<22.5?vec3(1.,0.,.3+.7*vColour.r):vec3(0.,1.,1.); l=vec3(0.); near=step(.5,abs(vN.z)); }
    else {
    m=sideOr(tMaterial,sideAt,topAt,top).rgb; l=sideOr(tLamps,sideAt,topAt,top).rgb;
    #ifdef LITE
      // The pictures of nose and tail are only looked up near them
      vec3 e=vec3(1.,0.,1.), le=vec3(0.); vec2 flatAt=vec2(uWrap.x>0.?isRear*.5+.5*clamp(vColour.r/uWrap.x,.002,.998):endAt.x,endAt.y), fx=dFdx(flatAt), fy=dFdy(flatAt);
      if((isRear>.5?z0+L-P.z:P.z-z0)<1.45){ e=textureGrad(tMaterial,flatAt,fx,fy).rgb; le=textureGrad(tLamps,flatAt,fx,fy).rgb; }
    #else
    vec3 e=texture2D(tMaterial,endAt).rgb, le=texture2D(tLamps,endAt).rgb;
    if(uWrap.x>0.){
      // Nose and tail are drawn as one half, laid out flat
      endAt.x=isRear*.5+.5*clamp(vColour.r/uWrap.x,.002,.998); e=texture2D(tMaterial,endAt).rgb; le=texture2D(tLamps,endAt).rgb; endAt.x=isRear>.5?.75+.5*across:.25-.5*across;
    }
    #endif
    // The pictures of nose and tail reach a little way round the corners
    float slant=(P.y-uReach.z)/(H*.09); float reach=isRear>.5?uReach.y:uReach.x-min(slant*slant*.05,uReach.x*.5)*uReach.w;
    float fromEnd=isRear>.5?z0+L-P.z:P.z-z0; near=smoothstep(reach+.006,reach-.006,fromEnd);
    float written=near; if(uWrap.x>0.){ near=step(vColour.r,uWrap.x-.01)*step(fromEnd,mix(1.4,isRear>.5?uWrap.z:uWrap.y,step(.5,top))); written=step(fromEnd,.6)*step(top,.5)*step(.25,abs(vN.z)); }
    e=mix(vec3(1.,0.,1.),e,near); le*=near;
    m=vec3(min(m.r,e.r),mix(m.g*e.r,e.g,1.-e.r),mix(m.b*mix(1.,e.b,e.r),e.b,1.-e.r)); l=max(l*e.r,le);
    decal=texture2D(tDecal,endAt)*written;
    if(top<.5){ vec4 d2=texture2D(tDecal,P.x<0.?sideAt:vec2(u,${f(LAYOUT.top[0])}+${f(LAYOUT.top[1])}*(1.-v))); decal=mix(d2,decal,decal.a); }
    }
    if(uLook.x>.5&&m.r<.5&&m.g<.1&&m.b>.5&&max(l.r,max(l.g,l.b))<.1) m.b=.4;
    if(uRoof.w>0.&&top>.5&&P.z>uRoofSpan.x&&P.z<uRoofSpan.y&&P.y>mix(uCabin.z,uCabin.w,.6)&&m.g<.1){
      m.rb=vec2(1.); if(uRoof.w<2.5) paint=uRoof.rgb;
      if(uRoof.w>1.5&&uRoof.w<2.5){ vec2 weave=P.xz*90.; float k=step(.5,fract((floor(weave.x)+floor(weave.y))*.25)); paint*=mix(1.,.55+.9*k,smoothstep(12.,4.,close)); }
    }
    // Stripes: two, one, one beside the middle, along the doors, or the whole lower half
    if(uStripe.w>0.){
      float x=abs(P.x), form=uLook.z, over=max(top,near*step(.3*H,P.y)), band;
      if(form<.5) band=smoothstep(.008,.0,abs(x-.2)-.105)*over;
      else if(form<1.5) band=max(smoothstep(.008,.0,x-.21),smoothstep(.006,.0,abs(x-.255)-.014))*over;
      else if(form<2.5) band=max(smoothstep(.008,.0,abs(P.x+.36)-.13),smoothstep(.006,.0,abs(P.x+.18)-.016))*over;
      else if(form<3.5) band=max(smoothstep(.006,.0,abs(P.y-.245*H)-.035*H),smoothstep(.004,.0,abs(P.y-.3*H)-.006*H))*(1.-top)*(1.-near);
      else band=smoothstep(.004,-.004,P.y-.44*H)*(1.-top);
      paint=mix(paint,uStripe.rgb,band);
    }
    paint=mix(paint,decal.rgb/max(decal.a,.02),decal.a*step(.5,m.r));
    gDeep=.001+(m.r*.007+(1.-m.r)*smoothstep(0.,.3,m.b)*.003);
    gFlat=1.-min(1.,fwidth(m.g)*12.+m.g);
    vec3 trim=vec3(m.b*m.b*.62+.008)*mix(1.,.2,smoothstep(.28,.34,m.b)*smoothstep(.5,.42,m.b)); float chrome=smoothstep(.45,.75,m.b);
    diffuseColor.rgb=mix(paint*m.b,trim,1.-m.r);
    float plate=decal.a*(1.-m.r); diffuseColor.rgb=mix(diffuseColor.rgb,decal.rgb,plate);
    float lens=max(l.r,max(l.g,l.b)); float gloss=smoothstep(.28,.34,m.b)*smoothstep(.5,.42,m.b);
    float flat_=smoothstep(.0,.35,vPaint.r+vPaint.g+vPaint.b);
    gRough=mix(uFinish.x,mix(mix(.6,.1,gloss),.18,chrome),1.-m.r); gMetal=mix(uFinish.y*max(flat_,step(.9,uFinish.y)),chrome,1.-m.r); gCoat=m.r*(1.-m.g)*uFinish.z;
    // Flakes glitter in the paint; plastic trim has a grain; dust and spray settle low down
    gAt=(top>.5?P.xz:near>.5?P.xy:P.zy)*vec2(1.);

#ifndef LITE
    if(m.r>.5){
      gAt*=3.; vec4 flake=relief(FLAKE,gAt); float seen=smoothstep(9.,2.,close)*m.r*flat_*uFinish.w;
      seen*=1.-.8*smoothstep(.25,.8,dot(diffuseColor.rgb,vec3(.333))); gBump=slope(flake)*.16*seen; diffuseColor.rgb*=1.+(flake.z-.5)*.35*seen; gRough=mix(gRough,.3+.24*flake.z,min(seen,1.));
      float dust=smoothstep(.34,.06,P.y/H)*(.35+.65*texture2D(tMacro,P.zy*.7).b);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.115,.095),dust*.3); gCoat*=1.-.55*dust; gRough+=.25*dust;
    } else if(m.g<.02&&chrome<.3&&plate<.5){
      gAt*=9.; vec4 grain=relief(LEATHER,gAt); float seen=smoothstep(6.,1.5,close); gBump=slope(grain)*.5*seen; gRough=mix(gRough,gRough*(.75+.5*finish(LEATHER,gAt).y),seen);
    }
#endif

    // Lamps: coloured lenses, lit from behind
    diffuseColor.rgb=mix(diffuseColor.rgb,uLook.y<.5?vec3(.3,.006,.006):uLook.y<1.5?vec3(.03,.004,.004):vec3(.46,.4,.4),l.r*.9*step(.12,l.r)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.66,.7),l.g*.85); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.17,.02),l.b*.9*step(.12,l.b));
    if(lens>.1){ gBump=vec2(0.); gRough=.08; gMetal=mix(gMetal,.6,l.g*.6); gCoat=1.; }
    float blink=P.x>0.?vState.w:vState.z;
    gGlow+=redLight*l.r*l.r*(on*1.15+brake*8.)*(uLook.y>.5&&uLook.y<1.5?.6:1.)+whiteLight*l.g*l.g*(on*15.+.45)+amberLight*l.b*l.b*blink*9.;
    #ifdef GLASS_ONLY
      gGone=m.g<.5; diffuseColor.rgb=uTint*uTint*.12; gClear=step(23.5,part); gRough=.03; gMetal=0.; gCoat=1.; gBump=vec2(0.); gGlow=vec3(0.); gDeep=0.;
    #else
    #ifdef LINING
      gGone=m.g>.5; diffuseColor.rgb=vec3(.012); gRough=.95; gMetal=0.; gCoat=0.; gBump=vec2(0.); gGlow=vec3(0.); gDeep=0.; gOpen=.4;
    #else
    // Left out at the very end: their neighbours still need to know how the surface goes on
    gGone=(uOpen>.5&&m.g>.5)||part>23.5;
    // Windows
    if(m.g>.02&&uOpen<.5){
      #ifdef LITE
        // Dark seats below, the other windows above
        vec3 seen=mix(vec3(.012),(uZenith+uHorizon)*.12,smoothstep(uCabin.z+.12,uCabin.z+.3,P.y))*uTint+vec3(1.,.93,.78)*uSeats.w*(.03+.97*uNight)*.5;
      #else
        vec3 d=normalize(vEye); vec3 w=normalize(vWorld-cameraPosition);
        vec3 seen=inside(P,d,w,uTint)*uTint+busLight(P,d);
      #endif
      gGlow=mix(gGlow,seen,m.g); gSeen=dot(seen,vec3(.2126,.7152,.0722))*m.g; gBump*=1.-m.g; diffuseColor.rgb=mix(diffuseColor.rgb,uTint*.012,m.g); gRough=mix(gRough,.03,m.g); gMetal*=1.-m.g; gCoat=mix(gCoat,1.,m.g);
    }
    #endif
    #endif
    // Displays with lit amber letters, on black or behind glass
    float led=plate*smoothstep(.5,.8,decal.a)*step(.55,decal.r)*step(decal.b,.2*decal.r); gGlow=mix(gGlow,vec3(1.,.36,.02)*(1.6+uNight*1.2),led);
  } else {
    #ifndef GLASS_ONLY
    #ifndef LINING
    #define PARTS
    #endif
    #endif
    #ifndef PARTS
    #ifdef LINING
    if(uReal<.5) discard;
    #else
    discard;
    #endif
    #endif
    diffuseColor.rgb=vColour; gCoat=0.;
    if(uLook.x>.5&&part<.5&&gMetal>.95&&gRough>.1&&vColour.r>.5){ diffuseColor.rgb=vec3(.012); gMetal=0.; gRough=.12; }
    if(part>6.5&&part<7.5){ diffuseColor.rgb=paint; gRough=uFinish.x; gMetal=uFinish.y; gCoat=uFinish.z; }
    else if(part>.5&&part<8.5){
      float t=uTime; vec3 light=vColour*vColour; float k=0.;
      if(part<1.5){ light=redLight; k=on*1.15+brake*8.; }
      else if(part<2.5){ light=whiteLight; k=on*15.+.4; }
      else if(part<3.5){ light=amberLight; k=vState.z*9.; }
      else if(part<4.5){ light=amberLight; k=vState.w*9.; }
      else { float c=fract(t*1.55+(part>5.5?.5:0.)); k=vExtra.x*step(c,.42)*step(.35,fract(c*9.))*16.; light=part>5.5?vec3(.05,.16,1.):vec3(1.,.03,.02); }
      // Simple models have one large lamp instead of a small one and what is around it
      gGlow=light*k*(vSurface.z>0.?vSurface.z:1.); gRough=.12; gCoat=1.;
    } else if(part>9.5){
      // A red lens that only glows a little from the light beside it
      diffuseColor.rgb=uLook.y<.5?vColour:uLook.y<1.5?vec3(.02,.004,.004):vec3(.42,.36,.36); gGlow=redLight*(on*.1+brake*.5)*(uLook.y>.5&&uLook.y<1.5?.5:1.); gCoat=1.;
    } else if(part>8.5) gGlow=vColour*(.25+1.6*uNight);
    else if(vSurface.z!=0.) gGlow=vColour*(vSurface.z>0.?vSurface.z:-vSurface.z*uNight);
    #ifdef LINING
    diffuseColor.rgb=vec3(.012); gRough=.95; gMetal=0.; gCoat=0.; gGlow=vec3(0.);
    #endif
  }
}`;

/** Uniforms that belong to one kind of car, or to one car. */
export function bodyUniforms(lines: Lines, sheets: BodySheets) {
  const { body } = lines;
  const { shape } = body;
  const [cowl, brow, crown, deck] = shape.cabin;
  const axles = Array.from({ length: MAX_AXLES }, (_, i) => (body.axles[i] && body.axles[i].z < body.z1 ? body.axles[i].z : 99));
  const car = body.z1 - body.z0 < 7;
  const seat = car ? lines.z(brow) + 0.32 : lines.z(Math.max(brow, 0.05)) + 0.5;
  const second = seat + 0.86;
  const hasSecond = car && !shape.bed && shape.windows.length > 1 && lines.z(deck) - second > 0.35;
  return {
    tMaterial: { value: sheets.material },
    tLamps: { value: sheets.lamps },
    tDecal: { value: sheets.decal },
    uBox: { value: new Vector4(body.z1 - body.z0, body.width, body.height, body.z0) },
    uCabin: { value: new Vector4(lines.z(cowl), lines.z(deck), lines.belt((brow + deck) / 2), lines.top(Math.min(0.9, brow + 0.08))) },
    uSeats: { value: new Vector4(seat, hasSecond ? second : 99, body.width * 0.195, shape.livery === 'cityBus' ? 0.2 : shape.livery === 'coach' ? 0.05 : 0) },
    uAxles: { value: axles },
    uArch: { value: new Vector4(body.width / 2 - body.wheelWidth - 0.12, body.wheelRadius, lines.arch, 0) },
    uReach: { value: new Vector4(shape.headWrap + (car ? 0 : 0.15), Math.max(shape.tailWrap, 0.12), shape.headAt * body.height, car ? 1 : 0) },
    /** How much of nose and tail their flat pictures show, and how far these reach over the top; nothing for the simpler bodies. */
    uWrap: { value: new Vector3(shape.design ? lines.span : 0, ...(shape.design?.reach ?? [0.4, 0.3])) },
    /** Whether one can really look through the windows. */
    uOpen: { value: 0 },
    /** Whether the body was made in Blender. */
    uReal: { value: 0 },
    uTint: { value: new Color(0.34, 0.38, 0.38) },
    uStripe: { value: new Vector4(1, 1, 1, 0) },
    uFinish: { value: new Vector4(...FINISHES.stock) },
    uRoof: { value: shape.design?.carbonRoof ? new Vector4(0.018, 0.02, 0.024, 2) : new Vector4(0, 0, 0, 0) },
    uRoofSpan: { value: new Vector2(lines.z(brow), lines.z(crown)) },
    uLook: { value: new Vector4(0, 0, 0, 0) },
    uHeadlight: { value: new Vector3(1, 0.95, 0.86) }
  } satisfies Record<string, IUniform>;
}

export type BodyUniforms = ReturnType<typeof bodyUniforms>;

/**
 * Paint, glass, lamps and trim of a vehicle. Works for one car or for many at once.
 * @param inset how many metres the lining lies below the paint
 */
export function vehicleMaterial(uniforms: BodyUniforms, kind: 'shell' | 'glass' | 'lining' = 'shell', inset = 0) {
  const material = new MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.03, roughness: 0.4, metalness: 0 });
  if (kind === 'glass') {
    // Reflections stay at full strength, however clear the glass. The glow of what lies behind it is kept
    material.transparent = true;
    material.depthWrite = false;
    material.blending = CustomBlending;
    material.blendSrc = OneFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
    material.blendSrcAlpha = ZeroFactor;
    material.blendDstAlpha = OneFactor;
  }
  if (kind === 'lining') material.side = BackSide;
  const start = kind === 'shell' ? '' : kind === 'glass' ? '#define GLASS_ONLY\n' : '#define LINING\n';
  return lit(material, {
    key: `vehicle-${kind}`,
    uniforms: kind === 'lining' ? { ...uniforms, uInset: { value: inset } } : uniforms,
    vertexPars: `${kind === 'lining' ? 'uniform float uInset;' : ''} attribute vec4 aSurface; attribute vec3 aColour, aPaint; attribute vec4 aState; attribute vec2 aExtra;
      varying vec3 vP, vEye, vColour; varying vec4 vSurface; varying vec3 vPaint; varying vec4 vState; varying vec2 vExtra; varying vec3 vN;`,
    vertex: /* glsl */`
      ${kind === 'lining' ? 'transformed-=normal*uInset;' : ''}
      vP=position; vN=normal; vColour=aColour; vSurface=aSurface; vPaint=aPaint; vState=aState; vExtra=aExtra;
      { mat4 M=modelMatrix*instanceMatrix; vEye=((M*vec4(position,1.)).xyz-cameraPosition)*mat3(M); }`,
    fragmentPars: start + PARS,
    color: COLOUR,
    surface: 'roughnessFactor=clamp(gRough,.02,1.); metalnessFactor=gMetal;',
    // Trim lies a little deeper than the paint, which shows at its edges
    normal: `normal=tilted(normal,gAt,gBump);
      { float away=length(vViewPosition); if(away<14.&&gDeep>0.){
        vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition); vec3 r1=cross(sy,normal), r2=cross(normal,sx); float det=dot(sx,r1);
        vec3 g=sign(det)*(dFdx(gDeep)*r1+dFdy(gDeep)*r2); float steep=length(g)/max(abs(det),1e-9); g*=min(1.,.55/max(steep,1e-4)); normal=normalize(abs(det)*normal-g*gFlat*smoothstep(14.,5.,away)); } }`,
    physical: 'material.clearcoat=gCoat;',
    emissive: 'totalEmissiveRadiance+=gGlow;',
    liteLit: `gSun*=1.-uTunnel; vec3 v=normalize(vWorld-cameraPosition), d=reflect(v,N); float k=1.-clamp(-dot(v,N),0.,1.); k*=k*k*k*k;
      vec3 seenIn=mirrorOf(d,gRough); extra=seenIn*max(gCoat*(.04+.96*k),0.)+mix(vec3(.04),diffuseColor.rgb,gMetal)*seenIn*(1.-gRough*.6)*(1.-gCoat*.4); diffuseColor.rgb*=1.-gMetal;`,
    // What is seen through the windows is not a lamp
    final: /* glsl */`if(gGone) discard; gShine=max(gShine-gSeen,0.);
      #ifdef GLASS_ONLY
        gl_FragColor.a=1.-mix(dot(uTint,vec3(.333)),.93,gClear)*(1.-.6*pow(1.-abs(dot(normalize(vEye),normalize(vN))),4.));
      #endif`
  });
}

