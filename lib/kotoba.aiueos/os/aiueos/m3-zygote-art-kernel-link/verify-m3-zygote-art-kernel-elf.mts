#!/usr/bin/env node
/**
 * KOTOBA-1048 / KOTOBA-1045: AIUEOS O1 C-Free Kernel Boundary + M3 All-17
 * Pure-Kotoba KERNEL_M3_7735HS.ELF Compiler, Linker, Symbol & W^X Auditor,
 * Dual-ISA (x86_64 + aarch64) ET_REL Verifier, Live KVM/QEMU Boot Runner &
 * 11-Mutant Negative Controller.
 *
 * Pure Node 26 TypeScript (.mts) — ZERO .sh, ZERO .mjs, ZERO Python, ZERO heredocs.
 *
 * Links ALL 17 Amu-compiled pure-Kotoba ELF64 ET_REL objects (133 exported symbols):
 *   1-4   (7735HS HW): acpi_pcie_ecam, nvme_gpt14, net_r8169_e1000e_tcp, gpu_gop_amdgpu_hid
 *   5-8   (L1-L4 AOSP): aosp_avb2_ab, aosp_kernel_mm_sched, aosp_gki_syscall, aosp_binder_security
 *   9-14  (L5-L9 AOSP): aosp_bionic_elf_zygote, aosp_dex_art_vm, aosp_apk_pkg_installer,
 *                       aosp_treble_hal_vintf, aosp_system_server_core, aosp_surfaceflinger_lineage
 *   15-17 (O1 Boundary): o1_pmm_vmm_pt_wx, o1_smp_irq_sched, o1_gki_binder_grant_dispatch
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  copyFileSync,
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
import {
  FIXTURE_PATH,
  FIXTURE_QEMU_ARGS,
} from "./m3-avb-fixture.mts";
import {
  ALIAS_LD_NAME,
  DRIVER_FUEL,
  DRIVER_QEMU_ARGS,
  DRIVER_SOURCES,
  ENTRY_ASM_NAME,
  HARNESS_DIR_NAME,
  HARNESS_TARGET,
  MAX_ENTRY_ASM_CODE_LINES,
  countAsmCodeLines,
  externAlias,
  generateHarness,
  staleHarnessFiles,
  writeHarnessFiles,
} from "./m3-harness-kotoba.mts";

export const PF_X = 0x1;
export const PF_W = 0x2;
export const PF_R = 0x4;
export const PT_LOAD = 1;
export const PT_NOTE = 4;
export const SHF_WRITE = 0x1;
export const SHF_ALLOC = 0x2;
export const SHF_EXECINSTR = 0x4;
export const SHT_SYMTAB = 2;
export const SHT_RELA = 4;
export const ET_REL = 1;
export const ET_EXEC = 2;
export const EM_X86_64 = 62;
export const EM_AARCH64 = 183;
export const STB_LOCAL = 0;
export const STB_GLOBAL = 1;
export const M3_MIN_LOAD_ADDR = 0x100000, M3_MAX_BSS_END = 0x400000;
/** KOTOBA-1045: the O1 kernel path is C-free; the former 187-line m3_harness.c is Kotoba now. */
export const MAX_ALLOWED_C_LINES = 0;
export { MAX_ENTRY_ASM_CODE_LINES };
/** The only non-Kotoba source admitted on the O1 kernel path (see the header of m3_entry.S). */
export const O1_NATIVE_SOURCE_ALLOWLIST: readonly string[] = [ENTRY_ASM_NAME];
/** Extensions that count as C or assembly on the O1 kernel path. */
export const C_OR_ASM_EXTENSIONS: readonly string[] = [".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".S", ".s", ".asm", ".inc"];

export const EXPECTED_SERIAL_MARKERS = [
  "AIUEOS_M3_7735HS_BOOT",
  "AIUEOS_M3_M2_HW_OK",
  "AIUEOS_M3_M2_AOSP_OK",
  "AIUEOS_M3_BIONIC_ZYGOTE_OK",
  "AIUEOS_M3_DEX_ART_VM_OK",
  "AIUEOS_M3_APK_INSTALLER_OK",
  "AIUEOS_M3_TREBLE_HAL_OK",
  "AIUEOS_M3_SYSTEM_SERVER_OK",
  "AIUEOS_M3_SF_LINEAGE_MEIJI_OK",
  "AIUEOS_M3_O1_BOUNDARY_OK",
  "AIUEOS_M3_KERNEL_CODEGEN_OK",
  "AIUEOS_M3_7735HS_PASS",
] as const;

/** Negative control: q35 would otherwise add its default e1000e (52:54:00:12:34:56) on an unrestricted user network. */
export const NO_NIC_QEMU_ARGS: readonly string[] = ["-nic", "none"];

/** KOTOBA-1045 lever 1: markers of the C-free driver stage (QEMU e1000e attached). */
export const EXPECTED_DRIVER_MARKERS = ["AIUEOS_M3_E1000E_DRIVER_OK"] as const;

/** os-cfree-pmm-vmm stage marker. */
export const EXPECTED_PMW_MARKERS = ["AIUEOS_M3_PMM_VMM_CF_OK"] as const;

/** os-cfree-pmm-vmm live .bss-backed engine marker. */
export const EXPECTED_PML_MARKERS = ["AIUEOS_M3_PMM_VMM_LIVE_OK"] as const;

/** os-smp-sched-syscall live .bss-backed engine marker. */
export const EXPECTED_SXS_MARKERS = ["AIUEOS_M3_SMP_SYSCALL_OK"] as const;

/** os-binder-ashmem live .bss-backed engine marker. */
export const EXPECTED_BND_MARKERS = ["AIUEOS_M3_BINDER_ASHMEM_OK"] as const;

/** os-selinux-keymint live .bss-backed engine marker. */
export const EXPECTED_SKM_MARKERS = ["AIUEOS_M3_SELINUX_KEYMINT_OK"] as const;

/** os-vfs-proc-sys-dev live .bss-backed engine marker. */
export const EXPECTED_VFS_MARKERS = ["AIUEOS_M3_VFS_PROC_SYS_DEV_OK"] as const;

/** os-avb2-ab-kvm live AVB 2.0 verified-boot & A/B slot marker. */
export const EXPECTED_AVB_MARKERS = ["AIUEOS_M3_AVB2_AB_OK"] as const;
/** os-init-netstack live PID 1 init + Green-Cross netstack marker. */
export const EXPECTED_INS_MARKERS = ["AIUEOS_M3_INIT_NETSTACK_OK exports=8"] as const;
/** os-bionic-linker live dynamic linker, NDK namespace, GOT/RELRO, and TLS/canary marker. */
export const EXPECTED_BNK_MARKERS = ["AIUEOS_M3_BIONIC_LINKER_OK exports=8"] as const;
/** os-zygote-art-apk live Zygote, bounded ART VM, and APK v2/v3 installer marker. */
export const EXPECTED_ZAA_MARKERS = ["AIUEOS_M3_ZYGOTE_ART_APK_OK exports=8"] as const;
/** os-treble-hal live AIDL/VINTF, DMA-BUF W^X, Green-Cross, and kill-switch marker. */
export const EXPECTED_THL_MARKERS = ["AIUEOS_M3_TREBLE_HAL_LIVE_OK exports=8"] as const;
/** os-system-server live AMS/PMS/WMS lifecycle and anti-tapjacking marker. */
export const EXPECTED_SYS_MARKERS = ["AIUEOS_M3_SYSTEM_SERVER_LIVE_OK exports=8"] as const;
/** os-webview live policy, sandbox, origin-isolation, Green-Cross egress, SSRF, and IPC marker. */
export const EXPECTED_WVW_MARKERS = ["AIUEOS_M3_WEBVIEW_LIVE_OK exports=8"] as const;
/** os-awai-apps live PQ-hybrid admission, Gate K11 catalog, grant isolation, and Meiji router marker. */
export const EXPECTED_AWA_MARKERS = ["AIUEOS_M3_AWAI_APPS_LIVE_OK exports=8"] as const;
export const EXPECTED_ENL_MARKERS = ["AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_OK exports=8"] as const;

export interface M3ModuleSpec {
  name: string;
  relPath: string;
  exports: readonly string[];
}

export const M3_MODULES: readonly M3ModuleSpec[] = [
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
  {
    name: "aosp_bionic_elf_zygote",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_bionic_elf_zygote.kotoba",
    exports: [
      "admit-elf64-header",
      "admit-elf64-segment",
      "admit-linker64-reloc",
      "admit-ndk-symbol-version",
      "zygote-reintersect-caps",
      "zygote-state-transition",
      "zygote-cow-fork-admit",
    ],
  },
  {
    name: "aosp_dex_art_vm",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_dex_art_vm.kotoba",
    exports: [
      "admit-dex-header",
      "admit-dex-section",
      "dex-pack-meta",
      "dex-exec-with-regs",
      "dex-exec",
      "dex-result-value",
      "dex-result-fuel",
      "dex-result-void?",
    ],
  },
  {
    name: "aosp_apk_pkg_installer",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_apk_pkg_installer.kotoba",
    exports: [
      "admit-apk-sig-block",
      "admit-apk-sig-scheme",
      "admit-pkg-upgrade",
      "pkg-intersect-permissions",
      "pkg-install-admit",
      "pkg-state-transition",
    ],
  },
  {
    name: "aosp_treble_hal_vintf",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_treble_hal_vintf.kotoba",
    exports: [
      "vintf-pack-ver",
      "vintf-pack-matrix",
      "vintf-negotiate",
      "hal-pack-gfx",
      "hal-graphics-admit",
      "hal-audio-admit",
      "hal-connectivity-admit",
      "hal-sensor-power-admit",
    ],
  },
  {
    name: "aosp_system_server_core",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_system_server_core.kotoba",
    exports: [
      "ams-transition",
      "ams-pack-intent",
      "ams-admit-intent",
      "pms-pack-pkg",
      "pms-admit-caps",
      "wms-pack-rect",
      "wms-pack-win",
      "wms-admit-focus",
    ],
  },
  {
    name: "aosp_surfaceflinger_lineage",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/aosp_surfaceflinger_lineage.kotoba",
    exports: [
      "sf-pack-layer",
      "sf-pack-frame",
      "sf-compose-admit",
      "lineage-trust-score",
      "lineage-privacy-guard",
      "lineage-updater-admit",
      "meiji-pack-action",
      "meiji-osdk-route",
    ],
  },
  {
    name: "o1_pmm_vmm_pt_wx",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_pmm_vmm_pt_wx.kotoba",
    exports: [
      "o1-pte-pack",
      "o1-pte-verify-wx",
      "o1-pt-walk-admit",
      "o1-pmm-vmm-map-step",
      "o1-pmm-vmm-mprotect-wx",
      "o1-pmm-cow-fault-step",
      "o1-vmm-guard-unmap-check",
      "o1-mm-boundary-selftest",
    ],
  },
  {
    name: "o1_smp_irq_sched",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_smp_irq_sched.kotoba",
    exports: [
      "o1-irq-pack-state",
      "o1-irq-dispatch-step",
      "o1-timer-preempt-tick",
      "o1-smp-ipi-route",
      "o1-sched-context-switch",
      "o1-smp-runqueue-pick",
      "o1-sched-affinity-migrate",
      "o1-smp-boundary-selftest",
    ],
  },
  {
    name: "o1_gki_binder_grant_dispatch",
    relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_gki_binder_grant_dispatch.kotoba",
    exports: [
      "o1-gki-dispatch",
      "o1-binder-grant-dispatch",
      "o1-ashmem-grant-gate",
      "o1-keymint-slot-dispatch",
      "o1-oac-stage-verdict",
      "o1-k296-ceiling-gate",
      "o1-grant-default-deny",
      "o1-dispatch-boundary-selftest",
    ],
  },
];

export const O1_MODULES: readonly M3ModuleSpec[] = M3_MODULES.slice(14);

export type M3MutationName =
  | "none"
  | "zygote-uid-priv"
  | "dex-unknown-op"
  | "dex-fuel-exhaust"
  | "apk-v1-only"
  | "treble-vintf-domain"
  | "elf-wx-rwx"
  | "gpt-crc32"
  | "amdgpu-bar-wx"
  | "o1-pte-wx"
  | "o1-irq-spurious"
  | "o1-binder-wildcard"
  | "pmw-overlap-accept"
  | "pml-sticky-w2x"
  | "pml-cow-no-split"
  | "sxs-preempt-lock-holder"
  | "sxs-fd-aba-reuse"
  | "bnd-grant-bypass"
  | "bnd-ashmem-purge-pinned"
  | "skm-neverallow-bypass"
  | "skm-keymint-export-raw"
  | "vfs-ro-write-bypass"
  | "vfs-path-escape-bypass"
  | "avb-sig-verify-bypass"
  | "avb-rollback-floor-bypass"
  | "ins-ro-prop-overwrite"
  | "ins-egress-default-bypass"
  | "bnk-textrel-bypass"
  | "bnk-relro-write-bypass"
  | "zaa-zygote-uid-priv-bypass"
  | "zaa-apk-downgrade-bypass"
  | "thl-dmabuf-wx-bypass"
  | "thl-conn-egress-bypass"
  | "sys-pms-dangerous-bypass"
  | "sys-wms-tapjack-bypass"
  | "wvw-egress-default-bypass"
  | "wvw-ssrf-private-bypass"
  | "awa-pq-sig-bypass"
  | "awa-grant-isolation-bypass"
  | "enl-hardening-bypass"
  | "enl-seccomp-escape-bypass";

export interface SourceMutationSpec {
  moduleName: string;
  oldSnippet: string;
  newSnippet: string;
  expectedFailMarker: string;
  description: string;
}

export const M3_SOURCE_MUTATIONS: Record<Exclude<M3MutationName, "none" | "elf-wx-rwx">, SourceMutationSpec> = {
  "zygote-uid-priv": {
    moduleName: "aosp_bionic_elf_zygote",
    oldSnippet: "(if (or (< child-uid APP-UID-MIN) (> child-uid APP-UID-MAX))\n                ERR-ZYGOTE-CHILD-UID-PRIV",
    newSnippet: "(if (or (< child-uid APP-UID-MIN) (> child-uid APP-UID-MAX))\n                0",
    expectedFailMarker: "AIUEOS_M3_ZYGOTE_PRIV_FAIL",
    description: "Weaken Zygote child UID >= 10000 privilege drop refusal (-1205) to admit privileged UID 9999",
  },
  "dex-unknown-op": {
    moduleName: "aosp_dex_art_vm",
    oldSnippet: "ERR-VM-UNKNOWN-OPCODE))))))))))))))",
    newSnippet: "0))))))))))))))",
    expectedFailMarker: "AIUEOS_M3_DEX_ART_VM_FAIL",
    description: "Weaken Dalvik VM unknown opcode refusal (-2109) to return 0",
  },
  "dex-fuel-exhaust": {
    moduleName: "aosp_dex_art_vm",
    oldSnippet: "(if (<= fuel 0)\n      ERR-VM-FUEL-EXHAUSTED",
    newSnippet: "(if (<= fuel 0)\n      0",
    expectedFailMarker: "AIUEOS_M3_DEX_ART_VM_FAIL",
    description: "Weaken Dalvik VM fuel exhaustion refusal (-2104) to return 0",
  },
  "apk-v1-only": {
    moduleName: "aosp_apk_pkg_installer",
    oldSnippet: "(if (or (not (= v1-only-flag 0)) (= scheme-id 1))\n    ERR-APK-V1-ONLY-REFUSED",
    newSnippet: "(if (or (not (= v1-only-flag 0)) (= scheme-id 1))\n    2",
    expectedFailMarker: "AIUEOS_M3_APK_INSTALLER_FAIL",
    description: "Weaken APK v1-only JAR signing refusal (-3010) to admit v1-only as v2",
  },
  "treble-vintf-domain": {
    moduleName: "aosp_treble_hal_vintf",
    oldSnippet: "(if (not (= v-dom m-dom))\n          -502",
    newSnippet: "(if (not (= v-dom m-dom))\n          1024",
    expectedFailMarker: "AIUEOS_M3_TREBLE_HAL_FAIL",
    description: "Weaken Treble VINTF HAL domain mismatch refusal (-502) to admit mismatched domain",
  },
  "gpt-crc32": {
    moduleName: "nvme_gpt14",
    oldSnippet: "(not (= stored-crc computed-crc))) -324",
    newSnippet: "(not (= stored-crc computed-crc))) 14",
    expectedFailMarker: "AIUEOS_M3_M2_HW_FAIL",
    description: "Weaken GPT header CRC32 mismatch refusal (-324) to admit corrupted GPT",
  },
  "amdgpu-bar-wx": {
    moduleName: "gpu_gop_amdgpu_hid",
    oldSnippet: ";; W^X: ANY executable bit (PROT_EXEC = 4) on MMIO/VRAM is strictly refused!\n        (not (= (bit-and page-prot 4) 0)) -520",
    newSnippet: ";; W^X: weakened\n        (not (= (bit-and page-prot 4) 0)) 0",
    expectedFailMarker: "AIUEOS_M3_M2_HW_FAIL",
    description: "Weaken AMDGPU MMIO/VRAM BAR W^X PROT_EXEC refusal (-520) to admit RWX BAR",
  },
  "o1-pte-wx": {
    moduleName: "o1_pmm_vmm_pt_wx",
    oldSnippet: "(and (= w-bit 1) (= nx-bit 0)) -603",
    newSnippet: "(and (= w-bit 1) (= nx-bit 0)) 0",
    expectedFailMarker: "AIUEOS_M3_O1_BOUNDARY_FAIL",
    description: "Weaken O1 PTE W^X RWX refusal (-603) to admit writable+executable PTE",
  },
  "o1-irq-spurious": {
    moduleName: "o1_smp_irq_sched",
    oldSnippet: "(or (< irq-id 0) (and (= isa 1) (>= irq-id 1020)) (and (= isa 2) (or (< irq-id 32) (>= irq-id 256)))) -701",
    newSnippet: "(or (< irq-id 0) (and (= isa 1) (>= irq-id 1020)) (and (= isa 2) (or (< irq-id 32) (>= irq-id 256)))) 0",
    expectedFailMarker: "AIUEOS_M3_O1_BOUNDARY_FAIL",
    description: "Weaken O1 spurious/OOB IRQ INTID refusal (-701) to admit spurious INTID 1023",
  },
  "o1-binder-wildcard": {
    moduleName: "o1_gki_binder_grant_dispatch",
    oldSnippet: "(and (= profile 1) (= has-wc 1)) -220",
    newSnippet: "(and (= profile 1) (= has-wc 1)) 1",
    expectedFailMarker: "AIUEOS_M3_O1_BOUNDARY_FAIL",
    description: "Weaken O1 Binder/kotoba.grant production wildcard refusal (-220) to admit wildcard",
  },
  "pmw-overlap-accept": {
    moduleName: "o1_pmm_vmm_cfree",
    oldSnippet: "(if (or (and (< fs ghi) (< glo (+ fs fp))) (and (< fs (+ es ep)) (< es (+ fs fp)))) -705 fresh)",
    newSnippet: "(if (or (and (< fs ghi) (< glo (+ fs fp))) (and (< fs (+ es ep)) (< es (+ fs fp)))) fresh fresh)",
    expectedFailMarker: "AIUEOS_M3_PMM_VMM_CF_FAIL",
    description: "Weaken PMW overlap refusal (-705) to admit a mapping over an existing VMA",
  },
  "pml-sticky-w2x": {
    moduleName: "o1_pmm_vmm_live",
    oldSnippet: "(and (= (vma-sticky w) 1) (not (= (bit-and new-prot 4) 0))) -809",
    newSnippet: "(and (= (vma-sticky w) 1) (not (= (bit-and new-prot 4) 0))) 0",
    expectedFailMarker: "AIUEOS_M3_PMM_VMM_LIVE_FAIL",
    description: "Weaken live PMM/VMM sticky W->X refusal (-809) to admit RO->RX upgrade after write",
  },
  "pml-cow-no-split": {
    moduleName: "o1_pmm_vmm_live",
    oldSnippet: "(let [new-pfn (+ 256 new-idx)\n                              nf (fr-set new-idx (fr-pack 1 1 0))\n                              fc (meta-set 512 (- (meta-get 512) 1))\n                              cp (copy-page old-idx new-idx 0)\n                              wv (if (not (= write-val 0)) (pg-set new-idx 0 write-val) 0)\n                              rl (release-frame old-idx)\n                              up (pte-set vpn (mk-pte new-pfn 3 0))\n                              cs (bump-meta 528)\n                              tg (bump-meta 520)\n                              fn (kernel-fence-full)]\n                          new-pfn)",
    newSnippet: "(let [wv (if (not (= write-val 0)) (pg-set old-idx 0 write-val) 0)]\n                          old-pfn)",
    expectedFailMarker: "AIUEOS_M3_PMM_VMM_LIVE_FAIL",
    description: "Weaken live CoW write-fault clone to overwrite parent frame in place without splitting",
  },
  "sxs-preempt-lock-holder": {
    moduleName: "o1_smp_sched_live",
    oldSnippet: "(if (and (>= cur-slot 0) (= timer-masked 1) (> lock-held 0))",
    newSnippet: "(if (and (>= cur-slot 0) (= timer-masked 99) (> lock-held 0))",
    expectedFailMarker: "AIUEOS_M3_SMP_SYSCALL_FAIL",
    description: "Weaken #1466 lock-holder-while-timer-masked guard so tick preempts a lock holder",
  },
  "sxs-fd-aba-reuse": {
    moduleName: "o1_smp_sched_live",
    oldSnippet: "(not (= (fd-gen w) hgen))",
    newSnippet: "false",
    expectedFailMarker: "AIUEOS_M3_SMP_SYSCALL_FAIL",
    description: "Weaken monotonic FD generation check to allow stale ABA handle reuse",
  },
  "bnd-grant-bypass": {
    moduleName: "o1_binder_ashmem_live",
    oldSnippet: "(or (= (proc-revoked cw) 1) (= (bit-and (proc-grant cw) 1) 0))",
    newSnippet: "false",
    expectedFailMarker: "AIUEOS_M3_BINDER_ASHMEM_FAIL",
    description: "Weaken Binder Grant/revocation gate so a revoked process can send transactions",
  },
  "bnd-ashmem-purge-pinned": {
    moduleName: "o1_binder_ashmem_live",
    oldSnippet: "(or (= (ash-state aw) 1) (> (ash-pins aw) 0))",
    newSnippet: "false",
    expectedFailMarker: "AIUEOS_M3_BINDER_ASHMEM_FAIL",
    description: "Weaken Ashmem purge refusal so a pinned shared-memory region can be purged",
  },
  "skm-neverallow-bypass": {
    moduleName: "o1_selinux_keymint_live",
    oldSnippet: "(not (= (check-neverallow 0 sdom tdom tcls perm) 0))",
    newSnippet: "false",
    expectedFailMarker: "AIUEOS_M3_SELINUX_KEYMINT_FAIL",
    description: "Weaken SELinux neverallow enforcement so a pre-existing allow rule bypasses neverallow",
  },
  "skm-keymint-export-raw": {
    moduleName: "o1_selinux_keymint_live",
    oldSnippet: "(or (= op 5) (not (= (bit-and msg-or-flag 1) 0)))",
    newSnippet: "false",
    expectedFailMarker: "AIUEOS_M3_SELINUX_KEYMINT_FAIL",
    description: "Weaken ADR-0093 KeyMint raw key-material export refusal (-230)",
  },
  "vfs-ro-write-bypass": { moduleName: "o1_vfs_proc_sys_dev_live", oldSnippet: "(or (= (mnt-ro mw) 1) (= (ino-ro iw) 1))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL", description: "Weaken VFS read-only mount and immutable inode write refusal (-30 -EROFS)" },
  "vfs-path-escape-bypass": { moduleName: "o1_vfs_proc_sys_dev_live", oldSnippet: "(or (not (= (bit-and flags 1) 0)) (= dir-ino root-ino))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL", description: "Weaken VFS parent-traversal jail-root and NO_DOTDOT escape refusal (-18 -EXDEV)" },
  "avb-sig-verify-bypass": { moduleName: "o1_avb2_ab_live", oldSnippet: "(if (not (= sig-ok 1))\n                    -1438", newSnippet: "(if false\n                    -1438", expectedFailMarker: "AIUEOS_M3_AVB2_AB_FAIL", description: "Weaken AVB2 RSA-2048 signature verification gate so untrusted vbmeta_x is admitted" },
  "avb-rollback-floor-bypass": { moduleName: "o1_avb2_ab_live", oldSnippet: "(< rb floor) -1435", newSnippet: "false -1435", expectedFailMarker: "AIUEOS_M3_AVB2_AB_FAIL", description: "Weaken AVB2 anti-rollback floor enforcement so rollback index 2 passes floor 3" },
  "ins-ro-prop-overwrite": { moduleName: "o1_init_netstack_live", oldSnippet: "(and (= (prop-ro pm) 1) (= (prop-set pm) 1))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_INIT_NETSTACK_FAIL", description: "Weaken PID 1 ro.* write-once property immutability refusal (-1515)" },
  "ins-egress-default-bypass": { moduleName: "o1_init_netstack_live", oldSnippet: "(and (= (load-a 1096) 1) (uid-egress? uid))", newSnippet: "true", expectedFailMarker: "AIUEOS_M3_INIT_NETSTACK_FAIL", description: "Weaken Green-Cross default-egress-off gate (-1520)" },
  "bnk-textrel-bypass": { moduleName: "o1_bionic_linker_live", oldSnippet: "(not (= (bit-and dyn-fl 1) 0))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_BIONIC_LINKER_FAIL", description: "Weaken Bionic linker DT_TEXTREL/DF_TEXTREL refusal (-1612)" },
  "bnk-relro-write-bypass": { moduleName: "o1_bionic_linker_live", oldSnippet: "(= (so-relro-state sw) 2)", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_BIONIC_LINKER_FAIL", description: "Weaken Bionic linker post-RELRO seal GOT immutability refusal (-1621)" },
  "zaa-zygote-uid-priv-bypass": { moduleName: "o1_zygote_art_apk_live", oldSnippet: "(or (< child-uid 10000) (> child-uid 19999))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_ZYGOTE_ART_APK_FAIL", description: "Weaken Zygote child UID >= 10000 privilege drop refusal (-1731)" },
  "zaa-apk-downgrade-bypass": { moduleName: "o1_zygote_art_apk_live", oldSnippet: "(<= new-ver (pkg-ver cur-w))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_ZYGOTE_ART_APK_FAIL", description: "Weaken APK anti-downgrade version monotonicity refusal (-1712)" },
  "thl-dmabuf-wx-bypass": { moduleName: "o1_treble_hal_live", oldSnippet: "(not (= (bit-and prot 4) 0))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_TREBLE_HAL_LIVE_FAIL", description: "Weaken Gralloc DMA-BUF W^X PROT_EXEC refusal (-1813)" },
  "thl-conn-egress-bypass": { moduleName: "o1_treble_hal_live", oldSnippet: "(or (= (load-a 1112) 0) (= (bit-and eff 128) 0))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_TREBLE_HAL_LIVE_FAIL", description: "Weaken Connectivity HAL Green-Cross default-egress-off gate (-1820)" },
  "sys-pms-dangerous-bypass": { moduleName: "o1_system_server_live", oldSnippet: "(not (= (bit-and (pkg-dgrants-get slot) pbit) pbit))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL", description: "Weaken PMS runtime dangerous permission default-deny refusal (-1913)" },
  "sys-wms-tapjack-bypass": { moduleName: "o1_system_server_live", oldSnippet: "(win-obscured? 1 slot)", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_SYSTEM_SERVER_LIVE_FAIL", description: "Weaken WMS cross-UID overlay anti-tapjacking refusal (-1935)" },
  "wvw-egress-default-bypass": { moduleName: "o1_webview_live", oldSnippet: "(or (= (load-a 1040) 0) (= (allow-find 1 vuid host ip) 0))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_WEBVIEW_LIVE_FAIL", description: "Weaken WebView Green-Cross default-egress-off and origin allowlist gate (-2022)" },
  "wvw-ssrf-private-bypass": { moduleName: "o1_webview_live", oldSnippet: "(or (= o0 0) (= o0 10) (= o0 127) (>= o0 224) (and (= o0 100) (>= o1 64) (<= o1 127)) (and (= o0 169) (= o1 254)) (and (= o0 172) (>= o1 16) (<= o1 31)) (and (= o0 192) (= o1 168)))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_WEBVIEW_LIVE_FAIL", description: "Weaken WebView SSRF private/loopback/CGNAT/metadata IPv4 refusal (-2021)" },
  "awa-pq-sig-bypass": { moduleName: "o1_awai_apps_live", oldSnippet: "(not (= sig-alg 2))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_AWAI_APPS_LIVE_FAIL", description: "Weaken Awai app PQ-hybrid ML-DSA-65 + Ed25519 signature floor refusal (-2111)" },
  "awa-grant-isolation-bypass": { moduleName: "o1_awai_apps_live", oldSnippet: "(not (= (bit-and needed-mask sess-grants) needed-mask))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_AWAI_APPS_LIVE_FAIL", description: "Weaken Awai/Meiji session kotoba.grant intersection isolation gate (-2133)" },
  "enl-hardening-bypass": { moduleName: "o1_ext_native_libs_live", oldSnippet: "(not (= (bit-and harden 127) 127))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL", description: "Weaken external native .so 7-bit ELF and supply-chain hardening gate (-2215)" },
  "enl-seccomp-escape-bypass": { moduleName: "o1_ext_native_libs_live", oldSnippet: "(not (= (bit-and sys-fl 7) 0))", newSnippet: "false", expectedFailMarker: "AIUEOS_M3_EXT_NATIVE_LIBS_LIVE_FAIL", description: "Weaken external native sandbox seccomp execve/ptrace/socket/dev escape refusal (-2230)" },
};

export const ALL_MUTANT_NAMES: readonly Exclude<M3MutationName, "none">[] = [
  "zygote-uid-priv", "dex-unknown-op", "dex-fuel-exhaust", "apk-v1-only",
  "treble-vintf-domain", "elf-wx-rwx", "gpt-crc32", "amdgpu-bar-wx",
  "o1-pte-wx", "o1-irq-spurious", "o1-binder-wildcard", "pmw-overlap-accept",
  "pml-sticky-w2x", "pml-cow-no-split", "sxs-preempt-lock-holder", "sxs-fd-aba-reuse",
  "bnd-grant-bypass", "bnd-ashmem-purge-pinned", "skm-neverallow-bypass", "skm-keymint-export-raw",
  "vfs-ro-write-bypass", "vfs-path-escape-bypass", "avb-sig-verify-bypass", "avb-rollback-floor-bypass",
  "ins-ro-prop-overwrite", "ins-egress-default-bypass", "bnk-textrel-bypass", "bnk-relro-write-bypass", "zaa-zygote-uid-priv-bypass", "zaa-apk-downgrade-bypass", "thl-dmabuf-wx-bypass", "thl-conn-egress-bypass", "sys-pms-dangerous-bypass", "sys-wms-tapjack-bypass", "wvw-egress-default-bypass", "wvw-ssrf-private-bypass", "awa-pq-sig-bypass", "awa-grant-isolation-bypass", "enl-hardening-bypass", "enl-seccomp-escape-bypass",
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

export interface ElfObjectInspection {
  eType?: number;
  eMachine?: number;
  textBytes: number;
  rodataBytes: number;
  dataBytes: number;
  globalSymbols: string[];
  localSymbols: string[];
  relaSectionCount?: number;
  relocationCount?: number;
  relocationTypes?: number[];
  hasWxViolation?: boolean;
}

export interface ObjectSymbolAuditResult {
  ok: boolean;
  totalGlobals: number;
  expectedExports: number;
  duplicateGlobals: Array<{ symbol: string; modules: string[] }>;
  missingExports: string[];
  totalKotobaTextBytes: number;
}

export interface CompiledObjectInfo {
  name: string;
  target: string;
  eType?: number;
  eMachine?: number;
  sourceSha256: string;
  objBytes: number;
  textBytes: number;
  objSha256: string;
  globalExports: string[];
  localSymbolCount: number;
  relocationCount?: number;
  relocationTypes?: number[];
  compilerStdout: string;
}

export interface BootRunResult {
  backend: "gad" | "local";
  accel: "kvm" | "tcg";
  mutation: M3MutationName;
  kernelBytes: number;
  kernelSha256: string;
  kotobaTextBytes: number;
  harnessTextBytes: number;
  entryTextBytes: number;
  kotobaTextSharePct: number;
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
  /** Lines of C on the O1 kernel path (must be 0). */
  harnessCLines: number;
  maxAllowedCLines: number;
  /** C or assembly files on the O1 kernel path outside O1_NATIVE_SOURCE_ALLOWLIST. */
  nonKotobaSourcesFound: string[];
  harnessKotobaObjects: number;
  entryAsmLines: number;
  entryAsmCodeLines: number;
  maxEntryAsmCodeLines: number;
  mutantCount: number;
  forbiddenScriptsFound: string[];
  errors: string[];
}

export interface ClaimCeiling {
  physicalScorePct: 0;
  strictHardwareVerified: false;
  requiresOwnerPhysicalGate: true;
  devicePassCounted: false;
}

export const M3_CLAIM_CEILING: ClaimCeiling = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  requiresOwnerPhysicalGate: true,
  devicePassCounted: false,
};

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
    join(repoRoot, "_native", "amu", "seed", "bootstrap", "aarch64-macos", "amu-full-root.macho"),
    "/Volumes/Extreme SSD/261201-development/worktrees/wave7-amu-98/seed/bootstrap/aarch64-macos/amu-full-root.macho",
    "/Volumes/Extreme SSD/261201-development/worktrees/amu-aiueos-a64-kernel-t1/seed/bootstrap/aarch64-macos/amu-full-root.macho",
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

export function inspectElf64ObjectBuffer(buf: Buffer): ElfObjectInspection {
  if (buf.length < 64 || buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
    throw new Error("Object is not an ELF file");
  }
  if (buf[4] !== 2 || buf[5] !== 1) {
    throw new Error(`Expected ELF64 LE object, got class=${buf[4]} data=${buf[5]}`);
  }
  const eType = buf.readUInt16LE(16);
  const eMachine = buf.readUInt16LE(18);
  const eShoff = Number(buf.readBigUInt64LE(40));
  const eShentsize = buf.readUInt16LE(58);
  const eShnum = buf.readUInt16LE(60);
  const eShstrndx = buf.readUInt16LE(62);
  if (eShoff === 0 || eShnum === 0 || eShstrndx >= eShnum) {
    throw new Error("ELF64 object missing section headers");
  }

  const shstrHdr = eShoff + eShstrndx * eShentsize;
  const shstrOff = Number(buf.readBigUInt64LE(shstrHdr + 24));
  const shstrSz = Number(buf.readBigUInt64LE(shstrHdr + 32));
  const shstr = buf.subarray(shstrOff, shstrOff + shstrSz);

  let textBytes = 0;
  let rodataBytes = 0;
  let dataBytes = 0;
  let symtabOff = 0;
  let symtabSz = 0;
  let symtabLink = 0;
  let relaSectionCount = 0;
  let relocationCount = 0;
  const relocationTypesSet = new Set<number>();
  let hasWxViolation = false;

  for (let i = 0; i < eShnum; i++) {
    const off = eShoff + i * eShentsize;
    if (off + 56 > buf.length) break;
    const shName = buf.readUInt32LE(off);
    const shType = buf.readUInt32LE(off + 4);
    const shFlags = Number(buf.readBigUInt64LE(off + 8));
    const shOffset = Number(buf.readBigUInt64LE(off + 24));
    const shSize = Number(buf.readBigUInt64LE(off + 32));
    const shLink = buf.readUInt32LE(off + 40);
    const nul = shstr.indexOf(0, shName);
    const name = nul >= 0 ? shstr.subarray(shName, nul).toString("ascii") : "";
    if (name === ".text" || name.startsWith(".text.")) textBytes += shSize;
    else if (name === ".rodata" || name.startsWith(".rodata.")) rodataBytes += shSize;
    else if (name === ".data" || name.startsWith(".data.")) dataBytes += shSize;
    if ((shFlags & SHF_ALLOC) !== 0 && (shFlags & SHF_WRITE) !== 0 && (shFlags & SHF_EXECINSTR) !== 0) {
      hasWxViolation = true;
    }
    if (shType === SHT_SYMTAB) {
      symtabOff = shOffset;
      symtabSz = shSize;
      symtabLink = shLink;
    } else if (shType === SHT_RELA && shSize > 0 && shOffset + shSize <= buf.length) {
      relaSectionCount++;
      for (let r = shOffset; r + 24 <= shOffset + shSize; r += 24) {
        relocationCount++;
        const rInfo = buf.readBigUInt64LE(r + 8);
        relocationTypesSet.add(Number(rInfo & 0xffffffffn));
      }
    }
  }

  const globalSymbols: string[] = [];
  const localSymbols: string[] = [];
  if (symtabSz > 0 && symtabLink < eShnum) {
    const strHdr = eShoff + symtabLink * eShentsize;
    const strOff = Number(buf.readBigUInt64LE(strHdr + 24));
    const strSz = Number(buf.readBigUInt64LE(strHdr + 32));
    const strTab = buf.subarray(strOff, strOff + strSz);
    for (let o = symtabOff; o + 24 <= symtabOff + symtabSz; o += 24) {
      const stName = buf.readUInt32LE(o);
      if (stName === 0) continue;
      const stInfo = buf[o + 4];
      const bind = stInfo >> 4;
      const stShndx = buf.readUInt16LE(o + 6);
      if (stShndx === 0) continue; // SHN_UNDEF
      const nul = strTab.indexOf(0, stName);
      const sym = nul >= 0 ? strTab.subarray(stName, nul).toString("ascii") : "";
      if (!sym) continue;
      if (bind === STB_GLOBAL) globalSymbols.push(sym);
      else if (bind === STB_LOCAL) localSymbols.push(sym);
    }
  }

  return {
    eType,
    eMachine,
    textBytes,
    rodataBytes,
    dataBytes,
    globalSymbols,
    localSymbols,
    relaSectionCount,
    relocationCount,
    relocationTypes: [...relocationTypesSet].sort((a, b) => a - b),
    hasWxViolation,
  };
}

export function auditObjectSymbols(
  entries: Array<{ name: string; inspection: ElfObjectInspection }>,
  modules: readonly M3ModuleSpec[] = M3_MODULES,
): ObjectSymbolAuditResult {
  const owners = new Map<string, string[]>();
  let totalKotobaTextBytes = 0;

  for (const entry of entries) {
    totalKotobaTextBytes += entry.inspection.textBytes;
    for (const sym of entry.inspection.globalSymbols) {
      const list = owners.get(sym) ?? [];
      list.push(entry.name);
      owners.set(sym, list);
    }
  }

  const duplicateGlobals: Array<{ symbol: string; modules: string[] }> = [];
  for (const [symbol, mods] of owners.entries()) {
    if (mods.length > 1) {
      duplicateGlobals.push({ symbol, modules: mods });
    }
  }

  const expectedExportsList = modules.flatMap((m) => m.exports);
  const missingExports = expectedExportsList.filter((exp) => !owners.has(exp));

  return {
    ok: duplicateGlobals.length === 0 && missingExports.length === 0,
    totalGlobals: owners.size,
    expectedExports: expectedExportsList.length,
    duplicateGlobals,
    missingExports,
    totalKotobaTextBytes,
  };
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
      if ((pFlags & PF_W) !== 0 && (pFlags & PF_X) !== 0)
        return { ok: false, error: `W^X VIOLATION: PT_LOAD[${i}] has both PF_W and PF_X (flags=0x${pFlags.toString(16)})`, segments, sections: [] };
      if ((pVaddr & 0xfff) !== 0 || (pPaddr & 0xfff) !== 0)
        return { ok: false, error: `PT_LOAD[${i}] not 4 KiB page-aligned (vaddr=0x${pVaddr.toString(16)})`, segments, sections: [] };
      if (pVaddr < M3_MIN_LOAD_ADDR || pPaddr < M3_MIN_LOAD_ADDR)
        return { ok: false, error: `PT_LOAD[${i}] below 0x${M3_MIN_LOAD_ADDR.toString(16)} null-page guard (vaddr=0x${pVaddr.toString(16)}, paddr=0x${pPaddr.toString(16)})`, segments, sections: [] };
      if (pMemsz > M3_MAX_BSS_END || pVaddr > M3_MAX_BSS_END - pMemsz || pPaddr > M3_MAX_BSS_END - pMemsz)
        return { ok: false, error: `PT_LOAD[${i}] exceeds 4 MiB 4 KiB W^X page-table ceiling 0x${M3_MAX_BSS_END.toString(16)} (end=0x${Math.max(pVaddr + pMemsz, pPaddr + pMemsz).toString(16)})`, segments, sections: [] };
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
  const missing = [...EXPECTED_SERIAL_MARKERS, ...EXPECTED_DRIVER_MARKERS, ...EXPECTED_PMW_MARKERS, ...EXPECTED_PML_MARKERS, ...EXPECTED_SXS_MARKERS, ...EXPECTED_BND_MARKERS, ...EXPECTED_SKM_MARKERS, ...EXPECTED_VFS_MARKERS, ...EXPECTED_AVB_MARKERS, ...EXPECTED_INS_MARKERS, ...EXPECTED_BNK_MARKERS, ...EXPECTED_ZAA_MARKERS, ...EXPECTED_THL_MARKERS, ...EXPECTED_SYS_MARKERS, ...EXPECTED_WVW_MARKERS, ...EXPECTED_AWA_MARKERS, ...EXPECTED_ENL_MARKERS].filter((m) => !serialText.includes(m));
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

/**
 * KOTOBA-1045 C-free gate: the O1 kernel path is the link directory (recursively)
 * plus the native sources of the 17 linked modules. Any C or assembly file there,
 * other than the allowlisted m3_entry.S, fails the check, and every linked module
 * must be a .kotoba source.
 */
export function auditCFreeKernelPath(
  linkDir: string,
  repoRoot: string = discoverRepoRoot(linkDir),
): { errors: string[]; found: string[]; cLines: number } {
  const errors: string[] = [];
  const found: string[] = [];
  let cLines = 0;
  const isCOrAsm = (f: string): boolean => C_OR_ASM_EXTENSIONS.some((ext) => f.endsWith(ext));
  const walk = (dir: string, rel: string): void => {
    if (!existsSync(dir)) return;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(join(dir, ent.name), r);
      } else if (isCOrAsm(ent.name) && !(rel === "" && O1_NATIVE_SOURCE_ALLOWLIST.includes(ent.name))) {
        found.push(r);
        if (/\.(c|h|cc|cpp|cxx|hpp)$/.test(ent.name)) {
          cLines += readFileSync(join(dir, ent.name), "utf8").split(/\r?\n/).filter((l) => l.length > 0).length;
        }
      }
    }
  };
  walk(linkDir, "");
  const linked = [...M3_MODULES, ...DRIVER_SOURCES];
  const moduleDirs = new Set(linked.map((m) => dirname(join(repoRoot, m.relPath))));
  for (const mod of linked) {
    if (!mod.relPath.endsWith(".kotoba")) errors.push(`Linked module ${mod.name} is not a .kotoba source: ${mod.relPath}`);
  }
  for (const dir of moduleDirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (isCOrAsm(f)) found.push(`${dir.slice(repoRoot.length + 1)}/${f}`);
    }
  }
  for (const f of found) errors.push(`C or assembly source on the O1 kernel path: ${f} (only ${O1_NATIVE_SOURCE_ALLOWLIST.join(", ")} is admitted)`);
  return { errors, found, cLines };
}

export function runDryCheck(linkDir: string = discoverLinkDir()): DryRunReport {
  const repoRoot = discoverRepoRoot(linkDir);
  const errors: string[] = [];

  const requiredLocalFiles = ["m3_entry.S", "m3_kernel.ld", ALIAS_LD_NAME, "m3-harness-kotoba.mts"];
  for (const f of requiredLocalFiles) {
    if (!existsSync(join(linkDir, f))) {
      errors.push(`Missing required file: ${f}`);
    }
  }

  const forbiddenScriptsFound: string[] = [];
  if (existsSync(linkDir)) {
    for (const entry of readdirSync(linkDir)) {
      if (entry.endsWith(".sh") || entry.endsWith(".mjs") || entry.endsWith(".py")) {
        forbiddenScriptsFound.push(entry);
        errors.push(`Forbidden legacy script present: ${entry}`);
      }
    }
  }

  const cFree = auditCFreeKernelPath(linkDir, repoRoot);
  errors.push(...cFree.errors);
  const harnessCLines = cFree.cLines;
  if (harnessCLines > MAX_ALLOWED_C_LINES) {
    errors.push(`O1 kernel path has ${harnessCLines} lines of C (must be <= ${MAX_ALLOWED_C_LINES})`);
  }

  let harnessKotobaObjects = 0;
  let aliasLd = "";
  try {
    const gen = generateHarness({ repoRoot, linkDir, modules: M3_MODULES });
    harnessKotobaObjects = gen.sources.length;
    for (const p of staleHarnessFiles(linkDir, gen)) {
      errors.push(`Generated harness file stale, missing or unexpected: ${p.slice(linkDir.length + 1)} (run --write-harness)`);
    }
    aliasLd = gen.aliasLd;
  } catch (e) {
    errors.push(`Harness generator failed: ${(e as Error).message}`);
  }

  const ldPath = join(linkDir, "m3_kernel.ld");
  if (existsSync(ldPath)) {
    const ldSrc = readFileSync(ldPath, "utf8");
    for (const reqToken of ["FLAGS(5)", "FLAGS(4)", "FLAGS(6)", "PT_NOTE", "ALIGN(4096)", "aiueos_m3_bss_end <= 0x400000"]) {
      if (!ldSrc.includes(reqToken)) {
        errors.push(`m3_kernel.ld missing required W^X token: ${reqToken}`);
      }
    }
  }

  const entryPath = join(linkDir, "m3_entry.S");
  let entryAsmLines = 0;
  let entryAsmCodeLines = 0;
  if (existsSync(entryPath)) {
    const entrySrc = readFileSync(entryPath, "utf8");
    entryAsmLines = entrySrc.split(/\r?\n/).filter((_, idx, arr) => idx < arr.length - 1 || arr[idx] !== "").length;
    entryAsmCodeLines = countAsmCodeLines(entrySrc);
    if (entryAsmCodeLines > MAX_ENTRY_ASM_CODE_LINES) {
      errors.push(`m3_entry.S has ${entryAsmCodeLines} code lines (must be <= ${MAX_ENTRY_ASM_CODE_LINES})`);
    }
    for (const reqToken of ["0x80010001", "0x900", "0x80000000", "aiueos_m3_pt1", "aiueos_m3_pd+8", "aiueos_m3_harness_main"]) {
      if (!entrySrc.includes(reqToken)) {
        errors.push(`m3_entry.S missing required W^X/entry token: ${reqToken}`);
      }
    }
  }

  let exportCount = 0;
  const moduleSources = new Map<string, string>();
  for (const mod of M3_MODULES) {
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
      if (aliasLd && !aliasLd.includes(`${externAlias(exp)} = "${exp}";`)) {
        errors.push(`${ALIAS_LD_NAME} missing alias for export '${exp}'`);
      }
    }
  }

  for (const drv of DRIVER_SOURCES) {
    const absPath = join(repoRoot, drv.relPath);
    if (!existsSync(absPath)) {
      errors.push(`Missing driver source: ${drv.relPath}`);
      continue;
    }
    const src = readFileSync(absPath, "utf8");
    moduleSources.set(drv.name, src);
    for (const exp of drv.exports) {
      if (!new RegExp(`\\(defn\\s+${exp}\\s+\\[`).test(src)) errors.push(`Driver ${drv.name} missing export '${exp}'`);
    }
  }

  for (const [mutName, spec] of Object.entries(M3_SOURCE_MUTATIONS)) {
    const src = moduleSources.get(spec.moduleName);
    if (!src) {
      errors.push(`Mutant ${mutName}: target module ${spec.moduleName} not loaded`);
    } else if (src.split(spec.oldSnippet).length - 1 !== 1) {
      errors.push(`Mutant ${mutName}: snippet not uniquely matched in ${spec.moduleName}`);
    }
  }

  return {
    ok: errors.length === 0,
    mode: "dry-run",
    linkDir,
    moduleCount: M3_MODULES.length,
    exportCount,
    harnessCLines,
    maxAllowedCLines: MAX_ALLOWED_C_LINES,
    nonKotobaSourcesFound: cFree.found,
    harnessKotobaObjects,
    entryAsmLines,
    entryAsmCodeLines,
    maxEntryAsmCodeLines: MAX_ENTRY_ASM_CODE_LINES,
    mutantCount: ALL_MUTANT_NAMES.length,
    forbiddenScriptsFound,
    errors,
  };
}

