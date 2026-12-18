/* KOTOBA-1048 / KOTOBA-1045 (M1 Real KERNEL.ELF Linkage & Live QEMU Proof)
 *
 * Minimal freestanding x86_64 COM1 harness.
 *
 * IMPORTANT BOUNDARY:
 *   This file contains ZERO AVB2, PMM/VMM/Sched, GKI Syscall, or Binder/Grant
 *   implementation logic. Every single admission, transition, and fail-closed
 *   decision below is computed strictly by calling the real linked ELF64 ET_REL
 *   symbols emitted by the pinned Amu selfhost compiler from:
 *     - lib/kotoba.aiueos/os/aiueos/native/aosp_avb2_ab.kotoba
 *     - lib/kotoba.aiueos/os/aiueos/native/aosp_kernel_mm_sched.kotoba
 *     - lib/kotoba.aiueos/os/aiueos/native/aosp_gki_syscall.kotoba
 *     - lib/kotoba.aiueos/os/aiueos/native/aosp_binder_security.kotoba
 */

#include <stdint.h>

/* -------------------------------------------------------------------------
 * Linked Amu-compiled pure-Kotoba symbols (32 exports across 4 ELF64 .o files)
 * Each Amu x86_64-aiueos-kernel-v1 export shim replenishes its local .data
 * fuel context (4,194,304) in %r9 and follows SysV AMD64 for args 1..5.
 * ------------------------------------------------------------------------- */

/* L1: aosp_avb2_ab.o */
extern int64_t avb_magic_from_bytes(int64_t b0, int64_t b1, int64_t b2, int64_t b3)
    __asm__("avb-magic-from-bytes");
extern int64_t avb_pack_layout(int64_t hdr, int64_t auth, int64_t aux)
    __asm__("avb-pack-layout");
extern int64_t avb_pack_meta(int64_t maj, int64_t min, int64_t alg, int64_t flags, int64_t dlen)
    __asm__("avb-pack-meta");
extern int64_t avb_verify_policy(int64_t meta, int64_t rb_idx, int64_t floor, int64_t loc, int64_t req_pq)
    __asm__("avb-verify-policy");
extern int64_t avb_verify_vbmeta(int64_t magic, int64_t layout, int64_t meta, int64_t rb_idx, int64_t floor)
    __asm__("avb-verify-vbmeta");
extern int64_t slot_pack(int64_t prio, int64_t tries, int64_t succ)
    __asm__("slot-pack");
extern int64_t ab_slot_op(int64_t slot_a, int64_t slot_b, int64_t op, int64_t arg)
    __asm__("ab-slot-op");
extern int64_t ab_boot_step(int64_t slot_a, int64_t slot_b)
    __asm__("ab-boot-step");

/* L2: aosp_kernel_mm_sched.o */
extern int64_t pmm_pack_frame(int64_t pfn, int64_t state, int64_t refcount, int64_t flags)
    __asm__("pmm-pack-frame");
extern int64_t pmm_step(int64_t fw, int64_t op, int64_t rsv_start, int64_t rsv_end, int64_t max_pfn)
    __asm__("pmm-step");
extern int64_t vmm_user_va_limit(int64_t isa)
    __asm__("vmm-user-va-limit");
extern int64_t vmm_admit_mmap(int64_t isa, int64_t va, int64_t len, int64_t prot, int64_t flags)
    __asm__("vmm-admit-mmap");
extern int64_t vmm_admit_mprotect(int64_t isa, int64_t va, int64_t len, int64_t old_vma, int64_t new_prot)
    __asm__("vmm-admit-mprotect");
extern int64_t sched_pack_task(int64_t tid, int64_t state, int64_t prio_flags, int64_t cpu_aff, int64_t fuel_vrun)
    __asm__("sched-pack-task");
extern int64_t sched_step_task(int64_t tw, int64_t op, int64_t arg1, int64_t arg2)
    __asm__("sched-step-task");
extern int64_t sched_select_next(int64_t ta, int64_t tb, int64_t target_cpu)
    __asm__("sched-select-next");

