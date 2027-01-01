import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import {
  ASM_PRIMITIVES,
  DRIVEN_EXPORTS,
  DRIVER_CHECK_TAGS,
  DRIVER_NIC_MAC,
  DRIVER_PEER_MAC,
  DRIVER_QEMU_ARGS,
  DRIVER_SOURCES,
  KCG_AMU_PIN,
  KCG_CHECK_TAGS,
  KCG_STAGE,
  f64Bits,
  HARNESS_STAGES,
  MAX_EXTERNS_PER_OBJECT,
  countAsmCodeLines,
  externAlias,
  generateHarness,
  macWord,
  packWords,
  splitStage,
} from "./m3-harness-kotoba.mts";

import {
  ALL_MUTANT_NAMES,
  EM_AARCH64,
  EM_X86_64,
  ET_REL,
  EXPECTED_AVB_MARKERS,
  EXPECTED_BND_MARKERS,
  EXPECTED_BNK_MARKERS,
  EXPECTED_ZAA_MARKERS,
  EXPECTED_THL_MARKERS,
  EXPECTED_SYS_MARKERS,
  EXPECTED_WVW_MARKERS,
  EXPECTED_AWA_MARKERS,
  EXPECTED_ENL_MARKERS,
  EXPECTED_DRIVER_MARKERS,
  EXPECTED_INS_MARKERS,
  EXPECTED_PML_MARKERS,
  EXPECTED_PMW_MARKERS,
  EXPECTED_SERIAL_MARKERS,
  EXPECTED_SKM_MARKERS,
  EXPECTED_SXS_MARKERS,
  EXPECTED_VFS_MARKERS,
  M3_CLAIM_CEILING,
  M3_MODULES,
  MAX_ALLOWED_C_LINES,
  O1_MODULES,
  PF_R,
  PF_W,
  PF_X,
  PT_LOAD,
  PT_NOTE,
  auditCFreeKernelPath,
  auditElf64WxBuffer,
  auditObjectSymbols,
  discoverAmuCompiler,
  discoverLinkDir,
  discoverRepoRoot,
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

test("M3+O1 dry-run contract: 17 Kotoba modules, 133 exports, zero C, Kotoba harness, 12 mutants, zero legacy scripts", () => {
  const report = runDryCheck(discoverLinkDir());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.moduleCount, 17);
  assert.equal(report.exportCount, 133);
  assert.equal(MAX_ALLOWED_C_LINES, 0);
  assert.equal(report.harnessCLines, 0);
  assert.deepEqual(report.nonKotobaSourcesFound, []);
  assert.equal(report.harnessKotobaObjects, 34);
  assert.ok(report.entryAsmCodeLines > 0 && report.entryAsmCodeLines <= report.maxEntryAsmCodeLines);
  assert.equal(report.mutantCount, 40);
  assert.deepEqual(report.forbiddenScriptsFound, []);
  assert.equal(M3_MODULES.length, 17);
  assert.equal(O1_MODULES.length, 3);
  assert.equal(ALL_MUTANT_NAMES.length, 40);
  assert.equal(EXPECTED_SERIAL_MARKERS.length, 12);
  assert.equal(EXPECTED_PMW_MARKERS.length, 1);
  assert.equal(EXPECTED_PML_MARKERS.length, 1);
  assert.equal(EXPECTED_SXS_MARKERS.length, 1);
  assert.equal(EXPECTED_BND_MARKERS.length, 1);
  assert.equal(EXPECTED_SKM_MARKERS.length, 1);
  assert.equal(EXPECTED_VFS_MARKERS.length, 1);
  assert.equal(EXPECTED_AVB_MARKERS.length, 1);
  assert.equal(EXPECTED_INS_MARKERS.length, 1);
  assert.equal(EXPECTED_BNK_MARKERS.length, 1);
  assert.equal(EXPECTED_ZAA_MARKERS.length, 1);
  assert.equal(EXPECTED_THL_MARKERS.length, 1);
  assert.equal(EXPECTED_SYS_MARKERS.length, 1);
  assert.equal(EXPECTED_WVW_MARKERS.length, 1);
  assert.equal(EXPECTED_AWA_MARKERS.length, 1);
  assert.equal(EXPECTED_ENL_MARKERS.length, 1);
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

  // PT_LOAD[2] spanning pt1 [0x200000, 0x3ff000] (<= 0x400000) must pass.
  const pt1Ok = Buffer.from(validElf);
  const rwOff = 64 + 2 * 56;
  pt1Ok.writeBigUInt64LE(0x200000n, rwOff + 16);
  pt1Ok.writeBigUInt64LE(0x200000n, rwOff + 24);
  pt1Ok.writeBigUInt64LE(0x1ff000n, rwOff + 40);
  assert.equal(auditElf64WxBuffer(pt1Ok).ok, true);

  // PT_LOAD[2] ending at 0x401000 (> 0x400000) must fail closed.
  const over4m = Buffer.from(validElf);
  over4m.writeBigUInt64LE(0x200000n, rwOff + 16);
  over4m.writeBigUInt64LE(0x200000n, rwOff + 24);
  over4m.writeBigUInt64LE(0x201000n, rwOff + 40);
  const over4mAudit = auditElf64WxBuffer(over4m);
  assert.equal(over4mAudit.ok, false);
  assert.match(over4mAudit.error, /exceeds 4 MiB/);

  // PT_LOAD[0] at 0x0ff000 (< 0x100000 null-page guard) must fail closed.
  const below1m = Buffer.from(validElf);
  below1m.writeBigUInt64LE(0x0ff000n, 64 + 16);
  below1m.writeBigUInt64LE(0x0ff000n, 64 + 24);
  const below1mAudit = auditElf64WxBuffer(below1m);
  assert.equal(below1mAudit.ok, false);
  assert.match(below1mAudit.error, /null-page guard/);

  // Duplicate global symbol check across objects must fail closed
  const symAuditBad = auditObjectSymbols([
    { name: "mod_a", inspection: { textBytes: 100, rodataBytes: 0, dataBytes: 0, globalSymbols: ["dup-sym"], localSymbols: [] } },
    { name: "mod_b", inspection: { textBytes: 200, rodataBytes: 0, dataBytes: 0, globalSymbols: ["dup-sym"], localSymbols: [] } },
  ]);
  assert.equal(symAuditBad.ok, false);
  assert.equal(symAuditBad.duplicateGlobals.length, 1);
  assert.equal(symAuditBad.duplicateGlobals[0].symbol, "dup-sym");
});

