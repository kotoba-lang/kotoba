// Native x86_64 ELF64 contract vector verifier for all 156 reproduced AIUEOS
// kernel objects: 150 executed live in Ring-3 (44 existing .edn contracts
// including 2 offline synthetic Qwen3.8 GGUF contracts, 105 standalone
// RFC/algo/subsystem/TLS 1.3 objects / 137 symbols, and reproduced
// qwen35-matvec.o with SHA-256 + provenance.edn pins) plus 6 strictly
// Ring-0-only objects accounted fail-closed (kotoba-lang/aiueos#406).
// Compiler-blocked, byte-drift, and non-standalone categories remain reported
// explicitly without weakening checks.
import { createHash } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCoreVector, resolveContractFile } from "./aiueos-vectors/builders-core.mts";
import {
  buildSyntheticQwen38Gguf,
  GGUF_SYNTHETIC_CONTRACTS,
  prepareGgufSyntheticContract,
  type SyntheticGgufFixture,
} from "./aiueos-vectors/builders-gguf.mts";
import {
  MATVEC_CHECK_SPEC,
  MATVEC_CONTRACT_FILE,
  MATVEC_OBJECT_FILE,
  MATVEC_PROVENANCE_SPECS,
  prepareMatvecContract,
  verifyMatvecProvenance,
} from "./aiueos-vectors/builders-matvec.mts";
import { prepareQwen35Vector } from "./aiueos-vectors/builders-qwen35.mts";
import { prepareSymbolicContract, SYMBOLIC_CONTRACTS } from "./aiueos-vectors/builders-symbolic.mts";
import {
  asBigInt,
  asMap,
  asNum,
  asStr,
  asVec,
  type ContractSpec,
  type EdnValue,
  kwName,
  mapGet,
  parseEdn,
  type PreparedVector,
} from "./aiueos-vectors/edn.mts";
import { HarnessSession } from "./aiueos-vectors/harness.mts";
import { STANDALONE_SUITES } from "./aiueos-vectors/standalone-vectors.mts";

export { parseEdn };

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OS_DIR = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");

