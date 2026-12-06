#include "traffic.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace hw {

namespace {

constexpr float kKmhToMs = 1.0f / 3.6f;
constexpr float kExitLaneCenterD = 9.25f;

struct ArchSpec {
  const char* id;
  float length;
  float width;
  float height;
  float minSpeedKmh;
  float maxSpeedKmh;
  bool isHeavy;
};

constexpr ArchSpec kArchetypes[] = {
    {"hatchback", 4.10f, 1.78f, 1.46f, 82.0f, 118.0f, false},
    {"sedan", 4.65f, 1.84f, 1.44f, 88.0f, 132.0f, false},
    {"wagon", 4.78f, 1.86f, 1.48f, 90.0f, 134.0f, false},
    {"suv", 4.82f, 1.94f, 1.72f, 86.0f, 128.0f, false},
    {"coupe", 4.55f, 1.88f, 1.34f, 102.0f, 142.0f, false},
    {"pickup", 5.38f, 2.00f, 1.82f, 78.0f, 112.0f, false},
    {"van", 6.35f, 2.16f, 2.52f, 74.0f, 98.0f, true},
    {"taxi", 4.66f, 1.84f, 1.46f, 86.0f, 122.0f, false},
    {"semi", 12.20f, 2.42f, 3.45f, 68.0f, 90.0f, true},
    {"bus", 11.40f, 2.45f, 3.30f, 72.0f, 94.0f, true},
    {"police", 4.74f, 1.88f, 1.48f, 98.0f, 132.0f, false},
    {"ev_hyper", 4.92f, 1.98f, 1.28f, 108.0f, 152.0f, false},
    {"drift_coupe", 4.54f, 1.96f, 1.30f, 104.0f, 146.0f, false},
};

const ArchSpec& findArchetype(const std::string& id) {
  for (const auto& a : kArchetypes) {
    if (id == a.id) return a;
  }
  return kArchetypes[1];  // sedan
}

constexpr uint32_t kEverydayPalette[] = {
    0xf1f5f9, 0xcbd5e1, 0x64748b, 0x334155, 0x1e293b, 0x1d4ed8,
    0x1e3a5f, 0x991b1b, 0x14532d, 0x78350f, 0x0f766e, 0x475569};
constexpr uint32_t kVanPalette[] = {0xf8fafc, 0xe2e8f0, 0xfef3c7, 0xdbeafe, 0x475569};
constexpr uint32_t kSemiPalette[] = {0xf8fafc, 0xe2e8f0, 0xdbeafe, 0xcbd5e1, 0xf1f5f9};
constexpr uint32_t kBusPalette[] = {0xf8fafc, 0x1e3a8a, 0x0f766e, 0x475569, 0x7c2d12};

constexpr float kLaneSpeedBandsKmh[4][2] = {
    {118.0f, 138.0f},
    {104.0f, 122.0f},
    {88.0f, 108.0f},
    {72.0f, 92.0f},
};

float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

}  // namespace

TrafficSim::TrafficSim(int targetCount)
    : targetCount_(std::max(0, targetCount)) {}

float TrafficSim::nextRand() {
  rngState_ = rngState_ * 1664525u + 1013904223u;
  return static_cast<float>(rngState_) / 4294967296.0f;
}

TrafficSim::WeatherMod TrafficSim::getWeatherMod(const WeatherPreset& weather) {
  if (weather.snowy || weather.id == WeatherId::Snow) {
    return {0.76f, 1.42f, 0.70f, 0.72f, 1.38f, 0.68f};
  }
  if (weather.wetRoad || weather.id == WeatherId::Rain || weather.id == WeatherId::NightRain) {
    return {0.88f, 1.22f, 0.85f, 0.85f, 1.15f, 0.85f};
  }
  return {1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f};
}

std::string TrafficSim::pickArchetypeForLane(int lane, bool isCity) {
  const float r = nextRand();
  if (isCity) {
    if (lane == 3) {
      if (r < 0.24f) return "taxi";
      if (r < 0.42f) return "bus";
      if (r < 0.58f) return "van";
      if (r < 0.76f) return "hatchback";
      if (r < 0.90f) return "sedan";
      return "suv";
    }
    if (lane == 2) {
      if (r < 0.24f) return "taxi";
      if (r < 0.36f) return "bus";
      if (r < 0.54f) return "hatchback";
      if (r < 0.74f) return "sedan";
      if (r < 0.88f) return "suv";
      if (r < 0.96f) return "van";
      return "police";
    }
    if (lane == 1) {
      if (r < 0.20f) return "taxi";
      if (r < 0.40f) return "sedan";
      if (r < 0.58f) return "hatchback";
      if (r < 0.74f) return "suv";
      if (r < 0.86f) return "coupe";
      if (r < 0.91f) return "ev_hyper";
      if (r < 0.95f) return "drift_coupe";
      return "police";
    }
    if (r < 0.16f) return "taxi";
    if (r < 0.40f) return "sedan";
    if (r < 0.58f) return "coupe";
    if (r < 0.72f) return "suv";
    if (r < 0.82f) return "hatchback";
    if (r < 0.89f) return "ev_hyper";
    if (r < 0.95f) return "drift_coupe";
    return "police";
  }

  if (lane == 3) {
    if (r < 0.18f) return "semi";
    if (r < 0.26f) return "bus";
    if (r < 0.40f) return "van";
    if (r < 0.56f) return "pickup";
    if (r < 0.74f) return "hatchback";
    if (r < 0.84f) return "wagon";
    if (r < 0.92f) return "taxi";
    return "suv";
  }
  if (lane == 2) {
    if (r < 0.05f) return "semi";
    if (r < 0.09f) return "bus";
    if (r < 0.15f) return "van";
    if (r < 0.25f) return "pickup";
    if (r < 0.42f) return "hatchback";
    if (r < 0.66f) return "sedan";
    if (r < 0.78f) return "wagon";
    if (r < 0.90f) return "suv";
    return "taxi";
  }
  if (lane == 1) {
    if (r < 0.03f) return "police";
    if (r < 0.09f) return "pickup";
    if (r < 0.21f) return "hatchback";
    if (r < 0.50f) return "sedan";
    if (r < 0.65f) return "wagon";
    if (r < 0.82f) return "suv";
    if (r < 0.88f) return "taxi";
    if (r < 0.92f) return "ev_hyper";
    if (r < 0.95f) return "drift_coupe";
    return "coupe";
  }
  if (r < 0.04f) return "police";
  if (r < 0.34f) return "coupe";
  if (r < 0.66f) return "sedan";
  if (r < 0.80f) return "wagon";
  if (r < 0.86f) return "ev_hyper";
  if (r < 0.91f) return "drift_coupe";
  return "suv";
}

TrafficSim::Personality TrafficSim::pickPersonality(const std::string& typeKey) {
  if (typeKey == "semi" || typeKey == "bus" || typeKey == "van") {
    return Personality::Heavy;
  }
  if (typeKey == "coupe" || typeKey == "police" || typeKey == "ev_hyper" || typeKey == "drift_coupe") {
    const float r = nextRand();
    if (r < 0.32f) return Personality::Spirited;
    return (r < 0.78f) ? Personality::Brisk : Personality::Commuter;
  }
  const float r = nextRand();
  if (r < 0.24f) return Personality::Calm;
  if (r < 0.66f) return Personality::Commuter;
  if (r < 0.88f) return Personality::Brisk;
  return (typeKey == "sedan" || typeKey == "suv" || typeKey == "wagon") ? Personality::Spirited
                                                                       : Personality::Brisk;
}

int TrafficSim::createNPCDefault(float s, int lane, bool hasInitialSpeed, float initialSpeedMs, const std::string& forcedType) {
  HighwayWorld dummy;
  return createNPC(s, lane, hasInitialSpeed, initialSpeedMs, forcedType, dummy);
}

