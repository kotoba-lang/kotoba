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

const NEW_7_MODULES = [
  "aiueos/uefi/acpi.kotoba", "aiueos/uefi/gop.kotoba", "aiueos/uefi/boot_info.kotoba",
  "aiueos/uefi/update_gate.kotoba", "aiueos/uefi/model_slots.kotoba",
  "aiueos/uefi/block_io.kotoba", "aiueos/uefi/avb2_ab.kotoba",
] as const;
const ALL_14_MODULES = [...ORIGINAL_7_MODULES, ...NEW_7_MODULES] as const;
const AVB2_FIXTURE_PATH = path.join(AIUEOS_DIR, "m3-zygote-art-kernel-link/fixtures/avb2-ab-disk.img");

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

const MAX_STREAM_BYTES = 4 * 1024 * 1024; // 4 MiB (1,024 pages), matches uefi/main.c KERNEL_BUFFER_SIZE
const EXPECTED_INITRD_SHA256 = "d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28";
const REAL_KERNEL_BYTES = 0x21a000; // 2,203,648 B (~2.10 MiB), 6-PHDR (5 PT_LOAD + PT_GNU_STACK)
const EXPECTED_REAL_KERNEL_HDR4K_SHA256 = "8f4a061a9fb069bc3c28f5885d6fa662e5aa974b9a6857f831b910a6166c0023";
const EXPECTED_REAL_KERNEL_SHA256 = "eeafce4caecd83eae66bd01e3aab85fd1268e65fa00551569c59ac4e4a125b9c";
const EXPECTED_REAL_RODATA_SHA256 = "7dabe24bdbc76963bb76ace6a98167037d31834e0b06bcb6a964894f6af3d0bb";
const EXPECTED_REAL_KTEXT_SHA256 = "901fb2363d36868efad3332be994dee98b189e3df1b4913e8d239fcd1cde9afe";
const EXPECTED_REAL_DATA_SHA256 = "7137c02332a37ca9b5b24d467ced312b9c243182228b55b1b793a23ec50107a4";

function makeDeterministicPattern(length: number, a: number, b: number, c: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  for (let i = 0; i < length; i++) {
    buf[i] = (i * a + (i >>> 8) * b + (i >>> 16) * c) & 0xff;
  }
  return buf;
}

function makeDeterministicInitrd4M(): Buffer {
  return makeDeterministicPattern(MAX_STREAM_BYTES, 37, 13, 7);
}

