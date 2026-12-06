using UnrealBuildTool;

public class HighwayDriveTarget : TargetRules
{
	public HighwayDriveTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("HighwayDrive");
	}
}
