import pyarrow.parquet as pq,shapely,collections,math,heapq,json,pickle
G='work/'
T=[r for r in pq.read_table(G+'roads.parquet').to_pylist() if r['class'] in('motorway','trunk','primary')]
K=math.pi/180*6371008.8; LA=41.0; cx=math.cos(LA*math.pi/180)
xy=lambda p:((p[0]-28.9)*K*cx,(p[1]-LA)*K)
adj=collections.defaultdict(list); pos={}
for r in T:
    g=shapely.from_wkb(r['geometry']); pts=[xy(p) for p in g.coords]
    d=[0]
    for a,b in zip(pts,pts[1:]): d.append(d[-1]+math.dist(a,b))
    refs=' '.join((x.get('ref') or '')+' '+(x.get('name') or '') for x in r['routes'] or [])
    one={x['when']['heading'] for x in r['access_restrictions'] or [] if x['access_type']=='denied' and x['when'] and x['when'].get('heading')}
    con=sorted(r['connectors'],key=lambda c:c['at'])
    w=1 if 'D-100' in refs or 'D100' in refs else 1.7 if r['class']=='trunk' else 2.2 if r['class']=='motorway' else 3.5
    if r['subclass']=='link': w*=2.5
    for a,b in zip(con,con[1:]):
        pos[a['connector_id']]=g.interpolate(a['at'],normalized=True).coords[0]; pos[b['connector_id']]=g.interpolate(b['at'],normalized=True).coords[0]
        L=(b['at']-a['at'])*d[-1]
        if 'forward' not in one: adj[a['connector_id']].append((b['connector_id'],L*w,L,r['id'],a['at'],b['at']))
        if 'backward' not in one: adj[b['connector_id']].append((a['connector_id'],L*w,L,r['id'],b['at'],a['at']))
byid={r['id']:r for r in T}
near=lambda lon,lat,ok:min((c for c in adj if ok(c)),key=lambda c:math.dist(xy(pos[c]),xy((lon,lat))))
isd=lambda c:any(any('100' in (x.get('ref') or '') for x in byid[e[3]]['routes'] or []) for e in adj[c])
A=[near(*p,isd) for p in((29.352,40.822),)]
def run(s,t):
    D={s:0};prev={};h=[(0,s)]
    while h:
        d,u=heapq.heappop(h)
        if u==t: break
        if d>D[u]: continue
        for e in adj[u]:
            n=d+e[1]
            if n<D.get(e[0],1e18): D[e[0]]=n;prev[e[0]]=(u,e);heapq.heappush(h,(n,e[0]))
    if t not in D: return None
    out=[]
    while t!=s: u,e=prev[t];out.append(e);t=u
    return out[::-1]
best=None
cands=lambda lon,lat:sorted((c for c in adj if isd(c)),key=lambda c:math.dist(xy(pos[c]),xy((lon,lat))))[:12]
for s in cands(29.352,40.822)[:8]:
    for t in cands(28.165,41.083)[:8]:
        r=run(s,t)
        if r and (best is None or sum(e[1] for e in r)<best[0]): best=(sum(e[1] for e in r),r,s,t)
_,r,s,t=best
print('length km',sum(e[2] for e in r)/1000,pos[s],pos[t],'weight',best[0]/1000)
at=0;last=None
for e in r:
    q=byid[e[3]]; n=((q['names'] or {}).get('primary'),q['class'],q['subclass'],tuple(sorted({x.get('ref') for x in q['routes'] or [] if x.get('ref')})))
    if n!=last: print(round(at/1000,2),n,[round(x,4) for x in pos[e[0]]]); last=n
    at+=e[2]
pickle.dump([(e[3],e[4],e[5]) for e in r],open(G+'path.pkl','wb'))
