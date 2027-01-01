"""What the parts are made of, how light falls between them, and how models leave Blender."""
import ctypes, json, math, os, subprocess
import bpy, numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

# colour, roughness, metal, kind. Kinds are those of the game's vehicle shader: 0 plain, 1 red lamp, 2 white lamp,
# 3 indicator, 10 unlit red lens, 22 paint, 23 window, 24 clear cover
MATERIALS = {
    'paint': (0x2a4fa0, 0.35, 0.3, 22), 'glass': (0x0a0c0e, 0.03, 0, 23), 'cover': (0xffffff, 0.03, 0, 24),
    'black': (0x141414, 0.6, 0, 0), 'gloss': (0x060606, 0.1, 0, 0), 'gap': (0x010101, 0.95, 0, 0), 'under': (0x070707, 0.95, 0, 0),
    'mesh': (0x0b0b0c, 0.45, 0, 0), 'hole': (0x020202, 0.98, 0, 0), 'chrome': (0xe6e8ea, 0.07, 1, 0), 'satin': (0xb4b7ba, 0.32, 1, 0), 'dark': (0x3a3c40, 0.3, 1, 0),
    'silver': (0xb8bcc0, 0.22, 0.9, 0), 'lampin': (0x202226, 0.25, 0.6, 0), 'lens': (0x0b0d12, 0.04, 0.2, 0), 'smoke': (0x101114, 0.08, 0, 0),
    'ring': (0xdfe6ee, 0.2, 0, 2), 'projector': (0xaab4c0, 0.08, 0.2, 2), 'red': (0x5a0508, 0.1, 0, 10), 'redbar': (0x9a0a0c, 0.15, 0, 1), 'amber': (0xc06a10, 0.2, 0, 3),
    'clear': (0x9aa0a6, 0.12, 0.3, 0), 'mirror': (0xaeb6bc, 0.02, 1, 0), 'rubber': (0x0c0c0c, 0.8, 0, 0), 'steel': (0x8a8c90, 0.25, 1, 0), 'carbon': (0x121315, 0.25, 0.1, 0),
    'smoke': (0x120708, 0.06, 0, 0), 'cap': (0x2a4fa0, 0.35, 0.3, 25), 'blue': (0x1a3c8c, 0.3, 0, 0), 'white': (0xe8e8e8, 0.4, 0, 0),
}
NAMES = list(MATERIALS)
# Parts that are not always there: 'chrome:right' is chrome on the right half only, 'paint:wing' belongs to the wing a car comes with
ONLY = {'wing': 1, 'right': 2, 'left': 3}


def material(name):
    """What a part is made of. The game finds the numbers of ONLY in the kind, above its first five bits."""
    name, _, only = name.partition(':'); *look, kind = MATERIALS[name]
    return (*look, kind + 32 * ONLY.get(only, 0))


def light(c):
    c = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255
    return np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def whole(car):
    v, n, f, m, base = [], [], [], [], 0
    for pv, pn, pf, name in car.parts:
        if name not in NAMES: NAMES.append(name)
        v.append(pv); n.append(pn); f.append(pf + base); m.append(np.full(len(pv), NAMES.index(name))); base += len(pv)
    return np.vstack(v), np.vstack(n), np.vstack(f), np.concatenate(m)


