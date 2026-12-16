# Foundry IPLD + Ayatori Revision Core Contract (`ayatori.foundry`)

Status: Canonical pure IPLD + Ayatori specification for `kotoba-lang/kotoba` (`lib/kotoba.ayatori`, `AWAI-4438`), companion to `network-awai/app-itonami-yataverse` (`src/ayatori-foundry/`).

## Purpose & Architecture

`ayatori.foundry` replaces Cloudflare Durable Object SQLite coordinator assumptions (`FoundryScenarioRevision` and `FoundryDatasetRevision`) with a pure, content-addressed **IPLD commit DAG** paired with an explicit **HeadCAS** pointer plane and **Ayatori datom materialization**:

1. **Immutable IPLD Block Plane (`block-source`)**:
   - Every scenario revision, publication revision, dataset transaction state, dataset branch head, and dataset schema version is an immutable content-addressed IPLD block verified by SHA-256 CID (`f01711220<sha256-hex>` by default, or caller-injected `:cid-fn` / `:verify-fn`).
   - Every block dereference verifies the content digest against the requested CID fail-closed (`:type :ayatori.foundry/cid-mismatch`).
   - Layout profile validation reuses `ayatori.pack/block-profile!` semantics: `:blocks` must be explicitly declared (`:block-per-object` or `:packed-blocks`, no default), and `:packed-blocks` (CARv2 `0x0401` `MultihashIndexSorted`) is refused fail-closed unless `:object` declares `:range-read` (`:type :ayatori/packed-blocks-without-range-read`).

2. **Mutable Head Pointer Plane (`head-cas`)**:
   - Stores **only** small mutable head CIDs with atomic compare-and-set.
   - Must declare `:capability :conditional-cas` and an approved conditional CAS provider (`:b2-conditional`, `:inga-quorum`, or `:memory-cas`; Cloudflare R2 is retired per `app-itonami-yataverse#407` and the 2026-12-15 Backblaze B2-only policy).
   - Backends declaring `:capability :immutable-range-only` (such as immutable CARv2 range-read archives or S3 gateways returning HTTP `501` on `If-None-Match` / `If-Match` conditional writes) are **refused fail-closed** on every CAS operation with `:type :ayatori.foundry/head-cas-unsupported`.
   - Immutable block storage (CARv2 range-read packs / IPLD blocks) and conditional head coordination (Backblaze B2 S3-compatible conditional ETag CAS with `If-None-Match` / `If-Match`, Inga quorum CAS, or local/in-memory CAS) stay explicitly separated by declared capability, with zero Cloudflare R2 bindings.

3. **Ayatori Query & Visibility Plane (`materialize-foundry-state`)**:
   - Walks verified IPLD commit chains starting from explicit `:roots` or current HeadCAS heads, verifying every block in the DAG fail-closed and projecting into a 4-covering datom index (`:eavt`, `:aevt`, `:avet`, `:vaet`).
   - Follows ADR-2607050500: `materialize-foundry-state` takes **no** `visible?` predicate; every read path (`entity-attrs`, `by-predicate`, `by-predicate-value`, `refs-to`, `datoms`, `query-foundry-datoms`) requires `visible?`, prunes empty attribute/entity maps, and evaluates `(not ...)` clauses strictly over visible datoms so caller A cannot infer caller B's private/redacted drafts.

---

## Canonical Immutable IPLD Schemas

### 1. `:yataverse.foundry.scenario-revision/v1`

| Field | Type | Invariants |
|---|---|---|
| `:schema` | keyword | `:yataverse.foundry.scenario-revision/v1` |
| `:rid` | string | Non-empty scenario RID or main coordinator id |
| `:revision` | string | Non-empty revision token; must change on every transition |
| `:parent-cid` | string \| nil | Previous verified scenario-revision block CID |
| `:basis-cid` | string \| nil | Ontology snapshot basis CID |
| `:envelope-cid` | string \| nil | Out-of-band encrypted envelope CID (required if `:envelope` absent) |
| `:envelope` | string (opt) | Bounded encrypted envelope (`<= 128 KiB` main, `<= 256 KiB` pinned) |
| `:expires-at` | int \| nil | `nil` for main ontology; safe-integer epoch-ms for pinned scenario; category cannot flip across revisions |
| `:main-publication-revision` | string (opt) | Present only when `:expires-at` is `nil` |
| `:owner` | string (opt) | Optional owner subject for visibility isolation |
| `:created-at` | int \| string | Creation timestamp |

