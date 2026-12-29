// Multi-module AIUEOS UEFI PE32+ loader verification (os-uefi-pe32-boot, KOTOBA-1045 / KOTOBA-1088).
// Uses pinned Amu (scripts/native-ci-inputs.json) via AIUEOS_AMU_SOURCE or _native/amu.
// Preserves ADR 0400 owner-hold: uefi/loader-probe.kotoba (0xe9 / 0xf4) stays refused with E7107.
//
// Run: AIUEOS_AMU_SOURCE=/path/to/amu node --test --test-concurrency=1 tools/aiueos-uefi-pe32-boot.test.mts

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AIUEOS_DIR = path.join(ROOT, "lib/kotoba.aiueos/os/aiueos");
const PINS_PATH = path.join(ROOT, "scripts/native-ci-inputs.json");

function sha256(data: Buffer | string): string {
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

function findLlvmObjdump(): string {
  for (const cand of [
    "llvm-objdump",
    "/opt/homebrew/Cellar/llvm@20/20.1.8/bin/llvm-objdump",
    "/opt/homebrew/opt/llvm/bin/llvm-objdump",
  ]) {
    const r = spawnSync(cand, ["--version"], { encoding: "utf8", timeout: 10_000 });
    if (r.status === 0) return cand;
  }
  throw new Error("llvm-objdump not found");
}

function buildLock(work: string, entryRel: string, fileRels: readonly string[]): { lockFile: string; lockSha: string } {
  const all = [entryRel, ...fileRels].sort();
  const body =
    `KSL1\nentry ${entryRel}\nroot /lib\n` +
    all.map((rel) => `file ${sha256(readFileSync(path.join(work, rel.slice(1))))} ${rel}\n`).join("");
  const lockFile = `lock-${sha256(entryRel).slice(0, 8)}.ksl`;
  writeFileSync(path.join(work, lockFile), body);
  return { lockFile, lockSha: sha256(body) };
}

function stageModules(work: string): readonly string[] {
  const rels = [
    "aiueos/uefi/console.kotoba",
    "aiueos/uefi/elf.kotoba",
    "aiueos/uefi/exit.kotoba",
    "aiueos/uefi/fs.kotoba",
    "aiueos/uefi/integrity.kotoba",
    "aiueos/uefi/memory.kotoba",
    "aiueos/lib/sha256_stream.kotoba",
  ];
  const staged: string[] = [];
  for (const rel of rels) {
    const dst = path.join(work, "lib", rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(path.join(AIUEOS_DIR, "kotoba", rel), dst);
    staged.push(`/lib/${rel}`);
  }
  return staged;
}

function bootOnGadOvmf(efiPath: string, kernelPath: string): { status: number | string; log: string } {
  const remoteDir = execFileSync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "gad", "mktemp -d /tmp/aiueos-uefi-pe32.XXXXXX"],
    { encoding: "utf8", timeout: 25_000 },
  ).trim();
  assert.ok(remoteDir.startsWith("/tmp/aiueos-uefi-pe32."), `unexpected remoteDir: ${remoteDir}`);
  try {
    execFileSync("scp", ["-q", "-o", "BatchMode=yes", efiPath, `gad:${remoteDir}/BOOTX64.EFI`], { timeout: 60_000 });
    execFileSync("scp", ["-q", "-o", "BatchMode=yes", kernelPath, `gad:${remoteDir}/KERNEL.ELF`], { timeout: 60_000 });
    const py = [
      "import json, shutil, subprocess",
      "from pathlib import Path",
      `d = Path(${JSON.stringify(remoteDir)})`,
      "(d / 'boot/EFI/BOOT').mkdir(parents=True)",
      "(d / 'boot/EFI/AIUEOS').mkdir(parents=True)",
      "shutil.copy(d / 'BOOTX64.EFI', d / 'boot/EFI/BOOT/BOOTX64.EFI')",
      "shutil.copy(d / 'KERNEL.ELF', d / 'boot/EFI/AIUEOS/KERNEL.ELF')",
      "shutil.copy('/usr/share/OVMF/OVMF_VARS_4M.fd', d / 'vars.fd')",
      "cmd = ['qemu-system-x86_64', '-enable-kvm', '-m', '256', '-machine', 'q35',",
      "  '-drive', 'if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd',",
      "  '-drive', 'if=pflash,format=raw,file=' + str(d / 'vars.fd'),",
      "  '-drive', 'format=raw,file=fat:rw:' + str(d / 'boot'),",
      "  '-display', 'none', '-serial', 'file:' + str(d / 'serial.log'), '-net', 'none', '-no-reboot']",
      "try:",
      "  status = subprocess.run(cmd, capture_output=True, timeout=60).returncode",
      "except subprocess.TimeoutExpired:",
      "  status = 'timeout'",
      "log = (d / 'serial.log').read_bytes().decode('latin-1')",
      "print(json.dumps({'status': status, 'log': log}))",
    ].join("\n");
    const raw = execFileSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=25", "gad", "python3 -"], {
      input: py,
      encoding: "utf8",
      timeout: 120_000,
    });
    return JSON.parse(raw) as { status: number | string; log: string };
  } finally {
    spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "gad", `rm -rf ${remoteDir}`], {
      timeout: 25_000,
    });
  }
}

