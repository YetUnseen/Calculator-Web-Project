import sys; sys.path.insert(0,'tools/d100')
from lib import *
import io
G='work/'
def go(theme,kind,cols):
    t=time.time()
    try:
        T=fetch(theme,kind,cols); pq.write_table(T,G+kind+'.parquet'); print(kind,T.num_rows,round(time.time()-t),'s',flush=True)
    except Exception as e: print(kind,'failed',repr(e)[:300],flush=True)
for a in [('buildings','building',['id','names','subtype','class','height','num_floors','roof_shape','roof_color','facade_color','geometry']),
  ('base','water',['names','subtype','class','geometry']),('base','land_use',['names','subtype','class','geometry']),
  ('base','land_cover',['subtype','geometry']),('divisions','division',['names','subtype','class','geometry']),('base','infrastructure',['names','subtype','class','height','geometry'])]: go(*a)
