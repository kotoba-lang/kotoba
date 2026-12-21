import { check, geometry, vector, cross, minus, unit, type Part, type Vec } from "./geometry.mts";
import { createHash } from "node:crypto";
export type OntologyProvenance = { source?: string; observedAt?: string; digest?: string };
export type OntologyRef = {
  objectType: string;
  entityId: string;
  rid?: string;
  definitionId?: string;
  schemaCid?: string;
  commitCid?: string;
  historyStatus?: string;
  visibilityScope?: string;
  provenance?: OntologyProvenance;
  partKey?: string;
};
export type OntologyInput = {
  objectType?: string;
  rid?: string;
  visibilityScope?: string;
  provenance?: OntologyProvenance;
};
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "number" || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).filter((k) => rec[k] !== undefined).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(rec[k])).join(",") + "}";
  }
  return "null";
}
export function sha256Hex(text: string) { return createHash("sha256").update(text, "utf8").digest("hex"); }
function linkEntriesSorted(n: Node) {
  return [...n.links.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([kind, targets]) => ({ kind, targets: [...targets].sort((a, b) => a - b) }));
}
export function sceneIrCanonical(scene: SceneIR) {
  return { version: scene.version, state: scene.state, schemaCid: scene.schemaCid, commitCid: scene.commitCid, nodes: scene.nodes.map((n) => ({ id: n.id, type: n.type, name: n.name, parent: n.parent, children: n.children, path: n.path, definitionId: n.definitionId, historyStatus: n.historyStatus, ontology: n.ontology, translation: n.translation, mesh: n.mesh ? { positions: n.mesh.positions, normals: n.mesh.normals, color: n.mesh.color, material: n.mesh.material } : undefined, camera: n.camera ? { matrix: n.camera.matrix, lens: n.camera.lens, width: n.camera.width, height: n.camera.height, aspect: n.camera.aspect, yfov: n.camera.yfov, near: n.camera.near, far: n.camera.far, focusDistance: n.camera.focusDistance, fStop: n.camera.fStop } : undefined, links: linkEntriesSorted(n) })), relations: scene.relations, entityIdToNodeIndices: scene.entityIdToNodeIndices, linksByKind: scene.linksByKind };
}
export function sceneIrDigest(scene: SceneIR) { return sha256Hex(canonicalJson(sceneIrCanonical(scene))); }
export function projectionDigest(source: Projection, state: string) {
  const cleanOcc = (o: Occurrence) => {
    const r: Record<string, unknown> = { id: o.id, key: o.key, parentKey: o.parentKey, kind: o.kind, definitionId: o.definitionId, translation: o.translation, parts: o.parts };
    if (o.rotationY !== undefined) r.rotationY = o.rotationY;
    if (o.historyStatus !== undefined) r.historyStatus = o.historyStatus;
    if (o.ontology) r.ontology = o.ontology;
    return r;
  };
  const cleanCam = (c: Camera) => {
    const r: Record<string, unknown> = { id: c.id, key: c.key, position: c.position, target: c.target, sensorWidthMm: c.sensorWidthMm, aspect: c.aspect, lens: c.lens, near: c.near, far: c.far, focusDistance: c.focusDistance, fStop: c.fStop };
    if (c.rollDegrees !== undefined) r.rollDegrees = c.rollDegrees;
    if (c.ontology) r.ontology = c.ontology;
    return r;
  };
  const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const payload = { format: "kotoba-scene-ir-ontology-v1", id: source.id, state, units: source.units, palette: source.palette, schemaCid: source.schemaCid, commitCid: source.commitCid, objects: [...source.objects].sort(byKey).map(cleanOcc), cameras: [...source.cameras].sort(byKey).map(cleanCam), relations: [...source.relations].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0)), states: [...source.states].sort(byKey) };
  return sha256Hex(canonicalJson(payload));
}
export function verifySceneDigests(source: Projection, state: string, scene: SceneIR) {
  if (!scene.digests) return false;
  return scene.digests.projectionSha256 === projectionDigest(source, state) && scene.digests.sceneIrSha256 === sceneIrDigest(scene);
}

