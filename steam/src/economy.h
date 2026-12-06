#pragma once

#include "types.h"

#include <set>
#include <string>
#include <vector>

namespace hw {

class Economy {
 public:
  Economy();

  const std::vector<CarSpec>& getAllCars() const;
  std::vector<CarSpec> getVisibleCars() const;

  bool isOwned(const std::string& carId) const;
  const CarSpec& getActiveCarSpec() const;
  int getActiveCarIndex() const;

  bool selectCar(const std::string& carId);
  bool buyCar(const std::string& carId);

  void awardDistance(float deltaMeters,
                     float speedKmh,
                     float weatherMult,
                     float zoneMult,
                     bool onShoulder);
  double awardCleanPass(float relSpeedKmh, bool isClose, float weatherMult, float zoneMult);
  double awardThreadNeedle(float weatherMult, float zoneMult);
  double awardSlipstreamBonus(float weatherMult, float zoneMult);
  double awardCityArrival(const std::string& cityId, const std::string& cityName);
  double awardCityComplete(const std::string& cityId, const std::string& cityName);

  void onCollision();
  bool recordCrash();
  void resetCrashStreak();
  void decayStreak(float amount);

  double getBank() const;
  float getStreakMult() const;
  int getCleanPasses() const;
  int getCitiesVisited() const;
  int getUniqueCitiesCount() const;
  int getCrashStreak() const;

  std::string serializeJson() const;
  bool deserializeJson(const std::string& json);

 private:
  std::vector<CarSpec> cars_;
  double bank_ = 0.0;
  std::string activeCarId_ = "starter_hatch";
  std::vector<std::string> ownedCars_;
  float streakMult_ = 1.0f;
  float cleanMeters_ = 0.0f;
  int cleanPasses_ = 0;
  int crashStreak_ = 0;
  int citiesVisited_ = 0;
  double totalDistanceKm_ = 0.0;
  std::set<std::string> visitedCityIds_;

  void initCars();
  const CarSpec* findCar(const std::string& carId) const;
  void bumpStreak(float delta);
};

}  // namespace hw
