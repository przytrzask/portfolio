import {
  type BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its flat outline mesh ShapeGeometry
  ShapeGeometry,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its 2D outline class Shape
  Shape,
  Vector3,
  WebGLRenderer,
} from "three";

import type { Viewport } from "./drop-in.ts";
import {
  KICKER,
  type Kicker,
  random,
  type Scenery,
  type SceneryKind,
  TERRAIN_CAMERA,
} from "./features.ts";
import {
  type Backdrop,
  type Ridge,
  ridgeProfile,
  terrainPose,
} from "./horizon.ts";

export type TerrainView = Readonly<{
  viewport: Viewport;
  x: number;
  z: number;
  tilt: number;
}>;

export type Terrain3D = Readonly<{
  canvas: HTMLCanvasElement;
  place: (
    kicker: Kicker | undefined,
    scenery: ReadonlyArray<Scenery>,
    backdrop: ReadonlyArray<Backdrop>,
    ridges: ReadonlyArray<Ridge>
  ) => void;
  draw: (view: TerrainView) => void;
  dispose: () => void;
}>;

const SKIN = {
  cell: { height: 11, width: 7 },
  glyphs: ".:-=+*#%@",
  sun: [-1, 0.75, -0.55],
} as const;

type Palette = Readonly<{ ink: number; paper: number; shade: number }>;

const SNOW: Palette = { ink: 0x0f1b2d, paper: 0xffffff, shade: 0xe9eff7 };

const PINE: Palette = { ink: 0x1d5b36, paper: 0xe4f2e6, shade: 0xa9d1b2 };

const DRAFT: Palette = { ink: 0x9fb2cf, paper: 0xe9eff7, shade: 0xdbe4f0 };

const DRAFT_SNOW: Palette = {
  ink: 0xb8c8e2,
  paper: 0xf4f7fb,
  shade: 0xe3eaf3,
};

const STONE: Palette = { ink: 0x3a5a8c, paper: 0xdfe6ee, shade: 0xb4c1d2 };

const CAP = { mountain: 0.55, rock: 0.75, tree: 0.62, wobble: 4 } as const;

const NO_CAP = 1e6;

const withCap = (geometry: BufferGeometry, line: number): BufferGeometry => {
  const count = geometry.getAttribute("position").count;

  geometry.setAttribute(
    "capLine",
    new Float32BufferAttribute(new Float32Array(count).fill(line), 1)
  );

  return geometry;
};

const MAX_PIXEL_RATIO = 2;

const ATLAS_CELL = { height: 64, width: 40 } as const;

const ROCK_JITTER = 0.35;

const PEAK_JITTER = 0.18;

const glyphAtlas = (): CanvasTexture => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  canvas.width = ATLAS_CELL.width * SKIN.glyphs.length;
  canvas.height = ATLAS_CELL.height;

  if (context !== null) {
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.font = `600 ${ATLAS_CELL.height * 0.8}px ui-monospace, monospace`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    SKIN.glyphs.split("").forEach((glyph, index) => {
      context.fillText(
        glyph,
        ATLAS_CELL.width * (index + 0.5),
        ATLAS_CELL.height / 2 + 2
      );
    });
  }

  const texture = new CanvasTexture(canvas);

  texture.generateMipmaps = false;

  return texture;
};