describe("os-uefi-pe32-boot pure-Kotoba PE32+ loader (KOTOBA-1045 / KOTOBA-1088)", () => {
  it("compiles aosp_avb2_ab.kotoba on both x86_64 and aarch64 kernel targets", () => {
    const { compilerPath } = resolvePinnedCompiler();
    const work = mkdtempSync(path.join(os.tmpdir(), "kotoba-avb2-dual-"));
    try {
      copyFileSync(path.join(AIUEOS_DIR, "native/aosp_avb2_ab.kotoba"), path.join(work, "aosp_avb2_ab.kotoba"));
      for (const target of ["x86_64-aiueos-kernel-v1", "aarch64-aiueos-kernel-v1"] as const) {
        const outName = `avb2-${target}.o`;
        const r = runAmu(compilerPath, work, [
          "compile",
          "aosp_avb2_ab.kotoba",
          "--target",
          target,
          "--artifact",
          "object",
          "--fuel",
          "4194304",
          "--output",
          outName,
        ]);
        assert.equal(r.status, 0, `${target} failed: ${r.stderr}`);
        const obj = readFileSync(path.join(work, outName));
        assert.equal(obj.subarray(0, 4).toString("latin1"), "\x7fELF");
        assert.equal(obj.readUInt16LE(16), 1, `${target} must be ET_REL`);
        console.log(`AVB2_DUAL_ISA target=${target} bytes=${obj.length} sha256=${sha256(obj)}`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("builds port-stripped loader, enforces negative controls, and boots positive + corrupt-ELF on gad OVMF KVM", () => {
    const { compilerPath, revision } = resolvePinnedCompiler();
    const objdump = findLlvmObjdump();
    const work = mkdtempSync(path.join(os.tmpdir(), "kotoba-uefi-pe32-"));
    try {
      const libRels = stageModules(work);
      copyFileSync(path.join(AIUEOS_DIR, "uefi/loader-firmware.kotoba"), path.join(work, "loader-firmware.kotoba"));
      copyFileSync(
        path.join(AIUEOS_DIR, "uefi/boot-fixture-firmware.kotoba"),
        path.join(work, "boot-fixture-firmware.kotoba"),
      );
      copyFileSync(path.join(AIUEOS_DIR, "uefi/loader-probe.kotoba"), path.join(work, "loader-probe.kotoba"));

      const rk = runAmu(compilerPath, work, [
        "compile",
        "/boot-fixture-firmware.kotoba",
        "--target",
        "x86_64-aiueos-kernel-v1",
        "--artifact",
        "image",
        "--fuel",
        "32768",
        "--output",
        "KERNEL.ELF",
      ]);
      assert.equal(rk.status, 0, rk.stderr);
      const kernelBytes = readFileSync(path.join(work, "KERNEL.ELF"));
      assert.equal(kernelBytes.length, 110872);
      const hdrSha = sha256(kernelBytes.subarray(0, 176));
      assert.equal(hdrSha, "2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc");

      const loaderLock = buildLock(work, "/loader-firmware.kotoba", libRels);
      const rl = runAmu(compilerPath, work, [
        "compile",
        "/loader-firmware.kotoba",
        "--target",
        "x86_64-aiueos-uefi-v1",
        "--source-path",
        "/lib",
        "--source-lock",
        loaderLock.lockFile,
        "--source-lock-sha256",
        loaderLock.lockSha,
        "--fuel",
        "16777216",
        "--output",
        "BOOTX64.EFI",
      ]);
      assert.equal(rl.status, 0, rl.stderr);
      const efiBytes = readFileSync(path.join(work, "BOOTX64.EFI"));
      const peOff = efiBytes.readUInt32LE(0x3c);
      assert.equal(efiBytes.readUInt16LE(0), 0x5a4d, "MZ header");
      assert.equal(efiBytes.readUInt32LE(peOff), 0x00004550, "PE\\0\\0 signature");
      assert.equal(efiBytes.readUInt16LE(peOff + 24 + 68), 10, "EFI_APPLICATION subsystem");
      assert.equal(efiBytes.readUInt32LE(peOff + 24 + 16), 0x1000, "AddressOfEntryPoint=0x1000");

      const dis = spawnSync(objdump, ["-d", path.join(work, "BOOTX64.EFI")], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
      assert.equal(dis.status, 0, dis.stderr);
      assert.doesNotMatch(dis.stdout, /callq\s+\*0x38\(%rdi\)/, "must not call xr-str");

      for (const entry of readdirSync(work, { recursive: true }) as string[]) {
        assert.doesNotMatch(entry, /\.(c|S|o|obj|a|so)$/, `foreign artifact found: ${entry}`);
      }

      // Compile-time negative controls: ADR 0400 ports and source-lock enforcement
      const probeLock = buildLock(work, "/loader-probe.kotoba", libRels);
      const negs: ReadonlyArray<[string, readonly string[], RegExp, string]> = [
        [
          "adr0400-port-refusal",
          [
            "compile",
            "/loader-probe.kotoba",
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            "/lib",
            "--source-lock",
            probeLock.lockFile,
            "--source-lock-sha256",
            probeLock.lockSha,
            "--fuel",
            "16777216",
            "--output",
            "PROBE.EFI",
          ],
          /E7107/,
          "PROBE.EFI",
        ],
        [
          "missing-lock",
          ["compile", "/loader-firmware.kotoba", "--target", "x86_64-aiueos-uefi-v1", "--source-path", "/lib", "--output", "n1.efi"],
          /E6015/,
          "n1.efi",
        ],
        [
          "bad-lock-digest",
          [
            "compile",
            "/loader-firmware.kotoba",
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            "/lib",
            "--source-lock",
            loaderLock.lockFile,
            "--source-lock-sha256",
            "0".repeat(64),
            "--output",
            "n2.efi",
          ],
          /E6015/,
          "n2.efi",
        ],
        [
          "unpinned-lock",
          [
            "compile",
            "/loader-firmware.kotoba",
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            "/lib",
            "--source-lock",
            loaderLock.lockFile,
            "--unpinned",
            "--output",
            "n3.efi",
          ],
          /E6015/,
          "n3.efi",
        ],
      ];
      for (const [label, args, pattern, outFile] of negs) {
        const res = runAmu(compilerPath, work, args);
        assert.notEqual(res.status, 0, `${label} must be refused`);
        assert.match(res.stderr, pattern, `${label}: ${res.stderr}`);
        assert.ok(!existsSync(path.join(work, outFile)), `${label} wrote ${outFile}`);
      }

      console.log(
        `UEFI_BUILD amu=${revision.slice(0, 8)} efiBytes=${efiBytes.length} efiSha256=${sha256(efiBytes)} kernelBytes=${kernelBytes.length} kernelSha256=${sha256(kernelBytes)}`,
      );

      // Live gad OVMF 2024.02 KVM positive boot
      const pos = bootOnGadOvmf(path.join(work, "BOOTX64.EFI"), path.join(work, "KERNEL.ELF"));
      assert.equal(pos.status, 0, pos.log);
      assert.doesNotMatch(pos.log, /xstat/, `unexpected xstat in positive boot:\n${pos.log}`);
      for (const expected of [
        "AIUEOS LOADER",
        "entry  0000000000101000",
        "verdict 0 2 5 24 23 41",
        "page 1",
        "window 0 4 3 6 7",
        "digest 0 4",
        "esp 0 0 3 0 0 0",
        "boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344",
        "map 0 ",
        "parked 1",
      ]) {
        assert.ok(pos.log.includes(expected), `missing '${expected}' in positive boot:\n${pos.log}`);
      }
      const posStart = pos.log.indexOf("AIUEOS LOADER");
      console.log("OVMF_POSITIVE_VERDICTS:\n" + pos.log.slice(posStart).trim());

      // Live gad OVMF 2024.02 KVM corrupt-ELF negative control (flip e_ident[1] 'E' -> 'F')
      const badKernelPath = path.join(work, "KERNEL-CORRUPT.ELF");
      const badKernel = Buffer.from(kernelBytes);
      badKernel[1] = 0x46;
      writeFileSync(badKernelPath, badKernel);
      const neg = bootOnGadOvmf(path.join(work, "BOOTX64.EFI"), badKernelPath);
      assert.equal(neg.status, 0, neg.log);
      assert.doesNotMatch(neg.log, /xstat/, `unexpected xstat in corrupt-ELF boot:\n${neg.log}`);
      assert.ok(neg.log.includes("esp 0 0 3 0 0 2"), `corrupt ELF magic clause 2 missing:\n${neg.log}`);
      assert.ok(neg.log.includes("boot 0 "), `corrupt ELF boot placement must fail:\n${neg.log}`);
      const negStart = neg.log.indexOf("AIUEOS LOADER");
      console.log("OVMF_CORRUPT_ELF_VERDICTS:\n" + neg.log.slice(negStart).trim());
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
