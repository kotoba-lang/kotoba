# Accountability tiers

Accountability attaches to **the power an act exercises**, not to the person.
The same principal may act anonymously for one act and as an accountable party
for another (ADR-2610081200). The executable algebra is
`kotoba.protocol.accountability`; R0 is pure data and validation, with no
cryptography.

| Tier | Visible to others | Linkable | Disclosure path |
|---|---|---|---|
| `:t0` | a credential predicate only | never | none |
| `:t1` | pairwise DID + context reputation | within one context | none |
| `:t2` | same as `:t1` | within one context | k-of-n threshold escrow |
| `:t3` | verified identity | always | public log |

## Three layers

- **L0 — invariants.** `tiers`, `externalities` (with `:floor`), `invariants`,
  `disclosure-floor`. Fixed. Neither consensus nor a profile changes them.
- **L1 — policy.** A content-addressed object a graph adopts: act → externality
  → minimum tier, plus open params. `policy-errors` rejects a power act below
  its `:t3` floor, a disclosure threshold below k≥3 / n≥5, and a notice period
  with no maximum. `default-policy` copies every externality default.
- **L2 — profile.** Fills the policy's open params for one jurisdiction,
  industry, or community, names the authorizers that may request a disclosure,
  and may raise a tier. Unknown keys are errors: that is how a profile is kept
  from naming L0. Statutes connect here, never in L0.

## Requirement and meet

`requirement` resolves one binding `{:policy :profile}` for an act at a time
`:at`. A threshold escalation with no threshold set escalates. An act before the
binding took effect is `:retroactive`: a later policy never re-judges an earlier
act. `meet` takes the stricter of several bindings; no binding is
`:accountability-unbound`, not `:t0`.

`kotoba.protocol.govern/decide` runs this check after the chain check, and only
when the intent names an `:action`. The held `:tier` is an unverified claim;
no credential verifier or tier mapping is currently assigned. An absent tier
is `:t0`.

## Disclosure

`disclosure-errors` admits a request only for a `:t2` act, with an act CID, a
warrant CID, an authorizer the profile names, a transparency-log entry, and a
trustee set where no jurisdiction or organisation holds more than one third.
`:t0` and `:t1` return `:no-disclosure-path`. Admissible is not executed: the
k-of-n opening lives elsewhere.

## R1: pairwise DIDs, policy composition, receipt visibility

**Pairwise DIDs** (`kotoba.protocol.pairwise`) give tier `:t1` its meaning: one
root seed, a different `did:key` per context, derived as
`HKDF-SHA256(root-seed, salt "kotoba/pairwise/v1", info context, 32)` → Ed25519
seed. A context is a canonical ref or a reverse-DNS id, never free text.
`binding-errors` rejects one DID in two contexts (`:linked-across-contexts`),
a context bound twice, and the root DID shown as a pairwise DID. Ed25519 keys
and `did:key` encoding live in `org-ietf-ed25519`, not here.

**`compose-policies`** is the meet of whole policies: the union of acts, each
at the stricter tier, and each param at the intersection of ranges. An empty
intersection is `:param-range-empty`; two escalations on different params are
`:escalate-conflict`. The result is derived, not adopted, so it has no id.

**Receipt visibility.** Receipts are always written: an unreceipted key release
is still a custodian offence. `receipt-visibility` makes self-access
(`accessor = owner`, both `did:key`) `:owner-only`; everything else, anonymous
included, stays `:operator`. An owner-only receipt carries only
`owner-only-receipt-fields` (graph, operation, timestamp, visibility) in
plaintext — enough for the custody cross-audit, nothing about the reader.

## R2: anonymous rate-limit tokens

`kotoba.protocol.ratelimit` is the pure side of mechanism M3 (ADR-2610081200).
A holder proves it is within a budget without showing who it is, following the
Privacy Pass architecture (RFC 9576): the **attester** vouches that a client may
receive tokens, the **issuer** blind-signs and never sees the token, the
**origin** redeems and never sees the attestation. Token types are named after
RFC 9578 (`:blind-rsa`, `:voprf`).

This ns does not blind, sign, verify or hash: `verify-fn` and `digest-fn` are
injected, and a missing one is a deny (`:verifier-required`, `:digest-required`).
No RFC 9578 implementation ships here, so a gateway without one admits no token.

- **Challenge and token shape.** A challenge names issuer, origin, epoch, the
  required token `:type`, and a non-empty `:scope {:operations …}`. The
  challenge digest binds the type and scope, so a token cannot substitute a
  different verification scheme or be spent outside its scope. A challenge whose
  issuer is its origin is refused.
- **Separation.** `separation-errors` rejects an origin that is the issuer or the
  attester, by key or by organisation. An origin that is also the issuer sees
  both ends and the token no longer unlinks. A missing or blank organisation is
  an error, and blanks and letter case do not make two organisations out of one.
- **Budget.** `may-issue` grants up to the remaining budget for an
  attester-supplied epoch pseudonym. It is not counted per identity.
- **Redemption.** `redeem` takes the challenge itself and the parties, not a
  digest from the caller. It checks shape, separation, token type, the pinned
  issuer key ids, the validated epoch window (grace 1), the recomputed challenge
  digest, the spent set and its limit, and the injected verifier, in that order.
  A denial never records the nonce. `prune` forgets expired epochs while
  retaining spent entries from future epochs. A full spent set refuses new
  tokens; it never drops a nonce to make room.
- **Unlinkability audit.** `linkage-errors` rejects an issuance record and a
  redemption record that share any field except the epoch and the key id, at any
  depth, by name or by value. Logging the nonce at issuance would let the issuer
  follow the token. A value that was hashed or cut on one side is not recognised.

Gateway and XRPC integration, and the actual blind-RSA / VOPRF implementation,
are separate work in the consuming repositories.
