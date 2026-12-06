#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "HDSteamSubsystem.generated.h"

/** Thin wrapper over OnlineSubsystem (Steam): achievements, rich presence. Falls back to no-ops without Steam. */
UCLASS()
class HIGHWAYDRIVE_API UHDSteamSubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	UFUNCTION(BlueprintCallable) void UnlockAchievement(FName AchievementId);
	UFUNCTION(BlueprintCallable) void SetRichPresence(const FString& Status);
	UFUNCTION(BlueprintPure) bool IsSteamActive() const { return bSteamActive; }

	UFUNCTION() void OnRouteEvent(FName EventName, int32 CityIndex);

private:
	bool bSteamActive = false;
	TSet<int32> VisitedCities;
};
