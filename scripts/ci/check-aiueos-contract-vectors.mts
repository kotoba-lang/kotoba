// Native x86_64 ELF64 contract vector verifier for 31 standalone reproduced
// AIUEOS kernel objects (kotoba-lang/aiueos#406). Three ADR-drifted browser
// contracts, three compiler-blocked contracts, four byte-drift contracts, and
// two external-fixture contracts are reported explicitly without weakening checks.
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCoreVector } from "./aiueos-vectors/builders-core.mts";
import { prepareQwen35Vector } from "./aiueos-vectors/builders-qwen35.mts";
import {
  asBigInt,
  asMap,
  asNum,
  asVec,
  type ContractSpec,
  type EdnValue,
  kwName,
  mapGet,
  parseEdn,
  type PreparedVector,
} from "./aiueos-vectors/edn.mts";
import { HarnessSession } from "./aiueos-vectors/harness.mts";

export { parseEdn };

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OS_DIR = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");

export const WIRED_CONTRACTS: readonly ContractSpec[] = [
  { contractFile: "sha256-region-v1.edn", objectFile: "sha256-region.o", symbol: "kotoba_aiueos_sha256_region", arity: 4, kind: "single" },
  { contractFile: "sha256-stream-v1.edn", objectFile: "sha256-stream.o", symbol: "kotoba_aiueos_sha256_stream", arity: 5, kind: "steps" },
  { contractFile: "hkdf-sha256-v1.edn", objectFile: "hkdf-sha256.o", symbol: "kotoba_aiueos_hkdf_sha256", arity: 3, kind: "single" },
  { contractFile: "aes128-gcm-v1.edn", objectFile: "aes128-gcm.o", symbol: "kotoba_aiueos_aes128_gcm", arity: 5, kind: "single" },
  { contractFile: "tls13-record-v1.edn", objectFile: "tls13-record.o", symbol: "kotoba_aiueos_tls13_record", arity: 5, kind: "single" },
  { contractFile: "device-worker-canonical-v1.edn", objectFile: "device-worker-canonical.o", symbol: "kotoba_aiueos_device_worker_canonical", arity: 4, kind: "single" },
  { contractFile: "install-intent-admit-v1.edn", objectFile: "install-intent-admit.o", symbol: "kotoba_aiueos_install_intent_admit", arity: 2, kind: "single" },
  { contractFile: "aes128-gcm-selftest-v1.edn", objectFile: "aes128-gcm-selftest.o", symbol: "kotoba_aiueos_aes128_gcm_selftest", arity: 2, kind: "single" },
  { contractFile: "device-worker-poll-response-v1.edn", objectFile: "device-worker-poll-response.o", symbol: "kotoba_aiueos_device_worker_poll_response", arity: 3, kind: "single" },
  { contractFile: "inference-milli-tokens-per-second-v1.edn", objectFile: "inference-milli-tokens-per-second.o", symbol: "kotoba_aiueos_inference_milli_tokens_per_second", arity: 2, kind: "single" },
  { contractFile: "inference-status-valid-v1.edn", objectFile: "inference-status-valid.o", symbol: "kotoba_aiueos_inference_status_valid", arity: 2, kind: "single" },
  { contractFile: "job-protocol-v1.edn", objectFile: "job-protocol-dispatch.o", symbol: "kotoba_aiueos_job_protocol", arity: 5, kind: "single" },
  { contractFile: "micro-infer-next-v1.edn", objectFile: "micro-infer-next.o", symbol: "kotoba_aiueos_micro_infer_next", arity: 3, kind: "single" },
  { contractFile: "model-handoff-validate-v1.edn", objectFile: "model-handoff-validate.o", symbol: "kotoba_aiueos_model_handoff_validate", arity: 2, kind: "single" },
  { contractFile: "model-mapping-plan-v1.edn", objectFile: "model-mapping-plan.o", symbol: "kotoba_aiueos_model_mapping_plan", arity: 3, kind: "single" },
  { contractFile: "relay-ack-valid-v1.edn", objectFile: "relay-ack-payload-valid.o", symbol: "kotoba_aiueos_relay_ack_payload_valid", arity: 4, kind: "single" },
  { contractFile: "relay-hello-v1.edn", objectFile: "relay-hello-payload.o", symbol: "kotoba_aiueos_relay_hello_payload", arity: 6, kind: "single" },
  { contractFile: "rtl8125-identify-v1.edn", objectFile: "rtl8125-identify.o", symbol: "kotoba_aiueos_rtl8125_identify", arity: 4, kind: "single" },
  { contractFile: "rtl8125-link-up-v1.edn", objectFile: "rtl8125-link-up.o", symbol: "kotoba_aiueos_rtl8125_link_up", arity: 2, kind: "single" },
  { contractFile: "browser-frame-v1.edn", objectFile: "browser-frame.o", symbol: "kotoba_aiueos_browser_frame", arity: 4, kind: "single" },
  { contractFile: "browser-damage-v1.edn", objectFile: "browser-damage.o", symbol: "kotoba_aiueos_browser_damage", arity: 5, kind: "single" },
  { contractFile: "device-worker-digest-v1.edn", objectFile: "device-worker-digest.o", symbol: "kotoba_aiueos_device_worker_digest", arity: 5, kind: "single" },
  { contractFile: "qwen35-gguf-header-valid-v1.edn", objectFile: "qwen35-gguf-header-valid.o", symbol: "kotoba_aiueos_qwen35_gguf_header_valid", arity: 3, kind: "single" },
  { contractFile: "qwen35-dot-f32-v1.edn", objectFile: "qwen35-dot-f32.o", symbol: "kotoba_aiueos_qwen35_dot_f32", arity: 5, kind: "single" },
  { contractFile: "qwen35-dequant-row-v1.edn", objectFile: "qwen35-dequant-row.o", symbol: "kotoba_aiueos_qwen35_dequant_row", arity: 5, kind: "single" },
  { contractFile: "qwen35-activation-v1.edn", objectFile: "qwen35-activation.o", symbol: "kotoba_aiueos_qwen35_activation", arity: 8, kind: "steps" },
  { contractFile: "qwen35-norm-v1.edn", objectFile: "qwen35-norm.o", symbol: "kotoba_aiueos_qwen35_norm", arity: 8, kind: "single" },
  { contractFile: "qwen35-hadamard-v1.edn", objectFile: "qwen35-hadamard.o", symbol: "kotoba_aiueos_qwen35_hadamard", arity: 4, kind: "single" },
  { contractFile: "qwen35-rope-v1.edn", objectFile: "qwen35-rope.o", symbol: "kotoba_aiueos_qwen35_rope", arity: 4, kind: "single" },
  { contractFile: "qwen35-recurrent-step-v1.edn", objectFile: "qwen35-recurrent-step.o", symbol: "kotoba_aiueos_qwen35_recurrent_step", arity: 4, kind: "single" },
  { contractFile: "qwen35-attention-v1.edn", objectFile: "qwen35-attention.o", symbol: "kotoba_aiueos_qwen35_attention", arity: 4, kind: "single" },
];

