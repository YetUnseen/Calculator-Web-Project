#pragma once

#include "types.h"
#include "world.h"

#include <cstdint>
#include <string>
#include <vector>

namespace hw {

class TrafficSim {
 public:
  struct Stats {
    int spawned = 0;
    int despawned = 0;
    int ttcAborts = 0;
    int cooperativeYields = 0;
    int moveOvers = 0;
    int exitsTaken = 0;
    int onRampMerges = 0;
  };

  explicit TrafficSim(int targetCount = 24);

  void reset(float playerS, int playerLane, const WeatherPreset& weather);

  void step(float dt,
            const PlayerState& player,
            const HighwayWorld& world,
            const WeatherPreset& weather,
            bool hornActive,
            bool highBeamsActive,
            int playerSignalMode);

  void onPlayerCollision(int npcIndex, float impactSpeedMs, float pushLateral);

  bool isNpcHitCooldown(int npcIndex) const;

  const std::vector<NpcVehicle>& vehicles() const;
  std::vector<NpcVehicle>& mutableVehicles();
  const Stats& stats() const;

 private:
  enum class LaneState { Keep, Signaling, Changing, Exiting, Merging };
  enum class Personality { Calm, Commuter, Brisk, Spirited, Heavy };

  struct NpcInternal {
    Personality personality = Personality::Commuter;
    float preferredLane = 2.0f;
    float laneOffsetBias = 0.0f;
    float desiredSpeed = 28.0f;
    float timeHeadway = 1.5f;
    float minGap = 6.8f;
    float maxAccel = 1.6f;
    float comfortDecel = 2.7f;
    float politeness = 0.44f;
    float lcThreshold = 0.48f;
    float decisionTimer = 0.5f;
    float laneChangeCooldown = 6.0f;
    float passingBoostTimer = 0.0f;

    LaneState laneState = LaneState::Keep;
    float signalTimer = 0.0f;
    float startD = 1.85f;
    float targetD = 1.85f;
    float changeElapsed = 0.0f;
    float changeDuration = 2.8f;

    bool hasExited = false;
    float exitedExitS = 0.0f;
    int exitCountedSlot = -1;
    bool hasMergeEnd = false;
    float mergeEndS = 0.0f;
    float mergeCenterD = 9.25f;
    bool mergeCounted = false;

    float coopYieldTimer = 0.0f;
    float coopYieldCooldown = 0.0f;
    float courtesyFlashTimer = 0.0f;
    float emergencyYieldTimer = 0.0f;
    std::string movedOverKey;

    float bumpLatVel = 0.0f;
    float collisionTimer = 0.0f;
    float hitCooldown = 0.0f;
    float hornUrgencyTimer = 0.0f;
    bool hornYielding = false;
    float glareAccum = 0.0f;
    float glareFlashTimer = 0.0f;
    float glareCooldown = 0.0f;
  };

  struct WeatherMod {
    float speedScale = 1.0f;
    float headwayScale = 1.0f;
    float accelScale = 1.0f;
    float decelScale = 1.0f;
    float lcScale = 1.0f;
    float latGripScale = 1.0f;
  };

  struct LaneActor {
    int id = 0;
    int npcIndex = -1;  // -1 means player
    bool isPlayer = false;
    float s = 0.0f;
    float d = 0.0f;
    float v = 0.0f;
    float accel = 0.0f;
    float length = 4.5f;
    bool braking = false;
  };

  struct Neighbors {
    const LaneActor* leader = nullptr;
    const LaneActor* leader2 = nullptr;
    const LaneActor* follower = nullptr;
    bool hasGapAhead = false;
    bool hasGapAhead2 = false;
    bool hasGapBehind = false;
    float gapAhead = 0.0f;
    float gapAhead2 = 0.0f;
    float gapBehind = 0.0f;
  };

  int targetCount_ = 24;
  uint32_t rngState_ = 190311u;
  int nextId_ = 1;
  float simTime_ = 0.0f;

  std::vector<NpcVehicle> vehicles_;
  std::vector<NpcInternal> internals_;
  std::vector<LaneActor> laneBuckets_[4];
  Stats stats_{};

  float nextRand();
  static WeatherMod getWeatherMod(const WeatherPreset& weather);

  std::string pickArchetypeForLane(int lane, bool isCity);
  Personality pickPersonality(const std::string& typeKey);
  int createNPC(float s, int lane, bool hasInitialSpeed, float initialSpeedMs, const std::string& forcedType, const HighwayWorld& world);
  int createNPCDefault(float s, int lane, bool hasInitialSpeed, float initialSpeedMs, const std::string& forcedType);
  void removeNPCAt(size_t index);

  int trySpawnAt(float s, int lane, float playerS, bool ignoreSpeedMatch, float weatherSpeedScale, const HighwayWorld* world);
  int trySpawnMergeNPC(const ExitInfo& exitInfo, float playerS, float weatherSpeedScale);

  float getCityLaneDesiredMs(int npcIdx, const ZoneInfo& zi) const;
  static float computeIDMAccel(float v, float desiredSpeed, float timeHeadway, float minGap, float maxAccel, float comfortDecel, bool hasGap, float gap, float leaderV);

  void rebuildLaneBuckets(const PlayerState* player);
  Neighbors findNeighborsInLane(int lane, float s, float length, int selfId) const;
  bool findSlipLaneLeader(int selfIdx, float& outGapAhead, const NpcVehicle*& outLeader) const;
  float computeTargetLaneMinTTC(int npcIdx, int targetLane, const PlayerState* player) const;
  bool hasReservationConflict(int targetLane, float s, float selfLength, int selfId) const;

  bool evaluateLaneChange(int npcIdx, int targetLane, float aSelfCurr, const WeatherMod& wMod, const PlayerState& player, float exitBiasRight, float& outScore) const;
  bool isTargetLaneSafeToEnter(int npcIdx, const WeatherMod& wMod, const PlayerState& player, bool& outTtcSurge) const;
  bool isYieldLaneSafe(int npcIdx, int targetLane, const WeatherMod& wMod, const PlayerState& player) const;
  void abortLaneChangeTTC(int npcIdx);

  void applyPlayerSignalYield(const PlayerState& player, int playerSignalMode);
  void applyCode3Priority();
  void triggerHornYield(const PlayerState& player, float maxRange);
};

}  // namespace hw
