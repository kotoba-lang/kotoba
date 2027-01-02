import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  MODULE_SPECS,
  NATIVE_DRIVER_ADMIT_MUTANTS,
  ORACLE_C_FILES,
  auditNativeDriversAdmit,
} from "./verify-o1-native-drivers-admit.mts";

test("KOTOBA-1048: pure-Kotoba Dual-ISA native-drivers admission modules pass static/ABI/mutant audit", () => {
  const report = auditNativeDriversAdmit();
  assert.deepEqual(report.errors, []);
  assert.equal(Object.keys(report.modules).length, MODULE_SPECS.length);
  assert.equal(report.oracleFilesPresent, ORACLE_C_FILES.length);
  assert.equal(report.mutantCount, NATIVE_DRIVER_ADMIT_MUTANTS.length);
  assert.ok(report.mutantCount >= 6);
  for (const spec of MODULE_SPECS) {
    assert.ok(spec.exports.length <= 8, `${spec.name} exceeds 8-export ABI ceiling`);
  }
});

test("KOTOBA-1048: enforces KOTOBA-296 zero score inflation claim ceiling", () => {
  assert.equal(CLAIM_CEILING.scope, "host-vm-pure-kotoba-admission-and-queue-plan");
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});