int TrafficSim::createNPC(float s,
                          int lane,
                          bool hasInitialSpeed,
                          float initialSpeedMs,
                          const std::string& forcedType,
                          const HighwayWorld& world) {
  const int safeLane = std::clamp(lane, 0, 3);
  const ZoneInfo zi = world.getZoneInfo(s);
  const bool isCity = (zi.zone == ZoneKind::City);

  const std::string typeKey = forcedType.empty() ? pickArchetypeForLane(safeLane, isCity) : forcedType;
  const ArchSpec& spec = findArchetype(typeKey);
  const Personality p = pickPersonality(typeKey);

  struct PProfile {
    float speedBiasKmh;
    float headway;
    float minGap;
    float accelScale;
    float decel;
    float politeness;
    float lcThreshold;
  };
  static constexpr PProfile kProfiles[5] = {
      {-4.0f, 1.75f, 7.8f, 0.88f, 2.3f, 0.56f, 0.58f},  // Calm
      {0.0f, 1.50f, 6.8f, 1.00f, 2.7f, 0.44f, 0.48f},   // Commuter
      {6.0f, 1.32f, 6.0f, 1.15f, 3.1f, 0.34f, 0.42f},   // Brisk
      {11.0f, 1.18f, 5.4f, 1.28f, 3.4f, 0.24f, 0.32f},  // Spirited
      {-2.0f, 2.05f, 9.5f, 0.68f, 2.1f, 0.65f, 0.66f},  // Heavy
  };
  const PProfile& prof = kProfiles[static_cast<int>(p)];

  const float specMin = spec.minSpeedKmh > 0.0f ? spec.minSpeedKmh : 76.0f;
  const float specMax = spec.maxSpeedKmh > 0.0f ? std::min(spec.maxSpeedKmh, 152.0f) : 142.0f;
  const float randBandKmh = kLaneSpeedBandsKmh[safeLane][0] +
                            nextRand() * (kLaneSpeedBandsKmh[safeLane][1] - kLaneSpeedBandsKmh[safeLane][0]);
  const float clampedKmh = clampf(randBandKmh + prof.speedBiasKmh + (nextRand() - 0.5f) * 5.0f, specMin, specMax);
  const float desiredSpeed = clampedKmh * kKmhToMs;
  const float laneOffsetBias = (nextRand() - 0.5f) * 0.20f;

  int preferredLane = safeLane;
  if (typeKey == "semi" || typeKey == "bus") {
    preferredLane = 3;
  } else if (typeKey == "van" || typeKey == "pickup") {
    preferredLane = (nextRand() < 0.78f) ? 3 : 2;
  } else if (typeKey == "coupe" || typeKey == "police" || typeKey == "ev_hyper" || typeKey == "drift_coupe") {
    preferredLane = (nextRand() < 0.55f) ? 1 : 2;
  } else {
    preferredLane = std::clamp(safeLane + (nextRand() < 0.38f ? 1 : 0), 1, 3);
  }

  const float baseAccel = (typeKey == "coupe" || typeKey == "ev_hyper" || typeKey == "drift_coupe")
                              ? 2.25f
                              : (typeKey == "semi")
                                    ? 0.92f
                                    : (typeKey == "bus")
                                          ? 1.05f
                                          : (typeKey == "van") ? 1.25f : 1.55f;

  const bool code3Active = (typeKey == "police" && safeLane == 0 && nextRand() < 0.65f);

  uint32_t col = 0x94a3b8;
  if (typeKey == "taxi") col = 0xfacc15;
  else if (typeKey == "police") col = 0x111827;
  else if (typeKey == "van") col = kVanPalette[static_cast<int>(nextRand() * 5.0f) % 5];
  else if (typeKey == "semi") col = kSemiPalette[static_cast<int>(nextRand() * 5.0f) % 5];
  else if (typeKey == "bus") col = kBusPalette[static_cast<int>(nextRand() * 5.0f) % 5];
  else col = kEverydayPalette[static_cast<int>(nextRand() * 12.0f) % 12];

  NpcVehicle npc;
  npc.id = nextId_++;
  npc.archetype = typeKey;
  npc.s = s;
  npc.d = HighwayWorld::LANE_CENTERS[safeLane] + laneOffsetBias;
  npc.v = hasInitialSpeed ? initialSpeedMs : desiredSpeed;
  npc.accel = 0.0f;
  npc.length = spec.length;
  npc.width = spec.width;
  npc.height = spec.height;
  npc.colorHex = col;
  npc.lane = safeLane;
  npc.targetLane = safeLane;
  npc.isHeavy = spec.isHeavy;
  npc.wantsExit = (!isCity && !code3Active && nextRand() < 0.22f);
  npc.isMerging = false;
  npc.isPoliceCode3 = code3Active;

  NpcInternal st;
  st.personality = p;
  st.preferredLane = static_cast<float>(preferredLane);
  st.laneOffsetBias = laneOffsetBias;
  st.desiredSpeed = code3Active ? std::max(desiredSpeed, 134.0f * kKmhToMs) : desiredSpeed;
  st.timeHeadway = prof.headway + (nextRand() - 0.5f) * 0.25f;
  st.minGap = prof.minGap + (nextRand() - 0.5f) * 1.4f;
  st.maxAccel = baseAccel * prof.accelScale + nextRand() * 0.25f;
  st.comfortDecel = prof.decel + (nextRand() - 0.5f) * 0.4f;
  st.politeness = prof.politeness + (nextRand() - 0.5f) * 0.10f;
  st.lcThreshold = prof.lcThreshold + (nextRand() - 0.5f) * 0.10f;
  st.decisionTimer = 0.25f + nextRand() * 0.85f;
  st.laneChangeCooldown =
      (p == Personality::Spirited) ? (3.5f + nextRand() * 5.5f) : (5.0f + nextRand() * 10.0f);
  st.startD = npc.d;
  st.targetD = npc.d;

  const int idx = static_cast<int>(vehicles_.size());
  vehicles_.push_back(npc);
  internals_.push_back(st);

  if (isCity && !hasInitialSpeed) {
    vehicles_[idx].v = getCityLaneDesiredMs(idx, zi);
  }
  stats_.spawned++;
  return idx;
}

void TrafficSim::removeNPCAt(size_t index) {
  if (index >= vehicles_.size()) return;
  vehicles_.erase(vehicles_.begin() + static_cast<std::ptrdiff_t>(index));
  internals_.erase(internals_.begin() + static_cast<std::ptrdiff_t>(index));
  stats_.despawned++;
}

void TrafficSim::reset(float playerS, int playerLane, const WeatherPreset& weather) {
  vehicles_.clear();
  internals_.clear();
  simTime_ = 0.0f;
  nextId_ = 1;
  rngState_ = 190311u;
  stats_ = Stats{};

  const float speedScale = getWeatherMod(weather).speedScale;
  const int initialTarget = std::min(targetCount_, 17);
  int attempts = 0;
  while (static_cast<int>(vehicles_.size()) < initialTarget && attempts < 160) {
    ++attempts;
    const int lane = static_cast<int>(nextRand() * 4.0f) % 4;
    const float minAhead = (lane == playerLane) ? 115.0f : 48.0f;
    const float s = playerS + minAhead + nextRand() * 425.0f;
    trySpawnAt(s, lane, playerS, true, speedScale, nullptr);
  }
}

int TrafficSim::trySpawnAt(float s,
                           int lane,
                           float playerS,
                           bool ignoreSpeedMatch,
                           float weatherSpeedScale,
                           const HighwayWorld* world) {
  const bool isCity = world ? (world->getZoneInfo(s).zone == ZoneKind::City) : false;
  const std::string typeKey = pickArchetypeForLane(lane, isCity);
  const ArchSpec& spec = findArchetype(typeKey);
  const float halfNewL = spec.length * 0.5f;

  int lanesOccupiedInSlice = 0;
  bool laneOccupiedMask[4] = {false, false, false, false};
  int nearestAheadIdx = -1;
  float nearestAheadDist = std::numeric_limits<float>::infinity();

  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& other = vehicles_[i];
    const auto& otherInt = internals_[i];
    const float absDs = std::abs(other.s - s);
    const float halfSum = other.length * 0.5f + halfNewL;

    if (absDs < halfSum + 22.0f) {
      if (other.lane >= 0 && other.lane < 4 && !laneOccupiedMask[other.lane]) {
        laneOccupiedMask[other.lane] = true;
        lanesOccupiedInSlice++;
      }
      if (otherInt.laneState != LaneState::Keep &&
          other.targetLane >= 0 && other.targetLane < 4 &&
          !laneOccupiedMask[other.targetLane]) {
        laneOccupiedMask[other.targetLane] = true;
        lanesOccupiedInSlice++;
      }
    }

    const bool inSameLane =
        (other.lane == lane) || (otherInt.laneState != LaneState::Keep && other.targetLane == lane);
    if (inSameLane) {
      if (absDs < halfSum + 38.0f) return -1;
      if (other.s > s && other.s - s < nearestAheadDist) {
        nearestAheadDist = other.s - s;
        nearestAheadIdx = static_cast<int>(i);
      }
    }
  }

  if (lanesOccupiedInSlice >= 3 && !laneOccupiedMask[lane]) {
    return -1;
  }
  if (std::abs(s - playerS) < halfNewL + 52.0f) return -1;

  const int idx = world
                      ? createNPC(s, lane, false, 0.0f, typeKey, *world)
                      : createNPCDefault(s, lane, false, 0.0f, typeKey);
  if (isCity && world) {
    vehicles_[idx].v = std::min(vehicles_[idx].v, getCityLaneDesiredMs(idx, world->getZoneInfo(s)) * weatherSpeedScale);
  } else {
    vehicles_[idx].v = internals_[idx].desiredSpeed * weatherSpeedScale;
  }
  if (nearestAheadIdx >= 0 && nearestAheadDist < (ignoreSpeedMatch ? 85.0f : 95.0f)) {
    vehicles_[idx].v = std::min(vehicles_[idx].v, vehicles_[nearestAheadIdx].v);
  }
  return idx;
}

