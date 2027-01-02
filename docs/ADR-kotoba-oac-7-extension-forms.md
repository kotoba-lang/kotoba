# ADR: Proposed 7 S-Form Extension Forms for Single-Source 4-Layer OaC

- Status: **proposed** (`proposalOnly: true`, `grantsAuthority: false`, `Data != Authority`)
- Date: 2027-01-02
- Issue: `KOTOBA-1034`
- Related issues: `KOTOBA-1144` (parent `KOTOBA-1123`), `KOTOBA-1128`, `KOTOBA-1138`, `AWAI-5166`, `KOTOBA-985`, `KOTOBA-238`, `KOTOBA-262`
- Bot item: `item:1861`
- Primary key: `kotoba-lang/kotoba:docs/ADR-kotoba-oac-7-extension-forms.md`
- Source proposal: `network-awai/network-awai-apex` PR `#741` (`feat/oac-track5-kotoba-mts-rnd`)
  - `docs/research/oac-single-lang-rnd/ADR-PROPOSAL.md`
  - `docs/research/oac-single-lang-rnd/ROADMAP.md`
  - `docs/research/oac-single-lang-rnd/RESULT.md`
  - `ontology/otehon/single-lang-rnd/module.kotoba`
  - `ontology/otehon/single-lang-rnd/canonical-ir.mts`
  - `ontology/otehon/single-lang-rnd/lower-from-kotoba.mts`
- Additive prototype schema & fixtures (this PR): [`examples/oac-ext7/`](../examples/oac-ext7/README.md)

> **Lifecycle notice (`owner-gates-policy` rule 8 / `KOTOBA-238`):** This ADR is strictly **`proposed`**. It MUST NOT be moved to `accepted` without deterministic ontology evaluation, upstream `kotoba-lang/kotoba-lang` conformance adoption, and explicit acceptance conditions recorded below. Nothing in this ADR grants execution, network, deploy, or merge authority (`Data != Authority`).

## Context

`KOTOBA-1128`, `KOTOBA-1138`, and `AWAI-5166` showed that separating prose rules, runtime implementations, state-machine invariants, and policy guards allows both humans and LLM agents to omit critical checks (for example, `18/35` After-arm trials checked hostnames while skipping redirect checking and failed `0/18`). Meanwhile, maintaining four separate external specifications (TypeSpec + Quint + Cedar + Semgrep) requires four syntaxes, four toolchains, and manual drift control.

Under `KOTOBA-1034` (`kotoba-lang/kotoba-lang` `ADR-0001`, `lang/typed-mts-osdk.edn`, `:status :accepted` 2027-01-01), Kotoba already defines a thin typed `.mts` lowering path and dual-boundary Capability Kit over pure S-Form inputs.

In `network-awai/network-awai-apex` PR `#741` (`KOTOBA-1144`), a single-source 4-layer R&D vertical slice (`egress-checked-fetch + human-approved-action`) demonstrated byte-identical canonical IR lowering (`SingleLangIrV1`, `20,022` bytes, SHA-256 `f67b486a4d98efda545893afdc391f83370929b84fd518ba55a8afd31c0fd0ac`) from both:

- Representation A: pure Kotoba S-Form (`module.kotoba`)
- Representation B: typed Otehon `.mts` DSL (`module.otehon.mts`)

Of the `66` IR declarations in that slice, `21` used existing `kotoba/oac/v1` core forms (`class`, `property`, `relation`, `action`), and `45` used **7 proposed extension forms** tagged `"proposed-oac-extension"`.

## Repository Boundary

The authoritative language specification files live in **`kotoba-lang/kotoba-lang`**, not in `kotoba-lang/kotoba`:

| Surface | Canonical Owner | Status in This PR |
| --- | --- | --- |
| `lang/pure-form.edn`, `lang/pure-form.ipldsch` | `kotoba-lang/kotoba-lang` | **Unchanged** (referenced read-only) |
| `lang/guest-grammar.edn` | `kotoba-lang/kotoba-lang` (vendored copies pinned in `kotoba-lang/kotoba`) | **Unchanged** (`guest_grammar_vendor_test.cljk` pin intact) |
| `lang/form-ontology.edn`, `lang/ontology-as-code.kotoba` | `kotoba-lang/kotoba-lang` | **Unchanged** (referenced read-only) |
| `lang/typed-mts-osdk.edn`, `lang/adr-registry.edn` | `kotoba-lang/kotoba-lang` | **Unchanged** (referenced read-only) |
| Proposed extension ADR, schema snapshot, fixtures, validator | `kotoba-lang/kotoba` (`docs/`, `examples/oac-ext7/`) | **Added (strictly additive, `proposed`)** |

