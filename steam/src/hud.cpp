#include "hud.h"

#include <SDL3/SDL.h>

#ifdef __APPLE__
#define GL_SILENCE_DEPRECATION
#include <OpenGL/gl3.h>
#else
#include <SDL3/SDL_opengl.h>
#endif

#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <cstddef>
#include <cstdio>
#include <cstdint>
#include <string>
#include <vector>

namespace hw {

namespace {

struct Vertex2D {
  float x, y;
  float r, g, b, a;
};

struct Color {
  float r = 1.0f;
  float g = 1.0f;
  float b = 1.0f;
  float a = 1.0f;
};

inline Color rgbaHex(uint32_t hex, float a = 1.0f) {
  return {
    static_cast<float>((hex >> 16) & 0xFF) / 255.0f,
    static_cast<float>((hex >> 8) & 0xFF) / 255.0f,
    static_cast<float>(hex & 0xFF) / 255.0f,
    a
  };
}

inline float clampf(float v, float lo, float hi) {
  return std::max(lo, std::min(hi, v));
}

const char* kHudVertSrc = R"GLSL(
#version 410 core
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;

uniform vec2 uViewport;
out vec4 vColor;

void main() {
  vec2 ndc;
  ndc.x = (aPos.x / max(uViewport.x, 1.0)) * 2.0 - 1.0;
  ndc.y = 1.0 - (aPos.y / max(uViewport.y, 1.0)) * 2.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vColor = aColor;
}
)GLSL";

const char* kHudFragSrc = R"GLSL(
#version 410 core
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}
)GLSL";

GLuint compileHudShader(GLenum type, const char* src) {
  GLuint sh = glCreateShader(type);
  glShaderSource(sh, 1, &src, nullptr);
  glCompileShader(sh);
  GLint ok = 0;
  glGetShaderiv(sh, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    char log[1024]{};
    glGetShaderInfoLog(sh, sizeof(log), nullptr, log);
    SDL_Log("HUD shader compile error: %s", log);
    glDeleteShader(sh);
    return 0;
  }
  return sh;
}

GLuint linkHudProgram(const char* vsSrc, const char* fsSrc) {
  GLuint vs = compileHudShader(GL_VERTEX_SHADER, vsSrc);
  GLuint fs = compileHudShader(GL_FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) glDeleteShader(vs);
    if (fs) glDeleteShader(fs);
    return 0;
  }
  GLuint prog = glCreateProgram();
  glAttachShader(prog, vs);
  glAttachShader(prog, fs);
  glLinkProgram(prog);
  glDeleteShader(vs);
  glDeleteShader(fs);
  GLint ok = 0;
  glGetProgramiv(prog, GL_LINK_STATUS, &ok);
  if (!ok) {
    char log[1024]{};
    glGetProgramInfoLog(prog, sizeof(log), nullptr, log);
    SDL_Log("HUD program link error: %s", log);
    glDeleteProgram(prog);
    return 0;
  }
  return prog;
}

