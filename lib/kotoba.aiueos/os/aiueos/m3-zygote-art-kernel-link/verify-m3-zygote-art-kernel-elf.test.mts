import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import {
  ALL_MUTANT_NAMES,
  EXPECTED_SERIAL_MARKERS,
  M3_CLAIM_CEILING,
  M3_MODULES,
  MAX_ALLOWED_C_LINES,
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

test("M3 dry-run contract: 14 Kotoba modules, 109 exports, harness <= 220 C LOC, 8 mutants, zero legacy scripts", () => {
  const report = runDryCheck(discoverLinkDir());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.moduleCount, 14);
  assert.equal(report.exportCount, 109);
  assert.ok(
    report.harnessCLines > 0 && report.harnessCLines <= MAX_ALLOWED_C_LINES,
    `Expected m3_harness.c <= ${MAX_ALLOWED_C_LINES} lines, got ${report.harnessCLines}`,
  );
  assert.equal(report.mutantCount, 8);
  assert.deepEqual(report.forbiddenScriptsFound, []);
  assert.equal(M3_MODULES.length, 14);
  assert.equal(ALL_MUTANT_NAMES.length, 8);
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

test("M3 boot evaluator enforces exit 85, all 10 serial markers, and rejects FAIL/MISMATCH/EXCEPTION", () => {
  const goodLog = `${EXPECTED_SERIAL_MARKERS.join("\n")}\n`;
  assert.equal(evaluateBootOutput(85, goodLog).passed, true);
  assert.equal(evaluateBootOutput(87, goodLog).passed, false);
  assert.equal(evaluateBootOutput(85, `${goodLog}AIUEOS_M3_MISMATCH zygote\n`).passed, false);
  assert.equal(
    evaluateBootOutput(85, EXPECTED_SERIAL_MARKERS.slice(0, 8).join("\n")).passed,
    false,
  );
});

test("M3 live local build + QEMU boot + all 8 negative mutants when Amu, Zig, and QEMU are present", (t) => {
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
  assert.equal(report.objects.length, 14);
  assert.equal(report.symbolAudit.ok, true);
  assert.equal(report.symbolAudit.duplicateGlobals.length, 0);
  assert.equal(report.symbolAudit.expectedExports, 109);
  assert.equal(report.symbolAudit.totalGlobals, 109);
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
  assert.equal(report.trappedMutantCount, 8);
  assert.equal(report.totalMutantCount, 8);
  for (const name of ALL_MUTANT_NAMES) {
    assert.equal(report.mutants[name]?.trapped, true, `Mutant ${name} was not trapped`);
  }
});
