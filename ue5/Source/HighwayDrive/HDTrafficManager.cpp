#include "HDTrafficManager.h"
#include "HDRouteSubsystem.h"
#include "HDVehiclePawn.h"

#include "Components/StaticMeshComponent.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

AHDTrafficManager::AHDTrafficManager()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));

	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UMaterialInterface> Mat(TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	CubeMesh = Cube.Object;
	BaseMaterial = Mat.Object;
}

int32 AHDTrafficManager::NearestLane(float D)
{
	int32 Best = 0;
	for (int32 L = 1; L < LaneCount; ++L)
	{
		if (FMath::Abs(D - LaneCenters[L]) < FMath::Abs(D - LaneCenters[Best]))
		{
			Best = L;
		}
	}
	return Best;
}

float AHDTrafficManager::IdmAccel(float V, float V0, float T, float MinGap, float AMax, float B, bool bHasLeader, float Gap, float LeaderV)
{
	const float Free = 1.f - FMath::Pow(FMath::Max(V, 0.f) / FMath::Max(V0, 1.f), 4.f);
	if (!bHasLeader)
	{
		return AMax * Free;
	}
	const float DV = V - LeaderV;
	const float SStar = MinGap + FMath::Max(0.f, V * T + V * DV / (2.f * FMath::Sqrt(AMax * B)));
	const float G = FMath::Max(Gap, 0.5f);
	return AMax * (Free - FMath::Square(SStar / G));
}

bool AHDTrafficManager::FindLeader(const FNpc& Self, int32 Lane, const FActorState& Player, float& OutGap, float& OutLeaderV) const
{
	float Best = TNumericLimits<float>::Max();
	auto Consider = [&](float S, float D, float V, float Len, const FNpc* Other)
	{
		if (Other == &Self || NearestLane(D) != Lane || S <= Self.S)
		{
			return;
		}
		const float Gap = S - Self.S - (Len + Self.Length) * 0.5f;
		if (Gap < Best)
		{
			Best = Gap;
			OutLeaderV = V;
		}
	};
	for (const FNpc& O : Npcs)
	{
		Consider(O.S, O.D, O.V, O.Length, &O);
	}
	Consider(Player.S, Player.D, Player.V, Player.Length, nullptr);
	OutGap = Best;
	return Best < 400.f;
}

bool AHDTrafficManager::FindFollower(const FNpc& Self, int32 Lane, const FActorState& Player, float& OutGap, float& OutFollowerV) const
{
	float Best = TNumericLimits<float>::Max();
	auto Consider = [&](float S, float D, float V, float Len, const FNpc* Other)
	{
		if (Other == &Self || NearestLane(D) != Lane || S >= Self.S)
		{
			return;
		}
		const float Gap = Self.S - S - (Len + Self.Length) * 0.5f;
		if (Gap < Best)
		{
			Best = Gap;
			OutFollowerV = V;
		}
	};
	for (const FNpc& O : Npcs)
	{
		Consider(O.S, O.D, O.V, O.Length, &O);
	}
	Consider(Player.S, Player.D, Player.V, Player.Length, nullptr);
	OutGap = Best;
	return Best < 400.f;
}

