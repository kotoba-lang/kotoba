// Pure projection adapters into `awai.cybernetics-feedback.v1` (KOTOBA-1100 / JUN-1876):
//   1. `dynamics.core` band keys (`:band/A`..`:band/E`) + OASIS XMILE 1.0 delay metadata.
//   2. `kotoba.agent` bounded run-loop telemetry (`agent.run` statuses/budgets +
//      `agent.turn-loop` counts/exit reasons), without touching `turn_loop.kotoba` or
//      its frozen golden vectors.
//
// Zero I/O, zero external dependencies, proposal-only (Data != Authority).

import {
  MEADOWS_BANDS,
  UNMEASURED,
  evaluateCyberneticsFeedback,
  type CyberneticsFeedbackInput,
  type CyberneticsFeedbackResult,
  type CyberneticsRewardInput,
  type CyberneticsVarietyInput,
  type CyberneticsWellbecomingInput,
  type FeedbackDirection,
  type LoopKind,
  type MeasuredNumber,
  type MeadowsBand,
  type VsmLayer,
} from "./cybernetics.mts";

export type DynamicsBandKey =
  | ":band/A"
  | ":band/B"
  | ":band/C"
  | ":band/D"
  | ":band/E"
  | "band/A"
  | "band/B"
  | "band/C"
  | "band/D"
  | "band/E"
  | MeadowsBand;

export type DynamicsScalar = number | ":unmeasured" | "unmeasured" | null | undefined;
export type XmileDelayBuiltin = "DELAY1" | "DELAY3" | "SMTH1" | "SMTH3" | "TREND" | "none";
export type XmileStockType = "stock" | "conveyor" | "queue";

export interface XmileDelayMetadata {
  readonly builtin: XmileDelayBuiltin;
  readonly delayTime: DynamicsScalar;
  readonly dt: DynamicsScalar;
  readonly stockType?: XmileStockType;
  readonly timeUnits?: string;
}

export interface DynamicsLoopAdapterInput {
  readonly id: string;
  readonly scope: string;
  readonly initiativeId?: string;
  readonly metricId?: string;
  readonly kind: ":balancing" | ":reinforcing" | "balancing" | "reinforcing" | "unknown" | string;
  readonly band: DynamicsBandKey;
  readonly gain: DynamicsScalar;
  readonly cycleTimeDays?: DynamicsScalar;
  readonly target: DynamicsScalar;
  readonly measured: DynamicsScalar;
  readonly delaySteps?: DynamicsScalar;
  readonly xmileDelay?: XmileDelayMetadata;
  readonly observedAt: string;
  readonly deadband?: number;
  readonly damping?: number;
  readonly hysteresis?: number;
  readonly maxStepDelta?: number;
  readonly currentWip?: number;
  readonly minWip?: number;
  readonly maxWip?: number;
  readonly previousDirection?: FeedbackDirection;
  readonly previousDelta?: number;
  readonly hold?: boolean;
  readonly crtChanged?: boolean;
  readonly requiresOwner?: boolean;
  readonly vsmLayer?: VsmLayer;
  readonly actorLayer?: VsmLayer;
  readonly variety?: CyberneticsVarietyInput;
  readonly reward?: CyberneticsRewardInput;
  readonly wellbecoming?: CyberneticsWellbecomingInput;
}

const BAND_MAP: Readonly<Record<string, MeadowsBand>> = Object.freeze({
  ":band/A": "A",
  "band/A": "A",
  A: "A",
  ":band/B": "B",
  "band/B": "B",
  B: "B",
  ":band/C": "C",
  "band/C": "C",
  C: "C",
  ":band/D": "D",
  "band/D": "D",
  D: "D",
  ":band/E": "E",
  "band/E": "E",
  E: "E",
});

export function normalizeDynamicsBand(raw: string): MeadowsBand {
  if (typeof raw === "string" && Object.hasOwn(BAND_MAP, raw)) {
    return BAND_MAP[raw];
  }
  throw new Error(`unknown-dynamics-band:${String(raw)}`);
}

