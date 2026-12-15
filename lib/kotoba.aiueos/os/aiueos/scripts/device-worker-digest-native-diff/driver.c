/* device-worker-digest built on amu's native object route (KOTOBA-1047)
   against the committed kotoba-compiler/1 object. The native export takes
   `tok_bytes` right after `tok` (the route admits a window only with its
   paired byte length) and is called with `4 * tok_count`; this driver also
   verifies that mismatched `tok_bytes != 4 * tok_count` is refused with -4
   and nothing written. Covers kernel/main.c cases (4 tokens, 3 tokens, max
   32768 tokens = 131080 canonical bytes), boundaries, refusals -1..-3, null
   pointers, and 150 randomized token arrays through the #UD guard. */
#include "diff.h"
extern int64_t kotoba_aiueos_device_worker_digest(int64_t, int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_device_worker_digest_native(int64_t, int64_t, int64_t, int64_t, int64_t);
static uint8_t s1[544], s2[544];
static uint8_t tok[32768 * 4];
static unsigned n_len_refused;
static void put_be32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16);
  p[2] = (uint8_t)(v >> 8);  p[3] = (uint8_t)v;
}
static void check_case(int64_t st_len, int64_t tok_count, uint32_t max_tok, int null_st, int null_tok) {
  for (int i = 0; i < 544; i++) s1[i] = s2[i] = (uint8_t)rnd();
  put_be32(s1 + 16 + 460, max_tok);
  put_be32(s2 + 16 + 460, max_tok);
  int64_t a_st = null_st ? 0 : (int64_t)(uintptr_t)(s1 + 16);
  int64_t b_st = null_st ? 0 : (int64_t)(uintptr_t)(s2 + 16);
  int64_t a_tok = null_tok ? 0 : (int64_t)(uintptr_t)tok;
  int64_t r1 = guarded_call((void *)kotoba_aiueos_device_worker_digest, a_st, st_len, a_tok, tok_count, 0);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_device_worker_digest_native, b_st, st_len, a_tok, tok_count * 4, tok_count);
  int t2 = (int)guard_trapped;
  int eq = (r1 == r2 && t1 == t2);
  for (int i = 0; i < 544; i++) if (s1[i] != s2[i]) eq = 0;
  n_all++; if (t1) n_trap++; else if (r1 > 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)st_len, 4); hex((uint64_t)tok_count, 8); hex((uint64_t)max_tok, 4);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
void test_main(void) {
  guard_init(); puts_("DWDDIFF\n");
  /* kernel/main.c cases 7, 8, 9 */
  put_be32(tok + 0, 248044u); put_be32(tok + 4, 9707u);
  put_be32(tok + 8, 11u);     put_be32(tok + 12, 1879u);
  check_case(512, 4, 64, 0, 0);
  put_be32(tok + 0, 2005u); put_be32(tok + 4, 17u); put_be32(tok + 8, 42u);
  check_case(512, 3, 0, 0, 0);
  for (uint32_t i = 0; i < 32768u; i++) put_be32(tok + i * 4u, i);
  check_case(512, 32768, 4096, 0, 0);
  /* Boundary token counts & max_tokens */
  static const int64_t counts[] = {-1, 0, 1, 14, 15, 16, 17, 30, 31, 32, 32768, 32769};
  static const uint32_t maxs[] = {0, 1, 64, 4096, 4097};
  for (unsigned a = 0; a < 12; a++)
    for (unsigned b = 0; b < 5; b++)
      check_case(512, counts[a], maxs[b], 0, 0);
  static const int64_t st_lens[] = {-1, 0, 511, 512, 513, 1024};
  for (unsigned i = 0; i < 6; i++) check_case(st_lens[i], 4, 64, 0, 0);
  /* Null pointers */
  check_case(512, 4, 64, 1, 0);
  check_case(512, 4, 64, 0, 1);
  check_case(512, 0, 64, 0, 1);
  check_case(512, -1, 64, 1, 1);
  /* 150 random token arrays */
  for (unsigned k = 0; k < 150; k++) {
    int64_t n = (int64_t)(rnd() % 256);
    for (int64_t i = 0; i < n; i++) put_be32(tok + i * 4, (uint32_t)rnd());
    uint32_t mt = (k % 3 == 0) ? 0u : (k % 11 == 0) ? 4097u : (uint32_t)(1 + rnd() % 4096);
    check_case(512, n, mt, 0, 0);
  }
  /* Native-only tok_bytes mismatch refusal (-4, nothing written) */
  static const int64_t bad_bytes[] = {-4, 0, 1, 15, 17, 131076};
  for (unsigned i = 0; i < 6; i++) {
    for (int j = 0; j < 544; j++) s1[j] = s2[j] = 0x5a;
    put_be32(s1 + 16 + 460, 64); put_be32(s2 + 16 + 460, 64);
    int64_t r = guarded_call((void *)kotoba_aiueos_device_worker_digest_native,
                             (int64_t)(uintptr_t)(s2 + 16), 512,
                             (int64_t)(uintptr_t)tok, bad_bytes[i], 4);
    int diff = (r != -4 || guard_trapped != 0);
    for (int j = 0; j < 544; j++) if (s1[j] != s2[j]) diff = 1;
    if (!diff) n_len_refused++;
  }
  puts_("LEN-REFUSED "); hex(n_len_refused, 2); putc_('\n');
  report();
}
