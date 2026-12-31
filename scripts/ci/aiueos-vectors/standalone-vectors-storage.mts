// Independent vectors for 13 reproduced storage/catalog/service/journal/
// management AIUEOS `.o` objects (14 exported symbols, kotoba-lang/aiueos#406).
import { asciiBytes, type PreparedVector } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const u32Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(off, v >>> 0, true);
};
const fnv32 = (bytes: Uint8Array): number => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < bytes.length; i++) h = Math.imul((h ^ bytes[i]) >>> 0, 16777619) >>> 0;
  return h >>> 0;
};
const scalar = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

// App catalog (1 entry = 80 bytes) + 8-byte routing [catalogSector=2, catalogSig=3]
const catOk = new Uint8Array(80);
catOk.set(asciiBytes("AIUCAT1\0"), 0);
u32Le(catOk, 8, 1); u32Le(catOk, 12, 1);
catOk.set(asciiBytes("demo"), 16);
u32Le(catOk, 32, 4); u32Le(catOk, 36, 512); u32Le(catOk, 72, 5); u32Le(catOk, 76, 1);
const catRouting = new Uint8Array(8);
u32Le(catRouting, 0, 2); u32Le(catRouting, 4, 3);
const catBadMagic = new Uint8Array(catOk);
catBadMagic[0] = 88;
const catSigCollide = new Uint8Array(catOk);
u32Le(catSigCollide, 72, 4);

// App lookup (2 entries * 21 B = 42 B)
const lookupMeta = new Uint8Array(42);
lookupMeta.set(asciiBytes("alpha"), 0);
u32Le(lookupMeta, 16, 4096); lookupMeta[20] = 1;
lookupMeta.set(asciiBytes("beta"), 21);
u32Le(lookupMeta, 37, 2048); lookupMeta[41] = 0;
const reqAlpha = new Uint8Array(16);
reqAlpha.set(asciiBytes("alpha"), 0);
const reqBeta = new Uint8Array(16);
reqBeta.set(asciiBytes("beta"), 0);

// Mutable object + transaction
const txPayload = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
const makeTx = (sector: number, version: number, badCsum = false): Uint8Array => {
  const tx = new Uint8Array(32);
  u32Le(tx, 0, sector); u32Le(tx, 4, version); u32Le(tx, 8, 16);
  tx.set(txPayload, 16);
  u32Le(tx, 12, (fnv32(txPayload) ^ (badCsum ? 1 : 0)) >>> 0);
  return tx;
};
const txS3V1 = makeTx(3, 1);
const txS42V3 = makeTx(42, 3);
const txS43V3 = makeTx(43, 3);
const txBad = makeTx(3, 1, true);
const mutObjOk = new Uint8Array(40);
u32Le(mutObjOk, 0, 1330989377); u32Le(mutObjOk, 4, 3230274);
u32Le(mutObjOk, 8, 1); u32Le(mutObjOk, 12, 9); u32Le(mutObjOk, 16, 16);
u32Le(mutObjOk, 20, fnv32(txPayload));
mutObjOk.set(txPayload, 24);
const mutObjBad = new Uint8Array(mutObjOk);
mutObjBad[39] ^= 1;

// Service registry build (512 B) + state slice (bytes 32..63)
const state0 = 1n | (2n << 16n) | (3n << 32n);
const state1 = 4n | (5n << 16n) | (6n << 32n);
const srvExp = new Uint8Array(64);
u32Le(srvExp, 0, 1247103297); u32Le(srvExp, 4, 3296850);
u32Le(srvExp, 8, 2); u32Le(srvExp, 12, 11); u32Le(srvExp, 16, 2); u32Le(srvExp, 20, 32);
u32Le(srvExp, 32, 3); u32Le(srvExp, 36, 2); u32Le(srvExp, 40, 16);
srvExp.set(asciiBytes("SRV1"), 48);
srvExp[52] = 1; srvExp[53] = 2;
srvExp[56] = 1; srvExp[57] = 2; srvExp[58] = 3;
srvExp[59] = 4; srvExp[60] = 5; srvExp[61] = 6;
u32Le(srvExp, 44, fnv32(srvExp.subarray(48, 64)));
u32Le(srvExp, 24, fnv32(srvExp.subarray(32, 64)));
u32Le(srvExp, 28, fnv32(srvExp.subarray(0, 28)));
const srvSlice = srvExp.subarray(32, 64);