export function normalizeDynamicsLoopKind(raw: string | null | undefined): LoopKind {
  if (raw === ":balancing" || raw === "balancing") return "balancing";
  if (raw === ":reinforcing" || raw === "reinforcing") return "reinforcing";
  return "unknown";
}

export function normalizeDynamicsScalar(raw: DynamicsScalar): MeasuredNumber {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Object.is(raw, -0) || raw === 0 ? 0 : raw;
  }
  return UNMEASURED;
}

/**
 * Translates XMILE 1.0 delay metadata into dimensionless delay steps (`delayTime / dt`).
 * Unsimulated stock types (`conveyor`, `queue` in xmile.execute v1) and unmeasured /
 * non-positive `dt` stay explicitly `unmeasured`.
 */
export function deriveDelayStepsFromXmile(meta: XmileDelayMetadata): MeasuredNumber {
  if (meta.stockType === "conveyor" || meta.stockType === "queue") {
    return UNMEASURED;
  }
  const delayTime = normalizeDynamicsScalar(meta.delayTime);
  const dt = normalizeDynamicsScalar(meta.dt);
  if (delayTime === UNMEASURED || dt === UNMEASURED || delayTime < 0 || dt <= 0) {
    return UNMEASURED;
  }
  if (meta.builtin === "none" && delayTime === 0) {
    return 0;
  }
  const ratio = Number((delayTime / dt).toFixed(6));
  return Object.is(ratio, -0) || ratio === 0 ? 0 : ratio;
}

export function fromDynamicsLoop(spec: DynamicsLoopAdapterInput): CyberneticsFeedbackInput {
  const band = normalizeDynamicsBand(spec.band);
  const delaySteps =
    spec.delaySteps !== undefined
      ? normalizeDynamicsScalar(spec.delaySteps)
      : spec.xmileDelay
        ? deriveDelayStepsFromXmile(spec.xmileDelay)
        : UNMEASURED;

  return {
    scope: spec.scope,
    initiativeId: spec.initiativeId,
    loopId: spec.id,
    metricId: spec.metricId,
    observedAt: spec.observedAt,
    loopKind: normalizeDynamicsLoopKind(spec.kind),
    meadowsBand: band,
    vsmLayer: spec.vsmLayer,
    actorLayer: spec.actorLayer,
    target: normalizeDynamicsScalar(spec.target),
    measured: normalizeDynamicsScalar(spec.measured),
    delaySteps,
    loopGain: normalizeDynamicsScalar(spec.gain),
    cycleTimeDays:
      spec.cycleTimeDays !== undefined
        ? normalizeDynamicsScalar(spec.cycleTimeDays)
        : undefined,
    deadband: spec.deadband,
    damping: spec.damping,
    hysteresis: spec.hysteresis,
    maxStepDelta: spec.maxStepDelta,
    currentWip: spec.currentWip,
    minWip: spec.minWip,
    maxWip: spec.maxWip,
    previousDirection: spec.previousDirection,
    previousDelta: spec.previousDelta,
    hold: spec.hold,
    crtChanged: spec.crtChanged,
    requiresOwner: spec.requiresOwner,
    variety: spec.variety,
    reward: spec.reward,
    wellbecoming: spec.wellbecoming,
    provenance: {
      adapter: "dynamics.core",
      dynamicsBandKey: MEADOWS_BANDS[band].dynamicsKey,
      xmileBuiltin: spec.xmileDelay?.builtin ?? null,
      xmileStockType: spec.xmileDelay?.stockType ?? null,
      xmileTimeUnits: spec.xmileDelay?.timeUnits ?? null,
    },
  };
}

// ---------------------------------------------------------------- kotoba.agent projection

