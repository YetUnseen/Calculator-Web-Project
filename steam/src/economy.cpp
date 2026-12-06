#include "economy.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <iomanip>
#include <sstream>

namespace hw {

namespace {

constexpr int kCrashUnlockTarget = 3;
constexpr const char* kSecretTruckId = "colossus_truck";

float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

std::string escapeJson(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 4);
  for (char c : s) {
    if (c == '"') out += "\\\"";
    else if (c == '\\') out += "\\\\";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else if (c == '\t') out += "\\t";
    else out += c;
  }
  return out;
}

void skipWs(const std::string& s, size_t& pos) {
  while (pos < s.size() && std::isspace(static_cast<unsigned char>(s[pos]))) {
    ++pos;
  }
}

bool parseString(const std::string& s, size_t& pos, std::string& out) {
  skipWs(s, pos);
  if (pos >= s.size() || s[pos] != '"') return false;
  ++pos;
  out.clear();
  while (pos < s.size()) {
    char c = s[pos++];
    if (c == '"') return true;
    if (c == '\\') {
      if (pos >= s.size()) return false;
      char esc = s[pos++];
      if (esc == '"' || esc == '\\' || esc == '/') out += esc;
      else if (esc == 'n') out += '\n';
      else if (esc == 'r') out += '\r';
      else if (esc == 't') out += '\t';
      else out += esc;
    } else {
      out += c;
    }
  }
  return false;
}

bool parseNumber(const std::string& s, size_t& pos, double& out) {
  skipWs(s, pos);
  size_t start = pos;
  if (pos < s.size() && (s[pos] == '-' || s[pos] == '+')) ++pos;
  bool hasDigit = false;
  while (pos < s.size() && (std::isdigit(static_cast<unsigned char>(s[pos])) ||
                            s[pos] == '.' || s[pos] == 'e' || s[pos] == 'E' ||
                            ((s[pos] == '-' || s[pos] == '+') && pos > start &&
                             (s[pos - 1] == 'e' || s[pos - 1] == 'E')))) {
    if (std::isdigit(static_cast<unsigned char>(s[pos]))) hasDigit = true;
    ++pos;
  }
  if (!hasDigit) return false;
  try {
    out = std::stod(s.substr(start, pos - start));
  } catch (...) {
    return false;
  }
  return std::isfinite(out);
}

bool skipUnknownValue(const std::string& s, size_t& pos);

bool parseStringArray(const std::string& s, size_t& pos, std::vector<std::string>& out) {
  skipWs(s, pos);
  if (pos >= s.size() || s[pos] != '[') return false;
  ++pos;
  out.clear();
  skipWs(s, pos);
  if (pos < s.size() && s[pos] == ']') {
    ++pos;
    return true;
  }
  while (pos < s.size()) {
    std::string elem;
    if (!parseString(s, pos, elem)) return false;
    out.push_back(elem);
    skipWs(s, pos);
    if (pos < s.size() && s[pos] == ',') {
      ++pos;
      continue;
    }
    if (pos < s.size() && s[pos] == ']') {
      ++pos;
      return true;
    }
    return false;
  }
  return false;
}

bool skipUnknownValue(const std::string& s, size_t& pos) {
  skipWs(s, pos);
  if (pos >= s.size()) return false;
  char c = s[pos];
  if (c == '"') {
    std::string dummy;
    return parseString(s, pos, dummy);
  }
  if (c == '{') {
    ++pos;
    skipWs(s, pos);
    if (pos < s.size() && s[pos] == '}') {
      ++pos;
      return true;
    }
    while (pos < s.size()) {
      std::string k;
      if (!parseString(s, pos, k)) return false;
      skipWs(s, pos);
      if (pos >= s.size() || s[pos] != ':') return false;
      ++pos;
      if (!skipUnknownValue(s, pos)) return false;
      skipWs(s, pos);
      if (pos < s.size() && s[pos] == ',') {
        ++pos;
        continue;
      }
      if (pos < s.size() && s[pos] == '}') {
        ++pos;
        return true;
      }
      return false;
    }
    return false;
  }
  if (c == '[') {
    ++pos;
    skipWs(s, pos);
    if (pos < s.size() && s[pos] == ']') {
      ++pos;
      return true;
    }
    while (pos < s.size()) {
      if (!skipUnknownValue(s, pos)) return false;
      skipWs(s, pos);
      if (pos < s.size() && s[pos] == ',') {
        ++pos;
        continue;
      }
      if (pos < s.size() && s[pos] == ']') {
        ++pos;
        return true;
      }
      return false;
    }
    return false;
  }
  if (s.compare(pos, 4, "true") == 0) {
    pos += 4;
    return true;
  }
  if (s.compare(pos, 5, "false") == 0) {
    pos += 5;
    return true;
  }
  if (s.compare(pos, 4, "null") == 0) {
    pos += 4;
    return true;
  }
  double num = 0.0;
  return parseNumber(s, pos, num);
}

}  // namespace

