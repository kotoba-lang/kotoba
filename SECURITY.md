# Security policy

## Report a vulnerability

Report it privately through this repository's
[security advisory form](https://github.com/kotoba-lang/kotoba/security/advisories/new).
You need a GitHub account. Do not put sensitive details in a public issue, pull
request or discussion.

Say which version or commit you used, what happens, and how to reproduce it. A
report without a working exploit is welcome.

## Response times

These are targets, counted from the day the report arrives:

| Step | Target |
|---|---|
| We confirm that we received it | 7 days |
| We say whether we can reproduce it, and how severe it is | 14 days |
| A fix or a mitigation is available | 90 days; sooner for critical reports |

We agree on the publication date with you, and credit you if you want that.

## Supported versions

| Version | Security fixes |
|---|---|
| `main` | yes |
| The latest [release](https://github.com/kotoba-lang/kotoba/releases/latest) | yes, as a new release |
| Older releases | no; please update |

The libraries under `lib/` are covered here, including those whose original
repository no longer exists. For a problem in a separate `kotoba-lang`
repository, use that repository's own advisory form; if it has none, report it
here.

## Cryptographic admission floor

Post-quantum cryptography is a prerequisite for new Kotoba cryptographic
boundaries, not an optional feature flag. New confidentiality paths use a
hybrid classical + ML-KEM construction; new signature/admission paths retain a
classical proof only alongside ML-DSA. Missing PQ material, an unknown suite,
or downgrade to a classical-only path must fail closed.

This policy governs newly admitted Kotoba paths. Development-only legacy paths
are not a compatibility target. It does not claim that external TLS,
authenticator-native WebAuthn keys, or protocols outside Kotoba's admission
boundary have already migrated.
