import pyarrow.parquet as pq,shapely,shapely.ops,numpy as np,math,json,zlib,struct,collections,pickle,time
t0=time.time()
import sys; sys.path.insert(0,'tools/d100')
from road import ROAD,OUT,STREETS,unpacked
NMA=ROAD=='nma'; G='work/'
K=math.pi/180*6371008.8; cx=math.cos(41*math.pi/180); f=lambda a:np.column_stack([(a[:,0]-28.9)*K*cx,(a[:,1]-41)*K])
b=zlib.decompress(open(OUT,'rb').read()); n=struct.unpack('<I',b[:4])[0]; M=json.loads(b[4:4+n]); at=4+n
def take(c):
    global at
    r=np.frombuffer(b[at:at+2*c],np.uint8).astype(int); at+=2*c; v=r[:c]|(r[c:]<<8); return np.where(v>32767,v-65536,v)
N=M['n']; ax,az=take(N-2),take(N-2)
line=lambda q,p,d:np.concatenate([[p],p+np.cumsum(np.concatenate([[d],d+np.cumsum(q)]))])/100
kx,kz=line(ax,M['start'][0],M['start'][2]),line(az,M['start'][1],M['start'][3]); kn=np.column_stack([kx,-kz]); L=shapely.LineString(kn); S0,KN=M['s0'],M['knot']
ids={p[0] for p in pickle.load(open(G+'path.pkl','rb'))}
W=dict(motorway=11,trunk=10.5,primary=10,secondary=9,tertiary=8,residential=6,unclassified=6,living_street=5,service=4.5,pedestrian=5)
T=pq.read_table(G+'roads.parquet',columns=['id','class','subclass','road_flags','level_rules','geometry']); g=shapely.transform(shapely.from_wkb(T['geometry'].to_numpy(zero_copy_only=False)),f)
cls=T['class'].to_pylist(); sub=T['subclass'].to_pylist(); fl=T['road_flags'].to_pylist(); lv=T['level_rules'].to_pylist(); idl=T['id'].to_pylist()
S=L.simplify(8); tree=shapely.STRtree(g)
near=set(tree.query(S.buffer(430,resolution=3),predicate='intersects')); far=set(tree.query(S.buffer(1300,resolution=3),predicate='intersects'))
own=S.buffer(16,cap_style='flat',single_sided=False)
# our road as drawn: from 32 m left of its middle to 15.5 m right
left=shapely.offset_curve(S,32) ; right=shapely.offset_curve(S,-15.5)
cor=shapely.union_all([shapely.Polygon(np.vstack([kn[i:j]+np.outer(np.ones(j-i),[0,0])+nl[i:j]*-32,(kn[i:j]+nl[i:j]*15.5)[::-1]])).buffer(0) for nl in [np.column_stack([np.gradient(kn[:,1]),-np.gradient(kn[:,0])])/np.hypot(np.gradient(kn[:,0]),np.gradient(kn[:,1]))[:,None]] for i in range(0,N-1,8) for j in [min(N,i+9)]])
shapely.prepare(cor)
if NMA:
    # Nothing keeps clear of the road where it runs through a mountain
    for a,b_ in M['tunnels']: cor=shapely.difference(cor,shapely.ops.substring(L,a+6-S0,b_-6-S0).buffer(60,cap_style='flat'))
    shapely.prepare(cor)
    first=shapely.LineString(unpacked('d100')[1][:1100]); small_zone,big_zone=first.buffer(425),first.buffer(1295)
nl=np.column_stack([np.gradient(kn[:,1]),-np.gradient(kn[:,0])]); nl/=np.hypot(nl[:,0],nl[:,1])[:,None]; tg=np.column_stack([-nl[:,1],nl[:,0]])
inb=lambda s:any(a+4<s<b-4 for a,b,*_ in M['bridges']+(M['tunnels'] if NMA else []))
# streets that run beside our road, which is wider than the real one, are moved out next to it; where they join it, they end in a mouth
RIGHT,LEFT,ON=12.4,28.2,(7.5,-23)
mouths=[]; stat=collections.Counter()
def beside(x,w):
    q=x.segmentize(6); p=np.array(q.coords); g0=L.project(shapely.points(p)); i=np.clip(np.round(g0/KN).astype(int),0,N-1)
    u=np.clip(g0/KN,0,N-1.001); j=u.astype(int); t=(u-j)[:,None]; base=kn[j]*(1-t)+kn[j+1]*t; n=nl[j]*(1-t)+nl[j+1]*t; n/=np.hypot(n[:,0],n[:,1])[:,None]
    d=((p-base)*n).sum(1); far_=np.hypot(*(p-base).T)-np.abs(d)>3; S_=g0+S0; under=np.array([inb(v) for v in S_])
    hi=RIGHT+w/2; lo=-LEFT-w/2; ins=(d<hi)&(d>lo)&~far_&~under
    on=ins&(d<ON[0])&(d>ON[1]); side=np.where(d>-8,1,-1)
    new=p.copy(); m=ins&~on; new[m]=(base+n*np.where(side>0,hi,lo)[:,None])[m]
    runs=[]; cur=[]
    for k in range(len(p)):
        if on[k] or (cur and ins[k] and ins[cur[-1]] and side[k]!=side[cur[-1]]):
            if cur: runs.append(cur)
            cur=[]
            if on[k]: continue
        cur.append(k)
    if cur: runs.append(cur)
    for c in runs:
        if len(c)<2: continue
        y=shapely.LineString(new[c]); 
        if y.length<14: stat['short']+=1; continue
        # ends that touch the road
        for e,k,other in ((0,c[0],c[1]),(1,c[-1],c[-2])):
            cutoff=(k>0 and on[k-1]) if e==0 else (k<len(p)-1 and on[k+1])
            real=(k==0 or k==len(p)-1) and ins[k] and (d[k]<hi-1.2 if side[k]>0 else d[k]>lo+1.2)
            if (cutoff or real) and ins[k]:
                way=np.sign((new[k]-new[other])@tg[i[k]]); mouths.append((float(S_[k]),int(side[k]),int(way or 1),w))
        yield y.simplify(.35)
