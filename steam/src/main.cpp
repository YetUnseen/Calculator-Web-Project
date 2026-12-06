#include <SDL3/SDL.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "audio.h"
#include "economy.h"
#include "hud.h"
#include "physics.h"
#include "renderer.h"
#include "steam_bridge.h"
#include "traffic.h"
#include "types.h"
#include "world.h"

namespace {

constexpr const char* kCloudSaveFile = "highway_drive_save.json";

float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

std::string formatMoney(double amount) {
  long long v = static_cast<long long>(std::floor(amount + 0.5));
  std::string digits = std::to_string(v < 0 ? -v : v);
  std::string out;
  int count = 0;
  for (int i = static_cast<int>(digits.size()) - 1; i >= 0; --i) {
    if (count > 0 && count % 3 == 0) out.push_back(',');
    out.push_back(digits[static_cast<size_t>(i)]);
    ++count;
  }
  std::reverse(out.begin(), out.end());
  return (v < 0 ? "-$" : "$") + out;
}

struct CalcState {
  std::string current = "0";
  double prev = 0.0;
  bool hasPrev = false;
  char op = '\0';
  bool resetNext = false;
  std::string rawDigits;
  std::string history;

  static double compute(double a, double b, char oper) {
    switch (oper) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b == 0.0 ? 0.0 : a / b;
      default: return b;
    }
  }

  static std::string opSymbol(char oper) {
    if (oper == '*') return "x";
    if (oper == '/') return "/";
    return std::string(1, oper);
  }

  static std::string formatNum(double v) {
    char buf[64];
    std::snprintf(buf, sizeof(buf), "%.10g", v);
    return std::string(buf);
  }

  // Returns true when 190311 + '=' unlocks the game.
  bool input(const std::string& tok) {
    if (tok.size() == 1 && tok[0] >= '0' && tok[0] <= '9') {
      rawDigits.push_back(tok[0]);
      if (rawDigits.size() > 12) {
        rawDigits.erase(0, rawDigits.size() - 12);
      }
      if (current == "0" || resetNext) {
        current = tok;
        resetNext = false;
      } else if (current.size() < 14) {
        current += tok;
      }
      return false;
    }
    if (tok == ".") {
      if (resetNext) {
        current = "0.";
        resetNext = false;
      } else if (current.find('.') == std::string::npos) {
        current += ".";
      }
      return false;
    }
    if (tok == "AC") {
      current = "0";
      prev = 0.0;
      hasPrev = false;
      op = '\0';
      resetNext = false;
      rawDigits.clear();
      history.clear();
      return false;
    }
    if (tok == "BACK") {
      if (!rawDigits.empty()) rawDigits.pop_back();
      if (!resetNext) {
        if (current.size() > 1) current.pop_back();
        else current = "0";
      }
      return false;
    }
    if (tok == "SIGN") {
      if (current != "0") {
        if (!current.empty() && current[0] == '-') current.erase(0, 1);
        else current.insert(current.begin(), '-');
      }
      return false;
    }
    if (tok == "%") {
      double val = std::atof(current.c_str());
      current = formatNum(val / 100.0);
      return false;
    }
    if (tok == "+" || tok == "-" || tok == "*" || tok == "/") {
      double curVal = std::atof(current.c_str());
      if (hasPrev && op != '\0' && !resetNext) {
        prev = compute(prev, curVal, op);
        current = formatNum(prev);
      } else {
        prev = curVal;
        hasPrev = true;
      }
      op = tok[0];
      resetNext = true;
      history = formatNum(prev) + " " + opSymbol(op);
      return false;
    }
    if (tok == "=") {
      const bool hasPasscode =
          current == "190311" ||
          (rawDigits.size() >= 6 &&
           rawDigits.compare(rawDigits.size() - 6, 6, "190311") == 0);
      if (hasPasscode) {
        current = "0";
        prev = 0.0;
        hasPrev = false;
        op = '\0';
        resetNext = false;
        rawDigits.clear();
        history.clear();
        return true;
      }
      if (hasPrev && op != '\0') {
        double curVal = std::atof(current.c_str());
        double res = compute(prev, curVal, op);
        history = formatNum(prev) + " " + opSymbol(op) + " " + formatNum(curVal) + " =";
        current = formatNum(res);
        prev = 0.0;
        hasPrev = false;
        op = '\0';
        resetNext = true;
      }
    }
    return false;
  }
};

