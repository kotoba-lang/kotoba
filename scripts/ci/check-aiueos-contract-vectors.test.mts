import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BLOCKED_BY_COMPILER,
  NOT_STANDALONE_KERNEL_OBJECTS,
  WIRED_CONTRACTS,
  verifyContractVectors,
} from "./check-aiueos-contract-vectors.mts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OS_DIR = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");

const stageFixture = async (): Promise<string> => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "aiueos-vectors-test-"));
  await cp(path.join(OS_DIR, "contracts"), path.join(tmp, "contracts"), { recursive: true });
  await cp(path.join(OS_DIR, "kotoba"), path.join(tmp, "kotoba"), { recursive: true });
  return tmp;
};

describe("check-aiueos-contract-vectors (kotoba-lang/aiueos#406)", () => {
  it("executes all 7 reproduced kernel objects against their contract vectors with zero errors", async () => {
    const receipt = await verifyContractVectors(OS_DIR);
    assert.equal(receipt.valid, true, receipt.errors.join("\n"));
    assert.equal(receipt.executedCount, WIRED_CONTRACTS.length);
    assert.equal(receipt.executedCount, 7);
    assert.equal(receipt.totalVectors, 100);
    assert.equal(receipt.totalSteps, 129);
    assert.equal(receipt.totalMemoryAssertions, 65);
    assert.deepEqual(receipt.errors, []);
    assert.equal(BLOCKED_BY_COMPILER.length, 3);
    assert.equal(NOT_STANDALONE_KERNEL_OBJECTS.length, 3);
  });

  it("fails closed when an expected return code is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const target = path.join(tmp, "contracts/sha256-region-v1.edn");
      const text = await readFile(target, "utf8");
      const mutated = text.replace(
        ":name :st-len-below-512\n   :message-bytes 0 :st-len 511\n   :expected 1",
        ":name :st-len-below-512\n   :message-bytes 0 :st-len 511\n   :expected 9",
      );
      assert.notEqual(mutated, text);
      await writeFile(target, mutated, "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("sha256-region-v1.edn:st-len-below-512: expected rc=9, got 1")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when an expected memory digest byte is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const target = path.join(tmp, "contracts/hkdf-sha256-v1.edn");
      const text = await readFile(target, "utf8");
      const needle = 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7';
      const replacement = 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff6';
      assert.ok(text.includes(needle));
      await writeFile(target, text.replace(needle, replacement), "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("hkdf-sha256-v1.edn:rfc4231-test-case-1:out: memory mismatch")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when a reproduced object file is missing", async () => {
    const tmp = await stageFixture();
    try {
      await unlink(path.join(tmp, "kotoba/sha256-region.o"));
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("sha256-region.o: missing object file")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