print('ready',time.time()-t0,len(near),len(far),cor.area/L.length)
whole=[]; out=collections.defaultdict(list); km=collections.Counter(); drop=0
def pieces(i):
    x=g[i]; c=cls[i]
    marks=[0,1]; flags=[]
    for q in fl[i] or []:
        for v in q['values']:
            if v in('is_bridge','is_tunnel'): r=q['between'] or [0,1]; flags.append((v,*r)); marks+=list(r)
    for q in lv[i] or []:
        r=q['between'] or [0,1]
        if q['value']<0: flags.append(('is_tunnel',*r)); marks+=list(r)
    marks=sorted(set(marks))
    for a,e in zip(marks,marks[1:]):
        if e-a<1e-6: continue
        m=(a+e)/2; has={v for v,p,q in flags if p<=m<=q}
        if 'is_tunnel' in has: continue
        yield shapely.ops.substring(x,a,e,normalized=True),'is_bridge' in has
for i in far:
    c=cls[i]
    if c not in W or idl[i] in ids: continue
    big=c in('motorway','trunk','primary','secondary','tertiary')
    if not big and (i not in near or (c in('service','pedestrian') and True)): continue
    link=sub[i]=='link'; w=W[c]*(.62 if link else 1)
    for x,br in (pieces(i) if not NMA else ((y,br) for x,br in pieces(i) for y in shapely.get_parts(shapely.difference(x,big_zone if big else small_zone)) if y.geom_type=='LineString')):
        if x.length<8: continue
        x=x.simplify(.8 if big else 1.3)
        if c in('motorway','trunk') and not link:
            # the other carriageway of the D-100 itself is part of the road we draw
            m=x.interpolate(.5,normalized=True); s=L.project(m); d=m.distance(L)
            if d<75:
                e=np.subtract(*[L.interpolate(min(L.length,s+q)).coords[0] for q in(10,-10)]); h=np.subtract(x.coords[-1],x.coords[0]); 
                if abs(e@h)>.86*np.hypot(*e)*np.hypot(*h): drop+=1; continue
        parts=[x] if not shapely.intersects(cor,x) else [q for q in shapely.get_parts(shapely.difference(x,cor)) if q.geom_type=='LineString'] if br else list(beside(x,w))
        for q in parts:
            if q.length<14: continue
            stat['bridge' if br else 'plain']+=1
            whole.append((q,w,link,big,br,c))

# No two streets may lie on each other. The widest go first; the others end where they meet them, and are left out where they run on top
def deck(s0,turn,w,d0,d1):
    q=[]
    for d,e in ((d0,-1),(d1,-1),(d1,1),(d0,1)):
        v=(s0+(d+9.45)*math.tan(turn)+e*w/2/math.cos(turn)-S0)/KN; v=min(max(v,0),N-1.001); i_=int(v); t=v-i_; q.append(kn[i_]*(1-t)+kn[i_+1]*t+nl[i_]*d)
    return shapely.Polygon(q).buffer(0)
ramps=[deck(s0,t,w+1,*e) for s0,t,w in (o[:3] for o in M['over']) if w>=5 for e in ((29,57),(-72,-45))]
order=sorted((k for k in range(len(whole)) if not whole[k][4]),key=lambda k:(-whole[k][1],-whole[k][0].length))
Q=np.array([whole[k][0] for k in order]); WD=np.array([whole[k][1] for k in order]); TR=shapely.STRtree(Q); RT=shapely.STRtree(ramps)
kept=[None]*len(order); before=after=0
near_=collections.defaultdict(list)
aa,bb=TR.query(Q,predicate='dwithin',distance=11.5)
for a_,b_ in zip(aa,bb):
    if b_<a_: near_[a_].append(b_)
