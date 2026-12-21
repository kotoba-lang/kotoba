# Kotoba Scene IR v1

This is an offline Otehon projection for static scenes. The public host CLI is unchanged.
A trusted caller selects a visible snapshot, a shape recipe for each type, and a state.
`compileScene` resolves identity, parents, links, tessellation and optics once.
`encode` returns USDA text, a GLB 2.0 buffer and a manifest that maps stable IDs to
prim paths and glTF node indices. Both emitters use the same local triangles.
Node 24 runs these TypeScript modules directly. No render service is needed.

## Run the example

From this directory run `node --test scene.test.mts`. To create a small data file
in a new directory, run the following from a trusted working copy.

```console
node --input-type=module -e 'import {chair} from "./chair.mts"; console.log(JSON.stringify({id:"demo",units:{metersPerUnit:1,upAxis:"Y",handedness:"right"},objects:[chair({id:"chair01",widthMm:450,depthMm:400,heightMm:850,seatTopMm:450})],palette:{wood:[0.55,0.39,0.25]},cameras:[],relations:[],states:[{key:"still",phase:0}]}))' > input.json
node example.mts input.json still output
usdchecker --strict output/bundle/scene.usda
usdcat --loadOnly output/bundle/scene.usda
```

Use a fresh destination each time. The example accepts projection JSON or a
literal `export const scene=… as const;` with a strict JSON object inside a .mts
file. It never imports that file. The complete bundle appears via one directory
rename. An interrupted run can leave a private pending directory in the new
destination. Preserve edits separately and use the manifest to rebind them.

## Snapshot integration

Use `kotoba.ontology-runtime.scene/project` with a snapshot, a string-keyed header,
a map of recipes by API name and a mandatory datom visibility predicate.
Each recipe contains `:fields` (property names), `:emit` (visible properties to
one public occurrence) and `:links` (directed link names). Link traversal is
scoped to each source primary key. Visible targets outside the projection fail.
The caller must authorize the header, recipe functions and fields, including any
derived values. Use public occurrence IDs and keep internal keys out of the result.

For a local round trip, load `snapshot-example.cljk` on the runtime classpath
with `kotoba.json` available. It builds an isolated snapshot from an already
authorized composition, encodes the shape recipe as a property and stores
semantic edges as many-to-many LinkTypes. Cameras, palette, units and states
are explicit header inputs. The example trusts all facts in this private fixture.
Use the production visibility policy when reading a real store.

```clojure
(load-file "snapshot-example.cljk")
(def snapshot-projection
  (kotoba.ontology-runtime.scene-example/from-composition
   (kotoba.json/decode (slurp "input.json"))))
(spit "snapshot.json" (kotoba.json/encode snapshot-projection))
```

Run `node example.mts snapshot.json still snapshot-output`. The two render files
should have the same digests as the direct projection. The manifest also records
the input hash and the schema and commit CIDs when a snapshot is supplied.

## Contract and limits

- See `Projection` in scene.mts. Coordinates are right-handed Y-up metres.
  `parentKey` is spatial containment with a reserved world root. Object frames
  support translation only. Part rotation is in radians about local Y.
  Repeated designs have separate occurrence IDs. Parts use stable keys.
- The box, capped cylinder, truncated cone, ellipsoid, torus and curtain rules
  produce flat shaded triangles. The selected phase deforms only curtains.
  Chair dimensions enter in integer mm. Changing width moves the four legs.
- Cameras look along local −Z with +Y up. Roll and vertical sightlines are
  refused. Filmback width and lens enter in mm. USDA uses tenths of a metre,
  glTF uses vertical field of view in radians. Focus and f-stop stay in USDA.
- Arbitrary identifiers stay in kotoba:id. Escaped keys form USD names.
  Same-kind links share one custom relationship with multiple targets.
  Read the manifest for glTF semantic links. Each build is a static selection,
  without animation, textures, binary USD, asset resolution or action execution.
- The Otehon writer emits explicit custom relationships and matrix rows.
  The existing usd.core ASCII subset drops the custom qualifier on relationship
  re-emission. Keep the source snapshot and use OpenUSD for interchange checks.
  These hosted tools do not establish native self-host support.

## Ontology embedding (KOTOBA-1065, kotoba-scene-ir-ontology-v1)

Every compiled `Node` now carries `ontology: OntologyRef`:

```ts
{ objectType: string; entityId: string; rid?: string; definitionId?: string;
  schemaCid?: string; commitCid?: string; historyStatus?: string;
  visibilityScope?: string; provenance?: { source?: string; observedAt?: string; digest?: string }; partKey?: string }
```

`Projection` input stays backwards compatible. `Occurrence.ontology` and `Camera.ontology` are optional `OntologyInput` values with `objectType?`, `rid?`, `visibilityScope?` and `provenance?`. When omitted the compiler derives `objectType` from the occurrence `kind` (or `Camera`), `entityId` from the occurrence or camera `id`, and carries the header `schemaCid`/`commitCid` and the occurrence `definitionId`/`historyStatus` into the ref. Mesh-part nodes inherit the owning occurrence `entityId`/`objectType` and record `partKey`. Legacy KOTOBA-1056 inputs without ontology fields therefore compile unchanged and produce identical USDA and GLB bytes.