// User object journal build (512 B) + valid/value
const uojExp = new Uint8Array(64);
u32Le(uojExp, 0, 1247103297); u32Le(uojExp, 4, 3296850);
u32Le(uojExp, 8, 2); u32Le(uojExp, 12, 7); u32Le(uojExp, 16, 2); u32Le(uojExp, 20, 32);
u32Le(uojExp, 32, 42); u32Le(uojExp, 36, 3); u32Le(uojExp, 40, 16);
uojExp.set(asciiBytes("USR1"), 48);
uojExp[52] = 1; uojExp[53] = 4;
u32Le(uojExp, 56, 0x12345678);
u32Le(uojExp, 44, fnv32(uojExp.subarray(48, 64)));
u32Le(uojExp, 24, fnv32(uojExp.subarray(32, 64)));
u32Le(uojExp, 28, fnv32(uojExp.subarray(0, 28)));
const uojBad = new Uint8Array(uojExp);
uojBad[56] ^= 1;

const replyVec = (name: string, kind: number, state: number, expectedText: string): PreparedVector => {
  const bytes = asciiBytes(expectedText);
  return {
    vectorName: name,
    imageBytes: 128,
    patches: [],
    steps: [{
      symbol: "kotoba_aiueos_kototama_reply",
      args: [String(kind), String(state), "@0", "64"],
      expected: BigInt(bytes.length),
      expectMemory: [{ label: "reply", offset: 0, bytes }],
    }],
  };
};

