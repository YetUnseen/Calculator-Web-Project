/** The materials that have textures, in the order of their layers. */
export const SURFACE_NAMES = [
  'asphalt', 'ground', 'rock', 'concrete', 'brick', 'plaster', 'wood', 'steel', 'rubber', 'leather', 'flake', 'bark'
] as const;
export type SurfaceName = (typeof SURFACE_NAMES)[number];

/**
 * Reading them in a shader. `relief(BRICK,uv)` has the slope in xy (0 to 1), brightness in z and height in w;
 * `finish(BRICK,uv)` has how open to the sky a place is in x, roughness in y, and metal or a mask in z.
 */
export const SURFACE_GLSL = /* glsl */`
uniform highp sampler2DArray tSurf; uniform sampler2D tMacro, tRipples;
${SURFACE_NAMES.map((name, i) => `#define ${name.toUpperCase()} ${i * 2}.`).join('\n')}
#define relief(k,at) texture(tSurf,vec3(at,k))
#define finish(k,at) texture(tSurf,vec3(at,k+1.))
vec2 slope(vec4 t){ return t.xy*2.-1.; }
`;