Promotion of the 7 extension forms into canonical `kotoba/oac/v1.x` (or a separate extension profile) belongs in a follow-up PR in `kotoba-lang/kotoba-lang`, followed by vendored sync where applicable.

## Proposed Decision: The 7 S-Form Extension Forms

This ADR proposes adding the following **7 additive S-Form declaration heads** inside `(ontology ...)` under an experimental profile namespace (`kotoba/oac-ext7/v0-proposed`), without altering any existing core form, reader rule, or `payload-v2` Definition CID:

| # | Form Head | Layer | Existing `kotoba/oac/v1` Relationship | Purpose & Required Slots |
| ---: | --- | --- | --- | --- |
| 1 | `state-machine` | Design | New head (no collision) | Declares a bounded finite-domain state machine (`:kind`, `:states`, `:initial-state`, `:terminal-states`, plus domain contract map such as `:egress-contract` or `:approval-contract`). |
| 2 | `invariant` | Design | **Shape overlap — see Reconciliation below** | Declares a hard-fail safety invariant bound to a state machine (`:kind`, `:target-machine`, `:severity :hard-fail`, `:statement`). |
| 3 | `policy-rule` | Policy | New head (no collision) | Declares a Cedar-style `permit` / `forbid` rule evaluated default-deny with `forbid`-overrides-`permit` (`:effect`, `:action`, `:condition`, `:rationale`). |
| 4 | `schema-constraint` | Spec / Schema | New head (no collision) | Declares a CUE-style closed value constraint on an existing property (`:kind`, optional `:min`, `:max`, `:values`, `:const-value`). |
| 5 | `ast-guard` | Static / Track 2 | New head (no collision) | Declares a banned ambient/unsafe API pattern and its required replacement capability (`:banned-api`, `:reason`, `:replacement-capability`, `:severity :error`). |
| 6 | `capability-contract` | Impl / Boundary | New head (no collision; complements `:kotoba/Capability`) | Declares a branded TS / private-field Rust capability token enforcing named invariants (`:brand-symbol`, `:mint-function`, `:enforces-invariants`, `:raw-bypass-forbidden true`). |
| 7 | `conformance-vector` | Verification | New head (no collision) | Declares a shared cross-target (TS + Rust + future Amu) test vector (`:kind`, `:description`, `:expect-allow`, `:expected-code`, plus domain fields). |

### Overlap Reconciliation: `invariant` vs Core `kotoba/oac/v1`

Inspection of `kotoba-lang/kotoba-lang/lang/ontology-as-code.kotoba` (`kotoba/oac/v1`) confirms that **6 of the 7 heads are completely new**, while **`(invariant ...)` already exists** in core `kotoba/oac/v1` (lines 809–905, 17 declarations) with a different slot shape:

- **Core `kotoba/oac/v1` `(invariant ...)`**: `(:layer :L0|:L1|:L2)`, `(:severity :reject)`, `(:code :oac/...)`, `(:meaning "...")`.
- **PR `#741` proposed `(invariant ...)`**: `(:kind ...)`, `(:target-machine :sm/...)`, `(:severity :hard-fail)`, `(:statement "...")`.

Before upstream ratification in `kotoba-lang/kotoba-lang`, one of three explicit resolutions must be chosen via a scored `DesignDecision` (`KOTOBA-1034` / `design-decision-policy.mts`):

1. **Additive optional-slot extension (preferred candidate)**: Keep core `(invariant ...)` intact; allow an optional `:target-machine` / `:kind` / `:statement` extension profile (or map `:statement` -> `:meaning` and `:severity :hard-fail` -> `:severity :reject`).
2. **Separate head name**: Rename the state-machine invariant form (e.g., `machine-invariant` or `sm-invariant`) so core `(invariant ...)` remains single-shape.
3. **Profile-gated head**: Admit PR `#741`'s shape strictly inside `kotoba/oac-ext7/v0-proposed` modules, never mixed with core `kotoba/oac/v1` modules.

