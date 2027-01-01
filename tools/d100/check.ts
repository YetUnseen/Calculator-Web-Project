// Looks along a whole road for buildings and streets on the road, low bridges, bumps and tight bends.
//   npx esbuild tools/d100/check.ts --bundle --platform=node --format=esm --outfile=/tmp/check.mjs
//   node /tmp/check.mjs 0 1 found.json        (the D-100)
//   node /tmp/check.mjs 0 1 found.json nma    (the one to the motorway)
import fs from 'node:fs';
import { D100Map, BLOCK_LENGTH } from '../../src/sim/d100';
import { CityRouteController } from '../../src/sim/route';
import { Strand } from '../../src/world/RoadNetwork';
import { Land } from '../../src/world/Land';
const r=(n:string)=>new Uint8Array(fs.readFileSync('data/'+n+'.bin'));
const first=new D100Map(r('d100'),r('streets')), other=new D100Map(r('nma'),r('nma_streets')); first.join(other);
const map=process.argv[5]==='nma'?other:first;
const part=+process.argv[2], parts=+process.argv[3];
const route=new CityRouteController(); (route as any).useMap(map,0);
const strand=new Strand(route,null,-Infinity,null,1e9); const land=new Land(); land.map=map;
const begin=map.motorway?map.forkS+300:0, long=map.endS-begin;
const from=Math.ceil((begin+long/parts*part)/144)*144, to=Math.floor((begin+long/parts*(part+1))/144)*144;
const found:Record<string,[number,number,string][]>={};
const say=(kind:string,s:number,v:number,t='')=>{(found[kind]??=[]).push([Math.round(s),+v.toFixed(3),t]);};
const g:any={height:0,offRoad:0,biome:[0,0,0,0],urban:0,d:0,s:0};
const q={x:0,y:0,z:0}, pl={s:0,d:0};
const pt=(s:number,d:number)=>strand.path.point(s,d,0,{x:0,y:0,z:0});
// line shape
for(let s=from;s<to;s+=6){
  const k=map.curvature(s), dk=Math.abs(map.curvature(s+6)-k)/6; if(Math.abs(k)>1/260)say('tight curve (radius m)',s,1/Math.abs(k)); if(dk>1.2e-4)say('curvature jump',s,dk);
  const sl=map.slope(s); if(Math.abs(sl)>.07)say('steep',s,sl); const kv=(map.slope(s+12)-map.slope(s-12))/24; if(Math.abs(kv)>1/900)say('crest or dip (radius m)',s,1/kv);
  const b=(strand.path.bank(s+12)-strand.path.bank(s))/12; if(Math.abs(b)>.0022)say('bank twist per m',s,b);
}
const poly=(b:any)=>{const c=Math.cos(b.turn),n=Math.sin(b.turn);const out=[];for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1],[0,-1],[1,0],[0,1],[-1,0],[-.5,-1],[.5,-1],[-.5,1],[.5,1],[0,0]])out.push([b.x+c*b.w/2*u+n*b.d/2*v,b.z-n*b.w/2*u+c*b.d/2*v]);return out;};
const towers=map.towers();
let done=-1;
for(let s0=from;s0<to;s0+=144){
  const k=s0/144;
  land.reset(); land.update([strand],strand,s0-1500+1400); 
  const mid=pt(s0+72,0), samples=land.near(mid.x,mid.z,140);
  // ground through the road
  const cache=new Map<string,number>(); const cell=4;
  const h=(i:number,j:number)=>{const key=i+','+j;let v=cache.get(key);if(v===undefined){v=land.ground(i*cell,j*cell,samples,1.5,g).height;cache.set(key,v);}return v;};
  let worst=-9,ws=0,wd=0,gap=0,gs=0,gd=0;
  for(let s=s0;s<s0+144;s+=4)for(let d=-25.5;d<=10.3;d+=1.8){
    const p=pt(s,d); const u=p.x/cell,v=p.z/cell,i=Math.floor(u),j=Math.floor(v),fu=u-i,fv=v-j;
    const y=fu+fv<1?h(i,j)+(h(i+1,j)-h(i,j))*fu+(h(i,j+1)-h(i,j))*fv:h(i+1,j+1)+(h(i,j+1)-h(i+1,j+1))*(1-fu)+(h(i+1,j)-h(i+1,j+1))*(1-fv);
    const over=y-p.y; if(over>worst){worst=over;ws=s;wd=d;}
  }
  if(worst>-.12)say('ground above road',ws,worst,'d='+wd.toFixed(1));
  // floating edge: ground much lower than the shoulder right beside the road
  if(!map.bridgeAt(s0+72)) for(let s=s0;s<s0+144;s+=24)for(const d of [-29.5,14]){const p=pt(s,d);const y=land.ground(p.x,p.z,samples,0,g).height;const drop=p.y-y;if(drop>2.6||drop<-3)say('edge step',s,drop,'d='+d);}
  // buildings
  for(let kk=k-1;kk<=k+1;kk++)for(const b of map.buildings(kk)){ if(kk!==k)continue; let hit=0,sd='';for(const [x,z] of poly(b)){strand.path.locate(x,z,s0+72,pl);if(pl.d>-27.5&&pl.d<12.2&&Math.abs(pl.s-s0-72)<300){const m=Math.min(pl.d+27.5,12.2-pl.d);if(m>hit){hit=m;sd=`d=${pl.d.toFixed(1)} ${b.w}x${b.d}x${b.h} ${map.bridgeAt(pl.s)?'bridge':map.tunnelAt(pl.s)?'tunnel':''}`;}}}if(hit)say('building in road',s0+72,hit,sd);}
  // buildings on streets
  for(const st of map.streetsAt(k)){ if(st.bridge)continue; let bad=0,n=0; for(let i=2;i<st.points.length;i+=2){const ax=st.points[i-2],az=st.points[i-1],bx=st.points[i]-ax,bz=st.points[i+1]-az,len=Math.hypot(bx,bz);for(let t=0;t<len;t+=5){n++;for(const e of [-1,0,1])if(map.occupied(ax+bx*t/len-bz/len*e*st.width/2,az+bz*t/len+bx/len*e*st.width/2,s0+72,-.4)){bad++;break;}}} if(bad>1){strand.path.locate(st.points[0],st.points[1],s0+72,pl);say(Math.min(Math.abs(pl.d-10),Math.abs(pl.d+26))<12?'building on frontage street':'building on street',s0+72,bad*5,`d=${pl.d.toFixed(0)} main=${st.main}`);} }
  // streets
  const over=map.meta.over;
  for(const st of map.streetsAt(k)){ let min=99,at=0,len=0; for(let i=0;i<st.points.length;i+=2){strand.path.locate(st.points[i],st.points[i+1],s0+72,pl);if(i)len+=Math.hypot(st.points[i]-st.points[i-2],st.points[i+1]-st.points[i-1]);const inside=Math.min(pl.d-st.width/2>-60?pl.d+st.width/2+27:-9, 12-(pl.d-st.width/2)); if(-inside<min){min=-inside;at=pl.s;} }
    if(min<-.3&&!(map.bridgeAt(at)&&!st.bridge))say(st.bridge?'bridge street in road':'street in road',at,-min,`w=${st.width} main=${st.main} len=${len.toFixed(0)}`);
    // ends close to the road
    if(!st.bridge)for(const e of [0,st.points.length-2]){strand.path.locate(st.points[e],st.points[e+1],s0+72,pl);const near=pl.d>0?pl.d-10:-26-pl.d;const x0=st.points[e],z0=st.points[e+1];const joined=[k-1,k,k+1].some(q=>map.streetsAt(q).some(o=>o!==st&&[0,o.points.length-2].some(f=>Math.hypot(o.points[f]-x0,o.points[f+1]-z0)<2.5)))||map.opening(pl.s,pl.d>0?1:-1)>0;if(!joined&&near<9&&near>-3)say(st.main?'main street end at road':'small street end at road',pl.s,pl.d,`w=${st.width} len=${len.toFixed(0)}`);} }
}
for(const t of towers){ for(const [x,z] of poly(t)){ for(let s=from;s<to;s+=40){const f=map as any; f.position(s,q); if(Math.hypot(q.x-x,q.z-z)<45){strand.path.locate(x,z,s,pl);if(pl.d>-27.5&&pl.d<12.2)say('tower in road',pl.s,t.h,`d=${pl.d.toFixed(1)}`);break;}}}}
for(const [s,turn,w] of map.meta.over){ if(s<from||s>=to)continue; const foot=w<5; const up=foot?5.7:6.5,thick=foot?.5:1.25,sk=Math.tan(turn); const lv=(d:number)=>pt(s+(d+9.45)*sk,d).y; const level=Math.max(lv(-29.1),lv(14.2),lv(-9.45))+up; let hi=-1e9;for(let d=-25.9;d<=10.5;d+=6)for(const e of [-1,0,1])hi=Math.max(hi,pt(s+(d+9.45)*sk+e*w/2/Math.cos(turn),d).y); const level2=hi+up; let clear=99; for(let d=-26;d<=10;d+=2)for(const e of [-w/2,0,w/2])clear=Math.min(clear,level2-thick-pt(s+(d+9.45)*sk+e/Math.cos(turn),d).y); if(clear<4.9)say('low bridge',s,clear,`w=${w} turn=${turn}`); if(Math.abs(turn)>1.05)say('very slanted bridge',s,turn,`w=${w}`); if(map.bridgeAt(s))say('bridge over bridge',s,w); if(map.tunnelAt(s))say('bridge in tunnel',s,w); const bs=map.meta.over.filter(([a])=>a!==s&&Math.abs(a-s)<12);if(bs.length)say('bridges overlap',s,w,JSON.stringify(bs)); }
fs.writeFileSync(process.argv[4],JSON.stringify(found));
