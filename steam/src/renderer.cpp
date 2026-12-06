#include "renderer.h"

#include <SDL3/SDL.h>

#ifdef __APPLE__
#define GL_SILENCE_DEPRECATION
#include <OpenGL/gl3.h>
#else
#include <SDL3/SDL_opengl.h>
#endif

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace hw {

namespace {

constexpr float kPi = 3.14159265358979323846f;
constexpr float kTwoPi = 6.28318530717958647692f;

struct V3 {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

inline V3 operator+(const V3& a, const V3& b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline V3 operator-(const V3& a, const V3& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline V3 operator*(const V3& a, float s) { return {a.x * s, a.y * s, a.z * s}; }

inline float dot(const V3& a, const V3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

inline V3 cross(const V3& a, const V3& b) {
  return {
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x
  };
}

inline float length(const V3& a) { return std::sqrt(dot(a, a)); }

inline V3 normalize(const V3& a) {
  float len = length(a);
  if (len < 1e-6f) return {0.0f, 1.0f, 0.0f};
  return a * (1.0f / len);
}

inline V3 lerpV3(const V3& a, const V3& b, float t) {
  return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t};
}

inline float clampf(float v, float lo, float hi) {
  return std::max(lo, std::min(hi, v));
}

inline V3 hexToRgb(uint32_t hex) {
  float r = static_cast<float>((hex >> 16) & 0xFF) / 255.0f;
  float g = static_cast<float>((hex >> 8) & 0xFF) / 255.0f;
  float b = static_cast<float>(hex & 0xFF) / 255.0f;
  return {r, g, b};
}

inline uint32_t hashU32(uint32_t x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

inline float hash01(int idx, uint32_t salt) {
  uint32_t h = hashU32(static_cast<uint32_t>(idx) * 2654435761u ^ salt);
  return static_cast<float>(h & 0xFFFFFFu) / static_cast<float>(0x1000000u);
}

struct Mat4 {
  float m[16]{};

  static Mat4 identity() {
    Mat4 r{};
    r.m[0] = r.m[5] = r.m[10] = r.m[15] = 1.0f;
    return r;
  }

  static Mat4 translate(const V3& t) {
    Mat4 r = identity();
    r.m[12] = t.x;
    r.m[13] = t.y;
    r.m[14] = t.z;
    return r;
  }

  static Mat4 scale(const V3& s) {
    Mat4 r{};
    r.m[0] = s.x;
    r.m[5] = s.y;
    r.m[10] = s.z;
    r.m[15] = 1.0f;
    return r;
  }

  static Mat4 rotateX(float a) {
    Mat4 r = identity();
    float c = std::cos(a);
    float s = std::sin(a);
    r.m[5] = c;
    r.m[6] = s;
    r.m[9] = -s;
    r.m[10] = c;
    return r;
  }

  static Mat4 rotateY(float a) {
    Mat4 r = identity();
    float c = std::cos(a);
    float s = std::sin(a);
    r.m[0] = c;
    r.m[2] = -s;
    r.m[8] = s;
    r.m[10] = c;
    return r;
  }

  static Mat4 rotateZ(float a) {
    Mat4 r = identity();
    float c = std::cos(a);
    float s = std::sin(a);
    r.m[0] = c;
    r.m[1] = s;
    r.m[4] = -s;
    r.m[5] = c;
    return r;
  }

  static Mat4 perspective(float fovRad, float aspect, float zNear, float zFar) {
    Mat4 r{};
    float f = 1.0f / std::tan(fovRad * 0.5f);
    r.m[0] = f / std::max(0.01f, aspect);
    r.m[5] = f;
    r.m[10] = (zFar + zNear) / (zNear - zFar);
    r.m[11] = -1.0f;
    r.m[14] = (2.0f * zFar * zNear) / (zNear - zFar);
    return r;
  }

  static Mat4 lookAt(const V3& eye, const V3& target, const V3& up) {
    V3 f = normalize(target - eye);
    V3 s = normalize(cross(f, up));
    V3 u = cross(s, f);
    Mat4 r = identity();
    r.m[0] = s.x;
    r.m[4] = s.y;
    r.m[8] = s.z;
    r.m[1] = u.x;
    r.m[5] = u.y;
    r.m[9] = u.z;
    r.m[2] = -f.x;
    r.m[6] = -f.y;
    r.m[10] = -f.z;
    r.m[12] = -dot(s, eye);
    r.m[13] = -dot(u, eye);
    r.m[14] = dot(f, eye);
    return r;
  }
};

inline Mat4 operator*(const Mat4& a, const Mat4& b) {
  Mat4 r{};
  for (int col = 0; col < 4; ++col) {
    for (int row = 0; row < 4; ++row) {
      float sum = 0.0f;
      for (int k = 0; k < 4; ++k) {
        sum += a.m[k * 4 + row] * b.m[col * 4 + k];
      }
      r.m[col * 4 + row] = sum;
    }
  }
  return r;
}

struct Vertex {
  float px, py, pz;
  float nx, ny, nz;
  float cr, cg, cb;
  float emissive;
};

struct SkyVertex {
  float x, y;
};

const char* kSkyVertSrc = R"GLSL(
#version 410 core
layout(location = 0) in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
)GLSL";

const char* kSkyFragSrc = R"GLSL(
#version 410 core
in vec2 vNdc;
out vec4 fragColor;

uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uIsNight;
uniform float uWetness;
uniform float uSnowy;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 dir = normalize(
    uCamForward +
    uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCamUp * (vNdc.y * uTanHalfFov)
  );

  float h = clamp(dir.y, 0.0, 1.0);
  float horizonGlow = pow(1.0 - h, 2.4);
  vec3 col = mix(uSkyTop, uSkyHorizon, horizonGlow);

  // Subtle atmospheric cloud/mist band
  float band = smoothstep(0.02, 0.25, dir.y) * (1.0 - smoothstep(0.25, 0.65, dir.y));
  float cloudWave = sin(dir.x * 7.5 + uTime * 0.03) * cos(dir.z * 6.0 - uTime * 0.02);
  col = mix(col, uSkyHorizon * 1.08, band * clamp(cloudWave * 0.5 + 0.5, 0.0, 1.0) * 0.16);

  // Sun disc & glow
  vec3 sdir = normalize(uSunDir);
  float sunDot = max(dot(dir, sdir), 0.0);
  float sunHalo = pow(sunDot, 12.0) * (0.28 + 0.22 * uSunIntensity);
  float sunDisc = smoothstep(0.9975, 0.9993, sunDot) * (0.85 + 0.45 * uSunIntensity);
  col += uSunColor * (sunHalo + sunDisc) * (1.0 - 0.65 * uSnowy);

  // Twinkling stars at night
  if (uIsNight > 0.5 && dir.y > 0.03) {
    vec2 uv = dir.xz / (dir.y + 0.35) * 42.0;
    vec2 cell = floor(uv);
    vec2 f = fract(uv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.962) {
      float d = length(f);
      float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + rnd * 5.0) + rnd * 60.0);
      float star = smoothstep(0.14, 0.01, d) * twinkle * smoothstep(0.03, 0.25, dir.y);
      col += vec3(0.82, 0.9, 1.0) * star * (1.0 - 0.7 * uWetness);
    }
  }

  if (dir.y < 0.0) {
    col = mix(uSkyHorizon, uSkyHorizon * 0.45, clamp(-dir.y * 4.0, 0.0, 1.0));
  }

  fragColor = vec4(col, 1.0);
}
)GLSL";

const char* kMeshVertSrc = R"GLSL(
#version 410 core
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aEmissive;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uUseUniformTint;
uniform vec3 uTint;
uniform float uEmissive;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vEmissive;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = mix(aColor, uTint, uUseUniformTint);
  vEmissive = mix(aEmissive, uEmissive, uUseUniformTint);
  gl_Position = uViewProj * wp;
}
)GLSL";

const char* kMeshFragSrc = R"GLSL(
#version 410 core
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vEmissive;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uHeadlightPos;
uniform vec3 uHeadlightDir;
uniform float uHeadlightStrength;
uniform float uWetness;
uniform float uSpecScale;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Hemisphere ambient
  float hemi = N.y * 0.5 + 0.5;
  vec3 groundAmb = uSkyHorizon * 0.24 + vec3(0.04, 0.05, 0.06);
  vec3 skyAmb = mix(uSkyHorizon, uSkyTop, 0.55) * 0.52;
  vec3 ambient = mix(groundAmb, skyAmb, hemi);

  // Sun diffuse
  float ndl = max(dot(N, L), 0.0);
  vec3 diffuse = uSunColor * (ndl * uSunIntensity * 0.85);

  // Clearcoat / wet Fresnel specular
  vec3 H = normalize(L + V);
  float shininess = mix(28.0, 96.0, clamp(uWetness + uSpecScale * 0.4, 0.0, 1.0));
  float specPow = pow(max(dot(N, H), 0.0), shininess);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  float specAmt = (0.16 + 0.48 * uWetness + 0.42 * uSpecScale) * (0.35 + 0.65 * fresnel);
  vec3 specular = uSunColor * (specPow * specAmt * max(uSunIntensity, 0.25));

  // Player headlight spotlight
  vec3 headLight = vec3(0.0);
  if (uHeadlightStrength > 0.02) {
    vec3 toFrag = vWorldPos - uHeadlightPos;
    float dist = length(toFrag);
    if (dist > 0.5 && dist < 175.0) {
      vec3 dirToFrag = toFrag / dist;
      float cone = dot(dirToFrag, normalize(uHeadlightDir));
      float coneMask = smoothstep(0.84, 0.97, cone);
      float atten = 1.0 / (1.0 + 0.00055 * dist * dist);
      float lit = max(dot(N, -dirToFrag), 0.18);
      headLight = vec3(1.0, 0.96, 0.86) * (coneMask * atten * lit * uHeadlightStrength * 2.1);
    }
  }

  vec3 litColor = vColor * (ambient + diffuse + headLight) + specular;
  vec3 emissiveColor = vColor * (vEmissive * 2.35);
  vec3 finalRgb = litColor + emissiveColor;

  // Distance fog (emissive punches partially through fog)
  float camDist = length(vWorldPos - uCamPos);
  float fogT = clamp((camDist - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  fogT = fogT * fogT * (3.0 - 2.0 * fogT);
  float emissiveFogScale = 1.0 - clamp(vEmissive * 0.45, 0.0, 0.72);
  finalRgb = mix(finalRgb, uFogColor, fogT * emissiveFogScale);

  // Soft tone mapping
  finalRgb = finalRgb / (vec3(1.0) + finalRgb * 0.22);
  fragColor = vec4(clamp(finalRgb, 0.0, 1.0), 1.0);
}
)GLSL";