export type AgentRunStatus =
  | "queued"
  | "leased"
  | "running"
  | "checkpointed"
  | "held"
  | "succeeded"
  | "failed"
  | "rejected"
  | "cancelled";

export type TurnLoopExitReason =
  | "none"
  | "max-iterations-reached"
  | "budget-exhausted"
  | "interrupted-by-user"
  | "review-input-budget-exhausted";

export interface AgentRunTelemetryInput {
  readonly runId: string;
  readonly scope: string;
  readonly initiativeId?: string;
  readonly observedAt: string;
  readonly status: AgentRunStatus | `:${AgentRunStatus}`;
  readonly apiCallCount?: DynamicsScalar;
  readonly maxIterations?: DynamicsScalar;
  readonly budgetUsed?: DynamicsScalar;
  readonly budgetMax?: DynamicsScalar;
  readonly graceActive?: boolean;
  readonly elapsedMs?: DynamicsScalar;
  readonly deadlineMs?: DynamicsScalar;
  readonly exitReason?: TurnLoopExitReason | `:${TurnLoopExitReason}` | 0 | 1 | 2 | 3 | 4;
  readonly attempt?: number;
  readonly targetUtilization?: DynamicsScalar;
  readonly delaySteps?: DynamicsScalar;
  readonly loopGain?: DynamicsScalar;
  readonly deadband?: number;
  readonly damping?: number;
  readonly hysteresis?: number;
  readonly maxStepDelta?: number;
  readonly currentWip?: number;
  readonly minWip?: number;
  readonly maxWip?: number;
  readonly previousDirection?: FeedbackDirection;
  readonly previousDelta?: number;
  readonly hold?: boolean;
  readonly crtChanged?: boolean;
  readonly requiresOwner?: boolean;
  readonly vsmLayer?: VsmLayer;
  readonly actorLayer?: VsmLayer;
  readonly variety?: CyberneticsVarietyInput;
  readonly reward?: CyberneticsRewardInput;
  readonly wellbecoming?: CyberneticsWellbecomingInput;
}

const DEFAULT_AGENT_TARGET_UTILIZATION = 0.75;

const EXIT_REASON_MAP: Readonly<Record<string, TurnLoopExitReason>> = Object.freeze({
  "0": "none",
  none: "none",
  ":none": "none",
  "1": "max-iterations-reached",
  "max-iterations-reached": "max-iterations-reached",
  ":max-iterations-reached": "max-iterations-reached",
  "2": "budget-exhausted",
  "budget-exhausted": "budget-exhausted",
  ":budget-exhausted": "budget-exhausted",
  "3": "interrupted-by-user",
  "interrupted-by-user": "interrupted-by-user",
  ":interrupted-by-user": "interrupted-by-user",
  "4": "review-input-budget-exhausted",
  "review-input-budget-exhausted": "review-input-budget-exhausted",
  ":review-input-budget-exhausted": "review-input-budget-exhausted",
});

export function normalizeTurnLoopExitReason(
  raw: AgentRunTelemetryInput["exitReason"],
): TurnLoopExitReason {
  if (raw === undefined) return "none";
  const key = String(raw);
  if (Object.hasOwn(EXIT_REASON_MAP, key)) {
    return EXIT_REASON_MAP[key];
  }
  throw new Error(`unknown-turn-loop-exit-reason:${key}`);
}

function measureRatio(
  numeratorRaw: DynamicsScalar,
  denominatorRaw: DynamicsScalar,
): { present: boolean; valid: boolean; value: number | null } {
  if (numeratorRaw === undefined && denominatorRaw === undefined) {
    return { present: false, valid: true, value: null };
  }
  const numerator = normalizeDynamicsScalar(numeratorRaw);
  const denominator = normalizeDynamicsScalar(denominatorRaw);
  if (
    numerator === UNMEASURED ||
    denominator === UNMEASURED ||
    numerator < 0 ||
    denominator <= 0
  ) {
    return { present: true, valid: false, value: null };
  }
  const ratio = Number((numerator / denominator).toFixed(6));
  return {
    present: true,
    valid: Number.isFinite(ratio),
    value: Object.is(ratio, -0) || ratio === 0 ? 0 : ratio,
  };
}

