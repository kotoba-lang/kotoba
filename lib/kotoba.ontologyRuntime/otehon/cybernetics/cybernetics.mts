// Pure, deterministic, zero-I/O cybernetics negative-feedback evaluator
// conforming to canonical JUN-1876 (schema `awai.cybernetics-feedback.v1`).
//
// Data != Authority: every evaluation is proposal-only (`proposalOnly: true`,
// `grantsAuthority: false`, `dataEqualsAuthority: false`, `maxStartsWhenHeld: 0`)
// and never lifts `hold`, `crtChanged`, `requiresOwner`, consent, or safety gates,
// nor clears valid 4-tree records.

import { createHash } from "node:crypto";

export const CYBERNETICS_FEEDBACK_SCHEMA = "awai.cybernetics-feedback.v1" as const;
export const CYBERNETICS_MAX_AGE_MS = 1_800_000 as const; // 30 minutes
export const STABILITY_PRODUCT_LIMIT = 1.0 as const;
export const REWARD_BASELINE_WEIGHT = 5 as const; // JUN-1841
export const REWARD_TRIAL_WEIGHT = 15 as const; // JUN-1841
export const MAX_STARTS_WHEN_HELD = 0 as const;
export const UNMEASURED = "unmeasured" as const;

export const DEFAULT_DAMPING = 0.5;
export const DEFAULT_DEADBAND = 0;
export const DEFAULT_HYSTERESIS = 0;
export const DEFAULT_MAX_STEP_DELTA = 1;

export const MEADOWS_BANDS = Object.freeze({
  A: Object.freeze({
    dynamicsKey: ":band/A" as const,
    tiers: [2, 3, 4] as const,
    label: "goals / self-organization / paradigm",
    weight: 10,
  }),
  B: Object.freeze({
    dynamicsKey: ":band/B" as const,
    tiers: [5, 6] as const,
    label: "rules / information-flow structure",
    weight: 7,
  }),
  C: Object.freeze({
    dynamicsKey: ":band/C" as const,
    tiers: [7, 8] as const,
    label: "feedback loop strength / gain",
    weight: 5,
  }),
  D: Object.freeze({
    dynamicsKey: ":band/D" as const,
    tiers: [9, 10] as const,
    label: "stock-flow structure / delays",
    weight: 3,
  }),
  E: Object.freeze({
    dynamicsKey: ":band/E" as const,
    tiers: [11, 12] as const,
    label: "constants / parameters / buffers",
    weight: 1,
  }),
});

export type Unmeasured = typeof UNMEASURED;
export type MeasuredNumber = number | Unmeasured;
export type LoopKind = "balancing" | "reinforcing" | "unknown";
export type MeadowsBand = keyof typeof MEADOWS_BANDS;
export type StabilityStatus =
  | "unverified"
  | "unstable-sign"
  | "oscillation-risk"
  | "bounded-stable";
export type VsmLayer = "S1-3-operational" | "S4-policy-design" | "S5-owner-gate";
export type VarietyStatus = "unmeasured" | "sufficient" | "insufficient-variety";
export type RewardStatus = "unmeasured" | "baseline" | "trial-active" | "revert-baseline";
export type WellbecomingStatus =
  | "not-applicable"
  | "compliant"
  | "slowdown-advised"
  | "violation";
export type FreshnessStatus = "fresh" | "stale" | "future" | "invalid";
export type FeedbackDirection = "increase" | "decrease" | "steady";
export type FeedbackDecision = "propose-adjust" | "steady" | "hold" | "revert-baseline";

const LOOP_KINDS: readonly LoopKind[] = ["balancing", "reinforcing", "unknown"];
const VSM_LAYERS: readonly VsmLayer[] = [
  "S1-3-operational",
  "S4-policy-design",
  "S5-owner-gate",
];
const FEEDBACK_DIRECTIONS: readonly FeedbackDirection[] = [
  "increase",
  "decrease",
  "steady",
];

const ISO_WITH_TZ_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SECRET_PATTERNS: readonly RegExp[] = [
  /op:\/\//i,
  /-----BEGIN /,
  /gh[pousr]_[A-Za-z0-9_]{8,}/,
  /github_pat_[A-Za-z0-9_]{8,}/,
  /sk-(?:live|test|proj|ant-)?[A-Za-z0-9_-]{8,}/,
  /pk_live_[A-Za-z0-9_]{8,}/,
  /lin_api_[A-Za-z0-9_]{8,}/,
  /AKIA[0-9A-Z]{16}/,
  /Bearer\s+\S+/i,
  /xox[baprs]-[A-Za-z0-9-]{8,}/,
  /AIza[0-9A-Za-z_-]{20,}/,
  /(?:password|passwd|private[_-]?key|api[_-]?key|secret[_-]?key)\s*[:=]/i,
];