// Maps mouse click (in framebuffer pixels) to exact calculator keypad coordinates in hud.cpp.
std::string hitTestCalculatorButton(float mx, float my, int fbW, int fbH) {
  const float fw = static_cast<float>(fbW);
  const float fh = static_cast<float>(fbH);
  const float uiScale = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);
  const float cardW = 360.0f * uiScale;
  const float cardH = 520.0f * uiScale;
  const float cx = (fw - cardW) * 0.5f;
  const float cy = (fh - cardH) * 0.5f;
  const float topBarH = 38.0f * uiScale;
  const float pad = 16.0f * uiScale;
  const float dispY = cy + topBarH + 12.0f * uiScale;
  const float dispH = 98.0f * uiScale;
  const float innerW = cardW - 2.0f * pad;
  const float gridY = dispY + dispH + 14.0f * uiScale;
  const float gridH = cardH - (gridY - cy) - pad;
  const float gap = 8.0f * uiScale;
  const float btnW = (innerW - 3.0f * gap) / 4.0f;
  const float btnH = (gridH - 4.0f * gap) / 5.0f;

  struct BtnDef {
    const char* tok;
    int row;
    int col;
    int colSpan;
  };
  static constexpr BtnDef kBtns[] = {
      {"AC", 0, 0, 1}, {"SIGN", 0, 1, 1}, {"%", 0, 2, 1}, {"/", 0, 3, 1},
      {"7", 1, 0, 1},  {"8", 1, 1, 1},    {"9", 1, 2, 1}, {"*", 1, 3, 1},
      {"4", 2, 0, 1},  {"5", 2, 1, 1},    {"6", 2, 2, 1}, {"-", 2, 3, 1},
      {"1", 3, 0, 1},  {"2", 3, 1, 1},    {"3", 3, 2, 1}, {"+", 3, 3, 1},
      {"0", 4, 0, 2},  {".", 4, 2, 1},    {"=", 4, 3, 1}
  };
  for (const auto& b : kBtns) {
    const float bx = cx + pad + static_cast<float>(b.col) * (btnW + gap);
    const float by = gridY + static_cast<float>(b.row) * (btnH + gap);
    const float bw = static_cast<float>(b.colSpan) * btnW + static_cast<float>(b.colSpan - 1) * gap;
    if (mx >= bx && mx <= bx + bw && my >= by && my <= by + btnH) {
      return b.tok;
    }
  }
  return {};
}

} // namespace

