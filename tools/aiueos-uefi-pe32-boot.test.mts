// Multi-module AIUEOS UEFI PE32+ loader verification (os-uefi-pe32-boot, KOTOBA-1045 / KOTOBA-1048 / KOTOBA-1088).
// Uses pinned Amu (scripts/native-ci-inputs.json) via AIUEOS_AMU_SOURCE or _native/amu.
// Supports both darwin/arm64 (amu-full-root.macho) and linux/x86_64 (bin/amu-linux-x86_64).
// Preserves ADR 0400 owner-hold: uefi/loader-probe.kotoba (0xe9 / 0xf4) stays refused with E7107.
// Preserves KOTOBA-1129 fail-closed update gate: zero embedded public/test keys in source or EFI binary.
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

const ORIGINAL_7_MODULES = [
  "aiueos/uefi/console.kotoba",
  "aiueos/uefi/elf.kotoba",
  "aiueos/uefi/exit.kotoba",
  "aiueos/uefi/fs.kotoba",
  "aiueos/uefi/integrity.kotoba",
  "aiueos/uefi/memory.kotoba",
  "aiueos/lib/sha256_stream.kotoba",
] as const;

const NEW_6_MODULES = [
  "aiueos/uefi/acpi.kotoba",
  "aiueos/uefi/gop.kotoba",
  "aiueos/uefi/boot_info.kotoba",
  "aiueos/uefi/update_gate.kotoba",
  "aiueos/uefi/model_slots.kotoba",
  "aiueos/uefi/block_io.kotoba",
] as const;

const ALL_13_MODULES = [...ORIGINAL_7_MODULES, ...NEW_6_MODULES] as const;

const STREAM_4M_BYTES = 4 * 1024 * 1024;
const STREAM_4M_SHA256 = "50c3d1c16b221e55ad8f1d5e05a63641d833307608c0d4d05822baed414a850b";

function makeStream4mPayload(): Buffer {
  const buf = Buffer.allocUnsafe(STREAM_4M_BYTES);
  for (let i = 0; i < STREAM_4M_BYTES; i++) {
    buf[i] = (i * 37 + 13) & 0xff;
  }
  return buf;
}

// Leading 16 bytes of the qualification/test RSA-2048 modulus in legacy uefi/main.c.
// Must never appear in pure-Kotoba loader sources or the emitted BOOTX64.EFI (KOTOBA-1129).
const FORBIDDEN_TEST_MODULUS_PREFIX = Buffer.from([
  0xb2, 0xf3, 0x95, 0x6b, 0xa4, 0x1f, 0x54, 0xce,
  0xc4, 0x8b, 0x46, 0x45, 0x59, 0x07, 0xf7, 0xaa,
]);

