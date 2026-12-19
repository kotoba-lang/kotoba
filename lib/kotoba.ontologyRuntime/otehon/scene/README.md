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
