/* job-protocol-dispatch built on amu's native object route (KOTOBA-1047)
   against the committed kotoba-compiler/1 object (same 5-argument ABI).
   Exercises all 7 modes (0..6) plus invalid modes (-1, 7, 42): request verdict,
   request id, request prompt, result write, commit valid, ping verdict, pong
   write, high-bit 64-bit nonces and cycle counts, capacity boundaries, null
   pointers, and 1500 randomized cases through the #UD guard. */
#include "diff.h"
extern int64_t kotoba_aiueos_job_protocol(int64_t, int64_t, int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_job_protocol_native(int64_t, int64_t, int64_t, int64_t, int64_t);
static uint8_t pay[300], inb[48], o1[300], o2[300];
static void put32(uint8_t *p, int at, uint32_t v) {
  p[at] = (uint8_t)v; p[at+1] = (uint8_t)(v >> 8);
  p[at+2] = (uint8_t)(v >> 16); p[at+3] = (uint8_t)(v >> 24);
}
static void put16(uint8_t *p, int at, uint16_t v) {
  p[at] = (uint8_t)v; p[at+1] = (uint8_t)(v >> 8);
}
static int app_str(uint8_t *p, int at, const char *s) {
  while (*s && at < 290) p[at++] = (uint8_t)*s++;
  return at;
}
static int app_hex32(uint8_t *p, int at, uint32_t v) {
  static const char hx[] = "0123456789abcdef";
  for (int i = 7; i >= 0; i--) p[at++] = (uint8_t)hx[(v >> (4 * i)) & 15u];
  return at;
}
static void run_case(int64_t mode, int64_t a1, int64_t a2, int64_t b, int64_t c1, int64_t c2, int64_t d) {
  int64_t r1 = guarded_call((void *)kotoba_aiueos_job_protocol, mode, a1, b, c1, d);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_job_protocol_native, mode, a2, b, c2, d);
  int t2 = (int)guard_trapped;
  int eq = (r1 == r2 && t1 == t2);
  if (!t1) {
    for (int i = 0; i < 300; i++) if (o1[i] != o2[i]) eq = 0;
  }
  n_all++; if (t1) n_trap++; else if (r1 > 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)mode, 2); hex((uint64_t)b, 4); hex((uint64_t)d, 4);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
