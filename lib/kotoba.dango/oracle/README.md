# dango cljc oracle

`dango` as portable `.cljc`, with no other library in this repository. It is an oracle and the Otehon implementation, **outside the native route**: native builds, gates and runtimes do not depend on it, and nothing falls back to it. The `.kotoba` wire verifiers stay the native path.

| Part | Files |
| --- | --- |
| Chain, caveats, shape | `src/dango/` |
| The value codec dango needs (`kotoba.value.v1` subset) and CID | `src/dango/value.cljc`, `cid.cljc` |
| Scope lattice, SHA-2, Ed25519 | `src/authority`, `sha2`, `ed25519`, `x25519`: copies of this repository's `.cljk`, without the `ns` attribute map |
| Revoked-CID store | `src/authority/revocation.cljc`: set semantics, canonical wire vector, distribution merge; `verify` reads it as `:revoked` |
| Durable revocation log | `src/authority/revocation_log.cljc`: append-only, digest-chained entries (`dango.revocation-log/v1`), replay against an anchored head, `verify` that reads the log on every call and refuses `:dango/revocation-store-unreadable` when it cannot |
| Launch-delegation profile | `src/dango/launch_delegation.cljc`: how a desktop launch delegation (Bot item 1321, scope digest from the client runtime's `clientLaunchDelegationScope`) becomes a host-signed root block; `tools/launch_delegation_vectors.clj` writes `vectors/launch-delegation-chain-v1.json` for host verifiers in other languages |

It also adds web3 roots. `chain/root-for-external-signer` has a wallet or passkey sign `chain/root-message`, which names the root CID and cannot pass as a login. The verifier checks it through a trusted `:root-verifier` the host supplies. ERC-191, ERC-1271 and WebAuthn checks belong in that function, not here.

## Check

```bash
clojure -M -e '(load-file "test/run.cljc")'
```

```bash
nbb test/run.cljc
```

`test/dango/vectors_data.cljc` pins bytes, signatures and CIDs from the `.cljk` reference. A difference is a finding: report it, don't align it.

```bash
clojure -M tools/launch_delegation_vectors.clj check   # or without `check` to rewrite the file
```

`test/run.cljc` prints its counts and exits nonzero when anything fails or errors, so a CI job can rely on the exit code directly.

## Limits

- The portable Ed25519 is not written to be constant-time, so a signer holding a valuable key should use the platform's.
- 175 assertions (120 before the revocation log and the launch-delegation profile). nbb: 175 pass, 0 fail (about 3.5 minutes); JVM: 175 pass, 0 fail (about 1 minute). Babashka takes about an hour (interpreted Ed25519); this revision's bb run is pending.
- No token format stability promise exists beyond these vectors. The revocation log covers persistence format, replay and the head anchor; where the bytes and the anchor are stored, and distribution transport, stay the host's job. Per-surface facts are mapped onto the closed vocabulary in west-manifest (`surface-facts-policy.mts`), not added here; the OS broker is host code (cloud-itonami/itonami).
