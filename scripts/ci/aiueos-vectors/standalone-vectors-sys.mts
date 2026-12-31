// Independent vectors for 9 reproduced system/wait/CPU/MMIO AIUEOS `.o`
// objects (10 exported symbols, kotoba-lang/aiueos#406 Wave 10).
// Blocking `hlt` branches (tick-wait, virtq-wait, blk-wait msix=1) and Ring-0
// CR4/XCR0 writes (prepare_extended_state) are documented as Ring-0-only and
// never executed in Ring-3.
import { readFileSync } from "node:fs";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const cpuFlags = (() => {
  try {
    const info = readFileSync("/proc/cpuinfo", "utf8");
    const m = info.match(/^flags\s*:\s*(.+)$/m);
    return new Set(m ? m[1].trim().split(/\s+/) : []);
  } catch {
    return null;
  }
})();
const hasFlag = (name: string): bigint | null => (cpuFlags ? (cpuFlags.has(name) ? 1n : 0n) : null);

const u16Le = (b: Uint8Array, o: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(o, v & 0xffff, true);
};
const u32Le = (b: Uint8Array, o: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, true);
};
const u64Le = (b: Uint8Array, o: number, v: bigint): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(o, v, true);
};

// rtl8125-program fixtures
const mmioDrained = new Uint8Array(4096);
mmioDrained[55] = 0x0c;
mmioDrained[211] = 48;
const mmioProgExpRev1 = new Uint8Array(4096);
u32Le(mmioProgExpRev1, 32, 0x10000);
u32Le(mmioProgExpRev1, 56, 0);
u32Le(mmioProgExpRev1, 60, 0xffffffff);
u32Le(mmioProgExpRev1, 64, 50333440);
u32Le(mmioProgExpRev1, 68, 1090520842);
mmioProgExpRev1[55] = 12;
u16Le(mmioProgExpRev1, 218, 2048);
u32Le(mmioProgExpRev1, 228, 0x20000);

// wait fixtures
const usedIdx5 = new Uint8Array(4096);
u16Le(usedIdx5, 2, 5);
const usedIdx6 = new Uint8Array(4096);
u16Le(usedIdx6, 2, 6);
const cnt5 = new Uint8Array(8);
u64Le(cnt5, 0, 5n);
const cnt10 = new Uint8Array(8);
u64Le(cnt10, 0, 10n);

const rdrandExpected = hasFlag("rdrand");
const avx2Expected = hasFlag("avx2");