int TrafficSim::trySpawnMergeNPC(const ExitInfo& exitInfo, float playerS, float weatherSpeedScale) {
  if (!exitInfo.inMergeWindow) return -1;
  const float baseExitS = exitInfo.mergeExitS;
  if (baseExitS <= 0.0f) return -1;
  const float mergeCenterD = exitInfo.mergeLaneCenterD > 0.0f ? exitInfo.mergeLaneCenterD : kExitLaneCenterD;
  const float mergeStartS = baseExitS + 185.0f;
  const float mergeEndS = baseExitS + 420.0f;
  const float minS = std::max(mergeStartS, playerS + 45.0f);
  const float maxS = std::min(baseExitS + 350.0f, playerS + 360.0f);
  if (minS >= maxS) return -1;

  const float spawnS = minS + nextRand() * (maxS - minS);
  if (std::abs(spawnS - playerS) < 42.0f) return -1;

  int activeMergeCount = 0;
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    if (internals_[i].laneState == LaneState::Merging) activeMergeCount++;
    if (vehicles_[i].d > 7.0f && std::abs(vehicles_[i].s - spawnS) < 42.0f) return -1;
  }
  if (activeMergeCount >= 2) return -1;

  const float r = nextRand();
  const std::string typeKey = (r < 0.34f) ? "sedan" : (r < 0.62f) ? "hatchback" : (r < 0.82f) ? "suv" : "pickup";
  const float mergeV = (66.0f + nextRand() * 5.0f) * kKmhToMs * weatherSpeedScale;

  const int idx = createNPCDefault(spawnS, 3, true, mergeV, typeKey);
  auto& npc = vehicles_[idx];
  auto& st = internals_[idx];
  npc.wantsExit = false;
  npc.d = mergeCenterD;
  npc.isMerging = true;
  npc.targetLane = 3;
  npc.blinkerDir = -1;
  st.laneState = LaneState::Merging;
  st.hasMergeEnd = true;
  st.mergeEndS = mergeEndS;
  st.mergeCenterD = mergeCenterD;
  st.desiredSpeed = clampf(st.desiredSpeed, 80.0f * kKmhToMs, 96.0f * kKmhToMs);
  return idx;
}

float TrafficSim::getCityLaneDesiredMs(int npcIdx, const ZoneInfo& zi) const {
  const auto& npc = vehicles_[npcIdx];
  const auto& st = internals_[npcIdx];
  const float cityLimit = (zi.city != nullptr) ? zi.city->speedLimitKmh : 78.0f;
  static constexpr float kLaneScale[4] = {1.03f, 0.95f, 0.86f, 0.78f};
  const float ls = kLaneScale[std::clamp(npc.lane, 0, 3)];
  float pBias = 0.98f;
  if (st.personality == Personality::Spirited) pBias = 1.06f;
  else if (st.personality == Personality::Brisk) pBias = 1.02f;
  else if (st.personality == Personality::Calm) pBias = 0.94f;
  else if (st.personality == Personality::Heavy) pBias = 0.92f;

  float targetKmh = clampf(cityLimit * ls * pBias, 54.0f, std::max(85.0f, cityLimit + 5.0f));
  const float crossMod = std::fmod(std::fmod(npc.s, 280.0f) + 280.0f, 280.0f);
  if (crossMod < 24.0f || crossMod > 256.0f) {
    targetKmh *= 0.86f;
  }
  return targetKmh * kKmhToMs;
}

float TrafficSim::computeIDMAccel(float v,
                                  float desiredSpeed,
                                  float timeHeadway,
                                  float minGap,
                                  float maxAccel,
                                  float comfortDecel,
                                  bool hasGap,
                                  float gap,
                                  float leaderV) {
  const float vRatio = std::pow(std::max(0.0f, v) / std::max(desiredSpeed, 1.0f), 4.0f);
  if (!hasGap || gap > 220.0f) {
    return clampf(maxAccel * (1.0f - vRatio), -4.5f, maxAccel * 1.15f);
  }
  const float effGap = std::max(0.35f, gap);
  const float dv = v - leaderV;
  const float sStar =
      minGap + std::max(0.0f, v * timeHeadway + (v * dv) / (2.0f * std::sqrt(std::max(0.01f, maxAccel * comfortDecel))));
  const float ratio = sStar / effGap;
  return clampf(maxAccel * (1.0f - vRatio - ratio * ratio), -8.8f, maxAccel * 1.15f);
}

void TrafficSim::rebuildLaneBuckets(const PlayerState* player) {
  for (int l = 0; l < 4; ++l) {
    laneBuckets_[l].clear();
  }

  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& v = vehicles_[i];
    const auto& st = internals_[i];
    if (st.laneState == LaneState::Merging) continue;
    if (st.laneState == LaneState::Exiting && v.d > 7.45f) continue;

    LaneActor actor;
    actor.id = v.id;
    actor.npcIndex = static_cast<int>(i);
    actor.isPlayer = false;
    actor.s = v.s;
    actor.d = v.d;
    actor.v = v.v;
    actor.accel = v.accel;
    actor.length = v.length;
    actor.braking = v.braking;

    if (v.lane >= 0 && v.lane < 4) {
      laneBuckets_[v.lane].push_back(actor);
    }
    if (st.laneState != LaneState::Keep && st.laneState != LaneState::Exiting &&
        v.targetLane != v.lane && v.targetLane >= 0 && v.targetLane < 4) {
      laneBuckets_[v.targetLane].push_back(actor);
    }
  }

  if (player) {
    LaneActor pActor;
    pActor.id = -1;
    pActor.npcIndex = -1;
    pActor.isPlayer = true;
    pActor.s = player->s;
    pActor.d = player->d;
    pActor.v = std::max(0.0f, player->speed);
    pActor.accel = player->accel;
    pActor.length = player->length;
    pActor.braking = (player->braking || player->accel < -1.2f);
    for (int l = 0; l < 4; ++l) {
      if (std::abs(player->d - HighwayWorld::LANE_CENTERS[l]) < 2.38f) {
        laneBuckets_[l].push_back(pActor);
      }
    }
  }

  for (int l = 0; l < 4; ++l) {
    std::sort(laneBuckets_[l].begin(), laneBuckets_[l].end(),
              [](const LaneActor& a, const LaneActor& b) { return a.s < b.s; });
  }
}

TrafficSim::Neighbors TrafficSim::findNeighborsInLane(int lane, float s, float length, int selfId) const {
  Neighbors out;
  if (lane < 0 || lane > 3) return out;
  const auto& list = laneBuckets_[lane];
  for (const auto& item : list) {
    if (item.id == selfId) continue;
    if (item.s >= s) {
      if (!out.leader) {
        out.leader = &item;
      } else {
        out.leader2 = &item;
        break;
      }
    } else {
      out.follower = &item;
    }
  }
  const float halfSelf = length * 0.5f;
  if (out.leader) {
    out.hasGapAhead = true;
    out.gapAhead = out.leader->s - out.leader->length * 0.5f - (s + halfSelf);
  }
  if (out.leader2) {
    out.hasGapAhead2 = true;
    out.gapAhead2 = out.leader2->s - out.leader2->length * 0.5f - (s + halfSelf);
  }
  if (out.follower) {
    out.hasGapBehind = true;
    out.gapBehind = s - halfSelf - (out.follower->s + out.follower->length * 0.5f);
  }
  return out;
}

bool TrafficSim::findSlipLaneLeader(int selfIdx, float& outGapAhead, const NpcVehicle*& outLeader) const {
  const auto& npc = vehicles_[selfIdx];
  const float halfSelf = npc.length * 0.5f;
  float bestGap = std::numeric_limits<float>::infinity();
  const NpcVehicle* best = nullptr;
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    if (static_cast<int>(i) == selfIdx) continue;
    const auto& other = vehicles_[i];
    if (other.d <= 7.25f) continue;
    if (other.s > npc.s) {
      const float gap = other.s - other.length * 0.5f - (npc.s + halfSelf);
      if (gap < bestGap) {
        bestGap = gap;
        best = &other;
      }
    }
  }
  outLeader = best;
  outGapAhead = best ? bestGap : 0.0f;
  return best != nullptr;
}

float TrafficSim::computeTargetLaneMinTTC(int npcIdx, int targetLane, const PlayerState* player) const {
  if (targetLane < 0 || targetLane > 3) return std::numeric_limits<float>::infinity();
  const auto& npc = vehicles_[npcIdx];
  const float halfSelf = npc.length * 0.5f;
  float minTTC = std::numeric_limits<float>::infinity();
  bool seenPlayer = false;

  auto evalRear = [&](float itemS, float itemV, float itemLength) {
    const float halfOther = itemLength * 0.5f;
    if (itemS <= npc.s + halfSelf + halfOther) {
      const float gapBehind = npc.s - halfSelf - (itemS + halfOther);
      if (gapBehind <= 0.0f) {
        if (itemS <= npc.s + 0.5f) minTTC = 0.0f;
        return;
      }
      const float closingSpeed = itemV - npc.v;
      if (closingSpeed > 0.5f) {
        const float ttc = gapBehind / closingSpeed;
        if (ttc < minTTC) minTTC = ttc;
      }
    }
  };

  for (const auto& item : laneBuckets_[targetLane]) {
    if (item.id == npc.id) continue;
    if (item.isPlayer) seenPlayer = true;
    evalRear(item.s, item.v, item.length);
  }

  if (player && !seenPlayer &&
      std::abs(player->d - HighwayWorld::LANE_CENTERS[targetLane]) < 2.55f) {
    evalRear(player->s, std::max(0.0f, player->speed), player->length);
  }

  return minTTC;
}

