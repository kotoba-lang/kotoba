/**
 * KOTOBA-1045: generator for the Kotoba M3 harness of KERNEL_M3_7735HS.ELF.
 *
 * The harness that drives the 17 Amu-compiled kernel objects used to be the
 * 187-line `m3_harness.c`. It is now Kotoba, compiled by the Amu selfhost
 * object route (`--target x86_64-aiueos-kernel-v1 --artifact object`), like
 * the 17 objects it drives. Every check, expected value, serial message,
 * per-stage verdict and the final exit decision is in Kotoba.
 *
 * The object route limits shape the output (measured on amu main ab7bdea56):
 *   - at most 16 declared externs per object (E7102 detail 17+);
 *   - extern names must be `[a-z_][a-z0-9_]*`, so the hyphenated Kotoba
 *     exports are reached through linker aliases (`m3_extern_aliases.ld`);
 *   - output ports are a literal allowlist (amu ADR 0400) that does not
 *     include COM1 (0x3f8..0x3fd) or the QEMU debug-exit port (0xf4), and
 *     the route has no `lidt`. Those primitives stay in `m3_entry.S`.
 *
 * So each stage's checks are split into parts of at most 16 externs. The
 * parts of one stage chain: part k calls part k-1 and adds its own result,
 * and the last part prints the stage's line. The main object calls the
 * last part of each stage.
 *
 * Usage (the verifier owns M3_MODULES, so it drives the generator):
 *   node verify-m3-zygote-art-kernel-elf.mts --write-harness   regenerate harness/*.kotoba and m3_extern_aliases.ld
 *   node verify-m3-zygote-art-kernel-elf.mts --check-harness   exit 1 when the committed files differ
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INS_STAGE } from "./m3-ins-stage.mts";
import { BNK_STAGE } from "./m3-bnk-stage.mts";
import { ZAA_STAGE } from "./m3-zaa-stage.mts";
import { THL_STAGE } from "./m3-thl-stage.mts";
import { SYS_STAGE } from "./m3-sys-stage.mts";
import { WVW_STAGE } from "./m3-wvw-stage.mts";
import { AWA_STAGE } from "./m3-awa-stage.mts";
import { ENL_STAGE } from "./m3-enl-stage.mts";

export const HARNESS_TARGET = "x86_64-aiueos-kernel-v1";
export const HARNESS_DIR_NAME = "harness";
export const ALIAS_LD_NAME = "m3_extern_aliases.ld";
export const ENTRY_ASM_NAME = "m3_entry.S";
export const MAX_EXTERNS_PER_OBJECT = 16;
/** Ceiling for the non-blank, non-comment lines of m3_entry.S, passed to o1-oac-stage-verdict. */
export const MAX_ENTRY_ASM_CODE_LINES = 220;

/** Assembly primitives the harness calls (defined in m3_entry.S). */
export const ASM_PRIMITIVES = ["m3_com1_out", "m3_com1_put", "m3_idt_init", "m3_qexit", "m3_mmio_pd"] as const;

/** Every Kotoba export the harness drives, in M3_MODULES order (17 modules, 133 exports). */
export const DRIVEN_EXPORTS: readonly string[] = [
  "acpi-verify-rsdp", "acpi-verify-sdt", "zen3p-verify-x2apic", "mcfg-verify-segment",
  "pcie-ecam-offset", "pcie-pack-id", "pcie-classify-7735hs", "pcie-verify-bar-wx",
  "nvme-verify-sector-512e", "nvme-ctrl-transition", "nvme-queue-step", "gpt-crc32-step",
  "gpt-verify-header", "gpt-verify-lba-bounds", "gpt-verify-part14", "gpt-ab-slot-resolve",
  "nic-verify-driver", "net-pack-ring-state", "nic-ring-step", "dhcpv4-step",
  "ipv4-verify-header", "tcp-state-step", "net-pack-tls-policy", "tls13-verify-record",
  "gop-verify-fb", "amdgpu-verify-yc-fw12", "gpu-pack-prot-cache", "amdgpu-map-bar-wx",
  "amdgpu-verify-modeset", "xhci-verify-trb-ring", "hid-parse-boot-kbd", "hid-parse-boot-mouse",
  "avb-magic-from-bytes", "avb-pack-layout", "avb-pack-meta", "avb-verify-policy",
  "avb-verify-vbmeta", "slot-pack", "ab-slot-op", "ab-boot-step",
  "pmm-pack-frame", "pmm-step", "vmm-user-va-limit", "vmm-admit-mmap",
  "vmm-admit-mprotect", "sched-pack-task", "sched-step-task", "sched-select-next",
  "syscall-canonical-id", "syscall-required-cap", "wx-check", "handle-pack",
  "handle-admit", "handle-advance-gen", "grant-intersect", "syscall-route",
  "binder-pack-tx", "binder-pack-payload", "binder-pack-endpoint", "binder-verify-tx",
  "ashmem-admit", "selinux-pack-grant", "selinux-grant-decide", "keymint-gate",
  "admit-elf64-header", "admit-elf64-segment", "admit-linker64-reloc", "admit-ndk-symbol-version",
  "zygote-reintersect-caps", "zygote-state-transition", "zygote-cow-fork-admit",
  "admit-dex-header", "admit-dex-section", "dex-pack-meta", "dex-exec-with-regs",
  "dex-exec", "dex-result-value", "dex-result-fuel", "dex-result-void?",
  "admit-apk-sig-block", "admit-apk-sig-scheme", "admit-pkg-upgrade", "pkg-intersect-permissions",
  "pkg-install-admit", "pkg-state-transition",
  "vintf-pack-ver", "vintf-pack-matrix", "vintf-negotiate", "hal-pack-gfx",
  "hal-graphics-admit", "hal-audio-admit", "hal-connectivity-admit", "hal-sensor-power-admit",
  "ams-transition", "ams-pack-intent", "ams-admit-intent", "pms-pack-pkg",
  "pms-admit-caps", "wms-pack-rect", "wms-pack-win", "wms-admit-focus",
  "sf-pack-layer", "sf-pack-frame", "sf-compose-admit", "lineage-trust-score",
  "lineage-privacy-guard", "lineage-updater-admit", "meiji-pack-action", "meiji-osdk-route",
  "o1-pte-pack", "o1-pte-verify-wx", "o1-pt-walk-admit", "o1-pmm-vmm-map-step",
  "o1-pmm-vmm-mprotect-wx", "o1-pmm-cow-fault-step", "o1-vmm-guard-unmap-check", "o1-mm-boundary-selftest",
  "o1-irq-pack-state", "o1-irq-dispatch-step", "o1-timer-preempt-tick", "o1-smp-ipi-route",
  "o1-sched-context-switch", "o1-smp-runqueue-pick", "o1-sched-affinity-migrate", "o1-smp-boundary-selftest",
  "o1-gki-dispatch", "o1-binder-grant-dispatch", "o1-ashmem-grant-gate", "o1-keymint-slot-dispatch",
  "o1-oac-stage-verdict", "o1-k296-ceiling-gate", "o1-grant-default-deny", "o1-dispatch-boundary-selftest",
  "o1_e1000e_probe", "o1_mmio_map_bar", "o1_e1000e_init", "o1_e1000e_link", "o1_e1000e_arp",
  "o1_kcg_ident_len", "o1_tsc_ns_bits", "o1_tsc_ns",
  "o1_vma_pack", "o1_vma_admit_map", "o1_vma_admit_fault", "o1_vma_admit_mprotect", "o1_vma_admit_unmap", "o1_pmm_vmm_cfree_selftest",
  "o1_pml_init", "o1_pml_mmap", "o1_pml_mprotect", "o1_pml_cow_share", "o1_pml_fault", "o1_pml_unmap", "o1_pml_page_rw", "o1_pml_query",
  "o1_sxs_init", "o1_sxs_spawn", "o1_sxs_tick", "o1_sxs_ctl", "o1_sxs_syscall", "o1_sxs_futex", "o1_sxs_epoll", "o1_sxs_query",
  "o1_bnd_init", "o1_bnd_proc_reg", "o1_bnd_service", "o1_bnd_tx", "o1_bnd_ashmem_create", "o1_bnd_ashmem_op", "o1_bnd_shm_rw", "o1_bnd_query",
  "o1_skm_init", "o1_skm_policy", "o1_skm_check", "o1_skm_transition", "o1_skm_key_gen", "o1_skm_key_op", "o1_skm_tamper_or_clock", "o1_skm_query",
  "o1_vfs_init", "o1_vfs_mount", "o1_vfs_resolve", "o1_vfs_open", "o1_vfs_read", "o1_vfs_write", "o1_vfs_close", "o1_vfs_query",
  "o1_avb_rsa2048_sha256_verify",
  "o1_avb_map_disk", "o1_avb_parse_disk", "o1_avb_verify_slot", "o1_avb_boot_select", "o1_avb_mark_slot", "o1_avb_query",
  "o1_ins_init", "o1_ins_svc_register", "o1_ins_svc_ctl", "o1_ins_prop_set", "o1_ins_net_policy", "o1_ins_sock_open", "o1_ins_sock_op", "o1_ins_query",
  "o1_bnk_init", "o1_bnk_ns_create", "o1_bnk_so_load", "o1_bnk_sym_op", "o1_bnk_reloc_apply", "o1_bnk_relro_seal", "o1_bnk_tls_op", "o1_bnk_query",
  "o1_zaa_init", "o1_zaa_zygote_preload", "o1_zaa_apk_install", "o1_zaa_apk_op", "o1_zaa_dex_load", "o1_zaa_zygote_fork", "o1_zaa_art_exec", "o1_zaa_proc_or_query",
  "o1_thl_init", "o1_thl_svc_register", "o1_thl_svc_ctl", "o1_thl_gfx_alloc", "o1_thl_conn_tx", "o1_thl_sp_tx", "o1_thl_policy", "o1_thl_query",
  "o1_sys_init", "o1_sys_pms_reg", "o1_sys_pms_perm", "o1_sys_ams_start", "o1_sys_ams_step", "o1_sys_wms_add", "o1_sys_wms_focus", "o1_sys_query",
  "o1_wvw_init", "o1_wvw_create", "o1_wvw_policy", "o1_wvw_navigate", "o1_wvw_storage", "o1_wvw_ipc_open", "o1_wvw_ipc_send", "o1_wvw_query",
  "o1_awa_init", "o1_awa_catalog", "o1_awa_register", "o1_awa_grant", "o1_awa_launch", "o1_awa_route", "o1_awa_ctl", "o1_awa_query",
  "o1_enl_init", "o1_enl_ndk_sym", "o1_enl_admit", "o1_enl_bind", "o1_enl_call", "o1_enl_fuel", "o1_enl_revoke", "o1_enl_query",
];

/** Linker alias for a Kotoba export: `-` becomes `_`, a trailing `?` becomes `_p`. */
export function externAlias(exportName: string): string {
  const alias = exportName.replace(/\?$/, "_p").replace(/-/g, "_");
  if (!/^[a-z_][a-z0-9_]*$/.test(alias)) {
    throw new Error(`export '${exportName}' has no admissible extern alias (got '${alias}')`);
  }
  return alias;
}

// ---------------------------------------------------------------------------
// Constant folding helpers (the C harness's macros, evaluated here as 64-bit)
// ---------------------------------------------------------------------------

const U = (x: bigint | number): bigint => BigInt.asUintN(64, BigInt(x));
const I = (x: bigint): string => BigInt.asIntN(64, x).toString();
/** P30(a, b) = a | b << 30 */
const P30 = (a: number, b: number): string => I(U(a) | (U(b) << 30n));
/** P20(a, b, c) = a | b << 20 | c << 40 */
const P20 = (a: number, b: number, c: number): string => I(U(a) | (U(b) << 20n) | (U(c) << 40n));
/** U16X4(a, b, c, d): four 16-bit lanes */
const U16X4 = (a: number, b: number, c: number, d: number): string =>
  I((U(a) & 0xffffn) | ((U(b) & 0xffffn) << 16n) | ((U(c) & 0xffffn) << 32n) | ((U(d) & 0xffffn) << 48n));
/** Arbitrary 64-bit constant written as a BigInt expression. */
const K = (x: bigint): string => I(x);

// ---------------------------------------------------------------------------
// The checks: one entry per `eq(...)` of the former m3_harness.c, same order.
// `got` is a Kotoba expression over the hyphenated export names and the
// stage's temporaries; `want` is a Kotoba expression.
// ---------------------------------------------------------------------------

export interface HarnessCheck {
  tag: string;
  got: string;
  want: string;
  /** Checks sharing a group name print `groupFailLine` when any of them fails. */
  group?: string;
}

export interface HarnessStage {
  id: string;
  /** Bit of the stage in o1-oac-stage-verdict's stage mask. */
  bit: number;
  okLine: string;
  failLine: string;
  temps: ReadonlyArray<[name: string, expr: string]>;
  checks: readonly HarnessCheck[];
  groupFailLines?: Readonly<Record<string, string>>;
}

const c = (tag: string, got: string, want: string | number, group?: string): HarnessCheck =>
  group ? { tag, got, want: String(want), group } : { tag, got, want: String(want) };
const asr = (x: string, bits: number): string => `(asr ${x} ${2n ** BigInt(bits)})`;
const band = (x: string, m: number): string => `(bit-and ${x} ${m})`;
const gt0 = (x: string): string => `(if (> ${x} 0) 1 0)`;

