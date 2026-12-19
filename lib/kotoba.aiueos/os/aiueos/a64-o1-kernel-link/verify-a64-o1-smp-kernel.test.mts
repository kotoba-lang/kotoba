// KOTOBA-1045 os-aarch64-smp-kernel: static checks of the AArch64 O1 kernel sources and the verifier.
// The live boot (gad and local QEMU TCG, Lab LAN HVF, mutants) is `verify-a64-o1-smp-kernel.mts --verify-live`.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { countAsmCodeLines, externAlias } from "../m3-zygote-art-kernel-link/m3-harness-kotoba.mts";
import { O1_MODULES } from "../m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts";
import {
  A64_CHECKS,
  A64_ENTRY_ASM,
  A64_KERNEL_SOURCE,
  A64_LINKER_SCRIPT,
  A64_MUTATIONS,
  A64_O1_STAGE_SOURCES,
  A64_TEXT_PA,
  auditA64Elf,
  generateA64AliasLd,
  generateA64HarnessSource,
  judgeSerial,
  reclaimableFromVmStat,
  serialExitCode,
  SCTLR_BITS,
  staleA64Files,
} from "./verify-a64-o1-smp-kernel.mts";

const DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(DIR, "..", "..", "..", "..", "..");
const KERNEL = readFileSync(join(ROOT, A64_KERNEL_SOURCE), "utf8");

test("generated harness and alias files are up to date", () => {
  assert.deepEqual(staleA64Files(), []);
});