// Synthesize a deterministic 2,203,648 B (~2.10 MiB), 6-PHDR (5 PT_LOAD + PT_GNU_STACK),
// .bss-bearing ELF64 matching AIUEOS kernel/linker.ld, wrapping the exact Amu-compiled
// boot-fixture-firmware.kotoba .text (0x1fd B) and .data (0x13000 B) bytes (zero C/asm).
function makeRealSizedKernelElf(fixtureBytes: Buffer): {
  elf: Buffer;
  rodata: Buffer;
  ktext: Buffer;
  data: Buffer;
} {
  assert.equal(fixtureBytes.length, 110872);
  const text = fixtureBytes.subarray(0x1000, 0x1000 + 0x1fd);
  const data = fixtureBytes.subarray(0x8000, 0x8000 + 0x13000);
  const rodata = makeDeterministicPattern(0x0f000, 19, 41, 11);
  const ktext = makeDeterministicPattern(0x1f0000, 29, 17, 53);
  const buf = Buffer.alloc(REAL_KERNEL_BYTES, 0);

  // ELF64 header
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).copy(buf, 0);
  buf.writeUInt16LE(2, 16); // ET_EXEC
  buf.writeUInt16LE(62, 18); // EM_X86_64
  buf.writeUInt32LE(1, 20); // EV_CURRENT
  buf.writeBigUInt64LE(0x101000n, 24); // e_entry
  buf.writeBigUInt64LE(64n, 32); // e_phoff
  buf.writeUInt16LE(64, 52); // e_ehsize
  buf.writeUInt16LE(56, 54); // e_phentsize
  buf.writeUInt16LE(6, 56); // e_phnum

  const phdrs: ReadonlyArray<[number, number, bigint, bigint, bigint, bigint, bigint, bigint]> = [
    [1, 5, 0x001000n, 0x101000n, 0x101000n, BigInt(text.length), BigInt(text.length), 0x1000n], // .text R-X
    [1, 6, 0x008000n, 0x108000n, 0x108000n, BigInt(data.length), 0x026000n, 0x1000n], // .data + .bss RW-
    [1, 4, 0x01b000n, 0x1a6000n, 0x1a6000n, BigInt(rodata.length), BigInt(rodata.length), 0x1000n], // .rodata R--
    [1, 6, 0x02a000n, 0x200000n, 0x200000n, 0n, 0x200000n, 0x1000n], // .high_bss NOLOAD RW- (avoids BOOTX64.EFI at 0x400000)
    [1, 5, 0x02a000n, 0x600000n, 0x600000n, BigInt(ktext.length), BigInt(ktext.length), 0x1000n], // .kotoba_text R-X
    [0x6474e551, 6, 0n, 0n, 0n, 0n, 0n, 16n], // PT_GNU_STACK
  ];
  phdrs.forEach(([type, flags, off, vaddr, paddr, filesz, memsz, align], idx) => {
    const p = 64 + idx * 56;
    buf.writeUInt32LE(type, p + 0);
    buf.writeUInt32LE(flags, p + 4);
    buf.writeBigUInt64LE(off, p + 8);
    buf.writeBigUInt64LE(vaddr, p + 16);
    buf.writeBigUInt64LE(paddr, p + 24);
    buf.writeBigUInt64LE(filesz, p + 32);
    buf.writeBigUInt64LE(memsz, p + 40);
    buf.writeBigUInt64LE(align, p + 48);
  });

  text.copy(buf, 0x001000);
  data.copy(buf, 0x008000);
  rodata.copy(buf, 0x01b000);
  ktext.copy(buf, 0x02a000);
  return { elf: buf, rodata, ktext, data };
}