export const HARNESS_STAGES: readonly HarnessStage[] = [
  {
    id: "hw",
    bit: 0,
    okLine: "AIUEOS_M3_M2_HW_OK exports=32\n",
    failLine: "AIUEOS_M3_M2_HW_FAIL\n",
    temps: [
      ["t-crc", "(gpt-crc32-step (gpt-crc32-step (gpt-crc32-step (gpt-crc32-step 4294967295 875770417 4) 943142453 4) 57 1) 0 0)"],
      ["t-q1", "(nvme-queue-step 0 1 64 2097152 4194304)"],
      ["t-rs", "(nic-ring-step (net-pack-ring-state 0 0 64 1 0) 1 128 1 1)"],
      ["t-tp", "(net-pack-tls-policy 4588 1 1)"],
    ],
    checks: [
      c("acpi.rsdp", `(acpi-verify-rsdp 541348690 542266448 ${2 | (36 << 8)} 1048576)`, 0),
      c("acpi.sdt", "(acpi-verify-sdt 1413763928 52 1 0 1)", 2),
      c("zen3p.apic", `(zen3p-verify-x2apic 8 2 15 ${0xfee00c00} 1)`, 7 | (1 << 8) | (16 << 16)),
      c("mcfg.seg", `(mcfg-verify-segment ${0xf0000000} 0 0 63)`, 64),
      c("pcie.off", `(pcie-ecam-offset 1 0 0 16 63)`, 0x100010),
      c("pcie.r8169", `(pcie-classify-7735hs (pcie-pack-id 4332 33061 2 0 0))`, 3),
      c("pcie.bar_wx", `(pcie-verify-bar-wx ${0xfe000000} 65536 4 5 1)`, -273),
      c("nvme.512e", "(nvme-verify-sector-512e 512 256060514304)", 500118192),
      c("nvme.ctrl", `(nvme-ctrl-transition ${63 | (4 << 20)} ${1 | (6 << 16) | (4 << 20)} 1 1)`, 1),
      c("nvme.q", "(nvme-queue-step t-q1 3 64 2097152 4194304)", 1),
      c("gpt.hdr", `(gpt-verify-header 541673029 1414676816 ${K(92n | (14n << 16n) | (128n << 32n) | (1n << 48n))} t-crc t-crc)`, 14),
      c("gpt.crc_deny", `(gpt-verify-header 541673029 1414676816 ${K(92n | (14n << 16n) | (128n << 32n) | (1n << 48n))} t-crc (bit-xor t-crc 1))`, -324),
      c("gpt.lba", "(gpt-verify-lba-bounds 1 500118191 34 500118158 500118192)", 0),
      c("gpt.p14", "(gpt-verify-part14 14 60432384 60465151 11 60432383)", 32768),
      c("gpt.ab", band("(gpt-ab-slot-resolve 0 0 1 0 0)", 255), 1),
      c("nic.drv", `(nic-verify-driver 4332 33061 2500 1 ${0x14000})`, 1),
      c("nic.ring", "(nic-ring-step t-rs 3 128 1 1)", 1),
      c("dhcp", `(dhcpv4-step (dhcpv4-step (dhcpv4-step 0 1 1 0 0) 2 1 ${0x0a000002} 3600) 3 1 ${0x0a000002} 3600)`, 3),
      c("ipv4", `(ipv4-verify-header ${4 | (5 << 4) | (64 << 8)} 60 6 0)`, 40),
      c("tcp", "(tcp-state-step (tcp-state-step 0 2 1 0) 18 1 0)", 2),
      c("tls13", "(tls13-verify-record 23 771 772 128 t-tp)", 0),
      c("gop.ok", `(gop-verify-fb 1920 1080 1920 1 ${K(0xe0000000n | (3n << 48n))})`, 8294400),
      c("amd.fw12", `(amdgpu-verify-yc-fw12 ${0x1681} 4095 4095 1 1)`, 12),
      c("amd.bar_ok", `(amdgpu-map-bar-wx 0 4294967296 268435456 (gpu-pack-prot-cache 3 2) 2)`, 0),
      c("amd.bar_wx", `(amdgpu-map-bar-wx 0 4294967296 268435456 (gpu-pack-prot-cache 5 2) 2)`, -520),
      c("amd.mode", "(amdgpu-verify-modeset 1920 1080 60 7680 268435456)", 8294400),
      c("xhci.trb", "(xhci-verify-trb-ring 2097152 64 32 1 1)", 0),
      c("hid.kbd", "(hid-parse-boot-kbd 2 0 4 0 0)", 1 | (2 << 8) | (4 << 16)),
      c("hid.mse", band("(hid-parse-boot-mouse 1 0 0 0)", 7), 1),
    ],
  },
  {
    id: "aosp",
    bit: 1,
    okLine: "AIUEOS_M3_M2_AOSP_OK exports=32\n",
    failLine: "AIUEOS_M3_M2_AOSP_FAIL\n",
    temps: [
      ["t-mag", "(avb-magic-from-bytes 65 86 66 48)"],
      ["t-lay", "(avb-pack-layout 256 4096 2048)"],
      ["t-mpq", "(avb-pack-meta 1 3 7 0 64)"],
      ["t-sa", "(slot-pack 15 0 0)"],
      ["t-sb", "(slot-pack 14 0 1)"],
      ["t-fw", "(pmm-step (pmm-pack-frame 512 0 0 0) 1 256 320 65536)"],
      ["t-ro", "(vmm-admit-mprotect 2 65536 16384 3 1)"],
      ["t-t1", `(sched-pack-task 10 1 2 ${0 | (3 << 3)} ${100 | (10 << 14)})`],
      ["t-t2", `(sched-pack-task 20 1 3 ${0 | (3 << 3)} ${100 | (50 << 14)})`],
      ["t-ho", "(handle-pack 7 3 3 1024)"],
      ["t-tx", `(binder-pack-tx ${0x424e} 1 0 1)`],
      ["t-pl", "(binder-pack-payload 64 8 5)"],
      ["t-c1", "(binder-pack-endpoint 10042 1 1)"],
      ["t-c2", "(binder-pack-endpoint 1000 5 1)"],
    ],
    checks: [
      c("avb.vbm", "(avb-verify-vbmeta t-mag t-lay t-mpq 42 42)", 0),
      c("avb.pol", "(avb-verify-policy t-mpq 42 42 0 1)", 0),
      c("ab.op", "(ab-slot-op t-sa t-sb 1 0)", 1),
      c("ab.step", band("(ab-boot-step t-sa t-sb)", 255), 1),
      c("pmm.st", band(asr("t-fw", 24), 7), 1),
      c("vmm.lim", "(vmm-user-va-limit 2)", "140737488351232"),
      c("vmm.rwx", "(vmm-admit-mmap 2 65536 16384 6 5)", -214),
      c("vmm.w2x", "(vmm-admit-mprotect 2 65536 16384 t-ro 5)", -214),
      c("sch.sel", "(sched-select-next t-t1 t-t2 0)", 20),
      c("sch.st", band(asr("(sched-step-task t-t1 3 1 0)", 18), 7), 1),
      c("gki.cid", "(syscall-canonical-id 2 9)", 5),
      c("gki.cap", "(syscall-required-cap 19)", 81920),
      c("gki.wx", "(wx-check 6)", -13),
      c("gki.ha", "(handle-admit 7 3 3 1024)", 0),
      c("gki.adv", "(handle-advance-gen 3)", 4),
      c("gki.gi", `(grant-intersect ${0x1ffff} ${0x14011})`, 0x14011),
      c("gki.rt", "(syscall-route 2 0 1 0 t-ho)", 1),
      c("bnd.tx", "(binder-verify-tx t-tx t-pl t-c1 t-c2)", 0),
      c("ash.ok", "(ashmem-admit 8192 3 16 0 1)", 1),
      c("se.ok", "(selinux-grant-decide 1 5 1 1 (selinux-pack-grant 1 1 0 0))", 1),
      c("km.ok", `(keymint-gate 2 17 1 1 ${3 | (15 << 8)})`, 17),
    ],
  },
  {
    id: "zygote",
    bit: 2,
    okLine: "AIUEOS_M3_BIONIC_ZYGOTE_OK exports=7\n",
    failLine: "AIUEOS_M3_BIONIC_ZYGOTE_FAIL\n",
    temps: [],
    checks: [
      c("elf.hdr", `(admit-elf64-header ${K(1179403647n | (2n << 32n) | (1n << 40n) | (1n << 48n))} ${K(3n | (183n << 16n) | (64n << 32n))} ${K(56n | (4n << 16n) | (64n << 32n))} 65536)`, 0),
      c("elf.rx", `(admit-elf64-segment ${K(1n | (5n << 32n) | (3n << 48n))} 4096 4096 ${P30(4096, 4096)} ${P30(65536, 4096)})`, 0),
      c("elf.rwx_deny", `(admit-elf64-segment ${K(1n | (7n << 32n) | (3n << 48n))} 4096 4096 ${P30(4096, 4096)} ${P30(65536, 4096)})`, -1022),
      c("l64.ok", "(admit-linker64-reloc 183 1027 8 6)", 0),
      c("l64.txt_deny", "(admit-linker64-reloc 183 1027 4 6)", -1101),
      c("ndk.ok", "(admit-ndk-symbol-version 1 35 3 10 0)", 0),
      c("ndk.priv", "(admit-ndk-symbol-version 1 35 3 10 1)", -1114),
      c("zyg.cap", "(zygote-reintersect-caps 255 15 7)", 7),
      c("zyg.st1", "(zygote-state-transition 1 2 0 0 0)", 2),
      c("zyg.st_skip", "(zygote-state-transition 2 4 1 1 0)", -1210),
      c("zyg.fork_ok", `(zygote-cow-fork-admit 0 0 ${P20(0, 10042, 10042)} ${P20(255, 15, 7)} ${P30(11111, 22222)})`, 1 | (7 << 8) | (5 << 24)),
      c("zyg.uid_deny", `(zygote-cow-fork-admit 0 0 ${P20(0, 9999, 10042)} ${P20(255, 15, 7)} ${P30(11111, 22222)})`, -1205, "priv"),
      c("zyg.hdl_deny", `(zygote-cow-fork-admit 0 1 ${P20(0, 10042, 10042)} ${P20(255, 15, 7)} ${P30(11111, 22222)})`, -1203, "priv"),
      c("zyg.cid_deny", `(zygote-cow-fork-admit 0 0 ${P20(0, 10042, 10042)} ${P20(255, 15, 7)} ${P30(11111, 11111)})`, -1209, "priv"),
    ],
    groupFailLines: { priv: "AIUEOS_M3_ZYGOTE_PRIV_FAIL\n" },
  },
  {
    id: "dex",
    bit: 3,
    okLine: "AIUEOS_M3_DEX_ART_VM_OK exports=8\n",
    failLine: "AIUEOS_M3_DEX_ART_VM_FAIL\n",
    temps: [
      ["t-eh", K(305419896n | (112n << 32n))],
      ["t-ra", `(dex-exec ${U16X4(0x1012, 0x5112, 0x0090, 0)} ${U16X4(0x1034, 0xfffe, 0x000f, 0)} 7 4 30)`],
      ["t-rb", `(dex-exec-with-regs ${U16X4(0x0391, 0x0100, 0x0492, 0x0203)} ${U16X4(0x040f, 0, 0, 0)} ${U16X4(15, 6, 3, 0)} 0 (dex-pack-meta 5 8 10))`],
    ],
    checks: [
      c("dex.035", `(admit-dex-header 14974463739159908 t-eh 4096 ${P30(0, 0)} ${P30(256, 3840)})`, 0),
      c("dex.bad_mag", `(admit-dex-header 14974463739159909 t-eh 4096 ${P30(0, 0)} ${P30(256, 3840)})`, -2001),
      c("dex.sec", "(admit-dex-section 16 112 4 65536 4096)", 0),
      c("dex.vm_val", "(dex-result-value t-ra)", 8),
      c("dex.vm_fuel", "(dex-result-fuel t-ra)", 21),
      c("dex.vm_nvoid", "(dex-result-void? t-ra)", 0),
      c("dex.regs_val", "(dex-result-value t-rb)", 27),
      c("dex.void", "(dex-result-void? (dex-exec 14 0 1 4 5))", 1),
      c("dex.bad_op", `(dex-exec ${U16X4(0x00fe, 0x000e, 0, 0)} 0 2 4 10)`, -2109),
      c("dex.oob_reg", `(dex-exec ${U16X4(0x1412, 0x000f, 0, 0)} 0 2 4 10)`, -2107),
      c("dex.fuel_out", `(dex-exec ${U16X4(0x0000, 0xff28, 0, 0)} 0 2 4 10)`, -2104),
    ],
  },
  {
    id: "apk",
    bit: 4,
    okLine: "AIUEOS_M3_APK_INSTALLER_OK exports=6\n",
    failLine: "AIUEOS_M3_APK_INSTALLER_FAIL\n",
    temps: [],
    checks: [
      c("apk.blk", "(admit-apk-sig-block 2334950737559900225 3617552046287187010 4096 4096 65536)", 0),
      c("apk.v2", "(admit-apk-sig-scheme 1896449818 512 4072 0)", 2),
      c("apk.v3", "(admit-apk-sig-scheme 4031998144 512 4072 0)", 3),
      c("apk.v1_deny", "(admit-apk-sig-scheme 1896449818 512 4072 1)", -3010),
      c("pkg.rot", `(admit-pkg-upgrade 100 101 777777 888888 ${3 | 256})`, 0),
      c("pkg.dwn", "(admit-pkg-upgrade 100 99 777777 777777 2)", -3102),
      c("pkg.perm_ok", "(pkg-intersect-permissions 31 5 0)", 5),
      c("pkg.perm_deny", "(pkg-intersect-permissions 31 5 1)", -3204),
      c("pkg.adm_ok", `(pkg-install-admit 3 ${P30(100, 101)} 5 5 21)`, 5),
      c("pkg.adm_dwn", `(pkg-install-admit 3 ${P30(100, 99)} 5 5 21)`, -3102),
      c("pkg.st_ok", "(pkg-state-transition 4 5 1 1 1)", 5),
      c("pkg.st_skip", "(pkg-state-transition 1 3 1 1 0)", -3210),
    ],
  },
  {
    id: "treble",
    bit: 5,
    okLine: "AIUEOS_M3_TREBLE_HAL_OK exports=8\n",
    failLine: "AIUEOS_M3_TREBLE_HAL_FAIL\n",
    temps: [
      ["t-mat", "(vintf-pack-matrix 17 3 5 0 10)"],
      ["t-gfx", "(hal-pack-gfx 1 7680 4 1)"],
    ],
    checks: [
      c("vn.ok", "(vintf-negotiate (vintf-pack-ver 1 1 4 0 9) t-mat 3)", 1024),
      c("vn.dom_deny", "(vintf-negotiate (vintf-pack-ver 1 2 4 0 10) t-mat 3)", -502),
      c("vn.fcm_deny", "(vintf-negotiate (vintf-pack-ver 1 1 4 0 7) t-mat 3)", -505),
      c("hal.gfx", "(hal-graphics-admit 1920 1080 t-gfx 7 1)", 8294400),
      c("hal.gfx_wx", "(hal-graphics-admit 1920 1080 t-gfx 11 1)", -514),
      c("hal.aud", `(hal-audio-admit 48000 2 ${2 | (1 << 3) | (1 << 6)} 256 4)`, 1024),
      c("hal.con_ok", "(hal-connectivity-admit 1 2 240 240 1)", 144),
      c("hal.con_gc", "(hal-connectivity-admit 1 2 240 240 0)", -532),
      c("hal.sp_ok", "(hal-sensor-power-admit 1 7936 7936 0 0)", 256),
      c("hal.sp_kill", "(hal-sensor-power-admit 1 7936 7936 0 1)", -543),
    ],
  },
  {
    id: "sys",
    bit: 6,
    okLine: "AIUEOS_M3_SYSTEM_SERVER_OK exports=8\n",
    failLine: "AIUEOS_M3_SYSTEM_SERVER_FAIL\n",
    temps: [
      ["t-pkg", "(pms-pack-pkg 12 13579 5 3 0)"],
      ["t-disp", "(wms-pack-rect 0 0 1920 1080)"],
      ["t-safe", "(wms-pack-rect 0 48 1920 984)"],
      ["t-rect", "(wms-pack-rect 100 100 800 600)"],
      ["t-inp", "(wms-pack-rect 250 250 2 10)"],
    ],
    checks: [
      c("ams.tr", "(ams-transition 0 1 0)", 1),
      c("ams.term", "(ams-transition 6 1 0)", -303),
      c("ams.ok", "(ams-admit-intent 10042 3 (ams-pack-intent 1 10042 0 1) 1)", 0),
      c("ams.priv", "(ams-admit-intent 10042 3 (ams-pack-intent 1 10099 0 1) 63)", -306),
      c("pms.ok", "(pms-admit-caps t-pkg 42424 15 7 0)", 5 | (3 << 8)),
      c("pms.deny", "(pms-admit-caps t-pkg 42424 15 0 0)", -312),
      c("wms.ok", "(wms-admit-focus (wms-pack-win 10 10042 20 7 255) t-rect t-safe t-disp t-inp)", 10),
      c("wms.tj", "(wms-admit-focus (wms-pack-win 19 10042 20 23 255) t-rect t-safe t-disp t-inp)", -325),
    ],
  },
  {
    id: "sf",
    bit: 7,
    okLine: "AIUEOS_M3_SF_LINEAGE_MEIJI_OK exports=8\n",
    failLine: "AIUEOS_M3_SF_LINEAGE_MEIJI_FAIL\n",
    temps: [
      ["t-lay", "(sf-pack-layer 1 100 100 400 300)"],
      ["t-dmg", "(sf-pack-layer 2 300 200 400 300)"],
      ["t-vs", P20(16667, 16667, 10)],
      ["t-ota-ok", K(2402n | (2401n << 16n) | (2n << 32n) | (7n << 36n))],
      ["t-ota-cls", K(2402n | (2401n << 16n) | (1n << 32n) | (7n << 36n))],
    ],
    checks: [
      c("sf.ok", "(sf-compose-admit t-lay t-dmg (sf-pack-frame 1920 1080 3 42 101) 100 t-vs)", 40000),
      c("sf.wx", "(sf-compose-admit t-lay t-dmg (sf-pack-frame 1920 1080 6 42 101) 100 t-vs)", -403),
      c("lin.trust", "(lineage-trust-score 3 2 15 2 1)", 100),
      c("lin.perm", "(lineage-trust-score 3 1 10 2 1)", -412),
      c("lin.pg", "(lineage-privacy-guard 63 3 8 0)", 60),
      c("lin.kill", "(lineage-privacy-guard 255 0 1 1)", -416),
      c("lin.up_ok", "(lineage-updater-admit 0 1 t-ota-ok 100)", 1),
      c("lin.up_pq", "(lineage-updater-admit 0 1 t-ota-cls 100)", -420),
      c("mji.t1", "(meiji-osdk-route (meiji-pack-action 1 0 0 0 0) 1 1 0)", 1),
      c("mji.t3", "(meiji-osdk-route (meiji-pack-action 3 0 0 1 1) 52 3 1)", 3),
      c("mji.cred", "(meiji-osdk-route (meiji-pack-action 3 0 0 0 2) 255 3 1)", -423),
      c("mji.res", "(meiji-osdk-route (meiji-pack-action 3 0 0 2 0) 255 3 1)", -426),
    ],
  },
  {
    id: "o1",
    bit: 8,
    okLine: "AIUEOS_M3_O1_BOUNDARY_OK exports=24\n",
    failLine: "AIUEOS_M3_O1_BOUNDARY_FAIL\n",
    temps: [
      ["t-s0", "(o1-irq-pack-state 0 0 240 0)"],
      ["t-s1", "(o1-irq-dispatch-step 2 33 128 t-s0 0)"],
      ["t-t1", K(10n | (20n << 16n) | (3n << 32n))],
      ["t-t2", K(20n | (10n << 16n) | (3n << 32n))],
    ],
    checks: [
      c("o1.ppk", gt0("(o1-pte-pack 512 1 2 3)"), 1),
      c("o1.pwx_ok", `(o1-pte-verify-wx ${0x200001} ${K(1n << 31n)} 2 3 0)`, 0),
      c("o1.pwx_deny", `(o1-pte-verify-wx ${0x200003} 0 2 3 0)`, -603),
      c("o1.ptw", gt0(`(o1-pt-walk-admit 2 65536 ${0x200000} 3 3)`), 1),
      c("o1.map", gt0("(o1-pmm-vmm-map-step 512 2 65536 3 65536)"), 1),
      c("o1.mpr", "(o1-pmm-vmm-mprotect-wx 2 65536 4096 3 5)", -614),
      c("o1.cow", gt0(`(o1-pmm-cow-fault-step ${K(512n | (2n << 24n) | (2n << 27n))} 513 0 65536 1)`), 1),
      c("o1.grd", `(o1-vmm-guard-unmap-check 65536 8192 ${0x11000} 0)`, -619),
      c("o1.mms_x64", "(o1-mm-boundary-selftest 2 3 0)", 0),
      c("o1.mms_a64", "(o1-mm-boundary-selftest 1 4 0)", 0),
      c("o1.irq_eoi", "(o1-irq-dispatch-step 2 33 128 t-s1 1)", "t-s0"),
      c("o1.irq_spur", "(o1-irq-dispatch-step 2 1023 128 t-s0 0)", -701),
      c("o1.tmr", "(o1-timer-preempt-tick 100 100 1 1 64)", 2),
      c("o1.ipi", "(o1-smp-ipi-route 0 3 1 15 1)", 3),
      c("o1.csw", "(o1-sched-context-switch t-t1 t-t2 0 1 0)", 20),
      c("o1.rqp", "(o1-smp-runqueue-pick 0 t-t1 t-t2 0 1)", 20),
      c("o1.mig", "(o1-sched-affinity-migrate t-t1 0 1 15)", 1),
      c("o1.sms_x64", "(o1-smp-boundary-selftest 2 15 0)", 0),
      c("o1.sms_a64", "(o1-smp-boundary-selftest 1 15 0)", 0),
      c("o1.gki", "(o1-gki-dispatch 2 9 3 16 0)", 5),
      c("o1.bnd_ok", `(o1-binder-grant-dispatch 1 5 0 1 ${1 | (1 << 16)})`, 1),
      c("o1.bnd_wc", `(o1-binder-grant-dispatch 0 5 0 1 ${1 | (1 << 16) | (1 << 24)})`, -220),
      c("o1.ash", "(o1-ashmem-grant-gate 8192 3 16 0 1)", 1),
      c("o1.km", `(o1-keymint-slot-dispatch 5 17 1 1 ${3 | (15 << 8)})`, -230),
      c("o1.gdd", "(o1-grant-default-deny 16 24 24 0)", 24),
      c("o1.296", "(o1-k296-ceiling-gate 0 0 1 1)", 0),
      c("o1.dps_x64", "(o1-dispatch-boundary-selftest 2 1 0)", 0),
      c("o1.dps_a64", "(o1-dispatch-boundary-selftest 1 1 0)", 0),
    ],
  },
  {
    // os-cfree-pmm-vmm (l2-pmm-vmm-wx-paging): VMA overlap, unmapped fault,
    // guard/sealed refusal and W->X upgrade refusal in native/o1_pmm_vmm_cfree.kotoba.
    // Bit 11 is new: the generator sums 2^bit per stage into the verdict mask.
    id: "pmw",
    bit: 11,
    okLine: "AIUEOS_M3_PMM_VMM_CF_OK exports=6\n",
    failLine: "AIUEOS_M3_PMM_VMM_CF_FAIL\n",
    temps: [
      ["t-base", "(o1_vma_pack 2 65536 16384 3 0)"],
      ["t-guard", "(o1_vma_pack 2 65536 16384 3 1)"],
      ["t-sealed", "(o1_vma_pack 2 65536 16384 3 8)"],
      ["t-fresh", "(o1_vma_pack 2 262144 4096 1 0)"],
    ],
    checks: [
      c("pmw.pack", gt0("(o1_vma_pack 2 65536 16384 3 0)"), 1),
      c("pmw.pack_wx", "(o1_vma_pack 2 65536 4096 6 0)", -709),
      c("pmw.unalign", "(o1_vma_pack 2 65537 4096 1 0)", -703),
      c("pmw.pack_null", "(o1_vma_pack 2 0 4096 1 0)", -704),
      c("pmw.map_ok", gt0("(o1_vma_admit_map 2 t-base 262144 4096 1)"), 1),
      c("pmw.map_overlap", "(o1_vma_admit_map 2 t-base 69632 4096 1)", -705),
      c("pmw.gd_ovl", "(o1_vma_admit_map 2 t-guard 61440 4096 1)", -705),
      c("pmw.fault_ok", "(o1_vma_admit_fault 2 t-base 65536 1 4096)", 0),
      c("pmw.unmap_f", "(o1_vma_admit_fault 2 t-base 1048576 1 4096)", -708),
      c("pmw.fault_guard", "(o1_vma_admit_fault 2 t-guard 61440 1 4096)", -706),
      c("pmw.fault_sealed", "(o1_vma_admit_fault 2 t-sealed 65536 1 4096)", -707),
      c("pmw.fault_wx", "(o1_vma_admit_fault 2 t-base 65536 4 4096)", -708),
      c("pmw.wr_ro", "(o1_vma_admit_fault 2 t-fresh 262144 2 4096)", -708),
      c("pmw.mpro_w2x", "(o1_vma_admit_mprotect 2 t-base 65536 4096 4)", -709),
      c("pmw.mp_seal", "(o1_vma_admit_mprotect 2 t-sealed 65536 4096 1)", -707),
      c("pmw.um_seal", "(o1_vma_admit_unmap 2 t-sealed 65536 4096 0)", -707),
      c("pmw.unmap_guard", "(o1_vma_admit_unmap 2 t-base 65536 4096 1)", -706),
      c("pmw.self64", "(o1_pmm_vmm_cfree_selftest 2 1 0)", 0),
      c("pmw.selfa64", "(o1_pmm_vmm_cfree_selftest 1 1 0)", 0),
    ],
  },
  {
    // os-cfree-pmm-vmm live .bss-backed engine (l2-pmm-vmm-wx-paging):
    // 64 physical frames, 32 VMAs, 512 hardware-format PTEs, 64 B backing pages,
    // sticky W->X refusal, CoW page clone & isolation, guard trap, and W^X scan.
    id: "pml",
    bit: 12,
    okLine: "AIUEOS_M3_PMM_VMM_LIVE_OK exports=8\n",
    failLine: "AIUEOS_M3_PMM_VMM_LIVE_FAIL\n",
    temps: [],
    checks: [
      c("pml.init_bad", "(o1_pml_init 0)", -801),
      c("pml.init", "(o1_pml_init 4)", 60),
      c("pml.mmap_wx", "(o1_pml_mmap 1 65536 4096 6 0)", -803),
      c("pml.mmap_ua", "(o1_pml_mmap 1 65537 4096 1 0)", -804),
      c("pml.mmap_rw", "(o1_pml_mmap 1 69632 8192 3 1)", 0),
      c("pml.mmap_ovl", "(o1_pml_mmap 1 73728 4096 1 0)", -805),
      c("pml.mmap_govl", "(o1_pml_mmap 1 65536 4096 1 0)", -805),
      c("pml.mmap_ro", "(o1_pml_mmap 1 131072 4096 1 0)", 1),
      c("pml.mpro_rx", "(o1_pml_mprotect 1 131072 4096 5)", 2),
      c("pml.mpro_ro", "(o1_pml_mprotect 1 69632 8192 1)", 3),
      c("pml.sticky_wx", "(o1_pml_mprotect 1 69632 8192 5)", -809),
      c("pml.mpro_rw", "(o1_pml_mprotect 1 69632 8192 3)", 4),
      c("pml.wr_ok", "(o1_pml_page_rw 69632 0 1 424242)", 424242),
      c("pml.wr_ro", "(o1_pml_page_rw 131072 0 1 99)", -812),
      c("pml.cow_sh", "(o1_pml_cow_share 69632 196608 1)", 260),
      c("pml.cow_inh", "(o1_pml_page_rw 196608 0 0 0)", 424242),
      c("pml.cow_flt", "(o1_pml_fault 1 196608 2 999999)", 263),
      c("pml.cow_iso", "(o1_pml_page_rw 69632 0 0 0)", 424242),
      c("pml.grd_hit", "(o1_pml_fault 1 65536 1 0)", -810),
      c("pml.nx_exec", "(o1_pml_fault 1 69632 4 0)", -811),
      c("pml.seal_mm", "(o1_pml_mmap 1 262144 4096 1 8)", 3),
      c("pml.seal_um", "(o1_pml_unmap 1 262144 4096)", -807),
      c("pml.um_ok", "(o1_pml_unmap 1 196608 4096)", 7),
      c("pml.wx_scan", "(o1_pml_query 5 0)", 4),
    ],
  },
  {
    // os-smp-sched-syscall live .bss-backed engine
    // (l2-preemptive-sched-smp-irq + l3-linux-syscall-compat):
    // 4-CPU runqueue, #1466 lock-holder-while-timer-masked guard, priority
    // inheritance, pinned affinity, SMP IPIs, dual-ISA Linux/GKI syscalls,
    // monotonic FD generations (ABA guard), Seccomp narrowing, futex, epoll.
    id: "sxs",
    bit: 13,
    okLine: "AIUEOS_M3_SMP_SYSCALL_OK exports=8\n",
    failLine: "AIUEOS_M3_SMP_SYSCALL_FAIL\n",
    temps: [],
    checks: [
      c("sxs.init_bad", "(o1_sxs_init 0 4)", -901),
      c("sxs.init", "(o1_sxs_init 15 4)", 4),
      c("sxs.sp_t1", "(o1_sxs_spawn 10 20 0 15 4095)", 0),
      c("sxs.sp_t2", "(o1_sxs_spawn 20 10 0 15 20479)", 1),
      c("sxs.sp_pin", "(o1_sxs_spawn 30 15 1 18 4095)", 2),
      c("sxs.lock_hold", "(o1_sxs_tick 0 1 77 1)", 10),
      c("sxs.preempt", "(o1_sxs_tick 0 0 0 0)", 20),
      c("sxs.pi_boost", "(o1_sxs_ctl 1 10 5 0 0)", 5),
      c("sxs.pi_pre", "(o1_sxs_tick 0 0 0 0)", 10),
      c("sxs.pi_rest", "(o1_sxs_ctl 2 10 0 0 0)", 20),
      c("sxs.mig_pin", "(o1_sxs_ctl 3 30 2 0 0)", -731),
      c("sxs.ipi_off", "(o1_sxs_ctl 4 0 16 1 0)", -721),
      c("sxs.ipi_ok", "(o1_sxs_ctl 4 0 6 2 0)", 6),
      c("sxs.ipi_ack", "(o1_sxs_ctl 5 1 2 0 0)", 0),
      c("sxs.sys_pid", "(o1_sxs_syscall 2 39 10 0 0)", 10),
      c("sxs.sys_gc", "(o1_sxs_syscall 1 198 20 0 0)", -1),
      c("sxs.sys_wx", "(o1_sxs_syscall 2 9 10 6 4096)", -13),
      c("sxs.fd_open1", "(o1_sxs_syscall 2 257 10 1 3)", 65),
      c("sxs.fd_wr", "(o1_sxs_syscall 2 1 10 65 555)", 8),
      c("sxs.fd_rd", "(o1_sxs_syscall 1 63 10 65 0)", 555),
      c("sxs.fd_cls", "(o1_sxs_syscall 2 3 10 65 0)", 0),
      c("sxs.fd_open2", "(o1_sxs_syscall 1 56 10 1 3)", 129),
      c("sxs.fd_wr2", "(o1_sxs_syscall 2 1 10 129 777)", 8),
      c("sxs.fd_aba", "(o1_sxs_syscall 2 0 10 65 0)", -9),
      c("sxs.sec_nar", "(o1_sxs_syscall 2 317 10 1048573 0)", 1048573),
      c("sxs.sec_blk", "(o1_sxs_syscall 2 0 10 129 0)", -1),
      c("sxs.sec_wid", "(o1_sxs_syscall 2 317 10 1048575 0)", -1),
      c("sxs.ftx_eag", "(o1_sxs_futex 1 1 10 42 0)", -11),
      c("sxs.ftx_blk", "(o1_sxs_futex 1 1 10 0 0)", 0),
      c("sxs.ftx_wak", "(o1_sxs_futex 2 1 20 0 2)", 1),
      c("sxs.ep_open", "(o1_sxs_syscall 2 257 10 2 3)", 194),
      c("sxs.ep_add", "(o1_sxs_epoll 1 10 194 129 1)", 0),
      c("sxs.ep_dup", "(o1_sxs_epoll 1 10 194 129 1)", -17),
      c("sxs.ep_wait0", "(o1_sxs_epoll 4 10 194 0 0)", 0),
      c("sxs.ep_sig", "(o1_sxs_epoll 3 10 194 129 1)", 1),
      c("sxs.ep_rdy", "(o1_sxs_epoll 4 10 194 0 0)", 1),
      c("sxs.exit_t2", "(o1_sxs_syscall 2 231 20 0 0)", 0),
      c("sxs.q_st", "(o1_sxs_query 6 20)", 3),
      c("sxs.q_lck", "(o1_sxs_query 7 0)", 0),
      c("sxs.q_def", "(o1_sxs_query 1 0)", 1),
      c("sxs.q_pre", "(o1_sxs_query 0 0)", 2),
    ],
  },
  {
    // os-binder-ashmem live .bss-backed engine
    // (l4-binder-ipc-driver + l4-ashmem-dmabuf-shared-mem):
    // In-kernel Binder transaction queue, handle translation, Grant-gated
    // admission/refusal, death notifications, and Ashmem/DMA-Buf shared
    // memory allocation, ACL transfer, pin/unpin, seals, resize, and purge.
    id: "bnd",
    bit: 14,
    okLine: "AIUEOS_M3_BINDER_ASHMEM_OK exports=8\n",
    failLine: "AIUEOS_M3_BINDER_ASHMEM_FAIL\n",
    temps: [],
    checks: [
      c("bnd.init_bad", "(o1_bnd_init 0)", -951),
      c("bnd.init", "(o1_bnd_init 16)", 16),
      c("bnd.spoof", "(o1_bnd_proc_reg 10 1000 1 127 0)", -204),
      c("bnd.reg_sys", "(o1_bnd_proc_reg 1 1000 5 127 0)", 0),
      c("bnd.reg_app", "(o1_bnd_proc_reg 10 10042 1 127 0)", 1),
      c("bnd.reg_iso", "(o1_bnd_proc_reg 20 90001 2 127 0)", 2),
      c("bnd.reg_tee", "(o1_bnd_proc_reg 30 1017 6 127 0)", 3),
      c("bnd.reg_rev", "(o1_bnd_proc_reg 40 10043 1 127 0)", 4),
      c("bnd.svc_deny", "(o1_bnd_service 1 10 101 1 0)", -204),
      c("bnd.svc_pub", "(o1_bnd_service 1 1 101 1 0)", 1),
      c("bnd.svc_sys", "(o1_bnd_service 1 1 202 2 0)", 2),
      c("bnd.lkp_app", "(o1_bnd_service 2 10 101 0 0)", 1),
      c("bnd.lkp_sys", "(o1_bnd_service 2 20 202 0 0)", 2),
      c("bnd.lkp_rev", "(o1_bnd_service 2 40 101 0 0)", 3),
      c("bnd.rev_set", "(o1_bnd_proc_reg 40 0 0 0 1)", 1),
      c("bnd.grant_dn", "(o1_bnd_tx 1 40 3 7 0)", -222),
      c("bnd.dom_dn", "(o1_bnd_tx 1 20 2 7 0)", -204),
      c("bnd.ash_wx", "(o1_bnd_ashmem_create 10 4096 6 0)", -212),
      c("bnd.ash_ua", "(o1_bnd_ashmem_create 10 4097 3 0)", -210),
      c("bnd.ash_cr", "(o1_bnd_ashmem_create 10 4096 3 1)", 1),
      c("bnd.shm_wr", "(o1_bnd_shm_rw 10 1 0 1 314159)", 314159),
      c("bnd.shm_acl", "(o1_bnd_shm_rw 1 1 0 0 0)", -213),
      c("bnd.tx_send", "(o1_bnd_tx 1 10 1 1048583 4294967419)", 1),
      c("bnd.tx_recv", "(o1_bnd_tx 2 1 0 0 0)", 8060929),
      c("bnd.shm_rd", "(o1_bnd_shm_rw 1 1 0 0 0)", 314159),
      c("bnd.tx_rep", "(o1_bnd_tx 3 1 1 9001 0)", 9001),
      c("bnd.tx_wait", "(o1_bnd_tx 4 10 1 0 0)", 9001),
      c("bnd.ash_prgp", "(o1_bnd_ashmem_op 3 10 1 0)", -216),
      c("bnd.ash_seal", "(o1_bnd_ashmem_op 4 10 1 13)", 13),
      c("bnd.shm_slw", "(o1_bnd_shm_rw 10 1 0 1 999)", -217),
      c("bnd.ash_res", "(o1_bnd_ashmem_op 5 10 1 2048)", -217),
      c("bnd.ash_sl2", "(o1_bnd_ashmem_op 4 10 1 2)", -217),
      c("bnd.ash_unp", "(o1_bnd_ashmem_op 2 10 1 0)", 0),
      c("bnd.ash_prg", "(o1_bnd_ashmem_op 3 10 1 0)", 3),
      c("bnd.shm_prg", "(o1_bnd_shm_rw 10 1 0 0 0)", -215),
      c("bnd.dth_lnk", "(o1_bnd_service 3 10 1 0 0)", 0),
      c("bnd.dth_kil", "(o1_bnd_proc_reg 1 0 0 0 2)", 1),
      c("bnd.q_dth", "(o1_bnd_query 4 10)", 1),
      c("bnd.q_den", "(o1_bnd_query 2 0)", 1),
      c("bnd.q_lck", "(o1_bnd_query 3 0)", 0),
    ],
  },
  {
    // os-selinux-keymint live .bss-backed engine
    // (l4-selinux-grant-bridge + l4-keystore-keymint-trusty):
    // Enforcing-only 5-way SELinux <-> kotoba.grant intersection, neverallow,
    // domain transitions with grant attenuation, and software Keystore2/KeyMint
    // lifecycle (PQ-floor alg check, purpose/quota/expiry/revoke, secret zero,
    // ADR-0093 export refusal, and tamper-seal verification).
    id: "skm",
    bit: 15,
    okLine: "AIUEOS_M3_SELINUX_KEYMINT_OK exports=8\n",
    failLine: "AIUEOS_M3_SELINUX_KEYMINT_FAIL\n",
    temps: [],
    checks: [
      c("skm.init_perm", "(o1_skm_init 0 1 100)", -224),
      c("skm.init", "(o1_skm_init 1 1 100)", 1),
      c("skm.no_perm", "(o1_skm_policy 5 0 0 0 0)", -224),
      c("skm.reg_app", "(o1_skm_policy 4 10 1 127 0)", 0),
      c("skm.reg_iso", "(o1_skm_policy 4 20 2 127 0)", 1),
      c("skm.reg_sys", "(o1_skm_policy 4 1 5 127 0)", 2),
      c("skm.reg_rev", "(o1_skm_policy 4 40 1 127 1)", 3),
      c("skm.alw_pre", "(o1_skm_policy 2 2 2 4 4)", 0),
      c("skm.nv_net", "(o1_skm_policy 1 2 2 4 28)", 0),
      c("skm.nv_add", "(o1_skm_policy 2 2 2 4 16)", -225),
      c("skm.alw_bnd", "(o1_skm_policy 2 1 5 1 1)", 1),
      c("skm.alw_fil", "(o1_skm_policy 2 3 3 2 12)", 2),
      c("skm.alw_iso", "(o1_skm_policy 2 2 5 1 1)", 3),
      c("skm.alw_raw", "(o1_skm_policy 2 5 6 5 64)", -221),
      c("skm.tr_add", "(o1_skm_policy 3 1 2 3 15)", 0),
      c("skm.se_ok", "(o1_skm_check 10 5 1 1 0)", 1),
      c("skm.se_dflt", "(o1_skm_check 10 6 2 4 0)", -221),
      c("skm.se_never", "(o1_skm_check 20 2 4 4 0)", -225),
      c("skm.se_wc", "(o1_skm_check 10 0 1 1 0)", -220),
      c("skm.se_rev", "(o1_skm_check 40 5 1 1 0)", -222),
      c("skm.se_raw", "(o1_skm_check 10 6 5 64 0)", -221),
      c("skm.tr_esc", "(o1_skm_transition 10 2 31)", -226),
      c("skm.tr_ok", "(o1_skm_transition 10 2 13)", 211),
      c("skm.km_iso", "(o1_skm_key_gen 2 3 9 200 2)", -232),
      c("skm.km_weak", "(o1_skm_key_gen 3 1 9 200 2)", -233),
      c("skm.km_gen1", "(o1_skm_key_gen 3 3 9 200 2)", 1),
      c("skm.km_gen2", "(o1_skm_key_gen 5 4 4 120 1)", 2),
      c("skm.km_exp", "(o1_skm_key_op 5 1 3 0 100)", -230),
      c("skm.km_eflg", "(o1_skm_key_op 1 1 3 1 100)", -230),
      c("skm.km_xdom", "(o1_skm_key_op 1 1 5 42 100)", -232),
      c("skm.km_sign", "(o1_skm_key_op 1 1 3 42 100)", 67343),
      c("skm.km_att", "(o1_skm_key_op 2 1 3 0 100)", 3342337),
      c("skm.km_use2", "(o1_skm_key_op 1 1 3 44 100)", 67345),
      c("skm.km_qta", "(o1_skm_key_op 1 1 3 46 100)", -236),
      c("skm.km_rev", "(o1_skm_key_op 3 1 3 0 100)", 2),
      c("skm.km_zero", "(o1_skm_tamper_or_clock 3 1 0)", 1),
      c("skm.km_revd", "(o1_skm_key_op 1 1 3 42 100)", -238),
      c("skm.km_expt", "(o1_skm_key_op 2 2 5 0 120)", -235),
      c("skm.km_tmpi", "(o1_skm_tamper_or_clock 2 2 0)", 1),
      c("skm.km_tmpd", "(o1_skm_key_op 2 2 5 0 100)", -237),
      c("skm.q_lck", "(o1_skm_query 3 0)", 0),
      c("skm.q_enf", "(o1_skm_query 4 0)", 1),
    ],
  },
  {
    // os-vfs-proc-sys-dev live .bss-backed engine (l3-vfs-proc-sys-dev-fs):
    // Mount table, inode/dentry/FD dispatch, /proc, /sys (RO), /dev (null/zero/
    // urandom/kmem), path-traversal / .. / symlink-escape refusal, O_RDONLY /
    // EACCES / EROFS / ENOENT / EBADF / EMFILE / EBUSY controls, and atomic
    // spinlock / open-fd counter accounting.
    id: "vfs",
    bit: 16,
    okLine: "AIUEOS_M3_VFS_PROC_SYS_DEV_OK exports=8\n",
    failLine: "AIUEOS_M3_VFS_PROC_SYS_DEV_FAIL\n",
    temps: [],
    checks: [
      c("vfs.init_bad", "(o1_vfs_init 0 1000 777)", -22),
      c("vfs.init", "(o1_vfs_init 4 1000 777)", 5),
      c("vfs.mnt_dup", "(o1_vfs_mount 1 2 2 1 0)", -17),
      c("vfs.mnt_perm", "(o1_vfs_mount 1 6 5 0 10042)", -1),
      c("vfs.mnt_rosys", "(o1_vfs_mount 1 6 3 0 0)", -30),
      c("vfs.mnt_new", "(o1_vfs_mount 1 6 5 6 0)", 6),
      c("vfs.umnt_ok", "(o1_vfs_mount 2 6 0 0 0)", 0),
      c("vfs.res_stat", "(o1_vfs_resolve 2 1 101 0 10042)", 3),
      c("vfs.res_cls", "(o1_vfs_resolve 7 1 201 0 10042)", 8),
      c("vfs.res_dot", "(o1_vfs_resolve 8 1 1 0 10042)", 8),
      c("vfs.res_up", "(o1_vfs_resolve 8 1 2 0 10042)", 7),
      c("vfs.res_noent", "(o1_vfs_resolve 1 1 999 0 10042)", -2),
      c("vfs.esc_root", "(o1_vfs_resolve 17 17 2 0 10042)", -18),
      c("vfs.esc_flag", "(o1_vfs_resolve 8 1 2 1 10042)", -18),
      c("vfs.sym_nofol", "(o1_vfs_resolve 17 1 402 2 10042)", -40),
      c("vfs.sym_esc", "(o1_vfs_resolve 17 1 402 0 10042)", -18),
      c("vfs.ro_wr", "(o1_vfs_open 20 2 10 10042)", -30),
      c("vfs.sys_wr", "(o1_vfs_open 10 2 10 0)", -30),
      c("vfs.dir_wr", "(o1_vfs_open 17 2 10 0)", -21),
      c("vfs.kmem_deny", "(o1_vfs_open 16 1 10 10042)", -13),
      c("vfs.kmem_rwr", "(o1_vfs_open 16 2 10 0)", -1),
      c("vfs.uran_wr", "(o1_vfs_open 15 2 10 10042)", -13),
      c("vfs.op_stat", "(o1_vfs_open 3 1 10 10042)", 65),
      c("vfs.op_mem", "(o1_vfs_open 4 1 10 10042)", 130),
      c("vfs.op_mnt", "(o1_vfs_open 5 1 10 10042)", 195),
      c("vfs.op_tmp", "(o1_vfs_open 18 3 10 10042)", 260),
      c("vfs.emfile", "(o1_vfs_open 13 1 10 10042)", -24),
      c("vfs.umnt_busy", "(o1_vfs_mount 2 5 0 0 0)", -16),
      c("vfs.rd_stat", "(o1_vfs_read 65 10 0)", 655364),
      c("vfs.rd_mem", "(o1_vfs_read 130 10 0)", 262148),
      c("vfs.rd_mnt", "(o1_vfs_read 195 10 0)", 31),
      c("vfs.wr_tmp", "(o1_vfs_write 260 10 0 987654321)", 8),
      c("vfs.rd_tmp", "(o1_vfs_read 260 10 0)", 987654321),
      c("vfs.ro_fd_wr", "(o1_vfs_write 65 10 0 42)", -9),
      c("vfs.cls_stat", "(o1_vfs_close 65 10)", 0),
      c("vfs.stale_rd", "(o1_vfs_read 65 10 0)", -9),
      c("vfs.op_up", "(o1_vfs_open 6 1 10 10042)", 321),
      c("vfs.rd_up", "(o1_vfs_read 321 10 0)", 1000),
      c("vfs.cls_up", "(o1_vfs_close 321 10)", 0),
      c("vfs.op_net", "(o1_vfs_open 10 1 10 10042)", 385),
      c("vfs.rd_net", "(o1_vfs_read 385 10 0)", 1500),
      c("vfs.cls_net", "(o1_vfs_close 385 10)", 0),
      c("vfs.op_uran", "(o1_vfs_open 15 1 10 10042)", 449),
      c("vfs.rd_uran1", "(o1_vfs_read 449 10 0)", 585382158),
      c("vfs.rd_uran2", "(o1_vfs_read 449 10 0)", 1688897403),
      c("vfs.q_fds", "(o1_vfs_query 0 0)", 4),
      c("vfs.q_lck", "(o1_vfs_query 3 0)", 0),
      c("vfs.q_mnts", "(o1_vfs_query 4 0)", 31),
    ],
  },
  INS_STAGE,
  BNK_STAGE,
  ZAA_STAGE,
  THL_STAGE,
  SYS_STAGE,
  WVW_STAGE,
  AWA_STAGE,
  ENL_STAGE,
];