int main(int argc, char* argv[]) {
  int smokeFrames = 0;
  for (int i = 1; i < argc; ++i) {
    if (std::strcmp(argv[i], "--smoke-frames") == 0 && i + 1 < argc) {
      smokeFrames = std::max(1, std::atoi(argv[++i]));
    }
  }

  if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_GAMEPAD)) {
    std::fprintf(stderr, "SDL_Init failed: %s\n", SDL_GetError());
    return 1;
  }

  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 4);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 1);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_FLAGS, SDL_GL_CONTEXT_FORWARD_COMPATIBLE_FLAG);
  SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
  SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24);

  int winW = 1280;
  int winH = 720;
  SDL_Window* window = SDL_CreateWindow(
      "Calculator", winW, winH, SDL_WINDOW_OPENGL | SDL_WINDOW_RESIZABLE);
  if (!window) {
    std::fprintf(stderr, "SDL_CreateWindow failed: %s\n", SDL_GetError());
    SDL_Quit();
    return 1;
  }

  SDL_GLContext glCtx = SDL_GL_CreateContext(window);
  if (!glCtx) {
    std::fprintf(stderr, "SDL_GL_CreateContext failed: %s\n", SDL_GetError());
    SDL_DestroyWindow(window);
    SDL_Quit();
    return 1;
  }
  SDL_GL_MakeCurrent(window, glCtx);
  SDL_GL_SetSwapInterval(smokeFrames > 0 ? 0 : 1);

  int fbW = winW;
  int fbH = winH;
  SDL_GetWindowSizeInPixels(window, &fbW, &fbH);

  hw::SteamBridge steam;
  steam.init();

  hw::Economy economy;
  {
    const std::string saved = steam.readCloudSave(kCloudSaveFile);
    if (!saved.empty()) {
      economy.deserializeJson(saved);
    }
  }

  hw::HighwayWorld world;
  hw::TrafficSim traffic(24);
  hw::PlayerPhysics physics;
  hw::Renderer renderer;
  hw::HudOverlay hud;
  hw::AudioEngine audio;

  if (!renderer.init(fbW, fbH)) {
    std::fprintf(stderr, "Renderer::init failed\n");
    SDL_GL_DestroyContext(glCtx);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return 1;
  }
  if (!hud.init(fbW, fbH)) {
    std::fprintf(stderr, "HudOverlay::init failed\n");
    renderer.shutdown();
    SDL_GL_DestroyContext(glCtx);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return 1;
  }

  const bool audioOk = audio.init();
  if (audioOk) {
    audio.suspend();
  }

  hw::TransmissionMode transMode = hw::TransmissionMode::Auto;
  hw::CameraMode cameraMode = hw::CameraMode::Chase;
  hw::ScreenMode screenMode = hw::ScreenMode::Calculator;
  int weatherIndex = 0;

  physics.reset(economy.getActiveCarSpec(), transMode);
  traffic.reset(physics.state().s, 2, world.getWeatherPreset(weatherIndex));
  world.updateLUT(physics.state().s);

  CalcState calc;
  bool audioMuted = false;
  bool speedAssistCruise = false;
  bool speedAssistLimit = false;
  float speedAssistTargetKmh = 110.0f;
  int selectedGarageIdx = std::max(0, economy.getActiveCarIndex());

  std::string toastText;
  float toastTimer = 0.0f;
  std::string bonusText;
  float bonusTimer = 0.0f;
  float cleanDriveMeters = 0.0f;
  float saveTimer = 0.0f;
  float richPresenceTimer = 0.0f;
  float signalTimer = 0.0f;
  float signalStartD = 0.0f;
  bool signalMovedEnough = false;
  bool lastBlinkOn = false;
  bool hornActive = false;
  bool highBeams = false;

  auto showToast = [&](const std::string& msg, float dur = 2.0f) {
    toastText = msg;
    toastTimer = dur;
  };
  auto showBonus = [&](const std::string& msg, float dur = 1.8f) {
    bonusText = msg;
    bonusTimer = dur;
  };
  auto saveProgress = [&]() {
    steam.writeCloudSave(kCloudSaveFile, economy.serializeJson());
  };
  auto checkAchievements = [&](const std::string& evType, bool evFlag) {
    if (economy.getCitiesVisited() >= 1) {
      steam.unlockAchievement(hw::ach::FIRST_CITY);
    }
    if (economy.getUniqueCitiesCount() >= 5) {
      steam.unlockAchievement(hw::ach::ALL_CITIES);
    }
    if (physics.state().speed * 3.6f >= 300.0f) {
      steam.unlockAchievement(hw::ach::SPEED_300);
    }
    if (evType == "thread_needle") {
      steam.unlockAchievement(hw::ach::THREAD_NEEDLE);
    }
    if (evType == "clean_pass" && evFlag) {
      steam.unlockAchievement(hw::ach::SLIPSTREAM_PRO);
    }
    if (economy.isOwned("colossus_truck")) {
      steam.unlockAchievement(hw::ach::COLOSSUS_SECRET);
    }
    if (cleanDriveMeters >= 10000.0f) {
      steam.unlockAchievement(hw::ach::CLEAN_10KM);
    }
    const auto achToasts = steam.consumeAchievementToasts();
    for (const auto& id : achToasts) {
      showToast("Achievement Unlocked: " + id, 2.8f);
    }
  };

  auto unlockFromCalc = [&]() {
    screenMode = hw::ScreenMode::Driving;
    SDL_SetWindowTitle(window, "Highway Drive");
    if (audioOk && !audioMuted) {
      audio.resume();
    }
    showToast("Highway Drive Active", 1.8f);
  };

  auto lockToCalc = [&]() {
    screenMode = hw::ScreenMode::Calculator;
    hornActive = false;
    saveProgress();
    if (audioOk) {
      audio.suspend();
    }
    SDL_SetWindowTitle(window, "Calculator");
  };

  auto restartDrive = [&](bool resetStreakIfNotCrashed) {
    if (resetStreakIfNotCrashed && !physics.state().crashed) {
      economy.resetCrashStreak();
    }
    cleanDriveMeters = 0.0f;
    speedAssistCruise = false;
    speedAssistLimit = false;
    hornActive = false;
    world.resetRoute();
    physics.reset(economy.getActiveCarSpec(), transMode);
    traffic.reset(physics.state().s, 2, world.getWeatherPreset(weatherIndex));
    world.updateLUT(physics.state().s);
    screenMode = hw::ScreenMode::Driving;
    if (audioOk && !audioMuted) audio.resume();
    showToast("Highway Drive Restarted", 1.5f);
  };

  SDL_Gamepad* gamepad = nullptr;
  {
    int count = 0;
    SDL_JoystickID* pads = SDL_GetGamepads(&count);
    if (pads && count > 0) {
      gamepad = SDL_OpenGamepad(pads[0]);
    }
    SDL_free(pads);
  }

  if (smokeFrames > 0) {
    unlockFromCalc();
  }

  std::vector<hw::RoadSlice> roadSlices;
  roadSlices.reserve(200);
  std::vector<hw::GameEvent> simEvents;

  Uint64 prevTicksNs = SDL_GetTicksNS();
  float totalTimeSec = 0.0f;
  bool running = true;
  int frameCount = 0;

  while (running) {
    const Uint64 nowNs = SDL_GetTicksNS();
    float dt = static_cast<float>(nowNs - prevTicksNs) / 1e9f;
    prevTicksNs = nowNs;
    dt = clampf(std::isfinite(dt) && dt > 0.0f ? dt : 0.016f, 0.001f, 0.05f);
    totalTimeSec += dt;

    steam.runCallbacks();

    std::vector<hw::CarSpec> visibleCars = economy.getVisibleCars();
    if (visibleCars.empty()) visibleCars = economy.getAllCars();
    if (selectedGarageIdx >= static_cast<int>(visibleCars.size())) {
      selectedGarageIdx = 0;
    }

    SDL_Event ev;
    while (SDL_PollEvent(&ev)) {
      if (ev.type == SDL_EVENT_QUIT) {
        running = false;
      } else if (ev.type == SDL_EVENT_WINDOW_RESIZED) {
        winW = ev.window.data1;
        winH = ev.window.data2;
        SDL_GetWindowSizeInPixels(window, &fbW, &fbH);
        renderer.resize(fbW, fbH);
        hud.resize(fbW, fbH);
      } else if (ev.type == SDL_EVENT_GAMEPAD_ADDED) {
        if (!gamepad) {
          gamepad = SDL_OpenGamepad(ev.gdevice.which);
        }
      } else if (ev.type == SDL_EVENT_GAMEPAD_REMOVED) {
        if (gamepad && SDL_GetGamepadID(gamepad) == ev.gdevice.which) {
          SDL_CloseGamepad(gamepad);
          gamepad = nullptr;
        }
      } else if (ev.type == SDL_EVENT_MOUSE_BUTTON_DOWN &&
                 screenMode == hw::ScreenMode::Calculator) {
        const float scaleX = winW > 0 ? static_cast<float>(fbW) / static_cast<float>(winW) : 1.0f;
        const float scaleY = winH > 0 ? static_cast<float>(fbH) / static_cast<float>(winH) : 1.0f;
        const std::string tok =
            hitTestCalculatorButton(ev.button.x * scaleX, ev.button.y * scaleY, fbW, fbH);
        if (!tok.empty() && calc.input(tok)) {
          unlockFromCalc();
        }
      } else if (ev.type == SDL_EVENT_KEY_DOWN) {
        const SDL_Keycode key = ev.key.key;
        const SDL_Scancode sc = ev.key.scancode;
        const bool repeat = ev.key.repeat;

        if (screenMode == hw::ScreenMode::Calculator) {
          std::string tok;
          if (key >= SDLK_0 && key <= SDLK_9) {
            tok = std::string(1, static_cast<char>('0' + (key - SDLK_0)));
          } else if (sc >= SDL_SCANCODE_KP_1 && sc <= SDL_SCANCODE_KP_9) {
            tok = std::string(1, static_cast<char>('1' + (sc - SDL_SCANCODE_KP_1)));
          } else if (sc == SDL_SCANCODE_KP_0) {
            tok = "0";
          } else if (key == SDLK_PERIOD || sc == SDL_SCANCODE_KP_PERIOD) {
            tok = ".";
          } else if (key == SDLK_PLUS || sc == SDL_SCANCODE_KP_PLUS) {
            tok = "+";
          } else if (key == SDLK_MINUS || sc == SDL_SCANCODE_KP_MINUS) {
            tok = "-";
          } else if (key == SDLK_ASTERISK || sc == SDL_SCANCODE_KP_MULTIPLY) {
            tok = "*";
          } else if (key == SDLK_SLASH || sc == SDL_SCANCODE_KP_DIVIDE) {
            tok = "/";
          } else if (key == SDLK_PERCENT) {
            tok = "%";
          } else if (key == SDLK_EQUALS || key == SDLK_RETURN || sc == SDL_SCANCODE_KP_ENTER) {
            tok = "=";
          } else if (key == SDLK_BACKSPACE) {
            tok = "BACK";
          } else if (key == SDLK_ESCAPE || key == SDLK_DELETE || key == SDLK_C) {
            tok = "AC";
          }
          if (!tok.empty() && calc.input(tok)) {
            unlockFromCalc();
          }
          continue;
        }

        if (sc == SDL_SCANCODE_GRAVE && !repeat) {
          lockToCalc();
          continue;
        }

        if (key == SDLK_G && !repeat) {
          if (screenMode == hw::ScreenMode::Garage) {
            screenMode = physics.state().crashed ? hw::ScreenMode::Crashed : hw::ScreenMode::Driving;
            if (audioOk && !audioMuted && screenMode == hw::ScreenMode::Driving) audio.resume();
          } else {
            screenMode = hw::ScreenMode::Garage;
            if (audioOk) audio.suspend();
            for (size_t i = 0; i < visibleCars.size(); ++i) {
              if (visibleCars[i].id == economy.getActiveCarSpec().id) {
                selectedGarageIdx = static_cast<int>(i);
                break;
              }
            }
          }
          continue;
        }

        if ((key == SDLK_ESCAPE || key == SDLK_P) && !repeat) {
          if (screenMode == hw::ScreenMode::Garage) {
            screenMode = physics.state().crashed ? hw::ScreenMode::Crashed : hw::ScreenMode::Driving;
            if (audioOk && !audioMuted && screenMode == hw::ScreenMode::Driving) audio.resume();
          } else if (screenMode == hw::ScreenMode::Driving) {
            screenMode = hw::ScreenMode::Paused;
            if (audioOk) audio.suspend();
          } else if (screenMode == hw::ScreenMode::Paused) {
            screenMode = hw::ScreenMode::Driving;
            if (audioOk && !audioMuted) audio.resume();
          }
          continue;
        }

        if (screenMode == hw::ScreenMode::Garage && !repeat) {
          if (key == SDLK_LEFT || key == SDLK_A) {
            selectedGarageIdx =
                (selectedGarageIdx - 1 + static_cast<int>(visibleCars.size())) %
                static_cast<int>(visibleCars.size());
          } else if (key == SDLK_RIGHT || key == SDLK_D) {
            selectedGarageIdx = (selectedGarageIdx + 1) % static_cast<int>(visibleCars.size());
          } else if (key == SDLK_RETURN || key == SDLK_SPACE) {
            const auto& car = visibleCars[static_cast<size_t>(selectedGarageIdx)];
            if (economy.isOwned(car.id)) {
              economy.selectCar(car.id);
              physics.applyCarSpec(economy.getActiveCarSpec());
              saveProgress();
              showToast("Selected " + car.name, 1.5f);
            } else if (economy.buyCar(car.id)) {
              physics.applyCarSpec(economy.getActiveCarSpec());
              saveProgress();
              showToast("Purchased " + car.name + "!", 1.8f);
            } else {
              showToast("Insufficient Funds", 1.2f);
            }
          }
          continue;
        }

        if ((key == SDLK_R || (physics.state().crashed && key == SDLK_RETURN)) && !repeat) {
          restartDrive(true);
          continue;
        }

        if (screenMode != hw::ScreenMode::Driving) continue;

        if ((key == SDLK_E) && !repeat) {
          simEvents.clear();
          physics.shiftUp(simEvents);
          for (const auto& ge : simEvents) {
            if (ge.type == "shift" && audioOk) audio.playShift(true);
          }
        } else if ((key == SDLK_Q) && !repeat) {
          simEvents.clear();
          physics.shiftDown(simEvents);
          for (const auto& ge : simEvents) {
            if (ge.type == "shift" && audioOk) audio.playShift(false);
          }
        } else if (key == SDLK_M && !repeat) {
          if (transMode == hw::TransmissionMode::Auto) transMode = hw::TransmissionMode::Semi;
          else if (transMode == hw::TransmissionMode::Semi) transMode = hw::TransmissionMode::Manual;
          else transMode = hw::TransmissionMode::Auto;
          physics.setTransmissionMode(transMode);
          showToast(transMode == hw::TransmissionMode::Auto
                        ? "Transmission: AUTO"
                        : transMode == hw::TransmissionMode::Semi
                              ? "Transmission: SEMI"
                              : "Transmission: MANUAL",
                    1.3f);
        } else if (key == SDLK_Z && !repeat) {
          const int nextSig = physics.state().signalMode == -1 ? 0 : -1;
          physics.setSignalMode(nextSig);
          signalTimer = 0.0f;
          signalStartD = physics.state().d;
          signalMovedEnough = false;
        } else if (key == SDLK_C && !repeat) {
          const int nextSig = physics.state().signalMode == 1 ? 0 : 1;
          physics.setSignalMode(nextSig);
          signalTimer = 0.0f;
          signalStartD = physics.state().d;
          signalMovedEnough = false;
        } else if (key == SDLK_X && !repeat) {
          const int nextSig = physics.state().signalMode == 2 ? 0 : 2;
          physics.setSignalMode(nextSig);
          signalTimer = 0.0f;
        } else if (key == SDLK_V && !repeat) {
          int nextCam = (static_cast<int>(cameraMode) + 1) % 4;
          cameraMode = static_cast<hw::CameraMode>(nextCam);
          static const char* kCamNames[4] = {"Chase", "Far Chase", "Interior", "Hood"};
          showToast(std::string("Camera: ") + kCamNames[nextCam], 1.2f);
        } else if (key == SDLK_T && !repeat) {
          weatherIndex = (weatherIndex + 1) % std::max(1, world.getWeatherCount());
          showToast("Weather: " + world.getWeatherPreset(weatherIndex).name, 1.3f);
        } else if (key == SDLK_L && !repeat) {
          highBeams = !highBeams;
          showToast(highBeams ? "High Beams: ON" : "High Beams: OFF", 1.1f);
        } else if (key == SDLK_K && !repeat) {
          audioMuted = !audioMuted;
          if (audioOk) {
            if (audioMuted) audio.suspend();
            else audio.resume();
          }
          showToast(audioMuted ? "Audio Muted" : "Audio Enabled", 1.2f);
        } else if (key == SDLK_U && !repeat) {
          speedAssistCruise = !speedAssistCruise;
          if (speedAssistCruise) {
            speedAssistLimit = false;
            speedAssistTargetKmh =
                std::max(60.0f, std::round((physics.state().speed * 3.6f) / 5.0f) * 5.0f);
          }
          showToast(speedAssistCruise ? "Cruise Control: ON" : "Cruise Control: OFF", 1.2f);
        } else if (key == SDLK_Y && !repeat) {
          speedAssistLimit = !speedAssistLimit;
          if (speedAssistLimit) {
            speedAssistCruise = false;
            speedAssistTargetKmh = world.getRadarLimitKmh(physics.state().s);
          }
          showToast(speedAssistLimit ? "Speed Limiter: ON" : "Speed Limiter: OFF", 1.2f);
        } else if ((key == SDLK_MINUS || key == SDLK_LEFTBRACKET) && !repeat) {
          speedAssistTargetKmh = clampf(speedAssistTargetKmh - 5.0f, 40.0f, 340.0f);
        } else if ((key == SDLK_5 || key == SDLK_EQUALS || key == SDLK_RIGHTBRACKET) && !repeat) {
          speedAssistTargetKmh = clampf(speedAssistTargetKmh + 5.0f, 40.0f, 340.0f);
        }
      } else if (ev.type == SDL_EVENT_GAMEPAD_BUTTON_DOWN && screenMode == hw::ScreenMode::Driving) {
        const Uint8 btn = ev.gbutton.button;
        if (btn == SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER) {
          simEvents.clear();
          physics.shiftUp(simEvents);
          if (audioOk && !simEvents.empty() && simEvents[0].type == "shift") audio.playShift(true);
        } else if (btn == SDL_GAMEPAD_BUTTON_LEFT_SHOULDER) {
          simEvents.clear();
          physics.shiftDown(simEvents);
          if (audioOk && !simEvents.empty() && simEvents[0].type == "shift") audio.playShift(false);
        } else if (btn == SDL_GAMEPAD_BUTTON_NORTH) {
          if (transMode == hw::TransmissionMode::Auto) transMode = hw::TransmissionMode::Semi;
          else if (transMode == hw::TransmissionMode::Semi) transMode = hw::TransmissionMode::Manual;
          else transMode = hw::TransmissionMode::Auto;
          physics.setTransmissionMode(transMode);
        } else if (btn == SDL_GAMEPAD_BUTTON_BACK) {
          cameraMode = static_cast<hw::CameraMode>((static_cast<int>(cameraMode) + 1) % 4);
        } else if (btn == SDL_GAMEPAD_BUTTON_DPAD_UP) {
          weatherIndex = (weatherIndex + 1) % std::max(1, world.getWeatherCount());
        } else if (btn == SDL_GAMEPAD_BUTTON_DPAD_LEFT) {
          physics.setSignalMode(physics.state().signalMode == -1 ? 0 : -1);
        } else if (btn == SDL_GAMEPAD_BUTTON_DPAD_RIGHT) {
          physics.setSignalMode(physics.state().signalMode == 1 ? 0 : 1);
        } else if (btn == SDL_GAMEPAD_BUTTON_DPAD_DOWN) {
          physics.setSignalMode(physics.state().signalMode == 2 ? 0 : 2);
        } else if (btn == SDL_GAMEPAD_BUTTON_START) {
          screenMode = hw::ScreenMode::Paused;
          if (audioOk) audio.suspend();
        }
      }
    }

    if (toastTimer > 0.0f) {
      toastTimer = std::max(0.0f, toastTimer - dt);
      if (toastTimer <= 0.0f) toastText.clear();
    }
    if (bonusTimer > 0.0f) {
      bonusTimer = std::max(0.0f, bonusTimer - dt);
      if (bonusTimer <= 0.0f) bonusText.clear();
    }

    const hw::WeatherPreset& weather = world.getWeatherPreset(weatherIndex);

    if (screenMode == hw::ScreenMode::Driving) {
      const bool* kb = SDL_GetKeyboardState(nullptr);
      hw::InputState input;
      input.throttle = (kb[SDL_SCANCODE_W] || kb[SDL_SCANCODE_UP]) ? 1.0f : 0.0f;
      input.brake = (kb[SDL_SCANCODE_S] || kb[SDL_SCANCODE_DOWN]) ? 1.0f : 0.0f;
      input.left = kb[SDL_SCANCODE_A] || kb[SDL_SCANCODE_LEFT];
      input.right = kb[SDL_SCANCODE_D] || kb[SDL_SCANCODE_RIGHT];
      input.clutch = kb[SDL_SCANCODE_LSHIFT];
      input.horn = kb[SDL_SCANCODE_H] || kb[SDL_SCANCODE_SPACE];
      input.steerAxis = (input.right ? 1.0f : 0.0f) - (input.left ? 1.0f : 0.0f);

      if (gamepad) {
        const float rt = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_RIGHT_TRIGGER) / 32767.0f;
        const float lt = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFT_TRIGGER) / 32767.0f;
        float lx = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTX) / 32767.0f;
        if (std::fabs(lx) < 0.14f) lx = 0.0f;
        input.throttle = std::max(input.throttle, clampf(rt, 0.0f, 1.0f));
        input.brake = std::max(input.brake, clampf(lt, 0.0f, 1.0f));
        if (std::fabs(lx) > 0.0f) {
          input.steerAxis = clampf(lx, -1.0f, 1.0f);
          if (lx < -0.18f) input.left = true;
          if (lx > 0.18f) input.right = true;
        }
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_WEST)) input.clutch = true;
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_LEFT_STICK)) input.horn = true;
      }

      if (smokeFrames > 0) {
        input.throttle = 1.0f;
        if (frameCount == smokeFrames / 3) {
          // Exercise city district & exit zone transition cleanly during smoke test
          world.checkExitCommit(940.0f, 9.25f, nullptr);
          physics.mutableState().s = 1320.0f;
          physics.mutableState().d = 1.85f;
          world.updateLUT(1320.0f);
          traffic.reset(1320.0f, 2, weather);
        } else if (frameCount == (2 * smokeFrames) / 3) {
          weatherIndex = std::min(4, std::max(0, world.getWeatherCount() - 1)); // NightRain
          cameraMode = hw::CameraMode::Interior;
        }
      }

      if (input.brake > 0.25f && speedAssistCruise) {
        speedAssistCruise = false;
      }
      input.cruiseTargetMs = speedAssistCruise ? (speedAssistTargetKmh / 3.6f) : 0.0f;
      input.limiterTargetMs = speedAssistLimit ? (speedAssistTargetKmh / 3.6f) : 0.0f;
      hornActive = input.horn;

      if (physics.state().signalMode != 0) {
        signalTimer += dt;
        if (physics.state().signalMode == -1 || physics.state().signalMode == 1) {
          if (std::fabs(physics.state().d - signalStartD) > 1.85f) signalMovedEnough = true;
          if (signalMovedEnough &&
              std::fabs(physics.state().steer) < 0.12f &&
              std::fabs(physics.state().yawRel) < 0.025f) {
            physics.setSignalMode(0);
          }
        }
        const bool blinkOn =
            physics.state().signalMode != 0 &&
            (static_cast<int>(std::floor(signalTimer * 2.7f)) % 2 == 0);
        if (blinkOn != lastBlinkOn) {
          if (physics.state().signalMode != 0 && audioOk) audio.playBlinkerTick(blinkOn);
          lastBlinkOn = blinkOn;
        }
      } else {
        lastBlinkOn = false;
      }

      const int substeps = dt > 0.025f ? 2 : 1;
      const float subDt = dt / static_cast<float>(substeps);
      const float prevDist = physics.state().distanceMeters;
      const hw::ZoneInfo preZone = world.getZoneInfo(physics.state().s);
      const float zoneMult = preZone.city ? preZone.city->cashMult : 1.0f;
      const hw::WeatherPreset& activeWeather = world.getWeatherPreset(weatherIndex);

      for (int stepIdx = 0; stepIdx < substeps; ++stepIdx) {
        simEvents.clear();
        physics.step(subDt, input, world, &traffic, activeWeather, simEvents);
        traffic.step(subDt, physics.state(), world, activeWeather,
                     hornActive, highBeams, physics.state().signalMode);
        world.stepOncomingTraffic(physics.state().s, subDt);

        for (const auto& ge : simEvents) {
          if (ge.type == "shift") {
            if (audioOk) audio.playShift(ge.flag);
          } else if (ge.type == "backfire") {
            if (audioOk) audio.playBackfire(ge.value);
          } else if (ge.type == "clean_pass") {
            const bool isClose = (ge.label == "close");
            const bool usedSlipstream = ge.flag;
            const double earned =
                economy.awardCleanPass(ge.value, isClose, activeWeather.weatherMult, zoneMult);
            double extra = 0.0;
            if (usedSlipstream) {
              extra = economy.awardSlipstreamBonus(activeWeather.weatherMult, zoneMult);
              if (audioOk) audio.playPassWhoosh(clampf(ge.value / 100.0f, 0.35f, 1.0f));
            }
            showBonus("+" + formatMoney(earned + extra) +
                      (usedSlipstream ? " Slingshot Pass" : (isClose ? " Close Pass" : " Clean Pass")));
            checkAchievements("clean_pass", usedSlipstream);
          } else if (ge.type == "thread_needle") {
            const double earned =
                economy.awardThreadNeedle(activeWeather.weatherMult, zoneMult);
            showBonus("+" + formatMoney(earned) + " Thread the Needle!");
            checkAchievements("thread_needle", true);
          } else if (ge.type == "minor") {
            economy.onCollision();
            if (audioOk) audio.playCollision(false);
            showToast("Traffic Contact", 1.2f);
          } else if (ge.type == "crash") {
            if (audioOk) audio.playCollision(true);
            economy.recordCrash();
            cleanDriveMeters = 0.0f;
            speedAssistCruise = false;
            speedAssistLimit = false;
            hornActive = false;
            saveProgress();
            checkAchievements("crash", true);
            screenMode = hw::ScreenMode::Crashed;
          }
        }
      }

      const float deltaMeters = physics.state().distanceMeters - prevDist;
      if (deltaMeters > 0.0f) {
        economy.awardDistance(deltaMeters, physics.state().speed * 3.6f,
                              activeWeather.weatherMult, zoneMult,
                              physics.state().onShoulder);
        if (!physics.state().crashed && !physics.state().onShoulder) {
          cleanDriveMeters += deltaMeters;
        }
      }

      if (!physics.state().crashed) {
        world.checkExitCommit(physics.state().s, physics.state().d, nullptr);
        const auto routeEvents = world.consumeRouteEvents(physics.state().s);
        for (const auto& rev : routeEvents) {
          if (rev.type == "city_enter" || rev.type == "city_complete") {
            const auto& cities = world.getCities();
            const size_t cIdx = static_cast<size_t>(std::max(0, static_cast<int>(rev.value)));
            const std::string cityId = !rev.label.empty()
                                           ? rev.label
                                           : (cIdx < cities.size() ? cities[cIdx].id : "city");
            std::string cityName = "City";
            for (const auto& c : cities) {
              if (c.id == cityId) {
                cityName = c.name;
                break;
              }
            }
            if (rev.type == "city_enter") {
              const double bonus = economy.awardCityArrival(cityId, cityName);
              if (audioOk) audio.playCityMilestone(false);
              saveProgress();
              showToast("WELCOME TO " + cityName + " · +" + formatMoney(bonus), 3.0f);
            } else {
              const double bonus = economy.awardCityComplete(cityId, cityName);
              if (audioOk) audio.playCityMilestone(true);
              saveProgress();
              showToast(cityName + " COMPLETE · +" + formatMoney(bonus), 2.8f);
            }
          }
        }
        checkAchievements("", false);
      }

      world.updateLUT(physics.state().s);

      saveTimer += dt;
      if (saveTimer >= 5.0f) {
        saveTimer = 0.0f;
        saveProgress();
      }
      richPresenceTimer += dt;
      if (richPresenceTimer >= 2.0f) {
        richPresenceTimer = 0.0f;
        const hw::ZoneInfo zi = world.getZoneInfo(physics.state().s);
        const std::string loc = zi.city ? zi.city->name : "Interstate 101";
        steam.setRichPresence("status", loc + " · " +
                                            std::to_string(static_cast<int>(physics.state().speed * 3.6f)) +
                                            " km/h");
      }

      if (audioOk) {
        const hw::ZoneInfo zi = world.getZoneInfo(physics.state().s);
        hw::AudioState as;
        as.speedMs = physics.state().speed;
        as.rpm = physics.state().rpm;
        as.rpmNorm = physics.state().rpmNorm;
        as.throttle = speedAssistCruise ? std::max(input.throttle, 0.25f) : input.throttle;
        as.turboBoost = physics.state().turboBoost;
        as.lateralSlip = physics.state().lateralSlip;
        as.slipstream = physics.state().slipstream;
        as.braking = physics.state().braking;
        as.onShoulder = physics.state().onShoulder;
        as.hornActive = hornActive;
        as.inTunnel = zi.inTunnel;
        as.inCity = zi.zone == hw::ZoneKind::City;
        as.wetRoad = activeWeather.wetRoad;
        as.hitRevLimiter = physics.state().hitRevLimiter;
        as.muted = audioMuted;
        as.engineTone = physics.state().engineTone;
        audio.update(as);
      }
    }

    // Build road slices for renderer
    roadSlices.clear();
    const float startS = physics.state().s - 120.0f;
    const float endS = physics.state().s + 640.0f;
    const hw::ExitInfo playerExit = world.getUpcomingExitInfo(physics.state().s);
    for (float rs = startS; rs <= endS; rs += 4.0f) {
      hw::RoadSlice sl;
      sl.s = rs;
      sl.pt = world.project(rs, 0.0f, 0.0f);
      sl.bounds = world.getRoadBounds(rs);
      const hw::ZoneInfo zi = world.getZoneInfo(rs);
      sl.zone = zi.zone;
      sl.cityAccentHex = zi.city ? zi.city->accentHex : 0x38bdf8u;
      sl.hasTunnel = zi.inTunnel;
      sl.hasOverpass = zi.underOverpass;
      sl.hasGantry = (zi.zone == hw::ZoneKind::Highway && playerExit.city != nullptr &&
                      (std::fabs(rs - (playerExit.exitS - 260.0f)) < 2.1f ||
                       std::fabs(rs - playerExit.exitS) < 2.1f));
      if (sl.hasGantry && playerExit.city != nullptr) {
        sl.gantryTitle = "EXIT " + std::to_string(playerExit.slot + 1) + " · " + playerExit.city->name;
      }
      roadSlices.push_back(sl);
    }

    const hw::ZoneInfo curZone = world.getZoneInfo(physics.state().s);
    const hw::ExitInfo curExit = world.getUpcomingExitInfo(physics.state().s);
    const hw::WeatherPreset& curWeather = world.getWeatherPreset(weatherIndex);
    float radarDist = 999.0f;
    bool radarNearby = false;
    const float radarLimit = world.getRadarLimitKmh(physics.state().s, &radarDist, &radarNearby);

    hw::GameSnapshot snap;
    snap.player = &physics.state();
    snap.zone = &curZone;
    snap.exitInfo = &curExit;
    snap.weather = &curWeather;
    snap.screen = screenMode;
    snap.camera = cameraMode;
    snap.bank = economy.getBank();
    snap.streakMult = economy.getStreakMult();
    snap.citiesVisited = economy.getCitiesVisited();
    snap.cleanPasses = economy.getCleanPasses();
    snap.radarLimitKmh = radarLimit;
    snap.radarDistM = radarDist;
    snap.radarNearby = radarNearby;
    snap.toastText = toastText;
    snap.bonusText = bonusText;
    snap.calcDisplay = calc.current;
    snap.calcHistory = calc.history;
    snap.fps = dt > 0.0001f ? static_cast<int>(1.0f / dt + 0.5f) : 60;
    snap.steamConnected = steam.isConnected();
    snap.steamUserName = steam.getUserName();
    snap.selectedGarageIdx = selectedGarageIdx;
    snap.garageCars = visibleCars;
    snap.garageOwned.reserve(visibleCars.size());
    for (size_t i = 0; i < visibleCars.size(); ++i) {
      snap.garageOwned.push_back(economy.isOwned(visibleCars[i].id));
      if (visibleCars[i].id == economy.getActiveCarSpec().id) {
        snap.activeCarIdx = static_cast<int>(i);
      }
    }

    renderer.render(roadSlices, physics.state(), traffic.vehicles(),
                    world.getOncomingTraffic(), snap, totalTimeSec);
    hud.render(snap);
    SDL_GL_SwapWindow(window);

    ++frameCount;
    if (smokeFrames > 0 && frameCount >= smokeFrames) {
      running = false;
    }
  }

  saveProgress();

  const bool glBad = renderer.hadGlError() || hud.hadGlError();
  if (gamepad) SDL_CloseGamepad(gamepad);
  if (audioOk) audio.shutdown();
  hud.shutdown();
  renderer.shutdown();
  steam.shutdown();
  SDL_GL_DestroyContext(glCtx);
  SDL_DestroyWindow(window);
  SDL_Quit();

  if (smokeFrames > 0) {
    std::printf("STEAM_SMOKE_OK frames=%d glError=%s\n", frameCount, glBad ? "true" : "false");
  }
  return glBad ? 2 : 0;
}
