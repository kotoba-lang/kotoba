// Independent vectors for 15 reproduced kernel/scheduler/PLC AIUEOS `.o`
// objects (16 exported symbols, kotoba-lang/aiueos#406).
import type { PreparedVector } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const u16Le = (b: Uint8Array, off: number, v: number): void => {
  b[off] = v & 0xff;
  b[off + 1] = (v >>> 8) & 0xff;
};
const u32Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(off, v >>> 0, true);
};
const u64Le = (b: Uint8Array, off: number, v: bigint): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(off, v, true);
};
const scalar = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

const allocTable = new Uint8Array(4096);
u64Le(allocTable, 0, 0x200000n);
allocTable[8] = 1;

const procTable = new Uint8Array(384);
u16Le(procTable, 24, 4);
u16Le(procTable, 26, 3);
procTable[32] = 1;

const schedTable = new Uint8Array(360);
schedTable[38] = 1;
schedTable[40 + 38] = 1;
schedTable[40 + 39] = 1;
schedTable[80 + 38] = 1;

const rtTable = new Uint8Array(256);
// slot 0: running, prio 5, policy 1 (RR), budget 1, deadline 10
rtTable[0] = 2; rtTable[2] = 5; rtTable[3] = 1; rtTable[4] = 1; rtTable[5] = 10;
// slot 2: ready, prio 5, policy 1, budget 2, deadline 10, seq 1
rtTable[32] = 1; rtTable[34] = 5; rtTable[35] = 1; rtTable[36] = 2; rtTable[37] = 10; rtTable[38] = 1;
// slot 3: ready, prio 2 (higher), budget 2, deadline 10, seq 5
const rtTablePreempt = new Uint8Array(rtTable);
rtTablePreempt[48] = 1; rtTablePreempt[50] = 2; rtTablePreempt[52] = 2; rtTablePreempt[53] = 10; rtTablePreempt[54] = 5;

const taskSlotTable = new Uint8Array(360);
// slot 1 occupied, slot 2 inactive with stack present (releasable), slot 3 free
taskSlotTable[40 + 38] = 1;
u64Le(taskSlotTable, 80 + 8, 0x300000n);
u16Le(taskSlotTable, 120 + 32, 7);

const taskExitTable = new Uint8Array(360);
u16Le(taskExitTable, 80 + 36, 5);
taskExitTable[80 + 38] = 1;
const taskExitDup = new Uint8Array(taskExitTable);
u16Le(taskExitDup, 120 + 36, 5);
taskExitDup[120 + 38] = 1;

const tssExpected = new Uint8Array(16);
u64Le(
  tssExpected,
  0,
  (0x67n) | ((0x123456789abcn & 0xffffffn) << 16n) | (0x89n << 40n) | (((0x123456789abcn >> 24n) & 0xffn) << 56n),
);
u64Le(tssExpected, 8, 0x123456789abcn >> 32n);

const makeCtxFrame = (entry: bigint, arg: bigint, cs: bigint, rflags: bigint, ss: bigint, userStack?: bigint): Uint8Array => {
  const f = new Uint8Array(160);
  u64Le(f, 72, arg);
  u64Le(f, 120, entry);
  u64Le(f, 128, cs);
  u64Le(f, 136, rflags);
  if (userStack !== undefined) u64Le(f, 144, userStack);
  u64Le(f, 152, ss);
  return f;
};
const userCtxExp = makeCtxFrame(0x1e1000n, 0x42n, 35n, 514n, 27n, 0x1f0000n);
const kernelCtxExp = makeCtxFrame(0x101000n, 0x99n, 8n, 514n, 16n);

