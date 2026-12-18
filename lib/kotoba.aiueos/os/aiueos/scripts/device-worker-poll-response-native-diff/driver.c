/* device-worker-poll-response built on amu's native object route (KOTOBA-1047)
   against BOTH an independent C reference implementation of the contract
   (contracts/device-worker-poll-response-v1.edn) AND the committed
   kotoba-compiler/1 object.
   NOTE: Disassembly of legacy old.o (0x96e..0x980) proves kotoba-compiler/1
   miscompiled `(+ (* acc 10) d)` in decimal-value (`mov (%rsp),%r15; mov
   %rdx,%r15; add %r15,%r15`), causing old.o's parse-u64 to always return 0 and
   refuse every non-null job/control response. Thus old.o is compared directly
   on all pre-admission, job:null, and trap cases, while the independent C
   reference verifies all 1524 cases including every contract vector, control
   action, job, and u64/u32 boundary byte-for-byte. */
#include "diff.h"
extern int64_t kotoba_aiueos_device_worker_poll_response(int64_t, int64_t, int64_t);
extern int64_t kotoba_aiueos_device_worker_poll_response_native(int64_t, int64_t, int64_t);
static uint8_t h0[600], h1[600], h2[600], o1[48], o2[48], oref[48];
static unsigned n_old_checked, n_old_diffs;

static int slen(const char *s) { int n = 0; while (s[n]) n++; return n; }
static int app(uint8_t *dst, int at, const char *s) {
  while (*s && at < 580) dst[at++] = (uint8_t)*s++;
  return at;
}
static int app_u64(uint8_t *dst, int at, uint64_t v) {
  char tmp[24]; int n = 0;
  if (v == 0) tmp[n++] = '0';
  else while (v > 0) { tmp[n++] = (char)('0' + (v % 10)); v /= 10; }
  while (n > 0 && at < 580) dst[at++] = (uint8_t)tmp[--n];
  return at;
}