/**
 * Projects `kotoba.agent` run-loop telemetry into a proposal-only
 * `CyberneticsFeedbackInput`. Leaves `delaySteps` and `loopGain` explicitly
 * `unmeasured` when omitted, and preserves dead-end refusals (`:rejected`,
 * `:cancelled`), `:held`, and user/budget exits as fail-closed holds.
 */
export function projectAgentRunTelemetry(
  telemetry: AgentRunTelemetryInput,
): CyberneticsFeedbackInput {
  const status = (
    telemetry.status.startsWith(":") ? telemetry.status.slice(1) : telemetry.status
  ) as AgentRunStatus;
  const exitReason = normalizeTurnLoopExitReason(telemetry.exitReason);

  const pairs = [
    measureRatio(telemetry.budgetUsed, telemetry.budgetMax),
    measureRatio(telemetry.apiCallCount, telemetry.maxIterations),
    measureRatio(telemetry.elapsedMs, telemetry.deadlineMs),
  ];

  const hasInvalidPair = pairs.some((pair) => pair.present && !pair.valid);
  const validRatios = pairs
    .filter((pair) => pair.valid && pair.value !== null)
    .map((pair) => pair.value as number);
  const measured: MeasuredNumber =
    hasInvalidPair || validRatios.length === 0
      ? UNMEASURED
      : Number(Math.max(...validRatios).toFixed(6));

  const target: MeasuredNumber =
    telemetry.targetUtilization === undefined
      ? DEFAULT_AGENT_TARGET_UTILIZATION
      : normalizeDynamicsScalar(telemetry.targetUtilization);

  const hold =
    telemetry.hold === true ||
    status === "held" ||
    status === "rejected" ||
    status === "cancelled" ||
    exitReason === "interrupted-by-user" ||
    exitReason === "budget-exhausted" ||
    exitReason === "review-input-budget-exhausted";

  const requiresOwner =
    telemetry.requiresOwner === true ||
    status === "rejected" ||
    exitReason === "interrupted-by-user";

  return {
    scope: telemetry.scope,
    initiativeId: telemetry.initiativeId,
    loopId: telemetry.runId,
    metricId: "agent-run-utilization",
    observedAt: telemetry.observedAt,
    loopKind: "balancing",
    meadowsBand: "C",
    vsmLayer: telemetry.vsmLayer,
    actorLayer: telemetry.actorLayer,
    target,
    measured,
    delaySteps: normalizeDynamicsScalar(telemetry.delaySteps),
    loopGain: normalizeDynamicsScalar(telemetry.loopGain),
    deadband: telemetry.deadband,
    damping: telemetry.damping,
    hysteresis: telemetry.hysteresis,
    maxStepDelta: telemetry.maxStepDelta,
    currentWip: telemetry.currentWip,
    minWip: telemetry.minWip,
    maxWip: telemetry.maxWip,
    previousDirection: telemetry.previousDirection,
    previousDelta: telemetry.previousDelta,
    hold,
    crtChanged: telemetry.crtChanged,
    requiresOwner,
    variety: telemetry.variety,
    reward: telemetry.reward,
    wellbecoming: telemetry.wellbecoming,
    provenance: {
      adapter: "kotoba.agent",
      runId: telemetry.runId,
      runStatus: status,
      exitReason,
      graceActive: telemetry.graceActive === true,
      attempt: telemetry.attempt ?? null,
    },
  };
}

export function evaluateAgentRunTelemetry(
  telemetry: AgentRunTelemetryInput,
  now: Date | number = Date.now(),
): CyberneticsFeedbackResult {
  return evaluateCyberneticsFeedback(projectAgentRunTelemetry(telemetry), now);
}
