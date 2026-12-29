import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const AIUEOS_ROOT = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");
const KERNEL_DIR = path.join(AIUEOS_ROOT, "kernel");
const KOTOBA_DIR = path.join(AIUEOS_ROOT, "kotoba");
const ENTRY_S = path.join(AIUEOS_ROOT, "scripts/tls13-cert-diff/entry.S");

const TMP_PARENT = fs.existsSync("/Volumes/Extreme SSD/261201-development/tmp")
  ? "/Volumes/Extreme SSD/261201-development/tmp"
  : os.tmpdir();
const WORK = fs.mkdtempSync(path.join(TMP_PARENT, "aiueos-prb-test-"));

after(() => {
  fs.rmSync(WORK, { recursive: true, force: true });
});

const LINK_LD = `SECTIONS {
  . = 0x100000;
  .text : { KEEP(*(.text.entry)) *(.text*) }
  .rodata : { *(.rodata*) }
  .data : { *(.data*) }
  _edata = .;
  .bss.boot (NOLOAD) : ALIGN(4096) { KEEP(*(.bss.boot)) }
  _bss_start = .;
  .bss (NOLOAD) : ALIGN(4096) { *(.bss*) *(COMMON) }
  .high_bss (NOLOAD) : ALIGN(4096) { *(.high_bss*) }
  _bss_end = .;
  _end = .;
  /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame) }
}
`;

const COMMON_HEADER = `#include <stdint.h>
#include <limits.h>
extern uint8_t _bss_start[], _bss_end[];
extern void aiueos_net_test_set_entropy_hook(int (*fn)(uint8_t out[32]));
extern int aiueos_net_test_dhcp_pick_xid(uint32_t *out);
extern uint32_t aiueos_net_test_build_dhcp(uint8_t *frame, uint8_t msg_type, uint32_t req, uint32_t srv, uint32_t xid);
extern int aiueos_net_test_tcp_isn(uint32_t lip, uint32_t rip, uint16_t lp, uint16_t rp, uint32_t *out);
extern int aiueos_net_test_dns_pick_params(uint32_t dst, uint16_t *txid, uint16_t *cport);
extern uint32_t aiueos_net_test_build_dns_query(uint8_t *frame, uint32_t src, uint32_t dst, uint16_t sport, uint16_t cport, uint16_t txid, const uint8_t *q, uint32_t qlen);
extern int aiueos_net_test_dns_answer_ok(const uint8_t *frame, uint32_t len, uint32_t src, uint32_t dst, uint16_t sport, uint16_t cport, uint16_t txid, const uint8_t *q, uint32_t qlen, uint32_t *out_a);
extern uint64_t aiueos_net_test_mac_value(void);
extern uint32_t aiueos_net_test_kbd_recycle_one(void *used, void *avail, void *event, volatile uint16_t *doorbell, int want_press);
extern void aiueos_net_test_input_reset(void);
extern uint32_t aiueos_input_dropped(void);
extern uint32_t aiueos_input_ring(void);
extern int64_t kotoba_aiueos_dhcp_build(uint64_t frame, uint64_t len, uint64_t mac, uint64_t mac_len, uint64_t type, uint64_t req, uint64_t srv, uint64_t xid);
extern uint64_t kotoba_aiueos_dhcp_reply_valid(uint64_t frame, uint64_t len, uint64_t xid, uint64_t mac, uint64_t expected_type);
extern int64_t kotoba_aiueos_dns_query_build(uint64_t frame, uint64_t len, uint64_t rec, uint64_t rec_len, uint64_t q, uint64_t qlen);
extern uint64_t kotoba_aiueos_wm_hit(uint64_t n, uint64_t front, uint64_t px, uint64_t py);
extern uint64_t kotoba_aiueos_kbd_reap(uint64_t used, uint64_t un, uint64_t avail, uint64_t an, uint64_t ev, uint64_t en, uint64_t state);

static void putc_(char c) { __asm__ volatile("outb %0, %1" :: "a"(c), "Nd"((uint16_t)0xe9)); }
static void log_str(const char *s) { while (*s) putc_(*s++); }
static void log_u32(uint32_t v) {
  char buf[16]; int i = 0;
  if (!v) { putc_('0'); return; }
  while (v) { buf[i++] = (char)('0' + (v % 10)); v /= 10; }
  while (i > 0) putc_(buf[--i]);
}
static unsigned g_pass = 0, g_fail = 0;
static void chk(const char *name, int ok) {
  if (ok) g_pass++;
  else { g_fail++; log_str("FAIL "); log_str(name); log_str("\\n"); }
}
static void be16_put(uint8_t *p, uint16_t v) { p[0] = (uint8_t)(v >> 8); p[1] = (uint8_t)v; }
static void be32_put(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16);
  p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v;
}
static uint16_t be16_get(const uint8_t *p) { return (uint16_t)(((uint32_t)p[0] << 8) | p[1]); }
static uint32_t be32_get(const uint8_t *p) {
  return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}
static uint16_t csum16(const uint8_t *p, uint32_t len, uint32_t seed) {
  uint32_t sum = seed;
  for (uint32_t i = 0; i < len; i += 2) {
    uint32_t w = ((uint32_t)p[i] << 8) | ((i + 1 < len) ? p[i + 1] : 0);
    sum += w;
  }
  while (sum >> 16) sum = (sum & 0xffffU) + (sum >> 16);
  return (uint16_t)(~sum & 0xffffU);
}
static void finish_ip_udp(uint8_t *f, uint32_t total, uint32_t src, uint32_t dst, uint16_t sport, uint16_t dport) {
  uint32_t ul = total - 20U;
  be16_put(f + 12, 0x0800U);
  f[14] = 0x45U;
  be16_put(f + 16, (uint16_t)total);
  f[22] = 64U;
  f[23] = 17U;
  be16_put(f + 24, 0);
  be32_put(f + 26, src);
  be32_put(f + 30, dst);
  be16_put(f + 24, csum16(f + 14, 20, 0));
  be16_put(f + 34, sport);
  be16_put(f + 36, dport);
  be16_put(f + 38, (uint16_t)ul);
  be16_put(f + 40, 0);
  uint32_t pseudo = (src >> 16) + (src & 0xffffU) + (dst >> 16) + (dst & 0xffffU) + 17U + ul;
  uint16_t ucs = csum16(f + 34, ul, pseudo);
  be16_put(f + 40, ucs ? ucs : 0xffffU);
}
static void zero_buf(uint8_t *p, uint32_t n) { for (uint32_t i = 0; i < n; i++) p[i] = 0; }
`;

