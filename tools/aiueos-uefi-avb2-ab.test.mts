// Live pure-Kotoba AVB 2.0 verified-boot & A/B slot verification on gad OVMF 2024.02 KVM
// inside 14-module BOOTX64.EFI (os-avb2-ab-kvm, KOTOBA-1045 / KOTOBA-1048).
// Preserves KOTOBA-1129 fail-closed policy: ZERO embedded public or test RSA keys.
//
// Run on gad: AIUEOS_AMU_SOURCE=/home/gad/work/kotoba-1047-pin-4ca9a625/amu node --test --test-concurrency=1 tools/aiueos-uefi-avb2-ab.test.mts

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BOOTCTRL_OFFSET, FIXTURE_PATH, crc32, readPartitions } from "../lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3-avb-fixture.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AIUEOS_DIR = path.join(ROOT, "lib/kotoba.aiueos/os/aiueos");
const PINS_PATH = path.join(ROOT, "scripts/native-ci-inputs.json");

const ALL_14_MODULES = [
  "aiueos/uefi/console.kotoba", "aiueos/uefi/elf.kotoba", "aiueos/uefi/exit.kotoba",
  "aiueos/uefi/fs.kotoba", "aiueos/uefi/integrity.kotoba", "aiueos/uefi/memory.kotoba",
  "aiueos/lib/sha256_stream.kotoba", "aiueos/uefi/acpi.kotoba", "aiueos/uefi/gop.kotoba",
  "aiueos/uefi/boot_info.kotoba", "aiueos/uefi/update_gate.kotoba", "aiueos/uefi/model_slots.kotoba",
  "aiueos/uefi/block_io.kotoba", "aiueos/uefi/avb2_ab.kotoba",
] as const;

const FORBIDDEN_TEST_MODULUS_PREFIX = Buffer.from([
  0xb2, 0xf3, 0x95, 0x6b, 0xa4, 0x1f, 0x54, 0xce,
  0xc4, 0x8b, 0x46, 0x45, 0x59, 0x07, 0xf7, 0xaa,
]);

const sha256 = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");

function makePattern(length: number, a: number, b: number, c: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  for (let i = 0; i < length; i++) buf[i] = (i * a + (i >>> 8) * b + (i >>> 16) * c) & 0xff;
  return buf;
}

function resolveAmu(): { compilerPath: string; revision: string } {
  const pins = JSON.parse(readFileSync(PINS_PATH, "utf8")) as {
    amu: { revision: string; files: Record<string, { bytes: number; sha256: string }> };
  };
  const amuRoot = process.env.AIUEOS_AMU_SOURCE || path.join(ROOT, "_native/amu");
  const rel = "bin/amu-linux-x86_64";
  const compilerPath = path.join(amuRoot, rel);
  assert.ok(existsSync(compilerPath), `Missing pinned Amu at ${compilerPath}`);
  const actual = readFileSync(compilerPath);
  assert.equal(actual.length, pins.amu.files[rel].bytes);
  assert.equal(sha256(actual), pins.amu.files[rel].sha256);
  return { compilerPath, revision: pins.amu.revision };
}

