#include "audio.h"

#include <SDL3/SDL.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <string>

namespace hw {

namespace {

constexpr int kSampleRate = 44100;
constexpr int kChannels = 2;
constexpr float kTwoPi = 6.28318530717958647692f;
constexpr float kInvSampleRate = 1.0f / static_cast<float>(kSampleRate);

enum class ToneKind : int {
  I4 = 0,
  I6,
  I6High,
  T5,
  V8,
  V10,
  V12,
  DieselV8,
  EvDual
};

ToneKind parseTone(const std::string& tone) {
  if (tone == "i6") return ToneKind::I6;
  if (tone == "i6_high") return ToneKind::I6High;
  if (tone == "t5") return ToneKind::T5;
  if (tone == "v8") return ToneKind::V8;
  if (tone == "v10") return ToneKind::V10;
  if (tone == "v12") return ToneKind::V12;
  if (tone == "diesel_v8") return ToneKind::DieselV8;
  if (tone == "ev_dual") return ToneKind::EvDual;
  return ToneKind::I4;
}

inline float clampf(float v, float lo, float hi) {
  return std::max(lo, std::min(hi, v));
}

} // namespace

struct AudioEngine::Impl {
  SDL_AudioStream* stream = nullptr;
  bool audioSubsysInitedHere = false;

  // Lock-free continuous state written by game thread, read by audio thread
  std::atomic<float> speedMs{0.0f};
  std::atomic<float> rpm{820.0f};
  std::atomic<float> rpmNorm{0.12f};
  std::atomic<float> throttle{0.0f};
  std::atomic<float> turboBoost{0.0f};
  std::atomic<float> lateralSlip{0.0f};
  std::atomic<float> slipstream{0.0f};
  std::atomic<bool> braking{false};
  std::atomic<bool> onShoulder{false};
  std::atomic<bool> hornActive{false};
  std::atomic<bool> inTunnel{false};
  std::atomic<bool> inCity{false};
  std::atomic<bool> wetRoad{false};
  std::atomic<bool> hitRevLimiter{false};
  std::atomic<bool> muted{false};
  std::atomic<bool> suspended{false};
  std::atomic<int> toneKind{static_cast<int>(ToneKind::I4)};

  // Lock-free one-shot event triggers
  std::atomic<uint32_t> shiftSeq{0};
  std::atomic<bool> shiftUp{true};

  std::atomic<uint32_t> backfireSeq{0};
  std::atomic<float> backfireAmp{0.5f};

  std::atomic<uint32_t> milestoneSeq{0};
  std::atomic<bool> milestoneComplete{false};

  std::atomic<uint32_t> collisionSeq{0};
  std::atomic<bool> collisionCrash{false};

  std::atomic<uint32_t> blinkerSeq{0};
  std::atomic<bool> blinkerOn{true};

  std::atomic<uint32_t> whooshSeq{0};
  std::atomic<float> whooshAmp{0.5f};

  // Audio-thread-only DSP state
  uint32_t lastShiftSeq = 0;
  uint32_t lastBackfireSeq = 0;
  uint32_t lastMilestoneSeq = 0;
  uint32_t lastCollisionSeq = 0;
  uint32_t lastBlinkerSeq = 0;
  uint32_t lastWhooshSeq = 0;

  uint32_t rngState = 0x9E3779B9u;
  float engPhase = 0.0f;
  float subPhase = 0.0f;
  float turboPhase = 0.0f;
  float squealPhase = 0.0f;
  float hornPhase1 = 0.0f;
  float hornPhase2 = 0.0f;
  float rumblePhase = 0.0f;
  float limiterPhase = 0.0f;

  float smoothMaster = 0.0f;
  float smoothRpm = 820.0f;
  float smoothThrottle = 0.0f;
  float smoothSpeed = 0.0f;
  float roadLp = 0.0f;
  float windLp = 0.0f;
  float rainLp = 0.0f;

  // One-shot voice envelopes (audio thread only)
  float shiftEnv = 0.0f;
  float shiftFreq = 220.0f;
  float shiftPhase = 0.0f;

