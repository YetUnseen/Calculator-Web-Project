#include "world.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace hw {

namespace {

constexpr float kPi = 3.14159265358979323846f;
constexpr float kTwoPi = 2.0f * kPi;

constexpr float kHighwayTunnelFirstS = 3550.0f;
constexpr float kHighwayTunnelStepS = 3400.0f;
constexpr float kHighwayTunnelLen = 240.0f;

constexpr float kHighwayOverpassFirstS = 1720.0f;
constexpr float kHighwayOverpassStepS = 1700.0f;

constexpr float kRadarFirstS = 1850.0f;
constexpr float kRadarStep = 2850.0f;
constexpr float kRadarWarnDist = 380.0f;
constexpr float kRadarLimitsKmh[6] = {110.0f, 130.0f, 100.0f, 120.0f, 90.0f, 140.0f};

constexpr float kHazardFirstS = 680.0f;
constexpr float kHazardStep = 1120.0f;

float hash01(double n) {
  const double x = std::sin(n * 127.1 + 311.7) * 43758.5453123;
  return static_cast<float>(x - std::floor(x));
}

float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

float lerpf(float a, float b, float t) {
  return a + (b - a) * t;
}

float smoothstepf(float a, float b, float x) {
  const float t = clampf((x - a) / (b - a), 0.0f, 1.0f);
  return t * t * (3.0f - 2.0f * t);
}

Vec3 hexToVec3(uint32_t hex) {
  return Vec3{
      static_cast<float>((hex >> 16) & 0xFF) / 255.0f,
      static_cast<float>((hex >> 8) & 0xFF) / 255.0f,
      static_cast<float>(hex & 0xFF) / 255.0f};
}

float baseCurvature(float s) {
  return 0.00155f * std::sin(s * 0.0022f) +
         0.00105f * std::sin(s * 0.0047f + 1.1f) +
         0.00068f * std::sin(s * 0.0083f + 2.4f) +
         0.00032f * std::sin(s * 0.0131f + 0.6f);
}

double baseHeadingD(double s) {
  return (-0.00155 / 0.0022) * std::cos(s * 0.0022) +
         (-0.00105 / 0.0047) * std::cos(s * 0.0047 + 1.1) +
         (-0.00068 / 0.0083) * std::cos(s * 0.0083 + 2.4) +
         (-0.00032 / 0.0131) * std::cos(s * 0.0131 + 0.6);
}

float baseElevation(float s) {
  return 3.4f * std::sin(s * 0.0022f) + 1.7f * std::sin(s * 0.0041f + 0.9f);
}

float baseSlope(float s) {
  return 3.4f * 0.0022f * std::cos(s * 0.0022f) +
         1.7f * 0.0041f * std::cos(s * 0.0041f + 0.9f);
}

}  // namespace

HighwayWorld::HighwayWorld() {
  initCities();
  initWeathers();
  initOncoming();
  resetRoute();
}

void HighwayWorld::initCities() {
  cities_ = {
      CityDef{"bayview", "Metro Bayview", "Coastal Financial District", "bay", 80.0f, 1.35f, 0x38bdf8, 0x0ea5e9},
      CityDef{"neon_harbor", "Neon Harbor", "Cybernetic Port & Docklands", "neon", 75.0f, 1.35f, 0xe879f9, 0x22d3ee},
      CityDef{"sunbelt_mesa", "Gold Coast Mesa", "Sunbelt Resort & Canyon Corridor", "mesa", 85.0f, 1.35f, 0xfbbf24, 0xf97316},
      CityDef{"spire_core", "Downtown Spire", "Supertall Financial Canyon", "downtown", 70.0f, 1.35f, 0x60a5fa, 0x818cf8},
      CityDef{"alpine_port", "Northport Oaks", "Nordic Timber & Alpine Viaduct", "alpine", 80.0f, 1.35f, 0x34d399, 0x2dd4bf},
  };
}

