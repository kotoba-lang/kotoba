# ADR - kotoba.ontologyRuntime: local equivalents of the Foundry-only OSDK parts

- **Status**: Proposed (design only; no library code yet)
- **Date**: 2026-12-08
- **Linear**: KOTOBA-1035
- **Related**: `ADR-repository-boundaries.md`, `ADR-kotoba-library-monorepo-and-lexicon-events.md`,
  `lib/kotoba.ontology/README.md`, network-awai/awai-os `android/desktop/pc-ab-device/osdk/`,
  network-awai/app-itonami-yataverse `src/osdk/`

## Context

**Who uses the OSDK.** About 38 projects under the owner's forest write their ontologies with the Palantir
TypeScript OSDK and read and write them through it: `@osdk/maker` for definitions, `@osdk/client` for access.
The awai-os fleet and decision OSDK (`osdk/ontology.mts`, `decision-ontology.mts`, `disk-ontology.mts`) is a
typical case.

**What the hosted stack provides.** Some of what the OSDK exposes only works against a hosted Foundry stack:

| Foundry-only part | What our code wants from it | Today, locally |
|---|---|---|
| Ontology deploy (OMS) | Load the maker IR (`ontology.json`) as the live schema | Yataverse `fromMakerIr` (TS) |
| Object Storage V2 | Durable objects keyed by primary key, with edits | Yataverse in-memory store + JSON snapshot + edit journal |
| Object sets, search, aggregate, links | `where`, `$in`, `fetchPage`, link traversal, counts | Yataverse server (covered) |
| Action service | Submission criteria (`comparison`/`and`/`or`/`not` over parameters and object properties), logic rules, validate-only, returned edits | Yataverse applies actions; criteria evaluation partial |
| Functions (`defineFunction`, discovery `@foundry/functions-typescript-osdk-discovery`, runtime) | Computed scores and derived values exposed as query types | **None.** `queryTypes` is empty. awai-os keeps formulas as `ScoreFunction` rows instead (`decision-ontology.mts:190`) |
| Interfaces, value types | Shared shapes across object types | **None** (empty lists) |
| OAuth, per-user authorization | Who may run which action | One loopback bearer token, no users. Actions only record (awai-os AWAI-4003) |
| Subscriptions | Live object updates | Yataverse WebSocket |

The gap that blocks real work is the **Functions** row. A further gap is that the local stand-in is a
TypeScript host program, so nothing about the ontology is content-addressed or runs on the Kotoba native path.

Kotoba already has most of the parts:

| Lib | What it provides |
|---|---|
| `kotoba.ontology` | Object-type registry and provenance tags, which is the object-type layer |
| `kotoba.datalog` | Storage-free Datalog with covering indexes, recursion, negation and aggregates |
| `kotoba.datomModel` | `transact`, `q`, `pull` and schema-as-datoms |
| `kotoba.kotobaDatom` | Content-addressed, append-only commit DAG |
| `kotoba.contentAddress` | CIDv1 |
| `kotoba.journal` | Append-only journal with replay |
| `kotoba.store` | Capability-guarded storage over an injected filesystem |
| `kotoba.kotobaRegistry` | Extension discovery |

## Decision

Add one pure library, `kotoba.ontologyRuntime` (namespace `kotoba.ontology-runtime`), that gives each
Foundry-only part a local, Kotoba-native equivalent. It is a library, not a server:

- Persistence stays behind an injected store. The durable store is kotobase's role.
- Serving over HTTP is a host's role: murakumo, or the existing Yataverse server as a thin adapter.

This follows `ADR-repository-boundaries.md`.

### Parts

1. **Schema (OMS equivalent).**
   - `load-ir` reads the maker IR JSON (`ontology.json`) into a canonical schema value: object types,
     properties and their types, primary and title keys, links (many-side foreign keys), actions with
     parameters, criteria and rules, interfaces and value types.
   - The canonical value is encoded with DAG-CBOR and named by its CID. That **schema CID** is the
     ontology's version.
   - The reader rejects any IR shape it does not know (fail closed). It does not skip unknown shapes.
2. **Objects (Object Storage equivalent).**
   - Objects are datoms: entity = `[objectType primaryKey]`, attribute = property, value.
   - Writes go through `kotoba.datomModel` `transact` onto a `kotoba.kotobaDatom` commit log, so each
     edit batch has a CID and its parent.
   - The store is injected through `kotoba.store` capabilities. The library never opens a path itself.
3. **Object sets.**
   - An OSDK object-set JSON (`base`, `filter` with `where`/`$in`/`$eq`/`$and`/`$or`/`$not`/ranges,
     `searchAround` links, `aggregate`, paging) compiles to `kotoba.datalog` queries over the datoms.
   - Paging tokens are a stable encoding of (commit CID, last key), so a page is reproducible.
