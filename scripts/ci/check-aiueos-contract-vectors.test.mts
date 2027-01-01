import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BLOCKED_BY_COMPILER,
  CONTRACT_DRIFT_FROM_OBJECT,
  MISSING_EXTERNAL_FIXTURE,
  NOT_REPRODUCED_BYTE_DRIFT,
  NOT_STANDALONE_KERNEL_OBJECTS,
  PROVENANCE_PINNED_FUEL_FOLLOWUP,
  RING0_PRIVILEGED_OBJECTS,
  SYNTHETIC_OFFLINE_PROFILES,
  WIRED_CONTRACTS,
  WIRED_STANDALONE_OBJECTS,
  verifyContractVectors,
} from "./check-aiueos-contract-vectors.mts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OS_DIR = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");

const stageFixture = async (): Promise<string> => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "aiueos-vectors-test-"));
  await cp(path.join(OS_DIR, "contracts"), path.join(tmp, "contracts"), { recursive: true });
  await cp(path.join(OS_DIR, "kotoba"), path.join(tmp, "kotoba"), { recursive: true });
  await cp(path.join(OS_DIR, "ime"), path.join(tmp, "ime"), { recursive: true });
  await mkdir(path.join(tmp, "tests/fixtures"), { recursive: true });
  await cp(path.join(OS_DIR, "tests/fixtures/qwen35-kv-plan.bin"), path.join(tmp, "tests/fixtures/qwen35-kv-plan.bin"));
  return tmp;
};

