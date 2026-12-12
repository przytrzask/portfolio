export const SYMBOLS = {
  stone: ".:-=+#%@",
  pine: "/|YV",
  moss: ",;~",
  snow: ".:+*",
} as const;

export const ATLAS = Object.values(SYMBOLS).join("");

const ASCII_INK = 0.55;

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

export const shadowVertex = `
  varying float height;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    height = world.y;
    world.xz += height * vec2(0.84, 0.48);
    world.y = -0.12 - height * 0.002;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const shadowFragment = `
  varying float height;
  void main() {
    vec3 contact = vec3(0.63, 0.73, 0.85);
    vec3 edge = vec3(0.84, 0.89, 0.94);
    gl_FragColor = vec4(mix(contact, edge, smoothstep(0.0, 90.0, height)), 1.0);
  }
`;

export const terrainFragment = `
  varying vec3 vWorld, vNormal, vLocal;
  varying float vCap;
  uniform bool needles, powder, distant;
  uniform float wind, resolutionScale;
  uniform sampler2D atlas;
  uniform vec2 cell;

  const float ink = ${ASCII_INK};
  const float pineStart = ${ATLAS.indexOf(SYMBOLS.pine)}.0;
  const float snowStart = ${ATLAS.indexOf(SYMBOLS.snow)}.0;
  const float stroke = ${ATLAS.indexOf("|")}.0;

  float hash(vec2 p) {
    return fract(52.982 * fract(dot(p, vec2(0.06711, 0.00584))));
  }

  float glyph(float index, vec2 uv) {
    return texture2D(atlas, vec2((index + uv.x) / ${ATLAS.length}.0, uv.y)).r;
  }

  float letter(float index, vec2 uv, float angle) {
    float c = cos(angle), s = sin(angle);
    vec2 aspect = vec2(1.0, 1.38);
    vec2 local = mat2(c, -s, s, c) * ((uv - 0.5) * aspect) / aspect * 0.92 + 0.5;
    if (any(greaterThan(abs(local - 0.5), vec2(0.489)))) return 0.0;
    return glyph(index, local);
  }

  vec3 etch(vec3 color, vec3 n, float sun, float snow, float depth) {
    vec2 screen = gl_FragCoord.xy / resolutionScale;
    vec2 grid = (screen - vec2(0.0, cameraPosition.z)) / (distant ? vec2(7.5, 10.4) : vec2(6.0, 8.3));
    vec2 center = floor(grid);
    float salt = hash(center);
    float wave = sin(dot(center, vec2(0.22, -0.13)) - wind + 0.55 * sin(0.3 * center.y + wind * 0.47));
    float squall = smoothstep(0.15, 0.95, wave);
    float shade = 1.0 - smoothstep(-0.55, 0.7, sun);
    float rough = clamp(0.19 + 0.57 * shade + 0.21 * (1.0 - snow) + 0.23 * (salt - 0.5), 0.01, 0.99);
    float index = floor(rough * pineStart);
    float turn = 0.0;
    float coverage = 0.31 + 0.55 * shade + 0.14 * (1.0 - snow);
    if (needles) {
      index = pineStart + floor(4.0 * salt);
      turn = n.x * 0.43 + wave * (0.31 + 0.51 * ink);
      coverage = 0.98;
    } else if (powder || snow > 0.63) {
      index = snowStart + (salt > 0.75 ? 3.0 : floor(3.0 * salt));
      if (wave > 0.36) {
        index = stroke;
        turn = 1.09 + wave * 0.34;
      }
      coverage = (powder ? 0.68 : 0.34) + 0.26 * shade + 0.15 * squall;
    } else if (salt < 0.28) {
      index = stroke;
      turn = n.x * 0.83;
    }
    float visible = smoothstep(salt - 0.08, salt + 0.08, coverage + 0.34 * ink);
    float mark = letter(index, fract(grid), turn) * visible;
    float brightness = smoothstep(0.28, 0.65, dot(color, vec3(0.21, 0.72, 0.07)));
    vec3 key = mix(vec3(0.74, 0.87, 1.0), vec3(0.045, 0.15, 0.29), brightness);
    if (needles) key = mix(vec3(0.83, 0.94, 0.88), vec3(0.02, 0.18, 0.19), brightness);
    if (powder || snow > 0.63) key = mix(vec3(0.17, 0.33, 0.53), vec3(1.0, 1.0, 0.98), squall * 0.86);
    float fade = distant ? 1.0 - 0.52 * smoothstep(2300.0, 5400.0, depth) : 1.0;
    float contrast = ink * (distant ? 1.12 : 1.04) * fade;
    return mix(color, key, clamp(mark * contrast, 0.0, 0.98));
  }

  void main() {
    vec3 p = vWorld, n = normalize(vNormal);
    float high = p.y / max(0.01, vCap);
    float level = distant ? max(1.0, vCap / 22.0) : (needles ? 4.0 : max(2.2, vCap / 11.0));
    float rock = sin(p.x / level * 0.73 + p.z / level * 0.3) * sin(p.z / level * 1.6)
      + 0.25 * sin(p.x * 3.0 / level + p.y / level);
    float sun = dot(normalize(vec3(-0.84, 0.62, -0.48)), n);
    float snow = smoothstep(0.85, 1.10, high + n.y * 0.57 + rock * 0.14 - 0.13);
    if (needles) snow = smoothstep(0.58, 0.8, n.y + rock * 0.23 + high * 0.19);
    if (powder) snow = 1.0;

    vec2 plane = abs(n.y) > 0.62 ? p.xz : vec2(abs(n.z) > abs(n.x) ? p.x : p.z, -p.y);
    vec2 coord = plane / cell;
    float seed = hash(floor(coord));
    float gust = sin(p.x * 0.024 + p.z * 0.013 - wind + sin(p.y * 0.03 - wind * 0.56));
    float id = floor(clamp((1.0 - sun) * 3.3 + seed * 1.6, 0.0, pineStart - 1.0));
    if (needles) id = pineStart + floor(3.0 * seed);
    if (snow > 0.54) id = snowStart + floor(3.0 * seed);
    float grain = glyph(id, vec2(fract(coord.x), 1.0 - fract(coord.y)));

    float lit = smoothstep(-0.27, 0.53, sun);
    float ridge = smoothstep(0.29, 0.83, sun);
    vec3 granite = mix(vec3(0.135, 0.22, 0.38), vec3(0.49, 0.57, 0.67), lit) + rock * 0.026;
    vec3 ice = mix(vec3(0.49, 0.66, 0.85), vec3(0.996, 0.976, 0.93), lit);
    ice = mix(ice, vec3(1.0, 0.834, 0.645), ridge * 0.59);
    ice += smoothstep(0.82, 0.99, seed * 0.56 + gust * 0.44) * 0.24;
    vec3 color = mix(granite, ice, snow);
    if (needles) {
      vec3 forest = mix(vec3(0.035, 0.16, 0.18), vec3(0.17, 0.43, 0.38), lit + 0.1 * gust);
      color = mix(forest, ice, snow);
    }
    color *= 0.83 + 0.17 * smoothstep(0.0, 0.92, high);
    color = mix(color, vec3(0.05, 0.17, 0.29), grain * (0.14 + 0.15 * (1.0 - snow)));
    if (powder) {
      color = ice * (0.95 + 0.05 * cos(vLocal.x * 1.87));
      if (vLocal.z > -5.0 && abs(vLocal.x) > 24.0) color = vec3(0.98, 0.38, 0.07);
    }
    float depth = length(cameraPosition - p);
    if (distant) {
      float mist = clamp(0.05 + 0.56 * smoothstep(1900.0, 5200.0, depth) + 0.62 * exp(-high * 2.35), 0.0, 1.0);
      color = mix(color, vec3(0.91, 0.94, 0.97), mist);
    }
    gl_FragColor = vec4(etch(color, n, sun, snow, depth), 1.0);
  }
`;