/* L3: aosp_gki_syscall.o */
extern int64_t syscall_canonical_id(int64_t isa, int64_t nr)
    __asm__("syscall-canonical-id");
extern int64_t syscall_required_cap(int64_t cid)
    __asm__("syscall-required-cap");
extern int64_t wx_check(int64_t prot)
    __asm__("wx-check");
extern int64_t handle_pack(int64_t hid, int64_t hgen, int64_t sgen, int64_t max_h)
    __asm__("handle-pack");
extern int64_t handle_admit(int64_t hid, int64_t hgen, int64_t sgen, int64_t max_h)
    __asm__("handle-admit");
extern int64_t handle_advance_gen(int64_t cur_gen)
    __asm__("handle-advance-gen");
extern int64_t grant_intersect(int64_t req_mask, int64_t pol_mask)
    __asm__("grant-intersect");
extern int64_t syscall_route(int64_t isa, int64_t nr, int64_t grant_mask, int64_t arg_prot, int64_t hword)
    __asm__("syscall-route");

/* L4: aosp_binder_security.o */
extern int64_t binder_pack_tx(int64_t magic16, int64_t code, int64_t flags, int64_t proto_ver)
    __asm__("binder-pack-tx");
extern int64_t binder_pack_payload(int64_t data_sz, int64_t off_sz, int64_t handle)
    __asm__("binder-pack-payload");
extern int64_t binder_pack_endpoint(int64_t uid, int64_t domain, int64_t aux)
    __asm__("binder-pack-endpoint");
extern int64_t binder_verify_tx(int64_t tx, int64_t payload, int64_t caller, int64_t callee)
    __asm__("binder-verify-tx");
extern int64_t ashmem_admit(int64_t size, int64_t prot, int64_t cap_mask, int64_t cur_state, int64_t op)
    __asm__("ashmem-admit");
extern int64_t selinux_pack_grant(int64_t grant_mask, int64_t profile, int64_t wc_flag, int64_t revoked)
    __asm__("selinux-pack-grant");
extern int64_t selinux_grant_decide(int64_t scontext, int64_t tcontext, int64_t tclass, int64_t perm, int64_t gp)
    __asm__("selinux-grant-decide");
extern int64_t keymint_gate(int64_t op, int64_t slot_handle, int64_t caller_dom, int64_t owner_dom, int64_t alg_grant)
    __asm__("keymint-gate");

/* Linker-defined W^X region symbols & entry IDT helpers */
extern uint8_t aiueos_m1_text_start[];
extern uint8_t aiueos_m1_text_end[];
extern uint8_t aiueos_m1_rodata_start[];
extern uint8_t aiueos_m1_rodata_end[];
extern uint8_t aiueos_m1_data_start[];
extern uint8_t aiueos_m1_bss_end[];
extern uint8_t aiueos_m1_exc_stubs[];
extern void aiueos_m1_load_idt(const void *idtr);

/* -------------------------------------------------------------------------
 * Minimal COM1 (0x3F8) serial I/O, IDT setup, and QEMU isa-debug-exit (0xF4)
 * ------------------------------------------------------------------------- */

struct __attribute__((packed)) idt_gate {
  uint16_t offset_low;
  uint16_t selector;
  uint8_t ist;
  uint8_t attributes;
  uint16_t offset_mid;
  uint32_t offset_high;
  uint32_t reserved;
};

struct __attribute__((packed)) idt_ptr {
  uint16_t limit;
  uint64_t base;
};

static struct idt_gate m1_idt[32];

static inline void out8(uint16_t port, uint8_t value) {
  __asm__ volatile("outb %0, %1" : : "a"(value), "Nd"(port));
}

static inline uint8_t in8(uint16_t port) {
  uint8_t value;
  __asm__ volatile("inb %1, %0" : "=a"(value) : "Nd"(port));
  return value;
}

static void serial_init(void) {
  out8(0x3f8 + 1, 0x00);
  out8(0x3f8 + 3, 0x80);
  out8(0x3f8 + 0, 0x01);
  out8(0x3f8 + 1, 0x00);
  out8(0x3f8 + 3, 0x03);
  out8(0x3f8 + 2, 0xc7);
  out8(0x3f8 + 4, 0x0b);
}

