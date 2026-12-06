#include "HDRoadActor.h"
#include "HDRouteSubsystem.h"
#include "HDVehiclePawn.h"

#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
UMaterialInterface* GBaseMaterial = nullptr;

struct FStrip
{
	TArray<FVector> V;
	TArray<FVector> N;
	TArray<FVector2D> UV;
	TArray<int32> I;
	TArray<FColor> C;
	TArray<FProcMeshTangent> T;

	// Adds one quad between lateral offsets [D0, D1] over route distance [SA, SB].
	void AddQuad(float D0, float D1, const UHDRouteSubsystem& R, float SA, float SB, float Z)
	{
		auto P = [&](float S, float D)
		{
			FVector L = R.GetRoadTransform(S, D).GetLocation();
			L.Z += Z;
			return L;
		};
		const int32 B = V.Num();
		V.Add(P(SA, D0));
		V.Add(P(SB, D0));
		V.Add(P(SA, D1));
		V.Add(P(SB, D1));
		for (int32 K = 0; K < 4; ++K)
		{
			N.Add(FVector::UpVector);
			UV.Add(FVector2D(K >= 2 ? 1.f : 0.f, (K & 1) ? 1.f : 0.f));
			C.Add(FColor::White);
			T.Add(FProcMeshTangent(1.f, 0.f, 0.f));
		}
		// Front face is up: verified against the in-game render.
		I.Append({B, B + 2, B + 1, B + 1, B + 2, B + 3});
	}
};
}

AHDRoadActor::AHDRoadActor()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> Base(TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (Base.Succeeded())
	{
		GBaseMaterial = Base.Object;
	}
}

void AHDRoadActor::BeginPlay()
{
	Super::BeginPlay();
	auto Make = [this](const FLinearColor& Color)
	{
		UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(GBaseMaterial, this);
		if (M)
		{
			M->SetVectorParameterValue(TEXT("Color"), Color);
		}
		return M;
	};
	AsphaltMat = Make(FLinearColor(0.07f, 0.072f, 0.078f));
	VergeMat = Make(FLinearColor(0.04f, 0.09f, 0.035f));
	LineMat = Make(FLinearColor(0.85f, 0.85f, 0.8f));
}

UProceduralMeshComponent* AHDRoadActor::BuildChunk(int32 ChunkIndex, const UHDRouteSubsystem& Route)
{
	UProceduralMeshComponent* Mesh = NewObject<UProceduralMeshComponent>(this);
	Mesh->bUseAsyncCooking = true;
	Mesh->SetupAttachment(RootComponent);
	Mesh->RegisterComponent();

	FStrip Asphalt, Verge, Lines;
	const float Step = UHDRouteSubsystem::SampleStep;
	for (int32 K = 0; K < SamplesPerChunk; ++K)
	{
		const float SA = (ChunkIndex * SamplesPerChunk + K) * Step;
		const float SB = SA + Step;
		const int32 Global = ChunkIndex * SamplesPerChunk + K;

		Asphalt.AddQuad(-HalfRoad, HalfRoad, Route, SA, SB, 0.f);
		Verge.AddQuad(-HalfRoad - VergeWidth, -HalfRoad, Route, SA, SB, -3.f);
		Verge.AddQuad(HalfRoad, HalfRoad + VergeWidth, Route, SA, SB, -3.f);

		// Solid edge lines and dashed lane dividers.
		Lines.AddQuad(-HalfRoad + 0.25f, -HalfRoad + 0.4f, Route, SA, SB, 2.f);
		Lines.AddQuad(HalfRoad - 0.4f, HalfRoad - 0.25f, Route, SA, SB, 2.f);
		if (Global % 3 == 0)
		{
			for (const float D : {-3.7f, 0.f, 3.7f})
			{
				Lines.AddQuad(D - 0.08f, D + 0.08f, Route, SA, SB, 2.f);
			}
		}
	}

	Mesh->CreateMeshSection(0, Asphalt.V, Asphalt.I, Asphalt.N, Asphalt.UV, Asphalt.C, Asphalt.T, true);
	Mesh->CreateMeshSection(1, Verge.V, Verge.I, Verge.N, Verge.UV, Verge.C, Verge.T, true);
	Mesh->CreateMeshSection(2, Lines.V, Lines.I, Lines.N, Lines.UV, Lines.C, Lines.T, false);
	Mesh->SetMaterial(0, AsphaltMat);
	Mesh->SetMaterial(1, VergeMat);
	Mesh->SetMaterial(2, LineMat);
	Mesh->SetCastShadow(false);
	return Mesh;
}

void AHDRoadActor::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	UHDRouteSubsystem* Route = GetWorld()->GetSubsystem<UHDRouteSubsystem>();
	if (!Route)
	{
		return;
	}

	if (const AHDVehiclePawn* Player = Cast<AHDVehiclePawn>(UGameplayStatics::GetPlayerPawn(this, 0)))
	{
		FocusS = Player->GetRouteS();
	}

	const float ChunkLen = SamplesPerChunk * UHDRouteSubsystem::SampleStep;
	const int32 First = FMath::Max(0, FMath::FloorToInt((FocusS - BehindM) / ChunkLen));
	const int32 Last = FMath::FloorToInt((FocusS + AheadM) / ChunkLen);

	for (auto It = Chunks.CreateIterator(); It; ++It)
	{
		if (It.Key() < First || It.Key() > Last)
		{
			It.Value()->DestroyComponent();
			It.RemoveCurrent();
		}
	}

	// At most two chunk builds per frame to avoid hitches while physics cooks collision asynchronously.
	int32 Budget = 2;
	for (int32 I = First; I <= Last && Budget > 0; ++I)
	{
		if (!Chunks.Contains(I))
		{
			Chunks.Add(I, BuildChunk(I, *Route));
			--Budget;
		}
	}
}