// ---------------------------------------------------------------------------
// Driver stage (KOTOBA-1045 lever 1): the C-free e1000e driver in
// native/o1_e1000e_driver.kotoba, run against the QEMU 82574L model. Unlike
// the stages above it is a sequence (probe, map, init, ARP), so its part is
// emitted from this template rather than from a check list.
// ---------------------------------------------------------------------------

/** Kotoba sources of the C-free drivers linked into the M3 kernel (repo-relative). */
export const DRIVER_SOURCES: ReadonlyArray<{ name: string; relPath: string; exports: readonly string[] }> = [
  { name: "o1_e1000e_driver", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_e1000e_driver.kotoba", exports: ["o1_e1000e_probe", "o1_mmio_map_bar", "o1_e1000e_init", "o1_e1000e_link", "o1_e1000e_arp"] },
  { name: "o1_kernel_codegen", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_kernel_codegen.kotoba", exports: ["o1_kcg_ident_len", "o1_tsc_ns_bits", "o1_tsc_ns"] },
  { name: "o1_pmm_vmm_cfree", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_pmm_vmm_cfree.kotoba", exports: ["o1_vma_pack", "o1_vma_admit_map", "o1_vma_admit_fault", "o1_vma_admit_mprotect", "o1_vma_admit_unmap", "o1_pmm_vmm_cfree_selftest"] },
  { name: "o1_pmm_vmm_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_pmm_vmm_live.kotoba", exports: ["o1_pml_init", "o1_pml_mmap", "o1_pml_mprotect", "o1_pml_cow_share", "o1_pml_fault", "o1_pml_unmap", "o1_pml_page_rw", "o1_pml_query"] },
  { name: "o1_smp_sched_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_smp_sched_live.kotoba", exports: ["o1_sxs_init", "o1_sxs_spawn", "o1_sxs_tick", "o1_sxs_ctl", "o1_sxs_syscall", "o1_sxs_futex", "o1_sxs_epoll", "o1_sxs_query"] },
  { name: "o1_binder_ashmem_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_binder_ashmem_live.kotoba", exports: ["o1_bnd_init", "o1_bnd_proc_reg", "o1_bnd_service", "o1_bnd_tx", "o1_bnd_ashmem_create", "o1_bnd_ashmem_op", "o1_bnd_shm_rw", "o1_bnd_query"] },
  { name: "o1_selinux_keymint_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_selinux_keymint_live.kotoba", exports: ["o1_skm_init", "o1_skm_policy", "o1_skm_check", "o1_skm_transition", "o1_skm_key_gen", "o1_skm_key_op", "o1_skm_tamper_or_clock", "o1_skm_query"] },
  { name: "o1_vfs_proc_sys_dev_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_vfs_proc_sys_dev_live.kotoba", exports: ["o1_vfs_init", "o1_vfs_mount", "o1_vfs_resolve", "o1_vfs_open", "o1_vfs_read", "o1_vfs_write", "o1_vfs_close", "o1_vfs_query"] },
  { name: "o1_avb_rsa2048", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_avb_rsa2048.kotoba", exports: ["o1_avb_rsa2048_sha256_verify"] },
  { name: "o1_avb2_ab_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_avb2_ab_live.kotoba", exports: ["o1_avb_map_disk", "o1_avb_parse_disk", "o1_avb_verify_slot", "o1_avb_boot_select", "o1_avb_mark_slot", "o1_avb_query"] },
  { name: "o1_init_netstack_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_init_netstack_live.kotoba", exports: ["o1_ins_init", "o1_ins_svc_register", "o1_ins_svc_ctl", "o1_ins_prop_set", "o1_ins_net_policy", "o1_ins_sock_open", "o1_ins_sock_op", "o1_ins_query"] },
  { name: "o1_bionic_linker_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_bionic_linker_live.kotoba", exports: ["o1_bnk_init", "o1_bnk_ns_create", "o1_bnk_so_load", "o1_bnk_sym_op", "o1_bnk_reloc_apply", "o1_bnk_relro_seal", "o1_bnk_tls_op", "o1_bnk_query"] },
  { name: "o1_zygote_art_apk_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_zygote_art_apk_live.kotoba", exports: ["o1_zaa_init", "o1_zaa_zygote_preload", "o1_zaa_apk_install", "o1_zaa_apk_op", "o1_zaa_dex_load", "o1_zaa_zygote_fork", "o1_zaa_art_exec", "o1_zaa_proc_or_query"] },
  { name: "o1_treble_hal_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_treble_hal_live.kotoba", exports: ["o1_thl_init", "o1_thl_svc_register", "o1_thl_svc_ctl", "o1_thl_gfx_alloc", "o1_thl_conn_tx", "o1_thl_sp_tx", "o1_thl_policy", "o1_thl_query"] },
  { name: "o1_system_server_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_system_server_live.kotoba", exports: ["o1_sys_init", "o1_sys_pms_reg", "o1_sys_pms_perm", "o1_sys_ams_start", "o1_sys_ams_step", "o1_sys_wms_add", "o1_sys_wms_focus", "o1_sys_query"] },
  { name: "o1_webview_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_webview_live.kotoba", exports: ["o1_wvw_init", "o1_wvw_create", "o1_wvw_policy", "o1_wvw_navigate", "o1_wvw_storage", "o1_wvw_ipc_open", "o1_wvw_ipc_send", "o1_wvw_query"] },
  { name: "o1_awai_apps_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_awai_apps_live.kotoba", exports: ["o1_awa_init", "o1_awa_catalog", "o1_awa_register", "o1_awa_grant", "o1_awa_launch", "o1_awa_route", "o1_awa_ctl", "o1_awa_query"] },
  { name: "o1_ext_native_libs_live", relPath: "lib/kotoba.aiueos/os/aiueos/native/o1_ext_native_libs_live.kotoba", exports: ["o1_enl_init", "o1_enl_ndk_sym", "o1_enl_admit", "o1_enl_bind", "o1_enl_call", "o1_enl_fuel", "o1_enl_revoke", "o1_enl_query"] },
];
/** Fuel for the driver objects: the reset, DD and RX polls are bounded loops of up to 5,000,000 rounds. */
export const DRIVER_FUEL = 1073741824;
/** The MAC the QEMU NIC is given (-device e1000e,mac=...), and the user-mode gateway 10.0.2.2's MAC. */
export const DRIVER_NIC_MAC = "52:54:00:4b:4f:54";
export const DRIVER_PEER_MAC = "52:55:0a:00:02:02";
/** e1000e BAR0 size (128 KiB). */
export const DRIVER_BAR_LEN = 131072;
/** QEMU arguments that attach the NIC: user-mode network with restrict=on, so no frame leaves the host. */
export const DRIVER_QEMU_ARGS: readonly string[] = [
  "-device",
  `e1000e,netdev=n0,mac=${DRIVER_NIC_MAC}`,
  "-netdev",
  "user,id=n0,restrict=on",
];

/** A MAC as the driver answers it: six octets, the first in the low byte. */
export function macWord(mac: string): bigint {
  const octets = mac.split(":").map((h) => BigInt(Number.parseInt(h, 16)));
  if (octets.length !== 6) throw new Error(`bad MAC ${mac}`);
  return octets.reduceRight((acc, o) => (acc << 8n) | o, 0n);
}

export const DRIVER_STAGE: HarnessStage = {
  id: "drv",
  bit: 9,
  okLine: "AIUEOS_M3_E1000E_DRIVER_OK\n",
  failLine: "AIUEOS_M3_E1000E_DRIVER_FAIL\n",
  temps: [],
  checks: [],
};
/** Tags of the driver stage's checks, in order. */
export const DRIVER_CHECK_TAGS = [
  "drv.probe", "drv.pdlen", "drv.ram", "drv.cross", "drv.map", "drv.remap", "drv.mac", "drv.arp", "drv.link",
] as const;

function generateDriverSource(): string {
  const fn = partExportName(DRIVER_STAGE, 0);
  const tag = (t: string): string => stringLiteralWords(t).join(" ");
  const L = DRIVER_BAR_LEN;
  const okHead = "AIUEOS_M3_E1000E_DRIVER_OK mac=";
  const lines: string[] = [];
  lines.push(`(ns aiueos.m3-harness.drv-a`);
  lines.push(`  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`);
  lines.push(`  ;; Driver stage: probe, map, init and one ARP exchange through the C-free`);
  lines.push(`  ;; e1000e driver (native/o1_e1000e_driver.kotoba) on the QEMU 82574L.`);
  lines.push(`  (:export [${fn}]))`);
  lines.push("");
  lines.push(`(defn- extern-m3_put [ch] 0)`);
  lines.push(`(defn- extern-m3_emit_word [w] 0)`);
  lines.push(`(defn- extern-m3_emit_dec [v] 0)`);
  lines.push(`(defn- extern-m3_chk [t0 t1 got want] 0)`);
  lines.push(`(defn- extern-m3_mmio_pd [] 0)`);
  lines.push(`(defn- extern-o1_e1000e_probe [] 0)`);
  lines.push(`(defn- extern-o1_mmio_map_bar [pd pd-len bar size] 0)`);
  lines.push(`(defn- extern-o1_e1000e_init [bar bar-len] 0)`);
  lines.push(`(defn- extern-o1_e1000e_link [bar bar-len] 0)`);
  lines.push(`(defn- extern-o1_e1000e_arp [bar bar-len mac] 0)`);
  lines.push("");
  lines.push(`(defn- one-or [ok v] (if (= ok 1) 1 v))`);
  lines.push("");
  const n = DRIVER_CHECK_TAGS.length;
  const sumText = (t: string): string => {
    const calls = packWords(t).map((w) => `(extern-m3_emit_word ${w})`);
    return calls.length === 1 ? calls[0] : `(+ ${calls.join(" ")})`;
  };
  const binds = [
    `acc 0`,
    `pd (extern-m3_mmio_pd)`,
    `bar (extern-o1_e1000e_probe)`,
    `k0 (extern-m3_chk ${tag("drv.probe")} (one-or (if (> bar 0) 1 0) bar) 1)`,
    `k1 (extern-m3_chk ${tag("drv.pdlen")} (extern-o1_mmio_map_bar pd 2048 bar ${L}) -1113)`,
    `k2 (extern-m3_chk ${tag("drv.ram")} (extern-o1_mmio_map_bar pd 4096 1048576 ${L}) -1110)`,
    `k3 (extern-m3_chk ${tag("drv.cross")} (extern-o1_mmio_map_bar pd 4096 ${0xc01ff000} 8192) -1111)`,
    `slot (if (> bar 0) (extern-o1_mmio_map_bar pd 4096 bar ${L}) -1)`,
    `k4 (extern-m3_chk ${tag("drv.map")} (one-or (if (>= slot 0) 1 0) slot) 1)`,
    `k5 (extern-m3_chk ${tag("drv.remap")} (if (>= slot 0) (extern-o1_mmio_map_bar pd 4096 bar ${L}) -1) slot)`,
    `mac (if (>= slot 0) (extern-o1_e1000e_init bar ${L}) -1)`,
    `k6 (extern-m3_chk ${tag("drv.mac")} mac ${macWord(DRIVER_NIC_MAC)})`,
    `peer (if (> mac 0) (extern-o1_e1000e_arp bar ${L} mac) -1)`,
    `k7 (extern-m3_chk ${tag("drv.arp")} peer ${macWord(DRIVER_PEER_MAC)})`,
    `k8 (extern-m3_chk ${tag("drv.link")} (if (> mac 0) (extern-o1_e1000e_link bar ${L}) -1) 1)`,
    `ok (+ ${Array.from({ length: n }, (_, i) => `k${i}`).join(" ")})`,
    `res (+ acc ${n} (* ${FAIL_SCALE} (- ${n} ok)))`,
    `line (if (< res ${FAIL_SCALE}) (+ ${sumText(okHead)} (extern-m3_emit_dec mac) ${sumText(" peer=")} (extern-m3_emit_dec peer) (extern-m3_put 10)) ${sumText(DRIVER_STAGE.failLine)})`,
  ];
  lines.push(`(defn ${fn} [chain]`);
  lines.push(`  ;; chain: 0 from the caller. Every step after a refusal is skipped, and its check fails.`);
  lines.push(`  (let [${binds.join("\n        ")}]`);
  lines.push(`    res))`);
  lines.push("");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Kernel codegen stage (KOTOBA-1045, gap node os-x86-kernel-codegen): kernel
// code that uses what amu ADR 0421 (c8da87e3) added to the x86_64 kernel
// object route: :string literals passed through private functions and
// measured with string-length, and :f64 arithmetic. The values are fixed by
// the source (identity strings, TSC conversion), so the stage is a check list.
// The :f64 export o1_tsc_ns is called from this Kotoba stage through an
// extern-* typed :f64 (amu ADR 0424, 9d1d20f7: arguments in xmm0/xmm1, result
// in xmm0), with no assembly (owner decision B on item 1172, 2026-12-19).
// ---------------------------------------------------------------------------

/** The oldest Amu that compiles this stage: the :f64 extern call needs ADR 0424. Older roots refuse it (E7102). */
export const KCG_AMU_PIN = {
  revision: "9d1d20f7b7e8d30ffe292269bdb55ccf08569d9e",
  macosRootSha256: "ff9fab1bc2cfcdfb6e289ed75adff48f61aae6cc38b4f74f067bb1870d2cac85",
} as const;

export const KCG_STAGE: HarnessStage = {
  id: "kcg",
  bit: 10,
  okLine: "AIUEOS_M3_KERNEL_CODEGEN_OK\n",
  failLine: "AIUEOS_M3_KERNEL_CODEGEN_FAIL\n",
  temps: [],
  checks: [],
};
/** f64 bit patterns the TSC checks expect: 1e6 ns (3.5M ticks at 3.5 GHz) and 3.5 ns (7 ticks at 2 GHz). */
export function f64Bits(x: number): bigint {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(x);
  return b.readBigInt64LE();
}
/** [tag, got expression, want]: tags are at most 16 bytes (two packed words). */
export const KCG_CHECKS: ReadonlyArray<readonly [string, string, bigint]> = [
  ["kcg.release", "(extern-o1_kcg_ident_len 0)", 9n], // "AIUEOS-O1"
  ["kcg.target", "(extern-o1_kcg_ident_len 1)", 23n], // "x86_64-aiueos-kernel-v1"
  ["kcg.board.utf8", "(extern-o1_kcg_ident_len 2)", 13n], // "7735HS/" + two 3-byte UTF-8 characters
  ["kcg.sel.refuse", "(extern-o1_kcg_ident_len 3)", -1201n],
  ["kcg.sel.neg", "(extern-o1_kcg_ident_len -1)", -1201n],
  ["kcg.tsc.3p5ghz", "(extern-o1_tsc_ns_bits 3500000 3500000)", f64Bits(1e6)],
  ["kcg.tsc.frac", "(extern-o1_tsc_ns_bits 7 2000000)", f64Bits(3.5)],
  // System V :f64 call of the export (xmm0 = ticks, xmm1 = kHz, result xmm0).
  ["kcg.f64x.3p5ghz", `(tsc-xmm ${f64Bits(3.5e6)} ${f64Bits(3.5e6)})`, f64Bits(1e6)],
  // Swapped operands give 2e9/7 ns, so this catches xmm0/xmm1 crossed.
  ["kcg.f64x.order", `(tsc-xmm ${f64Bits(7)} ${f64Bits(2e6)})`, f64Bits(3.5)],
];
export const KCG_CHECK_TAGS = KCG_CHECKS.map(([t]) => t);

function generateKcgSource(): string {
  const fn = partExportName(KCG_STAGE, 0);
  const tag = (t: string): string => stringLiteralWords(t).join(" ");
  const n = KCG_CHECKS.length;
  const lines: string[] = [];
  lines.push(`(ns aiueos.m3-harness.kcg-a`);
  lines.push(`  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`);
  lines.push(`  ;; Kernel codegen stage: :string and :f64 kernel code from`);
  lines.push(`  ;; native/o1_kernel_codegen.kotoba (amu ADR 0421) on the boot path;`);
  lines.push(`  ;; o1_tsc_ns is called as an :f64 extern (amu ADR 0424).`);
  lines.push(`  (:export [${fn}]))`);
  lines.push("");
  lines.push(`(defn- extern-m3_emit_word [w] 0)`);
  lines.push(`(defn- extern-m3_chk [t0 t1 got want] 0)`);
  lines.push(`(defn- extern-o1_kcg_ident_len [sel] 0)`);
  lines.push(`(defn- extern-o1_tsc_ns_bits [ticks khz] 0)`);
  lines.push(`(defn- extern-o1_tsc_ns [ticks :f64 khz :f64] :f64 0.0)`);
  lines.push("");
  lines.push(`(defn- tsc-xmm [t :i64 k :i64] :i64`);
  lines.push(`  ;; f64 bit patterns in and out; the call itself passes and returns :f64 (amu ADR 0424).`);
  lines.push(`  (f64-to-bits (extern-o1_tsc_ns (f64-from-bits t) (f64-from-bits k))))`);
  lines.push("");
  const kcgOkSum = packWords(KCG_STAGE.okLine).map((w) => `(extern-m3_emit_word ${w})`);
  const kcgFailSum = packWords(KCG_STAGE.failLine).map((w) => `(extern-m3_emit_word ${w})`);
  const binds = [`acc 0`, ...KCG_CHECKS.map(([t, got, want], i) => `k${i} (extern-m3_chk ${tag(t)} ${got} ${want})`)];
  binds.push(`ok (+ ${Array.from({ length: n }, (_, i) => `k${i}`).join(" ")})`);
  binds.push(`res (+ acc ${n} (* ${FAIL_SCALE} (- ${n} ok)))`);
  binds.push(`line (if (< res ${FAIL_SCALE}) (+ ${kcgOkSum.join(" ")}) (+ ${kcgFailSum.join(" ")}))`);
  lines.push(`(defn ${fn} [chain]`);
  lines.push(`  ;; chain: 0 from the caller.`);
  lines.push(`  (let [${binds.join("\n        ")}]`);
  lines.push(`    res))`);
  lines.push("");
  return lines.join("\n");
}

export const BOOT_LINE = "AIUEOS_M3_7735HS_BOOT hw_wx=4k_wp_nxe objects=17 exports=133\n";
export const PASS_PREFIX = "AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=";
export const FAIL_PREFIX = "AIUEOS_M3_7735HS_FAIL checks=";
export const MISMATCH_PREFIX = "AIUEOS_M3_MISMATCH ";

// ---------------------------------------------------------------------------
// Kotoba emission
// ---------------------------------------------------------------------------

/** 8-byte little-endian words of an ASCII string; emit-word prints until a zero byte. */
export function packWords(text: string): bigint[] {
  const bytes = [...Buffer.from(text, "latin1")];
  for (const b of bytes) {
    if (b === 0 || b > 0x7e && b !== 0x0a) throw new Error(`non-printable byte ${b} in '${text}'`);
  }
  const words: bigint[] = [];
  for (let i = 0; i < bytes.length; i += 8) {
    let w = 0n;
    for (let j = Math.min(i + 8, bytes.length) - 1; j >= i; j--) w = (w << 8n) | BigInt(bytes[j]);
    words.push(w);
  }
  return words;
}

/** `(+ a b ...)` over the emit-word calls of a text, or the one call alone. */
export function emitSum(text: string): string {
  const calls = packWords(text).map((w) => `(emit-word ${w})`);
  return calls.length === 1 ? calls[0] : `(+ ${calls.join(" ")})`;
}

/** Same using the shared m3_harness_io object's extern-m3_emit_word. */
function extEmitSum(text: string): string {
  const calls = packWords(text).map((w) => `(extern-m3_emit_word ${w})`);
  return calls.length === 1 ? calls[0] : `(+ ${calls.join(" ")})`;
}

export const AVB_STAGE: HarnessStage = {
  id: "avb",
  bit: 17,
  okLine: "AIUEOS_M3_AVB2_AB_OK\n",
  failLine: "AIUEOS_M3_AVB2_AB_FAIL\n",
  temps: [],
  checks: [],
};
export const AVB_CHECK_TAGS = [
  "avb.pdlen", "avb.ram", "avb.align", "avb.size", "avb.map", "avb.remap", "avb.clash",
  "avb.disk", "avb.slot_a", "avb.slot_b", "avb.untrusted", "avb.rb_refuse", "avb.rb_admit_b",
  "avb.boot_a", "avb.fb_rb", "avb.reparse", "avb.fb_sig", "avb.q_fb", "avb.mark_ok",
  "avb.both_fail", "avb.q_crc",
] as const;

function generateIoSource(): string {
  const [m0, m1, m2] = packWords(MISMATCH_PREFIX);
  const [g] = packWords(" got=");
  const [w] = packWords(" want=");
  return [
    `(ns aiueos.m3-harness.io`,
    `  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`,
    `  ;; Shared COM1 formatting and check reporter (reclaims ~49 KiB across stages).`,
    `  (:export [m3_put m3_emit_word m3_emit_dec m3_chk]))`,
    ``,
    `(defn- extern-m3_com1_put [ch] 0)`,
    ``,
    PUT_FN,
    ``,
    EMIT_FNS,
    ``,
    `(defn m3_put [ch] (put ch))`,
    `(defn m3_emit_word [w] (emit-word w))`,
    `(defn m3_emit_dec [v] (emit-dec v))`,
    `(defn m3_chk [t0 t1 got want]`,
    `  (if (= got want)`,
    `    1`,
    `    (let [a (emit-word ${m0})`,
    `          b (emit-word ${m1})`,
    `          c (emit-word ${m2})`,
    `          d (emit-word t0)`,
    `          e (emit-word t1)`,
    `          f (emit-word ${g})`,
    `          g (emit-dec got)`,
    `          h (emit-word ${w})`,
    `          i (emit-dec want)`,
    `          j (put 10)]`,
    `      0)))`,
    ``,
  ].join("\n");
}

function generateAvbSource(): string {
  const fn = partExportName(AVB_STAGE, 0);
  const tag = (t: string): string => stringLiteralWords(t).join(" ");
  const n = AVB_CHECK_TAGS.length;
  const va = 3229614080; // 0xC0800000 (PD_MMIO[4])
  const phys = 16777216; // 0x01000000
  const dlen = 53248;
  const lines: string[] = [
    `(ns aiueos.m3-harness.avb-a`,
    `  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`,
    `  ;; AVB 2.0 verified-boot & A/B slot recovery stage (stage bit 17).`,
    `  (:export [${fn}]))`,
    ``,
    `(defn- extern-m3_emit_word [w] 0)`,
    `(defn- extern-m3_chk [t0 t1 got want] 0)`,
    `(defn- extern-m3_mmio_pd [] 0)`,
    `(defn- extern-o1_avb_map_disk [pd pd-len phys-addr size] 0)`,
    `(defn- extern-o1_avb_parse_disk [disk disk-len] 0)`,
    `(defn- extern-o1_avb_verify_slot [disk disk-len slot-id floor] 0)`,
    `(defn- extern-o1_avb_boot_select [disk disk-len floor force-a-untrusted] 0)`,
    `(defn- extern-o1_avb_mark_slot [slot-id op] 0)`,
    `(defn- extern-o1_avb_query [sel] 0)`,
    ``,
    `(defn ${fn} [chain]`,
    `  (let [acc 0`,
    `        pd (extern-m3_mmio_pd)`,
    `        k0 (extern-m3_chk ${tag("avb.pdlen")} (extern-o1_avb_map_disk pd 2048 ${phys} ${dlen}) -1413)`,
    `        k1 (extern-m3_chk ${tag("avb.ram")} (extern-o1_avb_map_disk pd 4096 1048576 ${dlen}) -1410)`,
    `        k2 (extern-m3_chk ${tag("avb.align")} (extern-o1_avb_map_disk pd 4096 ${phys + 4096} ${dlen}) -1410)`,
    `        k3 (extern-m3_chk ${tag("avb.size")} (extern-o1_avb_map_disk pd 4096 ${phys} 4194304) -1411)`,
    `        disk (extern-o1_avb_map_disk pd 4096 ${phys} ${dlen})`,
    `        k4 (extern-m3_chk ${tag("avb.map")} disk ${va})`,
    `        k5 (extern-m3_chk ${tag("avb.remap")} (if (= disk ${va}) (extern-o1_avb_map_disk pd 4096 ${phys} ${dlen}) -1) ${va})`,
    `        k6 (extern-m3_chk ${tag("avb.clash")} (if (= disk ${va}) (extern-o1_avb_map_disk pd 4096 ${phys + 2097152} ${dlen}) -1) -1412)`,
    `        p0 (if (= disk ${va}) (extern-o1_avb_parse_disk disk ${dlen}) -1)`,
    `        k7 (extern-m3_chk ${tag("avb.disk")} p0 6)`,
    `        k8 (extern-m3_chk ${tag("avb.slot_a")} (if (= p0 6) (extern-o1_avb_verify_slot disk ${dlen} 0 0) -1) 2)`,
    `        k9 (extern-m3_chk ${tag("avb.slot_b")} (if (= p0 6) (extern-o1_avb_verify_slot disk ${dlen} 1 0) -1) 3)`,
    `        k10 (extern-m3_chk ${tag("avb.untrusted")} (if (= p0 6) (extern-o1_avb_verify_slot disk ${dlen} 2 0) -1) -1438)`,
    `        k11 (extern-m3_chk ${tag("avb.rb_refuse")} (if (= p0 6) (extern-o1_avb_verify_slot disk ${dlen} 0 3) -1) -1435)`,
    `        k12 (extern-m3_chk ${tag("avb.rb_admit_b")} (if (= p0 6) (extern-o1_avb_verify_slot disk ${dlen} 1 3) -1) 3)`,
    `        k13 (extern-m3_chk ${tag("avb.boot_a")} (if (= p0 6) (extern-o1_avb_boot_select disk ${dlen} 2 0) -1) 512)`,
    `        k14 (extern-m3_chk ${tag("avb.fb_rb")} (if (= p0 6) (extern-o1_avb_boot_select disk ${dlen} 3 0) -1) 66305)`,
    `        p2 (if (= disk ${va}) (extern-o1_avb_parse_disk disk ${dlen}) -1)`,
    `        k15 (extern-m3_chk ${tag("avb.reparse")} p2 6)`,
    `        k16 (extern-m3_chk ${tag("avb.fb_sig")} (if (= p2 6) (extern-o1_avb_boot_select disk ${dlen} 2 1) -1) 66305)`,
    `        k17 (extern-m3_chk ${tag("avb.q_fb")} (if (= p2 6) (extern-o1_avb_query 1) -1) 1)`,
    `        k18 (extern-m3_chk ${tag("avb.mark_ok")} (if (= p2 6) (extern-o1_avb_mark_slot 1 1) -1) 398)`,
    `        k19 (extern-m3_chk ${tag("avb.both_fail")} (if (= p2 6) (extern-o1_avb_boot_select disk ${dlen} 4 0) -1) -1450)`,
    `        k20 (extern-m3_chk ${tag("avb.q_crc")} (if (= p2 6) (extern-o1_avb_query 5) -1) 1)`,
    `        ok (+ ${Array.from({ length: n }, (_, i) => `k${i}`).join(" ")})`,
    `        res (+ acc ${n} (* ${FAIL_SCALE} (- ${n} ok)))`,
    `        line (if (< res ${FAIL_SCALE}) ${extEmitSum(AVB_STAGE.okLine)} ${extEmitSum(AVB_STAGE.failLine)})]`,
    `    res))`,
    ``,
  ];
  return lines.join("\n");
}

function emitText(text: string, prefix: string): string[] {
  return packWords(text).map((w, i) => `${prefix}${i} (emit-word ${w})`);
}

export const PUT_FN = `(defn- put [ch]
  ;; COM1 byte, with the C harness's LF -> CR LF rendering.
  (if (= ch 10)
    (+ (extern-m3_com1_put 13) (extern-m3_com1_put 10))
    (extern-m3_com1_put ch)))`;

export const EMIT_FNS = `(defn- emit-word [w]
  ;; Bytes of a packed little-endian text word, low byte first, up to a zero byte.
  (if (= w 0)
    0
    (let [a (put (bit-and w 255))]
      (emit-word (quot w 256)))))

(defn- emit-pos [m]
  (if (< m 10)
    (put (+ 48 m))
    (let [a (emit-pos (quot m 10))]
      (put (+ 48 (rem m 10))))))

(defn- emit-neg [n]
  ;; Digits of a negative value without negating it, so the i64 minimum prints too.
  (if (> n -10)
    (put (- 48 n))
    (let [a (emit-neg (quot n 10))]
      (put (- 48 (rem n 10))))))

(defn- emit-dec [v]
  (if (< v 0)
    (let [a (put 45)]
      (emit-neg v))
    (emit-pos v)))`;

const ASR_FN = `(defn- asr [x d]
  ;; Arithmetic shift right by log2(d): floor division, as C's >> on int64_t.
  (if (< x 0)
    (- (quot (+ x 1) d) 1)
    (quot x d)))`;

function chkFn(): string {
  const [m0, m1, m2] = packWords(MISMATCH_PREFIX);
  const [g] = packWords(" got=");
  const [w] = packWords(" want=");
  return `(defn- chk [t0 t1 got want]
  ;; 1 when got = want; otherwise prints the C harness's mismatch line and returns 0.
  (if (= got want)
    1
    (let [a (emit-word ${m0})
          b (emit-word ${m1})
          c (emit-word ${m2})
          d (emit-word t0)
          e (emit-word t1)
          f (emit-word ${g})
          g (emit-dec got)
          h (emit-word ${w})
          i (emit-dec want)
          j (put 10)]
      0)))`;
}

const EXPORT_CALL_RE = /\((dex-result-void\?|[a-z0-9_]+(?:-[a-z0-9_]+)*)(?=[\s)])/g;

function exportsIn(expr: string): string[] {
  const out: string[] = [];
  for (const m of expr.matchAll(EXPORT_CALL_RE)) {
    if (DRIVEN_EXPORTS.includes(m[1]) && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

function tempsIn(expr: string, temps: ReadonlyArray<[string, string]>): string[] {
  return temps.filter(([n]) => new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(expr)).map(([n]) => n);
}

/** The temporaries an expression needs, transitively, in declaration order. */
function closure(expr: string, temps: ReadonlyArray<[string, string]>): string[] {
  const need = new Set<string>();
  const visit = (e: string): void => {
    for (const n of tempsIn(e, temps)) {
      if (!need.has(n)) {
        need.add(n);
        visit(temps.find(([t]) => t === n)![1]);
      }
    }
  };
  visit(expr);
  return temps.map(([n]) => n).filter((n) => need.has(n));
}

function rewriteCalls(expr: string): string {
  return expr.replace(EXPORT_CALL_RE, (all, name: string) =>
    DRIVEN_EXPORTS.includes(name) ? `(extern-${externAlias(name)}` : all,
  );
}

interface Part {
  stage: HarnessStage;
  index: number;
  checks: HarnessCheck[];
  temps: string[];
  exports: string[];
}

function checkNeeds(stage: HarnessStage, chk: HarnessCheck): { temps: string[]; exports: string[] } {
  const text = `${chk.got} ${chk.want}`;
  const temps = closure(text, stage.temps);
  const exports = exportsIn(text);
  for (const t of temps) {
    for (const e of exportsIn(stage.temps.find(([n]) => n === t)![1])) if (!exports.includes(e)) exports.push(e);
  }
  return { temps, exports };
}

/** Greedy split of a stage into parts that each fit the extern ceiling. */
export function splitStage(stage: HarnessStage): Part[] {
  const parts: Part[] = [];
  let cur: Part = { stage, index: 0, checks: [], temps: [], exports: [] };
  const budget = (p: Part): number => MAX_EXTERNS_PER_OBJECT - 2 /* m3_emit_word, m3_chk */ - (p.index > 0 ? 1 : 0);
  for (const chk of stage.checks) {
    const need = checkNeeds(stage, chk);
    const merged = [...cur.exports, ...need.exports.filter((e) => !cur.exports.includes(e))];
    if (cur.checks.length > 0 && merged.length > budget(cur)) {
      parts.push(cur);
      cur = { stage, index: cur.index + 1, checks: [], temps: [], exports: [] };
    }
    cur.checks.push(chk);
    for (const t of need.temps) if (!cur.temps.includes(t)) cur.temps.push(t);
    for (const e of need.exports) if (!cur.exports.includes(e)) cur.exports.push(e);
    if (cur.exports.length > budget(cur)) throw new Error(`check ${chk.tag} alone exceeds the extern ceiling`);
  }
  parts.push(cur);
  return parts;
}

export function partExportName(stage: HarnessStage, index: number): string {
  return `m3_part_${stage.id}_${String.fromCharCode(97 + index)}`;
}

/** Result word of a part chain: checks + 4096 * fails (fails < 4096). */
export const FAIL_SCALE = 4096;

function stringLiteralWords(tag: string): [string, string] {
  const words = packWords(tag);
  if (words.length > 2) throw new Error(`tag '${tag}' longer than 16 bytes`);
  return [String(words[0] ?? 0n), String(words[1] ?? 0n)];
}

function generatePartSource(part: Part, isLast: boolean): string {
  const { stage } = part;
  const fn = partExportName(stage, part.index);
  const ns = `aiueos.m3-harness.${stage.id}-${String.fromCharCode(97 + part.index)}`;
  const prev = part.index > 0 ? partExportName(stage, part.index - 1) : null;
  const body = part.checks.map((ch) => `${ch.got} ${ch.want}`).join(" ");
  const tempBody = part.temps.map((n) => stage.temps.find(([t]) => t === n)![1]).join(" ");
  const needsAsr = /\(asr /.test(body) || /\(asr /.test(tempBody);

  const lines: string[] = [];
  lines.push(`(ns ${ns}`);
  lines.push(`  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`);
  lines.push(`  ;; Stage ${stage.id}, part ${part.index + 1}: ${part.checks.length} checks of the former m3_harness.c.`);
  lines.push(`  (:export [${fn}]))`);
  lines.push("");
  lines.push(`(defn- extern-m3_emit_word [w] 0)`);
  lines.push(`(defn- extern-m3_chk [t0 t1 got want] 0)`);
  if (prev) lines.push(`(defn- extern-${prev} [acc] 0)`);
  for (const e of part.exports) {
    const arity = EXPORT_ARITY[e];
    if (arity === undefined) throw new Error(`no arity for ${e}`);
    const params = Array.from({ length: arity }, (_, i) => `p${i}`).join(" ");
    lines.push(`(defn- extern-${externAlias(e)} [${params}] 0)`);
  }
  if (needsAsr) {
    lines.push("");
    lines.push(ASR_FN);
  }
  lines.push("");

  const n = part.checks.length;
  const groups = [...new Set(part.checks.map((ch) => ch.group).filter((g): g is string => !!g))];
  const binds: string[] = [];
  binds.push(prev ? `acc (extern-${prev} 0)` : `acc 0`);
  for (const t of part.temps) binds.push(`${t} ${rewriteCalls(stage.temps.find(([n]) => n === t)![1])}`);
  part.checks.forEach((ch, i) => {
    const [t0, t1] = stringLiteralWords(ch.tag);
    binds.push(`k${i} (extern-m3_chk ${t0} ${t1} ${rewriteCalls(ch.got)} ${rewriteCalls(ch.want)})`);
  });
  for (const g of groups) {
    const idx = part.checks.map((ch, i) => (ch.group === g ? i : -1)).filter((i) => i >= 0);
    const line = stage.groupFailLines?.[g];
    if (!line) throw new Error(`group ${g} has no fail line`);
    binds.push(`g-${g} (if (= (+ ${idx.map((i) => `k${i}`).join(" ")}) ${idx.length}) 0 ${extEmitSum(line)})`);
  }
  binds.push(n === 1 ? `ok k0` : `ok (+ ${part.checks.map((_, i) => `k${i}`).join(" ")})`);
  binds.push(`res (+ acc ${n} (* ${FAIL_SCALE} (- ${n} ok)))`);
  if (isLast) {
    binds.push(`line (if (< res ${FAIL_SCALE}) ${extEmitSum(stage.okLine)} ${extEmitSum(stage.failLine)})`);
  }

  lines.push(`(defn ${fn} [chain]`);
  lines.push(`  ;; chain: 0 from the caller; earlier parts of this stage are reached through the extern.`);
  lines.push(`  (let [${binds.join("\n        ")}]`);
  lines.push(`    res))`);
  lines.push("");
  return lines.join("\n");
}

/** Count non-blank, non-comment lines of an assembly source (block, `#` and `//` comments removed). */
export function countAsmCodeLines(src: string): number {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""));
  return noBlock
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|\s)#.*$/, "").replace(/\/\/.*$/, "").trim())
    .filter((l) => l.length > 0).length;
}

function generateChainSource(chainedParts: Array<{ stage: HarnessStage; fn: string }>): string {
  const lines: string[] = [];
  lines.push(`(ns aiueos.m3-harness.chain-a`);
  lines.push(`  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`);
  lines.push(`  ;; Chain shim: runs the stages main cannot call directly (extern ceiling) and`);
  lines.push(`  ;; aggregates checks + 4096*fails + 16777216*stage-mask without 64-bit overflow.`);
  lines.push(`  (:export [m3_part_chain_a]))`);
  lines.push("");
  for (const { fn } of chainedParts) lines.push(`(defn- extern-${fn} [acc] 0)`);
  lines.push("");
  lines.push(`(defn- stage-ok [res] (if (< res ${FAIL_SCALE}) 1 0))`);
  lines.push(`(defn- stage-checks [res] (rem res ${FAIL_SCALE}))`);
  lines.push(`(defn- stage-fails [res] (quot res ${FAIL_SCALE}))`);
  lines.push("");
  const binds = chainedParts.map(({ fn }, j) => `r${j} (extern-${fn} 0)`);
  const checksExpr = chainedParts.map((_, j) => `(stage-checks r${j})`).join(" ");
  const failsExpr = chainedParts.map((_, j) => `(stage-fails r${j})`).join(" ");
  const smExpr = chainedParts.map(({ stage }, j) => `(* ${2 ** stage.bit} (stage-ok r${j}))`).join(" ");
  binds.push(`checks ${chainedParts.length === 1 ? checksExpr : `(+ ${checksExpr})`}`);
  binds.push(`fails ${chainedParts.length === 1 ? failsExpr : `(+ ${failsExpr})`}`);
  binds.push(`sm ${chainedParts.length === 1 ? smExpr : `(+ ${smExpr})`}`);
  binds.push(`pack (+ checks (* fails ${FAIL_SCALE}) (* sm 16777216))`);
  lines.push(`(defn m3_part_chain_a [chain]`);
  lines.push(`  (let [${binds.join("\n        ")}]`);
  lines.push(`    pack))`);
  lines.push("");
  return lines.join("\n");
}

function generateMainSource(lastParts: Array<{ stage: HarnessStage; fn: string }>, entryAsmCodeLines: number): string {
  const lines: string[] = [];
  lines.push(`(ns aiueos.m3-harness.main`);
  lines.push(`  ;; GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.`);
  lines.push(`  ;; Boot sequence of the former m3_harness.c: COM1 setup, IDT, the eleven stages,`);
  lines.push(`  ;; the o1-oac-stage-verdict exit decision, and the CPU exception report.`);
  lines.push(`  (:export [aiueos_m3_harness_main aiueos_m3_report_exception]))`);
  lines.push("");
  lines.push(`(defn- extern-m3_com1_put [ch] 0)`);
  lines.push(`(defn- extern-m3_com1_out [offset value] 0)`);
  lines.push(`(defn- extern-m3_idt_init [] 0)`);
  lines.push(`(defn- extern-m3_qexit [code] 0)`);
  lines.push(`(defn- extern-${externAlias("o1-oac-stage-verdict")} [p0 p1 p2 p3 p4] 0)`);
  // Extern ceiling is 16 per object (amu E7102 detail 17+). Main needs 5 asm/verdict
  // externs plus one per stage; with 12 stages that is 17, so the last two stages run
  // through a chain shim (m3_harness_chain_a) that calls them and packs their results.
  const directParts = lastParts.slice(0, Math.max(0, MAX_EXTERNS_PER_OBJECT - 5 - 1));
  const chainedParts = lastParts.slice(directParts.length);
  for (const { fn } of directParts) lines.push(`(defn- extern-${fn} [acc] 0)`);
  if (chainedParts.length > 0) lines.push(`(defn- extern-m3_part_chain_a [acc] 0)`);
  lines.push("");
  lines.push(PUT_FN);
  lines.push("");
  lines.push(EMIT_FNS);
  lines.push("");
  lines.push(`(defn- stage-ok [res] (if (< res ${FAIL_SCALE}) 1 0))`);
  lines.push(`(defn- stage-checks [res] (rem res ${FAIL_SCALE}))`);
  lines.push(`(defn- stage-fails [res] (quot res ${FAIL_SCALE}))`);
  lines.push("");
  const binds: string[] = [];
  // 115200 8N1 with FIFO, the same seven writes in the same order as the C harness.
  for (const [i, [off, val]] of [[1, 0], [3, 0x80], [0, 1], [1, 0], [3, 3], [2, 0xc7], [4, 0x0b]].entries()) {
    binds.push(`u${i} (extern-m3_com1_out ${off} ${val})`);
  }
  binds.push(`idt (extern-m3_idt_init)`);
  binds.push(...emitText(BOOT_LINE, "boot"));
  directParts.forEach(({ fn }, i) => binds.push(`r${i} (extern-${fn} 0)`));
  if (chainedParts.length > 0) {
    // Chain result word: bits 0..11 = checks, bits 12..23 = fails, bits 24+ = stage mask.
    // Avoids signed 64-bit overflow regardless of how many stages are chained (up to bit 38).
    binds.push(`chain (extern-m3_part_chain_a 0)`);
  }
  const directMaskTerms = directParts.map(({ stage }, i) => `(* ${2 ** stage.bit} (stage-ok r${i}))`);
  if (chainedParts.length > 0) directMaskTerms.push(`(quot chain 16777216)`);
  const required = lastParts.reduce((acc, { stage }) => acc + 2 ** stage.bit, 0);
  binds.push(`sm (+ ${directMaskTerms.join(" ")})`);
  const directFailTerms = directParts.map((_, i) => `(stage-fails r${i})`);
  if (chainedParts.length > 0) directFailTerms.push(`(rem (quot chain ${FAIL_SCALE}) ${FAIL_SCALE})`);
  binds.push(`fails (+ ${directFailTerms.join(" ")})`);
  const directCheckTerms = directParts.map((_, i) => `(stage-checks r${i})`);
  if (chainedParts.length > 0) directCheckTerms.push(`(rem chain ${FAIL_SCALE})`);
  binds.push(`checks (+ ${directCheckTerms.join(" ")})`);
  binds.push(
    `code (extern-${externAlias("o1-oac-stage-verdict")} sm ${required} fails ${entryAsmCodeLines} ${MAX_ENTRY_ASM_CODE_LINES})`,
  );
  binds.push(`verdict (if (= code 42) ${emitSum(PASS_PREFIX)} ${emitSum(FAIL_PREFIX)})`);
  binds.push(`count (emit-dec checks)`);
  binds.push(`eol (put 10)`);
  lines.push(`(defn aiueos_m3_harness_main []`);
  lines.push(`  ;; entry-asm-code-lines = ${entryAsmCodeLines}: the non-Kotoba glue measured in m3_entry.S,`);
  lines.push(`  ;; checked by o1-oac-stage-verdict against the ${MAX_ENTRY_ASM_CODE_LINES}-line ceiling.`);
  lines.push(`  (let [${binds.join("\n        ")}]`);
  lines.push(`    (extern-m3_qexit code)))`);
  lines.push("");
  const exc = packWords("AIUEOS_M3_EXCEPTION vec=").map((w, i) => `e${i} (emit-word ${w})`);
  const tail = packWords("\nAIUEOS_M3_7735HS_FAIL\n").map((w, i) => `f${i} (emit-word ${w})`);
  lines.push(`(defn aiueos_m3_report_exception [vec err rip cr2]`);
  lines.push(`  ;; Called by m3_entry.S's exception stubs; prints the vector and exits with 0x2c.`);
  lines.push(`  (let [${[...exc, "v (emit-dec vec)", ...tail].join("\n        ")}]`);
  lines.push(`    (extern-m3_qexit 44)))`);
  lines.push("");
  return lines.join("\n");
}

/** Parameter count of every driven export, read from the module sources. */
export const EXPORT_ARITY: Record<string, number> = {};

function loadArities(repoRoot: string, modules: ReadonlyArray<{ relPath: string; exports: readonly string[] }>): void {
  for (const mod of modules) {
    const src = readFileSync(join(repoRoot, mod.relPath), "utf8");
    for (const e of mod.exports) {
      const esc = e.replace(/[?]/g, "\\?");
      const m = src.match(new RegExp(`\\(defn\\s+${esc}\\s+\\[([^\\]]*)\\]`));
      if (!m) throw new Error(`${mod.relPath}: cannot find (defn ${e} [...])`);
      const params = m[1].split(/\s+/).filter((t) => t && !t.startsWith(":"));
      EXPORT_ARITY[e] = params.length;
    }
  }
}

export interface GeneratedHarness {
  /** file name (relative to the harness dir) -> source */
  sources: Array<{ name: string; file: string; source: string; exports: string[] }>;
  aliasLd: string;
  entryAsmCodeLines: number;
}

export function generateHarness(opts: {
  repoRoot: string;
  linkDir: string;
  modules: ReadonlyArray<{ relPath: string; exports: readonly string[] }>;
}): GeneratedHarness {
  const all = [...opts.modules.flatMap((m) => [...m.exports]), ...DRIVER_SOURCES.flatMap((m) => [...m.exports])];
  // DRIVER_SOURCES rides the same compile/link list but is not part of M3_MODULES:
  // the e1000e and kernel-codegen exports are driven by template stages, not check lists,
  // so only the M3_MODULES prefix must match DRIVEN_EXPORTS order; the tail (driver objects)
  // is appended in DRIVER_SOURCES order. PMW exports live here too (os-cfree-pmm-vmm).
  if (JSON.stringify(all) !== JSON.stringify(DRIVEN_EXPORTS)) {
    throw new Error("DRIVEN_EXPORTS diverges from M3_MODULES + DRIVER_SOURCES exports");
  }
  loadArities(opts.repoRoot, [...opts.modules, ...DRIVER_SOURCES]);
  const used = new Set<string>();
  for (const st of HARNESS_STAGES) {
    for (const ch of st.checks) exportsIn(`${ch.got} ${ch.want}`).forEach((e) => used.add(e));
    for (const [, e] of st.temps) exportsIn(e).forEach((x) => used.add(x));
  }
  used.add("o1-oac-stage-verdict");
  const templated = new Set(DRIVER_SOURCES.flatMap((m) => [...m.exports]));
  const missing = DRIVEN_EXPORTS.filter((e) => !used.has(e) && !templated.has(e));
  if (missing.length) throw new Error(`harness does not drive: ${missing.join(", ")}`);

  const entryAsmCodeLines = countAsmCodeLines(readFileSync(join(opts.linkDir, ENTRY_ASM_NAME), "utf8"));
  const sources: GeneratedHarness["sources"] = [];
  const lastParts: Array<{ stage: HarnessStage; fn: string }> = [];
  sources.push({
    name: "m3_harness_io",
    file: "m3_harness_io.kotoba",
    source: generateIoSource(),
    exports: ["m3_put", "m3_emit_word", "m3_emit_dec", "m3_chk"],
  });
  for (const st of HARNESS_STAGES) {
    const parts = splitStage(st);
    parts.forEach((p, i) => {
      const fn = partExportName(st, p.index);
      const name = `m3_harness_${st.id}_${String.fromCharCode(97 + p.index)}`;
      sources.push({ name, file: `${name}.kotoba`, source: generatePartSource(p, i === parts.length - 1), exports: [fn] });
      if (i === parts.length - 1) lastParts.push({ stage: st, fn });
    });
  }
  sources.push({
    name: "m3_harness_drv_a",
    file: "m3_harness_drv_a.kotoba",
    source: generateDriverSource(),
    exports: [partExportName(DRIVER_STAGE, 0)],
  });
  lastParts.push({ stage: DRIVER_STAGE, fn: partExportName(DRIVER_STAGE, 0) });
  sources.push({
    name: "m3_harness_kcg_a",
    file: "m3_harness_kcg_a.kotoba",
    source: generateKcgSource(),
    exports: [partExportName(KCG_STAGE, 0)],
  });
  lastParts.push({ stage: KCG_STAGE, fn: partExportName(KCG_STAGE, 0) });
  sources.push({
    name: "m3_harness_avb_a",
    file: "m3_harness_avb_a.kotoba",
    source: generateAvbSource(),
    exports: [partExportName(AVB_STAGE, 0)],
  });
  lastParts.push({ stage: AVB_STAGE, fn: partExportName(AVB_STAGE, 0) });
  sources.push({
    name: "m3_harness_chain_a",
    file: "m3_harness_chain_a.kotoba",
    source: generateChainSource(lastParts.slice(Math.max(0, MAX_EXTERNS_PER_OBJECT - 5 - 1))),
    exports: ["m3_part_chain_a"],
  });
  sources.push({
    name: "m3_harness_main",
    file: "m3_harness_main.kotoba",
    source: generateMainSource(lastParts, entryAsmCodeLines),
    exports: ["aiueos_m3_harness_main", "aiueos_m3_report_exception"],
  });

  const aliasLines = [
    "/* GENERATED by m3-harness-kotoba.mts (KOTOBA-1045). Do not edit by hand.",
    " * Underscore aliases for the hyphenated Kotoba exports: the Amu object route",
    " * admits extern names matching [a-z_][a-z0-9_]* only. */",
    ...DRIVEN_EXPORTS.map((e) => `${externAlias(e)} = "${e}";`),
    "",
  ];
  return { sources, aliasLd: aliasLines.join("\n"), entryAsmCodeLines };
}

// ---------------------------------------------------------------------------
// Committed-file sync (driven by verify-m3-zygote-art-kernel-elf.mts
// --write-harness / --check-harness, which owns M3_MODULES)
// ---------------------------------------------------------------------------

export function expectedHarnessFiles(linkDir: string, gen: GeneratedHarness): Map<string, string> {
  const expected = new Map<string, string>([[join(linkDir, ALIAS_LD_NAME), gen.aliasLd]]);
  for (const s of gen.sources) expected.set(join(linkDir, HARNESS_DIR_NAME, s.file), s.source);
  return expected;
}

export function writeHarnessFiles(linkDir: string, gen: GeneratedHarness): number {
  mkdirSync(join(linkDir, HARNESS_DIR_NAME), { recursive: true });
  const expected = expectedHarnessFiles(linkDir, gen);
  for (const [p, src] of expected) writeFileSync(p, src, "utf8");
  return expected.size;
}

/** Paths that are missing, differ from the generator, or are extra files in harness/. */
export function staleHarnessFiles(linkDir: string, gen: GeneratedHarness): string[] {
  const expected = expectedHarnessFiles(linkDir, gen);
  const stale: string[] = [];
  for (const [p, src] of expected) if (!existsSync(p) || readFileSync(p, "utf8") !== src) stale.push(p);
  const harnessDir = join(linkDir, HARNESS_DIR_NAME);
  if (existsSync(harnessDir)) {
    for (const f of readdirSync(harnessDir)) if (!expected.has(join(harnessDir, f))) stale.push(join(harnessDir, f));
  }
  return stale;
}
