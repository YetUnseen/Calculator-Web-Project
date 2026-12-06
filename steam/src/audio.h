#pragma once

#include "types.h"

namespace hw {

class AudioEngine {
public:
  AudioEngine() = default;
  ~AudioEngine();

  AudioEngine(const AudioEngine&) = delete;
  AudioEngine& operator=(const AudioEngine&) = delete;

  bool init();
  void update(const AudioState& state);
  void playShift(bool up);
  void playBackfire(float intensity);
  void playCityMilestone(bool complete);
  void playCollision(bool crash);
  void playBlinkerTick(bool on);
  void playPassWhoosh(float intensity);
  void suspend();
  void resume();
  void shutdown();

private:
  struct Impl;
  Impl* impl_ = nullptr;
};

} // namespace hw