void HighwayWorld::initWeathers() {
  weathers_ = {
      WeatherPreset{
          WeatherId::Afternoon,
          "Afternoon",
          hexToVec3(0x2563eb),
          hexToVec3(0xbfe0f7),
          hexToVec3(0xb9daef),
          hexToVec3(0xfff8e7),
          Vec3{0.42f, 0.72f, -0.55f},
          195.0f,
          575.0f,
          1.45f,
          0.08f,
          1.0f,
          1.0f,
          false,
          false,
          false,
      },
      WeatherPreset{
          WeatherId::Sunset,
          "Sunset",
          hexToVec3(0x1e2b58),
          hexToVec3(0xf59e6c),
          hexToVec3(0xe29972),
          hexToVec3(0xffb36b),
          Vec3{0.62f, 0.19f, -0.76f},
          175.0f,
          545.0f,
          1.55f,
          0.65f,
          1.0f,
          1.05f,
          false,
          false,
          false,
      },
      WeatherPreset{
          WeatherId::Night,
          "Night",
          hexToVec3(0x050914),
          hexToVec3(0x182548),
          hexToVec3(0x131d38),
          hexToVec3(0x9cb4ff),
          Vec3{-0.45f, 0.26f, -0.85f},
          155.0f,
          495.0f,
          0.42f,
          1.0f,
          1.0f,
          1.15f,
          true,
          false,
          false,
      },
      WeatherPreset{
          WeatherId::Rain,
          "Rain",
          hexToVec3(0x354759),
          hexToVec3(0x7b8d9e),
          hexToVec3(0x738494),
          hexToVec3(0xcbd5e1),
          Vec3{0.30f, 0.55f, -0.60f},
          115.0f,
          420.0f,
          0.85f,
          0.72f,
          0.78f,
          1.25f,
          false,
          true,
          false,
      },
      WeatherPreset{
          WeatherId::NightRain,
          "Night Rain",
          hexToVec3(0x070b17),
          hexToVec3(0x1e2942),
          hexToVec3(0x172036),
          hexToVec3(0x7c93c4),
          Vec3{-0.35f, 0.35f, -0.80f},
          95.0f,
          385.0f,
          0.48f,
          1.0f,
          0.75f,
          1.35f,
          true,
          true,
          false,
      },
      WeatherPreset{
          WeatherId::Snow,
          "Snow",
          hexToVec3(0x7a90a8),
          hexToVec3(0xd5e1eb),
          hexToVec3(0xcad8e4),
          hexToVec3(0xf1f5f9),
          Vec3{0.32f, 0.58f, -0.62f},
          110.0f,
          410.0f,
          1.05f,
          0.70f,
          0.56f,
          1.40f,
          false,
          false,
          true,
      },
  };
}

void HighwayWorld::initOncoming() {
  struct ArchDim {
    const char* arch;
    float length;
    float width;
    float height;
    bool heavy;
    uint32_t color;
  };
  static constexpr ArchDim kTypes[8] = {
      {"sedan", 4.65f, 1.84f, 1.44f, false, 0xf1f5f9},
      {"hatchback", 4.10f, 1.78f, 1.46f, false, 0x1d4ed8},
      {"semi", 12.20f, 2.42f, 3.45f, true, 0xe2e8f0},
      {"suv", 4.82f, 1.94f, 1.72f, false, 0x334155},
      {"van", 6.35f, 2.16f, 2.52f, true, 0xf8fafc},
      {"bus", 11.40f, 2.45f, 3.30f, true, 0x1e3a8a},
      {"pickup", 5.38f, 2.00f, 1.82f, false, 0x991b1b},
      {"taxi", 4.66f, 1.84f, 1.46f, false, 0xfacc15},
  };

  oncoming_.clear();
  oncoming_.reserve(8);
  for (int i = 0; i < 8; ++i) {
    NpcVehicle npc;
    npc.id = 1000 + i;
    npc.archetype = kTypes[i].arch;
    npc.s = 60.0f + static_cast<float>(i) * 78.0f;
    npc.d = OPP_LANE_CENTERS[i % 3];
    npc.v = 24.0f + static_cast<float>(i % 4) * 3.2f;
    npc.length = kTypes[i].length;
    npc.width = kTypes[i].width;
    npc.height = kTypes[i].height;
    npc.isHeavy = kTypes[i].heavy;
    npc.colorHex = kTypes[i].color;
    npc.lane = i % 3;
    npc.targetLane = npc.lane;
    oncoming_.push_back(npc);
  }
}

void HighwayWorld::resetRoute() {
  hasActiveVisit_ = false;
  activeVisit_ = Visit{};
  completedVisits_.clear();
  pendingEvents_.clear();

  for (size_t i = 0; i < oncoming_.size(); ++i) {
    oncoming_[i].s = 60.0f + static_cast<float>(i) * 78.0f;
    oncoming_[i].d = OPP_LANE_CENTERS[i % 3];
  }
  updateLUT(0.0f);
}

HighwayWorld::RawExitSlot HighwayWorld::getRawExitSlot(int slot) const {
  const int k = std::max(0, slot);
  const float jitter =
      k == 0 ? 0.0f : std::round((hash01(static_cast<double>(k) * 19.7 + 4.3) - 0.5f) * 2.0f * EXIT_JITTER_HALF);
  const float exitS = FIRST_EXIT_S + static_cast<float>(k) * EXIT_STEP_S + jitter;
  const int cityIdx = k % static_cast<int>(cities_.size());
  return RawExitSlot{k, cityIdx, exitS};
}

std::array<HighwayWorld::CurvatureLobe, 6> HighwayWorld::buildVisitLobes(float forkS, int cityIndex) {
  const float urbanSign = (cityIndex % 2 == 0) ? 1.0f : -1.0f;
  const float kCity1 = -0.0060f * urbanSign;
  const float kCity2 = 0.0066f * urbanSign;
  const float kCity3 = -0.0054f * urbanSign;
  const float cityNet = (kCity1 * 240.0f + kCity2 * 254.0f + kCity3 * 240.0f) * 0.5f;
  const float rampInNet = (0.0112f * 170.0f - 0.0080f * 150.0f) * 0.5f;
  const float desiredRampOutNet = -(rampInNet + cityNet);
  const float kRampOut = clampf((2.0f * desiredRampOutNet) / 260.0f, -0.0115f, 0.0115f);

  return {{
      {forkS + 8.0f, 170.0f, 0.0112f},
      {forkS + 182.0f, 150.0f, -0.0080f},
      {forkS + 430.0f, 240.0f, kCity1},
      {forkS + 810.0f, 254.0f, kCity2},
      {forkS + 1230.0f, 240.0f, kCity3},
      {forkS + 1790.0f, 260.0f, kRampOut},
  }};
}