bool TrafficSim::hasReservationConflict(int targetLane, float s, float selfLength, int selfId) const {
  const float halfL = selfLength * 0.5f;
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& other = vehicles_[i];
    const auto& st = internals_[i];
    if (other.id == selfId) continue;
    if (st.laneState != LaneState::Keep &&
        st.laneState != LaneState::Merging &&
        st.laneState != LaneState::Exiting &&
        other.targetLane == targetLane) {
      if (std::abs(other.s - s) < halfL + other.length * 0.5f + 22.0f) return true;
    }
  }
  return false;
}

bool TrafficSim::evaluateLaneChange(int npcIdx,
                                      int targetLane,
                                      float aSelfCurr,
                                      const WeatherMod& wMod,
                                      const PlayerState& player,
                                      float exitBiasRight,
                                      float& outScore) const {
  if (targetLane < 0 || targetLane > 3) return false;
  const auto& npc = vehicles_[npcIdx];
  const auto& st = internals_[npcIdx];
  if (hasReservationConflict(targetLane, npc.s, npc.length, npc.id)) return false;

  if (npc.isHeavy && targetLane == 0) return false;
  if ((npc.archetype == "semi" || npc.archetype == "bus") && targetLane == 1) return false;

  const auto nb = findNeighborsInLane(targetLane, npc.s, npc.length, npc.id);
  const float minFrontGap = std::max(12.5f, npc.v * 0.95f * wMod.headwayScale);
  if (nb.hasGapAhead && nb.gapAhead < minFrontGap) return false;

  const float minRearTTC = computeTargetLaneMinTTC(npcIdx, targetLane, &player);
  if (minRearTTC < 4.2f) return false;

  if (nb.follower) {
    const float minRearGap = std::max(14.0f, nb.follower->v * 0.95f * wMod.headwayScale);
    if (nb.gapBehind < minRearGap) return false;
    if (nb.follower->v > npc.v) {
      const float closingExtra = (nb.follower->v - npc.v) * 3.1f + 12.0f;
      if (nb.gapBehind < closingExtra) return false;
    }
  }

  const float effV0 = st.desiredSpeed * wMod.speedScale;
  const float effT = st.timeHeadway * wMod.headwayScale;
  const float effA = st.maxAccel * wMod.accelScale;
  const float effB = st.comfortDecel * wMod.decelScale;

  const float aSelfNew = computeIDMAccel(
      npc.v, effV0, effT, st.minGap, effA, effB,
      nb.hasGapAhead, nb.gapAhead, nb.leader ? nb.leader->v : 0.0f);

  float followerDecelPenalty = 0.0f;
  if (nb.follower) {
    const auto fOldNb = findNeighborsInLane(targetLane, nb.follower->s, nb.follower->length, nb.follower->id);
    float fT = 1.4f * wMod.headwayScale;
    float fS0 = 7.0f;
    float fA = 1.8f * wMod.accelScale;
    float fB = 2.6f * wMod.decelScale;
    float fV0 = std::max(nb.follower->v, 30.0f) * wMod.speedScale;
    if (nb.follower->npcIndex >= 0) {
      const auto& fSt = internals_[nb.follower->npcIndex];
      fT = fSt.timeHeadway * wMod.headwayScale;
      fS0 = fSt.minGap;
      fA = fSt.maxAccel * wMod.accelScale;
      fB = fSt.comfortDecel * wMod.decelScale;
      fV0 = fSt.desiredSpeed * wMod.speedScale;
    }
    const float aFold = computeIDMAccel(
        nb.follower->v, fV0, fT, fS0, fA, fB,
        fOldNb.hasGapAhead, fOldNb.gapAhead, fOldNb.leader ? fOldNb.leader->v : 0.0f);
    const float aFnew = computeIDMAccel(
        nb.follower->v, fV0, fT, fS0, fA, fB,
        true, nb.gapBehind, npc.v);
    if (aFnew < -2.0f) return false;
    followerDecelPenalty = std::max(0.0f, aFold - aFnew);
  }

  const float effThreshold = st.lcThreshold * wMod.lcScale;
  const bool movingRight = targetLane > npc.lane;

  if (movingRight) {
    float courtesyBonus = 0.0f;
    if (npc.lane == 0 || npc.lane == 1) {
      const auto currNb = findNeighborsInLane(npc.lane, npc.s, npc.length, npc.id);
      if (currNb.follower && currNb.follower->v > npc.v + 4.0f) {
        const float dynRange = std::min(130.0f, 48.0f + std::max(0.0f, currNb.follower->v - npc.v) * 2.5f);
        if (currNb.gapBehind < dynRange) {
          courtesyBonus = (npc.lane == 0) ? 0.54f : 0.34f;
        }
      }
    }
    const float exitUrgency = exitBiasRight;
    const float minRightAhead = (exitUrgency > 0.0f || courtesyBonus > 0.0f)
                                    ? std::max(20.0f, npc.v * 1.05f)
                                    : std::max(52.0f, npc.v * 2.3f);
    if (nb.hasGapAhead && nb.gapAhead < minRightAhead) return false;

    const float rightBias = (static_cast<float>(targetLane) <= st.preferredLane) ? 0.34f : 0.16f;
    const float incentive =
        aSelfNew - aSelfCurr - st.politeness * followerDecelPenalty + rightBias + courtesyBonus + exitUrgency;
    if (incentive > effThreshold && aSelfNew > (exitUrgency > 0.0f ? -0.9f : -0.25f)) {
      outScore = incentive;
      return true;
    }
    return false;
  } else {
    if (exitBiasRight > 0.0f) return false;
    const auto currNb = findNeighborsInLane(npc.lane, npc.s, npc.length, npc.id);
    if (!currNb.leader || currNb.gapAhead > 95.0f) return false;
    const bool impeded = (currNb.leader->v < effV0 * 0.93f || currNb.leader->v < 12.0f);
    if (!impeded) return false;

    const float incentive = aSelfNew - aSelfCurr - st.politeness * followerDecelPenalty;
    const float threshold = (currNb.leader->v < 8.0f && currNb.gapAhead < 55.0f) ? 0.24f : effThreshold;
    if (incentive > threshold) {
      outScore = incentive;
      return true;
    }
    return false;
  }
}

bool TrafficSim::isTargetLaneSafeToEnter(int npcIdx,
                                         const WeatherMod& wMod,
                                         const PlayerState& player,
                                         bool& outTtcSurge) const {
  outTtcSurge = false;
  const auto& npc = vehicles_[npcIdx];
  if (hasReservationConflict(npc.targetLane, npc.s, npc.length, npc.id)) return false;

  const auto nb = findNeighborsInLane(npc.targetLane, npc.s, npc.length, npc.id);
  const float minRearTTC = computeTargetLaneMinTTC(npcIdx, npc.targetLane, &player);
  if (minRearTTC < 2.6f) {
    outTtcSurge = true;
    return false;
  }
  if (nb.hasGapAhead && nb.gapAhead < std::max(10.5f, npc.v * 0.85f * wMod.headwayScale)) {
    return false;
  }
  if (nb.follower) {
    if (nb.gapBehind < std::max(12.0f, nb.follower->v * 0.85f * wMod.headwayScale)) {
      return false;
    }
    if (nb.follower->v > npc.v && nb.gapBehind < (nb.follower->v - npc.v) * 2.6f + 10.0f) {
      outTtcSurge = true;
      return false;
    }
  }
  return true;
}

bool TrafficSim::isYieldLaneSafe(int npcIdx, int targetLane, const WeatherMod& wMod, const PlayerState& player) const {
  if (targetLane < 0 || targetLane > 3) return false;
  const auto& npc = vehicles_[npcIdx];
  if (hasReservationConflict(targetLane, npc.s, npc.length, npc.id)) return false;

  const auto nb = findNeighborsInLane(targetLane, npc.s, npc.length, npc.id);
  if (computeTargetLaneMinTTC(npcIdx, targetLane, &player) < 2.8f) return false;
  if (nb.hasGapAhead && nb.gapAhead < std::max(8.5f, npc.v * 0.65f * wMod.headwayScale)) return false;
  if (nb.follower) {
    if (nb.gapBehind < std::max(9.0f, nb.follower->v * 0.65f * wMod.headwayScale)) return false;
    if (nb.follower->v > npc.v + 1.0f && nb.gapBehind < (nb.follower->v - npc.v) * 1.9f + 8.0f) return false;
  }
  return true;
}

void TrafficSim::abortLaneChangeTTC(int npcIdx) {
  auto& npc = vehicles_[npcIdx];
  auto& st = internals_[npcIdx];
  st.laneState = LaneState::Keep;
  npc.targetLane = npc.lane;
  npc.blinkerDir = 0;
  st.hornYielding = false;
  npc.hazardTimer = 0.9f;
  st.decisionTimer = 1.15f;
  st.laneChangeCooldown = 2.5f;
  stats_.ttcAborts++;
}

