import { MeshStandardMaterial } from 'three';
import { lit } from '../render/shared';
import { SHOP_COLUMNS, SHOP_ROWS, shopSigns } from './shopSigns';

/** What a wall is made of. Kept in step with the shader. */
export const GLASS = 0, STONE = 1, BRICK = 2, BANDS = 3, TIMBER = 4, STUCCO = 5, FLATS = 6, PLAIN = 7;
/** Boxes that belong to a building: a row of balconies one above the other, the board over the shops, awnings, the yard, a hedge. */
export const BALCONY = 8, BOARD = 9, CLOTH = 10, YARD = 11, HEDGE = 12, IVY = 14;
/** What lies on top of a yard. */
export const TILES_SMALL = 0, CAR_PARK = 1, GARDEN = 2, SLABS = 3;
/** Halls of sheet metal. */
export const SHED = 13;

/**
 * What else there is to know about a building; to be added up. For balconies it is the height of a storey instead, less than
 * nothing if they have glass in front.
 */
export const SHOPS_BELOW = 1, BLIND_SIDES = 2, PUBLIC_HOUSE = 4, NEW_FLATS = 8, RAW_SIDES = 16, ESTATE = 32;
/** Houses far away have no roof of their own, only the colour of one. */
export const TILED_TOP = 64;
/** How high the shops are, or the foot of a house without any, and how wide rooms and shops are at about. */
export const SHOP_HIGH = 4.2, FOOT_HIGH = 0.9, ROOM_WIDE = 3.2, SHOP_WIDE = 5.2;

/** How a house of flats is divided. The shader works it out in the same way. */
export function storeys(height: number, shops: boolean) {
  const lower = shops ? SHOP_HIGH : FOOT_HIGH;
  const count = Math.max(1, Math.floor((height - lower - 0.5) / 2.9 + 0.5));
  return { lower, count, high: Math.max(2.4, (height - lower - 0.5) / count) };
}

