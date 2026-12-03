import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { DropIn, Viewport } from "./drop-in.ts";
import { HERO_CAMERA, type Part, RIG, TOP_CAMERA } from "./skier-view.ts";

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

type Rig = Readonly<{
  root: Group;
  bank: Group;
  pivot: Group;
  inner: Group;
  skis: Group;
  shins: Group;
  thighs: Group;
  hip: Group;
  arms: ReadonlyArray<Group>;
  poles: ReadonlyArray<Group>;
}>;

const group = (x = 0, y = 0, z = 0): Group => {
  const node = new Group();

  node.position.set(x, y, z);

  return node;
};

const POLE_HALF = 0.53;

const [, POLE_Y, POLE_Z] = RIG.pole.position;

const POLE_REST = RIG.pole.rotation[0];

const GRIP = {
  y: POLE_Y + POLE_HALF * Math.cos(POLE_REST),
  z: POLE_Z + POLE_HALF * Math.sin(POLE_REST),
} as const;

const ANGULATION = { hip: 0.45, shin: -0.35, thigh: 0.1 } as const;

const BANK_LIFT = 0.08;

const FOLD_CENTER = 0.45;

const buildRig = (part: (name: Part) => Object3D): Rig => {
  const root = group();
  const bank = group();
  const pivot = group(0, RIG.pivotY, 0);
  const inner = group(0, -RIG.pivotY, 0);
  const skis = group(0, RIG.ankleY, 0);
  const feet = group(0, -RIG.ankleY, 0);
  const shins = group(0, RIG.ankleY, 0);
  const thighs = group(0, RIG.kneeY - RIG.ankleY, 0);
  const hip = group(0, RIG.hipY - RIG.kneeY, 0);

  for (const x of [-RIG.skiX, RIG.skiX]) {
    const ski = part("SkiL");

    ski.position.set(x, RIG.ski.y, RIG.ski.z);
    feet.add(ski);
  }

  feet.add(part("Boots"));
  skis.add(feet);

  const poles = [-RIG.armX, RIG.armX].map(() => {
    const grip = group(0, GRIP.y, GRIP.z);
    const pole = part("PoleL");

    pole.position.set(0, -POLE_HALF, 0);
    grip.add(pole);

    return grip;
  });

  const arms = [-RIG.armX, RIG.armX].map((x, index) => {
    const arm = group(x, RIG.shoulderY, 0);

    arm.add(part("ArmL"), ...poles.slice(index, index + 1));

    return arm;
  });

  hip.add(part("Torso"), ...arms);
  thighs.add(part("Thighs"), hip);
  shins.add(part("Shins"), thighs);
  inner.add(skis, shins);
  pivot.add(inner);
  bank.add(pivot);
  root.add(bank);

  return { arms, bank, hip, inner, pivot, poles, root, shins, skis, thighs };
};

const mix = (from: number, to: number, t: number): number =>
  from + (to - from) * t;

const poseRig = (rig: Rig, frame: SkierFrame): void => {
  const { crouch, fold, legs, lean, skis } = frame.pose;
  const shin = RIG.perCrouch.shin * crouch;
  const thigh = RIG.perCrouch.thigh * crouch;
  const hip = RIG.perCrouch.hip * crouch + lean;
  const center = mix(RIG.pivotY, FOLD_CENTER, fold);

  rig.shins.rotation.set(
    mix(shin, legs.shin, fold),
    0,
    ANGULATION.shin * frame.roll
  );
  rig.thighs.rotation.set(
    mix(thigh, legs.thigh, fold),
    0,
    ANGULATION.thigh * frame.roll
  );
  rig.hip.rotation.set(
    mix(hip, legs.torso - legs.shin - legs.thigh, fold),
    frame.twist,
    ANGULATION.hip * frame.roll
  );
  rig.arms.forEach((arm, index) => {
    const pose = frame.pose.arms[index];
    const side = index === 0 ? -1 : 1;
    const pole = rig.poles[index];

    if (pose !== undefined) {
      arm.rotation.set(pose.swing, 0, side * pose.spread);
      pole?.rotation.set(pose.pole, 0, -side * pose.spread * 0.6);
    }
  });
  rig.skis.position.y = RIG.ankleY + skis.lift;
  rig.skis.rotation.set(skis.pitch, skis.yaw, skis.roll);
  rig.pivot.position.y = center;
  rig.inner.position.y = -center;
  rig.pivot.rotation.set(-frame.flip, 0, frame.tilt);
  rig.bank.rotation.z = -frame.roll;
  rig.bank.position.y = Math.abs(Math.sin(frame.roll)) * BANK_LIFT;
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

  const dispose = (): void => {
    disposables.forEach((item) => item.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return { canvas: renderer.domElement, dispose, draw };
};

export const loadSkier = (url: string, pixelRatio: number): Promise<Skier3D> =>
  new GLTFLoader().loadAsync(url).then((gltf) => build(gltf, pixelRatio));
