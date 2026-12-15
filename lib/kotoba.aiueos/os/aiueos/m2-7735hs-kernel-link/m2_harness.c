/* KOTOBA-1048 / KOTOBA-1045: M2 All-8 Pure-Kotoba ELF64 COM1 Harness (<= 120 LOC).
 * Zero kernel/driver/security logic in C: invokes all 64 linked Amu Kotoba exports. */
#include <stdint.h>
typedef int64_t i64;
#define D1(c, s) extern i64 c(i64) __asm__(s)
#define D2(c, s) extern i64 c(i64, i64) __asm__(s)
#define D3(c, s) extern i64 c(i64, i64, i64) __asm__(s)
#define D4(c, s) extern i64 c(i64, i64, i64, i64) __asm__(s)
#define D5(c, s) extern i64 c(i64, i64, i64, i64, i64) __asm__(s)
/* 1-4: 7735HS hardware subsystem objects (32 exports) */
D4(acpi_rsdp, "acpi-verify-rsdp"); D5(acpi_sdt, "acpi-verify-sdt"); D5(zen3p_apic, "zen3p-verify-x2apic"); D4(mcfg_seg, "mcfg-verify-segment");
D5(pcie_off, "pcie-ecam-offset"); D5(pcie_pid, "pcie-pack-id"); D1(pcie_cls, "pcie-classify-7735hs"); D5(pcie_bar, "pcie-verify-bar-wx");
D2(nvme_512e, "nvme-verify-sector-512e"); D4(nvme_ctrl, "nvme-ctrl-transition"); D5(nvme_q, "nvme-queue-step"); D3(gpt_crc, "gpt-crc32-step");
D5(gpt_hdr, "gpt-verify-header"); D5(gpt_lba, "gpt-verify-lba-bounds"); D5(gpt_p14, "gpt-verify-part14"); D5(gpt_ab, "gpt-ab-slot-resolve");
D5(nic_drv, "nic-verify-driver"); D5(net_pring, "net-pack-ring-state"); D5(nic_ring, "nic-ring-step"); D5(dhcp_step, "dhcpv4-step");
D4(ipv4_hdr, "ipv4-verify-header"); D4(tcp_step, "tcp-state-step"); D3(tls_pol, "net-pack-tls-policy"); D5(tls_rec, "tls13-verify-record");
D5(gop_fb, "gop-verify-fb"); D5(amd_fw12, "amdgpu-verify-yc-fw12"); D2(gpu_pc, "gpu-pack-prot-cache"); D5(amd_bar, "amdgpu-map-bar-wx");
D5(amd_mode, "amdgpu-verify-modeset"); D5(xhci_trb, "xhci-verify-trb-ring"); D5(hid_kbd, "hid-parse-boot-kbd"); D4(hid_mse, "hid-parse-boot-mouse");
/* 5-8: M1 AOSP kernel core objects (32 exports) */
D4(avb_mag, "avb-magic-from-bytes"); D3(avb_lay, "avb-pack-layout"); D5(avb_met, "avb-pack-meta"); D5(avb_pol, "avb-verify-policy");
D5(avb_vbm, "avb-verify-vbmeta"); D3(sl_pk, "slot-pack"); D4(ab_op, "ab-slot-op"); D2(ab_step, "ab-boot-step");
D4(pmm_pk, "pmm-pack-frame"); D5(pmm_st, "pmm-step"); D1(vmm_lim, "vmm-user-va-limit"); D5(vmm_mm, "vmm-admit-mmap");
D5(vmm_mp, "vmm-admit-mprotect"); D5(sch_pk, "sched-pack-task"); D4(sch_st, "sched-step-task"); D3(sch_sel, "sched-select-next");
D2(sys_cid, "syscall-canonical-id"); D1(sys_cap, "syscall-required-cap"); D1(wx_chk, "wx-check"); D4(h_pk, "handle-pack");
D4(h_adm, "handle-admit"); D1(h_adv, "handle-advance-gen"); D2(g_int, "grant-intersect"); D5(sys_rt, "syscall-route");
D4(b_tx, "binder-pack-tx"); D3(b_pl, "binder-pack-payload"); D3(b_ep, "binder-pack-endpoint"); D4(b_vtx, "binder-verify-tx");
D5(ash_adm, "ashmem-admit"); D4(se_pk, "selinux-pack-grant"); D5(se_dec, "selinux-grant-decide"); D5(km_gate, "keymint-gate");
extern uint8_t aiueos_m2_exc_stubs[];
extern void aiueos_m2_load_idt(const void *idtr);
struct __attribute__((packed)) idt_gate { uint16_t lo, sel; uint8_t ist, attr; uint16_t mid; uint32_t hi, rsv; };
struct __attribute__((packed)) idt_ptr { uint16_t lim; uint64_t base; };
static struct idt_gate g_idt[32];
static uint32_t g_checks = 0;
static inline void out8(uint16_t p, uint8_t v) { __asm__ volatile("outb %0,%1" :: "a"(v), "Nd"(p)); }
static inline uint8_t in8(uint16_t p) { uint8_t v; __asm__ volatile("inb %1,%0" : "=a"(v) : "Nd"(p)); return v; }
static void sput(char c) { uint32_t b = 1000000u; while (!(in8(0x3fd) & 0x20u) && --b) {} if (b) out8(0x3f8, (uint8_t)c); }
static void sstr(const char *s) { while (*s) { if (*s == '\n') sput('\r'); sput(*s++); } }
static void si64(i64 v) { uint64_t m = v < 0 ? (sput('-'), (uint64_t)(-(v + 1)) + 1u) : (uint64_t)v; char b[24]; uint32_t n = 0; do { b[n++] = (char)('0' + (m % 10u)); m /= 10u; } while (m); while (n--) sput(b[n]); }
__attribute__((noreturn)) static void qexit(uint32_t c) { __asm__ volatile("outl %0,$0xf4" :: "a"(c)); __asm__ volatile("cli"); for (;;) __asm__ volatile("hlt"); }
static int eq(const char *t, i64 g, i64 w) { g_checks++; if (g == w) return 1; sstr("AIUEOS_M2_MISMATCH "); sstr(t); sstr(" got="); si64(g); sstr(" want="); si64(w); sstr("\n"); return 0; }
void aiueos_m2_report_exception(uint64_t vec, uint64_t err, uint64_t rip, uint64_t cr2) { (void)err; (void)rip; (void)cr2; sstr("AIUEOS_M2_EXCEPTION vec="); si64((i64)vec); sstr("\nAIUEOS_M2_7735HS_FAIL\n"); qexit(0x2cu); }
static int run_acpi_pcie(void) {
  int ok = eq("acpi.rsdp", acpi_rsdp(541348690, 542266448, 2 | (36LL << 8), 0x100000), 0);
  ok &= eq("acpi.sdt", acpi_sdt(1413763928, 52, 1, 0, 1), 2) & eq("zen3p.apic", zen3p_apic(8, 2, 15, 0xFEE00C00LL, 1), 7 | (1LL << 8) | (16LL << 16));
  ok &= eq("mcfg.seg", mcfg_seg(0xF0000000LL, 0, 0, 63), 64) & eq("pcie.off", pcie_off(1, 0, 0, 0x10, 63), 0x100010);
  ok &= eq("pcie.r8169", pcie_cls(pcie_pid(0x10EC, 0x8125, 2, 0, 0)), 3) & eq("pcie.gpu", pcie_cls(pcie_pid(0x1002, 0x1681, 3, 0, 0)), 5);
  ok &= eq("pcie.bar_ok", pcie_bar(0xFE000000LL, 0x10000, 4, 3, 1), 0) & eq("pcie.bar_wx", pcie_bar(0xFE000000LL, 0x10000, 4, 5, 1), -273);
  sstr(ok ? "AIUEOS_M2_ACPI_PCIE_OK exports=8\n" : "AIUEOS_M2_ACPI_PCIE_FAIL\n"); return ok;
}
static int run_nvme_gpt14(void) {
  int ok = eq("nvme.512e", nvme_512e(512, 256060514304LL), 500118192LL) & eq("nvme.4kn_deny", nvme_512e(4096, 256060514304LL), -310);
  ok &= eq("nvme.ctrl", nvme_ctrl(63 | (4LL << 20), 1 | (6LL << 16) | (4LL << 20), 1, 1), 1);
  i64 q1 = nvme_q(0, 1, 64, 0x200000, 0x400000); ok &= eq("nvme.q_inflight", nvme_q(q1, 3, 64, 0x200000, 0x400000), 1);
  i64 c = gpt_crc(gpt_crc(gpt_crc(gpt_crc(0xFFFFFFFFLL, 0x34333231LL, 4), 0x38373635LL, 4), 0x39LL, 1), 0, 0);
  ok &= eq("gpt.crc32", c, 0xCBF43926LL);
  i64 hg = 92 | (14LL << 16) | (128LL << 32) | (1LL << 48);
  ok &= eq("gpt.hdr_ok", gpt_hdr(541673029, 1414676816, hg, c, c), 14) & eq("gpt.hdr_crc_deny", gpt_hdr(541673029, 1414676816, hg, c, c ^ 1), -324);
  ok &= eq("gpt.lba", gpt_lba(1, 500118191, 34, 500118158, 500118192), 0);
  ok &= eq("gpt.p1", gpt_p14(1, 2048, 1050623, 1, 33), 1048576) & eq("gpt.p14", gpt_p14(14, 60432384, 60465151, 11, 60432383), 32768);
  ok &= eq("gpt.ab_fb", gpt_ab(0, 0, 1, 0, 0) & 0xFF, 1) & eq("gpt.ab_none", gpt_ab(0, 0, 0, 0, 0), -327);
  sstr(ok ? "AIUEOS_M2_NVME_GPT14_OK exports=8\n" : "AIUEOS_M2_NVME_GPT14_FAIL\n"); return ok;
}
static int run_net_tls(void) {
  int ok = eq("nic.r8169", nic_drv(0x10EC, 0x8125, 2500, 1, 0x14000), 1) & eq("nic.e1000e", nic_drv(0x8086, 0x15B7, 1000, 1, 0x14000), 2);
  ok &= eq("nic.gc_deny", nic_drv(0x10EC, 0x8125, 2500, 1, 0x4000), -410);
  i64 rs = nic_ring(net_pring(0, 0, 64, 1, 0), 1, 128, 1, 1); ok &= eq("nic.ring_used", nic_ring(rs, 3, 128, 1, 1), 1);
  ok &= eq("dhcp.bound", dhcp_step(dhcp_step(dhcp_step(0, 1, 1, 0, 0), 2, 1, 0x0A000002LL, 3600), 3, 1, 0x0A000002LL, 3600), 3);
  ok &= eq("ipv4.ok", ipv4_hdr(4 | (5 << 4) | (64 << 8), 60, 6, 0), 40) & eq("tcp.est", tcp_step(tcp_step(0, 2, 1, 0), 18, 1, 0), 2);
  i64 tp = tls_pol(0x11EC, 1, 1);
  ok &= eq("tls13.ok", tls_rec(23, 771, 772, 128, tp), 0) & eq("tls13.downgrade", tls_rec(23, 771, 771, 128, tp), -441);
  sstr(ok ? "AIUEOS_M2_NET_TLS_OK exports=8\n" : "AIUEOS_M2_NET_TLS_FAIL\n"); return ok;
}
static int run_gpu_hid(void) {
  int ok = eq("gop.ok", gop_fb(1920, 1080, 1920, 1, 0xE0000000LL | (3LL << 48)), 8294400) & eq("gop.wx", gop_fb(1920, 1080, 1920, 1, 0xE0000000LL | (5LL << 48)), -520);
  ok &= eq("amd.fw12_ok", amd_fw12(0x1681, 0xFFF, 0xFFF, 1, 1), 12) & eq("amd.fw12_miss", amd_fw12(0x1681, 0x7FF, 0x7FF, 1, 1), -510);
  ok &= eq("amd.bar_ok", amd_bar(0, 0x100000000LL, 0x10000000LL, gpu_pc(3, 2), 2), 0) & eq("amd.bar_wx", amd_bar(0, 0x100000000LL, 0x10000000LL, gpu_pc(5, 2), 2), -520);
  ok &= eq("amd.mode", amd_mode(1920, 1080, 60, 7680, 0x10000000LL), 8294400) & eq("xhci.trb", xhci_trb(0x200000, 64, 32, 1, 1), 0);
  ok &= eq("hid.kbd", hid_kbd(2, 0, 4, 0, 0), 1 | (2 << 8) | (4 << 16)) & eq("hid.mse", hid_mse(1, 0, 0, 0) & 7, 1);
  sstr(ok ? "AIUEOS_M2_GPU_HID_OK exports=8\n" : "AIUEOS_M2_GPU_HID_FAIL\n"); return ok;
}
static int run_m1_aosp(void) {
  i64 mag = avb_mag(65, 86, 66, 48), lay = avb_lay(256, 4096, 2048), mpq = avb_met(1, 3, 7, 0, 64);
  i64 sa = sl_pk(15, 0, 0), sb = sl_pk(14, 0, 1);
  int avb = eq("avb.ok", avb_vbm(mag, lay, mpq, 42, 42), 0) & eq("avb.pol", avb_pol(mpq, 42, 42, 0, 1), 0) & eq("avb.rb", avb_vbm(mag, lay, mpq, 41, 42), -106);
  avb &= eq("ab.sel", ab_op(sa, sb, 1, 0), 1) & eq("ab.step", ab_step(sa, sb) & 0xFF, 1);
  sstr(avb ? "AIUEOS_M2_AVB2_OK exports=8\n" : "AIUEOS_M2_AVB2_FAIL\n");
  i64 fw = pmm_st(pmm_pk(512, 0, 0, 0), 1, 256, 320, 65536), ro = vmm_mp(2, 0x10000, 0x4000, 3, 1);
  i64 t1 = sch_pk(10, 1, 2, 0 | (3LL << 3), 100 | (10LL << 14)), t2 = sch_pk(20, 1, 3, 0 | (3LL << 3), 100 | (50LL << 14));
  int mm = eq("pmm.st", (fw >> 24) & 7, 1) & eq("vmm.lim", vmm_lim(2), 140737488351232LL) & eq("vmm.rwx", vmm_mm(2, 0x10000, 0x4000, 6, 5), -214);
  mm &= eq("vmm.w2x", vmm_mp(2, 0x10000, 0x4000, ro, 5), -214) & eq("sch.sel", sch_sel(t1, t2, 0), 20) & eq("sch.mig", (sch_st(t1, 3, 1, 0) >> 18) & 7, 1);
  sstr(mm ? "AIUEOS_M2_MM_SCHED_OK exports=8\n" : "AIUEOS_M2_MM_SCHED_FAIL\n");
  i64 ho = h_pk(7, 3, 3, 1024), tx = b_tx(0x424E, 1, 0, 1), pl = b_pl(64, 8, 5), c1 = b_ep(10042, 1, 1), c2 = b_ep(1000, 5, 1);
  int gb = eq("gki.cid", sys_cid(2, 9), 5) & eq("gki.cap", sys_cap(19), 81920) & eq("gki.wx", wx_chk(6), -13) & eq("gki.ha", h_adm(7, 3, 3, 1024), 0);
  gb &= eq("gki.adv", h_adv(3), 4) & eq("gki.gi", g_int(0x1FFFF, 0x14011), 0x14011) & eq("gki.rt", sys_rt(2, 0, 1, 0, ho), 1);
  gb &= eq("bnd.tx", b_vtx(tx, pl, c1, c2), 0) & eq("ash.ok", ash_adm(8192, 3, 16, 0, 1), 1);
  gb &= eq("se.ok", se_dec(1, 5, 1, 1, se_pk(1, 1, 0, 0)), 1) & eq("se.wc_deny", se_dec(1, 5, 1, 1, se_pk(1, 1, 1, 0)), -220);
  gb &= eq("km.ok", km_gate(2, 17, 1, 1, 3LL | (15LL << 8)), 17) & eq("km.exp_deny", km_gate(5, 17, 5, 5, 3LL | (15LL << 8)), -230);
  sstr(gb ? "AIUEOS_M2_GKI_BINDER_OK exports=16\n" : "AIUEOS_M2_GKI_BINDER_FAIL\n");
  return avb & mm & gb;
}
void aiueos_m2_harness_main(void) {
  out8(0x3f9, 0); out8(0x3fb, 0x80); out8(0x3f8, 1); out8(0x3f9, 0); out8(0x3fb, 3); out8(0x3fa, 0xc7); out8(0x3fc, 0x0b);
  for (uint32_t v = 0; v < 32u; v++) {
    uint64_t a = (uint64_t)(uintptr_t)(aiueos_m2_exc_stubs + v * 16u);
    g_idt[v] = (struct idt_gate){ (uint16_t)a, 8u, 0, 0x8Eu, (uint16_t)(a >> 16), (uint32_t)(a >> 32), 0 };
  }
  struct idt_ptr idtr = { (uint16_t)(sizeof(g_idt) - 1u), (uint64_t)(uintptr_t)g_idt };
  aiueos_m2_load_idt(&idtr);
  sstr("AIUEOS_M2_7735HS_BOOT hw_wx=4k_wp_nxe objects=8 exports=64\n");
  int ok = run_acpi_pcie() & run_nvme_gpt14() & run_net_tls() & run_gpu_hid() & run_m1_aosp();
  if (ok) { sstr("AIUEOS_M2_7735HS_PASS objects=8 exports=64 checks="); si64((i64)g_checks); sstr("\n"); qexit(0x2au); }
  sstr("AIUEOS_M2_7735HS_FAIL checks="); si64((i64)g_checks); sstr("\n"); qexit(0x2bu);
}