class Rays:
    """Follows many rays through a model. With a C compiler this takes seconds, without one Blender does it in minutes."""
    made = None

    def __init__(self, corners):
        if Rays.made is None: Rays.made = self.compile()
        if Rays.made: Rays.made.build(len(corners), self.at(corners.astype(np.float32)))
        else: self.tree = BVHTree.FromPolygons(corners.reshape(-1, 3).tolist(), np.arange(len(corners) * 3).reshape(-1, 3).tolist())

    @staticmethod
    def at(a): return a.ctypes.data_as(ctypes.POINTER(ctypes.c_float))

    @staticmethod
    def compile():
        here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, 'build', 'rays.so'); source = os.path.join(here, 'rays.c')
        try:
            if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(source):
                os.makedirs(os.path.dirname(out), exist_ok=True); part = f'{out}.{os.getpid()}'
                subprocess.run(['cc', '-O3', '-march=native', '-ffast-math', '-fopenmp', '-shared', '-fPIC', '-o', part, source, '-lm'], check=True, capture_output=True); os.replace(part, out)
            lib = ctypes.CDLL(out); lib.reach.argtypes = [ctypes.c_int, *[ctypes.POINTER(ctypes.c_float)] * 2, ctypes.c_float, ctypes.POINTER(ctypes.c_float)]
            return lib
        except (OSError, subprocess.CalledProcessError): return False

    def reach(self, o, d, far):
        """How far each ray gets, `far` at most."""
        if Rays.made:
            o, d, out = np.ascontiguousarray(o, np.float32), np.ascontiguousarray(d, np.float32), np.empty(len(o), np.float32)
            Rays.made.reach(len(o), self.at(o), self.at(d), far, self.at(out)); return out
        return np.array([far if h is None else h for h in (self.tree.ray_cast(Vector(a), Vector(b), far)[3] for a, b in zip(o, d))])


def around(n, rays):
    """Ways out of a surface that faces `n`, most of them straight ahead: an array of points, rays, 3."""
    k = np.arange(rays) + 0.5; r = np.sqrt(k / rays); a = k * 2.399963; d = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)
    t = np.cross(n, np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1, 0]], [[1, 0, 0]])); t /= np.linalg.norm(t, axis=1, keepdims=True); b = np.cross(n, t)
    return np.einsum('rk,pkc->prc', d, np.stack([t, b, n], 1))


def both(corners): return np.vstack([corners, corners[:, ::-1] * [-1, 1, 1]])


def outward(car):
    """Turns round what shows its back. The game only draws the front of a surface, so a part made inside out would be missing.
    A side shows if many ways lead from it out into the open; the hollow body is closed."""
    tree = Rays(both(np.vstack([v[f] for v, n, f, name in car.parts if len(f) and material(name)[3] & 31 != 24]))); rng = np.random.default_rng(1); points, facing, pieces = [], [], []; some, rays, far = 24, 16, 9
    for i, (v, n, f, name) in enumerate(car.parts):
        if not len(f): continue
        # What hangs together without a crease is one piece
        one = np.unique(np.round(np.hstack([v * 1e5, n * 100])).astype(int), axis=0, return_inverse=True)[1].ravel(); t = one[f]
        label = connected_components(coo_matrix((np.ones(len(f) * 2), (np.concatenate([t[:, 0], t[:, 1]]), np.concatenate([t[:, 1], t[:, 2]]))), (len(v), len(v))), False)[1]; of = label[t[:, 0]]
        c = v[f]; g = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); area = np.linalg.norm(g, axis=1); g = g / np.maximum(area, 1e-12)[:, None]; order = np.argsort(of, kind='stable'); ids, starts = np.unique(of[order], return_index=True)
        for k, mine in zip(ids, np.split(order, starts[1:])):
            if area[mine].sum() < 1e-9: continue
            pick = rng.choice(mine, some, p=area[mine] / area[mine].sum()); u = rng.random((some, 2)); u = np.where(u.sum(1, keepdims=True) > 1, 1 - u, u)
            points.append(c[pick, 0] + u[:, :1] * (c[pick, 1] - c[pick, 0]) + u[:, 1:] * (c[pick, 2] - c[pick, 0])); facing.append(g[pick]); pieces.append((i, k))
        car.parts[i] = (v, n, f, name, label[one], of)
    p, g = np.vstack(points), np.vstack(facing); front, back = ((tree.reach(np.repeat(p + g * side * 0.001, rays, 0), around(g * side, rays).reshape(-1, 3), far).reshape(-1, some * rays) >= far).mean(1) for side in (1, -1))
    wrong, turned = {}, {}
    for (i, k), a, b in zip(pieces, front, back):
        if b > a * 1.3 + 0.01: wrong.setdefault(i, []).append(k)
    for i, (v, n, f, name, *of) in enumerate(car.parts):
        if i in wrong: n = np.where(np.isin(of[0], wrong[i])[:, None], -n, n); f = np.where(np.isin(of[1], wrong[i])[:, None], f[:, ::-1], f); turned[name] = turned.get(name, 0) + len(wrong[i])
        car.parts[i] = (v, n, f, name)
    return turned