const skinMaterial = (
  atlas: CanvasTexture,
  palette: Palette,
  glyph = 1,
  snow: Palette = SNOW,
  flat = -1
): ShaderMaterial =>
  new ShaderMaterial({
    fragmentShader: `
      uniform sampler2D atlas; uniform float count; uniform vec2 cell; uniform float wobble; uniform float fixedLight;
      uniform vec3 sun; uniform vec3 ink; uniform vec3 paper; uniform vec3 shade;
      uniform vec3 snowInk; uniform vec3 snowPaper; uniform vec3 snowShade;
      varying vec3 vWorld; varying vec3 vNormal; varying float vCap;
      void main() {
        vec3 n = normalize(vNormal);
        float light = fixedLight >= 0.0 ? fixedLight : clamp(0.1 + 0.9 * max(dot(n, sun), 0.0), 0.0, 1.0);
        vec3 a = abs(n);
        vec2 p = a.y > a.x && a.y > a.z ? vWorld.xz : (a.x > a.z ? vWorld.zy : vWorld.xy);
        vec2 f = fract(p / cell);
        float index = floor(clamp(1.0 - light, 0.0, 0.999) * count);
        float glyph = texture2D(atlas, vec2((index + f.x) / count, 1.0 - f.y)).r;
        float jag = wobble * sin(vWorld.x * 0.35) * sin(vWorld.z * 0.29);
        float snow = step(vCap, vWorld.y + jag);
        vec3 tone = mix(mix(paper, shade, 1.0 - light), ink, glyph);
        vec3 cap = mix(mix(snowPaper, snowShade, 1.0 - light), snowInk, glyph);
        gl_FragColor = vec4(mix(tone, cap, snow), 1.0);
      }`,
    uniforms: {
      atlas: { value: atlas },
      cell: { value: [SKIN.cell.width * glyph, SKIN.cell.height * glyph] },
      count: { value: SKIN.glyphs.length },
      ink: { value: new Color(palette.ink) },
      paper: { value: new Color(palette.paper) },
      shade: { value: new Color(palette.shade) },
      snowInk: { value: new Color(snow.ink) },
      snowPaper: { value: new Color(snow.paper) },
      snowShade: { value: new Color(snow.shade) },
      fixedLight: { value: flat },
      wobble: { value: CAP.wobble * glyph },
      sun: { value: new Vector3(...SKIN.sun).normalize() },
    },
    vertexShader: `
      attribute float capLine;
      varying vec3 vWorld; varying vec3 vNormal; varying float vCap;
      void main() {
        vCap = capLine;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
  });

const RIDGE_CAP = 0.5;

const ridgeGeometry = (ridge: Ridge): BufferGeometry => {
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its 2D outline class Shape
  const outline = new Shape();

  ridgeProfile(ridge).forEach(([x, y], index) => {
    if (index === 0) {
      outline.moveTo(x, y);
    } else {
      outline.lineTo(x, y);
    }
  });
  outline.closePath();

  return withCap(
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its flat outline mesh ShapeGeometry
    new ShapeGeometry(outline),
    ridge.height * RIDGE_CAP
  );
};

const kickerGeometry = (): BufferGeometry => {
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its 2D outline class Shape
  const profile = new Shape();
  const length = KICKER.ramp + KICKER.table;

  profile.moveTo(0, 0);
  profile.quadraticCurveTo(
    KICKER.ramp * 0.7,
    KICKER.height * 0.05,
    KICKER.ramp,
    KICKER.height
  );
  profile.lineTo(length, KICKER.height);
  profile.lineTo(length, 0);
  profile.lineTo(0, 0);

  const geometry = new ExtrudeGeometry(profile, {
    bevelEnabled: false,
    curveSegments: 10,
    depth: KICKER.width,
  });

  geometry.translate(-length, 0, -KICKER.width / 2);
  geometry.rotateY(-Math.PI / 2);

  return geometry;
};

const jitter = (
  geometry: BufferGeometry,
  seed: number,
  amount: number,
  keepBase: boolean
): BufferGeometry => {
  const flat = geometry.index === null ? geometry : geometry.toNonIndexed();
  const position = flat.getAttribute("position");

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);

    const key =
      Math.round(x * 1000) * 31 +
      Math.round(y * 1000) * 17 +
      Math.round(z * 1000);

    const push = 1 + (random(seed ^ key) - 0.5) * 2 * amount;
    const lift = keepBase && y <= 0 ? 1 : push;

    position.setXYZ(index, x * push, y * lift, z * push);
  }

  flat.computeVertexNormals();

  return flat;
};

const ROCK_CLUSTER = 3;

const rocks = (item: Scenery): ReadonlyArray<BufferGeometry> =>
  Array.from(
    { length: 1 + Math.floor(random(item.seed ^ 3) * ROCK_CLUSTER) },
    (_, index) => {
      const seed = item.seed ^ (index * 97 + 1);
      const scale = index === 0 ? 0.6 : 0.2 + random(seed) * 0.2;
      const angle = random(seed ^ 5) * Math.PI * 2;

      const reach =
        index === 0 ? 0 : item.size * (1.1 + random(seed ^ 9) * 0.6);

      const geometry = rockGeometry({
        ...item,
        height: item.height * scale,
        seed,
        size: item.size * scale,
      });

      geometry.translate(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);

      return geometry;
    }
  );

const rockGeometry = (item: Scenery): BufferGeometry => {
  const geometry = jitter(
    new IcosahedronGeometry(1, 0),
    item.seed,
    ROCK_JITTER,
    false
  );

  geometry.scale(
    item.size,
    item.height,
    item.size * (0.7 + random(item.seed) * 0.3)
  );
  geometry.translate(0, item.height * 0.45, 0);

  return withCap(geometry, item.height * 1.45 * CAP.rock);
};

const peak = (
  item: Scenery,
  radius: number,
  height: number,
  salt: number
): BufferGeometry => {
  const sides = 5 + Math.floor(random(item.seed ^ salt) * 3);
  const cone = new ConeGeometry(radius, height, sides, 2, true);

  cone.translate(0, height / 2, 0);

  return withCap(
    jitter(cone, item.seed ^ salt, PEAK_JITTER, true),
    height * CAP.mountain
  );
};

const SHOULDERS = [
  { angle: 0, height: 0.62, radius: 0.55, reach: 0.4, salt: 11 },
  { angle: Math.PI * 0.85, height: 0.45, radius: 0.5, reach: 0.45, salt: 17 },
] as const;

const mountain = (item: Scenery): ReadonlyArray<BufferGeometry> => {
  const turn = random(item.seed ^ 13) * Math.PI * 2;

  return [
    peak(item, item.size * 0.75, item.height, 7),
    ...SHOULDERS.map((shoulder) => {
      const part = peak(
        item,
        item.size * shoulder.radius,
        item.height * shoulder.height,
        shoulder.salt
      );

      part.translate(
        Math.cos(turn + shoulder.angle) * item.size * shoulder.reach,
        0,
        Math.sin(turn + shoulder.angle) * item.size * shoulder.reach
      );

      return part;
    }),
  ];
};

const TREE = {
  count: 4,
  inner: 0.5,
  points: 6,
  tiers: 3,
  trunk: 0.12,
} as const;

const star = (cone: ConeGeometry): ConeGeometry => {
  const position = cone.getAttribute("position");
  const step = Math.PI / TREE.points;

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const notch = Math.round(Math.atan2(z, x) / step) % 2 !== 0;

    if (notch && Math.hypot(x, z) > 0) {
      position.setXYZ(
        index,
        x * TREE.inner,
        position.getY(index),
        z * TREE.inner
      );
    }
  }

  return cone;
};

const tree = (
  seed: number,
  radius: number,
  height: number
): ReadonlyArray<BufferGeometry> => {
  const tiers = 2 + Math.floor(random(seed ^ 21) * (TREE.tiers - 1));

  const trunk = new CylinderGeometry(
    radius * TREE.trunk,
    radius * TREE.trunk,
    height * 0.3,
    5
  );

  trunk.translate(0, height * 0.15, 0);

  const tierHeight = (height * 0.85) / tiers + height * 0.12;
  const top = height * (0.2 + (0.75 * (tiers - 1)) / tiers) + tierHeight;

  return [
    trunk,
    ...Array.from({ length: tiers }, (_, tier) => {
      const t = tier / tiers;
      const tierRadius = radius * (1 - t * 0.55);

      const cone = star(
        new ConeGeometry(tierRadius, tierHeight, TREE.points * 2, 1, true)
      );

      cone.translate(
        0,
        height * 0.2 + (height * 0.75 * tier) / tiers + tierHeight / 2,
        0
      );

      return jitter(cone, seed ^ (tier * 31 + 7), PEAK_JITTER, false);
    }),
  ].map((part) => withCap(part, top * CAP.tree));
};

const grove = (item: Scenery): ReadonlyArray<BufferGeometry> =>
  Array.from(
    { length: 1 + Math.floor(random(item.seed ^ 19) * TREE.count) },
    (_, index) => {
      const seed = item.seed ^ (index * 131 + 3);

      const radius =
        item.size * (index === 0 ? 0.42 : 0.28 + random(seed) * 0.12);

      const height =
        item.height * (index === 0 ? 1 : 0.6 + random(seed ^ 1) * 0.3);

      const angle = random(seed ^ 2) * Math.PI * 2;

      const reach =
        index === 0 ? 0 : item.size * (0.5 + random(seed ^ 4) * 0.1);

      return tree(seed, radius, height).map((part) => {
        part.translate(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);

        return part;
      });
    }
  ).flat();

const BUILD = {
  mountain,
  rock: rocks,
  tree: grove,
} as const satisfies Record<
  SceneryKind,
  (item: Scenery) => ReadonlyArray<BufferGeometry>
>;

export const createTerrain = (pixelRatio: number): Terrain3D => {
  const atlas = glyphAtlas();
  const material = skinMaterial(atlas, SNOW);
  const pine = skinMaterial(atlas, PINE);
  const stone = skinMaterial(atlas, STONE);
  const scene = new Scene();
  const features = new Group();
  const backdrop = new Group();
  const camera = new PerspectiveCamera(60, 1, 1, 20_000);
  const skins = new Map<string, ShaderMaterial>();

  const skinFor = (
    palette: Palette,
    glyph: number,
    snow: Palette
  ): ShaderMaterial => {
    const key = `${palette.ink}:${glyph}:${snow.ink}`;
    const found = skins.get(key);

    if (found !== undefined) {
      return found;
    }

    const made = skinMaterial(atlas, palette, glyph, snow);

    skins.set(key, made);

    return made;
  };

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const size = { height: 0, width: 0 };

  renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, pixelRatio));
  renderer.setClearColor(0x000000, 0);
  scene.add(features, backdrop);

  const clear = (): void => {
    [features, backdrop].forEach((group) => {
      group.children.forEach((child) => {
        if (child instanceof Mesh) {
          child.geometry.dispose();
        }
      });
      group.clear();
    });
  };

  const add = (
    geometry: BufferGeometry,
    x: number,
    z: number,
    heading: number,
    skin: ShaderMaterial = material,
    into: Group = features
  ): void => {
    const mesh = new Mesh(geometry, skin);

    mesh.position.set(x, 0, z);
    mesh.rotation.y = heading;
    into.add(mesh);
  };

  const place = (
    kicker: Kicker | undefined,
    scenery: ReadonlyArray<Scenery>,
    far: ReadonlyArray<Backdrop>,
    ridges: ReadonlyArray<Ridge>
  ): void => {
    clear();

    ridges.forEach((ridge) => {
      const key = `ridge:${ridge.glyph}:${ridge.light}:${ridge.faint}`;
      const found = skins.get(key);

      const skin =
        found ??
        skinMaterial(
          atlas,
          ridge.faint ? DRAFT : STONE,
          ridge.glyph,
          ridge.faint ? DRAFT_SNOW : SNOW,
          ridge.light
        );

      skins.set(key, skin);
      add(ridgeGeometry(ridge), ridge.x, ridge.z, 0, skin, backdrop);
    });

    far.forEach((item) => {
      BUILD[item.kind](item).forEach((part) =>
        add(
          part,
          item.x,
          item.y,
          item.heading,
          item.tone === "draft"
            ? skinFor(DRAFT, item.glyph, DRAFT_SNOW)
            : skinFor(item.kind === "tree" ? PINE : STONE, item.glyph, SNOW),
          backdrop
        )
      );
    });

    if (kicker !== undefined) {
      add(
        withCap(kickerGeometry(), NO_CAP),
        kicker.x,
        kicker.lip,
        kicker.heading
      );
    }

    scenery.forEach((item) => {
      const parts = BUILD[item.kind](item);

      parts.forEach((part) =>
        add(
          part,
          item.x,
          item.y,
          item.heading,
          item.kind === "tree" ? pine : stone
        )
      );
    });
  };

  const draw = (view: TerrainView): void => {
    const { viewport } = view;
    const eye = viewport.height * TERRAIN_CAMERA.height;
    const pose = terrainPose(viewport, view, view.tilt);

    if (viewport.width !== size.width || viewport.height !== size.height) {
      size.width = viewport.width;
      size.height = viewport.height;
      renderer.setSize(viewport.width, viewport.height, false);
    }

    camera.fov = (2 * Math.atan(viewport.height / 2 / eye) * 180) / Math.PI;
    camera.aspect = viewport.width / viewport.height;
    camera.position.set(...pose.position);
    camera.up.set(...pose.up).normalize();
    camera.lookAt(...pose.target);
    camera.updateProjectionMatrix();
    backdrop.visible = view.tilt < 1;
    renderer.render(scene, camera);
  };

  const dispose = (): void => {
    clear();
    material.dispose();
    pine.dispose();
    stone.dispose();
    skins.forEach((skin) => skin.dispose());
    atlas.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return { canvas: renderer.domElement, dispose, draw, place };
};