const DRIVER_MAIN_C = `${COMMON_HEADER}
static int ent_fail(uint8_t out[32]) { (void)out; return 0; }
static int ent_zero(uint8_t out[32]) { zero_buf(out, 32); return 1; }
static int ent_const(uint8_t out[32]) { for (int i = 0; i < 32; i++) out[i] = 0xaa; return 1; }

static const uint8_t Q[18] = {8,'k','o','t','o','b','a','s','e',3,'n','e','t',0,0,1,0,1};
static const uint8_t Q_UP[18] = {8,'K','O','T','O','B','A','S','E',3,'N','E','T',0,0,1,0,1};
static const uint32_t SRC_IP = 0x0a000203U, DST_IP = 0x0a00020fU;
static const uint16_t SPORT = 53U, CPORT = 51234U, TXID = 0x4279U;

static uint32_t build_dhcp_offer(uint8_t *f, uint32_t xid, uint64_t mac) {
  zero_buf(f, 346);
  finish_ip_udp(f, 332, 0x0a000202U, 0xffffffffU, 67, 68);
  f[42] = 2; f[43] = 1; f[44] = 6;
  be32_put(f + 46, xid);
  be32_put(f + 58, 0x0a00020fU);
  for (int i = 0; i < 6; i++) f[70 + i] = (uint8_t)(mac >> (8 * (5 - i)));
  be32_put(f + 278, 0x63825363U);
  uint32_t o = 282;
  f[o++] = 53; f[o++] = 1; f[o++] = 2;
  f[o++] = 54; f[o++] = 4; be32_put(f + o, 0x0a000202U); o += 4;
  f[o++] = 1; f[o++] = 4; be32_put(f + o, 0xffffff00U); o += 4;
  f[o++] = 51; f[o++] = 4; be32_put(f + o, 3600U); o += 4;
  f[o++] = 255;
  be16_put(f + 40, 0);
  uint32_t pseudo = (0x0a000202U >> 16) + (0x0a000202U & 0xffffU) + 0xffffU + 0xffffU + 17U + 312U;
  uint16_t ucs = csum16(f + 34, 312, pseudo);
  be16_put(f + 40, ucs ? ucs : 0xffffU);
  return 346;
}

static uint32_t build_dns_resp(uint8_t *f, uint16_t txid, uint16_t flags, uint16_t qd, uint16_t an,
                               uint16_t sport, uint16_t cport, uint32_t src, uint32_t dst,
                               const uint8_t *rr, uint32_t rr_len, uint32_t pad_extra) {
  zero_buf(f, 512);
  be16_put(f + 42, txid);
  be16_put(f + 44, flags);
  be16_put(f + 46, qd);
  be16_put(f + 48, an);
  for (uint32_t i = 0; i < sizeof(Q); i++) f[54 + i] = Q[i];
  for (uint32_t i = 0; i < rr_len; i++) f[54 + sizeof(Q) + i] = rr[i];
  uint32_t total = 20U + 8U + 12U + (uint32_t)sizeof(Q) + rr_len;
  finish_ip_udp(f, total, src, dst, sport, cport);
  return 14U + total + pad_extra;
}

static uint32_t std_rr_ptr(uint8_t *rr, uint16_t ptr, uint16_t type, uint16_t cls, uint16_t rdlen, uint32_t ip) {
  rr[0] = (uint8_t)(0xc0U | ((ptr >> 8) & 0x3fU));
  rr[1] = (uint8_t)(ptr & 0xffU);
  be16_put(rr + 2, type);
  be16_put(rr + 4, cls);
  be32_put(rr + 6, 60U);
  be16_put(rr + 10, rdlen);
  be32_put(rr + 12, ip);
  return 16U;
}

static void run_vuln003(void) {
  uint32_t xids[8];
  for (int i = 0; i < 8; i++) {
    uint32_t x = 0;
    chk("dhcp-xid-ok", aiueos_net_test_dhcp_pick_xid(&x) == 1 && x != 0 && x != 0xa1e05dc0U);
    xids[i] = x;
  }
  int distinct = 1;
  for (int i = 0; i < 8; i++)
    for (int j = i + 1; j < 8; j++)
      if (xids[i] == xids[j]) distinct = 0;
  chk("dhcp-xid-distinct", distinct);

  uint8_t frame[512];
  uint32_t flen = aiueos_net_test_build_dhcp(frame, 1, 0, 0, xids[0]);
  chk("dhcp-build-len", flen == 346 && be32_get(frame + 46) == xids[0]);
  chk("dhcp-build-ip-csum", csum16(frame + 14, 20, 0) == 0);
  uint32_t mac = 0; (void)mac;
  uint64_t macv = aiueos_net_test_mac_value();
  uint32_t olen = build_dhcp_offer(frame, xids[0], macv);
  chk("dhcp-reply-match", kotoba_aiueos_dhcp_reply_valid((uint64_t)(uintptr_t)frame, olen, xids[0], macv, 2) == 0);
  chk("dhcp-reply-mismatch", kotoba_aiueos_dhcp_reply_valid((uint64_t)(uintptr_t)frame, olen, xids[1], macv, 2) == 5);

  uint8_t fake_mac[6] = {0x52,0x54,0,1,2,3};
  chk("dhcp-build-refuse-zero", kotoba_aiueos_dhcp_build((uint64_t)(uintptr_t)frame, 346, (uint64_t)(uintptr_t)fake_mac, 6, 1, 0, 0, 0) == 0);
  chk("dhcp-build-refuse-const", kotoba_aiueos_dhcp_build((uint64_t)(uintptr_t)frame, 346, (uint64_t)(uintptr_t)fake_mac, 6, 1, 0, 0, 0xa1e05dc0U) == 0);
  chk("dhcp-build-refuse-hi32", kotoba_aiueos_dhcp_build((uint64_t)(uintptr_t)frame, 346, (uint64_t)(uintptr_t)fake_mac, 6, 1, 0, 0, (1ULL << 32) | 0x12345678ULL) == 0);

  uint32_t bad = 99;
  aiueos_net_test_set_entropy_hook(ent_fail);
  chk("dhcp-ent-fail", aiueos_net_test_dhcp_pick_xid(&bad) == 0);
  aiueos_net_test_set_entropy_hook(ent_zero);
  chk("dhcp-ent-zero", aiueos_net_test_dhcp_pick_xid(&bad) == 0);
  aiueos_net_test_set_entropy_hook(ent_const);
  chk("dhcp-ent-const", aiueos_net_test_dhcp_pick_xid(&bad) == 0);
  aiueos_net_test_set_entropy_hook(0);
}

static void run_vuln004(void) {
  uint32_t s[4], other = 0;
  for (int i = 0; i < 4; i++) {
    chk("tcp-isn-ok", aiueos_net_test_tcp_isn(0x0a00020fU, 0x0a000264U, 49152, 9000, &s[i]) == 1);
    chk("tcp-isn-no-const", s[i] != 0xa1e00000U && s[i] != 0xa1e01000U && s[i] != 0xa1e02000U && s[i] != 0x55350000U);
  }
  int distinct = 1;
  for (int i = 0; i < 4; i++)
    for (int j = i + 1; j < 4; j++)
      if (s[i] == s[j]) distinct = 0;
  chk("tcp-isn-distinct", distinct);
  chk("tcp-isn-nonlinear", (uint32_t)(s[1] - s[0]) != (uint32_t)(s[2] - s[1]));
  chk("tcp-isn-tuple-ok", aiueos_net_test_tcp_isn(0x0a00020fU, 0x01020304U, 49153, 443, &other) == 1 && other != s[3]);

  uint32_t bad = 0;
  aiueos_net_test_set_entropy_hook(ent_fail);
  chk("tcp-ent-fail", aiueos_net_test_tcp_isn(0x0a00020fU, 0x0a000264U, 49152, 9000, &bad) == 0);
  aiueos_net_test_set_entropy_hook(ent_zero);
  chk("tcp-ent-zero", aiueos_net_test_tcp_isn(0x0a00020fU, 0x0a000264U, 49152, 9000, &bad) == 0);
  aiueos_net_test_set_entropy_hook(ent_const);
  chk("tcp-ent-const", aiueos_net_test_tcp_isn(0x0a00020fU, 0x0a000264U, 49152, 9000, &bad) == 0);
  aiueos_net_test_set_entropy_hook(0);
}

static void run_vuln005(void) {
  uint16_t tx[4], cp[4];
  for (int i = 0; i < 4; i++) {
    chk("dns-pick-ok", aiueos_net_test_dns_pick_params(SRC_IP, &tx[i], &cp[i]) == 1 &&
        tx[i] != 0 && tx[i] != 0xa1e0U && cp[i] >= 49152U);
  }
  chk("dns-pick-varies", !(tx[0] == tx[1] && cp[0] == cp[1]));

  uint16_t btx = 0, bcp = 0;
  aiueos_net_test_set_entropy_hook(ent_fail);
  chk("dns-ent-fail", aiueos_net_test_dns_pick_params(SRC_IP, &btx, &bcp) == 0);
  aiueos_net_test_set_entropy_hook(ent_zero);
  chk("dns-ent-zero", aiueos_net_test_dns_pick_params(SRC_IP, &btx, &bcp) == 0);
  aiueos_net_test_set_entropy_hook(ent_const);
  chk("dns-ent-const", aiueos_net_test_dns_pick_params(SRC_IP, &btx, &bcp) == 0);
  aiueos_net_test_set_entropy_hook(0);

  uint8_t qf[512];
  uint32_t ql = aiueos_net_test_build_dns_query(qf, DST_IP, SRC_IP, SPORT, CPORT, TXID, Q, sizeof(Q));
  chk("dns-q-built", ql == 72 && be16_get(qf + 34) == CPORT && be16_get(qf + 36) == SPORT && be16_get(qf + 42) == TXID);
  uint32_t rec[7] = {0,0,0,DST_IP,SRC_IP,SPORT | ((uint32_t)CPORT << 16),TXID};
  chk("dns-q-bad-reclen", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 24, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);
  rec[6] = 0;
  chk("dns-q-txid-zero", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 28, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);
  rec[6] = 0xa1e0U;
  chk("dns-q-txid-const", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 28, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);
  rec[6] = 0x10000U;
  chk("dns-q-txid-hi", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 28, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);
  rec[6] = TXID; rec[5] = SPORT | (1023U << 16);
  chk("dns-q-low-cport", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 28, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);
  rec[5] = 0U | ((uint32_t)CPORT << 16);
  chk("dns-q-zero-sport", kotoba_aiueos_dns_query_build((uint64_t)(uintptr_t)qf, 72, (uint64_t)(uintptr_t)rec, 28, (uint64_t)(uintptr_t)Q, sizeof(Q)) == 0);

  uint8_t rf[512], rr[96];
  uint32_t out_a = 0, rlen, rrlen;
  // Positive 1: compressed 0xc00c
  rrlen = std_rr_ptr(rr, 12, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-a-ptr-ok", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 1 && out_a == 0xc633642aU);
  // Positive 2: uncompressed
  for (int i = 0; i < 14; i++) rr[i] = Q[i];
  be16_put(rr + 14, 1); be16_put(rr + 16, 1); be32_put(rr + 18, 60); be16_put(rr + 22, 4); be32_put(rr + 24, 0xc633642bU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 28, 0);
  chk("dns-a-uncomp-ok", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 1 && out_a == 0xc633642bU);
  // Positive 3: case-insensitive answer name
  for (int i = 0; i < 14; i++) rr[i] = Q_UP[i];
  be16_put(rr + 14, 1); be16_put(rr + 16, 1); be32_put(rr + 18, 60); be16_put(rr + 22, 4); be32_put(rr + 24, 0xc633642cU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 28, 0);
  chk("dns-a-case-ok", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 1 && out_a == 0xc633642cU);
  // Positive 4: 2-hop backward pointer chain (label "kotobase" + ptr to offset 21 "3net0" in QNAME)
  for (int i = 0; i < 9; i++) rr[i] = Q[i];
  rr[9] = 0xc0; rr[10] = 21;
  be16_put(rr + 11, 1); be16_put(rr + 13, 1); be32_put(rr + 15, 60); be16_put(rr + 19, 4); be32_put(rr + 21, 0xc633642dU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 25, 0);
  chk("dns-a-chain-ok", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 1 && out_a == 0xc633642dU);

  // Negatives: header/TXID/port/IP/question
  rrlen = std_rr_ptr(rr, 12, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID ^ 1, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-txid", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, 0xa1e0, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-const-txid", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, 0xa1e0, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x0180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-qr", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8980, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-opcode", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8380, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-tc", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8183, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-rcode", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 2, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-qdcount", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 0, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-ancount", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, 5353, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-sport", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT + 1, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-cport", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP ^ 1, DST_IP, rr, rrlen, 0);
  chk("dns-bad-srcip", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP ^ 1, rr, rrlen, 0);
  chk("dns-bad-dstip", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  rf[55] ^= 1; finish_ip_udp(rf, be16_get(rf + 16), SRC_IP, DST_IP, SPORT, CPORT);
  chk("dns-bad-qecho", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);

  // Negatives: compression pointer attacks (offset 72 in frame is DNS offset 30)
  rrlen = std_rr_ptr(rr, 30, 1, 1, 4, 0xc633642aU); // self-loop
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-ptr-self-loop", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  // mutual 2-cycle: ptr at 30->32, ptr at 32->30
  zero_buf(rr, sizeof(rr)); rr[0] = 0xc0; rr[1] = 32; rr[2] = 0xc0; rr[3] = 30;
  be16_put(rr + 4, 1); be16_put(rr + 6, 1); be32_put(rr + 8, 60); be16_put(rr + 12, 4); be32_put(rr + 14, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 18, 0);
  chk("dns-ptr-cycle2", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  // forward pointer: ptr at 30 -> 44 (where copy of QNAME sits)
  zero_buf(rr, sizeof(rr)); rr[0] = 0xc0; rr[1] = 44;
  be16_put(rr + 2, 1); be16_put(rr + 4, 1); be32_put(rr + 6, 60); be16_put(rr + 10, 4); be32_put(rr + 12, 0xc633642aU);
  for (int i = 0; i < 14; i++) rr[16 + i] = Q[i];
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 30, 0);
  chk("dns-ptr-forward", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  // header pointer (< 12)
  rrlen = std_rr_ptr(rr, 0, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-ptr-hdr0", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rrlen = std_rr_ptr(rr, 11, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-ptr-hdr11", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  // reserved label bits 0x40 and 0x80
  rr[0] = 0x40; rr[1] = 0x0c;
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 16, 0);
  chk("dns-lbl-0x40", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rr[0] = 0x80; rr[1] = 0x0c;
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, 16, 0);
  chk("dns-lbl-0x80", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  // Pointer targeting QCLASS inside the question section (DNS offset 29) must be refused
  rrlen = std_rr_ptr(rr, 29, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-ptr-qclass-refused", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);

  // Truncated RDATA inside padded Ethernet frame
  rrlen = std_rr_ptr(rr, 12, 1, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen - 1, 32);
  chk("dns-trunc-padded", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);

  // Wrong TYPE / CLASS / RDLENGTH / zero A
  rrlen = std_rr_ptr(rr, 12, 28, 1, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-type", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rrlen = std_rr_ptr(rr, 12, 1, 3, 4, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-class", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rrlen = std_rr_ptr(rr, 12, 1, 1, 5, 0xc633642aU);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-bad-rdlen", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
  rrlen = std_rr_ptr(rr, 12, 1, 1, 4, 0);
  rlen = build_dns_resp(rf, TXID, 0x8180, 1, 1, SPORT, CPORT, SRC_IP, DST_IP, rr, rrlen, 0);
  chk("dns-zero-a", aiueos_net_test_dns_answer_ok(rf, rlen, SRC_IP, DST_IP, SPORT, CPORT, TXID, Q, sizeof(Q), &out_a) == 0);
}

static void run_vuln007(void) {
  chk("wm-overlap-f2", kotoba_aiueos_wm_hit(2, 2, 100, 80) == 2);
  chk("wm-win1-only", kotoba_aiueos_wm_hit(2, 2, 40, 40) == 1);
  chk("wm-overlap-f1", kotoba_aiueos_wm_hit(2, 1, 100, 80) == 1);
  chk("wm-w1-min", kotoba_aiueos_wm_hit(2, 2, 32, 32) == 1);
  chk("wm-w1-max", kotoba_aiueos_wm_hit(2, 2, 751, 571) == 1);
  chk("wm-w2-min", kotoba_aiueos_wm_hit(2, 2, 96, 72) == 2);
  chk("wm-w2-max", kotoba_aiueos_wm_hit(2, 2, 735, 551) == 2);
  chk("wm-w1-miss-l", kotoba_aiueos_wm_hit(2, 2, 31, 32) == 0);
  chk("wm-w1-miss-r", kotoba_aiueos_wm_hit(2, 2, 752, 571) == 0);
  chk("wm-w1-miss-b", kotoba_aiueos_wm_hit(2, 2, 32, 572) == 0);
  chk("wm-w2-miss-r", kotoba_aiueos_wm_hit(2, 2, 736, 551) == 1);
  chk("wm-w2-miss-l", kotoba_aiueos_wm_hit(2, 2, 95, 72) == 1);

  chk("wm-n0", kotoba_aiueos_wm_hit(0, 2, 100, 80) == 0);
  chk("wm-n1", kotoba_aiueos_wm_hit(1, 2, 100, 80) == 0);
  chk("wm-n3", kotoba_aiueos_wm_hit(3, 2, 100, 80) == 0);
  chk("wm-n-neg", kotoba_aiueos_wm_hit((uint64_t)-1, 2, 100, 80) == 0);
  chk("wm-n-imax", kotoba_aiueos_wm_hit((uint64_t)INT64_MAX, 2, 100, 80) == 0);
  chk("wm-n-umax", kotoba_aiueos_wm_hit(UINT64_MAX, 2, 100, 80) == 0);
  chk("wm-f0", kotoba_aiueos_wm_hit(2, 0, 100, 80) == 0);
  chk("wm-f3", kotoba_aiueos_wm_hit(2, 3, 100, 80) == 0);
  chk("wm-f-neg", kotoba_aiueos_wm_hit(2, (uint64_t)-1, 100, 80) == 0);
  chk("wm-px-neg", kotoba_aiueos_wm_hit(2, 2, (uint64_t)-1, 80) == 0);
  chk("wm-py-neg", kotoba_aiueos_wm_hit(2, 2, 100, (uint64_t)-1) == 0);
  chk("wm-px-imin", kotoba_aiueos_wm_hit(2, 2, (uint64_t)INT64_MIN, 80) == 0);
  chk("wm-px-imax", kotoba_aiueos_wm_hit(2, 2, (uint64_t)INT64_MAX, 80) == 0);
  chk("wm-px-umax", kotoba_aiueos_wm_hit(2, 2, UINT64_MAX, 80) == 0);
  chk("wm-px-hi32", kotoba_aiueos_wm_hit(2, 2, (1ULL << 32) | 100ULL, 80) == 0);
  chk("wm-px-16385", kotoba_aiueos_wm_hit(2, 2, 16385, 80) == 0);
  chk("wm-py-imin", kotoba_aiueos_wm_hit(2, 2, 100, (uint64_t)INT64_MIN) == 0);
  chk("wm-py-imax", kotoba_aiueos_wm_hit(2, 2, 100, (uint64_t)INT64_MAX) == 0);
  chk("wm-py-umax", kotoba_aiueos_wm_hit(2, 2, 100, UINT64_MAX) == 0);
  chk("wm-py-hi32", kotoba_aiueos_wm_hit(2, 2, 100, (1ULL << 32) | 80ULL) == 0);
  chk("wm-py-16385", kotoba_aiueos_wm_hit(2, 2, 100, 16385) == 0);
}

static uint8_t u_page[4096] __attribute__((aligned(4096)));
static uint8_t a_page[4096] __attribute__((aligned(4096)));
static uint8_t e_page[4096] __attribute__((aligned(4096)));

static void setup_ev(uint32_t id, uint16_t type, uint16_t code, uint32_t val) {
  zero_buf(u_page, 4096); zero_buf(a_page, 4096); zero_buf(e_page, 4096);
  *(uint16_t *)(u_page + 2) = 1;
  *(uint32_t *)(u_page + 4) = id;
  if (id < 4) {
    *(uint16_t *)(e_page + id * 8) = type;
    *(uint16_t *)(e_page + id * 8 + 2) = code;
    *(uint32_t *)(e_page + id * 8 + 4) = val;
  }
}

static void run_vuln008(void) {
  volatile uint16_t db = 0;
  // Valid EV_KEY press (want=1), code=30
  setup_ev(0, 1, 30, 1); aiueos_net_test_input_reset();
  chk("kbd-key30-press", aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 1) == 30 &&
      aiueos_input_dropped() == 0 && *(uint16_t *)(a_page + 2) == 1);
  // Valid EV_KEY code=1 and boundary code=767 (want=2, value=2)
  setup_ev(1, 1, 1, 0); aiueos_net_test_input_reset();
  chk("kbd-key1-rel", aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 2) == 4 && aiueos_input_dropped() == 0);
  setup_ev(2, 1, 767, 2); aiueos_net_test_input_reset();
  chk("kbd-key767-rep", aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 2) == (767 * 4 + 2) && aiueos_input_dropped() == 0);
  // Valid EV_SYN (0,0,0) -> raw=2, dropped=0, recycled
  setup_ev(0, 0, 0, 0); aiueos_net_test_input_reset();
  chk("kbd-evsyn-raw", kotoba_aiueos_kbd_reap((uint64_t)(uintptr_t)u_page, 4096, (uint64_t)(uintptr_t)a_page, 4096, (uint64_t)(uintptr_t)e_page, 4096, 1U << 16) == 2);
  setup_ev(0, 0, 0, 0); aiueos_net_test_input_reset();
  chk("kbd-evsyn-ok", aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 1) == 0 &&
      aiueos_input_dropped() == 0 && *(uint16_t *)(a_page + 2) == 1);

  // Invalid / out-of-range events -> raw=3, recycled, dropped=1
  struct { const char *name; uint16_t t, c; uint32_t v; } bad[] = {
    {"kbd-code0", 1, 0, 1},
    {"kbd-code768", 1, 768, 1},
    {"kbd-code65535", 1, 65535, 1},
    {"kbd-val3", 1, 30, 3},
    {"kbd-valmax", 1, 30, 0xffffffffU},
    {"kbd-type-rel", 2, 1, 1},
    {"kbd-type-abs", 3, 0, 100},
    {"kbd-type-max", 0xffff, 1, 1},
    {"kbd-syn-code1", 0, 1, 0},
    {"kbd-syn-val1", 0, 0, 1},
  };
  for (unsigned i = 0; i < sizeof(bad) / sizeof(bad[0]); i++) {
    setup_ev(0, bad[i].t, bad[i].c, bad[i].v); aiueos_net_test_input_reset();
    uint64_t raw = kotoba_aiueos_kbd_reap((uint64_t)(uintptr_t)u_page, 4096, (uint64_t)(uintptr_t)a_page, 4096, (uint64_t)(uintptr_t)e_page, 4096, 1U << 16);
    chk(bad[i].name, raw == 3 && *(uint16_t *)(a_page + 2) == 1);
    setup_ev(0, bad[i].t, bad[i].c, bad[i].v); aiueos_net_test_input_reset();
    uint32_t got = aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 1);
    chk(bad[i].name, got == 0 && aiueos_input_dropped() == 1 && *(uint16_t *)(a_page + 2) == 1);
  }
  // Descriptor id=4 -> raw=1, dropped=1, NOT recycled
  setup_ev(4, 1, 30, 1); aiueos_net_test_input_reset();
  chk("kbd-id4-raw", kotoba_aiueos_kbd_reap((uint64_t)(uintptr_t)u_page, 4096, (uint64_t)(uintptr_t)a_page, 4096, (uint64_t)(uintptr_t)e_page, 4096, 1U << 16) == 1);
  setup_ev(4, 1, 30, 1); aiueos_net_test_input_reset();
  chk("kbd-id4-drop", aiueos_net_test_kbd_recycle_one(u_page, a_page, e_page, &db, 1) == 0 &&
      aiueos_input_dropped() == 1 && *(uint16_t *)(a_page + 2) == 0);
}

void test_main(void) {
  for (uint8_t *p = _bss_start; p < _bss_end; p++) *p = 0;
  run_vuln003();
  run_vuln004();
  run_vuln005();
  run_vuln007();
  run_vuln008();
  log_str("SUMMARY pass="); log_u32(g_pass); log_str(" fail="); log_u32(g_fail); log_str("\\nDONE\\n");
}
`;

