import { test } from "node:test";
import assert from "node:assert/strict";
import { chair } from "./chair.mts";
import { compileScene, type Projection } from "./scene.mts";
import { encode } from "./formats.mts";
import { geometry, type Part } from "./geometry.mts";

function sample(w = 450) {
  const seat = chair({ id: "seat/1", widthMm: w, depthMm: 400, heightMm: 850, seatTopMm: 450 }, "room");
  const room = {
    ...seat,
    key: "room",
    id: "room",
    parentKey: "world",
    kind: "Room",
    definitionId: "Room",
    parts: [],
  };
  return {
    id: "fixture",
    units: { metersPerUnit: 1, upAxis: "Y", handedness: "right" },
    palette: { wood: [0.5, 0.3, 0.1] },
    states: [{ key: "a", phase: 0 }],
    objects: [seat, room],
    relations: [
      { from: "cam", kind: "frames", to: "seat/1" },
      { from: "cam", kind: "frames", to: "room" },
    ],
    cameras: [
      {
        key: "cam",
        id: "cam",
        position: [0, 0.425, 2.5],
        target: [0, 0.425, 0],
        lens: 50,
        aspect: 16 / 9,
        sensorWidthMm: 36,
        near: 0.05,
        far: 50,
        focusDistance: 2.5,
        fStop: 8,
      },
    ],
  } satisfies Projection;
}
const build = (s: Projection) => encode(compileScene(s, "a"));
test("geometry and camera convention, one GLB index per prim", () => {
  const { usda, glb, manifest } = build(sample());
  assert.match(usda, /float horizontalAperture = 0.36/);
  assert.match(usda, /float focalLength = 0.5/);
  assert.match(usda, /custom rel kotoba:link:k_frames = \[<[^>]+>, <[^>]+>\]/);
  assert.equal(glb.toString("ascii", 0, 4), "glTF");
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  const size = glb.readUInt32LE(12),
    doc = JSON.parse(glb.toString("utf8", 20, 20 + size));
  assert.equal(glb.readUInt32LE(24 + size), 0x004e4942);
  assert.equal(doc.meshes.length, 6);
  assert.equal(doc.nodes.length, 10);
  assert(Math.abs(doc.cameras[0].perspective.yfov - 0.39959649248) < 1e-10);
  for (const n of manifest.nodes) assert.equal(doc.nodes[n.index].extras.kotoba.id, n.id);
});
test("input order does not affect bytes, private properties stay out", () => {
  const s = sample(),
    expected = build(s);
  s.objects.reverse();
  s.relations.reverse();
  Object.assign(s.objects[0], { secret: "never-serialize" });
  assert.deepEqual(build(s), expected);
});
test("width changes positions but not identity", () => {
  const a = sample(),
    b = sample(550);
  assert.deepEqual(build(a).manifest.nodes, build(b).manifest.nodes);
  const x = (s: Projection) => s.objects[0].parts.find((p) => p.key === "leg_front_right")!.p[0];
  assert.equal(x(a), 0.205);
  assert.equal(x(b), 0.255);
  assert.throws(() => sample(-10));
});
test("unsupported data is refused before output", () => {
  const s = sample(),
    [a, b] = s.objects,
    c = s.cameras[0];
  for (const change of [
    { objects: [a, a] },
    { objects: [a] },
    { objects: [a, { ...b, parentKey: a.key }] },
    { objects: [a, { ...b, id: a.id }] },
    { objects: [a, { ...b, rotationY: 1 }] },
    { units: { ...s.units, metersPerUnit: 0.01 } },
    { palette: {} },
    { states: [] },
    { cameras: [{ ...c, near: c.far }] },
    { cameras: [{ ...c, position: c.target }] },
    { relations: [{ from: "room", kind: "frames", to: "missing" }] },
    { relations: [s.relations[0], s.relations[0]] },
    { id: "unsafe\ntext" },
  ])
    assert.throws(() => build({ ...s, ...change }));
});
test("six primitive families produce finite, nonempty triangle lists", () => {
  const shapes: Part["shape"][] = ["box", "cone", "cylinder", "curtain", "ellipsoid", "torus"];
  for (const shape of shapes) {
    const p: Part = { key: "p", shape, p: [0, 0, 0], s: [1, 1, 1], mat: "m" };
    const a = geometry(p, 0),
      b = geometry(p, 1);
    assert(a.positions.length > 0 && a.positions.length % 9 === 0);
    assert(a.normals.every(Number.isFinite));
    assert.equal(a.normals.length, a.positions.length);
    if (shape === "curtain") assert.notDeepEqual(a, b);
    else assert.deepEqual(a, b);
    assert.throws(() => geometry({ ...p, s: [1, 0, 1] }, 0));
  }
});
