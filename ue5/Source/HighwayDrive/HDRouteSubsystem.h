#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "HDRouteSubsystem.generated.h"

/** Port of js/cities.js + steam/src/world.cpp. Route distance "s" and lateral offset "d" are in meters. */

USTRUCT(BlueprintType)
struct FHDCityDef
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly) FName Id;
	UPROPERTY(BlueprintReadOnly) FText Name;
	UPROPERTY(BlueprintReadOnly) FText Subtitle;
	UPROPERTY(BlueprintReadOnly) float SpeedLimitKmh = 80.f;
	UPROPERTY(BlueprintReadOnly) float CashMult = 1.35f;
	UPROPERTY(BlueprintReadOnly) FLinearColor Accent = FLinearColor::White;
};

UENUM(BlueprintType)
enum class EHDZone : uint8
{
	Highway,
	RampIn,
	City,
	RampOut
};

USTRUCT(BlueprintType)
struct FHDExitSlot
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly) int32 Slot = 0;
	UPROPERTY(BlueprintReadOnly) int32 CityIndex = 0;
	UPROPERTY(BlueprintReadOnly) float ExitS = 0.f;
};

USTRUCT()
struct FHDLobe
{
	GENERATED_BODY()

	float A = 0.f;
	float L = 0.f;
	float K = 0.f;
};

USTRUCT()
struct FHDVisit
{
	GENERATED_BODY()

	int32 Slot = 0;
	int32 CityIndex = 0;
	float ExitS = 0.f;
	float ForkS = 0.f;
	float RampInEndS = 0.f;
	float CityEndS = 0.f;
	float EndS = 0.f;
	float ElevDrop = -4.4f;
	bool bCompleted = false;
	TArray<FHDLobe> Lobes;
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FHDRouteEvent, FName, EventName, int32, CityIndex);

UCLASS()
class HIGHWAYDRIVE_API UHDRouteSubsystem : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	static constexpr float FirstExitS = 950.f;
	static constexpr float ExitStepS = 1950.f;
	static constexpr float ExitJitterHalf = 120.f;
	static constexpr float ExitSuppressBuffer = 450.f;
	static constexpr float RampInLen = 340.f;
	static constexpr float CityLen = 1420.f;
	static constexpr float RampOutLen = 320.f;
	static constexpr float TotalVisitLen = RampInLen + CityLen + RampOutLen;
	static constexpr float ExitLaneCenterD = 9.25f;
	static constexpr float LaneWidth = 3.7f;
	static constexpr float SampleStep = 4.f;

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	UFUNCTION(BlueprintCallable) void ResetRoute();

	UFUNCTION(BlueprintPure) float GetCurvature(float S) const;
	UFUNCTION(BlueprintPure) float GetHeading(float S) const;
	UFUNCTION(BlueprintPure) float GetElevation(float S) const;
	UFUNCTION(BlueprintPure) float GetSlope(float S) const;

	UFUNCTION(BlueprintPure) EHDZone GetZone(float S, int32& OutCityIndex) const;
	UFUNCTION(BlueprintPure) FHDExitSlot GetRawExitSlot(int32 Slot) const;
	UFUNCTION(BlueprintPure) FHDExitSlot FindNextValidSlot(float MinS) const;
	UFUNCTION(BlueprintPure) const FHDCityDef& GetCity(int32 Index) const;
	UFUNCTION(BlueprintPure) int32 GetCityCount() const { return Cities.Num(); }

	/** Commits the player to the next exit if they are on the exit lane inside the commit window. */
	UFUNCTION(BlueprintCallable) bool CheckExitCommit(float PlayerS, float PlayerD);
	UFUNCTION(BlueprintCallable) void NotifyPlayerProgress(float PlayerS);

	/** World transform (cm, UE axes) of the road at route distance S and lateral offset D (meters, +D = right). */
	UFUNCTION(BlueprintPure) FTransform GetRoadTransform(float S, float D = 0.f) const;
	/** Inverse of GetRoadTransform for a world location; returns S/D in meters. */
	UFUNCTION(BlueprintPure) void ProjectToRoute(const FVector& WorldLocation, float HintS, float& OutS, float& OutD) const;

	UPROPERTY(BlueprintAssignable) FHDRouteEvent OnRouteEvent;

private:
	TArray<FHDCityDef> Cities;
	TArray<FHDVisit> Visits;
	bool bHasActiveVisit = false;

	/** Centerline cache sampled every SampleStep meters (position in meters). */
	mutable TArray<FVector2D> CenterXY;
	mutable TArray<float> CenterYaw;
	mutable TArray<float> CenterZ;
	float Heading0 = 0.f;
	float Elevation0 = 0.f;

	void InitCities();
	void EnsureCenterline(int32 Index) const;
	void InvalidateFrom(float S);
	bool IsSlotSuppressed(float ExitS) const;
	const FHDVisit* FindVisitAt(float S) const;
	FHDVisit* ActiveVisit();
	static void BuildVisitLobes(float ForkS, int32 Slot, TArray<FHDLobe>& Out);

	float BaseHeadingRaw(double S) const;
	float VisitHeading(const FHDVisit& V, double S) const;
};