// 5x7 bitmap glyphs (5 bits wide per row, MSB = left pixel)
std::array<uint8_t, 7> glyphRows(char rawCh) {
  char c = static_cast<char>(std::toupper(static_cast<unsigned char>(rawCh)));
  switch (c) {
    case '0': return {0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E};
    case '1': return {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E};
    case '2': return {0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F};
    case '3': return {0x1F, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0E};
    case '4': return {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02};
    case '5': return {0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E};
    case '6': return {0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E};
    case '7': return {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08};
    case '8': return {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E};
    case '9': return {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C};

    case 'A': return {0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11};
    case 'B': return {0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E};
    case 'C': return {0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E};
    case 'D': return {0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C};
    case 'E': return {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F};
    case 'F': return {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10};
    case 'G': return {0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F};
    case 'H': return {0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11};
    case 'I': return {0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E};
    case 'J': return {0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C};
    case 'K': return {0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11};
    case 'L': return {0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F};
    case 'M': return {0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11};
    case 'N': return {0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11};
    case 'O': return {0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E};
    case 'P': return {0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10};
    case 'Q': return {0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D};
    case 'R': return {0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11};
    case 'S': return {0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E};
    case 'T': return {0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04};
    case 'U': return {0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E};
    case 'V': return {0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04};
    case 'W': return {0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11};
    case 'X': return {0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11};
    case 'Y': return {0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04};
    case 'Z': return {0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F};

    case '.': return {0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C};
    case ',': return {0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08};
    case ':': return {0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00};
    case ';': return {0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x08};
    case '-': return {0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00};
    case '_': return {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F};
    case '+': return {0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00};
    case '*': return {0x00, 0x15, 0x0E, 0x1F, 0x0E, 0x15, 0x00};
    case '/': return {0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10};
    case '=': return {0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00};
    case '%': return {0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13};
    case '$': return {0x04, 0x0F, 0x14, 0x0E, 0x05, 0x1E, 0x04};
    case '!': return {0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04};
    case '?': return {0x0E, 0x11, 0x01, 0x06, 0x04, 0x00, 0x04};
    case '(': return {0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02};
    case ')': return {0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08};
    case '[': return {0x0E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0E};
    case ']': return {0x0E, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0E};
    case '<': return {0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02};
    case '>': return {0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08};
    case '|': return {0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04};
    case '&': return {0x0C, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0D};
    case '#': return {0x0A, 0x0A, 0x1F, 0x0A, 0x1F, 0x0A, 0x0A};
    case '\'': return {0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00};
    case '`': return {0x08, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00};
    case ' ': return {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
    default: return {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
  }
}

std::string formatMoney(double val) {
  long long rounded = static_cast<long long>(std::llround(val));
  bool neg = rounded < 0;
  if (neg) rounded = -rounded;
  std::string raw = std::to_string(rounded);
  std::string out;
  int count = 0;
  for (int i = static_cast<int>(raw.size()) - 1; i >= 0; --i) {
    if (count > 0 && (count % 3) == 0) out.push_back(',');
    out.push_back(raw[static_cast<size_t>(i)]);
    ++count;
  }
  std::reverse(out.begin(), out.end());
  return (neg ? "-$" : "$") + out;
}

const char* cameraLabel(CameraMode cam) {
  switch (cam) {
    case CameraMode::Chase: return "CHASE";
    case CameraMode::FarChase: return "FAR CHASE";
    case CameraMode::Interior: return "COCKPIT";
    case CameraMode::Hood: return "HOOD";
  }
  return "CHASE";
}

const char* transLabel(TransmissionMode t) {
  switch (t) {
    case TransmissionMode::Auto: return "AUTO";
    case TransmissionMode::Semi: return "SEMI";
    case TransmissionMode::Manual: return "MANUAL";
  }
  return "AUTO";
}

} // namespace

struct HudOverlay::Impl {
  int width = 1280;
  int height = 720;
  bool initialized = false;
  bool glErrorFlag = false;

  GLuint prog = 0;
  GLuint vao = 0;
  GLuint vbo = 0;
  GLint uViewport = -1;

  std::vector<Vertex2D> verts;

  void checkGlErrors() {
    GLenum err;
    while ((err = glGetError()) != GL_NO_ERROR) {
      if (!glErrorFlag) {
        SDL_Log("OpenGL error detected in HudOverlay: 0x%x", static_cast<unsigned>(err));
      }
      glErrorFlag = true;
    }
  }

  void addRect(float x, float y, float w, float h, const Color& c) {
    if (w <= 0.0f || h <= 0.0f || c.a <= 0.001f) return;
    float x1 = x + w;
    float y1 = y + h;
    verts.push_back({x, y, c.r, c.g, c.b, c.a});
    verts.push_back({x1, y, c.r, c.g, c.b, c.a});
    verts.push_back({x1, y1, c.r, c.g, c.b, c.a});

    verts.push_back({x, y, c.r, c.g, c.b, c.a});
    verts.push_back({x1, y1, c.r, c.g, c.b, c.a});
    verts.push_back({x, y1, c.r, c.g, c.b, c.a});
  }

  void addRectOutline(float x, float y, float w, float h, float t, const Color& c) {
    addRect(x, y, w, t, c);
    addRect(x, y + h - t, w, t, c);
    addRect(x, y + t, t, std::max(0.0f, h - 2.0f * t), c);
    addRect(x + w - t, y + t, t, std::max(0.0f, h - 2.0f * t), c);
  }

  void addPanel(float x, float y, float w, float h, const Color& bg, const Color& border, float borderW = 1.5f) {
    addRect(x, y, w, h, bg);
    addRectOutline(x, y, w, h, borderW, border);
  }

  void addBar(float x, float y, float w, float h, float frac, const Color& bg, const Color& fill) {
    addRect(x, y, w, h, bg);
    float f = clampf(frac, 0.0f, 1.0f);
    if (f > 0.001f) {
      addRect(x + 1.0f, y + 1.0f, std::max(0.0f, (w - 2.0f) * f), std::max(0.0f, h - 2.0f), fill);
    }
  }

  float measureText(const std::string& text, float scale) const {
    if (text.empty()) return 0.0f;
    return static_cast<float>(text.size()) * 6.0f * scale - scale;
  }

  // align: 0 = left, 1 = center, 2 = right
  void drawText(float x, float y, float scale, const std::string& text, const Color& c, int align = 0) {
    if (text.empty()) return;
    float totalW = measureText(text, scale);
    float cursorX = x;
    if (align == 1) cursorX -= totalW * 0.5f;
    else if (align == 2) cursorX -= totalW;

    for (char ch : text) {
      auto rows = glyphRows(ch);
      for (int r = 0; r < 7; ++r) {
        uint8_t bits = rows[static_cast<size_t>(r)];
        if (!bits) continue;
        for (int col = 0; col < 5; ++col) {
          if (bits & (1u << (4 - col))) {
            addRect(cursorX + static_cast<float>(col) * scale,
                    y + static_cast<float>(r) * scale,
                    scale,
                    scale,
                    c);
          }
        }
      }
      cursorX += 6.0f * scale;
    }
  }

  void renderCalculator(const GameSnapshot& snap) {
    const float fw = static_cast<float>(width);
    const float fh = static_cast<float>(height);

    // Opaque stealth slate background
    addRect(0.0f, 0.0f, fw, fh, rgbaHex(0x0b1120, 0.98f));

    const float uiScale = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);
    const float cardW = 360.0f * uiScale;
    const float cardH = 520.0f * uiScale;
    const float cx = (fw - cardW) * 0.5f;
    const float cy = (fh - cardH) * 0.5f;

    // Drop shadow & main calculator shell
    addRect(cx + 6.0f, cy + 10.0f, cardW, cardH, {0.0f, 0.0f, 0.0f, 0.45f});
    addPanel(cx, cy, cardW, cardH, rgbaHex(0x111827, 0.99f), rgbaHex(0x334155, 1.0f), 2.0f);

    // Top window bar
    const float topBarH = 38.0f * uiScale;
    addRect(cx, cy, cardW, topBarH, rgbaHex(0x1e293b, 1.0f));
    addRect(cx + 14.0f * uiScale, cy + 13.0f * uiScale, 11.0f * uiScale, 11.0f * uiScale, rgbaHex(0xef4444, 1.0f));
    addRect(cx + 31.0f * uiScale, cy + 13.0f * uiScale, 11.0f * uiScale, 11.0f * uiScale, rgbaHex(0xf59e0b, 1.0f));
    addRect(cx + 48.0f * uiScale, cy + 13.0f * uiScale, 11.0f * uiScale, 11.0f * uiScale, rgbaHex(0x22c55e, 1.0f));
    drawText(cx + 72.0f * uiScale, cy + 12.0f * uiScale, 1.85f * uiScale, "STANDARD CALCULATOR", rgbaHex(0xcbd5e1, 1.0f), 0);

    // Display panel
    const float pad = 16.0f * uiScale;
    const float dispY = cy + topBarH + 12.0f * uiScale;
    const float dispH = 98.0f * uiScale;
    const float innerW = cardW - 2.0f * pad;
    addPanel(cx + pad, dispY, innerW, dispH, rgbaHex(0x090d16, 1.0f), rgbaHex(0x263244, 1.0f), 1.5f);

    std::string hist = snap.calcHistory.empty() ? " " : snap.calcHistory;
    if (hist.size() > 26) hist = hist.substr(hist.size() - 26);
    drawText(cx + pad + innerW - 12.0f * uiScale, dispY + 14.0f * uiScale, 1.8f * uiScale, hist, rgbaHex(0x64748b, 1.0f), 2);

    std::string disp = snap.calcDisplay.empty() ? "0" : snap.calcDisplay;
    if (disp.size() > 14) disp = disp.substr(disp.size() - 14);
    float dispScale = disp.size() > 10 ? 3.2f * uiScale : 4.2f * uiScale;
    drawText(cx + pad + innerW - 12.0f * uiScale, dispY + 48.0f * uiScale, dispScale, disp, rgbaHex(0xf8fafc, 1.0f), 2);

    // 5x4 keypad
    const float gridY = dispY + dispH + 14.0f * uiScale;
    const float gridH = cardH - (gridY - cy) - pad;
    const float gap = 8.0f * uiScale;
    const float btnW = (innerW - 3.0f * gap) / 4.0f;
    const float btnH = (gridH - 4.0f * gap) / 5.0f;

    struct Btn {
      const char* label;
      int row;
      int col;
      int colSpan;
      uint32_t bgHex;
      uint32_t fgHex;
    };
    static constexpr Btn kButtons[] = {
      {"AC",  0, 0, 1, 0x334155, 0xf8fafc},
      {"+/-", 0, 1, 1, 0x334155, 0xf8fafc},
      {"%",   0, 2, 1, 0x334155, 0xf8fafc},
      {"/",   0, 3, 1, 0xd97706, 0xffffff},

      {"7",   1, 0, 1, 0x1e293b, 0xf8fafc},
      {"8",   1, 1, 1, 0x1e293b, 0xf8fafc},
      {"9",   1, 2, 1, 0x1e293b, 0xf8fafc},
      {"X",   1, 3, 1, 0xd97706, 0xffffff},

      {"4",   2, 0, 1, 0x1e293b, 0xf8fafc},
      {"5",   2, 1, 1, 0x1e293b, 0xf8fafc},
      {"6",   2, 2, 1, 0x1e293b, 0xf8fafc},
      {"-",   2, 3, 1, 0xd97706, 0xffffff},

      {"1",   3, 0, 1, 0x1e293b, 0xf8fafc},
      {"2",   3, 1, 1, 0x1e293b, 0xf8fafc},
      {"3",   3, 2, 1, 0x1e293b, 0xf8fafc},
      {"+",   3, 3, 1, 0xd97706, 0xffffff},

      {"0",   4, 0, 2, 0x1e293b, 0xf8fafc},
      {".",   4, 2, 1, 0x1e293b, 0xf8fafc},
      {"=",   4, 3, 1, 0x0284c7, 0xffffff}
    };

    for (const auto& b : kButtons) {
      float bx = cx + pad + static_cast<float>(b.col) * (btnW + gap);
      float by = gridY + static_cast<float>(b.row) * (btnH + gap);
      float bw = static_cast<float>(b.colSpan) * btnW + static_cast<float>(b.colSpan - 1) * gap;
      addPanel(bx, by, bw, btnH, rgbaHex(b.bgHex, 1.0f), rgbaHex(0x475569, 0.65f), 1.0f);
      float ts = 2.4f * uiScale;
      drawText(bx + bw * 0.5f, by + (btnH - 7.0f * ts) * 0.5f, ts, b.label, rgbaHex(b.fgHex, 1.0f), 1);
    }

    drawText(fw * 0.5f, cy + cardH + 16.0f * uiScale, 1.6f * uiScale,
             "ENTER 190311 THEN = TO ACCESS TELEMETRY", rgbaHex(0x475569, 0.85f), 1);
  }

  void renderDrivingHud(const GameSnapshot& snap) {
    const float fw = static_cast<float>(width);
    const float fh = static_cast<float>(height);
    const float s = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);
    const float margin = 18.0f * s;

    const PlayerState* pl = snap.player;
    const float speedKmh = pl ? (pl->speed * 3.6f) : 0.0f;

    // 1. Top-Left Economy & Run Stats Panel
    const float tlW = 248.0f * s;
    const float tlH = 104.0f * s;
    addPanel(margin, margin, tlW, tlH, rgbaHex(0x090f1d, 0.78f), rgbaHex(0x334155, 0.85f), 1.5f);
    drawText(margin + 12.0f * s, margin + 10.0f * s, 2.5f * s, formatMoney(snap.bank), rgbaHex(0x34d399, 1.0f), 0);

    char streakBuf[48]{};
    std::snprintf(streakBuf, sizeof(streakBuf), "STREAK X%.1f", snap.streakMult);
    drawText(margin + 12.0f * s, margin + 36.0f * s, 1.7f * s, streakBuf,
             snap.streakMult >= 1.5f ? rgbaHex(0xfbbf24, 1.0f) : rgbaHex(0x94a3b8, 1.0f), 0);

    float distKm = pl ? (pl->distanceMeters / 1000.0f) : 0.0f;
    char distBuf[64]{};
    std::snprintf(distBuf, sizeof(distBuf), "DIST %.2f KM  PASS %d", distKm, snap.cleanPasses);
    drawText(margin + 12.0f * s, margin + 58.0f * s, 1.55f * s, distBuf, rgbaHex(0xe2e8f0, 1.0f), 0);

    char cityCntBuf[48]{};
    std::snprintf(cityCntBuf, sizeof(cityCntBuf), "CITIES VISITED: %d", snap.citiesVisited);
    drawText(margin + 12.0f * s, margin + 78.0f * s, 1.55f * s, cityCntBuf, rgbaHex(0x38bdf8, 1.0f), 0);

    // 2. Top-Center GPS & Exit Alert + Radar Speed Limit
    uint32_t zoneAccent = (snap.zone && snap.zone->city) ? snap.zone->city->accentHex : 0x38bdf8u;
    std::string zoneTitle = "HIGHWAY I-95";
    if (snap.zone) {
      if (snap.zone->inTunnel) {
        zoneTitle = "SUBTERRANEAN TUNNEL";
      } else if (snap.zone->zone == ZoneKind::City && snap.zone->city) {
        zoneTitle = "CITY: " + snap.zone->city->name;
      } else if (snap.zone->zone == ZoneKind::RampIn && snap.zone->city) {
        zoneTitle = "EXIT RAMP -> " + snap.zone->city->name;
      } else if (snap.zone->zone == ZoneKind::RampOut && snap.zone->city) {
        zoneTitle = "MERGE <- " + snap.zone->city->name;
      }
    }

    const float gpsW = 430.0f * s;
    const float gpsH = 74.0f * s;
    const float gpsX = (fw - gpsW) * 0.5f;
    addPanel(gpsX, margin, gpsW, gpsH, rgbaHex(0x090f1d, 0.80f), rgbaHex(zoneAccent, 0.90f), 1.5f);
    drawText(gpsX + gpsW * 0.5f, margin + 10.0f * s, 2.0f * s, zoneTitle, rgbaHex(zoneAccent, 1.0f), 1);

    std::string exitLine = "NEXT CITY CRUISE CLEAR";
    Color exitCol = rgbaHex(0xcbd5e1, 1.0f);
    if (snap.exitInfo && snap.exitInfo->city) {
      if (snap.exitInfo->inExitLaneWindow) {
        char buf[96]{};
        std::snprintf(buf, sizeof(buf), "EXIT RIGHT -> %s (%dM)", snap.exitInfo->city->name.c_str(),
                      std::max(0, static_cast<int>(std::round(snap.exitInfo->distToExit))));
        exitLine = buf;
        exitCol = rgbaHex(0xfbbf24, 1.0f);
      } else if (snap.exitInfo->inMergeWindow) {
        exitLine = "MERGE LEFT ONTO MAIN HIGHWAY";
        exitCol = rgbaHex(0x38bdf8, 1.0f);
      } else {
        char buf[96]{};
        std::snprintf(buf, sizeof(buf), "EXIT %s IN %dM", snap.exitInfo->city->name.c_str(),
                      std::max(0, static_cast<int>(std::round(snap.exitInfo->distToExit))));
        exitLine = buf;
      }
    }
    drawText(gpsX + gpsW * 0.5f, margin + 38.0f * s, 1.65f * s, exitLine, exitCol, 1);

    // Radar Speed Limit Pill (to right of GPS)
    const float radX = gpsX + gpsW + 12.0f * s;
    const float radW = 92.0f * s;
    const bool overLimit = speedKmh > (snap.radarLimitKmh + 10.0f);
    const bool radarWarn = snap.radarNearby && overLimit;
    addPanel(radX, margin, radW, gpsH,
             radarWarn ? rgbaHex(0x7f1d1d, 0.92f) : rgbaHex(0x090f1d, 0.82f),
             radarWarn ? rgbaHex(0xef4444, 1.0f) : rgbaHex(0xe2e8f0, 0.85f), 2.0f);
    drawText(radX + radW * 0.5f, margin + 9.0f * s, 1.35f * s, snap.radarNearby ? "RADAR!" : "LIMIT",
             radarWarn ? rgbaHex(0xfca5a5, 1.0f) : rgbaHex(0x94a3b8, 1.0f), 1);
    char limBuf[24]{};
    std::snprintf(limBuf, sizeof(limBuf), "%d", static_cast<int>(std::round(snap.radarLimitKmh)));
    drawText(radX + radW * 0.5f, margin + 30.0f * s, 2.8f * s, limBuf, rgbaHex(0xf8fafc, 1.0f), 1);

    // 3. Top-Right FPS & Steam & Weather/Camera Badge
    const float trW = 220.0f * s;
    const float trH = 74.0f * s;
    const float trX = fw - margin - trW;
    addPanel(trX, margin, trW, trH, rgbaHex(0x090f1d, 0.78f), rgbaHex(0x334155, 0.85f), 1.5f);

    char fpsBuf[32]{};
    std::snprintf(fpsBuf, sizeof(fpsBuf), "FPS %d", snap.fps);
    drawText(trX + 12.0f * s, margin + 10.0f * s, 1.65f * s, fpsBuf, rgbaHex(0x34d399, 1.0f), 0);

    std::string steamTag = snap.steamConnected ? ("STEAM: " + snap.steamUserName) : "STEAM: OFFLINE";
    if (steamTag.size() > 19) steamTag = steamTag.substr(0, 19);
    drawText(trX + 12.0f * s, margin + 30.0f * s, 1.4f * s, steamTag,
             snap.steamConnected ? rgbaHex(0x38bdf8, 1.0f) : rgbaHex(0xf59e0b, 1.0f), 0);

    std::string envTag = (snap.weather ? snap.weather->name : std::string("DAY")) + " | " + cameraLabel(snap.camera);
    if (envTag.size() > 21) envTag = envTag.substr(0, 21);
    drawText(trX + 12.0f * s, margin + 50.0f * s, 1.35f * s, envTag, rgbaHex(0x94a3b8, 1.0f), 0);

    // 4. Center Toasts & Bonuses
    if (!snap.toastText.empty()) {
      float tw = std::max(280.0f * s, measureText(snap.toastText, 2.1f * s) + 36.0f * s);
      float tx = (fw - tw) * 0.5f;
      float ty = margin + gpsH + 14.0f * s;
      addPanel(tx, ty, tw, 36.0f * s, rgbaHex(0x0f172a, 0.90f), rgbaHex(0x38bdf8, 0.95f), 1.5f);
      drawText(fw * 0.5f, ty + 11.0f * s, 2.0f * s, snap.toastText, rgbaHex(0xf8fafc, 1.0f), 1);
    }
    if (!snap.bonusText.empty()) {
      float bw = std::max(220.0f * s, measureText(snap.bonusText, 1.9f * s) + 32.0f * s);
      float bx = (fw - bw) * 0.5f;
      float by = margin + gpsH + 58.0f * s;
      addPanel(bx, by, bw, 32.0f * s, rgbaHex(0x064e3b, 0.88f), rgbaHex(0x34d399, 0.95f), 1.5f);
      drawText(fw * 0.5f, by + 9.0f * s, 1.85f * s, snap.bonusText, rgbaHex(0xa7f3d0, 1.0f), 1);
    }

    // 5. Bottom-Left Signals, Slipstream, Turbo, Integrity
    const float blW = 248.0f * s;
    const float blH = 104.0f * s;
    const float blY = fh - margin - blH;
    addPanel(margin, blY, blW, blH, rgbaHex(0x090f1d, 0.78f), rgbaHex(0x334155, 0.85f), 1.5f);

    const int sig = pl ? pl->signalMode : 0;
    const bool leftOn = (sig < 0 || sig == 2);
    const bool rightOn = (sig > 0 || sig == 2);
    const bool hazOn = (sig == 2);

    addPanel(margin + 12.0f * s, blY + 10.0f * s, 58.0f * s, 22.0f * s,
             leftOn ? rgbaHex(0xd97706, 0.95f) : rgbaHex(0x1e293b, 0.85f), rgbaHex(0x475569, 0.8f), 1.0f);
    drawText(margin + 41.0f * s, blY + 15.0f * s, 1.55f * s, "< L", rgbaHex(0xf8fafc, 1.0f), 1);

    addPanel(margin + 78.0f * s, blY + 10.0f * s, 86.0f * s, 22.0f * s,
             hazOn ? rgbaHex(0xdc2626, 0.95f) : rgbaHex(0x1e293b, 0.85f), rgbaHex(0x475569, 0.8f), 1.0f);
    drawText(margin + 121.0f * s, blY + 15.0f * s, 1.45f * s, "HAZARD", rgbaHex(0xf8fafc, 1.0f), 1);

    addPanel(margin + 172.0f * s, blY + 10.0f * s, 64.0f * s, 22.0f * s,
             rightOn ? rgbaHex(0xd97706, 0.95f) : rgbaHex(0x1e293b, 0.85f), rgbaHex(0x475569, 0.8f), 1.0f);
    drawText(margin + 204.0f * s, blY + 15.0f * s, 1.55f * s, "R >", rgbaHex(0xf8fafc, 1.0f), 1);

    float slip = pl ? clampf(pl->slipstream, 0.0f, 1.0f) : 0.0f;
    float turbo = pl ? clampf(pl->turboBoost, 0.0f, 1.0f) : 0.0f;
    float health = pl ? clampf(1.0f - pl->damage, 0.0f, 1.0f) : 1.0f;

    drawText(margin + 12.0f * s, blY + 42.0f * s, 1.35f * s, "SLIP", rgbaHex(0x94a3b8, 1.0f), 0);
    addBar(margin + 66.0f * s, blY + 41.0f * s, 170.0f * s, 11.0f * s, slip, rgbaHex(0x1e293b, 1.0f), rgbaHex(0x38bdf8, 1.0f));

    drawText(margin + 12.0f * s, blY + 61.0f * s, 1.35f * s, "TURBO", rgbaHex(0x94a3b8, 1.0f), 0);
    addBar(margin + 66.0f * s, blY + 60.0f * s, 170.0f * s, 11.0f * s, turbo, rgbaHex(0x1e293b, 1.0f), rgbaHex(0xa855f7, 1.0f));

    drawText(margin + 12.0f * s, blY + 80.0f * s, 1.35f * s, "HULL", rgbaHex(0x94a3b8, 1.0f), 0);
    Color hullCol = health > 0.5f ? rgbaHex(0x22c55e, 1.0f) : (health > 0.25f ? rgbaHex(0xf59e0b, 1.0f) : rgbaHex(0xef4444, 1.0f));
    addBar(margin + 66.0f * s, blY + 79.0f * s, 170.0f * s, 11.0f * s, health, rgbaHex(0x1e293b, 1.0f), hullCol);

    // 6. Bottom-Right Speedometer, RPM Bar, Gear, Car Name
    const float brW = 282.0f * s;
    const float brH = 118.0f * s;
    const float brX = fw - margin - brW;
    const float brY = fh - margin - brH;
    addPanel(brX, brY, brW, brH, rgbaHex(0x090f1d, 0.82f), rgbaHex(0x334155, 0.85f), 1.5f);

    char spdBuf[16]{};
    std::snprintf(spdBuf, sizeof(spdBuf), "%d", std::max(0, static_cast<int>(std::round(speedKmh))));
    drawText(brX + 18.0f * s, brY + 14.0f * s, 4.8f * s, spdBuf, rgbaHex(0xf8fafc, 1.0f), 0);
    drawText(brX + 18.0f * s, brY + 54.0f * s, 1.5f * s, "KM/H", rgbaHex(0x94a3b8, 1.0f), 0);

    // Gear Pill
    std::string gearStr = "N";
    if (pl) {
      if (pl->gear < 0) gearStr = "R";
      else if (pl->gear == 0) gearStr = "N";
      else gearStr = std::to_string(pl->gear);
    }
    addPanel(brX + brW - 76.0f * s, brY + 12.0f * s, 60.0f * s, 48.0f * s,
             rgbaHex(0x1e293b, 1.0f),
             (pl && pl->hitRevLimiter) ? rgbaHex(0xef4444, 1.0f) : rgbaHex(0x38bdf8, 0.9f), 1.5f);
    drawText(brX + brW - 46.0f * s, brY + 21.0f * s, 3.6f * s, gearStr, rgbaHex(0xf8fafc, 1.0f), 1);

    // Transmission + Clutch
    std::string trStr = pl ? transLabel(pl->transMode) : "AUTO";
    if (pl && pl->clutchPressed) trStr += " [CLU]";
    drawText(brX + brW - 16.0f * s, brY + 66.0f * s, 1.35f * s, trStr, rgbaHex(0x38bdf8, 1.0f), 2);

    // RPM Bar
    float rpmNorm = pl ? clampf(pl->rpmNorm, 0.0f, 1.0f) : 0.0f;
    Color rpmCol = rpmNorm > 0.88f ? rgbaHex(0xef4444, 1.0f)
                                   : (rpmNorm > 0.72f ? rgbaHex(0xf59e0b, 1.0f) : rgbaHex(0x22c55e, 1.0f));
    addBar(brX + 16.0f * s, brY + 82.0f * s, brW - 32.0f * s, 13.0f * s, rpmNorm, rgbaHex(0x1e293b, 1.0f), rpmCol);

    std::string carTitle = (pl && !pl->carName.empty()) ? pl->carName : "HIGHWAY GT";
    if (carTitle.size() > 26) carTitle = carTitle.substr(0, 26);
    drawText(brX + 16.0f * s, brY + 100.0f * s, 1.35f * s, carTitle, rgbaHex(0xcbd5e1, 1.0f), 0);
  }

  void renderPauseOverlay(const GameSnapshot& snap) {
    const float fw = static_cast<float>(width);
    const float fh = static_cast<float>(height);
    const float s = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);

    addRect(0.0f, 0.0f, fw, fh, {0.02f, 0.04f, 0.08f, 0.72f});

    const float pw = 560.0f * s;
    const float ph = 390.0f * s;
    const float px = (fw - pw) * 0.5f;
    const float py = (fh - ph) * 0.5f;
    addPanel(px, py, pw, ph, rgbaHex(0x0f172a, 0.96f), rgbaHex(0x38bdf8, 0.9f), 2.0f);

    drawText(fw * 0.5f, py + 26.0f * s, 3.4f * s, "PAUSED", rgbaHex(0xf8fafc, 1.0f), 1);

    std::string sub = "BANK: " + formatMoney(snap.bank) + "   |   CITIES: " + std::to_string(snap.citiesVisited);
    drawText(fw * 0.5f, py + 66.0f * s, 1.7f * s, sub, rgbaHex(0x34d399, 1.0f), 1);

    static constexpr const char* kHelpLines[] = {
      "WASD / ARROWS   DRIVE & STEER",
      "Q / E           SHIFT DOWN / UP (SEMI/MANUAL)",
      "L-SHIFT         CLUTCH",
      "M               CYCLE AUTO / SEMI / MANUAL",
      "Z / X / C       LEFT / HAZARD / RIGHT SIGNALS",
      "V / T / H       CAMERA / WEATHER / HORN",
      "G / R / `       GARAGE / RESTART / CALC LOCK",
      "ESC             RESUME DRIVING"
    };
    float ly = py + 110.0f * s;
    for (const char* line : kHelpLines) {
      drawText(px + 34.0f * s, ly, 1.6f * s, line, rgbaHex(0xcbd5e1, 1.0f), 0);
      ly += 30.0f * s;
    }
  }

  void renderGarageOverlay(const GameSnapshot& snap) {
    const float fw = static_cast<float>(width);
    const float fh = static_cast<float>(height);
    const float s = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);

    addRect(0.0f, 0.0f, fw, fh, {0.02f, 0.04f, 0.08f, 0.80f});

    const float gw = 780.0f * s;
    const float gh = 490.0f * s;
    const float gx = (fw - gw) * 0.5f;
    const float gy = (fh - gh) * 0.5f;
    addPanel(gx, gy, gw, gh, rgbaHex(0x0f172a, 0.96f), rgbaHex(0x38bdf8, 0.9f), 2.0f);

    drawText(gx + 26.0f * s, gy + 22.0f * s, 2.8f * s, "GARAGE & DEALERSHIP", rgbaHex(0xf8fafc, 1.0f), 0);
    drawText(gx + gw - 26.0f * s, gy + 24.0f * s, 2.3f * s, formatMoney(snap.bank), rgbaHex(0x34d399, 1.0f), 2);

    const int n = static_cast<int>(snap.garageCars.size());
    if (n <= 0) {
      drawText(fw * 0.5f, fh * 0.5f, 2.0f * s, "NO VEHICLES AVAILABLE", rgbaHex(0x94a3b8, 1.0f), 1);
      return;
    }

    int sel = std::max(0, std::min(n - 1, snap.selectedGarageIdx));
    const CarSpec& car = snap.garageCars[static_cast<size_t>(sel)];
    bool owned = (sel < static_cast<int>(snap.garageOwned.size())) ? snap.garageOwned[static_cast<size_t>(sel)] : false;
    bool active = (sel == snap.activeCarIdx);

    char idxBuf[48]{};
    std::snprintf(idxBuf, sizeof(idxBuf), "VEHICLE %d / %d", sel + 1, n);
    drawText(gx + 26.0f * s, gy + 66.0f * s, 1.6f * s, idxBuf, rgbaHex(0x94a3b8, 1.0f), 0);

    // Showcase card
    const float cardY = gy + 96.0f * s;
    const float cardH = 310.0f * s;
    addPanel(gx + 26.0f * s, cardY, gw - 52.0f * s, cardH, rgbaHex(0x162033, 0.96f), rgbaHex(car.defaultColor, 0.95f), 2.0f);

    // Paint swatch
    addPanel(gx + 46.0f * s, cardY + 22.0f * s, 44.0f * s, 44.0f * s, rgbaHex(car.defaultColor, 1.0f), rgbaHex(0xf8fafc, 0.8f), 1.5f);

    drawText(gx + 106.0f * s, cardY + 22.0f * s, 2.6f * s, car.name, rgbaHex(0xf8fafc, 1.0f), 0);
    std::string meta = car.category + "  |  TONE: " + car.engineTone;
    drawText(gx + 106.0f * s, cardY + 48.0f * s, 1.55f * s, meta, rgbaHex(0x38bdf8, 1.0f), 0);

    // Ownership / Price pill
    std::string badge = active ? "ACTIVE" : (owned ? "OWNED" : formatMoney(static_cast<double>(car.price)));
    Color badgeBg = active ? rgbaHex(0x0284c7, 1.0f) : (owned ? rgbaHex(0x059669, 1.0f) : rgbaHex(0xd97706, 1.0f));
    addPanel(gx + gw - 196.0f * s, cardY + 22.0f * s, 150.0f * s, 38.0f * s, badgeBg, rgbaHex(0xf8fafc, 0.4f), 1.0f);
    drawText(gx + gw - 121.0f * s, cardY + 32.0f * s, 2.0f * s, badge, rgbaHex(0xffffff, 1.0f), 1);

    // Description (wrapped or clamped)
    std::string desc = car.desc;
    if (desc.size() > 62) desc = desc.substr(0, 62);
    drawText(gx + 46.0f * s, cardY + 86.0f * s, 1.5f * s, desc, rgbaHex(0xcbd5e1, 1.0f), 0);

    // Stat bars
    struct StatRow { const char* label; float norm; uint32_t hex; };
    const StatRow stats[] = {
      {"TOP SPEED", clampf(car.topSpeedKmh / 420.0f, 0.05f, 1.0f), 0x38bdf8},
      {"ACCEL",     clampf(car.accelPower / 15.0f, 0.05f, 1.0f),  0x34d399},
      {"GRIP",      clampf(car.gripMult / 1.5f, 0.05f, 1.0f),     0xfbbf24},
      {"DURABILITY",clampf(car.durability / 1.8f, 0.05f, 1.0f),   0xa855f7}
    };
    float sy = cardY + 132.0f * s;
    for (const auto& st : stats) {
      drawText(gx + 46.0f * s, sy + 2.0f * s, 1.6f * s, st.label, rgbaHex(0x94a3b8, 1.0f), 0);
      addBar(gx + 190.0f * s, sy, 480.0f * s, 16.0f * s, st.norm, rgbaHex(0x0f172a, 1.0f), rgbaHex(st.hex, 1.0f));
      sy += 38.0f * s;
    }

    drawText(fw * 0.5f, gy + gh - 44.0f * s, 1.7f * s,
             "[LEFT / RIGHT] BROWSE   [ENTER] SELECT OR BUY   [G / ESC] BACK", rgbaHex(0x94a3b8, 1.0f), 1);
  }

  void renderCrashedOverlay(const GameSnapshot& snap) {
    const float fw = static_cast<float>(width);
    const float fh = static_cast<float>(height);
    const float s = clampf(std::min(fw / 1280.0f, fh / 720.0f), 0.72f, 1.35f);

    addRect(0.0f, 0.0f, fw, fh, {0.14f, 0.02f, 0.03f, 0.68f});

    const float cw = 520.0f * s;
    const float ch = 280.0f * s;
    const float cx = (fw - cw) * 0.5f;
    const float cy = (fh - ch) * 0.5f;
    addPanel(cx, cy, cw, ch, rgbaHex(0x111827, 0.96f), rgbaHex(0xef4444, 0.95f), 2.5f);

    drawText(fw * 0.5f, cy + 28.0f * s, 3.3f * s, "CRASHED", rgbaHex(0xf87171, 1.0f), 1);

    std::string reason = (snap.player && !snap.player->lastCrashReason.empty())
                             ? snap.player->lastCrashReason
                             : "HIGH-SPEED IMPACT";
    if (reason.size() > 42) reason = reason.substr(0, 42);
    drawText(fw * 0.5f, cy + 82.0f * s, 1.8f * s, reason, rgbaHex(0xfef2f2, 1.0f), 1);

    float distKm = snap.player ? (snap.player->distanceMeters / 1000.0f) : 0.0f;
    float topKmh = snap.player ? snap.player->topSpeedKmh : 0.0f;
    char statsBuf[96]{};
    std::snprintf(statsBuf, sizeof(statsBuf), "DIST %.2f KM   |   TOP %d KM/H",
                  distKm, static_cast<int>(std::round(topKmh)));
    drawText(fw * 0.5f, cy + 128.0f * s, 1.7f * s, statsBuf, rgbaHex(0xcbd5e1, 1.0f), 1);
    drawText(fw * 0.5f, cy + 160.0f * s, 1.9f * s, "BANK: " + formatMoney(snap.bank), rgbaHex(0x34d399, 1.0f), 1);

    drawText(fw * 0.5f, cy + 224.0f * s, 1.75f * s, "[R] RESTART   [G] GARAGE   [ESC] MENU", rgbaHex(0xfbbf24, 1.0f), 1);
  }
};

