#pragma once

#include "types.h"

#include <array>
#include <string>
#include <vector>

namespace hw {

class HighwayWorld {
 public:
  static constexpr float LANE_CENTERS[4] = {-5.55f, -1.85f, 1.85f, 5.55f};
  static constexpr float OPP_LANE_CENTERS[3] = {-14.3f, -18.0f, -21.7f};

  static constexpr float FIRST_EXIT_S = 950.0f;
  static constexpr float EXIT_STEP_S = 1950.0f;
  static constexpr float EXIT_JITTER_HALF = 120.0f;
  static constexpr float EXIT_SUPPRESS_BUFFER = 450.0f;

  static constexpr float RAMP_IN_LEN = 340.0f;
  static constexpr float CITY_LEN = 1420.0f;
  static constexpr float RAMP_OUT_LEN = 320.0f;
  static constexpr float TOTAL_VISIT_LEN = RAMP_IN_LEN + CITY_LEN + RAMP_OUT_LEN;  // 2080m

  static constexpr float EXIT_LANE_CENTER_D = 9.25f;
  static constexpr float MERGE_LANE_CENTER_D = 9.25f;

  struct RadarSpot {
    int slot = 0;
    float radarS = 0.0f;
    float distToRadar = 0.0f;
    float limitKmh = 110.0f;
    bool nearby = false;
  };

  struct HazardSpot {
    int slot = 0;
    float hazardS = 0.0f;
    float distToHazard = 0.0f;
    float d = 8.72f;
    float length = 4.65f;
    float width = 1.86f;
  };

  HighwayWorld();

  void resetRoute();

  float getCurvature(float s) const;
  float getHeading(float s) const;
  float getElevation(float s) const;
  float getSlope(float s) const;

  ZoneInfo getZoneInfo(float s) const;
  ExitInfo getUpcomingExitInfo(float s) const;
  RoadBounds getRoadBounds(float s) const;

  float getRadarLimitKmh(float s, float* outDistM = nullptr, bool* outNearby = nullptr) const;
  RadarSpot getRadarInfo(float s) const;

  bool getShoulderHazard(float s, float* outS, float* outD, float* outLen, float* outW) const;
  HazardSpot getShoulderHazardInfo(float s) const;

  bool checkExitCommit(float playerS, float playerD, const CityDef** outCity = nullptr);
  std::vector<GameEvent> consumeRouteEvents(float playerS);

  void updateLUT(float s0);
  RoadPoint project(float s, float d, float yOffset = 0.0f) const;

  const WeatherPreset& getWeatherPreset(int index) const;
  int getWeatherCount() const;
  const std::vector<CityDef>& getCities() const;

  const std::vector<NpcVehicle>& getOncomingTraffic() const;
  void stepOncomingTraffic(float s0, float dt);

 private:
  struct CurvatureLobe {
    float a = 0.0f;
    float L = 0.0f;
    float K = 0.0f;
  };

  struct Visit {
    int slot = 0;
    int cityIdx = 0;
    float exitS = 0.0f;
    float forkS = 0.0f;
    float rampInEndS = 0.0f;
    float cityEndS = 0.0f;
    float endS = 0.0f;
    float elevDrop = -4.4f;
    bool completed = false;
    std::array<CurvatureLobe, 6> lobes{};
  };

  struct RawExitSlot {
    int slot = 0;
    int cityIdx = 0;
    float exitS = 0.0f;
  };

  struct TunnelSpan {
    float startS = 0.0f;
    float endS = 0.0f;
    bool urban = false;
  };

  static constexpr float LUT_STEP = 4.0f;
  static constexpr int LUT_BEHIND = 40;
  static constexpr int LUT_AHEAD = 175;
  static constexpr int LUT_ROWS = LUT_BEHIND + LUT_AHEAD + 1;  // 216

  std::vector<CityDef> cities_;
  std::vector<WeatherPreset> weathers_;

  bool hasActiveVisit_ = false;
  Visit activeVisit_{};
  std::vector<Visit> completedVisits_;
  std::vector<GameEvent> pendingEvents_;

  float lutStartS_ = 0.0f;
  std::array<float, LUT_ROWS> lutX_{};
  std::array<float, LUT_ROWS> lutY_{};
  std::array<float, LUT_ROWS> lutZ_{};
  std::array<float, LUT_ROWS> lutYaw_{};
  std::array<float, LUT_ROWS> lutBank_{};

  std::vector<NpcVehicle> oncoming_;

  void initCities();
  void initWeathers();
  void initOncoming();

  RawExitSlot getRawExitSlot(int slot) const;
  const Visit* findVisitAt(float s) const;
  const Visit* findVisitBySlot(int slot) const;
  bool isSlotSuppressed(float exitS) const;
  RawExitSlot findNextValidSlot(float minS) const;
  bool findActiveOrRecentExitForMerge(float s, RawExitSlot& outSlot) const;
  bool findExitSlipWindowAt(float s, RawExitSlot& outSlot, const Visit*& outCommitted) const;

  bool isInsideAnyVisit(float s, float bufferBefore, float bufferAfter) const;
  bool isNearInterchange(float s, float beforeM, float afterM, RawExitSlot* outSlot = nullptr) const;
  TunnelSpan resolveTunnelSlot(int k) const;
  bool getHighwayTunnelAt(float s) const;
  bool isOverpassAt(float s) const;

  bool isShoulderSpotBlocked(float s) const;
  RadarSpot computeRadarBySlot(int slot) const;
  HazardSpot computeHazardBySlot(int slot) const;

  void finalizeVisitIfNeeded(float playerS);
  static std::array<CurvatureLobe, 6> buildVisitLobes(float forkS, int cityIndex);
};

}  // namespace hw