void TrafficSim::applyPlayerSignalYield(const PlayerState& player, int playerSignalMode) {
  if (playerSignalMode != -1 && playerSignalMode != 1) return;

  int targetLane = -1;
  if (player.d > 7.4f && playerSignalMode == -1) {
    targetLane = 3;
  } else if (player.d < -7.4f && playerSignalMode == 1) {
    targetLane = 0;
  } else {
    int pLane = 2;
    float bestDist = std::numeric_limits<float>::infinity();
    for (int l = 0; l < 4; ++l) {
      const float dist = std::abs(player.d - HighwayWorld::LANE_CENTERS[l]);
      if (dist < bestDist) {
        bestDist = dist;
        pLane = l;
      }
    }
    targetLane = pLane + playerSignalMode;
  }
  if (targetLane < 0 || targetLane > 3) return;

  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& npc = vehicles_[i];
    auto& st = internals_[i];
    if (st.coopYieldCooldown > 0.0f || st.coopYieldTimer > 0.0f) continue;
    const bool inTarget = (npc.lane == targetLane) || (st.laneState != LaneState::Keep && npc.targetLane == targetLane);
    if (!inTarget) continue;

    const bool isPolite =
        (st.personality == Personality::Calm || st.personality == Personality::Commuter || st.politeness >= 0.48f);
    if (!isPolite) continue;

    const float ds = npc.s - player.s;
    if (ds >= -28.0f && ds <= -3.0f) {
      st.coopYieldTimer = 3.0f;
      st.coopYieldCooldown = 7.0f;
      st.courtesyFlashTimer = 0.55f;
      stats_.cooperativeYields++;
    }
  }
}

void TrafficSim::applyCode3Priority() {
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& cruiser = vehicles_[i];
    if (!cruiser.isPoliceCode3 || cruiser.lane != 0) continue;
    for (size_t j = 0; j < vehicles_.size(); ++j) {
      if (i == j) continue;
      const auto& other = vehicles_[j];
      auto& otherSt = internals_[j];
      if (other.lane != 0 || otherSt.laneState != LaneState::Keep) continue;
      if (other.isPoliceCode3) continue;
      const float ds = other.s - cruiser.s;
      if (ds > 0.0f && ds < 135.0f) {
        otherSt.emergencyYieldTimer = std::max(otherSt.emergencyYieldTimer, 1.5f);
      }
    }
  }
}

void TrafficSim::triggerHornYield(const PlayerState& player, float maxRange) {
  int closestIdx = -1;
  float minDs = std::numeric_limits<float>::infinity();
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    const auto& npc = vehicles_[i];
    const float ds = npc.s - player.s;
    const float dd = std::abs(npc.d - player.d);
    if (dd < 2.25f && ds >= 4.0f && ds <= maxRange && ds < minDs) {
      minDs = ds;
      closestIdx = static_cast<int>(i);
    }
  }
  if (closestIdx >= 0) {
    internals_[closestIdx].hornUrgencyTimer = 3.5f;
  }
}

bool TrafficSim::isNpcHitCooldown(int npcIndex) const {
  if (npcIndex < 0 || npcIndex >= static_cast<int>(internals_.size())) return false;
  return internals_[npcIndex].hitCooldown > 0.0f;
}

void TrafficSim::onPlayerCollision(int npcIndex, float impactSpeedMs, float pushLateral) {
  if (npcIndex < 0 || npcIndex >= static_cast<int>(vehicles_.size())) return;
  auto& npc = vehicles_[npcIndex];
  auto& st = internals_[npcIndex];

  st.collisionTimer = 0.95f;
  st.hitCooldown = 0.5f;
  st.hornYielding = false;
  st.hornUrgencyTimer = 0.0f;
  npc.v = std::max(4.0f, npc.v - std::min(10.0f, impactSpeedMs * 0.35f));
  npc.accel = -3.0f;
  if (pushLateral != 0.0f) {
    st.bumpLatVel = clampf(pushLateral * 3.0f, -1.8f, 1.8f);
  }
  if (st.laneState != LaneState::Keep) {
    if (st.laneState == LaneState::Changing) {
      const float approxD = npc.d + pushLateral;
      int bestLane = npc.lane;
      float bestDist = std::numeric_limits<float>::infinity();
      for (int l = 0; l < 4; ++l) {
        const float dist = std::abs(approxD - HighwayWorld::LANE_CENTERS[l]);
        if (dist < bestDist) {
          bestDist = dist;
          bestLane = l;
        }
      }
      npc.lane = bestLane;
      npc.targetLane = bestLane;
    } else {
      npc.targetLane = npc.lane;
    }
    st.laneState = LaneState::Keep;
    npc.isMerging = false;
    npc.blinkerDir = 0;
    npc.yaw = 0.0f;
    npc.roll = 0.0f;
    st.laneChangeCooldown = 5.0f;
  }
}

