import functools,builtins
print=functools.partial(builtins.print,flush=True)
import sys; sys.path.insert(0,'tools/d100')
from road import ROAD,HERE,OUT,unpacked
NMA=ROAD=='nma'
import pyarrow.parquet as pq,shapely,shapely.ops,numpy as np,math,pickle,json,zlib,collections,struct
from scipy import ndimage as nd
from scipy.spatial import cKDTree
G='work/'
K=math.pi/180*6371008.8; LA=41.0; cx=math.cos(LA*math.pi/180)
f=lambda a:np.column_stack([(a[:,0]-28.9)*K*cx,(a[:,1]-LA)*K])
# ---- centreline
P=pickle.load(open(G+'path.pkl','rb')); ids={p[0] for p in P}
allseg=pq.read_table(G+'roads.parquet').to_pylist(); seg={r['id']:r for r in allseg if r['id'] in ids}
pts=[]
for i,a,b in P:
    g=shapely.transform(shapely.from_wkb(seg[i]['geometry']),f); pts+=list(shapely.ops.substring(g,a,b,normalized=True).coords)
raw=shapely.LineString(pts); KNOT=25.
S0=-1200.; FORK=6175.
if NMA:
    # It begins on the D-100, on exactly the line that is packed for that, and leaves it at FORK
    M0,kn0,h0,homes0=unpacked('d100'); S0=FORK-1000; i0=int((S0+1200)//KNOT); iF=int((FORK+1200)//KNOT)
    old=shapely.LineString(kn0[i0:iF+24]); cut=old.project(shapely.Point(kn0[iF])); off=raw.project(shapely.Point(kn0[iF])); rest=shapely.ops.substring(raw,off+4,raw.length)
    raw0=raw; raw=shapely.LineString(list(shapely.ops.substring(old,0,cut).coords)+list(rest.coords)); shift=off+4-shapely.ops.substring(old,0,cut).length-4
d=np.arange(0,raw.length,2.); q=shapely.get_coordinates(shapely.line_interpolate_point(raw,d))
def smooth(q,sig):
    # smooth by reflecting about the ends
    return np.column_stack([nd.gaussian_filter1d(q[:,k],sig/2,mode='nearest') for k in(0,1)])
plain=q; q=smooth(q,22); held=np.ones(len(d))
if NMA: t_=np.clip((d-cut)/110,0,1); held=t_*t_*(3-2*t_); e_=shapely.get_coordinates(shapely.line_interpolate_point(old,d)); q=e_*(1-held[:,None])+q*held[:,None]
def curv(q):
    a=np.gradient(q,axis=0);b=np.gradient(a,axis=0); return (a[:,0]*b[:,1]-a[:,1]*b[:,0])/np.maximum(np.hypot(*a.T)**3,1e-9)
for it in range(60): # soften only the tight bends
    k=np.abs(nd.gaussian_filter1d(curv(q),8)); w=np.clip((nd.maximum_filter1d(k,90)-.0062)/.002,0,1)
    if w.max()==0: break
    w=(nd.gaussian_filter1d(w,30)*held)[:,None]; q=q*(1-w)+smooth(q,40)*w
L=shapely.LineString(q if NMA else q[15:-15]); print('length',raw.length,L.length,'max curvature',np.abs(curv(q))[50:-50].max())
n=int(L.length//KNOT)
kn=shapely.get_coordinates(shapely.line_interpolate_point(L,np.arange(n)*KNOT)); 
if NMA: kn[:iF-i0+1]=kn0[i0:iF+1]
END=S0+(n-1)*KNOT
sraw=lambda p:shapely.line_locate_point(L,shapely.points(p))+S0
# old distances along the raw path -> s
def conv(at): return float(sraw(shapely.get_coordinates(shapely.line_interpolate_point(raw,at)))[0])
F=pickle.load(open(G+'flags.pkl','rb'))
bridges=[[round(conv(a)),round(conv(b))] for a,b in F['bridge'] if b-a>95]; tunnels=[[round(conv(a)),round(conv(b))] for a,b in F['tunnel']]
speeds=[[-1200,90],[round(conv(31346)),70],[round(conv(35358)),80],[round(conv(39370)),90],[round(conv(94260)),70],[round(conv(114755)),90]]
if NMA:
    conv=lambda at:float(at-shift+S0) # lengths hardly change; towards the end a little
    fit=lambda at:float(sraw(shapely.get_coordinates(shapely.line_interpolate_point(raw0,at)))[0])
    bridges=[[round(fit(a)),round(fit(b))] for a,b in F['bridge'] if b-a>95 and fit(a)>FORK+60]; tunnels=[[round(fit(a)),round(fit(b))] for a,b in F['tunnel']]
    speeds=[[round(S0),90],[FORK-60,60]]+[[round(fit(a)),v] for a,v in F['speed'] if fit(a)>FORK+60]
# ---- elevation
Z=np.load(G+'dem.npz'); E=Z['E']; N=2**12*256
def dem(x,y):
    lon=np.asarray(x)/(K*cx)+28.9; lat=np.asarray(y)/K+LA
    c=(lon+180)/360*N-Z['x0']*256-.5; r=(1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*N-Z['y0']*256-.5
    return nd.map_coordinates(E,[r,c],order=1,mode='nearest')
s=S0+np.arange(n)*KNOT; h=np.maximum(dem(*kn.T),1.5); h=nd.gaussian_filter1d(h,3)
at=lambda v:int(np.clip(round((v-S0)/KNOT),1,n-2))
for a,b in bridges if not NMA else []:
    if b-a<150: continue
    i,j=at(a-60),at(b+60); ha,hb=h[max(0,i-2):i+1].mean(),h[j:j+3].mean(); t=np.linspace(0,1,j-i+1)
    h[i:j+1]=ha+(hb-ha)*t; print('bridge',a,b,round(ha),round(hb))
if NMA:
    # A motorway cuts through what rises and is carried over what falls away. The line that stays nearest to the land without bending much
    # or climbing more than 5 in 100; the land does not count where a bridge or a tunnel takes the road
    from scipy.linalg import solveh_banded
    g0=np.maximum(dem(*kn.T),1.5); open_=np.ones(n); deep=np.zeros(n,bool)
    for a,b in bridges: open_[at(a-20):at(b+20)+1]=0
    for a,b in tunnels: open_[at(a+10):at(b-10)+1]=0; deep[at(a+160):at(b-160)+1]=True
    k0_=iF-i0; w=open_*1.; goal=g0.copy(); w[:k0_+1]=1e7; goal[:k0_+1]=h0[i0:iF+1]; most=.047*KNOT; u_=np.zeros(n-1); c_=np.zeros(n-1); MU=6.
    for it in range(1500):
        if it%100==0: # only now and then, as what changes here is slow
            A=np.zeros((3,n)); A[2]=w+1e-7
            for o,c in ((0,1),(1,-2),(2,1)):
                for o2,c2 in ((0,1),(1,-2),(2,1)):
                    if o2>=o: A[2-(o2-o),o2:n-2+o2]+=c*c2*500.
            A[2,1:]+=MU; A[2,:-1]+=MU; A[1,1:]-=MU
        r_=w*goal; t_=MU*(c_-u_); r_[1:]+=t_; r_[:-1]-=t_; h=solveh_banded(A,r_); g_=np.diff(h)
        free_=g_+u_; c_=np.clip(free_,-most,most); c_[:k0_+4]=free_[:k0_+4]; u_=free_-c_
        # Tunnels lie well below what is above them
        if it%100==99 and it<1200: low=deep&(h>g0-15); w[low]=np.maximum(w[low],.01)*1.6; goal[low]=g0[low]-18
    e_=h-g0; print('rounds',it,'cuts',e_[open_>0].min(),'fills',e_[open_>0].max(),'rms',e_[open_>0].std(),'highest bridges',sorted(round(max(e_[at(a):at(b)])) for a,b in bridges)[-6:],'tunnels below',[(round(-e_[at(a+160):at(b-160)].max()),round(-e_[at(a):at(b)].min())) for a,b in tunnels])
else:
    exec(open('tools/d100/bosphorus.py').read())
print('max slope',np.abs(np.diff(h)/KNOT).max(),'heights',h.min(),h.max())
# ---- rasters
R=np.load(G+'raster.npz'); X0,Y1,RS=HERE['raster'][0],HERE['raster'][3],20
water=R['water']; sd=((nd.distance_transform_edt(~water)-nd.distance_transform_edt(water))*RS).astype(np.float32)
def ras(a,x,y,o=1): return nd.map_coordinates(a,[(Y1-np.asarray(y))/RS-.5,(np.asarray(x)-X0)/RS-.5],order=o,mode='nearest')
trees=nd.gaussian_filter(R['trees'].astype(np.float32),2); built=R['built'].astype(np.float32)
def land(x,y,blur=0):
    d=ras(sd,x,y); z=dem(x,y); return np.where(d>0,np.maximum(z,np.clip(d*.045,.2,2.6)),-np.clip(-d*.12,.4,24))
def grid(cell,ix,iy): # corner heights
    x,y=np.meshgrid(ix*cell,iy*cell); return x,y
CELL=80;T=16
near=set()
for x,y in kn[::8]:
    for a in range(int((x-4200)//(CELL*T)),int((x+4200)//(CELL*T))+1):
        for b in range(int((y-4200)//(CELL*T)),int((y+4200)//(CELL*T))+1):
            if math.hypot((a+.5)*CELL*T-x,(b+.5)*CELL*T-y)<4200: near.add((a,b))
near=sorted(near); hs=[];gs=[]
E2=nd.gaussian_filter(E,.8); E=E2
for a,b in near:
    x,y=grid(CELL,np.arange(T)+a*T,np.arange(T)+b*T); hs.append(np.round(land(x,y)*4)); gs.append(np.clip(np.round(ras(trees,x,y)),0,15).astype(int)*16+np.clip(np.round(ras(built,x,y)),0,15).astype(int))
hs=np.array(hs,int).reshape(len(near),-1); gs=np.array(gs,np.uint8)
FAR=320; X_=HERE['raster']; fx=np.arange(X_[0]//FAR,(X_[1]-2000)//FAR+1); fy=np.arange((X_[2]+1000)//FAR,(X_[3]-1000)//FAR+1); x,y=grid(FAR,fx,fy); E=nd.gaussian_filter(E2,3)
fh=np.round(land(x,y)*2).astype(int); E=E2
fg=(np.clip(np.round(ras(trees,x,y)),0,15).astype(int)*16+np.clip(np.round(ras(built,x,y)),0,15).astype(int)).astype(np.uint8)
print('tiles',len(near),'far',fh.shape)
# ---- buildings
B=pq.read_table(G+'building.parquet'); g=shapely.transform(shapely.from_wkb(B['geometry'].to_numpy(zero_copy_only=False)),f)
area=shapely.area(g); c=shapely.centroid(g); L=shapely.LineString(kn); S0k=S0
near_box=shapely.STRtree(c).query(L.simplify(30).buffer(4600,resolution=2),predicate='intersects'); print('near',len(near_box),flush=True)
B=B.take(near_box); g=g[near_box]; c=c[near_box]; area=area[near_box]; dl=shapely.distance(c,L)
col=lambda k:np.array([np.nan if v is None else v for v in B[k].to_pylist()],float)
bh,bf=col('height'),col('num_floors'); cls=np.array([str(v) for v in B['class'].to_pylist()])
bh=np.where(np.isfinite(bh)&(bh>2.5),bh,np.where(np.isfinite(bf)&(bf>0),bf*3.1+1,np.nan))
kind=np.zeros(len(g),int)
for k,names in enumerate([(),('commercial','office','retail','supermarket','hotel'),('industrial','warehouse','hangar','factory','manufacture'),('mosque',),('school','university','hospital','public','government','civic','college','dormitory','kindergarten','library','train_station')]):
    if names: kind[np.isin(cls,names)]=k
T2=pq.read_table(G+'land_use.parquet',columns=['class','geometry']); lg=shapely.transform(shapely.from_wkb(T2['geometry'].to_numpy(zero_copy_only=False)),f); lc=np.array([str(v) for v in T2['class'].to_pylist()])
cand=np.where((dl<4500))[0]
for names,k in((('industrial','works'),2),(('commercial','retail'),1)):
    m=np.isin(lc,names); tr=shapely.STRtree(lg[m]); i,_=tr.query(c[cand],predicate='within'); i=cand[np.unique(i)]; i=i[kind[i]==0]; kind[i]=k
keep=(area>28)&(((dl<330))|((dl<650)&(area>140))|((dl<1100)&((area>420)|(bh>28)))|((dl<4200)&(bh>62))|((cls=='mosque')&(dl<1300)&(area>90)))
keep&=~np.isin(cls,['roof','shelter','greenhouse','bunker','grandstand','shed'])
xy=shapely.get_coordinates(c); known=np.where(np.isfinite(bh)&(dl<5000)&(area<900)&(kind==0)&(bh<45))[0]; tree=cKDTree(xy[known])
idx=np.where(keep)[0]; print('kept',len(idx))
dd,ii=tree.query(xy[idx],k=6); w=1/(60+dd)**2; around=(bh[known][ii]*w).sum(1)/w.sum(1); conf=np.clip(1-dd[:,0]/700,0,1)
rng=np.random.default_rng(7); ar=area[idx]; bl=ras(built,*xy[idx].T)/15; rn=rng.random(len(idx))
urban=4+np.clip((ar-70)/60,0,3.2)+bl*1.4+rn*2-.6; est=np.where(ar<75,2+rn*2,urban)*3.05+1
est=np.where(ar>1500,np.minimum(est,15),est); est=est*(1-conf*.55)+around*(1-0)*conf*.55+(rn-.5)*3
k=kind[idx]; est=np.where(k==2,7+np.minimum(ar/900,6)+rn*2,est); est=np.where(k==1,est*1.15+2,est); est=np.where(k==4,np.clip(est,10,18),est); est=np.where(k==3,np.clip(np.sqrt(ar)*.36,5,15),est)
sx=shapely.line_locate_point(L,c[idx])+S0; west=sx>(21000 if NMA else 89000); est=np.where(west&(k==0),np.minimum(est,7+rn*6),est)
H=np.where(np.isfinite(bh[idx]),np.where(k==3,est,bh[idx]),est); H=np.clip(H,3.5,400)
rect=shapely.minimum_rotated_rectangle(g[idx]); rc=np.array([shapely.get_coordinates(r)[:4] if r.geom_type=='Polygon' else np.zeros((4,2)) for r in rect])
u=rc[:,1]-rc[:,0]; v=rc[:,2]-rc[:,1]; lu,lv=np.hypot(*u.T),np.hypot(*v.T); fill=np.clip(ar/np.maximum(lu*lv,1),.35,1)**.5
ang=np.arctan2(u[:,1],u[:,0])%math.pi; lu*=fill;lv*=fill
ce=rc.mean(1)
# distance to the corridor taken by the road
def frame(v):
    i=np.clip((v-S0)/KNOT,0,n-1.001); j=i.astype(int); t=(i-j)[:,None]; p=kn[j]*(1-t)+kn[j+1]*t; e=kn[np.minimum(j+1,n-1)]-kn[j]; e/=np.hypot(*e.T)[:,None]; return p,e
p,e=frame(sx); side=np.sign((ce-p)@np.zeros(2)+ (ce[:,0]-p[:,0])*e[:,1]-(ce[:,1]-p[:,1])*e[:,0]) # + = right of travel
corn=np.stack([ce+a*np.column_stack([np.cos(ang),np.sin(ang)])*lu[:,None]/2+b*np.column_stack([-np.sin(ang),np.cos(ang)])*lv[:,None]/2 for a in(-1,0,1) for b in(-1,0,1)],1)
lat=((corn[:,:,0]-p[:,None,0])*e[:,None,1]-(corn[:,:,1]-p[:,None,1])*e[:,None,0]); lo,hi=lat.min(1),lat.max(1)
hit=(hi>-30.5)&(lo<14.5)
if NMA:
    under_=np.zeros(len(sx),bool)
    for a,b in tunnels: under_|=(sx>a+25)&(sx<b-25)
    hit&=~under_
    # Houses that the D-100 brings along already, and what stood where that road runs
    dd_,_=cKDTree(homes0).query(ce); first=(dd_<18)|(shapely.distance(shapely.points(ce),shapely.LineString(kn0[:1000]))<45); print('left to the D-100',first.sum())
print('in the way',hit.sum())
# those beside the road that only just reach it are moved back
mv=np.where(hit&(side>0)&(lo>-2),14.5-lo,np.where(hit&(side<0)&(hi<-14),-30.5-hi,0)); mv=np.where(np.abs(mv)<14,mv,0); ce=ce+np.column_stack([e[:,1],-e[:,0]])*mv[:,None]
ok=(~hit)|(mv!=0); ok&=np.maximum(lu,lv)<400
if NMA: ok&=~first&(sx>FORK)
print('dropped',(~ok).sum(),'height mean',H[ok].mean(),'max',H[ok].max(),collections.Counter(k[ok]))
CH=144.; ck=np.floor(sx/CH).astype(int); k0=int(S0//CH); k1=int(END//CH)+1
ok&=(ck>=k0)&(ck<k1)
o=np.where(ok)[0]; o=o[np.lexsort((rng.random(len(o)),ck[o]))]
mid=frame(np.arange(k0,k1)*CH+CH/2)[0]; rel=ce[o]-mid[ck[o]-k0]
cnt=np.bincount(ck[o]-k0,minlength=k1-k0)
size=lambda v:np.clip(np.round(np.sqrt(v)*12.75),1,255).astype(np.uint8) # 0..400 m
BB=dict(cnt=cnt.astype(np.uint16),bx=np.round(rel[:,0]*4).astype(np.int16),bz=np.round(-rel[:,1]*4).astype(np.int16),ba=(np.round(ang[o]/math.pi*256)%256).astype(np.uint8),bw=size(lu[o]),bd=size(lv[o]),bh=size(H[o]),bk=(k[o]).astype(np.uint8))
# ---- bridges over the road
ov=[]; road={'motorway':14,'trunk':13,'primary':12,'secondary':11,'tertiary':10,'residential':8,'unclassified':8,'service':6,'footway':3,'pedestrian':4,'steps':3,'path':3,'cycleway':3}
cand=[r for r in allseg if r['id'] not in ids and r['class'] in road]; gg=shapely.transform(shapely.from_wkb([r['geometry'] for r in cand]),f)
for r,x in zip(cand,gg):
    if not shapely.intersects(x,L): continue
    for pnt in shapely.get_parts(shapely.intersection(x,L)):
        if pnt.geom_type!='Point': continue
        t=shapely.line_locate_point(x,pnt,normalized=True); inside=lambda q:q is None or q[0]<=t<=q[1]
        isb=any('is_bridge' in z['values'] and inside(z['between']) for z in r['road_flags'] or []); lev=max([z['value'] for z in r['level_rules'] or [] if inside(z['between'])] or [0])
        if not(isb or lev>0): continue
        s1=float(sraw([[pnt.x,pnt.y]])[0]); 
        if any(a-30<s1<b+30 for a,b in bridges+(tunnels if NMA else [])) or (NMA and s1<FORK+150): continue
        D=x.length*t; a=shapely.get_coordinates(shapely.line_interpolate_point(x,[max(0,D-6),min(x.length,D+6)])); dv=a[1]-a[0]; _,e1=frame(np.array([s1])); cr=dv[0]*e1[0,1]-dv[1]*e1[0,0]; al=dv@e1[0]
        an=math.atan2(al,abs(cr))*(1 if cr>0 else -1)
        if abs(an)>1.0: continue
        foot=road[r['class']]<6; ov.append([s1,round(an,2),road[r['class']],foot])
ov.sort(); out=[]
for v in ov:
    if out and v[0]-out[-1][0]<(9 if v[3] and out[-1][3] else 17):
        if not v[3] and out[-1][3]: out[-1]=v
        elif not v[3]: out[-1][2]=min(26,out[-1][2]+v[2]); out[-1][0]=(out[-1][0]+v[0])/2
        continue
    out.append(v)
print('overpasses',len(out),sum(v[3] for v in out),'foot')
meta=dict(s0=S0,knot=KNOT,n=n,cell=CELL,tile=T,tiles=[list(t) for t in near],far=[FAR,int(fx[0]),int(fy[0]),len(fx),len(fy)],k0=k0,chunks=k1-k0,buildings=len(o),bridges=bridges,tunnels=tunnels,speeds=speeds,over=[[round(v[0]),v[1],v[2]] for v in out],bosphorus=[round(v) for v in span] if not NMA else None)
def d2(v):
    v=np.round(v*100).astype(np.int64); return np.diff(np.diff(v,prepend=0),prepend=0)
def split16(a): a=np.asarray(a).astype(np.int64); assert np.abs(a).max()<32768,np.abs(a).max(); b=a.astype('<i2').tobytes(); return b[::2]+b[1::2]
kx,kz=np.round(kn[:,0]*100).astype(int),np.round(-kn[:,1]*100).astype(int); meta['start']=[int(kx[0]),int(kz[0]),int(kx[1]-kx[0]),int(kz[1]-kz[0])]
ddx,ddz=np.diff(kx,2),np.diff(kz,2); hy=np.round(h*100).astype(int); meta['y0']=int(hy[0])
dh=lambda a:np.diff(a.reshape(a.shape[0],-1),axis=1,prepend=0)
parts=[split16(ddx),split16(ddz),split16(np.diff(hy)),split16(np.diff(hs,axis=1,prepend=0)),np.diff(gs.reshape(len(gs),-1).astype(int),axis=1,prepend=0).astype(np.uint8).tobytes(),split16(np.diff(fh,axis=1,prepend=0)),np.diff(fg.astype(int),axis=1,prepend=0).astype(np.uint8).tobytes(),split16(BB['cnt']),split16(BB['bx']),split16(BB['bz'])]+[BB[q].tobytes() for q in('ba','bw','bd','bh','bk')]
places=[('Tuzla',29.3124,40.8414),('Güzelyalı',29.2820,40.8610),('Pendik',29.2480,40.8840),('Kartal',29.2050,40.9080),('Maltepe',29.1420,40.9430),('Küçükyalı',29.1190,40.9560),('Bostancı',29.1040,40.9700),('Kozyatağı',29.0950,40.9800),('Göztepe',29.0720,40.9920),('Kadıköy',29.0595,41.0020),('Altunizade',29.0470,41.0236),('Beylerbeyi',29.0440,41.0370),('Beşiktaş',29.0220,41.0560),('Zincirlikuyu',29.0130,41.0663),('Mecidiyeköy',28.9940,41.0670),('Çağlayan',28.9790,41.0660),('Okmeydanı',28.9640,41.0600),('Halıcıoğlu',28.9470,41.0480),('Edirnekapı',28.9340,41.0350),('Topkapı',28.9170,41.0200),('Merter',28.8880,41.0040),('Bakırköy',28.8720,40.9960),('Şirinevler',28.8440,40.9930),('Yenibosna',28.8250,40.9940),('Sefaköy',28.7960,40.9980),('Küçükçekmece',28.7740,40.9900),('Avcılar',28.7220,40.9860),('Haramidere',28.6700,41.0060),('Beylikdüzü',28.6420,41.0200),('Büyükçekmece',28.5830,41.0200),('Mimarsinan',28.5600,41.0200),('Kumburgaz',28.4600,41.0330),('Selimpaşa',28.3700,41.0570),('Silivri',28.2480,41.0800)]
if NMA: places=[(a,*raw0.interpolate(b).coords[0]) for a,b in (('Sabiha Gökçen',11541),('Kurtköy',18000),('Kurnaköy',24900),('İstanbul Park',32450),('Gebze',37400),('Dilovası',45700),('Körfez',63300),('İzmit',87900),('Akmeşe',107900),('Adapazarı',118700),('Karasu',126800),('Akyazı',146000))]; f=lambda a:a
pl=[]
for nme,lo,la in places:
    pp=f(np.array([[lo,la]])); s1=float(sraw(pp)[0]); pl.append([nme,round(s1)]); 
meta['places']=pl; print(pl, 'end',END)
J=json.dumps(meta,ensure_ascii=False,separators=(',',':')).encode()
blob=struct.pack('<I',len(J))+J+b''.join(parts); z=zlib.compress(blob,9)
import os
os.makedirs('./data',exist_ok=True); open(OUT,'wb').write(z)
print('sizes',[len(p) for p in parts],len(blob),len(z)); print(meta['bridges'],meta['tunnels'],speeds)
if not NMA: i=at(sum(bos)/2); print('deck heights',[round(h[at(bos[0]+q)]) for q in range(0,2500,200)])