function runAmu(compilerPath: string, cwd: string, args: readonly string[]): { status: number; stderr: string } {
  const r = spawnSync(compilerPath, [...args], {
    cwd,
    env: { PATH: "/nonexistent", KEXE_STACK_BYTES: "8388608", KEXE_CAP_RESOURCES_35: cwd },
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return { status: r.status ?? 1, stderr: r.stderr ?? "" };
}

function buildLock(work: string, entryRel: string, fileRels: readonly string[]): { lockFile: string; lockSha: string; entryArg: string; libArg: string } {
  const mapPath = (rel: string) => path.join(work, rel.slice(1));
  const entryArg = mapPath(entryRel);
  const libArg = mapPath("/lib");
  const all = [entryRel, ...fileRels].sort();
  const body = `KSL1\nentry ${entryArg}\nroot ${libArg}\n` +
    all.map((rel) => `file ${sha256(readFileSync(path.join(work, rel.slice(1))))} ${mapPath(rel)}\n`).join("");
  const name = `lock-${sha256(entryRel).slice(0, 8)}.ksl`;
  writeFileSync(path.join(work, name), body);
  return { lockFile: mapPath(`/${name}`), lockSha: sha256(body), entryArg, libArg };
}

function makeRealKernel(fixtureBytes: Buffer): Buffer {
  const text = fixtureBytes.subarray(0x1000, 0x1000 + 0x1fd);
  const data = fixtureBytes.subarray(0x8000, 0x8000 + 0x13000);
  const rodata = makePattern(0x0f000, 19, 41, 11);
  const ktext = makePattern(0x1f0000, 29, 17, 53);
  const buf = Buffer.alloc(0x21a000, 0);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).copy(buf, 0);
  buf.writeUInt16LE(2, 16); buf.writeUInt16LE(62, 18); buf.writeUInt32LE(1, 20);
  buf.writeBigUInt64LE(0x101000n, 24); buf.writeBigUInt64LE(64n, 32);
  buf.writeUInt16LE(64, 52); buf.writeUInt16LE(56, 54); buf.writeUInt16LE(6, 56);
  const phdrs: ReadonlyArray<[number, number, bigint, bigint, bigint, bigint, bigint, bigint]> = [
    [1, 5, 0x001000n, 0x101000n, 0x101000n, BigInt(text.length), BigInt(text.length), 0x1000n],
    [1, 6, 0x008000n, 0x108000n, 0x108000n, BigInt(data.length), 0x026000n, 0x1000n],
    [1, 4, 0x01b000n, 0x1a6000n, 0x1a6000n, BigInt(rodata.length), BigInt(rodata.length), 0x1000n],
    [1, 6, 0x02a000n, 0x200000n, 0x200000n, 0n, 0x200000n, 0x1000n],
    [1, 5, 0x02a000n, 0x600000n, 0x600000n, BigInt(ktext.length), BigInt(ktext.length), 0x1000n],
    [0x6474e551, 6, 0n, 0n, 0n, 0n, 0n, 16n],
  ];
  phdrs.forEach(([t, f, o, v, p, fs, ms, a], i) => {
    const q = 64 + i * 56;
    buf.writeUInt32LE(t, q); buf.writeUInt32LE(f, q + 4);
    buf.writeBigUInt64LE(o, q + 8); buf.writeBigUInt64LE(v, q + 16); buf.writeBigUInt64LE(p, q + 24);
    buf.writeBigUInt64LE(fs, q + 32); buf.writeBigUInt64LE(ms, q + 40); buf.writeBigUInt64LE(a, q + 48);
  });
  text.copy(buf, 0x001000); data.copy(buf, 0x008000); rodata.copy(buf, 0x01b000); ktext.copy(buf, 0x02a000);
  return buf;
}

function compileLoader(compilerPath: string, work: string, overrides: Record<string, string> = {}): { ok: boolean; efiPath: string; stderr: string } {
  mkdirSync(path.join(work, "uefi"), { recursive: true });
  const loaderDst = path.join(work, "uefi/loader-firmware.kotoba");
  const loaderSrc = overrides["uefi/loader-firmware.kotoba"] ?? readFileSync(path.join(AIUEOS_DIR, "uefi/loader-firmware.kotoba"), "utf8");
  writeFileSync(loaderDst, loaderSrc);
  const libRels: string[] = [];
  for (const rel of ALL_14_MODULES) {
    const dst = path.join(work, "lib", rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    const src = overrides[rel] ?? readFileSync(path.join(AIUEOS_DIR, "kotoba", rel), "utf8");
    writeFileSync(dst, src);
    libRels.push(`/lib/${rel}`);
  }
  const lock = buildLock(work, "/uefi/loader-firmware.kotoba", libRels);
  const efiPath = path.join(work, "BOOTX64.EFI");
  const r = runAmu(compilerPath, work, [
    "compile", lock.entryArg, "--target", "x86_64-aiueos-uefi-v1",
    "--source-path", lock.libArg, "--source-lock", lock.lockFile,
    "--source-lock-sha256", lock.lockSha, "--fuel", "4294967296", "--output", efiPath,
  ]);
  return { ok: r.status === 0 && existsSync(efiPath), efiPath, stderr: r.stderr };
}

async function bootOvmf(efiPath: string, kernelPath: string, initrdPath: string, avbPath: string | null): Promise<{ status: number | string; log: string }> {
  const d = mkdtempSync(path.join(os.tmpdir(), "aiueos-uefi-avb2-"));
  try {
    mkdirSync(path.join(d, "boot/EFI/BOOT"), { recursive: true });
    mkdirSync(path.join(d, "boot/EFI/AIUEOS"), { recursive: true });
    copyFileSync(efiPath, path.join(d, "boot/EFI/BOOT/BOOTX64.EFI"));
    copyFileSync(kernelPath, path.join(d, "boot/EFI/AIUEOS/KERNEL.ELF"));
    copyFileSync(initrdPath, path.join(d, "boot/EFI/AIUEOS/INITRD.IMG"));
    if (avbPath) copyFileSync(avbPath, path.join(d, "boot/EFI/AIUEOS/AVB2.IMG"));
    copyFileSync("/usr/share/OVMF/OVMF_VARS_4M.fd", path.join(d, "vars.fd"));
    const serialPath = path.join(d, "serial.log");
    const proc = spawn("qemu-system-x86_64", [
      "-enable-kvm", "-m", "256", "-machine", "q35",
      "-drive", "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd",
      "-drive", `if=pflash,format=raw,file=${path.join(d, "vars.fd")}`,
      "-drive", `format=raw,file=fat:rw:${path.join(d, "boot")}`,
      "-display", "none", "-serial", `file:${serialPath}`,
      "-net", "none", "-no-reboot",
    ], { stdio: "ignore" });
    let exited: number | null = null;
    proc.once("exit", (code) => { exited = code ?? 1; });
    const deadline = Date.now() + 45_000;
    let log = "";
    while (Date.now() < deadline && exited === null) {
      await new Promise((res) => setTimeout(res, 150));
      if (existsSync(serialPath)) {
        log = readFileSync(serialPath).toString("latin1");
        if (log.includes("handoff 1\r\n") || log.includes("handoff 1\n")) {
          proc.kill("SIGKILL");
          return { status: "handoff-halted", log };
        }
      }
    }
    if (exited === null) { proc.kill("SIGKILL"); return { status: "timeout", log }; }
    if (existsSync(serialPath)) log = readFileSync(serialPath).toString("latin1");
    return { status: exited, log };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

function recomputeVbmetaAuthHash(d: Buffer, vbOff: number): void {
  const authSz = Number(d.readBigUInt64BE(vbOff + 12));
  const auxSz = Number(d.readBigUInt64BE(vbOff + 20));
  const hOff = Number(d.readBigUInt64BE(vbOff + 32));
  createHash("sha256")
    .update(d.subarray(vbOff, vbOff + 256))
    .update(d.subarray(vbOff + 256 + authSz, vbOff + 256 + authSz + auxSz))
    .digest()
    .copy(d, vbOff + 256 + hOff);
}

describe("pure-Kotoba AVB 2.0 & A/B slot engine in BOOTX64.EFI on gad OVMF KVM", () => {
  it("runs positive boot, 10 live negative controls, KOTOBA-1129 zero-key audit, and 8 live mutant kills", async () => {
    assert.ok(process.platform === "linux" && existsSync("/usr/share/OVMF/OVMF_CODE_4M.fd"), "Run on gad with OVMF KVM");
    const { compilerPath, revision } = resolveAmu();
    const work = mkdtempSync(path.join(os.tmpdir(), "uefi-avb2-suite-"));
    try {
      const fxDir = path.join(work, "fx");
      mkdirSync(fxDir, { recursive: true });
      copyFileSync(path.join(AIUEOS_DIR, "uefi/boot-fixture-firmware.kotoba"), path.join(fxDir, "boot-fixture-firmware.kotoba"));
      const fxPath = path.join(work, "FIXTURE.ELF");
      const fxSrc = path.join(fxDir, "boot-fixture-firmware.kotoba");
      const fxRes = runAmu(compilerPath, work, [
        "compile", fxSrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "image",
        "--fuel", "32768", "--output", fxPath,
      ]);
      assert.equal(fxRes.status, 0, fxRes.stderr);
      const kernelPath = path.join(work, "KERNEL.ELF");
      writeFileSync(kernelPath, makeRealKernel(readFileSync(fxPath)));
      const initrdPath = path.join(work, "INITRD.IMG");
      writeFileSync(initrdPath, makePattern(4 * 1024 * 1024, 37, 13, 7));

      const built = compileLoader(compilerPath, path.join(work, "pos"));
      assert.equal(built.ok, true, built.stderr);
      const efiBytes = readFileSync(built.efiPath);
      assert.equal(efiBytes.includes(FORBIDDEN_TEST_MODULUS_PREFIX), false, "KOTOBA-1129: test RSA modulus must not appear in BOOTX64.EFI");
      for (const rel of ALL_14_MODULES) {
        const src = readFileSync(path.join(AIUEOS_DIR, "kotoba", rel));
        assert.equal(src.includes(FORBIDDEN_TEST_MODULUS_PREFIX), false, `KOTOBA-1129: forbidden key in ${rel}`);
      }
      console.log(`UEFI_AVB2_BUILD amu=${revision.slice(0, 8)} efiBytes=${efiBytes.length} efiSha256=${sha256(efiBytes)}`);

      // Positive boot (real AOSP avbtool 1.4.0 avb2-ab-disk.img on ESP).
      const pos = await bootOvmf(built.efiPath, kernelPath, initrdPath, FIXTURE_PATH);
      assert.doesNotMatch(pos.log, /xstat/, pos.log);
      assert.ok(pos.log.includes("avb2 1 0 53248 53248 0 0 0 0 17 512 66305 -1450 398 1"), pos.log);
      assert.ok(pos.log.includes("avb2pol 1 2 5 0 5 6 2"), pos.log);
      assert.ok(pos.log.includes("handoff 1"), pos.log);
      console.log("OVMF_AVB2_POSITIVE PASS avb2=0/512/66305/-1450/398/1 avb2pol=1/2/5/0/5/6/2 handoff=1");

      // 10 live negative controls (all must fail closed with handoff 0, QEMU_RC=0).
      const orig = readFileSync(FIXTURE_PATH);
      const parts = Object.fromEntries(readPartitions(orig).map((p) => [p.name, p]));
      const negs: ReadonlyArray<{ name: string; avb: Buffer | null; want: string }> = [
        { name: "avb2-missing", avb: null, want: "avb2 0 1 0 0 " },
        { name: "avb2-oversized", avb: Buffer.concat([orig, Buffer.alloc(65537 - orig.length, 0xaa)]), want: "avb2 1 1 0 65537 " },
        { name: "avb2-bad-container-magic", avb: (() => { const d = Buffer.from(orig); d[0] ^= 1; return d; })(), want: "avb2 1 0 53248 53248 2 " },
        { name: "avb2-bad-bcab-crc", avb: (() => { const d = Buffer.from(orig); const o = parts.misc.offset + BOOTCTRL_OFFSET; d[o + 14] ^= 1; assert.notEqual(crc32(d.subarray(o, o + 28)), d.readUInt32LE(o + 28)); return d; })(), want: "avb2 1 0 53248 53248 0 5 " },
        { name: "avb2-vbmeta-a-alg-none", avb: (() => { const d = Buffer.from(orig); d.writeUInt32BE(0, parts.vbmeta_a.offset + 28); recomputeVbmetaAuthHash(d, parts.vbmeta_a.offset); return d; })(), want: " 0 0 15 " },
        { name: "avb2-vbmeta-a-flags-disabled", avb: (() => { const d = Buffer.from(orig); d.writeUInt32BE(2, parts.vbmeta_a.offset + 120); recomputeVbmetaAuthHash(d, parts.vbmeta_a.offset); return d; })(), want: " 0 0 16 " },
        { name: "avb2-vbmeta-a-auth-hash", avb: (() => { const d = Buffer.from(orig); const hOff = Number(d.readBigUInt64BE(parts.vbmeta_a.offset + 32)); d[parts.vbmeta_a.offset + 256 + hOff] ^= 1; return d; })(), want: " 0 0 20 " },
        { name: "avb2-boot-a-tamper", avb: (() => { const d = Buffer.from(orig); d[parts.boot_a.offset + 123] ^= 1; return d; })(), want: " 0 0 25 " },
        { name: "avb2-boot-b-tamper", avb: (() => { const d = Buffer.from(orig); d[parts.boot_b.offset + 456] ^= 1; return d; })(), want: " 0 0 0 25 " },
        { name: "avb2-vbmeta-b-rb-downgrade", avb: (() => { const d = Buffer.from(orig); d.writeBigUInt64BE(2n, parts.vbmeta_b.offset + 112); recomputeVbmetaAuthHash(d, parts.vbmeta_b.offset); return d; })(), want: " 512 -1450 -1450 " },
      ];
      const negPaths: Record<string, string> = {};
      for (const tc of negs) {
        let p: string | null = null;
        if (tc.avb) { p = path.join(work, `${tc.name}.img`); writeFileSync(p, tc.avb); negPaths[tc.name] = p; }
        const r = await bootOvmf(built.efiPath, kernelPath, initrdPath, p);
        assert.equal(r.status, 0, `${tc.name}: rc=${r.status}\n${r.log}`);
        assert.ok(r.log.includes(tc.want), `${tc.name}: missing '${tc.want}'\n${r.log}`);
        assert.ok(r.log.includes("handoff 0"), `${tc.name}: must fail closed with handoff 0\n${r.log}`);
        console.log(`NEG_CTRL_${tc.name} PASS handoff=0`);
      }

      // 8 live OVMF KVM mutants (every security check must change live verdict!).
      const avbSrc = readFileSync(path.join(AIUEOS_DIR, "kotoba/aiueos/uefi/avb2_ab.kotoba"), "utf8");
      const loaderSrc = readFileSync(path.join(AIUEOS_DIR, "uefi/loader-firmware.kotoba"), "utf8");
      const mutants: ReadonlyArray<{ id: string; file: string; from: string; to: string; avbKey: string | null; unkilledWant: string }> = [
        { id: "M30-avb-skip-bcab-crc", file: "aiueos/uefi/avb2_ab.kotoba", from: "(if (= (mslots/crc32-range m mwin off 28) (m-le32 m mwin (+ off 28))) 0 5)", to: "0", avbKey: "avb2-bad-bcab-crc", unkilledWant: "avb2 1 0 53248 53248 0 5 " },
        { id: "M31-avb-allow-alg-none", file: "aiueos/uefi/avb2_ab.kotoba", from: "(or (<= alg 0) (> alg 7)) 5", to: "(or (< alg 0) (> alg 7)) 5", avbKey: "avb2-vbmeta-a-alg-none", unkilledWant: " 0 0 15 " },
        { id: "M32-avb-skip-flags-zero", file: "aiueos/uefi/avb2_ab.kotoba", from: "(not (= flags 0)) 6", to: "false 6", avbKey: "avb2-vbmeta-a-flags-disabled", unkilledWant: " 0 0 16 " },
        { id: "M33-avb-skip-rollback-floor", file: "aiueos/uefi/avb2_ab.kotoba", from: "(or (not (= rbloc 0)) (< floor 0) (< rb 0) (< rb floor)) 7", to: "false 7", avbKey: null, unkilledWant: "handoff 1" },
        { id: "M34-avb-skip-auth-sha256", file: "aiueos/uefi/avb2_ab.kotoba", from: "(verify-boot-hash d dlen boff bsz (+ aux-abs d-off) d-sz st)\n              20", to: "(verify-boot-hash d dlen boff bsz (+ aux-abs d-off) d-sz st)\n              0", avbKey: "avb2-vbmeta-a-auth-hash", unkilledWant: " 0 0 20 " },
        { id: "M35-avb-skip-boot-sha256", file: "aiueos/uefi/avb2_ab.kotoba", from: "(if (= (+ (ct-eq32-loop st d dlen dig-abs 0 0) (* 0 f0)) 1) 0 25)", to: "0", avbKey: "avb2-boot-a-tamper", unkilledWant: " 0 0 25 " },
        { id: "M36-avb-allow-test-key", file: "aiueos/uefi/avb2_ab.kotoba", from: "(let [ur (ugate/update-reason key-configured is-test-key 100 256)]", to: "(let [ur (ugate/update-reason key-configured 0 100 256)]", avbKey: null, unkilledWant: "avb2pol 1 2 5 0 5 6 2" },
        { id: "M37-handoff-ignores-avb", file: "uefi/loader-firmware.kotoba", from: "(both live-avb-ok (both (equals bi-live-r 0)", to: "(both 1 (both (equals bi-live-r 0)", avbKey: "avb2-boot-a-tamper", unkilledWant: "handoff 0" },
      ];
      for (const m of mutants) {
        const base = m.file === "uefi/loader-firmware.kotoba" ? loaderSrc : avbSrc;
        assert.ok(base.includes(m.from), `${m.id}: snippet not found`);
        const mb = compileLoader(compilerPath, path.join(work, `mut-${m.id}`), { [m.file]: base.replace(m.from, m.to) });
        assert.equal(mb.ok, true, `${m.id} failed to compile: ${mb.stderr}`);
        const mr = await bootOvmf(mb.efiPath, kernelPath, initrdPath, m.avbKey ? negPaths[m.avbKey] : FIXTURE_PATH);
        assert.equal(mr.log.includes(m.unkilledWant), false, `${m.id} survived (still saw '${m.unkilledWant}')!\n${mr.log}`);
        console.log(`MUTANT_KILLED ${m.id}`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
