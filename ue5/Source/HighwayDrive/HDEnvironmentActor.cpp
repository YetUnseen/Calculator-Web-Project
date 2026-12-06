#include "HDEnvironmentActor.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"

AHDEnvironmentActor::AHDEnvironmentActor()
{
	PrimaryActorTick.bCanEverTick = false;

	Sun = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
	SetRootComponent(Sun);
	Sun->SetMobility(EComponentMobility::Movable);
	Sun->SetIntensity(8.f);
	Sun->SetAtmosphereSunLight(true);
	Sun->SetCastShadows(true);

	Atmosphere = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Atmosphere"));
	Atmosphere->SetupAttachment(Sun);

	SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("SkyLight"));
	SkyLight->SetupAttachment(Sun);
	SkyLight->SetMobility(EComponentMobility::Movable);
	SkyLight->bRealTimeCapture = true;
	SkyLight->SetIntensity(1.f);

	Fog = CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("Fog"));
	Fog->SetupAttachment(Sun);
	Fog->SetFogDensity(0.004f);
	Fog->SetFogHeightFalloff(0.3f);
	Fog->SetVolumetricFog(true);

	Clouds = CreateDefaultSubobject<UVolumetricCloudComponent>(TEXT("Clouds"));
	Clouds->SetupAttachment(Sun);
}

void AHDEnvironmentActor::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	// Light points from the sun toward the ground: pitch is negative elevation.
	Sun->SetWorldRotation(FRotator(-SunElevation, SunAzimuth, 0.f));
}

void AHDEnvironmentActor::BeginPlay()
{
	Super::BeginPlay();
	Sun->SetWorldRotation(FRotator(-SunElevation, SunAzimuth, 0.f));
	SkyLight->RecaptureSky();
}
