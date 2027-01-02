import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKOFF_BASE_MS,
  BACKOFF_FACTOR,
  BACKOFF_MAX_MS,
  CLAIM_CEILING,
  GAD_VERIFICATION_DIGESTS,
  HEARTBEAT_MS,
  POLL_SCHED_EXPORTS,
  POLL_SCHED_MUTANTS,
  SCHED_STRUCT_BYTES,
  SMP_SELFTEST_MAGIC,
  auditPollSchedulerSource,
} from "./verify-o1-device-poll-scheduler.mts";

test("KOTOBA-1048: pure-Kotoba device poll scheduler & SMP logic pass static/purity/mutant audit", () => {
  const report = auditPollSchedulerSource();
  assert.deepEqual(report.errors, []);
  assert.equal(report.exportCount, 8);
  assert.equal(POLL_SCHED_EXPORTS.length, 8);
  assert.equal(report.mutantCount, POLL_SCHED_MUTANTS.length);
  assert.ok(report.mutantCount >= 6);
  assert.equal(HEARTBEAT_MS, 60000);
  assert.equal(BACKOFF_BASE_MS, 5000);
  assert.equal(BACKOFF_MAX_MS, 120000);
  assert.equal(BACKOFF_FACTOR, 2);
  assert.equal(SCHED_STRUCT_BYTES, 48);
  assert.equal(SMP_SELFTEST_MAGIC, 0x41505545534d5032n);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(GAD_VERIFICATION_DIGESTS.diffParityFails, 0);
  assert.ok(GAD_VERIFICATION_DIGESTS.mutantsKilled >= 6);
});
