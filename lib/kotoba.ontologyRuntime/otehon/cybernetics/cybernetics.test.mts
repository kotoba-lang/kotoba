import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CYBERNETICS_FEEDBACK_SCHEMA,
  CYBERNETICS_MAX_AGE_MS,
  MEADOWS_BANDS,
  REWARD_BASELINE_WEIGHT,
  REWARD_TRIAL_WEIGHT,
  UNMEASURED,
  canonicalJson,
  evaluateCyberneticsFeedback,
  verifyCyberneticsDigest,
  type CyberneticsFeedbackInput,
} from "./cybernetics.mts";
import {
  deriveDelayStepsFromXmile,
  evaluateAgentRunTelemetry,
  fromDynamicsLoop,
  normalizeDynamicsBand,
  normalizeTurnLoopExitReason,
  projectAgentRunTelemetry,
} from "./dynamics-adapter.mts";

const NOW_ISO = "2026-12-27T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

function baseInput(overrides: Partial<CyberneticsFeedbackInput> = {}): CyberneticsFeedbackInput {
  return {
    scope: "codex:KOTOBA-1100",
    initiativeId: "init-kotoba-1100",
    loopId: "loop-bounded-wip",
    metricId: "wip-utilization",
    observedAt: "2026-12-27T11:55:00.000Z",
    loopKind: "balancing",
    meadowsBand: "C",
    vsmLayer: "S1-3-operational",
    actorLayer: "S1-3-operational",
    target: 10,
    measured: 10,
    delaySteps: 2,
    loopGain: 0.4,
    deadband: 0.5,
    damping: 0.5,
    hysteresis: 0,
    maxStepDelta: 2,
    currentWip: 4,
    minWip: 1,
    maxWip: 6,
    previousDirection: "steady",
    hold: false,
    crtChanged: false,
    requiresOwner: false,
    variety: { controllerActions: 4, disturbanceClasses: 3 },
    ...overrides,
  };
}

test("positive steady evaluation inside Wiener deadband preserves proposal-only invariants", () => {
  const result = evaluateCyberneticsFeedback(baseInput({ target: 10, measured: 9.7 }), NOW_MS);
  assert.equal(result.schema, CYBERNETICS_FEEDBACK_SCHEMA);
  assert.equal(result.proposalOnly, true);
  assert.equal(result.grantsAuthority, false);
  assert.equal(result.dataEqualsAuthority, false);
  assert.equal(result.maxStartsWhenHeld, 0);
  assert.equal(result.preserveValidTrees, true);
  assert.equal(result.freshness, "fresh");
  assert.equal(result.dynamics.stability, "bounded-stable");
  assert.equal(result.dynamics.stabilityProduct, 0.8);
  assert.equal(result.controller.inDeadband, true);
  assert.equal(result.decision, "steady");
  assert.equal(result.direction, "steady");
  assert.equal(result.proposedDelta, 0);
  assert.equal(result.proposedWip, 4);
  assert.equal(result.maxStartsProposal, 0);
  assert.equal(result.blockers.length, 0);
  assert.equal(verifyCyberneticsDigest(result), true);
});