def shade(v, n, f, wheels, rays=40, far=0.45, clear=None):
    """How open the sky and road are to each point, 0..1. `clear`: triangles that light passes through."""
    # The other half, wheels and the road also keep light away
    c = [both(v[f if clear is None else f[~clear]])]
    for x, y, z, r, w in wheels:
        a = np.arange(24) / 24 * 2 * math.pi
        for s in (1, -1):
            ring = lambda k: np.stack([np.full(24, s * (x + k * w / 2)), y + np.cos(a) * r, z + np.sin(a) * r], 1)
            q = np.vstack([ring(-1), ring(1), [[s * (x + w / 2 - 0.05), y, z]]]); i = np.arange(24); j = (i + 1) % 24
            c.append(q[np.vstack([np.stack([i, j, j + 24], 1), np.stack([i, j + 24, i + 24], 1), np.stack([i + 24, j + 24, np.full(24, 48)], 1)])])
    tree = Rays(np.vstack(c)); out = np.empty(len(v)); n = np.where(np.linalg.norm(n, axis=1, keepdims=True) > .5, n, [0, 1, 0])
    for at in range(0, len(v), 20000):
        p, q = v[at:at + 20000], n[at:at + 20000]; d = around(q, rays); hit = tree.reach(np.repeat(p + q * 0.003, rays, 0), d.reshape(-1, 3), far).reshape(-1, rays)
        open_ = np.where(hit >= far, 1.0, (hit / far) ** 0.7 * 0.8); down = np.minimum(d[:, :, 1], -1e-6)
        out[at:at + 20000] = np.where(d[:, :, 1] < 0, np.minimum(open_, 0.35 + 0.65 * np.minimum(1, p[:, 1:2] / -down / 1.2)), open_).mean(1)
    return out


def save(car, path, wheels, info=None, quick=False):
    turned = outward(car); v, n, f, m = whole(car)
    if turned: print('turned round:', ', '.join(f'{k} {name}' for name, k in turned.items()))
    ao = np.ones(len(v)) if quick else shade(v, n, f, wheels, clear=np.array([material(k)[3] & 31 == 24 for k in NAMES])[m[f[:, 0]]])
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    head = json.dumps({'points': len(v), 'triangles': len(f), 'materials': [[k, *material(k)] for k in NAMES], **(info or {})}).encode(); head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as out:
        out.write(len(head).to_bytes(4, 'little') + head)
        for a, kind in ((v, '<f4'), (n, '<f4'), (f, '<u4'), (m, 'u1'), (np.clip(ao * 255, 0, 255), 'u1')): out.write(a.astype(kind).tobytes())


