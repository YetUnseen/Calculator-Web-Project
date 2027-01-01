# The way from the D-100 at Tuzla by Güzelyalı and Kurtköy onto the Kuzey Marmara Otoyolu (O-7), and on that to its end near Akyazı.
import pyarrow.parquet as pq,shapely,collections,math,heapq,pickle
G='work/'
T=[r for r in pq.read_table(G+'roads.parquet').to_pylist() if r['class'] in('motorway','trunk','primary')]
K=math.pi/180*6371008.8; LA=41.0; cx=math.cos(LA*math.pi/180)
xy=lambda p:((p[0]-28.9)*K*cx,(p[1]-LA)*K)
adj=collections.defaultdict(list); pos={}; kinds=collections.defaultdict(set)
for r in T:
    g=shapely.from_wkb(r['geometry']); pts=[xy(p) for p in g.coords]
    d=[0]
    for a,b in zip(pts,pts[1:]): d.append(d[-1]+math.dist(a,b))
    refs=' '.join((x.get('ref') or '')+' '+(x.get('name') or '') for x in r['routes'] or [])+' '+((r['names'] or {}).get('primary') or '')
    one={x['when']['heading'] for x in r['access_restrictions'] or [] if x['access_type']=='denied' and x['when'] and x['when'].get('heading')}
    con=sorted(r['connectors'],key=lambda c:c['at'])
    kind='d100' if 'D-100' in refs or 'D100' in refs else 'o7' if 'O-7' in refs or 'Kuzey Marmara' in refs else 'link' if '34-28' in refs or 'Kurtköy-Pendik' in refs else 'o4' if 'O-4' in refs else ''
    w={'d100':1,'o7':1,'link':1}.get(kind) or (1.7 if r['class']=='trunk' else 2.0 if r['class']=='motorway' else 3.5)
    if r['subclass']=='link': w=max(w,1.6)
    for a,b in zip(con,con[1:]):
        for c in(a,b): pos[c['connector_id']]=g.interpolate(c['at'],normalized=True).coords[0]; kinds[c['connector_id']].add(kind)
        L=(b['at']-a['at'])*d[-1]
        if 'forward' not in one: adj[a['connector_id']].append((b['connector_id'],L*w,L,r['id'],a['at'],b['at']))
        if 'backward' not in one: adj[b['connector_id']].append((a['connector_id'],L*w,L,r['id'],b['at'],a['at']))
byid={r['id']:r for r in T}
def run(s,ok):
    D={s:0};prev={};h=[(0,s)]
    while h:
        d,u=heapq.heappop(h)
        if d>D[u]: continue
        if u!=s and ok(u): break
        for e in adj[u]:
            n=d+e[1]
            if n<D.get(e[0],1e18): D[e[0]]=n;prev[e[0]]=(u,e);heapq.heappush(h,(n,e[0]))
    else: return None
    out=[];t=u
    while t!=s: u,e=prev[t];out.append(e);t=u
    return D[out[0][0]],out[::-1]
near=lambda lon,lat,kind,n=10:sorted((c for c in list(adj) if kind in kinds[c]),key=lambda c:math.dist(xy(pos[c]),xy((lon,lat))))[:n]
# The east end of the O-7: its last point on the way east
east=max((c for c in pos if 'o7' in kinds[c]),key=lambda c:pos[c][0]); print('east end of the O-7',pos[east])
# By way of the link road and of the O-7 at Kurnaköy, and a little further on the O-4 that it ends in
def legs(s):
    cost,out,at=0,[],s
    for goal in(set(near(29.3135,40.893,'link',4)),set(near(29.40,40.9466,'o7',6)),set(near(pos[east][0],pos[east][1],'o7',6)),set(near(30.713,40.747,'o4',8))):
        r=run(at,lambda c:c in goal)
        if not r: return None
        cost+=r[0]; out+=r[1]; at=r[1][-1][0]
    return cost,out
best=None
for s in near(29.352,40.822,'d100'):
    r=legs(s)
    if r and (best is None or r[0]<best[0]): best=(*r,s)
_,r,s=best
print('length km',sum(e[2] for e in r)/1000,pos[s],pos[r[-1][0]])
at=0;last=None
for e in r:
    q=byid[e[3]]; n=((q['names'] or {}).get('primary'),q['class'],q['subclass'],tuple(sorted({x.get('ref') for x in q['routes'] or [] if x.get('ref')})))
    if n!=last: print(round(at/1000,2),n,[round(x,4) for x in pos[e[0]]]); last=n
    at+=e[2]
pickle.dump([(e[3],e[4],e[5]) for e in r],open(G+'path.pkl','wb'))