for n_ in range(len(order)):
    x=Q[n_]; w=WD[n_]; before+=x.length; parts=[x]
    ov=[z for b_ in near_[n_] for z in kept[b_] or []]; wo=[WD[b_] for b_ in near_[n_] for z in kept[b_] or []]
    rp=[ramps[k] for k in RT.query(x,predicate='intersects')]
    if ov or rp:
        core=shapely.union_all([z.buffer(v/2-.3,cap_style='flat') for z,v in zip(ov,wo)]+rp); wide=shapely.union_all([z.buffer(v/2+w/2-.2,cap_style='flat') for z,v in zip(ov,wo)]+rp)
        parts=[]
        for p_ in shapely.get_parts(shapely.difference(x,core)):
            if p_.geom_type!='LineString' or p_.length<6: continue
            run=[t for t in shapely.get_parts(shapely.intersection(p_,wide)) if t.geom_type=='LineString' and t.length>w*2.2]
            rest=shapely.get_parts(shapely.difference(p_,shapely.union_all([t.buffer(.05) for t in run]))) if run else [p_]
            parts+=[t for t in rest if t.geom_type=='LineString' and t.length>=10]
    kept[n_]=parts; after+=sum(t.length for t in parts)
print('overlaps: km before',round(before/1000),'after',round(after/1000),time.time()-t0)
final=[(q,)+whole[k][1:] for n_,k in enumerate(order) for q in kept[n_]]
spans=[]
for v in sorted((v for v in whole if v[4]),key=lambda v:-v[0].length*v[1]):
    if any(z.distance(v[0])<12 and v[0].intersection(z.buffer(b_/2+v[1]/2-.5,cap_style='flat')).length>.3*v[0].length for z,b_ in spans): continue
    spans.append((v[0],v[1])); final.append(v)
