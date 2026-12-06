#include "HDRouteSubsystem.h"

namespace
{
double Hash01(double N)
{
	const double X = FMath::Sin(N * 127.1 + 311.7) * 43758.5453123;
	return X - FMath::FloorToDouble(X);
}

double BaseCurvature(double S)
{
	return 0.00155 * FMath::Sin(S * 0.0022)
		+ 0.00105 * FMath::Sin(S * 0.0047 + 1.1)
		+ 0.00068 * FMath::Sin(S * 0.0083 + 2.4)
		+ 0.00032 * FMath::Sin(S * 0.0131 + 0.6);
}

double BaseElevation(double S)
{
	return 3.4 * FMath::Sin(S * 0.0022) + 1.7 * FMath::Sin(S * 0.0041 + 0.9);
}

double BaseSlope(double S)
{
	return 3.4 * 0.0022 * FMath::Cos(S * 0.0022) + 1.7 * 0.0041 * FMath::Cos(S * 0.0041 + 0.9);
}
}

void UHDRouteSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	InitCities();
	ResetRoute();
}

void UHDRouteSubsystem::InitCities()
{
	auto Add = [this](const TCHAR* Id, const TCHAR* Name, const TCHAR* Sub, float Limit, const FString& Hex)
	{
		FHDCityDef C;
		C.Id = Id;
		C.Name = FText::FromString(Name);
		C.Subtitle = FText::FromString(Sub);
		C.SpeedLimitKmh = Limit;
		C.CashMult = 1.35f;
		C.Accent = FLinearColor::FromSRGBColor(FColor::FromHex(Hex));
		Cities.Add(C);
	};
	Add(TEXT("bayview"), TEXT("Metro Bayview"), TEXT("Coastal Financial District"), 80.f, TEXT("38bdf8"));
	Add(TEXT("neon_harbor"), TEXT("Neon Harbor"), TEXT("Cybernetic Port & Docklands"), 75.f, TEXT("e879f9"));
	Add(TEXT("sunbelt_mesa"), TEXT("Gold Coast Mesa"), TEXT("Sunbelt Resort & Canyon Corridor"), 85.f, TEXT("fbbf24"));
	Add(TEXT("spire_core"), TEXT("Downtown Spire"), TEXT("Supertall Financial Canyon"), 70.f, TEXT("60a5fa"));
	Add(TEXT("alpine_port"), TEXT("Northport Oaks"), TEXT("Nordic Timber & Alpine Viaduct"), 80.f, TEXT("34d399"));
}

void UHDRouteSubsystem::ResetRoute()
{
	Visits.Reset();
	bHasActiveVisit = false;
	CenterXY.Reset();
	CenterYaw.Reset();
	CenterZ.Reset();
	Heading0 = BaseHeadingRaw(0.0);
	Elevation0 = static_cast<float>(BaseElevation(0.0));
}

float UHDRouteSubsystem::BaseHeadingRaw(double S) const
{
	return static_cast<float>(
		(-0.00155 / 0.0022) * FMath::Cos(S * 0.0022)
		+ (-0.00105 / 0.0047) * FMath::Cos(S * 0.0047 + 1.1)
		+ (-0.00068 / 0.0083) * FMath::Cos(S * 0.0083 + 2.4)
		+ (-0.00032 / 0.0131) * FMath::Cos(S * 0.0131 + 0.6));
}

float UHDRouteSubsystem::VisitHeading(const FHDVisit& V, double S) const
{
	if (S <= V.ForkS)
	{
		return 0.f;
	}
	double H = 0.0;
	for (const FHDLobe& Lobe : V.Lobes)
	{
		const double U = S - Lobe.A;
		if (U <= 0.0)
		{
			continue;
		}
		if (U >= Lobe.L)
		{
			H += Lobe.K * Lobe.L * 0.5;
		}
		else
		{
			H += (Lobe.K * 0.5) * (U - (Lobe.L / UE_TWO_PI) * FMath::Sin(UE_TWO_PI * U / Lobe.L));
		}
	}
	return static_cast<float>(H);
}

float UHDRouteSubsystem::GetCurvature(float S) const
{
	double K = BaseCurvature(S);
	for (const FHDVisit& V : Visits)
	{
		if (S <= V.ForkS || S >= V.EndS)
		{
			continue;
		}
		for (const FHDLobe& Lobe : V.Lobes)
		{
			const double U = S - Lobe.A;
			if (U > 0.0 && U < Lobe.L)
			{
				K += (Lobe.K * 0.5) * (1.0 - FMath::Cos(UE_TWO_PI * U / Lobe.L));
			}
		}
	}
	return static_cast<float>(K);
}

float UHDRouteSubsystem::GetHeading(float S) const
{
	float H = BaseHeadingRaw(S);
	for (const FHDVisit& V : Visits)
	{
		H += VisitHeading(V, S);
	}
	return H;
}

