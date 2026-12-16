/* KOTOBA-1048 / KOTOBA-1045: AIUEOS O1 C-Free Kernel Boundary + M3 All-17 Harness (<= 220 LOC).
 * LOC Accounting: decls=41 lines | hw/MMIO/COM1/IDT=17 lines | vector dispatch=118 lines | entry=11 lines.
 * Zero policy, dispatch, or pass/fail verdict logic in C: verdict computed by pure-Kotoba o1-oac-stage-verdict. */
#include <stdint.h>
typedef int64_t i64;
#define D1(c, s) extern i64 c(i64) __asm__(s)
#define D2(c, s) extern i64 c(i64, i64) __asm__(s)
#define D3(c, s) extern i64 c(i64, i64, i64) __asm__(s)
#define D4(c, s) extern i64 c(i64, i64, i64, i64) __asm__(s)
#define D5(c, s) extern i64 c(i64, i64, i64, i64, i64) __asm__(s)
#define U64(x) ((uint64_t)(x))
#define P30(a, b) ((i64)(U64(a) | (U64(b) << 30)))
#define P20(a, b, c) ((i64)(U64(a) | (U64(b) << 20) | (U64(c) << 40)))
#define U16X4(a, b, c, d) ((i64)((U64(a) & 0xFFFFULL) | ((U64(b) & 0xFFFFULL) << 16) | ((U64(c) & 0xFFFFULL) << 32) | ((U64(d) & 0xFFFFULL) << 48)))
/* 1-4: 7735HS hardware subsystem objects (32 exports) */
D4(acpi_rsdp, "acpi-verify-rsdp"); D5(acpi_sdt, "acpi-verify-sdt"); D5(zen3p_apic, "zen3p-verify-x2apic"); D4(mcfg_seg, "mcfg-verify-segment");
D5(pcie_off, "pcie-ecam-offset"); D5(pcie_pid, "pcie-pack-id"); D1(pcie_cls, "pcie-classify-7735hs"); D5(pcie_bar, "pcie-verify-bar-wx");
D2(nvme_512e, "nvme-verify-sector-512e"); D4(nvme_ctrl, "nvme-ctrl-transition"); D5(nvme_q, "nvme-queue-step"); D3(gpt_crc, "gpt-crc32-step");
D5(gpt_hdr, "gpt-verify-header"); D5(gpt_lba, "gpt-verify-lba-bounds"); D5(gpt_p14, "gpt-verify-part14"); D5(gpt_ab, "gpt-ab-slot-resolve");
D5(nic_drv, "nic-verify-driver"); D5(net_pring, "net-pack-ring-state"); D5(nic_ring, "nic-ring-step"); D5(dhcp_step, "dhcpv4-step");
D4(ipv4_hdr, "ipv4-verify-header"); D4(tcp_step, "tcp-state-step"); D3(tls_pol, "net-pack-tls-policy"); D5(tls_rec, "tls13-verify-record");
D5(gop_fb, "gop-verify-fb"); D5(amd_fw12, "amdgpu-verify-yc-fw12"); D2(gpu_pc, "gpu-pack-prot-cache"); D5(amd_bar, "amdgpu-map-bar-wx");
D5(amd_mode, "amdgpu-verify-modeset"); D5(xhci_trb, "xhci-verify-trb-ring"); D5(hid_kbd, "hid-parse-boot-kbd"); D4(hid_mse, "hid-parse-boot-mouse");
/* 5-8: M1/M2 AOSP L1-L4 kernel core objects (32 exports) */
D4(avb_mag, "avb-magic-from-bytes"); D3(avb_lay, "avb-pack-layout"); D5(avb_met, "avb-pack-meta"); D5(avb_pol, "avb-verify-policy");
D5(avb_vbm, "avb-verify-vbmeta"); D3(sl_pk, "slot-pack"); D4(ab_op, "ab-slot-op"); D2(ab_step, "ab-boot-step");
D4(pmm_pk, "pmm-pack-frame"); D5(pmm_st, "pmm-step"); D1(vmm_lim, "vmm-user-va-limit"); D5(vmm_mm, "vmm-admit-mmap");
D5(vmm_mp, "vmm-admit-mprotect"); D5(sch_pk, "sched-pack-task"); D4(sch_st, "sched-step-task"); D3(sch_sel, "sched-select-next");
D2(sys_cid, "syscall-canonical-id"); D1(sys_cap, "syscall-required-cap"); D1(wx_chk, "wx-check"); D4(h_pk, "handle-pack");
D4(h_adm, "handle-admit"); D1(h_adv, "handle-advance-gen"); D2(g_int, "grant-intersect"); D5(sys_rt, "syscall-route");
D4(b_tx, "binder-pack-tx"); D3(b_pl, "binder-pack-payload"); D3(b_ep, "binder-pack-endpoint"); D4(b_vtx, "binder-verify-tx");
D5(ash_adm, "ashmem-admit"); D4(se_pk, "selinux-pack-grant"); D5(se_dec, "selinux-grant-decide"); D5(km_gate, "keymint-gate");
/* 9-14: M3 AOSP L5-L9 runtime/framework objects (45 exports) */
D4(elf_hdr, "admit-elf64-header"); D5(elf_seg, "admit-elf64-segment"); D4(l64_rel, "admit-linker64-reloc"); D5(ndk_ver, "admit-ndk-symbol-version");
D3(zyg_cap, "zygote-reintersect-caps"); D5(zyg_st, "zygote-state-transition"); D5(zyg_fork, "zygote-cow-fork-admit");
D5(dex_hdr, "admit-dex-header"); D5(dex_sec, "admit-dex-section"); D3(dex_pm, "dex-pack-meta"); D5(dex_xr, "dex-exec-with-regs");
D5(dex_ex, "dex-exec"); D1(dex_val, "dex-result-value"); D1(dex_fuel, "dex-result-fuel"); D1(dex_void, "dex-result-void?");
D5(apk_blk, "admit-apk-sig-block"); D4(apk_sch, "admit-apk-sig-scheme"); D5(pkg_upg, "admit-pkg-upgrade"); D3(pkg_perm, "pkg-intersect-permissions");
D5(pkg_adm, "pkg-install-admit"); D5(pkg_st, "pkg-state-transition");
D5(vn_ver, "vintf-pack-ver"); D5(vn_mat, "vintf-pack-matrix"); D3(vn_neg, "vintf-negotiate"); D4(hal_pg, "hal-pack-gfx");
D5(hal_gfx, "hal-graphics-admit"); D5(hal_aud, "hal-audio-admit"); D5(hal_con, "hal-connectivity-admit"); D5(hal_sp, "hal-sensor-power-admit");
D3(ams_tr, "ams-transition"); D4(ams_pi, "ams-pack-intent"); D4(ams_ai, "ams-admit-intent"); D5(pms_pk, "pms-pack-pkg");
D5(pms_ac, "pms-admit-caps"); D4(wms_pr, "wms-pack-rect"); D5(wms_pw, "wms-pack-win"); D5(wms_af, "wms-admit-focus");
D5(sf_pl, "sf-pack-layer"); D5(sf_pf, "sf-pack-frame"); D5(sf_ca, "sf-compose-admit"); D5(lin_ts, "lineage-trust-score");
D4(lin_pg, "lineage-privacy-guard"); D4(lin_up, "lineage-updater-admit"); D5(mji_pa, "meiji-pack-action"); D4(mji_rt, "meiji-osdk-route");
/* 15-17: AIUEOS O1 C-free boundary objects (24 exports) */
D4(o1_ppk, "o1-pte-pack"); D5(o1_pwx, "o1-pte-verify-wx"); D5(o1_ptw, "o1-pt-walk-admit"); D5(o1_map, "o1-pmm-vmm-map-step");
D5(o1_mpr, "o1-pmm-vmm-mprotect-wx"); D5(o1_cow, "o1-pmm-cow-fault-step"); D4(o1_grd, "o1-vmm-guard-unmap-check"); D3(o1_mms, "o1-mm-boundary-selftest");
D4(o1_ipk, "o1-irq-pack-state"); D5(o1_irq, "o1-irq-dispatch-step"); D5(o1_tmr, "o1-timer-preempt-tick"); D5(o1_ipi, "o1-smp-ipi-route");
D5(o1_csw, "o1-sched-context-switch"); D5(o1_rqp, "o1-smp-runqueue-pick"); D4(o1_mig, "o1-sched-affinity-migrate"); D3(o1_sms, "o1-smp-boundary-selftest");
D5(o1_gki, "o1-gki-dispatch"); D5(o1_bnd, "o1-binder-grant-dispatch"); D5(o1_ash, "o1-ashmem-grant-gate"); D5(o1_km, "o1-keymint-slot-dispatch");
D5(o1_vrd, "o1-oac-stage-verdict"); D4(o1_296, "o1-k296-ceiling-gate"); D4(o1_gdd, "o1-grant-default-deny"); D3(o1_dps, "o1-dispatch-boundary-selftest");
/* Minimal hardware/MMIO/IDT/COM1/debug-exit glue */
extern uint8_t aiueos_m3_exc_stubs[]; extern void aiueos_m3_load_idt(const void *idtr);
struct __attribute__((packed)) idt_gate { uint16_t lo, sel; uint8_t ist, attr; uint16_t mid; uint32_t hi, rsv; };
struct __attribute__((packed)) idt_ptr { uint16_t lim; uint64_t base; };
static struct idt_gate g_idt[32]; static uint32_t g_checks = 0, g_fails = 0;
static inline void out8(uint16_t p, uint8_t v) { __asm__ volatile("outb %0,%1" :: "a"(v), "Nd"(p)); }
static inline uint8_t in8(uint16_t p) { uint8_t v; __asm__ volatile("inb %1,%0" : "=a"(v) : "Nd"(p)); return v; }
static void sput(char c) { uint32_t b = 1000000u; while (!(in8(0x3fd) & 0x20u) && --b) {} if (b) out8(0x3f8, (uint8_t)c); }
static void sstr(const char *s) { while (*s) { if (*s == '\n') sput('\r'); sput(*s++); } }
static void si64(i64 v) { uint64_t m = v < 0 ? (sput('-'), (uint64_t)(-(v + 1)) + 1u) : (uint64_t)v; char b[24]; uint32_t n = 0; do { b[n++] = (char)('0' + (m % 10u)); m /= 10u; } while (m); while (n--) sput(b[n]); }
__attribute__((noreturn)) static void qexit(uint32_t c) { __asm__ volatile("outl %0,$0xf4" :: "a"(c)); __asm__ volatile("cli"); for (;;) __asm__ volatile("hlt"); }
static int eq(const char *t, i64 g, i64 w) { g_checks++; if (g == w) return 1; g_fails++; sstr("AIUEOS_M3_MISMATCH "); sstr(t); sstr(" got="); si64(g); sstr(" want="); si64(w); sstr("\n"); return 0; }
void aiueos_m3_report_exception(uint64_t vec, uint64_t err, uint64_t rip, uint64_t cr2) { (void)err; (void)rip; (void)cr2; sstr("AIUEOS_M3_EXCEPTION vec="); si64((i64)vec); sstr("\nAIUEOS_M3_7735HS_FAIL\n"); qexit(0x2cu); }
static int run_m2_hw(void) {
  i64 c = gpt_crc(gpt_crc(gpt_crc(gpt_crc(0xFFFFFFFFLL, 0x34333231LL, 4), 0x38373635LL, 4), 0x39LL, 1), 0, 0);
  i64 q1 = nvme_q(0, 1, 64, 0x200000, 0x400000), rs = nic_ring(net_pring(0, 0, 64, 1, 0), 1, 128, 1, 1);
  i64 hg = (i64)(U64(92) | (U64(14) << 16) | (U64(128) << 32) | (U64(1) << 48)), tp = tls_pol(0x11EC, 1, 1);
  int ok = eq("acpi.rsdp", acpi_rsdp(541348690, 542266448, 2 | (36LL << 8), 0x100000), 0) & eq("acpi.sdt", acpi_sdt(1413763928, 52, 1, 0, 1), 2);
  ok &= eq("zen3p.apic", zen3p_apic(8, 2, 15, 0xFEE00C00LL, 1), 7 | (1LL << 8) | (16LL << 16)) & eq("mcfg.seg", mcfg_seg(0xF0000000LL, 0, 0, 63), 64);
  ok &= eq("pcie.off", pcie_off(1, 0, 0, 0x10, 63), 0x100010) & eq("pcie.r8169", pcie_cls(pcie_pid(0x10EC, 0x8125, 2, 0, 0)), 3);
  ok &= eq("pcie.bar_wx", pcie_bar(0xFE000000LL, 0x10000, 4, 5, 1), -273) & eq("nvme.512e", nvme_512e(512, 256060514304LL), 500118192LL);
  ok &= eq("nvme.ctrl", nvme_ctrl(63 | (4LL << 20), 1 | (6LL << 16) | (4LL << 20), 1, 1), 1) & eq("nvme.q", nvme_q(q1, 3, 64, 0x200000, 0x400000), 1);
  ok &= eq("gpt.hdr", gpt_hdr(541673029, 1414676816, hg, c, c), 14) & eq("gpt.crc_deny", gpt_hdr(541673029, 1414676816, hg, c, c ^ 1), -324);
  ok &= eq("gpt.lba", gpt_lba(1, 500118191, 34, 500118158, 500118192), 0) & eq("gpt.p14", gpt_p14(14, 60432384, 60465151, 11, 60432383), 32768);
  ok &= eq("gpt.ab", gpt_ab(0, 0, 1, 0, 0) & 0xFF, 1) & eq("nic.drv", nic_drv(0x10EC, 0x8125, 2500, 1, 0x14000), 1) & eq("nic.ring", nic_ring(rs, 3, 128, 1, 1), 1);
  ok &= eq("dhcp", dhcp_step(dhcp_step(dhcp_step(0, 1, 1, 0, 0), 2, 1, 0x0A000002LL, 3600), 3, 1, 0x0A000002LL, 3600), 3);
  ok &= eq("ipv4", ipv4_hdr(4 | (5 << 4) | (64 << 8), 60, 6, 0), 40) & eq("tcp", tcp_step(tcp_step(0, 2, 1, 0), 18, 1, 0), 2) & eq("tls13", tls_rec(23, 771, 772, 128, tp), 0);
  ok &= eq("gop.ok", gop_fb(1920, 1080, 1920, 1, (i64)(U64(0xE0000000) | (U64(3) << 48))), 8294400) & eq("amd.fw12", amd_fw12(0x1681, 0xFFF, 0xFFF, 1, 1), 12);
  ok &= eq("amd.bar_ok", amd_bar(0, 0x100000000LL, 0x10000000LL, gpu_pc(3, 2), 2), 0) & eq("amd.bar_wx", amd_bar(0, 0x100000000LL, 0x10000000LL, gpu_pc(5, 2), 2), -520);
  ok &= eq("amd.mode", amd_mode(1920, 1080, 60, 7680, 0x10000000LL), 8294400) & eq("xhci.trb", xhci_trb(0x200000, 64, 32, 1, 1), 0);
  ok &= eq("hid.kbd", hid_kbd(2, 0, 4, 0, 0), 1 | (2 << 8) | (4 << 16)) & eq("hid.mse", hid_mse(1, 0, 0, 0) & 7, 1);
  sstr(ok ? "AIUEOS_M3_M2_HW_OK exports=32\n" : "AIUEOS_M3_M2_HW_FAIL\n"); return ok;
}
static int run_m2_aosp(void) {
  i64 mag = avb_mag(65, 86, 66, 48), lay = avb_lay(256, 4096, 2048), mpq = avb_met(1, 3, 7, 0, 64);
  i64 sa = sl_pk(15, 0, 0), sb = sl_pk(14, 0, 1), fw = pmm_st(pmm_pk(512, 0, 0, 0), 1, 256, 320, 65536), ro = vmm_mp(2, 0x10000, 0x4000, 3, 1);
  i64 t1 = sch_pk(10, 1, 2, 0 | (3LL << 3), 100 | (10LL << 14)), t2 = sch_pk(20, 1, 3, 0 | (3LL << 3), 100 | (50LL << 14));
  i64 ho = h_pk(7, 3, 3, 1024), tx = b_tx(0x424E, 1, 0, 1), pl = b_pl(64, 8, 5), c1 = b_ep(10042, 1, 1), c2 = b_ep(1000, 5, 1);
  int ok = eq("avb.vbm", avb_vbm(mag, lay, mpq, 42, 42), 0) & eq("avb.pol", avb_pol(mpq, 42, 42, 0, 1), 0) & eq("ab.op", ab_op(sa, sb, 1, 0), 1) & eq("ab.step", ab_step(sa, sb) & 0xFF, 1);
  ok &= eq("pmm.st", (fw >> 24) & 7, 1) & eq("vmm.lim", vmm_lim(2), 140737488351232LL) & eq("vmm.rwx", vmm_mm(2, 0x10000, 0x4000, 6, 5), -214) & eq("vmm.w2x", vmm_mp(2, 0x10000, 0x4000, ro, 5), -214);
  ok &= eq("sch.sel", sch_sel(t1, t2, 0), 20) & eq("sch.st", (sch_st(t1, 3, 1, 0) >> 18) & 7, 1);
  ok &= eq("gki.cid", sys_cid(2, 9), 5) & eq("gki.cap", sys_cap(19), 81920) & eq("gki.wx", wx_chk(6), -13) & eq("gki.ha", h_adm(7, 3, 3, 1024), 0);
  ok &= eq("gki.adv", h_adv(3), 4) & eq("gki.gi", g_int(0x1FFFF, 0x14011), 0x14011) & eq("gki.rt", sys_rt(2, 0, 1, 0, ho), 1);
  ok &= eq("bnd.tx", b_vtx(tx, pl, c1, c2), 0) & eq("ash.ok", ash_adm(8192, 3, 16, 0, 1), 1) & eq("se.ok", se_dec(1, 5, 1, 1, se_pk(1, 1, 0, 0)), 1) & eq("km.ok", km_gate(2, 17, 1, 1, 3LL | (15LL << 8)), 17);
  sstr(ok ? "AIUEOS_M3_M2_AOSP_OK exports=32\n" : "AIUEOS_M3_M2_AOSP_FAIL\n"); return ok;
}
static int run_m3_zygote(void) {
  i64 idw = (i64)(U64(1179403647) | (U64(2) << 32) | (U64(1) << 40) | (U64(1) << 48)), tme = (i64)(U64(3) | (U64(183) << 16) | (U64(64) << 32));
  i64 ph = (i64)(U64(56) | (U64(4) << 16) | (U64(64) << 32)), s_rx = (i64)(U64(1) | (U64(5) << 32) | (U64(3) << 48)), s_rwx = (i64)(U64(1) | (U64(7) << 32) | (U64(3) << 48));
  int ok = eq("elf.hdr", elf_hdr(idw, tme, ph, 65536), 0) & eq("elf.rx", elf_seg(s_rx, 4096, 4096, P30(4096, 4096), P30(65536, 4096)), 0);
  ok &= eq("elf.rwx_deny", elf_seg(s_rwx, 4096, 4096, P30(4096, 4096), P30(65536, 4096)), -1022);
  ok &= eq("l64.ok", l64_rel(183, 1027, 8, 6), 0) & eq("l64.txt_deny", l64_rel(183, 1027, 4, 6), -1101) & eq("ndk.ok", ndk_ver(1, 35, 3, 10, 0), 0) & eq("ndk.priv", ndk_ver(1, 35, 3, 10, 1), -1114);
  ok &= eq("zyg.cap", zyg_cap(255, 15, 7), 7) & eq("zyg.st1", zyg_st(1, 2, 0, 0, 0), 2) & eq("zyg.st_skip", zyg_st(2, 4, 1, 1, 0), -1210);
  ok &= eq("zyg.fork_ok", zyg_fork(0, 0, P20(0, 10042, 10042), P20(255, 15, 7), P30(11111, 22222)), 1LL | (7LL << 8) | (5LL << 24));
  int priv_ok = eq("zyg.uid_deny", zyg_fork(0, 0, P20(0, 9999, 10042), P20(255, 15, 7), P30(11111, 22222)), -1205);
  priv_ok &= eq("zyg.hdl_deny", zyg_fork(0, 1, P20(0, 10042, 10042), P20(255, 15, 7), P30(11111, 22222)), -1203) & eq("zyg.cid_deny", zyg_fork(0, 0, P20(0, 10042, 10042), P20(255, 15, 7), P30(11111, 11111)), -1209);
  if (!priv_ok) sstr("AIUEOS_M3_ZYGOTE_PRIV_FAIL\n");
  ok &= priv_ok; sstr(ok ? "AIUEOS_M3_BIONIC_ZYGOTE_OK exports=7\n" : "AIUEOS_M3_BIONIC_ZYGOTE_FAIL\n"); return ok;
}
static int run_m3_dex_art(void) {
  i64 eh = (i64)(U64(305419896) | (U64(112) << 32));
  int ok = eq("dex.035", dex_hdr(14974463739159908LL, eh, 4096, P30(0, 0), P30(256, 3840)), 0) & eq("dex.bad_mag", dex_hdr(14974463739159909LL, eh, 4096, P30(0, 0), P30(256, 3840)), -2001);
  ok &= eq("dex.sec", dex_sec(16, 112, 4, 65536, 4096), 0);
  i64 rA = dex_ex(U16X4(0x1012, 0x5112, 0x0090, 0), U16X4(0x1034, 0xFFFE, 0x000F, 0), 7, 4, 30);
  ok &= eq("dex.vm_val", dex_val(rA), 8) & eq("dex.vm_fuel", dex_fuel(rA), 21) & eq("dex.vm_nvoid", dex_void(rA), 0);
  i64 rB = dex_xr(U16X4(0x0391, 0x0100, 0x0492, 0x0203), U16X4(0x040F, 0, 0, 0), U16X4(15, 6, 3, 0), 0, dex_pm(5, 8, 10));
  ok &= eq("dex.regs_val", dex_val(rB), 27) & eq("dex.void", dex_void(dex_ex(0x000E, 0, 1, 4, 5)), 1);
  ok &= eq("dex.bad_op", dex_ex(U16X4(0x00FE, 0x000E, 0, 0), 0, 2, 4, 10), -2109) & eq("dex.oob_reg", dex_ex(U16X4(0x1412, 0x000F, 0, 0), 0, 2, 4, 10), -2107);
  ok &= eq("dex.fuel_out", dex_ex(U16X4(0x0000, 0xFF28, 0, 0), 0, 2, 4, 10), -2104);
  sstr(ok ? "AIUEOS_M3_DEX_ART_VM_OK exports=8\n" : "AIUEOS_M3_DEX_ART_VM_FAIL\n"); return ok;
}
static int run_m3_apk_pkg(void) {
  int ok = eq("apk.blk", apk_blk(2334950737559900225LL, 3617552046287187010LL, 4096, 4096, 65536), 0);
  ok &= eq("apk.v2", apk_sch(1896449818LL, 512, 4072, 0), 2) & eq("apk.v3", apk_sch(4031998144LL, 512, 4072, 0), 3) & eq("apk.v1_deny", apk_sch(1896449818LL, 512, 4072, 1), -3010);
  ok &= eq("pkg.rot", pkg_upg(100, 101, 777777, 888888, 3 | 256), 0) & eq("pkg.dwn", pkg_upg(100, 99, 777777, 777777, 2), -3102);
  ok &= eq("pkg.perm_ok", pkg_perm(31, 5, 0), 5) & eq("pkg.perm_deny", pkg_perm(31, 5, 1), -3204);
  ok &= eq("pkg.adm_ok", pkg_adm(3, P30(100, 101), 5, 5, 21), 5) & eq("pkg.adm_dwn", pkg_adm(3, P30(100, 99), 5, 5, 21), -3102);
  ok &= eq("pkg.st_ok", pkg_st(4, 5, 1, 1, 1), 5) & eq("pkg.st_skip", pkg_st(1, 3, 1, 1, 0), -3210);
  sstr(ok ? "AIUEOS_M3_APK_INSTALLER_OK exports=6\n" : "AIUEOS_M3_APK_INSTALLER_FAIL\n"); return ok;
}
static int run_m3_treble_hal(void) {
  i64 mat = vn_mat(17, 3, 5, 0, 10), gfx = hal_pg(1, 7680, 4, 1);
  int ok = eq("vn.ok", vn_neg(vn_ver(1, 1, 4, 0, 9), mat, 3), 1024) & eq("vn.dom_deny", vn_neg(vn_ver(1, 2, 4, 0, 10), mat, 3), -502) & eq("vn.fcm_deny", vn_neg(vn_ver(1, 1, 4, 0, 7), mat, 3), -505);
  ok &= eq("hal.gfx", hal_gfx(1920, 1080, gfx, 7, 1), 8294400) & eq("hal.gfx_wx", hal_gfx(1920, 1080, gfx, 11, 1), -514) & eq("hal.aud", hal_aud(48000, 2, 2 | (1 << 3) | (1 << 6), 256, 4), 1024);
  ok &= eq("hal.con_ok", hal_con(1, 2, 240, 240, 1), 144) & eq("hal.con_gc", hal_con(1, 2, 240, 240, 0), -532);
  ok &= eq("hal.sp_ok", hal_sp(1, 7936, 7936, 0, 0), 256) & eq("hal.sp_kill", hal_sp(1, 7936, 7936, 0, 1), -543);
  sstr(ok ? "AIUEOS_M3_TREBLE_HAL_OK exports=8\n" : "AIUEOS_M3_TREBLE_HAL_FAIL\n"); return ok;
}
static int run_m3_sys_server(void) {
  i64 pkg = pms_pk(12, 13579, 5, 3, 0), disp = wms_pr(0, 0, 1920, 1080), safe = wms_pr(0, 48, 1920, 984), rect = wms_pr(100, 100, 800, 600), inp = wms_pr(250, 250, 2, 10);
  int ok = eq("ams.tr", ams_tr(0, 1, 0), 1) & eq("ams.term", ams_tr(6, 1, 0), -303);
  ok &= eq("ams.ok", ams_ai(10042, 3, ams_pi(1, 10042, 0, 1), 1), 0) & eq("ams.priv", ams_ai(10042, 3, ams_pi(1, 10099, 0, 1), 63), -306);
  ok &= eq("pms.ok", pms_ac(pkg, 42424, 15, 7, 0), 5 | (3 << 8)) & eq("pms.deny", pms_ac(pkg, 42424, 15, 0, 0), -312);
  ok &= eq("wms.ok", wms_af(wms_pw(10, 10042, 20, 7, 255), rect, safe, disp, inp), 10) & eq("wms.tj", wms_af(wms_pw(19, 10042, 20, 23, 255), rect, safe, disp, inp), -325);
  sstr(ok ? "AIUEOS_M3_SYSTEM_SERVER_OK exports=8\n" : "AIUEOS_M3_SYSTEM_SERVER_FAIL\n"); return ok;
}
static int run_m3_sf_lineage(void) {
  i64 lay = sf_pl(1, 100, 100, 400, 300), dmg = sf_pl(2, 300, 200, 400, 300), vs = P20(16667, 16667, 10);
  i64 ota_ok = (i64)(U64(2402) | (U64(2401) << 16) | (U64(2) << 32) | (U64(7) << 36)), ota_cls = (i64)(U64(2402) | (U64(2401) << 16) | (U64(1) << 32) | (U64(7) << 36));
  int ok = eq("sf.ok", sf_ca(lay, dmg, sf_pf(1920, 1080, 3, 42, 101), 100, vs), 40000) & eq("sf.wx", sf_ca(lay, dmg, sf_pf(1920, 1080, 6, 42, 101), 100, vs), -403);
  ok &= eq("lin.trust", lin_ts(3, 2, 15, 2, 1), 100) & eq("lin.perm", lin_ts(3, 1, 10, 2, 1), -412) & eq("lin.pg", lin_pg(63, 3, 8, 0), 60) & eq("lin.kill", lin_pg(255, 0, 1, 1), -416);
  ok &= eq("lin.up_ok", lin_up(0, 1, ota_ok, 100), 1) & eq("lin.up_pq", lin_up(0, 1, ota_cls, 100), -420);
  ok &= eq("mji.t1", mji_rt(mji_pa(1, 0, 0, 0, 0), 1, 1, 0), 1) & eq("mji.t3", mji_rt(mji_pa(3, 0, 0, 1, 1), 52, 3, 1), 3);
  ok &= eq("mji.cred", mji_rt(mji_pa(3, 0, 0, 0, 2), 255, 3, 1), -423) & eq("mji.res", mji_rt(mji_pa(3, 0, 0, 2, 0), 255, 3, 1), -426);
  sstr(ok ? "AIUEOS_M3_SF_LINEAGE_MEIJI_OK exports=8\n" : "AIUEOS_M3_SF_LINEAGE_MEIJI_FAIL\n"); return ok;
}
static int run_o1_boundary(void) {
  i64 s0 = o1_ipk(0, 0, 240, 0), s1 = o1_irq(2, 33, 128, s0, 0), t1 = (i64)(U64(10) | (U64(20) << 16) | (U64(3) << 32)), t2 = (i64)(U64(20) | (U64(10) << 16) | (U64(3) << 32));
  int ok = eq("o1.ppk", o1_ppk(512, 1, 2, 3) > 0, 1) & eq("o1.pwx_ok", o1_pwx(0x200001, 1LL << 31, 2, 3, 0), 0) & eq("o1.pwx_deny", o1_pwx(0x200003, 0, 2, 3, 0), -603);
  ok &= eq("o1.ptw", o1_ptw(2, 0x10000, 0x200000, 3, 3) > 0, 1) & eq("o1.map", o1_map(512, 2, 0x10000, 3, 65536) > 0, 1) & eq("o1.mpr", o1_mpr(2, 0x10000, 4096, 3, 5), -614);
  ok &= eq("o1.cow", o1_cow((i64)(U64(512) | (U64(2) << 24) | (U64(2) << 27)), 513, 0, 65536, 1) > 0, 1) & eq("o1.grd", o1_grd(0x10000, 8192, 0x11000, 0), -619);
  ok &= eq("o1.mms_x64", o1_mms(2, 3, 0), 0) & eq("o1.mms_a64", o1_mms(1, 4, 0), 0) & eq("o1.irq_eoi", o1_irq(2, 33, 128, s1, 1), s0);
  ok &= eq("o1.irq_spur", o1_irq(2, 1023, 128, s0, 0), -701) & eq("o1.tmr", o1_tmr(100, 100, 1, 1, 64), 2) & eq("o1.ipi", o1_ipi(0, 3, 1, 15, 1), 3);
  ok &= eq("o1.csw", o1_csw(t1, t2, 0, 1, 0), 20) & eq("o1.rqp", o1_rqp(0, t1, t2, 0, 1), 20) & eq("o1.mig", o1_mig(t1, 0, 1, 15), 1);
  ok &= eq("o1.sms_x64", o1_sms(2, 15, 0), 0) & eq("o1.sms_a64", o1_sms(1, 15, 0), 0) & eq("o1.gki", o1_gki(2, 9, 3, 16, 0), 5);
  ok &= eq("o1.bnd_ok", o1_bnd(1, 5, 0, 1, 1 | (1LL << 16)), 1) & eq("o1.bnd_wc", o1_bnd(0, 5, 0, 1, 1 | (1LL << 16) | (1LL << 24)), -220);
  ok &= eq("o1.ash", o1_ash(8192, 3, 16, 0, 1), 1) & eq("o1.km", o1_km(5, 17, 1, 1, 3 | (15 << 8)), -230) & eq("o1.gdd", o1_gdd(16, 24, 24, 0), 24);
  ok &= eq("o1.296", o1_296(0, 0, 1, 1), 0) & eq("o1.dps_x64", o1_dps(2, 1, 0), 0) & eq("o1.dps_a64", o1_dps(1, 1, 0), 0);
  sstr(ok ? "AIUEOS_M3_O1_BOUNDARY_OK exports=24\n" : "AIUEOS_M3_O1_BOUNDARY_FAIL\n"); return ok;
}
void aiueos_m3_harness_main(void) {
  out8(0x3f9, 0); out8(0x3fb, 0x80); out8(0x3f8, 1); out8(0x3f9, 0); out8(0x3fb, 3); out8(0x3fa, 0xc7); out8(0x3fc, 0x0b);
  for (uint32_t v = 0; v < 32u; v++) {
    uint64_t a = (uint64_t)(uintptr_t)(aiueos_m3_exc_stubs + v * 16u);
    g_idt[v] = (struct idt_gate){ (uint16_t)a, 8u, 0, 0x8Eu, (uint16_t)(a >> 16), (uint32_t)(a >> 32), 0 };
  }
  struct idt_ptr idtr = { (uint16_t)(sizeof(g_idt) - 1u), (uint64_t)(uintptr_t)g_idt }; aiueos_m3_load_idt(&idtr);
  sstr("AIUEOS_M3_7735HS_BOOT hw_wx=4k_wp_nxe objects=17 exports=133\n");
  i64 sm = (run_m2_hw() ? 1 : 0) | (run_m2_aosp() ? 2 : 0) | (run_m3_zygote() ? 4 : 0) | (run_m3_dex_art() ? 8 : 0) |
           (run_m3_apk_pkg() ? 16 : 0) | (run_m3_treble_hal() ? 32 : 0) | (run_m3_sys_server() ? 64 : 0) |
           (run_m3_sf_lineage() ? 128 : 0) | (run_o1_boundary() ? 256 : 0);
  i64 code = o1_vrd(sm, 0x1FF, (i64)g_fails, 187, 220);
  sstr(code == 0x2a ? "AIUEOS_M3_7735HS_PASS objects=17 exports=133 checks=" : "AIUEOS_M3_7735HS_FAIL checks=");
  si64((i64)g_checks); sstr("\n"); qexit((uint32_t)code);
}
