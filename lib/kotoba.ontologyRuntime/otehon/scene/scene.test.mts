import { test } from "node:test";
import assert from "node:assert/strict";
import { chair } from "./chair.mts";
import { compileScene, verifySceneDigests, type Projection } from "./scene.mts";
import { encode } from "./formats.mts";
import { geometry, type Part } from "./geometry.mts";
import { toRenderIr, toWebgpuMeshRegistrations, toWebgpuRenderIrEdn, resolveOntologyByNode, resolveOntologyByEntityId, verifyRenderIr } from "./render-ir.mts";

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
test("ontology embedding, reverse lookup, digests and render-ir adapter", () => {
  const s = sample();
  const seatOcc = s.objects.find((o) => o.id === "seat/1")!;
  seatOcc.ontology = { objectType: "Chair", rid: "ri.test.chair", visibilityScope: "fixture", provenance: { source: "fixture", observedAt: "2026-12-21T00:00:00.000Z" } };
  const ir = compileScene(s, "a");
  const chairNode = ir.nodes.find((n) => n.id === "seat/1")!;
  assert.equal(chairNode.ontology.objectType, "Chair");
  assert.equal(chairNode.ontology.entityId, "seat/1");
  assert.equal(chairNode.ontology.rid, "ri.test.chair");
  assert.equal(chairNode.ontology.visibilityScope, "fixture");
  const parts = ir.nodes.filter((n) => n.ontology.entityId === "seat/1" && n.mesh);
  assert.equal(parts.length, 6);
  assert.ok(parts.every((n) => n.ontology.partKey));
  assert.deepEqual(ir.entityIdToNodeIndices["seat/1"], ir.nodes.map((n, i) => i).filter((i) => ir.nodes[i].ontology.entityId === "seat/1"));
  assert.equal(ir.linksByKind["frames"].length, 2);
  assert.equal(ir.digests.projectionSha256.length, 64);
  assert.equal(ir.digests.sceneIrSha256.length, 64);
  assert.equal(verifySceneDigests(s, "a", ir), true);
  const renderIr = toRenderIr(ir);
  assert.equal(renderIr.format, "kotoba.render-ir/v1");
  assert.equal(renderIr.meshes.length, 6);
  assert.ok(renderIr.meshes.every((m) => m.ontology.entityId === "seat/1" && m.indices.length === m.positions.length / 3 && m.triangleCount * 9 === m.positions.length && m.normals.length === m.positions.length));
  assert.equal(verifyRenderIr(renderIr), true);
  const regs = toWebgpuMeshRegistrations(renderIr);
  assert.equal(regs.length, 6);
  assert.ok(regs.every((r) => r.type === "mesh" && r.mesh.positions.every((v) => v.length === 3) && r.mesh.indices.every((ix) => ix < r.mesh.positions.length)));
  const edn = toWebgpuRenderIrEdn(renderIr);
  assert.match(edn, /:kotoba\/ontology/);
  assert.match(edn, /:positions \[/);
  assert.equal(resolveOntologyByNode(renderIr, parts[0].id === chairNode.id ? 0 : ir.nodes.indexOf(parts[0]))?.entityId, "seat/1");
  assert.ok(resolveOntologyByEntityId(renderIr, "seat/1").length >= 6);
  const tampered = { ...renderIr, meshes: renderIr.meshes.map((m, i) => i === 0 ? { ...m, material: "tampered" } : m) };
  assert.equal(verifyRenderIr(tampered as typeof renderIr), false);
});
test("negative controls: hidden link, invalid ontology and duplicate entity rejected", () => {
  const s = sample();
  assert.throws(() => compileScene({ ...s, relations: [{ from: "cam", kind: "frames", to: "missing" }] }, "a"), /dangling link/);
  const badType = structuredClone(s) as Projection;
  (badType.objects[0] as { ontology?: unknown }).ontology = { objectType: "" };
  assert.throws(() => compileScene(badType, "a"));
  const dup = structuredClone(s) as Projection;
  dup.cameras = [{ ...dup.cameras[0], id: dup.objects[0].id }];
  assert.throws(() => compileScene(dup, "a"), /duplicate entityId/);
  const mutated = structuredClone(s) as Projection;
  const before = compileScene(mutated, "a").digests.projectionSha256;
  (mutated.objects[0] as { ontology?: unknown }).ontology = { objectType: "Changed" };
  assert.notEqual(compileScene(mutated, "a").digests.projectionSha256, before);
});
test("backwards compatibility: legacy chair without ontology still compiles and encodes", () => {
  const legacy = compileScene(sample(), "a");
  assert.ok(legacy.nodes.every((n) => n.ontology));
  const { manifest } = encode(legacy);
  assert.ok(manifest.ontology);
  assert.equal(manifest.nodes.length, legacy.nodes.length);
});
