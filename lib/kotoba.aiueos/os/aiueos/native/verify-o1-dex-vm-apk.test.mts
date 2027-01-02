import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  DEX_VM_APK_EXPORTS,
  DEX_VM_APK_MUTANTS,
  ERR,
  VM_ARR_HANDLE,
  adler32Ref,
  auditDexVmApkSource,
  buildApkZip,
  buildDexBinary,
  buildSampleMethods,
  crc32Ref,
  runDalvikOracle,
} from "./verify-o1-dex-vm-apk.mts";

test("KOTOBA-1050: pure-Kotoba DEX VM & APK reader passes static, Dual-ISA & mutant-anchor audit", () => {
  const report = auditDexVmApkSource();
  assert.deepEqual(report.errors, []);
  assert.equal(report.exportCount, 8);
  assert.equal(DEX_VM_APK_EXPORTS.length, 8);
  assert.ok(report.mutantCount >= 8);
  assert.equal(report.mutantCount, DEX_VM_APK_MUTANTS.length);
  assert.ok(report.oracleTestsPassed >= 5);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});

test("KOTOBA-1050: DEX 035/039 builder & Dalvik oracle match expected results and traps", () => {
  const methods = buildSampleMethods();
  const dex35 = buildDexBinary(methods, 35);
  const dex39 = buildDexBinary(methods, 39);
  assert.equal(dex35.bytes.subarray(0, 8).toString("ascii"), "dex\n035\0");
  assert.equal(dex39.bytes.subarray(0, 8).toString("ascii"), "dex\n039\0");
  assert.equal(dex35.bytes.readUInt32LE(32), dex35.bytes.length);
  assert.equal(dex35.bytes.readUInt32LE(40), 0x12345678);
  assert.equal(dex35.bytes.readUInt32LE(8), adler32Ref(dex35.bytes, 12));

  const fib = methods.find((m) => m.name === "fib")!;
  assert.equal(runDalvikOracle(fib.insns, fib.regs, fib.ins, [0], [], 100).value, 0);
  assert.equal(runDalvikOracle(fib.insns, fib.regs, fib.ins, [1], [], 100).value, 1);
  assert.equal(runDalvikOracle(fib.insns, fib.regs, fib.ins, [10], [], 1000).value, 55);
  assert.equal(runDalvikOracle(fib.insns, fib.regs, fib.ins, [20], [], 10000).value, 6765);

  const divZ = methods.find((m) => m.name === "divZero")!;
  assert.equal(runDalvikOracle(divZ.insns, divZ.regs, divZ.ins, [], [], 100).status, ERR.VM_DIV_ZERO);

  const loop = methods.find((m) => m.name === "infLoop")!;
  assert.equal(runDalvikOracle(loop.insns, loop.regs, loop.ins, [], [], 50).status, ERR.VM_FUEL);

  const arr = [10, 20, 30, 40, -5];
  const arrSum = methods.find((m) => m.name === "arrSum")!;
  const res = runDalvikOracle(arrSum.insns, arrSum.regs, arrSum.ins, [VM_ARR_HANDLE], arr, 1000);
  assert.equal(res.status, 1);
  assert.equal(res.value, 95);
  assert.deepEqual(arr, [11, 21, 31, 41, -4]);
});

test("KOTOBA-1050: APK/ZIP builder emits valid EOCD, CD, LFH, CRC-32 & APK Sig Block 42", () => {
  const payload = Buffer.from("AIUEOS_CLASSES_DEX");
  const apk = buildApkZip([{ name: "classes.dex", data: payload }], { withApkSigBlock: true });
  assert.equal(apk.bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(apk.bytes.readUInt32LE(apk.cdOff), 0x02014b50);
  assert.equal(apk.bytes.readUInt32LE(apk.eocdOff), 0x06054b50);
  assert.equal(apk.bytes.subarray(apk.cdOff - 16, apk.cdOff).toString("ascii"), "APK Sig Block 42");
  assert.equal(crc32Ref(payload), apk.bytes.readUInt32LE(14));
});