GLuint compileShader(GLenum type, const char* src) {
  GLuint sh = glCreateShader(type);
  glShaderSource(sh, 1, &src, nullptr);
  glCompileShader(sh);
  GLint ok = 0;
  glGetShaderiv(sh, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    char log[1024]{};
    glGetShaderInfoLog(sh, sizeof(log), nullptr, log);
    SDL_Log("Renderer shader compile error: %s", log);
    glDeleteShader(sh);
    return 0;
  }
  return sh;
}

GLuint linkProgram(const char* vertSrc, const char* fragSrc) {
  GLuint vs = compileShader(GL_VERTEX_SHADER, vertSrc);
  GLuint fs = compileShader(GL_FRAGMENT_SHADER, fragSrc);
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
    SDL_Log("Renderer program link error: %s", log);
    glDeleteProgram(prog);
    return 0;
  }
  return prog;
}

void pushQuad(std::vector<Vertex>& out,
              const V3& p0, const V3& p1, const V3& p2, const V3& p3,
              const V3& n, const V3& c, float emissive = 0.0f) {
  out.push_back({p0.x, p0.y, p0.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});
  out.push_back({p1.x, p1.y, p1.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});
  out.push_back({p2.x, p2.y, p2.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});

  out.push_back({p0.x, p0.y, p0.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});
  out.push_back({p2.x, p2.y, p2.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});
  out.push_back({p3.x, p3.y, p3.z, n.x, n.y, n.z, c.x, c.y, c.z, emissive});
}

void pushBoxVerts(std::vector<Vertex>& out, const V3& mn, const V3& mx) {
  const V3 c{1.0f, 1.0f, 1.0f};
  // +Y
  pushQuad(out, {mn.x, mx.y, mx.z}, {mx.x, mx.y, mx.z}, {mx.x, mx.y, mn.z}, {mn.x, mx.y, mn.z}, {0, 1, 0}, c);
  // -Y
  pushQuad(out, {mn.x, mn.y, mn.z}, {mx.x, mn.y, mn.z}, {mx.x, mn.y, mx.z}, {mn.x, mn.y, mx.z}, {0, -1, 0}, c);
  // +X
  pushQuad(out, {mx.x, mn.y, mx.z}, {mx.x, mn.y, mn.z}, {mx.x, mx.y, mn.z}, {mx.x, mx.y, mx.z}, {1, 0, 0}, c);
  // -X
  pushQuad(out, {mn.x, mn.y, mn.z}, {mn.x, mn.y, mx.z}, {mn.x, mx.y, mx.z}, {mn.x, mx.y, mn.z}, {-1, 0, 0}, c);
  // +Z
  pushQuad(out, {mn.x, mn.y, mx.z}, {mx.x, mn.y, mx.z}, {mx.x, mx.y, mx.z}, {mn.x, mx.y, mx.z}, {0, 0, 1}, c);
  // -Z
  pushQuad(out, {mx.x, mn.y, mn.z}, {mn.x, mn.y, mn.z}, {mn.x, mx.y, mn.z}, {mx.x, mx.y, mn.z}, {0, 0, -1}, c);
}

void pushCylinderXVerts(std::vector<Vertex>& out, int segs) {
  // Cylinder along X axis in [-0.5, 0.5] with radius 0.5 in Y/Z
  const V3 c{1.0f, 1.0f, 1.0f};
  for (int i = 0; i < segs; ++i) {
    float a0 = kTwoPi * static_cast<float>(i) / static_cast<float>(segs);
    float a1 = kTwoPi * static_cast<float>(i + 1) / static_cast<float>(segs);
    float y0 = 0.5f * std::cos(a0);
    float z0 = 0.5f * std::sin(a0);
    float y1 = 0.5f * std::cos(a1);
    float z1 = 0.5f * std::sin(a1);
    V3 n0 = normalize({0.0f, y0, z0});
    V3 n1 = normalize({0.0f, y1, z1});
    // Side quad
    out.push_back({-0.5f, y0, z0, n0.x, n0.y, n0.z, c.x, c.y, c.z, 0.0f});
    out.push_back({0.5f, y0, z0, n0.x, n0.y, n0.z, c.x, c.y, c.z, 0.0f});
    out.push_back({0.5f, y1, z1, n1.x, n1.y, n1.z, c.x, c.y, c.z, 0.0f});

    out.push_back({-0.5f, y0, z0, n0.x, n0.y, n0.z, c.x, c.y, c.z, 0.0f});
    out.push_back({0.5f, y1, z1, n1.x, n1.y, n1.z, c.x, c.y, c.z, 0.0f});
    out.push_back({-0.5f, y1, z1, n1.x, n1.y, n1.z, c.x, c.y, c.z, 0.0f});

    // +X cap
    out.push_back({0.5f, 0.0f, 0.0f, 1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});
    out.push_back({0.5f, y0, z0, 1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});
    out.push_back({0.5f, y1, z1, 1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});

    // -X cap
    out.push_back({-0.5f, 0.0f, 0.0f, -1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});
    out.push_back({-0.5f, y1, z1, -1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});
    out.push_back({-0.5f, y0, z0, -1.0f, 0.0f, 0.0f, c.x, c.y, c.z, 0.0f});
  }
}

struct SampledRoad {
  V3 pos{};
  float yaw = 0.0f;
  float pitch = 0.0f;
  float bank = 0.0f;
};

SampledRoad sampleRoad(const std::vector<RoadSlice>& slices, float s, float d, float yOff = 0.0f) {
  SampledRoad out{};
  if (slices.empty()) {
    out.pos = {d, yOff, -s};
    return out;
  }
  if (slices.size() == 1 || s <= slices.front().s) {
    const auto& sl = slices.front();
    float rx = std::cos(sl.pt.yaw);
    float rz = std::sin(sl.pt.yaw);
    out.pos = {sl.pt.x + rx * d, sl.pt.y - d * sl.bounds.bankAngle + yOff, sl.pt.z + rz * d};
    out.yaw = sl.pt.yaw;
    out.pitch = sl.pt.pitch;
    out.bank = sl.bounds.bankAngle;
    return out;
  }
  if (s >= slices.back().s) {
    const auto& sl = slices.back();
    float rx = std::cos(sl.pt.yaw);
    float rz = std::sin(sl.pt.yaw);
    out.pos = {sl.pt.x + rx * d, sl.pt.y - d * sl.bounds.bankAngle + yOff, sl.pt.z + rz * d};
    out.yaw = sl.pt.yaw;
    out.pitch = sl.pt.pitch;
    out.bank = sl.bounds.bankAngle;
    return out;
  }

  auto it = std::lower_bound(slices.begin(), slices.end(), s,
                             [](const RoadSlice& a, float val) { return a.s < val; });
  size_t i1 = static_cast<size_t>(std::distance(slices.begin(), it));
  if (i1 == 0) i1 = 1;
  size_t i0 = i1 - 1;
  const auto& a = slices[i0];
  const auto& b = slices[i1];
  float span = std::max(1e-4f, b.s - a.s);
  float t = clampf((s - a.s) / span, 0.0f, 1.0f);

  float cx = a.pt.x + (b.pt.x - a.pt.x) * t;
  float cy = a.pt.y + (b.pt.y - a.pt.y) * t;
  float cz = a.pt.z + (b.pt.z - a.pt.z) * t;
  float yaw = a.pt.yaw + (b.pt.yaw - a.pt.yaw) * t;
  float pitch = a.pt.pitch + (b.pt.pitch - a.pt.pitch) * t;
  float bank = a.bounds.bankAngle + (b.bounds.bankAngle - a.bounds.bankAngle) * t;

  float rx = std::cos(yaw);
  float rz = std::sin(yaw);
  out.pos = {cx + rx * d, cy - d * bank + yOff, cz + rz * d};
  out.yaw = yaw;
  out.pitch = pitch;
  out.bank = bank;
  return out;
}

V3 slicePoint(const RoadSlice& sl, float d, float yOff = 0.0f) {
  float rx = std::cos(sl.pt.yaw);
  float rz = std::sin(sl.pt.yaw);
  return {sl.pt.x + rx * d, sl.pt.y - d * sl.bounds.bankAngle + yOff, sl.pt.z + rz * d};
}

} // namespace

struct Renderer::Impl {
  int width = 1280;
  int height = 720;
  bool initialized = false;
  bool glErrorFlag = false;

  GLuint skyProg = 0;
  GLuint meshProg = 0;

  GLuint skyVao = 0;
  GLuint skyVbo = 0;

  GLuint boxVao = 0;
  GLuint boxVbo = 0;
  GLsizei boxVertCount = 0;

  GLuint cylVao = 0;
  GLuint cylVbo = 0;
  GLsizei cylVertCount = 0;

  GLuint batchVao = 0;
  GLuint batchVbo = 0;

