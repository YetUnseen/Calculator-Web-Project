#include "steam_bridge.h"

#include <cstdlib>
#include <fstream>
#include <sstream>

#ifdef USE_STEAMWORKS
#include "steam/steam_api.h"
#endif

namespace hw {

namespace {

std::string resolveHomeDir() {
  const char* home = std::getenv("HOME");
  if (home && home[0] != '\0') return std::string(home);
  const char* userProfile = std::getenv("USERPROFILE");
  if (userProfile && userProfile[0] != '\0') return std::string(userProfile);
  return ".";
}

} // namespace

SteamBridge::~SteamBridge() {
  shutdown();
}

bool SteamBridge::init() {
  if (initialized_) return connected_;
  initialized_ = true;

#ifdef USE_STEAMWORKS
  if (SteamAPI_Init()) {
    connected_ = true;
    if (SteamFriends() && SteamFriends()->GetPersonaName()) {
      userName_ = SteamFriends()->GetPersonaName();
    } else {
      userName_ = "Steam Driver";
    }
    if (SteamUserStats()) {
      SteamUserStats()->RequestCurrentStats();
    }
    return true;
  }
  connected_ = false;
  userName_ = "Offline Driver";
  return false;
#else
  connected_ = false;
  userName_ = "Offline Driver";
  return false;
#endif
}

void SteamBridge::runCallbacks() {
  if (!initialized_) return;
#ifdef USE_STEAMWORKS
  if (connected_) {
    SteamAPI_RunCallbacks();
  }
#endif
}

void SteamBridge::shutdown() {
  if (!initialized_) return;
#ifdef USE_STEAMWORKS
  if (connected_) {
    SteamAPI_Shutdown();
  }
#endif
  connected_ = false;
  initialized_ = false;
}

bool SteamBridge::isOverlayEnabled() const {
#ifdef USE_STEAMWORKS
  if (connected_ && SteamUtils()) {
    return SteamUtils()->IsOverlayEnabled();
  }
#endif
  return false;
}

bool SteamBridge::unlockAchievement(const std::string& achievementId) {
  if (achievementId.empty()) return false;
  const bool newlyUnlocked = unlocked_.insert(achievementId).second;
  if (newlyUnlocked) {
    toastQueue_.push_back(achievementId);
  }

#ifdef USE_STEAMWORKS
  if (connected_ && SteamUserStats()) {
    SteamUserStats()->SetAchievement(achievementId.c_str());
    SteamUserStats()->StoreStats();
  }
#endif
  return newlyUnlocked;
}

bool SteamBridge::hasAchievement(const std::string& achievementId) const {
  if (unlocked_.find(achievementId) != unlocked_.end()) {
    return true;
  }
#ifdef USE_STEAMWORKS
  if (connected_ && SteamUserStats()) {
    bool achieved = false;
    if (SteamUserStats()->GetAchievement(achievementId.c_str(), &achieved)) {
      return achieved;
    }
  }
#endif
  return false;
}

std::vector<std::string> SteamBridge::consumeAchievementToasts() {
  std::vector<std::string> out;
  out.swap(toastQueue_);
  return out;
}

void SteamBridge::setRichPresence(const std::string& key, const std::string& value) {
#ifdef USE_STEAMWORKS
  if (connected_ && SteamFriends()) {
    SteamFriends()->SetRichPresence(key.c_str(), value.c_str());
  }
#else
  (void)key;
  (void)value;
#endif
}

void SteamBridge::clearRichPresence() {
#ifdef USE_STEAMWORKS
  if (connected_ && SteamFriends()) {
    SteamFriends()->ClearRichPresence();
  }
#endif
}

std::string SteamBridge::getLocalFallbackSavePath() const {
  return resolveHomeDir() + "/.highway_drive_steam_save.json";
}

bool SteamBridge::writeCloudSave(const std::string& filename, const std::string& jsonPayload) {
#ifdef USE_STEAMWORKS
  if (connected_ && SteamRemoteStorage()) {
    const bool ok = SteamRemoteStorage()->FileWrite(
        filename.c_str(), jsonPayload.data(), static_cast<int32>(jsonPayload.size()));
    if (ok) return true;
  }
#else
  (void)filename;
#endif

  std::ofstream ofs(getLocalFallbackSavePath(), std::ios::binary | std::ios::trunc);
  if (!ofs.is_open()) return false;
  ofs.write(jsonPayload.data(), static_cast<std::streamsize>(jsonPayload.size()));
  return ofs.good();
}

std::string SteamBridge::readCloudSave(const std::string& filename) const {
#ifdef USE_STEAMWORKS
  if (connected_ && SteamRemoteStorage() && SteamRemoteStorage()->FileExists(filename.c_str())) {
    const int32 size = SteamRemoteStorage()->GetFileSize(filename.c_str());
    if (size > 0) {
      std::string buf(static_cast<size_t>(size), '\0');
      const int32 readBytes = SteamRemoteStorage()->FileRead(filename.c_str(), buf.data(), size);
      if (readBytes > 0) {
        buf.resize(static_cast<size_t>(readBytes));
        return buf;
      }
    }
  }
#else
  (void)filename;
#endif

  std::ifstream ifs(getLocalFallbackSavePath(), std::ios::binary);
  if (!ifs.is_open()) return {};
  std::ostringstream oss;
  oss << ifs.rdbuf();
  return oss.str();
}

} // namespace hw