def scene(car, wheels, paint=0x2a4fa0, rim=True):
    """Puts the car into Blender's scene, to look at it or to keep it as a .blend file."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {}
    for name, (c, rough, metal, kind) in MATERIALS.items():
        mt = bpy.data.materials.new(name); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']; col = light(paint if name in ('paint', 'cap') else c)
        b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
        if kind in (22, 25): b.inputs['Coat Weight'].default_value = 1; b.inputs['Coat Roughness'].default_value = 0.03
        if kind == 24: b.inputs['Alpha'].default_value = 0.12
        if kind in (1, 2): b.inputs['Emission Color'].default_value = (*(np.array([1, .04, .02]) if kind == 1 else np.array([1, 1, 1])), 1); b.inputs['Emission Strength'].default_value = 0.35
        mt.use_backface_culling = False; mats[name] = mt
    turn = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    names = sorted({p[3] for p in car.parts})
    for name in names:
        v, n, f, base = [], [], [], 0
        for pv, pn, pf, k in car.parts:
            if k == name: v.append(pv); n.append(pn); f.append(pf + base); base += len(pv)
        v, n, f = np.vstack(v), np.vstack(n), np.vstack(f)
        v2 = np.vstack([v, v * [-1, 1, 1]]); n2 = np.vstack([n, n * [-1, 1, 1]]); f2 = np.vstack([f, f[:, ::-1] + len(v)])
        me = bpy.data.meshes.new(name); me.from_pydata(v2.tolist(), [], f2.tolist()); me.shade_smooth()
        if len(me.polygons) == len(f2): me.normals_split_custom_set_from_vertices(n2.tolist())
        me.transform(turn); me.materials.append(mats[name]); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if rim:
        for x, y, z, r, w in wheels:
            for s in (1, -1):
                for k, (rr, ww, mt) in enumerate(((r, w, 'rubber'), (r * 0.74, w + 0.004, 'dark'), (r * 0.2, w + 0.008, 'silver'))):
                    bpy.ops.mesh.primitive_cylinder_add(radius=rr, depth=ww, location=(s * x, -z, y), rotation=(0, math.pi / 2, 0), vertices=64)
                    bpy.context.object.data.materials.append(mats[mt])


def studio(ground=True):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.use_denoising = False; s.view_settings.view_transform = 'AgX' 
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']
    tc = t.nodes.new('ShaderNodeTexCoord'); sep = t.nodes.new('ShaderNodeSeparateXYZ'); ramp = t.nodes.new('ShaderNodeValToRGB'); t.links.new(tc.outputs['Generated'], sep.inputs[0])
    mapr = t.nodes.new('ShaderNodeMapRange'); mapr.inputs['From Min'].default_value = -1; t.links.new(sep.outputs['Z'], mapr.inputs['Value']); t.links.new(mapr.outputs[0], ramp.inputs[0]); t.links.new(ramp.outputs[0], bg.inputs[0])
    e = ramp.color_ramp.elements; e[0].position = 0.47; e[0].color = (.07, .07, .07, 1); e[1].position = 1; e[1].color = (.75, .85, 1, 1)
    for p, c in ((0.5, (.22, .23, .22, 1)), (0.515, (.9, .92, .95, 1)), (0.62, (.45, .55, .7, 1))): e.new(p).color = c
    bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 2.2; sun.data.angle = 0.05; sun.rotation_euler = (0.7, 0.35, 0.5); bpy.context.collection.objects.link(sun)
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=60); g = bpy.data.materials.new('ground'); g.use_nodes = True; b = g.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.12, .12, .12, 1); b.inputs['Roughness'].default_value = .8; bpy.context.object.data.materials.append(g)


def look(path, eye=None, at=(0, 0.6, 2.4), f=None, size=(960, 600), K=None, full=None, samples=14, clear=False):
    """Renders a picture; `K`: a camera solved from a photograph of `full` size."""
    s = bpy.context.scene; cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); s.camera = cam
    turn = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]])
    if K is not None:
        from scipy.spatial.transform import Rotation
        r = Rotation.from_rotvec(K[:3]).as_matrix(); c = -r.T @ np.array(K[3:6]); f = math.exp(K[6]); axes = np.array([r[0], -r[1], -r[2]]); width = full[0]
    else:
        c = np.array(eye, float); fw = np.array(at) - c; fw /= np.linalg.norm(fw); rt = np.cross(fw, [0, 1, 0]); rt /= np.linalg.norm(rt); axes = np.array([rt, np.cross(rt, fw), -fw]); f = f or 1.9; width = 1
    m = np.eye(4); m[:3, :3] = (turn @ axes.T); m[:3, 3] = turn @ c; cam.matrix_world = Matrix(m.tolist())
    cam.data.sensor_width = 36; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.lens = min(f / width * 36, 5000)
    if f / width > 60: cam.data.type = 'ORTHO'; cam.data.ortho_scale = width * np.linalg.norm(c - np.array([0.5, .7, 2.4])) / f; m[:3, 3] = turn @ (c + axes[2] * -(np.linalg.norm(c) - 30)); cam.matrix_world = Matrix(m.tolist()); cam.data.clip_end = 1e5; cam.data.clip_start = 0.05
    s.render.resolution_x, s.render.resolution_y = size; s.render.resolution_percentage = 100; s.cycles.samples = samples; s.render.film_transparent = clear; s.render.filepath = path; s.render.threads_mode = 'AUTO'
    bpy.ops.render.render(write_still=True); bpy.data.objects.remove(cam)
