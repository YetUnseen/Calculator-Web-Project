"""Generates Content/Source/HDCar.glb: a skinned low-poly car (root + 4 wheel bones).
Modelled with +Z forward, +Y up, +X left, then rotated so glTF +X is forward and +Z is right,
which Interchange maps to UE +X forward / +Y right."""
import struct, json, math, os, sys

L, W = 4.4, 1.9          # length / width
WB, TRACK = 2.7, 1.62    # wheelbase / track
WR, WW = 0.34, 0.24      # wheel radius / width
verts, norms, joints, idxs = [], [], [], []

def add_box(cx, cy, cz, sx, sy, sz, joint):
    hx, hy, hz = sx/2, sy/2, sz/2
    faces = [((1,0,0),[(1,-1,-1),(1,1,-1),(1,1,1),(1,-1,1)]),
             ((-1,0,0),[(-1,-1,1),(-1,1,1),(-1,1,-1),(-1,-1,-1)]),
             ((0,1,0),[(-1,1,-1),(-1,1,1),(1,1,1),(1,1,-1)]),
             ((0,-1,0),[(-1,-1,1),(-1,-1,-1),(1,-1,-1),(1,-1,1)]),
             ((0,0,1),[(1,-1,1),(1,1,1),(-1,1,1),(-1,-1,1)]),
             ((0,0,-1),[(-1,-1,-1),(-1,1,-1),(1,1,-1),(1,-1,-1)])]
    for n, vs in faces:
        b = len(verts)
        for v in vs:
            verts.append((cx+v[0]*hx, cy+v[1]*hy, cz+v[2]*hz)); norms.append(n); joints.append(joint)
        idxs.extend([b, b+1, b+2, b, b+2, b+3])

def add_wheel(cx, cy, cz, joint, seg=16):
    for side in (-1, 1):  # caps + rim as strip
        pass
    ring = []
    for i in range(seg):
        a = 2*math.pi*i/seg
        ring.append((math.cos(a)*WR, math.sin(a)*WR))
    # side wall (outer surface)
    b0 = len(verts)
    for i in range(seg):
        y, z = ring[i]
        for xs in (-WW/2, WW/2):
            verts.append((cx+xs, cy+y, cz+z)); norms.append((0, y/WR, z/WR)); joints.append(joint)
    for i in range(seg):
        j = (i+1) % seg
        a, b, c, d = b0+2*i, b0+2*i+1, b0+2*j, b0+2*j+1
        idxs.extend([a, c, b, b, c, d])
    for xs, nx in ((-WW/2, -1), (WW/2, 1)):
        cidx = len(verts)
        verts.append((cx+xs, cy, cz)); norms.append((nx, 0, 0)); joints.append(joint)
        rb = len(verts)
        for y, z in ring:
            verts.append((cx+xs, cy+y, cz+z)); norms.append((nx, 0, 0)); joints.append(joint)
        for i in range(seg):
            j = (i+1) % seg
            if nx > 0: idxs.extend([cidx, rb+i, rb+j])
            else: idxs.extend([cidx, rb+j, rb+i])

# joints: 0 root, 1 FL, 2 FR, 3 RL, 4 RR   (+Z front, +X left)
wheel_pos = {1: (TRACK/2, WR, WB/2), 2: (-TRACK/2, WR, WB/2),
             3: (TRACK/2, WR, -WB/2), 4: (-TRACK/2, WR, -WB/2)}
add_box(0, 0.55, 0, W-0.3, 0.45, L, 0)          # lower body
add_box(0, 0.98, -0.2, W-0.5, 0.42, 2.2, 0)     # cabin
for j, p in wheel_pos.items(): add_wheel(*p, j)

def rot(v): return (v[2], v[1], -v[0])
verts = [rot(v) for v in verts]
norms = [rot(v) for v in norms]
wheel_pos = {k: rot(v) for k, v in wheel_pos.items()}

bin_ = bytearray()
def pad(): 
    while len(bin_) % 4: bin_.append(0)
def put(data):
    off = len(bin_); bin_.extend(data); pad(); return off
pos_off = put(b''.join(struct.pack('<3f', *v) for v in verts))
nrm_off = put(b''.join(struct.pack('<3f', *n) for n in norms))
jnt_off = put(b''.join(struct.pack('<4H', j, 0, 0, 0) for j in joints))
wgt_off = put(b''.join(struct.pack('<4f', 1, 0, 0, 0) for _ in joints))
idx_off = put(b''.join(struct.pack('<H', i) for i in idxs))
inv = []
for j in range(5):
    p = (0, 0, 0) if j == 0 else wheel_pos[j]
    inv.append(struct.pack('<16f', 1,0,0,0, 0,1,0,0, 0,0,1,0, -p[0],-p[1],-p[2],1))
ibm_off = put(b''.join(inv))
mn = [min(v[i] for v in verts) for i in range(3)]; mx = [max(v[i] for v in verts) for i in range(3)]
n = len(verts)
gltf = {
 "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0, 6]}],
 "nodes": [
  {"name": "root", "children": [1, 2, 3, 4]},
  {"name": "wheel_front_left", "translation": list(wheel_pos[1])},
  {"name": "wheel_front_right", "translation": list(wheel_pos[2])},
  {"name": "wheel_rear_left", "translation": list(wheel_pos[3])},
  {"name": "wheel_rear_right", "translation": list(wheel_pos[4])},
  {"name": "unused"},
  {"name": "HDCarBody", "mesh": 0, "skin": 0}],
 "skins": [{"joints": [0, 1, 2, 3, 4], "inverseBindMatrices": 5, "skeleton": 0}],
 "meshes": [{"name": "HDCarBody", "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "JOINTS_0": 2, "WEIGHTS_0": 3}, "indices": 4, "material": 0}]}],
 "materials": [{"name": "HDCarPaint", "pbrMetallicRoughness": {"baseColorFactor": [0.75, 0.05, 0.05, 1], "metallicFactor": 0.6, "roughnessFactor": 0.3}}],
 "accessors": [
  {"bufferView": 0, "componentType": 5126, "count": n, "type": "VEC3", "min": mn, "max": mx},
  {"bufferView": 1, "componentType": 5126, "count": n, "type": "VEC3"},
  {"bufferView": 2, "componentType": 5123, "count": n, "type": "VEC4"},
  {"bufferView": 3, "componentType": 5126, "count": n, "type": "VEC4"},
  {"bufferView": 4, "componentType": 5123, "count": len(idxs), "type": "SCALAR"},
  {"bufferView": 5, "componentType": 5126, "count": 5, "type": "MAT4"}],
 "bufferViews": [{"buffer": 0, "byteOffset": o, "byteLength": l} for o, l in [
  (pos_off, n*12), (nrm_off, n*12), (jnt_off, n*8), (wgt_off, n*16), (idx_off, len(idxs)*2), (ibm_off, 5*64)]],
 "buffers": [{"byteLength": len(bin_)}]}
js = json.dumps(gltf, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
glb = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(bin_), b'BIN\0') + bytes(bin_)
out = os.path.join(os.path.dirname(__file__), '..', 'Content', 'Source', 'HDCar.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'wb').write(glb); print("wrote", out, len(glb), "bytes,", n, "verts")