HudOverlay::~HudOverlay() {
  shutdown();
}

bool HudOverlay::init(int w, int h) {
  shutdown();
  impl_ = new Impl();
  impl_->width = std::max(1, w);
  impl_->height = std::max(1, h);

  while (glGetError() != GL_NO_ERROR) {}

  impl_->prog = linkHudProgram(kHudVertSrc, kHudFragSrc);
  if (!impl_->prog) {
    impl_->glErrorFlag = true;
    return false;
  }
  impl_->uViewport = glGetUniformLocation(impl_->prog, "uViewport");

  glGenVertexArrays(1, &impl_->vao);
  glGenBuffers(1, &impl_->vbo);
  glBindVertexArray(impl_->vao);
  glBindBuffer(GL_ARRAY_BUFFER, impl_->vbo);
  glEnableVertexAttribArray(0);
  glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, sizeof(Vertex2D), reinterpret_cast<void*>(offsetof(Vertex2D, x)));
  glEnableVertexAttribArray(1);
  glVertexAttribPointer(1, 4, GL_FLOAT, GL_FALSE, sizeof(Vertex2D), reinterpret_cast<void*>(offsetof(Vertex2D, r)));
  glBindVertexArray(0);

  impl_->verts.reserve(16384);
  impl_->initialized = true;
  impl_->checkGlErrors();
  return !impl_->glErrorFlag;
}

