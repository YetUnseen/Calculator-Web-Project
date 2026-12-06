#include "HDVehiclePawn.h"
#include "HDRouteSubsystem.h"

#include "ChaosWheeledVehicleMovementComponent.h"
#include "Camera/CameraComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "Engine/LocalPlayer.h"
#include "Engine/CollisionProfile.h"
#include "UObject/ConstructorHelpers.h"

UHDFrontWheel::UHDFrontWheel()
{
	AxleType = EAxleType::Front;
	WheelRadius = 33.f;
	WheelWidth = 24.f;
	WheelMass = 18.f;
	FrictionForceMultiplier = 3.2f;
	CorneringStiffness = 1000.f;
	SideSlipModifier = 1.f;
	SlipThreshold = 20.f;
	SkidThreshold = 20.f;
	MaxSteerAngle = 38.f;
	bAffectedBySteering = true;
	bAffectedByBrake = true;
	bAffectedByHandbrake = false;
	bAffectedByEngine = false;
	bABSEnabled = true;
	bTractionControlEnabled = false;
	SuspensionMaxRaise = 9.f;
	SuspensionMaxDrop = 11.f;
	SuspensionDampingRatio = 0.62f;
	SpringRate = 55.f;
	SpringPreload = 50.f;
	RollbarScaling = 0.35f;
	MaxBrakeTorque = 4200.f;
	MaxHandBrakeTorque = 0.f;
}

UHDRearWheel::UHDRearWheel()
{
	AxleType = EAxleType::Rear;
	WheelRadius = 34.f;
	WheelWidth = 26.f;
	WheelMass = 20.f;
	FrictionForceMultiplier = 3.4f;
	CorneringStiffness = 1100.f;
	SideSlipModifier = 1.f;
	SlipThreshold = 22.f;
	SkidThreshold = 22.f;
	MaxSteerAngle = 0.f;
	bAffectedBySteering = false;
	bAffectedByBrake = true;
	bAffectedByHandbrake = true;
	bAffectedByEngine = true;
	bABSEnabled = true;
	bTractionControlEnabled = false;
	SuspensionMaxRaise = 9.f;
	SuspensionMaxDrop = 11.f;
	SuspensionDampingRatio = 0.65f;
	SpringRate = 60.f;
	SpringPreload = 50.f;
	RollbarScaling = 0.3f;
	MaxBrakeTorque = 3000.f;
	MaxHandBrakeTorque = 6500.f;
}

