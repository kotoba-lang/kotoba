import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CEILING,
  DRIVER_EXPORTS,
  EXPECTED_FB_FNV1A_I64,
  EXPECTED_OK_LINE,
  EXPECTED_PPM_SHA256,
  EXPECTED_RGB_SHA256,
  FB_BYTES,
  FB_HEIGHT,
  FB_WIDTH,
  VIRTIO_GPU_MUTANTS,
  VIRTIO_GPU_PCI_ID,
  VIRTIO_GPU_PCI_ID_DEC,
  auditVirtioGpuSources,
  buildExpectedFrame,
  verifyPpmFrame,
} from "./verify-o1-virtio-gpu.mts";

test("KOTOBA-1048: pure-Kotoba virtio-gpu driver & harness pass static/ADR-0400/mutant audit", () => {
  const report = auditVirtioGpuSources();
  assert.deepEqual(report.errors, []);
  assert.equal(report.mutantCount, VIRTIO_GPU_MUTANTS.length);
  assert.ok(report.mutantCount >= 8);
  assert.equal(DRIVER_EXPORTS.length, 8);
  assert.equal(VIRTIO_GPU_PCI_ID, VIRTIO_GPU_PCI_ID_DEC);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
});

test("KOTOBA-1048: expected 128x128 BGRA framebuffer, PPM verifier, and quadrant rejection", () => {
  const frame = buildExpectedFrame();
  assert.equal(frame.width, FB_WIDTH);
  assert.equal(frame.height, FB_HEIGHT);
  assert.equal(frame.bgra.length, FB_BYTES);
  assert.equal(frame.fnv1aI64, EXPECTED_FB_FNV1A_I64);
  assert.equal(frame.rgbSha256, EXPECTED_RGB_SHA256);
  assert.equal(frame.ppmSha256, EXPECTED_PPM_SHA256);
  assert.ok(EXPECTED_OK_LINE.includes(`fnv=${EXPECTED_FB_FNV1A_I64}`));

  const ok = verifyPpmFrame(frame.ppm, frame);
  assert.equal(ok.ok, true);
  assert.equal(ok.exactMismatches, 0);
  assert.deepEqual(ok.samples.topLeft, [255, 0, 0]);
  assert.deepEqual(ok.samples.topRight, [0, 255, 0]);
  assert.deepEqual(ok.samples.bottomLeft, [0, 0, 255]);
  assert.deepEqual(ok.samples.bottomRight, [255, 255, 0]);
  assert.deepEqual(ok.samples.center, [255, 255, 255]);

  // Corrupt one pixel (simulating corrupt-pixel-pattern or blank frame) -> must fail.
  const bad = Buffer.from(frame.ppm);
  const headerEnd = bad.indexOf(0x0a, bad.indexOf(0x0a, bad.indexOf(0x0a) + 1) + 1) + 1;
  bad[headerEnd] = 0; // top-left red -> black
  const failed = verifyPpmFrame(bad, frame);
  assert.equal(failed.ok, false);
  assert.equal(failed.exactMismatches, 1);
  assert.ok(failed.errors.length > 0);
});
