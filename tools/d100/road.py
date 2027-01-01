# The real roads that these scripts can make. ROAD=nma picks the second one.
import os
ROAD=os.environ.get('ROAD','d100')
ALL=dict(
    d100=dict(box=(28.15,40.78,29.45,41.15),dem=(28.0,40.68,29.55,41.25),raster=(-70000,52000,-34000,21000)),
    # From Güzelyalı on the D-100 by way of Kurtköy onto the Kuzey Marmara Otoyolu, and on that to its end at Akyazı
    nma=dict(box=(29.20,40.58,30.80,41.06),dem=(29.05,40.50,30.95,41.15),raster=(24000,162000,-48000,8000)))
HERE=ALL[ROAD]
OUT='./data/'+ROAD+'.bin'; STREETS='./data/'+('streets' if ROAD=='d100' else ROAD+'_streets')+'.bin'

def unpacked(name):
    """The facts, line (to the east and north) and heights of a road that was packed before, and where its houses stand."""
    import json,struct,zlib,numpy as np
    b=zlib.decompress(open('./data/'+name+'.bin','rb').read()); at=4+struct.unpack('<I',b[:4])[0]; M=json.loads(b[4:at]); N=M['n']
    def take(c):
        nonlocal at
        r=np.frombuffer(b[at:at+2*c],np.uint8).astype(int); at+=2*c; v=r[:c]|(r[c:]<<8); return np.where(v>32767,v-65536,v)
    line=lambda q,p,d:np.concatenate([[p],p+np.cumsum(np.concatenate([[d],d+np.cumsum(q)]))])/100
    ax,az=take(N-2),take(N-2); kn=np.column_stack([line(ax,M['start'][0],M['start'][2]),-line(az,M['start'][1],M['start'][3])])
    h=np.concatenate([[M['y0']],M['y0']+np.cumsum(take(N-1))])/100
    NB=M['buildings']; B=np.frombuffer(b[len(b)-NB*9:],np.uint8).astype(int); s_=lambda v:np.where(v>32767,v-65536,v)
    x,z=s_(B[:NB]|(B[NB:2*NB]<<8))/4,s_(B[2*NB:3*NB]|(B[3*NB:4*NB]<<8))/4
    cb=np.frombuffer(b[len(b)-NB*9-2*M['chunks']:len(b)-NB*9],np.uint8).astype(int); nb=cb[:M['chunks']]|(cb[M['chunks']:]<<8)
    ck=np.repeat(np.arange(M['k0'],M['k0']+M['chunks']),nb); v=(ck*144+72-M['s0'])/M['knot']; i=np.clip(v,0,N-2).astype(int); t=(np.clip(v,0,N-1.001)-i)[:,None]
    return M,kn,h,kn[i]*(1-t)+kn[i+1]*t+np.column_stack([x,-z])
