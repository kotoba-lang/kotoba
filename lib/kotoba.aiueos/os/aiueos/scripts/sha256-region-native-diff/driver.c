/* sha256-region built on amu's native object route (KOTOBA-1047) against the
   committed kotoba-compiler/1 object (same ABI). Covers FIPS 180-4 B.1/B.2,
   block/tail boundaries (0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 512,
   12288, 65536, 131080, full 1048576-byte 1 MiB ceiling, and 1048577 refusal),
   refusals 1..3, null pointers, and 200 randomized inputs through the #UD guard. */
#include "diff.h"
extern int64_t kotoba_aiueos_sha256_region(int64_t, int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_sha256_region_native(int64_t, int64_t, int64_t, int64_t);
static uint8_t s1[544], s2[544];
static uint8_t msg[1048576];
static void check_case(int64_t st_len, int64_t src_len, int null_st, int null_src) {
  for (int i = 0; i < 544; i++) s1[i] = s2[i] = (uint8_t)rnd();
  int64_t a_st = null_st ? 0 : (int64_t)(uintptr_t)(s1 + 16);
  int64_t b_st = null_st ? 0 : (int64_t)(uintptr_t)(s2 + 16);
  int64_t a_src = null_src ? 0 : (int64_t)(uintptr_t)msg;
  int64_t r1 = guarded_call((void *)kotoba_aiueos_sha256_region, a_st, st_len, a_src, src_len, 0);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_sha256_region_native, b_st, st_len, a_src, src_len, 0);
  int t2 = (int)guard_trapped;
  int eq = (r1 == r2 && t1 == t2);
  for (int i = 0; i < 544; i++) if (s1[i] != s2[i]) eq = 0;
  n_all++; if (t1) n_trap++; else if (r1 != 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)st_len, 4); hex((uint64_t)src_len, 8);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
void test_main(void) {
  guard_init(); puts_("SHAREGDIFF\n");
  for (unsigned i = 0; i < sizeof(msg); i++) msg[i] = (uint8_t)((i * 131u + 17u) & 255u);
  msg[0] = 'a'; msg[1] = 'b'; msg[2] = 'c';
  check_case(512, 3, 0, 0);
  static const char b2[] = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
  for (int i = 0; i < 56; i++) msg[i] = (uint8_t)b2[i];
  check_case(512, 56, 0, 0);
  static const int64_t lens[] = {
    -1, 0, 1, 2, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129,
    511, 512, 513, 4096, 12288, 65536, 131080, 1048576, 1048577
  };
  for (unsigned i = 0; i < sizeof(lens)/sizeof(lens[0]); i++) {
    check_case(512, lens[i], 0, 0);
  }
  static const int64_t st_lens[] = {-1, 0, 511, 512, 513, 1024};
  for (unsigned i = 0; i < 6; i++) check_case(st_lens[i], 64, 0, 0);
  check_case(512, 3, 1, 0);
  check_case(512, 3, 0, 1);
  check_case(512, 0, 0, 1);
  check_case(511, 3, 1, 1);
  for (unsigned k = 0; k < 200; k++) {
    int64_t len = (int64_t)(rnd() % 1024);
    for (int64_t i = 0; i < len; i++) msg[i] = (uint8_t)rnd();
    int64_t sl = (k % 17 == 0) ? 511 : (k % 19 == 0) ? 1024 : 512;
    check_case(sl, len, 0, 0);
  }
  report();
}