const HighwayWorld::Visit* HighwayWorld::findVisitAt(float s) const {
  if (hasActiveVisit_ && s >= activeVisit_.forkS && s < activeVisit_.endS) {
    return &activeVisit_;
  }
  for (const auto& v : completedVisits_) {
    if (s >= v.forkS && s < v.endS) return &v;
  }
  return nullptr;
}

const HighwayWorld::Visit* HighwayWorld::findVisitBySlot(int slot) const {
  if (hasActiveVisit_ && activeVisit_.slot == slot) return &activeVisit_;
  for (const auto& v : completedVisits_) {
    if (v.slot == slot) return &v;
  }
  return nullptr;
}

bool HighwayWorld::isSlotSuppressed(float exitS) const {
  if (hasActiveVisit_) {
    if (exitS >= activeVisit_.forkS - EXIT_SUPPRESS_BUFFER &&
        exitS <= activeVisit_.endS + EXIT_SUPPRESS_BUFFER) {
      return true;
    }
  }
  for (const auto& v : completedVisits_) {
    if (exitS >= v.forkS - EXIT_SUPPRESS_BUFFER && exitS <= v.endS + EXIT_SUPPRESS_BUFFER) {
      return true;
    }
  }
  return false;
}

HighwayWorld::RawExitSlot HighwayWorld::findNextValidSlot(float minS) const {
  int slot = (minS <= FIRST_EXIT_S - 300.0f)
                 ? 0
                 : std::max(0, static_cast<int>(std::floor((minS - FIRST_EXIT_S) / EXIT_STEP_S)) - 1);
  for (int guard = 0; guard < 200; ++guard) {
    const RawExitSlot info = getRawExitSlot(slot);
    if (info.exitS >= minS && !isSlotSuppressed(info.exitS)) {
      return info;
    }
    ++slot;
  }
  return getRawExitSlot(slot);
}

bool HighwayWorld::findActiveOrRecentExitForMerge(float s, RawExitSlot& outSlot) const {
  const int slot = (s <= FIRST_EXIT_S)
                       ? 0
                       : std::max(0, static_cast<int>(std::floor((s - FIRST_EXIT_S) / EXIT_STEP_S)) - 1);
  for (int k = std::max(0, slot - 1); k <= slot + 2; ++k) {
    const RawExitSlot info = getRawExitSlot(k);
    if (isSlotSuppressed(info.exitS)) continue;
    if (s >= info.exitS + 180.0f && s <= info.exitS + 430.0f) {
      outSlot = info;
      return true;
    }
  }
  return false;
}

bool HighwayWorld::findExitSlipWindowAt(float s, RawExitSlot& outSlot, const Visit*& outCommitted) const {
  const int slot = (s <= FIRST_EXIT_S)
                       ? 0
                       : std::max(0, static_cast<int>(std::floor((s - FIRST_EXIT_S) / EXIT_STEP_S)) - 1);
  for (int k = std::max(0, slot - 1); k <= slot + 2; ++k) {
    const RawExitSlot info = getRawExitSlot(k);
    const Visit* committed = findVisitBySlot(info.slot);
    if (committed) {
      if (s >= info.exitS - 280.0f && s <= committed->forkS) {
        outSlot = info;
        outCommitted = committed;
        return true;
      }
      continue;
    }
    if (isSlotSuppressed(info.exitS)) continue;
    if (s >= info.exitS - 280.0f && s <= info.exitS + 75.0f) {
      outSlot = info;
      outCommitted = nullptr;
      return true;
    }
  }
  return false;
}

bool HighwayWorld::isInsideAnyVisit(float s, float bufferBefore, float bufferAfter) const {
  if (hasActiveVisit_) {
    if (s >= activeVisit_.forkS - bufferBefore && s <= activeVisit_.endS + bufferAfter) return true;
  }
  for (const auto& v : completedVisits_) {
    if (s >= v.forkS - bufferBefore && s <= v.endS + bufferAfter) return true;
  }
  return false;
}

bool HighwayWorld::isNearInterchange(float s, float beforeM, float afterM, RawExitSlot* outSlot) const {
  const int slot = (s <= FIRST_EXIT_S)
                       ? 0
                       : std::max(0, static_cast<int>(std::floor((s - FIRST_EXIT_S) / EXIT_STEP_S)) - 1);
  for (int k = std::max(0, slot - 1); k <= slot + 2; ++k) {
    const RawExitSlot info = getRawExitSlot(k);
    if (isSlotSuppressed(info.exitS) && !findVisitBySlot(info.slot)) continue;
    if (s >= info.exitS - beforeM && s <= info.exitS + afterM) {
      if (outSlot) *outSlot = info;
      return true;
    }
  }
  return false;
}

