#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "HDTrafficManager.generated.h"

class UStaticMeshComponent;
class UMaterialInstanceDynamic;
class UHDRouteSubsystem;

/**
 * Port of the predictive NPC traffic in js/traffic.js: IDM car following plus MOBIL-style lane changes
 * along the route frame (s, d). Kinematic bodies, so the Chaos player vehicle collides with them.
 */
UCLASS()
class HIGHWAYDRIVE_API AHDTrafficManager : public AActor
{
	GENERATED_BODY()

public:
	AHDTrafficManager();
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(EditAnywhere) int32 TargetCount = 22;
	UPROPERTY(EditAnywhere) int32 Seed = 190311;

	static constexpr int32 LaneCount = 4;
	static constexpr float LaneCenters[LaneCount] = {-5.55f, -1.85f, 1.85f, 5.55f};

protected:
	struct FNpc
	{
		TObjectPtr<UStaticMeshComponent> Body;
		float S = 0.f;
		float D = 1.85f;
		float V = 25.f;
		float Length = 4.5f;
		int32 Lane = 2;
		int32 TargetLane = 2;
		float StartD = 1.85f;
		float ChangeT = 0.f;
		float ChangeDuration = 2.8f;
		float DesiredSpeed = 28.f;
		float TimeHeadway = 1.5f;
		float MinGap = 6.8f;
		float MaxAccel = 1.6f;
		float ComfortDecel = 2.7f;
		float Politeness = 0.44f;
		float LcThreshold = 0.48f;
		float DecisionTimer = 0.5f;
		float Cooldown = 6.f;
		float Accel = 0.f;
	};

	struct FActorState
	{
		float S = 0.f;
		float D = 0.f;
		float V = 0.f;
		float Length = 4.5f;
		const FNpc* Npc = nullptr;
	};

	TArray<FNpc> Npcs;
	FRandomStream Rng;
	UPROPERTY() TObjectPtr<UStaticMesh> CubeMesh;
	UPROPERTY() TObjectPtr<UMaterialInterface> BaseMaterial;

	static float IdmAccel(float V, float V0, float T, float MinGap, float AMax, float B, bool bHasLeader, float Gap, float LeaderV);
	bool FindLeader(const FNpc& Self, int32 Lane, const FActorState& Player, float& OutGap, float& OutLeaderV) const;
	bool FindFollower(const FNpc& Self, int32 Lane, const FActorState& Player, float& OutGap, float& OutFollowerV) const;
	void TryLaneChange(FNpc& N, const FActorState& Player, float Speed01);
	void Spawn(const FActorState& Player, const UHDRouteSubsystem& Route);
	void Despawn(int32 Index);
	void Place(const FNpc& N, const UHDRouteSubsystem& Route) const;
	static int32 NearestLane(float D);
};
