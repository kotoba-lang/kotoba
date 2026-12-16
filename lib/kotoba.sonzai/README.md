# `kotoba.sonzai` (`lib/kotoba.sonzai/`)

Unified pure-Kotoba S-expression type system, executable & computational
Ontology SDK (`kotoba/oac/v1` + `kotoba.ontology` + `kotoba.ontologyRuntime`),
and bare-metal Amu selfhost core (`aarch64-macos` & `x86_64-aiueos-kernel-v1`).

## Architecture

1. **Amu Selfhost Core (`native/`)**:
   - [`native/sonzai_sform_types.kotoba`](native/sonzai_sform_types.kotoba) —
     8 exported pure `i64` scalar functions covering all 11 scalar types, 10
     compound/effect forms, 10 disjoint typed CID kinds (`:cid/*`), the L0
     pure-form lexical scanner, and the closed 15-head L1 OaC validator.
   - [`native/sonzai_runtime.kotoba`](native/sonzai_runtime.kotoba) —
     8 exported pure `i64` scalar functions covering `ObjectType`/`LinkType`
     admission, `ObjectSet` filters & `search-around` traversals, bounded
     aggregations (`count`/`sum`/`min`/`max`/`weighted-bp`), `sonzai-compute`
     (TOC gap impact, Dijkstra shortest path, `KOTOBA-296` hardware ceiling),
     5-way `kotoba.grant` intersection, and 2-phase capability-gated action
     validation & execution.
   - [`native/sonzai_test.kotoba`](native/sonzai_test.kotoba) —
     Amu selfhost 8-suite positive & fail-closed negative conformance suite.
   - Both `sonzai_sform_types.kotoba` and `sonzai_runtime.kotoba` adhere to the
     `x86_64-aiueos-kernel-v1` object ABI (`<= 8` exports, `<= 5` params, zero
     internal calls to exported shims, pure scalar `i64`/`bool` types).

2. **Portable `.cljk` SDK (`src/kotoba/`)**:
   - `kotoba.sonzai` — unified public facade composing `sform`, `compute`,
     `exec`, `bridge`, `kotoba.ontology`, `kotoba.ontology.connector`, and
     `kotoba.ontology-runtime`.
   - `kotoba.sonzai.sform` — S-form type descriptors, L0 purity scanner, L1
     validator, `:cid/*` slot separation, and DAG-CBOR CIDv1 computation.
   - `kotoba.sonzai.compute` — Datalog/`ObjectSet` queries & aggregations,
     published Ontology SQL / Datalog / Kotoba functions, TOC gap impact,
     Dijkstra shortest path (with `requiresOwner` gate isolation), `KOTOBA-296`
     hardware ceiling enforcement, and 5-way `kotoba.grant` intersection.
   - `kotoba.sonzai.exec` — 2-phase `:validate-only?` / execute actions,
     non-destructive `branch` and `scenario` overlays, immutable commits, CARv1
     persistence, and deterministic `:cid/receipt` generation.
   - `kotoba.sonzai.bridge` — bidirectional interop between `kotoba/oac/v1`
     S-forms, `@osdk/maker` IR (`kotoba.ontology-runtime/load-ir`), and
     `kotoba.ontology` / `kotoba.ontology.connector` provenance tagging.

## Testing

```bash
# Portable .cljk suite (JVM Clojure 1.12+)
(cd lib/kotoba.sonzai && clojure -M:test -i ../../tools/cljk_loader.cljk -e "(require 'kotoba.sonzai-test) (clojure.test/run-tests 'kotoba.sonzai-test)")
```