  float backfireEnv = 0.0f;
  float backfireToneEnv = 0.0f;
  float backfirePhase = 0.0f;

  float milestoneTimer = 0.0f;
  float milestoneDur = 0.0f;
  bool milestoneIsComplete = false;
  float chimePhase1 = 0.0f;
  float chimePhase2 = 0.0f;
  float chimePhase3 = 0.0f;

  float collisionEnv = 0.0f;
  float collisionSubEnv = 0.0f;
  float collisionPhase = 0.0f;

  float blinkerEnv = 0.0f;
  float blinkerFreq = 1350.0f;
  float blinkerPhase = 0.0f;

  float whooshEnv = 0.0f;
  float whooshDuration = 0.22f;
  float whooshProgress = 0.0f;
  float whooshLp = 0.0f;

  inline float nextNoise() {
    uint32_t x = rngState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rngState = x;
    return (static_cast<float>(x & 0xFFFFu) / 32767.5f) - 1.0f;
  }

  static void SDLCALL callback(void* userdata, SDL_AudioStream* astream, int additional_amount, int /*total_amount*/) {
    auto* self = static_cast<Impl*>(userdata);
    if (!self || additional_amount <= 0) return;

    const int bytesPerFrame = static_cast<int>(sizeof(float) * kChannels);
    int framesRemaining = additional_amount / bytesPerFrame;
    if (framesRemaining <= 0) framesRemaining = 256;

    float buffer[512 * kChannels];
    while (framesRemaining > 0) {
      int chunk = std::min(framesRemaining, 512);
      self->renderFrames(buffer, chunk);
      SDL_PutAudioStreamData(astream, buffer, chunk * bytesPerFrame);
      framesRemaining -= chunk;
    }
  }