test("positive propose-adjust supports increase, decrease, step/WIP clamping, and hysteresis", () => {
  const inc = evaluateCyberneticsFeedback(
    baseInput({ target: 20, measured: 10, currentWip: 4, maxWip: 6, maxStepDelta: 1.5, damping: 0.5, loopGain: 0.4 }),
    NOW_MS,
  );
  assert.equal(inc.decision, "propose-adjust");
  assert.equal(inc.direction, "increase");
  assert.equal(inc.controller.rawDelta, 2);
  assert.equal(inc.controller.clamped, true);
  assert.equal(inc.proposedDelta, 1.5);
  assert.equal(inc.proposedWip, 5.5);
  assert.equal(inc.maxStartsProposal, 1);

  const wipClamped = evaluateCyberneticsFeedback(
    baseInput({ target: 30, measured: 10, currentWip: 5.5, maxWip: 6, maxStepDelta: 2 }),
    NOW_MS,
  );
  assert.equal(wipClamped.proposedDelta, 0.5);
  assert.equal(wipClamped.proposedWip, 6);
  assert.equal(wipClamped.maxStartsProposal, 0);

  const dec = evaluateCyberneticsFeedback(
    baseInput({ target: 5, measured: 10, currentWip: 4, minWip: 1, maxStepDelta: 2, damping: 0.5, loopGain: 0.4 }),
    NOW_MS,
  );
  assert.equal(dec.decision, "propose-adjust");
  assert.equal(dec.direction, "decrease");
  assert.equal(dec.proposedDelta, -1);
  assert.equal(dec.proposedWip, 3);
  assert.equal(dec.maxStartsProposal, 0);

  const hystHeld = evaluateCyberneticsFeedback(
    baseInput({
      target: 11,
      measured: 10,
      deadband: 0.5,
      hysteresis: 0.75,
      previousDirection: "steady",
    }),
    NOW_MS,
  );
  assert.equal(hystHeld.decision, "steady");
  assert.equal(hystHeld.controller.hysteresisSuppressed, true);
  assert.ok(hystHeld.flags.includes("controller:hysteresis-suppressed"));

  const hystReleased = evaluateCyberneticsFeedback(
    baseInput({
      target: 11.5,
      measured: 10,
      deadband: 0.5,
      hysteresis: 0.75,
      previousDirection: "steady",
    }),
    NOW_MS,
  );
  assert.equal(hystReleased.decision, "propose-adjust");
  assert.equal(hystReleased.controller.hysteresisSuppressed, false);

  const hystContinuing = evaluateCyberneticsFeedback(
    baseInput({
      target: 11,
      measured: 10,
      deadband: 0.5,
      hysteresis: 0.75,
      previousDirection: "increase",
      previousDelta: 0.5,
    }),
    NOW_MS,
  );
  assert.equal(hystContinuing.decision, "propose-adjust");
  assert.equal(hystContinuing.controller.hysteresisSuppressed, false);
});

test("canonical digest is deterministic under key reordering and detects tampering", () => {
  assert.equal(canonicalJson({ b: 2, a: -0, u: undefined }), '{"a":0,"b":2}');
  assert.equal(canonicalJson({ x: Number.NaN, y: Infinity, z: -Infinity }), '{"x":{"$nonFinite":"NaN"},"y":{"$nonFinite":"Infinity"},"z":{"$nonFinite":"-Infinity"}}');

  const first = evaluateCyberneticsFeedback(
    baseInput({ target: 12, measured: 10, provenance: { z: "last", a: "first" } }),
    NOW_MS,
  );
  const second = evaluateCyberneticsFeedback(
    baseInput({ measured: 10, target: 12, provenance: { a: "first", z: "last" } }),
    NOW_MS,
  );
  assert.equal(first.digest, second.digest);
  assert.equal(first.inputsDigest, second.inputsDigest);
  assert.equal(verifyCyberneticsDigest(first), true);

  const tampered = { ...first, proposedDelta: first.proposedDelta + 1 };
  assert.equal(verifyCyberneticsDigest(tampered), false);

  const nullTarget = evaluateCyberneticsFeedback(baseInput({ target: null }), NOW_MS);
  const missingTarget = evaluateCyberneticsFeedback(baseInput({ target: undefined }), NOW_MS);
  const nanTarget = evaluateCyberneticsFeedback(baseInput({ target: Number.NaN }), NOW_MS);
  assert.notEqual(nullTarget.inputsDigest, missingTarget.inputsDigest);
  assert.notEqual(nullTarget.inputsDigest, nanTarget.inputsDigest);
});