export const WIRED_CONCRETE_CONTRACTS: readonly ContractSpec[] = [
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
  { contractFile: "browser-reduce-v1.edn", objectFile: "browser-reduce.o", symbol: "kotoba_aiueos_browser_reduce", arity: 5, kind: "single" },
  { contractFile: "browser-damage-v1.edn", objectFile: "browser-damage.o", symbol: "kotoba_aiueos_browser_damage", arity: 5, kind: "single" },
  { contractFile: "browser-frame2-v1.edn", objectFile: "browser-frame2.o", symbol: "kotoba_aiueos_browser_frame2", arity: 4, kind: "single" },
  { contractFile: "browser-ime-v2.edn", objectFile: "browser-ime.o", symbol: "kotoba_aiueos_browser_key", arity: 5, kind: "steps" },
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

export const WIRED_CONTRACTS: readonly ContractSpec[] = [
  ...WIRED_CONCRETE_CONTRACTS,
  ...SYMBOLIC_CONTRACTS,
  ...GGUF_SYNTHETIC_CONTRACTS,
];
export const WIRED_STANDALONE_OBJECTS: readonly string[] = [...new Set(STANDALONE_SUITES.map((s) => s.spec.objectFile))];
export const CONTRACT_DRIFT_FROM_OBJECT: readonly { contract: string; reason: string }[] = [];

export const BLOCKED_BY_COMPILER: readonly { contract: string; reason: string }[] = [
  { contract: "cid-v1-admit-v1.edn", reason: "Compiles Dual-ISA standalone --artifact object and passes live Ring-3 vectors on gad@gad under Amu 2d0978c2e6fb after aiueos.sha256-llm split + paired scratch-length (item:1843 PR 2); legacy committed 5-param kotoba-compiler/1 cid-v1-admit.o / export-name alignment remains separate" },
  { contract: "value-runtime-cas-verify-v1.edn", reason: "Compiles Dual-ISA standalone --artifact object and passes live Ring-3 vectors on gad@gad under Amu 2d0978c2e6fb (8-param paired extents after aiueos.sha256-llm split, item:1843 PR 2); legacy committed 5-param kotoba-compiler/1 value-runtime-cas-verify.o / export-name alignment remains separate" },
  { contract: "value-handle-arena-v1.edn", reason: "Compiles Dual-ISA standalone --artifact object and passes all 11 EDN steps live in Ring-3 on gad@gad under Amu 2d0978c2e6fb after ADR 0373 kernel-subregion narrowing (item:1843 PR 1, kotoba#1530); no committed value-handle-arena.o in os/aiueos/kotoba/" },
];

export const PROVENANCE_PINNED_FUEL_FOLLOWUP: readonly { contract: string; reason: string }[] = [];

export const NOT_REPRODUCED_BYTE_DRIFT: readonly { contract: string; reason: string }[] = [
  {
    contract: "qwen35-vocab-index-build-v1.edn",
    reason: "Deterministic under Amu 2d0978c2e6fb (27990 B vs 10872 B committed kotoba-compiler/1 .o, +17118 B, sha256 fbdf119f... at fuel 250000000); source still exports aiueos-qwen35-vocab-index-build + main and committed .o is kept to preserve KERNEL.ELF headroom",
  },
  {
    contract: "qwen35-tokenize-v1.edn",
    reason: "Deterministic under Amu 2d0978c2e6fb (73151 B vs 27856 B committed kotoba-compiler/1 .o, +45295 B, sha256 629cb238... at fuel 250000000); source still exports aiueos-qwen35-tokenize + cp-class + main and committed .o is kept to preserve KERNEL.ELF headroom",
  },
  {
    contract: "qwen35-detokenize-v1.edn",
    reason: "Deterministic under Amu 2d0978c2e6fb (19081 B vs 8008 B committed kotoba-compiler/1 .o, +11073 B, sha256 51feaf84... at fuel 250000000); source still exports aiueos-qwen35-detokenize + cp-byte + main and committed .o is kept to preserve KERNEL.ELF headroom",
  },
];

export const MISSING_EXTERNAL_FIXTURE: readonly { contract: string; reason: string }[] = [];

export const SYNTHETIC_OFFLINE_PROFILES: readonly { contract: string; note: string }[] = [
  {
    contract: "qwen35-gguf-kv-scan-v1.edn",
    note: "Verified offline on repo Qwen3.8 synthetic header (make_qwen35_header_fixture.py, sha256 fd9e9cb0...) + pinned qwen35-kv-plan.bin; 11 MB Bonsai-2 HuggingFace header remains external/uncommitted",
  },
  {
    contract: "qwen35-tensor-table-bind-v1.edn",
    note: "Verified offline on repo Qwen3.8 synthetic tensor table (51261 B from make_qwen35_header_fixture.py); 11 MB Bonsai-2 HuggingFace header remains external/uncommitted",
  },
];

export const NOT_STANDALONE_KERNEL_OBJECTS: readonly { contract: string; reason: string }[] = [
  { contract: "uefi-window-reason-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "uefi-elf-admit-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "unixfs-file-admit-v1.edn", reason: "No committed unixfs-file-admit.o in os/aiueos/kotoba/" },
];

export const RING0_PRIVILEGED_OBJECTS: readonly { objectFile: string; reason: string }[] = [
  { objectFile: "apic.o", reason: "Ring-0-only: fixed LAPIC MMIO 0xfee00020..0xfee003e0 plus extern msr_read/msr_write" },
  { objectFile: "msr-read.o", reason: "Ring-0-only: executes privileged rdmsr instruction" },
  { objectFile: "msr-write.o", reason: "Ring-0-only: executes privileged wrmsr instruction" },
  { objectFile: "pic-disable.o", reason: "Ring-0-only: executes port I/O outb to 8259 PIC (0x20/0x21/0x80/0xa0/0xa1)" },
  { objectFile: "pci-config-read.o", reason: "Ring-0-only: executes port I/O outl/inl to PCI config ports (0xcf8/0xcfc)" },
  { objectFile: "pci-config-write.o", reason: "Ring-0-only: executes port I/O outl to PCI config ports (0xcf8/0xcfc)" },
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
  standaloneObjectsExecuted: number;
  totalReproducedObjectsVerified: number;
  ring0PrivilegedCount: number;
  provenancePinnedObjectsExecuted: number;
  totalObjectsVerified: number;
  totalVectors: number;
  totalSteps: number;
  totalMemoryAssertions: number;
  executed: ContractResult[];
  standaloneExecuted: ContractResult[];
  provenancePinnedExecuted: ContractResult[];
  ring0PrivilegedObjects: typeof RING0_PRIVILEGED_OBJECTS;
  contractDriftFromObject: typeof CONTRACT_DRIFT_FROM_OBJECT;
  blockedByCompiler: typeof BLOCKED_BY_COMPILER;
  provenancePinnedFuelFollowup: typeof PROVENANCE_PINNED_FUEL_FOLLOWUP;
  notReproducedByteDrift: typeof NOT_REPRODUCED_BYTE_DRIFT;
  missingExternalFixture: typeof MISSING_EXTERNAL_FIXTURE;
  syntheticOfflineProfiles: typeof SYNTHETIC_OFFLINE_PROFILES;
  notStandaloneKernelObjects: typeof NOT_STANDALONE_KERNEL_OBJECTS;
  otherReproducedObjectsNotYetWired: number;
  errors: string[];
};

const prepareConcreteVector = (contract: EdnValue, v: EdnValue, spec: ContractSpec, dictSlot: number): PreparedVector => {
  const core = prepareCoreVector(contract, v, spec, dictSlot);
  if (core) return core;
  const qwen = prepareQwen35Vector(contract, v, spec);
  if (qwen) return qwen;
  throw new Error(`unsupported contract format: ${kwName(mapGet(contract, "format"))}`);
};

const verifyPinnedFile = async (osDir: string, contract: EdnValue): Promise<string | null> => {
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const dictFile = mapGet(mem, "dictionary-file");
  if (typeof dictFile !== "string") return null;
  const absPath = resolveContractFile(osDir, dictFile);
  const expectedSha = asStr(mapGet(mem, "dictionary-sha256"));
  const expectedBytes = asNum(mapGet(mem, "dictionary-bytes"));
  const buf = await readFile(absPath);
  if (buf.length !== expectedBytes) {
    throw new Error(`${dictFile}: length ${buf.length} != pinned ${expectedBytes}`);
  }
  const actualSha = createHash("sha256").update(buf).digest("hex");
  if (actualSha !== expectedSha) {
    throw new Error(`${dictFile}: sha256 ${actualSha} != pinned ${expectedSha}`);
  }
  return absPath;
};

const runPrepared = async (
  session: HarnessSession,
  spec: ContractSpec,
  prepared: readonly PreparedVector[],
): Promise<{ stepsCount: number; memChecks: number; seenReasons: Set<bigint>; errors: string[] }> => {
  const errors: string[] = [];
  const seenReasons = new Set<bigint>();
  let stepsCount = 0;
  let memChecks = 0;
  for (const pv of prepared) {
    if (pv.steps.length === 0) {
      errors.push(`${spec.contractFile}:${pv.vectorName}: declares no steps`);
      continue;
    }
    const outputs = await session.runVector(pv);
    for (let si = 0; si < pv.steps.length; si++) {
      const st = pv.steps[si];
      const out = outputs[si];
      const label = pv.steps.length > 1 ? `${pv.vectorName}[${si}]` : pv.vectorName;
      stepsCount++;
      const actual = st.expectedRelToBuf ? out.rc - out.bufAddr : out.rc;
      seenReasons.add(actual);
      const inRange = st.expectedRange
        ? actual >= st.expectedRange[0] && actual <= st.expectedRange[1]
        : actual === st.expected;
      if (!inRange) {
        errors.push(
          st.expectedRange
            ? `${spec.contractFile}:${label}: expected rc in [${st.expectedRange[0]}, ${st.expectedRange[1]}], got ${actual}`
            : `${spec.contractFile}:${label}: expected rc=${st.expected}, got ${actual}`,
        );
      }
      for (let mi = 0; mi < st.expectMemory.length; mi++) {
        const exp = st.expectMemory[mi];
        memChecks++;
        if (Buffer.compare(out.reads[mi], exp.bytes) !== 0) {
          errors.push(`${spec.contractFile}:${label}:${exp.label}: memory mismatch at offset ${exp.offset}`);
        }
      }
    }
  }
  return { stepsCount, memChecks, seenReasons, errors };
};

const sortBigInts = (s: Set<bigint>): string[] =>
  [...s].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String);