test("the kernel names only ADR 0416 system registers, with their sys_reg values", () => {
  const adr0416 = { SCTLR_EL1: 0x181000, TCR_EL1: 0x182040, MAIR_EL1: 0x18a200, TTBR0_EL1: 0x182000, MPIDR_EL1: 0x1800a0, TPIDR_EL1: 0x18d080, CNTVCT_EL0: 0x1be040 };
  const used = [...KERNEL.matchAll(/\(kernel-sysreg-(read|write) (\d+)/g)].map((m) => Number(m[2]));
  assert.ok(used.length >= 10);
  for (const r of used) assert.ok(Object.values(adr0416).includes(r), `sys_reg ${r} is not one the kernel declares`);
  // Writes only to SCTLR, TCR, MAIR, TTBR0 and TPIDR.
  const writes = new Set([...KERNEL.matchAll(/\(kernel-sysreg-write (\d+)/g)].map((m) => Number(m[1])));
  assert.deepEqual([...writes].sort(), [adr0416.SCTLR_EL1, adr0416.TCR_EL1, adr0416.MAIR_EL1, adr0416.TTBR0_EL1, adr0416.TPIDR_EL1].sort());
});

test("descriptor and control constants are the bit sums they claim", () => {
  const b = (n: number) => 2 ** n;
  const valid = 1, attr1 = 4, shInner = 3 * b(8), af = b(10), apRo = 2 * b(6), pxn = b(53), uxn = b(54);
  assert.match(KERNEL, new RegExp(`\\(defn- dev-block \\[\\] :i64 ${BigInt(valid + af) + BigInt(pxn) + BigInt(uxn)}\\)`));
  assert.match(KERNEL, new RegExp(`\\(defn- ram-rw-xn \\[\\] :i64 ${BigInt(valid + attr1 + shInner + af) + BigInt(pxn) + BigInt(uxn)}\\)`));
  assert.match(KERNEL, new RegExp(`\\(defn- ram-ro-x \\[\\] :i64 ${BigInt(valid + attr1 + apRo + shInner + af) + BigInt(uxn)}\\)`));
  assert.equal(SCTLR_BITS, 1 + 4 + 4096 + b(19)); // M | C | I | WXN
  assert.ok(KERNEL.includes(`(bit-or s ${SCTLR_BITS})`));
  const tcr = 25 + b(8) + b(10) + 3 * b(12) + b(23) + b(32); // T0SZ 25, IRGN0 / ORGN0 WB, SH0 inner, EPD1, IPS 36 bits
  assert.ok(KERNEL.includes(`(kernel-sysreg-write 1581120 ${tcr})`));
  assert.ok(KERNEL.includes("(kernel-sysreg-write 1614336 65280)")); // MAIR Attr0 0x00, Attr1 0xFF
});

test("text sits alone in the executable 2 MiB block; the entry stays small", () => {
  const ld = readFileSync(join(DIR, A64_LINKER_SCRIPT), "utf8");
  assert.ok(ld.includes(`. = 0x${A64_TEXT_PA.toString(16)};`));
  assert.ok(ld.includes(`ASSERT(. <= 0x${(A64_TEXT_PA + 0x200000).toString(16)}`));
  assert.equal(A64_TEXT_PA % 0x200000, 0);
  const asm = readFileSync(join(DIR, A64_ENTRY_ASM), "utf8");
  assert.ok(countAsmCodeLines(asm) <= 80, `a64_entry.S has ${countAsmCodeLines(asm)} code lines`);
  for (const sym of ["_start", "a64_secondary", "m3_com1_put", "a64_psci_cpu_on", "a64_exit", "a64_vectors"]) assert.ok(asm.includes(`${sym}:`), sym);
});

test("the harness runs the M3 O1 stages and 23 kernel checks", () => {
  const src = generateA64HarnessSource();
  assert.equal(A64_CHECKS.length, 23);
  assert.equal(new Set(A64_CHECKS.map(([id]) => id)).size, 23);
  for (const [id] of A64_CHECKS) assert.match(src, new RegExp(`\\(chk ${id} `));
  assert.ok(src.includes("(extern-m3_part_o1_b 0)"));
  for (const n of A64_O1_STAGE_SOURCES) assert.ok(existsSync(join(DIR, "..", "m3-zygote-art-kernel-link", "harness", `${n}.kotoba`)), n);
  const ld = generateA64AliasLd();
  for (const m of O1_MODULES) for (const e of m.exports) assert.ok(ld.includes(`${externAlias(e)} = "${e}";`), e);
});

test("judgeSerial accepts the PASS transcript and rejects its variants", () => {
  const good = "AIUEOS_A64_KOTOBA_MMIO\r\nAIUEOS_M3_O1_BOUNDARY_OK exports=24\r\nAIUEOS_A64_SMP_OK counter=80000 plain=80000\r\nAIUEOS_A64_O1_PASS cores=4 checks=51\r\n";
  assert.equal(judgeSerial(good, 85).ok, true);
  assert.equal(judgeSerial(good, 87).ok, false);
  assert.equal(judgeSerial(good.replace("plain=80000", "plain=63768"), 85).ok, false);
  assert.equal(judgeSerial(good.replace("AIUEOS_A64_KOTOBA_MMIO\r\n", ""), 85).ok, false);
  assert.equal(judgeSerial(good + "AIUEOS_A64_MISMATCH id=2 got=4101 want=528389\n", 85).ok, false);
  // The PASS line without a PSCI power-off (a hung or killed QEMU) does not pass.
  assert.equal(judgeSerial(good, 85, -1).ok, false);
});

test("the exit code comes from the kernel's own serial line", () => {
  assert.equal(serialExitCode("x\r\nAIUEOS_A64_EXIT code=85\r\n"), 85);
  assert.equal(serialExitCode("AIUEOS_A64_EXIT code=87\n"), 87);
  assert.equal(serialExitCode("AIUEOS_A64_KOTOBA_MMIO\nAIUEOS_A64_FAULT\n"), 86);
  assert.equal(serialExitCode("AIUEOS_A64_O1_PASS cores=4 checks=51\n"), -1);
  const h = generateA64HarnessSource();
  assert.ok(h.includes("xc (emit-dec ex)") && /\n    ex\)\)\n/.test(h), "a64_kmain prints and returns its exit code");
  const asm = readFileSync(join(DIR, A64_ENTRY_ASM), "utf8");
  assert.ok(asm.includes("0x84000008"), "a64_exit is PSCI SYSTEM_OFF");
  assert.ok(!/hlt\s+#0xf000/.test(asm), "no semihosting call: it does not run under HVF");
  assert.ok(asm.includes('.asciz  "AIUEOS_A64_FAULT\\n"'));
});

test("the HVF RAM guard reads vm_stat", () => {
  const vm = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:  10000.\nPages active:  99999.\nPages inactive:  20000.\nPages speculative:  1000.\nPages purgeable:  500.\n";
  assert.equal(reclaimableFromVmStat(vm), 16384 * 31500);
  assert.equal(reclaimableFromVmStat("garbage"), 0);
});

test("auditA64Elf refuses a writable and executable segment", () => {
  const elf = Buffer.alloc(64 + 56);
  elf.writeUInt32BE(0x7f454c46, 0);
  elf[4] = 2;
  elf[5] = 1;
  elf.writeUInt16LE(2, 16);
  elf.writeUInt16LE(183, 18);
  elf.writeBigUInt64LE(64n, 32);
  elf.writeUInt16LE(56, 54);
  elf.writeUInt16LE(1, 56);
  elf.writeUInt32LE(1, 64);
  elf.writeUInt32LE(7, 68); // RWX
  elf.writeBigUInt64LE(BigInt(A64_TEXT_PA), 64 + 16);
  elf.writeBigUInt64LE(4096n, 64 + 40);
  assert.match(auditA64Elf(elf).error, /W\+X/);
  elf.writeUInt32LE(5, 68); // R-X
  assert.equal(auditA64Elf(elf).ok, true);
});

test("every mutation applies to its source", () => {
  for (const [name, m] of Object.entries(A64_MUTATIONS)) {
    const src = m.moduleName === "o1_a64_smp_kernel" ? KERNEL : readFileSync(join(ROOT, O1_MODULES.find((x) => x.name === m.moduleName)!.relPath), "utf8");
    assert.equal(src.split(m.oldSnippet).length - 1, 1, name);
  }
});
