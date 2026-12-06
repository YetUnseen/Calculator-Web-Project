#include "physics.h"

#include <algorithm>
#include <cmath>

namespace hw {

namespace {

constexpr float kIdleRpmNorm = 820.0f / 7000.0f;
constexpr float kMaxReverseMs = 22.0f / 3.6f;

constexpr float kGearRatios6[6] = {0.22f, 0.37f, 0.54f, 0.72f, 0.88f, 1.04f};
constexpr float kGearRatios7[7] = {0.19f, 0.32f, 0.46f, 0.61f, 0.75f, 0.89f, 1.04f};
constexpr float kGearRatios8[8] = {0.17f, 0.28f, 0.40f, 0.53f, 0.66f, 0.78f, 0.90f, 1.04f};

float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

float lerpf(float a, float b, float t) {
  return a + (b - a) * t;
}

float signf(float v) {
  return (v > 0.0f) ? 1.0f : ((v < 0.0f) ? -1.0f : 0.0f);
}

}  // namespace

PlayerPhysics::PlayerPhysics() {
  CarSpec def;
  def.id = "starter_hatch";
  def.name = "Civic Touring";
  def.archetype = "hatchback";
  def.engineTone = "i4";
  def.topSpeedKmh = 192.0f;
  def.accelPower = 5.5f;
  def.brakePower = 14.5f;
  def.gripMult = 1.0f;
  def.weatherGripMult = 1.0f;
  def.durability = 1.0f;
  def.turboLevel = 0.55f;
  def.length = 4.10f;
  def.width = 1.78f;
  def.height = 1.46f;
  def.defaultColor = 0xcbd5e1;
  reset(def, TransmissionMode::Auto);
}

void PlayerPhysics::applyCarSpec(const CarSpec& spec) {
  state_.carId = spec.id.empty() ? state_.carId : spec.id;
  state_.carName = spec.name.empty() ? state_.carName : spec.name;
  state_.engineTone = spec.engineTone.empty() ? "i4" : spec.engineTone;
  state_.paintHex = spec.defaultColor;
  state_.length = spec.length > 0.1f ? spec.length : 4.58f;
  state_.width = spec.width > 0.1f ? spec.width : 1.88f;
  state_.height = spec.height > 0.1f ? spec.height : 1.45f;
  state_.isEv = (state_.engineTone == "ev_dual");
  state_.isBigRig = (spec.archetype == "big_rig");

  maxSpeedMs_ = (spec.topSpeedKmh > 1.0f ? spec.topSpeedKmh : 192.0f) / 3.6f;
  accelPower_ = spec.accelPower > 0.1f ? spec.accelPower : 5.5f;
  brakePower_ = spec.brakePower > 0.1f ? spec.brakePower : 14.5f;
  gripMult_ = spec.gripMult > 0.1f ? spec.gripMult : 1.0f;
  weatherGripMult_ = spec.weatherGripMult > 0.1f ? spec.weatherGripMult : 1.0f;
  damageResist_ = std::max(0.22f, 1.0f / std::max(0.25f, spec.durability));
  turboLevel_ = (state_.isEv || spec.turboLevel <= 0.0f) ? 0.0f : spec.turboLevel;
  state_.gearCount = 6;
  if (state_.gear > state_.gearCount) state_.gear = state_.gearCount;
}

void PlayerPhysics::reset(const CarSpec& spec, TransmissionMode transMode) {
  state_ = PlayerState{};
  state_.s = 0.0f;
  state_.d = 1.85f;
  state_.gear = 1;
  state_.gearCount = 6;
  state_.rpm = 820.0f;
  state_.rpmNorm = kIdleRpmNorm;
  state_.transMode = transMode;

  applyCarSpec(spec);

  elapsedSeconds_ = 0.0f;
  heaveVel_ = 0.0f;
  prevShoulder_ = false;
  shiftTimer_ = 0.0f;
  shiftCutTimer_ = 0.0f;
  shiftKickTimer_ = 0.0f;
  shiftKickMag_ = 0.0f;
  shiftDir_ = 0;
  pendingSitBack_ = false;
  pendingClutchBite_ = false;
  prevClutch_ = false;
  reverseHoldTimer_ = 0.0f;
  rpmBlipTimer_ = 0.0f;
  shiftPitchSpring_ = 0.0f;
  shiftPitchVel_ = 0.0f;
  prevThrottle_ = 0.0f;
  lastThrottle_ = 0.0f;
  bovCooldown_ = 0.0f;
  backfireCooldown_ = 0.0f;
  recentSlipstream_ = 0.0f;
  barrierCooldown_ = 0.0f;
  needleCooldown_ = 0.0f;
  lastRadarHitSlot_ = -1;
  lastHazardHitSlot_ = -1;
  passTracks_.clear();
}

void PlayerPhysics::setTransmissionMode(TransmissionMode mode) {
  state_.transMode = mode;
  shiftTimer_ = 0.0f;
  shiftCutTimer_ = 0.0f;
  shiftKickTimer_ = 0.0f;
  pendingSitBack_ = false;
  pendingClutchBite_ = false;
  state_.clutchPressed = false;
  prevClutch_ = false;
  if ((mode == TransmissionMode::Manual || mode == TransmissionMode::Semi) &&
      state_.gear <= 0 && state_.speed >= -0.2f) {
    state_.gear = 1;
  }
}

void PlayerPhysics::setSignalMode(int mode) {
  if (mode < -1 || mode > 1) mode = 0;
  state_.signalMode = mode;
}

float PlayerPhysics::getGearTopSpeedMs(int gear) const {
  const int count = state_.gearCount;
  if (count >= 8) {
    const int idx = std::clamp(gear - 1, 0, 7);
    return maxSpeedMs_ * kGearRatios8[idx];
  }
  if (count == 7) {
    const int idx = std::clamp(gear - 1, 0, 6);
    return maxSpeedMs_ * kGearRatios7[idx];
  }
  const int idx = std::clamp(gear - 1, 0, 5);
  return maxSpeedMs_ * kGearRatios6[idx];
}

std::string PlayerPhysics::getGearDisplay() const {
  if (state_.gear == -1) return "R";
  if (state_.gear == 0) return "N";
  if (state_.transMode == TransmissionMode::Semi) return "S" + std::to_string(state_.gear);
  if (state_.transMode == TransmissionMode::Manual) return "M" + std::to_string(state_.gear);
  return "D" + std::to_string(state_.gear);
}

void PlayerPhysics::triggerShift(int fromGear,
                                 int toGear,
                                 float throttle,
                                 bool withClutch,
                                 std::vector<GameEvent>& outEvents) {
  const int dir = (toGear > fromGear) ? 1 : -1;
  const float cutDur =
      (state_.transMode == TransmissionMode::Semi)
          ? 0.065f * shiftTimeMult_
          : (state_.transMode == TransmissionMode::Manual)
                ? 0.125f * shiftTimeMult_
                : 0.15f * shiftTimeMult_;

  shiftTimer_ = cutDur;
  shiftCutTimer_ = cutDur;
  shiftDir_ = dir;

  if (dir > 0) {
    if (state_.transMode == TransmissionMode::Manual && withClutch) {
      pendingClutchBite_ = (toGear >= 1);
      pendingSitBack_ = false;
    } else {
      pendingSitBack_ = (throttle > 0.25f && toGear >= 1);
      pendingClutchBite_ = false;
    }
    shiftKickTimer_ = 0.0f;
  } else {
    pendingSitBack_ = false;
    pendingClutchBite_ = false;
    rpmBlipTimer_ = 0.16f;
    shiftPitchVel_ -= 0.15f;
  }

  GameEvent ev;
  ev.type = "shift";
  ev.value = static_cast<float>(toGear);
  ev.flag = (dir > 0);
  ev.label = getGearDisplay();
  outEvents.push_back(ev);

  if (dir > 0 && state_.rpmNorm > 0.80f) {
    maybeEmitBackfire(outEvents, 0.55f + (state_.rpmNorm - 0.80f) * 1.4f);
  } else if (dir < 0 && toGear >= 1) {
    const float targetTop = getGearTopSpeedMs(toGear);
    const float projNorm =
        kIdleRpmNorm + (std::max(0.0f, state_.speed) / std::max(4.0f, targetTop)) * (1.0f - kIdleRpmNorm);
    if (projNorm > 0.66f) {
      maybeEmitBackfire(outEvents, 0.46f + clampf(state_.rpmNorm - 0.5f, 0.0f, 0.45f) * 0.7f);
    }
  }
}

void PlayerPhysics::maybeEmitBackfire(std::vector<GameEvent>& outEvents, float baseIntensity) {
  if (backfireCooldown_ > 0.0f) return;
  if (state_.isEv || state_.engineTone == "ev_dual") return;
  if (!(turboLevel_ > 0.4f || exhaustLevel_ >= 1)) return;
  const float intensity = clampf(
      baseIntensity + static_cast<float>(exhaustLevel_) * 0.08f + std::max(0.0f, turboLevel_ - 0.6f) * 0.25f,
      0.4f, 1.0f);
  backfireCooldown_ = 0.22f;
  outEvents.push_back(GameEvent{"backfire", intensity, false, ""});
}

void PlayerPhysics::shiftUp(std::vector<GameEvent>& outEvents) {
  if (state_.crashed) return;
  if (state_.transMode != TransmissionMode::Semi && state_.transMode != TransmissionMode::Manual) return;
  const bool hasClutch = state_.clutchPressed;
  if (state_.transMode == TransmissionMode::Manual && !hasClutch) {
    outEvents.push_back(GameEvent{"shift_grind", 0.0f, false, "no_clutch"});
    return;
  }
  if (state_.gear >= state_.gearCount) return;

  const int from = state_.gear;
  if (state_.gear == -1) {
    if (state_.speed > -0.5f) {
      state_.gear = (state_.transMode == TransmissionMode::Manual) ? 0 : 1;
    } else {
      return;
    }
  } else {
    state_.gear += 1;
  }
  triggerShift(from, state_.gear, lastThrottle_, hasClutch, outEvents);
}

void PlayerPhysics::shiftDown(std::vector<GameEvent>& outEvents) {
  if (state_.crashed) return;
  if (state_.transMode != TransmissionMode::Semi && state_.transMode != TransmissionMode::Manual) return;
  const bool hasClutch = state_.clutchPressed;
  if (state_.transMode == TransmissionMode::Manual && !hasClutch) {
    outEvents.push_back(GameEvent{"shift_grind", 0.0f, false, "no_clutch"});
    return;
  }

  const int from = state_.gear;
  if (state_.gear > 1) {
    const float prevTop = getGearTopSpeedMs(state_.gear - 1);
    const float projNorm =
        kIdleRpmNorm + (std::max(0.0f, state_.speed) / std::max(4.0f, prevTop)) * (1.0f - kIdleRpmNorm);
    if (state_.transMode == TransmissionMode::Semi && projNorm > 0.96f) {
      outEvents.push_back(GameEvent{"shift_denied", projNorm, false, "overrev"});
      return;
    }
    if (state_.transMode == TransmissionMode::Manual && projNorm > 1.12f) {
      outEvents.push_back(GameEvent{"shift_grind", projNorm, false, "overrev"});
      return;
    }
    state_.gear -= 1;
  } else if (state_.gear == 1 && state_.speed < 3.0f) {
    state_.gear = 0;
  } else if (state_.gear == 0 && state_.speed < 1.2f) {
    state_.gear = -1;
  } else {
    return;
  }
  triggerShift(from, state_.gear, lastThrottle_, hasClutch, outEvents);
}

float PlayerPhysics::updateTransmission(float throttle,
                                          float brake,
                                          bool clutch,
                                          float dt,
                                          std::vector<GameEvent>& outEvents) {
  lastThrottle_ = throttle;
  bovCooldown_ = std::max(0.0f, bovCooldown_ - dt);
  backfireCooldown_ = std::max(0.0f, backfireCooldown_ - dt);

  const TransmissionMode mode = state_.transMode;
  const bool clutchNow = (mode == TransmissionMode::Manual) && clutch;
  const bool clutchJustPressed = clutchNow && !prevClutch_;
  const bool clutchJustReleased = !clutchNow && prevClutch_;
  state_.clutchPressed = clutchNow;

  if (rpmBlipTimer_ > 0.0f) rpmBlipTimer_ = std::max(0.0f, rpmBlipTimer_ - dt);

  if (shiftCutTimer_ > 0.0f) {
    shiftCutTimer_ = std::max(0.0f, shiftCutTimer_ - dt);
    shiftTimer_ = shiftCutTimer_;
    if (shiftCutTimer_ == 0.0f && pendingSitBack_) {
      pendingSitBack_ = false;
      if (throttle > 0.25f && !clutchNow) {
        const float modeScale = (mode == TransmissionMode::Semi) ? 1.08f : 0.78f;
        shiftKickTimer_ = 0.34f;
        shiftKickMag_ = modeScale * clampf(throttle, 0.4f, 1.0f);
        shiftPitchVel_ += 0.58f * shiftKickMag_;
      }
    }
  } else {
    shiftTimer_ = 0.0f;
  }

  if (clutchJustReleased || (!clutchNow && pendingClutchBite_ && shiftCutTimer_ == 0.0f)) {
    if (state_.gear >= 1 && pendingClutchBite_ && throttle > 0.22f) {
      shiftKickTimer_ = 0.36f;
      shiftKickMag_ = 1.24f * clampf(throttle, 0.45f, 1.0f);
      shiftPitchVel_ += 0.65f * shiftKickMag_;
    }
    pendingClutchBite_ = false;
  }

  if (shiftKickTimer_ > 0.0f) {
    shiftKickTimer_ = std::max(0.0f, shiftKickTimer_ - dt);
  }

  state_.hitRevLimiter = false;
  float torqueMult = 1.0f;
  bool upshiftedThisTick = false;

  if (state_.gear == -1 && !clutchNow) {
    const float revFrac = clampf(std::abs(state_.speed) / kMaxReverseMs, 0.0f, 1.0f);
    const float revPedal = (mode == TransmissionMode::Auto) ? brake : throttle;
    const float targetNorm =
        clampf(kIdleRpmNorm + std::max(revFrac * 0.68f, revPedal * 0.52f), kIdleRpmNorm, 0.88f);
    state_.rpmNorm += (targetNorm - state_.rpmNorm) * std::min(1.0f, 10.0f * dt);
    state_.rpm = clampf(state_.rpmNorm, kIdleRpmNorm, 1.03f) * 7000.0f;
    state_.turboBoost = std::max(0.0f, state_.turboBoost - 4.6f * dt);
    prevClutch_ = clutchNow;
    prevThrottle_ = throttle;
    return 1.0f;
  }

  if (state_.gear == 0 || clutchNow) {
    const float targetNorm =
        clampf(kIdleRpmNorm + throttle * (0.96f - kIdleRpmNorm), kIdleRpmNorm, 0.96f);
    state_.rpmNorm += (targetNorm - state_.rpmNorm) * std::min(1.0f, 9.0f * dt);
    state_.rpm = clampf(state_.rpmNorm, kIdleRpmNorm, 1.03f) * 7000.0f;
    torqueMult = 0.0f;
  } else {
    const float vPos = std::max(0.0f, state_.speed);
    const float gTop = getGearTopSpeedMs(state_.gear);
    float rawNorm =
        clampf(kIdleRpmNorm + (vPos / std::max(4.0f, gTop)) * (1.0f - kIdleRpmNorm), kIdleRpmNorm, 1.12f);

    if (mode == TransmissionMode::Auto && shiftCutTimer_ <= 0.0f) {
      const float upThresh = 0.66f + throttle * 0.25f;
      const float downThresh = (brake > 0.1f) ? 0.46f : 0.35f;
      if (rawNorm > upThresh && state_.gear < state_.gearCount && throttle > 0.05f) {
        const int from = state_.gear;
        state_.gear += 1;
        triggerShift(from, state_.gear, throttle, false, outEvents);
        upshiftedThisTick = true;
        rawNorm = clampf(
            kIdleRpmNorm + (vPos / std::max(4.0f, getGearTopSpeedMs(state_.gear))) * (1.0f - kIdleRpmNorm),
            kIdleRpmNorm, 1.05f);
      } else if (rawNorm < downThresh && state_.gear > 1) {
        const float prevTop = getGearTopSpeedMs(state_.gear - 1);
        const float projected =
            kIdleRpmNorm + (vPos / std::max(4.0f, prevTop)) * (1.0f - kIdleRpmNorm);
        if (projected < 0.88f) {
          const int from = state_.gear;
          state_.gear -= 1;
          triggerShift(from, state_.gear, throttle, false, outEvents);
          rawNorm = projected;
        }
      }
    }

    if (rpmBlipTimer_ > 0.0f) {
      rawNorm = std::min(0.95f, rawNorm + 0.14f * (rpmBlipTimer_ / 0.16f));
    }

    const float rpmSmoothRate = (shiftCutTimer_ > 0.0f) ? 11.5f : 15.0f;
    state_.rpmNorm += (rawNorm - state_.rpmNorm) * std::min(1.0f, rpmSmoothRate * dt);

    if (mode == TransmissionMode::Semi || mode == TransmissionMode::Manual) {
      if (rawNorm >= 0.985f && throttle > 0.05f) {
        state_.hitRevLimiter = true;
        state_.rpmNorm = clampf(0.97f + std::sin(elapsedSeconds_ * 58.0f) * 0.025f, 0.92f, 1.02f);
      }
    }

    state_.rpm = clampf(state_.rpmNorm, kIdleRpmNorm, 1.03f) * 7000.0f;

    if (state_.hitRevLimiter) {
      torqueMult = 0.0f;
    } else if (shiftCutTimer_ > 0.0f) {
      torqueMult = (mode == TransmissionMode::Semi) ? 0.22f : 0.06f;
    } else {
      const float kickBoost =
          (shiftKickTimer_ > 0.0f)
              ? (1.0f + 0.18f * (shiftKickTimer_ / 0.34f) * shiftKickMag_)
              : 1.0f;
      const float gearFrac =
          static_cast<float>(state_.gear - 1) / static_cast<float>(std::max(1, state_.gearCount - 1));
      const float gearMult = 1.24f - gearFrac * 0.30f;
      float bandMult = 1.0f;
      if (rawNorm < 0.28f) {
        bandMult = 0.72f + (rawNorm / 0.28f) * 0.28f;
      } else if (rawNorm <= 0.88f) {
        bandMult = 1.0f + std::sin(((rawNorm - 0.28f) / 0.60f) * 3.14159265f) * 0.16f;
      } else {
        bandMult = std::max(0.45f, 1.0f - (rawNorm - 0.88f) * 0.75f);
      }
      if (rawNorm > 0.65f) bandMult *= highRpmBoost_;
      torqueMult = gearMult * bandMult * kickBoost;
    }
  }

  if (turboLevel_ <= 0.05f || state_.isEv) {
    state_.turboBoost = 0.0f;
  } else {
    const bool sharpLift = (prevThrottle_ > 0.42f && throttle < 0.12f && state_.turboBoost > 0.32f);
    const bool clutchVent = (clutchJustPressed && state_.turboBoost > 0.34f);
    const bool upshiftVent = (upshiftedThisTick && state_.turboBoost > 0.34f);

    if ((sharpLift || clutchVent || upshiftVent) && bovCooldown_ <= 0.0f) {
      outEvents.push_back(GameEvent{"turbo_bov", state_.turboBoost, false, ""});
      if (sharpLift) {
        maybeEmitBackfire(outEvents, 0.48f + state_.turboBoost * 0.42f);
      }
      state_.turboBoost *= 0.22f;
      bovCooldown_ = 0.28f;
    } else if (!clutchNow && state_.gear > 0 && throttle > 0.25f &&
               state_.rpm > 2000.0f && !state_.hitRevLimiter && shiftCutTimer_ <= 0.0f) {
      const float targetBoost = clampf(((state_.rpm - 1850.0f) / 3700.0f) * throttle, 0.0f, 1.0f);
      const float spoolRate =
          (targetBoost > state_.turboBoost) ? (2.6f * turboSpoolMult_) : 4.2f;
      state_.turboBoost += (targetBoost - state_.turboBoost) * std::min(1.0f, spoolRate * dt);
    } else if (clutchNow && throttle > 0.25f && state_.rpm > 2000.0f) {
      const float freeBoost = clampf(((state_.rpm - 1900.0f) / 4200.0f) * throttle * 0.45f, 0.0f, 0.45f);
      state_.turboBoost += (freeBoost - state_.turboBoost) * std::min(1.0f, 2.2f * turboSpoolMult_ * dt);
    } else {
      state_.turboBoost = std::max(0.0f, state_.turboBoost - 4.6f * dt);
    }
  }

  if (prevThrottle_ > 0.55f && throttle < 0.12f && state_.rpmNorm > 0.76f) {
    maybeEmitBackfire(outEvents, 0.45f + (state_.rpmNorm - 0.70f) * 1.1f);
  }

  prevClutch_ = clutchNow;
  prevThrottle_ = throttle;
  return torqueMult;
}

bool PlayerPhysics::resolveStaticObstacle(float obsS,
                                          float obsD,
                                          float obsL,
                                          float obsW,
                                          const char* crashReason,
                                          const HighwayWorld& world,
                                          std::vector<GameEvent>& outEvents) {
  const float hlSum = (state_.length + obsL) * 0.5f - 0.14f;
  const float hwSum = (state_.width + obsW) * 0.5f - 0.12f;
  const float dsGap = state_.s - obsS;
  const float ddGap = state_.d - obsD;
  if (std::abs(dsGap) >= hlSum || std::abs(ddGap) >= hwSum) return false;

  const float penS = hlSum - std::abs(dsGap);
  const float penD = hwSum - std::abs(ddGap);
  const float normPenS = penS / std::max(0.5f, hlSum);
  const float normPenD = penD / std::max(0.5f, hwSum);
  const float rigCrashBoost = state_.isBigRig ? 1.35f : 1.0f;

  if (normPenS <= normPenD) {
    const float pushSign = (dsGap >= 0.0f) ? 1.0f : -1.0f;
    state_.s = obsS + pushSign * (hlSum + 0.08f);
    const float impactMs = std::max(pushSign < 0.0f ? std::abs(state_.speed) : 2.0f, 2.0f);
    const float dmgAdd = std::round((14.0f + impactMs * 1.9f) * damageResist_);
    if (impactMs >= (13.5f * rigCrashBoost) / std::sqrt(damageResist_) ||
        state_.damage + dmgAdd >= 100.0f) {
      state_.damage = 100.0f;
      state_.crashed = true;
      state_.lastCrashReason = crashReason;
      state_.speed *= 0.20f;
      outEvents.push_back(GameEvent{"crash", 1.0f, true, crashReason});
    } else {
      state_.damage = std::min(99.0f, state_.damage + std::max(6.0f, dmgAdd));
      state_.speed *= 0.45f;
      outEvents.push_back(GameEvent{"minor", clampf(impactMs / 12.0f, 0.3f, 0.9f), false, crashReason});
    }
  } else {
    const float sideSign = (ddGap >= 0.0f) ? 1.0f : -1.0f;
    const RoadBounds rb = world.getRoadBounds(state_.s);
    state_.d = clampf(obsD + sideSign * (hwSum + 0.08f), rb.minD, rb.maxD);
    if (sideSign > 0.0f && state_.yawRel < 0.0f) state_.yawRel *= 0.2f;
    if (sideSign < 0.0f && state_.yawRel > 0.0f) state_.yawRel *= 0.2f;
    const float impactMs =
        std::max(std::abs(state_.speed * std::sin(state_.yawRel)), std::abs(state_.speed) * 0.42f);
    state_.speed *= state_.isBigRig ? 0.92f : 0.80f;
    const float dmgAdd = std::round((12.0f + impactMs * 1.5f) * damageResist_);
    if (state_.damage + dmgAdd >= 100.0f ||
        impactMs >= (14.5f * rigCrashBoost) / std::sqrt(damageResist_)) {
      state_.damage = 100.0f;
      state_.crashed = true;
      state_.lastCrashReason = crashReason;
      outEvents.push_back(GameEvent{"crash", 1.0f, true, crashReason});
    } else {
      state_.damage = std::min(99.0f, state_.damage + std::max(5.0f, dmgAdd));
      outEvents.push_back(GameEvent{"minor", clampf(impactMs / 10.0f, 0.25f, 0.85f), false, crashReason});
    }
  }
  return true;
}

void PlayerPhysics::step(float dt,
                         const InputState& input,
                         const HighwayWorld& world,
                         TrafficSim* traffic,
                         const WeatherPreset& weather,
                         std::vector<GameEvent>& outEvents) {
  if (dt <= 0.0f) return;
  const float clampedDt = std::min(dt, 0.05f);

  if (barrierCooldown_ > 0.0f) barrierCooldown_ = std::max(0.0f, barrierCooldown_ - clampedDt);
  if (needleCooldown_ > 0.0f) needleCooldown_ = std::max(0.0f, needleCooldown_ - clampedDt);

  if (state_.crashed) {
    state_.speed *= std::max(0.0f, 1.0f - 5.5f * clampedDt);
    if (std::abs(state_.speed) < 0.05f) state_.speed = 0.0f;
    state_.braking = true;
    state_.lateralSlip = 0.0f;
    state_.slipstream = 0.0f;
    recentSlipstream_ = 0.0f;
    state_.slipAngle *= std::max(0.0f, 1.0f - 8.0f * clampedDt);
    state_.steer *= std::max(0.0f, 1.0f - 6.0f * clampedDt);
    state_.pitch *= std::max(0.0f, 1.0f - 7.0f * clampedDt);
    state_.roll *= std::max(0.0f, 1.0f - 7.0f * clampedDt);
    state_.heaveY *= std::max(0.0f, 1.0f - 10.0f * clampedDt);
    state_.s += state_.speed * std::cos(state_.yawRel) * clampedDt;
    updateTransmission(0.0f, 1.0f, false, clampedDt, outEvents);
    return;
  }

  elapsedSeconds_ += clampedDt;
  const RoadBounds preBounds = world.getRoadBounds(state_.s);
  state_.bankAngle = preBounds.bankAngle;

  // Aerodynamic slipstream behind lead traffic
  float draftTarget = 0.0f;
  if (state_.speed > 25.0f && traffic != nullptr) {
    for (const auto& npc : traffic->vehicles()) {
      const float aheadDs = npc.s - state_.s;
      const float absDd = std::abs(npc.d - state_.d);
      if (aheadDs >= 5.5f && aheadDs <= 36.0f && absDd < 1.75f) {
        const float distFactor = 1.0f - clampf((aheadDs - 5.5f) / (36.0f - 5.5f), 0.0f, 1.0f) * 0.65f;
        const float latFactor = 1.0f - clampf(absDd / 1.75f, 0.0f, 1.0f) * 0.55f;
        const float cand = clampf(distFactor * latFactor * 1.15f, 0.0f, 1.0f);
        if (cand > draftTarget) draftTarget = cand;
      }
    }
  }
  if (draftTarget > state_.slipstream) {
    state_.slipstream = std::min(
        1.0f,
        state_.slipstream + (draftTarget - state_.slipstream) * std::min(1.0f, 3.2f * clampedDt) +
            0.45f * draftTarget * clampedDt);
  } else {
    state_.slipstream = std::max(0.0f, state_.slipstream - 2.4f * clampedDt);
  }
  state_.slipstream = clampf(state_.slipstream, 0.0f, 1.0f);
  if (state_.slipstream > recentSlipstream_) {
    recentSlipstream_ = state_.slipstream;
  } else {
    recentSlipstream_ = std::max(0.0f, recentSlipstream_ - (1.0f / 1.8f) * clampedDt);
  }

  const float throttle = clampf(input.throttle, 0.0f, 1.0f);
  const float brake = clampf(input.brake, 0.0f, 1.0f);
  const bool clutch = input.clutch;
  float steerDir = input.steerAxis;
  if (steerDir == 0.0f) {
    steerDir = static_cast<float>((input.right ? 1 : 0) - (input.left ? 1 : 0));
  }
  steerDir = clampf(steerDir, -1.0f, 1.0f);

  const float v = state_.speed;
  float effThrottle = throttle;
  if (input.cruiseTargetMs > 0.0f && brake <= 0.05f && state_.gear > 0 && !state_.clutchPressed) {
    const float err = input.cruiseTargetMs - v;
    if (err > -0.5f) {
      const float cruiseThrot = clampf(0.14f + err * 0.24f, 0.0f, 0.88f);
      effThrottle = std::max(effThrottle, cruiseThrot);
    }
  }
  if (input.limiterTargetMs > 0.0f && v > 0.0f && effThrottle > 0.0f) {
    const float capMult = clampf((input.limiterTargetMs - v) / 2.6f, 0.0f, 1.0f);
    effThrottle *= capMult;
  }

  const float effectiveGrip = clampf(weather.grip * weatherGripMult_, 0.48f, 1.15f);

  if (state_.transMode == TransmissionMode::Auto) {
    if (brake > 0.05f && state_.gear > 0) {
      if (state_.speed <= 0.35f) {
        reverseHoldTimer_ += clampedDt;
        if (reverseHoldTimer_ >= 0.22f) {
          state_.gear = -1;
          reverseHoldTimer_ = 0.0f;
        }
      } else {
        reverseHoldTimer_ = 0.0f;
      }
    } else if (effThrottle > 0.05f && state_.gear == -1 && state_.speed >= -0.35f) {
      state_.gear = 1;
      reverseHoldTimer_ = 0.0f;
    } else {
      reverseHoldTimer_ = 0.0f;
    }
  }

  const float torqueMult = updateTransmission(effThrottle, brake, clutch, clampedDt, outEvents);

  // 1. Longitudinal Acceleration
  float targetAccel = 0.0f;
  state_.braking = false;

  const float launchG = std::min(
      accelPower_ * 0.72f,
      9.81f * clampf(0.55f + 0.52f * effectiveGrip * gripMult_, 0.45f, 1.18f));
  const float topGearDriveAtMax = launchG * (1.0f / 4.10f) * 0.85f * highRpmBoost_;
  const float rollResist = 0.16f + (state_.onShoulder ? 0.95f : 0.0f);
  const float baseEffAero =
      std::max(0.00014f, (topGearDriveAtMax - 0.16f) / (maxSpeedMs_ * maxSpeedMs_));
  const float effAero = baseEffAero * (1.0f - 0.24f * state_.slipstream);
  const float slope = world.getSlope(state_.s);
  const float gradeAccel = -9.81f * slope;

  if (brake > 0.05f) {
    if (v > 0.45f) {
      const float brakeGripScale = (0.54f + 0.46f * effectiveGrip) * brakeWeatherBonus_;
      const float steerBrakeScale = 1.0f - 0.10f * state_.steer * state_.steer;
      targetAccel = -brakePower_ * clampf(brakeGripScale, 0.55f, 1.18f) * brake * steerBrakeScale;
      state_.braking = true;
    } else if (state_.clutchPressed || state_.gear == 0) {
      targetAccel = -(10.0f * brake);
      state_.braking = true;
    } else if (state_.gear == -1) {
      if (state_.transMode == TransmissionMode::Auto) {
        const float revFrac = clampf(1.0f - std::abs(v) / kMaxReverseMs, 0.0f, 1.0f);
        targetAccel = -4.6f * brake * revFrac;
      } else {
        if (v < -0.05f) targetAccel = 12.0f * brake;
        else {
          targetAccel = 0.0f;
          state_.speed = 0.0f;
        }
        state_.braking = true;
      }
    } else if (state_.transMode == TransmissionMode::Auto) {
      targetAccel = (v > 0.02f) ? -(12.0f * brake) : 0.0f;
      if (v <= 0.02f) state_.speed = 0.0f;
      state_.braking = true;
    } else {
      targetAccel = -(10.0f * brake);
      state_.braking = true;
    }
  } else if (state_.gear == 0 || state_.clutchPressed) {
    if (v > 0.05f) {
      targetAccel = -(0.28f + (state_.onShoulder ? 0.85f : 0.0f) + effAero * v * v) + gradeAccel;
    } else if (v < -0.05f) {
      targetAccel = 1.8f;
    } else {
      targetAccel = 0.0f;
    }
  } else if (effThrottle > 0.05f) {
    if (state_.gear == -1) {
      if (state_.transMode == TransmissionMode::Auto) {
        targetAccel = (v < -0.1f) ? (12.0f * effThrottle) : 0.0f;
        if (v < -0.1f) state_.braking = true;
      } else if (v > 0.25f) {
        targetAccel = -10.0f * effThrottle;
      } else {
        const float revFrac = clampf(1.0f - std::abs(v) / kMaxReverseMs, 0.0f, 1.0f);
        targetAccel = -5.2f * effThrottle * revFrac * clampf(0.7f + 0.3f * effectiveGrip, 0.72f, 1.0f);
      }
    } else if (v < 0.0f) {
      targetAccel = 14.0f * effThrottle;
    } else {
      const float speedFrac = clampf(v / maxSpeedMs_, 0.0f, 1.05f);
      const float powerDecay = 1.0f / (1.0f + 3.10f * std::pow(speedFrac, 1.30f));
      const float driveCurve = launchG * powerDecay * torqueMult;
      const float tractionCap = clampf(0.68f + 0.32f * effectiveGrip, 0.65f, 1.0f);
      const float drag = effAero * v * v + rollResist;
      targetAccel = driveCurve * tractionCap * effThrottle - drag + gradeAccel;
    }
  } else {
    if (v > 0.05f) {
      targetAccel = -(0.36f + (state_.onShoulder ? 0.85f : 0.0f) + effAero * v * v) + gradeAccel;
    } else if (v < -0.05f) {
      targetAccel = 1.8f;
    } else {
      targetAccel = 0.0f;
      state_.speed = 0.0f;
    }
  }

  if (!state_.clutchPressed && state_.gear > 0 && v > 1.0f) {
    const float gTop = getGearTopSpeedMs(state_.gear);
    if (v > gTop * 0.995f) {
      const float overFrac = (v - gTop * 0.995f) / std::max(6.0f, gTop);
      targetAccel = std::min(targetAccel, -(1.8f + overFrac * 24.0f));
    }
  }

  state_.accel = targetAccel;
  const float effMaxSpeed = maxSpeedMs_ * (1.0f + 0.045f * state_.slipstream);
  state_.speed = clampf(state_.speed + targetAccel * clampedDt, -kMaxReverseMs, effMaxSpeed);
  if (std::abs(state_.speed) < 0.04f && effThrottle == 0.0f && brake == 0.0f) {
    state_.speed = 0.0f;
  }

  // 2. Bicycle-Model Steering & Banking Grip
  const float absV = std::abs(state_.speed);
  const float speedNorm = clampf(absV / maxSpeedMs_, 0.0f, 1.0f);
  const bool isReversingSteer = (steerDir != 0.0f && steerDir * state_.steer < 0.0f);
  const float turnInRate = lerpf(5.4f, 3.3f, speedNorm) * steerResponseMult_;
  const float counterRate = lerpf(12.2f, 9.2f, speedNorm) * steerResponseMult_;
  const float centerRate = lerpf(9.8f, 7.8f, speedNorm) * steerResponseMult_;
  const float steerRamp =
      (steerDir == 0.0f) ? centerRate : (isReversingSteer ? counterRate : turnInRate);
  state_.steer += (steerDir - state_.steer) * std::min(1.0f, steerRamp * clampedDt);
  if (steerDir == 0.0f && std::abs(state_.steer) < 0.005f) state_.steer = 0.0f;

  const float shapedSteer = signf(state_.steer) * std::pow(std::abs(state_.steer), 1.28f);
  const float latGripScale = clampf(effectiveGrip * gripMult_, 0.45f, 1.85f);
  const float gripResponse = clampf(0.62f + 0.38f * effectiveGrip, 0.65f, 1.15f);
  const float brakeTurnPenalty = state_.braking ? (1.0f - 0.12f * brake) : 1.0f;
  const float maxLatAccel = 9.81f * clampf(0.74f * latGripScale, 0.40f, 1.34f) * brakeTurnPenalty;
  const float wheelbase = clampf(state_.length * 0.60f, 2.45f, 6.80f);
  const float maxSteerAngle = lerpf(0.42f, 0.13f, clampf(absV / 75.0f, 0.0f, 1.0f));
  state_.frontWheelAngle = shapedSteer * maxSteerAngle;

  const float revSign = (state_.speed >= -0.05f) ? 1.0f : -1.0f;
  const float kinematicYawRate =
      (absV / wheelbase) * std::tan(std::abs(state_.frontWheelAngle)) * signf(shapedSteer) * revSign;
  const float gripMaxYawRate = maxLatAccel / std::max(absV, 5.5f);
  const float commandedYawRate = clampf(kinematicYawRate, -gripMaxYawRate, gripMaxYawRate);

  const float roadCurv = world.getCurvature(state_.s);
  const float curvYawRate = -roadCurv * state_.speed * std::cos(state_.yawRel);
  const float steerAuthority = clampf(absV / 2.2f, 0.0f, 1.0f);
  const float casterGain =
      (steerDir == 0.0f) ? (lerpf(4.4f, 5.6f, clampf(absV / 35.0f, 0.0f, 1.0f)) * gripResponse) : 0.85f;
  const float alignYawRate = -state_.yawRel * casterGain * steerAuthority;

  const float netYawRate = commandedYawRate + curvYawRate + alignYawRate;
  state_.yawRate += (netYawRate - state_.yawRate) * std::min(1.0f, 14.0f * clampedDt);
  const float maxSafeYaw = clampf(0.14f + 4.4f / std::max(absV, 9.0f), 0.15f, 0.42f);
  state_.yawRel = clampf(state_.yawRel + state_.yawRate * clampedDt, -maxSafeYaw, maxSafeYaw);
  if (steerDir == 0.0f && std::abs(roadCurv) < 0.0002f && std::abs(state_.yawRel) < 0.0008f) {
    state_.yawRel = 0.0f;
  }

  const float latAccelDemand = std::abs(state_.speed * (commandedYawRate + alignYawRate));
  const float bankCentripetal = 9.81f * state_.bankAngle;
  const float netCurveAccel = roadCurv * absV * absV - bankCentripetal;
  const float cornerDemand = std::abs(netCurveAccel);
  const float bankGripBonus =
      (roadCurv == 0.0f || signf(state_.bankAngle) == signf(roadCurv))
          ? (9.81f * std::abs(state_.bankAngle) * 1.35f)
          : 0.0f;
  const float effectiveMaxLatAccel = maxLatAccel + bankGripBonus;
  const float slipRatio = clampf(
      std::max(latAccelDemand, cornerDemand * 0.72f) / std::max(3.0f, effectiveMaxLatAccel),
      0.0f, 1.25f);
  const float targetSlipAng =
      signf(state_.steer) * clampf((slipRatio - 0.30f) * 0.048f, 0.0f, 0.045f) * revSign;
  state_.slipAngle += (targetSlipAng - state_.slipAngle) * std::min(1.0f, 10.0f * clampedDt);
  state_.lateralSlip = clampf(
      slipRatio * 0.82f + ((state_.braking && absV > 14.0f) ? brake * 0.48f * (1.15f - effectiveGrip * 0.35f) : 0.0f),
      0.0f, 1.25f);

  float overGripSlideVel = 0.0f;
  if (cornerDemand > effectiveMaxLatAccel && absV > 15.0f) {
    overGripSlideVel = clampf(
        -signf(netCurveAccel) * (cornerDemand - effectiveMaxLatAccel) * 0.16f, -1.8f, 1.8f);
  }

  // 3. Advance Curvilinear Position
  const float prevS = state_.s;
  const float ds = state_.speed * std::cos(state_.yawRel) * clampedDt;
  const float dd = (state_.speed * std::sin(state_.yawRel) + overGripSlideVel) * clampedDt;
  state_.s += ds;
  state_.d += dd;

  if (ds > 0.0f) state_.distanceMeters += ds;
  const float speedKmh = std::abs(state_.speed) * 3.6f;
  if (speedKmh > state_.topSpeedKmh) state_.topSpeedKmh = speedKmh;

  const RoadBounds postBounds = world.getRoadBounds(state_.s);
  state_.bankAngle = postBounds.bankAngle;
  state_.onShoulder = (state_.d < postBounds.shoulderLeftD || state_.d > postBounds.shoulderRightD);
  state_.inExitOrMergeLane =
      ((postBounds.hasExitLane || postBounds.hasMergeLane) && state_.d > 7.25f && !state_.onShoulder);
  state_.shoulderTime = (state_.onShoulder && absV > 3.0f) ? (state_.shoulderTime + clampedDt) : 0.0f;

  // Damped suspension vertical heave
  float heaveExcitation = -shiftPitchVel_ * 0.04f;
  if (absV > 8.0f && std::floor(prevS / 36.0f) != std::floor(state_.s / 36.0f)) {
    const float bumpSign = (std::sin(state_.s * 0.37f) >= 0.0f) ? 1.0f : -0.75f;
    heaveVel_ += bumpSign * (0.14f + std::min(0.18f, absV * 0.0025f));
  }
  if (state_.onShoulder && absV > 5.0f) {
    if (!prevShoulder_) heaveVel_ -= 0.16f;
    heaveExcitation += std::sin(state_.s * 2.6f) * 0.42f * clampf(absV / 22.0f, 0.3f, 1.0f);
  } else if (absV > 16.0f && (slipRatio > 0.65f || (std::abs(state_.d) > 6.6f && slipRatio > 0.45f))) {
    heaveExcitation += std::sin(state_.s * 1.9f) * 0.25f * clampf(slipRatio - 0.4f, 0.0f, 0.85f);
  }
  prevShoulder_ = state_.onShoulder;
  const float heaveAccel = -145.0f * state_.heaveY - 16.0f * heaveVel_ + heaveExcitation;
  heaveVel_ += heaveAccel * clampedDt;
  state_.heaveY = clampf(state_.heaveY + heaveVel_ * clampedDt, -0.035f, 0.035f);

  // 4. Pitch & Roll
  const float shiftCutUnload = (shiftCutTimer_ > 0.0f && shiftDir_ > 0) ? -0.014f : 0.0f;
  const float springAccel = -88.0f * shiftPitchSpring_ - 12.0f * shiftPitchVel_;
  shiftPitchVel_ += springAccel * clampedDt;
  shiftPitchSpring_ = clampf(shiftPitchSpring_ + shiftPitchVel_ * clampedDt, -0.045f, 0.058f);

  const float basePitch = clampf(state_.accel * 0.0044f + shiftCutUnload, -0.048f, 0.038f);
  const float targetPitch = clampf(basePitch + shiftPitchSpring_, -0.055f, 0.065f);
  const float curveLatForce = (roadCurv * state_.speed * state_.speed - 9.81f * state_.bankAngle * 0.65f) * 0.0022f;
  const float steerLatForce = (latAccelDemand / 9.81f) * signf(state_.steer) * 0.036f;
  const float rollDamp = 1.0f / std::max(0.5f, rollStiffness_);
  const float suspensionRoll = clampf((steerLatForce + curveLatForce) * rollDamp, -0.052f, 0.052f);
  const float targetRoll = clampf(suspensionRoll - state_.bankAngle * 0.72f, -0.11f, 0.11f);

  state_.pitch += (targetPitch - state_.pitch) * std::min(1.0f, 13.0f * clampedDt);
  state_.roll += (targetRoll - state_.roll) * std::min(1.0f, 10.0f * clampedDt);

  // 5. Dynamic Road Bounds Guardrail Clamping
  if (state_.d < postBounds.minD || state_.d > postBounds.maxD) {
    const bool hitLeft = (state_.d < postBounds.minD);
    const float limitD = hitLeft ? postBounds.minD : postBounds.maxD;
    const float latImpact =
        std::max(0.8f, std::abs(state_.speed * std::sin(state_.yawRel)) + 0.05f * absV);
    const float keep =
        clampf(1.0f - (0.025f + std::min(0.11f, latImpact * 0.012f)) * damageResist_, 0.84f, 0.985f);
    state_.d = limitD + (hitLeft ? 0.04f : -0.04f);
    if ((hitLeft && state_.yawRel < 0.0f) || (!hitLeft && state_.yawRel > 0.0f)) {
      state_.yawRel = hitLeft ? 0.012f : -0.012f;
    }
    if (barrierCooldown_ <= 0.0f && state_.speed > 4.0f) {
      state_.speed *= keep;
      barrierCooldown_ = 0.35f;
      state_.damage =
          std::min(95.0f, state_.damage + std::max(1.0f, std::round((1.8f + latImpact * 1.05f) * damageResist_)));
      outEvents.push_back(GameEvent{"barrier", clampf(latImpact / 14.0f, 0.18f, 1.0f), false, ""});
    }
  }

  // 6. Traffic Collisions, Clean Passes & Thread-the-Needle
  if (traffic != nullptr) {
    const auto& vehicles = traffic->vehicles();
    bool leftFlank = false;
    bool rightFlank = false;

    for (size_t i = 0; i < vehicles.size(); ++i) {
      const auto& npc = vehicles[i];
      auto& track = passTracks_[npc.id];

      const float hlSum = (state_.length + npc.length) * 0.5f - 0.14f;
      const float hwSum = (state_.width + npc.width) * 0.5f - 0.12f;
      const float dsGap = state_.s - npc.s;
      const float ddGap = state_.d - npc.d;

      bool collidedThisNpc = false;
      if (!traffic->isNpcHitCooldown(static_cast<int>(i)) &&
          std::abs(dsGap) < hlSum &&
          std::abs(ddGap) < hwSum) {
        collidedThisNpc = true;
        const float penS = hlSum - std::abs(dsGap);
        const float penD = hwSum - std::abs(ddGap);
        const float normPenS = penS / std::max(0.5f, hlSum);
        const float normPenD = penD / std::max(0.5f, hwSum);
        const float relLong = std::abs(state_.speed - npc.v);
        track.passedByPlayer = true;
        track.candidate = false;

        const float rigCrashBoost = state_.isBigRig ? 1.35f : 1.0f;
        if (normPenS <= normPenD) {
          const float pushSign = (dsGap >= 0.0f) ? 1.0f : -1.0f;
          state_.s = npc.s + pushSign * (hlSum + 0.08f);
          const float closingLongMs =
              (pushSign < 0.0f) ? std::max(0.0f, state_.speed - npc.v) : std::max(0.0f, npc.v - state_.speed);
          const float impactMs = std::max(
              {closingLongMs, std::abs(state_.speed * std::sin(state_.yawRel)) * 0.65f, 1.2f});
          const float dmgAdd = std::round((12.0f + impactMs * 1.8f) * damageResist_);

          if (impactMs >= (13.5f * rigCrashBoost) / std::sqrt(damageResist_) ||
              state_.damage + dmgAdd >= 100.0f) {
            state_.damage = 100.0f;
            state_.crashed = true;
            state_.lastCrashReason = "Collision with highway traffic";
            state_.speed = std::min(state_.speed * 0.22f, npc.v * 0.45f);
            traffic->onPlayerCollision(static_cast<int>(i), impactMs * (state_.isBigRig ? 1.5f : 1.0f), 0.0f);
            outEvents.push_back(GameEvent{"crash", 1.0f, true, state_.lastCrashReason});
            break;
          } else {
            state_.damage = std::min(99.0f, state_.damage + std::max(state_.isBigRig ? 3.0f : 6.0f, dmgAdd));
            state_.speed = clampf(
                (pushSign < 0.0f)
                    ? (state_.isBigRig ? std::max(state_.speed * 0.90f, npc.v * 0.92f)
                                       : std::min(state_.speed, npc.v * 0.84f))
                    : std::max(state_.speed, npc.v + 1.2f),
                0.0f, maxSpeedMs_);
            traffic->onPlayerCollision(static_cast<int>(i), impactMs * (state_.isBigRig ? 1.5f : 1.0f), 0.0f);
            outEvents.push_back(GameEvent{"minor", clampf(impactMs / 11.0f, 0.25f, 0.9f), false, ""});
          }
        } else {
          const float sideSign = (ddGap >= 0.0f) ? 1.0f : -1.0f;
          state_.d = clampf(npc.d + sideSign * (hwSum + 0.08f), postBounds.minD, postBounds.maxD);
          if (sideSign > 0.0f && state_.yawRel < 0.0f) state_.yawRel *= 0.2f;
          if (sideSign < 0.0f && state_.yawRel > 0.0f) state_.yawRel *= 0.2f;

          const float latSpeed = std::abs(state_.speed * std::sin(state_.yawRel));
          const float impactMs = std::max(latSpeed, relLong * 0.45f);
          state_.speed *= state_.isBigRig ? 0.95f : 0.88f;
          const float dmgAdd = std::round((10.0f + impactMs * 1.4f) * damageResist_);
          const float latPushScale = state_.isBigRig ? 1.6f : 1.0f;

          if (state_.damage + dmgAdd >= 100.0f ||
              impactMs >= (14.5f * rigCrashBoost) / std::sqrt(damageResist_)) {
            state_.damage = 100.0f;
            state_.crashed = true;
            state_.lastCrashReason = "High-speed sideswipe collision";
            traffic->onPlayerCollision(static_cast<int>(i), impactMs * latPushScale, -sideSign * 0.35f * latPushScale);
            outEvents.push_back(GameEvent{"crash", 1.0f, true, state_.lastCrashReason});
            break;
          } else {
            state_.damage = std::min(99.0f, state_.damage + std::max(state_.isBigRig ? 3.0f : 5.0f, dmgAdd));
            traffic->onPlayerCollision(static_cast<int>(i), impactMs * latPushScale, -sideSign * (state_.isBigRig ? 0.48f : 0.25f));
            outEvents.push_back(GameEvent{"minor", clampf(impactMs / 10.0f, 0.22f, 0.85f), false, ""});
          }
        }
      }

      if (!collidedThisNpc && !state_.crashed && !track.passedByPlayer) {
        const float absDd = std::abs(ddGap);
        if (state_.speed > 22.0f &&
            state_.speed > npc.v + 4.0f &&
            std::abs(dsGap) <= hlSum + 1.0f &&
            absDd >= hwSum + 0.06f &&
            absDd <= 4.75f) {
          track.candidate = true;
          track.minPassDd = std::min(track.minPassDd, absDd);
          track.passRelKmh = std::max(track.passRelKmh, (state_.speed - npc.v) * 3.6f);
          if (ddGap > 0.0f) leftFlank = true;
          else rightFlank = true;
        }

        const bool clearedNormally = track.candidate && dsGap > hlSum * 0.70f && dsGap < hlSum + 14.0f;
        const bool crossedSubstep =
            (prevS <= npc.s && state_.s > npc.s && state_.speed > 22.0f &&
             state_.speed > npc.v + 4.0f && absDd >= hwSum + 0.12f && absDd <= 4.75f);

        if (clearedNormally || crossedSubstep) {
          track.passedByPlayer = true;
          const float bestDd = std::min(track.minPassDd, absDd);
          const bool isClose = (bestDd < 3.0f);
          const bool isSlip = (recentSlipstream_ > 0.38f);
          const float relKmh = (track.passRelKmh > 0.0f) ? track.passRelKmh : (state_.speed - npc.v) * 3.6f;
          outEvents.push_back(GameEvent{"clean_pass", relKmh, isSlip, isClose ? "close" : "pass"});
        }
      }
    }

    if (!state_.crashed && leftFlank && rightFlank && state_.speed > 30.5f && needleCooldown_ <= 0.0f) {
      needleCooldown_ = 2.0f;
      outEvents.push_back(GameEvent{"thread_needle", 1.0f, true, ""});
    }

    if (passTracks_.size() > 128) {
      for (auto it = passTracks_.begin(); it != passTracks_.end();) {
        bool alive = false;
        for (const auto& npc : vehicles) {
          if (npc.id == it->first) {
            alive = true;
            break;
          }
        }
        if (!alive) it = passTracks_.erase(it);
        else ++it;
      }
    }
  }

  // 7. Parked Emergency Shoulder Obstacles (Radar Patrol + Broken-Down Hazard)
  if (!state_.crashed) {
    const auto rSpot = world.getRadarInfo(state_.s - 10.0f);
    if (world.getZoneInfo(rSpot.radarS).zone == ZoneKind::Highway && lastRadarHitSlot_ != rSpot.slot) {
      if (resolveStaticObstacle(rSpot.radarS, 9.15f, 4.65f, 1.86f,
                                "Collided with parked radar patrol unit", world, outEvents)) {
        lastRadarHitSlot_ = rSpot.slot;
      }
    }
  }
  if (!state_.crashed) {
    const auto hSpot = world.getShoulderHazardInfo(state_.s);
    if (lastHazardHitSlot_ != hSpot.slot) {
      if (resolveStaticObstacle(hSpot.hazardS, hSpot.d, hSpot.length, hSpot.width,
                                "Collided with broken-down shoulder vehicle", world, outEvents)) {
        lastHazardHitSlot_ = hSpot.slot;
      }
    }
  }
}

const PlayerState& PlayerPhysics::state() const {
  return state_;
}

PlayerState& PlayerPhysics::mutableState() {
  return state_;
}

}  // namespace hw
