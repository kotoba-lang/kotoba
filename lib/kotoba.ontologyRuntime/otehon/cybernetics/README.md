# Cybernetics Negative-Feedback Evaluator (`awai.cybernetics-feedback.v1`)

Offline, pure TypeScript implementation of the canonical `JUN-1876` cybernetics
negative-feedback contract (`KOTOBA-1100`, Bot item `#1605`) under
`lib/kotoba.ontologyRuntime/otehon/cybernetics/`.

## Files

- `cybernetics.mts` — pure zero-I/O evaluator (`evaluateCyberneticsFeedback`,
  `canonicalJson`, `sha256Hex`, `verifyCyberneticsDigest`) using only
  `node:crypto` `createHash`.
- `dynamics-adapter.mts` — pure projection adapters:
  - `fromDynamicsLoop` / `normalizeDynamicsBand` / `deriveDelayStepsFromXmile`
    for `kotoba-lang` `dynamics.core` band keys (`:band/A`..`:band/E`) and
    OASIS XMILE 1.0 delay metadata (`DELAY1`/`DELAY3`/`SMTH1`/`SMTH3`/`TREND`,
    `:unmeasured` preserved, unsimulated `conveyor`/`queue` kept `unmeasured`).
  - `projectAgentRunTelemetry` / `evaluateAgentRunTelemetry` /
    `normalizeTurnLoopExitReason` for `kotoba.agent` run-loop telemetry
    (`agent.run` statuses/budgets and `agent.turn-loop` counts/exit codes
    `0..4`), without modifying `turn_loop.kotoba` or its frozen golden vectors.
- `cybernetics.test.mts` — Node 24+ `node:test` verification suite covering
  steady/adjust cases, adapters, deterministic digests, and negative controls.

## Run Tests

```console
node --test lib/kotoba.ontologyRuntime/otehon/cybernetics/cybernetics.test.mts
```

## Contract & Invariants

- **Schema**: `awai.cybernetics-feedback.v1`.
- **Proposal-only (`Data != Authority`)**: every result emits
  `proposalOnly: true`, `grantsAuthority: false`, `dataEqualsAuthority: false`,
  `maxStartsWhenHeld: 0`, and `preserveValidTrees: true`.
- **Explicit `unmeasured`**: missing, `null`, `"unmeasured"`, or non-finite
  `target`, `measured`, `delaySteps`, and `loopGain` remain `"unmeasured"`
  (never coerced to `0` or `pass`).
- **Freshness**: `observedAt` must be a valid calendar ISO-8601 timestamp with
  timezone within `[0, 1_800_000 ms]` (30 minutes). Stale, future, or invalid
  timestamps fail closed to `decision: "hold"`.
- **Gate isolation**: `hold`, `crtChanged`, `requiresOwner`, or
  `clearsValidTrees: true` always emit `decision: "hold"`, `proposedDelta: 0`,
  `maxStartsProposal: 0`, and `preserveValidTrees: true`.
- **`JUN-1250` stability**: balancing sign alone never proves stability.
  Reinforcing loops or `loopGain <= 0` yield `"unstable-sign"`; unmeasured
  delay/gain yields `"unverified"`; `delaySteps * loopGain >= 1.0` yields
  `"oscillation-risk"`; only balancing loops with `delaySteps * loopGain < 1.0`
  yield `"bounded-stable"`.
- **Wiener controller**: applies `deadband`, `damping`, `hysteresis`,
  `maxStepDelta`, and optional `minWip`/`maxWip` clamping.
- **Ashby requisite variety**: when provided, `controllerActions < disturbanceClasses`
  yields `"insufficient-variety"` and holds.
- **VSM layer separation**: separates `S1-3-operational`, `S4-policy-design`,
  and `S5-owner-gate`; operational actors cannot alter `S4` policy, and `S5`
  stays isolated with `requiresOwner: true`.
- **`JUN-1841` reward governance**: regressions, unsigned weeks, stale reward
  evidence, missing comparable weeks, post-trial decline, self-scoring, or
  criteria alteration revert immediately to baseline weight `5` with
  `decision: "revert-baseline"`.
- **`AWAI-4546` (`G2`/`G3`/`G8`) human wellbecoming boundary**: opt-in,
  non-comparative, non-punitive slowdowns suppress positive expansion while
  allowing negative throttling; violations block and escalate to
  `S5-owner-gate`.
- **ADR-0093 hygiene**: secret-shaped strings or control characters in
  identifier/provenance fields fail closed without echoing the value.
- **Deterministic digests**: canonical key-sorted JSON SHA-256 `inputsDigest`
  and `digest`, verifiable via `verifyCyberneticsDigest`.

## Honest Scope Limits

- Offline pure TypeScript evaluator only; no runtime authority escalation, no
  live store or SQLite persistence, and no network I/O.
- Does not establish Amu native selfhost compilation or execution support.
- Does not modify `lib/kotoba.agent/src/agent/turn_loop.kotoba`, its frozen
  golden vectors in `lib/kotoba.agent/migration/`, or `lib/org.oasisOpen.xmile/`.
