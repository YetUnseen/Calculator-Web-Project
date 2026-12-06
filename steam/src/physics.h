#pragma once

#include "traffic.h"
#include "types.h"
#include "world.h"

#include <string>
#include <unordered_map>
#include <vector>

namespace hw {

class PlayerPhysics {
 public:
  PlayerPhysics();

  void reset(const CarSpec& spec, TransmissionMode transMode);
  void applyCarSpec(const CarSpec& spec);
  void setTransmissionMode(TransmissionMode mode);

  void shiftUp(std::vector<GameEvent>& outEvents);
  void shiftDown(std::vector<GameEvent>& outEvents);
  void setSignalMode(int mode);

  void step(float dt,
            const InputState& input,
            const HighwayWorld& world,
            TrafficSim* traffic,
            const WeatherPreset& weather,
            std::vector<GameEvent>& outEvents);

  const PlayerState& state() const;
  PlayerState& mutableState();
  std::string getGearDisplay() const;

 private:
  struct PassTrack {
    bool candidate = false;
    bool passedByPlayer = false;
    float minPassDd = 99.0f;
    float passRelKmh = 0.0f;
  };

  PlayerState state_{};

  float maxSpeedMs_ = 192.0f / 3.6f;
  float accelPower_ = 5.5f;
  float brakePower_ = 14.5f;
  float brakeWeatherBonus_ = 1.0f;
  float gripMult_ = 1.0f;
  float weatherGripMult_ = 1.0f;
  float shiftTimeMult_ = 1.0f;
  float damageResist_ = 1.0f;
  float turboLevel_ = 0.55f;
  float turboSpoolMult_ = 1.0f;
  float rollStiffness_ = 1.0f;
  float steerResponseMult_ = 1.0f;
  float highRpmBoost_ = 1.0f;
  int exhaustLevel_ = 0;

  float elapsedSeconds_ = 0.0f;
  float heaveVel_ = 0.0f;
  bool prevShoulder_ = false;

  float shiftTimer_ = 0.0f;
  float shiftCutTimer_ = 0.0f;
  float shiftKickTimer_ = 0.0f;
  float shiftKickMag_ = 0.0f;
  int shiftDir_ = 0;
  bool pendingSitBack_ = false;
  bool pendingClutchBite_ = false;
  bool prevClutch_ = false;
  float reverseHoldTimer_ = 0.0f;
  float rpmBlipTimer_ = 0.0f;
  float shiftPitchSpring_ = 0.0f;
  float shiftPitchVel_ = 0.0f;

  float prevThrottle_ = 0.0f;
  float lastThrottle_ = 0.0f;
  float bovCooldown_ = 0.0f;
  float backfireCooldown_ = 0.0f;
  float recentSlipstream_ = 0.0f;
  float barrierCooldown_ = 0.0f;
  float needleCooldown_ = 0.0f;

  int lastRadarHitSlot_ = -1;
  int lastHazardHitSlot_ = -1;

  std::unordered_map<int, PassTrack> passTracks_;

  float getGearTopSpeedMs(int gear) const;
  void triggerShift(int fromGear, int toGear, float throttle, bool withClutch, std::vector<GameEvent>& outEvents);
  void maybeEmitBackfire(std::vector<GameEvent>& outEvents, float baseIntensity);
  float updateTransmission(float throttle, float brake, bool clutch, float dt, std::vector<GameEvent>& outEvents);
  bool resolveStaticObstacle(float obsS,
                             float obsD,
                             float obsL,
                             float obsW,
                             const char* crashReason,
                             const HighwayWorld& world,
                             std::vector<GameEvent>& outEvents);
};

}  // namespace hw