HighwayWorld::TunnelSpan HighwayWorld::resolveTunnelSlot(int k) const {
  float tStart = kHighwayTunnelFirstS + static_cast<float>(k) * kHighwayTunnelStepS;
  for (int guard = 0; guard < 4; ++guard) {
    const int slot = std::max(0, static_cast<int>(std::floor((tStart - FIRST_EXIT_S) / EXIT_STEP_S)));
    bool shifted = false;
    for (int m = std::max(0, slot - 1); m <= slot + 2; ++m) {
      const RawExitSlot raw = getRawExitSlot(m);
      if (tStart + kHighwayTunnelLen >= raw.exitS - 450.0f && tStart <= raw.exitS + 520.0f) {
        tStart = raw.exitS + 560.0f;
        shifted = true;
        break;
      }
    }
    if (!shifted) break;
  }
  return TunnelSpan{tStart, tStart + kHighwayTunnelLen, false};
}

bool HighwayWorld::getHighwayTunnelAt(float s) const {
  if (s < kHighwayTunnelFirstS - 200.0f) return false;
  const Visit* visit = findVisitAt(s);
  if (visit) {
    if (cities_[visit->cityIdx].id == "spire_core") {
      const float tStart = visit->rampInEndS + 520.0f;
      const float tEnd = tStart + 160.0f;
      return s >= tStart && s <= tEnd;
    }
    return false;
  }
  const int slot = std::max(0, static_cast<int>(std::floor((s - kHighwayTunnelFirstS) / kHighwayTunnelStepS)));
  for (int k = std::max(0, slot - 1); k <= slot + 1; ++k) {
    const TunnelSpan tun = resolveTunnelSlot(k);
    if (isInsideAnyVisit(tun.startS + kHighwayTunnelLen * 0.5f, 220.0f, 220.0f)) continue;
    if (s >= tun.startS && s <= tun.endS) return true;
  }
  return false;
}

bool HighwayWorld::isOverpassAt(float s) const {
  const Visit* visit = findVisitAt(s);
  if (visit) {
    if (s >= visit->rampInEndS && s < visit->cityEndS) {
      if (cities_[visit->cityIdx].id == "spire_core") {
        const float pos[3] = {visit->rampInEndS + 260.0f, visit->rampInEndS + 860.0f, visit->rampInEndS + 1180.0f};
        for (float p : pos) {
          if (std::abs(s - p) < 7.5f) return true;
        }
      } else {
        const float pos[2] = {visit->rampInEndS + 440.0f, visit->rampInEndS + 1020.0f};
        for (float p : pos) {
          if (std::abs(s - p) < 7.5f) return true;
        }
      }
    }
    return false;
  }

  RawExitSlot nearInt{};
  if (isNearInterchange(s, 0.0f, 140.0f, &nearInt) &&
      !findVisitBySlot(nearInt.slot) &&
      std::abs(s - (nearInt.exitS + 95.0f)) < 8.5f) {
    return true;
  }

  if (s >= kHighwayOverpassFirstS - 100.0f) {
    const int slot = std::max(0, static_cast<int>(std::floor((s - kHighwayOverpassFirstS) / kHighwayOverpassStepS)));
    for (int k = std::max(0, slot - 1); k <= slot + 1; ++k) {
      const float bs = kHighwayOverpassFirstS + static_cast<float>(k) * kHighwayOverpassStepS;
      if (isNearInterchange(bs, 350.0f, 450.0f)) continue;
      if (isInsideAnyVisit(bs, 220.0f, 220.0f)) continue;
      if (getHighwayTunnelAt(bs)) continue;
      if (std::abs(s - bs) < 8.5f) return true;
    }
  }
  return false;
}

float HighwayWorld::getCurvature(float s) const {
  float k = baseCurvature(s);
  auto addVisit = [&](const Visit& v) {
    if (s <= v.forkS || s >= v.endS) return;
    for (const auto& lobe : v.lobes) {
      const float u = s - lobe.a;
      if (u > 0.0f && u < lobe.L) {
        k += (lobe.K * 0.5f) * (1.0f - std::cos((kTwoPi * u) / lobe.L));
      }
    }
  };
  if (hasActiveVisit_) addVisit(activeVisit_);
  for (const auto& v : completedVisits_) addVisit(v);
  return k;
}

float HighwayWorld::getHeading(float s) const {
  double h = baseHeadingD(static_cast<double>(s));
  auto addVisit = [&](const Visit& v) {
    if (s <= v.forkS) return;
    for (const auto& lobe : v.lobes) {
      const double u = static_cast<double>(s) - static_cast<double>(lobe.a);
      if (u <= 0.0) continue;
      const double L = static_cast<double>(lobe.L);
      const double K = static_cast<double>(lobe.K);
      if (u >= L) {
        h += K * L * 0.5;
      } else {
        h += (K * 0.5) * (u - (L / (2.0 * static_cast<double>(kPi))) *
                                   std::sin((2.0 * static_cast<double>(kPi) * u) / L));
      }
    }
  };
  if (hasActiveVisit_) addVisit(activeVisit_);
  for (const auto& v : completedVisits_) addVisit(v);
  return static_cast<float>(h);
}