static void serial_putc(char c) {
  uint32_t budget = 1000000u;
  while (!(in8(0x3f8 + 5) & 0x20u) && --budget) {}
  if (budget) out8(0x3f8, (uint8_t)c);
}

static void serial_str(const char *s) {
  while (*s) {
    if (*s == '\n') serial_putc('\r');
    serial_putc(*s++);
  }
}

static void serial_i64(int64_t v) {
  uint64_t mag;
  if (v < 0) {
    serial_putc('-');
    mag = (uint64_t)(-(v + 1)) + 1u;
  } else {
    mag = (uint64_t)v;
  }
  char buf[24];
  uint32_t n = 0;
  do {
    buf[n++] = (char)('0' + (mag % 10u));
    mag /= 10u;
  } while (mag);
  while (n--) serial_putc(buf[n]);
}

static void serial_hex64(uint64_t v) {
  static const char hex[] = "0123456789abcdef";
  serial_str("0x");
  int started = 0;
  for (int shift = 60; shift >= 0; shift -= 4) {
    uint8_t nib = (uint8_t)((v >> shift) & 0xfu);
    if (nib || started || shift == 0) {
      started = 1;
      serial_putc(hex[nib]);
    }
  }
}

__attribute__((noreturn)) static void qemu_exit(uint32_t code) {
  __asm__ volatile("outl %0, $0xf4" : : "a"(code));
  __asm__ volatile("cli");
  for (;;) __asm__ volatile("hlt");
}

static void install_exception_idt(void) {
  for (uint32_t v = 0; v < 32u; v++) {
    uint64_t addr = (uint64_t)(uintptr_t)(aiueos_m1_exc_stubs + (v * 16u));
    m1_idt[v].offset_low = (uint16_t)addr;
    m1_idt[v].selector = 0x08u;
    m1_idt[v].ist = 0;
    m1_idt[v].attributes = 0x8Eu;
    m1_idt[v].offset_mid = (uint16_t)(addr >> 16);
    m1_idt[v].offset_high = (uint32_t)(addr >> 32);
    m1_idt[v].reserved = 0;
  }
  struct idt_ptr idtr = { (uint16_t)(sizeof(m1_idt) - 1u), (uint64_t)(uintptr_t)m1_idt };
  aiueos_m1_load_idt(&idtr);
}

void aiueos_m1_report_exception(uint64_t vec, uint64_t err, uint64_t rip, uint64_t cr2) {
  serial_str("AIUEOS_M1_KERNEL_ELF_EXCEPTION vec=");
  serial_i64((int64_t)vec);
  serial_str(" err=");
  serial_hex64(err);
  serial_str(" rip=");
  serial_hex64(rip);
  serial_str(" cr2=");
  serial_hex64(cr2);
  serial_str("\nAIUEOS_M1_KERNEL_ELF_FAIL reason=cpu-exception\n");
  qemu_exit(0x2cu); /* QEMU exit code (0x2c << 1) | 1 = 89 */
}

static uint32_t g_checks = 0;

static int expect_eq(const char *tag, int64_t got, int64_t want) {
  g_checks++;
  if (got == want) return 1;
  serial_str("AIUEOS_M1_CHECK_MISMATCH check=");
  serial_str(tag);
  serial_str(" got=");
  serial_i64(got);
  serial_str(" want=");
  serial_i64(want);
  serial_str("\n");
  return 0;
}

/* -------------------------------------------------------------------------
 * Suite 1: L1 aosp_avb2_ab.o (all 8 exported symbols)
 * ------------------------------------------------------------------------- */
