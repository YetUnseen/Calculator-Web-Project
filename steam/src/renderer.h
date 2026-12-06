#pragma once

#include "types.h"

#include <cstdint>
#include <string>
#include <vector>

namespace hw {

struct RoadSlice {
  float s = 0.0f;
  RoadPoint pt{};
  RoadBounds bounds{};
  ZoneKind zone = ZoneKind::Highway;
  uint32_t cityAccentHex = 0x38bdf8;
  bool hasGantry = false;
  bool hasOverpass = false;
  bool hasTunnel = false;
  std::string gantryTitle;
};

class Renderer {
public:
  Renderer() = default;
  ~Renderer();

  Renderer(const Renderer&) = delete;
  Renderer& operator=(const Renderer&) = delete;

  bool init(int w, int h);
  void resize(int w, int h);
  void render(const std::vector<RoadSlice>& roadSlices,
              const PlayerState& player,
              const std::vector<NpcVehicle>& npcs,
              const std::vector<NpcVehicle>& oncoming,
              const GameSnapshot& snap,
              float timeSec);
  void shutdown();
  bool hadGlError() const;

private:
  struct Impl;
  Impl* impl_ = nullptr;
};

} // namespace hw
