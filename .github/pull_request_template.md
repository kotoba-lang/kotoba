## ELI5
<!-- Explain in 2-3 plain sentences what changed, why it matters, and what is affected. -->

## Problem & Linked Issue
- Linear: `KOTOBA-XXXX` (Parent: `AWAI-XXXX`)
- Bot Item / PR context: `#XXXX`
- Problem statement:

## Before / After
- Before:
- After:

## DesignDecision & OSDK Receipt
- `decisionId` / `inputsDigest` / winning option (when applicable):
- `VALIDATE_ONLY` -> `VALIDATE_AND_EXECUTE` receipt digest (when applicable):
- `dataEqualsAuthority: false` / `proposalOnly: true`

## Testing & Golden Journey
- [ ] `node scripts/static-ratchets.mts --check` (all 7 canonical ratchets)
- [ ] `node --test scripts/static-ratchets.test.mts`
- [ ] `node --test tools/perf-contract-kotoba.test.mts` (`perf-kotoba-compile-sir-kexe` N=10 / 10N=100)
- [ ] `node --test tools/kotoba-native-cli.test.mts` (when `tools/kotoba-native-cli.mts` or `tools/kotoba-lsp-server.mts` changes)
- [ ] `python3 scripts/test-ci-scope.py` (when `scripts/ci-scope.json` or `.github/workflows/` changes)
- [ ] Required CI / merge-queue contexts green:
  - `Amu selfhost and Kotoba CLI requests`
  - `Amu and Kotoba native controller (x86)`
  - `wasm32-browser target (compile, arm64)`
  - `Native text (arm64)`
  - `Native text (x86_64 / base)`
  - `Native text (x86_64 / authority-f3)`
  - `Native text (macos-arm64 / hata broker + history)`
- Verification summary / commands run:

## Performance Contract
- N / 10N operation count deltas (AST/parse/semantic passes, file reads/writes, IR nodes, wake-ups):
- Unmeasured items (keep explicitly as `unmeasured`; never coerce to `0` or `pass`):

## Risk & Rollback
- Failure modes & residual risk:
- Rollback procedure (single command or PR revert target):
- `requiresOwner`: `false` / `true` (reason; physical hardware flashing and release media stay owner-gated per `KOTOBA-296` / `KOTOBA-1036`)

## Handan Scope
- Linear: `KOTOBA-XXXX` / Scope: `codex:KOTOBA-XXXX`