const makePlcElf = (): Uint8Array => {
  const img = new Uint8Array(8280);
  u32Le(img, 0, 0x464c457f);
  img[4] = 2; img[5] = 1; img[6] = 1;
  u16Le(img, 16, 2); u16Le(img, 18, 62);
  u32Le(img, 20, 1); u32Le(img, 24, 1970176); u32Le(img, 32, 64);
  u16Le(img, 52, 64); u16Le(img, 54, 56); u16Le(img, 56, 2);
  const seg = (base: number, flags: number, off: number, addr: number, sz: number): void => {
    u32Le(img, base, 1); u32Le(img, base + 4, flags); u32Le(img, base + 8, off);
    u32Le(img, base + 16, addr); u32Le(img, base + 24, addr);
    u32Le(img, base + 32, sz); u32Le(img, base + 40, sz); u32Le(img, base + 48, 4096);
  };
  seg(64, 5, 4096, 1970176, 64);
  seg(120, 6, 8192, 1974272, 88);
  u32Le(img, 8200, 512);
  u32Le(img, 8208, 983040);
  u32Le(img, 8240, 1970208);
  return img;
};
const plcElfOk = makePlcElf();
const plcElfBadCap = new Uint8Array(plcElfOk);
u32Le(plcElfBadCap, 8208, 983041);
const plcElfBadMagic = new Uint8Array(plcElfOk);
plcElfBadMagic[0] = 0;