const FACADE = /* glsl */`
varying vec3 vAt, vFace, vEye, vSize; varying vec4 vWall, vPaint; varying vec2 vWay;
uniform sampler2D tShops;
vec3 gGlow, gFace; float gRough, gMetal, gSunny, gMirror, gCoat; vec2 gTilt, gBump, gAt, gSpot;
// Where one looks (z goes into the wall), where the sun stands (z comes out of it), metres in a pixel, metres to the eye
vec3 gDir, gSunAt; vec2 gPx; float gDist;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
bool has(float sum, float part){ return mod(floor(floor(sum+.5)/part),2.)>.5; }
vec3 dye(float n){ return .5+.42*cos(6.2831*(n+vec3(0.,.33,.62))); }
/** 1 in a rectangle (left, bottom, right, top), with edges as soft as a. */
float within(vec2 p, vec4 r, vec2 a){ vec2 q=smoothstep(r.xy-a,r.xy+a,p)*(1.-smoothstep(r.zw-a,r.zw+a,p)); return q.x*q.y; }
/** How much light the sun sends through an opening to a place p.z behind it. */
float sunlit(vec3 p, vec4 r){ if(gSunAt.z<.03) return 0.; return within(p.xy+gSunAt.xy/gSunAt.z*p.z,r,vec2(.012+p.z*.035)+gPx*.5); }
/** Lamps in homes: from candle yellow to cold white. */
vec3 lampTone(float n){ return n<.4?vec3(1.,.6,.28):n<.64?vec3(1.,.74,.46):n<.82?vec3(1.,.9,.74):n<.93?vec3(.7,.85,1.):vec3(1.,.46,.2); }

#ifndef LITE
/** Follows a view ray that starts at p into a box behind the front until it meets a side, which faces n. */
vec3 into(vec3 p, vec3 dir, vec3 box, out vec3 n){
  vec3 way=vec3(dir.x<0.?-1.:1.,dir.y<0.?-1.:1.,1.), t=(max(way,0.)*box-p)*way/max(abs(dir),vec3(1e-4));
  float k=min(t.x,min(t.y,t.z)); n=t.z<=k?vec3(0.,0.,1.):t.y<=k?vec3(0.,-way.y,0.):vec3(-way.x,0.,0.);
  return p+dir*k;
}
// What stands on an upright pane inside a room, seen at p (metres from the lower left corner of the room)
vec4 thing(vec2 p, vec2 at, vec2 half2, vec3 c){ vec2 q=abs(p-at)-half2; return vec4(c,step(max(q.x,q.y),0.)); }
/** What can be seen through a window: a room with some furniture. kind: 0 a home, 1 an office, 2 a shop. */
vec3 room(vec2 at, float depth, vec2 size, float id, float lamp, float kind){
  // The room is wider than the window, and its floor lies below the sill
  vec3 big=kind>1.5?vec3(size.x,size.y,depth):vec3(size.x*1.5+1.2,max(2.6,size.y),depth), p=vec3(at,0.), n;
  p.xy+=kind>1.5?vec2(0.):vec2((big.x-size.x)*(.25+.5*h11(id*2.3)),min(.95,big.y-size.y*.98));
  vec3 hit=into(p,gDir,big,n); float a=h11(id*7.1), e=h11(id*3.7), g=h11(id*11.9), end=(hit.z-p.z)/gDir.z;
  vec3 wall=kind>1.5?mix(vec3(.78,.76,.72),vec3(.7,.74,.76),a):kind>.5?vec3(.62,.64,.64):mix(mix(vec3(.72,.64,.52),vec3(.5,.58,.6),a),vec3(.66,.5,.44),step(.8,e));
  vec3 c=wall; float bright=0.;
  if(n.y!=0.){
    if(n.y<0.){ c=vec3(.74); vec2 q=kind>.5?abs(fract(hit.xz/vec2(2.4,1.6))-.5)-vec2(.36,.1):abs(hit.xz-big.xz*.5)-.24; bright=smoothstep(.02,-.02,max(q.x,q.y))*2.4; }
    else {
      c=kind>.5?vec3(.4,.4,.4):mix(vec3(.33,.2,.11),vec3(.4,.37,.33),step(.6,g))*(.85+.15*step(.08,fract(hit.x*5.)));
      if(kind<.5){ vec2 q=abs(hit.xz-big.xz*vec2(.5,.55))-big.xz*.27; c=mix(c,dye(g)*.42,step(max(q.x,q.y),0.)); }
    }
  } else if(n.z!=0.||kind>1.5){
    if(kind>1.5){
      // Shelves full of goods
      vec2 q=vec2(n.z!=0.?hit.x:hit.z,hit.y)/vec2(.34,.5); vec2 cell=floor(q), f=fract(q); float full=step(h21(cell+id),.86)*step(f.y,.35+.5*h21(cell*1.3+id))*step(.08,f.x)*step(f.x,.92)*step(hit.y,big.y*.74);
      vec3 goods=dye(h21(cell+id*5.)*.35+id); goods=mix(vec3(dot(goods,vec3(.33))),goods,.7)*(.45+.7*h21(cell*2.1+id)); c=mix(wall*.55,goods,full); c=mix(c,vec3(.3,.27,.24),step(.9,f.y));
    } else {
      vec4 k=thing(hit.xy,vec2(big.x*(.2+.6*e),1.),vec2(.45,1.05),mix(vec3(.42,.27,.15),vec3(.78),step(.5,g))); c=mix(c,k.rgb,k.a); // a door
      k=thing(hit.xy,vec2(big.x*fract(.72+.6*e),1.62),vec2(.42,.3),dye(a)*.6); c=mix(c,k.rgb,k.a*step(.35,g)); // a picture
    }
  } else c*=.86;
  // Furniture on two upright panes at different depths
  for(int i=0;i<2;i++){
    float z=depth*(i==0?.78:.46), t=z/gDir.z; if(t>=end) continue;
    vec2 q=p.xy+gDir.xy*t; float r=h11(id*5.3+float(i)*2.7); vec4 k=vec4(0.);
    if(kind>1.5) k=i==0?thing(q,vec2(big.x*(.2+.6*r),.9),vec2(.24,.9),dye(r+.3)*.5):thing(q,vec2(big.x*(.25+.5*r),.5),vec2(big.x*.2,.5),mix(vec3(.6,.56,.5),dye(r)*.6,.5));
    else if(kind>.5){ float bay=fract(q.x/1.9); k=thing(vec2(bay*1.9,q.y),vec2(.95,.72),vec2(.8,.04),vec3(.5,.42,.33)); vec4 s=thing(vec2(bay*1.9,q.y),vec2(.95,1.02),vec2(.3,.19),vec3(.05,.08,.12)); k=mix(k,s,s.a); }
    else if(i==0){ k=thing(q,vec2(big.x*(.3+.4*r),.42),vec2(1.,.42),dye(r+.1)*.45); vec4 s=thing(q,vec2(big.x*(.3+.4*r),.66),vec2(.86,.2),dye(r+.1)*.55); k=mix(k,s,s.a); }
    else {
      k=thing(q,vec2(big.x*(.2+.6*r),.62),vec2(.5,.04),vec3(.3,.19,.1)); float x=q.x-big.x*(.2+.6*r); vec4 s=thing(vec2(abs(x),q.y),vec2(.42,.3),vec2(.03,.3),vec3(.24,.15,.08)); k=mix(k,s,s.a);
      // Now and then a plant by the window
      vec2 v=q-vec2(big.x*(.85-.7*r),1.15); float leaf=step(length(v*vec2(1.,.75)),.3+.09*sin(atan(v.y,v.x)*9.))*step(.6,g); k=mix(k,vec4(.09,.2,.07,1.),leaf);
    }
    if(k.a>.5){ c=k.rgb; hit=vec3(q,z); end=t; bright=0.; }
  }
  // Daylight fades towards the back; lamps light all of it
  float day=(1.-uNight)*(.95*exp(-hit.z*(kind>1.5?.22:.38))+.08), corner=.72+.28*smoothstep(0.,.5,min(min(hit.x,big.x-hit.x),min(hit.y,big.y-hit.y)));
  return c*corner*(day*.62+lamp*(1.-.3*hit.z/depth))+bright*lamp;
}
#endif

/** How a window is made. sash: how wide its parts are; share: how much of the wall is window, for when it is too far away to be seen. */
struct Pane { vec4 at; float deep, sash, thick, share, kind; vec3 rim, jamb, tint; };

/** Puts a window into the wall, of which c is the colour. p is in the same metres as the window's place. */
void window(inout vec3 c, vec2 p, Pane w, float id, float lampOn, vec3 tone){
  float blur=smoothstep(.25,.7,max(gPx.x,gPx.y)), mask=mix(within(p,w.at,gPx),w.share,blur);
  if(mask<.004) return;
  vec2 span=w.at.zw-w.at.xy, q=clamp(p-w.at.xy,vec2(0.),span); float sunny=1.;
#ifndef LITE
  if(gDist<170.){
    // The glass lies back in the wall, whose own thickness shows at one side and throws a shadow on it
    vec3 n, h=into(vec3(q,0.),gDir,vec3(span,w.deep),n); sunny=sunlit(vec3(h.xy+w.at.xy,h.z),w.at);
    if(n.z<.5){ c=mix(c,w.jamb,mask); if(mask>.5){ gFace=n; gSunny=min(gSunny,sunny); gOpen*=.55; gBump=vec2(0.); } return; }
    q=h.xy; sunny=mix(sunny,1.,smoothstep(120.,170.,gDist));
  }
#endif
  float bar=abs(fract(q.x/w.sash+.5)-.5)*w.sash+w.thick*.45, edge=min(bar,min(min(q.x,span.x-q.x),min(q.y,span.y-q.y)));
  float frame=mix(1.-smoothstep(w.thick-gPx.x,w.thick+gPx.x,edge),.18,max(blur,smoothstep(.06,.16,gPx.x))); vec2 t=q/span;
  float hangs=h11(id*17.), low=h11(id*29.); vec3 cloth=mix(vec3(.74,.71,.64),mix(vec3(.72),dye(low),.32),step(.62,h11(id*41.)));
  // Blinds from above, or curtains from the sides
  float drawn=w.kind>1.5||hangs<.36?0.:hangs>.74?step(1.-low*.85,t.y):step(.5-(.12+low*.36),abs(t.x-.5));
  vec3 inside=mix(vec3(.1,.105,.105),cloth*.62,drawn);
#ifndef LITE
  if(gDist<170.){
    vec3 seen=room(q,w.kind>1.5?6.:w.kind>.5?6.5:4.4,span,id,lampOn*mix(w.kind>1.5?.7:.2,1.,uNight),w.kind);
    float folds=hangs>.74?.86+.14*sin(q.y*42.):.84+.16*sin(q.x*34.);
    seen=mix(seen,cloth*folds*mix(.6,.85,lampOn*uNight),drawn);
    inside=mix(seen,inside,smoothstep(120.,170.,gDist));
  }
#endif
  float strength=(w.kind>1.5?1.05:.35+1.25*h11(id*83.))*lampOn*uNight*(1.-frame);
  gGlow+=(gDist<170.?inside:mix(vec3(.4),cloth*.6,drawn))*tone*w.tint*strength*1.5*mask;
  vec3 glass=mix(inside*(1.-uNight*.8),w.tint*.05,w.kind<.5?.12:.3);
  c=mix(c,mix(glass,w.rim,frame),mask);
  gRough=mix(gRough,mix(.05,.45,frame),mask); gSunny=mix(gSunny,sunny,mask); gBump*=1.-mask; gOpen=mix(gOpen,1.,mask);
  gTilt=(vec2(h11(id*7.),h11(id*13.))-.5)*.02*mask*(1.-frame); gMirror=max(gMirror,mask*(1.-frame));
}

/** The board of a shop. at runs from 0 to 1 along it and upwards. */
vec3 shopBoard(vec2 at, float shop, float wide){
  float k=min(floor(shop*${SHOP_COLUMNS * SHOP_ROWS}.),${SHOP_COLUMNS * SHOP_ROWS - 1}.); vec2 o=vec2(mod(k,${SHOP_COLUMNS}.),floor(k/${SHOP_COLUMNS}.)), size=vec2(${SHOP_COLUMNS}.,${SHOP_ROWS}.);
  at=clamp(at,.012,.988); vec2 by=1./(vec2(wide,.86)*size);
  return textureGrad(tShops,(o+vec2(at.x,1.-at.y))/size,vec2(gPx.x*by.x,0.),vec2(0.,gPx.y*by.y)).rgb;
}
/** Which shop is behind this part of the street front, and where the pixel lies in it. */
float shopAt(float u, float width, out vec2 at, out float wide){
  float n=max(1.,floor(width/${SHOP_WIDE.toFixed(1)}+.5)); wide=width/n; float i=clamp(floor(u/wide),0.,n-1.); at=vec2(u-i*wide,0.);
  return h21(vec2(i+(abs(vFace.x)>.5?31.:0.),floor(vWall.y*4096.+.5)));
}

/** The lowest ${SHOP_HIGH} metres of a house with shops. */
void shopfront(inout vec3 c, float u, float v, float width, vec3 paint){
  vec2 p; float wide, shop=shopAt(u,width,p,wide); p.y=v; float shut=step(h11(shop*919.),mix(.1,.42,uNight));
  c=mix(c,mix(vec3(.3,.29,.28),paint,.35)*(.75+.35*h11(shop*77.)),.8);
  if(v<.3){ c*=.62; return; }
  vec4 board=vec4(.1,3.16,wide-.1,4.02);
  if(v>3.08){
    float m=within(p,board,gPx); vec3 sign=shopBoard((p-board.xy)/(board.zw-board.xy),shop,wide);
    c=mix(c*.6,sign,m); gRough=mix(gRough,.4,m); gBump*=1.-m; gGlow+=sign*m*uNight*step(.16,h11(shop*331.))*1.15; return;
  }
  float ribs=.5+.5*sin(v*52.); vec3 tone=mix(vec3(1.,.93,.82),vec3(.84,.93,1.),step(.5,h11(shop*57.)));
  float parts=max(1.,floor((wide-1.5)/1.7+.5));
  if(shut>.5){
    // Rolled down, some of them painted
    float m=within(p,vec4(.18,.3,wide-.18,3.08),gPx); vec3 steel=mix(vec3(.42,.43,.44),dye(shop)*.4+.12,step(.72,h11(shop*13.)));
    c=mix(c,steel*mix(.86,.68+.36*ribs,smoothstep(.05,.02,gPx.y)),m); gRough=mix(gRough,.5,m); gBump*=1.-m; gSunny=mix(gSunny,sunlit(vec3(p,.12),vec4(.18,.0,wide-.18,3.08)),m);
    return;
  }
  Pane pane; pane.deep=.28; pane.thick=.05; pane.share=.82; pane.kind=2.; pane.rim=h11(shop*23.)<.5?vec3(.05,.05,.055):vec3(.5,.5,.5); pane.jamb=c*.8; pane.tint=vec3(1.);
  bool door=p.x>wide-1.35; pane.at=door?vec4(wide-1.3,.05,wide-.18,3.08):vec4(.18,.42,wide-1.38,3.08); pane.sash=door?1.12:(wide-1.56)/parts;
  window(c,p,pane,shop*61.+(door?.37:0.),1.,tone);
#ifndef LITE
  // Prices and offers stuck on the glass
  if(!door&&gDist<110.) for(int i=0;i<2;i++){
    float a=h11(shop*171.+float(i)*3.1), b=h11(shop*37.+float(i)*7.7); vec2 at=vec2(.6+a*(wide-2.9),.95+b*1.1), half2=vec2(.2+.35*b,.18+.3*a), q=abs(p-at)-half2;
    float m=smoothstep(gPx.x,-gPx.x,max(q.x,q.y))*step(.3,h11(shop*7.+float(i))); vec3 ink=i==0?vec3(.72,.06,.05):dye(a+b)*.8;
    ink=mix(ink,vec3(.88),step(.62,fract((p.y-at.y)/.13))*step(q.x,-.05)*step(q.y,-.05)); c=mix(c,ink,m*.92); gRough=mix(gRough,.5,m); gMirror*=1.-m; gGlow*=1.-.6*m;
  }
#endif
}

/** A balcony with its door, as deep as given, seen from the front. size: how wide and high a flat is there. */
void balcony(inout vec3 c, vec2 p, vec2 size, float deep, float id, float house, vec3 paint, vec3 accent, Pane w, float lampOn, vec3 tone){
  vec4 gap=vec4(.09,.13,size.x-.09,size.y-.17); float far=smoothstep(.22,.6,max(gPx.x,gPx.y)), mask=mix(within(p,gap,gPx),.88,far);
  if(mask<.004) return;
  // Many are glazed in, some have an awning
  float glazed=step(h11(id*61.),.3*step(house,.72)), tent=step(.8,h11(id*67.))*(1.-glazed);
  float rail=1.08, solid=house<.34?1.:0., bars=house<.62?1.:0.; vec3 front=solid>.5?accent:bars>.5?vec3(.3,.31,.32):vec3(.34,.42,.44);
  float cover=solid>.5?1.:bars>.5?mix(max(step(abs(fract(p.x/.12)-.5),.12),step(rail-.07,p.y)),.34,smoothstep(.02,.045,gPx.x)):.5;
  cover=max(cover,glazed)*smoothstep(rail+gPx.y,rail-gPx.y,p.y); if(glazed>.5) front=mix(front,paint*1.06,.7);
  vec3 inner=mix(paint*.3,vec3(.045),.45); vec3 n=vec3(0.,0.,1.); float sunny=.25, open=.5, shine=0.; vec3 glow=vec3(0.); vec2 span=gap.zw-gap.xy;
  if(glazed>.5&&p.y>rail){
    vec3 back=c; w.at=vec4(gap.x,rail,gap.z,gap.w); w.deep=.07; w.sash=span.x/max(2.,floor(span.x/.8+.5)); w.thick=.045; w.share=.6; window(c,p,w,id,lampOn,tone); c=mix(back,c,mask); return;
  }
#ifndef LITE
  if(gDist<230.){
    vec3 h=into(vec3(clamp(p-gap.xy,vec2(0.),span),0.),gDir,vec3(span,deep),n);
    sunny=sunlit(h,vec4(0.,solid>.5?rail-gap.y:0.,span.x,span.y))*(solid>.5?1.:bars>.5?.86:.8); open=mix(.95,.42,smoothstep(0.,1.,h.z/deep));
    inner=n.y>.5?vec3(.36,.32,.28):n.y<-.5?mix(paint,vec3(.8),.6):paint*.94;
    if(n.z>.5){
      // A door to the floor beside a window
      float left=h11(id*5.)<.5?h.x:span.x-h.x; vec2 a=gPx*1.2; float glass=max(within(vec2(left,h.y),vec4(.2,.02,1.02,2.12),a),within(vec2(left,h.y),vec4(1.16,.8,span.x-.22,2.12),a));
      float rim=max(within(vec2(left,h.y),vec4(.13,-.1,1.09,2.2),a),within(vec2(left,h.y),vec4(1.09,.73,span.x-.15,2.2),a)); vec3 cloth=mix(vec3(.62,.59,.53),dye(id*3.)*.5+.2,.25);
      vec3 seen=mix(vec3(.06,.065,.07),cloth*.7,step(.4,fract(id*7.3+left*.31)));
      inner=mix(mix(inner,w.rim,rim),seen,glass); shine=glass; glow=mix(vec3(.35),cloth,.5)*tone*lampOn*uNight*1.3*glass*(.4+h11(id*83.));
    }
    // Washing, a chair, plants
    float t=deep*.5/gDir.z; vec3 q=vec3(clamp(p-gap.xy,vec2(0.),span),0.)+gDir*t; float what=h11(id*97.);
    if(q.z<h.z&&q.x>.1&&q.x<span.x-.1){
      if(what<.3){ float i=floor(q.x/.42), len=.5+.6*h11(i+id*9.); float m=step(abs(fract(q.x/.42)-.5),.42)*step(q.y,2.02)*step(2.02-len,q.y)*step(.25,h11(i*3.+id)); inner=mix(inner,mix(vec3(.72),dye(h11(i*7.+id))*.7,.4+.3*h11(i+id*5.)),m); if(m>.5){ n=vec3(0.,0.,1.); shine=0.; open=.75; glow*=0.; } }
      else if(what>.78){ vec2 v=vec2(abs(fract(q.x/.7)-.5)*.7,q.y-1.); float leaf=step(length(v*vec2(1.,.8)),.24+.08*sin(q.x*31.)*sin(q.y*27.)); inner=mix(inner,vec3(.1,.17,.06),leaf); if(leaf>.5){ n=vec3(0.,.3,.95); shine=0.; glow*=0.; } }
    }
  }
#else
  inner=mix(paint*.34,mix(vec3(.05),vec3(.4,.38,.34),step(.5,h11(id*3.))),within(p,vec4(size.x*.2,.2,size.x*.8,2.2),gPx)); glow=vec3(.4)*tone*lampOn*uNight*within(p,vec4(size.x*.2,.2,size.x*.8,2.2),gPx);
#endif
  glow+=vec3(.3)*tone*lampOn*uNight*step(230.,gDist)*(1.-cover);
  // The awning hangs from above
  float drop=gap.w-(.5+.75*h11(id*31.)); float hung=tent*smoothstep(drop-gPx.y,drop+gPx.y,p.y); float hueOf=h11(id*13.); vec3 cloth=hueOf<.3?vec3(.3,.05,.04):hueOf<.5?vec3(.05,.12,.25):hueOf<.68?vec3(.05,.17,.1):hueOf<.86?vec3(.42,.27,.1):vec3(.35,.34,.32); vec3 stripes=mix(cloth,vec3(.72,.68,.6),step(.5,fract(p.x/.5))*step(.4,h11(id*3.3)));
  front=mix(front,stripes,hung); cover=max(cover,hung);
  c=mix(c,mix(inner,front,cover),mask);
  gRough=mix(gRough,mix(mix(.8,.08,shine),solid>.5||hung>.5?.8:.35,cover),mask); gBump*=1.-mask*.8; gGlow+=glow*(1.-cover)*mask; gMirror=max(gMirror,shine*(1.-cover)*mask);
  if(mask>.5){ if(cover<.5) gFace=n; gSunny=mix(sunny,1.,cover); gOpen=mix(open,1.,cover); }
}

/** Light and dark patches that differ from house to house, runs of dirt, and the shade near the ground. */
vec3 weathered(vec3 c, vec2 at, float seed){
  vec4 m=texture2D(tMacro,at/vec2(24.,48.)+seed); c*=.8+.38*m.r;
#ifndef LITE
  float runs=texture2D(tMacro,vec2(at.x/3.1,at.y/70.)+seed*1.7).b; c*=1.-.3*smoothstep(.52,.8,runs)*smoothstep(.35,.7,m.g);
#endif
  return c;
}

void facade(inout vec3 c){
  gGlow=vec3(0.); gMetal=0.; gTilt=vec2(0.); gBump=vec2(0.); gFace=vec3(0.,0.,1.); gSunny=1.; gMirror=0.; gCoat=.04; gAt=vAt.xy; gRough=.85;
  float kind=vWall.x, fine=floor(vWall.y*4096.+.5)/4096., seed=floor(fine*1024.+.001)/1024., busy=floor(vWall.z*512.+.5)/512., base=vWall.w; vec3 paint=vPaint.rgb; gDist=length(vWorld-cameraPosition);
  vec3 sun=vec3(dot(uSunDir.xz,vWay),uSunDir.y,dot(uSunDir.xz,vec2(-vWay.y,vWay.x)));
  float near=smoothstep(95.,18.,gDist);

  if(abs(vFace.y)>.5){
    vec2 p=vAt.xz, rim2=vSize.xz*.5-abs(p); float rim=min(rim2.x,rim2.y), small=min(vSize.x,vSize.z), pick=h11(seed*53.);
    bool yard=kind>10.5&&kind<11.5, green=kind>11.5&&kind<12.5||kind>13.5; float sort=vPaint.w; float made=yard&&abs(sort-1.)<.5?ASPHALT:yard&&abs(sort-2.)<.5||green?GROUND:CONCRETE;
    gAt=(p+seed*40.)/(made==CONCRETE?3.:2.); vec4 k=relief(made,gAt); vec4 m=texture2D(tMacro,(p+seed*90.)/26.);
#ifndef LITE
    vec3 kf=finish(made,gAt).xyz; gBump=slope(k)*near; gOpen=mix(1.,kf.x,near); gRough=kf.y;
#endif
    if(yard){
      if(abs(sort-1.)<.5){ // where cars are left
        c=vec3(.075,.076,.08)*(.5+k.b)*(.8+.4*m.r); bool wider=vSize.x>vSize.z; float a=wider?p.x:p.y, b=wider?rim2.y:rim2.x;
        float px=fwidth(a); c=mix(c,vec3(.62),smoothstep(.05+px,.05,abs(fract(a/2.5)-.5)*2.5)*step(.3,b)*step(b,5.)*.8);
      } else if(abs(sort-2.)<.5) c=mix(vec3(.036,.06,.017),vec3(.115,.1,.055),smoothstep(.4,.8,m.g+.25*(m.b-.5)))*(.35+1.3*k.b);
      else { bool tiny=sort<.5; vec2 q=(p+40.)/(tiny?vec2(.2,.1):vec2(.6)); if(tiny) q.x+=.5*mod(floor(q.y),2.); vec2 f=abs(fract(q)-.5); c=(tiny?mix(vec3(.25,.235,.22),vec3(.27,.18,.145),step(.5,pick)):vec3(.29,.285,.27))*(.55+.75*k.b)*(.78+.44*m.r)*(.93+.14*h21(floor(q))); c*=1.-.35*smoothstep(.45,.5,max(f.x,f.y))*near; }
      if(rim<.22) c=vec3(.34,.33,.31)*(.6+.6*k.b);
    } else if(green) c=paint*(.35+1.5*k.b)*(.7+.6*m.b);
    else if(has(sort,64.)) c=mix(vec3(.24,.085,.045),vec3(.33,.15,.085),h11(seed*29.))*(.55+.8*m.r);
    else if(small>4.5&&kind<13.5){
      // Flat roofs: felt, screed or paint against the rain, behind a low wall that shades one side
      vec3 felt=pick<.34?vec3(.12,.12,.125):pick<.62?vec3(.33,.32,.3):pick<.74?vec3(.27,.13,.09):pick<.82?vec3(.15,.21,.16):vec3(.42,.41,.39);
      c=felt*(.5+.8*k.b)*(.7+.6*m.r); vec2 q=p+sun.xz/max(sun.y,.12)*.7; float shade=min(vSize.x*.5-.25-abs(q.x),vSize.z*.5-.25-abs(q.y));
      gSunny=smoothstep(-.04,.04,shade); float px=fwidth(rim); float cap=smoothstep(.27+px,.27-px,rim); c=mix(c,mix(paint,vec3(.5),.5)*(.6+.6*k.b),cap); gSunny=max(gSunny,cap); gOpen*=mix(.62+.38*smoothstep(.25,1.6,rim),1.,cap);
    } else c=(kind>6.5?paint:mix(paint,vec3(.4),.5))*(.55+.7*k.b);
    if(vFace.y<0.) c*=.7;
    c=mix(c*(1.-.3*uWet),vec3(.82,.86,.92),uSnow*step(.5,vFace.y)*.95);
    return;
  }

  bool side=abs(vFace.x)>.5; float u=side?vAt.z*-vFace.x:vAt.x*vFace.z, width=side?vSize.z:vSize.x, foot=vAt.y+vSize.y*.5; u+=width*.5;
  vec3 e=normalize(side?vec3(vEye.z*-vFace.x,vEye.y,vEye.x*vFace.x):vec3(vEye.x*vFace.z,vEye.y,vEye.z*vFace.z)); gDir=vec3(e.xy,max(-e.z,.045));
  gSunAt=side?vec3(sun.z*-vFace.x,sun.y,sun.x*vFace.x):vec3(sun.x*vFace.z,sun.y,sun.z*vFace.z);
  float v=foot+base, top=base+vSize.y; vec2 at=vec2(u,v); gPx=vec2(fwidth(u),fwidth(v))*.7+1e-4; gSpot=at;

  // What the wall is made of
  bool bricks=kind>1.5&&kind<2.5, boards=kind>3.5&&kind<4.5, metal=kind>12.5&&kind<13.5, leaves=kind>11.5&&kind<12.5||kind>13.5, plaster=kind>4.5&&kind<8.5;
  gAt=at/(bricks||boards?2.:plaster?2.6:leaves?1.6:3.); float made=bricks?BRICK:boards?WOOD:plaster?PLASTER:leaves?GROUND:CONCRETE; vec4 k=relief(made,gAt);
#ifdef LITE
  vec3 kf=vec3(1.,.85,smoothstep(.2,.4,k.b));
#else
  vec3 kf=finish(made,gAt).xyz;
#endif
  gBump=slope(k)*near; gOpen=mix(1.,kf.x,near); gRough=kf.y;
  vec3 wall=weathered(paint*(.56+k.b*.68),at,seed);
  if(bricks) wall=weathered(mix(vec3(.36,.34,.31)*(.4+k.b),paint*(.35+1.3*k.b),kf.z),at,seed);
  else if(boards) wall=weathered(paint*(.25+1.6*k.b),at,seed);
  c=wall;

  if(leaves){
    vec3 P=vWorld+uOrigin; vec2 w=vec2(P.x+P.z,P.y); vec4 big=texture2D(tMacro,w/29.+seed), tuft=texture2D(tMacro,w/3.1);
    if(kind>13.5){ // plants set into a wall, in broad bands of different green
      float t=big.r*.7+big.b*.45; paint=t<.42?paint:t<.5?vec3(.1,.13,.028):t<.58?vec3(.045,.075,.03):t<.63?vec3(.12,.04,.05):t<.72?vec3(.075,.1,.05):vec3(.16,.14,.035);
    }
    c=paint*(.25+1.7*k.b)*(.5+.95*tuft.b)*(.5+.5*smoothstep(0.,min(vSize.y,1.4),foot)); if(h11(seed*7.)>.62&&kind<13.) c=mix(c,h11(seed*3.)<.5?vec3(.5,.13,.2):vec3(.55,.5,.44),smoothstep(.62,.72,tuft.g)*near*.75);
    gBump*=1.8; gOpen*=.55+.45*smoothstep(0.,.8,foot); return;
  }
  if(kind>10.5&&kind<11.5){
    // The wall that holds a yard up
    vec2 q=at/vec2(.62,.3); q.x+=.5*mod(floor(q.y),2.); vec2 f=abs(fract(q)-.5)*vec2(.62,.3); float joint=smoothstep(.262,.3,max(f.x+.002,f.y+.148)); float stone=step(.45,h11(seed*17.));
    c=weathered(mix(vec3(.33,.325,.31),vec3(.4,.37,.32)*(.75+.5*h21(floor(q)))*(1.-.45*joint*near),stone)*(.55+.7*k.b),at,seed)*(.7+.3*smoothstep(0.,.5,top-v)); return;
  }
  if(kind>9.5&&kind<10.5){ // cloth
    float stripes=step(.5,fract(u/.6+.25)); c=mix(paint,mix(paint,vec3(.8,.78,.72),stripes),step(.45,h11(seed*5.)))*.9; gRough=.9; gBump*=.2; return;
  }
  if(kind>8.5&&kind<9.5&&vSize.y>4.5){
    // A poster over several floors: a picture of sorts, and the name of a shop in large letters. Lamps light it from below
    if(side){ c=paint*.4; return; }
    vec2 p=vec2(u,foot), q=p/vSize.xy; float t=h11(seed*97.), low=vSize.x*.2; vec3 from=dye(t)*.62, to=mix(vec3(.8),dye(t+.12),.45); c=mix(from,to,smoothstep(.1,1.,q.y+.16*sin(q.x*4.+t*9.)));
    vec2 o=p-vec2(vSize.x*(.3+.4*h11(seed*23.)),low+(vSize.y-low)*.52); float r=min(vSize.x,vSize.y-low)*.3, round=t<.5?length(o)-r:max(abs(o.x)-r*.62,abs(o.y)-r*1.1);
    c=mix(c,dye(t+.5)*.7,smoothstep(.04,-.04,round)); c=mix(c,vec3(.75),smoothstep(.05,.0,abs(round+.3)-.06)*.8); c=mix(c,to*1.1,smoothstep(.04,-.04,length(o-r*vec2(.15,.2))-r*.42)*.8);
    vec2 a=vec2(q.x,(foot-.35)/low); float m=step(0.,a.y)*step(a.y,1.); vec3 sign=shopBoard(a,h11(seed*531.),vSize.x); c=mix(c,sign,m);
    c*=(.86+.28*k.b)*mix(1.,.6,smoothstep(.06,.0,min(min(u,width-u),min(foot,vSize.y-foot)))); gRough=.7; gBump*=.3; gGlow+=c*uNight*(.5+.5*exp(-foot*.16))*.75; return;
  }
  if(kind>8.5&&kind<9.5){
    c=paint*.4; if(!side){ vec2 p; float wide, shop=shopAt(u,width,p,wide); p.y=foot; float m=within(p,vec4(.06,.05,wide-.06,vSize.y-.05),gPx); vec3 sign=shopBoard(vec2((p.x-.06)/(wide-.12),p.y/vSize.y),shop,wide);
      c=mix(c,sign,m); gRough=.38; gBump*=1.-m; gGlow+=sign*m*uNight*step(.16,h11(shop*331.))*1.15; }
    return;
  }
  if(kind>6.5&&kind<7.5){ c=paint*(.55+.7*k.b); return; }

  float hue=h11(seed*71.), look=h11(seed*131.), traits=vPaint.w; bool grounded=base<1.;
  // Streets are darker below, between the houses
  if(grounded) gOpen*=mix(.58,1.,smoothstep(0.,15.,v));
  if(uNight>0.&&grounded) gGlow+=c*vec3(1.,.62,.3)*.05*exp(-max(v,0.)*.2);
  vec3 accent=hue<.22?vec3(.4,.39,.38):hue<.4?paint*vec3(.74,.5,.38):hue<.62?vec3(.74,.73,.7):hue<.74?paint*vec3(.55,.62,.66):paint*.72;
  Pane pane; pane.rim=look<.72?vec3(.76,.76,.74):look<.86?vec3(.2,.13,.09):vec3(.1,.105,.11); pane.tint=vec3(.84,.92,.93); pane.kind=0.; pane.thick=.055; pane.deep=.17; pane.jamb=mix(paint,vec3(.7),.3)*.85;

  if(kind>7.5&&kind<8.5){
    // Balconies one above the other, all in one box
    float high=max(abs(traits),2.4); float i=floor(foot/high), parts=side?1.:max(1.,floor(width/4.8)), flat2=min(floor(u/width*parts),parts-1.); vec2 p=vec2(u-flat2*width/parts,foot-i*high); float id=h21(vec2((fine-seed)*4096.+flat2*3.1+(side?5.:0.),i)+seed*91.7+busy*37.);
    float lampOn=step(1.-busy,h21(vec2(i*1.7+(fine-seed)*9000.+flat2*7.3,seed*37.+busy*31.))); vec3 tone=lampTone(h11(id*51.+seed));
    if(i*high>vSize.y-1.2) return;
    c=mix(wall,accent,.35*step(.5,look));
    if(side&&traits>0.&&h11(seed*19.)<.45){ c=wall; return; }
    balcony(c,p,vec2(width/parts,high),side?vSize.x:vSize.z,id,traits<0.?.8:h11(seed*43.),wall,accent,pane,lampOn,tone);
    return;
  }

  bool shops=has(traits,1.); float lower=shops?${SHOP_HIGH.toFixed(1)}:${FOOT_HIGH.toFixed(1)};
  if(!grounded) lower=0.;
  if(grounded&&shops&&v<lower){ shopfront(c,u,v,width,paint); return; }
  if(grounded&&v<lower&&kind>.5&&!metal){ c=mix(c*.62,vec3(.26,.25,.24)*(.5+k.b),.6); gOpen*=.85; return; }

  if(metal){
    // Halls: ribbed sheets, a strip of glass under the roof, big doors
    float rib=fract(u/.32); c=weathered(paint*(.8+.12*k.b),at,seed); if(gPx.x<.12){ gBump=vec2(smoothstep(.0,.12,rib)*smoothstep(.36,.24,rib)-smoothstep(.5,.62,rib)*smoothstep(.86,.74,rib),0.)*.9*smoothstep(.12,.04,gPx.x); c*=1.-.14*smoothstep(.12,.02,gPx.x)*step(.6,rib); }
    gRough=.5; float bays=max(1.,floor(width/7.+.5)), wide=width/bays; vec2 id=vec2(floor(u/wide),0.), p=vec2(u-id.x*wide,v); float cell=h21(id+seed*17.);
    if(v>top-1.1) c=mix(c,accent*.9,step(.3,hue));
    pane.kind=1.; pane.rim=vec3(.45); pane.sash=wide/5.; pane.deep=.06; pane.share=.55; pane.at=vec4(-pane.sash,max(3.,top-3.4),wide+pane.sash,top-1.7);
    if(top>6.&&look<.7) window(c,p,pane,cell,step(1.-busy,cell),vec3(.85,.93,1.));
    if(cell<.42&&v<4.6){ float m=within(p,vec4(1.2,.0,wide-1.2,4.4),gPx); c=mix(c,mix(vec3(.5,.52,.53),accent,.5)*(.86+.14*sin(v*18.)*smoothstep(.1,.04,gPx.y)),m); gBump*=1.-m; }
    return;
  }

  // Rows of rooms
  float y=v-lower, high, wide; vec2 id, p, bay;
  if(kind<.5){ high=3.7; wide=1.55; } else if(kind<1.5){ high=3.5; wide=3.3; } else if(bricks){ high=3.3; wide=2.8; } else if(kind<3.5){ high=3.5; wide=5.2; } else if(boards){ high=3.; wide=2.7; }
  else { high=3.; wide=kind<5.5?3.6:${ROOM_WIDE.toFixed(1)}; }
  float rise=top-(grounded?lower:base)-(kind<.5?0.:.5); if(!grounded) y=foot;
  float floors=max(1.,floor(rise/(high-.1)+.5)); high=max(rise/floors,2.4); float n=max(1.,floor(width/wide+.5)); bay=vec2(width/n,high);
  id=floor(vec2(u,y)/bay); id.x=clamp(id.x,0.,n-1.); p=vec2(u,y)-id*bay;
  float cell=h21(id+seed*91.7+busy*37.+(side?.37:0.)), lampOn=step(1.-busy,h21(id*1.7+seed*37.+busy*31.+(side?5.:0.))); vec3 tone=lampTone(h11(cell*51.+seed));

  if(kind<.5){
    // Glass from top to bottom; between the floors it is painted from behind
    vec3 tint=paint*1.25; float band=step(p.y,.85), fins=step(.55,look), line=smoothstep(.05+gPx.x,.05,min(p.x,bay.x-p.x)), across=smoothstep(.045+gPx.y,.045,min(p.y,abs(p.y-.85)));
    lampOn=max(step(1.-busy*.9,h21(vec2(floor(id.x/4.),id.y)*1.7+seed*37.)),step(.84,h21(vec2(id.y,seed*13.)))); tone=mix(vec3(1.,.84,.62),vec3(.8,.92,1.),step(.35,h11(id.y*3.+seed)));
    pane.kind=1.; pane.at=vec4(-bay.x,.85,bay.x*2.,high); pane.sash=bay.x; pane.thick=.03; pane.deep=.04; pane.rim=vec3(.12,.125,.13); pane.share=.77; pane.tint=tint;
    c=tint*.16; gRough=.12; gBump=vec2(0.); gMirror=1.; gOpen=1.;
    if(band<.5) window(c,p,pane,cell,lampOn,tone);
    c=mix(c,vec3(.14,.145,.15),max(line,across)*smoothstep(.3,.1,gPx.x)); gCoat=mix(.2,.42,hue); gRough=mix(gRough,.4,max(line,across));
    gTilt=(vec2(h11(cell*7.),h11(cell*13.))-.5)*.014;
    float fin=fins*smoothstep(.09+gPx.x,.09,abs(mod(u+bay.x*.0,bay.x*2.)-.09)); c=mix(c,vec3(.6,.61,.62),fin); gRough=mix(gRough,.45,fin); gCoat=mix(gCoat,.04,fin); gMirror*=1.-fin;
    if(top-v<1.6&&!grounded){ c=mix(c,vec3(.3,.31,.32),.7); gGlow*=0.; }
    return;
  }
  if(id.y>=floors){ // the wall around the roof
    c=mix(c,accent,kind>5.5&&kind<6.5?.6*step(.4,look):.25)*(1.-.16*smoothstep(.1,.5,top-v)); return;
  }
  float share=.3;
  if(kind<1.5){
    // Dressed stone: deep windows between piers
    vec2 q=at/vec2(1.1,.55); q.x+=.5*mod(floor(q.y),2.); vec2 f=abs(fract(q)-.5)*vec2(1.1,.55); c*=(.9+.2*h21(floor(q)+seed))*(1.-.28*smoothstep(.535,.55,max(f.x,f.y+.275))*near);
    float half2=has(traits,4.)?bay.x*.33:.78; pane.at=vec4(bay.x*.5-half2,.75,bay.x*.5+half2,high-.45); pane.deep=.34; pane.sash=half2; pane.kind=1.; pane.rim=vec3(.16,.15,.14); share=.42;
    c*=1.+.1*step(p.y,.2); lampOn=step(1.-busy,h21(vec2(floor(id.x/3.),id.y)*1.7+seed*37.)); tone=mix(vec3(1.,.86,.66),vec3(.86,.94,1.),step(.5,h11(id.y+seed*9.)));
  } else if(bricks){ pane.at=vec4(bay.x*.5-.68,.85,bay.x*.5+.68,high-.55); pane.deep=.2; pane.sash=.68; share=.3; }
  else if(kind<3.5){
    // Rows of windows from one end to the other, with panels between them
    pane.sash=bay.x/4.; pane.at=vec4(-pane.sash,1.05,bay.x+pane.sash,high-.5); pane.deep=.14; pane.kind=1.; pane.rim=vec3(.2,.205,.21); pane.thick=.035; share=.55;
    vec2 f=vec2(abs(fract(u/pane.sash)-.5)*pane.sash,p.y); c*=1.-.3*smoothstep(pane.sash*.5-.03,pane.sash*.5,f.x)*near; c=mix(c,accent,.75*step(.55,look)*step(p.y,1.05));
    lampOn=step(1.-busy,h21(vec2(floor(u/7.),id.y)*1.7+seed*37.)); tone=mix(vec3(1.,.88,.7),vec3(.82,.92,1.),step(.4,h11(id.y+seed*9.)));
  } else if(boards){ pane.at=vec4(bay.x*.5-.62,.85,bay.x*.5+.62,high-.55); pane.sash=.62; pane.deep=.1; pane.rim=vec3(.7,.68,.62); share=.28; }
  else if(kind<5.5){
    bool hall=has(traits,4.); float half2=hall?min(1.25,bay.x*.36):.56; pane.at=vec4(bay.x*.5-half2,hall?.95:.85,bay.x*.5+half2,high-(hall?.55:.6)); pane.sash=hall?half2*.6667:half2; share=hall?.34:.2; pane.deep=.2;
    float ring=within(p,pane.at+vec4(-.12,-.12,.12,.12),gPx); c=mix(c,mix(paint,vec3(.85),.6)*(.7+.4*k.b),ring*(hall?0.:1.));
    if(hall) c=mix(c,accent*(.65+.5*k.b),step(p.x,.45)*step(.5,fract(id.x*.5+.25))+step(p.y,.3)*.7);
    else if(look>.35){ // shutters
      vec2 q=vec2(abs(p.x-bay.x*.5)-half2-.34,p.y); float m=within(q,vec4(-.24,pane.at.y,.24,pane.at.w),gPx); vec3 leaf=hue<.3?vec3(.12,.2,.16):hue<.6?vec3(.2,.11,.06):hue<.8?vec3(.13,.2,.28):vec3(.5,.48,.44);
      c=mix(c,leaf*mix(1.,.72+.4*step(.4,fract(p.y/.07)),smoothstep(.04,.015,gPx.y)),m); gBump*=1.-m;
    }
  } else {
    // Homes. Both halves of the front mirror each other, and some rows of rooms have a balcony
    float col=min(id.x,n-1.-id.x), pick=h21(vec2(col*3.7+1.,floor(seed*511.)+(side?7.:0.))); bool blind=side&&has(traits,2.), small=pick>.84||blind, fresh=has(traits,8.), estate=has(traits,32.);
    if(side&&has(traits,16.)){
      // Hollow bricks between the concrete of the floors and the corners, as the neighbour who never came would have hidden them
      vec2 q=at/vec2(.39,.2); q.x+=.5*mod(floor(q.y),2.); vec2 f=abs(fract(q)-.5)*vec2(.39,.2); float joint=smoothstep(.178,.195,max(f.x,f.y+.095));
      c=mix(mix(vec3(.33,.125,.06),vec3(.42,.2,.11),h21(floor(q)+seed))*(.6+.6*k.b),vec3(.36,.34,.31),joint*.75*smoothstep(.12,.03,gPx.y));
      float edge=min(u,width-u), frame=max(step(p.y,.28),max(step(edge,.34),step(abs(edge-width*.5),.17))); c=mix(c,vec3(.33,.325,.31)*(.55+.8*k.b),frame); c=weathered(c,at,seed); return;
    }
    if(estate){
      // Broad bands of a strong colour
      accent=hue<.24?vec3(.44,.15,.08):hue<.44?vec3(.55,.33,.12):hue<.6?vec3(.13,.25,.37):hue<.76?vec3(.2,.31,.22):vec3(.3,.3,.31);
      float on=look<.34?step(id.y,1.5)+step(floors-2.5,id.y):look<.67?step(.5,mod(col,2.)):step(mod(id.y,5.),.5)+step(floors-1.5,id.y); c=mix(c,accent*(.6+.6*k.b),min(on,1.)*.88);
    }
    if(blind&&abs(id.x-floor(n*.5))>.5){ // only joints between the slabs of insulation
      vec2 f=abs(fract(at/vec2(1.2,.6))-.5); c*=1.-.09*smoothstep(.47,.5,max(f.x,f.y))*smoothstep(.1,.03,gPx.x); if(look>.6&&v<lower+high*1.02) c=mix(c,accent,.5); return;
    }
    bool stripes=look>.45&&look<.8&&!estate; if(stripes&&pick>.5) c=mix(c,accent*(.6+.6*k.b),.85); if(look<.3) c=mix(c,vec3(.72,.71,.68)*(.6+.6*k.b),within(p,vec4(-1.,-.02,99.,.2),gPx));
    if(pick<.34&&!blind&&n>1.5&&!estate&&!fresh){ balcony(c,p,bay,1.15,cell,h11(seed*43.),wall,accent,pane,lampOn,tone); if(cell<.5) gGlow*=.8; return; }
    float half2=min(small?.36:look<.4?.78:look<.72?.62:1.,bay.x*.5-.25), sill=small?1.2:.88; pane.at=vec4(bay.x*.5-half2,sill,bay.x*.5+half2,min(sill+(small?1.:1.42),high-.35)); pane.sash=small?half2*2.:half2>.9?half2*.6667:half2; share=half2*.9/bay.x;
    if(fresh){ // from the floor to the ceiling, in dark frames
      half2=small?.42:min(1.2,bay.x*.5-.3); pane.at=vec4(bay.x*.5-half2,small?1.1:.24,bay.x*.5+half2,high-.34); pane.sash=small?half2*2.:half2; pane.rim=vec3(.07,.072,.075); pane.deep=.2; pane.tint=vec3(.76,.84,.87); share=half2*1.5/bay.x;
      c=mix(c,vec3(.75,.74,.72)*(.6+.6*k.b),step(p.y,.24)*.6);
    }
    // An air conditioner below the window, with the shadow it throws, and here and there a dish
    if(!small&&!fresh&&gDist<260.){
      vec2 a=vec2(bay.x*.5+(h11(cell*9.)<.5?-.42:.42),.44), s=clamp(gSunAt.xy/max(gSunAt.z,.12)*.3,-.7,.7); float is=step(.6,h11(cell*43.))*smoothstep(.12,.05,gPx.x);
      vec2 q=abs(p-a)-vec2(.4,.28), o=abs(p+s-a)-vec2(.4,.28); c*=1.-.5*is*smoothstep(.03,-.03,max(o.x,o.y))*step(0.,gSunAt.z)*(1.-uNight);
      float box=smoothstep(gPx.x,-gPx.x,max(q.x,q.y))*is; vec3 unit=vec3(.7,.7,.67)*(.55+.45*smoothstep(.2,.23,length(p-a+vec2(.1,0.)))); c=mix(c,unit,box); gBump*=1.-box;
      float r=length((p-vec2(bay.x-.35,1.9))*vec2(1.,.86)), dish=step(.93,h11(cell*71.))*smoothstep(gPx.x,-gPx.x,r-.36)*smoothstep(.12,.05,gPx.x); c=mix(c,vec3(.72)*(.7+.3*smoothstep(.0,.36,r)),dish);
    }
    // The gas pipe
    float pipe=smoothstep(.028+gPx.x,.028,abs(u-bay.x*floor(n*.5)-.12))*smoothstep(.05,.02,gPx.x)*step(.4,h11(seed*3.))*(fresh||estate?0.:1.); c=mix(c,vec3(.6,.42,.05),pipe*.9);
  }
  // Sills, and the runs of dirt below them
  float below=smoothstep(pane.at.y-1.1,pane.at.y,p.y)*step(p.y,pane.at.y)*smoothstep(pane.at.x-.1,pane.at.x+.05,p.x)*smoothstep(pane.at.z+.1,pane.at.z-.05,p.x); c*=1.-.16*below*k.b;
  float sill=within(p,vec4(pane.at.x-.1,pane.at.y-.09,pane.at.z+.1,pane.at.y),gPx)*(kind>2.5&&kind<3.5?0.:1.); c=mix(c,vec3(.62,.61,.58)*(.6+.5*k.b),sill*.85);
  pane.share=share; window(c,p,pane,cell,lampOn,tone);
  c*=1.-.25*uWet*(1.-gMirror);
}`;

