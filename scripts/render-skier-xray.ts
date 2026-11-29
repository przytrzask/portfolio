// @effect-diagnostics nodeBuiltinImport:off -- This build-time script reads the GLB and writes the SVG in the repo's public directory.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Schema } from "effect";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineSegments,
  PerspectiveCamera,
  Vector3,
  WireframeGeometry,
} from "three";

import {
  HERO_CAMERA,
  HERO_POSE,
  MODEL_FILE,
  type Part,
  RIG,
  XRAY,
  XRAY_FILE,
  XRAY_VIEW,
} from "../apps/site/src/rider/skier-view.ts";

const FLOAT = 5126;

const UNSIGNED_SHORT = 5123;

const JSON_CHUNK = 0x4e4f534a;

const BIN_CHUNK = 0x004e4942;

const Gltf = Schema.Struct({
  accessors: Schema.Array(
    Schema.Struct({
      bufferView: Schema.Finite,
      byteOffset: Schema.optional(Schema.Finite),
      componentType: Schema.Finite,
      count: Schema.Finite,
      type: Schema.String,
    })
  ),
  bufferViews: Schema.Array(
    Schema.Struct({
      byteLength: Schema.Finite,
      byteOffset: Schema.optional(Schema.Finite),
      byteStride: Schema.optional(Schema.Finite),
    })
  ),
  meshes: Schema.Array(
    Schema.Struct({
      primitives: Schema.Array(
        Schema.Struct({
          attributes: Schema.Struct({ POSITION: Schema.Finite }),
          indices: Schema.Finite,
        })
      ),
    })
  ),
  nodes: Schema.Array(
    Schema.Struct({ mesh: Schema.optional(Schema.Finite), name: Schema.String })
  ),
});

type Gltf = typeof Gltf.Type;

type Glb = Readonly<{ gltf: Gltf; bin: Buffer }>;

const decodeGltf = Schema.decodeUnknownSync(Gltf);

const publicDir = join(import.meta.dirname, "..", "public");

const readGlb = (bytes: Buffer): Glb => {
  const jsonLength = bytes.readUInt32LE(12);
  const binOffset = 20 + jsonLength;

  if (
    bytes.readUInt32LE(16) !== JSON_CHUNK ||
    bytes.readUInt32LE(binOffset + 4) !== BIN_CHUNK
  ) {
    throw new Error("skier.glb is not a JSON + BIN GLB");
  }

  return {
    bin: bytes.subarray(
      binOffset + 8,
      binOffset + 8 + bytes.readUInt32LE(binOffset)
    ),
    gltf: decodeGltf(
      JSON.parse(bytes.subarray(20, binOffset).toString("utf8"))
    ),
  };
};

const accessorBytes = (
  glb: Glb,
  index: number,
  componentType: number,
  bytesPerItem: number
): ArrayBuffer => {
  const accessor = glb.gltf.accessors[index];

  const view =
    accessor === undefined
      ? undefined
      : glb.gltf.bufferViews[accessor.bufferView];

  if (
    accessor === undefined ||
    view === undefined ||
    accessor.componentType !== componentType ||
    (view.byteStride !== undefined && view.byteStride !== bytesPerItem)
  ) {
    throw new Error(`skier.glb accessor ${index} is not a packed array`);
  }

  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);

  const copy = Uint8Array.from(
    glb.bin.subarray(start, start + accessor.count * bytesPerItem)
  );

  return copy.buffer;
};

const geometryOf = (glb: Glb, name: Part): BufferGeometry => {
  const node = glb.gltf.nodes.find((candidate) => candidate.name === name);

  const primitive =
    node?.mesh === undefined
      ? undefined
      : glb.gltf.meshes[node.mesh]?.primitives[0];

  if (primitive === undefined) {
    throw new Error(`skier.glb has no mesh named ${name}`);
  }

  const geometry = new BufferGeometry();

  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array(
        accessorBytes(glb, primitive.attributes.POSITION, FLOAT, 12)
      ),
      3
    )
  );
  geometry.setIndex(
    new BufferAttribute(
      new Uint16Array(accessorBytes(glb, primitive.indices, UNSIGNED_SHORT, 2)),
      1
    )
  );

  return geometry;
};

const group = (x = 0, y = 0, z = 0): Group => {
  const node = new Group();

  node.position.set(x, y, z);

  return node;
};

const buildRig = (part: (name: Part) => LineSegments): Group => {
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
    arm.rotation.x = HERO_POSE.arms;

    return arm;
  });

  hip.add(part("Torso"), ...arms);
  thighs.add(part("Thighs"), hip);
  shins.add(part("Shins"), thighs);
  inner.add(skis, part("Boots"), shins);
  pivot.add(inner);
  root.add(pivot);

  shins.rotation.x = RIG.perCrouch.shin * HERO_POSE.crouch;
  thighs.rotation.x = RIG.perCrouch.thigh * HERO_POSE.crouch;
  hip.rotation.x = RIG.perCrouch.hip * HERO_POSE.crouch + HERO_POSE.lean;
  root.rotation.y = HERO_CAMERA.yaw;
  root.updateMatrixWorld(true);

  return root;
};