### 2. `:yataverse.foundry.publication-revision/v1`

| Field | Type | Invariants |
|---|---|---|
| `:schema` | keyword | `:yataverse.foundry.publication-revision/v1` |
| `:rid` | string | Main coordinator id |
| `:revision` | string | Non-empty revision token; must change when basis changes |
| `:parent-cid` | string \| nil | Previous verified publication-revision block CID |
| `:main-revision` | string \| nil | Main scenario revision validated against |
| `:basis-cid` | string | Non-empty CID string, length `<= 128` |
| `:parent-basis-cid` | string \| nil | Optional parent basis CID string, length `<= 128` |
| `:published-at` | int \| string | Publication timestamp |

### 3. `:yataverse.foundry.dataset-transaction/v1`

| Field | Type | Invariants |
|---|---|---|
| `:schema` | keyword | `:yataverse.foundry.dataset-transaction/v1` |
| `:rid` | string | Unique dataset transaction RID |
| `:dataset-rid` | string | Dataset RID |
| `:branch` | string | Branch name |
| `:owner` | string | Owning principal; private reads/mutations require exact match |
| `:status` | keyword | `:OPEN` \| `:COMMITTED` \| `:ABORTED` |
| `:transaction-type` | keyword | `:APPEND` \| `:UPDATE` \| `:SNAPSHOT` \| `:DELETE` |
| `:parent-cid` | string \| nil | Previous verified tx block CID (head tx or prior open/staged version) |
| `:parent-transaction-rid` | string | Predecessor transaction RID checked against branch head |
| `:anchor` | map | `{:transaction-rid :basis-cid :table}` |
| `:draft` | map \| nil | `nil` or `{:basis-cid :table :anchor :parent-transaction-rid}` |
| `:created-time` | string \| int | Creation timestamp |
| `:closed-time` | string \| int \| nil | `nil` while `:OPEN`; monotonic `>= :created-time` when closed |

### 4. `:yataverse.foundry.dataset-branch-head/v1`

| Field | Type | Invariants |
|---|---|---|
| `:schema` | keyword | `:yataverse.foundry.dataset-branch-head/v1` |
| `:dataset-rid` | string | Dataset RID |
| `:branch` | string | Branch name |
| `:head-transaction-rid` | string \| nil | Latest committed transaction RID on branch |
| `:head-tx-cid` | string \| nil | Verified CID of latest committed tx block |
| `:open-lock-rid` | string \| nil | `nil` when idle; active `:OPEN` tx RID while locked |
| `:parent-head-cid` | string \| nil | Previous verified branch-head block CID |
| `:updated-time` | string \| int | Monotonic update timestamp |

### 5. `:yataverse.foundry.dataset-schema-version/v1`

| Field | Type | Invariants |
|---|---|---|
| `:schema` | keyword | `:yataverse.foundry.dataset-schema-version/v1` |
| `:dataset-rid` | string | Dataset RID |
| `:branch` | string | Branch or schema view identifier |
| `:version-id` | string | Schema version identifier |
| `:schema-cid` | string | Content address of schema payload |
| `:columns` | vector | Ordered column descriptors |
| `:parent-schema-cid` | string \| nil | Previous verified schema-version block CID |
| `:created-time` | string \| int | Creation timestamp |

---

## 1:1 Mapping to `app-itonami-yataverse`

