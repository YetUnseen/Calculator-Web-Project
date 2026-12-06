#include "HDGameMode.h"
#include "HDEnvironmentActor.h"
#include "HDRoadActor.h"
#include "HDRouteSubsystem.h"
#include "HDSteamSubsystem.h"
#include "HDTrafficManager.h"
#include "HDVehiclePawn.h"

#include "Engine/World.h"
#include "GameFramework/PlayerStart.h"

AHDGameMode::AHDGameMode()
{
	DefaultPawnClass = AHDVehiclePawn::StaticClass();
}

UClass* AHDGameMode::GetDefaultPawnClassForController_Implementation(AController* InController)
{
	return AHDVehiclePawn::StaticClass();
}

void AHDGameMode::StartPlay()
{
	GetWorld()->SpawnActor<AHDEnvironmentActor>();
	GetWorld()->SpawnActor<AHDRoadActor>();
	GetWorld()->SpawnActor<AHDTrafficManager>();
	if (UHDSteamSubsystem* Steam = GetGameInstance()->GetSubsystem<UHDSteamSubsystem>())
	{
		GetWorld()->GetSubsystem<UHDRouteSubsystem>()->OnRouteEvent.AddDynamic(Steam, &UHDSteamSubsystem::OnRouteEvent);
		Steam->SetRichPresence(TEXT("Cruising the highway"));
	}
	Super::StartPlay();
}

AActor* AHDGameMode::ChoosePlayerStart_Implementation(AController* Player)
{
	// Start on the highway at s = 40 m in lane 3 (d = 1.85 m), a little above the road for the suspension to settle.
	UHDRouteSubsystem* Route = GetWorld()->GetSubsystem<UHDRouteSubsystem>();
	const FTransform T = Route->GetRoadTransform(40.f, 1.85f);

	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	APlayerStart* Start = GetWorld()->SpawnActor<APlayerStart>(T.GetLocation() + FVector(0.f, 0.f, 80.f), T.Rotator(), Params);
	return Start;
}
