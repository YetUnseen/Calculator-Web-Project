import pyarrow.parquet as pq,shapely,shapely.ops,pickle,math
G='work/'
P=pickle.load(open(G+'path.pkl','rb')); ids={p[0] for p in P}
seg={r['id']:r for r in pq.read_table(G+'roads.parquet').to_pylist() if r['id'] in ids}
K=math.pi/180*6371008.8; cx=math.cos(41*math.pi/180); f=lambda p:((p[0]-28.9)*K*cx,(p[1]-41)*K)
at=0;out=[]
for i,a,b in P:
    r=seg[i]; g=shapely.LineString([f(p) for p in shapely.from_wkb(r['geometry']).coords]); L=g.length
    def rng(q):
        lo,hi=q or (0,1); lo2,hi2=max(lo,min(a,b)),min(hi,max(a,b))
        if hi2<=lo2: return None
        u,v=(lo2-a)*L,(hi2-a)*L
        if b<a: u,v=(a-hi2)*L,(a-lo2)*L
        return at+u,at+v
    for q in r['road_flags'] or []:
        for v in q['values']:
            w=rng(q['between'])
            if w and v!='is_link': out.append((v,*w))
    for q in r['speed_limits'] or []:
        w=rng(q['between'])
        if w and q['max_speed']: out.append((q['max_speed']['value'],*w))
    at+=abs(b-a)*L
def merge(k,gap):
    o=[]
    for v,a,b in sorted((x for x in out if x[0]==k),key=lambda x:x[1]):
        if o and a-o[-1][1]<gap: o[-1][1]=max(b,o[-1][1])
        else: o.append([a,b])
    return o
print(at)
print('bridge',[(round(a),round(b-a)) for a,b in merge('is_bridge',8)]); print('tunnel',[(round(a),round(b-a)) for a,b in merge('is_tunnel',5)])
sp=sorted([(a,b,v) for v,a,b in out if isinstance(v,(int,float))]); o=[]
for a,b,v in sp:
    if not o or o[-1][1]!=v: o.append((round(a),v))
print('speed',o)
pickle.dump(dict(bridge=merge('is_bridge',8),tunnel=merge('is_tunnel',5),speed=o,length=at),open(G+'flags.pkl','wb'))