function runChecked(cmd: string, args: string[], opts: { timeout?: number; env?: NodeJS.ProcessEnv } = {}): string {
  const proc = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: opts.timeout ?? 60_000,
    shell: false,
    ...(opts.env ? { env: opts.env } : {}),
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

function runGadChecked(
  cmd: "ssh" | "scp",
  args: string[],
  opts: { timeout?: number; attempts?: number } = {},
): string {
  const attempts = opts.attempts ?? 3;
  const fullArgs = ["-o", "ConnectTimeout=30", ...args];
  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const proc = spawnSync(cmd, fullArgs, {
      encoding: "utf8",
      timeout: opts.timeout ?? 180_000,
      shell: false,
    });
    const isTimeout = Boolean(proc.error && proc.error.message.includes("ETIMEDOUT"));
    const isSshTransport = proc.status === 255;
    if (!proc.error && (proc.status ?? 1) === 0) {
      return proc.stdout ?? "";
    }
    if (proc.error) {
      lastErr = new Error(`Command failed to spawn (${cmd} ${args.join(" ")}): ${proc.error.message}`);
    } else {
      lastErr = new Error(
        `Command exited ${proc.status ?? -1}: ${cmd} ${args.join(" ")}\nstdout: ${proc.stdout ?? ""}\nstderr: ${proc.stderr ?? ""}`,
      );
    }
    if (!(isTimeout || isSshTransport) || attempt === attempts) {
      throw lastErr;
    }
  }
  throw lastErr ?? new Error(`gad command failed: ${cmd}`);
}