AHDVehiclePawn::AHDVehiclePawn(const FObjectInitializer& ObjectInitializer)
	: Super(ObjectInitializer)
{
	PrimaryActorTick.bCanEverTick = true;

	// Optional: the skeletal mesh is imported once by ue5/Tools/setup_vehicle_asset.py.
	static ConstructorHelpers::FObjectFinderOptional<USkeletalMesh> CarMesh(TEXT("/Game/Vehicles/HDCar/SkeletalMeshes/SK_HDCar.SK_HDCar"));
	if (CarMesh.Succeeded())
	{
		GetMesh()->SetSkeletalMesh(CarMesh.Get());
	}
	GetMesh()->SetSimulatePhysics(true);
	GetMesh()->SetCollisionProfileName(UCollisionProfile::Vehicle_ProfileName);

	UChaosWheeledVehicleMovementComponent* Move = CastChecked<UChaosWheeledVehicleMovementComponent>(GetVehicleMovement());

	auto AddWheel = [Move](TSubclassOf<UChaosVehicleWheel> Cls, const TCHAR* Bone)
	{
		FChaosWheelSetup Setup;
		Setup.WheelClass = Cls;
		Setup.BoneName = Bone;
		Move->WheelSetups.Add(Setup);
	};
	AddWheel(UHDFrontWheel::StaticClass(), TEXT("wheel_front_left"));
	AddWheel(UHDFrontWheel::StaticClass(), TEXT("wheel_front_right"));
	AddWheel(UHDRearWheel::StaticClass(), TEXT("wheel_rear_left"));
	AddWheel(UHDRearWheel::StaticClass(), TEXT("wheel_rear_right"));

	Move->bMechanicalSimEnabled = true;
	Move->bSuspensionEnabled = true;
	Move->bWheelFrictionEnabled = true;
	Move->Mass = 1300.f;
	Move->ChassisHeight = 120.f;
	Move->bEnableCenterOfMassOverride = true;
	Move->CenterOfMassOverride = FVector(0.f, 0.f, -25.f);
	Move->DragCoefficient = 0.32f;
	Move->DownforceCoefficient = 0.9f;

	// Naturally-aspirated 2.0L-style torque band, rear-wheel drive.
	Move->EngineSetup.MaxTorque = 420.f;
	Move->EngineSetup.MaxRPM = 7600.f;
	Move->EngineSetup.EngineIdleRPM = 900.f;
	Move->EngineSetup.EngineBrakeEffect = 0.04f;
	Move->EngineSetup.EngineRevUpMOI = 0.45f;
	Move->EngineSetup.EngineRevDownRate = 600.f;
	FRichCurve* Torque = Move->EngineSetup.TorqueCurve.GetRichCurve();
	Torque->Reset();
	Torque->AddKey(0.f, 0.45f);
	Torque->AddKey(1800.f, 0.72f);
	Torque->AddKey(3500.f, 0.95f);
	Torque->AddKey(5200.f, 1.0f);
	Torque->AddKey(6600.f, 0.88f);
	Torque->AddKey(7600.f, 0.62f);

	Move->DifferentialSetup.DifferentialType = EVehicleDifferential::RearWheelDrive;

	Move->TransmissionSetup.bUseAutomaticGears = true;
	Move->TransmissionSetup.bUseAutoReverse = true;
	Move->TransmissionSetup.FinalRatio = 3.9f;
	Move->TransmissionSetup.ForwardGearRatios = {3.62f, 2.19f, 1.54f, 1.19f, 0.95f, 0.77f};
	Move->TransmissionSetup.ReverseGearRatios = {3.4f};
	Move->TransmissionSetup.ChangeUpRPM = 6600.f;
	Move->TransmissionSetup.ChangeDownRPM = 2600.f;
	Move->TransmissionSetup.GearChangeTime = 0.18f;
	Move->TransmissionSetup.TransmissionEfficiency = 0.92f;

	Move->SteeringSetup.SteeringType = ESteeringType::AngleRatio;
	Move->SteeringSetup.AngleRatio = 0.7f;
	FRichCurve* Steer = Move->SteeringSetup.SteeringCurve.GetRichCurve();
	Steer->Reset();
	Steer->AddKey(0.f, 1.0f);
	Steer->AddKey(60.f, 0.65f);
	Steer->AddKey(120.f, 0.32f);
	Steer->AddKey(220.f, 0.16f);

	SpringArm = CreateDefaultSubobject<USpringArmComponent>(TEXT("SpringArm"));
	SpringArm->SetupAttachment(GetMesh());
	SpringArm->bUsePawnControlRotation = false;
	SpringArm->bDoCollisionTest = false;
	SpringArm->bInheritPitch = false;
	SpringArm->bInheritRoll = false;
	SpringArm->bEnableCameraRotationLag = true;
	SpringArm->CameraRotationLagSpeed = 6.f;
	SpringArm->bEnableCameraLag = true;
	SpringArm->CameraLagSpeed = 18.f;
	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(SpringArm);
	ApplyCamera();
}

void AHDVehiclePawn::BeginPlay()
{
	Super::BeginPlay();
	Route = GetWorld()->GetSubsystem<UHDRouteSubsystem>();
}

void AHDVehiclePawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	// Smooth keyboard steering; speed sensitivity is handled by the Chaos steering curve.
	SteerSmoothed = FMath::FInterpTo(SteerSmoothed, SteerTarget, DeltaSeconds, FMath::IsNearlyZero(SteerTarget) ? 9.f : 5.f);
	GetVehicleMovement()->SetSteeringInput(SteerSmoothed);

	// Smoke-test hook: -HDAutoDrive floors it and logs state once a second.
	static const bool bAutoDrive = FParse::Param(FCommandLine::Get(), TEXT("HDAutoDrive"));
	if (bAutoDrive)
	{
		GetVehicleMovement()->SetThrottleInput(GetSpeedKmh() < 110.f ? 0.7f : 0.f);
		if (UHDRouteSubsystem* R = Route.Get())
		{
			const FVector Target = R->GetRoadTransform(RouteS + 25.f, 1.85f).GetLocation();
			const FVector Local = GetActorTransform().InverseTransformPosition(Target);
			SteerTarget = FMath::Clamp(Local.Y / FMath::Max(Local.X, 1.f) * 2.f, -1.f, 1.f);
		}
		static double LastLog = 0.0;
		if (GetWorld()->GetTimeSeconds() - LastLog >= 1.0)
		{
			LastLog = GetWorld()->GetTimeSeconds();
			UE_LOG(LogTemp, Display, TEXT("HDSMOKE t=%.1f speed=%.0fkm/h gear=%d s=%.0f d=%.2f loc=%s"),
				LastLog, GetSpeedKmh(), GetGear(), RouteS, RouteD, *GetActorLocation().ToString());
		}
	}

	if (UHDRouteSubsystem* R = Route.Get())
	{
		R->ProjectToRoute(GetActorLocation(), RouteS, RouteS, RouteD);
		R->CheckExitCommit(RouteS, RouteD);
	}
}

float AHDVehiclePawn::GetSpeedKmh() const { return FMath::Abs(GetVehicleMovement()->GetForwardSpeed()) * 0.036f; }
int32 AHDVehiclePawn::GetGear() const { return GetVehicleMovement()->GetCurrentGear(); }

float AHDVehiclePawn::GetRPM() const
{
	const UChaosWheeledVehicleMovementComponent* Move = Cast<UChaosWheeledVehicleMovementComponent>(GetVehicleMovement());
	return Move ? Move->GetEngineRotationSpeed() : 0.f;
}

void AHDVehiclePawn::BuildInput()
{
	if (DriveContext)
	{
		return;
	}
	DriveContext = NewObject<UInputMappingContext>(this, TEXT("DriveContext"));
	auto Make = [this](const TCHAR* Name, EInputActionValueType Type)
	{
		UInputAction* A = NewObject<UInputAction>(this, *FString::Printf(TEXT("IA_%s"), Name));
		A->ValueType = Type;
		return A;
	};
	ThrottleAction = Make(TEXT("Throttle"), EInputActionValueType::Axis1D);
	BrakeAction = Make(TEXT("Brake"), EInputActionValueType::Axis1D);
	SteerAction = Make(TEXT("Steer"), EInputActionValueType::Axis1D);
	HandbrakeAction = Make(TEXT("Handbrake"), EInputActionValueType::Boolean);
	CameraAction = Make(TEXT("Camera"), EInputActionValueType::Boolean);

	DriveContext->MapKey(ThrottleAction, EKeys::W);
	DriveContext->MapKey(ThrottleAction, EKeys::Up);
	DriveContext->MapKey(ThrottleAction, EKeys::Gamepad_RightTriggerAxis);
	DriveContext->MapKey(BrakeAction, EKeys::S);
	DriveContext->MapKey(BrakeAction, EKeys::Down);
	DriveContext->MapKey(BrakeAction, EKeys::Gamepad_LeftTriggerAxis);
	DriveContext->MapKey(HandbrakeAction, EKeys::SpaceBar);
	DriveContext->MapKey(HandbrakeAction, EKeys::Gamepad_FaceButton_Left);
	DriveContext->MapKey(CameraAction, EKeys::C);
	DriveContext->MapKey(CameraAction, EKeys::Gamepad_FaceButton_Top);

	DriveContext->MapKey(SteerAction, EKeys::Gamepad_LeftX);
	FEnhancedActionKeyMapping& Right = DriveContext->MapKey(SteerAction, EKeys::D);
	(void)Right;
	FEnhancedActionKeyMapping& Left = DriveContext->MapKey(SteerAction, EKeys::A);
	Left.Modifiers.Add(NewObject<UInputModifierNegate>(DriveContext));
	FEnhancedActionKeyMapping& RightArrow = DriveContext->MapKey(SteerAction, EKeys::Right);
	(void)RightArrow;
	FEnhancedActionKeyMapping& LeftArrow = DriveContext->MapKey(SteerAction, EKeys::Left);
	LeftArrow.Modifiers.Add(NewObject<UInputModifierNegate>(DriveContext));
}

