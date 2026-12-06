#pragma once

#include <string>
#include <unordered_set>
#include <vector>

namespace hw {

namespace ach {
inline constexpr const char* FIRST_CITY = "ACH_FIRST_CITY";
inline constexpr const char* ALL_CITIES = "ACH_ALL_CITIES";
inline constexpr const char* SPEED_300 = "ACH_SPEED_300";
inline constexpr const char* THREAD_NEEDLE = "ACH_THREAD_NEEDLE";
inline constexpr const char* SLIPSTREAM_PRO = "ACH_SLIPSTREAM_PRO";
inline constexpr const char* COLOSSUS_SECRET = "ACH_COLOSSUS_SECRET";
inline constexpr const char* CLEAN_10KM = "ACH_CLEAN_10KM";
} // namespace ach

class SteamBridge {
 public:
  SteamBridge() = default;
  ~SteamBridge();

  SteamBridge(const SteamBridge&) = delete;
  SteamBridge& operator=(const SteamBridge&) = delete;

  bool init();
  void runCallbacks();
  void shutdown();

  bool isConnected() const { return connected_; }
  bool isOverlayEnabled() const;
  std::string getUserName() const { return userName_; }

  bool unlockAchievement(const std::string& achievementId);
  bool hasAchievement(const std::string& achievementId) const;
  std::vector<std::string> consumeAchievementToasts();

  void setRichPresence(const std::string& key, const std::string& value);
  void clearRichPresence();

  bool writeCloudSave(const std::string& filename, const std::string& jsonPayload);
  std::string readCloudSave(const std::string& filename) const;
  std::string getLocalFallbackSavePath() const;

 private:
  bool initialized_ = false;
  bool connected_ = false;
  std::string userName_ = "Offline Driver";
  std::unordered_set<std::string> unlocked_;
  std::vector<std::string> toastQueue_;
};

} // namespace hw
