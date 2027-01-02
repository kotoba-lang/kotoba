import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  EXPECTED_FAIL_QEXIT,
  EXPECTED_OK_PREFIX,
  EXPECTED_OK_QEXIT,
  FAT32_EXPORTS,
  FAT32_MUTANTS,
  FAT32_NEGATIVE_CONTROLS,
  HELLO_FNV_I64,
  HELLO_LEN,
  HELLO_SFN,
  HELLO_SFN_HI,
  HELLO_SFN_LO,
  HELLO_SHA256,
  OUT_FNV_I64,
  OUT_LEN,
  OUT_SFN,
  OUT_SFN_HI,
  OUT_SFN_LO,
  OUT_SHA256,
  auditVirtioBlkFat32Sources,
  fnv1aI64,
  makeHelloBytes,
  makeOutBytes,
  packSfn,
  sha256Hex,
} from "./verify-o1-virtio-blk-fat32.mts";

test("KOTOBA-1048: pure-Kotoba FAT32 module & virtio-blk harness pass static/Dual-ISA/mutant audit", () => {
  const report = auditVirtioBlkFat32Sources();
  assert.deepEqual(report.errors, []);
  assert.equal(report.exportCount, FAT32_EXPORTS.length);
  assert.ok(report.exportCount <= 8);
  assert.ok(report.harnessExternCount <= 16);
  assert.ok(report.negativeControlCount >= 7);
  assert.equal(report.negativeControlCount, FAT32_NEGATIVE_CONTROLS.length);
  assert.ok(report.mutantCount >= 8);
  assert.equal(report.mutantCount, FAT32_MUTANTS.length);
  assert.equal(EXPECTED_OK_QEXIT, 85);
  assert.equal(EXPECTED_FAIL_QEXIT, 87);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});

test("KOTOBA-1048: deterministic multi-cluster HELLO.TXT and OUT.TXT payloads match FNV-1a and SHA-256", () => {
  const hello = makeHelloBytes();
  assert.equal(hello.length, HELLO_LEN);
  assert.ok(hello.length > 1024, "HELLO.TXT must span > 2 clusters at 512 B/cluster");
  assert.equal(fnv1aI64(hello), HELLO_FNV_I64);
  assert.equal(sha256Hex(hello), HELLO_SHA256);

  const out = makeOutBytes();
  assert.equal(out.length, OUT_LEN);
  assert.ok(out.length > 512, "OUT.TXT must span > 1 cluster at 512 B/cluster");
  assert.equal(fnv1aI64(out), OUT_FNV_I64);
  assert.equal(sha256Hex(out), OUT_SHA256);
  assert.notEqual(HELLO_SHA256, OUT_SHA256);

  const hFlipped = Buffer.from(hello);
  hFlipped[600] ^= 1;
  assert.notEqual(fnv1aI64(hFlipped), HELLO_FNV_I64);
  assert.notEqual(sha256Hex(hFlipped), HELLO_SHA256);

  const oFlipped = Buffer.from(out);
  oFlipped[OUT_LEN - 1] ^= 1;
  assert.notEqual(fnv1aI64(oFlipped), OUT_FNV_I64);
  assert.notEqual(sha256Hex(oFlipped), OUT_SHA256);

  assert.deepEqual(packSfn(HELLO_SFN), { lo: HELLO_SFN_LO, hi: HELLO_SFN_HI });
  assert.deepEqual(packSfn(OUT_SFN), { lo: OUT_SFN_LO, hi: OUT_SFN_HI });
  assert.ok(EXPECTED_OK_PREFIX.includes(`h=${HELLO_FNV_I64}`));
  assert.ok(EXPECTED_OK_PREFIX.includes(`out=${OUT_FNV_I64}`));
  assert.ok(EXPECTED_OK_PREFIX.includes("fl=1"));
});

test("KOTOBA-1048: required negative controls and mutants are distinct and complete", () => {
  const negNames = new Set(FAT32_NEGATIVE_CONTROLS.map((n) => n.name));
  assert.equal(negNames.size, FAT32_NEGATIVE_CONTROLS.length);
  for (const required of [
    "no-disk",
    "corrupt-boot-sig",
    "non-pow2-spc",
    "bpb-exceeds-capacity",
    "missing-hello",
    "fat-chain-cycle",
    "readonly-disk",
    "invalid-cluster",
  ]) {
    assert.ok(negNames.has(required), `missing negative control ${required}`);
  }

  const mutNames = new Set(FAT32_MUTANTS.map((m) => m.name));
  assert.equal(mutNames.size, FAT32_MUTANTS.length);
  for (const required of [
    "drop-boot-sig-check",
    "drop-spc-pow2-check",
    "drop-cap-bounds-check",
    "drop-cluster-min2-check",
    "drop-fat-cycle-guard",
    "skip-flush-after-write",
    "corrupt-dir-size-update",
    "skip-fat2-mirror",
  ]) {
    assert.ok(mutNames.has(required), `missing mutant ${required}`);
  }
});