void TrafficSim::step(float dt,
                      const PlayerState& player,
                      const HighwayWorld& world,
                      const WeatherPreset& weather,
                      bool hornActive,
                      bool highBeamsActive,
                      int playerSignalMode) {
  if (dt <= 0.0f) return;
  const float clampedDt = std::min(dt, 0.05f);
  simTime_ += clampedDt;

  const WeatherMod wMod = getWeatherMod(weather);
  const float playerS = player.s;
  const float playerV = std::max(0.0f, player.speed);
  const ZoneInfo playerZoneInfo = world.getZoneInfo(playerS);
  const ZoneKind playerZone = playerZoneInfo.zone;

  // 1. Despawn out-of-range NPCs and off-ramp exiters when player stays on highway
  for (int i = static_cast<int>(vehicles_.size()) - 1; i >= 0; --i) {
    const auto& npc = vehicles_[i];
    const auto& st = internals_[i];
    const float ds = npc.s - playerS;
    if (ds < -145.0f || ds > 590.0f) {
      removeNPCAt(static_cast<size_t>(i));
      continue;
    }
    if (st.hasExited && npc.d > 7.5f && npc.s > st.exitedExitS + 25.0f) {
      const bool playerTakingExit =
          (player.d >= 7.35f && std::abs(playerS - st.exitedExitS) < 180.0f);
      if (playerZone == ZoneKind::Highway && !playerTakingExit) {
        removeNPCAt(static_cast<size_t>(i));
        continue;
      }
    }
  }

  // 2. Top up traffic ahead (or behind when slow) + on-ramp merge spawns
  int spawnTries = 0;
  while (static_cast<int>(vehicles_.size()) < targetCount_ && spawnTries < 12) {
    ++spawnTries;
    const int lane = static_cast<int>(nextRand() * 4.0f) % 4;
    const bool spawnBehind = (playerV < 22.0f && nextRand() < 0.25f);
    const float s = spawnBehind
                        ? (playerS - 115.0f - nextRand() * 28.0f)
                        : (playerS + 445.0f + nextRand() * 105.0f);
    trySpawnAt(s, lane, playerS, false, wMod.speedScale, &world);
  }

  if (playerZone == ZoneKind::Highway && targetCount_ > 0) {
    const ExitInfo exitProbeA = world.getUpcomingExitInfo(playerS);
    const ExitInfo exitProbeB = world.getUpcomingExitInfo(playerS + 220.0f);
    const ExitInfo* mergeExit = exitProbeA.inMergeWindow
                                    ? &exitProbeA
                                    : (exitProbeB.inMergeWindow ? &exitProbeB : nullptr);
    if (mergeExit && static_cast<int>(vehicles_.size()) < targetCount_ + 2 && nextRand() < 0.35f) {
      trySpawnMergeNPC(*mergeExit, playerS, wMod.speedScale);
    }
  }

  // 3. Build sorted lane buckets
  rebuildLaneBuckets(&player);

  // Break up 4-lane rolling roadblocks ahead of player
  {
    float minClusterS = std::numeric_limits<float>::infinity();
    float maxClusterS = -std::numeric_limits<float>::infinity();
    int lane0FrontIdx = -1;
    bool allLanesBlocked = true;
    for (int l = 0; l < 4; ++l) {
      int foundIdx = -1;
      float foundS = 0.0f;
      for (const auto& item : laneBuckets_[l]) {
        if (!item.isPlayer && item.s - playerS > 18.0f && item.s - playerS < 210.0f) {
          foundIdx = item.npcIndex;
          foundS = item.s;
          break;
        }
      }
      if (foundIdx < 0) {
        allLanesBlocked = false;
        break;
      }
      minClusterS = std::min(minClusterS, foundS);
      maxClusterS = std::max(maxClusterS, foundS);
      if (l == 0) lane0FrontIdx = foundIdx;
    }
    if (allLanesBlocked && lane0FrontIdx >= 0 && (maxClusterS - minClusterS) < 20.0f) {
      internals_[lane0FrontIdx].passingBoostTimer = 3.0f;
    }
  }

  if (hornActive || highBeamsActive) {
    triggerHornYield(player, highBeamsActive ? 130.0f : 95.0f);
  }

  applyPlayerSignalYield(player, playerSignalMode);
  applyCode3Priority();

  // 4. Longitudinal IDM + Lateral MOBIL & Cognitive AI update per NPC
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    auto& npc = vehicles_[i];
    auto& st = internals_[i];

    if (st.hitCooldown > 0.0f) st.hitCooldown = std::max(0.0f, st.hitCooldown - clampedDt);
    if (st.collisionTimer > 0.0f) st.collisionTimer = std::max(0.0f, st.collisionTimer - clampedDt);
    if (st.hornUrgencyTimer > 0.0f) st.hornUrgencyTimer = std::max(0.0f, st.hornUrgencyTimer - clampedDt);
    if (st.glareFlashTimer > 0.0f) st.glareFlashTimer = std::max(0.0f, st.glareFlashTimer - clampedDt);
    if (st.glareCooldown > 0.0f) st.glareCooldown = std::max(0.0f, st.glareCooldown - clampedDt);
    if (st.passingBoostTimer > 0.0f) st.passingBoostTimer = std::max(0.0f, st.passingBoostTimer - clampedDt);
    if (st.coopYieldTimer > 0.0f) st.coopYieldTimer = std::max(0.0f, st.coopYieldTimer - clampedDt);
    if (st.coopYieldCooldown > 0.0f) st.coopYieldCooldown = std::max(0.0f, st.coopYieldCooldown - clampedDt);
    if (st.courtesyFlashTimer > 0.0f) st.courtesyFlashTimer = std::max(0.0f, st.courtesyFlashTimer - clampedDt);
    if (npc.hazardTimer > 0.0f) npc.hazardTimer = std::max(0.0f, npc.hazardTimer - clampedDt);
    if (st.emergencyYieldTimer > 0.0f) st.emergencyYieldTimer = std::max(0.0f, st.emergencyYieldTimer - clampedDt);
    if (st.laneChangeCooldown > 0.0f) st.laneChangeCooldown = std::max(0.0f, st.laneChangeCooldown - clampedDt);

    const float dsPlayer = npc.s - playerS;
    const float ddPlayer = std::abs(npc.d - player.d);
    if (highBeamsActive && ddPlayer < 2.25f && dsPlayer >= 7.0f && dsPlayer <= 65.0f) {
      st.glareAccum += clampedDt * (weather.isNight ? 1.25f : 0.75f);
      if (st.glareAccum >= 1.05f && st.glareCooldown <= 0.0f) {
        st.glareFlashTimer = 0.78f;
        st.glareCooldown = 6.5f;
        st.glareAccum = 0.0f;
      }
    } else if (st.glareAccum > 0.0f) {
      st.glareAccum = std::max(0.0f, st.glareAccum - clampedDt * 1.4f);
    }

    const ZoneInfo zi = world.getZoneInfo(npc.s);
    const ZoneKind zone = zi.zone;
    const ExitInfo exitInfo = (zone == ZoneKind::Highway) ? world.getUpcomingExitInfo(npc.s) : ExitInfo{};
    const HighwayWorld::RadarSpot radarInfo = world.getRadarInfo(npc.s);
    const HighwayWorld::HazardSpot hazardInfo = world.getShoulderHazardInfo(npc.s);
    const RoadBounds roadBounds = world.getRoadBounds(npc.s);

    const float curv = world.getCurvature(npc.s);
    const float curvAhead = world.getCurvature(npc.s + std::max(25.0f, npc.v * 1.4f));

    const float boostV = (st.passingBoostTimer > 0.0f) ? 1.18f : 1.0f;
    const float boostA = (st.passingBoostTimer > 0.0f) ? 1.35f : 1.0f;
    float effV0 = st.desiredSpeed * wMod.speedScale * boostV;
    const float effT = st.timeHeadway * wMod.headwayScale;
    const float effA = st.maxAccel * wMod.accelScale * boostA;
    const float effB = st.comfortDecel * wMod.decelScale;

    bool speedCapActive = false;

    if (st.coopYieldTimer > 0.0f) {
      effV0 *= 0.84f;
      speedCapActive = true;
    }

    // Move-Over law for Lane 3 within 190m of shoulder hazard or parked radar car
    bool moveOverBlockedSlow = false;
    std::string hazardKey;
    if (hazardInfo.distToHazard >= -10.0f && hazardInfo.distToHazard <= 190.0f) {
      hazardKey = "H:" + std::to_string(hazardInfo.slot);
    } else if (zone == ZoneKind::Highway && radarInfo.distToRadar >= -10.0f && radarInfo.distToRadar <= 190.0f) {
      hazardKey = "R:" + std::to_string(radarInfo.slot);
    }

    if (!hazardKey.empty() &&
        npc.lane == 3 &&
        st.laneState == LaneState::Keep &&
        !(npc.wantsExit && exitInfo.inExitLaneWindow)) {
      if (isYieldLaneSafe(static_cast<int>(i), 2, wMod, player)) {
        if (st.movedOverKey != hazardKey) {
          st.laneState = LaneState::Signaling;
          npc.targetLane = 2;
          st.signalTimer = 0.36f;
          npc.blinkerDir = -1;
          st.hornYielding = false;
          st.laneChangeCooldown = 0.0f;
          st.movedOverKey = hazardKey;
          stats_.moveOvers++;
        }
      } else {
        moveOverBlockedSlow = true;
      }
    }
    if (moveOverBlockedSlow) {
      effV0 *= 0.82f;
      speedCapActive = true;
    }

    // Radar compliance
    if (radarInfo.limitKmh > 0.0f &&
        radarInfo.distToRadar >= -10.0f &&
        radarInfo.distToRadar <= 290.0f &&
        (st.personality == Personality::Spirited ||
         st.personality == Personality::Brisk ||
         st.desiredSpeed > radarInfo.limitKmh * kKmhToMs)) {
      const float radarCapMs = radarInfo.limitKmh * kKmhToMs * 0.98f;
      if (radarCapMs < effV0) {
        effV0 = radarCapMs;
        speedCapActive = true;
      }
    }

    if (zone == ZoneKind::City) {
      effV0 = std::min(effV0, getCityLaneDesiredMs(static_cast<int>(i), zi) * wMod.speedScale);
      speedCapActive = true;
    } else if (zone == ZoneKind::RampIn || zone == ZoneKind::RampOut) {
      effV0 = std::min(effV0, 80.0f * kKmhToMs * wMod.speedScale);
      speedCapActive = true;
    }

    // Curve lateral-G cornering speed cap
    const float maxAbsCurv = std::max(std::abs(curv), std::abs(curvAhead));
    if (maxAbsCurv > 0.0025f) {
      const float aLatComfort =
          (npc.isHeavy ? 3.1f : (st.personality == Personality::Spirited ? 4.4f : 3.7f)) * wMod.latGripScale;
      const float vCurveCap = std::sqrt(aLatComfort / maxAbsCurv);
      if (vCurveCap < effV0) {
        effV0 = std::max(9.0f, vCurveCap);
        speedCapActive = true;
      }
    }

    // Exit deceleration
    if (st.laneState == LaneState::Exiting) {
      effV0 = std::min(effV0, 72.0f * kKmhToMs * wMod.speedScale);
      speedCapActive = true;
    } else if (npc.wantsExit &&
               zone == ZoneKind::Highway &&
               exitInfo.distToExit >= -15.0f &&
               exitInfo.distToExit <= 220.0f &&
               npc.lane < 3) {
      effV0 = std::min(effV0, 86.0f * kKmhToMs * wMod.speedScale);
      speedCapActive = true;
    }

    // Car-following + 2-leader brake anticipation
    const LaneActor* l1 = nullptr;
    const LaneActor* l1_2 = nullptr;
    bool hasG1 = false;
    bool hasG1_2 = false;
    float g1 = 0.0f;
    float g1_2 = 0.0f;
    float l1V = 0.0f;
    float l1Len = 4.6f;

    if (st.laneState == LaneState::Merging || (st.laneState == LaneState::Exiting && npc.d > 7.45f)) {
      const NpcVehicle* slipLeader = nullptr;
      hasG1 = findSlipLaneLeader(static_cast<int>(i), g1, slipLeader);
      if (slipLeader) {
        l1V = slipLeader->v;
        l1Len = slipLeader->length;
      }
    } else {
      const auto n1 = findNeighborsInLane(npc.lane, npc.s, npc.length, npc.id);
      l1 = n1.leader;
      l1_2 = n1.leader2;
      hasG1 = n1.hasGapAhead;
      hasG1_2 = n1.hasGapAhead2;
      g1 = n1.gapAhead;
      g1_2 = n1.gapAhead2;
      if (l1) {
        l1V = l1->v;
        l1Len = l1->length;
      }
    }

    // On-ramp zipper merge speed matching
    if (st.laneState == LaneState::Merging) {
      const auto lane3N = findNeighborsInLane(3, npc.s, npc.length, npc.id);
      if (lane3N.follower && lane3N.gapBehind < 26.0f && lane3N.follower->v > npc.v) {
        effV0 = clampf(std::max(effV0, lane3N.follower->v + 2.5f), 18.0f, 28.0f);
      } else if (lane3N.leader && lane3N.hasGapAhead && lane3N.gapAhead < 45.0f) {
        effV0 = clampf(lane3N.leader->v * 0.96f, 16.0f, 26.0f);
      } else {
        effV0 = std::max(effV0, 23.0f * wMod.speedScale);
      }
    }

    float targetAccel = computeIDMAccel(npc.v, effV0, effT, st.minGap, effA, effB, hasG1, g1, l1V);

    if (speedCapActive && npc.v > effV0 + 0.5f) {
      const float capDecel = -std::min(effB * 0.88f, std::max(0.8f, (npc.v - effV0) * 0.6f));
      if (capDecel < targetAccel) targetAccel = capDecel;
    }
    if (speedCapActive && (!hasG1 || g1 > 65.0f) && targetAccel < -effB * 1.15f) {
      targetAccel = -effB * 1.15f;
    }

    // 2-vehicle forward lookahead
    if (l1_2 && hasG1_2 && g1_2 < 220.0f) {
      const bool l2Braking = (l1_2->braking || l1_2->accel < -1.2f);
      const bool l2Slower = (hasG1 && l1_2->v < l1V - 3.5f);
      if (l2Braking || l2Slower) {
        const float waveGap = std::max(1.0f, g1_2 - (hasG1 ? l1Len + st.minGap * 0.45f : 0.0f));
        const float waveTargetV = l2Braking ? std::max(0.0f, l1_2->v - 1.5f) : l1_2->v;
        const float aLookahead =
            computeIDMAccel(npc.v, effV0, effT, st.minGap, effA, effB, true, waveGap, waveTargetV);
        const float smoothWaveAccel = std::max(aLookahead, -effB * 1.25f);
        if (smoothWaveAccel < targetAccel) targetAccel = smoothWaveAccel;
      }
    }

    const LaneActor* effectiveLeader = l1;
    bool hasEffectiveGap = hasG1;
    float effectiveGap = g1;

    if (st.laneState != LaneState::Keep &&
        st.laneState != LaneState::Exiting &&
        st.laneState != LaneState::Merging &&
        npc.targetLane != npc.lane) {
      const auto n2 = findNeighborsInLane(npc.targetLane, npc.s, npc.length, npc.id);
      const float a2 = computeIDMAccel(
          npc.v, effV0, effT, st.minGap, effA, effB,
          n2.hasGapAhead, n2.gapAhead, n2.leader ? n2.leader->v : 0.0f);
      if (a2 < targetAccel) targetAccel = a2;
      if (n2.hasGapAhead && (!hasEffectiveGap || n2.gapAhead < effectiveGap)) {
        hasEffectiveGap = true;
        effectiveGap = n2.gapAhead;
        effectiveLeader = n2.leader;
      }
    }

    // Jerk limiting
    const bool urgentClosing =
        hasEffectiveGap && effectiveGap < std::max(7.0f, npc.v * 0.5f) &&
        effectiveLeader && npc.v > effectiveLeader->v + 1.5f;
    const float maxJerkUp = 3.2f * wMod.accelScale;
    const float maxJerkDown = urgentClosing ? 14.0f : 4.4f;
    const float dAccel = targetAccel - npc.accel;
    if (dAccel > 0.0f) {
      npc.accel += std::min(dAccel, maxJerkUp * clampedDt);
    } else {
      npc.accel += std::max(dAccel, -maxJerkDown * clampedDt);
    }
    if (st.collisionTimer > 0.0f) {
      npc.accel = std::min(npc.accel, -1.5f);
    }

    npc.v = std::max(0.0f, npc.v + npc.accel * clampedDt);
    npc.s += npc.v * clampedDt;

    // Physical separation floor against NPC leaders
    if (effectiveLeader && !effectiveLeader->isPlayer && hasEffectiveGap) {
      const float minPhysicalS =
          effectiveLeader->s - (effectiveLeader->length + npc.length) * 0.5f - 0.8f;
      if (npc.s > minPhysicalS) {
        npc.s = minPhysicalS;
        npc.v = std::min(npc.v, effectiveLeader->v * 0.96f);
        npc.accel = std::min(npc.accel, -3.5f);
      }
    }

    if (npc.accel < -1.15f) npc.braking = true;
    else if (npc.accel > -0.55f) npc.braking = false;

    const float curveRoll = clampf(curv * npc.v * npc.v * 0.003f, -0.042f, 0.042f);

    // Lateral Lane-Change, Exit-Taking & Zipper-Merge State Machine
    if (st.laneState == LaneState::Keep) {
      st.decisionTimer -= clampedDt;
      npc.yaw *= std::max(0.0f, 1.0f - 8.0f * clampedDt);
      npc.steerAngle *= std::max(0.0f, 1.0f - 8.0f * clampedDt);

      if (std::abs(st.bumpLatVel) > 0.01f) {
        const float minClamp = roadBounds.minD + npc.width * 0.5f;
        const float maxClamp = roadBounds.maxD - npc.width * 0.5f;
        npc.d = clampf(npc.d + st.bumpLatVel * clampedDt, minClamp, maxClamp);
        st.bumpLatVel *= std::max(0.0f, 1.0f - 5.5f * clampedDt);
        npc.roll += (curveRoll - npc.roll) * std::min(1.0f, 8.0f * clampedDt);
      } else {
        const float desiredD = HighwayWorld::LANE_CENTERS[std::clamp(npc.lane, 0, 3)] + st.laneOffsetBias;
        const float latErr = desiredD - npc.d;
        const float latRate = (std::abs(latErr) > 0.06f) ? 3.2f : 2.4f;
        const float dStep = latErr * std::min(1.0f, latRate * clampedDt);
        npc.d += dStep;
        if (std::abs(latErr) > 0.08f) {
          const float retVd = dStep / std::max(clampedDt, 0.001f);
          npc.yaw = std::atan2(retVd, std::max(npc.v, 6.0f));
          npc.steerAngle = clampf(npc.yaw * 1.4f, -0.18f, 0.18f);
          npc.roll = clampf(retVd * 0.014f + curveRoll, -0.045f, 0.045f);
        } else {
          npc.roll += (curveRoll - npc.roll) * std::min(1.0f, 8.0f * clampedDt);
        }
      }

      if (st.emergencyYieldTimer > 0.0f && npc.lane == 0 && npc.v > 5.0f) {
        if (isYieldLaneSafe(static_cast<int>(i), 1, wMod, player)) {
          st.laneState = LaneState::Signaling;
          npc.targetLane = 1;
          st.signalTimer = 0.25f;
          npc.blinkerDir = 1;
          st.hornYielding = true;
          st.emergencyYieldTimer = 0.0f;
          st.laneChangeCooldown = 0.0f;
        }
      }

      if (st.laneState == LaneState::Keep && st.hornUrgencyTimer > 0.0f && npc.v > 5.0f) {
        const int minLane = (npc.archetype == "semi" || npc.archetype == "bus") ? 2 : (npc.isHeavy ? 1 : 0);
        const int candidates[2] = {npc.lane + 1, npc.lane - 1};
        int yieldLane = -1;
        for (int c : candidates) {
          if (c >= minLane && c <= 3 && isYieldLaneSafe(static_cast<int>(i), c, wMod, player)) {
            yieldLane = c;
            break;
          }
        }
        if (yieldLane != -1) {
          st.laneState = LaneState::Signaling;
          npc.targetLane = yieldLane;
          st.signalTimer = 0.28f;
          npc.blinkerDir = (yieldLane < npc.lane) ? -1 : 1;
          st.hornYielding = true;
          st.hornUrgencyTimer = 0.0f;
          st.laneChangeCooldown = 0.0f;
        }
      }

      const bool exitApproach =
          (npc.wantsExit && zone == ZoneKind::Highway &&
           exitInfo.distToExit >= -25.0f && exitInfo.distToExit <= 420.0f);
      if (st.laneState == LaneState::Keep && exitApproach && npc.lane == 3 && exitInfo.inExitLaneWindow) {
        float slipGap = 0.0f;
        const NpcVehicle* slipLeader = nullptr;
        const bool hasSlipLeader = findSlipLaneLeader(static_cast<int>(i), slipGap, slipLeader);
        if (!hasSlipLeader || slipGap > 12.0f) {
          st.laneState = LaneState::Exiting;
          st.hasExited = true;
          st.exitedExitS = exitInfo.exitS;
          npc.blinkerDir = 1;
          st.startD = npc.d;
          st.targetD = exitInfo.exitLaneCenterD > 0.0f ? exitInfo.exitLaneCenterD : kExitLaneCenterD;
          st.changeElapsed = 0.0f;
          st.changeDuration = 2.1f;
          if (st.exitCountedSlot != exitInfo.slot) {
            st.exitCountedSlot = exitInfo.slot;
            stats_.exitsTaken++;
          }
        }
      }

      if (exitApproach && npc.lane < 3) {
        st.laneChangeCooldown = std::min(st.laneChangeCooldown, 0.45f);
      }

      if (st.laneState == LaneState::Keep &&
          st.decisionTimer <= 0.0f &&
          st.laneChangeCooldown <= 0.0f &&
          npc.v > 9.0f &&
          dsPlayer > -70.0f &&
          dsPlayer < 430.0f) {
        st.decisionTimer = 0.45f + nextRand() * 0.45f;
        const float exitBiasRight =
            (exitApproach && npc.lane < 3)
                ? (0.85f + (1.0f - clampf(exitInfo.distToExit / 420.0f, 0.0f, 1.0f)) * 0.9f)
                : 0.0f;

        float score = 0.0f;
        int chosenLane = -1;
        if (exitBiasRight > 0.0f) {
          if (evaluateLaneChange(static_cast<int>(i), npc.lane + 1, targetAccel, wMod, player, exitBiasRight, score)) {
            chosenLane = npc.lane + 1;
          }
        } else {
          if (evaluateLaneChange(static_cast<int>(i), npc.lane - 1, targetAccel, wMod, player, 0.0f, score)) {
            chosenLane = npc.lane - 1;
          } else if (evaluateLaneChange(static_cast<int>(i), npc.lane + 1, targetAccel, wMod, player, 0.0f, score)) {
            chosenLane = npc.lane + 1;
          }
        }

        if (chosenLane != -1) {
          st.laneState = LaneState::Signaling;
          npc.targetLane = chosenLane;
          st.signalTimer = (exitBiasRight > 0.0f) ? 0.48f : (0.72f + nextRand() * 0.25f);
          npc.blinkerDir = (chosenLane < npc.lane) ? -1 : 1;
        }
      }
    } else if (st.laneState == LaneState::Signaling) {
      st.signalTimer -= clampedDt;
      npc.roll += (curveRoll - npc.roll) * std::min(1.0f, 8.0f * clampedDt);
      bool ttcSurge = false;
      bool safe = false;
      if (st.hornYielding) {
        safe = isYieldLaneSafe(static_cast<int>(i), npc.targetLane, wMod, player);
        ttcSurge = computeTargetLaneMinTTC(static_cast<int>(i), npc.targetLane, &player) < 2.6f;
      } else {
        safe = isTargetLaneSafeToEnter(static_cast<int>(i), wMod, player, ttcSurge);
      }

      if (!safe) {
        if (ttcSurge) {
          abortLaneChangeTTC(static_cast<int>(i));
        } else {
          st.laneState = LaneState::Keep;
          npc.targetLane = npc.lane;
          npc.blinkerDir = 0;
          st.hornYielding = false;
          st.decisionTimer = 1.1f;
          st.laneChangeCooldown = 2.0f;
        }
      } else if (st.signalTimer <= 0.0f) {
        st.laneState = LaneState::Changing;
        st.startD = npc.d;
        st.targetD = HighwayWorld::LANE_CENTERS[std::clamp(npc.targetLane, 0, 3)] + st.laneOffsetBias;
        st.changeElapsed = 0.0f;
        st.changeDuration = st.hornYielding
                                ? (npc.isHeavy ? 2.4f : 1.75f)
                                : (npc.isHeavy ? (3.5f + nextRand() * 0.8f) : (2.55f + nextRand() * 0.75f));
      }
    } else if (st.laneState == LaneState::Changing) {
      st.changeElapsed += clampedDt;
      const float u = clampf(st.changeElapsed / st.changeDuration, 0.0f, 1.0f);

      if (u < 0.38f) {
        const float minRearTTC = computeTargetLaneMinTTC(static_cast<int>(i), npc.targetLane, &player);
        if (minRearTTC < 2.6f) {
          if (npc.lane == npc.targetLane && npc.d > 7.4f && st.hasMergeEnd && npc.s < st.mergeEndS - 50.0f) {
            st.laneState = LaneState::Merging;
            npc.isMerging = true;
            npc.blinkerDir = -1;
            npc.hazardTimer = 0.9f;
            stats_.ttcAborts++;
          } else {
            abortLaneChangeTTC(static_cast<int>(i));
          }
        }
      }

      if (st.laneState == LaneState::Changing) {
        const float q = u * u * u * (10.0f + u * (-15.0f + 6.0f * u));
        const float dq = 30.0f * u * u * (1.0f - u) * (1.0f - u);

        npc.d = st.startD + (st.targetD - st.startD) * q;
        const float vd = ((st.targetD - st.startD) / st.changeDuration) * dq;
        npc.yaw = std::atan2(vd, std::max(npc.v, 6.0f));
        npc.steerAngle = clampf(npc.yaw * 1.4f, -0.18f, 0.18f);
        npc.roll = clampf(vd * 0.014f + curveRoll, -0.045f, 0.045f);

        if (u > 0.85f) npc.blinkerDir = 0;
        if (u >= 1.0f) {
          npc.lane = npc.targetLane;
          npc.d = st.targetD;
          st.laneState = LaneState::Keep;
          npc.isMerging = false;
          npc.yaw = 0.0f;
          npc.steerAngle = 0.0f;
          npc.roll = curveRoll;
          npc.blinkerDir = 0;
          st.hornYielding = false;
          st.laneChangeCooldown = 9.5f + nextRand() * 9.0f;
          st.decisionTimer = 0.7f;
        }
      }
    } else if (st.laneState == LaneState::Exiting) {
      st.changeElapsed += clampedDt;
      const float u = clampf(st.changeElapsed / st.changeDuration, 0.0f, 1.0f);
      const float q = u * u * u * (10.0f + u * (-15.0f + 6.0f * u));
      const float dq = 30.0f * u * u * (1.0f - u) * (1.0f - u);

      npc.d = st.startD + (st.targetD - st.startD) * q;
      const float vd = ((st.targetD - st.startD) / st.changeDuration) * dq;
      npc.yaw = std::atan2(vd, std::max(npc.v, 6.0f));
      npc.steerAngle = clampf(npc.yaw * 1.4f, -0.18f, 0.18f);
      npc.roll = clampf(vd * 0.014f + curveRoll, -0.045f, 0.045f);
      npc.blinkerDir = (u < 0.92f) ? 1 : 0;

      if (zone == ZoneKind::RampIn || zone == ZoneKind::City) {
        st.laneState = LaneState::Keep;
        npc.lane = 3;
        npc.targetLane = 3;
        npc.wantsExit = false;
        npc.blinkerDir = 0;
      }
    } else if (st.laneState == LaneState::Merging) {
      npc.isMerging = true;
      npc.blinkerDir = -1;
      npc.d += (st.mergeCenterD - npc.d) * std::min(1.0f, 3.0f * clampedDt);
      npc.yaw *= std::max(0.0f, 1.0f - 8.0f * clampedDt);
      npc.steerAngle *= std::max(0.0f, 1.0f - 8.0f * clampedDt);
      npc.roll += (curveRoll - npc.roll) * std::min(1.0f, 8.0f * clampedDt);

      const auto l3 = findNeighborsInLane(3, npc.s, npc.length, npc.id);
      const float l3TTC = computeTargetLaneMinTTC(static_cast<int>(i), 3, &player);
      const bool gapSafe =
          (!l3.hasGapAhead || l3.gapAhead > std::max(10.5f, npc.v * 0.72f)) &&
          (!l3.follower || (l3.gapBehind > std::max(10.5f, l3.follower->v * 0.65f) && l3TTC >= 2.6f));
      const bool forceZipper =
          st.hasMergeEnd && npc.s >= st.mergeEndS - 48.0f &&
          (!l3.hasGapAhead || l3.gapAhead > 4.5f) &&
          (!l3.follower || l3.gapBehind > 4.5f);

      if (gapSafe || forceZipper) {
        st.laneState = LaneState::Changing;
        npc.lane = 3;
        npc.targetLane = 3;
        st.startD = npc.d;
        st.targetD = HighwayWorld::LANE_CENTERS[3] + st.laneOffsetBias;
        st.changeElapsed = 0.0f;
        st.changeDuration = 2.0f;
        npc.blinkerDir = -1;
        if (!st.mergeCounted) {
          st.mergeCounted = true;
          stats_.onRampMerges++;
        }
      } else if (st.hasMergeEnd && npc.s > st.mergeEndS + 25.0f) {
        st.laneState = LaneState::Keep;
        npc.isMerging = false;
        npc.lane = 3;
        npc.targetLane = 3;
        npc.blinkerDir = 0;
        if (!st.mergeCounted) {
          st.mergeCounted = true;
          stats_.onRampMerges++;
        }
      }
    }

    if (st.laneState != LaneState::Exiting && st.laneState != LaneState::Merging) {
      const float minD = roadBounds.minD + npc.width * 0.5f;
      const float maxD = roadBounds.maxD - npc.width * 0.5f;
      npc.d = clampf(npc.d, minD, maxD);
    }
  }

  // 5. Final pairwise NPC separation guarantee so no 2 NPCs ever overlap
  for (size_t i = 0; i < vehicles_.size(); ++i) {
    for (size_t j = i + 1; j < vehicles_.size(); ++j) {
      auto& a = vehicles_[i];
      auto& b = vehicles_[j];
      const float hl = (a.length + b.length) * 0.5f;
      const float hw = (a.width + b.width) * 0.5f;
      if (std::abs(a.s - b.s) < hl && std::abs(a.d - b.d) < hw) {
        if (a.s <= b.s) {
          a.s = b.s - hl - 0.5f;
          a.v = std::min(a.v, b.v);
        } else {
          b.s = a.s - hl - 0.5f;
          b.v = std::min(b.v, a.v);
        }
      }
    }
  }
}

const std::vector<NpcVehicle>& TrafficSim::vehicles() const {
  return vehicles_;
}

std::vector<NpcVehicle>& TrafficSim::mutableVehicles() {
  return vehicles_;
}

const TrafficSim::Stats& TrafficSim::stats() const {
  return stats_;
}

}  // namespace hw
