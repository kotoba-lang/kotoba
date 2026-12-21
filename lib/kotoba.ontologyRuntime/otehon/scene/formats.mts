import { createHash } from "node:crypto";
import { symbolFor, type SceneIR, type Node } from "./scene.mts";

function metadata(scene: SceneIR, n: Node) {
  return {
    id: n.id,
    type: n.type,
    definitionId: n.definitionId,
    historyStatus: n.historyStatus,
    ownerId: n.mesh ? scene.nodes[n.parent!].id : undefined,
    state: n.parent === null ? scene.state : undefined,
  };
}
function tuple(v: readonly number[]) {
  return "(" + v.join(", ") + ")";
}
function vectors(a: number[]) {
  const entries = [];
  for (let i = 0; i < a.length; i += 3) entries.push(tuple(a.slice(i, i + 3)));
  return "[" + entries.join(", ") + "]";
}
export function usda(scene: SceneIR) {
  const lines = [
    "#usda 1.0",
    "(",
    '    defaultPrim = "World"',
    "    metersPerUnit = 1",
    '    upAxis = "Y"',
    ")",
  ];
  function emit(index: number, indent: string) {
    const n = scene.nodes[index],
      m = n.mesh,
      c = n.camera;
    lines.push(
      indent + "def " + (m ? "Mesh" : c ? "Camera" : "Xform") + ' "' + n.name + '"',
      indent + "{",
    );
    const line = (x: string) => lines.push(indent + "    " + x);
    for (const [key, value] of Object.entries(metadata(scene, n)))
      if (value !== undefined) line("custom string kotoba:" + key + " = " + JSON.stringify(value));
    for (const [kind, targets] of n.links) {
      const paths = targets.map((i) => "<" + scene.nodes[i].path + ">");
      line(
        "custom rel kotoba:link:" +
          symbolFor(kind) +
          " = " +
          (paths.length === 1 ? paths[0] : "[" + paths.join(", ") + "]"),
      );
    }
    if (n.translation) {
      line("double3 xformOp:translate = " + tuple(n.translation));
      line('uniform token[] xformOpOrder = ["xformOp:translate"]');
    }
    if (m) {
      const count = m.positions.length / 3;
      line("point3f[] points = " + vectors(m.positions));
      line("normal3f[] normals = " + vectors(m.normals));
      line(
        "int[] faceVertexCounts = [" +
          Array(count / 3)
            .fill(3)
            .join(", ") +
          "]",
      );
      line("int[] faceVertexIndices = [" + Array.from({ length: count }, (_, i) => i).join(", ") + "]");
      line('uniform token subdivisionScheme = "none"');
      line("bool doubleSided = true");
      line("color3f[] primvars:displayColor = [" + tuple(m.color) + "]");
    }
    if (c) {
      line('token projection = "perspective"');
      // Lens and filmback are tenths of a stage unit. One stage unit is a metre.
      line("float focalLength = " + c.lens / 100);
      line("float horizontalAperture = " + c.width / 100);
      line("float verticalAperture = " + c.height / 100);
      line("float focusDistance = " + c.focusDistance);
      line("float fStop = " + c.fStop);
      line("float2 clippingRange = " + tuple([c.near, c.far]));
      line(
        "matrix4d xformOp:transform = (" +
          [0, 4, 8, 12].map((i) => tuple(c.matrix.slice(i, i + 4))).join(", ") +
          ")",
      );
      line('uniform token[] xformOpOrder = ["xformOp:transform"]');
    }
    for (const child of n.children) emit(child, indent + "    ");
    lines.push(indent + "}");
  }
  emit(0, "");
  return lines.join("\n") + "\n";
}
function chunk(type: number, data: Buffer, pad: number) {
  const size = Math.ceil(data.length / 4) * 4;
  const buf = Buffer.alloc(8 + size, pad);
  buf.writeUInt32LE(size, 0);
  buf.writeUInt32LE(type, 4);
  data.copy(buf, 8);
  return buf;
}
export function glb(scene: SceneIR) {
  const accessors: object[] = [],
    bufferViews: object[] = [],
    meshes: object[] = [],
    materials: object[] = [];
  const cameras: object[] = [],
    chunks: Buffer[] = [],
    byMaterial = new Map<string, number>();
  let length = 0;
  function vec3(values: number[], bounds: boolean) {
    const data = Buffer.alloc(values.length * 4),
      min = [Infinity, Infinity, Infinity],
      max = min.map((x) => -x);
    values.forEach((v, i) => {
      data.writeFloatLE(v, i * 4);
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    const bufferView =
      bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length, target: 34962 }) - 1;
    chunks.push(data);
    length += data.length;
    return (
      accessors.push({
        bufferView,
        componentType: 5126,
        count: values.length / 3,
        type: "VEC3",
        ...(bounds ? { min, max } : {}),
      }) - 1
    );
  }
  const nodes = scene.nodes.map((n) => {
    const m = n.mesh,
      c = n.camera;
    let mesh: number | undefined, camera: number | undefined;
    if (m) {
      if (!byMaterial.has(m.material))
        byMaterial.set(
          m.material,
          materials.push({
            name: m.material,
            pbrMetallicRoughness: {
              baseColorFactor: [...m.color, 1],
              metallicFactor: 0,
              roughnessFactor: 0.86,
            },
            doubleSided: true,
          }) - 1,
        );
      const attributes = { POSITION: vec3(m.positions, true), NORMAL: vec3(m.normals, false) };
      mesh =
        meshes.push({ primitives: [{ attributes, material: byMaterial.get(m.material), mode: 4 }] }) - 1;
    }
    if (c)
      camera =
        cameras.push({
          name: n.name,
          type: "perspective",
          perspective: { aspectRatio: c.aspect, yfov: c.yfov, znear: c.near, zfar: c.far },
        }) - 1;
    return {
      name: n.name,
      children: n.children.length ? n.children : undefined,
      translation: n.translation,
      mesh,
      camera,
      matrix: c?.matrix,
      extras: { kotoba: metadata(scene, n) },
    };
  });
  const json = {
    asset: { version: "2.0", generator: "Kotoba Scene IR v1" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    meshes,
    materials,
    cameras: cameras.length ? cameras : undefined,
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
  };
  const document = chunk(0x4e4f534a, Buffer.from(JSON.stringify(json)), 32);
  const binary = chunk(0x004e4942, Buffer.concat(chunks), 0);
  const header = Buffer.alloc(12);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + document.length + binary.length, 8);
  return Buffer.concat([header, document, binary]);
}
const hash = (x: string | Buffer) => createHash("sha256").update(x).digest("hex");
export function encode(scene: SceneIR) {
  const usd = usda(scene),
    binary = glb(scene);
  const manifest = {
    format: "kotoba.scene.v1",
    state: scene.state,
    metersPerUnit: 1,
    upAxis: "Y",
    schemaCid: scene.schemaCid,
    commitCid: scene.commitCid,
    sha256: { usda: hash(usd), glb: hash(binary) },
    relations: scene.relations,
    ontology: {
      entityIdToNodeIndices: scene.entityIdToNodeIndices,
      linksByKind: scene.linksByKind,
      digests: scene.digests,
      nodes: scene.nodes.map((n) => n.ontology),
    },
    nodes: scene.nodes.map((n, index) => ({
      ...metadata(scene, n),
      path: n.path,
      index,
      parentId: n.parent === null ? null : scene.nodes[n.parent].id,
    })),
  };
  return { usda: usd, glb: binary, manifest };
}