test("dynamics.core adapter maps :band/A..:band/E, XMILE delays, and preserves :unmeasured", () => {
  const expectedWeights: ReadonlyArray<readonly [string, string, number]> = [
    [":band/A", "A", 10],
    [":band/B", "B", 7],
    [":band/C", "C", 5],
    [":band/D", "D", 3],
    [":band/E", "E", 1],
  ];
  for (const [key, band, weight] of expectedWeights) {
    assert.equal(normalizeDynamicsBand(key), band);
    assert.equal(MEADOWS_BANDS[band as keyof typeof MEADOWS_BANDS].weight, weight);
  }
  assert.throws(() => normalizeDynamicsBand(":band/Z"), /unknown-dynamics-band/);

  for (const builtin of ["DELAY1", "DELAY3", "SMTH1", "SMTH3", "TREND"] as const) {
    assert.equal(deriveDelayStepsFromXmile({ builtin, delayTime: 3, dt: 1.5, stockType: "stock" }), 2);
  }
  assert.equal(deriveDelayStepsFromXmile({ builtin: "none", delayTime: 0, dt: 1 }), 0);
  assert.equal(deriveDelayStepsFromXmile({ builtin: "DELAY1", delayTime: 3, dt: 1, stockType: "conveyor" }), UNMEASURED);
  assert.equal(deriveDelayStepsFromXmile({ builtin: "DELAY1", delayTime: 3, dt: 1, stockType: "queue" }), UNMEASURED);
  assert.equal(deriveDelayStepsFromXmile({ builtin: "DELAY1", delayTime: ":unmeasured", dt: 1 }), UNMEASURED);
  assert.equal(deriveDelayStepsFromXmile({ builtin: "DELAY1", delayTime: 3, dt: 0 }), UNMEASURED);

  const stable = evaluateCyberneticsFeedback(
    fromDynamicsLoop({
      id: "backlog-bal",
      scope: "codex:KOTOBA-1100",
      kind: ":balancing",
      band: ":band/D",
      gain: 0.25,
      target: 10,
      measured: 6,
      xmileDelay: { builtin: "DELAY3", delayTime: 3, dt: 1, stockType: "stock", timeUnits: "days" },
      observedAt: "2026-12-27T11:55:00.000Z",
      cycleTimeDays: 7,
      currentWip: 2,
      maxWip: 5,
    }),
    NOW_MS,
  );
  assert.equal(stable.dynamics.meadowsBand, "D");
  assert.equal(stable.dynamics.meadowsWeight, 3);
  assert.equal(stable.dynamics.delaySteps, 3);
  assert.equal(stable.dynamics.stabilityProduct, 0.75);
  assert.equal(stable.dynamics.stability, "bounded-stable");
  assert.equal(stable.decision, "propose-adjust");
  assert.equal(stable.provenance?.dynamicsBandKey, ":band/D");

  const osc = evaluateCyberneticsFeedback(
    fromDynamicsLoop({
      id: "backlog-osc",
      scope: "codex:KOTOBA-1100",
      kind: ":balancing",
      band: ":band/C",
      gain: 0.5,
      target: 10,
      measured: 6,
      xmileDelay: { builtin: "SMTH1", delayTime: 4, dt: 2, stockType: "stock" },
      observedAt: "2026-12-27T11:55:00.000Z",
    }),
    NOW_MS,
  );
  assert.equal(osc.dynamics.stability, "oscillation-risk");
  assert.equal(osc.decision, "hold");

  const unmeasured = evaluateCyberneticsFeedback(
    fromDynamicsLoop({
      id: "never-fired",
      scope: "codex:KOTOBA-1100",
      kind: ":balancing",
      band: ":band/B",
      gain: ":unmeasured",
      target: 10,
      measured: ":unmeasured",
      cycleTimeDays: ":unmeasured",
      xmileDelay: { builtin: "DELAY1", delayTime: 2, dt: 1, stockType: "conveyor" },
      observedAt: "2026-12-27T11:55:00.000Z",
    }),
    NOW_MS,
  );
  assert.equal(unmeasured.dynamics.loopGain, UNMEASURED);
  assert.equal(unmeasured.dynamics.delaySteps, UNMEASURED);
  assert.equal(unmeasured.signal.measured, UNMEASURED);
  assert.equal(unmeasured.dynamics.cycleTimeDays, UNMEASURED);
  assert.equal(unmeasured.decision, "hold");
});