This PR keeps the exact PR `#741` head name **`invariant`** inside the isolated `examples/oac-ext7/` experimental profile so parity with PR `#741` is preserved while flagging the overlap honestly for ratification.

## Mapping to `lang/pure-form.edn` & `lang/pure-form.ipldsch`

All 7 forms are strictly **pure Kotoba S-Forms** requiring **zero reader changes**:

- **Admitted tokens**: `( ) [ ] { } #{ } string integer bool keyword symbol ; comment`
- **Refused tokens**: `#? #( #_ ' \` ~ @ ^ \\` (rejected with exact `:form/r` `line:column` diagnostic spans, matching `lang/pure-form.edn`)
- **IPLD Data Model encoding**: Every extension form encodes directly using existing `lang/pure-form.ipldsch` `Form`, `Call`, and `Tagged` constructors (`{"sym" ...}`, `{"kw" ...}`, `{"vec" ...}`, `{"map" ...}`):
  - Top-level declaration `(state-machine :sm/egress-fetch (:kind :egress-fetch) ...)` is a `Call` whose head is `{"sym" "state-machine"}`, identifier is `{"kw" "sm/egress-fetch"}`, and remaining items are clause `Call`s.
  - Clause values are standard `String`, `Int`, `Bool`, `Keyword`, `Vector`, or `FormMap` nodes.
  - Schema sketch: [`examples/oac-ext7/schema-proposed.ipldsch`](../examples/oac-ext7/schema-proposed.ipldsch).
- **Identity separation (`lang/form-ontology.edn` / `lang/code-identity.edn`)**:
  - A form's source block CID addresses the exact pure-form bytes.
  - `payload-v2` Definition CID addresses checked typed KIR meaning and is **completely unchanged** by these inert ontology declarations.
  - Generated `.mts`, `.rs`, and Markdown spec projections are derived artifacts, never Definition CIDs.

## Bidirectional Lowering (`KOTOBA-1034` Alignment)

The 7 forms participate in the bijective IR bridge demonstrated in PR `#741`, aligned with `KOTOBA-1034` (`ADR-0001`):

| Target | Lowering Direction | Current Status | Notes |
| --- | --- | --- | --- |
| Canonical JSON IR (`awai.oac.single-lang-ir.v1`) | `module.kotoba` <-> IR <-> `module.otehon.mts` | Demonstrated in PR `#741` | Byte-identical `20,022` B (`sha256: f67b486a...0ac`) across Representation A and Representation B |
| Typed `.mts` (`:typed-mts` / `:restricted-mts`) | IR -> branded TS capability interfaces, policy evaluator, conformance runner | Demonstrated in PR `#741` (prototype emitter) | Uses branded tokens (`CheckedHttpCap`, `VerifiedGrantCap`) + Track 2 `ast-guard-manifest.json`; `tsc --strict` rejects raw bypasses (`TS2741` x2, `TS2554` x1). Full Amu `:form/r` -> v3 SourceMap integration remains follow-up. |
| Rust | IR -> private-field newtypes, policy evaluator, conformance tests | Demonstrated in PR `#741` (`rustc 1.98.0` on `gad@gad`) | `16/16` shared conformance vectors passed (`0.00s`). |
| Amu native / Wasm | IR / `.kotoba` -> Amu lowering & optional L3 proofs | **Phase C (future)** | Scoped only to small high-stakes kernels (e.g., redirect hop policy, grant verification state machine, ledger conservation); host OS DNS/TLS/proxy remains outside formal proof. |

### `:form/r` Span Preservation

The additive validator ([`examples/oac-ext7/validate.mts`](../examples/oac-ext7/validate.mts)) preserves `(line, column, offset, length)` spans on every parsed S-Form node so diagnostics map cleanly to exact `.kotoba` locations. Wiring these spans into Amu's v3 SourceMap emitter (`KOTOBA-1034` pillar 3) is tracked for Phase B.

## Non-Breaking Compatibility Boundaries