Economy::Economy() {
  initCars();
  ownedCars_.push_back("starter_hatch");
  activeCarId_ = "starter_hatch";
}

void Economy::initCars() {
  cars_ = {
      CarSpec{"starter_hatch", "Civic Touring", "Compact", "street", "hatchback", "i4",
              "Dependable daily compact hatchback. Light, nimble, and easy to place in traffic.",
              0, false, 192.0f, 5.5f, 14.5f, 1.00f, 1.00f, 1.00f, 0.55f, 4.10f, 1.78f, 1.46f, 0xcbd5e1},
      CarSpec{"sport_sedan", "Apex GT Sedan", "Sport Sedan", "street", "player_gt", "i6",
              "Balanced twin-scroll inline-6 grand tourer with crisp highway poise.",
              3500, false, 215.0f, 6.5f, 15.8f, 1.06f, 1.02f, 1.05f, 0.78f, 4.58f, 1.88f, 1.36f, 0x2563eb},
      CarSpec{"rally_hatch", "Stratos WRC Hatch", "Rally Spec", "street", "rally_hatch", "t5",
              "Widebody rally-homologation hatch with quad fog lamps and unstoppable wet/snow AWD grip.",
              5200, false, 222.0f, 7.1f, 16.4f, 1.16f, 1.30f, 1.15f, 0.96f, 4.18f, 1.88f, 1.46f, 0x1d4ed8},
      CarSpec{"awd_wagon", "Nordic Touring RS", "All-Weather AWD", "street", "wagon", "t5",
              "Turbo 5-cylinder AWD estate built to stay planted in heavy rain and snow.",
              7500, false, 230.0f, 7.3f, 16.5f, 1.12f, 1.24f, 1.18f, 0.92f, 4.78f, 1.86f, 1.48f, 0x0f766e},
      CarSpec{"jdm_coupe", "Skyline R-Spec", "Turbo Tuner", "sport", "jdm_coupe", "i6_high",
              "Twin-turbo inline-6 AWD icon with fierce boost response and sharp lane precision.",
              10500, false, 245.0f, 8.1f, 17.2f, 1.15f, 1.12f, 1.10f, 1.02f, 4.62f, 1.88f, 1.35f, 0x1d4ed8},
      CarSpec{"street_pickup", "Raptor SVT Street", "Sport Truck", "special", "sport_pickup", "v8",
              "Supercharged V8 performance pickup with heavy-duty frame and towering highway sightlines.",
              12000, false, 242.0f, 8.2f, 17.0f, 1.10f, 1.22f, 1.38f, 0.85f, 5.42f, 2.06f, 1.78f, 0xb91c1c},
      CarSpec{"m_coupe", "Bavaria Sport Coupe", "Performance Coupe", "sport", "coupe", "i6_high",
              "High-revving straight-six coupe with razor-sharp lane-change authority.",
              14000, false, 258.0f, 8.6f, 17.8f, 1.15f, 1.04f, 1.05f, 0.80f, 4.55f, 1.88f, 1.34f, 0xb91c1c},
      CarSpec{"drift_s15", "Silvia S-Spec Drift", "Drift Tuner", "sport", "drift_coupe", "i4",
              "Widebody turbo street-drift coupe with aggressive aero splitter, twin angled exhausts, and explosive mid-range boost.",
              15200, false, 260.0f, 8.8f, 18.0f, 1.20f, 1.06f, 1.08f, 1.06f, 4.54f, 1.96f, 1.30f, 0x7c3aed},
      CarSpec{"sport_suv", "Kodiak Trackhawk SUV", "Performance SUV", "special", "sport_suv", "v8",
              "Twin-turbo V8 AWD sport utility rocket with commanding grip in any storm.",
              16500, false, 262.0f, 8.9f, 18.0f, 1.14f, 1.26f, 1.32f, 0.90f, 4.90f, 2.02f, 1.66f, 0x181c24},
      CarSpec{"muscle_v8", "Titan V8 Muscle", "Muscle V8", "sport", "muscle", "v8",
              "Supercharged V8 fastback with brutal low-end torque and heavy highway presence.",
              19500, false, 268.0f, 9.2f, 18.2f, 1.13f, 1.02f, 1.20f, 0.72f, 4.80f, 1.96f, 1.38f, 0xea580c},
      CarSpec{"gt_v8", "Valkyrie GT V8", "Grand Tourer", "sport", "gt_v8", "v8",
              "Muscular twin-turbo V8 long-distance cruiser with effortless overtaking punch.",
              26000, false, 282.0f, 9.8f, 19.0f, 1.18f, 1.06f, 1.12f, 0.95f, 4.72f, 1.96f, 1.32f, 0x334155},
      CarSpec{"patrol_v8", "Interceptor Patrol", "Pursuit Unit", "special", "police", "v8",
              "Pursuit-spec highway interceptor with reinforced chassis and live emergency lightbar.",
              32000, false, 290.0f, 10.1f, 19.4f, 1.19f, 1.16f, 1.28f, 0.88f, 4.74f, 1.88f, 1.48f, 0x111827},
      CarSpec{"hyper_gt", "Hyperion Stradale", "Supercar", "super", "supercar", "v10",
              "Mid-engine V10 flagship with carbon aero stability and relentless top-end pull.",
              48000, false, 315.0f, 11.2f, 20.6f, 1.24f, 1.08f, 1.10f, 0.88f, 4.56f, 2.00f, 1.18f, 0xf59e0b},
      CarSpec{"volt_plaid", "Volt Plaid GT", "Electric Hyper-Sedan", "super", "ev_hyper", "ev_dual",
              "Sleek AWD electric flagship delivering violent instant torque, all-weather traction, and dual-inverter harmonic whine.",
              56000, false, 322.0f, 12.6f, 21.2f, 1.26f, 1.24f, 1.18f, 0.00f, 4.92f, 1.98f, 1.28f, 0xf1f5f9},
      CarSpec{"track_gt3", "Corsa GT3 RS", "Track Special", "super", "gt3", "v10",
              "Homologated swan-neck wing track special built for surgical high-speed lane darts.",
              64000, false, 326.0f, 11.7f, 21.8f, 1.32f, 1.12f, 1.08f, 0.86f, 4.58f, 2.02f, 1.24f, 0x15803d},
      CarSpec{"aether_hyper", "Aether RS Hyper", "Hypercar", "super", "hypercar", "v10",
              "Extreme twin-turbo V10 hypercar capable of 430 km/h with full factory upgrades.",
              85000, false, 341.0f, 12.2f, 22.0f, 1.28f, 1.10f, 1.12f, 1.10f, 4.68f, 2.04f, 1.15f, 0xf8fafc},
      CarSpec{"apex_prototype", "Valkyrie AMR-Pro", "Hyper Prototype", "super", "prototype", "v12",
              "Screaming V12 Le Mans hyper-prototype with dorsal aero fin and unmatched downforce.",
              125000, false, 360.0f, 13.0f, 23.0f, 1.36f, 1.14f, 1.15f, 1.12f, 4.78f, 2.08f, 1.08f, 0x06b6d4},
      CarSpec{kSecretTruckId, "Colossus 18-Wheeler", "Secret Heavy Rig", "special", "big_rig", "diesel_v8",
              "13.8-meter armored freight juggernaut with twin smoke stacks and thunderous air horn. Earned only by surviving 3 straight crashes.",
              0, true, 215.0f, 3.6f, 13.8f, 1.05f, 1.32f, 3.20f, 1.05f, 13.80f, 2.68f, 3.85f, 0xb91c1c},
  };
}

