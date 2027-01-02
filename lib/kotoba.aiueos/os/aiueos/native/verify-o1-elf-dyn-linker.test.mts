import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CLAIM_CEILING,
  ELF_DYN_MUTANTS,
  EXPECTED_OK_LINE,
  EXPECTED_RELOC_BASE,
  EXPECTED_RELOC_ENTRY,
  EXPECTED_RELOC_FN,
  EXPECTED_RELOC_MSG,
  FIXTURE_MSG,
  FIXTURE_MSG_FNV1A_I64,
  FIXTURE_RT_BYTES,
  FIXTURE_RT_NONZERO_QWORDS,
  FIXTURE_RT_SHA256,
  FIXTURE_SYM_G_MSG_PTR_FNV1A_I64,
  LINKER_EXPORTS,
  NEGATIVE_CONTROLS,
  auditElfDynLinkerSources,
  fnv1aI64,
  inspectFixtureElf64,
  reconstructStagedFixture,
} from "./verify-o1-elf-dyn-linker.mts";

const NATIVE_DIR = dirname(fileURLToPath(import.meta.url));

test("KOTOBA-1048: pure-Kotoba Dual-ISA ELF64 dynamic linker & harness pass static/ABI/mutant audit", () => {
  const report = auditElfDynLinkerSources(NATIVE_DIR);
  assert.deepEqual(report.errors, []);
  assert.equal(LINKER_EXPORTS.length, 8);
  assert.equal(report.fixtureBytes, FIXTURE_RT_BYTES);
  assert.equal(report.fixtureSha256, FIXTURE_RT_SHA256);
  assert.equal(report.fixtureNonzeroQwords, FIXTURE_RT_NONZERO_QWORDS);
  assert.ok(report.negativeControlCount >= 9);
  assert.equal(report.mutantCount, ELF_DYN_MUTANTS.length);
  assert.ok(report.mutantCount >= 8);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});

test("KOTOBA-1048: reconstructed compiler-emitted ET_DYN fixture enforces strict W^X & real R_X86_64_RELATIVE relocs", () => {
  const hrn = readFileSync(join(NATIVE_DIR, "o1_elf_dyn_linker_harness.kotoba"), "utf8");
  const { buffer, qwordCount } = reconstructStagedFixture(hrn);
  assert.equal(qwordCount, FIXTURE_RT_NONZERO_QWORDS);
  const elf = inspectFixtureElf64(buffer);
  assert.equal(elf.eType, 3);
  assert.equal(elf.eMachine, 62);
  assert.equal(elf.eEntry, 0x1000n);
  assert.equal(elf.hasTextrel, false);
  assert.equal(elf.relaEnt, 24n);
  assert.deepEqual(
    elf.loadSegments.map((s) => s.pFlags),
    [5, 4, 6],
  );
  // Real .bss zero-init tail: p_memsz > p_filesz in writable LOAD[2].
  assert.ok(elf.loadSegments[2].pMemsz > elf.loadSegments[2].pFilesz);
  assert.deepEqual(elf.relaEntries, [
    { rOffset: 0x3000n, rType: 8, rAddend: 0x2000n },
    { rOffset: 0x3008n, rType: 8, rAddend: 0x1090n },
  ]);
  assert.equal(EXPECTED_RELOC_BASE + elf.eEntry, EXPECTED_RELOC_ENTRY);
  assert.equal(EXPECTED_RELOC_BASE + elf.relaEntries[0].rAddend, EXPECTED_RELOC_MSG);
  assert.equal(EXPECTED_RELOC_BASE + elf.relaEntries[1].rAddend, EXPECTED_RELOC_FN);
});

test("KOTOBA-1048: FNV-1a vectors, negative control set, and expected KVM OK marker are consistent", () => {
  assert.equal(fnv1aI64(FIXTURE_MSG), FIXTURE_MSG_FNV1A_I64);
  assert.notEqual(fnv1aI64("AIUEOS_DYN_MSG?"), FIXTURE_MSG_FNV1A_I64);
  assert.equal(fnv1aI64("g_msg_ptr"), FIXTURE_SYM_G_MSG_PTR_FNV1A_I64);
  assert.ok(NEGATIVE_CONTROLS.length >= 16);
  assert.ok(EXPECTED_OK_LINE.includes(`base=${EXPECTED_RELOC_BASE}`));
  assert.ok(EXPECTED_OK_LINE.includes(`fn=${EXPECTED_RELOC_FN}`));
  assert.ok(EXPECTED_OK_LINE.includes(`msg=${EXPECTED_RELOC_MSG}`));
  assert.ok(EXPECTED_OK_LINE.includes(`csum=${FIXTURE_MSG_FNV1A_I64}`));
  assert.ok(EXPECTED_OK_LINE.includes("checks=29"));
});
