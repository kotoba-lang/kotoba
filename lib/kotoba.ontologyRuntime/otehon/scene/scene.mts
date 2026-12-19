import { check, geometry, vector, cross, minus, unit, type Part, type Vec } from "./geometry.mts";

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
  translation?: Vec;
  mesh?: Mesh;
  camera?: ReturnType<typeof optics>;
  links: Map<string, number[]>;
};
export type SceneIR = {
  version: 1;
  state: string;
  nodes: Node[];
  relations: Link[];
  schemaCid?: string;
  commitCid?: string;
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
  add({ id: source.id, type: "Scene", name: "World", parent: null });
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
    const index = add({
      id: o.id,
      name: "o_" + symbolFor(o.key),
      type: text(o.kind),
      parent: parentIndex,
      translation: vector(o.translation),
      definitionId: text(o.definitionId),
      historyStatus: o.historyStatus === undefined ? undefined : text(o.historyStatus),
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
        mesh: { ...geometry(part, phase), color, material: part.mat },
      });
    }
    active.delete(o.key);
    depths.set(o.key, depth);
    return index;
  }
  for (const o of objects) visit(o);
  for (const c of ordered(source.cameras))
    add({ id: c.id, name: "c_" + symbolFor(c.key), type: "Camera", parent: 0, camera: optics(c) });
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
  check((source.schemaCid === undefined) === (source.commitCid === undefined), "incomplete provenance");
  return {
    version: 1,
    state,
    nodes,
    relations,
    schemaCid: source.schemaCid === undefined ? undefined : text(source.schemaCid),
    commitCid: source.commitCid === undefined ? undefined : text(source.commitCid),
  };
}