/** Houses: walls of windows with rooms behind them, balconies, shops, yards. Drawn on boxes. */
export function facadeMaterial() {
  return lit(new MeshStandardMaterial({ roughness: 0.8, metalness: 0 }), {
    key: 'facade',
    uniforms: { tShops: { value: shopSigns() } },
    vertexPars: `attribute vec4 aWall, aPaint; varying vec3 vAt, vFace, vEye, vSize; varying vec4 vWall, vPaint; varying vec2 vWay;`,
    vertex: /* glsl */`
      {
        vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vSize=size; vAt=position*size; vFace=normal; vWall=aWall; vPaint=aPaint;
        vec3 to=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz-cameraPosition;
        mat3 turn=mat3(modelMatrix)*mat3(instanceMatrix[0].xyz/size.x,instanceMatrix[1].xyz/size.y,instanceMatrix[2].xyz/size.z);
        vEye=to*turn; vWay=normalize(turn[0].xz);
      }`,
    fragmentPars: FACADE,
    color: 'facade(diffuseColor.rgb);',
    surface: 'roughnessFactor=gRough; metalnessFactor=gMetal;',
    normal: /* glsl */`
      if(abs(vFace.y)<.5&&gFace.z<.99){ vec3 up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz; normal=normalize(cross(up,normal)*gFace.x+up*gFace.y+normal*gFace.z); gAt=vec2(0.); }
      normal=normalize(tilted(normal,gAt,gBump)+vec3(gTilt,0.));`,
    emissive: 'totalEmissiveRadiance+=gGlow;',
    physical: 'material.specularColor=max(material.specularColor,vec3(gCoat)*mix(vec3(1.),normalize(vPaint.rgb+.02)*1.6,step(.05,gCoat))); material.specularColorBlended=material.specularColor;',
    lit: /* glsl */`
      { float s=mix(gSunny,1.,uNight); reflectedLight.directDiffuse*=s; reflectedLight.directSpecular*=s; }
      if(gMirror>.1&&gDist<900.){
        // The houses across the street show in the panes, below the sky
        vec3 d=normalize(vec3(gDir.xy+gTilt*2.,gDir.z)); float t=38./max(d.z,.06); vec2 q=gSpot+d.xy*t; float i=floor(q.x/16.+h11(floor(vWall.y*1024.+.01)*.7)*9.), tall=8.+22.*h11(i*7.3+floor(vWall.y*1024.+.01)*.31);
        float there=smoothstep(-.6,.6,tall-q.y)*gMirror*smoothstep(900.,500.,gDist); vec2 f=abs(fract(q/vec2(3.2,3.))-.5); float pane=step(max(f.x,f.y+.08),.27);
        vec3 seen=mix(vec3(.3,.27,.23),vec3(.4,.39,.37),h11(i))*(1.-.55*pane)*(uHorizon*1.15+uSunDir.y*.3*(1.-uNight)); seen=mix(seen,seen*.3+vec3(1.,.7,.4)*.12*pane*step(.7,h21(floor(q/vec2(3.2,3.)))),uNight);
        float k=1.-clamp(d.z,0.,1.); k*=k*k*k*k; reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,seen*(material.specularColor+(1.-material.specularColor)*k),there);
      }`,
    liteLit: 'gSun=gSunny; if(gRough<.2){ vec3 v=normalize(vWorld-cameraPosition); float k=1.-clamp(-dot(v,N),0.,1.); extra=mirrorOf(reflect(v,N),.1)*(gCoat+(1.-gCoat)*k*k*k*k*k); }'
  });
}