export const STANDALONE_SUITES_KERNEL: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:allocator-plan", objectFile: "allocator-plan.o", symbol: "kotoba_aiueos_allocator_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "claim-skips-slot-1", imageBytes: 4096, patches: [{ offset: 0, bytes: allocTable }], steps: [{ symbol: "kotoba_aiueos_allocator_plan", args: ["@0", "4096", "256", "16", "0"], expected: 2n, expectMemory: [] }] },
      { vectorName: "release-valid-slot-1", imageBytes: 4096, patches: [{ offset: 0, bytes: allocTable }], steps: [{ symbol: "kotoba_aiueos_allocator_plan", args: ["@0", "4096", "256", "16", String((0x200000n << 32n) | 1n)], expected: 1n, expectMemory: [] }] },
      { vectorName: "release-wrong-page", imageBytes: 4096, patches: [{ offset: 0, bytes: allocTable }], steps: [{ symbol: "kotoba_aiueos_allocator_plan", args: ["@0", "4096", "256", "16", String((0x201000n << 32n) | 1n)], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-length-refused", imageBytes: 4096, patches: [], steps: [{ symbol: "kotoba_aiueos_allocator_plan", args: ["@0", "2048", "256", "16", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:capability-plan", objectFile: "capability-plan.o", symbol: "kotoba_aiueos_capability_plan", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_capability_plan", "admit", [3, 5, 2, 7n | (1n << 16n) | (9n << 17n), 3n | (2n << 16n) | (9n << 32n)], 3n + 5n * 65536n + 2n * 4294967296n + 7n * 281474976710656n),
      scalar("kotoba_aiueos_capability_plan", "wrong-owner", [3, 5, 2, 7n | (1n << 16n) | (9n << 17n), 3n | (2n << 16n) | (8n << 32n)], 0),
      scalar("kotoba_aiueos_capability_plan", "missing-rights", [3, 5, 2, 2n | (1n << 16n) | (9n << 17n), 3n | (2n << 16n) | (9n << 32n)], 0),
      scalar("kotoba_aiueos_capability_plan", "inactive", [3, 5, 2, 7n | (9n << 17n), 3n | (2n << 16n) | (9n << 32n)], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:capability-mutation-plan", objectFile: "capability-mutation-plan.o", symbol: "kotoba_aiueos_capability_mutation_plan", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_capability_mutation_plan", "mint", [1, 4, 0, 0, 7n | (2n << 16n) | (9n << 32n)], 4n + 65536n + 15n * 16777216n),
      scalar("kotoba_aiueos_capability_mutation_plan", "revoke-wrap", [2, 65535, 2, 7n | (1n << 16n) | (9n << 17n), 0], 2n * 65536n + 58n * 16777216n),
      scalar("kotoba_aiueos_capability_mutation_plan", "delegate", [3, 4, 2, 7n | (1n << 16n) | (9n << 17n), 1n | (2n << 16n)], 4n + 3n * 65536n + 8n * 16777216n),
      scalar("kotoba_aiueos_capability_mutation_plan", "invalid-action", [9, 4, 2, 7n | (1n << 16n) | (9n << 17n), 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:page-mapping-plan", objectFile: "page-mapping-plan.o", symbol: "kotoba_aiueos_page_mapping_plan", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_page_mapping_plan", "kind-1-proc-2", [2, 1, 4096, 1, 0], 502 * 4 + 2),
      scalar("kotoba_aiueos_page_mapping_plan", "kind-2-8k", [0, 2, 8192, 1, 0], 481 * 4 + 1),
      scalar("kotoba_aiueos_page_mapping_plan", "kind-3-88", [0, 3, 88, 1, 0], 482 * 4 + 2),
      scalar("kotoba_aiueos_page_mapping_plan", "kind-4-existing", [0, 4, 1970176, 1, 1], 1),
      scalar("kotoba_aiueos_page_mapping_plan", "proc-out-of-range", [8, 1, 4096, 1, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:process-create-plan", objectFile: "process-create-plan.o", symbol: "kotoba_aiueos_process_create_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "alloc-slot-1", imageBytes: 384, patches: [{ offset: 0, bytes: procTable }], steps: [{ symbol: "kotoba_aiueos_process_create_plan", args: ["@0", "384", "2", "8", "48"], expected: 2n + 256n + 31n * 4294967296n, expectMemory: [] }] },
      { vectorName: "dup-domain-refused", imageBytes: 384, patches: [{ offset: 0, bytes: procTable }], steps: [{ symbol: "kotoba_aiueos_process_create_plan", args: ["@0", "384", "3", "8", "48"], expected: 0n, expectMemory: [] }] },
      { vectorName: "domain-1-refused", imageBytes: 384, patches: [], steps: [{ symbol: "kotoba_aiueos_process_create_plan", args: ["@0", "384", "1", "8", "48"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:process-teardown-plan", objectFile: "process-teardown-plan.o", symbol: "kotoba_aiueos_process_teardown_plan", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_process_teardown_plan", "stage-0", [2, 1, 0, 0, 0], 1),
      scalar("kotoba_aiueos_process_teardown_plan", "stage-1-domain-2", [2, 1, 2, 0, 1], 2),
      scalar("kotoba_aiueos_process_teardown_plan", "stage-1-domain-2-too-few", [2, 1, 1, 0, 1], 0),
      scalar("kotoba_aiueos_process_teardown_plan", "stage-2-complete", [3, 1, 1, 1, 2], 3n + 31n * 4294967296n),
    ],
  },
  {
    spec: { contractFile: "standalone:scheduler-dispatch-plan", objectFile: "scheduler-dispatch-plan.o", symbol: "kotoba_aiueos_scheduler_dispatch_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "next-slot-kernel", imageBytes: 360, patches: [{ offset: 0, bytes: schedTable }], steps: [{ symbol: "kotoba_aiueos_scheduler_dispatch_plan", args: ["@0", "360", "9", "40", "1"], expected: 3n + 391n * 4294967296n, expectMemory: [] }] },
      { vectorName: "reap-user-exit", imageBytes: 360, patches: [{ offset: 0, bytes: schedTable }], steps: [{ symbol: "kotoba_aiueos_scheduler_dispatch_plan", args: ["@0", "360", "9", "40", String(1 | 16)], expected: 3n + 256n + 511n * 4294967296n, expectMemory: [] }] },
      { vectorName: "bad-stride", imageBytes: 360, patches: [], steps: [{ symbol: "kotoba_aiueos_scheduler_dispatch_plan", args: ["@0", "360", "9", "32", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rt-scheduler-dispatch-plan", objectFile: "rt-scheduler-dispatch-plan.o", symbol: "kotoba_aiueos_rt_scheduler_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "rr-rotate", imageBytes: 256, patches: [{ offset: 0, bytes: rtTable }], steps: [{ symbol: "kotoba_aiueos_rt_scheduler_plan", args: ["@0", "256", "16", "16", "256"], expected: 3n + 256n + 1024n + 5n * 65536n, expectMemory: [] }] },
      { vectorName: "higher-prio-preempt", imageBytes: 256, patches: [{ offset: 0, bytes: rtTablePreempt }], steps: [{ symbol: "kotoba_aiueos_rt_scheduler_plan", args: ["@0", "256", "16", "16", "0"], expected: 4n + 256n + 512n + 2n * 65536n, expectMemory: [] }] },
      { vectorName: "stay-when-not-expired", imageBytes: 256, patches: [{ offset: 0, bytes: rtTable }], steps: [{ symbol: "kotoba_aiueos_rt_scheduler_plan", args: ["@0", "256", "16", "16", "0"], expected: 1n + 5n * 65536n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:task-slot-plan", objectFile: "task-slot-plan.o", symbol: "kotoba_aiueos_task_slot_plan", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "allocate-slot-3", imageBytes: 360, patches: [{ offset: 0, bytes: taskSlotTable }], steps: [{ symbol: "kotoba_aiueos_task_slot_plan", args: ["@0", "360", "9", "40", "0"], expected: 3n + 8n * 256n + 63n * 4294967296n, expectMemory: [] }] },
      { vectorName: "release-slot-2", imageBytes: 360, patches: [{ offset: 0, bytes: taskSlotTable }], steps: [{ symbol: "kotoba_aiueos_task_slot_plan", args: ["@0", "360", "9", "40", "3"], expected: 1n + 15n * 4294967296n, expectMemory: [] }] },
      { vectorName: "release-slot-1-refused", imageBytes: 360, patches: [{ offset: 0, bytes: taskSlotTable }], steps: [{ symbol: "kotoba_aiueos_task_slot_plan", args: ["@0", "360", "9", "40", "2"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:task-exit-route", objectFile: "task-exit-route.o", symbol: "kotoba_aiueos_task_exit_route", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "unique-match-slot-2", imageBytes: 360, patches: [{ offset: 0, bytes: taskExitTable }], steps: [{ symbol: "kotoba_aiueos_task_exit_route", args: ["@0", "360", "9", "40", "5"], expected: 3n, expectMemory: [] }] },
      { vectorName: "dup-match-refused", imageBytes: 360, patches: [{ offset: 0, bytes: taskExitDup }], steps: [{ symbol: "kotoba_aiueos_task_exit_route", args: ["@0", "360", "9", "40", "5"], expected: 0n, expectMemory: [] }] },
      { vectorName: "no-match", imageBytes: 360, patches: [{ offset: 0, bytes: taskExitTable }], steps: [{ symbol: "kotoba_aiueos_task_exit_route", args: ["@0", "360", "9", "40", "9"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tss-descriptor", objectFile: "tss-descriptor.o", symbol: "kotoba_aiueos_tss_descriptor_build", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "build-valid", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_tss_descriptor_build", args: [String(0x123456789abcn), "103", "@0", "16"], expected: 1n, expectMemory: [{ label: "tss", offset: 0, bytes: tssExpected }] }] },
      { vectorName: "limit-too-small", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_tss_descriptor_build", args: [String(0x1000n), "102", "@0", "16"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-out-len", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_tss_descriptor_build", args: [String(0x1000n), "103", "@0", "8"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:user-context-build", objectFile: "user-context-build.o", symbol: "kotoba_aiueos_user_context_build", arity: 5, kind: "single" },
    vectors: [
      {
        vectorName: "build-user-frame",
        imageBytes: 4096,
        patches: [],
        steps: [{
          symbol: "kotoba_aiueos_user_context_build",
          args: ["@0", "4096", String(0x1e1000n), String(0x42n), String(0x1f0000n)],
          expected: 3936n,
          expectedRelToBuf: true,
          expectMemory: [{ label: "frame", offset: 3936, bytes: userCtxExp }],
        }],
      },
    ],
  },
  {
    spec: { contractFile: "standalone:kernel-context-build", objectFile: "kernel-context-build.o", symbol: "kotoba_aiueos_kernel_context_build", arity: 4, kind: "single" },
    vectors: [
      {
        vectorName: "build-kernel-frame",
        imageBytes: 4096,
        patches: [],
        steps: [{
          symbol: "kotoba_aiueos_kernel_context_build",
          args: ["@0", "4096", String(0x101000n), String(0x99n)],
          expected: 3928n,
          expectedRelToBuf: true,
          expectMemory: [
            { label: "frame-head", offset: 3928, bytes: kernelCtxExp.subarray(0, 144) },
            { label: "frame-ss", offset: 3928 + 152, bytes: kernelCtxExp.subarray(152, 160) },
          ],
        }],
      },
    ],
  },
  {
    spec: { contractFile: "standalone:plc-call-step", objectFile: "plc-step.o", symbol: "kotoba_aiueos_plc_call_step", arity: 6, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_plc_call_step", "cap16-ok", [16, 1, 10, 1, 100, 100], 1 + 65536),
      scalar("kotoba_aiueos_plc_call_step", "cap17-stage-0", [17, 0, 10, 1, 100, 100], 2),
      scalar("kotoba_aiueos_plc_call_step", "cap19-arm", [19, 1, 10, 1, 100, 100], 3),
      scalar("kotoba_aiueos_plc_call_step", "cap18-commit-ok", [18, 2, 10, 1 | 2 | 12, 100, 100], 4),
      scalar("kotoba_aiueos_plc_call_step", "cap18-deadline-miss", [18, 2, 101, 1 | 2 | 12, 100, 200], 6 * 256),
      scalar("kotoba_aiueos_plc_call_step", "cap18-budget-miss", [18, 2, 101, 1 | 2 | 12, 200, 100], 5 * 256),
      scalar("kotoba_aiueos_plc_call_step", "inactive-fault-2", [16, 0, 10, 0, 100, 100], 2 * 256),
    ],
  },
  {
    spec: { contractFile: "standalone:plc-release-step", objectFile: "plc-step.o", symbol: "kotoba_aiueos_plc_release_step", arity: 4, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_plc_release_step", "release-ok", [0, 0, 50, 50], 1),
      scalar("kotoba_aiueos_plc_release_step", "latched-refused", [1, 0, 50, 50], 0),
      scalar("kotoba_aiueos_plc_release_step", "wrong-tick", [0, 0, 49, 50], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:plc-user-elf-valid", objectFile: "plc-user-elf-valid.o", symbol: "kotoba_aiueos_user_elf_valid", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "valid-elf", imageBytes: 8280, patches: [{ offset: 0, bytes: plcElfOk }], steps: [{ symbol: "kotoba_aiueos_user_elf_valid", args: ["@0", "8280"], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-cap-bitmap", imageBytes: 8280, patches: [{ offset: 0, bytes: plcElfBadCap }], steps: [{ symbol: "kotoba_aiueos_user_elf_valid", args: ["@0", "8280"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-magic", imageBytes: 8280, patches: [{ offset: 0, bytes: plcElfBadMagic }], steps: [{ symbol: "kotoba_aiueos_user_elf_valid", args: ["@0", "8280"], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-length", imageBytes: 8280, patches: [{ offset: 0, bytes: plcElfOk }], steps: [{ symbol: "kotoba_aiueos_user_elf_valid", args: ["@0", "8279"], expected: 0n, expectMemory: [] }] },
    ],
  },
];