float HighwayWorld::getElevation(float s) const {
  float e = baseElevation(s);
  auto addVisit = [&](const Visit& v) {
    if (s <= v.forkS || s >= v.endS) return;
    if (s < v.rampInEndS) {
      const float u = (s - v.forkS) / RAMP_IN_LEN;
      e += v.elevDrop * 0.5f * (1.0f - std::cos(kPi * u));
    } else if (s < v.cityEndS) {
      e += v.elevDrop;
    } else {
      const float u = (s - v.cityEndS) / RAMP_OUT_LEN;
      e += v.elevDrop * 0.5f * (1.0f + std::cos(kPi * u));
    }
  };
  if (hasActiveVisit_) addVisit(activeVisit_);
  for (const auto& v : completedVisits_) addVisit(v);
  return e;
}

float HighwayWorld::getSlope(float s) const {
  float sl = baseSlope(s);
  auto addVisit = [&](const Visit& v) {
    if (s <= v.forkS || s >= v.endS) return;
    if (s < v.rampInEndS) {
      const float u = (s - v.forkS) / RAMP_IN_LEN;
      sl += v.elevDrop * 0.5f * (kPi / RAMP_IN_LEN) * std::sin(kPi * u);
    } else if (s < v.cityEndS) {
      // flat inside city district
    } else {
      const float u = (s - v.cityEndS) / RAMP_OUT_LEN;
      sl += -v.elevDrop * 0.5f * (kPi / RAMP_OUT_LEN) * std::sin(kPi * u);
    }
  };
  if (hasActiveVisit_) addVisit(activeVisit_);
  for (const auto& v : completedVisits_) addVisit(v);
  return sl;
}

ZoneInfo HighwayWorld::getZoneInfo(float s) const {
  ZoneInfo info;
  const Visit* visit = findVisitAt(s);
  info.inTunnel = getHighwayTunnelAt(s);
  info.underOverpass = isOverpassAt(s);

  if (!visit) {
    info.zone = ZoneKind::Highway;
    info.city = nullptr;
    info.progress01 = 0.0f;
    return info;
  }

  info.city = &cities_[visit->cityIdx];
  if (s < visit->rampInEndS) {
    info.zone = ZoneKind::RampIn;
    info.progress01 = clampf((s - visit->forkS) / RAMP_IN_LEN, 0.0f, 1.0f);
  } else if (s < visit->cityEndS) {
    info.zone = ZoneKind::City;
    info.progress01 = clampf((s - visit->rampInEndS) / CITY_LEN, 0.0f, 1.0f);
  } else {
    info.zone = ZoneKind::RampOut;
    info.progress01 = clampf((s - visit->cityEndS) / RAMP_OUT_LEN, 0.0f, 1.0f);
  }
  return info;
}

ExitInfo HighwayWorld::getUpcomingExitInfo(float s) const {
  ExitInfo out;
  out.exitLaneCenterD = EXIT_LANE_CENTER_D;
  out.mergeLaneCenterD = MERGE_LANE_CENTER_D;

  const Visit* visit = findVisitAt(s);
  if (visit) {
    const RawExitSlot nextSlot = findNextValidSlot(visit->endS + EXIT_SUPPRESS_BUFFER);
    out.slot = nextSlot.slot;
    out.exitS = nextSlot.exitS;
    out.distToExit = nextSlot.exitS - s;
    out.inExitLaneWindow = false;
    out.inMergeWindow = false;
    out.mergeExitS = 0.0f;
    out.city = &cities_[nextSlot.cityIdx];
    return out;
  }

  const RawExitSlot nextSlot = findNextValidSlot(s - 20.0f);
  const Visit* committed = findVisitBySlot(nextSlot.slot);
  const float slipEnd = committed ? committed->forkS : nextSlot.exitS + 20.0f;

  out.slot = nextSlot.slot;
  out.exitS = nextSlot.exitS;
  out.distToExit = nextSlot.exitS - s;
  out.inExitLaneWindow = (s >= nextSlot.exitS - 280.0f && s <= slipEnd);
  out.city = &cities_[nextSlot.cityIdx];

  RawExitSlot mergeSlot{};
  if (findActiveOrRecentExitForMerge(s, mergeSlot)) {
    out.inMergeWindow = true;
    out.mergeExitS = mergeSlot.exitS;
  } else {
    out.inMergeWindow = false;
    out.mergeExitS = 0.0f;
  }
  return out;
}

