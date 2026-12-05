# Device-app SDK v0.1

The Java, Python and TypeScript bindings call the same local Kotoba native
query from [PR #1386](https://github.com/kotoba-lang/kotoba/pull/1386). The
typed call accepts a `DeviceId`, `ScopeId` and `SnapshotBasis`, and returns
either an ordered list of `InstalledApp` records, with `Provenance`, or a
typed `QueryError`. The transport has no URLs, credentials, remote calls
or authority to install or launch apps.

## Generation and fixture pin

Run from the repository root:

```sh
python3 examples/device-app-ontology/sdk/generate.py
python3 examples/device-app-ontology/sdk/generate.py --check
```

The source is the Kotoba schema and the shared fixture at commit
`ebd59f3b500e36069f82f60e649ed0d05228f16c`. Schema, mapping, vocabulary and
fixture are v0.1. Schema SHA-256 is
`7d3f2f0e6d97d085f83daaf47bd64b7b177fd2027ccb6f70f366b0d918c56dd6`.
Manifest SHA-256 is
`ed46054657e61250b0402b8d1826ae421becd06b5333ac2c49cbc6be4df786a8`.
The generator verifies these hashes and the wire's argument and result field
order, then emits UTF-8 sources with LF under `generated/`. CI compares every
generated file byte-for-byte. [Fixed schema and fixture](https://github.com/kotoba-lang/kotoba/tree/ebd59f3b500e36069f82f60e649ed0d05228f16c/examples/device-app-ontology).

## Local wire

The pinned Amu native export ABI rejects the compound Result/List return.
The existing CLI still uses the five-argument JSON response and its optional
sixth expected-value argument. SDKs start that native image directly,
without a shell, with these seven arguments:

```text
--wire device-app-ontology/wire/v0.1 DEVICE SCOPE DATA_ROOT SNAPSHOT_UTF8 SOURCE_UTF8
```

The final two arguments carry exact file bytes decoded as UTF-8, including the
final LF. The native query verifies their CIDs. Its output is ASCII with tab
separators and LF line endings:

| Reply | Meaning |
| --- | --- |
| `device-app-ontology/wire/v0.1 TAB ok LF` | Zero to eight following `row` lines, one per app |
| `row TAB <cell> ... LF` | Nine lowercase hexadecimal UTF-8 cells in the order in [wire-v0.1.json](wire-v0.1.json) |
| `device-app-ontology/wire/v0.1 TAB error TAB <code> LF` | One typed query refusal and no rows |

Success and query refusals both exit 0. Unsupported version or arity exits 2
with an empty response. The seven query codes are `basis-mismatch`,
`unknown-version`, `invalid-inventory`, `unobserved`, `incomplete`,
`invalid-relation` and `provenance-mismatch`. I/O failure, timeout, nonzero
exit and malformed wire surface as transport errors. The SDKs start the
guest with argv and stdout permissions, no inherited credentials and
`PATH=/nonexistent`. Kotoba remains responsible for the query and its refusals.

## Build and verify

The native image is currently qualified on macOS ARM64. Use Python 3.9+,
JDK 17 or later with `--release 17`, and Node 22 with the pinned TypeScript
5.6.3 compiler and Node 22 declarations. From the repository root:

```sh
scratch=$(mktemp -d)
sdk=examples/device-app-ontology/sdk
sh scripts/fetch-native-amu.sh "$scratch/amu"
python3 examples/device-app-ontology/run-native.py \
  --amu "$scratch/amu" --output "$scratch/native"
npm --prefix "$sdk" ci --ignore-scripts --no-audit --no-fund
python3 "$sdk/test/check-sdk.py" \
  --native "$scratch/native/query.native" --output "$scratch/results"
```

Use `--language java`, `python` or `typescript` for a single slice. The
driver compares all fields in each of the nine shared cases. Java rejects a
swapped identifier in `javac`. TypeScript requires a compiler diagnostic
and a runtime type refusal. Python checks the runtime type refusal.

## Import, call and distribute

### Java

Package `org.kotoba.deviceapp.v01`, generated source
`generated/java/org/kotoba/deviceapp/v01/DeviceAppClient.java`. The SHA-256
at the [generator pin](https://github.com/kotoba-lang/kotoba/tree/488e699af72bb9d01721dd3327393dd01242d802/examples/device-app-ontology/sdk)
is `f245f2435b8de93f9142675245abc0a22b6dd635eedc30e6f110809fedf297ff`.
The Java test slice builds `$scratch/results/java/kotoba-device-app-sdk-0.1.0.jar`
and compiles an [importing example](test/Example.java) against it. For a
standalone build:

```sh
javac --release 17 -d "$scratch/classes" \
  "$sdk/generated/java/org/kotoba/deviceapp/v01/DeviceAppClient.java"
jar --create --file "$scratch/kotoba-device-app-sdk-0.1.0.jar" -C "$scratch/classes" .
```

Distribute that JAR and the wire contract alongside a separately built and
verified native image for the target host. Add the JAR to the consumer
classpath. The JAR has no runtime package dependencies.

```java
import org.kotoba.deviceapp.v01.DeviceAppClient;
import org.kotoba.deviceapp.v01.DeviceAppClient.*;

Result result = new DeviceAppClient(nativePath).installedApps(
    new DeviceId(device), new ScopeId(scope), new SnapshotBasis(root, snapshot, source));
```

For Awai OS, the ID and result types describe inventory. Home and HostActivity
retain Android authorization, consent, and launch decisions. The macOS
native executable and Java process transport are measured in this example.
An Android transport and device execution remain separate integration work.

### Python and TypeScript

Copy the generated `kotoba_device_app` directory onto the Python import
path and keep the wire contract with it. The [Python example](test/example.py)
imports and calls `DeviceAppClient.installed_apps(DeviceId, ScopeId, SnapshotBasis)`.
It uses only the standard library.

Compile with `"$sdk/node_modules/.bin/tsc" -p "$sdk/tsconfig.json" --outDir "$scratch/typescript"`.
Distribute `generated/typescript/index.js` and `index.d.ts` from the
output directory with the wire contract. The [TypeScript example](test/example.ts)
imports and calls `DeviceAppClient.installedApps(DeviceId, ScopeId, SnapshotBasis)`.
Its runtime uses Node built-ins only.

## Kanji #456 ontology-as-code

The same generator verifies the v0.1 snapshot and source CIDs, observes the
fixture property types and foreign keys, and produces two byte-stable files:

- [device-app-v0.1.mts](generated/ontology/device-app-v0.1.mts) exports the
  model and `buildDeviceAppOntology()`, which runs Maker locally.
- [device-app-v0.1.json](generated/ontology/device-app-v0.1.json) is the same
  model in a format Yataverse can read without Maker. `apiName` is the
  unqualified projection name. `makerApiName` is the name emitted by Maker
  under the `kotoba.deviceapp` namespace.

| Type API name | Primary key | Key type |
| --- | --- | --- |
| `device` | `deviceId` | string |
| `installation` | `installationId` | string |
| `appRelease` | `releaseCid` | string |
| `app` | `appId` | string |

| Source | Forward link | Target | Multiplicity | Backing key |
| --- | --- | --- | --- | --- |
| `device` | `hasInstallation` | `installation` | one to many | `installation.deviceId` |
| `installation` | `usesRelease` | `appRelease` | many to one | `installation.releaseCid` |
| `appRelease` | `releaseOf` | `app` | many to one | `appRelease.appId` |

The JSON lists each reverse link, scalar property type and snapshot root.
`definitionCid` is an optional string in the v0.1 projection. The fixture
rebases the active release by changing the Installation's release foreign
key between roots while its primary key stays stable. The source snapshot
continues to own runtime inventory and provenance.

From the repository root, use Node 22.15 and the locked development tools:

```sh
sdk=examples/device-app-ontology/sdk
python3 "$sdk/generate.py"
python3 "$sdk/generate.py" --check
npm --prefix "$sdk" ci --ignore-scripts --no-audit --no-fund
npm --prefix "$sdk" run check:ontology
```

The check type-checks the local `.mts` files and uses official
`@osdk/maker@0.94.0` to validate and convert the definitions to ontology IR.
It compares the API names, primary keys, title properties, scalar types,
both link directions, cardinality and foreign-key mappings against the
generated JSON, and verifies the IR has no actions. The dedicated TypeScript
configuration skips checking dependency declaration internals, which pull
in Blueprint's React declarations. It still checks the adapter against
Maker's API types. The runtime test rejects fetch calls. This evidence
covers local model validation and conversion with the synthetic fixture.
Foundry deployment, authentication, datasource provisioning and live
cardinality enforcement are outside this check. Maker is a development
dependency. Kotoba's native query and generated SDK wire are unchanged.
[Official Maker README](https://github.com/palantir/osdk-ts/blob/main/packages/maker/README.md).

## Kanji #454 local HTTP compatibility

Run the loopback test after building the native executable:

```sh
PYTHONPATH="$sdk/generated/python" PYTHONDONTWRITEBYTECODE=1 python3 "$sdk/test/check-http.py" --native "$scratch/native/query.native"
```

The stub binds an ephemeral port on `127.0.0.1`. The test seeds two synthetic
ontologies with the successful native reads and compares their HTTP responses
against the shared fixture. The native client remains the query implementation.

All paths below are under `/api/v2/ontologies`. Path segments are
percent-encoded, including a slash within an inventory key.

| GET path | Checked response |
| --- | --- |
| Collection root | `data` contains both snapshot ontology names |
| `/{ontology}` | Ontology metadata with `apiName` |
| `/{ontology}/objectTypes` | `data` contains the inventory and app types |
| `/{ontology}/objectTypes/deviceInventory` | Metadata with `primaryKey: "id"` |
| `/{ontology}/objects/installedApp` | `data` exposes installed-app primary keys |
| `/{ontology}/objects/deviceInventory/{device/scope}` | Inventory object with `__primaryKey` |
| `/{ontology}/objects/deviceInventory/{device/scope}/links/installedApps` | `data` contains the native rows and provenance in order |

The six successful fixture cases each map to a linked-object read. These
include both empty inventories, scope isolation and the second snapshot.
The unobserved case has no inventory object in the HTTP projection and the
stub returns HTTP 404 with `NOT_FOUND` / `ObjectNotFound`. The two swapped-CID
controls are native wire tests because GET requests use an already staged
snapshot. The stub also exercises a 405 write refusal. Both errors have
`errorCode`, `errorName`, `errorInstanceId` and `parameters`.

These are stub results. They cover the HTTP paths, local JSON shapes and test
projection. Pagination, selectors, authentication, and real Yataverse
execution need separate evidence. [Foundry v2 objects](https://www.palantir.com/docs/foundry/api/ontologies-v2-resources/ontology-objects/list-objects) ·
[Linked objects](https://www.palantir.com/docs/foundry/api/ontologies-v2-resources/linked-objects/list-linked-objects) ·
[Foundry error envelope](https://www.palantir.com/docs/foundry/api/general/overview/errors).