  // Cached uniform locations (sky)
  GLint uSkyCamForward = -1;
  GLint uSkyCamRight = -1;
  GLint uSkyCamUp = -1;
  GLint uSkyTanHalfFov = -1;
  GLint uSkyAspect = -1;
  GLint uSkyTop = -1;
  GLint uSkyHorizon = -1;
  GLint uSkySunDir = -1;
  GLint uSkySunColor = -1;
  GLint uSkySunIntensity = -1;
  GLint uSkyIsNight = -1;
  GLint uSkyWetness = -1;
  GLint uSkySnowy = -1;
  GLint uSkyTime = -1;

  // Cached uniform locations (mesh)
  GLint uMeshViewProj = -1;
  GLint uMeshModel = -1;
  GLint uMeshUseUniformTint = -1;
  GLint uMeshTint = -1;
  GLint uMeshEmissive = -1;
  GLint uMeshCamPos = -1;
  GLint uMeshSunDir = -1;
  GLint uMeshSunColor = -1;
  GLint uMeshSunIntensity = -1;
  GLint uMeshSkyTop = -1;
  GLint uMeshSkyHorizon = -1;
  GLint uMeshFogColor = -1;
  GLint uMeshFogNear = -1;
  GLint uMeshFogFar = -1;
  GLint uMeshHeadPos = -1;
  GLint uMeshHeadDir = -1;
  GLint uMeshHeadStrength = -1;
  GLint uMeshWetness = -1;
  GLint uMeshSpecScale = -1;

  std::vector<Vertex> batchVerts;

  // Smooth camera state
  bool hasCamHistory = false;
  V3 smoothCamPos{};
  V3 smoothLookAt{};

  void checkGlErrors() {
    GLenum err;
    while ((err = glGetError()) != GL_NO_ERROR) {
      if (!glErrorFlag) {
        SDL_Log("OpenGL error detected in Renderer: 0x%x", static_cast<unsigned>(err));
      }
      glErrorFlag = true;
    }
  }

  void drawBox(const Mat4& model, const V3& color, float emissive = 0.0f, float specScale = 0.25f) const {
    glUniformMatrix4fv(uMeshModel, 1, GL_FALSE, model.m);
    glUniform1f(uMeshUseUniformTint, 1.0f);
    glUniform3f(uMeshTint, color.x, color.y, color.z);
    glUniform1f(uMeshEmissive, emissive);
    glUniform1f(uMeshSpecScale, specScale);
    glBindVertexArray(boxVao);
    glDrawArrays(GL_TRIANGLES, 0, boxVertCount);
  }

  void drawCylinderX(const Mat4& model, const V3& color, float emissive = 0.0f, float specScale = 0.2f) const {
    glUniformMatrix4fv(uMeshModel, 1, GL_FALSE, model.m);
    glUniform1f(uMeshUseUniformTint, 1.0f);
    glUniform3f(uMeshTint, color.x, color.y, color.z);
    glUniform1f(uMeshEmissive, emissive);
    glUniform1f(uMeshSpecScale, specScale);
    glBindVertexArray(cylVao);
    glDrawArrays(GL_TRIANGLES, 0, cylVertCount);
  }

  void drawVehicle(const Mat4& root,
                   const std::string& archetype,
                   const V3& paint,
                   float length,
                   float width,
                   float height,
                   float wheelSpin,
                   float frontSteerAngle,
                   bool braking,
                   int blinkerDir,
                   float headlightStrength,
                   bool isPoliceCode3,
                   bool skipCabinShell,
                   float timeSec) const {
    const bool isBigRig = (archetype == "semi" || archetype == "big_rig");
    const bool isBus = (archetype == "bus");
    const bool isVan = (archetype == "van" || archetype == "box_truck");
    const bool isSuv = (archetype == "suv" || archetype == "sport_suv");
    const bool isPickup = (archetype == "pickup" || archetype == "sport_pickup");
    const bool isSuper = (archetype == "supercar" || archetype == "hypercar" ||
                          archetype == "prototype" || archetype == "gt3" ||
                          archetype == "ev_hyper");
    const bool isSport = (archetype == "player_gt" || archetype == "jdm_coupe" ||
                          archetype == "coupe" || archetype == "drift_coupe" ||
                          archetype == "gt_v8" || archetype == "muscle" || isSuper);
    const bool isPolice = (archetype == "police" || isPoliceCode3);

    const float wheelR = isBigRig ? 0.50f : (isBus ? 0.46f : (isSuv || isPickup ? 0.39f : 0.34f));
    const float wheelW = isBigRig ? 0.30f : 0.24f;
    const float bodyBottom = wheelR * 0.55f;

    // Chassis / lower body
    float lowerH = isBigRig ? height * 0.36f : (isBus ? height * 0.80f : (isVan ? height * 0.72f : height * 0.46f));
    if (isSuper) lowerH = height * 0.44f;

    auto drawLocalBox = [&](const V3& center, const V3& size, const V3& col, float em = 0.0f, float sp = 0.55f) {
      Mat4 m = root * Mat4::translate(center) * Mat4::scale(size);
      drawBox(m, col, em, sp);
    };

    // Underbody shadow skirt
    drawLocalBox({0.0f, bodyBottom - 0.04f, 0.0f}, {width * 0.90f, 0.10f, length * 0.94f}, {0.07f, 0.08f, 0.10f}, 0.0f, 0.05f);

    if (isBigRig) {
      // Tractor + cargo trailer
      float cabLen = length * 0.28f;
      float trailerLen = length * 0.68f;
      float cabCenterZ = -length * 0.5f + cabLen * 0.5f;
      float trailerCenterZ = length * 0.5f - trailerLen * 0.5f;

      drawLocalBox({0.0f, bodyBottom + height * 0.32f, cabCenterZ}, {width * 0.92f, height * 0.68f, cabLen}, paint, 0.0f, 0.6f);
      drawLocalBox({0.0f, bodyBottom + height * 0.46f, cabCenterZ - cabLen * 0.12f}, {width * 0.84f, height * 0.26f, cabLen * 0.55f}, {0.10f, 0.14f, 0.20f}, 0.0f, 0.85f);
      // Trailer
      V3 trailerCol = {0.86f, 0.88f, 0.92f};
      drawLocalBox({0.0f, bodyBottom + height * 0.48f, trailerCenterZ}, {width * 0.98f, height * 0.78f, trailerLen}, trailerCol, 0.0f, 0.25f);
      // Chrome exhaust stacks
      drawLocalBox({-width * 0.44f, bodyBottom + height * 0.58f, cabCenterZ + cabLen * 0.42f}, {0.10f, height * 0.68f, 0.10f}, {0.75f, 0.78f, 0.82f}, 0.0f, 0.9f);
      drawLocalBox({width * 0.44f, bodyBottom + height * 0.58f, cabCenterZ + cabLen * 0.42f}, {0.10f, height * 0.68f, 0.10f}, {0.75f, 0.78f, 0.82f}, 0.0f, 0.9f);
    } else if (isBus) {
      drawLocalBox({0.0f, bodyBottom + lowerH * 0.5f, 0.0f}, {width * 0.96f, lowerH, length * 0.98f}, paint, 0.0f, 0.45f);
      drawLocalBox({0.0f, bodyBottom + lowerH * 0.66f, -length * 0.02f}, {width * 0.98f, lowerH * 0.34f, length * 0.90f}, {0.10f, 0.15f, 0.22f}, 0.0f, 0.85f);
    } else if (isVan) {
      drawLocalBox({0.0f, bodyBottom + lowerH * 0.5f, 0.02f}, {width * 0.95f, lowerH, length * 0.96f}, paint, 0.0f, 0.45f);
      drawLocalBox({0.0f, bodyBottom + lowerH * 0.65f, -length * 0.36f}, {width * 0.88f, lowerH * 0.32f, length * 0.20f}, {0.10f, 0.15f, 0.22f}, 0.0f, 0.85f);
    } else {
      // Main lower chassis
      float lowerCenterY = bodyBottom + lowerH * 0.5f;
      drawLocalBox({0.0f, lowerCenterY, 0.0f}, {width * 0.96f, lowerH, length * 0.96f}, paint, 0.0f, 0.75f);

      // Front splitter & grille
      drawLocalBox({0.0f, bodyBottom + 0.09f, -length * 0.49f}, {width * 0.88f, 0.16f, 0.10f}, {0.08f, 0.09f, 0.11f}, 0.0f, 0.2f);
      // Rear diffuser
      drawLocalBox({0.0f, bodyBottom + 0.12f, length * 0.485f}, {width * 0.86f, 0.18f, 0.09f}, {0.09f, 0.10f, 0.12f}, 0.0f, 0.2f);

      // Cabin
      if (!skipCabinShell) {
        float cabH = height * (isSuper ? 0.34f : (isSuv ? 0.44f : 0.40f));
        float cabLen = isSuv || archetype == "wagon" || archetype == "hatchback" || archetype == "rally_hatch"
                           ? length * 0.64f
                           : (isPickup ? length * 0.36f : length * 0.48f);
        float cabZ = isPickup ? -length * 0.08f : (isSuper ? length * 0.02f : length * 0.05f);
        float cabY = bodyBottom + lowerH + cabH * 0.44f;

        V3 cabPaint = isPolice ? V3{0.94f, 0.96f, 0.98f} : paint;
        drawLocalBox({0.0f, cabY, cabZ}, {width * 0.80f, cabH, cabLen}, cabPaint, 0.0f, 0.7f);
        // Dark glass greenhouse
        drawLocalBox({0.0f, cabY - cabH * 0.04f, cabZ}, {width * 0.82f, cabH * 0.72f, cabLen * 0.92f}, {0.08f, 0.11f, 0.16f}, 0.0f, 0.95f);

        if (isPolice) {
          // Police white doors + strobe lightbar
          drawLocalBox({0.0f, lowerCenterY, cabZ}, {width * 0.97f, lowerH * 0.88f, cabLen * 0.95f}, {0.94f, 0.96f, 0.98f}, 0.0f, 0.7f);
          float barY = cabY + cabH * 0.56f;
          bool flashA = std::fmod(timeSec, 0.36f) < 0.18f;
          float redEm = isPoliceCode3 ? (flashA ? 1.8f : 0.25f) : 0.25f;
          float blueEm = isPoliceCode3 ? (flashA ? 0.25f : 1.8f) : 0.30f;
          drawLocalBox({-width * 0.18f, barY, cabZ}, {width * 0.28f, 0.11f, 0.26f}, {0.98f, 0.16f, 0.18f}, redEm, 0.3f);
          drawLocalBox({width * 0.18f, barY, cabZ}, {width * 0.28f, 0.11f, 0.26f}, {0.16f, 0.52f, 1.0f}, blueEm, 0.3f);
        }

        // Rear wing / spoiler for sporty archetypes
        if (isSport || archetype == "rally_hatch") {
          float wingY = bodyBottom + lowerH + (isSuper ? 0.24f : 0.18f);
          float wingZ = length * 0.43f;
          drawLocalBox({-width * 0.30f, wingY - 0.08f, wingZ}, {0.06f, 0.16f, 0.14f}, {0.10f, 0.11f, 0.13f}, 0.0f, 0.3f);
          drawLocalBox({width * 0.30f, wingY - 0.08f, wingZ}, {0.06f, 0.16f, 0.14f}, {0.10f, 0.11f, 0.13f}, 0.0f, 0.3f);
          drawLocalBox({0.0f, wingY, wingZ}, {width * 0.88f, 0.05f, 0.24f}, isSuper ? V3{0.10f, 0.11f, 0.13f} : paint, 0.0f, 0.65f);
        }
      }
    }

    // Headlights (-Z front)
    float hlY = bodyBottom + lowerH * 0.48f;
    float hlX = width * 0.34f;
    float hlZ = -length * 0.485f;
    float hlEm = 0.65f + headlightStrength * 1.45f;
    drawLocalBox({-hlX, hlY, hlZ}, {width * 0.18f, 0.11f, 0.07f}, {0.96f, 0.97f, 1.0f}, hlEm, 0.5f);
    drawLocalBox({hlX, hlY, hlZ}, {width * 0.18f, 0.11f, 0.07f}, {0.96f, 0.97f, 1.0f}, hlEm, 0.5f);

    // Taillights (+Z rear)
    float tlZ = length * 0.485f;
    float tlEm = braking ? 1.95f : (0.45f + headlightStrength * 0.55f);
    V3 tlCol = braking ? V3{1.0f, 0.16f, 0.14f} : V3{0.82f, 0.12f, 0.12f};
    drawLocalBox({-hlX, hlY, tlZ}, {width * 0.22f, 0.11f, 0.07f}, tlCol, tlEm, 0.4f);
    drawLocalBox({hlX, hlY, tlZ}, {width * 0.22f, 0.11f, 0.07f}, tlCol, tlEm, 0.4f);

    // Amber turn signals (blinkerDir: -1 left, +1 right, 2 hazard)
    bool blinkOn = std::fmod(timeSec, 0.68f) < 0.34f;
    if (blinkOn && blinkerDir != 0) {
      float blX = width * 0.45f;
      V3 amber{1.0f, 0.66f, 0.10f};
      if (blinkerDir < 0 || blinkerDir == 2) {
        drawLocalBox({-blX, hlY, hlZ}, {0.09f, 0.10f, 0.09f}, amber, 1.85f, 0.3f);
        drawLocalBox({-blX, hlY, tlZ}, {0.09f, 0.10f, 0.09f}, amber, 1.85f, 0.3f);
      }
      if (blinkerDir > 0 || blinkerDir == 2) {
        drawLocalBox({blX, hlY, hlZ}, {0.09f, 0.10f, 0.09f}, amber, 1.85f, 0.3f);
        drawLocalBox({blX, hlY, tlZ}, {0.09f, 0.10f, 0.09f}, amber, 1.85f, 0.3f);
      }
    }

    // 4 wheels
    float axleFrontZ = -length * 0.32f;
    float axleRearZ = length * 0.32f;
    float trackX = width * 0.47f;
    for (int i = 0; i < 4; ++i) {
      bool isFront = (i < 2);
      float wx = (i % 2 == 0) ? -trackX : trackX;
      float wz = isFront ? axleFrontZ : axleRearZ;
      float steer = isFront ? -frontSteerAngle : 0.0f;

      Mat4 wm = root * Mat4::translate({wx, wheelR, wz}) *
                Mat4::rotateY(steer) * Mat4::rotateX(wheelSpin);
      // Tire
      drawCylinderX(wm * Mat4::scale({wheelW, wheelR * 2.0f, wheelR * 2.0f}), {0.09f, 0.10f, 0.12f}, 0.0f, 0.1f);
      // Alloy rim
      drawCylinderX(wm * Mat4::scale({wheelW * 1.04f, wheelR * 1.18f, wheelR * 1.18f}), {0.66f, 0.70f, 0.76f}, 0.0f, 0.85f);
    }
  }
};