| Yataverse DO / TS (`src/ayatori-foundry/`) | `ayatori.foundry` (`.cljk`) | Return / Error Parity |
|---|---|---|
| `FoundryScenarioRevision.compareAndSet` | `compare-and-set-scenario` | `:committed` / `:conflict` / `:expired`; throws on invalid revision, cap exceeded, category/same-rev transition, or unsupported HeadCAS |
| `FoundryScenarioRevision.alarm` | `expire-scenario!` | `:expired` / `:active` / `:permanent` / `:noop` |
| `FoundryScenarioRevision.compareAndSetPublication` | `compare-and-set-publication` | `:committed` / `:conflict` / `:unchanged`; throws on pinned scenario, invalid revision, or same-rev transition |
| `FoundryScenarioRevision.getMainState` | `get-main-state` | `{:publication ... :revision ...}` verified from `block-source` |
| `FoundryDatasetRevision.create` | `create-dataset-tx` | `:created` / `:open` / `:conflict`; throws on duplicate rid |
| `FoundryDatasetRevision.save` | `save-dataset-tx` | `nil` (non-owner) / `:staged` / `:COMMITTED` / `:ABORTED` / `:conflict`; throws on lock mismatch or commit CAR mismatch |
| `FoundryDatasetRevision.publishImplicit` | `publish-implicit-dataset-tx` | `:committed` / `:open` / `:conflict`; throws on duplicate rid or non-`:COMMITTED` status |
| `FoundryDatasetRevision.abort` | `abort-dataset-tx` | `nil` (non-owner) / `:ABORTED` / `:COMMITTED` / `:conflict`; enforces monotonic `closed-time >= created-time` |
| `FoundryDatasetRevision.getTransaction` | `get-dataset-tx` | Owner-isolated verified tx or `nil` |
| `FoundryDatasetRevision.published` | `list-published-dataset-state` | `{:heads {branch tx-rid} :transactions [...]}` |
| `FoundryDatasetRevision.putDatasetSchema` | `put-dataset-schema` | `:stored` / `:conflict` against optional `expected-head` |
| `FoundryDatasetRevision.getDatasetSchema` | `latest-dataset-schema` | Verified latest or versioned schema block or `nil` |

---

## Ayatori Datom Vocabulary

Entities are named `(foundry-entity-id schema cid)` (e.g. `:foundry.dataset.tx/<cid>`) and indexed across `:eavt`, `:aevt`, `:avet`, and `:vaet`:

- Shared: `:foundry/cid`, `:foundry/schema`, `:foundry/head?`
- Scenario (`:foundry.scenario/*`): `:cid`, `:rid`, `:revision`, `:parent-cid` (VAET ref), `:basis-cid`, `:envelope-cid`, `:envelope`, `:expires-at`, `:main-publication-revision`, `:owner`, `:created-at`, `:head?`
- Publication (`:foundry.publication/*`): `:cid`, `:rid`, `:revision`, `:parent-cid` (VAET ref), `:main-revision`, `:basis-cid`, `:parent-basis-cid`, `:published-at`, `:head?`
- Dataset Transaction (`:foundry.dataset.tx/*`): `:cid`, `:rid`, `:dataset-rid`, `:branch`, `:owner`, `:status`, `:transaction-type`, `:parent-cid` (VAET ref), `:parent-transaction-rid`, `:anchor`, `:anchor-transaction-rid`, `:anchor-basis-cid`, `:anchor-table`, `:draft`, `:draft-basis-cid`, `:created-time`, `:closed-time`
- Dataset Branch Head (`:foundry.dataset.branch/*`): `:cid`, `:dataset-rid`, `:branch`, `:head-transaction-rid`, `:head-tx-cid` (VAET ref), `:open-lock-rid`, `:parent-head-cid` (VAET ref), `:updated-time`, `:head?`
- Dataset Schema (`:foundry.dataset.schema/*`): `:cid`, `:dataset-rid`, `:branch`, `:version-id`, `:schema-cid`, `:columns`, `:column` (cardinality-many), `:parent-schema-cid` (VAET ref), `:created-time`, `:latest?`

## Honest Scope Boundary

`ayatori.foundry` is a pure portable CLJ/CLJS/SCI IPLD revision core and datom projection. Network transport (Backblaze B2 conditional S3 PUT with `If-None-Match` / `If-Match`, Inga quorum RPC, Backblaze B2 HTTP Range, CARv2 archive writing, WebSocket observer fan-out) lives in host adapters (`app-itonami-yataverse` Worker / `ayatori.pack` / `ayatori.remote`).
