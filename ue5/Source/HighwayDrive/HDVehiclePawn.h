#pragma once

#include "CoreMinimal.h"
#include "WheeledVehiclePawn.h"
#include "ChaosVehicleWheel.h"
#include "InputActionValue.h"
#include "HDVehiclePawn.generated.h"

class UCameraComponent;
class USpringArmComponent;
class UInputAction;
class UInputMappingContext;
class UHDRouteSubsystem;

UCLASS()
class HIGHWAYDRIVE_API UHDFrontWheel : public UChaosVehicleWheel
{
	GENERATED_BODY()
public:
	UHDFrontWheel();
};

UCLASS()
class HIGHWAYDRIVE_API UHDRearWheel : public UChaosVehicleWheel
{
	GENERATED_BODY()
public:
	UHDRearWheel();
};

/**
 * Chaos wheeled vehicle replacing the lane-based arcade physics of js/physics.js.
 * Needs a skeletal mesh whose skeleton has the bones listed in WheelBones and a physics asset
 * (see ue5/README.md, "Vehicle asset").
 */
UCLASS()
class HIGHWAYDRIVE_API AHDVehiclePawn : public AWheeledVehiclePawn
{
	GENERATED_BODY()

public:
	AHDVehiclePawn(const FObjectInitializer& ObjectInitializer);

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

	/** Route distance and lateral offset in meters, refreshed every tick. */
	UFUNCTION(BlueprintPure) float GetRouteS() const { return RouteS; }
	UFUNCTION(BlueprintPure) float GetRouteD() const { return RouteD; }
	UFUNCTION(BlueprintPure) float GetSpeedKmh() const;
	UFUNCTION(BlueprintPure) int32 GetGear() const;
	UFUNCTION(BlueprintPure) float GetRPM() const;

protected:
	UPROPERTY(VisibleAnywhere) TObjectPtr<USpringArmComponent> SpringArm;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> Camera;

	UPROPERTY() TObjectPtr<UInputMappingContext> DriveContext;
	UPROPERTY() TObjectPtr<UInputAction> ThrottleAction;
	UPROPERTY() TObjectPtr<UInputAction> BrakeAction;
	UPROPERTY() TObjectPtr<UInputAction> SteerAction;
	UPROPERTY() TObjectPtr<UInputAction> HandbrakeAction;
	UPROPERTY() TObjectPtr<UInputAction> CameraAction;

	float RouteS = 0.f;
	float RouteD = 0.f;
	float SteerSmoothed = 0.f;
	float SteerTarget = 0.f;
	int32 CameraIndex = 0;

	TWeakObjectPtr<UHDRouteSubsystem> Route;

	void BuildInput();
	void OnThrottle(const FInputActionValue& Value);
	void OnBrake(const FInputActionValue& Value);
	void OnSteer(const FInputActionValue& Value);
	void OnHandbrake(const FInputActionValue& Value);
	void OnCycleCamera();
	void ApplyCamera();
};