Renderer::~Renderer() {
  shutdown();
}

bool Renderer::init(int w, int h) {
  shutdown();
  impl_ = new Impl();
  impl_->width = std::max(1, w);
  impl_->height = std::max(1, h);

  while (glGetError() != GL_NO_ERROR) {}

  impl_->skyProg = linkProgram(kSkyVertSrc, kSkyFragSrc);
  impl_->meshProg = linkProgram(kMeshVertSrc, kMeshFragSrc);
  if (!impl_->skyProg || !impl_->meshProg) {
    impl_->glErrorFlag = true;
    return false;
  }

  // Sky uniform locations
  impl_->uSkyCamForward = glGetUniformLocation(impl_->skyProg, "uCamForward");
  impl_->uSkyCamRight = glGetUniformLocation(impl_->skyProg, "uCamRight");
  impl_->uSkyCamUp = glGetUniformLocation(impl_->skyProg, "uCamUp");
  impl_->uSkyTanHalfFov = glGetUniformLocation(impl_->skyProg, "uTanHalfFov");
  impl_->uSkyAspect = glGetUniformLocation(impl_->skyProg, "uAspect");
  impl_->uSkyTop = glGetUniformLocation(impl_->skyProg, "uSkyTop");
  impl_->uSkyHorizon = glGetUniformLocation(impl_->skyProg, "uSkyHorizon");
  impl_->uSkySunDir = glGetUniformLocation(impl_->skyProg, "uSunDir");
  impl_->uSkySunColor = glGetUniformLocation(impl_->skyProg, "uSunColor");
  impl_->uSkySunIntensity = glGetUniformLocation(impl_->skyProg, "uSunIntensity");
  impl_->uSkyIsNight = glGetUniformLocation(impl_->skyProg, "uIsNight");
  impl_->uSkyWetness = glGetUniformLocation(impl_->skyProg, "uWetness");
  impl_->uSkySnowy = glGetUniformLocation(impl_->skyProg, "uSnowy");
  impl_->uSkyTime = glGetUniformLocation(impl_->skyProg, "uTime");

  // Mesh uniform locations
  impl_->uMeshViewProj = glGetUniformLocation(impl_->meshProg, "uViewProj");
  impl_->uMeshModel = glGetUniformLocation(impl_->meshProg, "uModel");
  impl_->uMeshUseUniformTint = glGetUniformLocation(impl_->meshProg, "uUseUniformTint");
  impl_->uMeshTint = glGetUniformLocation(impl_->meshProg, "uTint");
  impl_->uMeshEmissive = glGetUniformLocation(impl_->meshProg, "uEmissive");
  impl_->uMeshCamPos = glGetUniformLocation(impl_->meshProg, "uCamPos");
  impl_->uMeshSunDir = glGetUniformLocation(impl_->meshProg, "uSunDir");
  impl_->uMeshSunColor = glGetUniformLocation(impl_->meshProg, "uSunColor");
  impl_->uMeshSunIntensity = glGetUniformLocation(impl_->meshProg, "uSunIntensity");
  impl_->uMeshSkyTop = glGetUniformLocation(impl_->meshProg, "uSkyTop");
  impl_->uMeshSkyHorizon = glGetUniformLocation(impl_->meshProg, "uSkyHorizon");
  impl_->uMeshFogColor = glGetUniformLocation(impl_->meshProg, "uFogColor");
  impl_->uMeshFogNear = glGetUniformLocation(impl_->meshProg, "uFogNear");
  impl_->uMeshFogFar = glGetUniformLocation(impl_->meshProg, "uFogFar");
  impl_->uMeshHeadPos = glGetUniformLocation(impl_->meshProg, "uHeadlightPos");
  impl_->uMeshHeadDir = glGetUniformLocation(impl_->meshProg, "uHeadlightDir");
  impl_->uMeshHeadStrength = glGetUniformLocation(impl_->meshProg, "uHeadlightStrength");
  impl_->uMeshWetness = glGetUniformLocation(impl_->meshProg, "uWetness");
  impl_->uMeshSpecScale = glGetUniformLocation(impl_->meshProg, "uSpecScale");

  // Fullscreen sky triangle strip / quad
  static const SkyVertex kSkyQuad[6] = {
    {-1.0f, -1.0f}, {1.0f, -1.0f}, {1.0f, 1.0f},
    {-1.0f, -1.0f}, {1.0f, 1.0f}, {-1.0f, 1.0f}
  };
  glGenVertexArrays(1, &impl_->skyVao);
  glGenBuffers(1, &impl_->skyVbo);
  glBindVertexArray(impl_->skyVao);
  glBindBuffer(GL_ARRAY_BUFFER, impl_->skyVbo);
  glBufferData(GL_ARRAY_BUFFER, sizeof(kSkyQuad), kSkyQuad, GL_STATIC_DRAW);
  glEnableVertexAttribArray(0);
  glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, sizeof(SkyVertex), nullptr);

  auto setupMeshVao = [](GLuint& vao, GLuint& vbo) {
    glGenVertexArrays(1, &vao);
    glGenBuffers(1, &vbo);
    glBindVertexArray(vao);
    glBindBuffer(GL_ARRAY_BUFFER, vbo);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, sizeof(Vertex), reinterpret_cast<void*>(offsetof(Vertex, px)));
    glEnableVertexAttribArray(1);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, sizeof(Vertex), reinterpret_cast<void*>(offsetof(Vertex, nx)));
    glEnableVertexAttribArray(2);
    glVertexAttribPointer(2, 3, GL_FLOAT, GL_FALSE, sizeof(Vertex), reinterpret_cast<void*>(offsetof(Vertex, cr)));
    glEnableVertexAttribArray(3);
    glVertexAttribPointer(3, 1, GL_FLOAT, GL_FALSE, sizeof(Vertex), reinterpret_cast<void*>(offsetof(Vertex, emissive)));
  };

  // Unit cube VAO
  std::vector<Vertex> boxVerts;
  pushBoxVerts(boxVerts, {-0.5f, -0.5f, -0.5f}, {0.5f, 0.5f, 0.5f});
  setupMeshVao(impl_->boxVao, impl_->boxVbo);
  glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(boxVerts.size() * sizeof(Vertex)), boxVerts.data(), GL_STATIC_DRAW);
  impl_->boxVertCount = static_cast<GLsizei>(boxVerts.size());

  // Unit wheel/cylinder VAO
  std::vector<Vertex> cylVerts;
  pushCylinderXVerts(cylVerts, 14);
  setupMeshVao(impl_->cylVao, impl_->cylVbo);
  glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(cylVerts.size() * sizeof(Vertex)), cylVerts.data(), GL_STATIC_DRAW);
  impl_->cylVertCount = static_cast<GLsizei>(cylVerts.size());

  // Dynamic batch VAO
  setupMeshVao(impl_->batchVao, impl_->batchVbo);
  glBindVertexArray(0);

  impl_->batchVerts.reserve(40000);
  impl_->initialized = true;
  impl_->checkGlErrors();
  return !impl_->glErrorFlag;
}