const CarSpec* Economy::findCar(const std::string& carId) const {
  for (const auto& c : cars_) {
    if (c.id == carId) return &c;
  }
  return nullptr;
}

const std::vector<CarSpec>& Economy::getAllCars() const {
  return cars_;
}

std::vector<CarSpec> Economy::getVisibleCars() const {
  std::vector<CarSpec> out;
  out.reserve(cars_.size());
  for (const auto& c : cars_) {
    if (!c.secretUnlock || isOwned(c.id)) {
      out.push_back(c);
    }
  }
  return out;
}

bool Economy::isOwned(const std::string& carId) const {
  return std::find(ownedCars_.begin(), ownedCars_.end(), carId) != ownedCars_.end();
}

const CarSpec& Economy::getActiveCarSpec() const {
  const CarSpec* found = findCar(activeCarId_);
  return found ? *found : cars_.front();
}

int Economy::getActiveCarIndex() const {
  for (size_t i = 0; i < cars_.size(); ++i) {
    if (cars_[i].id == activeCarId_) return static_cast<int>(i);
  }
  return 0;
}

bool Economy::selectCar(const std::string& carId) {
  if (!isOwned(carId)) return false;
  activeCarId_ = carId;
  return true;
}

bool Economy::buyCar(const std::string& carId) {
  const CarSpec* def = findCar(carId);
  if (!def) return false;
  if (isOwned(carId)) {
    activeCarId_ = carId;
    return true;
  }
  if (def->secretUnlock) return false;
  if (std::floor(bank_) < static_cast<double>(def->price)) return false;

  bank_ -= static_cast<double>(def->price);
  ownedCars_.push_back(carId);
  activeCarId_ = carId;
  return true;
}

