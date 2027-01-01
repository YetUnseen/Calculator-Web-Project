# Part of pack.py for the D-100: the height of the road where it crosses the sea
# the Bosphorus deck hangs 64 m above the water
bos=max(bridges,key=lambda v:v[1]-v[0])
_r=np.load(G+'raster.npz')['water']; wet=[i for i in range(at(bos[0]),at(bos[1])) if _r[int((21000-kn[i,1])/20),int((kn[i,0]+70000)/20)]]
span=[float(S0+wet[0]*KNOT-45),float(S0+wet[-1]*KNOT+45)]; print('bosphorus water',span)
gap=np.maximum(0,np.maximum(span[0]-s,s-span[1])); h=np.maximum(h,64+1.5*np.cos(np.clip((s-sum(span)/2)/(span[1]-span[0]),-.5,.5)*math.pi)-.042*gap)
h=nd.gaussian_filter1d(h,4.5)
for it in range(400):
    g=np.diff(h)/KNOT; bad=np.abs(g)>.062
    if not bad.any(): break
    w=nd.gaussian_filter1d(nd.maximum_filter1d(np.r_[bad,False].astype(float),25),6); h=h*(1-w)+nd.gaussian_filter1d(h,5)*w
