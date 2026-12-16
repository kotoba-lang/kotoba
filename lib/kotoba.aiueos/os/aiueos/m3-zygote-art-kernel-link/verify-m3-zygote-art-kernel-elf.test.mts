import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import {
  ALL_MUTANT_NAMES,
  EM_AARCH64,
  EM_X86_64,
  ET_REL,
  EXPECTED_SERIAL_MARKERS,
  M3_CLAIM_CEILING,
  M3_MODULES,
  MAX_ALLOWED_C_LINES,
  O1_MODULES,
  PF_R,
  PF_W,
  PF_X,
  PT_LOAD,
  PT_NOTE,
  auditElf64WxBuffer,
  auditObjectSymbols,
  discoverAmuCompiler,
  discoverLinkDir,
  evaluateBootOutput,
  injectElfWxMutationBuffer,
  runDryCheck,
  runVerifyLive,
  verifyDualIsaO1Objects,
} from "./verify-m3-zygote-art-kernel-elf.mts";

function buildSyntheticValidElf64(): Buffer {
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
  buf.writeBigUInt64LE(0x100000n, 24);
  buf.writeBigUInt64LE(64n, 32);
  buf.writeBigUInt64LE(0n, 40);
  buf.writeUInt16LE(64, 52);
  buf.writeUInt16LE(56, 54);
  buf.writeUInt16LE(4, 56);
  buf.writeUInt16LE(64, 58);
  buf.writeUInt16LE(0, 60);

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
  writePhdr(1, PT_LOAD, PF_R, 0x150000n);
  writePhdr(2, PT_LOAD, PF_R | PF_W, 0x152000n);
  writePhdr(3, PT_NOTE, PF_R, 0x150000n);
  return buf;
}