void Economy::bumpStreak(float delta) {
  const float next = std::round((streakMult_ + delta) * 100.0f) / 100.0f;
  streakMult_ = clampf(next, 1.0f, 2.0f);
}

void Economy::awardDistance(float deltaMeters,
                            float speedKmh,
                            float weatherMult,
                            float zoneMult,
                            bool onShoulder) {
  if (deltaMeters <= 0.0f || speedKmh < 10.0f) return;
  const double km = static_cast<double>(deltaMeters) / 1000.0;
  totalDistanceKm_ += km;
  if (onShoulder) return;

  cleanMeters_ += deltaMeters;
  if (cleanMeters_ >= 500.0f) {
    const int steps = static_cast<int>(std::floor(cleanMeters_ / 500.0f));
    cleanMeters_ -= static_cast<float>(steps) * 500.0f;
    bumpStreak(static_cast<float>(steps) * 0.1f);
  }

  const float speedBonus = clampf(0.95f + std::max(0.0f, speedKmh - 50.0f) / 150.0f, 1.0f, 2.25f);
  const float wMult = (weatherMult > 0.0f ? weatherMult : 1.0f) * (zoneMult > 0.0f ? zoneMult : 1.0f);
  const double earned = km * 120.0 * static_cast<double>(speedBonus) *
                        static_cast<double>(wMult) * static_cast<double>(streakMult_);
  bank_ += earned;
}

