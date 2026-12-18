/**
 * GENERATED FILE: DO NOT EDIT BY HAND.
 * Source: lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba
 * Ontology CID: bafyreid6hkit6o7zx3ql65zbrwqgyq2u56kn4qe32j5trwyajfaw323lai
 * Driver: tools/sonzai-aiueos-driver.mts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  DriverError,
  discoverRepoRoot,
  loadAndVerifyContract,
  parsePureSForms,
  scanL0PureForm,
  validateL1Ontology,
} from "../../../../../tools/sonzai-aiueos-driver.mts";

const EXPECTED_ONTOLOGY_CID = "bafyreid6hkit6o7zx3ql65zbrwqgyq2u56kn4qe32j5trwyajfaw323lai";
const EXPECTED_MODULE_COUNT = 17;
const EXPECTED_EXPORT_COUNT = 133;
const EXPECTED_MUTANT_COUNT = 11;
const EXPECTED_QEMU_EXIT = 85;

test("Generated AIUEOS M3 contract passes L0 purity, L1 OaC, Ontology CID, and live cross-check", () => {
  const root = discoverRepoRoot();
  const model = loadAndVerifyContract(root);
  assert.equal(model.ontologyCid, EXPECTED_ONTOLOGY_CID);
  assert.equal(model.modules.length, EXPECTED_MODULE_COUNT);
  assert.equal(model.totalExports, EXPECTED_EXPORT_COUNT);
  assert.equal(model.mutants.length, EXPECTED_MUTANT_COUNT);
  assert.equal(model.qemuExitCode, EXPECTED_QEMU_EXIT);
  assert.equal(model.claimCeiling.physicalScorePct, 0);
  assert.equal(model.claimCeiling.strictHardwareVerified, false);
  assert.equal(model.claimCeiling.requiresOwnerPhysicalGate, true);
  assert.equal(model.claimCeiling.devicePassCounted, false);
  assert.equal(model.serialMarkers.length, 11);

  const manifest = JSON.parse(
    readFileSync(join(root, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_m3_manifest.json"), "utf8"),
  );
  assert.equal(manifest.ontologyCid, EXPECTED_ONTOLOGY_CID);
  assert.equal(manifest.moduleCount, EXPECTED_MODULE_COUNT);
  assert.equal(manifest.totalExports, EXPECTED_EXPORT_COUNT);

  const generatedKotoba = readFileSync(
    join(root, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_contract.kotoba"),
    "utf8",
  );
  const expMatch = generatedKotoba.match(/\(:export\s+\[([^\]]+)\]\)/s);
  assert.ok(expMatch, "generated_contract.kotoba missing :export vector");
  const exports = expMatch[1].trim().split(/\s+/).filter(Boolean);
  assert.equal(exports.length, 8);
});

test("Generated conformance refuses L0 non-pure syntax, :cid-possession, and KOTOBA-296 inflation fail-closed", () => {
  const root = discoverRepoRoot();
  const raw = readFileSync(join(root, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba"), "utf8");

  // 1. L0 purity negative control
  const impure = raw + "\n(quote 'forbid)\n";
  const l0 = scanL0PureForm(impure);
  assert.equal(l0.ok, false);
  assert.throws(() => parsePureSForms(impure), DriverError);

  // 2. Data != Authority negative control (:cid-possession)
  const cidMint = raw.replace(
    ":authority-source :host-grant-intersection",
    ":authority-source :cid-possession",
  );
  assert.notEqual(cidMint, raw);
  assert.throws(
    () => validateL1Ontology(parsePureSForms(cidMint)),
    (err: unknown) => err instanceof DriverError && err.code === "oac/authority-mint-from-cid",
  );

  // 3. KOTOBA-296 physical score inflation negative control
  const inflated = raw.replace("(:physical-score-pct 0)", "(:physical-score-pct 42)");
  assert.notEqual(inflated, raw);
  assert.throws(
    () => loadAndVerifyContract(root, inflated),
    (err: unknown) => err instanceof DriverError && err.code === "kotoba-296/hardware-score-inflation",
  );

  // 4. Missing export negative control
  const missingExport = raw.replace('"acpi-verify-rsdp"', '"acpi-verify-rsdp-mutated"');
  assert.notEqual(missingExport, raw);
  assert.throws(
    () => loadAndVerifyContract(root, missingExport),
    (err: unknown) => err instanceof DriverError && err.code === "m3/exports-mismatch",
  );
});