test("kotoba.agent telemetry adapter projects utilization and preserves dead-end refusals", () => {
  assert.equal(normalizeTurnLoopExitReason(0), "none");
  assert.equal(normalizeTurnLoopExitReason(1), "max-iterations-reached");
  assert.equal(normalizeTurnLoopExitReason(":budget-exhausted"), "budget-exhausted");
  assert.equal(normalizeTurnLoopExitReason(3), "interrupted-by-user");
  assert.equal(normalizeTurnLoopExitReason(4), "review-input-budget-exhausted");
  assert.throws(() => normalizeTurnLoopExitReason("unknown" as never), /unknown-turn-loop-exit-reason/);

  const lowUtil = evaluateAgentRunTelemetry(
    {
      runId: "run-1000-abcdef12",
      scope: "codex:KOTOBA-1100",
      observedAt: "2026-12-27T11:58:00.000Z",
      status: ":running",
      apiCallCount: 2,
      maxIterations: 10,
      budgetUsed: 1000,
      budgetMax: 4000,
      elapsedMs: 120_000,
      deadlineMs: 1_200_000,
      exitReason: 0,
      delaySteps: 1,
      loopGain: 0.5,
      damping: 0.8,
      currentWip: 2,
      maxWip: 5,
    },
    NOW_MS,
  );
  assert.equal(lowUtil.signal.measured, 0.25);
  assert.equal(lowUtil.signal.target, 0.75);
  assert.equal(lowUtil.decision, "propose-adjust");
  assert.equal(lowUtil.direction, "increase");
  assert.equal(lowUtil.proposalOnly, true);
  assert.equal(lowUtil.grantsAuthority, false);

  const maxIter = evaluateAgentRunTelemetry(
    {
      runId: "run-1001-abcdef12",
      scope: "codex:KOTOBA-1100",
      observedAt: "2026-12-27T11:58:00.000Z",
      status: "checkpointed",
      apiCallCount: 12,
      maxIterations: 12,
      budgetUsed: 3800,
      budgetMax: 4000,
      exitReason: 1,
      delaySteps: 1,
      loopGain: 0.5,
      damping: 0.5,
      currentWip: 4,
      minWip: 1,
    },
    NOW_MS,
  );
  assert.equal(maxIter.signal.measured, 1);
  assert.equal(maxIter.decision, "propose-adjust");
  assert.ok(maxIter.proposedDelta < 0);
  assert.equal(maxIter.maxStartsProposal, 0);

  for (const [status, exitReason, expectOwner] of [
    ["rejected", 0, true],
    ["cancelled", 0, false],
    ["held", 0, false],
    ["running", 3, true],
    ["failed", 2, false],
    ["failed", 4, false],
  ] as const) {
    const res = evaluateAgentRunTelemetry(
      {
        runId: `run-${status}-${exitReason}`,
        scope: "codex:KOTOBA-1100",
        observedAt: "2026-12-27T11:58:00.000Z",
        status,
        exitReason,
        apiCallCount: 1,
        maxIterations: 10,
        delaySteps: 1,
        loopGain: 0.5,
      },
      NOW_MS,
    );
    assert.equal(res.decision, "hold", `status=${status} exit=${exitReason}`);
    assert.equal(res.proposedDelta, 0);
    assert.equal(res.maxStartsProposal, 0);
    assert.equal(res.gates.hold, true);
    assert.equal(res.gates.requiresOwner, expectOwner);
  }

  const uncalibrated = evaluateAgentRunTelemetry(
    {
      runId: "run-uncalibrated",
      scope: "codex:KOTOBA-1100",
      observedAt: "2026-12-27T11:58:00.000Z",
      status: "running",
      apiCallCount: 2,
      maxIterations: 10,
    },
    NOW_MS,
  );
  assert.equal(uncalibrated.dynamics.stability, "unverified");
  assert.equal(uncalibrated.decision, "hold");
  assert.equal(projectAgentRunTelemetry({
    runId: "run-bad-ratio",
    scope: "codex:KOTOBA-1100",
    observedAt: "2026-12-27T11:58:00.000Z",
    status: "running",
    apiCallCount: 2,
    maxIterations: 0,
  }).measured, UNMEASURED);
});

test("negative control: unmeasured signals are never coerced to 0 or pass", () => {
  for (const badVal of [undefined, null, UNMEASURED, Number.NaN, Infinity, -Infinity] as const) {
    for (const field of ["target", "measured", "delaySteps", "loopGain"] as const) {
      const res = evaluateCyberneticsFeedback(baseInput({ [field]: badVal }), NOW_MS);
      assert.equal(res.decision, "hold", `${field}=${String(badVal)}`);
      assert.equal(res.proposedDelta, 0);
      assert.equal(res.maxStartsProposal, 0);
      assert.ok(res.signal.unmeasuredFields.includes(field));
    }
  }
  const negCycle = evaluateCyberneticsFeedback(baseInput({ cycleTimeDays: -2 }), NOW_MS);
  assert.equal(negCycle.dynamics.cycleTimeDays, UNMEASURED);
  assert.ok(negCycle.flags.includes("dynamics:non-positive-cycle-time"));
});

