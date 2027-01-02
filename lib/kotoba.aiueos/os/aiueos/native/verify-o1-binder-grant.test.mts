import assert from "node:assert/strict";
import test from "node:test";
import {
  BC_ACQUIRE,
  BC_DEAD_BINDER_DONE,
  BC_RELEASE,
  BC_REPLY,
  BC_TRANSACTION,
  BINDER_GRANT_EXPORTS,
  BINDER_GRANT_MUTANTS,
  BINDER_TYPE_BINDER,
  BINDER_TYPE_FD,
  BINDER_TYPE_HANDLE,
  BR_REPLY,
  BR_TRANSACTION,
  CLAIM_CEILING,
  GAD_VERIFICATION_DIGESTS,
  PINNED_AMU_COMMIT,
  auditBinderGrantSource,
  runReferenceSuite,
} from "./verify-o1-binder-grant.mts";

test("KOTOBA-1049: pure-Kotoba Binder wire/ashmem/grant 5-way engine passes static, purity, reference & mutant audit", () => {
  const report = auditBinderGrantSource();
  assert.deepEqual(report.errors, []);
  assert.equal(report.exportCount, 8);
  assert.equal(BINDER_GRANT_EXPORTS.length, 8);
  assert.ok(report.mutantCount >= 8);
  assert.equal(BINDER_GRANT_MUTANTS.length, 8);
  assert.equal(BINDER_TYPE_BINDER, 0x73622a85);
  assert.equal(BINDER_TYPE_HANDLE, 0x73682a85);
  assert.equal(BINDER_TYPE_FD, 0x66642a85);
  assert.equal(BC_TRANSACTION, 0x40406300);
  assert.equal(BC_REPLY, 0x40406301);
  assert.equal(BC_ACQUIRE, 0x40046305);
  assert.equal(BC_RELEASE, 0x40046306);
  assert.equal(BC_DEAD_BINDER_DONE, 0x40086310);
  assert.equal(BR_TRANSACTION, 0x80407202);
  assert.equal(BR_REPLY, 0x80407203);
  assert.equal(PINNED_AMU_COMMIT, "4ca9a625ac38b53ef312ce60d9d8c11c724257a6");
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
  assert.ok(report.referenceSuite.negativeControls.length >= 10);
  assert.equal(report.sourceSha256, GAD_VERIFICATION_DIGESTS.sourceSha256);
  assert.equal(GAD_VERIFICATION_DIGESTS.x86_64ObjectBytes, 119807);
  assert.equal(GAD_VERIFICATION_DIGESTS.aarch64ObjectBytes, 88982);
  assert.equal(GAD_VERIFICATION_DIGESTS.liveRpcChecks, 65);
  assert.equal(GAD_VERIFICATION_DIGESTS.liveRpcFails, 0);
  assert.equal(GAD_VERIFICATION_DIGESTS.mutantsKilled, 8);
  assert.ok(GAD_VERIFICATION_DIGESTS.negativeControlsPassed >= 10);
});

test("KOTOBA-1049: reference model passes all multi-process RPC scenarios and >= 10 negative controls", () => {
  const ref = runReferenceSuite();
  assert.deepEqual(ref.errors, []);
  assert.ok(ref.liveRpcChecks >= 35);
  assert.ok(ref.negativeControls.length >= 10);
});