export const STANDALONE_SUITES_STORAGE: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:app-catalog-valid", objectFile: "app-catalog-valid.o", symbol: "kotoba_aiueos_app_catalog_valid", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "valid-single-entry", imageBytes: 128, patches: [{ offset: 0, bytes: catOk }, { offset: 96, bytes: catRouting }], steps: [{ symbol: "kotoba_aiueos_app_catalog_valid", args: ["@0", "80", "32", "@96", "8"], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-magic", imageBytes: 128, patches: [{ offset: 0, bytes: catBadMagic }, { offset: 96, bytes: catRouting }], steps: [{ symbol: "kotoba_aiueos_app_catalog_valid", args: ["@0", "80", "32", "@96", "8"], expected: 0n, expectMemory: [] }] },
      { vectorName: "sig-inside-extent", imageBytes: 128, patches: [{ offset: 0, bytes: catSigCollide }, { offset: 96, bytes: catRouting }], steps: [{ symbol: "kotoba_aiueos_app_catalog_valid", args: ["@0", "80", "32", "@96", "8"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-routing-len", imageBytes: 128, patches: [{ offset: 0, bytes: catOk }, { offset: 96, bytes: catRouting }], steps: [{ symbol: "kotoba_aiueos_app_catalog_valid", args: ["@0", "80", "32", "@96", "4"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:app-lookup-plan", objectFile: "app-lookup-plan.o", symbol: "kotoba_aiueos_app_lookup_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "find-alpha", imageBytes: 128, patches: [{ offset: 0, bytes: reqAlpha }, { offset: 32, bytes: lookupMeta }], steps: [{ symbol: "kotoba_aiueos_app_lookup_plan", args: ["@0", "@32", "42", "2", "21"], expected: 1n + 4096n * 8n, expectMemory: [] }] },
      { vectorName: "beta-not-ready", imageBytes: 128, patches: [{ offset: 0, bytes: reqBeta }, { offset: 32, bytes: lookupMeta }], steps: [{ symbol: "kotoba_aiueos_app_lookup_plan", args: ["@0", "@32", "42", "2", "21"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-stride", imageBytes: 128, patches: [], steps: [{ symbol: "kotoba_aiueos_app_lookup_plan", args: ["@0", "@32", "42", "2", "20"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:mutable-object-build", objectFile: "mutable-object-build.o", symbol: "kotoba_aiueos_mutable_object_build", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "build-seq-9", imageBytes: 128, patches: [{ offset: 64, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_mutable_object_build", args: ["@0", "40", "9", "@64", "32"], expected: 1n, expectMemory: [{ label: "obj", offset: 0, bytes: mutObjOk }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:mutable-object-valid", objectFile: "mutable-object-valid.o", symbol: "kotoba_aiueos_mutable_object_valid", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "valid-obj", imageBytes: 128, patches: [{ offset: 0, bytes: mutObjOk }, { offset: 64, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_mutable_object_valid", args: ["@0", "40", "9", "@64", "32"], expected: 1n, expectMemory: [] }] },
      { vectorName: "tampered-payload", imageBytes: 128, patches: [{ offset: 0, bytes: mutObjBad }, { offset: 64, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_mutable_object_valid", args: ["@0", "40", "9", "@64", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-seq", imageBytes: 128, patches: [{ offset: 0, bytes: mutObjOk }, { offset: 64, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_mutable_object_valid", args: ["@0", "40", "10", "@64", "32"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:object-transaction-route", objectFile: "object-transaction-route.o", symbol: "kotoba_aiueos_object_transaction_route", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "sector-3-route-1", imageBytes: 64, patches: [{ offset: 0, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_object_transaction_route", args: ["@0", "32"], expected: 1n + 3n * 4294967296n, expectMemory: [] }] },
      { vectorName: "sector-42-route-2", imageBytes: 64, patches: [{ offset: 0, bytes: txS42V3 }], steps: [{ symbol: "kotoba_aiueos_object_transaction_route", args: ["@0", "32"], expected: 2n + 42n * 4294967296n, expectMemory: [] }] },
      { vectorName: "sector-43-route-3", imageBytes: 64, patches: [{ offset: 0, bytes: txS43V3 }], steps: [{ symbol: "kotoba_aiueos_object_transaction_route", args: ["@0", "32"], expected: 3n + 43n * 4294967296n, expectMemory: [] }] },
      { vectorName: "bad-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: txBad }], steps: [{ symbol: "kotoba_aiueos_object_transaction_route", args: ["@0", "32"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:object-transaction-valid", objectFile: "object-transaction-valid.o", symbol: "kotoba_aiueos_object_transaction_valid", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "valid-s3-v1", imageBytes: 64, patches: [{ offset: 0, bytes: txS3V1 }], steps: [{ symbol: "kotoba_aiueos_object_transaction_valid", args: ["@0", "32"], expected: 1n, expectMemory: [] }] },
      { vectorName: "valid-s42-v3", imageBytes: 64, patches: [{ offset: 0, bytes: txS42V3 }], steps: [{ symbol: "kotoba_aiueos_object_transaction_valid", args: ["@0", "32"], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: txBad }], steps: [{ symbol: "kotoba_aiueos_object_transaction_valid", args: ["@0", "32"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:service-registry-build", objectFile: "service-registry-build.o", symbol: "kotoba_aiueos_service_registry_build", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "build-seq-11", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_service_registry_build", args: ["@0", "512", "11", String(state0), String(state1)], expected: 1n, expectMemory: [{ label: "srv", offset: 0, bytes: srvExp }] }] },
      { vectorName: "zero-seq-refused", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_service_registry_build", args: ["@0", "512", "0", String(state0), String(state1)], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:service-registry-state", objectFile: "service-registry-state.o", symbol: "kotoba_aiueos_service_registry_state", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "service-0", imageBytes: 64, patches: [{ offset: 0, bytes: srvSlice }], steps: [{ symbol: "kotoba_aiueos_service_registry_state", args: ["@0", "32", "0"], expected: state0, expectMemory: [] }] },
      { vectorName: "service-1", imageBytes: 64, patches: [{ offset: 0, bytes: srvSlice }], steps: [{ symbol: "kotoba_aiueos_service_registry_state", args: ["@0", "32", "1"], expected: state1, expectMemory: [] }] },
      { vectorName: "service-2-refused", imageBytes: 64, patches: [{ offset: 0, bytes: srvSlice }], steps: [{ symbol: "kotoba_aiueos_service_registry_state", args: ["@0", "32", "2"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:service-task-transition", objectFile: "service-task-transition.o", symbol: "kotoba_aiueos_service_task_transition", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_service_task_transition", "action-1-start", [1n << 32n, 0, 0, 0, 0], (1n << 32n) + 7n * 1099511627776n),
      scalar("kotoba_aiueos_service_task_transition", "action-2-stop", [2n << 32n, 1, 3, 3, 1], (2n << 32n) + 3n * 1099511627776n),
      scalar("kotoba_aiueos_service_task_transition", "action-3-switch", [3n << 32n, 1, 4, 2, 1], (3n << 32n) + 56n * 1099511627776n),
      scalar("kotoba_aiueos_service_task_transition", "action-3-same-slot", [3n << 32n, 1, 4, 4, 1], 0),
      scalar("kotoba_aiueos_service_task_transition", "action-4-keep", [4n << 32n, 1, 2, 2, 1], 4n << 32n),
    ],
  },
  {
    spec: { contractFile: "standalone:user-object-journal-build", objectFile: "user-object-journal-build.o", symbol: "kotoba_aiueos_user_object_journal_build", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "build-domain-4", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_user_object_journal_build", args: ["@0", "512", "7", "4", String(0x12345678)], expected: 1n, expectMemory: [{ label: "uoj", offset: 0, bytes: uojExp }] }] },
      { vectorName: "bad-domain-refused", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_user_object_journal_build", args: ["@0", "512", "7", "6", "1"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:user-object-journal-valid", objectFile: "user-object-journal-valid.o", symbol: "kotoba_aiueos_user_object_journal_valid", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "valid-domain-4", imageBytes: 64, patches: [{ offset: 0, bytes: uojExp }], steps: [{ symbol: "kotoba_aiueos_user_object_journal_valid", args: ["@0", "64", "4"], expected: 1n, expectMemory: [] }] },
      { vectorName: "wrong-domain-5", imageBytes: 64, patches: [{ offset: 0, bytes: uojExp }], steps: [{ symbol: "kotoba_aiueos_user_object_journal_valid", args: ["@0", "64", "5"], expected: 0n, expectMemory: [] }] },
      { vectorName: "corrupted-value", imageBytes: 64, patches: [{ offset: 0, bytes: uojBad }], steps: [{ symbol: "kotoba_aiueos_user_object_journal_valid", args: ["@0", "64", "4"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:user-object-journal-value", objectFile: "user-object-journal-value.o", symbol: "kotoba_aiueos_user_object_journal_value", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "extract-value", imageBytes: 64, patches: [{ offset: 0, bytes: uojExp }], steps: [{ symbol: "kotoba_aiueos_user_object_journal_value", args: ["@0", "64"], expected: 0x12345678n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:kototama-command", objectFile: "kototama-management.o", symbol: "kotoba_aiueos_kototama_command", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "runtime-status", imageBytes: 32, patches: [{ offset: 0, bytes: asciiBytes("runtime status") }], steps: [{ symbol: "kotoba_aiueos_kototama_command", args: ["@0", "14"], expected: 1n, expectMemory: [] }] },
      { vectorName: "runtime-restart", imageBytes: 32, patches: [{ offset: 0, bytes: asciiBytes("runtime restart") }], steps: [{ symbol: "kotoba_aiueos_kototama_command", args: ["@0", "15"], expected: 2n, expectMemory: [] }] },
      { vectorName: "system-reboot-pxe", imageBytes: 32, patches: [{ offset: 0, bytes: asciiBytes("system reboot-pxe") }], steps: [{ symbol: "kotoba_aiueos_kototama_command", args: ["@0", "17"], expected: 3n, expectMemory: [] }] },
      { vectorName: "unknown-command", imageBytes: 32, patches: [{ offset: 0, bytes: asciiBytes("runtime stop!!") }], steps: [{ symbol: "kotoba_aiueos_kototama_command", args: ["@0", "14"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:kototama-reply", objectFile: "kototama-management.o", symbol: "kotoba_aiueos_kototama_reply", arity: 4, kind: "single" },
    vectors: [
      replyVec("status-running", 1, 3, "aiueos: runtime running\n"),
      replyVec("status-ready", 1, 2, "aiueos: runtime ready\n"),
      replyVec("status-invalid", 1, 9, "aiueos: runtime invalid\n"),
      replyVec("restarted", 2, 0, "aiueos: runtime restarted\n"),
      replyVec("restart-refused", 3, 0, "aiueos: runtime restart refused unavailable\n"),
      replyVec("reboot-pxe", 4, 0, "aiueos: reboot-pxe scheduled\n"),
      replyVec("unsupported", 5, 0, "aiueos: refused unsupported management command\n"),
      { vectorName: "cap-too-small", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_kototama_reply", args: ["2", "0", "@0", "10"], expected: 0n, expectMemory: [] }] },
    ],
  },
];