export const STANDALONE_SUITES_SYS: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:rtl8125-program", objectFile: "rtl8125-program.o", symbol: "kotoba_aiueos_rtl8125_program", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "rev0-stop-and-drain-ok", imageBytes: 4096, patches: [{ offset: 0, bytes: mmioDrained }], steps: [{ symbol: "kotoba_aiueos_rtl8125_program", args: ["@0", "4096", "0", "0", "0"], expected: 0n, expectMemory: [{ label: "cmd-cleared", offset: 55, bytes: Uint8Array.from([0]) }] }] },
      { vectorName: "rev0-drain-timeout-4", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_program", args: ["@0", "4096", "0", "0", "0"], expected: 4n, expectMemory: [] }] },
      { vectorName: "rev1-program-registers", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_program", args: ["@0", "4096", String(0x10000), String(0x20000), "1"], expected: 0n, expectMemory: [{ label: "mmio-tx-cmd", offset: 32, bytes: mmioProgExpRev1.subarray(32, 72) }, { label: "mmio-rx-base", offset: 228, bytes: mmioProgExpRev1.subarray(228, 236) }] }] },
      { vectorName: "rev5-refused", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_program", args: ["@0", "4096", String(0x10000), String(0x20000), "5"], expected: 1n, expectMemory: [] }] },
      { vectorName: "unaligned-tx-refused", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_rtl8125_program", args: ["@0", "4096", String(0x10010), String(0x20000), "1"], expected: 1n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:blk-wait", objectFile: "blk-wait.o", symbol: "kotoba_aiueos_blk_wait", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "poll-ready", imageBytes: 4160, patches: [{ offset: 0, bytes: usedIdx5 }, { offset: 4096, bytes: cnt5 }], steps: [{ symbol: "kotoba_aiueos_blk_wait", args: ["@0", "4096", "@4096", "8", "5", "0", "3", "4"], expected: 13n, expectMemory: [] }] },
      { vectorName: "poll-overrun", imageBytes: 4160, patches: [{ offset: 0, bytes: usedIdx6 }, { offset: 4096, bytes: cnt5 }], steps: [{ symbol: "kotoba_aiueos_blk_wait", args: ["@0", "4096", "@4096", "8", "5", "0", "0", "4"], expected: 26n, expectMemory: [] }] },
      { vectorName: "poll-timeout-pause", imageBytes: 4160, patches: [{ offset: 0, bytes: usedIdx5 }, { offset: 4096, bytes: cnt5 }], steps: [{ symbol: "kotoba_aiueos_blk_wait", args: ["@0", "4096", "@4096", "8", "9", "0", "0", "5"], expected: 3n, expectMemory: [] }] },
      { vectorName: "msix-already-ready", imageBytes: 4160, patches: [{ offset: 0, bytes: usedIdx5 }, { offset: 4096, bytes: cnt5 }], steps: [{ symbol: "kotoba_aiueos_blk_wait", args: ["@0", "4096", "@4096", "8", "5", "1", "2", "4"], expected: 9n, expectMemory: [] }] },
      { vectorName: "bad-rounds-0", imageBytes: 4160, patches: [], steps: [{ symbol: "kotoba_aiueos_blk_wait", args: ["@0", "4096", "@4096", "8", "5", "0", "0", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tick-wait", objectFile: "tick-wait.o", symbol: "kotoba_aiueos_tick_wait", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "already-reached", imageBytes: 16, patches: [{ offset: 0, bytes: cnt10 }], steps: [{ symbol: "kotoba_aiueos_tick_wait", args: ["@0", "8", "10", "4"], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-tn-refused", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_tick_wait", args: ["@0", "4", "10", "4"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:virtq-wait", objectFile: "virtq-wait.o", symbol: "kotoba_aiueos_virtq_wait", arity: 7, kind: "single" },
    vectors: [
      { vectorName: "already-ready", imageBytes: 4160, patches: [{ offset: 0, bytes: usedIdx5 }, { offset: 4096, bytes: cnt10 }], steps: [{ symbol: "kotoba_aiueos_virtq_wait", args: ["@0", "4096", "@4096", "8", "9", "5", "4"], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-rounds-0", imageBytes: 4160, patches: [], steps: [{ symbol: "kotoba_aiueos_virtq_wait", args: ["@0", "4096", "@4096", "8", "9", "5", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:cpu-feature-nx", objectFile: "cpu-feature-nx.o", symbol: "kotoba_aiueos_cpu_feature_nx", arity: 0, kind: "single" },
    vectors: [{ vectorName: "x86-64-has-nx", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_feature_nx", args: [], expected: 1n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:cpu-feature-syscall", objectFile: "cpu-feature-syscall.o", symbol: "kotoba_aiueos_cpu_feature_syscall", arity: 0, kind: "single" },
    vectors: [{ vectorName: "x86-64-has-syscall", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_feature_syscall", args: [], expected: 1n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:cpu-apic-id", objectFile: "cpu-apic-id.o", symbol: "kotoba_aiueos_cpu_apic_id", arity: 0, kind: "single" },
    vectors: [{ vectorName: "byte-range-0-255", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_apic_id", args: [], expected: 0n, expectedRange: [0n, 255n], expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:cpu-read-cycles", objectFile: "cpu-reads.o", symbol: "kotoba_aiueos_read_cycles", arity: 0, kind: "single" },
    vectors: [
      { vectorName: "rdtsc-nonzero", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_read_cycles", args: [], expected: 0n, expectedRange: [1n, (1n << 63n) - 1n], expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:cpu-random-bytes", objectFile: "cpu-reads.o", symbol: "kotoba_aiueos_cpu_random_bytes", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "null-out-refused", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_random_bytes", args: ["0", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "zero-len-refused", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_random_bytes", args: ["@0", "0"], expected: 0n, expectMemory: [] }] },
      { vectorName: "over-16k-refused", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_cpu_random_bytes", args: ["@0", "16385"], expected: 0n, expectMemory: [] }] },
      {
        vectorName: "live-32-bytes",
        imageBytes: 64,
        patches: [],
        steps: [{
          symbol: "kotoba_aiueos_cpu_random_bytes",
          args: ["@0", "32"],
          expected: rdrandExpected ?? 0n,
          ...(rdrandExpected === null ? { expectedRange: [0n, 1n] as const } : {}),
          expectMemory: [],
        }],
      },
    ],
  },
  {
    spec: { contractFile: "standalone:xstate-cpu-has-avx2", objectFile: "xstate-setup.o", symbol: "kotoba_aiueos_cpu_has_avx2", arity: 0, kind: "single" },
    vectors: [{
      vectorName: "matches-host-avx2",
      imageBytes: 16,
      patches: [],
      steps: [{
        symbol: "kotoba_aiueos_cpu_has_avx2",
        args: [],
        expected: avx2Expected ?? 0n,
        ...(avx2Expected === null ? { expectedRange: [0n, 1n] as const } : {}),
        expectMemory: [],
      }],
    }],
  },
];
