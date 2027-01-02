# rasters at 20 m: water, trees, built
import pyarrow.parquet as pq,shapely,numpy as np,math
from PIL import Image,ImageDraw
from scipy import ndimage as nd
import sys; sys.path.insert(0,'tools/d100')
from road import HERE
G='work/'
K=math.pi/180*6371008.8; LA=41.0; cx=math.cos(LA*math.pi/180)
f=lambda a:np.column_stack([(a[:,0]-28.9)*K*cx,(a[:,1]-LA)*K])
X0,X1,Y0,Y1=HERE['raster']; R=20; W,H=(X1-X0)//R,(Y1-Y0)//R
box=shapely.box(X0,Y0,X1,Y1)
def load(n,cols):
    T=pq.read_table(G+n+'.parquet',columns=cols+['geometry']); g=shapely.transform(shapely.from_wkb(T['geometry'].to_numpy(zero_copy_only=False)),f); return T,g
def draw(im,g,v):
    d=ImageDraw.Draw(im)
    for p in shapely.get_parts(g):
        if p.geom_type!='Polygon': continue
        if not box.contains(p):
            p=shapely.make_valid(p).intersection(box)
        for q in shapely.get_parts(p):
            if q.geom_type!='Polygon' or q.is_empty: continue
            xy=lambda r:[((a-X0)/R,(Y1-b)/R) for a,b in r.coords]
            if len(q.interiors)==0: d.polygon(xy(q.exterior),fill=v)
            else:
                m=Image.new('1',im.size); e=ImageDraw.Draw(m); e.polygon(xy(q.exterior),fill=1)
                for r in q.interiors: e.polygon(xy(r),fill=0)
                im.paste(v,mask=m)
T,g=load('water',['subtype','class']); sub=T['subtype'].to_pylist(); A=shapely.area(g)
im=Image.new('L',(W,H))
for s,x,a in zip(sub,g,A):
    if s in('ocean','lake','reservoir') or (s in('water','river','canal') and a>4000): draw(im,x,1)
water=np.asarray(im).astype(bool)
im=Image.new('L',(W,H),0); T,g=load('land_cover',['subtype'])
for want,v in(('forest',12),('shrub',4),('crop',1)):
    for s,x in zip(T['subtype'].to_pylist(),g):
        if s==want: draw(im,x,v)
T,g=load('land_use',['subtype','class']); cl=T['class'].to_pylist()
val={'residential':1,'industrial':0,'commercial':1,'military':5,'base':5,'training_area':6,'grass':3,'meadow':1,'farmland':0,'garden':6,'park':8,'university':5,'cemetery':13,'forest':13,'recreation_ground':5,'pitch':0,'airfield':0}
for c in('military','base','training_area','farmland','meadow','residential','industrial','commercial','university','recreation_ground','grass','garden','park','forest','cemetery','pitch','airfield'):
    for k,x in zip(cl,g):
        if k==c: draw(im,x,val[c])
trees=np.asarray(im)
T,g=load('building',[]); c=shapely.get_coordinates(shapely.centroid(g)); a=shapely.area(g)
built=np.histogram2d((Y1-c[:,1])/R,(c[:,0]-X0)/R,bins=(H,W),range=((0,H),(0,W)),weights=a)[0]
built=nd.gaussian_filter(built,3)/R/R
np.savez_compressed(G+'raster.npz',water=water,trees=trees,built=(np.clip(built/.3,0,1)*15).astype(np.uint8))
print(water.mean(),trees.mean(),built.max())
v=np.stack([trees*16,(np.clip(built/.3,0,1)*200).astype(np.uint8),water*200],-1).astype(np.uint8); Image.fromarray(v).resize((W//4,H//4)).save(G+'raster.png')