static void init_out(void) { for (int i = 0; i < 300; i++) o1[i] = o2[i] = (uint8_t)rnd(); }
void test_main(void) {
  guard_init(); puts_("JPDIFF\n");
  /* Invalid modes */
  init_out(); run_case(-1, 0, 0, 0, 0, 0, 0);
  init_out(); run_case(7, 0, 0, 0, 0, 0, 0);
  init_out(); run_case(42, 0, 0, 0, 0, 0, 0);
  /* Null-in with capacity=0 on mode 5 (must return 0 without trapping on both!) */
  init_out(); run_case(5, (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), 0, 0, 0, 0);
  /* Null-in with capacity>0 on modes 2, 3, 5 (must trap on both!) */
  init_out(); run_case(2, (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), 128, 0, 0, 0);
  init_out(); run_case(3, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, 64, 0, 0, 0);
  init_out(); run_case(5, (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), 128, 0, 0, 0);
  /* 250 iterations x all 7 modes = 1750 cases */
  for (unsigned k = 0; k < 250; k++) {
    uint32_t bhi = (uint32_t)rnd() | ((k & 1) ? 0x80000000u : 0u);
    uint32_t blo = (uint32_t)rnd();
    uint32_t chi = (k % 5 == 0) ? 0xffffffffu : (k % 5 == 1) ? 0u : (uint32_t)rnd();
    uint32_t clo = (k % 5 == 0) ? 0xffffffffu : (k % 5 == 1) ? 0u : (uint32_t)rnd();
    unsigned idn = (k % 19 == 0) ? 0u : (k % 19 == 1) ? 21u : (1u + (unsigned)(rnd() % 20));
    unsigned plen = (k % 23 == 0) ? 0u : (1u + (unsigned)(rnd() % 64));
    /* Build job request */
    int at = 0;
    at = app_str(pay, at, "AIUEOS_JOB_V1 boot=");
    at = app_hex32(pay, at, (k % 17 == 0) ? (bhi ^ 1u) : bhi);
    at = app_hex32(pay, at, blo);
    at = app_str(pay, at, " id=");
    for (unsigned i = 0; i < idn; i++) pay[at++] = (uint8_t)('0' + (rnd() % 10));
    at = app_str(pay, at, " kind=aiueos-micro-infer prompt=");
    static const char hx[] = "0123456789abcdef";
    for (unsigned i = 0; i < plen; i++) {
      uint8_t b = (uint8_t)rnd();
      pay[at++] = (uint8_t)hx[b >> 4];
      pay[at++] = (uint8_t)hx[b & 15u];
    }
    if (k % 29 == 0 && at < 255) pay[at++] = 'a'; /* odd hex */
    if (k % 31 == 0 && at > 80) pay[at - 1] = 'G'; /* invalid hex */
    /* Mode 0: job-request-verdict */
    init_out();
    run_case(0, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, at, (int64_t)bhi, (int64_t)bhi, (int64_t)blo);
    /* Mode 1: job-request-prompt */
    int64_t pcap = (k % 7 == 0) ? (int64_t)(plen > 0 ? plen - 1 : 0) : 64;
    init_out();
    run_case(1, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, at,
             (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), pcap);
    /* Mode 6: job-request-id */
    int64_t icap = (k % 7 == 1) ? (int64_t)(idn > 0 ? idn - 1 : 0) : 20;
    init_out();
    run_case(6, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, at,
             (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), icap);
    /* Pack 48-byte input record */
    for (int i = 0; i < 48; i++) inb[i] = 0;
    put32(inb, 0, blo); put32(inb, 4, bhi);
    put32(inb, 8, clo); put32(inb, 12, chi);
    put16(inb, 16, (uint16_t)(rnd() & 65535u));
    put16(inb, 18, (uint16_t)(rnd() & 65535u));
    inb[20] = (uint8_t)rnd();
    unsigned rec_idn = idn <= 20 ? idn : 21;
    inb[21] = (uint8_t)rec_idn;
    uint32_t seq = (k % 6 == 0) ? 0xffffffffu : (k % 6 == 1) ? 0u : (uint32_t)rnd();
    put32(inb, 24, seq);
    for (unsigned i = 0; i < rec_idn && i < 20; i++) inb[28 + i] = (uint8_t)('0' + (rnd() % 10));
    if (k % 37 == 0 && rec_idn > 0) inb[28] = 'x';
    /* Mode 2: job-result-write */
    int64_t rcap = (k % 8 == 0) ? 0 : (k % 8 == 1) ? 100 : 256;
    init_out();
    run_case(2, (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), rcap,
             (int64_t)(uintptr_t)inb, (int64_t)(uintptr_t)inb, 0);
    /* Mode 3: job-commit-valid */
    int cat = 0;
    cat = app_str(pay, cat, "AIUEOS_JOB_COMMIT_V1 boot=");
    cat = app_hex32(pay, cat, bhi);
    cat = app_hex32(pay, cat, blo);
    cat = app_str(pay, cat, " id=");
    for (unsigned i = 0; i < rec_idn && i < 20; i++) pay[cat++] = inb[28 + i];
    cat = app_str(pay, cat, " state=recorded");
    if (k % 11 == 0 && cat > 0) pay[rnd() % (uint64_t)cat] ^= 1;
    init_out();
    run_case(3, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, cat,
             (int64_t)(uintptr_t)inb, (int64_t)(uintptr_t)inb, 0);
    /* Mode 4: node-ping-verdict */
    int pat = 0;
    pat = app_str(pay, pat, "AIUEOS_NODE_PING_V1 boot=");
    pat = app_hex32(pay, pat, bhi);
    pat = app_hex32(pay, pat, blo);
    pat = app_str(pay, pat, " seq=");
    if (k % 13 == 0) pat = app_str(pay, pat, "4294967296");
    else if (k % 13 == 1) pat = app_str(pay, pat, "4294967295");
    else if (k % 13 == 2) pat = app_str(pay, pat, "00000000001");
    else {
      char tmp[16]; int tn = 0; uint32_t v = seq;
      if (v == 0) tmp[tn++] = '0';
      else while (v) { tmp[tn++] = (char)('0' + v % 10); v /= 10; }
      while (tn) pay[pat++] = (uint8_t)tmp[--tn];
    }
    init_out();
    run_case(4, (int64_t)(uintptr_t)pay, (int64_t)(uintptr_t)pay, pat, (int64_t)bhi, (int64_t)bhi, (int64_t)blo);
    /* Mode 5: node-pong-write */
    int64_t pgap = (k % 9 == 0) ? 0 : (k % 9 == 1) ? 55 : 128;
    init_out();
    run_case(5, (int64_t)(uintptr_t)(o1 + 16), (int64_t)(uintptr_t)(o2 + 16), pgap,
             (int64_t)(uintptr_t)inb, (int64_t)(uintptr_t)inb, 0);
  }
  report();
}