`SceneIR` additionally exposes deterministic reverse-lookup indices and digests:

- `entityIdToNodeIndices: Record<string, number[]>` sorted ascending.
- `linksByKind: Record<string, { fromEntityId; fromNodeIndex; toEntityId; toNodeIndex }[]>` sorted by from/to entity and node index.
- `digests: { projectionSha256; sceneIrSha256 }` computed over canonical key-sorted JSON (`canonicalJson` in `scene.mts`). `verifySceneDigests(source, state, scene)` recomputes both digests and detects tampering or mutation. Duplicate `entityId` across objects and cameras, empty `ontology.objectType`, and dangling or hidden link targets are refused.

The manifest returned by `encode` gains an `ontology` section with the same indices, digests and per-node refs. USDA `custom string kotoba:*` metadata and GLB node `extras.kotoba` are unchanged for legacy inputs, so `usdchecker --strict` and `gltf-validator` results from KOTOBA-1056 remain valid. When a projection supplies explicit ontology fields they appear in the manifest and in render-ir output.

## Render IR adapter (`render-ir.mts`, kotoba.render-ir/v1)

`toRenderIr(sceneIr, options?)` produces a plain JSON contract for browser WebGPU/WebGL2 viewers and for the AWAI-4665 Track 2 consumer in `network-awai/network-isekai`:

```json
{ "version": 1, "format": "kotoba.render-ir/v1", "state": "still",
  "units": { "metersPerUnit": 1, "upAxis": "Y", "handedness": "right" },
  "camera": { "id": "cam", "nodeIndex": 9, "ontology": { "objectType": "Camera", "entityId": "cam" }, "matrix": [16 numbers], "lens": 50, "width": 36, "height": 20.25, "aspect": 1.777, "yfov": 0.399, "near": 0.05, "far": 50 },
  "cameras": [ "..." ],
  "meshes": [{ "id": "seat/1/part/seat", "key": "seat", "nodeIndex": 8, "parentNodeIndex": 2, "name": "p_seat", "path": "/World/o_seat_.../p_seat", "material": "wood", "color": [0.5, 0.3, 0.1], "positions": [flat xyz...], "normals": [flat xyz...], "indices": [0,1,2,...], "triangleCount": 12, "bounds": { "min": [x,y,z], "max": [x,y,z] }, "ontology": { "objectType": "Chair", "entityId": "seat/1", "partKey": "seat" }, "linkTargets": [{ "kind": "frames", "toEntityId": "seat/1", "toNodeIndex": 3 }] }],
  "entityIdToNodeIndices": { "seat/1": [2,3,4,5,6,7,8] },
  "linksByKind": { "frames": [{ "fromEntityId": "cam", "fromNodeIndex": 9, "toEntityId": "seat/1", "toNodeIndex": 2 }] },
  "digests": { "projectionSha256": "<64 hex>", "sceneIrSha256": "<64 hex>", "renderIrSha256": "<64 hex>" } }
```

Positions and normals are flat number arrays in local object space (metres, Y-up). Indices are sequential because Scene IR geometry is triangle soup. `verifyRenderIr` recomputes `renderIrSha256` and returns false for a tampered mesh or digest. Reverse lookup helpers are `resolveOntologyByNode(renderIr, nodeIndex)` and `resolveOntologyByEntityId(renderIr, entityId)`.

`toWebgpuMeshRegistrations(renderIr)` emits plain registrations shaped to the verified `kotoba.webgpu` contract in `lib/kotoba.webgpu` (`kami.webgpu.ir/mesh-from-spec` and `registered-mesh`, README section on shared procedural libraries): each entry is `{ type: "mesh", mesh: { positions: [[x y z] ...], normals: [[x y z] ...], indices: [...] }, bounds: { min, max }, "kotoba/ontology": OntologyRef, "kotoba/id": string }`. `kami.webgpu.ir/registered-mesh` validates that positions and normals are equal-length vectors of 3, indices are in range and divisible by 3, and returns `select-keys mesh [:positions :normals :uvs :biome-weights :biome-layer-indices :indices]`, so the extra top-level `bounds`, `kotoba/ontology` and `kotoba/id` keys are metadata beside the mesh, matching the documented pattern where `:bounds` remains beside the mesh for culling and quality evidence. The same file in `cloud-itonami/app-itonami-render` registers portable `:mesh` entries through `terrain/webgpu-registration`; this adapter aligns to that portable `:mesh` plain-data shape rather than to any app-specific executor. `toWebgpuRenderIrEdn(renderIr)` renders the same registrations as EDN text with no external dependency.

Non-goals are unchanged from v1. This is a static snapshot projection only. It does not provide a live runtime store, Amu selfhost execution, animation, textures, skinning, morphs or action execution. Hosted USD and WebGPU tools do not establish native self-host support.