export const CONTRACT_DRIFT_FROM_OBJECT: readonly { contract: string; reason: string }[] = [
  { contract: "browser-reduce-v1.edn", reason: "ADR-0254 expanded word 31 bits 4..7 to minimized register (>255 -> -7); vector :an-app-register-past-app-4-is-refused still seeds 0x10 expecting -7 (1/115 vectors drifted)" },
  { contract: "browser-frame2-v1.edn", reason: "ADR-0250..0268 added window chrome/status/network/tray/notification draw ops; contract still expects pre-ADR-0250 draw lists" },
  { contract: "browser-ime-v2.edn", reason: "ADR-0254..0267 updated editing/caret/selection model; 5/120 vectors differ from committed browser-ime.o" },
];

export const BLOCKED_BY_COMPILER: readonly { contract: string; reason: string }[] = [
  { contract: "cid-v1-admit-v1.edn", reason: "E2004: requires aiueos.sha256 (multi-module compile unsupported)" },
  { contract: "value-runtime-cas-verify-v1.edn", reason: "E2004: requires other modules (single-file compile unsupported)" },
  { contract: "value-handle-arena-v1.edn", reason: "E2101: unknown or unsupported form kernel-try-lock-u32" },
];

export const NOT_REPRODUCED_BYTE_DRIFT: readonly { contract: string; reason: string }[] = [
  { contract: "qwen35-matvec-v1.edn", reason: "Listed in native-reproduction.json notReproduced (byte drift under pinned Amu)" },
  { contract: "qwen35-vocab-index-build-v1.edn", reason: "Listed in native-reproduction.json notReproduced (byte drift under pinned Amu)" },
  { contract: "qwen35-tokenize-v1.edn", reason: "Listed in native-reproduction.json notReproduced (byte drift under pinned Amu)" },
  { contract: "qwen35-detokenize-v1.edn", reason: "Listed in native-reproduction.json notReproduced (byte drift under pinned Amu)" },
];

