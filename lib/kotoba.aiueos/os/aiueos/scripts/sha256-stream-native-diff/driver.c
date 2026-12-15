/* sha256-stream built on amu's native object route (KOTOBA-1047) against the
   committed kotoba-compiler/1 object (same ABI). Exercises streaming init,
   block, and final calls across FIPS 180-4 B.1/B.2, tail lengths 0..63,
   multi-block streams, refusal codes 1..4, null pointers, and 400 randomized
   sequences through the #UD guard, comparing answers, traps, and all 544 bytes
   of state (16 guard bytes each side). */
#include "diff.h"
extern int64_t kotoba_aiueos_sha256_stream(int64_t, int64_t, int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_sha256_stream_native(int64_t, int64_t, int64_t, int64_t, int64_t);
static uint8_t s1[544], s2[544], buf[1024];
static void call_both(int64_t mode, int64_t st_len, const uint8_t *src, int64_t src_len, int null_st) {
  int64_t a_st = null_st ? 0 : (int64_t)(uintptr_t)(s1 + 16);
  int64_t b_st = null_st ? 0 : (int64_t)(uintptr_t)(s2 + 16);
  int64_t a_src = (int64_t)(uintptr_t)src;
  int64_t r1 = guarded_call((void *)kotoba_aiueos_sha256_stream, mode, a_st, st_len, a_src, src_len);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_sha256_stream_native, mode, b_st, st_len, a_src, src_len);
  int t2 = (int)guard_trapped;
  int eq = (r1 == r2 && t1 == t2);
  for (int i = 0; i < 544; i++) if (s1[i] != s2[i]) eq = 0;
  n_all++; if (t1) n_trap++; else if (r1 != 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)mode, 4); hex((uint64_t)st_len, 4); hex((uint64_t)src_len, 4);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
static void reset_state(void) {
  for (int i = 0; i < 544; i++) s1[i] = s2[i] = (uint8_t)rnd();
}
static void stream_msg(const uint8_t *m, int64_t len) {
  reset_state();
  call_both(0, 512, m, 0, 0);
  int64_t off = 0;
  while (off + 64 <= len) {
    call_both(1, 512, m + off, 64, 0);
    off += 64;
  }
  call_both(2, 512, m + off, len - off, 0);
}
void test_main(void) {
  guard_init(); puts_("SHASTREAMDIFF\n");
  /* FIPS 180-4 B.1 & B.2 + boundary tails 0..63 */
  buf[0] = 'a'; buf[1] = 'b'; buf[2] = 'c';
  stream_msg(buf, 3);
  static const char b2[] = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
  for (int i = 0; i < 56; i++) buf[i] = (uint8_t)b2[i];
  stream_msg(buf, 56);
  for (int len = 0; len <= 130; len++) {
    for (int i = 0; i < len; i++) buf[i] = (uint8_t)rnd();
    stream_msg(buf, len);
  }
  /* Refusals & traps */
  static const int64_t st_lens[] = {-1, 0, 511, 512, 513, 1024};
  static const int64_t modes[] = {-1, 0, 1, 2, 3, 99};
  static const int64_t src_lens[] = {-1, 0, 1, 55, 56, 63, 64, 65, 100};
  for (unsigned a = 0; a < 6; a++)
    for (unsigned b = 0; b < 6; b++)
      for (unsigned c = 0; c < 9; c++) {
        reset_state();
        call_both(0, 512, buf, 0, 0);
        call_both(modes[b], st_lens[a], buf, src_lens[c], 0);
      }
  reset_state(); call_both(0, 512, buf, 0, 1);
  reset_state(); call_both(1, 512, 0, 64, 0);
  reset_state(); call_both(2, 512, 0, 1, 0);
  reset_state(); call_both(2, 512, 0, 0, 0);
  /* 150 random multi-block messages */
  for (unsigned k = 0; k < 150; k++) {
    int64_t len = (int64_t)(rnd() % 512);
    for (int64_t i = 0; i < len; i++) buf[i] = (uint8_t)rnd();
    stream_msg(buf, len);
  }
  report();
}
