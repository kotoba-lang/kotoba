#!/usr/bin/env node
/**
 * KOTOBA-1048 / KOTOBA-1045: M2 All-8 Pure-Kotoba ELF64 KERNEL_M2_7735HS.ELF
 * Compiler, Linker, W^X Auditor, Live KVM/QEMU Boot Runner & 5-Mutant Negative Controller.
 *
 * Pure Node 26 TypeScript (.mts) — ZERO .sh, ZERO .mjs, ZERO Python.
 *
 * Links ALL 8 Amu-compiled pure-Kotoba ELF64 ET_REL objects (64 exported symbols):
 *   1. acpi_pcie_ecam.kotoba       (7735HS ACPI/x2APIC/PCIe ECAM/BAR W^X)
 *   2. nvme_gpt14.kotoba           (7735HS NVMe 512e/4Kn, queues, CRC32, 14-part A/B GPT)
 *   3. net_r8169_e1000e_tcp.kotoba (7735HS r8169/e1000e/igc, DHCPv4/IPv4/TCP/TLS 1.3 PQ)
 *   4. gpu_gop_amdgpu_hid.kotoba   (7735HS UEFI GOP, AMDGPU Yellow Carp 12-blob, xHCI/HID)
 *   5. aosp_avb2_ab.kotoba         (L1 AVB 2.0 + A/B slot state machine)
 *   6. aosp_kernel_mm_sched.kotoba (L2 PMM/CoW + VMM W^X + SMP scheduler)
 *   7. aosp_gki_syscall.kotoba     (L3 dual-ISA GKI syscall capability router)
 *   8. aosp_binder_security.kotoba (L4 Binder/Ashmem/SELinux-grant/KeyMint gate)
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PF_X = 0x1;
export const PF_W = 0x2;
export const PF_R = 0x4;
export const PT_LOAD = 1;
export const PT_NOTE = 4;
export const SHF_WRITE = 0x1;
export const SHF_ALLOC = 0x2;
export const SHF_EXECINSTR = 0x4;

export const EXPECTED_SERIAL_MARKERS = [
  "AIUEOS_M2_7735HS_BOOT",
  "AIUEOS_M2_ACPI_PCIE_OK",
  "AIUEOS_M2_NVME_GPT14_OK",
  "AIUEOS_M2_NET_TLS_OK",
  "AIUEOS_M2_GPU_HID_OK",
  "AIUEOS_M2_AVB2_OK",
  "AIUEOS_M2_MM_SCHED_OK",
  "AIUEOS_M2_GKI_BINDER_OK",
  "AIUEOS_M2_7735HS_PASS",
] as const;

export interface M2ModuleSpec {
  name: string;
  relPath: string;
  exports: readonly string[];
}

export const M2_MODULES: readonly M2ModuleSpec[] = [
  {
    name: "acpi_pcie_ecam",
    relPath: "lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/acpi_pcie_ecam.kotoba",
    exports: [
      "acpi-verify-rsdp",
      "acpi-verify-sdt",
      "zen3p-verify-x2apic",
      "mcfg-verify-segment",
      "pcie-ecam-offset",
      "pcie-pack-id",
      "pcie-classify-7735hs",
      "pcie-verify-bar-wx",
    ],
  },
  {
    name: "nvme_gpt14",
    relPath: "lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/nvme_gpt14.kotoba",
    exports: [
      "nvme-verify-sector-512e",
      "nvme-ctrl-transition",
      "nvme-queue-step",
      "gpt-crc32-step",
      "gpt-verify-header",
      "gpt-verify-lba-bounds",
      "gpt-verify-part14",
      "gpt-ab-slot-resolve",
    ],
  },
  {
    name: "net_r8169_e1000e_tcp",
    relPath: "lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/net_r8169_e1000e_tcp.kotoba",
    exports: [
      "nic-verify-driver",
      "net-pack-ring-state",
      "nic-ring-step",
      "dhcpv4-step",
      "ipv4-verify-header",
      "tcp-state-step",
      "net-pack-tls-policy",
      "tls13-verify-record",
    ],
  },
  {
    name: "gpu_gop_amdgpu_hid",
    relPath: "lib/kotoba.aiueos/os/aiueos/x86_64_7735hs/gpu_gop_amdgpu_hid.kotoba",
    exports: [
      "gop-verify-fb",
      "amdgpu-verify-yc-fw12",
      "gpu-pack-prot-cache",
      "amdgpu-map-bar-wx",
      "amdgpu-verify-modeset",
      "xhci-verify-trb-ring",
      "hid-parse-boot-kbd",
      "hid-parse-boot-mouse",
    ],
  },
  {
    name: "aosp_avb2_ab",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_avb2_ab.kotoba",
    exports: [
      "avb-magic-from-bytes",
      "avb-pack-layout",
      "avb-pack-meta",
      "avb-verify-policy",
      "avb-verify-vbmeta",
      "slot-pack",
      "ab-slot-op",
      "ab-boot-step",
    ],
  },
  {
    name: "aosp_kernel_mm_sched",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_kernel_mm_sched.kotoba",
    exports: [
      "pmm-pack-frame",
      "pmm-step",
      "vmm-user-va-limit",
      "vmm-admit-mmap",
      "vmm-admit-mprotect",
      "sched-pack-task",
      "sched-step-task",
      "sched-select-next",
    ],
  },
  {
    name: "aosp_gki_syscall",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_gki_syscall.kotoba",
    exports: [
      "syscall-canonical-id",
      "syscall-required-cap",
      "wx-check",
      "handle-pack",
      "handle-admit",
      "handle-advance-gen",
      "grant-intersect",
      "syscall-route",
    ],
  },
  {
    name: "aosp_binder_security",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_binder_security.kotoba",
    exports: [
      "binder-pack-tx",
      "binder-pack-payload",
      "binder-pack-endpoint",
      "binder-verify-tx",
      "ashmem-admit",
      "selinux-pack-grant",
      "selinux-grant-decide",
      "keymint-gate",
    ],
  },
];

export type M2MutationName =
  | "none"
  | "nvme-4kn"
  | "gpt-crc32"
  | "elf-wx-rwx"
  | "amdgpu-fw12"
  | "binder-grant";

export interface SourceMutationSpec {
  moduleName: string;
  oldSnippet: string;
  newSnippet: string;
  expectedFailMarker: string;
  description: string;
}

export const M2_SOURCE_MUTATIONS: Record<Exclude<M2MutationName, "none" | "elf-wx-rwx">, SourceMutationSpec> = {
  "nvme-4kn": {
    moduleName: "nvme_gpt14",
    oldSnippet: "(= logical-sector-bytes 4096) -310",
    newSnippet: "(= logical-sector-bytes 4096) 500118192",
    expectedFailMarker: "AIUEOS_M2_NVME_GPT14_FAIL",
    description: "Weaken 4Kn (4096B) logical sector refusal (-310) to accept 4Kn",
  },
  "gpt-crc32": {
    moduleName: "nvme_gpt14",
    oldSnippet: "(not (= stored-crc computed-crc))) -324",
    newSnippet: "(not (= stored-crc computed-crc))) 14",
    expectedFailMarker: "AIUEOS_M2_NVME_GPT14_FAIL",
    description: "Weaken GPT header CRC32 mismatch refusal (-324) to admit corrupted GPT",
  },
  "amdgpu-fw12": {
    moduleName: "gpu_gop_amdgpu_hid",
    oldSnippet: "(not (= present-mask 4095)) -510",
    newSnippet: "(not (= present-mask 4095)) 12",
    expectedFailMarker: "AIUEOS_M2_GPU_HID_FAIL",
    description: "Weaken AMDGPU Yellow Carp 12-blob presence gate (-510) when 12th blob is missing",
  },
  "binder-grant": {
    moduleName: "aosp_binder_security",
    oldSnippet: "(and (= profile 1) has-wc) -220",
    newSnippet: "(and (= profile 1) has-wc) 1",
    expectedFailMarker: "AIUEOS_M2_GKI_BINDER_FAIL",
    description: "Weaken production SELinux/Binder wildcard grant refusal (-220) to admit wildcard",
  },
};

export const ALL_MUTANT_NAMES: readonly Exclude<M2MutationName, "none">[] = [
  "nvme-4kn",
  "gpt-crc32",
  "elf-wx-rwx",
  "amdgpu-fw12",
  "binder-grant",
];

export interface ElfSegmentInfo {
  index: number;
  pType: number;
  pFlags: number;
  flagsStr: string;
  pOffset: number;
  pVaddr: number;
  pPaddr: number;
  pFilesz: number;
  pMemsz: number;
  pAlign: number;
}

export interface ElfSectionInfo {
  name: string;
  shType: number;
  shFlags: number;
  flagsStr: string;
  shAddr: number;
  shOffset: number;
  shSize: number;
  shAddrAlign: number;
}

export interface ElfWxAuditResult {
  ok: boolean;
  error: string;
  segments: ElfSegmentInfo[];
  sections: ElfSectionInfo[];
}

export interface CompiledObjectInfo {
  name: string;
  target: string;
  sourceSha256: string;
  objBytes: number;
  objSha256: string;
  compilerStdout: string;
}

export interface BootRunResult {
  backend: "gad" | "local";
  accel: "kvm" | "tcg";
  mutation: M2MutationName;
  kernelBytes: number;
  kernelSha256: string;
  wxAuditOk: boolean;
  wxAuditError: string;
  qemuExitCode: number;
  serialLog: string;
  readelfL: string;
  readelfS: string;
  passed: boolean;
  failureReason: string;
}

export interface DryRunReport {
  ok: boolean;
  mode: "dry-run";
  linkDir: string;
  moduleCount: number;
  exportCount: number;
  harnessCLines: number;
  maxAllowedCLines: number;
  mutantCount: number;
  forbiddenScriptsFound: string[];
  errors: string[];
}

export function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function sha256File(filePath: string): string {
  return sha256Buffer(readFileSync(filePath));
}

export function discoverLinkDir(): string {
  return dirname(fileURLToPath(import.meta.url));
}

export function discoverRepoRoot(linkDir: string = discoverLinkDir()): string {
  return resolve(linkDir, "..", "..", "..", "..", "..");
}

export function discoverAmuCompiler(explicitPath?: string, repoRoot: string = discoverRepoRoot()): string | null {
  if (explicitPath) {
    const abs = resolve(explicitPath);
    return existsSync(abs) ? abs : null;
  }
  const envPath = process.env.AMU_FULL_ROOT_MACHO;
  if (envPath && existsSync(resolve(envPath))) {
    return resolve(envPath);
  }
  const candidates = [
    "/Volumes/Extreme SSD/261201-development/worktrees/amu-aiueos-a64-kernel-t1/seed/bootstrap/aarch64-macos/amu-full-root.macho",
    join(repoRoot, "_native", "amu", "seed", "bootstrap", "aarch64-macos", "amu-full-root.macho"),
    "/Users/junkawasaki/github/kotoba-lang/amu/seed/bootstrap/aarch64-macos/amu-full-root.macho",
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function formatPFlags(flags: number): string {
  return `${flags & PF_R ? "R" : " "}${flags & PF_W ? "W" : " "}${flags & PF_X ? "E" : " "}`;
}

function formatShFlags(flags: number): string {
  let out = "";
  if (flags & SHF_WRITE) out += "W";
  if (flags & SHF_ALLOC) out += "A";
  if (flags & SHF_EXECINSTR) out += "X";
  return out || "-";
}

export function auditElf64WxBuffer(data: Buffer): ElfWxAuditResult {
  if (data.length < 64 || data[0] !== 0x7f || data[1] !== 0x45 || data[2] !== 0x4c || data[3] !== 0x46) {
    return { ok: false, error: "not an ELF file", segments: [], sections: [] };
  }
  if (data[4] !== 2 || data[5] !== 1) {
    return {
      ok: false,
      error: `expected ELF64 LE, got class=${data[4]} data=${data[5]}`,
      segments: [],
      sections: [],
    };
  }

  const eType = data.readUInt16LE(16);
  const eMachine = data.readUInt16LE(18);
  if (eType !== 2 || eMachine !== 62) {
    return {
      ok: false,
      error: `expected ET_EXEC(2)/EM_X86_64(62), got type=${eType} mach=${eMachine}`,
      segments: [],
      sections: [],
    };
  }

  const ePhoff = Number(data.readBigUInt64LE(32));
  const eShoff = Number(data.readBigUInt64LE(40));
  const ePhentsize = data.readUInt16LE(54);
  const ePhnum = data.readUInt16LE(56);
  const eShentsize = data.readUInt16LE(58);
  const eShnum = data.readUInt16LE(60);
  const eShstrndx = data.readUInt16LE(62);

  const segments: ElfSegmentInfo[] = [];
  let hasRx = false;
  let hasRo = false;
  let hasRw = false;
  let hasNote = false;

  for (let i = 0; i < ePhnum; i++) {
    const off = ePhoff + i * ePhentsize;
    if (off + 56 > data.length) {
      return { ok: false, error: `truncated program header [${i}]`, segments, sections: [] };
    }
    const pType = data.readUInt32LE(off);
    const pFlags = data.readUInt32LE(off + 4);
    const pOffset = Number(data.readBigUInt64LE(off + 8));
    const pVaddr = Number(data.readBigUInt64LE(off + 16));
    const pPaddr = Number(data.readBigUInt64LE(off + 24));
    const pFilesz = Number(data.readBigUInt64LE(off + 32));
    const pMemsz = Number(data.readBigUInt64LE(off + 40));
    const pAlign = Number(data.readBigUInt64LE(off + 48));

    segments.push({
      index: i,
      pType,
      pFlags,
      flagsStr: formatPFlags(pFlags),
      pOffset,
      pVaddr,
      pPaddr,
      pFilesz,
      pMemsz,
      pAlign,
    });

    if (pType === PT_LOAD) {
      if ((pFlags & PF_W) !== 0 && (pFlags & PF_X) !== 0) {
        return {
          ok: false,
          error: `W^X VIOLATION: PT_LOAD[${i}] has both PF_W and PF_X (flags=0x${pFlags.toString(16)})`,
          segments,
          sections: [],
        };
      }
      if ((pVaddr & 0xfff) !== 0 || (pPaddr & 0xfff) !== 0) {
        return {
          ok: false,
          error: `PT_LOAD[${i}] not 4 KiB page-aligned (vaddr=0x${pVaddr.toString(16)})`,
          segments,
          sections: [],
        };
      }
      if (pFlags === (PF_R | PF_X)) hasRx = true;
      else if (pFlags === PF_R) hasRo = true;
      else if (pFlags === (PF_R | PF_W)) hasRw = true;
    } else if (pType === PT_NOTE) {
      hasNote = true;
    }
  }

  const sections: ElfSectionInfo[] = [];
  if (eShoff > 0 && eShnum > 0 && eShstrndx < eShnum) {
    const shstrHdrOff = eShoff + eShstrndx * eShentsize;
    if (shstrHdrOff + 40 <= data.length) {
      const shstrOffset = Number(data.readBigUInt64LE(shstrHdrOff + 24));
      const shstrSize = Number(data.readBigUInt64LE(shstrHdrOff + 32));
      const shstr = data.subarray(shstrOffset, shstrOffset + shstrSize);

      for (let i = 0; i < eShnum; i++) {
        const off = eShoff + i * eShentsize;
        if (off + 56 > data.length) break;
        const shNameIdx = data.readUInt32LE(off);
        const shType = data.readUInt32LE(off + 4);
        const shFlags = Number(data.readBigUInt64LE(off + 8));
        const shAddr = Number(data.readBigUInt64LE(off + 16));
        const shOffset = Number(data.readBigUInt64LE(off + 24));
        const shSize = Number(data.readBigUInt64LE(off + 32));
        const shAddrAlign = Number(data.readBigUInt64LE(off + 48));
        const nul = shstr.indexOf(0, shNameIdx);
        const name = nul >= 0 ? shstr.subarray(shNameIdx, nul).toString("ascii") : "";
        sections.push({
          name,
          shType,
          shFlags,
          flagsStr: formatShFlags(shFlags),
          shAddr,
          shOffset,
          shSize,
          shAddrAlign,
        });
        if ((shFlags & SHF_ALLOC) !== 0 && (shFlags & SHF_WRITE) !== 0 && (shFlags & SHF_EXECINSTR) !== 0) {
          return {
            ok: false,
            error: `W^X VIOLATION: section '${name}' has both SHF_WRITE and SHF_EXECINSTR`,
            segments,
            sections,
          };
        }
      }
    }
  }

  if (!hasRx || !hasRo || !hasRw || !hasNote) {
    return {
      ok: false,
      error: `missing required segments: rx=${hasRx} ro=${hasRo} rw=${hasRw} note=${hasNote}`,
      segments,
      sections,
    };
  }

  return { ok: true, error: "", segments, sections };
}

export function auditElf64Wx(elfPath: string): ElfWxAuditResult {
  return auditElf64WxBuffer(readFileSync(elfPath));
}

export function injectElfWxMutationBuffer(buf: Buffer): Buffer {
  const out = Buffer.from(buf);
  const ePhoff = Number(out.readBigUInt64LE(32));
  const ePhentsize = out.readUInt16LE(54);
  const ePhnum = out.readUInt16LE(56);
  for (let i = 0; i < ePhnum; i++) {
    const off = ePhoff + i * ePhentsize;
    const pType = out.readUInt32LE(off);
    if (pType === PT_LOAD) {
      out.writeUInt32LE(PF_R | PF_W | PF_X, off + 4);
      return out;
    }
  }
  throw new Error("No PT_LOAD found for elf-wx-rwx mutation");
}

export function injectElfWxMutation(elfPath: string): void {
  const mutated = injectElfWxMutationBuffer(readFileSync(elfPath));
  writeFileSync(elfPath, mutated);
}

export function evaluateBootOutput(exitCode: number, serialText: string): { passed: boolean; reason: string } {
  if (exitCode !== 85) {
    return {
      passed: false,
      reason: `unexpected QEMU exit code ${exitCode} (expected 85 from isa-debug-exit 0x2a)`,
    };
  }
  const missing = EXPECTED_SERIAL_MARKERS.filter((m) => !serialText.includes(m));
  if (missing.length > 0) {
    return {
      passed: false,
      reason: `missing serial markers: ${missing.join(", ")}`,
    };
  }
  if (
    serialText.includes("FAIL") ||
    serialText.includes("MISMATCH") ||
    serialText.includes("EXCEPTION")
  ) {
    return {
      passed: false,
      reason: "failure/mismatch/exception marker present in serial log",
    };
  }
  return { passed: true, reason: "" };
}

export function runDryCheck(linkDir: string = discoverLinkDir()): DryRunReport {
  const repoRoot = discoverRepoRoot(linkDir);
  const errors: string[] = [];

  const requiredLocalFiles = ["m2_entry.S", "m2_harness.c", "m2_kernel.ld"];
  for (const f of requiredLocalFiles) {
    if (!existsSync(join(linkDir, f))) {
      errors.push(`Missing required file: ${f}`);
    }
  }

  // Verify zero .sh, .mjs, or .py scripts in m2-7735hs-kernel-link/
  const forbiddenScriptsFound: string[] = [];
  if (existsSync(linkDir)) {
    for (const entry of readdirSync(linkDir)) {
      if (entry.endsWith(".sh") || entry.endsWith(".mjs") || entry.endsWith(".py")) {
        forbiddenScriptsFound.push(entry);
        errors.push(`Forbidden legacy script present: ${entry}`);
      }
    }
  }

  // Verify m2_harness.c strictly <= 120 lines and invokes all 64 exports
  const harnessPath = join(linkDir, "m2_harness.c");
  let harnessCLines = 0;
  let harnessSrc = "";
  if (existsSync(harnessPath)) {
    harnessSrc = readFileSync(harnessPath, "utf8");
    harnessCLines = harnessSrc.split(/\r?\n/).filter((_, idx, arr) => idx < arr.length - 1 || arr[idx] !== "").length;
    if (harnessCLines > 120) {
      errors.push(`m2_harness.c has ${harnessCLines} lines (must be <= 120 lines)`);
    }
  }

  // Verify linker script enforces W^X flags and 4 KiB alignment
  const ldPath = join(linkDir, "m2_kernel.ld");
  if (existsSync(ldPath)) {
    const ldSrc = readFileSync(ldPath, "utf8");
    for (const reqToken of ["FLAGS(5)", "FLAGS(4)", "FLAGS(6)", "PT_NOTE", "ALIGN(4096)"]) {
      if (!ldSrc.includes(reqToken)) {
        errors.push(`m2_kernel.ld missing required W^X token: ${reqToken}`);
      }
    }
  }

  // Verify entry trampoline enables CR0.WP and EFER.NXE
  const entryPath = join(linkDir, "m2_entry.S");
  if (existsSync(entryPath)) {
    const entrySrc = readFileSync(entryPath, "utf8");
    for (const reqToken of ["0x80010001", "0x900", "0x80000000", "aiueos_m2_harness_main"]) {
      if (!entrySrc.includes(reqToken)) {
        errors.push(`m2_entry.S missing required W^X/entry token: ${reqToken}`);
      }
    }
  }

  // Verify all 8 pure-Kotoba source modules exist and all 64 exports are referenced in m2_harness.c
  let exportCount = 0;
  const moduleSources = new Map<string, string>();
  for (const mod of M2_MODULES) {
    const absPath = join(repoRoot, mod.relPath);
    if (!existsSync(absPath)) {
      errors.push(`Missing Kotoba module: ${mod.relPath}`);
      continue;
    }
    const src = readFileSync(absPath, "utf8");
    moduleSources.set(mod.name, src);
    for (const exp of mod.exports) {
      exportCount++;
      if (!src.includes(exp)) {
        errors.push(`Module ${mod.name} missing export '${exp}'`);
      }
      if (harnessSrc && !harnessSrc.includes(`"${exp}"`)) {
        errors.push(`m2_harness.c missing __asm__ reference to export '${exp}'`);
      }
    }
  }

  // Verify all 4 source mutation snippets exist in their target Kotoba modules
  for (const [mutName, spec] of Object.entries(M2_SOURCE_MUTATIONS)) {
    const src = moduleSources.get(spec.moduleName);
    if (!src) {
      errors.push(`Mutant ${mutName}: target module ${spec.moduleName} not loaded`);
    } else if (!src.includes(spec.oldSnippet)) {
      errors.push(`Mutant ${mutName}: snippet not found in ${spec.moduleName}`);
    }
  }

  return {
    ok: errors.length === 0,
    mode: "dry-run",
    linkDir,
    moduleCount: M2_MODULES.length,
    exportCount,
    harnessCLines,
    maxAllowedCLines: 120,
    mutantCount: ALL_MUTANT_NAMES.length,
    forbiddenScriptsFound,
    errors,
  };
}

function runChecked(cmd: string, args: string[], opts: { timeout?: number } = {}): string {
  const proc = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: opts.timeout ?? 60_000,
    shell: false,
  });
  if (proc.error) {
    throw new Error(`Command failed to spawn (${cmd} ${args.join(" ")}): ${proc.error.message}`);
  }
  if ((proc.status ?? 1) !== 0) {
    throw new Error(
      `Command exited ${proc.status ?? -1}: ${cmd} ${args.join(" ")}\nstdout: ${proc.stdout ?? ""}\nstderr: ${proc.stderr ?? ""}`,
    );
  }
  return proc.stdout ?? "";
}

export function compileKotobaObject(
  amuBin: string,
  scopeDir: string,
  name: string,
  srcText: string,
  target: string = "x86_64-aiueos-kernel-v1",
  fuel: number = 4194304,
): { objPath: string; info: CompiledObjectInfo } {
  const srcDir = join(scopeDir, "src");
  const objDir = join(scopeDir, "obj");
  mkdirSync(srcDir, { recursive: true });
  mkdirSync(objDir, { recursive: true });

  const staged = join(srcDir, `${name}.kotoba`);
  writeFileSync(staged, srcText, "utf8");
  const outRel = `obj/${name}.o`;
  const outPath = join(scopeDir, outRel);
  if (existsSync(outPath)) unlinkSync(outPath);

  const dirFd = openSync(scopeDir, fsConstants.O_RDONLY);
  try {
    const proc = spawnSync(
      amuBin,
      [
        "compile",
        `src/${name}.kotoba`,
        "--target",
        target,
        "--artifact",
        "object",
        "--output",
        outRel,
        "--fuel",
        String(fuel),
      ],
      {
        stdio: ["pipe", "pipe", "pipe", dirFd],
        encoding: "utf8",
        timeout: 60_000,
        shell: false,
      },
    );

    if (proc.error || (proc.status ?? 1) !== 0 || !existsSync(outPath)) {
      throw new Error(
        `Amu compile failed for ${name} (${target}): rc=${proc.status ?? -1} err=${proc.error?.message ?? ""} stdout=${(proc.stdout ?? "").trim()} stderr=${(proc.stderr ?? "").trim()}`,
      );
    }

    return {
      objPath: outPath,
      info: {
        name,
        target,
        sourceSha256: createHash("sha256").update(srcText, "utf8").digest("hex"),
        objBytes: statSync(outPath).size,
        objSha256: sha256File(outPath),
        compilerStdout: (proc.stdout ?? "").trim(),
      },
    };
  } finally {
    closeSync(dirFd);
  }
}

function formatAuditSummary(audit: ElfWxAuditResult): { readelfL: string; readelfS: string } {
  const readelfL = audit.segments
    .map(
      (s) =>
        `  [${s.index}] type=${s.pType} flags=${s.flagsStr} off=0x${s.pOffset.toString(16)} vaddr=0x${s.pVaddr.toString(16)} filesz=0x${s.pFilesz.toString(16)} memsz=0x${s.pMemsz.toString(16)} align=0x${s.pAlign.toString(16)}`,
    )
    .join("\n");
  const readelfS = audit.sections
    .filter((s) => s.name)
    .map(
      (s) =>
        `  ${s.name.padEnd(14)} flags=${s.flagsStr.padEnd(3)} addr=0x${s.shAddr.toString(16).padStart(8, "0")} off=0x${s.shOffset.toString(16).padStart(6, "0")} size=0x${s.shSize.toString(16).padStart(6, "0")} align=${s.shAddrAlign}`,
    )
    .join("\n");
  return { readelfL, readelfS };
}

export function buildAndBootLocal(
  linkDir: string,
  objPaths: string[],
  buildDir: string,
  mutation: M2MutationName,
  timeoutSec: number = 60,
): BootRunResult {
  mkdirSync(buildDir, { recursive: true });
  const entryO = join(buildDir, "m2_entry.o");
  const harnessO = join(buildDir, "m2_harness.o");
  const kernelElf = join(buildDir, "KERNEL_M2_7735HS.ELF");
  const serialFile = join(buildDir, "serial.log");

  runChecked("zig", [
    "cc",
    "-target",
    "x86_64-freestanding-none",
    "-c",
    "-o",
    entryO,
    join(linkDir, "m2_entry.S"),
  ]);
  runChecked("zig", [
    "cc",
    "-target",
    "x86_64-freestanding-none",
    "-std=c11",
    "-O2",
    "-ffreestanding",
    "-fno-stack-protector",
    "-mno-red-zone",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-c",
    "-o",
    harnessO,
    join(linkDir, "m2_harness.c"),
  ]);
  runChecked("zig", [
    "ld.lld",
    "-z",
    "max-page-size=0x1000",
    "-z",
    "noexecstack",
    "-T",
    join(linkDir, "m2_kernel.ld"),
    "-o",
    kernelElf,
    entryO,
    harnessO,
    ...objPaths,
  ]);

  if (mutation === "elf-wx-rwx") {
    injectElfWxMutation(kernelElf);
  }

  const audit = auditElf64Wx(kernelElf);
  const { readelfL, readelfS } = formatAuditSummary(audit);
  const kernelBytes = statSync(kernelElf).size;
  const kernelSha256 = sha256File(kernelElf);

  if (!audit.ok) {
    return {
      backend: "local",
      accel: "tcg",
      mutation,
      kernelBytes,
      kernelSha256,
      wxAuditOk: false,
      wxAuditError: audit.error,
      qemuExitCode: -1,
      serialLog: "",
      readelfL,
      readelfS,
      passed: false,
      failureReason: `ELF W^X audit rejected image before boot: ${audit.error}`,
    };
  }

  if (existsSync(serialFile)) unlinkSync(serialFile);
  const qemuBin = existsSync("/opt/homebrew/bin/qemu-system-x86_64")
    ? "/opt/homebrew/bin/qemu-system-x86_64"
    : "qemu-system-x86_64";

  const proc = spawnSync(
    qemuBin,
    [
      "-machine",
      "q35,accel=tcg",
      "-cpu",
      "max",
      "-m",
      "128M",
      "-kernel",
      kernelElf,
      "-device",
      "isa-debug-exit,iobase=0xf4,iosize=0x04",
      "-display",
      "none",
      "-serial",
      `file:${serialFile}`,
      "-monitor",
      "none",
      "-no-reboot",
    ],
    {
      encoding: "utf8",
      timeout: timeoutSec * 1000,
      shell: false,
    },
  );

  const serialLog = existsSync(serialFile) ? readFileSync(serialFile, "utf8") : "";
  const exitCode = proc.status ?? -1;
  const evalRes = evaluateBootOutput(exitCode, serialLog);

  return {
    backend: "local",
    accel: "tcg",
    mutation,
    kernelBytes,
    kernelSha256,
    wxAuditOk: true,
    wxAuditError: "",
    qemuExitCode: exitCode,
    serialLog,
    readelfL,
    readelfS,
    passed: evalRes.passed,
    failureReason: evalRes.reason,
  };
}

export function buildAndBootGad(
  linkDir: string,
  objPaths: string[],
  buildDir: string,
  mutation: M2MutationName,
  timeoutSec: number = 60,
  sshHost: string = "gad",
): BootRunResult {
  mkdirSync(buildDir, { recursive: true });
  const remoteDir = `/tmp/w5-m2-${process.pid}-${Date.now()}-${mutation}`;

  try {
    runChecked("ssh", [sshHost, "mkdir", "-p", remoteDir]);
    const filesToCopy = [
      join(linkDir, "m2_kernel.ld"),
      join(linkDir, "m2_entry.S"),
      join(linkDir, "m2_harness.c"),
      ...objPaths,
    ];
    runChecked("scp", ["-q", ...filesToCopy, `${sshHost}:${remoteDir}/`]);

    runChecked("ssh", [
      sshHost,
      "clang",
      "-target",
      "x86_64-unknown-none-elf",
      "-c",
      `${remoteDir}/m2_entry.S`,
      "-o",
      `${remoteDir}/m2_entry.o`,
    ]);
    runChecked("ssh", [
      sshHost,
      "clang",
      "-target",
      "x86_64-unknown-none-elf",
      "-std=c11",
      "-O2",
      "-ffreestanding",
      "-fno-stack-protector",
      "-mno-red-zone",
      "-mcmodel=kernel",
      "-fno-pic",
      "-fno-pie",
      "-Wall",
      "-Wextra",
      "-Werror",
      "-c",
      `${remoteDir}/m2_harness.c`,
      "-o",
      `${remoteDir}/m2_harness.o`,
    ]);

    const remoteObjs = objPaths.map((p) => `${remoteDir}/${basename(p)}`);
    runChecked("ssh", [
      sshHost,
      "x86_64-linux-gnu-ld",
      "-z",
      "max-page-size=0x1000",
      "-z",
      "noexecstack",
      "-T",
      `${remoteDir}/m2_kernel.ld`,
      "-o",
      `${remoteDir}/KERNEL_M2_7735HS.ELF`,
      `${remoteDir}/m2_entry.o`,
      `${remoteDir}/m2_harness.o`,
      ...remoteObjs,
    ]);

    const localKernel = join(buildDir, "KERNEL_M2_7735HS.gad.ELF");
    runChecked("scp", ["-q", `${sshHost}:${remoteDir}/KERNEL_M2_7735HS.ELF`, localKernel]);

    if (mutation === "elf-wx-rwx") {
      injectElfWxMutation(localKernel);
      runChecked("scp", ["-q", localKernel, `${sshHost}:${remoteDir}/KERNEL_M2_7735HS.ELF`]);
    }

    const readelfL = runChecked("ssh", [sshHost, "readelf", "-Wl", `${remoteDir}/KERNEL_M2_7735HS.ELF`]);
    const readelfS = runChecked("ssh", [sshHost, "readelf", "-WS", `${remoteDir}/KERNEL_M2_7735HS.ELF`]);

    const audit = auditElf64Wx(localKernel);
    const kernelBytes = statSync(localKernel).size;
    const kernelSha256 = sha256File(localKernel);

    if (!audit.ok) {
      return {
        backend: "gad",
        accel: "kvm",
        mutation,
        kernelBytes,
        kernelSha256,
        wxAuditOk: false,
        wxAuditError: audit.error,
        qemuExitCode: -1,
        serialLog: "",
        readelfL,
        readelfS,
        passed: false,
        failureReason: `ELF W^X audit rejected image before boot: ${audit.error}`,
      };
    }

    // Boot LIVE under hardware KVM on bare-metal gad (/dev/kvm)
    const proc = spawnSync(
      "ssh",
      [
        sshHost,
        "timeout",
        String(timeoutSec),
        "qemu-system-x86_64",
        "-enable-kvm",
        "-machine",
        "q35,accel=kvm",
        "-cpu",
        "host",
        "-m",
        "128M",
        "-kernel",
        `${remoteDir}/KERNEL_M2_7735HS.ELF`,
        "-device",
        "isa-debug-exit,iobase=0xf4,iosize=0x04",
        "-display",
        "none",
        "-serial",
        `file:${remoteDir}/serial.log`,
        "-monitor",
        "none",
        "-no-reboot",
      ],
      {
        encoding: "utf8",
        timeout: (timeoutSec + 15) * 1000,
        shell: false,
      },
    );

    const localSerial = join(buildDir, "serial.gad.log");
    spawnSync("scp", ["-q", `${sshHost}:${remoteDir}/serial.log`, localSerial], {
      encoding: "utf8",
      shell: false,
    });
    const serialLog = existsSync(localSerial) ? readFileSync(localSerial, "utf8") : "";
    const exitCode = proc.status ?? -1;
    const evalRes = evaluateBootOutput(exitCode, serialLog);

    return {
      backend: "gad",
      accel: "kvm",
      mutation,
      kernelBytes,
      kernelSha256,
      wxAuditOk: true,
      wxAuditError: "",
      qemuExitCode: exitCode,
      serialLog,
      readelfL,
      readelfS,
      passed: evalRes.passed,
      failureReason: evalRes.reason,
    };
  } finally {
    spawnSync("ssh", [sshHost, "rm", "-rf", remoteDir], { encoding: "utf8", shell: false });
  }
}

export function runConfiguration(opts: {
  amuBin: string;
  repoRoot: string;
  linkDir: string;
  workDir: string;
  backend: "gad" | "local" | "both";
  mutation: M2MutationName;
  fuel: number;
  timeoutSec: number;
  sshHost: string;
}): { objects: CompiledObjectInfo[]; runs: BootRunResult[] } {
  const scopeDir = join(opts.workDir, `run-${opts.mutation}`);
  rmSync(scopeDir, { recursive: true, force: true });
  mkdirSync(scopeDir, { recursive: true });

  const objPaths: string[] = [];
  const objects: CompiledObjectInfo[] = [];

  for (const mod of M2_MODULES) {
    let srcText = readFileSync(join(opts.repoRoot, mod.relPath), "utf8");
    if (opts.mutation !== "none" && opts.mutation !== "elf-wx-rwx") {
      const spec = M2_SOURCE_MUTATIONS[opts.mutation];
      if (mod.name === spec.moduleName) {
        if (!srcText.includes(spec.oldSnippet)) {
          throw new Error(`Mutation snippet not found in ${mod.name}: ${spec.oldSnippet}`);
        }
        srcText = srcText.replace(spec.oldSnippet, spec.newSnippet);
      }
    }
    const compiled = compileKotobaObject(
      opts.amuBin,
      scopeDir,
      mod.name,
      srcText,
      "x86_64-aiueos-kernel-v1",
      opts.fuel,
    );
    objPaths.push(compiled.objPath);
    objects.push(compiled.info);
  }

  const runs: BootRunResult[] = [];
  const backends: Array<"gad" | "local"> = opts.backend === "both" ? ["gad", "local"] : [opts.backend];
  for (const b of backends) {
    const bDir = join(scopeDir, `build-${b}`);
    if (b === "gad") {
      runs.push(buildAndBootGad(opts.linkDir, objPaths, bDir, opts.mutation, opts.timeoutSec, opts.sshHost));
    } else {
      runs.push(buildAndBootLocal(opts.linkDir, objPaths, bDir, opts.mutation, opts.timeoutSec));
    }
  }

  return { objects, runs };
}

export interface LiveVerifyReport {
  ok: boolean;
  mode: "verify-live";
  amuCompiler: { path: string; bytes: number; sha256: string };
  fuel: number;
  backend: "gad" | "local" | "both";
  objects: CompiledObjectInfo[];
  positiveRuns: BootRunResult[];
  mutants: Record<string, { trapped: boolean; runs: BootRunResult[] }>;
  trappedMutantCount: number;
  totalMutantCount: number;
}

export function runVerifyLive(opts: {
  amuBin?: string;
  backend?: "gad" | "local" | "both";
  runAllMutants?: boolean;
  mutation?: M2MutationName;
  fuel?: number;
  timeoutSec?: number;
  sshHost?: string;
  workDir?: string;
  keepTmp?: boolean;
  linkDir?: string;
}): LiveVerifyReport {
  const linkDir = opts.linkDir ?? discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  const amuPath = discoverAmuCompiler(opts.amuBin, repoRoot);
  if (!amuPath) {
    throw new Error("Could not locate amu-full-root.macho; pass --amu <path> or set AMU_FULL_ROOT_MACHO");
  }

  const backend = opts.backend ?? "both";
  const fuel = opts.fuel ?? 4194304;
  const timeoutSec = opts.timeoutSec ?? 60;
  const sshHost = opts.sshHost ?? "gad";

  let createdTmp = false;
  let workDir: string;
  if (opts.workDir) {
    workDir = resolve(opts.workDir);
    mkdirSync(workDir, { recursive: true });
  } else {
    const ssdTmp = "/Volumes/Extreme SSD/261201-development/tmp";
    const parent = existsSync(ssdTmp) ? ssdTmp : tmpdir();
    workDir = mkdtempSync(join(parent, "w5-m2-"));
    createdTmp = true;
  }

  try {
    const amuInfo = {
      path: amuPath,
      bytes: statSync(amuPath).size,
      sha256: sha256File(amuPath),
    };

    const mutation = opts.mutation ?? "none";
    const pos = runConfiguration({
      amuBin: amuPath,
      repoRoot,
      linkDir,
      workDir,
      backend,
      mutation: opts.runAllMutants ? "none" : mutation,
      fuel,
      timeoutSec,
      sshHost,
    });

    let ok = pos.runs.every((r) => r.passed);
    const mutants: Record<string, { trapped: boolean; runs: BootRunResult[] }> = {};
    let trappedCount = 0;

    if (opts.runAllMutants) {
      const mutBackend: "gad" | "local" = backend === "local" ? "local" : "gad";
      for (const mutName of ALL_MUTANT_NAMES) {
        const mutRes = runConfiguration({
          amuBin: amuPath,
          repoRoot,
          linkDir,
          workDir,
          backend: mutBackend,
          mutation: mutName,
          fuel,
          timeoutSec,
          sshHost,
        });

        let trapped = mutRes.runs.every((r) => !r.passed);
        if (mutName === "elf-wx-rwx") {
          trapped = trapped && mutRes.runs.every((r) => !r.wxAuditOk && r.wxAuditError.includes("W^X VIOLATION"));
        } else {
          const wantMarker = M2_SOURCE_MUTATIONS[mutName].expectedFailMarker;
          trapped =
            trapped &&
            mutRes.runs.every(
              (r) =>
                r.qemuExitCode === 87 &&
                r.serialLog.includes(wantMarker) &&
                !r.serialLog.includes("AIUEOS_M2_7735HS_PASS"),
            );
        }

        if (trapped) trappedCount++;
        mutants[mutName] = { trapped, runs: mutRes.runs };
        ok = ok && trapped;
      }
    }

    return {
      ok,
      mode: "verify-live",
      amuCompiler: amuInfo,
      fuel,
      backend,
      objects: pos.objects,
      positiveRuns: pos.runs,
      mutants,
      trappedMutantCount: trappedCount,
      totalMutantCount: opts.runAllMutants ? ALL_MUTANT_NAMES.length : 0,
    };
  } finally {
    if (createdTmp && !opts.keepTmp) {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
}

function main(argv: string[]): number {
  let dryRun = false;
  let verifyLive = false;
  let backend: "gad" | "local" | "both" = "both";
  let runAllMutants = false;
  let mutation: M2MutationName = "none";
  let amuBin: string | undefined;
  let sshHost = "gad";
  let fuel = 4194304;
  let timeoutSec = 60;
  let jsonOut: string | undefined;
  let jsonMode = false;
  let keepTmp = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") dryRun = true;
    else if (a === "--verify-live") verifyLive = true;
    else if (a === "--run-all-mutants") runAllMutants = true;
    else if (a === "--json") jsonMode = true;
    else if (a === "--keep-tmp") keepTmp = true;
    else if (a === "--backend" && argv[i + 1]) backend = argv[++i] as "gad" | "local" | "both";
    else if (a === "--mutate" && argv[i + 1]) mutation = argv[++i] as M2MutationName;
    else if (a === "--amu" && argv[i + 1]) amuBin = argv[++i];
    else if (a === "--ssh-host" && argv[i + 1]) sshHost = argv[++i];
    else if (a === "--fuel" && argv[i + 1]) fuel = Number.parseInt(argv[++i], 10);
    else if (a === "--timeout" && argv[i + 1]) timeoutSec = Number.parseInt(argv[++i], 10);
    else if (a === "--json-out" && argv[i + 1]) jsonOut = argv[++i];
    else if (a === "--help" || a === "-h") {
      process.stdout.write(
        "Usage: node verify-m2-7735hs-kernel-elf.mts [--dry-run | --verify-live] [--backend gad|local|both] [--run-all-mutants] [--mutate <name>] [--amu <path>] [--json] [--json-out <file>]\n",
      );
      return 0;
    } else {
      process.stderr.write(`Unknown argument: ${a}\n`);
      return 2;
    }
  }

  if (!dryRun && !verifyLive) {
    dryRun = true;
  }

  if (dryRun) {
    const report = runDryCheck();
    if (jsonOut) writeFileSync(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (jsonMode) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        `M2 dry-run: ${report.ok ? "PASS" : "FAIL"} (modules=${report.moduleCount}, exports=${report.exportCount}, harnessCLines=${report.harnessCLines}/${report.maxAllowedCLines}, mutants=${report.mutantCount})\n`,
      );
      for (const e of report.errors) process.stderr.write(`  ERROR: ${e}\n`);
    }
    return report.ok ? 0 : 1;
  }

  const report = runVerifyLive({
    amuBin,
    backend,
    runAllMutants,
    mutation,
    fuel,
    timeoutSec,
    sshHost,
    keepTmp,
  });

  if (jsonOut) {
    writeFileSync(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      `M2 verify-live: ${report.ok ? "PASS" : "FAIL"} (objects=${report.objects.length}, runs=${report.positiveRuns.length}, mutants=${report.trappedMutantCount}/${report.totalMutantCount})\n`,
    );
    for (const r of report.positiveRuns) {
      process.stdout.write(
        `  [${r.backend}/${r.accel}] ${r.passed ? "PASS" : "FAIL"} exit=${r.qemuExitCode} bytes=${r.kernelBytes} sha256=${r.kernelSha256.slice(0, 16)}...\n`,
      );
      if (!r.passed) process.stderr.write(`    reason: ${r.failureReason}\n`);
    }
    for (const [mName, mRes] of Object.entries(report.mutants)) {
      const r0 = mRes.runs[0];
      process.stdout.write(
        `  [mutant:${mName}] ${mRes.trapped ? "TRAPPED" : "ESCAPED"} exit=${r0?.qemuExitCode ?? -1} wxOk=${r0?.wxAuditOk ?? false}\n`,
      );
    }
  }
  return report.ok ? 0 : 1;
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(realpathSync(resolve(process.argv[1]))).href === import.meta.url;
  } catch {
    return fileURLToPath(import.meta.url) === resolve(process.argv[1]);
  }
})();

if (isMainModule) {
  process.exit(main(process.argv.slice(2)));
}