RoadBounds HighwayWorld::getRoadBounds(float s) const {
  RoadBounds rb;
  rb.exitLaneCenterD = EXIT_LANE_CENTER_D;
  rb.mergeLaneCenterD = MERGE_LANE_CENTER_D;

  const float curv = getCurvature(s);
  const Visit* visit = findVisitAt(s);

  if (!visit) {
    rb.minD = -8.55f;
    rb.maxD = 9.55f;
    rb.shoulderLeftD = -7.25f;
    rb.shoulderRightD = 7.25f;
    rb.hasExitLane = false;
    rb.hasMergeLane = false;

    RawExitSlot slipInfo{};
    const Visit* committed = nullptr;
    if (findExitSlipWindowAt(s, slipInfo, committed)) {
      const float exS = slipInfo.exitS;
      if (committed) {
        const float w = smoothstepf(exS - 280.0f, exS - 220.0f, s);
        rb.maxD = lerpf(9.55f, 13.25f, w);
        rb.shoulderRightD = lerpf(7.25f, 11.35f, w);
        rb.hasExitLane = (s >= exS - 280.0f && s <= committed->forkS);
      } else {
        const float openW = smoothstepf(exS - 280.0f, exS - 220.0f, s);
        const float closeW = 1.0f - smoothstepf(exS + 20.0f, exS + 75.0f, s);
        const float w = std::min(openW, closeW);
        rb.maxD = lerpf(9.55f, 13.25f, w);
        rb.shoulderRightD = lerpf(7.25f, 11.35f, w);
        rb.hasExitLane = (s >= exS - 280.0f && s <= exS + 20.0f);
      }
    } else {
      RawExitSlot mergeInfo{};
      if (findActiveOrRecentExitForMerge(s, mergeInfo)) {
        const float exS = mergeInfo.exitS;
        const float openW = smoothstepf(exS + 180.0f, exS + 220.0f, s);
        const float closeW = 1.0f - smoothstepf(exS + 380.0f, exS + 430.0f, s);
        const float w = std::min(openW, closeW);
        rb.maxD = lerpf(9.55f, 13.25f, w);
        rb.shoulderRightD = lerpf(7.25f, 11.35f, w);
        rb.hasMergeLane = true;
      }
    }

    rb.bankAngle = clampf(curv * 3.5f, -0.04f, 0.04f);
    rb.speedLimitKmh = 110.0f;
    rb.zone = ZoneKind::Highway;
    return rb;
  }

  if (s < visit->rampInEndS) {
    const float funnelT = smoothstepf(visit->forkS, visit->forkS + 110.0f, s);
    rb.minD = lerpf(-8.55f, -8.15f, funnelT);
    rb.maxD = lerpf(13.25f, 8.85f, funnelT);
    rb.shoulderLeftD = lerpf(-7.25f, -7.55f, funnelT);
    rb.shoulderRightD = lerpf(11.35f, 7.55f, funnelT);

    const float enterRamp = smoothstepf(visit->forkS, visit->forkS + 40.0f, s);
    const float exitRamp = smoothstepf(visit->rampInEndS - 45.0f, visit->rampInEndS, s);
    const float rampBankGain = lerpf(lerpf(3.5f, 6.95f, enterRamp), 4.0f, exitRamp);
    rb.bankAngle = clampf(curv * rampBankGain, -0.08f, 0.08f);
    rb.speedLimitKmh = 80.0f;
    rb.zone = ZoneKind::RampIn;
    return rb;
  }

  if (s < visit->cityEndS) {
    rb.minD = -8.15f;
    rb.maxD = 8.85f;
    rb.shoulderLeftD = -7.55f;
    rb.shoulderRightD = 7.55f;
    rb.bankAngle = clampf(curv * 4.0f, -0.05f, 0.05f);
    rb.speedLimitKmh = cities_[visit->cityIdx].speedLimitKmh;
    rb.zone = ZoneKind::City;
    return rb;
  }

  const float outT = smoothstepf(visit->endS - 120.0f, visit->endS, s);
  rb.minD = lerpf(-8.15f, -8.55f, outT);
  rb.maxD = lerpf(8.85f, 9.55f, outT);
  rb.shoulderLeftD = lerpf(-7.55f, -7.25f, outT);
  rb.shoulderRightD = lerpf(7.55f, 7.25f, outT);

  const float enterOut = smoothstepf(visit->cityEndS, visit->cityEndS + 40.0f, s);
  const float exitOut = smoothstepf(visit->endS - 45.0f, visit->endS, s);
  const float rampOutGain = lerpf(lerpf(4.0f, 6.95f, enterOut), 3.5f, exitOut);
  rb.bankAngle = clampf(curv * rampOutGain, -0.08f, 0.08f);
  rb.speedLimitKmh = 80.0f;
  rb.zone = ZoneKind::RampOut;
  return rb;
}

bool HighwayWorld::isShoulderSpotBlocked(float s) const {
  if (isNearInterchange(s, 360.0f, 480.0f)) return true;
  if (isInsideAnyVisit(s, 140.0f, 140.0f)) return true;
  if (getHighwayTunnelAt(s)) return true;
  return false;
}

HighwayWorld::RadarSpot HighwayWorld::computeRadarBySlot(int slot) const {
  const int k = std::max(0, slot);
  const float jitter =
      k == 0 ? 0.0f : std::round((hash01(static_cast<double>(k) * 17.3 + 5.1) - 0.5f) * 600.0f);
  float radarS = kRadarFirstS + static_cast<float>(k) * kRadarStep + jitter;
  for (int guard = 0; guard < 12; ++guard) {
    if (!isShoulderSpotBlocked(radarS)) break;
    radarS += 460.0f;
  }
  const float limitKmh = kRadarLimitsKmh[k % 6];
  return RadarSpot{k, radarS, 0.0f, limitKmh, false};
}

