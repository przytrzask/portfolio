export const SYMBOLS = {
  stone: ".:-=+#%@",
  pine: "/|YV",
  moss: ",;~",
  snow: ".:+*",
} as const;

export const ATLAS = Object.values(SYMBOLS).join("");

const band = (symbols: string): string =>
  `${ATLAS.indexOf(symbols)}.0 + floor(seed * ${symbols.length}.0)`;

const atmosphere = `
  uniform float wind;
  uniform vec3 rider;
  uniform bool needles;
  varying vec3 vWorld, vNormal;
  varying float vCap;
  float gustAt(vec3 p) {
    float swell = sin(dot(p, vec3(0.026, 0.008, 0.012)) - wind);
    float ripple = sin(p.z * 0.065 + swell - wind * 1.7);
    float wake = 1.0 - smoothstep(25.0, 205.0, distance(p.xz, rider.xy));
    return 0.72 * swell + 0.28 * ripple + rider.z * wake * clamp((p.x - rider.x) / 40.0, -1.0, 1.0);
  }
`;

export const terrainVertex = `
  ${atmosphere}
  attribute float capLine;
  varying vec3 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vLocal = position;
    vCap = capLine * length(modelMatrix[1].xyz);
    vNormal = normalize(mat3(modelMatrix) * normal);
    if (needles) {
      world.x += 0.037 * world.y * gustAt(world.xyz);
    }
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const terrainFragment = `
  ${atmosphere}
  varying vec3 vLocal;
  uniform sampler2D atlas;
  uniform vec2 cell;
  uniform float wobble;
  uniform bool powder, distant;
  uniform vec3 sun, ink, paper, shade, snowInk, snowPaper, snowShade;

  float mark(float id, vec2 uv, float angle) {
    float c = cos(angle), s = sin(angle);
    vec2 st = mat2(c, -s, s, c) * ((uv - 0.5) * cell) / cell + 0.5;
    if (any(greaterThan(abs(st - 0.5), vec2(0.48)))) return 0.0;
    return texture2D(atlas, vec2((id + st.x) / ${ATLAS.length}.0, 1.0 - st.y)).r;
  }

  void main() {
    vec3 n = normalize(vNormal), a = abs(n);
    vec2 side = vec2(a.x > a.z ? vWorld.z : vWorld.x, -vWorld.y);
    vec2 plane = a.y > max(a.x, a.z) ? vWorld.xz : side;
    if (powder && n.y > 0.5) plane = vLocal.xz;
    vec2 grid = floor(plane / cell), uv = fract(plane / cell);
    float seed = fract(52.982 * fract(dot(grid, vec2(0.06711, 0.00584))));
    float light = clamp(0.36 + 0.64 * dot(n, sun), 0.0, 1.0);
    float grain = sin(vWorld.x * 0.37) * sin(vWorld.z * 0.29);
    float line = vCap * (1.22 - 0.43 * n.y);
    bool cap = n.y > 0.18 && vWorld.y + grain * wobble > line;
    float gust = gustAt(vWorld);
    vec3 base = mix(shade, paper, light);
    vec3 pigment = ink;
    float glyph;
    if (powder || cap) {
      float flash = smoothstep(0.58, 1.0, gust * 0.72 + seed * 0.38);
      float drift = smoothstep(0.12, 0.94, gust + 0.4 * (seed - 0.5));
      float grainMark = mark(${band(SYMBOLS.snow)}, uv, 0.0);
      float streak = mark(${ATLAS.indexOf("|")}.0, uv, 1.1 + gust * 0.32);
      glyph = mix(grainMark, streak, drift) * (0.66 - 0.46 * flash);
      base = mix(snowShade, snowPaper, mix(light, 1.0, flash));
      pigment = snowInk;
      if (powder && n.y > 0.5) {
        float groove = smoothstep(0.58, 1.0, cos(vLocal.x * 1.55));
        base *= 1.0 - 0.085 * groove;
      }
    } else if (needles) {
      glyph = mark(${band(SYMBOLS.pine)}, uv, n.x * 0.74 + gust * 0.68);
      base = mix(shade, paper, clamp(light + 0.12 * gust, 0.0, 1.0));
    } else if (!distant && vWorld.y < 0.62 * vCap && n.y > 0.06 && grain > 0.28) {
      glyph = mark(${band(SYMBOLS.moss)}, uv, gust * 0.55);
      base = vec3(0.54, 0.67, 0.5);
      pigment = vec3(0.12, 0.29, 0.19);
    } else {
      float index = floor((1.0 - light) * ${SYMBOLS.stone.length - 2}.0 + seed * 2.0);
      glyph = mark(index, uv, 0.0);
    }
    gl_FragColor = vec4(mix(base, pigment, glyph), 1.0);
  }
`;
