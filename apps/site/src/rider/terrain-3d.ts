import {
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import type { Viewport } from "./drop-in.ts";
import {
  KICKER,
  grow,
  type Kicker,
  random,
  type Scenery,
  type SceneryKind,
  TERRAIN_CAMERA,
} from "./features.ts";
import { type Backdrop, terrainPose } from "./horizon.ts";
import { ATLAS, terrainFragment, terrainVertex } from "./terrain-shader.ts";

export type TerrainView = Readonly<{
  viewport: Viewport;
  x: number;
  z: number;
  tilt: number;
  rider: Readonly<{ x: number; y: number; wake: number }>;
}>;

export type Terrain3D = Readonly<{
  canvas: HTMLCanvasElement;
  place: (
    kickers: ReadonlyArray<Kicker>,
    scenery: ReadonlyArray<Scenery>,
    backdrop: ReadonlyArray<Backdrop>,
    growUntil: number
  ) => void;
  draw: (view: TerrainView) => void;
  breeze: (elapsed: number, drawPending: boolean) => void;
  dispose: () => void;
}>;

const SKIN = {
  cell: { height: 7, width: 4.5 },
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

const glyphAtlas = (): CanvasTexture => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  canvas.width = ATLAS_CELL.width * ATLAS.length;
  canvas.height = ATLAS_CELL.height;

  if (context !== null) {
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.font = `600 ${ATLAS_CELL.height * 0.8}px ui-monospace, monospace`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    ATLAS.split("").forEach((glyph, index) => {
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
  weather: Readonly<{ wind: { value: number }; rider: { value: Vector3 } }>,
  palette: Palette,
  glyph = 1,
  snow: Palette = SNOW
): ShaderMaterial =>
  new ShaderMaterial({
    fragmentShader: terrainFragment,
    uniforms: {
      atlas: { value: atlas },
      cell: { value: [SKIN.cell.width * glyph, SKIN.cell.height * glyph] },
      distant: { value: palette === DRAFT },
      needles: { value: palette === PINE },
      powder: { value: palette === SNOW },
      ...weather,
      ink: { value: new Color(palette.ink) },
      paper: { value: new Color(palette.paper) },
      shade: { value: new Color(palette.shade) },
      snowInk: { value: new Color(snow.ink) },
      snowPaper: { value: new Color(snow.paper) },
      snowShade: { value: new Color(snow.shade) },
      wobble: { value: CAP.wobble * glyph },
      sun: { value: new Vector3(...SKIN.sun).normalize() },
    },
    vertexShader: terrainVertex,
  });

const facets = (points: number[], faces: number[]): BufferGeometry => {
  const mesh = new BufferGeometry();

  mesh.setAttribute("position", new Float32BufferAttribute(points, 3));
  mesh.setIndex(faces);

  const flat = mesh.toNonIndexed();

  flat.computeVertexNormals();

  return flat;
};

const kickerGeometry = (): BufferGeometry => {
  const points: number[] = [];
  const faces: number[] = [];
  const rampSteps = 10;
  const across = 12;

  for (let row = 0; row <= rampSteps + 1; row += 1) {
    const t = Math.min(row / rampSteps, 1);
    const z = row > rampSteps ? 0 : (t - 1) * KICKER.ramp - KICKER.table;

    for (let column = 0; column <= across; column += 1) {
      const u = (2 * column) / across - 1;
      const edge = Math.max(0, Math.abs(u) * 2 - 1);
      const drift = (random(row * 71 + column) - 0.5) * edge;
      const x = u * KICKER.width * (0.49 - 0.025 * t + drift * 0.02);
      const y = KICKER.height * t ** 2 * (1 - edge ** 2) * (1 + drift * 0.14);
      const here = points.length / 3;
      const previous = here - across - 1;

      points.push(x, y, z);

      if (row > 0 && column > 0) {
        faces.push(previous - 1, here - 1, here, previous - 1, here, previous);
      }
    }
  }

  const lip = points.length / 3 - across - 1;
  const foot = points.length / 3;

  points.push(0, 0, 0);

  for (let i = 0; i < across; i += 1) {
    faces.push(foot, lip + i + 1, lip + i);
  }

  return facets(points, faces);
};

const outcrop = (
  sides: number,
  levels: number,
  summit: Vector3,
  vertex: (row: number, side: number, angle: number) => Vector3
): BufferGeometry => {
  const points: number[] = [];
  const faces: number[] = [];
  const top = levels * sides;

  for (let row = 0; row < levels; row += 1) {
    for (let side = 0; side < sides; side += 1) {
      const point = vertex(row, side, (side * 2 * Math.PI) / sides);
      const start = row * sides + side;
      const next = row * sides + ((side + 1) % sides);

      points.push(point.x, point.y, point.z);

      if (row === levels - 1) {
        faces.push(start, top, next);
      } else {
        faces.push(
          start,
          start + sides,
          next + sides,
          start,
          next + sides,
          next
        );
      }
    }
  }

  points.push(summit.x, summit.y, summit.z);

  return facets(points, faces);
};

const STRATA = [
  [0, 0.87],
  [0.31, 1],
  [0.63, 0.93],
  [0.86, 0.72],
  [0.96, 0.49],
] as const;

const rocks = (item: Scenery): ReadonlyArray<BufferGeometry> =>
  Array.from(
    { length: 4 + Math.floor(random(item.seed ^ 3) * 3) },
    (_, index) => {
      const seed = item.seed ^ (index * 97 + 1);

      const scale =
        index === 0 ? 0.65 : 0.43 - index * 0.06 + random(seed) * 0.04;

      const angle = index * 2.4 + random(seed ^ 5) * 0.7;

      const reach =
        index === 0 ? 0 : item.size * (0.95 - scale - random(seed ^ 9) * 0.09);

      const geometry = rockGeometry(
        item.size * scale,
        (item.height * scale) / 0.65,
        seed
      );

      geometry.translate(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);

      return geometry;
    }
  );

const rockGeometry = (
  radius: number,
  height: number,
  seed: number
): BufferGeometry => {
  const summit = new Vector3(radius * 0.13, height, 0);

  const geometry = outcrop(11, STRATA.length, summit, (row, side, angle) => {
    const [y, width] = STRATA[row] ?? STRATA[0];

    const reach =
      radius *
      width *
      (0.72 +
        0.3 * random(seed + side) +
        0.08 * random(seed + side + row * 19));

    const fracture = (random(seed + 41 * side + row) - 0.5) * 0.24;

    return new Vector3(
      Math.cos(angle) * reach + summit.x * y,
      height * (y + Math.min(y, width, (1 - y) * 6) * fracture),
      Math.sin(angle) * reach * 0.8
    );
  });

  return withCap(geometry, height * CAP.rock);
};

const peak = (
  item: Scenery,
  radius: number,
  height: number,
  salt: number
): BufferGeometry => {
  const seed = item.seed ^ salt;
  const sides = 4 * (7 + Math.floor(random(seed) * 4));
  const levels = 9;

  const summit = new Vector3(
    radius * (random(seed ^ 31) - 0.5) * 0.36,
    height,
    radius * (random(seed ^ 23) - 0.5) * 0.36
  );

  const geometry = outcrop(sides, levels, summit, (row, side, angle) => {
    const t = row / levels;
    const noise = random(seed + side * 97 + row * 137) - 0.5;
    const ridge = Math.cos((side * Math.PI) / 2);

    const gully =
      0.74 + ridge * 0.14 + random(seed + side) * 0.08 + noise * 0.08;

    const reach = radius * (1 - t) ** 1.16 * gully;
    const bend = angle + t * (random(seed ^ 47) - 0.5) * 0.55 + noise * 0.08;

    return new Vector3(
      summit.x * t + Math.cos(bend) * reach,
      height * (t + (row === 0 ? 0 : noise * 0.085)),
      summit.z * t + Math.sin(bend) * reach
    );
  });

  return withCap(geometry, height * CAP.mountain);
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

const pineTemplate = (): BufferGeometry => {
  const trunk = new CylinderGeometry(0.7, 2.1, 69, 7).toNonIndexed();
  const parts = [trunk.translate(0, 34.5, 0)];
  const up = new Vector3(0, 1, 0);
  const cone = new ConeGeometry(1, 1, 6).toNonIndexed().translate(0, 0.5, 0);

  for (let tier = 0; tier < 9; tier += 1) {
    const span = 22 - tier * 2.15;

    for (let branch = 0; branch < 8; branch += 1) {
      const seed = tier * 71 + branch;
      const angle = (branch * Math.PI) / 4 + tier * 2.4;
      const y = 21 + tier * 6.2 + random(seed + 384) * 3;

      for (let twig = -1; twig <= 1; twig += 1) {
        const turn = angle + twig * 0.25;
        const length = span * (1 + random(seed) * 0.23 - Math.abs(twig) * 0.24);

        const axis = new Vector3(
          Math.cos(turn) * length,
          -length * 0.38 - 2,
          Math.sin(turn) * length
        );

        const sprig = cone.clone();

        sprig.scale(2 + span * 0.13, axis.length(), 1.3 + span * 0.12);
        sprig.applyQuaternion(
          new Quaternion().setFromUnitVectors(up, axis.normalize())
        );
        parts.push(sprig.translate(0, y, 0));
      }
    }
  }

  const pine = mergeGeometries(parts);

  pine.deleteAttribute("uv");
  pine.computeVertexNormals();

  return pine.scale(1 / 27.1, 1 / 76, 1 / 27.1);
};

const PINE_TEMPLATE = pineTemplate();

const tree = (
  seed: number,
  radius: number,
  height: number
): ReadonlyArray<BufferGeometry> => {
  const pine = PINE_TEMPLATE.clone();

  pine.scale(radius, height, radius * (0.88 + random(seed) * 0.12));
  pine.rotateY(random(seed ^ 21) * 2 * Math.PI);

  return [withCap(pine, height * CAP.tree)];
};

const grove = (item: Scenery): ReadonlyArray<BufferGeometry> =>
  Array.from(
    { length: 1 + Math.floor(random(item.seed ^ 19) * 4) },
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
  const weather = { wind: { value: 0 }, rider: { value: new Vector3() } };
  const material = skinMaterial(atlas, weather, SNOW);
  const pine = skinMaterial(atlas, weather, PINE);
  const stone = skinMaterial(atlas, weather, STONE);
  const scene = new Scene();
  const features = new Group();
  const rising = new Group();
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

    const made = skinMaterial(atlas, weather, palette, glyph * 1.5, snow);

    skins.set(key, made);

    return made;
  };

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const size = { height: 0, width: 0 };

  renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, pixelRatio));
  renderer.setClearColor(0x000000, 0);
  scene.add(features, rising, backdrop);

  const clear = (): void => {
    [features, rising, backdrop].forEach((group) => {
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
    kickers: ReadonlyArray<Kicker>,
    scenery: ReadonlyArray<Scenery>,
    far: ReadonlyArray<Backdrop>,
    growUntil: number
  ): void => {
    clear();

    far.forEach((item) => {
      BUILD[item.kind](item).forEach((part) =>
        add(
          part,
          item.x,
          item.y,
          item.heading,
          skinFor(DRAFT, item.glyph, DRAFT_SNOW),
          backdrop
        )
      );
    });

    kickers.forEach((kicker) => {
      add(
        withCap(kickerGeometry(), NO_CAP),
        kicker.x,
        kicker.lip,
        kicker.heading
      );
    });

    scenery.forEach((item) => {
      const parts = BUILD[item.kind](item);

      parts.forEach((part) =>
        add(
          part,
          item.x,
          item.y,
          item.heading,
          item.kind === "tree" ? pine : stone,
          item.y < growUntil ? rising : features
        )
      );
    });
  };

  const breeze = (elapsed: number, drawPending: boolean): void => {
    weather.wind.value += elapsed * 0.00165;

    if (!drawPending) {
      renderer.render(scene, camera);
    }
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

    weather.rider.value.set(view.rider.x, view.rider.y, view.rider.wake);
    camera.fov = (2 * Math.atan(viewport.height / 2 / eye) * 180) / Math.PI;
    camera.aspect = viewport.width / viewport.height;
    camera.position.set(...pose.position);
    camera.up.set(...pose.up).normalize();
    camera.lookAt(...pose.target);
    camera.updateProjectionMatrix();
    backdrop.visible = view.tilt < 1;

    const height = grow(view.tilt);

    rising.visible = height > 0;
    rising.children.forEach((child) => {
      child.scale.setScalar(Math.max(height, 1e-3));
    });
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

  return { breeze, canvas: renderer.domElement, dispose, draw, place };
};
