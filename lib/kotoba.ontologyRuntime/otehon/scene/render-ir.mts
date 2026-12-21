import { check } from "./geometry.mts";
import { canonicalJson, sha256Hex, type OntologyRef, type SceneIR } from "./scene.mts";
export type RenderIrCamera = { id: string; key: string; nodeIndex: number; ontology: OntologyRef; matrix: number[]; lens: number; width: number; height: number; aspect: number; yfov: number; near: number; far: number; focusDistance: number; fStop: number };
export type RenderIrMesh = { id: string; key: string; nodeIndex: number; parentNodeIndex: number; name: string; path: string; material: string; color: readonly [number, number, number] | number[]; positions: number[]; normals: number[]; indices: number[]; triangleCount: number; bounds: { min: [number, number, number]; max: [number, number, number] }; ontology: OntologyRef; linkTargets: { kind: string; toEntityId: string; toNodeIndex: number }[] };
export type RenderIr = { version: 1; format: "kotoba.render-ir/v1"; state: string; units: { metersPerUnit: 1; upAxis: "Y"; handedness: "right" }; camera: RenderIrCamera | null; cameras: RenderIrCamera[]; meshes: RenderIrMesh[]; entityIdToNodeIndices: Record<string, number[]>; linksByKind: SceneIR["linksByKind"]; digests: { projectionSha256: string; sceneIrSha256: string; renderIrSha256: string } };
export type WebgpuMeshRegistration = { type: "mesh"; mesh: { positions: [number, number, number][]; normals: [number, number, number][]; indices: number[] }; bounds: { min: [number, number, number]; max: [number, number, number] }; "kotoba/ontology": OntologyRef; "kotoba/id": string };
function boundsOf(positions: number[]) { const min: [number, number, number] = [Infinity, Infinity, Infinity]; const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) { const v = positions[i + a]; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v; } return { min, max }; }
function triples(flat: number[]): [number, number, number][] { check(flat.length % 3 === 0, "invalid flat triple array"); const out: [number, number, number][] = []; for (let i = 0; i < flat.length; i += 3) out.push([flat[i], flat[i + 1], flat[i + 2]]); return out; }
export function toRenderIr(scene: SceneIR, options?: { cameraKey?: string }) {
  check(scene.version === 1, "unsupported scene version");
  const cameras: RenderIrCamera[] = [];
  scene.nodes.forEach((n, i) => { if (n.camera) cameras.push({ id: n.id, key: n.id, nodeIndex: i, ontology: n.ontology, matrix: [...n.camera.matrix], lens: n.camera.lens, width: n.camera.width, height: n.camera.height, aspect: n.camera.aspect, yfov: n.camera.yfov, near: n.camera.near, far: n.camera.far, focusDistance: n.camera.focusDistance, fStop: n.camera.fStop }); });
  const meshes: RenderIrMesh[] = [];
  scene.nodes.forEach((n, i) => {
    if (!n.mesh) return;
    check(n.parent !== null, "mesh without parent");
    const linkTargets: RenderIrMesh["linkTargets"] = [];
    const parentLinks = scene.nodes[n.parent!].links;
    for (const kind of [...parentLinks.keys()].sort()) for (const to of [...(parentLinks.get(kind) ?? [])].sort((a, b) => a - b)) linkTargets.push({ kind, toEntityId: scene.nodes[to].ontology.entityId, toNodeIndex: to });
    meshes.push({ id: n.id, key: n.ontology.partKey ?? n.id, nodeIndex: i, parentNodeIndex: n.parent!, name: n.name, path: n.path, material: n.mesh.material, color: [...n.mesh.color], positions: [...n.mesh.positions], normals: [...n.mesh.normals], indices: Array.from({ length: n.mesh.positions.length / 3 }, (_, k) => k), triangleCount: n.mesh.positions.length / 9, bounds: boundsOf(n.mesh.positions), ontology: n.ontology, linkTargets });
  });
  let camera: RenderIrCamera | null = null;
  if (options?.cameraKey !== undefined) { camera = cameras.find((c) => c.key === options.cameraKey) ?? cameras.find((c) => c.id === options.cameraKey) ?? null; check(camera !== null, "camera not found"); }
  else camera = cameras[0] ?? null;
  const base = { version: 1 as const, format: "kotoba.render-ir/v1" as const, state: scene.state, units: { metersPerUnit: 1 as const, upAxis: "Y" as const, handedness: "right" as const }, camera, cameras, meshes, entityIdToNodeIndices: scene.entityIdToNodeIndices, linksByKind: scene.linksByKind, digests: { projectionSha256: scene.digests.projectionSha256, sceneIrSha256: scene.digests.sceneIrSha256, renderIrSha256: "" } };
  const renderIrSha256 = sha256Hex(canonicalJson({ ...base, digests: { projectionSha256: base.digests.projectionSha256, sceneIrSha256: base.digests.sceneIrSha256 } }));
  return { ...base, digests: { projectionSha256: base.digests.projectionSha256, sceneIrSha256: base.digests.sceneIrSha256, renderIrSha256 } } as RenderIr;
}
export function verifyRenderIr(renderIr: RenderIr) {
  const { renderIrSha256, ...restDigests } = renderIr.digests;
  const recomputed = sha256Hex(canonicalJson({ version: renderIr.version, format: renderIr.format, state: renderIr.state, units: renderIr.units, camera: renderIr.camera, cameras: renderIr.cameras, meshes: renderIr.meshes, entityIdToNodeIndices: renderIr.entityIdToNodeIndices, linksByKind: renderIr.linksByKind, digests: { projectionSha256: restDigests.projectionSha256, sceneIrSha256: restDigests.sceneIrSha256 } }));
  return recomputed === renderIrSha256;
}
export function toWebgpuMeshRegistrations(renderIr: RenderIr) {
  return renderIr.meshes.map((m): WebgpuMeshRegistration => ({ type: "mesh", mesh: { positions: triples(m.positions), normals: triples(m.normals), indices: [...m.indices] }, bounds: m.bounds, "kotoba/ontology": m.ontology, "kotoba/id": m.id }));
}
function ednString(s: string) { return JSON.stringify(s); }
function ednVec3(v: readonly [number, number, number]) { return "[" + v.join(" ") + "]"; }
export function toWebgpuRenderIrEdn(renderIr: RenderIr) {
  const regs = toWebgpuMeshRegistrations(renderIr);
  const meshEntries = regs.map((r) => {
    const pos = r.mesh.positions.map(ednVec3).join(" ");
    const nor = r.mesh.normals.map(ednVec3).join(" ");
    const idx = r.mesh.indices.join(" ");
    const ont = r["kotoba/ontology"];
    const ontParts = [":objectType " + ednString(ont.objectType), ":entityId " + ednString(ont.entityId)];
    if (ont.rid) ontParts.push(":rid " + ednString(ont.rid));
    if (ont.definitionId) ontParts.push(":definitionId " + ednString(ont.definitionId));
    if (ont.schemaCid) ontParts.push(":schemaCid " + ednString(ont.schemaCid));
    if (ont.commitCid) ontParts.push(":commitCid " + ednString(ont.commitCid));
    if (ont.historyStatus) ontParts.push(":historyStatus " + ednString(ont.historyStatus));
    if (ont.visibilityScope) ontParts.push(":visibilityScope " + ednString(ont.visibilityScope));
    if (ont.partKey) ontParts.push(":partKey " + ednString(ont.partKey));
    if (ont.provenance) { const pp: string[] = []; if (ont.provenance.source) pp.push(":source " + ednString(ont.provenance.source)); if (ont.provenance.observedAt) pp.push(":observedAt " + ednString(ont.provenance.observedAt)); if (ont.provenance.digest) pp.push(":digest " + ednString(ont.provenance.digest)); ontParts.push(":provenance {" + pp.join(" ") + "}"); }
    return "{:type :mesh :mesh {:positions [" + pos + "] :normals [" + nor + "] :indices [" + idx + "]} :bounds {:min " + ednVec3(r.bounds.min) + " :max " + ednVec3(r.bounds.max) + "} :kotoba/id " + ednString(r["kotoba/id"]) + " :kotoba/ontology {" + ontParts.join(" ") + "}}";
  });
  return "{:version 1 :format \"kotoba.render-ir/v1\" :state " + ednString(renderIr.state) + " :digests {:projectionSha256 " + ednString(renderIr.digests.projectionSha256) + " :sceneIrSha256 " + ednString(renderIr.digests.sceneIrSha256) + " :renderIrSha256 " + ednString(renderIr.digests.renderIrSha256) + "} :meshes [" + meshEntries.join(" ") + "]}";
}
export function resolveOntologyByNode(renderIr: RenderIr, nodeIndex: number): OntologyRef | null {
  const mesh = renderIr.meshes.find((m) => m.nodeIndex === nodeIndex);
  if (mesh) return mesh.ontology;
  const cam = renderIr.cameras.find((c) => c.nodeIndex === nodeIndex);
  if (cam) return cam.ontology;
  return null;
}
export function resolveOntologyByEntityId(renderIr: RenderIr, entityId: string): OntologyRef[] {
  const out: OntologyRef[] = [];
  const seen = new Set<number>();
  for (const m of renderIr.meshes) if (m.ontology.entityId === entityId && !seen.has(m.nodeIndex)) { seen.add(m.nodeIndex); out.push(m.ontology); }
  for (const c of renderIr.cameras) if (c.ontology.entityId === entityId && !seen.has(c.nodeIndex)) { seen.add(c.nodeIndex); out.push(c.ontology); }
  return out;
}