test("M3+O1 dry-run contract: 17 Kotoba modules, 133 exports, harness <= 220 C LOC, 11 mutants, zero legacy scripts", () => {
  const report = runDryCheck(discoverLinkDir());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.moduleCount, 17);
  assert.equal(report.exportCount, 133);
  assert.ok(
    report.harnessCLines > 0 && report.harnessCLines <= MAX_ALLOWED_C_LINES,
    `Expected m3_harness.c <= ${MAX_ALLOWED_C_LINES} lines, got ${report.harnessCLines}`,
  );
  assert.equal(report.mutantCount, 11);
  assert.deepEqual(report.forbiddenScriptsFound, []);
  assert.equal(M3_MODULES.length, 17);
  assert.equal(O1_MODULES.length, 3);
  assert.equal(ALL_MUTANT_NAMES.length, 11);
  assert.equal(EXPECTED_SERIAL_MARKERS.length, 11);
  assert.equal(M3_CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(M3_CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(M3_CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});

test("M3 ELF64 W^X auditor and duplicate-symbol pre-check fail closed on violations", () => {
  const validElf = buildSyntheticValidElf64();
  const okAudit = auditElf64WxBuffer(validElf);
  assert.equal(okAudit.ok, true);
  assert.equal(okAudit.segments.length, 4);

  const rwxElf = injectElfWxMutationBuffer(validElf);
  const rwxAudit = auditElf64WxBuffer(rwxElf);
  assert.equal(rwxAudit.ok, false);
  assert.match(rwxAudit.error, /W\^X VIOLATION/);

  const unaligned = Buffer.from(validElf);
  unaligned.writeBigUInt64LE(0x100123n, 64 + 16);
  const unalignedAudit = auditElf64WxBuffer(unaligned);
  assert.equal(unalignedAudit.ok, false);
  assert.match(unalignedAudit.error, /4 KiB page-aligned/);

  // Duplicate global symbol check across objects must fail closed
  const symAuditBad = auditObjectSymbols([
    { name: "mod_a", inspection: { textBytes: 100, rodataBytes: 0, dataBytes: 0, globalSymbols: ["dup-sym"], localSymbols: [] } },
    { name: "mod_b", inspection: { textBytes: 200, rodataBytes: 0, dataBytes: 0, globalSymbols: ["dup-sym"], localSymbols: [] } },
  ]);
  assert.equal(symAuditBad.ok, false);
  assert.equal(symAuditBad.duplicateGlobals.length, 1);
  assert.equal(symAuditBad.duplicateGlobals[0].symbol, "dup-sym");
});

test("M3+O1 boot evaluator enforces exit 85, all 11 serial markers, and rejects FAIL/MISMATCH/EXCEPTION", () => {
  const goodLog = `${EXPECTED_SERIAL_MARKERS.join("\n")}\n`;
  assert.equal(evaluateBootOutput(85, goodLog).passed, true);
  assert.equal(evaluateBootOutput(87, goodLog).passed, false);
  assert.equal(evaluateBootOutput(85, `${goodLog}AIUEOS_M3_MISMATCH zygote\n`).passed, false);
  assert.equal(
    evaluateBootOutput(85, EXPECTED_SERIAL_MARKERS.slice(0, 9).join("\n")).passed,
    false,
  );
});

test("O1 dual-ISA pure-Kotoba boundary compiles to x86_64-aiueos-kernel-v1 and aarch64-aiueos-kernel-v1 ELF64 ET_REL objects", (t) => {
  const amuBin = discoverAmuCompiler();
  if (!amuBin) {
    t.skip("Dual-ISA Amu compiler binary not present");
    return;
  }

  const dualReport = verifyDualIsaO1Objects({ amuBin });
  assert.deepEqual(dualReport.errors, []);
  assert.equal(dualReport.ok, true);
  assert.equal(dualReport.claimCeiling.physicalScorePct, 0);
  assert.equal(dualReport.claimCeiling.devicePassCounted, false);

  const x64 = dualReport.targets["x86_64-aiueos-kernel-v1"];
  const a64 = dualReport.targets["aarch64-aiueos-kernel-v1"];
  assert.ok(x64 && a64);
  assert.equal(x64.expectedMachine, EM_X86_64);
  assert.equal(a64.expectedMachine, EM_AARCH64);
  assert.equal(x64.objects.length, 3);
  assert.equal(a64.objects.length, 3);
  assert.equal(x64.symbolAudit.ok, true);
  assert.equal(a64.symbolAudit.ok, true);
  assert.equal(x64.symbolAudit.totalGlobals, 24);
  assert.equal(a64.symbolAudit.totalGlobals, 24);
  assert.equal(x64.wxClean, true);
  assert.equal(a64.wxClean, true);

  for (const obj of x64.objects) {
    assert.equal(obj.eType, ET_REL);
    assert.equal(obj.eMachine, EM_X86_64);
    assert.ok(obj.textBytes > 0);
  }
  for (const obj of a64.objects) {
    assert.equal(obj.eType, ET_REL);
    assert.equal(obj.eMachine, EM_AARCH64);
    assert.ok(obj.textBytes > 0);
  }

  assert.equal(dualReport.contractObjects["x86_64-aiueos-kernel-v1"]?.eMachine, EM_X86_64);
  assert.equal(dualReport.contractObjects["aarch64-aiueos-kernel-v1"]?.eMachine, EM_AARCH64);
  assert.equal(dualReport.negativeControls.wrongMachineRejected, true);
  assert.equal(dualReport.negativeControls.wxSectionRejected, true);
  for (const mutName of ["o1-pte-wx", "o1-irq-spurious", "o1-binder-wildcard"]) {
    assert.equal(dualReport.negativeControls.mutantShaDiverged[mutName]?.diverged, true);
  }
});

test("M3+O1 live local build + QEMU boot + all 11 negative mutants when Amu, Zig, and QEMU are present", (t) => {
  const amuBin = discoverAmuCompiler();
  const hasZig = spawnSync("zig", ["version"], { encoding: "utf8" }).status === 0;
  const hasQemu =
    spawnSync("/opt/homebrew/bin/qemu-system-x86_64", ["--version"], { encoding: "utf8" }).status === 0 ||
    spawnSync("qemu-system-x86_64", ["--version"], { encoding: "utf8" }).status === 0;

  if (!amuBin || !hasZig || !hasQemu) {
    t.skip(`Live local M3 build requires amu (${Boolean(amuBin)}), zig (${hasZig}), qemu (${hasQemu})`);
    return;
  }

  const report = runVerifyLive({
    amuBin,
    backend: "local",
    runAllMutants: true,
    timeoutSec: 60,
  });

  assert.equal(report.ok, true, `Live local M3 verification failed: ${JSON.stringify(report.positiveRuns)}`);
  assert.equal(report.objects.length, 17);
  assert.equal(report.symbolAudit.ok, true);
  assert.equal(report.symbolAudit.duplicateGlobals.length, 0);
  assert.equal(report.symbolAudit.expectedExports, 133);
  assert.equal(report.symbolAudit.totalGlobals, 133);
  assert.equal(report.positiveRuns.length, 1);
  assert.equal(report.positiveRuns[0].passed, true);
  assert.equal(report.positiveRuns[0].qemuExitCode, 85);
  assert.equal(report.positiveRuns[0].wxAuditOk, true);
  assert.ok(report.positiveRuns[0].kotobaTextBytes > 200_000);
  assert.ok(report.positiveRuns[0].harnessTextBytes > 0);
  assert.ok(report.positiveRuns[0].kotobaTextSharePct > 90);
  assert.equal(report.claimCeiling.physicalScorePct, 0);
  assert.equal(report.claimCeiling.strictHardwareVerified, false);
  assert.equal(report.claimCeiling.requiresOwnerPhysicalGate, true);
  assert.equal(report.trappedMutantCount, 11);
  assert.equal(report.totalMutantCount, 11);
  for (const name of ALL_MUTANT_NAMES) {
    assert.equal(report.mutants[name]?.trapped, true, `Mutant ${name} was not trapped`);
  }
});