  void renderFrames(float* out, int frames) {
    // Poll one-shot sequences once per chunk
    uint32_t sSeq = shiftSeq.load(std::memory_order_acquire);
    if (sSeq != lastShiftSeq) {
      lastShiftSeq = sSeq;
      shiftEnv = 1.0f;
      shiftFreq = shiftUp.load(std::memory_order_relaxed) ? 310.0f : 185.0f;
      shiftPhase = 0.0f;
    }

    uint32_t bSeq = backfireSeq.load(std::memory_order_acquire);
    if (bSeq != lastBackfireSeq) {
      lastBackfireSeq = bSeq;
      float amp = clampf(backfireAmp.load(std::memory_order_relaxed), 0.2f, 1.5f);
      backfireEnv = amp;
      backfireToneEnv = amp;
      backfirePhase = 0.0f;
    }

    uint32_t mSeq = milestoneSeq.load(std::memory_order_acquire);
    if (mSeq != lastMilestoneSeq) {
      lastMilestoneSeq = mSeq;
      milestoneIsComplete = milestoneComplete.load(std::memory_order_relaxed);
      milestoneDur = milestoneIsComplete ? 0.55f : 0.36f;
      milestoneTimer = milestoneDur;
      chimePhase1 = chimePhase2 = chimePhase3 = 0.0f;
    }

    uint32_t cSeq = collisionSeq.load(std::memory_order_acquire);
    if (cSeq != lastCollisionSeq) {
      lastCollisionSeq = cSeq;
      bool cr = collisionCrash.load(std::memory_order_relaxed);
      collisionEnv = cr ? 1.0f : 0.65f;
      collisionSubEnv = cr ? 1.0f : 0.7f;
      collisionPhase = 0.0f;
    }

    uint32_t blSeq = blinkerSeq.load(std::memory_order_acquire);
    if (blSeq != lastBlinkerSeq) {
      lastBlinkerSeq = blSeq;
      blinkerEnv = 0.65f;
      blinkerFreq = blinkerOn.load(std::memory_order_relaxed) ? 1420.0f : 1040.0f;
      blinkerPhase = 0.0f;
    }

    uint32_t wSeq = whooshSeq.load(std::memory_order_acquire);
    if (wSeq != lastWhooshSeq) {
      lastWhooshSeq = wSeq;
      whooshEnv = clampf(whooshAmp.load(std::memory_order_relaxed), 0.25f, 1.4f);
      whooshProgress = 0.0f;
    }

    const float tgtSpeed = clampf(speedMs.load(std::memory_order_relaxed), 0.0f, 140.0f);
    const float tgtRpm = clampf(rpm.load(std::memory_order_relaxed), 600.0f, 11000.0f);
    const float tgtRpmNorm = clampf(rpmNorm.load(std::memory_order_relaxed), 0.0f, 1.0f);
    const float tgtThrottle = clampf(throttle.load(std::memory_order_relaxed), 0.0f, 1.0f);
    const float tgtTurbo = clampf(turboBoost.load(std::memory_order_relaxed), 0.0f, 1.0f);
    const float latSlip = clampf(lateralSlip.load(std::memory_order_relaxed), 0.0f, 2.0f);
    const float slip = clampf(slipstream.load(std::memory_order_relaxed), 0.0f, 1.0f);
    const bool isBraking = braking.load(std::memory_order_relaxed);
    const bool isShoulder = onShoulder.load(std::memory_order_relaxed);
    const bool isHorn = hornActive.load(std::memory_order_relaxed);
    const bool isTunnel = inTunnel.load(std::memory_order_relaxed);
    const bool isCity = inCity.load(std::memory_order_relaxed);
    const bool isWet = wetRoad.load(std::memory_order_relaxed);
    const bool isLimiter = hitRevLimiter.load(std::memory_order_relaxed);
    const bool isMuted = muted.load(std::memory_order_relaxed) || suspended.load(std::memory_order_relaxed);
    const ToneKind tone = static_cast<ToneKind>(toneKind.load(std::memory_order_relaxed));

    const float targetMaster = isMuted ? 0.0f : 0.72f;

    // Cylinder firing order factor
    float cylFactor = 2.0f;
    float warmth = 0.35f;
    switch (tone) {
      case ToneKind::I4:       cylFactor = 2.0f; warmth = 0.30f; break;
      case ToneKind::T5:       cylFactor = 2.5f; warmth = 0.44f; break;
      case ToneKind::I6:       cylFactor = 3.0f; warmth = 0.40f; break;
      case ToneKind::I6High:   cylFactor = 3.0f; warmth = 0.25f; break;
      case ToneKind::V8:       cylFactor = 4.0f; warmth = 0.56f; break;
      case ToneKind::DieselV8: cylFactor = 3.5f; warmth = 0.68f; break;
      case ToneKind::V10:      cylFactor = 5.0f; warmth = 0.34f; break;
      case ToneKind::V12:      cylFactor = 6.0f; warmth = 0.30f; break;
      case ToneKind::EvDual:   cylFactor = 8.0f; warmth = 0.10f; break;
    }

    for (int i = 0; i < frames; ++i) {
      smoothMaster += (targetMaster - smoothMaster) * 0.0025f;
      smoothRpm += (tgtRpm - smoothRpm) * 0.004f;
      smoothThrottle += (tgtThrottle - smoothThrottle) * 0.004f;
      smoothSpeed += (tgtSpeed - smoothSpeed) * 0.003f;

      const float noise = nextNoise();

      // 1. Engine Synthesis
      float engSig = 0.0f;
      if (tone == ToneKind::EvDual) {
        float evFreq = 160.0f + smoothSpeed * 24.0f + tgtRpmNorm * 680.0f;
        engPhase = std::fmod(engPhase + evFreq * kInvSampleRate, 1.0f);
        subPhase = std::fmod(subPhase + (evFreq * 1.5f) * kInvSampleRate, 1.0f);
        float whine = std::sin(engPhase * kTwoPi) * 0.6f + std::sin(subPhase * kTwoPi) * 0.35f;
        engSig = whine * (0.08f + 0.14f * smoothThrottle + 0.08f * tgtRpmNorm);
      } else {
        float fireHz = (smoothRpm / 60.0f) * cylFactor;
        if (tone == ToneKind::DieselV8) fireHz *= 0.68f;
        engPhase = std::fmod(engPhase + fireHz * kInvSampleRate, 1.0f);
        subPhase = std::fmod(subPhase + (fireHz * 0.5f) * kInvSampleRate, 1.0f);

        float p1 = std::sin(engPhase * kTwoPi);
        float p2 = std::sin(engPhase * kTwoPi * 2.0f);
        float p3 = std::sin(engPhase * kTwoPi * 3.0f);
        float sub = std::sin(subPhase * kTwoPi);

        float raw = sub * warmth + p1 * 0.52f + p2 * (0.28f + 0.22f * smoothThrottle) + p3 * (0.14f + 0.18f * tgtRpmNorm);
        engSig = std::tanh(raw * (1.25f + 0.85f * smoothThrottle));

        if (isLimiter) {
          limiterPhase = std::fmod(limiterPhase + 18.0f * kInvSampleRate, 1.0f);
          if (limiterPhase < 0.38f) engSig *= 0.22f;
        }
        float engGain = 0.14f + 0.16f * smoothThrottle + 0.10f * tgtRpmNorm;
        if (isTunnel) engGain *= 1.28f;
        engSig *= engGain;
      }

      // 2. Turbo whine
      float turboSig = 0.0f;
      if (tgtTurbo > 0.03f && tone != ToneKind::EvDual) {
        float tFreq = 2100.0f + tgtTurbo * 2800.0f + tgtRpmNorm * 800.0f;
        turboPhase = std::fmod(turboPhase + tFreq * kInvSampleRate, 1.0f);
        turboSig = std::sin(turboPhase * kTwoPi) * (tgtTurbo * 0.055f);
      }

      // 3. Road / Wind / Wet / Shoulder / Brake / Tire Squeal
      float speedNorm = clampf(smoothSpeed / 85.0f, 0.0f, 1.4f);
      roadLp += (noise - roadLp) * 0.045f;
      windLp += (noise - windLp) * 0.14f;
      float windHp = noise - windLp;

      float roadGain = speedNorm * 0.10f + (isCity ? 0.02f : 0.0f);
      float windGain = speedNorm * speedNorm * (0.09f + 0.05f * slip);
      float roadWindSig = roadLp * roadGain + windHp * windGain;

      if (isWet) {
        rainLp += (noise - rainLp) * 0.32f;
        roadWindSig += (noise - rainLp) * (0.045f + speedNorm * 0.08f);
      }
      if (isShoulder && smoothSpeed > 2.0f) {
        rumblePhase = std::fmod(rumblePhase + (22.0f + smoothSpeed * 0.6f) * kInvSampleRate, 1.0f);
        float thump = (rumblePhase < 0.5f) ? 1.0f : 0.25f;
        roadWindSig += roadLp * thump * 0.24f;
      }
      if (isBraking && smoothSpeed > 6.0f) {
        roadWindSig += windHp * 0.03f;
      }

      float squealSig = 0.0f;
      if (latSlip > 0.22f && smoothSpeed > 8.0f) {
        float slipAmt = clampf((latSlip - 0.22f) * 1.1f, 0.0f, 1.0f);
        squealPhase = std::fmod(squealPhase + (860.0f + slipAmt * 240.0f) * kInvSampleRate, 1.0f);
        squealSig = (std::sin(squealPhase * kTwoPi) * 0.65f + windHp * 0.35f) * slipAmt * 0.11f;
      }

      // 4. Horn (dual tone)
      float hornSig = 0.0f;
      if (isHorn) {
        hornPhase1 = std::fmod(hornPhase1 + 415.0f * kInvSampleRate, 1.0f);
        hornPhase2 = std::fmod(hornPhase2 + 523.25f * kInvSampleRate, 1.0f);
        hornSig = (std::sin(hornPhase1 * kTwoPi) + std::sin(hornPhase2 * kTwoPi)) * 0.11f;
      }

      // 5. One-shots
      float fxL = 0.0f;
      float fxR = 0.0f;

      if (shiftEnv > 0.001f) {
        shiftPhase = std::fmod(shiftPhase + shiftFreq * kInvSampleRate, 1.0f);
        float sClick = (std::sin(shiftPhase * kTwoPi) * 0.6f + roadLp * 0.4f) * shiftEnv * 0.20f;
        fxL += sClick;
        fxR += sClick;
        shiftEnv *= 0.9984f;
      }

      if (backfireEnv > 0.001f) {
        backfirePhase = std::fmod(backfirePhase + 95.0f * kInvSampleRate, 1.0f);
        float pop = (noise * 0.65f + std::sin(backfirePhase * kTwoPi) * 0.35f) * backfireEnv * 0.34f;
        fxL += pop;
        fxR += pop;
        backfireEnv *= 0.9988f;
      }

      if (milestoneTimer > 0.0f) {
        float elapsed = milestoneDur - milestoneTimer;
        float env = clampf(milestoneTimer / 0.18f, 0.0f, 1.0f);
        chimePhase1 = std::fmod(chimePhase1 + 523.25f * kInvSampleRate, 1.0f); // C5
        chimePhase2 = std::fmod(chimePhase2 + 659.25f * kInvSampleRate, 1.0f); // E5
        chimePhase3 = std::fmod(chimePhase3 + 783.99f * kInvSampleRate, 1.0f); // G5
        float chime = std::sin(chimePhase1 * kTwoPi) * 0.45f;
        if (elapsed > 0.07f) chime += std::sin(chimePhase2 * kTwoPi) * 0.45f;
        if (milestoneIsComplete && elapsed > 0.15f) chime += std::sin(chimePhase3 * kTwoPi) * 0.50f;
        chime *= env * 0.16f;
        fxL += chime;
        fxR += chime;
        milestoneTimer -= kInvSampleRate;
      }

      if (collisionEnv > 0.001f) {
        collisionPhase = std::fmod(collisionPhase + 68.0f * kInvSampleRate, 1.0f);
        float thud = std::sin(collisionPhase * kTwoPi) * collisionSubEnv * 0.45f;
        float crunch = noise * collisionEnv * 0.38f;
        fxL += thud + crunch;
        fxR += thud + crunch;
        collisionEnv *= 0.9993f;
        collisionSubEnv *= 0.9989f;
      }

      if (blinkerEnv > 0.001f) {
        blinkerPhase = std::fmod(blinkerPhase + blinkerFreq * kInvSampleRate, 1.0f);
        float tick = std::sin(blinkerPhase * kTwoPi) * blinkerEnv * 0.10f;
        fxL += tick;
        fxR += tick;
        blinkerEnv *= 0.9915f;
      }

      if (whooshEnv > 0.001f) {
        whooshProgress += kInvSampleRate / whooshDuration;
        float pan = clampf(whooshProgress, 0.0f, 1.0f);
        whooshLp += (noise - whooshLp) * (0.06f + 0.18f * std::sin(pan * 3.14159f));
        float wSig = whooshLp * whooshEnv * 0.24f;
        fxL += wSig * (1.25f - 0.6f * pan);
        fxR += wSig * (0.65f + 0.6f * pan);
        whooshEnv *= 0.9993f;
      }

      float mono = engSig + turboSig + roadWindSig + squealSig + hornSig;
      float left = std::tanh((mono + fxL) * smoothMaster);
      float right = std::tanh((mono + fxR) * smoothMaster);

      out[i * kChannels + 0] = clampf(left, -0.96f, 0.96f);
      out[i * kChannels + 1] = clampf(right, -0.96f, 0.96f);
    }
  }
};

AudioEngine::~AudioEngine() {
  shutdown();
}

bool AudioEngine::init() {
  shutdown();
  impl_ = new Impl();

  if (!SDL_WasInit(SDL_INIT_AUDIO)) {
    if (!SDL_InitSubSystem(SDL_INIT_AUDIO)) {
      SDL_Log("AudioEngine SDL_InitSubSystem(SDL_INIT_AUDIO) failed: %s", SDL_GetError());
      return false;
    }
    impl_->audioSubsysInitedHere = true;
  }

  SDL_AudioSpec spec{SDL_AUDIO_F32, kChannels, kSampleRate};
  impl_->stream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,
                                            &spec,
                                            &Impl::callback,
                                            impl_);
  if (!impl_->stream) {
    SDL_Log("AudioEngine SDL_OpenAudioDeviceStream failed: %s", SDL_GetError());
    return false;
  }

