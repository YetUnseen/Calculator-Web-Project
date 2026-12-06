#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "HDRoadActor.generated.h"

class UProceduralMeshComponent;
class UMaterialInstanceDynamic;
class UHDRouteSubsystem;

/** Streams 100 m procedural road chunks (asphalt, verges, lane markings) around the player along the route. */
UCLASS()
class HIGHWAYDRIVE_API AHDRoadActor : public AActor
{
	GENERATED_BODY()

public:
	AHDRoadActor();
	virtual void Tick(float DeltaSeconds) override;

	static constexpr int32 SamplesPerChunk = 25;
	static constexpr float HalfRoad = 7.4f;
	static constexpr float VergeWidth = 80.f;

	UPROPERTY(EditAnywhere) float BehindM = 300.f;
	UPROPERTY(EditAnywhere) float AheadM = 1800.f;

protected:
	UPROPERTY() TMap<int32, TObjectPtr<UProceduralMeshComponent>> Chunks;
	UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> AsphaltMat;
	UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> VergeMat;
	UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> LineMat;

	virtual void BeginPlay() override;
	UProceduralMeshComponent* BuildChunk(int32 ChunkIndex, const UHDRouteSubsystem& Route);
	float FocusS = 0.f;
	float RebuildCooldown = 0.f;
};