test("negative control: freshness enforces <= 30m window and rejects invalid/future/stale dates", () => {
  const exactBoundary = evaluateCyberneticsFeedback(
    baseInput({ observedAt: new Date(NOW_MS - CYBERNETICS_MAX_AGE_MS).toISOString() }),
    NOW_MS,
  );
  assert.equal(exactBoundary.freshness, "fresh");

  const stale = evaluateCyberneticsFeedback(
    baseInput({ observedAt: new Date(NOW_MS - CYBERNETICS_MAX_AGE_MS - 1).toISOString() }),
    NOW_MS,
  );
  assert.equal(stale.freshness, "stale");
  assert.equal(stale.decision, "hold");
  assert.equal(stale.proposedDelta, 0);
  assert.equal(stale.maxStartsProposal, 0);

  const future = evaluateCyberneticsFeedback(
    baseInput({ observedAt: new Date(NOW_MS + 1).toISOString() }),
    NOW_MS,
  );
  assert.equal(future.freshness, "future");
  assert.equal(future.decision, "hold");

  for (const bad of ["2026-02-30T00:00:00Z", "not-a-date", "2026-12-27 11:55:00Z"]) {
    const res = evaluateCyberneticsFeedback(baseInput({ observedAt: bad }), NOW_MS);
    assert.equal(res.freshness, "invalid", bad);
    assert.equal(res.decision, "hold");
  }
});

test("negative control: gate isolation preserves valid 4-tree records and forces zero starts", () => {
  for (const patch of [
    { hold: true },
    { crtChanged: true },
    { requiresOwner: true },
    { clearsValidTrees: true },
  ] as const) {
    const res = evaluateCyberneticsFeedback(
      baseInput({ target: 20, measured: 5, ...patch }),
      NOW_MS,
    );
    assert.equal(res.decision, "hold");
    assert.equal(res.proposedDelta, 0);
    assert.equal(res.maxStartsProposal, 0);
    assert.equal(res.maxStartsWhenHeld, 0);
    assert.equal(res.preserveValidTrees, true);
  }
});

test("negative control: JUN-1250 stability rejects oscillation risk, reinforcing sign, and unverified gain/delay", () => {
  for (const product of [
    { delaySteps: 2, loopGain: 0.5 },
    { delaySteps: 3, loopGain: 0.4 },
  ]) {
    const res = evaluateCyberneticsFeedback(baseInput(product), NOW_MS);
    assert.equal(res.dynamics.stability, "oscillation-risk");
    assert.equal(res.decision, "hold");
  }

  for (const patch of [
    { loopKind: "reinforcing" as const, loopGain: 0.4 },
    { loopKind: "balancing" as const, loopGain: 0 },
    { loopKind: "balancing" as const, loopGain: -0.3 },
  ]) {
    const res = evaluateCyberneticsFeedback(baseInput(patch), NOW_MS);
    assert.equal(res.dynamics.stability, "unstable-sign");
    assert.equal(res.decision, "hold");
  }

  const unverified = evaluateCyberneticsFeedback(
    baseInput({ loopKind: "balancing", delaySteps: UNMEASURED }),
    NOW_MS,
  );
  assert.equal(unverified.dynamics.stability, "unverified");
  assert.equal(unverified.decision, "hold");
});

test("negative control: Ashby requisite variety and VSM layer separation fail closed", () => {
  const lowVariety = evaluateCyberneticsFeedback(
    baseInput({ variety: { controllerActions: 2, disturbanceClasses: 5 } }),
    NOW_MS,
  );
  assert.equal(lowVariety.variety.status, "insufficient-variety");
  assert.equal(lowVariety.variety.requisiteVarietyMet, false);
  assert.equal(lowVariety.variety.deficit, 3);
  assert.equal(lowVariety.decision, "hold");

  const nullVariety = evaluateCyberneticsFeedback(
    baseInput({ variety: { controllerActions: null, disturbanceClasses: 3 } }),
    NOW_MS,
  );
  assert.equal(nullVariety.variety.status, "unmeasured");
  assert.equal(nullVariety.decision, "hold");

  const s14 = evaluateCyberneticsFeedback(
    baseInput({ actorLayer: "S1-3-operational", vsmLayer: "S4-policy-design" }),
    NOW_MS,
  );
  assert.equal(s14.vsm.violation, true);
  assert.equal(s14.decision, "hold");
  assert.ok(s14.vsm.reasons.includes("vsm:s1-3-cannot-modify-s4-policy"));

  const s5 = evaluateCyberneticsFeedback(
    baseInput({ actorLayer: "S4-policy-design", vsmLayer: "S5-owner-gate" }),
    NOW_MS,
  );
  assert.equal(s5.vsm.effectiveLayer, "S5-owner-gate");
  assert.equal(s5.gates.requiresOwner, true);
  assert.equal(s5.decision, "hold");
});