// A bounded, already-authorized projection. Never spread arbitrary ontology rows into exports.
export type Occurrence = {
  id: string;
  key: string;
  parentKey: string;
  kind: string;
  definitionId: string;
  translation: Vec;
  rotationY?: number;
  parts: readonly Part[];
  historyStatus?: string;
  ontology?: OntologyInput;
};
export type Camera = {
  id: string;
  key: string;
  position: Vec;
  target: Vec;
  sensorWidthMm: number;
  aspect: number;
  lens: number;
  near: number;
  far: number;
  focusDistance: number;
  fStop: number;
  rollDegrees?: number;
  ontology?: OntologyInput;
};
export type Link = { from: string; kind: string; to: string };
export type Projection = {
  id: string;
  units: { metersPerUnit: number; upAxis: string; handedness: string };
  objects: readonly Occurrence[];
  relations: readonly Link[];
  cameras: readonly Camera[];
  palette: Readonly<Record<string, Vec>>;
  states: readonly { key: string; phase: number }[];
  schemaCid?: string;
  commitCid?: string;
};

function optics(c: Camera) {
  const { sensorWidthMm: w, aspect, lens: f, near, far, focusDistance, fStop } = c;
  check(
    [w, aspect, f, near, far, focusDistance, fStop, w / aspect].every(
      (x) => Number.isFinite(x) && Number.isFinite(Math.fround(x)) && Math.fround(x) > 0,
    ) &&
      Math.fround(far) > Math.fround(near) &&
      (c.rollDegrees ?? 0) === 0,
    "invalid camera or unsupported roll",
  );
  const position = vector(c.position);
  const z = unit(minus(position, vector(c.target))),
    x = unit(cross([0, 1, 0], z)),
    y = cross(z, x);
  return {
    matrix: [...x, 0, ...y, 0, ...z, 0, ...position, 1],
    lens: f,
    width: w,
    height: w / aspect,
    aspect,
    yfov: 2 * Math.atan(w / (2 * aspect * f)),
    near,
    far,
    focusDistance,
    fStop,
  };
}
type Mesh = ReturnType<typeof geometry> & { color: Vec; material: string };
export type Node = {
  id: string;
  type: string;
  name: string;
  parent: number | null;
  children: number[];
  path: string;
  definitionId?: string;
  historyStatus?: string;
  ontology: OntologyRef;
  translation?: Vec;
  mesh?: Mesh;
  camera?: ReturnType<typeof optics>;
  links: Map<string, number[]>;
};
export type SceneLinkByKindEntry = { fromEntityId: string; fromNodeIndex: number; toEntityId: string; toNodeIndex: number };
export type SceneIR = {
  version: 1;
  state: string;
  nodes: Node[];
  relations: Link[];
  schemaCid?: string;
  commitCid?: string;
  entityIdToNodeIndices: Record<string, number[]>;
  linksByKind: Record<string, SceneLinkByKindEntry[]>;
  digests: { projectionSha256: string; sceneIrSha256: string };
};
function text(x: string) {
  check(
    typeof x === "string" &&
      x.length > 0 &&
      x.length <= 512 &&
      !/[\u0000-\u001f\u007f]/u.test(x) &&
      x.isWellFormed(),
    "invalid identifier",
  );
  return x;
}
function optText(x: string | undefined) { return x === undefined ? undefined : text(x); }
function cleanProvenance(p: OntologyProvenance | undefined): OntologyProvenance | undefined {
  if (p === undefined) return undefined;
  check(typeof p === "object" && p !== null && !Array.isArray(p), "invalid ontology provenance");
  check(Object.keys(p).every((k) => ["source", "observedAt", "digest"].includes(k)), "invalid ontology provenance");
  const out: OntologyProvenance = {};
  if (p.source !== undefined) out.source = text(p.source);
  if (p.observedAt !== undefined) out.observedAt = text(p.observedAt);
  if (p.digest !== undefined) out.digest = text(p.digest);
  return Object.keys(out).length ? out : undefined;
}
function cleanOntologyInput(o: OntologyInput | undefined, fallbackObjectType: string): { objectType: string; rid?: string; visibilityScope?: string; provenance?: OntologyProvenance } {
  if (o === undefined) return { objectType: text(fallbackObjectType) };
  check(typeof o === "object" && o !== null && !Array.isArray(o), "invalid ontology");
  check(Object.keys(o).every((k) => ["objectType", "rid", "visibilityScope", "provenance"].includes(k)), "invalid ontology");
  const objectType = o.objectType === undefined ? text(fallbackObjectType) : text(o.objectType);
  check(objectType.length > 0, "invalid ontology.objectType");
  return { objectType, rid: optText(o.rid), visibilityScope: optText(o.visibilityScope), provenance: cleanProvenance(o.provenance) };
}
function makeRef(base: { objectType: string; entityId: string; rid?: string; definitionId?: string; schemaCid?: string; commitCid?: string; historyStatus?: string; visibilityScope?: string; provenance?: OntologyProvenance; partKey?: string }): OntologyRef {
  const r: OntologyRef = { objectType: base.objectType, entityId: base.entityId };
  if (base.rid !== undefined) r.rid = base.rid;
  if (base.definitionId !== undefined) r.definitionId = base.definitionId;
  if (base.schemaCid !== undefined) r.schemaCid = base.schemaCid;
  if (base.commitCid !== undefined) r.commitCid = base.commitCid;
  if (base.historyStatus !== undefined) r.historyStatus = base.historyStatus;
  if (base.visibilityScope !== undefined) r.visibilityScope = base.visibilityScope;
  if (base.provenance !== undefined) r.provenance = base.provenance;
  if (base.partKey !== undefined) r.partKey = base.partKey;
  return r;
}
// Escape underscores too, so e.g. a-b can never alias a_2db.
export function symbolFor(x: string) {
  return "k_" + text(x).replace(/[^a-zA-Z0-9]/gu, (c) => "_" + c.codePointAt(0)!.toString(16) + "_");
}
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function ordered<T extends { key: string }>(items: readonly T[]) {
  const keys = new Set<string>();
  for (const item of items) {
    check(!keys.has(text(item.key)), "duplicate key");
    keys.add(item.key);
  }
  return [...items].sort((a, b) => compare(a.key, b.key));
}
export function compileScene(source: Projection, state: string): SceneIR {
  const u = source.units;
  check(u.metersPerUnit === 1 && u.upAxis === "Y" && u.handedness === "right", "unsupported units");
  const selected = ordered(source.states).find((s) => s.key === state);
  check(selected && Number.isFinite(selected.phase), "invalid state");
  const phase = selected.phase;
  check(
    source.objects.length <= 4096 &&
      source.states.length <= 4096 &&
      source.cameras.length <= 256 &&
      source.relations.length <= 16384 &&
      source.objects.reduce((n, o) => n + o.parts.length, 0) <= 2048,
    "scene limit exceeded",
  );
  check((source.schemaCid === undefined) === (source.commitCid === undefined), "incomplete provenance");
  const schemaCid = source.schemaCid === undefined ? undefined : text(source.schemaCid);
  const commitCid = source.commitCid === undefined ? undefined : text(source.commitCid);
  const entityIds = new Set<string>();
  for (const o of source.objects) { const id = text(o.id); check(!entityIds.has(id), "duplicate entityId"); entityIds.add(id); }
  for (const c of source.cameras) { const id = text(c.id); check(!entityIds.has(id), "duplicate entityId"); entityIds.add(id); }
  const nodes: Node[] = [],
    ids = new Map<string, number>();
  function add(n: Omit<Node, "path" | "children" | "links">) {
    check(!ids.has(text(n.id)), "duplicate id");
    const i = nodes.length,
      p = n.parent === null ? undefined : nodes[n.parent];
    const path = (p?.path ?? "") + "/" + n.name;
    check(path.length <= 4096, "path limit exceeded");
    nodes.push({ ...n, path, children: [], links: new Map() });
    p?.children.push(i);
    ids.set(n.id, i);
    return i;
  }
  add({ id: source.id, type: "Scene", name: "World", parent: null, ontology: makeRef({ objectType: "Scene", entityId: text(source.id), schemaCid, commitCid }) });
  const objects = ordered(source.objects),
    byKey = new Map(objects.map((o) => [o.key, o]));
  check(!byKey.has("world"), "reserved key");
  const active = new Set<string>(),
    depths = new Map<string, number>();
  function visit(o: Occurrence): number {
    check(active.size < 128 && !active.has(o.key), "parent cycle or depth limit");
    if (depths.has(o.key)) return ids.get(o.id)!;
    active.add(o.key);
    const parent = byKey.get(o.parentKey);
    check(o.parentKey === "world" || parent, "missing parent");
    const parentIndex = parent ? visit(parent) : 0;
    const depth = parent ? depths.get(parent.key)! + 1 : 1;
    check(depth <= 128 && (o.rotationY ?? 0) === 0, "depth or unsupported rotation");
    const kindText = text(o.kind);
    const ont = cleanOntologyInput(o.ontology, kindText);
    const defId = text(o.definitionId);
    const hist = o.historyStatus === undefined ? undefined : text(o.historyStatus);
    const occRef = makeRef({ objectType: ont.objectType, entityId: text(o.id), rid: ont.rid, definitionId: defId, schemaCid, commitCid, historyStatus: hist, visibilityScope: ont.visibilityScope, provenance: ont.provenance });
    const index = add({
      id: o.id,
      name: "o_" + symbolFor(o.key),
      type: kindText,
      parent: parentIndex,
      translation: vector(o.translation),
      definitionId: defId,
      historyStatus: hist,
      ontology: occRef,
    });
    for (const part of ordered(o.parts)) {
      check(Object.hasOwn(source.palette, text(part.mat)), "missing material");
      const color = vector(source.palette[part.mat]);
      check(
        color.every((x) => x >= 0 && x <= 1),
        "invalid color",
      );
      add({
        id: o.id + "/part/" + part.key,
        type: "MeshPart",
        name: "p_" + symbolFor(part.key),
        parent: index,
        ontology: makeRef({ ...occRef, partKey: text(part.key) }),
        mesh: { ...geometry(part, phase), color, material: part.mat },
      });
    }
    active.delete(o.key);
    depths.set(o.key, depth);
    return index;
  }
  for (const o of objects) visit(o);
  for (const c of ordered(source.cameras))
  {
    const ont = cleanOntologyInput(c.ontology, "Camera");
    add({ id: c.id, name: "c_" + symbolFor(c.key), type: "Camera", parent: 0, ontology: makeRef({ objectType: ont.objectType, entityId: text(c.id), rid: ont.rid, schemaCid, commitCid, visibilityScope: ont.visibilityScope, provenance: ont.provenance }), camera: optics(c) });
  }
  const relations = source.relations
    .map(({ from, kind, to }) => ({ from, kind: text(kind), to }))
    .sort((a, b) => compare(a.from, b.from) || compare(a.kind, b.kind) || compare(a.to, b.to));
  for (const { from, kind, to } of relations) {
    const a = ids.get(from),
      b = ids.get(to);
    check(a !== undefined && b !== undefined, "dangling link");
    const links = nodes[a].links,
      targets = links.get(kind) ?? [];
    check(targets.at(-1) !== b, "duplicate link");
    targets.push(b);
    links.set(kind, targets);
  }
  check(
    nodes.some((n) => n.mesh),
    "no geometry",
  );
  const entityIdToNodeIndices: Record<string, number[]> = {};
  nodes.forEach((n, i) => { const eid = n.ontology.entityId; (entityIdToNodeIndices[eid] ??= []).push(i); });
  for (const k of Object.keys(entityIdToNodeIndices)) entityIdToNodeIndices[k].sort((a, b) => a - b);
  const linksByKind: Record<string, SceneLinkByKindEntry[]> = {};
  for (const r of relations) {
    const fromNodeIndex = ids.get(r.from)!, toNodeIndex = ids.get(r.to)!;
    (linksByKind[r.kind] ??= []).push({ fromEntityId: nodes[fromNodeIndex].ontology.entityId, fromNodeIndex, toEntityId: nodes[toNodeIndex].ontology.entityId, toNodeIndex });
  }
  for (const k of Object.keys(linksByKind)) linksByKind[k].sort((a, b) => compare(a.fromEntityId, b.fromEntityId) || a.fromNodeIndex - b.fromNodeIndex || compare(a.toEntityId, b.toEntityId) || a.toNodeIndex - b.toNodeIndex);
  const scene: SceneIR = {
    version: 1,
    state,
    nodes,
    relations,
    schemaCid,
    commitCid,
    entityIdToNodeIndices,
    linksByKind,
    digests: { projectionSha256: "", sceneIrSha256: "" },
  };
  scene.digests = { projectionSha256: projectionDigest(source, state), sceneIrSha256: sceneIrDigest(scene) };
  return scene;
}