void AHDTrafficManager::TryLaneChange(FNpc& N, const FActorState& Player, float Speed01)
{
	float GapAhead = 0.f, LeaderV = 0.f;
	const bool bLeader = FindLeader(N, N.Lane, Player, GapAhead, LeaderV);
	const float CurrentAccel = IdmAccel(N.V, N.DesiredSpeed, N.TimeHeadway, N.MinGap, N.MaxAccel, N.ComfortDecel, bLeader, GapAhead, LeaderV);

	float BestScore = N.LcThreshold;
	int32 BestLane = INDEX_NONE;
	for (const int32 Dir : {-1, 1})
	{
		const int32 Target = N.Lane + Dir;
		if (Target < 0 || Target >= LaneCount)
		{
			continue;
		}
		float GapA = 0.f, LeadV = 0.f, GapB = 0.f, FollowV = 0.f;
		const bool bLead = FindLeader(N, Target, Player, GapA, LeadV);
		const bool bFollow = FindFollower(N, Target, Player, GapB, FollowV);
		if ((bLead && GapA < N.MinGap + 4.f) || (bFollow && GapB < N.MinGap + 4.f))
		{
			continue;
		}
		// MOBIL safety: the new follower must not need to brake harder than 4 m/s^2.
		if (bFollow)
		{
			const float FollowAccel = IdmAccel(FollowV, FollowV + 2.f, 1.5f, N.MinGap, 1.6f, 2.7f, true, GapB, N.V);
			if (FollowAccel < -4.f)
			{
				continue;
			}
		}
		const float TargetAccel = IdmAccel(N.V, N.DesiredSpeed, N.TimeHeadway, N.MinGap, N.MaxAccel, N.ComfortDecel, bLead, GapA, LeadV);
		float Score = TargetAccel - CurrentAccel;
		if (Dir > 0)
		{
			Score -= 0.15f * Speed01; // keep-right bias, weaker at city speeds
		}
		else
		{
			Score += 0.1f;
		}
		if (Score > BestScore)
		{
			BestScore = Score;
			BestLane = Target;
		}
	}

	if (BestLane != INDEX_NONE)
	{
		N.StartD = N.D;
		N.TargetLane = BestLane;
		N.Lane = BestLane;
		N.ChangeT = 0.f;
		N.Cooldown = 6.f + Rng.FRand() * 5.f;
	}
}

void AHDTrafficManager::Spawn(const FActorState& Player, const UHDRouteSubsystem& Route)
{
	const bool bAhead = Rng.FRand() < 0.8f;
	const float S = bAhead ? Player.S + Rng.FRandRange(350.f, 1300.f) : Player.S - Rng.FRandRange(150.f, 320.f);
	const int32 Lane = Rng.RandRange(0, LaneCount - 1);

	FNpc N;
	N.S = S;
	N.Lane = N.TargetLane = Lane;
	N.D = N.StartD = LaneCenters[Lane];
	const float Roll = Rng.FRand();
	const bool bHeavy = Roll > 0.9f;
	N.Length = bHeavy ? 9.5f : Rng.FRandRange(4.2f, 4.9f);
	N.DesiredSpeed = bHeavy ? Rng.FRandRange(21.f, 24.f) : Rng.FRandRange(24.f, 34.f) + Lane * -0.8f + (3 - Lane) * 1.2f;
	N.TimeHeadway = Rng.FRandRange(1.2f, 1.9f);
	N.MinGap = Rng.FRandRange(5.f, 8.f);
	N.MaxAccel = Rng.FRandRange(1.3f, 2.0f);
	N.Politeness = Rng.FRandRange(0.2f, 0.7f);
	N.V = N.DesiredSpeed * 0.9f;

	for (const FNpc& O : Npcs)
	{
		if (FMath::Abs(O.S - N.S) < 40.f && NearestLane(O.D) == Lane)
		{
			return;
		}
	}
	if (FMath::Abs(Player.S - N.S) < 50.f)
	{
		return;
	}

	UStaticMeshComponent* Body = NewObject<UStaticMeshComponent>(this);
	Body->SetStaticMesh(CubeMesh);
	Body->SetMobility(EComponentMobility::Movable);
	Body->SetCollisionProfileName(TEXT("BlockAll"));
	Body->SetSimulatePhysics(false);
	Body->SetupAttachment(RootComponent);
	Body->RegisterComponent();
	if (UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(BaseMaterial, Body))
	{
		static const FLinearColor Palette[] = {
			FLinearColor(0.6f, 0.02f, 0.02f), FLinearColor(0.05f, 0.1f, 0.5f), FLinearColor(0.7f, 0.7f, 0.72f),
			FLinearColor(0.03f, 0.03f, 0.035f), FLinearColor(0.7f, 0.45f, 0.05f), FLinearColor(0.1f, 0.35f, 0.15f)};
		M->SetVectorParameterValue(TEXT("Color"), Palette[Rng.RandRange(0, UE_ARRAY_COUNT(Palette) - 1)]);
		Body->SetMaterial(0, M);
	}
	Body->SetWorldScale3D(FVector(N.Length, 1.9f, bHeavy ? 3.2f : 1.4f));
	N.Body = Body;
	Npcs.Add(N);
}

