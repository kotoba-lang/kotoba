// Verify all 5 AIUEOS files unblocked by pinned Amu e6aa4c7d (originally 7f96480c, KOTOBA-1088 4/4 Done, amu#2057)
// plus the fail-closed TOCTOU duplicate-load E7106 negative control.
//
// Run: AIUEOS_AMU_SOURCE=/path/to/amu node --test --test-concurrency=1 tools/aiueos-k1088-5files.test.mts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AIUEOS_PKG = path.join(ROOT, "lib/kotoba.aiueos");
const AIUEOS_DIR = path.join(AIUEOS_PKG, "os/aiueos");
const PINS_PATH = path.join(ROOT, "scripts/native-ci-inputs.json");
const VERIFY_OBJ = path.join(AIUEOS_DIR, "scripts/verify-kotoba-kernel-object.py");

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function resolvePinnedCompiler(): { compilerPath: string; revision: string } {
  const pins = JSON.parse(readFileSync(PINS_PATH, "utf8")) as {
    amu: { revision: string; files: Record<string, { bytes: number; sha256: string }> };
  };
  const amuRoot = process.env.AIUEOS_AMU_SOURCE || path.join(ROOT, "_native/amu");
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error(`Expected darwin/arm64 host for pinned macOS root (got ${process.platform}/${process.arch})`);
  }
  const rel = "seed/bootstrap/aarch64-macos/amu-full-root.macho";
  const compilerPath = path.join(amuRoot, rel);
  assert.ok(existsSync(compilerPath), `Pinned Amu compiler missing at ${compilerPath}`);
  const actual = readFileSync(compilerPath);
  const expected = pins.amu.files[rel];
  assert.equal(actual.length, expected.bytes, `Pinned Amu compiler byte size mismatch for ${rel}`);
  assert.equal(sha256(actual), expected.sha256, `Pinned Amu compiler SHA-256 mismatch for ${rel}`);
  return { compilerPath, revision: pins.amu.revision };
}