export function compileKotobaObject(
  amuBin: string,
  scopeDir: string,
  name: string,
  srcText: string,
  target: string = "x86_64-aiueos-kernel-v1",
  fuel: number = 4194304,
): { objPath: string; info: CompiledObjectInfo; inspection: ElfObjectInspection } {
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

    const objBuf = readFileSync(outPath);
    const inspection = inspectElf64ObjectBuffer(objBuf);

    return {
      objPath: outPath,
      inspection,
      info: {
        name,
        target,
        eType: inspection.eType,
        eMachine: inspection.eMachine,
        sourceSha256: createHash("sha256").update(srcText, "utf8").digest("hex"),
        objBytes: objBuf.length,
        textBytes: inspection.textBytes,
        objSha256: sha256Buffer(objBuf),
        globalExports: inspection.globalSymbols,
        localSymbolCount: inspection.localSymbols.length,
        relocationCount: inspection.relocationCount ?? 0,
        relocationTypes: inspection.relocationTypes ?? [],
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

function computeTextSharePct(kotobaTextBytes: number, harnessTextBytes: number, entryTextBytes: number): number {
  const denom = kotobaTextBytes + harnessTextBytes + entryTextBytes;
  if (denom <= 0) return 0;
  // KOTOBA-1045: the harness is Amu-compiled Kotoba too; only m3_entry.S is not.
  return Number((((kotobaTextBytes + harnessTextBytes) * 100) / denom).toFixed(2));
}

export function buildAndBootLocal(
  linkDir: string,
  objPaths: string[],
  kotobaTextBytes: number,
  buildDir: string,
  mutation: M3MutationName,
  timeoutSec: number = 60,
  harness: CompiledHarness = EMPTY_HARNESS,
  nic: boolean = true,
  avbDiskPath: string | null = FIXTURE_PATH,
): BootRunResult {
  mkdirSync(buildDir, { recursive: true });
  const entryO = join(buildDir, "m3_entry.o");
  const kernelElf = join(buildDir, "KERNEL_M3_7735HS.ELF");
  const serialFile = join(buildDir, "serial.log");

  runChecked("zig", [
    "cc",
    "-target",
    "x86_64-freestanding-none",
    "-c",
    "-o",
    entryO,
    join(linkDir, "m3_entry.S"),
  ]);

  const entryTextBytes = inspectElf64ObjectBuffer(readFileSync(entryO)).textBytes;
  const harnessTextBytes = harness.textBytes;
  const kotobaTextSharePct = computeTextSharePct(kotobaTextBytes, harnessTextBytes, entryTextBytes);

  runChecked("zig", [
    "ld.lld",
    "-z",
    "max-page-size=0x1000",
    "-z",
    "noexecstack",
    "-T",
    join(linkDir, "m3_kernel.ld"),
    "-o",
    kernelElf,
    entryO,
    ...harness.objPaths,
    ...objPaths,
    join(linkDir, ALIAS_LD_NAME),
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
      kotobaTextBytes,
      harnessTextBytes,
      entryTextBytes,
      kotobaTextSharePct,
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
      ...(nic ? DRIVER_QEMU_ARGS : NO_NIC_QEMU_ARGS),
      ...(avbDiskPath ? FIXTURE_QEMU_ARGS(avbDiskPath) : []),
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
    kotobaTextBytes,
    harnessTextBytes,
    entryTextBytes,
    kotobaTextSharePct,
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
  kotobaTextBytes: number,
  buildDir: string,
  mutation: M3MutationName,
  timeoutSec: number = 60,
  sshHost: string = "gad",
  harness: CompiledHarness = EMPTY_HARNESS,
  nic: boolean = true,
  avbDiskPath: string | null = FIXTURE_PATH,
): BootRunResult {
  mkdirSync(buildDir, { recursive: true });
  const remoteDir = `/tmp/w6-m3-${process.pid}-${Date.now()}-${mutation}${nic ? "" : "-nonic"}`;

  try {
    runGadChecked("ssh", [sshHost, "mkdir", "-p", remoteDir]);
    const filesToCopy = [
      join(linkDir, "m3_kernel.ld"),
      join(linkDir, ALIAS_LD_NAME),
      join(linkDir, "m3_entry.S"),
      ...harness.objPaths,
      ...objPaths,
    ];
    const stageDir = join(buildDir, "stage");
    mkdirSync(stageDir, { recursive: true });
    for (const f of filesToCopy) {
      copyFileSync(f, join(stageDir, basename(f)));
    }
    if (avbDiskPath) {
      copyFileSync(avbDiskPath, join(stageDir, "avb2-ab-disk.img"));
    }
    const bundleTgz = join(buildDir, "inputs.tgz");
    runChecked("tar", ["-czf", bundleTgz, "-C", stageDir, "."], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
    runGadChecked("scp", ["-q", bundleTgz, `${sshHost}:${remoteDir}/inputs.tgz`]);

    const remoteObjs = objPaths.map((p) => `${remoteDir}/${basename(p)}`);
    const remoteHarnessObjs = harness.objPaths.map((p) => `${remoteDir}/${basename(p)}`);
    const remoteBuildCmd = [
      `tar -xzf ${remoteDir}/inputs.tgz -C ${remoteDir}`,
      `clang -target x86_64-unknown-none-elf -c ${remoteDir}/m3_entry.S -o ${remoteDir}/m3_entry.o`,
      `x86_64-linux-gnu-ld -z max-page-size=0x1000 -z noexecstack -T ${remoteDir}/m3_kernel.ld -o ${remoteDir}/KERNEL_M3_7735HS.ELF ${remoteDir}/m3_entry.o ${remoteHarnessObjs.join(" ")} ${remoteObjs.join(" ")} ${remoteDir}/${ALIAS_LD_NAME}`,
      `readelf -Wl ${remoteDir}/KERNEL_M3_7735HS.ELF > ${remoteDir}/readelf_l.txt`,
      `readelf -WS ${remoteDir}/KERNEL_M3_7735HS.ELF > ${remoteDir}/readelf_s.txt`,
      `tar -czf ${remoteDir}/outputs.tgz -C ${remoteDir} m3_entry.o KERNEL_M3_7735HS.ELF readelf_l.txt readelf_s.txt`,
    ].join(" && ");
    runGadChecked("ssh", [sshHost, remoteBuildCmd]);

    const localOutputsTgz = join(buildDir, "outputs.tgz");
    runGadChecked("scp", ["-q", `${sshHost}:${remoteDir}/outputs.tgz`, localOutputsTgz]);
    runChecked("tar", ["-xzf", localOutputsTgz, "-C", buildDir]);

    const localEntryO = join(buildDir, "m3_entry.o");
    const entryTextBytes = inspectElf64ObjectBuffer(readFileSync(localEntryO)).textBytes;
    const harnessTextBytes = harness.textBytes;
    const kotobaTextSharePct = computeTextSharePct(kotobaTextBytes, harnessTextBytes, entryTextBytes);

    const localKernel = join(buildDir, "KERNEL_M3_7735HS.ELF");
    let readelfL = readFileSync(join(buildDir, "readelf_l.txt"), "utf8");
    let readelfS = readFileSync(join(buildDir, "readelf_s.txt"), "utf8");

    if (mutation === "elf-wx-rwx") {
      injectElfWxMutation(localKernel);
      runGadChecked("scp", ["-q", localKernel, `${sshHost}:${remoteDir}/KERNEL_M3_7735HS.ELF`]);
      readelfL = runGadChecked("ssh", [sshHost, "readelf", "-Wl", `${remoteDir}/KERNEL_M3_7735HS.ELF`]);
      readelfS = runGadChecked("ssh", [sshHost, "readelf", "-WS", `${remoteDir}/KERNEL_M3_7735HS.ELF`]);
    }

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
        kotobaTextBytes,
        harnessTextBytes,
        entryTextBytes,
        kotobaTextSharePct,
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

    const qemuArgs = [
      "-o",
      "ConnectTimeout=30",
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
      `${remoteDir}/KERNEL_M3_7735HS.ELF`,
      "-device",
      "isa-debug-exit,iobase=0xf4,iosize=0x04",
      ...(nic ? DRIVER_QEMU_ARGS : NO_NIC_QEMU_ARGS),
      ...(avbDiskPath ? FIXTURE_QEMU_ARGS(`${remoteDir}/avb2-ab-disk.img`) : []),
      "-display",
      "none",
      "-serial",
      `file:${remoteDir}/serial.log`,
      "-monitor",
      "none",
      "-no-reboot",
    ];
    let proc = spawnSync("ssh", qemuArgs, {
      encoding: "utf8",
      timeout: (timeoutSec + 30) * 1000,
      shell: false,
    });
    for (let attempt = 2; attempt <= 3; attempt++) {
      const isTimeout = Boolean(proc.error && proc.error.message.includes("ETIMEDOUT"));
      const isSshTransport = proc.status === 255;
      if (!(isTimeout || isSshTransport)) break;
      proc = spawnSync("ssh", qemuArgs, {
        encoding: "utf8",
        timeout: (timeoutSec + 30) * 1000,
        shell: false,
      });
    }

    let serialLog = "";
    try {
      serialLog = runGadChecked("ssh", [sshHost, "cat", `${remoteDir}/serial.log`], { attempts: 3 });
    } catch {
      serialLog = "";
    }
    const exitCode = proc.status ?? -1;
    const evalRes = evaluateBootOutput(exitCode, serialLog);

    return {
      backend: "gad",
      accel: "kvm",
      mutation,
      kernelBytes,
      kernelSha256,
      kotobaTextBytes,
      harnessTextBytes,
      entryTextBytes,
      kotobaTextSharePct,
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
    spawnSync("ssh", ["-o", "ConnectTimeout=15", sshHost, "rm", "-rf", remoteDir], {
      encoding: "utf8",
      timeout: 30_000,
      shell: false,
    });
  }
}

export interface CompiledHarness {
  /** Harness objects and the C-free driver objects (KOTOBA-1045 lever 1), all Kotoba. */
  objects: CompiledObjectInfo[];
  objPaths: string[];
  textBytes: number;
  driverObjects: CompiledObjectInfo[];
}

export const EMPTY_HARNESS: CompiledHarness = { objects: [], objPaths: [], textBytes: 0, driverObjects: [] };

/** Compile the generated Kotoba harness (harness/*.kotoba) on the Amu object route. */
export function compileHarnessObjects(opts: {
  amuBin: string;
  repoRoot: string;
  linkDir: string;
  scopeDir: string;
  fuel: number;
  mutateName?: string;
  mutateSrc?: string;
}): CompiledHarness {
  rmSync(opts.scopeDir, { recursive: true, force: true });
  mkdirSync(opts.scopeDir, { recursive: true });
  const gen = generateHarness({ repoRoot: opts.repoRoot, linkDir: opts.linkDir, modules: M3_MODULES });
  const objects: CompiledObjectInfo[] = [];
  const objPaths: string[] = [];
  let textBytes = 0;
  for (const src of gen.sources) {
    const onDisk = readFileSync(join(opts.linkDir, HARNESS_DIR_NAME, src.file), "utf8");
    if (onDisk !== src.source) {
      throw new Error(`${HARNESS_DIR_NAME}/${src.file} is stale; run node verify-m3-zygote-art-kernel-elf.mts --write-harness`);
    }
    const compiled = compileKotobaObject(opts.amuBin, opts.scopeDir, src.name, onDisk, HARNESS_TARGET, opts.fuel);
    for (const exp of src.exports) {
      if (!compiled.info.globalExports.includes(exp)) {
        throw new Error(`harness object ${src.name} does not export ${exp}`);
      }
    }
    objects.push(compiled.info);
    objPaths.push(compiled.objPath);
    textBytes += compiled.info.textBytes;
  }
  const driverObjects: CompiledObjectInfo[] = [];
  for (const drv of DRIVER_SOURCES) {
    const src = opts.mutateName === drv.name && opts.mutateSrc !== undefined ? opts.mutateSrc : readFileSync(join(opts.repoRoot, drv.relPath), "utf8");
    const compiled = compileKotobaObject(opts.amuBin, opts.scopeDir, drv.name, src, HARNESS_TARGET, DRIVER_FUEL);
    for (const exp of drv.exports) {
      if (!compiled.info.globalExports.includes(exp)) throw new Error(`driver object ${drv.name} does not export ${exp}`);
    }
    objects.push(compiled.info);
    driverObjects.push(compiled.info);
    objPaths.push(compiled.objPath);
    textBytes += compiled.info.textBytes;
  }
  return { objects, objPaths, textBytes, driverObjects };
}

export interface CompiledBaselineCache {
  objects: CompiledObjectInfo[];
  objPathsByName: Map<string, string>;
  symbolAudit: ObjectSymbolAuditResult;
}

export function compileAllBaselineObjects(opts: {
  amuBin: string;
  repoRoot: string;
  scopeDir: string;
  fuel: number;
}): CompiledBaselineCache {
  rmSync(opts.scopeDir, { recursive: true, force: true });
  mkdirSync(opts.scopeDir, { recursive: true });

  const objects: CompiledObjectInfo[] = [];
  const objPathsByName = new Map<string, string>();
  const inspections: Array<{ name: string; inspection: ElfObjectInspection }> = [];

  for (const mod of M3_MODULES) {
    const srcText = readFileSync(join(opts.repoRoot, mod.relPath), "utf8");
    const compiled = compileKotobaObject(
      opts.amuBin,
      opts.scopeDir,
      mod.name,
      srcText,
      "x86_64-aiueos-kernel-v1",
      opts.fuel,
    );
    objects.push(compiled.info);
    objPathsByName.set(mod.name, compiled.objPath);
    inspections.push({ name: mod.name, inspection: compiled.inspection });
  }

  const symbolAudit = auditObjectSymbols(inspections, M3_MODULES);
  if (!symbolAudit.ok) {
    throw new Error(
      `M3 ELF64 object symbol audit failed: dupes=${JSON.stringify(symbolAudit.duplicateGlobals)} missing=${JSON.stringify(symbolAudit.missingExports)}`,
    );
  }

  return { objects, objPathsByName, symbolAudit };
}

export function runConfiguration(opts: {
  amuBin: string;
  repoRoot: string;
  linkDir: string;
  workDir: string;
  backend: "gad" | "local" | "both";
  mutation: M3MutationName;
  fuel: number;
  timeoutSec: number;
  sshHost: string;
  baselineCache?: CompiledBaselineCache;
  harness?: CompiledHarness;
  nic?: boolean;
}): { objects: CompiledObjectInfo[]; symbolAudit: ObjectSymbolAuditResult; runs: BootRunResult[] } {
  let harness =
    opts.harness ??
    compileHarnessObjects({
      amuBin: opts.amuBin,
      repoRoot: opts.repoRoot,
      linkDir: opts.linkDir,
      scopeDir: join(opts.workDir, `harness-${opts.mutation}`),
      fuel: opts.fuel,
    });
  const scopeDir = join(opts.workDir, `run-${opts.mutation}${opts.nic === false ? "-nonic" : ""}`);
  rmSync(scopeDir, { recursive: true, force: true });
  mkdirSync(scopeDir, { recursive: true });

  let objPaths: string[];
  let objects: CompiledObjectInfo[];
  let symbolAudit: ObjectSymbolAuditResult;

  if (opts.baselineCache && (opts.mutation === "none" || opts.mutation === "elf-wx-rwx")) {
    objects = opts.baselineCache.objects;
    symbolAudit = opts.baselineCache.symbolAudit;
    objPaths = M3_MODULES.map((m) => opts.baselineCache!.objPathsByName.get(m.name)!);
  } else if (opts.baselineCache && opts.mutation !== "none" && opts.mutation !== "elf-wx-rwx") {
    const spec = M3_SOURCE_MUTATIONS[opts.mutation];
    const targetMod = M3_MODULES.find((m) => m.name === spec.moduleName);
    const targetDrv = DRIVER_SOURCES.find((m) => m.name === spec.moduleName);
    const target = targetMod ?? targetDrv;
    if (!target) throw new Error(`Unknown target module for mutant ${opts.mutation}`);
    const origSrc = readFileSync(join(opts.repoRoot, target.relPath), "utf8");
    if (origSrc.split(spec.oldSnippet).length - 1 !== 1) {
      throw new Error(`Mutation snippet not uniquely matched in ${target.name}: ${spec.oldSnippet}`);
    }
    const mutSrc = origSrc.replace(spec.oldSnippet, spec.newSnippet);
    const compiledMut = compileKotobaObject(
      opts.amuBin,
      scopeDir,
      target.name,
      mutSrc,
      "x86_64-aiueos-kernel-v1",
      opts.fuel,
    );
    if (targetDrv) {
      // Driver objects ride the harness compile set (DRIVER_SOURCES), not the baseline cache:
      // recompile the harness set with only this object mutated.
      const mutHarness = compileHarnessObjects({
        amuBin: opts.amuBin,
        repoRoot: opts.repoRoot,
        linkDir: opts.linkDir,
        scopeDir: join(scopeDir, "harness-mut"),
        fuel: opts.fuel,
        mutateName: target.name,
        mutateSrc: mutSrc,
      });
      harness = mutHarness;
      objects = mutHarness.objects;
      objPaths = M3_MODULES.map((m) => opts.baselineCache!.objPathsByName.get(m.name)!);
      symbolAudit = opts.baselineCache.symbolAudit;
    } else {
      objects = opts.baselineCache.objects.map((o) => (o.name === target.name ? compiledMut.info : o));
      objPaths = M3_MODULES.map((m) =>
        m.name === target.name ? compiledMut.objPath : opts.baselineCache!.objPathsByName.get(m.name)!,
      );
      const inspections = objPaths.map((pp, idx) => ({
        name: M3_MODULES[idx].name,
        inspection: inspectElf64ObjectBuffer(readFileSync(pp)),
      }));
      symbolAudit = auditObjectSymbols(inspections, M3_MODULES);
    }
  } else {
    const baseline = compileAllBaselineObjects({
      amuBin: opts.amuBin,
      repoRoot: opts.repoRoot,
      scopeDir: join(scopeDir, "base"),
      fuel: opts.fuel,
    });
    objects = baseline.objects;
    symbolAudit = baseline.symbolAudit;
    objPaths = M3_MODULES.map((m) => baseline.objPathsByName.get(m.name)!);
  }

  const runs: BootRunResult[] = [];
  const backends: Array<"gad" | "local"> = opts.backend === "both" ? ["gad", "local"] : [opts.backend];
  for (const b of backends) {
    const bDir = join(scopeDir, `build-${b}`);
    if (b === "gad") {
      runs.push(
        buildAndBootGad(
          opts.linkDir,
          objPaths,
          symbolAudit.totalKotobaTextBytes,
          bDir,
          opts.mutation,
          opts.timeoutSec,
          opts.sshHost,
          harness,
          opts.nic ?? true,
        ),
      );
    } else {
      runs.push(
        buildAndBootLocal(
          opts.linkDir,
          objPaths,
          symbolAudit.totalKotobaTextBytes,
          bDir,
          opts.mutation,
          opts.timeoutSec,
          harness,
          opts.nic ?? true,
        ),
      );
    }
  }

  return { objects, symbolAudit, runs };
}

export interface LiveVerifyReport {
  ok: boolean;
  mode: "verify-live";
  amuCompiler: { path: string; bytes: number; sha256: string };
  fuel: number;
  backend: "gad" | "local" | "both";
  claimCeiling: ClaimCeiling;
  symbolAudit: ObjectSymbolAuditResult;
  objects: CompiledObjectInfo[];
  harnessObjects: CompiledObjectInfo[];
  positiveRuns: BootRunResult[];
  /** Negative control: the same image with no NIC attached must fail the driver stage (exit 87). */
  noNicControl: { trapped: boolean; runs: BootRunResult[] } | null;
  mutants: Record<string, { trapped: boolean; runs: BootRunResult[] }>;
  trappedMutantCount: number;
  totalMutantCount: number;
}

export function runVerifyLive(opts: {
  amuBin?: string;
  backend?: "gad" | "local" | "both";
  runAllMutants?: boolean;
  mutation?: M3MutationName;
  fuel?: number;
  timeoutSec?: number;
  sshHost?: string;
  workDir?: string;
  keepTmp?: boolean;
  linkDir?: string;
  noNicControl?: boolean;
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
    workDir = mkdtempSync(join(parent, "w6-m3-"));
    createdTmp = true;
  }

  try {
    const amuInfo = {
      path: amuPath,
      bytes: statSync(amuPath).size,
      sha256: sha256File(amuPath),
    };

    const baselineCache = compileAllBaselineObjects({
      amuBin: amuPath,
      repoRoot,
      scopeDir: join(workDir, "baseline-cache"),
      fuel,
    });

    const harness = compileHarnessObjects({
      amuBin: amuPath,
      repoRoot,
      linkDir,
      scopeDir: join(workDir, "harness-cache"),
      fuel,
    });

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
      baselineCache,
      harness,
    });

    let ok = pos.symbolAudit.ok && pos.runs.every((r) => r.passed);

    let noNicControl: LiveVerifyReport["noNicControl"] = null;
    if (opts.runAllMutants || opts.noNicControl) {
      const ctl = runConfiguration({
        amuBin: amuPath,
        repoRoot,
        linkDir,
        workDir,
        backend: backend === "local" ? "local" : "gad",
        mutation: "none",
        fuel,
        timeoutSec,
        sshHost,
        baselineCache,
        harness,
        nic: false,
      });
      const trapped = ctl.runs.every(
        (r) =>
          !r.passed &&
          r.qemuExitCode === 87 &&
          r.serialLog.includes("AIUEOS_M3_E1000E_DRIVER_FAIL") &&
          r.serialLog.includes("AIUEOS_M3_MISMATCH drv.probe got=-1101 ") &&
          !r.serialLog.includes("AIUEOS_M3_7735HS_PASS"),
      );
      noNicControl = { trapped, runs: ctl.runs };
      ok = ok && trapped;
    }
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
          baselineCache,
          harness,
        });

        let trapped = mutRes.runs.every((r) => !r.passed);
        if (mutName === "elf-wx-rwx") {
          trapped = trapped && mutRes.runs.every((r) => !r.wxAuditOk && r.wxAuditError.includes("W^X VIOLATION"));
        } else {
          const wantMarker = M3_SOURCE_MUTATIONS[mutName].expectedFailMarker;
          trapped =
            trapped &&
            mutRes.runs.every(
              (r) =>
                r.qemuExitCode === 87 &&
                r.serialLog.includes(wantMarker) &&
                !r.serialLog.includes("AIUEOS_M3_7735HS_PASS"),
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
      claimCeiling: M3_CLAIM_CEILING,
      symbolAudit: pos.symbolAudit,
      objects: pos.objects,
      harnessObjects: harness.objects,
      positiveRuns: pos.runs,
      noNicControl,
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

export interface DualIsaObjectAuditResult {
  ok: boolean;
  mode: "verify-dual-isa-o1";
  amuCompiler: { path: string; bytes: number; sha256: string };
  targets: Record<
    string,
    {
      expectedMachine: number;
      objects: CompiledObjectInfo[];
      symbolAudit: ObjectSymbolAuditResult;
      totalObjBytes: number;
      totalRelocations: number;
      wxClean: boolean;
    }
  >;
  contractObjects: Record<string, CompiledObjectInfo>;
  negativeControls: {
    mutantShaDiverged: Record<string, { baselineSha256: string; mutantSha256: string; diverged: boolean }>;
    wrongMachineRejected: boolean;
    wxSectionRejected: boolean;
  };
  claimCeiling: ClaimCeiling;
  errors: string[];
}

export function verifyDualIsaO1Objects(opts: {
  amuBin?: string;
  fuel?: number;
  linkDir?: string;
  keepTmp?: boolean;
} = {}): DualIsaObjectAuditResult {
  const linkDir = opts.linkDir ?? discoverLinkDir();
  const repoRoot = discoverRepoRoot(linkDir);
  const amuPath = discoverAmuCompiler(opts.amuBin, repoRoot);
  if (!amuPath) {
    throw new Error("Could not locate dual-ISA amu-full-root.macho; pass --amu <path> or set AMU_FULL_ROOT_MACHO");
  }
  const fuel = opts.fuel ?? 4194304;
  const ssdTmp = "/Volumes/Extreme SSD/261201-development/tmp";
  const parent = existsSync(ssdTmp) ? ssdTmp : tmpdir();
  const workDir = mkdtempSync(join(parent, "w7-o1-dual-isa-"));
  const errors: string[] = [];

  try {
    const amuInfo = {
      path: amuPath,
      bytes: statSync(amuPath).size,
      sha256: sha256File(amuPath),
    };

    const targetSpecs: Array<{ target: "x86_64-aiueos-kernel-v1" | "aarch64-aiueos-kernel-v1"; expectedMachine: number }> = [
      { target: "x86_64-aiueos-kernel-v1", expectedMachine: EM_X86_64 },
      { target: "aarch64-aiueos-kernel-v1", expectedMachine: EM_AARCH64 },
    ];

    const targets: DualIsaObjectAuditResult["targets"] = {};
    const contractObjects: Record<string, CompiledObjectInfo> = {};

    for (const spec of targetSpecs) {
      const scopeDir = join(workDir, spec.target);
      const objects: CompiledObjectInfo[] = [];
      const inspections: Array<{ name: string; inspection: ElfObjectInspection }> = [];
      let wxClean = true;
      let totalObjBytes = 0;
      let totalRelocations = 0;

      for (const mod of O1_MODULES) {
        const srcText = readFileSync(join(repoRoot, mod.relPath), "utf8");
        const compiled = compileKotobaObject(amuPath, scopeDir, mod.name, srcText, spec.target, fuel);
        if (compiled.inspection.eType !== ET_REL) {
          errors.push(`${spec.target}/${mod.name}: expected ET_REL(1), got ${compiled.inspection.eType}`);
        }
        if (compiled.inspection.eMachine !== spec.expectedMachine) {
          errors.push(`${spec.target}/${mod.name}: expected e_machine=${spec.expectedMachine}, got ${compiled.inspection.eMachine}`);
        }
        if (compiled.inspection.hasWxViolation) {
          wxClean = false;
          errors.push(`${spec.target}/${mod.name}: W^X violation in ELF64 ET_REL section flags`);
        }
        if (compiled.inspection.textBytes <= 0) {
          errors.push(`${spec.target}/${mod.name}: empty .text section`);
        }
        totalObjBytes += compiled.info.objBytes;
        totalRelocations += compiled.info.relocationCount ?? 0;
        objects.push(compiled.info);
        inspections.push({ name: mod.name, inspection: compiled.inspection });
      }

      const symbolAudit = auditObjectSymbols(inspections, O1_MODULES);
      if (!symbolAudit.ok) {
        errors.push(`${spec.target} O1 symbol audit failed: missing=${symbolAudit.missingExports.join(",")}`);
      }

      // Also verify generated_contract.kotoba compiles cleanly to both kernel targets
      const contractPath = join(repoRoot, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_contract.kotoba");
      if (existsSync(contractPath)) {
        const cSrc = readFileSync(contractPath, "utf8");
        const cCompiled = compileKotobaObject(amuPath, scopeDir, "generated_contract", cSrc, spec.target, fuel);
        if (cCompiled.inspection.eType !== ET_REL || cCompiled.inspection.eMachine !== spec.expectedMachine) {
          errors.push(`${spec.target}/generated_contract: unexpected ELF header`);
        }
        contractObjects[spec.target] = cCompiled.info;
      }

      targets[spec.target] = {
        expectedMachine: spec.expectedMachine,
        objects,
        symbolAudit,
        totalObjBytes,
        totalRelocations,
        wxClean,
      };
    }

    // Fail-closed negative controls on aarch64-aiueos-kernel-v1 ET_REL compilation
    const mutantShaDiverged: Record<string, { baselineSha256: string; mutantSha256: string; diverged: boolean }> = {};
    const a64Base = targets["aarch64-aiueos-kernel-v1"];
    for (const mutName of ["o1-pte-wx", "o1-irq-spurious", "o1-binder-wildcard"] as const) {
      const mSpec = M3_SOURCE_MUTATIONS[mutName];
      const mod = O1_MODULES.find((x) => x.name === mSpec.moduleName);
      if (!mod) continue;
      const origSrc = readFileSync(join(repoRoot, mod.relPath), "utf8");
      if (origSrc.split(mSpec.oldSnippet).length - 1 !== 1) {
        errors.push(`Dual-ISA mutant ${mutName}: snippet not uniquely matched`);
        continue;
      }
      const mutSrc = origSrc.replace(mSpec.oldSnippet, mSpec.newSnippet);
      const mutCompiled = compileKotobaObject(
        amuPath,
        join(workDir, `mut-${mutName}`),
        mod.name,
        mutSrc,
        "aarch64-aiueos-kernel-v1",
        fuel,
      );
      const baseObj = a64Base?.objects.find((o) => o.name === mod.name);
      const diverged = Boolean(baseObj && baseObj.objSha256 !== mutCompiled.info.objSha256);
      mutantShaDiverged[mutName] = {
        baselineSha256: baseObj?.objSha256 ?? "",
        mutantSha256: mutCompiled.info.objSha256,
        diverged,
      };
      if (!diverged) {
        errors.push(`Dual-ISA mutant ${mutName} failed to produce distinct aarch64 ELF64 ET_REL bytes`);
      }
    }

    // Synthetic fail-closed checks: wrong e_machine & W^X violation detection in .o object
    const sampleA64Path = join(workDir, "aarch64-aiueos-kernel-v1", "obj", "o1_pmm_vmm_pt_wx.o");
    const sampleBuf = Buffer.from(readFileSync(sampleA64Path));
    const wrongMachBuf = Buffer.from(sampleBuf);
    wrongMachBuf.writeUInt16LE(EM_X86_64, 18);
    const wrongMachineRejected = inspectElf64ObjectBuffer(wrongMachBuf).eMachine !== EM_AARCH64;

    const wxBadBuf = Buffer.from(sampleBuf);
    const shoff = Number(wxBadBuf.readBigUInt64LE(40));
    const shentsize = wxBadBuf.readUInt16LE(58);
    const shnum = wxBadBuf.readUInt16LE(60);
    for (let i = 0; i < shnum; i++) {
      const off = shoff + i * shentsize;
      const fl = Number(wxBadBuf.readBigUInt64LE(off + 8));
      if ((fl & SHF_ALLOC) !== 0 && (fl & SHF_EXECINSTR) !== 0) {
        wxBadBuf.writeBigUInt64LE(BigInt(fl | SHF_WRITE), off + 8);
        break;
      }
    }
    const wxSectionRejected = Boolean(inspectElf64ObjectBuffer(wxBadBuf).hasWxViolation);
    if (!wrongMachineRejected || !wxSectionRejected) {
      errors.push("Synthetic dual-ISA fail-closed ELF64 ET_REL checks did not reject violation");
    }

    return {
      ok: errors.length === 0,
      mode: "verify-dual-isa-o1",
      amuCompiler: amuInfo,
      targets,
      contractObjects,
      negativeControls: {
        mutantShaDiverged,
        wrongMachineRejected,
        wxSectionRejected,
      },
      claimCeiling: M3_CLAIM_CEILING,
      errors,
    };
  } finally {
    if (!opts.keepTmp) {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
}

function main(argv: string[]): number {
  let dryRun = false;
  let verifyLive = false;
  let verifyDualIsaO1 = false;
  let backend: "gad" | "local" | "both" = "both";
  let runAllMutants = false;
  let mutation: M3MutationName = "none";
  let amuBin: string | undefined;
  let sshHost = "gad";
  let fuel = 4194304;
  let timeoutSec = 60;
  let jsonOut: string | undefined;
  let jsonMode = false;
  let keepTmp = false;
  let noNicControl = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") dryRun = true;
    else if (a === "--verify-live") verifyLive = true;
    else if (a === "--verify-dual-isa-o1") verifyDualIsaO1 = true;
    else if (a === "--run-all-mutants") runAllMutants = true;
    else if (a === "--json") jsonMode = true;
    else if (a === "--write-harness" || a === "--check-harness") {
      const linkDir = discoverLinkDir();
      const gen = generateHarness({ repoRoot: discoverRepoRoot(linkDir), linkDir, modules: M3_MODULES });
      if (a === "--write-harness") {
        const n = writeHarnessFiles(linkDir, gen);
        process.stdout.write(`wrote ${n} files (${gen.sources.length} Kotoba harness objects, m3_entry.S code lines ${gen.entryAsmCodeLines})\n`);
        return 0;
      }
      const stale = staleHarnessFiles(linkDir, gen);
      if (stale.length) {
        process.stderr.write(`stale generated harness files (run --write-harness):\n${stale.map((p) => `  ${p}`).join("\n")}\n`);
        return 1;
      }
      process.stdout.write(`harness up to date (${gen.sources.length} Kotoba objects)\n`);
      return 0;
    }
    else if (a === "--keep-tmp") keepTmp = true;
    else if (a === "--no-nic-control") noNicControl = true;
    else if (a === "--backend" && argv[i + 1]) backend = argv[++i] as "gad" | "local" | "both";
    else if (a === "--mutate" && argv[i + 1]) mutation = argv[++i] as M3MutationName;
    else if (a === "--amu" && argv[i + 1]) amuBin = argv[++i];
    else if (a === "--ssh-host" && argv[i + 1]) sshHost = argv[++i];
    else if (a === "--fuel" && argv[i + 1]) fuel = Number.parseInt(argv[++i], 10);
    else if (a === "--timeout" && argv[i + 1]) timeoutSec = Number.parseInt(argv[++i], 10);
    else if (a === "--json-out" && argv[i + 1]) jsonOut = argv[++i];
    else if (a === "--help" || a === "-h") {
      process.stdout.write(
        "Usage: node verify-m3-zygote-art-kernel-elf.mts [--dry-run | --verify-live | --verify-dual-isa-o1 | --write-harness | --check-harness] [--backend gad|local|both] [--run-all-mutants] [--no-nic-control] [--mutate <name>] [--amu <path>] [--json] [--json-out <file>]\n",
      );
      return 0;
    } else {
      process.stderr.write(`Unknown argument: ${a}\n`);
      return 2;
    }
  }

  if (!dryRun && !verifyLive && !verifyDualIsaO1) {
    dryRun = true;
  }

  if (verifyDualIsaO1) {
    const report = verifyDualIsaO1Objects({ amuBin, fuel, keepTmp });
    if (jsonOut) writeFileSync(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (jsonMode) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        `O1 Dual-ISA ET_REL verify: ${report.ok ? "PASS" : "FAIL"} (x86_64=${report.targets["x86_64-aiueos-kernel-v1"]?.objects.length ?? 0}, aarch64=${report.targets["aarch64-aiueos-kernel-v1"]?.objects.length ?? 0}, mutantsDiverged=${Object.values(report.negativeControls.mutantShaDiverged).filter((x) => x.diverged).length}/3)\n`,
      );
      for (const e of report.errors) process.stderr.write(`  ERROR: ${e}\n`);
    }
    return report.ok ? 0 : 1;
  }

  if (dryRun) {
    const report = runDryCheck();
    if (jsonOut) writeFileSync(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (jsonMode) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        `M3 dry-run: ${report.ok ? "PASS" : "FAIL"} (modules=${report.moduleCount}, exports=${report.exportCount}, harnessCLines=${report.harnessCLines}/${report.maxAllowedCLines}, mutants=${report.mutantCount})\n`,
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
    noNicControl,
  });

  if (jsonOut) {
    writeFileSync(resolve(jsonOut), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      `M3 verify-live: ${report.ok ? "PASS" : "FAIL"} (objects=${report.objects.length}, exports=${report.symbolAudit.totalGlobals}/${report.symbolAudit.expectedExports}, dupes=${report.symbolAudit.duplicateGlobals.length}, kotobaText=${report.symbolAudit.totalKotobaTextBytes}B, runs=${report.positiveRuns.length}, mutants=${report.trappedMutantCount}/${report.totalMutantCount})\n`,
    );
    for (const r of report.positiveRuns) {
      process.stdout.write(
        `  [${r.backend}/${r.accel}] ${r.passed ? "PASS" : "FAIL"} exit=${r.qemuExitCode} bytes=${r.kernelBytes} kotobaText=${r.kotobaTextBytes}B harnessText=${r.harnessTextBytes}B (${r.kotobaTextSharePct}%) sha256=${r.kernelSha256.slice(0, 16)}...\n`,
      );
      if (!r.passed) process.stderr.write(`    reason: ${r.failureReason}\n`);
    }
    if (report.noNicControl) {
      const r0 = report.noNicControl.runs[0];
      process.stdout.write(
        `  [control:no-nic] ${report.noNicControl.trapped ? "TRAPPED" : "ESCAPED"} exit=${r0?.qemuExitCode ?? -1}\n`,
      );
    }
    for (const r of report.positiveRuns) {
      const line = r.serialLog.split(/\r?\n/).find((l) => l.startsWith("AIUEOS_M3_E1000E_DRIVER"));
      if (line) process.stdout.write(`  [${r.backend}] ${line}\n`);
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