export const MISSING_EXTERNAL_FIXTURE: readonly { contract: string; reason: string }[] = [
  { contract: "qwen35-gguf-kv-scan-v1.edn", reason: "Requires uncommitted 11 MB bonsai2-ptq1-header-11120992.bin fixture" },
  { contract: "qwen35-tensor-table-bind-v1.edn", reason: "Requires uncommitted 11 MB bonsai2-ptq1-header-11120992.bin fixture" },
];

export const NOT_STANDALONE_KERNEL_OBJECTS: readonly { contract: string; reason: string }[] = [
  { contract: "uefi-window-reason-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "uefi-elf-admit-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "unixfs-file-admit-v1.edn", reason: "No committed unixfs-file-admit.o in os/aiueos/kotoba/" },
];

export type ContractResult = {
  contract: string;
  object: string;
  vectors: number;
  steps: number;
  memoryAssertions: number;
  observedReasons: string[];
  errors: string[];
};

export type Receipt = {
  valid: boolean;
  executedCount: number;
  totalVectors: number;
  totalSteps: number;
  totalMemoryAssertions: number;
  executed: ContractResult[];
  contractDriftFromObject: typeof CONTRACT_DRIFT_FROM_OBJECT;
  blockedByCompiler: typeof BLOCKED_BY_COMPILER;
  notReproducedByteDrift: typeof NOT_REPRODUCED_BYTE_DRIFT;
  missingExternalFixture: typeof MISSING_EXTERNAL_FIXTURE;
  notStandaloneKernelObjects: typeof NOT_STANDALONE_KERNEL_OBJECTS;
  otherReproducedObjectsNotYetWired: number;
  errors: string[];
};

const prepareVector = (contract: EdnValue, v: EdnValue, spec: ContractSpec): PreparedVector => {
  const core = prepareCoreVector(contract, v, spec);
  if (core) return core;
  const qwen = prepareQwen35Vector(contract, v, spec);
  if (qwen) return qwen;
  throw new Error(`unsupported contract format: ${kwName(mapGet(contract, "format"))}`);
};

