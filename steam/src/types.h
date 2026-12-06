#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace hw {

struct Vec3 {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

struct RoadPoint {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float yaw = 0.0f;
  float pitch = 0.0f;
};

enum class ZoneKind {
  Highway,
  RampIn,
  City,
  RampOut
};

enum class TransmissionMode {
  Auto,
  Semi,
  Manual
};

enum class WeatherId {
  Afternoon,
  Sunset,
  Night,
  Rain,
  NightRain,
  Snow
};

enum class CameraMode {
  Chase,
  FarChase,
  Interior,
  Hood
};

enum class ScreenMode {
  Calculator,
  Driving,
  Paused,
  Garage,
  Crashed
};

struct CityDef {
  std::string id;
  std::string name;
  std::string subtitle;
  std::string theme;
  float speedLimitKmh = 80.0f;
  float cashMult = 1.35f;
  uint32_t accentHex = 0x38bdf8;
  uint32_t glassHex = 0x0ea5e9;
};

struct ZoneInfo {
  ZoneKind zone = ZoneKind::Highway;
  const CityDef* city = nullptr;
  float progress01 = 0.0f;
  bool inTunnel = false;
  bool underOverpass = false;
};

struct ExitInfo {
  int slot = 0;
  float exitS = 0.0f;
  float distToExit = 0.0f;
  bool inExitLaneWindow = false;
  bool inMergeWindow = false;
  float mergeExitS = 0.0f;
  float exitLaneCenterD = 9.25f;
  float mergeLaneCenterD = 9.25f;
  const CityDef* city = nullptr;
};

struct RoadBounds {
  float minD = -8.55f;
  float maxD = 9.55f;
  float shoulderLeftD = -7.35f;
  float shoulderRightD = 7.35f;
  bool hasExitLane = false;
  bool hasMergeLane = false;
  float exitLaneCenterD = 9.25f;
  float mergeLaneCenterD = 9.25f;
  float bankAngle = 0.0f;
  float speedLimitKmh = 110.0f;
  ZoneKind zone = ZoneKind::Highway;
};

struct WeatherPreset {
  WeatherId id = WeatherId::Afternoon;
  std::string name;
  Vec3 skyTop{};
  Vec3 skyHorizon{};
  Vec3 fogColor{};
  Vec3 sunColor{};
  Vec3 sunDir{};
  float fogNear = 195.0f;
  float fogFar = 575.0f;
  float sunIntensity = 1.45f;
  float headlightStrength = 0.08f;
  float grip = 1.0f;
  float weatherMult = 1.0f;
  bool isNight = false;
  bool wetRoad = false;
  bool snowy = false;
};

struct InputState {
  float throttle = 0.0f;
  float brake = 0.0f;
  float steerAxis = 0.0f;
  bool left = false;
  bool right = false;
  bool clutch = false;
  bool horn = false;
  float cruiseTargetMs = 0.0f;
  float limiterTargetMs = 0.0f;
};

struct CarSpec {
  std::string id;
  std::string name;
  std::string category;
  std::string group;
  std::string archetype;
  std::string engineTone;
  std::string desc;
  int price = 0;
  bool secretUnlock = false;
  float topSpeedKmh = 192.0f;
  float accelPower = 5.5f;
  float brakePower = 14.5f;
  float gripMult = 1.0f;
  float weatherGripMult = 1.0f;
  float durability = 1.0f;
  float turboLevel = 0.55f;
  float length = 4.6f;
  float width = 1.9f;
  float height = 1.45f;
  uint32_t defaultColor = 0xcbd5e1;
};

struct GameEvent {
  std::string type;
  float value = 0.0f;
  bool flag = false;
  std::string label;
};

struct PlayerState {
  float s = 0.0f;
  float d = 1.85f;
  float speed = 0.0f;
  float accel = 0.0f;
  float yawRel = 0.0f;
  float yawRate = 0.0f;
  float steer = 0.0f;
  float frontWheelAngle = 0.0f;
  float slipAngle = 0.0f;
  float lateralSlip = 0.0f;
  float pitch = 0.0f;
  float roll = 0.0f;
  float heaveY = 0.0f;
  float bankAngle = 0.0f;
  float slipstream = 0.0f;
  float turboBoost = 0.0f;
  float rpm = 820.0f;
  float rpmNorm = 0.12f;
  float damage = 0.0f;
  float distanceMeters = 0.0f;
  float topSpeedKmh = 0.0f;
  float shoulderTime = 0.0f;
  int gear = 1;
  int gearCount = 6;
  int signalMode = 0;
  bool braking = false;
  bool clutchPressed = false;
  bool onShoulder = false;
  bool inExitOrMergeLane = false;
  bool crashed = false;
  bool hitRevLimiter = false;
  bool isEv = false;
  bool isBigRig = false;
  TransmissionMode transMode = TransmissionMode::Auto;
  std::string carId;
  std::string carName;
  std::string engineTone;
  std::string lastCrashReason;
  uint32_t paintHex = 0xcbd5e1;
  float length = 4.6f;
  float width = 1.9f;
  float height = 1.45f;
};

struct NpcVehicle {
  int id = 0;
  std::string archetype;
  float s = 0.0f;
  float d = 1.85f;
  float v = 25.0f;
  float accel = 0.0f;
  float length = 4.5f;
  float width = 1.85f;
  float height = 1.45f;
  float yaw = 0.0f;
  float roll = 0.0f;
  float steerAngle = 0.0f;
  uint32_t colorHex = 0x94a3b8;
  int lane = 2;
  int targetLane = 2;
  int blinkerDir = 0;
  bool braking = false;
  bool isHeavy = false;
  bool wantsExit = false;
  bool isMerging = false;
  bool isPoliceCode3 = false;
  float hazardTimer = 0.0f;
};

struct AudioState {
  float speedMs = 0.0f;
  float rpm = 820.0f;
  float rpmNorm = 0.12f;
  float throttle = 0.0f;
  float turboBoost = 0.0f;
  float lateralSlip = 0.0f;
  float slipstream = 0.0f;
  bool braking = false;
  bool onShoulder = false;
  bool hornActive = false;
  bool inTunnel = false;
  bool inCity = false;
  bool wetRoad = false;
  bool hitRevLimiter = false;
  bool muted = false;
  std::string engineTone = "i4";
};

struct GameSnapshot {
  const PlayerState* player = nullptr;
  const ZoneInfo* zone = nullptr;
  const ExitInfo* exitInfo = nullptr;
  const WeatherPreset* weather = nullptr;
  ScreenMode screen = ScreenMode::Calculator;
  CameraMode camera = CameraMode::Chase;
  double bank = 0.0;
  float streakMult = 1.0f;
  int citiesVisited = 0;
  int cleanPasses = 0;
  float radarLimitKmh = 110.0f;
  float radarDistM = 999.0f;
  bool radarNearby = false;
  std::string toastText;
  std::string bonusText;
  std::string calcDisplay;
  std::string calcHistory;
  int fps = 60;
  bool steamConnected = false;
  std::string steamUserName = "Offline Driver";
  int selectedGarageIdx = 0;
  std::vector<CarSpec> garageCars;
  std::vector<bool> garageOwned;
  int activeCarIdx = 0;
};

} // namespace hw