double Economy::awardCleanPass(float relSpeedKmh, bool isClose, float weatherMult, float zoneMult) {
  ++cleanPasses_;
  const float base = isClose ? 70.0f : 45.0f;
  const float speedExtra = clampf((relSpeedKmh - 15.0f) * 0.4f, 0.0f, 35.0f);
  const float wMult = (weatherMult > 0.0f ? weatherMult : 1.0f) * (zoneMult > 0.0f ? zoneMult : 1.0f);
  const double earned = std::round(static_cast<double>(base + speedExtra) *
                                   static_cast<double>(wMult) * static_cast<double>(streakMult_));
  bumpStreak(0.08f);
  bank_ += earned;
  return earned;
}

double Economy::awardThreadNeedle(float weatherMult, float zoneMult) {
  ++cleanPasses_;
  const float wMult = (weatherMult > 0.0f ? weatherMult : 1.0f) * (zoneMult > 0.0f ? zoneMult : 1.0f);
  const double earned = std::round(115.0 * static_cast<double>(wMult) * static_cast<double>(streakMult_));
  bumpStreak(0.12f);
  bank_ += earned;
  return earned;
}

double Economy::awardSlipstreamBonus(float weatherMult, float zoneMult) {
  const float wMult = (weatherMult > 0.0f ? weatherMult : 1.0f) * (zoneMult > 0.0f ? zoneMult : 1.0f);
  const double earned = std::round(65.0 * static_cast<double>(wMult) * static_cast<double>(streakMult_));
  bank_ += earned;
  return earned;
}

double Economy::awardCityArrival(const std::string& cityId, const std::string& /*cityName*/) {
  ++citiesVisited_;
  if (!cityId.empty()) visitedCityIds_.insert(cityId);
  const double earned = std::round(450.0 * static_cast<double>(streakMult_));
  bank_ += earned;
  return earned;
}

double Economy::awardCityComplete(const std::string& cityId, const std::string& /*cityName*/) {
  if (!cityId.empty()) visitedCityIds_.insert(cityId);
  const double earned = std::round(950.0 * static_cast<double>(streakMult_));
  bank_ += earned;
  return earned;
}

void Economy::onCollision() {
  streakMult_ = 1.0f;
  cleanMeters_ = 0.0f;
}

bool Economy::recordCrash() {
  onCollision();
  ++crashStreak_;
  if (crashStreak_ >= kCrashUnlockTarget && !isOwned(kSecretTruckId)) {
    ownedCars_.push_back(kSecretTruckId);
    return true;
  }
  return false;
}

void Economy::resetCrashStreak() {
  crashStreak_ = 0;
}

void Economy::decayStreak(float amount) {
  cleanMeters_ = 0.0f;
  if (streakMult_ > 1.0f) {
    const float next = std::round((streakMult_ - amount) * 100.0f) / 100.0f;
    streakMult_ = std::max(1.0f, next);
  }
}

double Economy::getBank() const {
  return bank_;
}

float Economy::getStreakMult() const {
  return streakMult_;
}

int Economy::getCleanPasses() const {
  return cleanPasses_;
}

int Economy::getCitiesVisited() const {
  return citiesVisited_;
}

int Economy::getUniqueCitiesCount() const {
  return static_cast<int>(visitedCityIds_.size());
}

int Economy::getCrashStreak() const {
  return crashStreak_;
}

std::string Economy::serializeJson() const {
  std::ostringstream oss;
  oss << std::fixed << std::setprecision(2);
  oss << "{";
  oss << "\"bank\":" << bank_ << ",";
  oss << "\"activeCarId\":\"" << escapeJson(activeCarId_) << "\",";
  oss << "\"ownedCars\":[";
  for (size_t i = 0; i < ownedCars_.size(); ++i) {
    if (i > 0) oss << ",";
    oss << "\"" << escapeJson(ownedCars_[i]) << "\"";
  }
  oss << "],";
  oss << "\"crashStreak\":" << crashStreak_ << ",";
  oss << "\"citiesVisited\":" << citiesVisited_ << ",";
  oss << "\"cleanPasses\":" << cleanPasses_ << ",";
  oss << "\"totalDistanceKm\":" << totalDistanceKm_ << ",";
  oss << "\"visitedCityIds\":[";
  bool firstCity = true;
  for (const auto& cid : visitedCityIds_) {
    if (!firstCity) oss << ",";
    firstCity = false;
    oss << "\"" << escapeJson(cid) << "\"";
  }
  oss << "]";
  oss << "}";
  return oss.str();
}