describe("check-aiueos-contract-vectors (kotoba-lang/aiueos#406)", () => {
  it("executes all 150 Ring-3 reproduced kernel objects (including qwen35-matvec.o) plus 6 Ring-0 accounted (156/156) with zero errors", async () => {
    const receipt = await verifyContractVectors(OS_DIR);
    assert.equal(receipt.valid, true, receipt.errors.join("\n"));
    assert.equal(receipt.executedCount, WIRED_CONTRACTS.length);
    assert.equal(receipt.executedCount, 44);
    assert.equal(receipt.standaloneObjectsExecuted, WIRED_STANDALONE_OBJECTS.length);
    assert.equal(receipt.standaloneObjectsExecuted, 105);
    assert.equal(receipt.totalReproducedObjectsVerified, 150);
    assert.equal(receipt.ring0PrivilegedCount, RING0_PRIVILEGED_OBJECTS.length);
    assert.equal(receipt.ring0PrivilegedCount, 6);
    assert.equal(receipt.provenancePinnedObjectsExecuted, 1);
    assert.equal(receipt.totalObjectsVerified, 150);
    assert.equal(receipt.otherReproducedObjectsNotYetWired, 0);
    assert.ok(receipt.totalVectors >= 1407, `expected >= 1407 vectors, got ${receipt.totalVectors}`);
    assert.ok(receipt.totalSteps >= 1821, `expected >= 1821 steps, got ${receipt.totalSteps}`);
    assert.ok(receipt.totalMemoryAssertions >= 932, `expected >= 932 memory assertions, got ${receipt.totalMemoryAssertions}`);
    assert.deepEqual(receipt.errors, []);
    assert.equal(CONTRACT_DRIFT_FROM_OBJECT.length, 0);
    assert.equal(BLOCKED_BY_COMPILER.length, 3);
    assert.equal(PROVENANCE_PINNED_FUEL_FOLLOWUP.length, 0);
    assert.equal(NOT_REPRODUCED_BYTE_DRIFT.length, 3);
    assert.equal(MISSING_EXTERNAL_FIXTURE.length, 0);
    assert.equal(SYNTHETIC_OFFLINE_PROFILES.length, 2);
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
      const needle = "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7";
      const replacement = "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff6";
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

  it("fails closed when an object is removed from native-reproduction.json reproduced map", async () => {
    const tmp = await stageFixture();
    try {
      const reproPath = path.join(tmp, "kotoba/native-reproduction.json");
      const repro = JSON.parse(await readFile(reproPath, "utf8")) as { reproduced: Record<string, unknown> };
      assert.ok(repro.reproduced["qwen35-rope.o"]);
      delete repro.reproduced["qwen35-rope.o"];
      await writeFile(reproPath, JSON.stringify(repro, null, 1), "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-rope.o: missing from native-reproduction.json reproduced")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when a contract minimum-vectors floor is violated", async () => {
    const tmp = await stageFixture();
    try {
      const target = path.join(tmp, "contracts/aes128-gcm-selftest-v1.edn");
      const text = await readFile(target, "utf8");
      const mutated = text.replace(":minimum-vectors 2", ":minimum-vectors 99");
      assert.notEqual(mutated, text);
      await writeFile(target, mutated, "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("aes128-gcm-selftest-v1.edn: vectors 2 < floor 99")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when a declared reachable reason is never observed", async () => {
    const tmp = await stageFixture();
    try {
      const target = path.join(tmp, "contracts/qwen35-activation-v1.edn");
      const text = await readFile(target, "utf8");
      const needle = "  {:name :null-a, :mode 0, :count 8, :a-base-override 0, :expected -1}\n";
      assert.ok(text.includes(needle));
      await writeFile(target, text.replace(needle, ""), "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-activation-v1.edn: reason -1 declared but never observed")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when the pinned IME dictionary SHA-256 is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const dictPath = path.join(tmp, "ime/aiueos-kanji.dic");
      const buf = Buffer.from(await readFile(dictPath));
      buf[0] ^= 0x01;
      await writeFile(dictPath, buf);
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("aiueos-kanji.dic") && e.includes("sha256")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when the pinned Qwen3.8 KV workspace fixture SHA-256 is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const planPath = path.join(tmp, "tests/fixtures/qwen35-kv-plan.bin");
      const buf = Buffer.from(await readFile(planPath));
      buf[0] ^= 0x01;
      await writeFile(planPath, buf);
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-kv-plan.bin") && e.includes("sha256")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when qwen35-matvec.o SHA-256 pin is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const objPath = path.join(tmp, "kotoba/qwen35-matvec.o");
      const buf = Buffer.from(await readFile(objPath));
      buf[0] ^= 0x01;
      await writeFile(objPath, buf);
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-matvec.o: sha256")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when qwen35-matvec.o.provenance.edn fuel pin is tampered", async () => {
    const tmp = await stageFixture();
    try {
      const provPath = path.join(tmp, "kotoba/qwen35-matvec.o.provenance.edn");
      const text = await readFile(provPath, "utf8");
      const mutated = text.replace("--fuel 16777216", "--fuel 4194304");
      assert.notEqual(mutated, text);
      await writeFile(provPath, mutated, "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-matvec.o.provenance.edn") && e.includes("16777216")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when qwen35-matvec.o is removed from native-reproduction.json reproduced map", async () => {
    const tmp = await stageFixture();
    try {
      const reproPath = path.join(tmp, "kotoba/native-reproduction.json");
      const repro = JSON.parse(await readFile(reproPath, "utf8")) as { reproduced: Record<string, unknown> };
      assert.ok(repro.reproduced["qwen35-matvec.o"]);
      delete repro.reproduced["qwen35-matvec.o"];
      await writeFile(reproPath, JSON.stringify(repro, null, 1), "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("qwen35-matvec.o: missing from native-reproduction.json reproduced")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails closed when a Ring-0-only accounted object is removed from native-reproduction.json", async () => {
    const tmp = await stageFixture();
    try {
      const reproPath = path.join(tmp, "kotoba/native-reproduction.json");
      const repro = JSON.parse(await readFile(reproPath, "utf8")) as { reproduced: Record<string, unknown> };
      assert.ok(repro.reproduced["apic.o"]);
      delete repro.reproduced["apic.o"];
      await writeFile(reproPath, JSON.stringify(repro, null, 1), "utf8");
      const receipt = await verifyContractVectors(tmp);
      assert.equal(receipt.valid, false);
      assert.ok(receipt.errors.some((e) => e.includes("apic.o: missing from native-reproduction.json reproduced")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
