# Shared security adoption verifier

A repository or library that adopts this verifier stores `security-adoption.edn` at
its root. The verifier runs on the JVM and takes that root as its argument. In
the kotoba repository one command runs it for the repository and for every
library in `lib/` that requires a `kotoba.security.*` namespace under `src/`:

```sh
clojure -M:security-adoption -i tools/cljk_loader.cljk scripts/check-security-adoption.cljk
```

The official check `security-adoption` in `.awai/ci.json` runs it as well. A
library that names a control only in a comment, a test or a script needs no file.

## Where the library comes from

A consumer reaches the security library in one of two ways, and names the same
commit of `kotoba-lang/security` as `:security/git-sha` in both:

- **Git dependency:** `deps.edn` has the repository and that full commit.
- **Bundled library (`:local/root`):** the ledger of the library proves it.
  `imports.json` names the repository and the imported commit, every file has the
  imported bytes or a change recorded with its reason in `local-changes.json`,
  and there is no source file without a record. After loading, no second copy of
  its namespaces may be on the classpath.

The ledger was chosen over a digest in every consumer and over one digest in a
file of its own (KOTOBA-1135, `design-default@2026-12-18.2`: 118 to 97 and 102 points). The ledger
is the record that `scripts/check-libraries.mjs` already reads, so there is no
second one to keep equal. In return, one reviewed entry in the ledger lets a
local change through for all consumers.

## What it refuses

The version 3 command denies floating or mismatched dependency pins, missing
central control namespaces, undeclared security-sensitive entrypoints, and
exceptions without an owner, reason, and unexpired ISO date. Entrypoints are a
map from namespace to the exact controls it must require. The verifier loads
them and inspects the runtime namespace dependency graph, so merely putting a
control on the classpath cannot satisfy the contract.

The verifier also parses every Clojure-family source file under `src/`. Every
namespace importing `kotoba.security.*` must appear in the entrypoint map, and
its exact imported control set must match the declaration. Hidden importers,
stale declarations, and incomplete or inflated edge declarations fail closed.

Reader conditionals are preserved during parsing, so the inventory is the
union of `:clj`, `:cljs`, and other platform branches rather than whichever
branch happens to execute on the CI JVM.

High-confidence sensitive definitions—encryption, decryption, authorization,
authentication, credentials, private keys, secrets, revocation, key rotation,
backup restore, signature verification, and artifact signing—must also appear
in `:sensitive-operations`. Each operation is bound to controls already required
by its entrypoint namespace. This detects sensitive code that attempts to avoid
the central library entirely.

Not every operation with such a name needs a shared control. One that has none
is listed in `:operations-without-control` with the reason, and the reason says
what decides instead:

```clojure
:operations-without-control
{consumer.lease/revoke {:because "Sets the state of a lease value. The caller stores it."}}
```

An entry without a reason, one for an operation that no longer exists and one
that is also bound to a control are refused.

For effects, use `kotoba.security.effect/guard!`, or the lower-level one-shot
`issue!` and `consume!` pair. Grants are opaque identity objects, bound to an
action/resource/digest tuple, removed before validation, and cannot be replayed
or reused after a claim mismatch. The effect callback runs only after the
central decision predicate accepts.
