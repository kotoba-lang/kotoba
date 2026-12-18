/* micro-infer-next built on amu's native object route (KOTOBA-1047) against the
   committed kotoba-compiler/1 object (same ABI). Tests all 27 vocabulary chars,
   out-of-vocabulary bytes, boundary lengths (-1, 0, 1, 64, 65, 512, 513), null
   prompt/out pointers, and 4000 randomized prompts through the #UD guard,
   comparing return values, traps, all 24 bytes around out (8 guard bytes each
   side), and prompt immutability. */
#include "diff.h"
extern int64_t kotoba_aiueos_micro_infer_next(int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_micro_infer_next_native(int64_t, int64_t, int64_t);
static uint8_t p0[600], p1[600], p2[600], o1[24], o2[24];
static void check_case(const uint8_t *buf, int64_t len, int null_p, int null_o) {
  for (int i = 0; i < 600; i++) p1[i] = p2[i] = buf[i];
  for (int i = 0; i < 24; i++) o1[i] = o2[i] = (uint8_t)rnd();
  int64_t ap = null_p ? 0 : (int64_t)(uintptr_t)p1;
  int64_t bp = null_p ? 0 : (int64_t)(uintptr_t)p2;
  int64_t ao = null_o ? 0 : (int64_t)(uintptr_t)(o1 + 8);
  int64_t bo = null_o ? 0 : (int64_t)(uintptr_t)(o2 + 8);
  int64_t r1 = guarded_call((void *)kotoba_aiueos_micro_infer_next, ap, len, ao, 0, 0);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_micro_infer_next_native, bp, len, bo, 0, 0);
  int t2 = (int)guard_trapped;
  int eq = (r1 == r2 && t1 == t2);
  for (int i = 0; i < 24; i++) if (o1[i] != o2[i]) eq = 0;
  for (int i = 0; i < 600; i++) if (p1[i] != p2[i] || p1[i] != buf[i]) eq = 0;
  n_all++; if (t1) n_trap++; else if (r1 != 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)len, 8); hex((uint64_t)null_p, 1); hex((uint64_t)null_o, 1);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
void test_main(void) {
  guard_init(); puts_("MINDIFF\n");
  static const uint8_t singles[] = {
    32, 'a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s','t','u','v','w','x','y','z',
    0, 31, 33, 'A', 'Z', 96, 123, 255
  };
  for (unsigned i = 0; i < sizeof(singles); i++) {
    for (int j = 0; j < 600; j++) p0[j] = (uint8_t)rnd();
    p0[0] = singles[i];
    check_case(p0, 1, 0, 0);
  }
  static const int64_t lens[] = {-1, 0, 1, 2, 63, 64, 65, 512, 513};
  for (unsigned i = 0; i < sizeof(lens) / sizeof(lens[0]); i++) {
    for (int j = 0; j < 600; j++) p0[j] = 'a';
    check_case(p0, lens[i], 0, 0);
  }
  p0[0] = 'a';
  check_case(p0, 1, 1, 0);
  check_case(p0, 1, 0, 1);
  check_case(p0, 0, 1, 1);
  for (unsigned k = 0; k < 4000; k++) {
    int64_t len = (k % 20 == 0) ? (int64_t)(rnd() % 70) : (int64_t)(1 + rnd() % 64);
    for (int j = 0; j < 600; j++) p0[j] = (uint8_t)rnd();
    for (int64_t j = 0; j < len && j < 600; j++) {
      unsigned v = (unsigned)(rnd() % 27);
      p0[j] = (v == 0) ? 32 : (uint8_t)('a' + v - 1);
    }
    if (k % 5 == 0 && len > 0) p0[rnd() % (uint64_t)len] = (uint8_t)(rnd() & 255);
    int null_p = (k % 211 == 3) ? 1 : 0;
    int null_o = (k % 211 == 7) ? 1 : 0;
    check_case(p0, len, null_p, null_o);
  }
  report();
}