float UHDRouteSubsystem::GetElevation(float S) const
{
	float E = static_cast<float>(BaseElevation(S));
	for (const FHDVisit& V : Visits)
	{
		if (S <= V.ForkS || S >= V.EndS)
		{
			continue;
		}
		if (S < V.RampInEndS)
		{
			const float U = (S - V.ForkS) / RampInLen;
			E += V.ElevDrop * 0.5f * (1.f - FMath::Cos(UE_PI * U));
		}
		else if (S < V.CityEndS)
		{
			E += V.ElevDrop;
		}
		else
		{
			const float U = (S - V.CityEndS) / RampOutLen;
			E += V.ElevDrop * 0.5f * (1.f + FMath::Cos(UE_PI * U));
		}
	}
	return E;
}

float UHDRouteSubsystem::GetSlope(float S) const
{
	float Sl = static_cast<float>(BaseSlope(S));
	for (const FHDVisit& V : Visits)
	{
		if (S <= V.ForkS || S >= V.EndS)
		{
			continue;
		}
		if (S < V.RampInEndS)
		{
			const float U = (S - V.ForkS) / RampInLen;
			Sl += V.ElevDrop * 0.5f * (UE_PI / RampInLen) * FMath::Sin(UE_PI * U);
		}
		else if (S >= V.CityEndS)
		{
			const float U = (S - V.CityEndS) / RampOutLen;
			Sl += -V.ElevDrop * 0.5f * (UE_PI / RampOutLen) * FMath::Sin(UE_PI * U);
		}
	}
	return Sl;
}

void UHDRouteSubsystem::BuildVisitLobes(float ForkS, int32 Slot, TArray<FHDLobe>& Out)
{
	const float UrbanSign = (Slot % 2 == 0) ? 1.f : -1.f;
	const float KCity1 = -0.0060f * UrbanSign;
	const float KCity2 = 0.0066f * UrbanSign;
	const float KCity3 = -0.0054f * UrbanSign;
	const float CityNet = (KCity1 * 240.f + KCity2 * 254.f + KCity3 * 240.f) * 0.5f;
	const float RampInNet = (0.0112f * 170.f - 0.0080f * 150.f) * 0.5f;
	const float KRampOut = FMath::Clamp((2.f * -(RampInNet + CityNet)) / 260.f, -0.0115f, 0.0115f);

	Out = {
		{ForkS + 8.f, 170.f, 0.0112f},
		{ForkS + 182.f, 150.f, -0.0080f},
		{ForkS + 430.f, 240.f, KCity1},
		{ForkS + 810.f, 254.f, KCity2},
		{ForkS + 1230.f, 240.f, KCity3},
		{ForkS + 1790.f, 260.f, KRampOut},
	};
}

FHDExitSlot UHDRouteSubsystem::GetRawExitSlot(int32 Slot) const
{
	const int32 K = FMath::Max(0, Slot);
	const float Jitter = K == 0 ? 0.f
		: FMath::RoundToFloat(static_cast<float>(Hash01(K * 19.7 + 4.3) - 0.5) * 2.f * ExitJitterHalf);
	FHDExitSlot Out;
	Out.Slot = K;
	Out.CityIndex = K % Cities.Num();
	Out.ExitS = FirstExitS + K * ExitStepS + Jitter;
	return Out;
}

bool UHDRouteSubsystem::IsSlotSuppressed(float ExitS) const
{
	for (const FHDVisit& V : Visits)
	{
		if (ExitS >= V.ForkS - ExitSuppressBuffer && ExitS <= V.EndS + ExitSuppressBuffer)
		{
			return true;
		}
	}
	return false;
}

FHDExitSlot UHDRouteSubsystem::FindNextValidSlot(float MinS) const
{
	int32 Slot = (MinS <= FirstExitS - 300.f)
		? 0
		: FMath::Max(0, FMath::FloorToInt((MinS - FirstExitS) / ExitStepS) - 1);
	for (int32 Guard = 0; Guard < 200; ++Guard, ++Slot)
	{
		const FHDExitSlot Info = GetRawExitSlot(Slot);
		if (Info.ExitS >= MinS && !IsSlotSuppressed(Info.ExitS))
		{
			return Info;
		}
	}
	return GetRawExitSlot(Slot);
}

const FHDVisit* UHDRouteSubsystem::FindVisitAt(float S) const
{
	for (const FHDVisit& V : Visits)
	{
		if (S >= V.ForkS && S < V.EndS)
		{
			return &V;
		}
	}
	return nullptr;
}

FHDVisit* UHDRouteSubsystem::ActiveVisit()
{
	return (bHasActiveVisit && Visits.Num() > 0) ? &Visits.Last() : nullptr;
}

EHDZone UHDRouteSubsystem::GetZone(float S, int32& OutCityIndex) const
{
	const FHDVisit* V = FindVisitAt(S);
	if (!V)
	{
		OutCityIndex = INDEX_NONE;
		return EHDZone::Highway;
	}
	OutCityIndex = V->CityIndex;
	if (S < V->RampInEndS)
	{
		return EHDZone::RampIn;
	}
	return S < V->CityEndS ? EHDZone::City : EHDZone::RampOut;
}

const FHDCityDef& UHDRouteSubsystem::GetCity(int32 Index) const
{
	return Cities[FMath::Clamp(Index, 0, Cities.Num() - 1)];
}

