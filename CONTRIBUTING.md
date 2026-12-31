# Contributing to `kotoba-lang/kotoba`

Thank you for contributing to `kotoba-lang/kotoba`, the installable Kotoba CLI
and host implementation (capability host, bundled `lib/kotoba.*` standard
library catalog, native Amu-first CLI and LSP tooling under `tools/`, and
security-assurance gates). See [`README.md`](README.md),
[`GOVERNANCE.md`](GOVERNANCE.md), [`SECURITY.md`](SECURITY.md), and
[`AGENTS.md`](AGENTS.md) for architecture and repository policy.

## 1. Issue Linkage & Pull Request Flow

- Link every pull request to a tracked issue using `KOTOBA-XXXX`, `AWAI-XXXX`, or
  `JUN-XXXX` (for Kotoba Labs Linear issues) or the relevant GitHub issue number.
- Fill out all 8 sections of [`.github/pull_request_template.md`](.github/pull_request_template.md),
  including `## ELI5`, `## Before / After`, `## Performance Contract`, and
  `## Risk & Rollback`.
- Keep one coherent topic per pull request and rebase cleanly onto `main`.
- Preserve missing measurements explicitly as `unmeasured`; never coerce missing
  metrics to `0` or `pass` (`AWAI-18`).

## 2. AI-Assisted Contributions & Disclosure

- Disclose any AI or agent assistance used to draft code, specifications, tests,
  or documentation in the pull request description.
- The submitting author remains responsible for verifying every claim, test
  result, contract invariant, and citation before opening a PR.
- Do not cite unmeasured performance numbers or unverified external claims.

## 3. Contributor Credit on Re-implementation

- When a PR re-implements, adapts, or supersedes another contributor's patch,
  design, issue repro, or prototype, credit the original contributor explicitly
  in the PR description and commit message (for example, via `Co-authored-by:`
  with an approved GitHub noreply email and a link to the original issue or PR).
- Keep attribution factual and avoid persisting personal local paths or private
  contact information (`ADR-0093`).

## 4. Engineering & Security Guardrails

All pull requests are checked against [`contracts/ratchet-baseline.json`](contracts/ratchet-baseline.json)
via `node scripts/static-ratchets.mts --check`:

- **Zero `.sh` and zero `.mjs` scripts**: Write new automation and tooling in
  typed Node erasable TypeScript (`.mts` / `.ts`) or canonical `.kotoba`
  (`ratchet-zero-sh-mjs`).
- **No Hermes dependency**: Never add, fork, or depend on Hermes (`KOTOBA-262`;
  hard-denied across root and nested manifests by `ratchet-unapproved-runtime-dep`).
- **Secrets & PII (`ADR-0093`)**: Never commit tokens, private keys, real email
  addresses, or local home paths (`ratchet-adr-0093-secrets-pii`).
- **Scoped search (`AWAI-4545`)**: Avoid standalone `find`, `du`, `grep`,
  `egrep`, or `fgrep` in scripts and workflows; use `git ls-files`, `fd`, or
  `rg` on scoped paths (`ratchet-no-broad-find-grep-du`).
- **File size & runtime I/O**: Keep new source files at `<= 800` lines
  (`ratchet-max-file-lines`) and avoid synchronous filesystem/process I/O and
  polling timers in non-test runtime modules under `src/`, `apps/`, `worker/`,
  or `tools/` (`ratchet-sync-io-and-polling`).
- **Post-quantum floor & bounded execution**: Follow [`SECURITY.md`](SECURITY.md)
  and [`AGENTS.md`](AGENTS.md) — fail closed, enforce hybrid
  X25519 + ML-KEM-768 and ML-DSA-65 on new cryptographic boundaries, and keep
  every execution path fuel- or step-bounded.
- **Dependency-free Node checks**: Keep verification scripts and tests under
  `scripts/` and `tools/` using Node 24+ built-ins so CI runs with zero
  `npm install` and zero external network calls.
- **CI scoping & merge queue (`AWAI-4687`)**: When a native gate reads a new file
  or library, add it to `scripts/ci-scope.json`. Pull requests run only the jobs
  their inputs touch, while the `JUN-759 native merge queue` runs all jobs
  (including macOS gates).

## 5. Local Verification Commands

Run these checks before opening or updating a pull request (Node 24+):

```text
# 7 canonical static ratchets (monotonic baseline guard)
node scripts/static-ratchets.mts --check
node --test scripts/static-ratchets.test.mts

# Deterministic N/10N analysis & IR performance contract
node --test tools/perf-contract-kotoba.test.mts

# Native Amu-first CLI and CI scoping/policy checks
node --test tools/kotoba-native-cli.test.mts
python3 scripts/test-ci-scope.py
node scripts/ci/check-security-policy.mts
```

See [`.awai/ci.json`](.awai/ci.json) for hosted check definitions. Required
GitHub checks on `main` are:

- `Amu selfhost and Kotoba CLI requests`
- `Amu and Kotoba native controller (x86)`
- `wasm32-browser target (compile, arm64)`
- `Native text (arm64)`
- `Native text (x86_64 / base)`
- `Native text (x86_64 / authority-f3)`
- `Native text (macos-arm64 / hata broker + history)`

alongside the `static-ratchets-and-perf` workflow check.

## 6. Security Reporting & License

- Do not open public issues for security vulnerabilities; report them privately
  through the repository [security advisory form](https://github.com/kotoba-lang/kotoba/security/advisories/new)
  as documented in [`SECURITY.md`](SECURITY.md).
- Contributions are licensed under the [Apache License 2.0](LICENSE).
