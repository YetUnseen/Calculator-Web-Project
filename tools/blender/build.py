"""python build.py [name...]: builds the cars with Blender (pip install bpy numpy scipy scikit-image shapely) into build/, for tools/cars.mjs to pack."""
import importlib, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import carlib, finish

out = os.path.join(os.path.dirname(__file__), 'build'); os.makedirs(out, exist_ok=True)
for name in [a for a in sys.argv[1:] if a[0] != '-'] or ['m5f10', 'c63coupe', 'g20']:
    t = time.time(); mod = importlib.import_module(name); skin, car = mod.model(0.010)
    finish.save(car, os.path.join(out, name + '.mesh'), mod.WHEELS, {'plates': mod.PLATES, **({'traffic': True} if getattr(mod, 'TRAFFIC', False) else {})}, '--quick' in sys.argv)
    if '--blend' in sys.argv:
        import bpy
        finish.scene(car, mod.WHEELS); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, name + '.blend'), compress=True)
    print(name, len(skin.v), 'points', round(time.time() - t), 's')