HighwayWorld::RadarSpot HighwayWorld::getRadarInfo(float s) const {
  int slot = (s <= kRadarFirstS - 400.0f)
                 ? 0
                 : std::max(0, static_cast<int>(std::floor((s - kRadarFirstS) / kRadarStep)) - 1);
  RadarSpot info = computeRadarBySlot(slot);
  while (info.radarS < s) {
    ++slot;
    info = computeRadarBySlot(slot);
  }
  info.distToRadar = info.radarS - s;
  const ZoneInfo zi = getZoneInfo(s);
  if (zi.zone == ZoneKind::City && zi.city) {
    info.limitKmh = zi.city->speedLimitKmh;
    info.nearby = false;
  } else if (zi.zone == ZoneKind::RampIn || zi.zone == ZoneKind::RampOut) {
    info.limitKmh = 80.0f;
    info.nearby = false;
  } else {
    info.nearby = (info.distToRadar <= kRadarWarnDist);
  }
  return info;
}

float HighwayWorld::getRadarLimitKmh(float s, float* outDistM, bool* outNearby) const {
  const RadarSpot info = getRadarInfo(s);
  if (outDistM) *outDistM = info.distToRadar;
  if (outNearby) *outNearby = info.nearby;
  return info.limitKmh;
}

HighwayWorld::HazardSpot HighwayWorld::computeHazardBySlot(int slot) const {
  const int k = std::max(0, slot);
  const float jitter = std::round((hash01(static_cast<double>(k) * 29.7 + 3.4) - 0.5f) * 260.0f);
  float hazardS = kHazardFirstS + static_cast<float>(k) * kHazardStep + jitter;
  for (int guard = 0; guard < 12; ++guard) {
    const RadarSpot nearRadar = getRadarInfo(std::max(0.0f, hazardS - 200.0f));
    const bool tooCloseToRadar = std::abs(hazardS - nearRadar.radarS) < 180.0f;
    if (!tooCloseToRadar && !isShoulderSpotBlocked(hazardS)) break;
    hazardS += 380.0f;
  }
  return HazardSpot{k, hazardS, 0.0f, 8.72f, 4.65f, 1.86f};
}

HighwayWorld::HazardSpot HighwayWorld::getShoulderHazardInfo(float s) const {
  int slot = (s <= kHazardFirstS - 260.0f)
                 ? 0
                 : std::max(0, static_cast<int>(std::floor((s - kHazardFirstS) / kHazardStep)) - 1);
  HazardSpot info = computeHazardBySlot(slot);
  while (info.hazardS < s - 12.0f) {
    ++slot;
    info = computeHazardBySlot(slot);
  }
  info.distToHazard = info.hazardS - s;
  return info;
}

bool HighwayWorld::getShoulderHazard(float s, float* outS, float* outD, float* outLen, float* outW) const {
  const HazardSpot info = getShoulderHazardInfo(s);
  if (outS) *outS = info.hazardS;
  if (outD) *outD = info.d;
  if (outLen) *outLen = info.length;
  if (outW) *outW = info.width;
  return info.distToHazard >= -12.0f && info.distToHazard <= 500.0f;
}

void HighwayWorld::finalizeVisitIfNeeded(float playerS) {
  if (hasActiveVisit_ && playerS >= activeVisit_.endS) {
    Visit finished = activeVisit_;
    finished.completed = true;
    completedVisits_.push_back(finished);
    hasActiveVisit_ = false;
    pendingEvents_.push_back(GameEvent{
        "city_complete",
        static_cast<float>(finished.cityIdx),
        true,
        cities_[finished.cityIdx].id});
  }
}

bool HighwayWorld::checkExitCommit(float playerS, float playerD, const CityDef** outCity) {
  if (outCity) *outCity = nullptr;
  finalizeVisitIfNeeded(playerS);
  if (hasActiveVisit_) return false;

  const RawExitSlot nextSlot = findNextValidSlot(playerS - 25.0f);
  if (playerS >= nextSlot.exitS - 55.0f &&
      playerS <= nextSlot.exitS + 18.0f &&
      playerD >= 7.35f) {
    const float forkS = playerS + 20.0f;
    Visit v;
    v.slot = nextSlot.slot;
    v.cityIdx = nextSlot.cityIdx;
    v.exitS = nextSlot.exitS;
    v.forkS = forkS;
    v.rampInEndS = forkS + RAMP_IN_LEN;
    v.cityEndS = forkS + RAMP_IN_LEN + CITY_LEN;
    v.endS = forkS + TOTAL_VISIT_LEN;
    v.elevDrop = -4.4f;
    v.lobes = buildVisitLobes(forkS, nextSlot.slot);
    v.completed = false;

    activeVisit_ = v;
    hasActiveVisit_ = true;

    pendingEvents_.push_back(GameEvent{
        "city_enter",
        static_cast<float>(v.cityIdx),
        false,
        cities_[v.cityIdx].id});
    if (outCity) *outCity = &cities_[v.cityIdx];
    return true;
  }
  return false;
}

std::vector<GameEvent> HighwayWorld::consumeRouteEvents(float playerS) {
  finalizeVisitIfNeeded(playerS);
  std::vector<GameEvent> out;
  out.swap(pendingEvents_);
  return out;
}

