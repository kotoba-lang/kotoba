# Experimental / Proposed: 7 S-Form OaC Extension Forms (`oac-ext7`)

> **Status: `proposed` / `experimental` (`proposalOnly: true`, `grantsAuthority: false`, `Data != Authority`)**
>
> Additive prototype companion to [`docs/ADR-kotoba-oac-7-extension-forms.md`](../../docs/ADR-kotoba-oac-7-extension-forms.md) (`KOTOBA-1034`, `KOTOBA-1144`, `KOTOBA-1123`, `item:1861`). Derived from `network-awai/network-awai-apex` PR `#741` (`feat/oac-track5-kotoba-mts-rnd`).

## Boundary

- Canonical `lang/pure-form.edn`, `lang/pure-form.ipldsch`, `lang/guest-grammar.edn`, `lang/ontology-as-code.kotoba`, and `lang/typed-mts-osdk.edn` are owned by **`kotoba-lang/kotoba-lang`** and are **not modified** by this directory.
- Vendored `resources/kotoba/lang/guest-grammar.edn` in `kotoba-lang/kotoba` is **not modified** (`test/kotoba/guest_grammar_vendor_test.cljk` pin intact).
- Zero new external runtime dependencies (`KOTOBA-262`). Zero `.sh` / zero `.mjs` scripts.

## Exact 7 Proposed Extension Forms

1. `state-machine`
2. `invariant` *(shape overlap with core `kotoba/oac/v1` `(invariant ...)` flagged in ADR for ratification)*
3. `policy-rule`
4. `schema-constraint`
5. `ast-guard`
6. `capability-contract`
7. `conformance-vector`

## Files

| File | Purpose |
| --- | --- |
| `schema-proposed.edn` | Additive EDN schema definition for the 7 proposed forms (labeled `:experimental true`, `:status :proposed`) |
| `schema-proposed.ipldsch` | Additive IPLD Schema projection onto unchanged `lang/pure-form.ipldsch` `Form` / `Call` / `Tagged` |
| `fixtures/valid-egress-and-approval.kotoba` | Minimal valid pure-form fixture matching PR `#741`'s `egress-checked-fetch + human-approved-action` slice |
| `fixtures/invalid-missing-invariant.kotoba` | Negative fixture: `state-machine` lacks invariant coverage / `capability-contract` references undeclared invariant |
| `fixtures/invalid-unguarded-effect.kotoba` | Negative fixture: effectful `action` lacks capability/token guard and `capability-contract` allows raw bypass |
| `fixtures/invalid-non-exhaustive-policy.kotoba` | Negative fixture: `policy-rule` set omits mandatory `forbid` coverage for high-risk non-human actor / denied target |
| `fixtures/invalid-non-pure-form.kotoba` | Negative fixture: refused reader dispatch `#(` rejected with exact `line:col` span |
| `validate.mts` | Pure zero-dependency TypeScript validator (`.mts`) verifying pure-form admission, schema shapes, cross-references, fail-closed rules, and all fixtures |

## Run

Requires Node with built-in TypeScript `.mts` support (tested with Node `v26.0.0`, zero install, zero network, zero `.mjs`):

```text
node examples/oac-ext7/validate.mts
```

Exit code `0` means the valid fixture passed and every negative fixture was rejected with its expected error code(s).
