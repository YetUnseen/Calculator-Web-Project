#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "HDEnvironmentActor.generated.h"

class UDirectionalLightComponent;
class USkyAtmosphereComponent;
class USkyLightComponent;
class UExponentialHeightFogComponent;
class UVolumetricCloudComponent;

/** Sun, atmosphere, sky light, fog and clouds; the map itself stays empty. */
UCLASS()
class HIGHWAYDRIVE_API AHDEnvironmentActor : public AActor
{
	GENERATED_BODY()

public:
	AHDEnvironmentActor();

	/** Sun elevation above the horizon in degrees (low = golden hour). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Environment")
	float SunElevation = 28.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Environment")
	float SunAzimuth = 215.f;

protected:
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;

private:
	UPROPERTY() TObjectPtr<UDirectionalLightComponent> Sun;
	UPROPERTY() TObjectPtr<USkyAtmosphereComponent> Atmosphere;
	UPROPERTY() TObjectPtr<USkyLightComponent> SkyLight;
	UPROPERTY() TObjectPtr<UExponentialHeightFogComponent> Fog;
	UPROPERTY() TObjectPtr<UVolumetricCloudComponent> Clouds;
};