void Renderer::resize(int w, int h) {
  if (!impl_) return;
  impl_->width = std::max(1, w);
  impl_->height = std::max(1, h);
  glViewport(0, 0, impl_->width, impl_->height);
}

void Renderer::render(const std::vector<RoadSlice>& roadSlices,
                      const PlayerState& player,
                      const std::vector<NpcVehicle>& npcs,
                      const std::vector<NpcVehicle>& oncoming,
                      const GameSnapshot& snap,
                      float timeSec) {
  if (!impl_ || !impl_->initialized) return;

  WeatherPreset defaultWeather{};
  defaultWeather.skyTop = {0.14f, 0.42f, 0.78f};
  defaultWeather.skyHorizon = {0.64f, 0.80f, 0.94f};
  defaultWeather.fogColor = {0.58f, 0.74f, 0.88f};
  defaultWeather.sunColor = {1.0f, 0.96f, 0.88f};
  defaultWeather.sunDir = {0.42f, 0.68f, -0.45f};
  const WeatherPreset& wp = snap.weather ? *snap.weather : defaultWeather;

  const V3 skyTop{wp.skyTop.x, wp.skyTop.y, wp.skyTop.z};
  const V3 skyHorizon{wp.skyHorizon.x, wp.skyHorizon.y, wp.skyHorizon.z};
  const V3 fogColor{wp.fogColor.x, wp.fogColor.y, wp.fogColor.z};
  const V3 sunColor{wp.sunColor.x, wp.sunColor.y, wp.sunColor.z};
  const V3 sunDir = normalize({wp.sunDir.x, wp.sunDir.y, wp.sunDir.z});

  glViewport(0, 0, impl_->width, impl_->height);
  glClearColor(fogColor.x, fogColor.y, fogColor.z, 1.0f);
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);

  // Compute player world frame from roadSlices
  const SampledRoad playerRoad = sampleRoad(roadSlices, player.s, player.d, player.heaveY);
  const float totalYaw = playerRoad.yaw + player.yawRel;
  const V3 carForward = normalize({
    std::sin(totalYaw) * std::cos(playerRoad.pitch),
    std::sin(playerRoad.pitch),
    -std::cos(totalYaw) * std::cos(playerRoad.pitch)
  });
  const V3 carRight = normalize({std::cos(totalYaw), 0.0f, std::sin(totalYaw)});
  const V3 carUp = normalize(cross(carRight, carForward));

  // Camera placement across all 4 modes
  const float speedRatio = clampf(player.speed / 85.0f, 0.0f, 1.0f);
  float fovDeg = 60.0f + speedRatio * 14.0f;
  V3 desiredCamPos{};
  V3 desiredLookAt{};

  switch (snap.camera) {
    case CameraMode::Chase: {
      V3 behind = carForward * (-(6.8f + speedRatio * 1.1f)) + carUp * (2.55f + speedRatio * 0.25f);
      desiredCamPos = playerRoad.pos + behind;
      desiredLookAt = playerRoad.pos + carForward * 18.0f + carUp * 1.05f;
      break;
    }
    case CameraMode::FarChase: {
      fovDeg = 63.0f + speedRatio * 13.0f;
      V3 behind = carForward * (-11.2f) + carUp * 4.15f;
      desiredCamPos = playerRoad.pos + behind;
      desiredLookAt = playerRoad.pos + carForward * 24.0f + carUp * 1.1f;
      break;
    }
    case CameraMode::Interior: {
      fovDeg = 70.0f + speedRatio * 7.0f;
      desiredCamPos = playerRoad.pos + carRight * (-0.34f) + carUp * (player.height * 0.72f) + carForward * (-0.12f);
      desiredLookAt = desiredCamPos + carForward * 26.0f + carUp * (-0.4f);
      break;
    }
    case CameraMode::Hood: {
      fovDeg = 68.0f + speedRatio * 10.0f;
      desiredCamPos = playerRoad.pos + carUp * (player.height * 0.68f) + carForward * (-player.length * 0.04f);
      desiredLookAt = desiredCamPos + carForward * 28.0f + carUp * (-0.35f);
      break;
    }
  }

  if (!impl_->hasCamHistory || snap.camera == CameraMode::Interior || snap.camera == CameraMode::Hood) {
    impl_->smoothCamPos = desiredCamPos;
    impl_->smoothLookAt = desiredLookAt;
    impl_->hasCamHistory = true;
  } else {
    // Keep camera locked smoothly behind fast-moving car (no lag gap at 350 km/h)
    V3 delta = desiredCamPos - impl_->smoothCamPos;
    if (length(delta) > 35.0f) {
      impl_->smoothCamPos = desiredCamPos;
      impl_->smoothLookAt = desiredLookAt;
    } else {
      impl_->smoothCamPos = lerpV3(impl_->smoothCamPos, desiredCamPos, 0.35f);
      impl_->smoothLookAt = lerpV3(impl_->smoothLookAt, desiredLookAt, 0.42f);
    }
  }

  const V3 camPos = impl_->smoothCamPos;
  const V3 lookTarget = impl_->smoothLookAt;
  const float aspect = static_cast<float>(impl_->width) / static_cast<float>(impl_->height);
  const float fovRad = fovDeg * (kPi / 180.0f);
  const Mat4 view = Mat4::lookAt(camPos, lookTarget, {0.0f, 1.0f, 0.0f});
  const Mat4 proj = Mat4::perspective(fovRad, aspect, 0.2f, 900.0f);
  const Mat4 viewProj = proj * view;

  const V3 camForward = normalize(lookTarget - camPos);
  const V3 camRight = normalize(cross(camForward, {0.0f, 1.0f, 0.0f}));
  const V3 camUp = cross(camRight, camForward);

  // 1. Sky Dome Pass
  glDisable(GL_DEPTH_TEST);
  glDepthMask(GL_FALSE);
  glDisable(GL_CULL_FACE);

  glUseProgram(impl_->skyProg);
  glUniform3f(impl_->uSkyCamForward, camForward.x, camForward.y, camForward.z);
  glUniform3f(impl_->uSkyCamRight, camRight.x, camRight.y, camRight.z);
  glUniform3f(impl_->uSkyCamUp, camUp.x, camUp.y, camUp.z);
  glUniform1f(impl_->uSkyTanHalfFov, std::tan(fovRad * 0.5f));
  glUniform1f(impl_->uSkyAspect, aspect);
  glUniform3f(impl_->uSkyTop, skyTop.x, skyTop.y, skyTop.z);
  glUniform3f(impl_->uSkyHorizon, skyHorizon.x, skyHorizon.y, skyHorizon.z);
  glUniform3f(impl_->uSkySunDir, sunDir.x, sunDir.y, sunDir.z);
  glUniform3f(impl_->uSkySunColor, sunColor.x, sunColor.y, sunColor.z);
  glUniform1f(impl_->uSkySunIntensity, wp.sunIntensity);
  glUniform1f(impl_->uSkyIsNight, wp.isNight ? 1.0f : 0.0f);
  glUniform1f(impl_->uSkyWetness, wp.wetRoad ? 1.0f : 0.0f);
  glUniform1f(impl_->uSkySnowy, wp.snowy ? 1.0f : 0.0f);
  glUniform1f(impl_->uSkyTime, timeSec);

  glBindVertexArray(impl_->skyVao);
  glDrawArrays(GL_TRIANGLES, 0, 6);

  // 2. 3D Scene Pass
  glEnable(GL_DEPTH_TEST);
  glDepthMask(GL_TRUE);

  glUseProgram(impl_->meshProg);
  glUniformMatrix4fv(impl_->uMeshViewProj, 1, GL_FALSE, viewProj.m);
  glUniform3f(impl_->uMeshCamPos, camPos.x, camPos.y, camPos.z);
  glUniform3f(impl_->uMeshSunDir, sunDir.x, sunDir.y, sunDir.z);
  glUniform3f(impl_->uMeshSunColor, sunColor.x, sunColor.y, sunColor.z);
  glUniform1f(impl_->uMeshSunIntensity, wp.sunIntensity);
  glUniform3f(impl_->uMeshSkyTop, skyTop.x, skyTop.y, skyTop.z);
  glUniform3f(impl_->uMeshSkyHorizon, skyHorizon.x, skyHorizon.y, skyHorizon.z);
  glUniform3f(impl_->uMeshFogColor, fogColor.x, fogColor.y, fogColor.z);
  glUniform1f(impl_->uMeshFogNear, wp.fogNear);
  glUniform1f(impl_->uMeshFogFar, wp.fogFar);

  const V3 headPos = playerRoad.pos + carForward * (player.length * 0.45f) + carUp * 0.72f;
  const V3 headDir = normalize(carForward + carUp * (-0.07f));
  glUniform3f(impl_->uMeshHeadPos, headPos.x, headPos.y, headPos.z);
  glUniform3f(impl_->uMeshHeadDir, headDir.x, headDir.y, headDir.z);
  glUniform1f(impl_->uMeshHeadStrength, wp.headlightStrength);
  glUniform1f(impl_->uMeshWetness, wp.wetRoad ? 1.0f : 0.0f);

  // Build continuous dynamic road ribbon & markings
  impl_->batchVerts.clear();
  auto& bv = impl_->batchVerts;

  const V3 asphaltCol = wp.wetRoad ? V3{0.10f, 0.11f, 0.13f} : V3{0.16f, 0.17f, 0.19f};
  const V3 shoulderCol = wp.wetRoad ? V3{0.15f, 0.16f, 0.18f} : V3{0.23f, 0.24f, 0.26f};
  const V3 medianCol = V3{0.25f, 0.27f, 0.29f};
  const V3 barrierCol = V3{0.62f, 0.65f, 0.68f};
  const V3 lineWhite = V3{0.88f, 0.90f, 0.92f};
  const V3 lineAmber = V3{0.96f, 0.74f, 0.18f};
  const V3 grassCol = wp.snowy ? V3{0.78f, 0.84f, 0.90f} : (wp.isNight ? V3{0.07f, 0.12f, 0.08f} : V3{0.14f, 0.28f, 0.14f});
  const V3 sidewalkCol = V3{0.34f, 0.36f, 0.40f};
  const V3 tunnelWallCol = V3{0.18f, 0.19f, 0.22f};

  if (roadSlices.size() >= 2) {
    for (size_t i = 0; i + 1 < roadSlices.size(); ++i) {
      const RoadSlice& a = roadSlices[i];
      const RoadSlice& b = roadSlices[i + 1];

      const float aMainL = -7.40f;
      const float bMainL = -7.40f;
      const float aMainR = a.bounds.hasExitLane || a.bounds.hasMergeLane ? std::max(7.40f, a.bounds.maxD - 0.55f) : 7.40f;
      const float bMainR = b.bounds.hasExitLane || b.bounds.hasMergeLane ? std::max(7.40f, b.bounds.maxD - 0.55f) : 7.40f;

      const float aOutR = std::max(aMainR + 1.15f, a.bounds.maxD);
      const float bOutR = std::max(bMainR + 1.15f, b.bounds.maxD);

      const float aMedL = -12.45f;
      const float bMedL = -12.45f;
      const float aOppL = -23.55f;
      const float bOppL = -23.55f;
      const float aOppOutL = -24.75f;
      const float bOppOutL = -24.75f;

      const V3 upN{0.0f, 1.0f, 0.0f};

      // Main 4-lane (+ optional 5th slip-lane) carriageway
      pushQuad(bv, slicePoint(a, aMainL), slicePoint(a, aMainR), slicePoint(b, bMainR), slicePoint(b, bMainL), upN, asphaltCol);

      // Right shoulder
      pushQuad(bv, slicePoint(a, aMainR), slicePoint(a, aOutR), slicePoint(b, bOutR), slicePoint(b, bMainR), upN, shoulderCol);

      // Oncoming 3-lane carriageway + outer shoulder
      pushQuad(bv, slicePoint(a, aOppL), slicePoint(a, aMedL), slicePoint(b, bMedL), slicePoint(b, bOppL), upN, asphaltCol);
      pushQuad(bv, slicePoint(a, aOppOutL), slicePoint(a, aOppL), slicePoint(b, bOppL), slicePoint(b, bOppOutL), upN, shoulderCol);

      // Center median slab
      pushQuad(bv, slicePoint(a, aMedL), slicePoint(a, aMainL), slicePoint(b, bMainL), slicePoint(b, bMedL), upN, medianCol);

      // Raised median concrete Jersey barrier
      const float medBarL = -10.30f;
      const float medBarR = -9.50f;
      const float medBarH = 0.85f;
      pushQuad(bv, slicePoint(a, medBarL, medBarH), slicePoint(a, medBarR, medBarH), slicePoint(b, medBarR, medBarH), slicePoint(b, medBarL, medBarH), upN, barrierCol);
      pushQuad(bv, slicePoint(a, medBarR, 0.0f), slicePoint(b, medBarR, 0.0f), slicePoint(b, medBarR, medBarH), slicePoint(a, medBarR, medBarH), {1.0f, 0.0f, 0.0f}, barrierCol * 0.85f);
      pushQuad(bv, slicePoint(b, medBarL, 0.0f), slicePoint(a, medBarL, 0.0f), slicePoint(a, medBarL, medBarH), slicePoint(b, medBarL, medBarH), {-1.0f, 0.0f, 0.0f}, barrierCol * 0.85f);

      // Outer right guardrail (except inside City sidewalks)
      if (a.zone != ZoneKind::City) {
        const float grX = aOutR + 0.15f;
        const float grXb = bOutR + 0.15f;
        pushQuad(bv, slicePoint(a, grX, 0.35f), slicePoint(b, grXb, 0.35f), slicePoint(b, grXb, 0.72f), slicePoint(a, grX, 0.72f), {-1.0f, 0.0f, 0.0f}, barrierCol);
      }

      // Terrain skirts / City sidewalks
      if (a.zone == ZoneKind::City) {
        V3 accent = hexToRgb(a.cityAccentHex);
        // Right sidewalk + curb
        pushQuad(bv, slicePoint(a, aOutR, 0.0f), slicePoint(b, bOutR, 0.0f), slicePoint(b, bOutR, 0.18f), slicePoint(a, aOutR, 0.18f), {-1.0f, 0.0f, 0.0f}, accent * 0.75f, wp.isNight ? 0.25f : 0.05f);
        pushQuad(bv, slicePoint(a, aOutR, 0.18f), slicePoint(a, aOutR + 9.0f, 0.18f), slicePoint(b, bOutR + 9.0f, 0.18f), slicePoint(b, bOutR, 0.18f), upN, sidewalkCol);
        // Left sidewalk
        pushQuad(bv, slicePoint(a, aOppOutL - 9.0f, 0.18f), slicePoint(a, aOppOutL, 0.18f), slicePoint(b, bOppOutL, 0.18f), slicePoint(b, bOppOutL - 9.0f, 0.18f), upN, sidewalkCol);
      } else {
        pushQuad(bv, slicePoint(a, aOutR, -0.35f), slicePoint(a, aOutR + 55.0f, -1.2f), slicePoint(b, bOutR + 55.0f, -1.2f), slicePoint(b, bOutR, -0.35f), upN, grassCol);
        pushQuad(bv, slicePoint(a, aOppOutL - 55.0f, -1.2f), slicePoint(a, aOppOutL, -0.35f), slicePoint(b, bOppOutL, -0.35f), slicePoint(b, bOppOutL - 55.0f, -1.2f), upN, grassCol);
      }

      // Solid edge stripes
      auto pushStripe = [&](float dCenter, float halfW, const V3& col, float em = 0.0f) {
        pushQuad(bv, slicePoint(a, dCenter - halfW, 0.025f), slicePoint(a, dCenter + halfW, 0.025f),
                 slicePoint(b, dCenter + halfW, 0.025f), slicePoint(b, dCenter - halfW, 0.025f), upN, col, em);
      };
      pushStripe(-7.25f, 0.11f, lineAmber, wp.isNight ? 0.12f : 0.0f);
      pushStripe(7.25f, 0.11f, lineWhite, wp.isNight ? 0.12f : 0.0f);
      pushStripe(-12.62f, 0.11f, lineAmber, wp.isNight ? 0.10f : 0.0f);
      pushStripe(-23.38f, 0.11f, lineWhite, wp.isNight ? 0.10f : 0.0f);

      // Dashed lane dividers (every 12m: 4m dash)
      float modS = std::fmod(std::max(0.0f, a.s), 12.0f);
      if (modS < 4.5f) {
        static constexpr float kDashD[] = {-3.70f, 0.0f, 3.70f, -16.15f, -19.85f};
        for (float ld : kDashD) {
          pushStripe(ld, 0.08f, lineWhite, wp.isNight ? 0.10f : 0.0f);
        }
        if (a.bounds.hasExitLane || a.bounds.hasMergeLane) {
          pushStripe(7.42f, 0.12f, lineAmber, 0.18f);
        }
      }

      // Tunnel enclosure & ceiling light strips
      if (a.hasTunnel || b.hasTunnel) {
        const float tunH = 7.2f;
        const float tunL = aOppOutL - 0.5f;
        const float tunR = aOutR + 0.6f;
        const float tunLb = bOppOutL - 0.5f;
        const float tunRb = bOutR + 0.6f;

        pushQuad(bv, slicePoint(a, tunR, 0.0f), slicePoint(b, tunRb, 0.0f), slicePoint(b, tunRb, tunH), slicePoint(a, tunR, tunH), {-1.0f, 0.0f, 0.0f}, tunnelWallCol);
        pushQuad(bv, slicePoint(b, tunL, 0.0f), slicePoint(a, tunL, 0.0f), slicePoint(a, tunL, tunH), slicePoint(b, tunL, tunH), {1.0f, 0.0f, 0.0f}, tunnelWallCol);
        pushQuad(bv, slicePoint(a, tunR, tunH), slicePoint(a, tunL, tunH), slicePoint(b, tunLb, tunH), slicePoint(b, tunRb, tunH), {0.0f, -1.0f, 0.0f}, tunnelWallCol * 0.85f);

        if (std::fmod(std::max(0.0f, a.s), 20.0f) < 5.0f) {
          pushQuad(bv, slicePoint(a, -0.5f, tunH - 0.08f), slicePoint(a, 0.5f, tunH - 0.08f),
                   slicePoint(b, 0.5f, tunH - 0.08f), slicePoint(b, -0.5f, tunH - 0.08f), {0.0f, -1.0f, 0.0f}, {1.0f, 0.84f, 0.55f}, 1.35f);
          pushQuad(bv, slicePoint(a, -18.5f, tunH - 0.08f), slicePoint(a, -17.5f, tunH - 0.08f),
                   slicePoint(b, -17.5f, tunH - 0.08f), slicePoint(b, -18.5f, tunH - 0.08f), {0.0f, -1.0f, 0.0f}, {1.0f, 0.84f, 0.55f}, 1.25f);
        }
      }
    }
  }

  // Precipitation particles (rain / snow) in batch buffer
  if (wp.wetRoad || wp.snowy) {
    const int dropCount = wp.snowy ? 140 : 180;
    const V3 pCol = wp.snowy ? V3{0.92f, 0.96f, 1.0f} : V3{0.68f, 0.80f, 0.94f};
    const float pEm = wp.isNight ? 0.32f : 0.15f;
    for (int i = 0; i < dropCount; ++i) {
      float rx = (hash01(i, 11u) - 0.5f) * 32.0f;
      float rz = 3.0f + hash01(i, 23u) * 58.0f;
      float fallSpeed = wp.snowy ? 4.2f : 26.0f;
      float ry = 14.0f - std::fmod(timeSec * fallSpeed + hash01(i, 37u) * 14.0f, 15.0f);
      V3 base = camPos + camForward * rz + camRight * rx + V3{0.0f, ry - 4.0f, 0.0f};
      float h = wp.snowy ? 0.12f : 0.78f;
      float w = wp.snowy ? 0.10f : 0.025f;
      V3 p0 = base - camRight * w;
      V3 p1 = base + camRight * w;
      V3 p2 = p1 + V3{0.0f, h, 0.0f};
      V3 p3 = p0 + V3{0.0f, h, 0.0f};
      pushQuad(bv, p0, p1, p2, p3, camForward * -1.0f, pCol, pEm);
    }
  }

  // Upload and draw dynamic road/terrain/weather batch
  if (!bv.empty()) {
    glUniformMatrix4fv(impl_->uMeshModel, 1, GL_FALSE, Mat4::identity().m);
    glUniform1f(impl_->uMeshUseUniformTint, 0.0f);
    glUniform1f(impl_->uMeshSpecScale, wp.wetRoad ? 0.85f : 0.12f);

    glBindVertexArray(impl_->batchVao);
    glBindBuffer(GL_ARRAY_BUFFER, impl_->batchVbo);
    glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(bv.size() * sizeof(Vertex)), bv.data(), GL_STREAM_DRAW);
    glDrawArrays(GL_TRIANGLES, 0, static_cast<GLsizei>(bv.size()));
  }

  // 3. Roadside Props: Streetlamps, Skyscrapers, Gantries, Overpasses, Trees
  for (size_t i = 0; i < roadSlices.size(); ++i) {
    const RoadSlice& sl = roadSlices[i];
    const int worldStep = static_cast<int>(std::floor(sl.s / 4.0f + 0.5f));
    const Mat4 sliceRot = Mat4::rotateY(-sl.pt.yaw);

    auto worldAt = [&](float d, float yOff) {
      V3 p = slicePoint(sl, d, yOff);
      return Mat4::translate(p) * sliceRot;
    };

    // Streetlamps every 36m (9 steps)
    if ((worldStep % 9) == 0 && !sl.hasTunnel) {
      Mat4 poleBase = worldAt(-9.9f, 0.0f);
      impl_->drawBox(poleBase * Mat4::translate({0.0f, 4.4f, 0.0f}) * Mat4::scale({0.22f, 8.8f, 0.22f}), {0.42f, 0.45f, 0.50f}, 0.0f, 0.4f);
      impl_->drawBox(poleBase * Mat4::translate({1.4f, 8.6f, 0.0f}) * Mat4::scale({2.8f, 0.16f, 0.18f}), {0.42f, 0.45f, 0.50f}, 0.0f, 0.4f);
      impl_->drawBox(poleBase * Mat4::translate({-1.4f, 8.6f, 0.0f}) * Mat4::scale({2.8f, 0.16f, 0.18f}), {0.42f, 0.45f, 0.50f}, 0.0f, 0.4f);
      float lampEm = (wp.isNight || wp.headlightStrength > 0.25f) ? 1.75f : 0.25f;
      V3 lampCol = (sl.zone == ZoneKind::City) ? hexToRgb(sl.cityAccentHex) * 0.4f + V3{0.6f, 0.6f, 0.6f} : V3{1.0f, 0.88f, 0.66f};
      impl_->drawBox(poleBase * Mat4::translate({2.5f, 8.48f, 0.0f}) * Mat4::scale({0.55f, 0.14f, 0.30f}), lampCol, lampEm, 0.2f);
      impl_->drawBox(poleBase * Mat4::translate({-2.5f, 8.48f, 0.0f}) * Mat4::scale({0.55f, 0.14f, 0.30f}), lampCol, lampEm, 0.2f);
    }

    // Highway Overhead Gantry
    if (sl.hasGantry && !sl.hasTunnel) {
      float spanW = sl.bounds.maxD + 8.6f;
      float midD = (sl.bounds.maxD - 7.8f) * 0.5f;
      Mat4 gm = worldAt(midD, 0.0f);
      V3 steel{0.52f, 0.56f, 0.60f};
      impl_->drawBox(gm * Mat4::translate({-spanW * 0.5f, 3.6f, 0.0f}) * Mat4::scale({0.38f, 7.2f, 0.38f}), steel, 0.0f, 0.35f);
      impl_->drawBox(gm * Mat4::translate({spanW * 0.5f, 3.6f, 0.0f}) * Mat4::scale({0.38f, 7.2f, 0.38f}), steel, 0.0f, 0.35f);
      impl_->drawBox(gm * Mat4::translate({0.0f, 7.0f, 0.0f}) * Mat4::scale({spanW + 0.5f, 0.55f, 0.42f}), steel, 0.0f, 0.35f);
      // Highway sign panel
      V3 signCol = (sl.zone == ZoneKind::RampIn || sl.zone == ZoneKind::City)
                       ? hexToRgb(sl.cityAccentHex) * 0.55f
                       : V3{0.06f, 0.42f, 0.24f};
      impl_->drawBox(gm * Mat4::translate({1.5f, 6.8f, 0.24f}) * Mat4::scale({7.4f, 2.0f, 0.16f}), signCol, wp.isNight ? 0.35f : 0.08f, 0.2f);
      impl_->drawBox(gm * Mat4::translate({1.5f, 7.76f, 0.26f}) * Mat4::scale({7.4f, 0.12f, 0.18f}), {0.92f, 0.95f, 0.98f}, wp.isNight ? 0.65f : 0.1f, 0.2f);
    }

    // Highway Overpass
    if (sl.hasOverpass && !sl.hasTunnel) {
      Mat4 om = worldAt(-7.5f, 0.0f);
      V3 conc{0.44f, 0.46f, 0.49f};
      impl_->drawBox(om * Mat4::translate({0.0f, 7.1f, 0.0f}) * Mat4::scale({48.0f, 1.35f, 8.2f}), conc, 0.0f, 0.1f);
      impl_->drawBox(om * Mat4::translate({20.5f, 3.4f, 0.0f}) * Mat4::scale({1.4f, 6.8f, 6.2f}), conc * 0.85f, 0.0f, 0.1f);
      impl_->drawBox(om * Mat4::translate({-20.5f, 3.4f, 0.0f}) * Mat4::scale({1.4f, 6.8f, 6.2f}), conc * 0.85f, 0.0f, 0.1f);
    }

    // City Skyscrapers vs Highway Trees every 16m (4 steps)
    if ((worldStep % 4) == 0 && !sl.hasTunnel) {
      const bool isCityZone = (sl.zone == ZoneKind::City || sl.zone == ZoneKind::RampIn || sl.zone == ZoneKind::RampOut);
      if (isCityZone) {
        V3 accent = hexToRgb(sl.cityAccentHex);
        float winEm = wp.isNight ? 1.15f : (wp.headlightStrength > 0.2f ? 0.72f : 0.12f);
        for (int side : {-1, 1}) {
          uint32_t salt = (side > 0) ? 101u : 202u;
          float h = 24.0f + hash01(worldStep, salt) * 58.0f;
          float w = 9.0f + hash01(worldStep, salt + 3u) * 7.5f;
          float depth = 9.0f + hash01(worldStep, salt + 7u) * 6.0f;
          float dOff = (side > 0) ? (sl.bounds.maxD + 11.5f + w * 0.5f) : (-31.5f - w * 0.5f);
          Mat4 bm = worldAt(dOff, 0.0f);
          float tone = 0.12f + hash01(worldStep, salt + 11u) * 0.14f;
          V3 bCol{tone, tone * 1.08f, tone * 1.24f};
          impl_->drawBox(bm * Mat4::translate({0.0f, h * 0.5f, 0.0f}) * Mat4::scale({w, h, depth}), bCol, 0.0f, 0.65f);

          // Glowing crown accent
          impl_->drawBox(bm * Mat4::translate({0.0f, h - 0.45f, 0.0f}) * Mat4::scale({w * 1.02f, 0.75f, depth * 1.02f}), accent, winEm * 1.1f, 0.3f);

          // Glowing window bands along building facade
          int tiers = std::min(5, std::max(2, static_cast<int>(h / 11.0f)));
          for (int t = 1; t <= tiers; ++t) {
            float wy = (h / static_cast<float>(tiers + 1)) * static_cast<float>(t);
            V3 wCol = (hash01(worldStep + t, salt + 19u) > 0.35f) ? V3{0.96f, 0.88f, 0.64f} : accent;
            impl_->drawBox(bm * Mat4::translate({0.0f, wy, 0.0f}) * Mat4::scale({w * 1.015f, 1.35f, depth * 0.78f}), wCol, winEm * 0.85f, 0.4f);
          }
        }
      } else {
        // Roadside Trees
        for (int side : {-1, 1}) {
          uint32_t salt = (side > 0) ? 303u : 404u;
          if (hash01(worldStep, salt) > 0.68f) continue;
          float dOff = (side > 0) ? (sl.bounds.maxD + 6.5f + hash01(worldStep, salt + 1u) * 14.0f)
                                  : (-29.5f - hash01(worldStep, salt + 2u) * 14.0f);
          float treeH = 5.5f + hash01(worldStep, salt + 5u) * 5.0f;
          Mat4 tm = worldAt(dOff, -0.4f);
          impl_->drawBox(tm * Mat4::translate({0.0f, treeH * 0.28f, 0.0f}) * Mat4::scale({0.45f, treeH * 0.56f, 0.45f}), {0.28f, 0.20f, 0.14f}, 0.0f, 0.05f);
          V3 leafCol = wp.snowy ? V3{0.68f, 0.78f, 0.84f} : (wp.isNight ? V3{0.06f, 0.14f, 0.08f} : V3{0.12f, 0.30f, 0.14f});
          impl_->drawBox(tm * Mat4::translate({0.0f, treeH * 0.62f, 0.0f}) * Mat4::scale({2.8f, treeH * 0.42f, 2.8f}), leafCol, 0.0f, 0.08f);
          impl_->drawBox(tm * Mat4::translate({0.0f, treeH * 0.90f, 0.0f}) * Mat4::scale({1.85f, treeH * 0.32f, 1.85f}), leafCol * 1.12f, 0.0f, 0.08f);
        }
      }
    }
  }

  // 4. NPC Traffic & Oncoming Vehicles
  auto renderNpcList = [&](const std::vector<NpcVehicle>& list, bool isOncoming) {
    for (const NpcVehicle& npc : list) {
      if (npc.s < player.s - 90.0f || npc.s > player.s + 580.0f) continue;
      SampledRoad sr = sampleRoad(roadSlices, npc.s, npc.d, 0.0f);
      float yaw = sr.yaw + npc.yaw + (isOncoming ? kPi : 0.0f);
      Mat4 m = Mat4::translate(sr.pos) *
               Mat4::rotateY(-yaw) *
               Mat4::rotateX(isOncoming ? -sr.pitch : sr.pitch) *
               Mat4::rotateZ(npc.roll);
      float spin = std::fmod(timeSec * npc.v * 2.2f, kTwoPi);
      impl_->drawVehicle(m,
                         npc.archetype,
                         hexToRgb(npc.colorHex),
                         npc.length,
                         npc.width,
                         npc.height,
                         spin,
                         npc.steerAngle,
                         npc.braking,
                         npc.blinkerDir,
                         wp.headlightStrength,
                         npc.isPoliceCode3,
                         false,
                         timeSec);
    }
  };

  renderNpcList(npcs, false);
  renderNpcList(oncoming, true);

  // 5. Player Vehicle (or Interior Cockpit)
  Mat4 playerRoot = Mat4::translate(playerRoad.pos) *
                    Mat4::rotateY(-totalYaw) *
                    Mat4::rotateX(playerRoad.pitch + player.pitch) *
                    Mat4::rotateZ(player.roll + playerRoad.bank);
  const float playerSpin = std::fmod(player.distanceMeters * 2.4f, kTwoPi);
  const std::string playerArch = player.isBigRig ? "big_rig" : (player.carId == "police" ? "police" : "player_gt");

  if (snap.camera == CameraMode::Interior) {
    // Draw hood edge + side mirrors + cockpit dashboard & rotating steering wheel
    impl_->drawVehicle(playerRoot,
                       playerArch,
                       hexToRgb(player.paintHex),
                       player.length,
                       player.width,
                       player.height,
                       playerSpin,
                       player.frontWheelAngle,
                       player.braking,
                       player.signalMode,
                       wp.headlightStrength,
                       false,
                       true,
                       timeSec);

    // Interior dash cowl & gauges
    Mat4 dashM = playerRoot * Mat4::translate({0.0f, player.height * 0.56f, -player.length * 0.16f});
    impl_->drawBox(dashM * Mat4::scale({player.width * 0.78f, 0.24f, 0.42f}), {0.09f, 0.10f, 0.12f}, 0.0f, 0.25f);
    // Digital gauge cluster strip
    impl_->drawBox(dashM * Mat4::translate({-0.34f, 0.08f, 0.14f}) * Mat4::scale({0.36f, 0.10f, 0.05f}), {0.14f, 0.65f, 0.98f}, 0.85f, 0.2f);
    // A-pillars
    impl_->drawBox(playerRoot * Mat4::translate({-player.width * 0.39f, player.height * 0.78f, -player.length * 0.12f}) * Mat4::rotateX(-0.55f) * Mat4::scale({0.06f, 0.58f, 0.07f}), {0.08f, 0.09f, 0.10f}, 0.0f, 0.2f);
    impl_->drawBox(playerRoot * Mat4::translate({player.width * 0.39f, player.height * 0.78f, -player.length * 0.12f}) * Mat4::rotateX(-0.55f) * Mat4::scale({0.06f, 0.58f, 0.07f}), {0.08f, 0.09f, 0.10f}, 0.0f, 0.2f);
    // Steering wheel
    Mat4 wheelM = playerRoot * Mat4::translate({-0.34f, player.height * 0.62f, -player.length * 0.03f}) *
                  Mat4::rotateX(-0.35f) * Mat4::rotateZ(-player.steer * 1.4f);
    impl_->drawBox(wheelM * Mat4::scale({0.34f, 0.04f, 0.04f}), {0.18f, 0.19f, 0.22f}, 0.0f, 0.3f);
    impl_->drawBox(wheelM * Mat4::translate({0.0f, 0.15f, 0.0f}) * Mat4::scale({0.32f, 0.04f, 0.04f}), {0.16f, 0.17f, 0.20f}, 0.0f, 0.3f);
    impl_->drawBox(wheelM * Mat4::translate({0.0f, -0.15f, 0.0f}) * Mat4::scale({0.32f, 0.04f, 0.04f}), {0.16f, 0.17f, 0.20f}, 0.0f, 0.3f);
    impl_->drawBox(wheelM * Mat4::translate({-0.16f, 0.0f, 0.0f}) * Mat4::scale({0.04f, 0.32f, 0.04f}), {0.16f, 0.17f, 0.20f}, 0.0f, 0.3f);
    impl_->drawBox(wheelM * Mat4::translate({0.16f, 0.0f, 0.0f}) * Mat4::scale({0.04f, 0.32f, 0.04f}), {0.16f, 0.17f, 0.20f}, 0.0f, 0.3f);
  } else {
    impl_->drawVehicle(playerRoot,
                       playerArch,
                       hexToRgb(player.paintHex),
                       player.length,
                       player.width,
                       player.height,
                       playerSpin,
                       player.frontWheelAngle,
                       player.braking,
                       player.signalMode,
                       wp.headlightStrength,
                       false,
                       snap.camera == CameraMode::Hood,
                       timeSec);
  }

  glBindVertexArray(0);
  glUseProgram(0);
  impl_->checkGlErrors();
}

void Renderer::shutdown() {
  if (!impl_) return;
  if (impl_->skyVao) glDeleteVertexArrays(1, &impl_->skyVao);
  if (impl_->skyVbo) glDeleteBuffers(1, &impl_->skyVbo);
  if (impl_->boxVao) glDeleteVertexArrays(1, &impl_->boxVao);
  if (impl_->boxVbo) glDeleteBuffers(1, &impl_->boxVbo);
  if (impl_->cylVao) glDeleteVertexArrays(1, &impl_->cylVao);
  if (impl_->cylVbo) glDeleteBuffers(1, &impl_->cylVbo);
  if (impl_->batchVao) glDeleteVertexArrays(1, &impl_->batchVao);
  if (impl_->batchVbo) glDeleteBuffers(1, &impl_->batchVbo);
  if (impl_->skyProg) glDeleteProgram(impl_->skyProg);
  if (impl_->meshProg) glDeleteProgram(impl_->meshProg);
  delete impl_;
  impl_ = nullptr;
}

bool Renderer::hadGlError() const {
  return impl_ ? impl_->glErrorFlag : false;
}

} // namespace hw