4. **Actions (action service equivalent).**
   - `apply-action` takes a schema, an action apiName, parameters, a commit and a capability.
   - It evaluates the action's submission criteria as data: maker's `comparison`, `and`, `or`, `not`,
     `parameterId` and `objectParameterPropertyValue`, plus the hand-written guarded transitions such as
     awai-os `defineGuardedTransition`.
   - It then runs the logic rules (`addObject`, `modifyObject`, `deleteObject`, link edits) and returns
     `{:result :valid|:invalid, :failed-criteria [...], :edits [...], :commit cid}`.
   - `validate-only` returns the same without writing.
   - Every evaluation is step-bounded.
5. **Functions (Functions runtime equivalent), the main new part.**
   - A function is a Kotoba definition named by its **Definition CID**. It declares its input and output
     types in ontology types (primitives, object references, object sets) and is registered through
     `kotoba.kotobaRegistry`.
   - Discovery comes from the registry, not from `@foundry/functions-*`.
   - `call-function` runs the definition fuel-bounded, with read-only access to one commit. Functions
     cannot write; edits only happen through actions.
   - The schema lists registered functions as **query types**, so `queryTypes` stops being empty and
     `@osdk/client` `queries` can reach them through a host adapter.
   - The awai-os `ScoreFunction` rows (`expected-cost-v1`, `expected-lead-time-v1`, `owner-approvals-v1`,
     `feasible-v1`) become the first functions. The existing TypeScript implementations
     (`decide.mts scoreOption`, `score-explain.mts`) serve as their oracle.
6. **Interfaces and value types.**
   - Both are carried through from the IR.
   - Interface conformance is checked when the schema is loaded.
   - Value-type constraints are checked by `apply-action` before any write.
7. **Authorization.**
   - There is no hosted identity.
   - Every `apply-action` and `call-function` call takes an explicit capability, a `kotoba.store`-style
     value that names the actions or functions it allows. A missing or wrong capability refuses the call.
   - In end-user apps, the browser's per-operation consent from the app-environment contract produces the
     capability. The library never creates or widens one.
8. **Subscriptions.** A subscription is a tail of the commit log filtered by an object set. Delivery is the
   host's job.

### Non-goals

- Pipelines, datasets, transforms, Workshop and Slate.
- Compatibility with hosted Foundry RIDs or with OMS deploy APIs.
- A server, a database engine, or a per-user identity service.

### Language and oracles

- The library source is canonical `.kotoba`. `.cljk` is used only where the kotoba repo still requires it,
  and it must produce the same Definition CIDs.
- Two references serve only as oracles for parity checks: the maker IR emitted by `@osdk/maker`, and the
  Yataverse loopback server's responses. They are not a fallback path, not a required check, and the
  native result never silently reverts to them (AGENTS.md, local reference oracle).

## Phases and acceptance

Each phase is one PR with a check a reviewer can run. The fixtures are the awai-os osdk files at a pinned
commit: `ontology.json`, `decision-ontology.json`, `disk-ontology.json`, `decisions-7735hs.json`, and the
journals.

| Phase | Delivers | Check |
|---|---|---|
| P0 | `load-ir` and the schema CID | All three awai-os IRs load. Object, property, link and action counts match the IR. The same IR gives the same CID twice. An unknown IR field is refused. |
| P1 | Objects and actions (record-only) | Replaying the awai-os fleet journal through `apply-action` gives the same objects as the Yataverse snapshot (oracle diff = 0). The guarded transition refuses `planned → running`. |
| P2 | Object sets | `where`/`$in`/link/aggregate queries used in `osdk-client.mts` return the same primary keys as the Yataverse server. |
| P3 | Functions | `expected-cost-v1` and the Shapley attribution, called as Kotoba functions, reproduce `decide.mts` and `score-explain.mts` on `decisions-7735hs.json` within 1e-9. `queryTypes` lists them. |
| P4 | Capabilities | An action called without a capability, or with one for another action, is refused and writes no datom. |

## Consequences

- **Foundry functions become available locally.** Ontologies written with `@osdk/maker` keep working
  unchanged, and they gain functions and content-addressed versions without a hosted Foundry.
- **The Yataverse server can shrink.** It can become a thin HTTP adapter over this library. That is a
  separate decision in that repository.
- **Open question for the owner.** It is not yet decided whether the library lives under `lib/` in this
  repository or in kotobase, which owns persistence. This ADR places it under `lib/` because it holds no
  storage of its own.