function runAmu(
  compilerPath: string,
  cwd: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync("/bin/sh", ["-c", 'exec 3<.; exec "$@"', "amu", compilerPath, ...args], {
    cwd,
    env: { PATH: "/usr/bin:/bin" },
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function assertEtRel(blob: Buffer, expectedMachine: number, label: string): void {
  assert.ok(blob.length >= 64, `${label}: too short`);
  assert.deepEqual(blob.subarray(0, 8), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]), `${label}: not ELF64 LE`);
  assert.equal(blob.readUInt16LE(16), 1, `${label}: e_type must be ET_REL`);
  assert.equal(blob.readUInt16LE(18), expectedMachine, `${label}: unexpected e_machine`);
}

describe("KOTOBA-1088 5 previously blocked AIUEOS files under pinned Amu e6aa4c7d", () => {
  it("checks and compiles network_bootstrap.kotoba and session/live.kotoba while keeping scalar x86_64-linux fail-closed", () => {
    const { compilerPath } = resolvePinnedCompiler();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "k1088-doc-"));
    try {
      const nbSrc = path.join(AIUEOS_PKG, "aiueos/network_bootstrap.kotoba");
      const slSrc = path.join(AIUEOS_PKG, "aiueos/session/live.kotoba");
      writeFileSync(path.join(tmp, "network_bootstrap.kotoba"), readFileSync(nbSrc));
      writeFileSync(path.join(tmp, "live.kotoba"), readFileSync(slSrc));

      const nbCheck = runAmu(compilerPath, tmp, ["check", "network_bootstrap.kotoba"]);
      assert.equal(nbCheck.status, 0, `network_bootstrap check failed: ${nbCheck.stdout} ${nbCheck.stderr}`);
      const nbMac = runAmu(compilerPath, tmp, ["compile", "network_bootstrap.kotoba", "--target", "aarch64-macos", "--output", "nb.macho"]);
      assert.equal(nbMac.status, 0, `network_bootstrap aarch64-macos failed: ${nbMac.stdout} ${nbMac.stderr}`);
      assert.ok(readFileSync(path.join(tmp, "nb.macho")).length > 0);
      const nbX86 = runAmu(compilerPath, tmp, ["compile", "network_bootstrap.kotoba", "--target", "x86_64-linux", "--output", "nb.elf"]);
      assert.notEqual(nbX86.status, 0, "network_bootstrap scalar x86_64-linux must remain fail-closed");
      assert.match(nbX86.stdout + nbX86.stderr, /E7102/);
      assert.equal(existsSync(path.join(tmp, "nb.elf")), false);

      const slCheck = runAmu(compilerPath, tmp, ["check", "live.kotoba"]);
      assert.equal(slCheck.status, 0, `session/live check failed: ${slCheck.stdout} ${slCheck.stderr}`);
      const slWasm = runAmu(compilerPath, tmp, ["compile", "live.kotoba", "--target", "wasm32-browser", "--output", "sl.wasm"]);
      assert.equal(slWasm.status, 0, `session/live wasm32-browser failed: ${slWasm.stdout} ${slWasm.stderr}`);
      assert.ok(readFileSync(path.join(tmp, "sl.wasm")).length > 0);
      const slMac = runAmu(compilerPath, tmp, ["compile", "live.kotoba", "--target", "aarch64-macos", "--output", "sl.macho"]);
      assert.equal(slMac.status, 0, `session/live aarch64-macos failed: ${slMac.stdout} ${slMac.stderr}`);
      assert.ok(readFileSync(path.join(tmp, "sl.macho")).length > 0);
      const slX86 = runAmu(compilerPath, tmp, ["compile", "live.kotoba", "--target", "x86_64-linux", "--output", "sl.elf"]);
      assert.notEqual(slX86.status, 0, "session/live scalar x86_64-linux must remain fail-closed");
      assert.match(slX86.stdout + slX86.stderr, /E7102/);
      assert.equal(existsSync(path.join(tmp, "sl.elf")), false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("compiles all 3 qwen35 tokenizer objects on x86_64 and aarch64 kernel targets and refuses duplicate unbound length load with E7106", () => {
    const { compilerPath } = resolvePinnedCompiler();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "k1088-qwen-"));
    try {
      const cases = [
        {
          file: "qwen35-detokenize.kotoba",
          fuel: "250000000",
          exports: "cp-byte,aiueos-qwen35-detokenize,main",
        },
        {
          file: "qwen35-vocab-index-build.kotoba",
          fuel: "250000000",
          exports: "aiueos-qwen35-vocab-index-build,main",
        },
        {
          file: "qwen35-tokenize.kotoba",
          fuel: "250000000",
          exports: "cp-class,aiueos-qwen35-tokenize,main",
        },
      ];

      for (const c of cases) {
        const src = readFileSync(path.join(AIUEOS_DIR, "kotoba", c.file));
        writeFileSync(path.join(tmp, c.file), src);

        const x64Out = `${c.file}.x86_64.o`;
        const x64 = runAmu(compilerPath, tmp, ["compile", c.file, "--target", "x86_64-aiueos-kernel-v1", "--output", x64Out, "--fuel", c.fuel]);
        assert.equal(x64.status, 0, `${c.file} x86_64 failed: ${x64.stdout} ${x64.stderr}`);
        const x64Path = path.join(tmp, x64Out);
        const x64Blob = readFileSync(x64Path);
        assertEtRel(x64Blob, 62, `${c.file} x86_64`);
        const vr = spawnSync("python3", [VERIFY_OBJ, x64Path, sha256(x64Blob), c.exports], {
          encoding: "utf8",
          timeout: 30_000,
        });
        assert.equal(vr.status, 0, `${c.file} verify-kotoba-kernel-object failed: ${vr.stdout} ${vr.stderr}`);

        const a64Out = `${c.file}.aarch64.o`;
        const a64 = runAmu(compilerPath, tmp, ["compile", c.file, "--target", "aarch64-aiueos-kernel-v1", "--output", a64Out, "--fuel", c.fuel]);
        assert.equal(a64.status, 0, `${c.file} aarch64 failed: ${a64.stdout} ${a64.stderr}`);
        assertEtRel(readFileSync(path.join(tmp, a64Out)), 183, `${c.file} aarch64`);
      }

      // Negative control: reintroduce duplicate unbound (u32-at wb wl 104) load in needle-st -> E7106, zero output.
      const vibText = readFileSync(path.join(AIUEOS_DIR, "kotoba/qwen35-vocab-index-build.kotoba"), "utf8");
      const bound = `(defn needle-st [mb ml wb wl]
  (let [nlen (u32-at wb wl 104)]
    (+ (* (u32-at wb wl 28) 4194304)
       (bit-and (fnv-bytes (kernel-subregion mb ml (u32-at wb wl 100) nlen)
                           nlen 0 2166136261)
                (- (u32-at wb wl 28) 1)))))`;
      const toctou = `(defn needle-st [mb ml wb wl]
  (+ (* (u32-at wb wl 28) 4194304)
     (bit-and (fnv-bytes (kernel-subregion mb ml (u32-at wb wl 100)
                                           (u32-at wb wl 104))
                         (u32-at wb wl 104) 0 2166136261)
              (- (u32-at wb wl 28) 1))))`;
      assert.ok(vibText.includes(bound), "Expected let-bound needle-st in qwen35-vocab-index-build.kotoba");
      writeFileSync(path.join(tmp, "vib-toctou.kotoba"), vibText.replace(bound, toctou));
      const neg = runAmu(compilerPath, tmp, ["compile", "vib-toctou.kotoba", "--target", "x86_64-aiueos-kernel-v1", "--output", "vib-toctou.o", "--fuel", "250000000"]);
      assert.notEqual(neg.status, 0, "Duplicate unbound load length must be refused fail-closed");
      assert.match(neg.stdout + neg.stderr, /E7106/);
      assert.equal(existsSync(path.join(tmp, "vib-toctou.o")), false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