const heroCamera = (): PerspectiveCamera => {
  const camera = new PerspectiveCamera(
    HERO_CAMERA.fov,
    1,
    HERO_CAMERA.near,
    HERO_CAMERA.far
  );

  camera.position.set(...HERO_CAMERA.position);
  camera.up.set(...HERO_CAMERA.up);
  camera.lookAt(new Vector3(...HERO_CAMERA.target));
  camera.updateMatrixWorld(true);

  return camera;
};

type Point = readonly [number, number];

const toView = (point: Vector3, camera: PerspectiveCamera): Point => {
  const ndc = point.project(camera);

  return [
    Math.round(((ndc.x + 1) / 2) * XRAY_VIEW),
    Math.round(((1 - ndc.y) / 2) * XRAY_VIEW),
  ];
};

type Segment = readonly [Point, Point];

const pointKey = (point: Point): string => `${point[0]} ${point[1]}`;

const ordered = (from: Point, to: Point): Segment =>
  from[0] < to[0] || (from[0] === to[0] && from[1] <= to[1])
    ? [from, to]
    : [to, from];

const compareSegments = (left: Segment, right: Segment): number =>
  left[0][0] - right[0][0] ||
  left[0][1] - right[0][1] ||
  left[1][0] - right[1][0] ||
  left[1][1] - right[1][1];

const projectedSegments = (
  rig: Group,
  camera: PerspectiveCamera
): ReadonlyArray<Segment> => {
  const unique = new Map<string, Segment>();

  rig.traverse((object) => {
    if (!(object instanceof LineSegments)) {
      return;
    }

    const positions = object.geometry.getAttribute("position");

    for (let index = 0; index + 1 < positions.count; index += 2) {
      const from = toView(
        new Vector3()
          .fromBufferAttribute(positions, index)
          .applyMatrix4(object.matrixWorld),
        camera
      );

      const to = toView(
        new Vector3()
          .fromBufferAttribute(positions, index + 1)
          .applyMatrix4(object.matrixWorld),
        camera
      );

      if (from[0] !== to[0] || from[1] !== to[1]) {
        const segment = ordered(from, to);

        unique.set(`${pointKey(segment[0])} ${pointKey(segment[1])}`, segment);
      }
    }
  });

  return [...unique.values()].toSorted(compareSegments);
};

const polylines = (
  segments: ReadonlyArray<Segment>
): ReadonlyArray<ReadonlyArray<Point>> => {
  const used = new Set<number>();
  const touching = new Map<string, Array<number>>();

  segments.forEach(([from, to], index) => {
    for (const point of [from, to]) {
      touching.set(pointKey(point), [
        ...(touching.get(pointKey(point)) ?? []),
        index,
      ]);
    }
  });

  return segments.flatMap(([from, to], index) => {
    if (used.has(index)) {
      return [];
    }

    used.add(index);

    const line: Array<Point> = [from, to];

    for (
      let next = (touching.get(pointKey(to)) ?? []).find(
        (candidate) => !used.has(candidate)
      );
      next !== undefined;
      next = (touching.get(pointKey(line.at(-1) ?? to)) ?? []).find(
        (candidate) => !used.has(candidate)
      )
    ) {
      const segment = segments[next];
      const end = line.at(-1);

      used.add(next);

      if (segment !== undefined && end !== undefined) {
        line.push(
          pointKey(segment[0]) === pointKey(end) ? segment[1] : segment[0]
        );
      }
    }

    return [line];
  });
};

const pathOf = (lines: ReadonlyArray<ReadonlyArray<Point>>): string =>
  lines.map((line) => `M${line.map(pointKey).join(" ")}`).join("");

const svgOf = (lines: ReadonlyArray<ReadonlyArray<Point>>): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${XRAY_VIEW} ${XRAY_VIEW}" width="${XRAY_VIEW}" height="${XRAY_VIEW}"><path fill="none" stroke="${XRAY.color}" stroke-opacity="${XRAY.opacity}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${pathOf(lines)}"/></svg>\n`;

const glb = readGlb(readFileSync(join(publicDir, MODEL_FILE)));

const segments = projectedSegments(
  buildRig(
    (name) => new LineSegments(new WireframeGeometry(geometryOf(glb, name)))
  ),
  heroCamera()
);

const lines = polylines(segments);

const svg = svgOf(lines);

writeFileSync(join(publicDir, XRAY_FILE), svg);

process.stdout.write(
  `public/${XRAY_FILE}: ${segments.length} segments in ${lines.length} lines, ${Buffer.byteLength(svg)} bytes\n`
);
