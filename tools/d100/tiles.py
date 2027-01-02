import os,math,io,urllib.request,ssl,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import sys; sys.path.insert(0,'tools/d100')
from road import HERE
G='work/'; W0,S0,E0,N0=HERE['dem']
Z=12;n=2**Z
tx=lambda lon:(lon+180)/360*n
ty=lambda lat:(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n
x0,x1=int(tx(W0)),int(tx(E0)); y0,y1=int(ty(N0)),int(ty(S0))
def get(a):
    x,y=a
    for t in range(4):
        try: return a,np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{Z}/{x}/{y}.png',timeout=30).read())).convert('RGB')).astype(float)
        except Exception as e: err=e
    raise err
E=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
with ThreadPoolExecutor(12) as ex:
    for (x,y),im in ex.map(get,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]):
        E[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=im[...,0]*256+im[...,1]+im[...,2]/256-32768
np.savez(G+'dem.npz',E=E,x0=x0,y0=y0); print(E.shape,E.min(),E.max())