function bootOnOvmf(efiPath: string, kernelPath: string, initrdPath?: string): { status: number | string; log: string } {
  const isLocalGad = process.platform === "linux" && existsSync("/usr/share/OVMF/OVMF_CODE_4M.fd");
  if (isLocalGad) {
    const d = mkdtempSync(path.join(os.tmpdir(), "aiueos-uefi-pe32-"));
    try {
      mkdirSync(path.join(d, "boot/EFI/BOOT"), { recursive: true });
      mkdirSync(path.join(d, "boot/EFI/AIUEOS"), { recursive: true });
      copyFileSync(efiPath, path.join(d, "boot/EFI/BOOT/BOOTX64.EFI"));
      copyFileSync(kernelPath, path.join(d, "boot/EFI/AIUEOS/KERNEL.ELF"));
      if (initrdPath) copyFileSync(initrdPath, path.join(d, "boot/EFI/AIUEOS/INITRD.IMG"));
      copyFileSync(AVB2_FIXTURE_PATH, path.join(d, "boot/EFI/AIUEOS/AVB2.IMG"));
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

function bootOnOvmfQmp(efiPath: string, kernelPath: string, initrdPath: string): {
  haltedInKernel: boolean;
  exitedRc: number | string;
  log: string;
  rip: string;
  rax: string;
  rdi: string;
  rsp: string;
  savedBinfoPtr: string;
  binfo: {
    magic: string;
    version: number;
    mmap: number;
    msize: number;
    dsize: number;
    dver: number;
    rsdp: number;
    fbBase: number;
    fbSize: number;
    fbW: number;
    fbH: number;
    fbStride: number;
    fbFmt: number;
    initrdBase: number;
    initrdSize: number;
    rt: number;
  } | null;
  initrdSamples: { head16: string; mid16: string; tail16: string } | null;
  segments: {
    dataSha256: string;
    bssZero: boolean;
    bssLen: number;
    rodataSha256: string;
    highBssZero: boolean;
    highBssLen: number;
    ktextSha256: string;
  } | null;
  rsdp: { sig: string; rev: number; len: number; csum20: number; csumExt: number } | null;
} {
  const isLocalGad = process.platform === "linux" && existsSync("/usr/share/OVMF/OVMF_CODE_4M.fd");
  assert.ok(isLocalGad, "QMP kernel-handoff boot must run on gad (linux with /usr/share/OVMF/OVMF_CODE_4M.fd)");
  const d = mkdtempSync(path.join(os.tmpdir(), "aiueos-uefi-handoff-"));
  try {
    mkdirSync(path.join(d, "boot/EFI/BOOT"), { recursive: true });
    mkdirSync(path.join(d, "boot/EFI/AIUEOS"), { recursive: true });
    copyFileSync(efiPath, path.join(d, "boot/EFI/BOOT/BOOTX64.EFI"));
    copyFileSync(kernelPath, path.join(d, "boot/EFI/AIUEOS/KERNEL.ELF"));
    copyFileSync(initrdPath, path.join(d, "boot/EFI/AIUEOS/INITRD.IMG"));
    copyFileSync(AVB2_FIXTURE_PATH, path.join(d, "boot/EFI/AIUEOS/AVB2.IMG"));
    copyFileSync("/usr/share/OVMF/OVMF_VARS_4M.fd", path.join(d, "vars.fd"));
    const py = [
      "import json, re, socket, struct, subprocess, time",
      "from pathlib import Path",
      `d = Path(${JSON.stringify(d)})`,
      "def qmp_cmd(s, cmd, args=None):",
      "  msg = {'execute': cmd}",
      "  if args is not None: msg['arguments'] = args",
      "  s.sendall((json.dumps(msg) + '\\n').encode())",
      "  buf = b''",
      "  while True:",
      "    c = s.recv(65536)",
      "    if not c: break",
      "    buf += c",
      "    lines = buf.split(b'\\n'); buf = lines[-1]",
      "    for line in lines[:-1]:",
      "      if not line.strip(): continue",
      "      o = json.loads(line.decode())",
      "      if 'return' in o or 'error' in o: return o",
      "  raise RuntimeError('QMP closed')",
      "def hmp(s, line):",
      "  r = qmp_cmd(s, 'human-monitor-command', {'command-line': line})",
      "  assert 'return' in r, r",
      "  return r['return']",
      "qmp_sock = d / 'qmp.sock'",
      "serial = d / 'serial.log'",
      "cmd = ['qemu-system-x86_64', '-enable-kvm', '-m', '256', '-machine', 'q35',",
      "  '-drive', 'if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd',",
      "  '-drive', 'if=pflash,format=raw,file=' + str(d / 'vars.fd'),",
      "  '-drive', 'format=raw,file=fat:rw:' + str(d / 'boot'),",
      "  '-display', 'none', '-serial', 'file:' + str(serial),",
      "  '-qmp', 'unix:' + str(qmp_sock) + ',server,nowait', '-net', 'none', '-no-reboot']",
      "p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)",
      "res = {'haltedInKernel': False, 'exitedRc': 'running', 'log': '', 'rip': '', 'rax': '', 'rdi': '', 'rsp': '', 'savedBinfoPtr': '', 'binfo': None, 'initrdSamples': None, 'segments': None, 'rsdp': None}",
      "try:",
      "  t0 = time.time()",
      "  while not qmp_sock.exists() and time.time() - t0 < 15 and p.poll() is None: time.sleep(0.05)",
      "  if p.poll() is not None:",
      "    res['exitedRc'] = p.returncode",
      "  else:",
      "    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); s.settimeout(5); s.connect(str(qmp_sock))",
      "    s.recv(65536); qmp_cmd(s, 'qmp_capabilities')",
      "    t1 = time.time()",
      "    while time.time() - t1 < 30:",
      "      if p.poll() is not None:",
      "        res['exitedRc'] = p.returncode; break",
      "      txt = serial.read_bytes().decode('latin-1') if serial.exists() else ''",
      "      if 'handoff ' in txt:",
      "        time.sleep(0.5)",
      "        if p.poll() is not None:",
      "          res['exitedRc'] = p.returncode; break",
      "        qmp_cmd(s, 'stop')",
      "        regs = hmp(s, 'info registers')",
      "        mr = lambda k: (re.search(k + r'=([0-9a-fA-F]{16})', regs).group(1).lower() if re.search(k + r'=([0-9a-fA-F]{16})', regs) else '')",
      "        res['rip'], res['rax'], res['rdi'], res['rsp'] = mr('RIP'), mr('RAX'), mr('RDI'), mr('RSP')",
      "        res['haltedInKernel'] = ('HLT=1' in regs) and ('CPL=0' in regs)",
      "        saved = hmp(s, 'xp /1gx 0x108050')",
      "        ms = re.search(r'0x([0-9a-fA-F]+)', saved.split(':')[-1])",
      "        res['savedBinfoPtr'] = ms.group(1).lower().zfill(16) if ms else ''",
      "        if res['rdi']:",
      "          baddr = int(res['rdi'], 16)",
      "          qmp_cmd(s, 'pmemsave', {'val': baddr, 'size': 232, 'filename': str(d / 'binfo.bin')})",
      "          bi = (d / 'binfo.bin').read_bytes()",
      "          magic, ver, mmap, msize, dsize, dver, rsdp, fb_base, fb_size, fw, fh, fs, ff, ib, isz, rt = struct.unpack_from('<QQQQQQQQQIIIIQQQ', bi, 0)",
      "          res['binfo'] = {'magic': f'{magic:016x}', 'version': ver, 'mmap': mmap, 'msize': msize, 'dsize': dsize, 'dver': dver, 'rsdp': rsdp, 'fbBase': fb_base, 'fbSize': fb_size, 'fbW': fw, 'fbH': fh, 'fbStride': fs, 'fbFmt': ff, 'initrdBase': ib, 'initrdSize': isz, 'rt': rt}",
      "          if ib and isz == 4194304:",
      "            qmp_cmd(s, 'pmemsave', {'val': ib, 'size': 16, 'filename': str(d / 'ih.bin')})",
      "            qmp_cmd(s, 'pmemsave', {'val': ib + 2097152, 'size': 16, 'filename': str(d / 'im.bin')})",
      "            qmp_cmd(s, 'pmemsave', {'val': ib + isz - 16, 'size': 16, 'filename': str(d / 'it.bin')})",
      "            res['initrdSamples'] = {'head16': (d / 'ih.bin').read_bytes().hex(), 'mid16': (d / 'im.bin').read_bytes().hex(), 'tail16': (d / 'it.bin').read_bytes().hex()}",
      "          if rsdp:",
      "            qmp_cmd(s, 'pmemsave', {'val': rsdp, 'size': 36, 'filename': str(d / 'rsdp.bin')})",
      "            rb = (d / 'rsdp.bin').read_bytes()",
      "            rlen = struct.unpack_from('<I', rb, 20)[0]",
      "            res['rsdp'] = {'sig': rb[:8].decode('latin-1'), 'rev': rb[15], 'len': rlen, 'csum20': sum(rb[:20]) & 255, 'csumExt': sum(rb[:min(rlen, 36)]) & 255}",
      "          import hashlib",
      "          qmp_cmd(s, 'pmemsave', {'val': 0x108000, 'size': 0x13000, 'filename': str(d / 'seg_data.bin')})",
      "          qmp_cmd(s, 'pmemsave', {'val': 0x11b000, 'size': 0x13000, 'filename': str(d / 'seg_bss.bin')})",
      "          qmp_cmd(s, 'pmemsave', {'val': 0x1a6000, 'size': 0x0f000, 'filename': str(d / 'seg_rodata.bin')})",
      "          qmp_cmd(s, 'pmemsave', {'val': 0x200000, 'size': 0x200000, 'filename': str(d / 'seg_hbss.bin')})",
      "          qmp_cmd(s, 'pmemsave', {'val': 0x600000, 'size': 0x1f0000, 'filename': str(d / 'seg_ktext.bin')})",
      "          sb = (d / 'seg_bss.bin').read_bytes()",
      "          sh = (d / 'seg_hbss.bin').read_bytes()",
      "          res['segments'] = {",
      "            'dataSha256': hashlib.sha256((d / 'seg_data.bin').read_bytes()).hexdigest(),",
      "            'bssZero': all(x == 0 for x in sb),",
      "            'bssLen': len(sb),",
      "            'rodataSha256': hashlib.sha256((d / 'seg_rodata.bin').read_bytes()).hexdigest(),",
      "            'highBssZero': all(x == 0 for x in sh),",
      "            'highBssLen': len(sh),",
      "            'ktextSha256': hashlib.sha256((d / 'seg_ktext.bin').read_bytes()).hexdigest(),",
      "          }",
      "        break",
      "      time.sleep(0.1)",
      "    try: qmp_cmd(s, 'quit')",
      "    except Exception: pass",
      "    s.close()",
      "finally:",
      "  if p.poll() is None:",
      "    p.terminate()",
      "    try: p.wait(timeout=3)",
      "    except subprocess.TimeoutExpired: p.kill()",
      "res['log'] = serial.read_bytes().decode('latin-1') if serial.exists() else ''",
      "print(json.dumps(res))",
    ].join("\n");
    const raw = execFileSync("python3", ["-"], { input: py, encoding: "utf8", timeout: 45_000 });
    return JSON.parse(raw);
  } finally {
    rmSync(d, { recursive: true, force: true });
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

  it("builds 14-module port-stripped loader (4 MiB INITRD.IMG handoff + BlockIO/DevicePath + AVB2/A-B), enforces KOTOBA-1129 & negative controls, and boots on OVMF KVM", () => {
    const { compilerPath, revision, isLinuxX64 } = resolvePinnedCompiler();
    const objdump = findObjdump();
    const work = mkdtempSync(path.join(os.tmpdir(), "kotoba-uefi-pe32-"));
    try {
      const libRels = stageModules(work, ALL_14_MODULES);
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
      const fixtureBytes = readFileSync(path.join(work, "KERNEL.ELF"));
      assert.equal(fixtureBytes.length, 110872);
      assert.equal(sha256(fixtureBytes.subarray(0, 176)), "2750ab8e079a2f13978992639971437de20d728e381c6b953b73264c4041acdc");
      assert.equal(sha256(fixtureBytes), "f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e");

      const { elf: realKernelBytes, rodata, ktext, data: fixtureData } = makeRealSizedKernelElf(fixtureBytes);
      assert.equal(realKernelBytes.length, REAL_KERNEL_BYTES);
      assert.equal(sha256(realKernelBytes.subarray(0, 4096)), EXPECTED_REAL_KERNEL_HDR4K_SHA256);
      assert.equal(sha256(realKernelBytes), EXPECTED_REAL_KERNEL_SHA256);
      assert.equal(sha256(rodata), EXPECTED_REAL_RODATA_SHA256);
      assert.equal(sha256(ktext), EXPECTED_REAL_KTEXT_SHA256);
      assert.equal(sha256(fixtureData), EXPECTED_REAL_DATA_SHA256);
      const realKernelPath = path.join(work, "REAL-KERNEL.ELF");
      writeFileSync(realKernelPath, realKernelBytes);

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
        "4294967296",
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
        `UEFI_BUILD amu=${revision.slice(0, 8)} modules=${ALL_14_MODULES.length} efiBytes=${efiBytes.length} efiSha256=${sha256(efiBytes)} realKernelBytes=${realKernelBytes.length} realKernelSha256=${sha256(realKernelBytes)}`,
      );

      const initrdBytes = makeDeterministicInitrd4M();
      assert.equal(initrdBytes.length, MAX_STREAM_BYTES);
      assert.equal(sha256(initrdBytes), EXPECTED_INITRD_SHA256);
      const initrdPath = path.join(work, "INITRD.IMG");
      writeFileSync(initrdPath, initrdBytes);

      // Live gad OVMF 2024.02 KVM positive boot with real-size 2,203,648 B 6-PHDR .bss-bearing
      // KERNEL.ELF + 4 MiB INITRD.IMG + real kernel-jump-to handoff verified over QMP.
      const pos = bootOnOvmfQmp(path.join(work, "BOOTX64.EFI"), realKernelPath, initrdPath);
      assert.equal(pos.haltedInKernel, true, `expected kernel halt:\n${pos.log}`);
      assert.doesNotMatch(pos.log, /xstat/, `unexpected xstat in positive boot:\n${pos.log}`);
      for (const expected of [
        "AIUEOS LOADER", "entry  0000000000101000", "verdict 0 2 5 24 23 41",
        "page 1", "window 0 4 3 6 7", "digest 0 4", "esp 0 0 3 0 0 0", "esphdr 0",
        "kelf 0 5 2 1062", "espsha 0", "kload 1 5 2 1", "boot 1 1 0 2203648 2203648",
        "kneg 43 1 27 24 25 26 28 23 29 30 31 42 7 8 40", "initrd 1 0 4194304 4194304 0",
        "acpi 0 2 3 5 1", "gop 0 1 2 3 4 5 6", "update 1 2 3 4 0 0 2 3 4",
        "slots 1 0 7 4 0 7 10 11 2 0", "slots2 1 1 1 0 0 0", "liveacpi 1 0 0 ",
        "livegop 1 0 0 ", "bio 0 1 0 0 0 5 1 3 2 0 4 4 5 6",
        "bio2 0 1 2 3 0 6 1 4 5 0", "dp 0 0 5 2 3 4 6 6 7 4 4",
        "avb2 1 0 53248 53248 0 0 0 0 17 512 66305 -1450 398 1",
        "avb2pol 1 2 5 0 5 6 2", "binfo 0 3 2", "map 0 ", "parked 1", "handoff 1",
      ]) assert.ok(pos.log.includes(expected), `missing '${expected}' in positive boot:\n${pos.log}`);
      assert.ok(
        pos.rip === "000000000010104a" || pos.rip === "000000000010104b",
        `expected RIP at kernel cli;hlt (0x10104a/b), got ${pos.rip}`,
      );
      assert.equal(pos.rsp, "000000000011b000", "kernel must switch to its own stack 0x11b000");
      assert.equal(pos.rax, "414955454f534f4b", "kernel main() must return AIUEOSOK in RAX");
      assert.notEqual(pos.rdi, "0000000000000000", "kernel must receive non-null boot_info in RDI");
      assert.equal(pos.savedBinfoPtr, pos.rdi, "kernel _start must save RDI to 0x108050");
      assert.ok(pos.segments, "all PT_LOAD segments must be dumped over QMP");
      assert.equal(pos.segments.bssZero, true, "ph[1] .bss tail [0x11b000, 0x12e000) must be all zero");
      assert.equal(pos.segments.bssLen, 0x13000);
      assert.equal(pos.segments.rodataSha256, EXPECTED_REAL_RODATA_SHA256, "ph[2] .rodata exact RAM SHA-256");
      assert.equal(pos.segments.highBssZero, true, "ph[3] NOLOAD .high_bss [0x200000, 0x400000) must be all zero");
      assert.equal(pos.segments.highBssLen, 0x200000);
      assert.equal(pos.segments.ktextSha256, EXPECTED_REAL_KTEXT_SHA256, "ph[4] .kotoba_text exact RAM SHA-256");
      assert.ok(pos.binfo, "boot_info must be dumped");
      assert.equal(pos.binfo.magic, "414955454f53424f", "boot_info magic == AIUEOSBO");
      assert.equal(pos.binfo.version, 3, "boot_info version == 3");
      assert.ok(pos.binfo.mmap > 0 && pos.binfo.msize > 0 && pos.binfo.dsize >= 48);
      assert.equal(pos.binfo.msize % pos.binfo.dsize, 0);
      assert.equal(pos.binfo.dver, 1, "descriptor_version must be masked u32 == 1 (no firmware pool poison)");
      assert.ok(pos.binfo.initrdBase > 0, "live verified INITRD.IMG base must be populated in boot_info");
      assert.equal(pos.binfo.initrdSize, MAX_STREAM_BYTES, "live verified INITRD.IMG size == 4 MiB in boot_info");
      assert.ok(pos.initrdSamples, "INITRD.IMG RAM samples must be dumped");
      assert.equal(pos.initrdSamples.head16, initrdBytes.subarray(0, 16).toString("hex"));
      assert.equal(pos.initrdSamples.mid16, initrdBytes.subarray(2097152, 2097168).toString("hex"));
      assert.equal(pos.initrdSamples.tail16, initrdBytes.subarray(MAX_STREAM_BYTES - 16).toString("hex"));
      assert.ok(pos.binfo.rsdp > 0 && pos.binfo.rsdp < 0x40000000, "live ACPI RSDP below 1 GiB");
      assert.ok(pos.rsdp, "live ACPI RSDP must be dumped");
      assert.equal(pos.rsdp.sig, "RSD PTR ");
      assert.ok(pos.rsdp.rev >= 2 && pos.rsdp.len >= 36);
      assert.equal(pos.rsdp.csum20, 0);
      assert.equal(pos.rsdp.csumExt, 0);
      assert.ok(pos.binfo.fbBase > 0 && pos.binfo.fbSize >= pos.binfo.fbW * pos.binfo.fbH * 4);
      assert.ok(pos.binfo.fbW > 0 && pos.binfo.fbH > 0 && pos.binfo.fbStride >= pos.binfo.fbW);
      assert.ok(pos.binfo.fbFmt === 0 || pos.binfo.fbFmt === 1);
      assert.ok(pos.binfo.rt > 0, "live EFI_RUNTIME_SERVICES pointer must be populated");
      const posStart = pos.log.indexOf("AIUEOS LOADER");
      console.log(
        `OVMF_KERNEL_HANDOFF_OK rip=0x${pos.rip} rax=0x${pos.rax} rdi=0x${pos.rdi} dver=${pos.binfo.dver} initrd=0x${pos.binfo.initrdBase.toString(16)}/${pos.binfo.initrdSize} rsdp=0x${pos.binfo.rsdp.toString(16)} fb=${pos.binfo.fbW}x${pos.binfo.fbH}@${pos.binfo.fbStride} fmt=${pos.binfo.fbFmt} rt=0x${pos.binfo.rt.toString(16)} dataSha256=${pos.segments.dataSha256} bssZero=${pos.segments.bssZero} highBssZero=${pos.segments.highBssZero}`,
      );
      console.log("OVMF_POSITIVE_VERDICTS:\n" + pos.log.slice(posStart).trim());

      const efiPath = path.join(work, "BOOTX64.EFI");
      const assertNeg = (label: string, kPath: string, expected: readonly string[], iPath?: string) => {
        const neg = bootOnOvmf(efiPath, kPath, iPath);
        assert.equal(neg.status, 0, `${label}: ${neg.log}`);
        assert.doesNotMatch(neg.log, /xstat/, `unexpected xstat in ${label}:\n${neg.log}`);
        for (const s of [...expected, "handoff 0"]) assert.ok(neg.log.includes(s), `${label} missing '${s}':\n${neg.log}`);
      };
      const writeMut = (name: string, src: Buffer, fn: (b: Buffer) => void): string => {
        const p = path.join(work, name);
        const b = Buffer.from(src);
        fn(b);
        writeFileSync(p, b);
        return p;
      };

      // Negative controls 1-3: corrupt first byte, corrupt magic, valid ELF with tampered header byte
      assertNeg("bad-first", writeMut("KERNEL-BAD-FIRST.ELF", realKernelBytes, (b) => { b[0] ^= 1; }), ["esp 0 0 3 0 0 2", "esphdr 4", "espsha 1", "kload 0 0 0 0", "boot 0 0 1 0 2203648"]);
      assertNeg("bad-magic", writeMut("KERNEL-CORRUPT.ELF", realKernelBytes, (b) => { b[1] = 0x46; }), ["esp 0 0 3 0 0 2", "esphdr 4", "espsha 1", "kload 0 0 0 0", "boot 0 0 1 0 2203648"]);
      assertNeg("bad-hdr-sha", writeMut("KERNEL-BAD-HDR-SHA.ELF", realKernelBytes, (b) => { b[15] ^= 1; }), ["esp 0 0 3 0 0 0", "esphdr 4", "espsha 1", "kload 0 0 0 0", "boot 0 0 1 0 2203648"]);

      // Negative controls 4-7: valid 4 KiB header, single-byte tamper in payload
      for (const [label, offset] of [
        ["post-header-4096", 4096],
        ["mid-payload-1101824", 1101824],
        ["tail-chunk-start-2203392", 2203392],
        ["final-byte-2203647", realKernelBytes.length - 1],
      ] as const) {
        assertNeg(label, writeMut(`KERNEL-TAMPER-${label}.ELF`, realKernelBytes, (b) => { b[offset] ^= 1; }), ["esp 0 0 3 0 0 0", "esphdr 0", "espsha 4", "kload 0 0 0 0", "boot 1 0 0 2203648 2203648"]);
        console.log(`NEG_CTRL_${label} PASS espsha=4 kload=0 handoff=0`);
      }

      // Negative control 8: oversized KERNEL.ELF (4,194,305 B = 4 MiB + 1 byte)
      const bigKernelPath = path.join(work, "KERNEL-BIG.ELF");
      writeFileSync(bigKernelPath, Buffer.concat([realKernelBytes, Buffer.alloc(MAX_STREAM_BYTES + 1 - realKernelBytes.length)]));
      assertNeg("oversized-kernel", bigKernelPath, ["esphdr 0", "espsha 1", "kload 0 0 0 0", "boot 1 0 1 0 4194305", "initrd 0 1 0 0 1"], initrdPath);

      // Negative controls 9-13: INITRD.IMG (missing, 4 MiB + 1 oversize, head/mid/tail tampers)
      assertNeg("initrd-missing", realKernelPath, ["espsha 0", "initrd 0 1 0 0 1", "binfo 9 3 2"]);
      console.log("NEG_CTRL_initrd-missing PASS initrd=0 binfo_clause=9 handoff=0");
      const bigInitrdPath = path.join(work, "INITRD-BIG.IMG");
      writeFileSync(bigInitrdPath, Buffer.concat([initrdBytes, Buffer.from([0xaa])]));
      assertNeg("initrd-oversized", realKernelPath, ["initrd 1 1 0 4194305 1", "binfo 9 3 2"], bigInitrdPath);
      console.log("NEG_CTRL_initrd-oversized-4m-plus-1 PASS pre_read_refused=1 handoff=0");
      for (const [label, offset] of [["initrd-head-0", 0], ["initrd-mid-2m", 2097152], ["initrd-tail-4m", MAX_STREAM_BYTES - 1]] as const) {
        assertNeg(label, realKernelPath, ["initrd 1 0 4194304 4194304 4", "binfo 9 3 2"], writeMut(`INITRD-BAD-${label}.IMG`, initrdBytes, (b) => { b[offset] ^= 1; }));
        console.log(`NEG_CTRL_${label} PASS ishar=4 binfo_clause=9 handoff=0`);
      }

      // Live OVMF KVM negative controls 14-18: malformed ELF64 PT_LOAD headers on ESP
      const elfHeaderNegs: ReadonlyArray<[string, (b: Buffer) => void, number]> = [
        ["elf-overlap-ptload", (b) => { b.writeBigUInt64LE(0x110000n, 192); b.writeBigUInt64LE(0x110000n, 200); }, 43],
        ["elf-unaligned-paddr", (b) => { b.writeBigUInt64LE(0x1a6001n, 192); b.writeBigUInt64LE(0x1a6001n, 200); }, 27],
        ["elf-huge-memsz", (b) => { b.writeBigUInt64LE(67108865n, 272); }, 25],
        ["elf-filesz-gt-memsz", (b) => { b.writeBigUInt64LE(0x27000n, 152); }, 23],
        ["elf-wx-rwx", (b) => { b.writeUInt32LE(7, 68); }, 29],
      ];
      for (const [label, mutate, clause] of elfHeaderNegs) {
        assertNeg(label, writeMut(`KERNEL-${label}.ELF`, realKernelBytes, mutate), [`kelf ${clause} `, "espsha 1", "kload 0 0 0 0"], initrdPath);
        console.log(`NEG_CTRL_${label} PASS kelf=${clause} kload=0 handoff=0`);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
