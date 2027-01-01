// Follows many rays through a model at once: for finish.py, which builds it with the C compiler if there is one.
#include <math.h>
#include <stdlib.h>
typedef struct { float lo[3], hi[3]; int left, count; } Node;
static Node *nodes; static int used, *order; static float *tri, *mid;

static void bounds(Node *n, int from, int count) {
  for (int k = 0; k < 3; k++) { n->lo[k] = 1e9f; n->hi[k] = -1e9f; }
  for (int i = from; i < from + count; i++) for (int c = 0; c < 9; c++) {
    float x = tri[order[i] * 9 + c]; int k = c % 3;
    if (x < n->lo[k]) n->lo[k] = x;
    if (x > n->hi[k]) n->hi[k] = x;
  }
}

static int axis;
static int compare(const void *a, const void *b) { float x = mid[*(int *)a * 3 + axis], y = mid[*(int *)b * 3 + axis]; return (x > y) - (x < y); }

static void split(int at, int from, int count) {
  Node *n = &nodes[at]; bounds(n, from, count);
  if (count <= 4) { n->left = from; n->count = count; return; }
  float size[3]; for (int k = 0; k < 3; k++) size[k] = n->hi[k] - n->lo[k];
  int ax = size[0] > size[1] ? (size[0] > size[2] ? 0 : 2) : (size[1] > size[2] ? 1 : 2), i = from, j = from + count - 1;
  float half = (n->lo[ax] + n->hi[ax]) / 2;
  while (i <= j) { if (mid[order[i] * 3 + ax] < half) i++; else { int t = order[i]; order[i] = order[j]; order[j--] = t; } }
  int l = i - from;
  if (l <= count / 16 || l >= count - count / 16) { axis = ax; qsort(order + from, count, sizeof(int), compare); l = count / 2; }
  int left = used; used += 2; n->left = left; n->count = 0;
  split(left, from, l); split(left + 1, from + l, count - l);
}

// Triangles as nine numbers each
void build(int m, const float *t) {
  free(nodes); free(order); free(tri); free(mid);
  nodes = malloc(sizeof(Node) * (m * 2 + 2)); order = malloc(sizeof(int) * m); tri = malloc(sizeof(float) * m * 9); mid = malloc(sizeof(float) * m * 3);
  for (int i = 0; i < m; i++) { order[i] = i; for (int c = 0; c < 9; c++) tri[i * 9 + c] = t[i * 9 + c]; for (int k = 0; k < 3; k++) mid[i * 3 + k] = (t[i * 9 + k] + t[i * 9 + 3 + k] + t[i * 9 + 6 + k]) / 3; }
  used = 1; split(0, 0, m);
}

static float cast(const float *o, const float *d, float far) {
  int st[256], sp = 0; float best = far, inv[3];
  for (int k = 0; k < 3; k++) inv[k] = 1 / (fabsf(d[k]) < 1e-9f ? 1e-9f : d[k]);
  st[sp++] = 0;
  while (sp) {
    const Node *n = &nodes[st[--sp]]; float a = 0, b = best;
    for (int k = 0; k < 3; k++) { float s = (n->lo[k] - o[k]) * inv[k], e = (n->hi[k] - o[k]) * inv[k]; if (s > e) { float t = s; s = e; e = t; } if (s > a) a = s; if (e < b) b = e; }
    if (a > b) continue;
    if (!n->count) { st[sp++] = n->left; st[sp++] = n->left + 1; continue; }
    for (int i = n->left; i < n->left + n->count; i++) {
      const float *t = tri + order[i] * 9; float e1[3], e2[3], s[3], p[3], q[3];
      for (int k = 0; k < 3; k++) { e1[k] = t[3 + k] - t[k]; e2[k] = t[6 + k] - t[k]; s[k] = o[k] - t[k]; }
      p[0] = d[1] * e2[2] - d[2] * e2[1]; p[1] = d[2] * e2[0] - d[0] * e2[2]; p[2] = d[0] * e2[1] - d[1] * e2[0];
      float det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (fabsf(det) < 1e-14f) continue; det = 1 / det;
      float u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * det; if (u < 0 || u > 1) continue;
      q[0] = s[1] * e1[2] - s[2] * e1[1]; q[1] = s[2] * e1[0] - s[0] * e1[2]; q[2] = s[0] * e1[1] - s[1] * e1[0];
      float v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * det; if (v < 0 || u + v > 1) continue;
      float h = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * det; if (h > 1e-5f && h < best) best = h;
    }
  }
  return best;
}

// How far each ray gets, `far` at most
void reach(int n, const float *o, const float *d, float far, float *out) {
  #pragma omp parallel for schedule(dynamic, 2048) num_threads(3)
  for (int i = 0; i < n; i++) out[i] = cast(o + i * 3, d + i * 3, far);
}
