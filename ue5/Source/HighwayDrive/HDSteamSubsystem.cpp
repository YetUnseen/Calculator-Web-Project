#include "HDSteamSubsystem.h"
#include "HDRouteSubsystem.h"

#include "Interfaces/OnlineAchievementsInterface.h"
#include "Interfaces/OnlineIdentityInterface.h"
#include "Interfaces/OnlinePresenceInterface.h"
#include "OnlineSubsystem.h"
#include "OnlineSubsystemUtils.h"

void UHDSteamSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	IOnlineSubsystem* OSS = IOnlineSubsystem::Get(STEAM_SUBSYSTEM);
	bSteamActive = OSS != nullptr;
	UE_LOG(LogTemp, Log, TEXT("HighwayDrive: Steam online subsystem %s"), bSteamActive ? TEXT("active") : TEXT("unavailable"));
}

void UHDSteamSubsystem::UnlockAchievement(FName AchievementId)
{
	IOnlineSubsystem* OSS = IOnlineSubsystem::Get(STEAM_SUBSYSTEM);
	if (!OSS)
	{
		return;
	}
	IOnlineAchievementsPtr Achievements = OSS->GetAchievementsInterface();
	IOnlineIdentityPtr Identity = OSS->GetIdentityInterface();
	if (!Achievements.IsValid() || !Identity.IsValid())
	{
		return;
	}
	const FUniqueNetIdPtr UserId = Identity->GetUniquePlayerId(0);
	if (!UserId.IsValid())
	{
		return;
	}
	FOnlineAchievementsWritePtr Write = MakeShared<FOnlineAchievementsWrite>();
	Write->SetFloatStat(AchievementId.ToString(), 100.f);
	FOnlineAchievementsWriteRef Ref = Write.ToSharedRef();
	Achievements->WriteAchievements(*UserId, Ref);
}

void UHDSteamSubsystem::SetRichPresence(const FString& Status)
{
	IOnlineSubsystem* OSS = IOnlineSubsystem::Get(STEAM_SUBSYSTEM);
	IOnlinePresencePtr Presence = OSS ? OSS->GetPresenceInterface() : nullptr;
	IOnlineIdentityPtr Identity = OSS ? OSS->GetIdentityInterface() : nullptr;
	if (!Presence.IsValid() || !Identity.IsValid())
	{
		return;
	}
	const FUniqueNetIdPtr UserId = Identity->GetUniquePlayerId(0);
	if (!UserId.IsValid())
	{
		return;
	}
	FOnlineUserPresenceStatus PresenceStatus;
	PresenceStatus.StatusStr = Status;
	Presence->SetPresence(*UserId, PresenceStatus);
}

void UHDSteamSubsystem::OnRouteEvent(FName EventName, int32 CityIndex)
{
	if (EventName == TEXT("city_enter"))
	{
		UnlockAchievement(TEXT("ACH_FIRST_EXIT"));
		VisitedCities.Add(CityIndex);
		if (VisitedCities.Num() >= 5)
		{
			UnlockAchievement(TEXT("ACH_ALL_CITIES"));
		}
	}
}
