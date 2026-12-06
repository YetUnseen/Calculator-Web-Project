import unreal
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
les.new_level("/Game/Maps/Highway")
les.save_current_level()
unreal.log("HD: map created")
