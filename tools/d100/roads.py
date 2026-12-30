import sys; sys.path.insert(0,'tools/d100')
from lib import *
t=time.time()
T=fetch('transportation','segment',['id','names','class','subclass','road_flags','speed_limits','width_rules','level_rules','routes','access_restrictions','connectors','subtype','geometry'])
T=T.filter(pc.equal(T['subtype'],'road')); pq.write_table(T,'work/roads.parquet'); print(T.num_rows,time.time()-t)
