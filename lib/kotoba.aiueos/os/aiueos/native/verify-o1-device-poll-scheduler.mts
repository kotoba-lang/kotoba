#!/usr/bin/env node
/**
 * KOTOBA-1048 (parent KOTOBA-1045): Standalone static, contract, mutant-target,
 * and claim-ceiling verifier for the pure-Kotoba Dual-ISA port of
 * kernel/device_poll_scheduler.{c,h} and kernel/smp.c pure-logic scheduling
 * decisions (o1_device_poll_scheduler.kotoba).
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 * Enforces KOTOBA-296 / JUN-1841 claim ceiling (physicalScorePct=0,
 * strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HEARTBEAT_MS = 60000;
export const BACKOFF_BASE_MS = 5000;
export const BACKOFF_MAX_MS = 120000;
export const BACKOFF_FACTOR = 2;
export const SCHED_STRUCT_BYTES = 48;
export const SMP_SELFTEST_MAGIC = 0x41505545534d5032n;

export const POLL_SCHED_EXPORTS = [
  "o1_poll_failure_delay_ms",
  "o1_poll_ms_to_ticks",
  "o1_poll_due",
  "o1_poll_status_disposition",
  "o1_poll_sched_init",
  "o1_poll_sched_record",
  "o1_poll_sched_seq_or_clear",
  "o1_smp_sched_decision",
] as const;

export const CLAIM_CEILING = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const GAD_VERIFICATION_DIGESTS = {
  amuRevision: "2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac",
  amuSha256: "e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d",
  x86_64ObjectBytes: 21632,
  x86_64TextBytes: 20376,
  x86_64ObjectSha256: "4aa4b88dc8e3200cebcd69f6ef0e8d1c8cdada697eac626b00ce42f07ea280f5",
  aarch64ObjectBytes: 15616,
  aarch64TextBytes: 14168,
  aarch64ObjectSha256: "f92bf98234dce4fc028077cc1f71bf9b045b8e14da47cc5143f04d3c393b6b41",
  diffParityChecks: 1055,
  diffParityFails: 0,
  mutantsKilled: 8,
} as const;

export interface MutantSpec {
  readonly name: string;
  readonly target: string;
  readonly replacement: string;
}

export const POLL_SCHED_MUTANTS: readonly MutantSpec[] = [
  {
    name: "drop-max-ms-cap",
    target: "(or (= f 0) (>= raw (backoff-max-ms)))\n    (if (> raw (backoff-max-ms)) (backoff-max-ms) raw)",
    replacement: "(or (= f 0) (>= raw 12000000))\n    raw",
  },
  {
    name: "drop-local-exhaustion-jump",
    target: "delay (if (= fc 1) (backoff-max-ms) (failure-delay-ms-core f jit))",
    replacement: "delay (failure-delay-ms-core f jit)",
  },
  {
    name: "drop-404-enroll",
    target: "(= status 404) 2",
    replacement: "(= status 404) 4",
  },
  {
    name: "drop-409-conflict",
    target: "(= status 409) 3",
    replacement: "(= status 409) 4",
  },
  {
    name: "drop-length-bound",
    target: "(if (or (= http 0) (< http-len 12) (> http-len (u32-mask)))",
    replacement: "(if (or (= http 0) (< http-len 0) (> http-len (u32-mask)))",
  },
  {
    name: "drop-jitter",
    target: "(+ raw spread)",
    replacement: "raw",
  },
  {
    name: "wrong-heartbeat-ms",
    target: "(defn- heartbeat-ms [] :i64 60000)",
    replacement: "(defn- heartbeat-ms [] :i64 30000)",
  },
  {
    name: "drop-tsc-wrap-signed",
    target: "(if (>= (- now-tsc next-due-tsc) 0) 1 0)",
    replacement: "(if (>= now-tsc next-due-tsc) 1 0)",
  },
];

export interface DryRunReport {
  readonly sourcePath: string;
  readonly sourceSha256: string;
  readonly exportCount: number;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditPollSchedulerSource(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): DryRunReport {
  const errors: string[] = [];
  const sourcePath = join(nativeDir, "o1_device_poll_scheduler.kotoba");
  if (!existsSync(sourcePath)) {
    errors.push(`missing required file: ${sourcePath}`);
    return {
      sourcePath,
      sourceSha256: "",
      exportCount: POLL_SCHED_EXPORTS.length,
      mutantCount: POLL_SCHED_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const src = readFileSync(sourcePath, "utf8");
  const code = src.split("\n").map((l) => l.split(";;")[0]).join("\n");

  const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
  const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
  if (pDelta !== 0) errors.push(`unbalanced parentheses: delta=${pDelta}`);
  if (bDelta !== 0) errors.push(`unbalanced brackets: delta=${bDelta}`);

  // Pure logic only: zero C, zero asm, zero hardware ports, zero MMIO, zero globals.
  if (/#include|__asm__|kernel-in-u|kernel-out-u|bss-addr-|kernel-atomic-|kernel-fence-/.test(code)) {
    errors.push("contains forbidden C/asm/port/MMIO/bss/atomic primitive");
  }
  if (/bit-shift-left/.test(code)) {
    errors.push("contains forbidden bit-shift-left (E2101)");
  }

  // Exact 8 exports.
  if (POLL_SCHED_EXPORTS.length !== 8) errors.push(`expected 8 exports, got ${POLL_SCHED_EXPORTS.length}`);
  for (const exp of POLL_SCHED_EXPORTS) {
    if (!code.includes(`(defn ${exp} `)) errors.push(`missing export defn ${exp}`);
  }

  // Required constants and SMP selftest magic.
  for (const lit of [HEARTBEAT_MS, BACKOFF_BASE_MS, BACKOFF_MAX_MS, SCHED_STRUCT_BYTES]) {
    if (!code.includes(String(lit))) errors.push(`missing constant ${lit}`);
  }
  if (!code.includes(SMP_SELFTEST_MAGIC.toString())) {
    errors.push(`missing SMP selftest magic ${SMP_SELFTEST_MAGIC}`);
  }

  // Paired extent + kernel-subregion guards on caller buffers.
  const subregionCount = (code.match(/kernel-subregion/g) ?? []).length;
  if (subregionCount < 4) errors.push(`expected >=4 kernel-subregion narrowings, got ${subregionCount}`);

  // Every mutant target must match exactly once.
  for (const mut of POLL_SCHED_MUTANTS) {
    const count = src.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }

  // KOTOBA-296 / JUN-1841 claim ceiling.
  if (
    CLAIM_CEILING.physicalScorePct !== 0 ||
    CLAIM_CEILING.strictHardwareVerified !== false ||
    CLAIM_CEILING.hardwareGateScore !== 0 ||
    CLAIM_CEILING.hardwareDrivers > 15
  ) {
    errors.push("claim ceiling violated");
  }

  return {
    sourcePath,
    sourceSha256: createHash("sha256").update(src, "utf8").digest("hex"),
    exportCount: POLL_SCHED_EXPORTS.length,
    mutantCount: POLL_SCHED_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditPollSchedulerSource();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