export const verifyContractVectors = async (osDir = DEFAULT_OS_DIR): Promise<Receipt> => {
  const contractsDir = path.join(osDir, "contracts");
  const objectsDir = path.join(osDir, "kotoba");
  const errors: string[] = [];
  const repro = JSON.parse(await readFile(path.join(objectsDir, "native-reproduction.json"), "utf8")) as {
    reproduced: Record<string, unknown>;
  };

  for (const spec of WIRED_CONTRACTS) {
    if (!repro.reproduced[spec.objectFile]) errors.push(`${spec.objectFile}: missing from native-reproduction.json reproduced`);
    try { await access(path.join(objectsDir, spec.objectFile)); }
    catch { errors.push(`${spec.objectFile}: missing object file`); }
  }
  if (errors.length > 0) {
    return {
      valid: false, executedCount: 0, totalVectors: 0, totalSteps: 0, totalMemoryAssertions: 0,
      executed: [], contractDriftFromObject: CONTRACT_DRIFT_FROM_OBJECT,
      blockedByCompiler: BLOCKED_BY_COMPILER, notReproducedByteDrift: NOT_REPRODUCED_BYTE_DRIFT,
      missingExternalFixture: MISSING_EXTERNAL_FIXTURE, notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS,
      otherReproducedObjectsNotYetWired: 0, errors,
    };
  }

  const results: ContractResult[] = [];
  const session = await HarnessSession.open(WIRED_CONTRACTS, objectsDir);
  try {
    for (const spec of WIRED_CONTRACTS) {
      const cErrors: string[] = [];
      const seenReasons = new Set<bigint>();
      let vectorsCount = 0;
      let stepsCount = 0;
      let memChecks = 0;
      try {
        const contract = parseEdn(await readFile(path.join(contractsDir, spec.contractFile), "utf8"));
        const vectors = asVec(mapGet(contract, "vectors"));
        const floors = mapGet(mapGet(contract, "verification"), "floors");
        vectorsCount = vectors.length;
        if (vectorsCount === 0) cErrors.push(`${spec.contractFile}: declares no vectors`);

        for (const v of vectors) {
          const pv = prepareVector(contract, v, spec);
          if (pv.steps.length === 0) {
            cErrors.push(`${spec.contractFile}:${pv.vectorName}: declares no steps`);
            continue;
          }
          const outputs = await session.runVector(pv);
          for (let si = 0; si < pv.steps.length; si++) {
            const st = pv.steps[si];
            const out = outputs[si];
            const label = pv.steps.length > 1 ? `${pv.vectorName}[${si}]` : pv.vectorName;
            stepsCount++;
            seenReasons.add(out.rc);
            if (out.rc !== st.expected) {
              cErrors.push(`${spec.contractFile}:${label}: expected rc=${st.expected}, got ${out.rc}`);
            }
            for (let mi = 0; mi < st.expectMemory.length; mi++) {
              const exp = st.expectMemory[mi];
              const actual = out.reads[mi];
              memChecks++;
              if (Buffer.compare(actual, exp.bytes) !== 0) {
                cErrors.push(`${spec.contractFile}:${label}:${exp.label}: memory mismatch at offset ${exp.offset}`);
              }
            }
          }
        }

        const minVec = asNum(mapGet(floors, "minimum-vectors"), 1);
        const minSteps = asNum(mapGet(floors, "minimum-steps"), 0);
        const minMem = asNum(mapGet(floors, "minimum-memory-assertions"), 0);
        if (vectorsCount < minVec) cErrors.push(`${spec.contractFile}: vectors ${vectorsCount} < floor ${minVec}`);
        if (stepsCount < minSteps) cErrors.push(`${spec.contractFile}: steps ${stepsCount} < floor ${minSteps}`);
        if (memChecks < minMem) cErrors.push(`${spec.contractFile}: memory assertions ${memChecks} < floor ${minMem}`);

        const unreachable = new Set(asVec(mapGet(contract, "unreachable-by-construction")).map((x) => asBigInt(x)));
        for (const r of unreachable) {
          if (seenReasons.has(r)) cErrors.push(`${spec.contractFile}: unreachable reason ${r} was produced`);
        }
        if (mapGet(floors, "every-reachable-reason-observed") === true) {
          const declared = asMap(mapGet(contract, "reasons")).entries.map(([k]) => asBigInt(k));
          for (const r of declared) {
            if (!unreachable.has(r) && !seenReasons.has(r)) {
              cErrors.push(`${spec.contractFile}: reason ${r} declared but never observed`);
            }
          }
        }
        if (mapGet(floors, "both-verdicts-observed") === true) {
          if (seenReasons.size !== 2 || !seenReasons.has(0n) || !seenReasons.has(1n)) {
            const got = [...seenReasons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String);
            cErrors.push(`${spec.contractFile}: both-verdicts-observed failed (got ${got.join(",")})`);
          }
        }
      } catch (err) {
        cErrors.push(`${spec.contractFile}: ${err instanceof Error ? err.message : String(err)}`);
      }
      results.push({
        contract: spec.contractFile,
        object: spec.objectFile,
        vectors: vectorsCount,
        steps: stepsCount,
        memoryAssertions: memChecks,
        observedReasons: [...seenReasons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String),
        errors: cErrors,
      });
      errors.push(...cErrors);
    }
  } finally {
    await session.close();
  }

  const totalRepro = Object.keys(repro.reproduced).length;
  return {
    valid: errors.length === 0,
    executedCount: results.length,
    totalVectors: results.reduce((n, r) => n + r.vectors, 0),
    totalSteps: results.reduce((n, r) => n + r.steps, 0),
    totalMemoryAssertions: results.reduce((n, r) => n + r.memoryAssertions, 0),
    executed: results,
    contractDriftFromObject: CONTRACT_DRIFT_FROM_OBJECT,
    blockedByCompiler: BLOCKED_BY_COMPILER,
    notReproducedByteDrift: NOT_REPRODUCED_BYTE_DRIFT,
    missingExternalFixture: MISSING_EXTERNAL_FIXTURE,
    notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS,
    otherReproducedObjectsNotYetWired: Math.max(0, totalRepro - WIRED_CONTRACTS.length),
    errors,
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--os-dir");
  const osDir = idx >= 0 && args[idx + 1] ? path.resolve(args[idx + 1]) : DEFAULT_OS_DIR;
  const receipt = await verifyContractVectors(osDir);
  console.log(JSON.stringify(receipt, null, 2));
  if (!receipt.valid) process.exit(1);
}