void HighwayWorld::updateLUT(float s0) {
  const int baseIdx = static_cast<int>(std::floor(s0 / LUT_STEP));
  const int startIdx = baseIdx - LUT_BEHIND;
  const float startS = static_cast<float>(startIdx) * LUT_STEP;
  lutStartS_ = startS;

  const float h0 = getHeading(s0);
  const float e0 = getElevation(s0);

  const float anchorOffset = s0 - startS;
  const int anchorRow = std::clamp(static_cast<int>(std::floor(anchorOffset / LUT_STEP)), 0, LUT_ROWS - 1);

  float curX = 0.0f;
  float curZ = 0.0f;
  const float anchorS = startS + static_cast<float>(anchorRow) * LUT_STEP;
  const float midBackYaw = getHeading((s0 + anchorS) * 0.5f) - h0;
  const float backDs = anchorS - s0;
  curX += std::sin(midBackYaw) * backDs;
  curZ += -std::cos(midBackYaw) * backDs;
  lutX_[anchorRow] = curX;
  lutZ_[anchorRow] = curZ;
  lutY_[anchorRow] = getElevation(anchorS) - e0;
  lutYaw_[anchorRow] = getHeading(anchorS) - h0;
  lutBank_[anchorRow] = getRoadBounds(anchorS).bankAngle;

  for (int i = anchorRow - 1; i >= 0; --i) {
    const float sA = startS + static_cast<float>(i + 1) * LUT_STEP;
    const float sB = startS + static_cast<float>(i) * LUT_STEP;
    const float midYaw = getHeading((sA + sB) * 0.5f) - h0;
    curX -= std::sin(midYaw) * LUT_STEP;
    curZ -= -std::cos(midYaw) * LUT_STEP;
    lutX_[i] = curX;
    lutZ_[i] = curZ;
    lutY_[i] = getElevation(sB) - e0;
    lutYaw_[i] = getHeading(sB) - h0;
    lutBank_[i] = getRoadBounds(sB).bankAngle;
  }

  curX = lutX_[anchorRow];
  curZ = lutZ_[anchorRow];
  for (int i = anchorRow + 1; i < LUT_ROWS; ++i) {
    const float sA = startS + static_cast<float>(i - 1) * LUT_STEP;
    const float sB = startS + static_cast<float>(i) * LUT_STEP;
    const float midYaw = getHeading((sA + sB) * 0.5f) - h0;
    curX += std::sin(midYaw) * LUT_STEP;
    curZ += -std::cos(midYaw) * LUT_STEP;
    lutX_[i] = curX;
    lutZ_[i] = curZ;
    lutY_[i] = getElevation(sB) - e0;
    lutYaw_[i] = getHeading(sB) - h0;
    lutBank_[i] = getRoadBounds(sB).bankAngle;
  }
}

RoadPoint HighwayWorld::project(float s, float d, float yOffset) const {
  const float f = (s - lutStartS_) / LUT_STEP;
  int i0 = static_cast<int>(std::floor(f));
  float frac = f - static_cast<float>(i0);
  if (i0 < 0) {
    i0 = 0;
    frac = 0.0f;
  } else if (i0 >= LUT_ROWS - 1) {
    i0 = LUT_ROWS - 2;
    frac = 1.0f;
  }

  const float cx = lerpf(lutX_[i0], lutX_[i0 + 1], frac);
  const float cy = lerpf(lutY_[i0], lutY_[i0 + 1], frac);
  const float cz = lerpf(lutZ_[i0], lutZ_[i0 + 1], frac);
  const float yaw = lerpf(lutYaw_[i0], lutYaw_[i0 + 1], frac);
  const float bank = lerpf(lutBank_[i0], lutBank_[i0 + 1], frac);

  const float rx = std::cos(yaw);
  const float rz = std::sin(yaw);

  RoadPoint out;
  out.x = cx + rx * d;
  out.y = cy - d * bank + yOffset;
  out.z = cz + rz * d;
  out.yaw = yaw;
  out.pitch = std::atan2(lutY_[i0 + 1] - lutY_[i0], LUT_STEP);
  return out;
}

const WeatherPreset& HighwayWorld::getWeatherPreset(int index) const {
  const int n = static_cast<int>(weathers_.size());
  const int idx = ((index % n) + n) % n;
  return weathers_[idx];
}

int HighwayWorld::getWeatherCount() const {
  return static_cast<int>(weathers_.size());
}

const std::vector<CityDef>& HighwayWorld::getCities() const {
  return cities_;
}

const std::vector<NpcVehicle>& HighwayWorld::getOncomingTraffic() const {
  return oncoming_;
}

void HighwayWorld::stepOncomingTraffic(float s0, float dt) {
  if (dt <= 0.0f) return;
  const float clampedDt = std::min(dt, 0.05f);
  for (size_t i = 0; i < oncoming_.size(); ++i) {
    auto& oc = oncoming_[i];
    oc.s -= oc.v * clampedDt;
    if (oc.s < s0 - 140.0f) {
      oc.s = s0 + 500.0f + static_cast<float>((static_cast<int>(i) * 41) % 140);
      const int laneIdx = (static_cast<int>(i) + static_cast<int>(std::floor(s0 * 0.01f))) % 3;
      oc.lane = (laneIdx + 3) % 3;
      oc.targetLane = oc.lane;
      oc.d = OPP_LANE_CENTERS[oc.lane];
    } else if (oc.s > s0 + 660.0f) {
      oc.s -= 620.0f;
    }
  }
}

}  // namespace hw