bool Economy::deserializeJson(const std::string& json) {
  size_t pos = 0;
  skipWs(json, pos);
  if (pos >= json.size() || json[pos] != '{') return false;
  ++pos;

  double nextBank = 0.0;
  std::string nextActive = "starter_hatch";
  std::vector<std::string> nextOwned;
  int nextCrashStreak = 0;
  int nextCitiesVisited = 0;
  int nextCleanPasses = 0;
  double nextDistKm = 0.0;
  std::set<std::string> nextVisitedIds;

  skipWs(json, pos);
  if (pos < json.size() && json[pos] == '}') {
    ++pos;
    skipWs(json, pos);
    return pos == json.size();
  }

  while (pos < json.size()) {
    std::string key;
    if (!parseString(json, pos, key)) return false;
    skipWs(json, pos);
    if (pos >= json.size() || json[pos] != ':') return false;
    ++pos;

    if (key == "bank") {
      double v = 0.0;
      if (!parseNumber(json, pos, v)) return false;
      nextBank = std::max(0.0, v);
    } else if (key == "activeCarId") {
      if (!parseString(json, pos, nextActive)) return false;
    } else if (key == "ownedCars") {
      std::vector<std::string> arr;
      if (!parseStringArray(json, pos, arr)) return false;
      for (const auto& id : arr) {
        if (findCar(id) != nullptr &&
            std::find(nextOwned.begin(), nextOwned.end(), id) == nextOwned.end()) {
          nextOwned.push_back(id);
        }
      }
    } else if (key == "crashStreak") {
      double v = 0.0;
      if (!parseNumber(json, pos, v)) return false;
      nextCrashStreak = std::max(0, static_cast<int>(std::floor(v)));
    } else if (key == "citiesVisited") {
      double v = 0.0;
      if (!parseNumber(json, pos, v)) return false;
      nextCitiesVisited = std::max(0, static_cast<int>(std::floor(v)));
    } else if (key == "cleanPasses") {
      double v = 0.0;
      if (!parseNumber(json, pos, v)) return false;
      nextCleanPasses = std::max(0, static_cast<int>(std::floor(v)));
    } else if (key == "totalDistanceKm") {
      double v = 0.0;
      if (!parseNumber(json, pos, v)) return false;
      nextDistKm = std::max(0.0, v);
    } else if (key == "visitedCityIds") {
      std::vector<std::string> arr;
      if (!parseStringArray(json, pos, arr)) return false;
      for (const auto& cid : arr) {
        if (!cid.empty()) nextVisitedIds.insert(cid);
      }
    } else {
      if (!skipUnknownValue(json, pos)) return false;
    }

    skipWs(json, pos);
    if (pos < json.size() && json[pos] == ',') {
      ++pos;
      continue;
    }
    if (pos < json.size() && json[pos] == '}') {
      ++pos;
      break;
    }
    return false;
  }

  skipWs(json, pos);
  if (pos != json.size()) return false;

  if (std::find(nextOwned.begin(), nextOwned.end(), "starter_hatch") == nextOwned.end()) {
    nextOwned.insert(nextOwned.begin(), "starter_hatch");
  }
  if (std::find(nextOwned.begin(), nextOwned.end(), nextActive) == nextOwned.end()) {
    nextActive = "starter_hatch";
  }

  bank_ = nextBank;
  ownedCars_ = std::move(nextOwned);
  activeCarId_ = nextActive;
  crashStreak_ = nextCrashStreak;
  citiesVisited_ = nextCitiesVisited;
  cleanPasses_ = nextCleanPasses;
  totalDistanceKm_ = nextDistKm;
  visitedCityIds_ = std::move(nextVisitedIds);
  return true;
}

}  // namespace hw
