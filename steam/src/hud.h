#pragma once

#include "types.h"

namespace hw {

class HudOverlay {
public:
  HudOverlay() = default;
  ~HudOverlay();

  HudOverlay(const HudOverlay&) = delete;
  HudOverlay& operator=(const HudOverlay&) = delete;

  bool init(int w, int h);
  void resize(int w, int h);
  void render(const GameSnapshot& snap);
  void shutdown();
  bool hadGlError() const;

private:
  struct Impl;
  Impl* impl_ = nullptr;
};

} // namespace hw
