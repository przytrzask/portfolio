import {
  AmbientLight,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshNormalMaterial,
  MeshStandardMaterial,
  type Object3D,
  CanvasTexture,
  Color,
  ShaderMaterial,
  PerspectiveCamera,
  Scene,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its 2D outline class Shape
  Shape,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { Pixels } from "./ascii.ts";
import type { DropIn, Point, Viewport } from "./drop-in.ts";
import { CELL, type Grid, KICKER, KICKER_CAMERA } from "./features.ts";
import { HERO_CAMERA, type Part, RIG, TOP_CAMERA } from "./skier-view.ts";

export type SkierFrame = DropIn & Readonly<{ viewport: Viewport }>;

export type KickerFrame = Readonly<{
  grid: Grid;
  lip: Point;
  heading: number;
  viewport: Viewport;
}>;

export type Picture = Readonly<{
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}>;

export type Skier3D = Readonly<{
  canvas: HTMLCanvasElement;
  draw: (frame: SkierFrame) => void;
  drawKicker: (frame: KickerFrame) => Pixels;
  drawKickerSkin: (frame: KickerFrame) => Picture;
  dispose: () => void;
}>;

const KICKER_LIGHT = {
  ambient: 0.35,
  sun: { intensity: 2.4, position: [-0.5, 1, -0.9] },
} as const;

const kickerGeometry = (): ExtrudeGeometry => {
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js calls its 2D outline class Shape
  const profile = new Shape();

  profile.moveTo(0, 0);
  profile.quadraticCurveTo(
    KICKER.ramp * 0.7,
    KICKER.height * 0.05,
    KICKER.ramp,
    KICKER.height
  );
  profile.lineTo(KICKER.ramp + KICKER.table, KICKER.height);
  profile.lineTo(KICKER.ramp + KICKER.table, 0);
  profile.lineTo(0, 0);

  const geometry = new ExtrudeGeometry(profile, {
    bevelEnabled: false,
    curveSegments: 10,
    depth: KICKER.width,
  });

  geometry.translate(-(KICKER.ramp + KICKER.table), 0, -KICKER.width / 2);
  geometry.rotateY(-Math.PI / 2);

  return geometry;
};

const SKIN = {
  glyphs: ".:-=+*#%@",
  cell: { height: 11, width: 7 },
  ink: 0x0f1b2d,
  paper: 0xffffff,
  shade: 0xe9eff7,
} as const;

const glyphAtlas = (): CanvasTexture => {
  const cell = { height: 64, width: 40 };
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  canvas.width = cell.width * SKIN.glyphs.length;
  canvas.height = cell.height;

  if (context !== null) {
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.font = `600 ${cell.height * 0.8}px ui-monospace, monospace`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    SKIN.glyphs.split("").forEach((glyph, index) => {
      context.fillText(glyph, cell.width * (index + 0.5), cell.height / 2 + 2);
    });
  }

  const texture = new CanvasTexture(canvas);

  texture.generateMipmaps = false;

  return texture;
};

const skinMaterial = (atlas: CanvasTexture): ShaderMaterial =>
  new ShaderMaterial({
    fragmentShader: `
      uniform sampler2D atlas; uniform float count; uniform vec2 cell;
      uniform vec3 sun; uniform vec3 ink; uniform vec3 paper; uniform vec3 shade;
      varying vec3 vWorld; varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        float light = clamp(0.2 + 0.8 * max(dot(n, sun), 0.0), 0.0, 1.0);
        vec3 a = abs(n);
        vec2 p = a.y > a.x && a.y > a.z ? vWorld.xz : (a.x > a.z ? vWorld.zy : vWorld.xy);
        vec2 f = fract(p / cell);
        float index = floor(clamp(1.0 - light, 0.0, 0.999) * count);
        float glyph = texture2D(atlas, vec2((index + f.x) / count, 1.0 - f.y)).r;
        gl_FragColor = vec4(mix(mix(paper, shade, 1.0 - light), ink, glyph), 1.0);
      }`,
    uniforms: {
      atlas: { value: atlas },
      cell: { value: [SKIN.cell.width, SKIN.cell.height] },
      count: { value: SKIN.glyphs.length },
      ink: { value: new Color(SKIN.ink) },
      paper: { value: new Color(SKIN.paper) },
      shade: { value: new Color(SKIN.shade) },
      sun: {
        value: new Vector3(...KICKER_LIGHT.sun.position).normalize(),
      },
    },
    vertexShader: `
      varying vec3 vWorld; varying vec3 vNormal;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
  });

type KickerScene = Readonly<{
  draw: (renderer: WebGLRenderer, frame: KickerFrame) => Pixels;
  drawSkin: (
    renderer: WebGLRenderer,
    frame: KickerFrame,
    scale: number
  ) => Picture;
  dispose: () => void;
}>;

const kickerScene = (): KickerScene => {
  const geometry = kickerGeometry();
  const shaded = new MeshStandardMaterial({ flatShading: true, roughness: 1 });
  const normals = new MeshNormalMaterial({ flatShading: true });
  const atlas = glyphAtlas();
  const skin = skinMaterial(atlas);

  const mesh = new Mesh<
    ExtrudeGeometry,
    MeshStandardMaterial | MeshNormalMaterial | ShaderMaterial
  >(geometry, shaded);

  const scene = new Scene();
  const sun = new DirectionalLight(0xffffff, KICKER_LIGHT.sun.intensity);
  const camera = new PerspectiveCamera(60, 1, 1, 10000);
  const target = new WebGLRenderTarget(1, 1);
  const skinTarget = new WebGLRenderTarget(1, 1);

  sun.position.set(...KICKER_LIGHT.sun.position);
  scene.add(new AmbientLight(0xffffff, KICKER_LIGHT.ambient), sun, mesh);

  const pass = (
    renderer: WebGLRenderer,
    grid: Grid,
    material: MeshStandardMaterial | MeshNormalMaterial
  ): Uint8Array => {
    const data = new Uint8Array(grid.cols * grid.rows * 4);

    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, grid.cols, grid.rows, data);

    return data;
  };

  const aim = (frame: KickerFrame): void => {
    const { grid, viewport } = frame;
    const eye = viewport.height * KICKER_CAMERA.height;

    mesh.position.set(frame.lip.x, 0, frame.lip.y);
    mesh.rotation.y = frame.heading;
    camera.fov = (2 * Math.atan(viewport.height / 2 / eye) * 180) / Math.PI;
    camera.aspect = viewport.width / viewport.height;
    camera.position.set(viewport.width / 2, eye, viewport.height / 2);
    camera.up.set(0, 0, -1);
    camera.lookAt(viewport.width / 2, 0, viewport.height / 2);
    camera.setViewOffset(
      viewport.width,
      viewport.height,
      grid.left,
      grid.top,
      grid.cols * CELL.width,
      grid.rows * CELL.height
    );
  };

  const drawSkin = (
    renderer: WebGLRenderer,
    frame: KickerFrame,
    scale: number
  ): Picture => {
    const width = Math.round(frame.grid.cols * CELL.width * scale);
    const height = Math.round(frame.grid.rows * CELL.height * scale);
    const data = new Uint8Array(width * height * 4);
    const flipped = new Uint8ClampedArray(width * height * 4);
    const row = width * 4;

    aim(frame);
    skinTarget.setSize(width, height);
    mesh.material = skin;
    renderer.setRenderTarget(skinTarget);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(skinTarget, 0, 0, width, height, data);
    renderer.setRenderTarget(null);

    for (let y = 0; y < height; y += 1) {
      flipped.set(
        data.subarray((height - 1 - y) * row, (height - y) * row),
        y * row
      );
    }

    return { data: flipped, height, width };
  };

  const draw = (renderer: WebGLRenderer, frame: KickerFrame): Pixels => {
    const { grid } = frame;

    aim(frame);
    target.setSize(grid.cols, grid.rows);

    const color = pass(renderer, grid, shaded);
    const normal = pass(renderer, grid, normals);

    renderer.setRenderTarget(null);

    return { color, cols: grid.cols, normal, rows: grid.rows };
  };

  return {
    dispose: () => {
      geometry.dispose();
      shaded.dispose();
      normals.dispose();
      target.dispose();
      skinTarget.dispose();
      skin.dispose();
      atlas.dispose();
    },
    draw,
    drawSkin,
  };
};

const LIGHT = {
  hemisphere: { ground: 0xb8c8e2, intensity: 1.6, sky: 0xffffff },
  sun: { intensity: 2.2, position: [3, 6, 4] },
} as const;

const SOLID = { roughness: 0.7 } as const;

const MAX_PIXEL_RATIO = 2;

const CLEAR_PAD = 2;

const VIEW_MARGIN = 1.75;

const VIEW_FOV =
  (2 *
    Math.atan(VIEW_MARGIN * Math.tan((HERO_CAMERA.fov * Math.PI) / 360)) *
    180) /
  Math.PI;

type Rig = Readonly<{
  root: Group;
  pivot: Group;
  shins: Group;
  thighs: Group;
  hip: Group;
  arms: ReadonlyArray<Group>;
}>;

const group = (x = 0, y = 0, z = 0): Group => {
  const node = new Group();

  node.position.set(x, y, z);

  return node;
};

const buildRig = (part: (name: Part) => Object3D): Rig => {
  const root = group();
  const pivot = group(0, RIG.pivotY, 0);
  const inner = group(0, -RIG.pivotY, 0);
  const skis = group();
  const shins = group(0, RIG.ankleY, 0);
  const thighs = group(0, RIG.kneeY - RIG.ankleY, 0);
  const hip = group(0, RIG.hipY - RIG.kneeY, 0);

  for (const x of [-RIG.skiX, RIG.skiX]) {
    const ski = part("SkiL");

    ski.position.set(x, RIG.ski.y, RIG.ski.z);
    skis.add(ski);
  }

  const arms = [-RIG.armX, RIG.armX].map((x) => {
    const arm = group(x, RIG.shoulderY, 0);
    const pole = part("PoleL");

    pole.position.set(...RIG.pole.position);
    pole.rotation.set(...RIG.pole.rotation);
    arm.add(part("ArmL"), pole);

    return arm;
  });

  hip.add(part("Torso"), ...arms);
  thighs.add(part("Thighs"), hip);
  shins.add(part("Shins"), thighs);
  inner.add(skis, part("Boots"), shins);
  pivot.add(inner);
  root.add(pivot);

  return { arms, hip, pivot, root, shins, thighs };
};

const poseRig = (rig: Rig, frame: SkierFrame): void => {
  rig.shins.rotation.x = RIG.perCrouch.shin * frame.pose.crouch;
  rig.thighs.rotation.x = RIG.perCrouch.thigh * frame.pose.crouch;
  rig.hip.rotation.x = RIG.perCrouch.hip * frame.pose.crouch + frame.pose.lean;
  rig.hip.rotation.y = frame.twist;
  rig.arms.forEach((arm) => {
    arm.rotation.x = frame.pose.arms;
  });
  rig.pivot.rotation.z = frame.roll;
  rig.root.rotation.y = frame.yaw;
};

const FRONT = new Vector3(...HERO_CAMERA.position);

const ABOVE = new Vector3(...TOP_CAMERA.position);

const UP_FRONT = new Vector3(...HERO_CAMERA.up);

const UP_ABOVE = new Vector3(...TOP_CAMERA.up);

const TARGET = new Vector3(...HERO_CAMERA.target);

const build = (gltf: GLTF, pixelRatio: number): Skier3D => {
  const material = new MeshStandardMaterial({
    flatShading: true,
    roughness: SOLID.roughness,
    vertexColors: true,
  });

  const disposables: Array<{ dispose: () => void }> = [material];

  const part = (name: Part): Object3D => {
    const node = gltf.scene.getObjectByName(name);

    if (!(node instanceof Mesh)) {
      throw new Error(`skier.glb has no mesh named ${name}`);
    }

    disposables.push(node.geometry);

    return new Mesh(node.geometry, material);
  };

  const rig = buildRig(part);
  const scene = new Scene();
  const sun = new DirectionalLight(0xffffff, LIGHT.sun.intensity);

  const camera = new PerspectiveCamera(
    VIEW_FOV,
    1,
    HERO_CAMERA.near,
    HERO_CAMERA.far
  );

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });

  sun.position.set(...LIGHT.sun.position);
  scene.add(
    new HemisphereLight(
      LIGHT.hemisphere.sky,
      LIGHT.hemisphere.ground,
      LIGHT.hemisphere.intensity
    ),
    sun,
    rig.root
  );
  renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, pixelRatio));
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);

  const size = { height: 0, width: 0 };

  const resize = (viewport: Viewport): boolean => {
    if (viewport.width === size.width && viewport.height === size.height) {
      return false;
    }

    size.width = viewport.width;
    size.height = viewport.height;
    renderer.setSize(viewport.width, viewport.height, false);

    return true;
  };

  const drawn = { bottom: 0, left: 0, view: 0 };

  const clearDrawn = (): void => {
    if (drawn.view > 0) {
      renderer.setScissor(
        drawn.left - CLEAR_PAD,
        drawn.bottom - CLEAR_PAD,
        drawn.view + CLEAR_PAD * 2,
        drawn.view + CLEAR_PAD * 2
      );
      renderer.clear();
    }
  };

  const draw = (frame: SkierFrame): void => {
    const { box, viewport } = frame;
    const view = box.size * VIEW_MARGIN;
    const left = box.x - view / 2;
    const bottom = viewport.height - (box.y + view / 2);

    if (!resize(viewport)) {
      clearDrawn();
    }

    drawn.bottom = bottom;
    drawn.left = left;
    drawn.view = view;
    renderer.setViewport(left, bottom, view, view);
    renderer.setScissor(left, bottom, view, view);
    poseRig(rig, frame);
    camera.position.lerpVectors(FRONT, ABOVE, frame.camera);
    camera.up.lerpVectors(UP_FRONT, UP_ABOVE, frame.camera).normalize();
    camera.lookAt(TARGET);
    renderer.render(scene, camera);
  };

  const kicker = kickerScene();

  const drawKicker = (frame: KickerFrame): Pixels =>
    kicker.draw(renderer, frame);

  const drawKickerSkin = (frame: KickerFrame): Picture =>
    kicker.drawSkin(renderer, frame, renderer.getPixelRatio());

  const dispose = (): void => {
    kicker.dispose();
    disposables.forEach((item) => item.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return {
    canvas: renderer.domElement,
    dispose,
    draw,
    drawKicker,
    drawKickerSkin,
  };
};

export const loadSkier = (url: string, pixelRatio: number): Promise<Skier3D> =>
  new GLTFLoader().loadAsync(url).then((gltf) => build(gltf, pixelRatio));