bool UHDRouteSubsystem::CheckExitCommit(float PlayerS, float PlayerD)
{
	NotifyPlayerProgress(PlayerS);
	if (bHasActiveVisit)
	{
		return false;
	}

	const FHDExitSlot Next = FindNextValidSlot(PlayerS - 25.f);
	if (PlayerS < Next.ExitS - 55.f || PlayerS > Next.ExitS + 18.f || PlayerD < 7.35f)
	{
		return false;
	}

	FHDVisit V;
	V.Slot = Next.Slot;
	V.CityIndex = Next.CityIndex;
	V.ExitS = Next.ExitS;
	V.ForkS = PlayerS + 20.f;
	V.RampInEndS = V.ForkS + RampInLen;
	V.CityEndS = V.RampInEndS + CityLen;
	V.EndS = V.ForkS + TotalVisitLen;
	BuildVisitLobes(V.ForkS, Next.Slot, V.Lobes);

	Visits.Add(V);
	bHasActiveVisit = true;
	InvalidateFrom(V.ForkS);
	OnRouteEvent.Broadcast(TEXT("city_enter"), V.CityIndex);
	return true;
}

void UHDRouteSubsystem::NotifyPlayerProgress(float PlayerS)
{
	if (FHDVisit* V = ActiveVisit())
	{
		if (PlayerS >= V->EndS)
		{
			V->bCompleted = true;
			bHasActiveVisit = false;
			OnRouteEvent.Broadcast(TEXT("city_complete"), V->CityIndex);
		}
	}
}

void UHDRouteSubsystem::InvalidateFrom(float S)
{
	const int32 Keep = FMath::Max(1, FMath::FloorToInt(S / SampleStep));
	if (CenterXY.Num() > Keep)
	{
		CenterXY.SetNum(Keep);
		CenterYaw.SetNum(Keep);
		CenterZ.SetNum(Keep);
	}
}

void UHDRouteSubsystem::EnsureCenterline(int32 Index) const
{
	if (CenterXY.Num() == 0)
	{
		CenterXY.Add(FVector2D::ZeroVector);
		CenterYaw.Add(0.f);
		CenterZ.Add(0.f);
	}
	while (CenterXY.Num() <= Index)
	{
		const int32 I = CenterXY.Num();
		const float SPrev = (I - 1) * SampleStep;
		const float SCur = I * SampleStep;
		const float MidYaw = GetHeading((SPrev + SCur) * 0.5f) - Heading0;
		CenterXY.Add(CenterXY.Last() + FVector2D(FMath::Cos(MidYaw), FMath::Sin(MidYaw)) * SampleStep);
		CenterYaw.Add(GetHeading(SCur) - Heading0);
		CenterZ.Add(GetElevation(SCur) - Elevation0);
	}
}

FTransform UHDRouteSubsystem::GetRoadTransform(float S, float D) const
{
	const float Clamped = FMath::Max(S, 0.f);
	const float F = Clamped / SampleStep;
	const int32 I0 = FMath::FloorToInt(F);
	const float Frac = F - I0;
	EnsureCenterline(I0 + 1);

	const FVector2D P = FMath::Lerp(CenterXY[I0], CenterXY[I0 + 1], Frac);
	const float Z = FMath::Lerp(CenterZ[I0], CenterZ[I0 + 1], Frac);
	const float Yaw = FMath::Lerp(CenterYaw[I0], CenterYaw[I0 + 1], Frac);
	const float Pitch = FMath::Atan2(CenterZ[I0 + 1] - CenterZ[I0], SampleStep);

	const FVector2D Right(-FMath::Sin(Yaw), FMath::Cos(Yaw));
	const FVector2D Pos = P + Right * D;
	return FTransform(
		FRotator(FMath::RadiansToDegrees(Pitch), FMath::RadiansToDegrees(Yaw), 0.f),
		FVector(Pos.X, Pos.Y, Z) * 100.0);
}

void UHDRouteSubsystem::ProjectToRoute(const FVector& WorldLocation, float HintS, float& OutS, float& OutD) const
{
	const FVector2D P(WorldLocation.X / 100.0, WorldLocation.Y / 100.0);
	const int32 Center = FMath::Max(0, FMath::FloorToInt(HintS / SampleStep));
	const int32 Lo = FMath::Max(0, Center - 60);
	const int32 Hi = Center + 60;
	EnsureCenterline(Hi + 1);

	float BestDist = TNumericLimits<float>::Max();
	int32 Best = Lo;
	for (int32 I = Lo; I <= Hi; ++I)
	{
		const float Dist = FVector2D::DistSquared(P, CenterXY[I]);
		if (Dist < BestDist)
		{
			BestDist = Dist;
			Best = I;
		}
	}
	const float Yaw = CenterYaw[Best];
	const FVector2D Fwd(FMath::Cos(Yaw), FMath::Sin(Yaw));
	const FVector2D Right(-Fwd.Y, Fwd.X);
	const FVector2D Delta = P - CenterXY[Best];
	OutS = Best * SampleStep + static_cast<float>(FVector2D::DotProduct(Delta, Fwd));
	OutD = static_cast<float>(FVector2D::DotProduct(Delta, Right));
}