  if (!SDL_ResumeAudioStreamDevice(impl_->stream)) {
    SDL_Log("AudioEngine SDL_ResumeAudioStreamDevice failed: %s", SDL_GetError());
    return false;
  }
  return true;
}

void AudioEngine::update(const AudioState& state) {
  if (!impl_) return;
  impl_->speedMs.store(state.speedMs, std::memory_order_relaxed);
  impl_->rpm.store(state.rpm, std::memory_order_relaxed);
  impl_->rpmNorm.store(state.rpmNorm, std::memory_order_relaxed);
  impl_->throttle.store(state.throttle, std::memory_order_relaxed);
  impl_->turboBoost.store(state.turboBoost, std::memory_order_relaxed);
  impl_->lateralSlip.store(state.lateralSlip, std::memory_order_relaxed);
  impl_->slipstream.store(state.slipstream, std::memory_order_relaxed);
  impl_->braking.store(state.braking, std::memory_order_relaxed);
  impl_->onShoulder.store(state.onShoulder, std::memory_order_relaxed);
  impl_->hornActive.store(state.hornActive, std::memory_order_relaxed);
  impl_->inTunnel.store(state.inTunnel, std::memory_order_relaxed);
  impl_->inCity.store(state.inCity, std::memory_order_relaxed);
  impl_->wetRoad.store(state.wetRoad, std::memory_order_relaxed);
  impl_->hitRevLimiter.store(state.hitRevLimiter, std::memory_order_relaxed);
  impl_->muted.store(state.muted, std::memory_order_relaxed);
  impl_->toneKind.store(static_cast<int>(parseTone(state.engineTone)), std::memory_order_relaxed);
}