print('bridges',sum(v[4] for v in whole),'kept',len(spans))
A_=[q.buffer(w/2,cap_style='flat',join_style='mitre') for q,w,_,_,br,_ in final if not br]; print('overlap share',round(1-shapely.union_all(A_).area/sum(a.area for a in A_),4),time.time()-t0)
for q,w,link,big,br,c in final:
    k=1 if br else max(1,math.ceil(q.length/170))
    for j in range(k):
        y=shapely.ops.substring(q,j/k,(j+1)/k,normalized=True).segmentize(55); p=np.array(y.coords)
        if len(p)<2 or len(p)>120: continue
        s=L.project(y.interpolate(.5,normalized=True))+S0
        if s<S0+10 or s>S0+(N-1)*KN-10: continue
        kind=(2 if link else 1 if big else 0)|(4 if br else 0); out[int(s//144)].append((round(w*4),kind,p)); km[c]+=y.length/1000

# one mouth where several streets meet
mouths.sort(); keep=[]
for m in mouths:
    if any(m[1]==k[1] and m[2]==k[2] and abs(m[0]-k[0])<110 for k in keep[-12:]): continue
    keep.append(m)
print('mouths',len(mouths),len(keep),collections.Counter((m[1],m[2]) for m in keep),stat); mouths=keep
print('km',{k:round(v) for k,v in km.items()},round(sum(km.values())),'dropped',drop,time.time()-t0)
cnt=[];wd=[];kd=[];ln=[];px=[];py=[];dx=[];dy=[]
for c in range(M['k0'],M['k0']+M['chunks']):
    v=(c*144+72-S0)/KN; i=int(np.clip(v,0,N-2)); t=np.clip(v,0,N-1.001)-i; mid=kn[i]*(1-t)+kn[i+1]*t; L2=out.get(c,[]); cnt.append(len(L2))
    for w,k,p in sorted(L2,key=lambda v:v[1]):
        q=np.round((p-mid)*[2,-2]).astype(int); d=np.diff(q,axis=0)
        assert np.abs(d).max()<128 and np.abs(q).max()<32768,(np.abs(d).max(),np.abs(q).max())
        wd.append(w);kd.append(k);ln.append(len(p));px.append(q[0,0]);py.append(q[0,1]);dx+=list(d[:,0]);dy+=list(d[:,1])
s16=lambda a:(lambda r:r[::2]+r[1::2])(np.array(a,'<i2').tobytes()); u8=lambda a:np.array(a).astype(np.int64).astype(np.uint8).tobytes()
blob=struct.pack('<IIII',len(cnt),len(wd),len(dx),len(mouths))+s16(cnt)+u8(wd)+u8(kd)+u8(ln)+s16(px)+s16(py)+u8(dx)+u8(dy)+np.array([round(m[0]) for m in mouths],'<i4').tobytes()+u8([(1 if m[1]>0 else 0)|(2 if m[2]>0 else 0) for m in mouths])+u8([round(m[3]*4) for m in mouths])
z=zlib.compress(blob,9); open(STREETS,'wb').write(z); print('streets',len(wd),'points',len(dx)+len(wd),'bytes',len(z),'max/chunk',max(cnt),time.time()-t0)

# Houses are boxes around their real outlines, so some reach into a street: cut them back, or leave them out
import os,shutil
if not os.path.exists(G+ROAD+'_full.bin'): shutil.copy(OUT,G+ROAD+'_full.bin') # as pack.py wrote it
raw=bytearray(zlib.decompress(open(G+ROAD+'_full.bin','rb').read())); NB=M['buildings']; tail=len(raw)-NB*9
B=np.frombuffer(bytes(raw[tail:]),np.uint8).astype(int); s_=lambda v:np.where(v>32767,v-65536,v)
bx,bz=s_(B[:NB]|(B[NB:2*NB]<<8))/4,s_(B[2*NB:3*NB]|(B[3*NB:4*NB]<<8))/4; bt,bw,bd,bh,bk=(B[(4+i)*NB:(5+i)*NB].copy() for i in range(5))
cn=raw[tail-0:tail]; cb=np.frombuffer(bytes(raw[tail-2*M['chunks']:tail]),np.uint8).astype(int); nb=cb[:M['chunks']]|(cb[M['chunks']:]<<8); assert nb.sum()==NB,(nb.sum(),NB)
size=lambda v:(v/12.75)**2; byte=lambda v:np.clip(np.round(np.sqrt(v)*12.75),0,255).astype(int)
ck=np.repeat(np.arange(M['k0'],M['k0']+M['chunks']),nb); v=(ck*144+72-S0)/KN; i=np.clip(v,0,N-2).astype(int); t=(np.clip(v,0,N-1.001)-i)[:,None]; mid=kn[i]*(1-t)+kn[i+1]*t
P=mid+np.column_stack([bx,-bz]); a=bt/256*np.pi; U=np.column_stack([np.cos(a),np.sin(a)]); V=np.column_stack([np.sin(a),-np.cos(a)]); WW,DD=size(bw),size(bd)
def rect(k,u0=0,u1=0,v0=0,v1=0):
    p,u,w=P[k],U[k],V[k]; a0,a1,b0,b1=-WW[k]/2+u0,WW[k]/2-u1,-DD[k]/2+v0,DD[k]/2-v1; return shapely.Polygon([p+u*a0+w*b0,p+u*a1+w*b0,p+u*a1+w*b1,p+u*a0+w*b1])
road=[shapely.LineString(p).buffer(w/8+(1.6 if k&3 else 1.1),cap_style='flat',join_style='mitre') for L2 in out.values() for w,k,p in L2 if not k&4]
R=np.array([rect(k) for k in range(NB)]); T2=shapely.STRtree(road); hit=collections.defaultdict(list)
for b_,r_ in T2.query(R,predicate='intersects').T: hit[b_].append(road[r_])
cutn=dropn=0; X=P.copy()
for k,rs in hit.items():
    if WW[k]<2.5 or DD[k]<2.5: continue
    A=shapely.union_all(rs); shapely.prepare(A)
    if A.intersection(R[k]).area<1.5: continue
    best=None
    for fr in np.arange(.06,.72,.06):
        for c in ((fr,0,0,0),(0,fr,0,0),(0,0,fr,0),(0,0,0,fr),(fr/2,fr/2,0,0),(0,0,fr/2,fr/2),(fr,0,fr,0),(fr,0,0,fr),(0,fr,fr,0),(0,fr,0,fr)):
            c=(c[0]*WW[k],c[1]*WW[k],c[2]*DD[k],c[3]*DD[k]); w1,d1=WW[k]-c[0]-c[1],DD[k]-c[2]-c[3]
            if min(w1,d1)<5 or (best and w1*d1<=best[0]): continue
            if not A.intersects(rect(k,*c)): best=(w1*d1,c,w1,d1)
    if best is None: bw[k]=0; dropn+=1; continue
    _,c,w1,d1=best; X[k]=P[k]+U[k]*(c[0]-c[1])/2+V[k]*(c[2]-c[3])/2; bw[k],bd[k]=byte(w1-.1),byte(d1-.1); cutn+=1
q=(X-mid)*[4,-4]; j16=lambda a:s16(np.round(a).astype(int))
raw[tail:]=j16(q[:,0])+j16(q[:,1])+u8(bt)+u8(bw)+u8(bd)+u8(bh)+u8(bk); z=zlib.compress(bytes(raw),9); open(OUT,'wb').write(z)
print('houses',NB,'touching',len(hit),'cut back',cutn,'left out',dropn,'bytes',len(z),time.time()-t0)