static int run_suite_avb2(void) {
  int ok = 1;
  int64_t magic = avb_magic_from_bytes(65, 86, 66, 48);
  ok &= expect_eq("avb.magic", magic, 1096172080LL);

  int64_t layout = avb_pack_layout(256, 4096, 2048);
  int64_t meta_pq = avb_pack_meta(1, 3, 7, 0, 64);
  int64_t meta_rsa = avb_pack_meta(1, 3, 2, 0, 32);
  int64_t meta_tampered = avb_pack_meta(1, 3, 7, 2, 64);

  ok &= expect_eq("avb.pos_vbmeta", avb_verify_vbmeta(magic, layout, meta_pq, 42, 42), 0);
  ok &= expect_eq("avb.pos_pq_policy", avb_verify_policy(meta_pq, 42, 42, 0, 1), 0);
  ok &= expect_eq("avb.neg_rollback", avb_verify_vbmeta(magic, layout, meta_pq, 41, 42), -106);
  ok &= expect_eq("avb.neg_non_pq", avb_verify_policy(meta_rsa, 42, 42, 0, 1), -104);
  ok &= expect_eq("avb.neg_tampered_flags", avb_verify_vbmeta(magic, layout, meta_tampered, 42, 42), -105);
  ok &= expect_eq("avb.neg_bad_magic", avb_verify_vbmeta(1096172081LL, layout, meta_pq, 42, 42), -101);

  int64_t slot_a_ex = slot_pack(15, 0, 0);
  int64_t slot_b_ok = slot_pack(14, 0, 1);
  ok &= expect_eq("ab.slot_a_not_bootable", ab_slot_op(slot_a_ex, 0, 6, 0), 0);
  ok &= expect_eq("ab.slot_b_bootable", ab_slot_op(slot_b_ok, 0, 6, 0), 1);
  ok &= expect_eq("ab.select_slot_b", ab_slot_op(slot_a_ex, slot_b_ok, 1, 0), 1);

  int64_t step = ab_boot_step(slot_a_ex, slot_b_ok);
  ok &= expect_eq("ab.step_selected", step & 0xFFLL, 1);
  ok &= expect_eq("ab.step_scrub_a", (step >> 8) & 0xFFFLL, 256);
  ok &= expect_eq("ab.step_keep_b", (step >> 20) & 0xFFFLL, 398);
  ok &= expect_eq("ab.step_fallback", (step >> 32) & 1LL, 1);

  if (ok) {
    serial_str("AIUEOS_M1_AVB2_OK exports=8 pq_alg=7 rollback_refused=-106 ab_fallback=1\n");
  } else {
    serial_str("AIUEOS_M1_AVB2_FAIL\n");
  }
  return ok;
}

/* -------------------------------------------------------------------------
 * Suite 2: L2 aosp_kernel_mm_sched.o (all 8 exported symbols)
 * ------------------------------------------------------------------------- */
static int run_suite_mm_sched(void) {
  int ok = 1;

  int64_t fw_free = pmm_pack_frame(512, 0, 0, 0);
  int64_t fw_rsv = pmm_pack_frame(260, 0, 0, 0);
  int64_t fw_alloc = pmm_step(fw_free, 1, 256, 320, 65536);
  int64_t fw_cow = pmm_step(fw_alloc, 2, 256, 320, 65536);
  int64_t fw_fault = pmm_step(fw_cow, 3, 256, 320, 65536);

  ok &= expect_eq("pmm.alloc_state", (fw_alloc >> 24) & 7LL, 1);
  ok &= expect_eq("pmm.cow_ref", (fw_cow >> 27) & 65535LL, 2);
  ok &= expect_eq("pmm.fault_dirty", ((fw_fault >> 43) & 255LL) & 2LL, 2);
  ok &= expect_eq("pmm.neg_double_free", pmm_step(fw_free, 4, 256, 320, 65536), -203);
  ok &= expect_eq("pmm.neg_reserved", pmm_step(fw_rsv, 1, 256, 320, 65536), -202);

  ok &= expect_eq("vmm.limit_a64", vmm_user_va_limit(1), 549755809792LL);
  ok &= expect_eq("vmm.limit_x64", vmm_user_va_limit(2), 140737488351232LL);
  ok &= expect_eq("vmm.neg_bad_isa", vmm_user_va_limit(99), -210);

  ok &= expect_eq("vmm.pos_mmap_guard", vmm_admit_mmap(2, 0x10000, 0x4000, 3, 1 | 4 | 16), 6);
  ok &= expect_eq("vmm.neg_rwx_mmap", vmm_admit_mmap(2, 0x10000, 0x4000, 6, 1 | 4), -214);
  ok &= expect_eq("vmm.neg_null_va", vmm_admit_mmap(2, 0, 0x1000, 1, 1 | 4), -213);

  int64_t ro_sticky = vmm_admit_mprotect(2, 0x10000, 0x4000, 3, 1);
  ok &= expect_eq("vmm.pos_mprotect_ro", ro_sticky, 9);
  ok &= expect_eq("vmm.neg_w_to_x", vmm_admit_mprotect(2, 0x10000, 0x4000, ro_sticky, 5), -214);

  int64_t t1 = sched_pack_task(10, 1, 2, 0 | (3LL << 3), 100 | (10LL << 14));
  int64_t t2 = sched_pack_task(20, 1, 3, 0 | (3LL << 3), 100 | (50LL << 14));
  int64_t t_rt = sched_pack_task(30, 1, 5 | 8, 0 | (15LL << 3), 100);
  ok &= expect_eq("sched.select_high", sched_select_next(t1, t2, 0), 20);
  int64_t t1_mig = sched_step_task(t1, 3, 1, 0);
  ok &= expect_eq("sched.migrate_ok", (t1_mig >> 18) & 7LL, 1);
  ok &= expect_eq("sched.neg_pinned_mig", sched_step_task(t_rt, 3, 1, 0), -224);

  if (ok) {
    serial_str("AIUEOS_M1_MM_SCHED_OK exports=8 wx_refused=-214 pinned_mig_refused=-224\n");
  } else {
    serial_str("AIUEOS_M1_MM_SCHED_FAIL\n");
  }
  return ok;
}

