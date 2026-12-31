// Live AVB 2.0 verified-boot & A/B slot rollback verification on gad KVM (os-avb2-ab-kvm, Dijkstra #4).
// Uses pinned Amu (scripts/native-ci-inputs.json) via AIUEOS_AMU_SOURCE or _native/amu.
//
// Run: AIUEOS_AMU_SOURCE=/path/to/amu node --test --test-concurrency=1 tools/aiueos-avb2-ab-kvm.test.mts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AVB_RSA_REL,
  BOOTCTRL_OFFSET,
  FIXTURE_PATH,
  crc32,
  expectedAvbRsaSource,
  readPartitions,
} from "../lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3-avb-fixture.mts";
import {
  M3_MODULES,
  buildAndBootGad,
  compileAllBaselineObjects,
  compileHarnessObjects,
  discoverLinkDir,
  discoverRepoRoot,
} from "../lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PINS_PATH = path.join(ROOT, "scripts/native-ci-inputs.json");

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function resolvePinnedCompiler(): string {
  const pins = JSON.parse(readFileSync(PINS_PATH, "utf8")) as {
    amu: { files: Record<string, { bytes: number; sha256: string }> };
  };
  const amuRoot = process.env.AIUEOS_AMU_SOURCE || path.join(ROOT, "_native/amu");
  const rel = "seed/bootstrap/aarch64-macos/amu-full-root.macho";
  const compilerPath = path.join(amuRoot, rel);
  assert.ok(existsSync(compilerPath), `Pinned Amu compiler missing at ${compilerPath}`);
  const actual = readFileSync(compilerPath);
  assert.equal(actual.length, pins.amu.files[rel].bytes);
  assert.equal(sha256(actual), pins.amu.files[rel].sha256);
  return compilerPath;
}