function sha256(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function resolvePinnedCompiler(): { compilerPath: string; revision: string; isLinuxX64: boolean } {
  const pins = JSON.parse(readFileSync(PINS_PATH, "utf8")) as {
    amu: { revision: string; files: Record<string, { bytes: number; sha256: string }> };
  };
  const amuRoot = process.env.AIUEOS_AMU_SOURCE || path.join(ROOT, "_native/amu");
  const isLinuxX64 = process.platform === "linux" && process.arch === "x64";
  const isDarwinArm64 = process.platform === "darwin" && process.arch === "arm64";
  if (!isLinuxX64 && !isDarwinArm64) {
    throw new Error(`Expected darwin/arm64 or linux/x64 host for pinned Amu (got ${process.platform}/${process.arch})`);
  }
  const rel = isLinuxX64 ? "bin/amu-linux-x86_64" : "seed/bootstrap/aarch64-macos/amu-full-root.macho";
  const compilerPath = path.join(amuRoot, rel);
  assert.ok(existsSync(compilerPath), `Pinned Amu compiler missing at ${compilerPath}`);
  const actual = readFileSync(compilerPath);
  const expected = pins.amu.files[rel];
  assert.equal(actual.length, expected.bytes, `Pinned Amu compiler byte size mismatch for ${rel}`);
  assert.equal(sha256(actual), expected.sha256, `Pinned Amu compiler SHA-256 mismatch for ${rel}`);
  return { compilerPath, revision: pins.amu.revision, isLinuxX64 };
}

function runAmu(
  compilerPath: string,
  isLinuxX64: boolean,
  cwd: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const res = isLinuxX64
    ? spawnSync(compilerPath, [...args], {
        cwd,
        env: { PATH: "/nonexistent", KEXE_STACK_BYTES: "8388608", KEXE_CAP_RESOURCES_35: cwd },
        encoding: "utf8",
        timeout: 120_000,
        maxBuffer: 32 * 1024 * 1024,
      })
    : spawnSync("/bin/sh", ["-c", 'exec 3<.; exec "$@"', "amu", compilerPath, ...args], {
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

function findObjdump(): string {
  for (const cand of [
    "llvm-objdump",
    "/opt/homebrew/Cellar/llvm@20/20.1.8/bin/llvm-objdump",
    "/opt/homebrew/opt/llvm/bin/llvm-objdump",
    "objdump",
  ]) {
    const r = spawnSync(cand, ["--version"], { encoding: "utf8", timeout: 10_000 });
    if (r.status === 0) return cand;
  }
  throw new Error("llvm-objdump / objdump not found");
}

function buildLock(
  work: string,
  isLinuxX64: boolean,
  entryRel: string,
  fileRels: readonly string[],
): { lockFile: string; lockSha: string; entryArg: string; libArg: string } {
  const mapPath = (rel: string) => (isLinuxX64 ? path.join(work, rel.slice(1)) : rel);
  const entryArg = mapPath(entryRel);
  const libArg = mapPath("/lib");
  const all = [entryRel, ...fileRels].sort();
  const body =
    `KSL1\nentry ${entryArg}\nroot ${libArg}\n` +
    all.map((rel) => `file ${sha256(readFileSync(path.join(work, rel.slice(1))))} ${mapPath(rel)}\n`).join("");
  const lockFile = mapPath(`/lock-${sha256(entryRel).slice(0, 8)}.ksl`);
  writeFileSync(path.join(work, `lock-${sha256(entryRel).slice(0, 8)}.ksl`), body);
  return { lockFile, lockSha: sha256(body), entryArg, libArg };
}

function stageModules(work: string, rels: readonly string[]): readonly string[] {
  const staged: string[] = [];
  for (const rel of rels) {
    const dst = path.join(work, "lib", rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(path.join(AIUEOS_DIR, "kotoba", rel), dst);
    staged.push(`/lib/${rel}`);
  }
  return staged;
}

function bootOnOvmf(
  efiPath: string,
  kernelPath: string,
  stream4mPath?: string,
): { status: number | string; log: string } {
  const isLocalGad = process.platform === "linux" && existsSync("/usr/share/OVMF/OVMF_CODE_4M.fd");
  if (isLocalGad) {
    const d = mkdtempSync(path.join(os.tmpdir(), "aiueos-uefi-pe32-"));
    try {
      mkdirSync(path.join(d, "boot/EFI/BOOT"), { recursive: true });
      mkdirSync(path.join(d, "boot/EFI/AIUEOS"), { recursive: true });
      copyFileSync(efiPath, path.join(d, "boot/EFI/BOOT/BOOTX64.EFI"));
      copyFileSync(kernelPath, path.join(d, "boot/EFI/AIUEOS/KERNEL.ELF"));
      if (stream4mPath) {
        copyFileSync(stream4mPath, path.join(d, "boot/EFI/AIUEOS/STREAM4M.BIN"));
      }
      copyFileSync("/usr/share/OVMF/OVMF_VARS_4M.fd", path.join(d, "vars.fd"));
      const r = spawnSync(
        "qemu-system-x86_64",
        [
          "-enable-kvm",
          "-m",
          "256",
          "-machine",
          "q35",
          "-drive",
          "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd",
          "-drive",
          `if=pflash,format=raw,file=${path.join(d, "vars.fd")}`,
          "-drive",
          `format=raw,file=fat:rw:${path.join(d, "boot")}`,
          "-display",
          "none",
          "-serial",
          `file:${path.join(d, "serial.log")}`,
          "-net",
          "none",
          "-no-reboot",
        ],
        { timeout: 60_000 },
      );
      const log = existsSync(path.join(d, "serial.log"))
        ? readFileSync(path.join(d, "serial.log")).toString("latin1")
        : "";
      return { status: r.status ?? "timeout", log };
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  }
  const remoteDir = execFileSync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "gad@gad", "mktemp -d /tmp/aiueos-uefi-pe32.XXXXXX"],
    { encoding: "utf8", timeout: 25_000 },
  ).trim();
  assert.ok(remoteDir.startsWith("/tmp/aiueos-uefi-pe32."), `unexpected remoteDir: ${remoteDir}`);
  try {
    execFileSync("scp", ["-q", "-o", "BatchMode=yes", efiPath, `gad@gad:${remoteDir}/BOOTX64.EFI`], { timeout: 60_000 });
    execFileSync("scp", ["-q", "-o", "BatchMode=yes", kernelPath, `gad@gad:${remoteDir}/KERNEL.ELF`], { timeout: 60_000 });
    if (stream4mPath) {
      execFileSync("scp", ["-q", "-o", "BatchMode=yes", stream4mPath, `gad@gad:${remoteDir}/STREAM4M.BIN`], { timeout: 120_000 });
    }
    const py = [
      "import json, shutil, subprocess",
      "from pathlib import Path",
      `d = Path(${JSON.stringify(remoteDir)})`,
      "(d / 'boot/EFI/BOOT').mkdir(parents=True)",
      "(d / 'boot/EFI/AIUEOS').mkdir(parents=True)",
      "shutil.copy(d / 'BOOTX64.EFI', d / 'boot/EFI/BOOT/BOOTX64.EFI')",
      "shutil.copy(d / 'KERNEL.ELF', d / 'boot/EFI/AIUEOS/KERNEL.ELF')",
      "if (d / 'STREAM4M.BIN').exists(): shutil.copy(d / 'STREAM4M.BIN', d / 'boot/EFI/AIUEOS/STREAM4M.BIN')",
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
    const raw = execFileSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=25", "gad@gad", "python3 -"], {
      input: py,
      encoding: "utf8",
      timeout: 120_000,
    });
    return JSON.parse(raw) as { status: number | string; log: string };
  } finally {
    spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "gad@gad", `rm -rf ${remoteDir}`], {
      timeout: 25_000,
    });
  }
}

describe("os-uefi-pe32-boot pure-Kotoba PE32+ loader (KOTOBA-1045 / KOTOBA-1048 / KOTOBA-1088)", () => {
  it("compiles aosp_avb2_ab.kotoba on both x86_64 and aarch64 kernel targets", () => {
    const { compilerPath, isLinuxX64 } = resolvePinnedCompiler();
    const work = mkdtempSync(path.join(os.tmpdir(), "kotoba-avb2-dual-"));
    try {
      const srcPath = path.join(work, "aosp_avb2_ab.kotoba");
      copyFileSync(path.join(AIUEOS_DIR, "native/aosp_avb2_ab.kotoba"), srcPath);
      for (const target of ["x86_64-aiueos-kernel-v1", "aarch64-aiueos-kernel-v1"] as const) {
        const outName = isLinuxX64 ? path.join(work, `avb2-${target}.o`) : `avb2-${target}.o`;
        const r = runAmu(compilerPath, isLinuxX64, work, [
          "compile",
          isLinuxX64 ? srcPath : "aosp_avb2_ab.kotoba",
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
        const obj = readFileSync(path.isAbsolute(outName) ? outName : path.join(work, outName));
        assert.equal(obj.subarray(0, 4).toString("latin1"), "\x7fELF");
        assert.equal(obj.readUInt16LE(16), 1, `${target} must be ET_REL`);
        console.log(`AVB2_DUAL_ISA target=${target} bytes=${obj.length} sha256=${sha256(obj)}`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("builds 13-module port-stripped loader (4 MiB streaming SHA-256 + BlockIO/DevicePath), enforces KOTOBA-1129 & negative controls, and boots on OVMF KVM", () => {
    const { compilerPath, revision, isLinuxX64 } = resolvePinnedCompiler();
    const objdump = findObjdump();
    const work = mkdtempSync(path.join(os.tmpdir(), "kotoba-uefi-pe32-"));
    try {
      const libRels = stageModules(work, ALL_13_MODULES);
      const orig7Rels = ORIGINAL_7_MODULES.map((r) => `/lib/${r}`);
      copyFileSync(path.join(AIUEOS_DIR, "uefi/loader-firmware.kotoba"), path.join(work, "loader-firmware.kotoba"));
      copyFileSync(
        path.join(AIUEOS_DIR, "uefi/boot-fixture-firmware.kotoba"),
        path.join(work, "boot-fixture-firmware.kotoba"),
      );
      copyFileSync(path.join(AIUEOS_DIR, "uefi/loader-probe.kotoba"), path.join(work, "loader-probe.kotoba"));

      const kernelSrc = isLinuxX64 ? path.join(work, "boot-fixture-firmware.kotoba") : "/boot-fixture-firmware.kotoba";
      const kernelOut = isLinuxX64 ? path.join(work, "KERNEL.ELF") : "KERNEL.ELF";
      const rk = runAmu(compilerPath, isLinuxX64, work, [
        "compile",
        kernelSrc,
        "--target",
        "x86_64-aiueos-kernel-v1",
        "--artifact",
        "image",
        "--fuel",
        "32768",
        "--output",
        kernelOut,
      ]);
      assert.equal(rk.status, 0, rk.stderr);
      const kernelBytes = readFileSync(path.join(work, "KERNEL.ELF"));
      assert.equal(kernelBytes.length, 110872);
      const hdrSha = sha256(kernelBytes.subarray(0, 176));
      assert.equal(hdrSha, "2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc");
      const fullSha = sha256(kernelBytes);
      assert.equal(fullSha, "e8cbf5f80a582e8b28a63f361c413fcb1164c39e55a18bec50b4025907169491");

      const loaderLock = buildLock(work, isLinuxX64, "/loader-firmware.kotoba", libRels);
      const efiOut = isLinuxX64 ? path.join(work, "BOOTX64.EFI") : "BOOTX64.EFI";
      const rl = runAmu(compilerPath, isLinuxX64, work, [
        "compile",
        loaderLock.entryArg,
        "--target",
        "x86_64-aiueos-uefi-v1",
        "--source-path",
        loaderLock.libArg,
        "--source-lock",
        loaderLock.lockFile,
        "--source-lock-sha256",
        loaderLock.lockSha,
        "--fuel",
        "1610612736",
        "--output",
        efiOut,
      ]);
      assert.equal(rl.status, 0, rl.stderr);
      const efiBytes = readFileSync(path.join(work, "BOOTX64.EFI"));
      const peOff = efiBytes.readUInt32LE(0x3c);
      assert.equal(efiBytes.readUInt16LE(0), 0x5a4d, "MZ header");
      assert.equal(efiBytes.readUInt32LE(peOff), 0x00004550, "PE\\0\\0 signature");
      assert.equal(efiBytes.readUInt16LE(peOff + 24 + 68), 10, "EFI_APPLICATION subsystem");
      assert.equal(efiBytes.readUInt32LE(peOff + 24 + 16), 0x1000, "AddressOfEntryPoint=0x1000");

      // KOTOBA-1129: no embedded qualification/test RSA modulus bytes in binary
      assert.equal(
        efiBytes.indexOf(FORBIDDEN_TEST_MODULUS_PREFIX),
        -1,
        "BOOTX64.EFI must not contain qualification/test RSA public modulus",
      );

      const dis = spawnSync(objdump, ["-d", path.join(work, "BOOTX64.EFI")], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
      assert.equal(dis.status, 0, dis.stderr);
      assert.doesNotMatch(dis.stdout, /callq?\s+\*0x38\(%rdi\)/, "must not call xr-str");

      for (const entry of readdirSync(work, { recursive: true }) as string[]) {
        assert.doesNotMatch(entry, /\.(c|S|o|obj|a|so)$/, `foreign artifact found: ${entry}`);
      }

      // Compile-time negative controls: ADR 0400 ports and source-lock enforcement
      const probeLock = buildLock(work, isLinuxX64, "/loader-probe.kotoba", orig7Rels);
      const negOut = (name: string) => (isLinuxX64 ? path.join(work, name) : name);
      const negs: ReadonlyArray<[string, readonly string[], RegExp, string]> = [
        [
          "adr0400-port-refusal",
          [
            "compile",
            probeLock.entryArg,
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            probeLock.libArg,
            "--source-lock",
            probeLock.lockFile,
            "--source-lock-sha256",
            probeLock.lockSha,
            "--fuel",
            "16777216",
            "--output",
            negOut("PROBE.EFI"),
          ],
          /E7107/,
          "PROBE.EFI",
        ],
        [
          "missing-lock",
          ["compile", loaderLock.entryArg, "--target", "x86_64-aiueos-uefi-v1", "--source-path", loaderLock.libArg, "--output", negOut("n1.efi")],
          /E6015/,
          "n1.efi",
        ],
        [
          "bad-lock-digest",
          [
            "compile",
            loaderLock.entryArg,
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            loaderLock.libArg,
            "--source-lock",
            loaderLock.lockFile,
            "--source-lock-sha256",
            "0".repeat(64),
            "--output",
            negOut("n2.efi"),
          ],
          /E6015/,
          "n2.efi",
        ],
        [
          "unpinned-lock",
          [
            "compile",
            loaderLock.entryArg,
            "--target",
            "x86_64-aiueos-uefi-v1",
            "--source-path",
            loaderLock.libArg,
            "--source-lock",
            loaderLock.lockFile,
            "--unpinned",
            "--output",
            negOut("n3.efi"),
          ],
          /E6015/,
          "n3.efi",
        ],
      ];
      for (const [label, args, pattern, outFile] of negs) {
        const res = runAmu(compilerPath, isLinuxX64, work, args);
        assert.notEqual(res.status, 0, `${label} must be refused`);
        assert.match(res.stderr, pattern, `${label}: ${res.stderr}`);
        assert.ok(!existsSync(path.join(work, outFile)), `${label} wrote ${outFile}`);
      }

      console.log(
        `UEFI_BUILD amu=${revision.slice(0, 8)} modules=${ALL_13_MODULES.length} efiBytes=${efiBytes.length} efiSha256=${sha256(efiBytes)} kernelBytes=${kernelBytes.length} kernelSha256=${sha256(kernelBytes)}`,
      );

      // Live gad OVMF 2024.02 KVM positive boot (110 KiB fixture, no STREAM4M.BIN)
      const pos = bootOnOvmf(path.join(work, "BOOTX64.EFI"), path.join(work, "KERNEL.ELF"));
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
        "esphdr 0",
        "espsha 0",
        "boot 1 1 0 110872 110872 1052672 1081344 1052672 1081344",
        "s4m 0 0 0",
        "acpi 0 2 3 5 1",
        "gop 0 1 2 3 4 5 6",
        "update 1 2 3 4 0 0 2 3 4",
        "slots 1 0 7 4 0 7 10 11 2 0",
        "slots2 1 1 1 0 0 0",
        "bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6",
        "bio2 0 1 2 3 0 6 1 4 5 0",
        "dp 0 0 5 2 3 4 6 6 7 4 4",
        "binfo 0 3 2",
        "map 0 ",
        "parked 1",
      ]) {
        assert.ok(pos.log.includes(expected), `missing '${expected}' in positive boot:\n${pos.log}`);
      }
      const posStart = pos.log.indexOf("AIUEOS LOADER");
      console.log("OVMF_POSITIVE_VERDICTS:\n" + pos.log.slice(posStart).trim());

      // Negative control 1: corrupt first byte (e_ident[0] 0x7f -> 0x7e)
      const badFirstPath = path.join(work, "KERNEL-BAD-FIRST.ELF");
      const badFirst = Buffer.from(kernelBytes);
      badFirst[0] ^= 1;
      writeFileSync(badFirstPath, badFirst);
      const neg0 = bootOnOvmf(path.join(work, "BOOTX64.EFI"), badFirstPath);
      assert.equal(neg0.status, 0, neg0.log);
      assert.doesNotMatch(neg0.log, /xstat/, `unexpected xstat in corrupt-first-byte boot:\n${neg0.log}`);
      assert.ok(neg0.log.includes("esp 0 0 3 0 0 2"), `corrupt first byte clause 2 missing:\n${neg0.log}`);
      assert.ok(neg0.log.includes("esphdr 4"), `corrupt first byte esphdr clause 4 missing:\n${neg0.log}`);
      assert.ok(neg0.log.includes("espsha 1"), `corrupt first byte must skip payload hash:\n${neg0.log}`);
      assert.ok(neg0.log.includes("boot 0 0 1 0 110872 0 0 0 0"), `corrupt first byte must skip read/alloc/copy:\n${neg0.log}`);

      // Negative control 2: corrupt ELF magic (e_ident[1] 'E' -> 'F')
      const badKernelPath = path.join(work, "KERNEL-CORRUPT.ELF");
      const badKernel = Buffer.from(kernelBytes);
      badKernel[1] = 0x46;
      writeFileSync(badKernelPath, badKernel);
      const neg1 = bootOnOvmf(path.join(work, "BOOTX64.EFI"), badKernelPath);
      assert.equal(neg1.status, 0, neg1.log);
      assert.doesNotMatch(neg1.log, /xstat/, `unexpected xstat in corrupt-ELF boot:\n${neg1.log}`);
      assert.ok(neg1.log.includes("esp 0 0 3 0 0 2"), `corrupt ELF magic clause 2 missing:\n${neg1.log}`);
      assert.ok(neg1.log.includes("esphdr 4"), `corrupt ELF esphdr clause 4 missing:\n${neg1.log}`);
      assert.ok(neg1.log.includes("espsha 1"), `corrupt ELF must skip payload hash:\n${neg1.log}`);
      assert.ok(neg1.log.includes("boot 0 0 1 0 110872 0 0 0 0"), `corrupt ELF must skip read/alloc/copy:\n${neg1.log}`);

      // Negative control 3: valid ELF structure with tampered header byte (esphdr must refuse)
      const badHdrPath = path.join(work, "KERNEL-BAD-HDR-SHA.ELF");
      const badHdr = Buffer.from(kernelBytes);
      badHdr[15] ^= 1;
      writeFileSync(badHdrPath, badHdr);
      const neg2 = bootOnOvmf(path.join(work, "BOOTX64.EFI"), badHdrPath);
      assert.equal(neg2.status, 0, neg2.log);
      assert.doesNotMatch(neg2.log, /xstat/, `unexpected xstat in tampered-hdr boot:\n${neg2.log}`);
      assert.ok(neg2.log.includes("esp 0 0 3 0 0 0"), neg2.log);
      assert.ok(neg2.log.includes("esphdr 4"), `tampered header esphdr clause 4 missing:\n${neg2.log}`);
      assert.ok(neg2.log.includes("espsha 1"), `tampered header must skip payload hash:\n${neg2.log}`);
      assert.ok(neg2.log.includes("boot 0 0 1 0 110872 0 0 0 0"), `tampered header must skip read/alloc/copy:\n${neg2.log}`);

      // Negative controls 4-7: valid header, single-byte tamper in payload (post-header, middle, tail chunk start, final byte)
      for (const [label, offset] of [
        ["post-header-176", 176],
        ["mid-payload-55436", 55436],
        ["tail-chunk-start-110592", 110592],
        ["final-byte-110871", kernelBytes.length - 1],
      ] as const) {
        const tamperedPath = path.join(work, `KERNEL-TAMPER-${label}.ELF`);
        const tampered = Buffer.from(kernelBytes);
        tampered[offset] ^= 1;
        writeFileSync(tamperedPath, tampered);
        const neg = bootOnOvmf(path.join(work, "BOOTX64.EFI"), tamperedPath);
        assert.equal(neg.status, 0, `${label}: ${neg.log}`);
        assert.doesNotMatch(neg.log, /xstat/, `unexpected xstat in ${label} boot:\n${neg.log}`);
        assert.ok(neg.log.includes("esp 0 0 3 0 0 0"), `${label}:\n${neg.log}`);
        assert.ok(neg.log.includes("esphdr 0"), `${label} header unchanged:\n${neg.log}`);
        assert.ok(neg.log.includes("espsha 4"), `${label} full-payload SHA-256 must refuse with 4:\n${neg.log}`);
        assert.ok(
          neg.log.includes("boot 1 0 0 110872 110872 0 0 0 0"),
          `${label} must refuse before AllocateAddress/CopyMem:\n${neg.log}`,
        );
        console.log(`NEG_CTRL_${label} PASS espsha=4 alloc=0 copy=0`);
      }

      // Negative control 8: oversized KERNEL.ELF (4,194,305 B = 4 MiB KERNEL_BUFFER_SIZE + 1 byte)
      const bigKernelPath = path.join(work, "KERNEL-BIG.ELF");
      writeFileSync(bigKernelPath, Buffer.concat([kernelBytes, Buffer.alloc(STREAM_4M_BYTES + 1 - kernelBytes.length)]));
      const neg3 = bootOnOvmf(path.join(work, "BOOTX64.EFI"), bigKernelPath);
      assert.equal(neg3.status, 0, neg3.log);
      assert.doesNotMatch(neg3.log, /xstat/, `unexpected xstat in oversized-ELF boot:\n${neg3.log}`);
      assert.ok(neg3.log.includes("esphdr 0"), neg3.log);
      assert.ok(neg3.log.includes("espsha 1"), `oversized ELF must skip payload hash:\n${neg3.log}`);
      assert.ok(neg3.log.includes(`boot 1 0 1 0 ${STREAM_4M_BYTES + 1} 0 0 0 0`), `oversized ELF must refuse before read/alloc/copy:\n${neg3.log}`);

      // Full 4 MiB streaming SHA-256 verification (positive + chunk/mid/tail tampers + oversize)
      const s4mBytes = makeStream4mPayload();
      assert.equal(s4mBytes.length, STREAM_4M_BYTES);
      assert.equal(sha256(s4mBytes), STREAM_4M_SHA256);
      const s4mPath = path.join(work, "STREAM4M.BIN");
      writeFileSync(s4mPath, s4mBytes);
      const pos4m = bootOnOvmf(path.join(work, "BOOTX64.EFI"), path.join(work, "KERNEL.ELF"), s4mPath);
      assert.equal(pos4m.status, 0, pos4m.log);
      assert.doesNotMatch(pos4m.log, /xstat/, `unexpected xstat in 4 MiB positive boot:\n${pos4m.log}`);
      assert.ok(pos4m.log.includes(`s4m 1 ${STREAM_4M_BYTES} 0`), `4 MiB streaming SHA-256 must pass:\n${pos4m.log}`);
      assert.ok(pos4m.log.includes("espsha 0"), pos4m.log);
      console.log(`STREAM_4M_POSITIVE PASS bytes=${STREAM_4M_BYTES} sha256=${STREAM_4M_SHA256}`);

      for (const [label, offset] of [
        ["4m-chunk1-4096", 4096],
        ["4m-mid-2097152", 2097152],
        ["4m-tail-4194303", STREAM_4M_BYTES - 1],
      ] as const) {
        const bad4mPath = path.join(work, `STREAM4M-${label}.BIN`);
        const bad4m = Buffer.from(s4mBytes);
        bad4m[offset] ^= 1;
        writeFileSync(bad4mPath, bad4m);
        const neg4m = bootOnOvmf(path.join(work, "BOOTX64.EFI"), path.join(work, "KERNEL.ELF"), bad4mPath);
        assert.equal(neg4m.status, 0, `${label}: ${neg4m.log}`);
        assert.doesNotMatch(neg4m.log, /xstat/, `unexpected xstat in ${label} boot:\n${neg4m.log}`);
        assert.ok(
          neg4m.log.includes(`s4m 1 ${STREAM_4M_BYTES} 4`),
          `${label} must fail closed with clause 4:\n${neg4m.log}`,
        );
        console.log(`NEG_CTRL_${label} PASS s4m=1/${STREAM_4M_BYTES}/4`);
      }

      const big4mPath = path.join(work, "STREAM4M-OVER.BIN");
      writeFileSync(big4mPath, Buffer.concat([s4mBytes, Buffer.from([0])]));
      const negOver4m = bootOnOvmf(path.join(work, "BOOTX64.EFI"), path.join(work, "KERNEL.ELF"), big4mPath);
      assert.equal(negOver4m.status, 0, negOver4m.log);
      assert.doesNotMatch(negOver4m.log, /xstat/, `unexpected xstat in 4 MiB oversize boot:\n${negOver4m.log}`);
      assert.ok(negOver4m.log.includes("s4m 1 0 3"), `4 MiB + 1 B must refuse pre-read with clause 3:\n${negOver4m.log}`);
      console.log(`NEG_CTRL_4m-oversize PASS s4m=1/0/3`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