void AudioEngine::playShift(bool up) {
  if (!impl_) return;
  impl_->shiftUp.store(up, std::memory_order_relaxed);
  impl_->shiftSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::playBackfire(float intensity) {
  if (!impl_) return;
  impl_->backfireAmp.store(intensity, std::memory_order_relaxed);
  impl_->backfireSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::playCityMilestone(bool complete) {
  if (!impl_) return;
  impl_->milestoneComplete.store(complete, std::memory_order_relaxed);
  impl_->milestoneSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::playCollision(bool crash) {
  if (!impl_) return;
  impl_->collisionCrash.store(crash, std::memory_order_relaxed);
  impl_->collisionSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::playBlinkerTick(bool on) {
  if (!impl_) return;
  impl_->blinkerOn.store(on, std::memory_order_relaxed);
  impl_->blinkerSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::playPassWhoosh(float intensity) {
  if (!impl_) return;
  impl_->whooshAmp.store(intensity, std::memory_order_relaxed);
  impl_->whooshSeq.fetch_add(1, std::memory_order_release);
}

void AudioEngine::suspend() {
  if (!impl_) return;
  impl_->suspended.store(true, std::memory_order_relaxed);
  if (impl_->stream) SDL_PauseAudioStreamDevice(impl_->stream);
}

void AudioEngine::resume() {
  if (!impl_) return;
  impl_->suspended.store(false, std::memory_order_relaxed);
  if (impl_->stream) SDL_ResumeAudioStreamDevice(impl_->stream);
}

void AudioEngine::shutdown() {
  if (!impl_) return;
  if (impl_->stream) {
    SDL_DestroyAudioStream(impl_->stream);
    impl_->stream = nullptr;
  }
  if (impl_->audioSubsysInitedHere) {
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
  }
  delete impl_;
  impl_ = nullptr;
}

} // namespace hw
