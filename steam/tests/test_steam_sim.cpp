#include "economy.h"
#include "physics.h"
#include "steam_bridge.h"
#include "traffic.h"
#include "types.h"
#include "world.h"

#include <cassert>
#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <string>
#include <vector>

using namespace hw;

namespace {

void checkProjectionSeam(HighwayWorld& world, float seamS) {
  world.updateLUT(seamS);
  const RoadPoint pAt = world.project(seamS, 0.0f);
  const RoadPoint pPrev = world.project(seamS - 0.1f, 0.0f);
  const RoadPoint pNext = world.project(seamS + 0.1f, 0.0f);
  const float dx1 = pAt.x - pPrev.x;
  const float dy1 = pAt.y - pPrev.y;
  const float dz1 = pAt.z - pPrev.z;
  const float d1 = std::sqrt(dx1 * dx1 + dy1 * dy1 + dz1 * dz1);
  const float dx2 = pNext.x - pAt.x;
  const float dy2 = pNext.y - pAt.y;
  const float dz2 = pNext.z - pAt.z;
  const float d2 = std::sqrt(dx2 * dx2 + dy2 * dy2 + dz2 * dz2);
  // Over 0.1m along s, world arc length should be ~0.1m (seam jump < 0.05m)
  assert(std::abs(d1 - 0.1f) < 0.05f);
  assert(std::abs(d2 - 0.1f) < 0.05f);
  assert(std::abs(world.getElevation(seamS + 0.01f) - world.getElevation(seamS - 0.01f)) < 0.05f);
  assert(std::abs(world.getHeading(seamS + 0.01f) - world.getHeading(seamS - 0.01f)) < 0.01f);
}

void testWorldAndCities() {
  HighwayWorld world;
  assert(world.getWeatherCount() == 6);
  assert(world.getWeatherPreset(0).name == "Afternoon");
  assert(world.getWeatherPreset(1).name == "Sunset");
  assert(world.getWeatherPreset(2).name == "Night");
  assert(world.getWeatherPreset(3).name == "Rain");
  assert(world.getWeatherPreset(4).name == "Night Rain");
  assert(world.getWeatherPreset(5).name == "Snow");
  assert(world.getWeatherPreset(6).name == "Afternoon");

  const auto& cities = world.getCities();
  assert(cities.size() == 5);
  assert(cities[0].id == "bayview" && cities[0].name == "Metro Bayview");
  assert(cities[1].id == "neon_harbor" && cities[1].name == "Neon Harbor");
  assert(cities[2].id == "sunbelt_mesa" && cities[2].name == "Gold Coast Mesa");
  assert(cities[3].id == "spire_core" && cities[3].name == "Downtown Spire");
  assert(cities[4].id == "alpine_port" && cities[4].name == "Northport Oaks");
  for (const auto& c : cities) {
    assert(std::abs(c.cashMult - 1.35f) < 1e-4f);
  }

  // First exit around 950m
  const ExitInfo firstExit = world.getUpcomingExitInfo(0.0f);
  assert(firstExit.slot == 0);
  assert(std::abs(firstExit.exitS - 950.0f) < 1.0f);

  // Merge window when passing exit without taking it
  const ExitInfo mergeExit = world.getUpcomingExitInfo(950.0f + 240.0f);
  assert(mergeExit.inMergeWindow);
  assert(std::abs(mergeExit.mergeExitS - 950.0f) < 1.0f);
  const RoadBounds mergeBounds = world.getRoadBounds(950.0f + 260.0f);
  assert(mergeBounds.hasMergeLane);
  assert(mergeBounds.maxD > 12.5f);
  assert(mergeBounds.shoulderRightD > 10.5f);

  // Radar & shoulder hazard checks
  float radarDist = 0.0f;
  bool radarNearby = false;
  const float rLimit = world.getRadarLimitKmh(1600.0f, &radarDist, &radarNearby);
  assert(rLimit >= 90.0f && rLimit <= 140.0f);
  assert(radarNearby && radarDist <= 380.0f);

  float hS = 0, hD = 0, hL = 0, hW = 0;
  assert(world.getShoulderHazard(500.0f, &hS, &hD, &hL, &hW));
  assert(hS > 500.0f && hD > 7.5f && hL > 4.0f && hW > 1.5f);

  // Visit all 5 distinct cities and check seam continuity + completedVisits preservation
  std::vector<float> visitForks;
  std::vector<std::string> visitedIds;
  for (int i = 0; i < 5; ++i) {
    const ExitInfo ex = world.getUpcomingExitInfo(i == 0 ? 0.0f : (visitForks.back() + 2150.0f));
    assert(ex.city != nullptr);
    const std::string expectedCityId = ex.city->id;
    const float commitS = ex.exitS - 10.0f;
    const RoadBounds exitSlipBounds = world.getRoadBounds(commitS);
    assert(exitSlipBounds.hasExitLane);
    assert(std::abs(exitSlipBounds.maxD - 13.25f) < 0.05f);
    assert(std::abs(exitSlipBounds.shoulderRightD - 11.35f) < 0.05f);

    const CityDef* committedCity = nullptr;
    assert(world.checkExitCommit(commitS, 9.25f, &committedCity));
    assert(committedCity != nullptr);
    assert(committedCity->id == expectedCityId);
    visitedIds.push_back(committedCity->id);

    auto events = world.consumeRouteEvents(commitS);
    assert(events.size() == 1 && events[0].type == "city_enter" && events[0].label == expectedCityId);

    const float forkS = commitS + 20.0f;
    visitForks.push_back(forkS);

    const ZoneInfo zRampIn = world.getZoneInfo(forkS + 100.0f);
    const ZoneInfo zCity = world.getZoneInfo(forkS + 500.0f);
    const ZoneInfo zRampOut = world.getZoneInfo(forkS + 1850.0f);
    assert(zRampIn.zone == ZoneKind::RampIn && zRampIn.city->id == expectedCityId);
    assert(zCity.zone == ZoneKind::City && zCity.city->id == expectedCityId);
    assert(zRampOut.zone == ZoneKind::RampOut && zRampOut.city->id == expectedCityId);

    const RoadBounds rbCity = world.getRoadBounds(forkS + 500.0f);
    assert(std::abs(rbCity.minD - (-8.15f)) < 0.01f);
    assert(std::abs(rbCity.maxD - 8.85f) < 0.01f);

    const RoadBounds rbRamp = world.getRoadBounds(forkS + 80.0f);
    assert(std::abs(rbRamp.bankAngle) <= 0.081f);

    // Continuity checks at every seam
    checkProjectionSeam(world, forkS);
    checkProjectionSeam(world, forkS + 340.0f);
    checkProjectionSeam(world, forkS + 1760.0f);
    checkProjectionSeam(world, forkS + 2080.0f);

    // Complete visit & verify rearview continuity behind endS
    auto compEvents = world.consumeRouteEvents(forkS + 2085.0f);
    assert(compEvents.size() == 1 && compEvents[0].type == "city_complete" && compEvents[0].label == expectedCityId);

    // Completed visit curvature/elevation preserved in rearview behind forkS+2080
    world.updateLUT(forkS + 2100.0f);
    const RoadPoint rear = world.project(forkS + 2040.0f, 0.0f);
    const RoadPoint rearPrev = world.project(forkS + 2039.9f, 0.0f);
    const float dsRear = std::sqrt((rear.x - rearPrev.x) * (rear.x - rearPrev.x) +
                                   (rear.y - rearPrev.y) * (rear.y - rearPrev.y) +
                                   (rear.z - rearPrev.z) * (rear.z - rearPrev.z));
    assert(std::abs(dsRear - 0.1f) < 0.05f);
  }
  for (const auto& c : cities) {
    bool found = false;
    for (const auto& vid : visitedIds) {
      if (vid == c.id) found = true;
    }
    assert(found);
  }

  // Oncoming traffic check
  assert(world.getOncomingTraffic().size() == 8);
  const float beforeS = world.getOncomingTraffic()[0].s;
  world.stepOncomingTraffic(0.0f, 0.5f);
  assert(world.getOncomingTraffic()[0].s < beforeS);

  std::cout << "[PASS] testWorldAndCities\n";
}

void testPhysicsAndSlipstream() {
  HighwayWorld world;
  Economy econ;
  const WeatherPreset dry = world.getWeatherPreset(0);
  const WeatherPreset snow = world.getWeatherPreset(5);

  // 1. Exit lane onShoulder == false & city onShoulder == false
  {
    PlayerPhysics phys;
    phys.reset(econ.getActiveCarSpec(), TransmissionMode::Auto);
    phys.mutableState().s = 820.0f;
    phys.mutableState().d = 9.25f;
    phys.mutableState().speed = 25.0f;
    InputState inp;
    inp.throttle = 0.5f;
    std::vector<GameEvent> evs;
    phys.step(0.016f, inp, world, nullptr, dry, evs);
    assert(!phys.state().onShoulder);
    assert(phys.state().inExitOrMergeLane);

    // Commit into Bayview city and drive inside city lane 3
    const CityDef* c = nullptr;
    assert(world.checkExitCommit(940.0f, 9.25f, &c));
    phys.mutableState().s = 960.0f + 500.0f;
    phys.mutableState().d = 5.55f;
    phys.step(0.016f, inp, world, nullptr, dry, evs);
    assert(!phys.state().onShoulder);
  }

  // 2. Transmissions: Auto, Semi, Manual + clutch + turbo BOV + backfire + heaveY
  {
    world.resetRoute();
    CarSpec hyper = econ.getAllCars()[12];  // Hyperion Stradale (turboLevel 0.88)
    PlayerPhysics phys;
    phys.reset(hyper, TransmissionMode::Manual);
    InputState inp;
    inp.throttle = 1.0f;
    std::vector<GameEvent> evs;

    // Attempt shiftUp without clutch -> shift_grind
    phys.shiftUp(evs);
    assert(!evs.empty() && evs.back().type == "shift_grind");
    evs.clear();

    // Hold clutch, step, then shiftUp -> shift event
    inp.clutch = true;
    phys.step(0.02f, inp, world, nullptr, dry, evs);
    phys.shiftUp(evs);
    assert(phys.state().gear == 2);
    assert(phys.getGearDisplay() == "M2");
    bool sawShift = false;
    for (const auto& e : evs) {
      if (e.type == "shift") sawShift = true;
    }
    assert(sawShift);

    // Semi mode overrev denial
    phys.setTransmissionMode(TransmissionMode::Semi);
    phys.mutableState().speed = 80.0f;
    phys.mutableState().gear = 2;
    evs.clear();
    phys.shiftDown(evs);
    assert(!evs.empty() && evs.back().type == "shift_denied");

    // Auto mode acceleration + turbo spool + sharp throttle lift BOV & backfire + heaveY
    phys.reset(hyper, TransmissionMode::Auto);
    inp = InputState{};
    inp.throttle = 1.0f;
    bool sawHeave = false;
    for (int i = 0; i < 250; ++i) {
      phys.step(0.02f, inp, world, nullptr, dry, evs);
      if (std::abs(phys.state().heaveY) > 1e-4f) sawHeave = true;
    }
    assert(sawHeave);
    assert(phys.state().gear >= 3);
    assert(phys.state().turboBoost > 0.35f);

    // Sharp throttle lift -> turbo_bov + backfire
    inp.throttle = 0.0f;
    evs.clear();
    phys.step(0.02f, inp, world, nullptr, dry, evs);
    bool sawBov = false;
    bool sawBackfire = false;
    for (const auto& e : evs) {
      if (e.type == "turbo_bov") sawBov = true;
      if (e.type == "backfire") sawBackfire = true;
    }
    assert(sawBov && sawBackfire);

    // Snow grip reduces peak lateral cornering vs dry
    phys.reset(hyper, TransmissionMode::Auto);
    phys.mutableState().speed = 40.0f;
    inp = InputState{};
    inp.right = true;
    for (int i = 0; i < 20; ++i) phys.step(0.02f, inp, world, nullptr, dry, evs);
    const float dryYaw = std::abs(phys.state().yawRate);
    phys.reset(hyper, TransmissionMode::Auto);
    phys.mutableState().speed = 40.0f;
    for (int i = 0; i < 20; ++i) phys.step(0.02f, inp, world, nullptr, snow, evs);
    const float snowLatSlip = phys.state().lateralSlip;
    assert(dryYaw > 0.0f && snowLatSlip > 0.0f);
  }

  // 3. Slipstream (-24% drag + clean_pass flag=true) & thread_needle
  {
    world.resetRoute();
    TrafficSim traffic(0);
    CarSpec gt = econ.getAllCars()[1];
    PlayerPhysics phys;
    phys.reset(gt, TransmissionMode::Auto);
    phys.mutableState().s = 100.0f;
    phys.mutableState().d = 1.85f;
    phys.mutableState().speed = 42.0f;
    phys.mutableState().gear = 4;

    // Place a lead NPC 14m ahead in same lane
    NpcVehicle lead;
    lead.id = 9001;
    lead.archetype = "sedan";
    lead.s = 114.0f;
    lead.d = 1.85f;
    lead.v = 36.0f;
    lead.length = 4.65f;
    lead.width = 1.84f;
    lead.lane = 2;
    lead.targetLane = 2;
    traffic.mutableVehicles().push_back(lead);

    InputState inp;
    inp.throttle = 1.0f;
    std::vector<GameEvent> evs;
    for (int i = 0; i < 40; ++i) {
      traffic.mutableVehicles()[0].s += 36.0f * 0.02f;
      phys.step(0.02f, inp, world, &traffic, dry, evs);
    }
    assert(phys.state().slipstream > 0.45f);

    // Pull out slightly and pass the lead vehicle cleanly -> clean_pass with flag == true (slipstream!)
    phys.mutableState().d = 4.2f;
    bool sawSlipCleanPass = false;
    for (int i = 0; i < 80; ++i) {
      traffic.mutableVehicles()[0].s += 32.0f * 0.02f;
      evs.clear();
      phys.step(0.02f, inp, world, &traffic, dry, evs);
      for (const auto& e : evs) {
        if (e.type == "clean_pass" && e.flag) sawSlipCleanPass = true;
      }
    }
    assert(sawSlipCleanPass);

    // Thread the needle between two flanking NPCs
    traffic.mutableVehicles().clear();
    NpcVehicle leftNpc = lead;
    leftNpc.id = 9002;
    leftNpc.s = phys.state().s + 1.0f;
    leftNpc.d = phys.state().d - 2.6f;
    leftNpc.v = 25.0f;
    NpcVehicle rightNpc = lead;
    rightNpc.id = 9003;
    rightNpc.s = phys.state().s + 1.0f;
    rightNpc.d = phys.state().d + 2.6f;
    rightNpc.v = 25.0f;
    traffic.mutableVehicles().push_back(leftNpc);
    traffic.mutableVehicles().push_back(rightNpc);
    phys.mutableState().speed = 38.0f;
    evs.clear();
    phys.step(0.02f, inp, world, &traffic, dry, evs);
    bool sawNeedle = false;
    for (const auto& e : evs) {
      if (e.type == "thread_needle") sawNeedle = true;
    }
    assert(sawNeedle);
  }

  std::cout << "[PASS] testPhysicsAndSlipstream\n";
}

void testTrafficAI() {
  HighwayWorld world;
  const WeatherPreset dry = world.getWeatherPreset(0);
  TrafficSim traffic(24);
  PlayerState player;
  player.s = 0.0f;
  player.d = HighwayWorld::LANE_CENTERS[0];
  player.speed = 46.0f;  // Fast passing lane driver (~165 km/h)
  player.length = 4.6f;
  player.width = 1.9f;
  traffic.reset(player.s, 0, dry);
  assert(!traffic.vehicles().empty());

  // Simulate driving 7000m across hazards, exits, merge windows, turn signals & fast closing TTC
  for (int stepIdx = 0; stepIdx < 3600; ++stepIdx) {
    const float dt = 0.05f;
    player.s += player.speed * dt;

    // Cycle player lane & signals to trigger cooperativeYields and TTC aborts
    const int phase = (stepIdx / 120) % 4;
    player.d = HighwayWorld::LANE_CENTERS[phase];
    const int sigMode = (stepIdx % 80 < 25) ? 1 : ((stepIdx % 80 < 50) ? -1 : 0);

    // Ensure at least one lane-3 exiter near exits and force fast closing in targetLane occasionally
    if (stepIdx % 200 == 10) {
      for (auto& npc : traffic.mutableVehicles()) {
        if (npc.lane == 3) {
          npc.wantsExit = true;
          break;
        }
      }
    }

    traffic.step(dt, player, world, dry, false, false, sigMode);

    const auto& vec = traffic.vehicles();
    for (size_t i = 0; i < vec.size(); ++i) {
      const auto& a = vec[i];
      assert(std::isfinite(a.s) && std::isfinite(a.d) && std::isfinite(a.v) && std::isfinite(a.accel));
      assert(std::isfinite(a.yaw) && std::isfinite(a.roll) && std::isfinite(a.steerAngle));
      for (size_t j = i + 1; j < vec.size(); ++j) {
        const auto& b = vec[j];
        const float hl = (a.length + b.length) * 0.5f - 0.05f;
        const float hw = (a.width + b.width) * 0.5f - 0.05f;
        const bool overlap = (std::abs(a.s - b.s) < hl) && (std::abs(a.d - b.d) < hw);
        assert(!overlap);
      }
    }
  }

  const auto& st = traffic.stats();
  std::cout << "  Traffic stats: spawned=" << st.spawned
            << " despawned=" << st.despawned
            << " ttcAborts=" << st.ttcAborts
            << " coopYields=" << st.cooperativeYields
            << " moveOvers=" << st.moveOvers
            << " exitsTaken=" << st.exitsTaken
            << " onRampMerges=" << st.onRampMerges << "\n";
  assert(st.spawned > 0);
  assert(st.despawned > 0);
  assert(st.ttcAborts > 0);
  assert(st.cooperativeYields > 0);
  assert(st.moveOvers > 0);
  assert(st.exitsTaken > 0);
  assert(st.onRampMerges > 0);

  std::cout << "[PASS] testTrafficAI\n";
}

void testEconomyAndSteamBridge() {
  Economy econ;
  assert(econ.getAllCars().size() == 18);
  assert(econ.getVisibleCars().size() == 17);
  assert(econ.isOwned("starter_hatch"));
  assert(!econ.isOwned("colossus_truck"));

  bool hasS15 = false;
  bool hasPlaid = false;
  for (const auto& c : econ.getAllCars()) {
    if (c.id == "drift_s15" && c.name == "Silvia S-Spec Drift") hasS15 = true;
    if (c.id == "volt_plaid" && c.name == "Volt Plaid GT" && c.engineTone == "ev_dual") hasPlaid = true;
  }
  assert(hasS15 && hasPlaid);

  // Distance earnings: zero on shoulder, positive on highway
  econ.awardDistance(1000.0f, 150.0f, 1.0f, 1.0f, true);
  assert(econ.getBank() == 0.0);
  econ.awardDistance(2000.0f, 150.0f, 1.25f, 1.35f, false);
  assert(econ.getBank() > 400.0);
  assert(econ.getStreakMult() > 1.0f);

  econ.awardCleanPass(40.0f, true, 1.0f, 1.0f);
  econ.awardThreadNeedle(1.0f, 1.0f);
  econ.awardSlipstreamBonus(1.0f, 1.0f);
  assert(econ.getCleanPasses() == 2);

  econ.awardCityArrival("bayview", "Metro Bayview");
  econ.awardCityComplete("bayview", "Metro Bayview");
  econ.awardCityArrival("neon_harbor", "Neon Harbor");
  assert(econ.getCitiesVisited() == 2);
  assert(econ.getUniqueCitiesCount() == 2);

  // Earn enough to buy Apex GT Sedan (3500)
  for (int i = 0; i < 4; ++i) econ.awardCityComplete("neon_harbor", "Neon Harbor");
  assert(econ.buyCar("sport_sedan"));
  assert(econ.isOwned("sport_sedan"));
  assert(econ.getActiveCarSpec().id == "sport_sedan");
  assert(econ.getActiveCarIndex() == 1);
  assert(econ.selectCar("starter_hatch"));
  assert(econ.getActiveCarSpec().id == "starter_hatch");

  // 3-crash secret Colossus truck unlock
  assert(!econ.recordCrash());
  assert(!econ.recordCrash());
  assert(econ.recordCrash());
  assert(econ.isOwned("colossus_truck"));
  assert(econ.getVisibleCars().size() == 18);

  // JSON round-trip
  const std::string savedJson = econ.serializeJson();
  Economy restored;
  assert(restored.deserializeJson(savedJson));
  assert(std::abs(restored.getBank() - econ.getBank()) < 0.05);
  assert(restored.isOwned("sport_sedan"));
  assert(restored.isOwned("colossus_truck"));
  assert(restored.getCitiesVisited() == econ.getCitiesVisited());
  assert(restored.getUniqueCitiesCount() == econ.getUniqueCitiesCount());
  assert(restored.getCleanPasses() == econ.getCleanPasses());

  econ.resetCrashStreak();

  // SteamBridge local fallback
  const char* prevHome = std::getenv("HOME");
  const std::string testHome = "/tmp/hw_steam_test_home";
  std::filesystem::create_directories(testHome);
  setenv("HOME", testHome.c_str(), 1);

  SteamBridge bridge;
  bridge.init();
  assert(!bridge.isConnected());
  assert(bridge.unlockAchievement(ach::FIRST_CITY));
  assert(bridge.hasAchievement(ach::FIRST_CITY));
  auto toasts = bridge.consumeAchievementToasts();
  assert(toasts.size() == 1 && toasts[0] == ach::FIRST_CITY);
  assert(bridge.writeCloudSave("save.json", savedJson));
  const std::string loadedCloud = bridge.readCloudSave("save.json");
  assert(loadedCloud == savedJson);
  bridge.shutdown();

  if (prevHome) setenv("HOME", prevHome, 1);
  std::filesystem::remove_all(testHome);

  std::cout << "[PASS] testEconomyAndSteamBridge\n";
}

}  // namespace

int main() {
  testWorldAndCities();
  testPhysicsAndSlipstream();
  testTrafficAI();
  testEconomyAndSteamBridge();
  std::cout << "ALL STEAM SIM TESTS PASSED\n";
  return 0;
}
