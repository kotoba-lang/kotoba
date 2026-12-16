# Native standard library compatibility (JUN-203)

The sixteen retained source repositories were reviewed at immutable branch
tips. All sixteen can retire after merged-main verification. The final text
WIP inputs and parents are retained separately from their corrected outputs;
JUN-232's explicit-fn change is ported onto the qualified I/O implementation.
Text's three profile sources were retired with every other Hermes profile tree
(KOTOBA-262, owner decision 2026-12-16: no Hermes dependency). Their definitions
are Kotoba OaC records in `ontology/agent-profile-records.json`, described by
`ontology/agent-profiles.kotoba`. No host profile is materialized, no cron is
started, and execution infrastructure stays separate.

The accepted [native API contract](ADR-261021-native-library-compat.kotoba)
records the host/native distinctions. Existing host names and exact import
aliases remain. Native canonical facades forward to the qualified implementations.

| Package | Qualified native reading |
| --- | --- |
| I/O | Complete memory-buffer/cursor family, bytes at public boundaries, updated writer returned explicitly |
| JSON | Encode/pretty/decode, explicit decode results, NDJSON record framing |
| EDN | Bounded native document reading/writing with explicit typed-error results |
| Process | Pure argv/allowlist/output/time validation; no OS process execution |
| Async | Bounded channels and structured scopes; native `channel-take`, host `take` |
| Text | starts-with/includes, Unicode whitespace predicate, ASCII-only folding; existing bounded kernels retained |

Native EDN has a narrower admitted syntax than the host reader. Language-owned
document-parser traps, including duplicate map keys, remain VM refusals rather
than typed results. Host EDN later lexer/parser fixes are kept byte-for-byte
inside its reading. Native process counts UTF-8 bytes; the compatibility host
reading retains its existing argument-counting behavior. These are explicit
boundaries, not universal host/native parity claims.

Branch adaptation fixes current schema references, unsupported protocol macros,
reserved names and unhandled error exports. Regression testing also found JSON
accepting invalid trailing commas, non-string object keys and raw control
characters; host and native readings now refuse them consistently.

The former `scripts/test-native-libraries.sh` and `native-toolchain.env` are
retired because their toolchain required a C loader. Their original bytes
are preserved in `docs/retired/native-ci-20261024/`; the fixture source closures
remain. The replacement CI does not yet execute this library corpus. Its
native port, including every byte value, JSON/EDN refusals, channel/scope
failures and fuel exhaustion, remains an explicit qualification gap.

Historical async JVM/KIR/JavaScript/Wasm and public hosted-runtime observations
are retained as corpus evidence. JVM/Node/hosted-runtime CI jobs are removed;
do not run those routes or use them as a fallback. Their native equivalents
remain open as described in `native-cli-migration.md`.

`branch-reviews.json` binds retained original branch snapshots and adapted
outputs separately. `local-changes.json` records every changed imported file
and new native facade. `check-libraries.mjs` rejects source drift and undeclared
additions. Git history and immutable consumers remain supported after archive.

`worktree-reviews.json` binds both original text WIP files, parent bytes and
patches to the adapted host formatter and boundary regressions. The prototype's
`long(scaled + 0.5)` changes values just below a half and large integral values;
host `Math/pow` and `Math/round` remain the oracle. Absolute value uses the local
sign predicate, and fractional padding accepts a string. Native floating-format
support is outside the declared bounded native text API.

The Hermes branch's reviewed snapshots stay under the text library's
provenance, and its review keeps the output digests. The outputs themselves are
retired: `retired-by` names the agent-profile ontology, and the library check
binds each retired digest to a profile record. The records keep identities,
descriptions, SOUL text, schedules and prompts; model, provider and endpoint
pins are dropped, and no `hermes/` profile tree may return.
