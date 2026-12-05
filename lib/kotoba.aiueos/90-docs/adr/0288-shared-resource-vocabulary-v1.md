# ADR-0288 — One resource vocabulary for AIUEOS and Awai OS: kotoba.resource.v1

Date: 2026-12-05

## Status

Accepted 2026-12-05 for the vocabulary v0.1 and its place. Owner decisions in this session (JUN-1585): the source of truth lives in
`lib/kotoba.grant` (roadmap §6.1), and its namespace is `kotoba.resource.v1` (roadmap §6.2). The vocabulary itself is `:status
:candidate`: kinds marked `:proposed` and types marked `:wire :new` can still change before anything reads them. Roadmap §6.3–§6.5 stay
open.

Plan: `network-awai/network-awai-apex` `docs/resource-ontology-roadmap.md`, Phase 1. Tracking: JUN-1541 (plan), JUN-1542 (Phase 0,
kotoba#1388), JUN-1585 (this ADR).

## Context

AIUEOS, grant and Awai OS each name resources their own way: grant's capability keywords and closed key sets
(`grant.authority`), AIUEOS's host imports and guest broker ops, the `kotoba.app.client-runtime.v1` descriptor's calls and operations,
Tauri capabilities, Android permissions and SELinux types. Phase 0 (kotoba#1388) recorded all of them in
`lib/kotoba.grant/resources/aiueos/resource_crosswalk.edn`: 89 entries, 13 `:unmapped`. Grant has three decision shapes and three
receipt shapes. There was no single place that said what a resource kind, a grant or a decision is.

## Decision

1. **One vocabulary, as data.** `lib/kotoba.grant/resources/aiueos/resource_ontology_v1.edn` is the source of truth for
   `kotoba.resource.v1`: ten categories, the resource kinds (keyword, category, `:existing` or `:proposed`), grant's six effect
   classes and the kinds that carry each, the seven platforms a kind is bound on, and nine object types with their fields.
2. **Types.** `ResourceKind` is the enum of the kind keywords. The object types are `Principal`, `Resource`, `Operation`, `Grant`,
   `Consent`, `Decision`, `Receipt`, `PlatformBinding` and `Quota` (roadmap §4). Each field has a key, a type and whether it is
   required.
3. **No wire key changes.** A type marked `:wire :existing` uses grant's keys as they are: `Principal` is
   `grant.authority/principal-keys`, `Grant` is `grant.authority/grant-keys`, `Receipt` is `grant.authority/receipt-input-keys`, with
   the same required keys, and `Decision` uses the `:decision/*` keys `grant.authority` and `grant.causal-trust` return. A type marked
   `:wire :new` (`Resource`, `Operation`, `Consent`, `PlatformBinding`, `Quota`) uses its own namespace and has no runtime reader yet.
   grant's resource selectors (`[:object/id "bafy…"]`) are unchanged; `Resource` names an instance, it does not replace them.
4. **Generated forms.** `scripts/gen_resource_ontology.py` writes `generated/resource-v1/`: a JSON Schema (draft 2020-12), a `.cljc`
   namespace `kotoba.resource.v1` with the data, and a `.mts` module with TypeScript types and constants. In JSON and TypeScript a
   keyword is a string without its colon (`"net/fetch"`). The committed files must match the generator byte for byte
   (`--check`); the "Resource ontology" workflow runs it on changes. The generator is hosted tooling (Python, standard library):
   it is not in any native build, gate or runtime path, and the workflow is not a required check.
5. **The crosswalk uses the vocabulary.** The crosswalk no longer defines kinds, categories or effects; it names the vocabulary
   (`:vocabulary`) and every `:maps-to` kind must be defined there. Its sources are the vocabulary's platforms. A mapped crosswalk entry
   is a `PlatformBinding`.
6. **Not an authority.** Nothing in grant, AIUEOS or Awai OS reads the vocabulary or its generated forms to decide, grant or enforce.
   Enforcement stays where it is: the grant broker and link-time import limits in AIUEOS; Android permission, SELinux and Keystore in
   Awai OS. `Consent` records what a user approved; it never creates or broadens an approval, and the consent protocol stays with the
   canonical client-runtime broker (`each-operation`).

## Checks

- `grant.resource-ontology-test`: the `:wire :existing` types equal `grant.authority`'s key sets and required keys; `Decision`'s status
  is `allow | deny | challenge`; new types do not reuse an existing namespace; nested type references resolve; every kind has a known
  category and status; the effect classes equal `policy_contract.edn`'s; `:effects :network` equals `grant.policy/network-reaching-caps`.
- `grant.resource-crosswalk-test`: as in Phase 0, now reading kinds from the vocabulary, plus the crosswalk's sources equal the
  vocabulary's platforms.
- `python3 lib/kotoba.grant/scripts/gen_resource_ontology.py --check`.

Local run and negative controls: `lib/kotoba.grant/docs/evidence/resource-ontology-v1-20261205.edn`.

## Consequences

- A capability, effect or key added to grant without a matching vocabulary change fails a test.
- Device / App / Installation from `examples/device-app-ontology` are mapped onto these types in JUN-1586 (Phase 1b), without changing
  that example's frozen v0.1 wire or hashes. `network-awai-apex` gets a reference ADR in JUN-1587 (Phase 1c); Awai OS does not copy the
  vocabulary.
- Phase 2 unifies grant's decision and receipt shapes onto `Decision` and `Receipt`; until then the aiueos policy shapes (`:grant` /
  `:deny`) and the causal-trust receipt stay as they are.
