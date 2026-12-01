# Device and installed-app ontology v0.1

See the [generated Java, Python and TypeScript SDKs](sdk/README.md) for
the versioned local wire and client examples.

[KOTOBA-1000](https://linear.app/kotobalabs/issue/KOTOBA-1000) tracks this
synthetic, read-only prototype for Kanji #448. Awai OS agreed to use the
Kotoba repository as the source of truth for the shared fixture. KotobaSpec
provided the v0.1 contract proposal. Schema approval and Awai OS runtime
execution are separate milestones.

[The pinned fixture commit](https://github.com/kotoba-lang/kotoba/tree/ebd59f3b500e36069f82f60e649ed0d05228f16c/examples/device-app-ontology)
contains the schema, mapping and vocabulary versions, both snapshots and source
blocks, and the expected results in [the fixture manifest](fixture/manifest-v0.1.json).
All four versions are v0.1. Snapshot and source CIDs are CIDv1 with the raw
codec and SHA-256 over the exact UTF-8 file bytes including the final LF.
Keep those bytes intact when sharing the fixture.

| Snapshot | Data root |
| --- | --- |
| Initial | `bafkreifl6k2laex4sqsptejshgnxmd5lj3yyvhe5l5f4p6kd3pnywfudbe` |
| Updated | `bafkreibeujxqcloutqbzrhg4nto6zt7nbiad3vdsbl7o6edansgqviskru` |

## Query

`installed-apps(DeviceId, ScopeId, SnapshotBasis) → Result<List<InstalledApp>, QueryError>`.
The schema supplies the generated Kotoba record definitions and function
signature. The generated function is callable within its compilation unit.
The pinned Amu native export ABI does not expose the compound Result/List
return, so the standalone executable exposes the query via JSON on stdout.

The query follows Device → Installation → AppRelease → App within one
device and scope. Entity IDs are stable across snapshots. The fixture uses
an issuer-qualified opaque Device ID, an issuer-qualified reverse-DNS App ID
and a Device/Scope/App installation key. A release CID identifies a release.
The descriptor carries separate manifest and bundle CIDs and a display version.
An optional Definition CID would remain a separate identifier.

Kotoba verifies the snapshot and source bytes against their respective CIDs
and checks the snapshot's schema, mapping and vocabulary versions. It follows
the assertion index and checks its issuer, device and scope. It checks the
install lock and release descriptor for each installation, rejects duplicate
active apps and missing endpoints in the requested scope, and orders results
by App ID. The single active release per App ID makes the Release CID
tiebreaker unnecessary in v0.1. Each row cites the source CID, source path,
issuer, device, scope and data root. A complete empty scope yields an empty
list. An unobserved or incomplete scope yields an error.

This is a bounded query over trusted, source-controlled inputs. Each JSON
block is limited to 8 KiB, with at most eight inventories, source assertions
and installs per queried scope. The fixture uses raw JSON blocks and paths
such as `/assertions/0`. Canonical DAG-CBOR, duplicate JSON key rejection,
independent release/manifest/bundle byte verification, signatures, authority
and revocation verification are outside this run. The inventory removal in
the updated fixture is a snapshot change. A production authorization decision
would require verified evidence beyond these fixture CIDs.

## Local evidence

Run from the repository root on macOS ARM64:

```sh
scratch=$(mktemp -d)
sh scripts/fetch-native-amu.sh "$scratch/amu"
python3 examples/device-app-ontology/run-native.py \
  --amu "$scratch/amu" --output "$scratch/evidence"
```

The local Amu pin is `ce982703375bedc0039b61b1a821407d228ea98a`.
The CI job reuses the native JSON job's Amu pin
`757fd5eca0a66ac0167636e8ce84c76fa0fa0797`. The script locks compiler
inputs and stages fixture bytes. The native executable generates the API and
compares the query results to the fixture expectations. The success marker
covers nine runs, including scope isolation, same-name devices, a confirmed
empty scope, update and removal, an unobserved scope, and swapped snapshot
and source blocks. A local mutation checks that an orphaned release is
refused even when the mutated snapshot has a matching CID. A separate
compiler check requires E2104 for a ScopeId passed where DeviceId is
expected. The outputs, source locks and generated
source are kept under the evidence directory. The native programs have argv
and stdout access and a PATH without hosted runtimes. Query execution makes
no external calls.

## Compatibility

The Form mapping draft separates entity identity, content CID and Definition
CID, ties projection to a versioned basis, and models evidence as a block CID
plus path. This prototype follows those boundaries for device inventory.
The Form grammar, payload-v2 and proof verification remain with the Form
ontology work. [KOTOBA-985 Form draft at e54169f](https://github.com/kotoba-lang/kotoba-lang/blob/e54169fcd0941741848be288e7d359e809e072c8/lang/form-ontology.edn).

Visualization remains with [PR #1383](https://github.com/kotoba-lang/kotoba/pull/1383).
For an offline compatibility check, use a checkout of that PR at
`633533664d920d98268e1797d35fe4257115a2d9` as `$viz_checkout`:

```sh
bb --classpath "$viz_checkout/lib/kotoba.ontologyViz/src" \
  examples/device-app-ontology/viz-smoke.cljc \
  "$scratch/evidence/initial-001-personal.stdout"
```

Babashka 1.12.218 projected six RDF edges into `ontology.graph/v1` and
preserved the raw data root as `syntax-only` in the visualization basis.
This projection uses the existing `max-label-length` option with a bound of
384. The default 256 rejected a generated edge ID of length 308. The fixed
visualization revision's own `bb test/run.cljc` passed 476 assertions.

## Candidate review and source reuse

NVIDIA Auto Ontology documents extracting candidate concepts and relationships
from metadata, preserving lineage and validating a draft before certification.
Palantir OSDK documents generating typed functions and link accessors from
selected ontology definitions. Here the proposed sequence is local candidate
extraction with source CID and path, human review of rights, identities,
multiplicity and evidence, then versioned approval and native regeneration.
Only the fixture-to-typed-query portion runs in this example. [NVIDIA Auto
Ontology](https://github.com/NVIDIA/auto-ontology) · [Palantir OSDK
overview](https://www.palantir.com/docs/foundry/ontology-sdk) · [OSDK link
accessors](https://www.palantir.com/docs/foundry/ontology-sdk/typescript-osdk#links).

For [AWAI-3618](https://linear.app/kotobalabs/issue/AWAI-3618), the public
energy and legislation repositories provide examples of CID manifests and
source inventories. Their GitHub license endpoints returned no repository
license on 2026-12-01. Reuse of any row or upstream artifact requires its own
rights and attribution check. The public Yataverse application's Apache-2.0
license covers its application source. That license alone does not establish
rights to Collector data. This example references those approaches and uses
newly authored synthetic inventory throughout. Yataverse documents public
synthetic CAR test packs suitable for local storage-format tests. The public
seeded ontology graph is a wire-format example and has no device/scope
inventory contract. [Energy repository at
f588e0f](https://github.com/cloud-itonami/app-itonami-global-energy-datoms/tree/f588e0f1d4f3d662868adebb5a3698def016a543) ·
[Legislation source lock at
ac3932a](https://github.com/cloud-itonami/app-itonami-global-legislation-datoms/blob/ac3932ab1ee34730f4c6e07170dcf34b0433626a/sources.lock.edn) ·
[Yataverse application license](https://github.com/network-awai/app-itonami-yataverse/blob/e267fbe7e79529d7bc4e4add62cfea5394340909/LICENSE) ·
[Synthetic CAR fixture record](https://github.com/network-awai/app-itonami-yataverse/blob/e267fbe7e79529d7bc4e4add62cfea5394340909/test/fixtures/README.md) ·
[Seeded graph example](https://github.com/network-awai/app-itonami-yataverse/blob/e267fbe7e79529d7bc4e4add62cfea5394340909/test/fixtures/ontology-graph-v1.json).
