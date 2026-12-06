#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "HDGameMode.generated.h"

/** Spawns the streamed road + traffic and places the player on the highway start grid. */
UCLASS()
class HIGHWAYDRIVE_API AHDGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AHDGameMode();

	virtual void StartPlay() override;
	virtual AActor* ChoosePlayerStart_Implementation(AController* Player) override;
	virtual UClass* GetDefaultPawnClassForController_Implementation(AController* InController) override;
};
