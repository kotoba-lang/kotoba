/* model-handoff-validate built on amu's native object route (KOTOBA-1047)
   against the committed kotoba-compiler/1 object (same ABI). Tests valid
   192-byte handoff records, single-field mutations across every clause
   (boot, magic halves, version, model_base, model_size, parts, format, flags,
   paging_base, paging_pages, APIC hole, PDPT count, 32-byte digest bytes,
   GGUF magic/version, header flag, record length, null pointer) plus 5000
   randomized records through the #UD guard. */
#include "diff.h"
extern int64_t kotoba_aiueos_model_handoff_validate(int64_t, int64_t);
extern int64_t kotoba_aiueos_model_handoff_validate_native(int64_t, int64_t);
static uint8_t r0[256], r1[256], r2[256];
static void put32(uint8_t *b, int at, uint32_t v) {
  b[at] = (uint8_t)v; b[at+1] = (uint8_t)(v >> 8);
  b[at+2] = (uint8_t)(v >> 16); b[at+3] = (uint8_t)(v >> 24);
}
static void put64(uint8_t *b, int at, uint64_t v) {
  put32(b, at, (uint32_t)v); put32(b, at + 4, (uint32_t)(v >> 32));
}
static void make_valid(uint8_t *b) {
  for (int i = 0; i < 256; i++) b[i] = 0;
  b[0] = 1; b[1] = 1;
  put32(b, 8, 0x4f53424fu); put32(b, 12, 0x41495545u);
  put64(b, 16, 4 + (rnd() % 3));
  uint64_t base = (4ull + (rnd() % 40)) * 0x40000000ull + (rnd() % 64) * 0x200000ull;
  uint64_t sz = (1ull + (rnd() % 1024)) * 0x200000ull;
  put64(b, 24, base); put64(b, 32, sz);
  uint32_t parts = 1u + (uint32_t)(rnd() % 8);
  put32(b, 40, parts); put32(b, 44, 1u);
  put64(b, 48, 3ull);
  put64(b, 56, (1ull + (rnd() % 200000)) * 4096ull);
  put64(b, 64, 16ull);
  put64(b, 72, sz); put32(b, 80, parts);
  for (int i = 0; i < 32; i++) { uint8_t x = (uint8_t)rnd(); b[88 + i] = b[120 + i] = x; }
  b[152] = 'G'; b[153] = 'G'; b[154] = 'U'; b[155] = 'F';
  put32(b, 156, 3u);
}
static void check_case(const uint8_t *buf, int64_t len, int null_r) {
  for (int i = 0; i < 256; i++) r1[i] = r2[i] = buf[i];
  int64_t a = null_r ? 0 : (int64_t)(uintptr_t)r1;
  int64_t b = null_r ? 0 : (int64_t)(uintptr_t)r2;
  int64_t v1 = guarded_call((void *)kotoba_aiueos_model_handoff_validate, a, len, 0, 0, 0);
  int t1 = (int)guard_trapped;
  int64_t v2 = guarded_call((void *)kotoba_aiueos_model_handoff_validate_native, b, len, 0, 0, 0);
  int t2 = (int)guard_trapped;
  int eq = (v1 == v2 && t1 == t2);
  for (int i = 0; i < 256; i++) if (r1[i] != r2[i] || r1[i] != buf[i]) eq = 0;
  n_all++; if (t1) n_trap++; else if (v1 != 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)len, 8); hex((uint64_t)null_r, 1);
    hex((uint64_t)v1, 16); hex((uint64_t)t1, 1); hex((uint64_t)v2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
void test_main(void) {
  guard_init(); puts_("MHVDIFF\n");
  static const int64_t lens[] = {-1, 0, 191, 192, 193, 512};
  for (unsigned i = 0; i < sizeof(lens)/sizeof(lens[0]); i++) {
    make_valid(r0);
    check_case(r0, lens[i], 0);
  }
  make_valid(r0); check_case(r0, 192, 1); check_case(r0, 191, 1);
  for (int bit = 0; bit < 32; bit++) {
    make_valid(r0); r0[88 + bit] ^= 1; check_case(r0, 192, 0);
  }
  for (unsigned k = 0; k < 5000; k++) {
    make_valid(r0);
    unsigned m = (unsigned)(k % 25);
    if (m == 1) r0[0] = 0;
    else if (m == 2) r0[1] = 0;
    else if (m == 3) r0[8] ^= 1;
    else if (m == 4) r0[12] ^= 1;
    else if (m == 5) put64(r0, 16, (k & 1) ? 3 : (uint64_t)-1);
    else if (m == 6) put64(r0, 24, 0);
    else if (m == 7) put64(r0, 24, 0x40000000ull + 4096ull);
    else if (m == 8) put64(r0, 24, 0xC0000000ull);
    else if (m == 9) put64(r0, 32, 0);
    else if (m == 10) { put64(r0, 32, 0x500000000ull); put64(r0, 72, 0x500000000ull); }
    else if (m == 11) put64(r0, 72, 12345ull);
    else if (m == 12) put32(r0, 80, 999u);
    else if (m == 13) put32(r0, 44, 2u);
    else if (m == 14) put64(r0, 48, 2ull);
    else if (m == 15) put64(r0, 56, 0);
    else if (m == 16) put64(r0, 56, 0x40000000ull);
    else if (m == 17) put64(r0, 56, 4097ull);
    else if (m == 18) { put64(r0, 16, 4ull); put64(r0, 64, 15ull); }
    else if (m == 19) { put64(r0, 16, 5ull); put64(r0, 64, 32ull); }
    else if (m == 20) r0[120 + (rnd() % 32)] ^= (uint8_t)(1 + (rnd() % 255));
    else if (m == 21) r0[152 + (rnd() % 4)] ^= 1;
    else if (m == 22) put32(r0, 156, (k & 1) ? 2u : 4u);
    else if (m == 23) put64(r0, 24, 0x80000000ull); /* 2 GiB, valid if size <= 1 GiB */
    check_case(r0, 192, (k % 331 == 5) ? 1 : 0);
  }
  report();
}