const DRIVER_NOENT_C = `${COMMON_HEADER}
void test_main(void) {
  for (uint8_t *p = _bss_start; p < _bss_end; p++) *p = 0;
  uint32_t x = 1, isn = 1;
  uint16_t tx = 1, cp = 1;
  chk("hw-noent-dhcp", aiueos_net_test_dhcp_pick_xid(&x) == 0);
  chk("hw-noent-tcp", aiueos_net_test_tcp_isn(0x0a00020fU, 0x0a000264U, 49152, 9000, &isn) == 0);
  chk("hw-noent-dns", aiueos_net_test_dns_pick_params(0x0a000203U, &tx, &cp) == 0);
  log_str("SUMMARY pass="); log_u32(g_pass); log_str(" fail="); log_u32(g_fail); log_str("\\nDONE\\n");
}
`;

function hasCmd(cmd: string): boolean {
  return spawnSync("which", [cmd], { stdio: "ignore" }).status === 0;
}

function buildAndBoot(name: string, driverSrc: string, cpu: string): string {
  const linkPath = path.join(WORK, "link.ld");
  fs.writeFileSync(linkPath, LINK_LD);
  const drvPath = path.join(WORK, `${name}.c`);
  fs.writeFileSync(drvPath, driverSrc);

  const cf = [
    "-target", "x86_64-freestanding-none",
    "-std=c11", "-O2",
    "-ffreestanding", "-fno-stack-protector", "-mno-red-zone", "-fno-pic",
    "-ffunction-sections", "-fdata-sections",
    `-I${KERNEL_DIR}`,
  ];
  const entryO = path.join(WORK, "entry.o");
  if (!fs.existsSync(entryO)) {
    execFileSync("zig", ["cc", "-target", "x86_64-freestanding-none", "-c", "-o", entryO, ENTRY_S], { stdio: "inherit" });
  }
  const pciO = path.join(WORK, "pci.o");
  if (!fs.existsSync(pciO)) {
    execFileSync("zig", ["cc", ...cf, "-DAIUEOS_NET_SECURITY_TEST_HOOKS=1", "-c", "-o", pciO, path.join(KERNEL_DIR, "pci.c")], { stdio: "inherit" });
  }
  const drvO = path.join(WORK, `${name}.o`);
  execFileSync("zig", ["cc", ...cf, "-c", "-o", drvO, drvPath], { stdio: "inherit" });

  // Stubs only for unrelated functions stripped by --gc-sections or never reached by test hooks
  const stubPath = path.join(WORK, "stubs.c");
  if (!fs.existsSync(stubPath)) {
    fs.writeFileSync(
      stubPath,
      `#include <stdint.h>
void *aiueos_allocate_physical_page(void) { return 0; }
int aiueos_dma_test_policy_allows_unisolated(void) { return 0; }
int aiueos_vtd_pci_dma_allowed(uint8_t b, uint8_t d, uint8_t f) { (void)b;(void)d;(void)f; return 0; }
int aiueos_vtd_translation_enabled(void) { return 0; }
int aiueos_tls13_clienthello(uint8_t *b, uint32_t *n) { (void)b;(void)n; return 0; }
int aiueos_tls13_feed(const uint8_t *b, uint32_t n) { (void)b;(void)n; return 0; }
void aiueos_tls13_reset(void) {}
int aiueos_tls13_saw_record(void) { return 0; }
uint8_t aiueos_tls13_first_record_type(void) { return 0; }
int aiueos_tls13_handshake_ready(void) { return 0; }
const uint8_t *aiueos_tls13_app(void) { return 0; }
uint32_t aiueos_tls13_app_len(void) { return 0; }
int aiueos_tls13_run_certverify(void) { return 0; }
int aiueos_tls13_take_finished(uint8_t *b, uint32_t *n) { (void)b;(void)n; return 0; }
int aiueos_tls13_take_http(uint8_t *b, uint32_t *n) { (void)b;(void)n; return 0; }
uint32_t aiueos_tls13_stage(void) { return 0; }
uint32_t aiueos_tls13_rx_buffered(void) { return 0; }
uint8_t aiueos_tls13_last_record_type(void) { return 0; }
uint8_t aiueos_tls13_last_inner_type(void) { return 0; }
int aiueos_tls13_failed(void) { return 0; }
uint32_t aiueos_tls13_nst_count(void) { return 0; }
`,
    );
  }
  const stubO = path.join(WORK, "stubs.o");
  if (!fs.existsSync(stubO)) {
    execFileSync("zig", ["cc", ...cf, "-c", "-o", stubO, stubPath], { stdio: "inherit" });
  }

  const kotobaObjs = [
    "dhcp-build.o", "dhcp-reply-valid.o", "dns-query.o", "dns-answer.o",
    "wm-hit.o", "kbd-reap.o", "sha256.o", "udp-checksum.o",
  ].map((f) => path.join(KOTOBA_DIR, f));

  const img = path.join(WORK, `${name}.bin`);
  execFileSync(
    "zig",
    [
      "ld.lld", "-nostdlib", "-static", "--gc-sections",
      "-T", linkPath, "--oformat", "binary",
      "-o", img,
      entryO, drvO, pciO, stubO, ...kotobaObjs,
    ],
    { stdio: "inherit" },
  );

  const serialPath = path.join(WORK, `${name}.serial`);
  spawnSync(
    "qemu-system-x86_64",
    [
      "-kernel", img,
      "-display", "none",
      "-no-reboot",
      "-m", "128",
      "-cpu", cpu,
      "-debugcon", `file:${serialPath}`,
      "-device", "isa-debug-exit,iobase=0xf4,iosize=4",
    ],
    { timeout: 120_000, stdio: "ignore" },
  );
  return fs.readFileSync(serialPath, "utf8");
}