void HudOverlay::resize(int w, int h) {
  if (!impl_) return;
  impl_->width = std::max(1, w);
  impl_->height = std::max(1, h);
}

void HudOverlay::render(const GameSnapshot& snap) {
  if (!impl_ || !impl_->initialized) return;

  impl_->verts.clear();

  switch (snap.screen) {
    case ScreenMode::Calculator:
      impl_->renderCalculator(snap);
      break;
    case ScreenMode::Driving:
      impl_->renderDrivingHud(snap);
      break;
    case ScreenMode::Paused:
      impl_->renderDrivingHud(snap);
      impl_->renderPauseOverlay(snap);
      break;
    case ScreenMode::Garage:
      impl_->renderDrivingHud(snap);
      impl_->renderGarageOverlay(snap);
      break;
    case ScreenMode::Crashed:
      impl_->renderDrivingHud(snap);
      impl_->renderCrashedOverlay(snap);
      break;
  }

  if (impl_->verts.empty()) return;

  glDisable(GL_DEPTH_TEST);
  glDepthMask(GL_FALSE);
  glDisable(GL_CULL_FACE);
  glEnable(GL_BLEND);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);

  glUseProgram(impl_->prog);
  glUniform2f(impl_->uViewport, static_cast<float>(impl_->width), static_cast<float>(impl_->height));

  glBindVertexArray(impl_->vao);
  glBindBuffer(GL_ARRAY_BUFFER, impl_->vbo);
  glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(impl_->verts.size() * sizeof(Vertex2D)),
               impl_->verts.data(), GL_STREAM_DRAW);
  glDrawArrays(GL_TRIANGLES, 0, static_cast<GLsizei>(impl_->verts.size()));

  glBindVertexArray(0);
  glUseProgram(0);
  glDisable(GL_BLEND);
  glDepthMask(GL_TRUE);
  glEnable(GL_DEPTH_TEST);

  impl_->checkGlErrors();
}

void HudOverlay::shutdown() {
  if (!impl_) return;
  if (impl_->vao) glDeleteVertexArrays(1, &impl_->vao);
  if (impl_->vbo) glDeleteBuffers(1, &impl_->vbo);
  if (impl_->prog) glDeleteProgram(impl_->prog);
  delete impl_;
  impl_ = nullptr;
}

bool HudOverlay::hadGlError() const {
  return impl_ ? impl_->glErrorFlag : false;
}

} // namespace hw
