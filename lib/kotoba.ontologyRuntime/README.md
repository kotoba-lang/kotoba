# `kotoba.ontologyRuntime` (KOTOBA-1035)

Local, pure, content-addressed Kotoba runtime implementing the Foundry-only
OSDK parts described in
[`docs/ADR-kotoba-ontology-runtime-local-foundry-parts.md`](../../docs/ADR-kotoba-ontology-runtime-local-foundry-parts.md).

## Modules

- `kotoba.ontology-runtime.schema`: strict fail-closed `load-ir` for
  `@osdk/maker` IR maps (ObjectTypes with optional Palantir RIDs,
  LinkTypes 1:1 / 1:N / M:N with `<objectType>_<relation>` join-table mapping,
  InterfaceTypes with conformance checks, ValueTypes with constraint checks,
  ActionTypes, QueryTypes) producing a deterministic DAG-CBOR `:schema-cid`.
- `kotoba.ontology-runtime.store`: datom storage over `datalog.index` /
  `arrangement`, immutable content-addressed commit snapshots, non-destructive
  read-time `branch` and `scenario` overlays, and CIDv1 SHA-256-verified
  Awai FS CARv1 snapshot roundtrip (`ayatori.awai-fs-car`).
- `kotoba.ontology-runtime.query`: Datalog-backed ObjectSet query engine
  (`object-set`, `interface-object-set`, `where`, `search-around`, `order-by`,
  `limit`, `page-size`, `fetch-page` with reproducible tokens, `aggregate`).
- `kotoba.ontology-runtime.actions`: step-bounded data-driven action
  evaluation (`validate-action`, `apply-action`, `:validate-only?`, guarded
  state transitions, ValueType constraint checks, explicit capability gates).
- `kotoba.ontology-runtime.functions`: content-addressed read-only Ontology
  SQL / Datalog / pure Kotoba function registry (`register-function`,
  `query-types`, `call-function`, explicit capability gates).
- `kotoba.ontology-runtime`: public facade namespace.

## Testing

```bash
# JVM Clojure 1.12+
(cd lib/kotoba.ontologyRuntime && clojure -M:test -i ../../tools/cljk_loader.cljk -e "(require 'kotoba.ontology-runtime.core-test) (clojure.test/run-tests 'kotoba.ontology-runtime.core-test)")
```
