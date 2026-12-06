using UnrealBuildTool;

public class HighwayDriveEditorTarget : TargetRules
{
	public HighwayDriveEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("HighwayDrive");
	}
}