test("JUN-1841 reward governance reverts to baseline on adverse conditions and supports verified trial", () => {
  const verifiedTrial = evaluateCyberneticsFeedback(
    baseInput({
      reward: {
        trialActive: true,
        signed: true,
        fresh: true,
        comparableWeeksMeasured: true,
        missingWeeks: 0,
        regressions: 0,
        postTrialDecline: false,
      },
    }),
    NOW_MS,
  );
  assert.equal(verifiedTrial.reward.status, "trial-active");
  assert.equal(verifiedTrial.reward.revertedToBaseline, false);
  assert.equal(verifiedTrial.reward.weight, REWARD_TRIAL_WEIGHT);
  assert.equal(verifiedTrial.decision, "steady");

  for (const reward of [
    { trialActive: true, signed: true, comparableWeeksMeasured: true, regressions: 1 },
    { trialActive: true, signed: false, comparableWeeksMeasured: true, regressions: 0 },
    { trialActive: true, signed: true, comparableWeeksMeasured: false, missingWeeks: 1 },
    { trialActive: true, signed: true, comparableWeeksMeasured: true, postTrialDecline: true },
    { trialActive: true, signed: true, comparableWeeksMeasured: true, selfScored: true },
    { trialActive: true, signed: true, comparableWeeksMeasured: true, criteriaAltered: true },
  ]) {
    const res = evaluateCyberneticsFeedback(
      baseInput({ target: 20, measured: 10, reward }),
      NOW_MS,
    );
    assert.equal(res.reward.status, "revert-baseline");
    assert.equal(res.reward.revertedToBaseline, true);
    assert.equal(res.reward.weight, REWARD_BASELINE_WEIGHT);
    assert.equal(res.decision, "revert-baseline");
    assert.equal(res.proposedDelta, 0);
    assert.equal(res.maxStartsProposal, 0);
  }
});

test("AWAI-4546 wellbecoming slowdown allows opt-in throttle and blocks G2/G3/G8 violations", () => {
  const slowdownInc = evaluateCyberneticsFeedback(
    baseInput({
      target: 20,
      measured: 10,
      wellbecoming: {
        appliesToHumanWellbecoming: true,
        optIn: true,
        nonComparative: true,
        nonPunitive: true,
        slowdownRequested: true,
      },
    }),
    NOW_MS,
  );
  assert.equal(slowdownInc.wellbecoming.status, "slowdown-advised");
  assert.equal(slowdownInc.wellbecoming.compliant, true);
  assert.equal(slowdownInc.wellbecoming.slowdownActive, true);
  assert.equal(slowdownInc.decision, "steady");
  assert.equal(slowdownInc.proposedDelta, 0);
  assert.equal(slowdownInc.maxStartsProposal, 0);
  assert.ok(slowdownInc.flags.includes("wellbecoming:expansion-suppressed"));

  const slowdownDec = evaluateCyberneticsFeedback(
    baseInput({
      target: 5,
      measured: 10,
      wellbecoming: {
        appliesToHumanWellbecoming: true,
        optIn: true,
        nonComparative: true,
        nonPunitive: true,
        slowdownRequested: true,
      },
    }),
    NOW_MS,
  );
  assert.equal(slowdownDec.decision, "propose-adjust");
  assert.ok(slowdownDec.proposedDelta < 0);

  for (const bad of [
    { optIn: false },
    { nonComparative: false },
    { nonPunitive: false },
    { populationRanking: true },
    { coupledToRewardOrCredit: true },
    { storesRawOffDevice: true },
  ]) {
    const res = evaluateCyberneticsFeedback(
      baseInput({
        wellbecoming: {
          appliesToHumanWellbecoming: true,
          optIn: true,
          nonComparative: true,
          nonPunitive: true,
          ...bad,
        },
      }),
      NOW_MS,
    );
    assert.equal(res.wellbecoming.status, "violation");
    assert.equal(res.wellbecoming.compliant, false);
    assert.equal(res.decision, "hold");
    assert.equal(res.vsm.effectiveLayer, "S5-owner-gate");
  }
});

test("ADR-0093 rejects secret patterns in identifiers without echoing them", () => {
  const fakeToken = ["ghp", "1234567890abcdefghij"].join("_");
  const res = evaluateCyberneticsFeedback(baseInput({ initiativeId: fakeToken }), NOW_MS);
  assert.equal(res.decision, "hold");
  assert.ok(res.blockers.includes("ADR-0093:forbidden-secret-or-control-char"));
  assert.equal(JSON.stringify(res).includes(fakeToken), false);
});