describe("os-avb2-ab-kvm live AVB 2.0 verified boot & A/B rollback on gad KVM", () => {
  it("keeps avb2-ab-disk.img pinned and o1_avb_rsa2048.kotoba synced to testkey_rsa2048", () => {
    const disk = readFileSync(FIXTURE_PATH);
    assert.equal(disk.length, 53248);
    assert.equal(sha256(disk), "91184445e283371373cbd9233dc56f0ab3e182e88307dd91f4931c5d5e3a83c8");
    const rsa = readFileSync(path.join(ROOT, AVB_RSA_REL), "utf8");
    assert.equal(rsa, expectedAvbRsaSource(ROOT));
    const parts = readPartitions(disk);
    assert.deepEqual(
      parts.map((p) => p.name),
      ["misc", "vbmeta_a", "boot_a", "vbmeta_b", "boot_b", "vbmeta_x"],
    );
  });

  it("boots positive disk (exit=85) and refuses all 6 tampered/missing disk negative controls (exit=87) on gad KVM", () => {
    const compilerPath = resolvePinnedCompiler();
    const linkDir = discoverLinkDir();
    const repoRoot = discoverRepoRoot(linkDir);
    const ssdTmp = "/Volumes/Extreme SSD/261201-development/tmp";
    const tmp = mkdtempSync(path.join(existsSync(ssdTmp) ? ssdTmp : os.tmpdir(), "avb2-kvm-"));
    try {
      const baseline = compileAllBaselineObjects({
        amuBin: compilerPath,
        repoRoot,
        scopeDir: path.join(tmp, "base"),
        fuel: 4194304,
      });
      const harness = compileHarnessObjects({
        amuBin: compilerPath,
        repoRoot,
        linkDir,
        scopeDir: path.join(tmp, "harness"),
        fuel: 4194304,
      });
      const objPaths = M3_MODULES.map((m) => baseline.objPathsByName.get(m.name)!);

      // 1. Positive unmodified disk -> exit=85, AIUEOS_M3_AVB2_AB_OK, aiueos_m3_bss_end <= 0x400000.
      const pos = buildAndBootGad(
        linkDir,
        objPaths,
        baseline.symbolAudit.totalKotobaTextBytes,
        path.join(tmp, "run-pos"),
        "none",
        60,
        "gad",
        harness,
        true,
        FIXTURE_PATH,
      );
      assert.equal(pos.passed, true, `Positive AVB2 boot failed: ${pos.failureReason}\n${pos.serialLog}`);
      assert.equal(pos.qemuExitCode, 85);
      assert.ok(pos.serialLog.includes("AIUEOS_M3_AVB2_AB_OK"));

      const origDisk = readFileSync(FIXTURE_PATH);
      const parts = Object.fromEntries(readPartitions(origDisk).map((p) => [p.name, p]));

      const cases: Array<{ name: string; disk: Buffer | null; wantCode: string }> = [
        {
          name: "corrupt-vbmeta-a-sig",
          disk: (() => {
            const d = Buffer.from(origDisk);
            const sigOff = parts.vbmeta_a.offset + 256 + Number(d.readBigUInt64BE(parts.vbmeta_a.offset + 48));
            d[sigOff + 10] ^= 0x01;
            return d;
          })(),
          wantCode: "avb.slot_a got=-1438 ",
        },
        {
          name: "corrupt-boot-a-byte",
          disk: (() => {
            const d = Buffer.from(origDisk);
            d[parts.boot_a.offset + 123] ^= 0x01;
            return d;
          })(),
          wantCode: "avb.slot_a got=-1440 ",
        },
        {
          name: "corrupt-vbmeta-a-flags-disabled",
          disk: (() => {
            const d = Buffer.from(origDisk);
            const vbOff = parts.vbmeta_a.offset;
            d.writeUInt32BE(2, vbOff + 120); // AVB_VBMETA_IMAGE_FLAGS_VERIFICATION_DISABLED
            // Recompute auth hash so only the flags gate trips (not -1437 hash mismatch).
            const authSz = Number(d.readBigUInt64BE(vbOff + 12));
            const auxSz = Number(d.readBigUInt64BE(vbOff + 20));
            const hOff = Number(d.readBigUInt64BE(vbOff + 32));
            const h = createHash("sha256")
              .update(d.subarray(vbOff, vbOff + 256))
              .update(d.subarray(vbOff + 256 + authSz, vbOff + 256 + authSz + auxSz))
              .digest();
            h.copy(d, vbOff + 256 + hOff);
            return d;
          })(),
          wantCode: "avb.slot_a got=-1434 ",
        },
        {
          name: "corrupt-vbmeta-a-auth-hash",
          disk: (() => {
            const d = Buffer.from(origDisk);
            const vbOff = parts.vbmeta_a.offset;
            const hOff = Number(d.readBigUInt64BE(vbOff + 32));
            d[vbOff + 256 + hOff] ^= 0x01;
            return d;
          })(),
          wantCode: "avb.slot_a got=-1437 ",
        },
        {
          name: "corrupt-misc-crc32",
          disk: (() => {
            const d = Buffer.from(origDisk);
            const bcOff = parts.misc.offset + BOOTCTRL_OFFSET;
            d[bcOff + 14] ^= 0x01; // flip slot B byte without updating CRC-32
            assert.notEqual(crc32(d.subarray(bcOff, bcOff + 28)), d.readUInt32LE(bcOff + 28));
            return d;
          })(),
          wantCode: "avb.disk got=-1423 ",
        },
        {
          name: "missing-disk",
          disk: null,
          wantCode: "avb.disk got=-1420 ",
        },
      ];

      for (const tc of cases) {
        let diskPath: string | null = null;
        if (tc.disk) {
          diskPath = path.join(tmp, `${tc.name}.img`);
          writeFileSync(diskPath, tc.disk);
        }
        const res = buildAndBootGad(
          linkDir,
          objPaths,
          baseline.symbolAudit.totalKotobaTextBytes,
          path.join(tmp, `run-${tc.name}`),
          "none",
          60,
          "gad",
          harness,
          true,
          diskPath,
        );
        assert.equal(res.passed, false, `${tc.name}: unexpectedly passed`);
        assert.equal(res.qemuExitCode, 87, `${tc.name}: expected exit 87, got ${res.qemuExitCode}\n${res.serialLog}`);
        assert.ok(res.serialLog.includes("AIUEOS_M3_AVB2_AB_FAIL"), `${tc.name}: missing fail marker\n${res.serialLog}`);
        assert.ok(res.serialLog.includes(tc.wantCode), `${tc.name}: missing '${tc.wantCode}'\n${res.serialLog}`);
        assert.ok(!res.serialLog.includes("AIUEOS_M3_7735HS_PASS"), `${tc.name}: must not emit PASS`);
        process.stdout.write(`  [avb-neg:${tc.name}] TRAPPED exit=87 (${tc.wantCode.trim()})\n`);
      }

      // Check harness up to date and zero stray C/asm files.
      const chk = spawnSync(
        process.execPath,
        [path.join(linkDir, "verify-m3-zygote-art-kernel-elf.mts"), "--check-harness"],
        { encoding: "utf8" },
      );
      assert.equal(chk.status, 0, chk.stderr);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