export interface CyberneticsVarietyInput {
  readonly controllerActions?: number | null | Unmeasured;
  readonly disturbanceClasses?: number | null | Unmeasured;
}

export interface CyberneticsRewardInput {
  readonly trialActive?: boolean;
  readonly signed?: boolean | null;
  readonly fresh?: boolean | null;
  readonly comparableWeeksMeasured?: boolean | null;
  readonly missingWeeks?: number | null;
  readonly regressions?: number | null;
  readonly postTrialDecline?: boolean | null;
  readonly selfScored?: boolean | null;
  readonly criteriaAltered?: boolean | null;
  readonly appliedWeight?: number | null;
}

export interface CyberneticsWellbecomingInput {
  readonly appliesToHumanWellbecoming?: boolean;
  readonly optIn?: boolean | null;
  readonly nonComparative?: boolean | null;
  readonly nonPunitive?: boolean | null;
  readonly slowdownRequested?: boolean | null;
  readonly diagnostic?: boolean | null;
  readonly populationRanking?: boolean | null;
  readonly coupledToRewardOrCredit?: boolean | null;
  readonly storesRawOffDevice?: boolean | null;
}

export interface CyberneticsFeedbackInput {
  readonly scope: string;
  readonly initiativeId?: string;
  readonly loopId: string;
  readonly metricId?: string;
  readonly observedAt: string;
  readonly loopKind?: LoopKind;
  readonly meadowsBand?: MeadowsBand;
  readonly vsmLayer?: VsmLayer;
  readonly actorLayer?: VsmLayer;
  readonly target?: number | null | Unmeasured;
  readonly measured?: number | null | Unmeasured;
  readonly delaySteps?: number | null | Unmeasured;
  readonly loopGain?: number | null | Unmeasured;
  readonly cycleTimeDays?: number | null | Unmeasured;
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
  readonly clearsValidTrees?: boolean;
  readonly variety?: CyberneticsVarietyInput;
  readonly reward?: CyberneticsRewardInput;
  readonly wellbecoming?: CyberneticsWellbecomingInput;
  readonly provenance?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface CyberneticsFeedbackResult {
  readonly schema: typeof CYBERNETICS_FEEDBACK_SCHEMA;
  readonly scope: string;
  readonly initiativeId: string | null;
  readonly loopId: string;
  readonly metricId: string | null;
  readonly observedAt: string;
  readonly evaluatedAt: string;
  readonly freshness: FreshnessStatus;
  readonly ageMs: MeasuredNumber;
  readonly decision: FeedbackDecision;
  readonly direction: FeedbackDirection;
  readonly proposedDelta: number;
  readonly proposedWip: number | null;
  readonly maxStartsProposal: number;
  readonly maxStartsWhenHeld: typeof MAX_STARTS_WHEN_HELD;
  readonly preserveValidTrees: true;
  readonly gates: {
    readonly hold: boolean;
    readonly crtChanged: boolean;
    readonly requiresOwner: boolean;
    readonly clearsValidTreesRequested: boolean;
  };
  readonly vsm: {
    readonly targetLayer: VsmLayer;
    readonly actorLayer: VsmLayer;
    readonly effectiveLayer: VsmLayer;
    readonly violation: boolean;
    readonly reasons: string[];
  };
  readonly signal: {
    readonly target: MeasuredNumber;
    readonly measured: MeasuredNumber;
    readonly error: MeasuredNumber;
    readonly unmeasuredFields: string[];
  };
  readonly dynamics: {
    readonly loopKind: LoopKind;
    readonly meadowsBand: MeadowsBand | null;
    readonly meadowsWeight: number | Unmeasured;
    readonly delaySteps: MeasuredNumber;
    readonly loopGain: MeasuredNumber;
    readonly cycleTimeDays: MeasuredNumber;
    readonly stabilityProduct: MeasuredNumber;
    readonly stability: StabilityStatus;
  };
  readonly controller: {
    readonly deadband: number;
    readonly damping: number;
    readonly hysteresis: number;
    readonly maxStepDelta: number;
    readonly rawDelta: number | null;
    readonly proposedDelta: number;
    readonly clamped: boolean;
    readonly inDeadband: boolean;
    readonly hysteresisSuppressed: boolean;
  };
  readonly variety: {
    readonly status: VarietyStatus;
    readonly controllerActions: MeasuredNumber;
    readonly disturbanceClasses: MeasuredNumber;
    readonly requisiteVarietyMet: boolean | null;
    readonly deficit: number | null;
  };
  readonly reward: {
    readonly policyVersion: "JUN-1841.v1";
    readonly status: RewardStatus;
    readonly revertedToBaseline: boolean;
    readonly weight: number;
    readonly baselineWeight: typeof REWARD_BASELINE_WEIGHT;
    readonly reasons: string[];
  };
  readonly wellbecoming: {
    readonly status: WellbecomingStatus;
    readonly compliant: boolean;
    readonly slowdownActive: boolean;
    readonly boundaries: readonly ["G2", "G3", "G8"];
    readonly violations: string[];
  };
  readonly blockers: string[];
  readonly flags: string[];
  readonly provenance: Readonly<Record<string, string | number | boolean | null>> | null;
  readonly proposalOnly: true;
  readonly grantsAuthority: false;
  readonly dataEqualsAuthority: false;
  readonly inputsDigest: string;
  readonly digest: string;
}

function normalizeZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

function round6(n: number): number {
  return normalizeZero(Number(n.toFixed(6)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pushUnique(list: string[], code: string): void {
  if (!list.includes(code)) list.push(code);
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (Number.isNaN(value)) return '{"$nonFinite":"NaN"}';
    if (!Number.isFinite(value)) {
      return `{"$nonFinite":${JSON.stringify(value > 0 ? "Infinity" : "-Infinity")}}`;
    }
    return JSON.stringify(normalizeZero(value));
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",") + "]";
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec)
      .filter((key) => rec[key] !== undefined)
      .sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(rec[key])).join(",") + "}";
  }
  return "null";
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function encodeNumericInputForDigest(value: unknown): unknown {
  if (value === undefined) return { $state: "unmeasured:missing" };
  if (value === null) return { $state: "unmeasured:null" };
  if (typeof value === "number" && !Number.isFinite(value)) {
    return { $state: `unmeasured:${String(value)}` };
  }
  return value;
}

function encodeInputForDigest(input: CyberneticsFeedbackInput): Record<string, unknown> {
  return {
    ...input,
    target: encodeNumericInputForDigest(input.target),
    measured: encodeNumericInputForDigest(input.measured),
    delaySteps: encodeNumericInputForDigest(input.delaySteps),
    loopGain: encodeNumericInputForDigest(input.loopGain),
    cycleTimeDays: encodeNumericInputForDigest(input.cycleTimeDays),
    variety:
      input.variety === undefined
        ? undefined
        : {
            controllerActions: encodeNumericInputForDigest(input.variety.controllerActions),
            disturbanceClasses: encodeNumericInputForDigest(input.variety.disturbanceClasses),
          },
  };
}

function normalizeMeasured(value: unknown): MeasuredNumber {
  if (typeof value === "number" && Number.isFinite(value)) {
    return normalizeZero(value);
  }
  return UNMEASURED;
}

function hasUnsafeText(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (CONTROL_CHAR_RE.test(value)) return true;
  return SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

function isVsmLayer(value: unknown): value is VsmLayer {
  return typeof value === "string" && (VSM_LAYERS as readonly string[]).includes(value);
}

function isLoopKind(value: unknown): value is LoopKind {
  return typeof value === "string" && (LOOP_KINDS as readonly string[]).includes(value);
}

function isFeedbackDirection(value: unknown): value is FeedbackDirection {
  return typeof value === "string" && (FEEDBACK_DIRECTIONS as readonly string[]).includes(value);
}

function checkFreshness(
  observedAt: unknown,
  nowMs: number,
): { status: FreshnessStatus; ageMs: MeasuredNumber } {
  if (typeof observedAt !== "string") {
    return { status: "invalid", ageMs: UNMEASURED };
  }
  const match = ISO_WITH_TZ_RE.exec(observedAt);
  if (!match) {
    return { status: "invalid", ageMs: UNMEASURED };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const tzSign = match[9];
  const tzHour = tzSign ? Number(match[10]) : 0;
  const tzMinute = tzSign ? Number(match[11]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    tzHour > 23 ||
    tzMinute > 59
  ) {
    return { status: "invalid", ageMs: UNMEASURED };
  }

  // Reject rolled-over calendar dates such as 2026-02-30T00:00:00Z.
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return { status: "invalid", ageMs: UNMEASURED };
  }

  const observedMs = Date.parse(observedAt);
  if (!Number.isFinite(observedMs)) {
    return { status: "invalid", ageMs: UNMEASURED };
  }

  const ageMs = normalizeZero(nowMs - observedMs);
  if (ageMs < 0) return { status: "future", ageMs };
  if (ageMs > CYBERNETICS_MAX_AGE_MS) return { status: "stale", ageMs };
  return { status: "fresh", ageMs };
}

function evaluateVariety(
  input: CyberneticsVarietyInput | undefined,
  blockers: string[],
): CyberneticsFeedbackResult["variety"] {
  if (input === undefined) {
    return {
      status: "unmeasured",
      controllerActions: UNMEASURED,
      disturbanceClasses: UNMEASURED,
      requisiteVarietyMet: null,
      deficit: null,
    };
  }
  const ca = input.controllerActions;
  const dc = input.disturbanceClasses;
  const validCa = typeof ca === "number" && Number.isSafeInteger(ca) && ca >= 0;
  const validDc = typeof dc === "number" && Number.isSafeInteger(dc) && dc >= 0;
  const controllerActions: MeasuredNumber = validCa ? normalizeZero(ca) : UNMEASURED;
  const disturbanceClasses: MeasuredNumber = validDc ? normalizeZero(dc) : UNMEASURED;
  if (!validCa || !validDc) {
    pushUnique(blockers, "ashby:unmeasured-variety");
    return {
      status: "unmeasured",
      controllerActions,
      disturbanceClasses,
      requisiteVarietyMet: null,
      deficit: null,
    };
  }
  if (ca < dc) {
    pushUnique(blockers, "ashby:insufficient-variety");
    return {
      status: "insufficient-variety",
      controllerActions,
      disturbanceClasses,
      requisiteVarietyMet: false,
      deficit: dc - ca,
    };
  }
  return {
    status: "sufficient",
    controllerActions,
    disturbanceClasses,
    requisiteVarietyMet: true,
    deficit: 0,
  };
}

function evaluateReward(
  input: CyberneticsRewardInput | undefined,
): CyberneticsFeedbackResult["reward"] {
  if (input === undefined) {
    return {
      policyVersion: "JUN-1841.v1",
      status: "unmeasured",
      revertedToBaseline: false,
      weight: REWARD_BASELINE_WEIGHT,
      baselineWeight: REWARD_BASELINE_WEIGHT,
      reasons: ["reward-unmeasured"],
    };
  }

  const reasons: string[] = [];
  if (input.selfScored === true) pushUnique(reasons, "JUN-1841:self-scored");
  if (input.criteriaAltered === true) pushUnique(reasons, "JUN-1841:criteria-altered");

  if (input.regressions !== undefined && input.regressions !== null) {
    if (!Number.isSafeInteger(input.regressions) || input.regressions < 0 || input.regressions > 0) {
      pushUnique(reasons, "JUN-1841:regression");
    }
  }
  if (input.signed === false) pushUnique(reasons, "JUN-1841:unsigned");
  if (input.fresh === false) pushUnique(reasons, "JUN-1841:stale-reward");

  if (input.comparableWeeksMeasured === false) {
    pushUnique(reasons, "JUN-1841:missing-comparable-weeks");
  }
  if (input.missingWeeks !== undefined && input.missingWeeks !== null) {
    if (!Number.isSafeInteger(input.missingWeeks) || input.missingWeeks < 0 || input.missingWeeks > 0) {
      pushUnique(reasons, "JUN-1841:missing-comparable-weeks");
    }
  }
  if (input.postTrialDecline === true) pushUnique(reasons, "JUN-1841:post-trial-decline");

  if (input.trialActive === true) {
    if (input.signed !== true) pushUnique(reasons, "JUN-1841:unsigned");
    if (input.comparableWeeksMeasured !== true) {
      pushUnique(reasons, "JUN-1841:missing-comparable-weeks");
    }
  }

  if (reasons.length > 0) {
    return {
      policyVersion: "JUN-1841.v1",
      status: "revert-baseline",
      revertedToBaseline: true,
      weight: REWARD_BASELINE_WEIGHT,
      baselineWeight: REWARD_BASELINE_WEIGHT,
      reasons,
    };
  }

  if (input.trialActive === true) {
    const appliedWeight =
      typeof input.appliedWeight === "number" &&
      Number.isFinite(input.appliedWeight) &&
      input.appliedWeight > 0
        ? input.appliedWeight
        : REWARD_TRIAL_WEIGHT;
    return {
      policyVersion: "JUN-1841.v1",
      status: "trial-active",
      revertedToBaseline: false,
      weight: appliedWeight,
      baselineWeight: REWARD_BASELINE_WEIGHT,
      reasons: ["JUN-1841:trial-active"],
    };
  }

  return {
    policyVersion: "JUN-1841.v1",
    status: "baseline",
    revertedToBaseline: false,
    weight: REWARD_BASELINE_WEIGHT,
    baselineWeight: REWARD_BASELINE_WEIGHT,
    reasons: ["JUN-1841:baseline-active"],
  };
}

function evaluateWellbecoming(
  input: CyberneticsWellbecomingInput | undefined,
  blockers: string[],
  flags: string[],
): CyberneticsFeedbackResult["wellbecoming"] {
  const boundaries: readonly ["G2", "G3", "G8"] = ["G2", "G3", "G8"];
  if (input === undefined || input.appliesToHumanWellbecoming === false) {
    return {
      status: "not-applicable",
      compliant: true,
      slowdownActive: false,
      boundaries,
      violations: [],
    };
  }

  const violations: string[] = [];
  if (input.optIn !== true) pushUnique(violations, "G3:not-opt-in");
  if (input.nonComparative !== true) pushUnique(violations, "G2:comparative-wellbecoming");
  if (input.nonPunitive !== true) pushUnique(violations, "G8:punitive-wellbecoming");
  if (input.diagnostic === true) pushUnique(violations, "G3:diagnostic-wellbecoming");
  if (input.populationRanking === true) pushUnique(violations, "ADR-0022:population-ranking");
  if (input.coupledToRewardOrCredit === true) {
    pushUnique(violations, "ADR-0022:reward-or-credit-coupling");
  }
  if (input.storesRawOffDevice === true) pushUnique(violations, "AWAI-4546:raw-off-device");

  if (violations.length > 0) {
    pushUnique(blockers, "wellbecoming:violation");
    return {
      status: "violation",
      compliant: false,
      slowdownActive: false,
      boundaries,
      violations,
    };
  }

  if (input.slowdownRequested === true) {
    pushUnique(flags, "wellbecoming:slowdown-advised");
    return {
      status: "slowdown-advised",
      compliant: true,
      slowdownActive: true,
      boundaries,
      violations: [],
    };
  }

  return {
    status: "compliant",
    compliant: true,
    slowdownActive: false,
    boundaries,
    violations: [],
  };
}

function sanitizeProvenance(
  raw: CyberneticsFeedbackInput["provenance"],
  blockers: string[],
): Readonly<Record<string, string | number | boolean | null>> | null {
  if (raw === undefined) return null;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    pushUnique(blockers, "input:invalid-provenance");
    return null;
  }
  const out: Record<string, string | number | boolean | null> = {};
  for (const key of Object.keys(raw).sort()) {
    const val = raw[key];
    if (hasUnsafeText(key) || hasUnsafeText(val)) {
      pushUnique(blockers, "ADR-0093:forbidden-secret-or-control-char");
      continue;
    }
    if (
      val === null ||
      typeof val === "boolean" ||
      typeof val === "string" ||
      (typeof val === "number" && Number.isFinite(val))
    ) {
      out[key] = typeof val === "number" ? normalizeZero(val) : val;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function evaluateCyberneticsFeedback(
  input: CyberneticsFeedbackInput,
  now: Date | number = Date.now(),
): CyberneticsFeedbackResult {
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    throw new Error("invalid-cybernetics-clock");
  }

  const blockers: string[] = [];
  const flags: string[] = [];

  // ADR-0093 & identifier hygiene (never echo secret values into diagnostics).
  const requiredIds: ReadonlyArray<readonly [string, unknown]> = [
    ["scope", input.scope],
    ["loopId", input.loopId],
  ];
  for (const [label, value] of requiredIds) {
    if (typeof value !== "string" || value.trim() === "") {
      pushUnique(blockers, `input:missing-${label}`);
    } else if (hasUnsafeText(value)) {
      pushUnique(blockers, "ADR-0093:forbidden-secret-or-control-char");
    }
  }
  for (const [label, value] of [
    ["initiativeId", input.initiativeId],
    ["metricId", input.metricId],
  ] as const) {
    if (value !== undefined) {
      if (typeof value !== "string" || value.trim() === "") {
        pushUnique(blockers, `input:invalid-${label}`);
      } else if (hasUnsafeText(value)) {
        pushUnique(blockers, "ADR-0093:forbidden-secret-or-control-char");
      }
    }
  }
  if (hasUnsafeText(input.observedAt)) {
    pushUnique(blockers, "ADR-0093:forbidden-secret-or-control-char");
  }
  const provenance = sanitizeProvenance(input.provenance, blockers);

  // Explicit `unmeasured` preservation (never coerced to 0 or pass).
  const target = normalizeMeasured(input.target);
  const measured = normalizeMeasured(input.measured);
  const delaySteps = normalizeMeasured(input.delaySteps);
  const loopGain = normalizeMeasured(input.loopGain);
  let cycleTimeDays = normalizeMeasured(input.cycleTimeDays);
  if (typeof cycleTimeDays === "number" && cycleTimeDays <= 0) {
    cycleTimeDays = UNMEASURED;
    pushUnique(flags, "dynamics:non-positive-cycle-time");
  }

  const unmeasuredFields: string[] = [];
  if (target === UNMEASURED) unmeasuredFields.push("target");
  if (measured === UNMEASURED) unmeasuredFields.push("measured");
  if (delaySteps === UNMEASURED) unmeasuredFields.push("delaySteps");
  if (loopGain === UNMEASURED) unmeasuredFields.push("loopGain");
  if (unmeasuredFields.length > 0) {
    pushUnique(blockers, `signal:unmeasured:${unmeasuredFields.join(",")}`);
  }
  const error: MeasuredNumber =
    typeof target === "number" && typeof measured === "number"
      ? round6(target - measured)
      : UNMEASURED;

  // Freshness <= 30m (1,800,000 ms).
  const freshness = checkFreshness(input.observedAt, nowMs);
  if (freshness.status !== "fresh") {
    pushUnique(blockers, `freshness:${freshness.status}`);
  }

  // Gate isolation (never clears valid 4-tree records).
  const hold = input.hold === true;
  const crtChanged = input.crtChanged === true;
  let requiresOwner = input.requiresOwner === true;
  const clearsValidTreesRequested = input.clearsValidTrees === true;
  if (hold) pushUnique(blockers, "gate:hold");
  if (crtChanged) pushUnique(blockers, "gate:crt-changed");
  if (requiresOwner) pushUnique(blockers, "gate:requires-owner");
  if (clearsValidTreesRequested) pushUnique(blockers, "gate:cannot-clear-valid-trees");

  // VSM layer separation (S1-3-operational / S4-policy-design / S5-owner-gate).
  const rawTargetLayer = input.vsmLayer ?? "S1-3-operational";
  const rawActorLayer = input.actorLayer ?? "S1-3-operational";
  const validTargetLayer = isVsmLayer(rawTargetLayer);
  const validActorLayer = isVsmLayer(rawActorLayer);
  const targetLayer: VsmLayer = validTargetLayer ? rawTargetLayer : "S1-3-operational";
  const actorLayer: VsmLayer = validActorLayer ? rawActorLayer : "S1-3-operational";
  let effectiveLayer: VsmLayer = targetLayer;
  let vsmViolation = false;
  const vsmReasons: string[] = [];

  if (!validTargetLayer || !validActorLayer) {
    vsmViolation = true;
    pushUnique(vsmReasons, "vsm:invalid-layer");
    pushUnique(blockers, "vsm:invalid-layer");
  }
  if (targetLayer === "S5-owner-gate" || requiresOwner) {
    effectiveLayer = "S5-owner-gate";
    requiresOwner = true;
    if (targetLayer === "S5-owner-gate") {
      pushUnique(vsmReasons, "vsm:s5-owner-gate-isolated");
      pushUnique(blockers, "vsm:s5-owner-gate-isolated");
      if (actorLayer !== "S5-owner-gate") {
        vsmViolation = true;
      }
    }
  }
  if (actorLayer === "S1-3-operational" && targetLayer === "S4-policy-design") {
    vsmViolation = true;
    pushUnique(vsmReasons, "vsm:s1-3-cannot-modify-s4-policy");
    pushUnique(blockers, "vsm:s1-3-cannot-modify-s4-policy");
  }

  // JUN-1250 stability classification (sign alone never proves stability).
  const rawLoopKind = input.loopKind ?? "unknown";
  let loopKind: LoopKind = "unknown";
  if (isLoopKind(rawLoopKind)) {
    loopKind = rawLoopKind;
  } else {
    pushUnique(blockers, "dynamics:invalid-loop-kind");
  }

  let meadowsBand: MeadowsBand | null = null;
  let meadowsWeight: number | Unmeasured = UNMEASURED;
  if (input.meadowsBand !== undefined) {
    if (Object.hasOwn(MEADOWS_BANDS, input.meadowsBand)) {
      meadowsBand = input.meadowsBand;
      meadowsWeight = MEADOWS_BANDS[input.meadowsBand].weight;
    } else {
      pushUnique(blockers, "dynamics:invalid-meadows-band");
    }
  }

  let stability: StabilityStatus;
  let stabilityProduct: MeasuredNumber = UNMEASURED;
  if (loopKind === "reinforcing" || (typeof loopGain === "number" && loopGain <= 0)) {
    stability = "unstable-sign";
    if (typeof delaySteps === "number" && delaySteps >= 0 && typeof loopGain === "number") {
      stabilityProduct = round6(delaySteps * loopGain);
    }
    pushUnique(blockers, "JUN-1250:unstable-sign");
  } else if (
    loopKind !== "balancing" ||
    delaySteps === UNMEASURED ||
    loopGain === UNMEASURED
  ) {
    stability = "unverified";
    pushUnique(blockers, "JUN-1250:stability-unverified");
  } else if (delaySteps < 0) {
    stability = "unverified";
    pushUnique(blockers, "JUN-1250:negative-delay-steps");
  } else {
    stabilityProduct = round6(delaySteps * loopGain);
    if (stabilityProduct >= STABILITY_PRODUCT_LIMIT) {
      stability = "oscillation-risk";
      pushUnique(blockers, "JUN-1250:oscillation-risk");
    } else {
      stability = "bounded-stable";
    }
  }

  // Ashby requisite variety.
  const variety = evaluateVariety(input.variety, blockers);

  // JUN-1841 reward governance.
  const reward = evaluateReward(input.reward);

  // AWAI-4546 (G2/G3/G8) human wellbecoming slowdown boundary.
  const wellbecoming = evaluateWellbecoming(input.wellbecoming, blockers, flags);
  if (wellbecoming.status === "violation") {
    effectiveLayer = "S5-owner-gate";
  }

  // Controller parameter validation.
  const deadband = input.deadband ?? DEFAULT_DEADBAND;
  const damping = input.damping ?? DEFAULT_DAMPING;
  const hysteresis = input.hysteresis ?? DEFAULT_HYSTERESIS;
  const maxStepDelta = input.maxStepDelta ?? DEFAULT_MAX_STEP_DELTA;
  const minWip = input.minWip ?? 0;

  const validDeadband = typeof deadband === "number" && Number.isFinite(deadband) && deadband >= 0;
  const validDamping =
    typeof damping === "number" && Number.isFinite(damping) && damping > 0 && damping <= 1;
  const validHysteresis =
    typeof hysteresis === "number" && Number.isFinite(hysteresis) && hysteresis >= 0;
  const validMaxStepDelta =
    typeof maxStepDelta === "number" && Number.isFinite(maxStepDelta) && maxStepDelta > 0;
  const validMinWip = typeof minWip === "number" && Number.isFinite(minWip) && minWip >= 0;
  const validCurrentWip =
    input.currentWip === undefined ||
    (typeof input.currentWip === "number" && Number.isFinite(input.currentWip) && input.currentWip >= 0);
  const validMaxWip =
    input.maxWip === undefined ||
    (typeof input.maxWip === "number" &&
      Number.isFinite(input.maxWip) &&
      input.maxWip >= (validMinWip ? minWip : 0));
  const validPrevDirection =
    input.previousDirection === undefined || isFeedbackDirection(input.previousDirection);
  const validPrevDelta =
    input.previousDelta === undefined ||
    (typeof input.previousDelta === "number" && Number.isFinite(input.previousDelta));

  if (!validDeadband) pushUnique(blockers, "controller:invalid-deadband");
  if (!validDamping) pushUnique(blockers, "controller:invalid-damping");
  if (!validHysteresis) pushUnique(blockers, "controller:invalid-hysteresis");
  if (!validMaxStepDelta) pushUnique(blockers, "controller:invalid-maxStepDelta");
  if (!validMinWip) pushUnique(blockers, "controller:invalid-minWip");
  if (!validCurrentWip) pushUnique(blockers, "controller:invalid-currentWip");
  if (!validMaxWip) pushUnique(blockers, "controller:invalid-maxWip");
  if (!validPrevDirection) pushUnique(blockers, "controller:invalid-previousDirection");
  if (!validPrevDelta) pushUnique(blockers, "controller:invalid-previousDelta");

  const safeCurrentWip =
    input.currentWip !== undefined && validCurrentWip ? normalizeZero(input.currentWip) : null;

  const inputsDigest = sha256Hex(
    canonicalJson({
      schema: CYBERNETICS_FEEDBACK_SCHEMA,
      input: encodeInputForDigest(input),
    }),
  );

  // Strict fail-closed decision precedence.
  let decision: FeedbackDecision;
  let direction: FeedbackDirection = "steady";
  let rawDelta: number | null = null;
  let proposedDelta = 0;
  let proposedWip: number | null = safeCurrentWip;
  let maxStartsProposal = 0;
  let clamped = false;
  let inDeadband = false;
  let hysteresisSuppressed = false;

  if (blockers.length > 0) {
    decision = "hold";
  } else if (reward.status === "revert-baseline") {
    decision = "revert-baseline";
  } else {
    const numericError = error as number;
    const numericGain = loopGain as number;
    const absError = Math.abs(numericError);

    if (absError <= deadband) {
      inDeadband = true;
      decision = "steady";
    } else {
      const desiredDirection: FeedbackDirection = numericError > 0 ? "increase" : "decrease";
      const reversingOrFromRest =
        input.previousDirection !== desiredDirection ||
        (input.previousDelta !== undefined &&
          (input.previousDelta === 0 || Math.sign(input.previousDelta) !== Math.sign(numericError)));

      if (hysteresis > 0 && reversingOrFromRest && absError <= deadband + hysteresis) {
        hysteresisSuppressed = true;
        pushUnique(flags, "controller:hysteresis-suppressed");
        decision = "steady";
      } else {
        rawDelta = round6(damping * numericGain * numericError);
        const stepClamped = clamp(rawDelta, -maxStepDelta, maxStepDelta);
        if (safeCurrentWip !== null) {
          const upperWip = input.maxWip ?? Infinity;
          const boundedWip = clamp(safeCurrentWip + stepClamped, minWip, upperWip);
          proposedDelta = round6(clamp(boundedWip - safeCurrentWip, -maxStepDelta, maxStepDelta));
          proposedWip = round6(safeCurrentWip + proposedDelta);
        } else {
          proposedDelta = round6(stepClamped);
          proposedWip = null;
        }
        clamped = proposedDelta !== rawDelta;

        if (wellbecoming.slowdownActive && proposedDelta > 0) {
          proposedDelta = 0;
          proposedWip = safeCurrentWip;
          decision = "steady";
          direction = "steady";
          maxStartsProposal = 0;
          pushUnique(flags, "wellbecoming:expansion-suppressed");
        } else if (proposedDelta === 0) {
          decision = "steady";
          direction = "steady";
          maxStartsProposal = 0;
        } else {
          decision = "propose-adjust";
          direction = proposedDelta > 0 ? "increase" : "decrease";
          if (proposedDelta > 0) {
            let starts = Math.min(
              Math.max(1, Math.floor(proposedDelta)),
              Math.max(1, Math.floor(maxStepDelta)),
            );
            if (safeCurrentWip !== null && input.maxWip !== undefined) {
              starts = Math.min(starts, Math.max(0, Math.floor(input.maxWip - safeCurrentWip)));
            }
            maxStartsProposal = starts;
          } else {
            maxStartsProposal = 0;
          }
        }
      }
    }
  }

  const body = {
    schema: CYBERNETICS_FEEDBACK_SCHEMA,
    scope: hasUnsafeText(input.scope) ? "redacted" : input.scope,
    initiativeId:
      input.initiativeId === undefined
        ? null
        : hasUnsafeText(input.initiativeId)
          ? "redacted"
          : input.initiativeId,
    loopId: hasUnsafeText(input.loopId) ? "redacted" : input.loopId,
    metricId:
      input.metricId === undefined
        ? null
        : hasUnsafeText(input.metricId)
          ? "redacted"
          : input.metricId,
    observedAt: hasUnsafeText(input.observedAt) ? "redacted" : input.observedAt,
    evaluatedAt: new Date(nowMs).toISOString(),
    freshness: freshness.status,
    ageMs: freshness.ageMs,
    decision,
    direction,
    proposedDelta,
    proposedWip,
    maxStartsProposal,
    maxStartsWhenHeld: MAX_STARTS_WHEN_HELD,
    preserveValidTrees: true as const,
    gates: {
      hold,
      crtChanged,
      requiresOwner,
      clearsValidTreesRequested,
    },
    vsm: {
      targetLayer,
      actorLayer,
      effectiveLayer,
      violation: vsmViolation,
      reasons: vsmReasons,
    },
    signal: {
      target,
      measured,
      error,
      unmeasuredFields,
    },
    dynamics: {
      loopKind,
      meadowsBand,
      meadowsWeight,
      delaySteps,
      loopGain,
      cycleTimeDays,
      stabilityProduct,
      stability,
    },
    controller: {
      deadband: validDeadband ? normalizeZero(deadband) : DEFAULT_DEADBAND,
      damping: validDamping ? normalizeZero(damping) : DEFAULT_DAMPING,
      hysteresis: validHysteresis ? normalizeZero(hysteresis) : DEFAULT_HYSTERESIS,
      maxStepDelta: validMaxStepDelta ? normalizeZero(maxStepDelta) : DEFAULT_MAX_STEP_DELTA,
      rawDelta,
      proposedDelta,
      clamped,
      inDeadband,
      hysteresisSuppressed,
    },
    variety,
    reward,
    wellbecoming,
    blockers,
    flags,
    provenance,
    proposalOnly: true as const,
    grantsAuthority: false as const,
    dataEqualsAuthority: false as const,
    inputsDigest,
  };

  const digest = sha256Hex(canonicalJson(body));
  return { ...body, digest };
}

export function verifyCyberneticsDigest(result: CyberneticsFeedbackResult): boolean {
  if (!result || typeof result !== "object" || typeof result.digest !== "string") {
    return false;
  }
  const { digest, ...body } = result;
  return sha256Hex(canonicalJson(body)) === digest;
}
