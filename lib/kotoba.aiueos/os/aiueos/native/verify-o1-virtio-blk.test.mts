import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  DISK_FNV0_I64,
  DISK_FNV7_I64,
  DISK_MAGIC_U64,
  DISK_SECTOR_BYTES,
  DISK_SECTOR_COUNT,
  DISK_WORD1_SECTOR0,
  DRIVER_EXPORTS,
  EXPECTED_OK_PREFIX,
  VIRTIO_BLK_MUTANTS,
  auditVirtioBlkSources,
  fnv1aI64,
  makeDiskImage,
  makeSector,
} from "./verify-o1-virtio-blk.mts";

test("KOTOBA-1048: pure-Kotoba virtio-blk driver & harness pass static/ADR-0400/mutant audit", () => {
  const report = auditVirtioBlkSources();
  assert.deepEqual(report.errors, []);
  assert.equal(report.mutantCount, VIRTIO_BLK_MUTANTS.length);
  assert.ok(report.mutantCount >= 6);
  assert.equal(DRIVER_EXPORTS.length, 7);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
});

test("KOTOBA-1048: deterministic raw disk image matches harness magic and FNV-1a vectors", () => {
  const disk = makeDiskImage();
  assert.equal(disk.length, DISK_SECTOR_COUNT * DISK_SECTOR_BYTES);
  const s0 = makeSector(0);
  const s7 = makeSector(7);
  assert.equal(s0.readBigUInt64LE(0), DISK_MAGIC_U64);
  assert.equal(s0.readBigUInt64LE(8), DISK_WORD1_SECTOR0);
  assert.equal(fnv1aI64(s0), DISK_FNV0_I64);
  assert.equal(fnv1aI64(s7), DISK_FNV7_I64);

  // Flipping one bit must change FNV-1a digest.
  const corrupted = Buffer.from(s0);
  corrupted[100] ^= 1;
  assert.notEqual(fnv1aI64(corrupted), DISK_FNV0_I64);
  assert.ok(EXPECTED_OK_PREFIX.includes(`fnv0=${DISK_FNV0_I64}`));
  assert.ok(EXPECTED_OK_PREFIX.includes(`fnv7=${DISK_FNV7_I64}`));
});