/* -------------------------------------------------------------------------
 * Suite 3: L3 aosp_gki_syscall.o (all 8 exported symbols)
 * ------------------------------------------------------------------------- */
static int run_suite_gki_syscall(void) {
  int ok = 1;

  ok &= expect_eq("gki.x64_mmap_id", syscall_canonical_id(2, 9), 5);
  ok &= expect_eq("gki.a64_mmap_id", syscall_canonical_id(1, 222), 5);
  ok &= expect_eq("gki.neg_enosys", syscall_canonical_id(2, 999), -38);
  ok &= expect_eq("gki.socket_cap", syscall_required_cap(19), 81920);
  ok &= expect_eq("gki.wx_rx_ok", wx_check(5), 0);
  ok &= expect_eq("gki.wx_rwx_deny", wx_check(6), -13);

  int64_t h_ok = handle_pack(7, 3, 3, 1024);
  int64_t h_aba = handle_pack(7, 3, 4, 1024);
  ok &= expect_eq("gki.handle_ok", handle_admit(7, 3, 3, 1024), 0);
  ok &= expect_eq("gki.handle_aba", handle_admit(7, 3, 4, 1024), -9);
  ok &= expect_eq("gki.gen_adv", handle_advance_gen(3), 4);
  ok &= expect_eq("gki.gen_retire", handle_advance_gen(65535), -1);
  ok &= expect_eq("gki.grant_int", grant_intersect(0x1FFFF, 0x14011), 0x14011);

  ok &= expect_eq("gki.route_read_ok", syscall_route(2, 0, 0x1, 0, h_ok), 1);
  ok &= expect_eq("gki.route_mmap_rx", syscall_route(2, 9, 0x10, 5, 0), 5);
  ok &= expect_eq("gki.route_sock_gc", syscall_route(2, 41, 0x14000, 0, 0), 19);
  ok &= expect_eq("gki.neg_route_rwx", syscall_route(2, 9, 0x10, 6, 0), -13);
  ok &= expect_eq("gki.neg_route_aba", syscall_route(2, 0, 0x1, 0, h_aba), -9);
  ok &= expect_eq("gki.neg_route_gc_deny", syscall_route(2, 41, 0xFFFF, 0, 0), -1);

  if (ok) {
    serial_str("AIUEOS_M1_GKI_SYSCALL_OK exports=8 rwx_refused=-13 gc_egress_refused=-1\n");
  } else {
    serial_str("AIUEOS_M1_GKI_SYSCALL_FAIL\n");
  }
  return ok;
}

