import {
  DirectionalLight,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  WireframeGeometry,
} from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { DropIn, Viewport } from "./drop-in.ts";
import {
  HERO_CAMERA,
  type Part,
  PARTS,
  RIG,
  TOP_CAMERA,
  XRAY_LINE,
} from "./skier-view.ts";

export type SkierFrame = DropIn & Readonly<{ viewport: Viewport }>;

export type Skier3D = Readonly<{
  canvas: HTMLCanvasElement;
  draw: (frame: SkierFrame) => void;
  dispose: () => void;
}>;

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

type Layers = Readonly<{ solid: MeshStandardMaterial; xray: LineMaterial }>;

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
  rig.arms.forEach((arm) => {
    arm.rotation.x = frame.pose.arms;
  });
  rig.pivot.rotation.z = frame.roll;
  rig.root.rotation.y = frame.yaw;
};

const layer = (): Layers => ({
  solid: new MeshStandardMaterial({
    flatShading: true,
    roughness: SOLID.roughness,
    transparent: true,
    vertexColors: true,
  }),
  xray: new LineMaterial({
    color: XRAY_LINE,
    linewidth: 1,
    transparent: true,
    worldUnits: false,
  }),
});

const layersFor = (): Readonly<Record<Part, Layers>> => ({
  ArmL: layer(),
  Boots: layer(),
  PoleL: layer(),
  Shins: layer(),
  SkiL: layer(),
  Thighs: layer(),
  Torso: layer(),
});

const FRONT = new Vector3(...HERO_CAMERA.position);

const ABOVE = new Vector3(...TOP_CAMERA.position);

const UP_FRONT = new Vector3(...HERO_CAMERA.up);

const UP_ABOVE = new Vector3(...TOP_CAMERA.up);

const TARGET = new Vector3(...HERO_CAMERA.target);

const build = (gltf: GLTF, pixelRatio: number): Skier3D => {
  const layers = layersFor();
  const disposables: Array<{ dispose: () => void }> = [];

  const part = (name: Part): Object3D => {
    const node = gltf.scene.getObjectByName(name);

    if (!(node instanceof Mesh)) {
      throw new Error(`skier.glb has no mesh named ${name}`);
    }

    const wireframe = new WireframeGeometry(node.geometry);
    const lines = new LineSegmentsGeometry().fromWireframeGeometry(wireframe);
    const holder = new Group();

    wireframe.dispose();
    disposables.push(lines, node.geometry);
    holder.add(
      new Mesh(node.geometry, layers[name].solid),
      new LineSegments2(lines, layers[name].xray)
    );

    return holder;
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
    PARTS.forEach((name) => {
      const fade = frame.fade[name];
      const { solid, xray } = layers[name];

      solid.visible = fade > 0;
      solid.opacity = fade;
      xray.visible = fade < 1;
      xray.opacity = 1 - fade;
      xray.resolution.set(view, view);
    });
    camera.position.lerpVectors(FRONT, ABOVE, frame.camera);
    camera.up.lerpVectors(UP_FRONT, UP_ABOVE, frame.camera).normalize();
    camera.lookAt(TARGET);
    renderer.render(scene, camera);
  };

  const dispose = (): void => {
    disposables.forEach((item) => item.dispose());
    PARTS.forEach((name) => {
      const materials: ReadonlyArray<Material> = [
        layers[name].solid,
        layers[name].xray,
      ];

      materials.forEach((material) => material.dispose());
    });
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return { canvas: renderer.domElement, dispose, draw };
};

export const loadSkier = (url: string, pixelRatio: number): Promise<Skier3D> =>
  new GLTFLoader().loadAsync(url).then((gltf) => build(gltf, pixelRatio));