test("M3+O1 boot evaluator enforces exit 85, all 12 serial markers plus the driver and PMW markers, and rejects FAIL/MISMATCH/EXCEPTION", () => {
  const goodLog = `${[...EXPECTED_SERIAL_MARKERS, ...EXPECTED_DRIVER_MARKERS, ...EXPECTED_PMW_MARKERS, ...EXPECTED_PML_MARKERS, ...EXPECTED_SXS_MARKERS, ...EXPECTED_BND_MARKERS, ...EXPECTED_SKM_MARKERS, ...EXPECTED_VFS_MARKERS, ...EXPECTED_AVB_MARKERS, ...EXPECTED_INS_MARKERS, ...EXPECTED_BNK_MARKERS, ...EXPECTED_ZAA_MARKERS, ...EXPECTED_THL_MARKERS, ...EXPECTED_SYS_MARKERS, ...EXPECTED_WVW_MARKERS, ...EXPECTED_AWA_MARKERS, ...EXPECTED_ENL_MARKERS].join("\n")}\n`;
  assert.equal(evaluateBootOutput(85, goodLog).passed, true);
  // KOTOBA-1045 lever 1: a boot without the e1000e driver stage's OK line does not pass.
  assert.equal(evaluateBootOutput(85, `${EXPECTED_SERIAL_MARKERS.join("\n")}\n`).passed, false);
  assert.equal(evaluateBootOutput(85, `${goodLog}AIUEOS_M3_E1000E_DRIVER_FAIL\n`).passed, false);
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

test("M3+O1 live local build + QEMU boot + all 12 negative mutants when Amu, Zig, and QEMU are present", (t) => {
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
  assert.equal(report.noNicControl?.trapped, true, "boot without the e1000e passed the driver stage");
  assert.ok(report.positiveRuns[0].serialLog.includes("AIUEOS_M3_E1000E_DRIVER_OK mac=92699537462354 peer=2207613867346"));
  assert.equal(report.trappedMutantCount, 40);
  assert.equal(report.totalMutantCount, 40);
  for (const name of ALL_MUTANT_NAMES) {
    assert.equal(report.mutants[name]?.trapped, true, `Mutant ${name} was not trapped`);
  }
});

test("KOTOBA-1045 C-free gate: a new .c or .S file on the O1 kernel path fails the dry run", () => {
  const linkDir = discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  assert.deepEqual(auditCFreeKernelPath(linkDir, repoRoot).errors, []);

  const scratch = mkdtempSync(join(tmpdir(), "m3-cfree-"));
  try {
    const copy = join(scratch, "link");
    cpSync(linkDir, copy, { recursive: true });
    for (const intruder of ["m3_harness.c", "harness/shim.S", "boot.s", "glue.h"]) {
      const p = join(copy, intruder);
      writeFileSync(p, "/* intruder */\nint x;\n", "utf8");
      const res = auditCFreeKernelPath(copy, repoRoot);
      assert.ok(res.found.includes(intruder), `${intruder} not detected: ${JSON.stringify(res.found)}`);
      assert.ok(res.errors.some((e) => e.includes(intruder)));
      rmSync(p);
    }
    writeFileSync(join(copy, "m3_harness.c"), "int a;\nint b;\n", "utf8");
    assert.equal(auditCFreeKernelPath(copy, repoRoot).cLines, 2);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("KOTOBA-1045 Kotoba harness: every export driven, parts within the extern ceiling, committed files current", () => {
  const linkDir = discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  const gen = generateHarness({ repoRoot, linkDir, modules: M3_MODULES });
  assert.equal(DRIVEN_EXPORTS.length, 258);
  assert.equal(HARNESS_STAGES.reduce((n, st) => n + st.checks.length, 0), 145 + 19 + 24 + 41 + 40 + 42 + 48 + 57 + 59 + 62 + 65 + 62 + 70 + 69 + 65);
  for (const st of HARNESS_STAGES) {
    for (const part of splitStage(st)) {
      const externs = part.exports.length + 1 + (part.index > 0 ? 1 : 0);
      assert.ok(externs <= MAX_EXTERNS_PER_OBJECT, `${st.id} part ${part.index} declares ${externs} externs`);
    }
  }
  for (const src of gen.sources) {
    const declared = [...src.source.matchAll(/^\(defn- extern-([a-z0-9_]+) /gm)].length;
    assert.ok(declared <= MAX_EXTERNS_PER_OBJECT, `${src.name}: ${declared} externs`);
    assert.ok(!/m3_harness\.c\b.*#include|__asm__/.test(src.source));
  }
  for (const e of DRIVEN_EXPORTS) assert.ok(gen.aliasLd.includes(`${externAlias(e)} = "${e}";`));
  assert.equal(externAlias("dex-result-void?"), "dex_result_void_p");
  assert.throws(() => externAlias("Bad-Name"));
  assert.deepEqual(packWords("AB"), [0x4241n]);
  assert.equal(countAsmCodeLines("/* c\n c */\n  movl %eax, %ebx # x\n\n// y\n  ret\n"), 2);
  const main = gen.sources.find((s) => s.name === "m3_harness_main");
  assert.ok(main?.source.includes(` fails ${gen.entryAsmCodeLines} 220)`));
  const check = spawnSync(process.execPath, [join(linkDir, "verify-m3-zygote-art-kernel-elf.mts"), "--check-harness"], {
    encoding: "utf8",
  });
  assert.equal(check.status, 0, check.stderr);
});

test("KOTOBA-1045 lever 1: the e1000e driver stage is generated, required by the verdict and on the C-free path", () => {
  const linkDir = discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  const gen = generateHarness({ repoRoot, linkDir, modules: M3_MODULES });
  const drv = gen.sources.find((s) => s.name === "m3_harness_drv_a");
  assert.ok(drv, "driver stage not generated");
  for (const tag of DRIVER_CHECK_TAGS) assert.ok(drv.source.includes(packWords(tag)[0].toString()), `${tag} not checked`);
  assert.equal(macWord(DRIVER_NIC_MAC), 92699537462354n);
  assert.equal(macWord(DRIVER_PEER_MAC), 2207613867346n);
  assert.ok(DRIVER_QEMU_ARGS.includes("user,id=n0,restrict=on"), "the NIC must not reach the host network");
  // The verdict requires all twenty-six stage bits (0..25), so a missing stage fails the boot.
  const main = gen.sources.find((s) => s.name === "m3_harness_main");
  assert.ok(main?.source.includes(" sm 67108863 fails "));
  // Chain shim aggregates checks + 4096*fails + 16777216*sm without 64-bit overflow.
  const chain = gen.sources.find((s) => s.name === "m3_harness_chain_a");
  assert.ok(chain?.source.includes("(+ checks (* fails 4096) (* sm 16777216))"));
  assert.ok(main?.source.includes("(quot chain 16777216)"));
  assert.ok(main?.source.includes("(rem (quot chain 4096) 4096)"));
  assert.ok(main?.source.includes("(rem chain 4096)"));
  assert.ok(ASM_PRIMITIVES.includes("m3_mmio_pd"));
  for (const d of DRIVER_SOURCES) {
    assert.ok(d.relPath.endsWith(".kotoba"));
    assert.ok(existsSync(join(repoRoot, d.relPath)));
  }
  // A C file next to the driver source is caught by the C-free gate.
  const scratch = mkdtempSync(join(tmpdir(), "m3-drv-cfree-"));
  try {
    const fakeRoot = join(scratch, "root");
    const drvDir = join(fakeRoot, dirname(DRIVER_SOURCES[0].relPath));
    mkdirSync(drvDir, { recursive: true });
    writeFileSync(join(drvDir, "e1000e_shim.c"), "int x;\n", "utf8");
    const res = auditCFreeKernelPath(linkDir, fakeRoot);
    assert.ok(res.found.some((f) => f.endsWith("e1000e_shim.c")), JSON.stringify(res.found));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("KOTOBA-1045 os-x86-kernel-codegen: the kernel codegen stage checks :string and :f64 kernel code", () => {
  const linkDir = discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  const gen = generateHarness({ repoRoot, linkDir, modules: M3_MODULES });
  const kcg = gen.sources.find((s) => s.name === "m3_harness_kcg_a");
  assert.ok(kcg, "kernel codegen stage not generated");
  for (const tag of KCG_CHECK_TAGS) assert.ok(kcg.source.includes(packWords(tag)[0].toString()), `${tag} not checked`);
  assert.equal(KCG_STAGE.bit, 10);
  assert.ok(EXPECTED_SERIAL_MARKERS.includes("AIUEOS_M3_KERNEL_CODEGEN_OK"));
  // f64 bit patterns the TSC checks expect.
  assert.equal(f64Bits(1e6), 4696837146684686336n);
  assert.equal(f64Bits(3.5), 4615063718147915776n);
  const src = readFileSync(join(repoRoot, "lib/kotoba.aiueos/os/aiueos/native/o1_kernel_codegen.kotoba"), "utf8");
  // :string values cross private functions only; the :f64 export is named explicitly.
  assert.match(src, /\(defn- byte-len \[s :string\] :i64 \(string-length s\)\)/);
  assert.match(src, /\(defn o1_tsc_ns \[ticks :f64 khz :f64\] :f64/);
  assert.match(src, /\(:export \[o1_kcg_ident_len o1_tsc_ns_bits o1_tsc_ns\]\)/);
  assert.ok(DRIVER_SOURCES.some((d) => d.name === "o1_kernel_codegen"));
  // The :f64 export is called from Kotoba as an :f64 extern (amu ADR 0424), not from assembly (owner decision B).
  assert.match(kcg.source, /\(defn- extern-o1_tsc_ns \[ticks :f64 khz :f64\] :f64 0\.0\)/);
  assert.match(kcg.source, /\(extern-o1_tsc_ns \(f64-from-bits t\) \(f64-from-bits k\)\)/);
  assert.equal(KCG_CHECK_TAGS.filter((t) => t.startsWith("kcg.f64x.")).length, 2);
  assert.ok(!readFileSync(join(linkDir, "m3_entry.S"), "utf8").includes("o1_tsc_ns"), "m3_entry.S must not call o1_tsc_ns");
  assert.equal(KCG_AMU_PIN.revision, "9d1d20f7b7e8d30ffe292269bdb55ccf08569d9e");
});
