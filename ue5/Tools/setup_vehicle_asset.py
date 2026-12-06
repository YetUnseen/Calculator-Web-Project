import os, unreal

proj = unreal.SystemLibrary.get_project_directory()
src = os.path.join(proj, "Content", "Source", "HDCar.glb")
task = unreal.AssetImportTask()
task.filename = src
task.destination_path = "/Game/Vehicles"
task.destination_name = "SK_HDCar"
task.automated = True
task.replace_existing = True
task.save = True
unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
unreal.log("HD: imported -> %s" % [str(o) for o in task.get_editor_property("imported_object_paths")])

for p in unreal.EditorAssetLibrary.list_assets("/Game/Vehicles"):
    a = unreal.EditorAssetLibrary.load_asset(p)
    unreal.log("HD: asset %s (%s)" % (p, a.get_class().get_name()))
    if isinstance(a, unreal.SkeletalMesh):
        unreal.log("HD: bounds %s" % a.get_bounds())
        sk = a.get_editor_property("skeleton")
        unreal.log("HD: physics asset %s" % a.get_editor_property("physics_asset"))
        unreal.log("HD: bones %s" % [str(b) for b in sk.get_editor_property("bone_tree")] if False else "HD: skeleton %s" % sk)
