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

export type Skier3D = Readonly<{
  canvas: HTMLCanvasElement;
  draw: (frame: SkierFrame) => void;
  drawKicker: (frame: KickerFrame) => Pixels;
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

type KickerScene = Readonly<{
  draw: (renderer: WebGLRenderer, frame: KickerFrame) => Pixels;
  dispose: () => void;
}>;

const kickerScene = (): KickerScene => {
  const geometry = kickerGeometry();
  const shaded = new MeshStandardMaterial({ flatShading: true, roughness: 1 });
  const normals = new MeshNormalMaterial({ flatShading: true });

  const mesh = new Mesh<
    ExtrudeGeometry,
    MeshStandardMaterial | MeshNormalMaterial
  >(geometry, shaded);

  const scene = new Scene();
  const sun = new DirectionalLight(0xffffff, KICKER_LIGHT.sun.intensity);
  const camera = new PerspectiveCamera(60, 1, 1, 10000);
  const target = new WebGLRenderTarget(1, 1);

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

  const draw = (renderer: WebGLRenderer, frame: KickerFrame): Pixels => {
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
    },
    draw,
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

  const dispose = (): void => {
    kicker.dispose();
    disposables.forEach((item) => item.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return { canvas: renderer.domElement, dispose, draw, drawKicker };
};

export const loadSkier = (url: string, pixelRatio: number): Promise<Skier3D> =>
  new GLTFLoader().loadAsync(url).then((gltf) => build(gltf, pixelRatio));