describe("AIUEOS net, WM, and virtio-input security hardening (VULN-003/004/005/007/008)", () => {
  it("passes all positive and negative-control vectors on real pci.c + Kotoba objects under QEMU -cpu max", { timeout: 240_000 }, () => {
    if (!hasCmd("zig") || !hasCmd("qemu-system-x86_64")) return;
    const serial = buildAndBoot("prb_max", DRIVER_MAIN_C, "max");
    assert.ok(serial.includes("DONE"), `QEMU -cpu max test did not finish:\n${serial}`);
    const m = /SUMMARY pass=(\d+) fail=(\d+)/.exec(serial);
    assert.ok(m, `missing SUMMARY in output:\n${serial}`);
    assert.equal(Number(m[2]), 0, `failures:\n${serial}`);
    assert.ok(Number(m[1]) >= 100, `expected >=100 checks, got ${m[1]}`);
  });

  it("fails closed on DHCP XID, TCP ISN, and DNS TXID/port when CPU lacks RDRAND and no Virtio-RNG is attached (-cpu qemu64)", { timeout: 180_000 }, () => {
    if (!hasCmd("zig") || !hasCmd("qemu-system-x86_64")) return;
    const serial = buildAndBoot("prb_noent", DRIVER_NOENT_C, "qemu64");
    assert.ok(serial.includes("DONE"), `QEMU -cpu qemu64 test did not finish:\n${serial}`);
    const m = /SUMMARY pass=(\d+) fail=(\d+)/.exec(serial);
    assert.ok(m, `missing SUMMARY in output:\n${serial}`);
    assert.equal(Number(m[2]), 0, `failures:\n${serial}`);
    assert.equal(Number(m[1]), 3, `expected 3 fail-closed checks, got ${m[1]}`);
  });
});