/* -------------------------------------------------------------------------
 * Suite 4: L4 aosp_binder_security.o (all 8 exported symbols)
 * ------------------------------------------------------------------------- */
static int run_suite_binder_grant(void) {
  int ok = 1;

  int64_t tx = binder_pack_tx(0x424E, 1, 0, 1);
  int64_t payload = binder_pack_payload(64, 8, 5);
  int64_t caller_ok = binder_pack_endpoint(10042, 1, 1);
  int64_t callee_ok = binder_pack_endpoint(1000, 5, 1);
  int64_t caller_spoof = binder_pack_endpoint(1000, 1, 1);

  ok &= expect_eq("binder.pos_tx", binder_verify_tx(tx, payload, caller_ok, callee_ok), 0);
  ok &= expect_eq("binder.neg_uid_spoof", binder_verify_tx(tx, payload, caller_spoof, callee_ok), -204);

  ok &= expect_eq("ashmem.pos_create", ashmem_admit(8192, 3, 16, 0, 1), 1);
  ok &= expect_eq("ashmem.neg_rwx", ashmem_admit(8192, 6, 16, 0, 1), -212);
  ok &= expect_eq("ashmem.neg_purge_pinned", ashmem_admit(8192, 3, 16, 1, 4), -216);

  int64_t gp_ok = selinux_pack_grant(1, 1, 0, 0);
  int64_t gp_wc = selinux_pack_grant(1, 1, 1, 0);
  int64_t gp_diag = selinux_pack_grant(127, 2, 0, 0);
  ok &= expect_eq("selinux.pos_admit", selinux_grant_decide(1, 5, 1, 1, gp_ok), 1);
  ok &= expect_eq("selinux.neg_prod_wc", selinux_grant_decide(1, 5, 1, 1, gp_wc), -220);
  ok &= expect_eq("selinux.neg_export_raw", selinux_grant_decide(1, 6, 5, 64, gp_diag), -221);

  int64_t km_alg_ok = 3LL | (15LL << 8);
  int64_t km_alg_exp = 3LL | (15LL << 8) | (1LL << 16);
  ok &= expect_eq("keymint.pos_sign_mldsa65", keymint_gate(2, 17, 1, 1, km_alg_ok), 17);
  ok &= expect_eq("keymint.neg_export_op", keymint_gate(5, 17, 5, 5, km_alg_ok), -230);
  ok &= expect_eq("keymint.neg_export_flag", keymint_gate(2, 17, 1, 1, km_alg_exp), -230);

  if (ok) {
    serial_str("AIUEOS_M1_BINDER_GRANT_OK exports=8 key_export_refused=-230 wildcard_refused=-220\n");
  } else {
    serial_str("AIUEOS_M1_BINDER_GRANT_FAIL\n");
  }
  return ok;
}

void aiueos_m1_harness_main(void) {
  serial_init();
  install_exception_idt();

  serial_str("AIUEOS_M1_KERNEL_ELF_BOOT hw_wx=4k_wp_nxe text=");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_text_start);
  serial_str("..");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_text_end);
  serial_str(" rodata=");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_rodata_start);
  serial_str("..");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_rodata_end);
  serial_str(" data=");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_data_start);
  serial_str("..");
  serial_hex64((uint64_t)(uintptr_t)aiueos_m1_bss_end);
  serial_str("\n");

  int ok = 1;
  ok &= run_suite_avb2();
  ok &= run_suite_mm_sched();
  ok &= run_suite_gki_syscall();
  ok &= run_suite_binder_grant();

  if (ok) {
    serial_str("AIUEOS_M1_KERNEL_ELF_PASS objects=4 exports=32 checks=");
    serial_i64((int64_t)g_checks);
    serial_str("\n");
    qemu_exit(0x2au); /* isa-debug-exit -> QEMU status (0x2a << 1) | 1 = 85 */
  } else {
    serial_str("AIUEOS_M1_KERNEL_ELF_FAIL checks=");
    serial_i64((int64_t)g_checks);
    serial_str("\n");
    qemu_exit(0x2bu); /* isa-debug-exit -> QEMU status (0x2b << 1) | 1 = 87 */
  }
}