void AHDTrafficManager::Despawn(int32 Index)
{
	if (Npcs[Index].Body)
	{
		Npcs[Index].Body->DestroyComponent();
	}
	Npcs.RemoveAtSwap(Index);
}

void AHDTrafficManager::Place(const FNpc& N, const UHDRouteSubsystem& Route) const
{
	FTransform T = Route.GetRoadTransform(N.S, N.D);
	const float HalfHeight = N.Body->GetComponentScale().Z * 50.f;
	T.AddToTranslation(FVector(0.f, 0.f, HalfHeight));
	N.Body->SetWorldLocationAndRotation(T.GetLocation(), T.Rotator(), false, nullptr, ETeleportType::None);
}

void AHDTrafficManager::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	UHDRouteSubsystem* Route = GetWorld()->GetSubsystem<UHDRouteSubsystem>();
	const AHDVehiclePawn* Pawn = Cast<AHDVehiclePawn>(UGameplayStatics::GetPlayerPawn(this, 0));
	if (!Route || !Pawn)
	{
		return;
	}

	if (Seed != 0)
	{
		Rng.Initialize(Seed);
		Seed = 0;
	}

	FActorState Player;
	Player.S = Pawn->GetRouteS();
	Player.D = Pawn->GetRouteD();
	Player.V = FMath::Abs(Pawn->GetVelocity().Size()) * 0.01f;
	const float Dt = FMath::Min(DeltaSeconds, 0.05f);

	for (int32 I = Npcs.Num() - 1; I >= 0; --I)
	{
		FNpc& N = Npcs[I];
		int32 CityIndex = INDEX_NONE;
		const bool bCity = Route->GetZone(N.S, CityIndex) == EHDZone::City;
		const float Desired = bCity ? Route->GetCity(CityIndex).SpeedLimitKmh / 3.6f : N.DesiredSpeed;

		float Gap = 0.f, LeaderV = 0.f;
		const bool bLeader = FindLeader(N, N.Lane, Player, Gap, LeaderV);
		N.Accel = FMath::Clamp(IdmAccel(N.V, Desired, N.TimeHeadway, N.MinGap, N.MaxAccel, N.ComfortDecel, bLeader, Gap, LeaderV), -9.f, N.MaxAccel);
		N.V = FMath::Max(0.f, N.V + N.Accel * Dt);
		N.S += N.V * Dt;

		N.Cooldown -= Dt;
		N.DecisionTimer -= Dt;
		if (N.DecisionTimer <= 0.f && N.Cooldown <= 0.f && N.ChangeT >= N.ChangeDuration)
		{
			N.DecisionTimer = 0.6f + Rng.FRand();
			TryLaneChange(N, Player, bCity ? 0.4f : 1.f);
		}

		if (N.ChangeT < N.ChangeDuration)
		{
			N.ChangeT = FMath::Min(N.ChangeDuration, N.ChangeT + Dt);
			const float U = FMath::SmoothStep(0.f, 1.f, N.ChangeT / N.ChangeDuration);
			N.D = FMath::Lerp(N.StartD, LaneCenters[N.TargetLane], U);
		}

		if (N.S < Player.S - 500.f || N.S > Player.S + 1900.f)
		{
			Despawn(I);
			continue;
		}
		Place(N, *Route);
	}

	if (Npcs.Num() < TargetCount)
	{
		Spawn(Player, *Route);
	}
}