1. **Zero changes to existing core grammar**: `lang/pure-form.edn`, `lang/pure-form.ipldsch`, `lang/guest-grammar.edn`, `resources/kotoba/lang/guest-grammar.edn`, `vendor/grammar/`, and `lang/ontology-as-code.kotoba` are untouched.
2. **Zero changes to `payload-v2` Definition CID** or elaboration contracts.
3. **Zero new external runtime dependencies** (`KOTOBA-262`).
4. **Zero `.sh` and zero `.mjs` scripts** (validator is pure `.mts`).
5. **Opt-in experimental profile only**: Existing OaC modules and CI gates ignore `kotoba/oac-ext7/v0-proposed` unless explicitly validated by `examples/oac-ext7/validate.mts`.
6. **`Data != Authority`**: Declaring a `policy-rule`, `capability-contract`, `ast-guard`, or `conformance-vector` confers zero runtime, network, deployment, or approval authority.

## PR `#741` Verification Context & Honest Limitations

Measured results cited from `network-awai/network-awai-apex` PR `#741` (`RESULT.md`, `KOTOBA-1144`):

- Parity: `module.kotoba` and `module.otehon.mts` lowered to identical canonical IR (`20,022` bytes, SHA-256 `f67b486a4d98efda545893afdc391f83370929b84fd518ba55a8afd31c0fd0ac`).
- Bounded model check: `660` states (`180` egress + `480` approval), `0` counterexamples.
- Policy equivalence: `250` finite tuples, `equivalentToDesign: true`, `0` loopholes.
- Conformance vectors: TS `16/16` (`Node v26.0.0`), Rust `16/16` (`rustc 1.98.0` on `gad@gad`).
- Strict `tsc 7.0.2`: `0` errors on positive generated runtime; `3/3` compile errors on negative misuse fixture (`TS2741` x2, `TS2554` x1).
- Mutation tests: `4/4` caught (`M1` loopback redirect, `M2` skip live grant lookup, `M3` widen `forbid` exception, `M4` raw bypass allowed).
- **Explicitly unmeasured**: Live LLM pass-rate improvement of branded capability tokens over `KOTOBA-1128`'s shared-helper baseline (`16/40` overall, `16/17` when `fetchChecked` was called) remains **`unmeasured`** pending a follow-up A/B trial (`AWAI-18`).

## Acceptance Conditions for Promotion (`proposed` -> `accepted`)

This ADR stays `proposed` until **all** of the following hold:

1. **Overlap resolution**: Scored `DesignDecision` resolves the `(invariant ...)` slot overlap with `kotoba-lang/kotoba-lang/lang/ontology-as-code.kotoba` (`kotoba/oac/v1`).
2. **Upstream schema & conformance PR**: `kotoba-lang/kotoba-lang` accepts the additive extension profile (`kotoba/oac/v1.x` or `kotoba/oac-ext7/v1`) with positive and negative conformance tests for all 7 forms and zero changes to `payload-v2` Definition CID.
3. **Amu SourceMap round-trip**: `KOTOBA-1034` pillar 3 maps `tsc --strict` diagnostics from emitted `.mts` back to exact `.kotoba` `(line, column)` spans for all 7 extension forms.
4. **Live parity slices**: At least 3 production vertical slices pass byte-identical dual lowering (`sha256(lower(module.kotoba)) === sha256(lower(module.otehon.mts))`) in CI.
5. **Follow-up LLM benchmark (optional evidence for ergonomic claims)**: Do not claim quantitative LLM pass-rate improvements until a live A/B benchmark replaces the `unmeasured` baseline.

## Open Questions for `KOTOBA-1034` Ratification

1. Should PR `#741`'s `(invariant ...)` be unified into core `kotoba/oac/v1` `(invariant ...)` via optional slots (`:target-machine`, `:kind`, `:statement`), renamed (e.g., `machine-invariant`), or scoped strictly to a sub-profile?
2. Should `conformance-vector` remain inside the same `.kotoba` module as ontology declarations, or live in a sibling `*-conformance.kotoba` file to avoid bloating module source-block CIDs when only test vectors are added?
3. What closed enum governs `:condition` in `policy-rule` and `:kind` in `state-machine` / `invariant` once modules beyond `egress-fetch` and `approval-gate` are authored (declarative expression AST vs registry-declared predicate keywords)?
4. How should `ast-guard` relate to `lang/typed-mts-osdk.edn`'s `:restricted-mts` forbidden token scan so there is a single source of truth for banned APIs?
5. Should `schema-constraint` be merged into `property` metadata or remain a separate top-level form for independent reuse across refined profiles?