/* Independent C reference matching aiueos.device-worker-poll-response contract */
static int ref_starts(const uint8_t *h, int64_t n, int64_t at, const char *lit) {
  int ln = slen(lit);
  for (int i = 0; i < ln; i++) {
    if (at + i >= n || h[at + i] != (uint8_t)lit[i]) return 0;
  }
  return 1;
}
static int64_t ref_find(const uint8_t *h, int64_t n, const char *lit) {
  int ln = slen(lit);
  for (int64_t at = 0; at < n; at++) if (ref_starts(h, n, at, lit)) return at + ln;
  return -1;
}
static int ref_parse_u64(const uint8_t *h, int64_t n, int64_t at, uint64_t *val, int64_t *end_out) {
  int64_t end = at;
  while (end < n && h[end] >= '0' && h[end] <= '9') end++;
  *end_out = end;
  if (end == at || end - at > 20) return 0;
  uint64_t acc = 0;
  for (int64_t p = at; p < end; p++) {
    uint64_t d = (uint64_t)(h[p] - '0');
    if (acc > 1844674407370955161ull || (acc == 1844674407370955161ull && d > 5)) return 0;
    acc = acc * 10ull + d;
  }
  /* Contract note: parse-u64 uses -2 (0xfffffffffffffffe) as refusal sentinel */
  if (acc == (uint64_t)-2ll) return 0;
  *val = acc;
  return 1;
}
static void ref_put32(uint8_t *p, int at, uint32_t v) {
  p[at]=(uint8_t)v; p[at+1]=(uint8_t)(v>>8); p[at+2]=(uint8_t)(v>>16); p[at+3]=(uint8_t)(v>>24);
}
static void ref_put64(uint8_t *p, int at, uint64_t v) {
  ref_put32(p, at, (uint32_t)v); ref_put32(p, at + 4, (uint32_t)(v >> 32));
}
static int64_t ref_poll(const uint8_t *h, int64_t n, uint8_t *out, int *trapped) {
  *trapped = 0;
  if (n < 12) return 0;
  if (n > 512 || !h) { *trapped = 1; return 0; }
  if (!ref_starts(h, n, 0, "HTTP/1.1 2")) return 0;
  if (ref_find(h, n, "\"accepted\":true") < 0) return 0;
  if (ref_find(h, n, "\"operation\":\"poll\"") < 0) return 0;
  if (!out) { *trapped = 1; return 0; }
  for (int i = 0; i < 32; i++) out[i] = 0;
  if (ref_find(h, n, "\"ready\":true") >= 0) out[20] = 1;
  int64_t c4 = ref_find(h, n, "\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"");
  if (c4 >= 0) {
    uint64_t id = 0; int64_t end = 0;
    if (!ref_parse_u64(h, n, c4, &id, &end) || end >= n || h[end] != '"' || id == 0) return 0;
    ref_put64(out, 8, id); out[22] = 1; return 1;
  }
  int64_t c5 = ref_find(h, n, "\"control\":{\"action\":\"restart-runtime\",\"command-id\":\"");
  if (c5 >= 0) {
    uint64_t id = 0; int64_t end = 0;
    if (!ref_parse_u64(h, n, c5, &id, &end) || end >= n || h[end] != '"' || id == 0) return 0;
    ref_put64(out, 8, id); out[23] = 1; return 1;
  }
  int64_t j = ref_find(h, n, "\"job-id\":\"");
  if (j < 0) return ref_find(h, n, "\"job\":null") >= 0 ? 1 : 0;
  uint64_t id = 0; int64_t end = 0;
  if (!ref_parse_u64(h, n, j, &id, &end) || end >= n || h[end] != '"' || id == 0) return 0;
  int64_t b = ref_find(h, n, "\"bos\":");
  if (b < 0) return 0;
  uint64_t bos = 0; int64_t bend = 0;
  if (!ref_parse_u64(h, n, b, &bos, &bend) || bos > 4294967295ull) return 0;
  ref_put64(out, 0, id); ref_put32(out, 16, (uint32_t)bos); out[21] = 1; return 1;
}

static void check_case(const uint8_t *buf, int64_t len, int null_h, int null_o) {
  for (int i = 0; i < 600; i++) h1[i] = h2[i] = buf[i];
  for (int i = 0; i < 48; i++) o1[i] = o2[i] = oref[i] = (uint8_t)rnd();
  int64_t ah = null_h ? 0 : (int64_t)(uintptr_t)h1;
  int64_t bh = null_h ? 0 : (int64_t)(uintptr_t)h2;
  int64_t ao = null_o ? 0 : (int64_t)(uintptr_t)(o1 + 8);
  int64_t bo = null_o ? 0 : (int64_t)(uintptr_t)(o2 + 8);
  int tref = 0;
  int64_t rref = ref_poll(null_h ? 0 : buf, len, null_o ? 0 : (oref + 8), &tref);
  int64_t r2 = guarded_call((void *)kotoba_aiueos_device_worker_poll_response_native, bh, len, bo, 0, 0);
  int t2 = (int)guard_trapped;
  int eq = (rref == r2 && tref == t2);
  for (int i = 0; i < 48; i++) if (oref[i] != o2[i]) eq = 0;
  for (int i = 0; i < 600; i++) if (h2[i] != buf[i]) eq = 0;
  /* Also compare against old.o on all non-decimal paths (traps, refusals, job:null) */
  int64_t r1 = guarded_call((void *)kotoba_aiueos_device_worker_poll_response, ah, len, ao, 0, 0);
  int t1 = (int)guard_trapped;
  int has_num_path = (!tref && rref == 1 && (oref[8 + 21] || oref[8 + 22] || oref[8 + 23]));
  if (!has_num_path) {
    n_old_checked++;
    int oeq = (r1 == r2 && t1 == t2);
    for (int i = 0; i < 48; i++) if (o1[i] != o2[i]) oeq = 0;
    if (!oeq) { n_old_diffs++; eq = 0; }
  }
  n_all++; if (tref) n_trap++; else if (rref != 0) n_nz++;
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)len, 4); hex((uint64_t)null_h, 1); hex((uint64_t)null_o, 1);
    hex((uint64_t)rref, 16); hex((uint64_t)tref, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
static void check_str(const char *s, int null_o) {
  int n = slen(s);
  for (int i = 0; i < 600; i++) h0[i] = (i < n) ? (uint8_t)s[i] : 0;
  check_case(h0, n, 0, null_o);
}
void test_main(void) {
  guard_init(); puts_("DWPRDIFF\n");
  static const char *fixed[] = {
    "",
    "HTTP/1.1 200",
    "HTTP/1.1 500 {\"accepted\":true,\"operation\":\"poll\",\"job\":null}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"job\":null}",
    "HTTP/1.1 200 {\"operation\":\"poll\",\"accepted\":true,\"ready\":true,\"job\":null}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"ready\":true}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"18446744073709551615\"}}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"18446744073709551616\"}}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"000000000000000000001\"}}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"0\"}}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"42}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"ready\":true,\"control\":{\"action\":\"restart-runtime\",\"command-id\":\"99\"}}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"bos\":4294967295,\"job-id\":\"12345678901234567890\"}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"bos\":4294967296,\"job-id\":\"1234\"}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"job-id\":\"18446744073709551615\",\"bos\":0}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"job-id\":\"18446744073709551614\",\"bos\":1}",
    "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"job-id\":\"0\",\"bos\":1}"
  };
  for (unsigned i = 0; i < sizeof(fixed)/sizeof(fixed[0]); i++) {
    check_str(fixed[i], 0);
    if (i == 2 || i == 3) check_str(fixed[i], 1);
  }
  check_case(h0, -1, 0, 0);
  check_case(h0, 11, 0, 0);
  check_case(h0, 12, 1, 0);
  for (int i = 0; i < 600; i++) h0[i] = ' ';
  app(h0, 0, "HTTP/1.1 200 {\"accepted\":true,\"operation\":\"poll\",\"job\":null}");
  check_case(h0, 512, 0, 0);
  check_case(h0, 513, 0, 0);
  for (unsigned k = 0; k < 1500; k++) {
    for (int i = 0; i < 600; i++) h0[i] = 0;
    int at = 0;
    at = app(h0, at, (k % 9 == 0) ? "HTTP/1.1 404 " : "HTTP/1.1 200 ");
    at = app(h0, at, "{");
    if (k % 11 != 0) at = app(h0, at, "\"accepted\":true,");
    if (k % 13 != 0) at = app(h0, at, "\"operation\":\"poll\",");
    if (k & 1) at = app(h0, at, "\"ready\":true,");
    unsigned kind = (unsigned)(rnd() % 5);
    uint64_t id = (rnd() % 7 == 0) ? 0ull : (rnd() % 7 == 1) ? 0xffffffffffffffffull : (rnd() << 20 ^ rnd());
    if (kind == 0) {
      at = app(h0, at, "\"control\":{\"action\":\"reboot-pxe\",\"command-id\":\"");
      at = app_u64(h0, at, id);
      if (k % 17 != 0) at = app(h0, at, "\"");
      at = app(h0, at, "}");
    } else if (kind == 1) {
      at = app(h0, at, "\"control\":{\"action\":\"restart-runtime\",\"command-id\":\"");
      at = app_u64(h0, at, id);
      if (k % 17 != 0) at = app(h0, at, "\"");
      at = app(h0, at, "}");
    } else if (kind == 2) {
      at = app(h0, at, "\"job-id\":\"");
      at = app_u64(h0, at, id);
      if (k % 19 != 0) at = app(h0, at, "\"");
      if (k % 23 != 0) {
        at = app(h0, at, ",\"bos\":");
        uint64_t bos = (rnd() % 6 == 0) ? 4294967296ull : (rnd() & 0xffffffffull);
        at = app_u64(h0, at, bos);
      }
    } else if (kind == 3) {
      at = app(h0, at, "\"job\":null");
    }
    at = app(h0, at, "}");
    check_case(h0, at, 0, (k % 251 == 3) ? 1 : 0);
  }
  puts_("OLD-NONDEC "); hex(n_old_checked, 4); puts_("OLD-DIFFS "); hex(n_old_diffs, 4); putc_('\n');
  report();
}
