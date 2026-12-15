import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import {
  ALL_MUTANT_NAMES,
  EXPECTED_SERIAL_MARKERS,
  M2_MODULES,
  PF_R,
  PF_W,
  PF_X,
  PT_LOAD,
  PT_NOTE,
  auditElf64WxBuffer,
  discoverAmuCompiler,
  discoverLinkDir,
  evaluateBootOutput,
  injectElfWxMutationBuffer,
  runDryCheck,
  runVerifyLive,
} from "./verify-m2-7735hs-kernel-elf.mts";

function buildSyntheticValidElf64(): Buffer {
  // 64B ELF64 header + 4 * 56B program headers (RX, R, RW, NOTE) = 288 bytes
  const buf = Buffer.alloc(512, 0);
  buf[0] = 0x7f;
  buf[1] = 0x45;
  buf[2] = 0x4c;
  buf[3] = 0x46;
  buf[4] = 2; // ELFCLASS64
  buf[5] = 1; // ELFDATA2LSB
  buf[6] = 1; // EV_CURRENT
  buf.writeUInt16LE(2, 16); // ET_EXEC
  buf.writeUInt16LE(62, 18); // EM_X86_64
  buf.writeUInt32LE(1, 20);
  buf.writeBigUInt64LE(0x100000n, 24); // e_entry
  buf.writeBigUInt64LE(64n, 32); // e_phoff
  buf.writeBigUInt64LE(0n, 40); // e_shoff
  buf.writeUInt16LE(64, 52); // e_ehsize
  buf.writeUInt16LE(56, 54); // e_phentsize
  buf.writeUInt16LE(4, 56); // e_phnum
  buf.writeUInt16LE(64, 58); // e_shentsize
  buf.writeUInt16LE(0, 60); // e_shnum

  const writePhdr = (idx: number, pType: number, pFlags: number, vaddr: bigint): void => {
    const off = 64 + idx * 56;
    buf.writeUInt32LE(pType, off);
    buf.writeUInt32LE(pFlags, off + 4);
    buf.writeBigUInt64LE(0x1000n, off + 8);
    buf.writeBigUInt64LE(vaddr, off + 16);
    buf.writeBigUInt64LE(vaddr, off + 24);
    buf.writeBigUInt64LE(0x1000n, off + 32);
    buf.writeBigUInt64LE(0x1000n, off + 40);
    buf.writeBigUInt64LE(0x1000n, off + 48);
  };

  writePhdr(0, PT_LOAD, PF_R | PF_X, 0x100000n);
  writePhdr(1, PT_LOAD, PF_R, 0x130000n);
  writePhdr(2, PT_LOAD, PF_R | PF_W, 0x132000n);
  writePhdr(3, PT_NOTE, PF_R, 0x130000n);
  return buf;
}

test("M2 dry-run contract: 8 Kotoba modules, 64 exports, harness <= 120 C LOC, 5 mutants, zero legacy scripts", () => {
  const report = runDryCheck(discoverLinkDir());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.moduleCount, 8);
  assert.equal(report.exportCount, 64);
  assert.ok(
    report.harnessCLines > 0 && report.harnessCLines <= 120,
    `Expected m2_harness.c <= 120 lines, got ${report.harnessCLines}`,
  );
  assert.equal(report.mutantCount, 5);
  assert.deepEqual(report.forbiddenScriptsFound, []);
  assert.equal(M2_MODULES.length, 8);
  assert.equal(ALL_MUTANT_NAMES.length, 5);
});

test("M2 ELF64 W^X auditor accepts valid 4 KiB W^X headers and rejects RWX and unaligned segments fail-closed", () => {
  const validElf = buildSyntheticValidElf64();
  const okAudit = auditElf64WxBuffer(validElf);
  assert.equal(okAudit.ok, true);
  assert.equal(okAudit.segments.length, 4);

  // Inject RWX mutation into PT_LOAD[0] -> must fail closed
  const rwxElf = injectElfWxMutationBuffer(validElf);
  const rwxAudit = auditElf64WxBuffer(rwxElf);
  assert.equal(rwxAudit.ok, false);
  assert.match(rwxAudit.error, /W\^X VIOLATION/);

  // Unaligned vaddr -> must fail closed
  const unaligned = Buffer.from(validElf);
  unaligned.writeBigUInt64LE(0x100123n, 64 + 16);
  const unalignedAudit = auditElf64WxBuffer(unaligned);
  assert.equal(unalignedAudit.ok, false);
  assert.match(unalignedAudit.error, /4 KiB page-aligned/);
});

test("M2 boot evaluator enforces exit 85, all 9 serial markers, and rejects FAIL/MISMATCH/EXCEPTION", () => {
  const goodLog = `${EXPECTED_SERIAL_MARKERS.join("\n")}\n`;
  assert.equal(evaluateBootOutput(85, goodLog).passed, true);
  assert.equal(evaluateBootOutput(87, goodLog).passed, false);
  assert.equal(evaluateBootOutput(85, `${goodLog}AIUEOS_M2_MISMATCH nvme\n`).passed, false);
  assert.equal(
    evaluateBootOutput(85, EXPECTED_SERIAL_MARKERS.slice(0, 7).join("\n")).passed,
    false,
  );
});

test("M2 live local build + QEMU boot + all 5 negative mutants when Amu, Zig, and QEMU are present", (t) => {
  const amuBin = discoverAmuCompiler();
  const hasZig = spawnSync("zig", ["version"], { encoding: "utf8" }).status === 0;
  const hasQemu =
    spawnSync("/opt/homebrew/bin/qemu-system-x86_64", ["--version"], { encoding: "utf8" }).status === 0 ||
    spawnSync("qemu-system-x86_64", ["--version"], { encoding: "utf8" }).status === 0;

  if (!amuBin || !hasZig || !hasQemu) {
    t.skip(`Live local M2 build requires amu (${Boolean(amuBin)}), zig (${hasZig}), qemu (${hasQemu})`);
    return;
  }

  const report = runVerifyLive({
    amuBin,
    backend: "local",
    runAllMutants: true,
    timeoutSec: 60,
  });

  assert.equal(report.ok, true, `Live local M2 verification failed: ${JSON.stringify(report.positiveRuns)}`);
  assert.equal(report.objects.length, 8);
  assert.equal(report.positiveRuns.length, 1);
  assert.equal(report.positiveRuns[0].passed, true);
  assert.equal(report.positiveRuns[0].qemuExitCode, 85);
  assert.equal(report.positiveRuns[0].wxAuditOk, true);
  assert.equal(report.trappedMutantCount, 5);
  assert.equal(report.totalMutantCount, 5);
  for (const name of ALL_MUTANT_NAMES) {
    assert.equal(report.mutants[name]?.trapped, true, `Mutant ${name} was not trapped`);
  }
});