void AHDVehiclePawn::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);
	BuildInput();

	if (const APlayerController* PC = Cast<APlayerController>(GetController()))
	{
		if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(PC->GetLocalPlayer()))
		{
			Sub->AddMappingContext(DriveContext, 0);
		}
	}

	if (UEnhancedInputComponent* EIC = Cast<UEnhancedInputComponent>(PlayerInputComponent))
	{
		EIC->BindAction(ThrottleAction, ETriggerEvent::Triggered, this, &AHDVehiclePawn::OnThrottle);
		EIC->BindAction(ThrottleAction, ETriggerEvent::Completed, this, &AHDVehiclePawn::OnThrottle);
		EIC->BindAction(BrakeAction, ETriggerEvent::Triggered, this, &AHDVehiclePawn::OnBrake);
		EIC->BindAction(BrakeAction, ETriggerEvent::Completed, this, &AHDVehiclePawn::OnBrake);
		EIC->BindAction(SteerAction, ETriggerEvent::Triggered, this, &AHDVehiclePawn::OnSteer);
		EIC->BindAction(SteerAction, ETriggerEvent::Completed, this, &AHDVehiclePawn::OnSteer);
		EIC->BindAction(HandbrakeAction, ETriggerEvent::Started, this, &AHDVehiclePawn::OnHandbrake);
		EIC->BindAction(HandbrakeAction, ETriggerEvent::Completed, this, &AHDVehiclePawn::OnHandbrake);
		EIC->BindAction(CameraAction, ETriggerEvent::Started, this, &AHDVehiclePawn::OnCycleCamera);
	}
}

void AHDVehiclePawn::OnThrottle(const FInputActionValue& Value) { GetVehicleMovement()->SetThrottleInput(Value.Get<float>()); }
void AHDVehiclePawn::OnBrake(const FInputActionValue& Value) { GetVehicleMovement()->SetBrakeInput(Value.Get<float>()); }
void AHDVehiclePawn::OnSteer(const FInputActionValue& Value) { SteerTarget = FMath::Clamp(Value.Get<float>(), -1.f, 1.f); }
void AHDVehiclePawn::OnHandbrake(const FInputActionValue& Value) { GetVehicleMovement()->SetHandbrakeInput(Value.Get<bool>()); }

void AHDVehiclePawn::OnCycleCamera()
{
	CameraIndex = (CameraIndex + 1) % 3;
	ApplyCamera();
}

void AHDVehiclePawn::ApplyCamera()
{
	// 0 chase, 1 far chase, 2 hood
	static const float Arm[3] = {520.f, 900.f, 0.f};
	static const FVector Socket[3] = {FVector(0.f, 0.f, 140.f), FVector(0.f, 0.f, 200.f), FVector(60.f, 0.f, 105.f)};
	SpringArm->TargetArmLength = Arm[CameraIndex];
	SpringArm->SocketOffset = Socket[CameraIndex];
	SpringArm->bEnableCameraLag = CameraIndex != 2;
}