export const verifyContractVectors = async (osDir = DEFAULT_OS_DIR): Promise<Receipt> => {
  const contractsDir = path.join(osDir, "contracts");
  const objectsDir = path.join(osDir, "kotoba");
  const errors: string[] = [];
  const repro = JSON.parse(await readFile(path.join(objectsDir, "native-reproduction.json"), "utf8")) as {
    reproduced: Record<string, unknown>;
  };

  const allSpecs = [...WIRED_CONTRACTS, ...STANDALONE_SUITES.map((s) => s.spec)];
  const checkedObjs = new Set<string>();
  for (const spec of allSpecs) {
    if (checkedObjs.has(spec.objectFile)) continue;
    checkedObjs.add(spec.objectFile);
    if (!repro.reproduced[spec.objectFile]) errors.push(`${spec.objectFile}: missing from native-reproduction.json reproduced`);
    try { await access(path.join(objectsDir, spec.objectFile)); }
    catch { errors.push(`${spec.objectFile}: missing object file`); }
  }
  const ring0Set = new Set<string>();
  for (const r0 of RING0_PRIVILEGED_OBJECTS) {
    if (ring0Set.has(r0.objectFile)) {
      errors.push(`${r0.objectFile}: duplicate entry in RING0_PRIVILEGED_OBJECTS`);
      continue;
    }
    ring0Set.add(r0.objectFile);
    if (checkedObjs.has(r0.objectFile)) {
      errors.push(`${r0.objectFile}: listed as Ring-0-only but also executed in Ring-3`);
    }
    if (!repro.reproduced[r0.objectFile]) {
      errors.push(`${r0.objectFile}: missing from native-reproduction.json reproduced`);
    }
    try { await access(path.join(objectsDir, r0.objectFile)); }
    catch { errors.push(`${r0.objectFile}: missing Ring-0 object file`); }
  }
  if (!repro.reproduced[MATVEC_OBJECT_FILE]) {
    errors.push(`${MATVEC_OBJECT_FILE}: missing from native-reproduction.json reproduced`);
  }
  try { await verifyMatvecProvenance(objectsDir); }
  catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
  if (errors.length > 0) {
    return {
      valid: false, executedCount: 0, standaloneObjectsExecuted: 0, totalReproducedObjectsVerified: 0,
      ring0PrivilegedCount: 0, provenancePinnedObjectsExecuted: 0, totalObjectsVerified: 0,
      totalVectors: 0, totalSteps: 0, totalMemoryAssertions: 0,
      executed: [], standaloneExecuted: [], provenancePinnedExecuted: [],
      ring0PrivilegedObjects: RING0_PRIVILEGED_OBJECTS,
      contractDriftFromObject: CONTRACT_DRIFT_FROM_OBJECT, blockedByCompiler: BLOCKED_BY_COMPILER,
      provenancePinnedFuelFollowup: PROVENANCE_PINNED_FUEL_FOLLOWUP,
      notReproducedByteDrift: NOT_REPRODUCED_BYTE_DRIFT, missingExternalFixture: MISSING_EXTERNAL_FIXTURE,
      syntheticOfflineProfiles: SYNTHETIC_OFFLINE_PROFILES,
      notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS, otherReproducedObjectsNotYetWired: 0, errors,
    };
  }

  const results: ContractResult[] = [];
  const standaloneResults: ContractResult[] = [];
  const provenanceResults: ContractResult[] = [];
  const loadedDicts = new Map<string, number>();
  let nextSlot = 0;
  let ggufDir: string | null = null;
  let ggufFixture: SyntheticGgufFixture | null = null;
  let ggufFullSlot = -1;
  let ggufTableSlot = -1;
  const symbolicSet = new Set(SYMBOLIC_CONTRACTS.map((s) => s.contractFile));
  const ggufSet = new Set(GGUF_SYNTHETIC_CONTRACTS.map((s) => s.contractFile));
  const session = await HarnessSession.open([...allSpecs, ...MATVEC_PROVENANCE_SPECS], objectsDir);
  try {
    for (const spec of WIRED_CONTRACTS) {
      const cErrors: string[] = [];
      let seenReasons = new Set<bigint>();
      let vectorsCount = 0;
      let stepsCount = 0;
      let memChecks = 0;
      try {
        const contract = parseEdn(await readFile(path.join(contractsDir, spec.contractFile), "utf8"));
        if (symbolicSet.has(spec.contractFile)) {
          const { vectors, declaredReasons } = prepareSymbolicContract(spec, contract);
          vectorsCount = vectors.length;
          const run = await runPrepared(session, spec, vectors);
          stepsCount = run.stepsCount;
          memChecks = run.memChecks;
          seenReasons = run.seenReasons;
          cErrors.push(...run.errors);
          for (const r of declaredReasons) {
            if (!seenReasons.has(r)) cErrors.push(`${spec.contractFile}: reason ${r} declared but never observed`);
          }
        } else if (ggufSet.has(spec.contractFile)) {
          if (!ggufFixture || !ggufDir) {
            ggufFixture = buildSyntheticQwen38Gguf();
            ggufDir = await mkdtemp(path.join(os.tmpdir(), "aiueos-gguf-"));
            const fullPath = path.join(ggufDir, "qwen38-full.bin");
            const tablePath = path.join(ggufDir, "qwen38-table.bin");
            await writeFile(fullPath, ggufFixture.full);
            await writeFile(tablePath, ggufFixture.table);
            ggufFullSlot = nextSlot++;
            ggufTableSlot = nextSlot++;
            await session.loadFile(ggufFullSlot, fullPath);
            await session.loadFile(ggufTableSlot, tablePath);
          }
          const vectors = await prepareGgufSyntheticContract(
            spec, contract, osDir, ggufFullSlot, ggufTableSlot, ggufFixture,
          );
          vectorsCount = vectors.length;
          const run = await runPrepared(session, spec, vectors);
          stepsCount = run.stepsCount;
          memChecks = run.memChecks;
          seenReasons = run.seenReasons;
          cErrors.push(...run.errors);
        } else {
          const dictPath = await verifyPinnedFile(osDir, contract);
          let dictSlot = 0;
          if (dictPath) {
            if (loadedDicts.has(dictPath)) dictSlot = loadedDicts.get(dictPath)!;
            else {
              dictSlot = nextSlot++;
              await session.loadFile(dictSlot, dictPath);
              loadedDicts.set(dictPath, dictSlot);
            }
          }
          const vectors = asVec(mapGet(contract, "vectors"));
          const floors = mapGet(mapGet(contract, "verification"), "floors");
          vectorsCount = vectors.length;
          if (vectorsCount === 0) cErrors.push(`${spec.contractFile}: declares no vectors`);
          const prepared = vectors.map((v) => prepareConcreteVector(contract, v, spec, dictSlot));
          const run = await runPrepared(session, spec, prepared);
          stepsCount = run.stepsCount;
          memChecks = run.memChecks;
          seenReasons = run.seenReasons;
          cErrors.push(...run.errors);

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
            for (const [k] of asMap(mapGet(contract, "reasons")).entries) {
              const r = asBigInt(k);
              if (!unreachable.has(r) && !seenReasons.has(r)) {
                cErrors.push(`${spec.contractFile}: reason ${r} declared but never observed`);
              }
            }
          }
          if (mapGet(floors, "both-verdicts-observed") === true) {
            if (seenReasons.size !== 2 || !seenReasons.has(0n) || !seenReasons.has(1n)) {
              cErrors.push(`${spec.contractFile}: both-verdicts-observed failed (got ${sortBigInts(seenReasons).join(",")})`);
            }
          }
        }
      } catch (err) {
        cErrors.push(`${spec.contractFile}: ${err instanceof Error ? err.message : String(err)}`);
      }
      results.push({
        contract: spec.contractFile, object: spec.objectFile,
        vectors: vectorsCount, steps: stepsCount, memoryAssertions: memChecks,
        observedReasons: sortBigInts(seenReasons), errors: cErrors,
      });
      errors.push(...cErrors);
    }

    for (const suite of STANDALONE_SUITES) {
      const run = await runPrepared(session, suite.spec, suite.vectors);
      standaloneResults.push({
        contract: suite.spec.contractFile, object: suite.spec.objectFile,
        vectors: suite.vectors.length, steps: run.stepsCount, memoryAssertions: run.memChecks,
        observedReasons: sortBigInts(run.seenReasons), errors: run.errors,
      });
      errors.push(...run.errors);
    }

    const mvErrors: string[] = [];
    const mvReasons = new Set<bigint>();
    let mvVectors = 0;
    let mvSteps = 0;
    let mvRowAssertions = 0;
    try {
      const mvEdn = parseEdn(await readFile(path.join(contractsDir, MATVEC_CONTRACT_FILE), "utf8"));
      const mv = prepareMatvecContract(mvEdn);
      const runMain = await runPrepared(session, MATVEC_CHECK_SPEC, mv.vectors);
      const runRefuse = await runPrepared(session, MATVEC_CHECK_SPEC, mv.rowRefusalVectors);
      mvVectors = mv.vectors.length + mv.rowRefusalVectors.length;
      mvSteps = runMain.stepsCount + runRefuse.stepsCount;
      mvRowAssertions = mv.rowAssertionCount;
      mvErrors.push(...runMain.errors, ...runRefuse.errors);
      for (const r of runMain.seenReasons) mvReasons.add(r);
      for (const r of runRefuse.seenReasons) mvReasons.add(r);
      const checkReasons = new Set<bigint>();
      for (const pv of mv.vectors) {
        checkReasons.add(pv.steps[0].expected);
      }
      if (mv.vectors.length < mv.minVectors) {
        mvErrors.push(`${MATVEC_CONTRACT_FILE}: vectors ${mv.vectors.length} < floor ${mv.minVectors}`);
      }
      if (mv.rowAssertionCount < mv.minRowAssertions) {
        mvErrors.push(`${MATVEC_CONTRACT_FILE}: row assertions ${mv.rowAssertionCount} < floor ${mv.minRowAssertions}`);
      }
      for (const u of mv.unreachable) {
        if (checkReasons.has(u)) mvErrors.push(`${MATVEC_CONTRACT_FILE}: unreachable reason ${u} was expected on _check`);
      }
      for (const r of mv.declaredReasons) {
        if (!mv.unreachable.has(r) && !mvReasons.has(r)) {
          mvErrors.push(`${MATVEC_CONTRACT_FILE}: reason ${r} declared but never observed`);
        }
      }
    } catch (err) {
      mvErrors.push(`${MATVEC_CONTRACT_FILE}: ${err instanceof Error ? err.message : String(err)}`);
    }
    provenanceResults.push({
      contract: MATVEC_CONTRACT_FILE, object: MATVEC_OBJECT_FILE,
      vectors: mvVectors, steps: mvSteps, memoryAssertions: mvRowAssertions,
      observedReasons: sortBigInts(mvReasons), errors: mvErrors,
    });
    errors.push(...mvErrors);
  } finally {
    await session.close();
    if (ggufDir) await rm(ggufDir, { recursive: true, force: true });
  }

  const totalRepro = Object.keys(repro.reproduced).length;
  const distinctVerified = checkedObjs.size;
  const reproducedRing3Verified = distinctVerified + provenanceResults.length;
  const allRows = [...results, ...standaloneResults, ...provenanceResults];
  return {
    valid: errors.length === 0,
    executedCount: results.length,
    standaloneObjectsExecuted: WIRED_STANDALONE_OBJECTS.length,
    totalReproducedObjectsVerified: reproducedRing3Verified,
    ring0PrivilegedCount: ring0Set.size,
    provenancePinnedObjectsExecuted: provenanceResults.length,
    totalObjectsVerified: reproducedRing3Verified,
    totalVectors: allRows.reduce((n, r) => n + r.vectors, 0),
    totalSteps: allRows.reduce((n, r) => n + r.steps, 0),
    totalMemoryAssertions: allRows.reduce((n, r) => n + r.memoryAssertions, 0),
    executed: results,
    standaloneExecuted: standaloneResults,
    provenancePinnedExecuted: provenanceResults,
    ring0PrivilegedObjects: RING0_PRIVILEGED_OBJECTS,
    contractDriftFromObject: CONTRACT_DRIFT_FROM_OBJECT,
    blockedByCompiler: BLOCKED_BY_COMPILER,
    provenancePinnedFuelFollowup: PROVENANCE_PINNED_FUEL_FOLLOWUP,
    notReproducedByteDrift: NOT_REPRODUCED_BYTE_DRIFT,
    missingExternalFixture: MISSING_EXTERNAL_FIXTURE,
    syntheticOfflineProfiles: SYNTHETIC_OFFLINE_PROFILES,
    notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS,
    otherReproducedObjectsNotYetWired: Math.max(0, totalRepro - reproducedRing3Verified - ring0Set.size),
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
