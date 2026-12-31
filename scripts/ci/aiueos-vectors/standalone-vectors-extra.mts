// Additional independent native vectors for 19 standalone reproduced AIUEOS
// kernel `.o` objects (20 exported symbols, undef="") without `.edn` contract
// files (kotoba-lang/aiueos#406 Batch 4).
import { createHash } from "node:crypto";
import { asciiBytes, hexToBytes, type PreparedVector, writeBe } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const scalar = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

const fnv32 = (bytes: Uint8Array, start = 0, len = bytes.length - start): number => {
  let h = 2166136261n;
  for (let i = start; i < start + len; i++) {
    h = ((h ^ BigInt(bytes[i])) * 16777619n) & 0xffffffffn;
  }
  return Number(h);
};

const u32Le = (buf: Uint8Array, off: number, val: number): void => {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
};

const u16Be = (buf: Uint8Array, off: number, val: number): void => {
  buf[off] = (val >>> 8) & 0xff;
  buf[off + 1] = val & 0xff;
};

const rfc1071 = (bytes: Uint8Array, start: number, len: number, seed = 0): number => {
  let sum = seed;
  for (let i = 0; i + 1 < len; i += 2) sum += (bytes[start + i] << 8) | bytes[start + i + 1];
  if ((len & 1) === 1) sum += bytes[start + len - 1] << 8;
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return (~sum) & 0xffff;
};

const makeJournalRecord = (seq: number): Uint8Array => {
  const b = new Uint8Array(64);
  u32Le(b, 0, 1247103297);
  u32Le(b, 4, 3296850);
  u32Le(b, 8, 2);
  u32Le(b, 12, seq);
  u32Le(b, 16, 2);
  u32Le(b, 20, 32);
  u32Le(b, 32, 3);
  u32Le(b, 36, 1);
  u32Le(b, 40, 16);
  const tag = `KOTOBASE-OBJ-${String(seq).padStart(3, "0")}`;
  b.set(asciiBytes(tag), 48);
  u32Le(b, 44, fnv32(b, 48, 16));
  u32Le(b, 24, fnv32(b, 32, 32));
  u32Le(b, 28, fnv32(b, 0, 28));
  return b;
};

const makeSuperblock = (): Uint8Array => {
  const b = new Uint8Array(512);
  u32Le(b, 0, 1163217217);
  u32Le(b, 4, 3232582);
  u32Le(b, 8, 3);
  u32Le(b, 12, 108);
  u32Le(b, 16, 2);
  u32Le(b, 24, 108);
  u32Le(b, 28, 64);
  u32Le(b, 36, 4);
  u32Le(b, 40, 80);
  u32Le(b, 76, 5);
  u32Le(b, 80, 1);
  b.set(asciiBytes("AIUEOS-SUPERBLOCK-OBJ"), 108);
  u32Le(b, 32, fnv32(b, 108, 64));
  return b;
};

const makeUdpFrame = (validChecksum: boolean): { frame: Uint8Array; zeroSum: number } => {
  const f = new Uint8Array(46);
  f.set([10, 0, 2, 15], 26);
  f.set([10, 0, 2, 2], 30);
  u16Be(f, 34, 12345);
  u16Be(f, 36, 53);
  u16Be(f, 38, 12);
  f.set(asciiBytes("test"), 42);
  const pseudo = ((10 << 8) | 0) + ((2 << 8) | 15) + ((10 << 8) | 0) + ((2 << 8) | 2) + 17 + 12;
  const zeroSum = rfc1071(f, 34, 12, pseudo);
  if (validChecksum) u16Be(f, 40, zeroSum);
  return { frame: f, zeroSum };
};

const makeTcpFrame = (validChecksum: boolean): Uint8Array => {
  const f = new Uint8Array(54);
  f.set([10, 0, 2, 15], 26);
  f.set([10, 0, 2, 2], 30);
  u16Be(f, 34, 49152);
  u16Be(f, 36, 443);
  f[46] = 0x50;
  f[47] = 0x02;
  u16Be(f, 48, 65535);
  const pseudo = ((10 << 8) | 0) + ((2 << 8) | 15) + ((10 << 8) | 0) + ((2 << 8) | 2) + 6 + 20;
  const csum = rfc1071(f, 34, 20, pseudo);
  u16Be(f, 50, validChecksum ? csum : csum ^ 0x01);
  return f;
};

const makeArpFrame = (opcode: number, senderIp: number): Uint8Array => {
  const f = new Uint8Array(42);
  u16Be(f, 12, 0x0806);
  u16Be(f, 14, 1);
  u16Be(f, 16, 0x0800);
  f[18] = 6;
  f[19] = 4;
  u16Be(f, 20, opcode);
  writeBe(f, 28, BigInt(senderIp), 4);
  return f;
};

const makeIcmpFrame = (opts?: { type?: number; badIpSum?: boolean; badIcmpSum?: boolean; seq?: number }): Uint8Array => {
  const f = new Uint8Array(46);
  u16Be(f, 12, 0x0800);
  f[14] = 0x45;
  u16Be(f, 16, 32);
  f[22] = 64;
  f[23] = 1;
  f.set([10, 0, 2, 2], 26);
  f.set([10, 0, 2, 15], 30);
  const ipSum = rfc1071(f, 14, 20);
  u16Be(f, 24, opts?.badIpSum ? ipSum ^ 0x01 : ipSum);
  f[34] = opts?.type ?? 0;
  f[35] = 0;
  u16Be(f, 38, 0x1234);
  u16Be(f, 40, opts?.seq ?? 7);
  f.set(asciiBytes("pong"), 42);
  const icmpSum = rfc1071(f, 34, 12);
  u16Be(f, 36, opts?.badIcmpSum ? icmpSum ^ 0x01 : icmpSum);
  return f;
};

// RFC 6979 Appendix A.2.5 (P-256, SHA-256, message="sample")
const P256_PRIV = hexToBytes("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721");
const P256_PUB = hexToBytes(
  "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6" +
  "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299",
);
const P256_DID = new Uint8Array([...asciiBytes("did:key:zDnaepBuvsQ8cpsWrVKw8fbpGpvPeNSjVPTWoq6cRqaYzBKVP"), 0]);
const RFC6979_K = hexToBytes("a6e3c57dd01abe90086538398355dd4c3b17aa873382b0f24d6129493d8aad60");
const RFC6979_SIG = hexToBytes(
  "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716" +
  "f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8",
);
const SAMPLE_DIGEST = new Uint8Array(createHash("sha256").update("sample", "utf8").digest());

const copySrc = hexToBytes("00112233445566778899aabbccddeeff");
const jrec7 = makeJournalRecord(7);
const jrecBadPayload = new Uint8Array(jrec7); jrecBadPayload[50] ^= 0x01;
const jrecBadHdrSum = new Uint8Array(jrec7); jrecBadHdrSum[28] ^= 0x01;
const sbOk = makeSuperblock();
const sbBadObj = new Uint8Array(sbOk); sbBadObj[110] ^= 0x01;
const sbBadMagic = new Uint8Array(sbOk); sbBadMagic[0] ^= 0x01;
const udpOk = makeUdpFrame(true);
const udpZero = makeUdpFrame(false);
const httpOk = asciiBytes("HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ntest");
const http204 = asciiBytes("HTTP/1.1 204 ");
const http404 = asciiBytes("HTTP/1.1 404 Not Found\r\n\r\n");
const http10 = asciiBytes("HTTP/1.0 200 ");
const httpNoEnd = asciiBytes("HTTP/1.1 200 OK\r\n");
const httpShort = asciiBytes("HTTP/1.1 20");

const flip = (src: Uint8Array, idx: number): Uint8Array => {
  const out = new Uint8Array(src);
  out[idx] ^= 0x01;
  return out;
};

export const STANDALONE_SUITES_EXTRA: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:kernel-probe", objectFile: "kernel-probe.o", symbol: "kotoba_aiueos_probe", arity: 0, kind: "single" },
    vectors: [{ vectorName: "answers-42", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_probe", args: [], expected: 42n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:copy-in", objectFile: "copy-in.o", symbol: "kotoba_aiueos_copy_in", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "copy-16", imageBytes: 64, patches: [{ offset: 0, bytes: copySrc }], steps: [{ symbol: "kotoba_aiueos_copy_in", args: ["@0", "16", "@32", "16", "16"], expected: 1n, expectMemory: [{ label: "dst", offset: 32, bytes: copySrc }] }] },
      { vectorName: "zero-count", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_copy_in", args: ["@0", "16", "@32", "16", "0"], expected: 0n, expectMemory: [] }] },
      { vectorName: "count-past-slen", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_copy_in", args: ["@0", "8", "@32", "16", "16"], expected: 0n, expectMemory: [] }] },
      { vectorName: "slen-513-refused", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_copy_in", args: ["@0", "513", "@32", "512", "16"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:syscall-range-valid", objectFile: "syscall-range-valid.o", symbol: "kotoba_aiueos_syscall_range_valid", arity: 4, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_syscall_range_valid", "inside-range", [0x1000, 64, 0x1000, 0x2000], 1),
      scalar("kotoba_aiueos_syscall_range_valid", "exact-full-range", [0x1000, 0x1000, 0x1000, 0x2000], 1),
      scalar("kotoba_aiueos_syscall_range_valid", "past-upper", [0x1ff0, 32, 0x1000, 0x2000], 0),
      scalar("kotoba_aiueos_syscall_range_valid", "zero-length", [0x1000, 0, 0x1000, 0x2000], 0),
      scalar("kotoba_aiueos_syscall_range_valid", "below-lower", [0x0fff, 16, 0x1000, 0x2000], 0),
      scalar("kotoba_aiueos_syscall_range_valid", "inverted-bounds", [0x2000, 16, 0x2000, 0x1000], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:mmio-map-admit", objectFile: "mmio-map-admit.o", symbol: "kotoba_aiueos_mmio_map_admit", arity: 2, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_mmio_map_admit", "admitted-1g-page", [0x40000000, 4096], 1),
      scalar("kotoba_aiueos_mmio_map_admit", "crosses-1g-boundary", [0x7ffff000, 8192], 0),
      scalar("kotoba_aiueos_mmio_map_admit", "below-1g-dram", [0x3ffff000, 4096], 0),
      scalar("kotoba_aiueos_mmio_map_admit", "zero-length", [0x40000000, 0], 0),
      scalar("kotoba_aiueos_mmio_map_admit", "over-1g-length", [0x40000000, 0x40000001], 0),
      scalar("kotoba_aiueos_mmio_map_admit", "past-40-bit-aperture", [0x10000000000n, 4096], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-extent-valid", objectFile: "pci-extent-valid.o", symbol: "kotoba_aiueos_pci_extent_valid", arity: 2, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_pci_extent_valid", "power-of-two", [0xfe000000, 4096], 1),
      scalar("kotoba_aiueos_pci_extent_valid", "non-power-of-two", [0xfe000000, 6144], 0),
      scalar("kotoba_aiueos_pci_extent_valid", "zero-value", [0, 4096], 0),
      scalar("kotoba_aiueos_pci_extent_valid", "zero-size", [0xfe000000, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:pci-region-valid", objectFile: "pci-region-valid.o", symbol: "kotoba_aiueos_pci_region_valid", arity: 3, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_pci_region_valid", "exact-bar", [0, 4096, 4096], 1),
      scalar("kotoba_aiueos_pci_region_valid", "past-end", [4092, 8, 4096], 0),
      scalar("kotoba_aiueos_pci_region_valid", "zero-bytes", [0, 0, 4096], 0),
      scalar("kotoba_aiueos_pci_region_valid", "offset-past-bar", [5000, 4, 4096], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:vtd-admit", objectFile: "vtd-admit.o", symbol: "kotoba_aiueos_vtd_admit", arity: 5, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_vtd_admit", "dmar-absent", [0, 0, 0, 0, 0], 2),
      scalar("kotoba_aiueos_vtd_admit", "admitted-with-remapping", [1, 0, 0x10, 1024 + 17179869184, (2 << 8) | 8], 653),
      scalar("kotoba_aiueos_vtd_admit", "topology-only-missing-cap", [1, 0, 0x10, 0, 2 << 8], 4),
      scalar("kotoba_aiueos_vtd_admit", "bad-segment", [1, 1, 0x10, 1024 + 17179869184, 2 << 8], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:journal-plan", objectFile: "journal-plan.o", symbol: "kotoba_aiueos_journal_plan", arity: 4, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_journal_plan", "both-valid-slot1-newer", [1, 5, 1, 9], 9n + 8589934593n),
      scalar("kotoba_aiueos_journal_plan", "both-valid-slot0-newer", [1, 9, 1, 5], 9n + 12884901889n),
      scalar("kotoba_aiueos_journal_plan", "slot0-only", [1, 3, 0, 99], 3n + 12884901889n),
      scalar("kotoba_aiueos_journal_plan", "slot1-only", [0, 99, 1, 4], 4n + 8589934593n),
      scalar("kotoba_aiueos_journal_plan", "neither-valid", [0, 0, 0, 0], 1),
    ],
  },
  {
    spec: { contractFile: "standalone:journal-record-build", objectFile: "journal-record-build.o", symbol: "kotoba_aiueos_journal_record_build", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "build-seq-7", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_journal_record_build", args: ["@0", "64", "7"], expected: 1n, expectMemory: [{ label: "record", offset: 0, bytes: jrec7 }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:journal-record-valid", objectFile: "journal-record-valid.o", symbol: "kotoba_aiueos_journal_record_valid", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "valid-record-7", imageBytes: 64, patches: [{ offset: 0, bytes: jrec7 }], steps: [{ symbol: "kotoba_aiueos_journal_record_valid", args: ["@0", "64"], expected: 1n, expectMemory: [] }] },
      { vectorName: "corrupted-payload", imageBytes: 64, patches: [{ offset: 0, bytes: jrecBadPayload }], steps: [{ symbol: "kotoba_aiueos_journal_record_valid", args: ["@0", "64"], expected: 0n, expectMemory: [] }] },
      { vectorName: "corrupted-header-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: jrecBadHdrSum }], steps: [{ symbol: "kotoba_aiueos_journal_record_valid", args: ["@0", "64"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-length-63", imageBytes: 64, patches: [{ offset: 0, bytes: jrec7 }], steps: [{ symbol: "kotoba_aiueos_journal_record_valid", args: ["@0", "63"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:superblock-valid", objectFile: "superblock-valid.o", symbol: "kotoba_aiueos_superblock_valid", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "valid-512", imageBytes: 512, patches: [{ offset: 0, bytes: sbOk }], steps: [{ symbol: "kotoba_aiueos_superblock_valid", args: ["@0", "512"], expected: 1n, expectMemory: [] }] },
      { vectorName: "corrupted-object-span", imageBytes: 512, patches: [{ offset: 0, bytes: sbBadObj }], steps: [{ symbol: "kotoba_aiueos_superblock_valid", args: ["@0", "512"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-magic", imageBytes: 512, patches: [{ offset: 0, bytes: sbBadMagic }], steps: [{ symbol: "kotoba_aiueos_superblock_valid", args: ["@0", "512"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-length-511", imageBytes: 512, patches: [{ offset: 0, bytes: sbOk }], steps: [{ symbol: "kotoba_aiueos_superblock_valid", args: ["@0", "511"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:service-lifecycle", objectFile: "service-lifecycle.o", symbol: "kotoba_aiueos_service_lifecycle", arity: 4, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_service_lifecycle", "start-gen-0", [0, 0, 2, 3], 1n + 4294967296n),
      scalar("kotoba_aiueos_service_lifecycle", "restart-within-budget", [1, 0, 1, 3], 2n + 65536n + 8589934592n),
      scalar("kotoba_aiueos_service_lifecycle", "restart-at-budget", [1, 3, 1, 3], 0),
      scalar("kotoba_aiueos_service_lifecycle", "stop", [2, 1, 3, 3], 2n + 65536n + 12884901888n),
      scalar("kotoba_aiueos_service_lifecycle", "keepalive", [2, 1, 0, 3], 2n + 65536n),
    ],
  },
  {
    spec: { contractFile: "standalone:http-cid-body", objectFile: "http-head.o", symbol: "kotoba_aiueos_http_cid_body", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "ok-200-body-offset-38", imageBytes: 64, patches: [{ offset: 0, bytes: httpOk }], steps: [{ symbol: "kotoba_aiueos_http_cid_body", args: ["@0", String(httpOk.length)], expected: 38n, expectMemory: [] }] },
      { vectorName: "refuse-404", imageBytes: 64, patches: [{ offset: 0, bytes: http404 }], steps: [{ symbol: "kotoba_aiueos_http_cid_body", args: ["@0", String(http404.length)], expected: 0n, expectMemory: [] }] },
      { vectorName: "missing-crlfcrlf", imageBytes: 64, patches: [{ offset: 0, bytes: httpNoEnd }], steps: [{ symbol: "kotoba_aiueos_http_cid_body", args: ["@0", String(httpNoEnd.length)], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-11", imageBytes: 64, patches: [{ offset: 0, bytes: httpShort }], steps: [{ symbol: "kotoba_aiueos_http_cid_body", args: ["@0", String(httpShort.length)], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:http-success", objectFile: "http-head.o", symbol: "kotoba_aiueos_http_success", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "ok-200", imageBytes: 64, patches: [{ offset: 0, bytes: httpOk }], steps: [{ symbol: "kotoba_aiueos_http_success", args: ["@0", String(httpOk.length)], expected: 1n, expectMemory: [] }] },
      { vectorName: "ok-204", imageBytes: 64, patches: [{ offset: 0, bytes: http204 }], steps: [{ symbol: "kotoba_aiueos_http_success", args: ["@0", String(http204.length)], expected: 1n, expectMemory: [] }] },
      { vectorName: "refuse-404", imageBytes: 64, patches: [{ offset: 0, bytes: http404 }], steps: [{ symbol: "kotoba_aiueos_http_success", args: ["@0", String(http404.length)], expected: 0n, expectMemory: [] }] },
      { vectorName: "refuse-http-1-0", imageBytes: 64, patches: [{ offset: 0, bytes: http10 }], steps: [{ symbol: "kotoba_aiueos_http_success", args: ["@0", String(http10.length)], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:udp-checksum", objectFile: "udp-checksum.o", symbol: "kotoba_aiueos_udp_checksum_sum", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "valid-udp-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: udpOk.frame }], steps: [{ symbol: "kotoba_aiueos_udp_checksum_sum", args: ["@0", "46", "12"], expected: 0n, expectMemory: [] }] },
      { vectorName: "zeroed-udp-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: udpZero.frame }], steps: [{ symbol: "kotoba_aiueos_udp_checksum_sum", args: ["@0", "46", "12"], expected: BigInt(udpZero.zeroSum), expectMemory: [] }] },
      { vectorName: "mismatched-n", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_udp_checksum_sum", args: ["@0", "45", "12"], expected: 65535n, expectMemory: [] }] },
      scalar("kotoba_aiueos_udp_checksum_sum", "null-frame", [0, 46, 12], 65535),
    ],
  },
  {
    spec: { contractFile: "standalone:tcp-checksum-ok", objectFile: "tcp-checksum-ok.o", symbol: "kotoba_aiueos_tcp_checksum_ok", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "valid-tcp-20", imageBytes: 64, patches: [{ offset: 0, bytes: makeTcpFrame(true) }], steps: [{ symbol: "kotoba_aiueos_tcp_checksum_ok", args: ["@0", "54", "40", "167772687", "167772674"], expected: 1n, expectMemory: [] }] },
      { vectorName: "corrupted-tcp-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: makeTcpFrame(false) }], steps: [{ symbol: "kotoba_aiueos_tcp_checksum_ok", args: ["@0", "54", "40", "167772687", "167772674"], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-ip-total-39", imageBytes: 64, patches: [{ offset: 0, bytes: makeTcpFrame(true) }], steps: [{ symbol: "kotoba_aiueos_tcp_checksum_ok", args: ["@0", "54", "39", "167772687", "167772674"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:net-arp-reply-valid", objectFile: "net-arp-reply-valid.o", symbol: "kotoba_aiueos_net_arp_reply_valid", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "valid-arp-reply", imageBytes: 64, patches: [{ offset: 0, bytes: makeArpFrame(2, 0x0a000202) }], steps: [{ symbol: "kotoba_aiueos_net_arp_reply_valid", args: ["@0", "42", "167772674"], expected: 1n, expectMemory: [] }] },
      { vectorName: "refuse-arp-request", imageBytes: 64, patches: [{ offset: 0, bytes: makeArpFrame(1, 0x0a000202) }], steps: [{ symbol: "kotoba_aiueos_net_arp_reply_valid", args: ["@0", "42", "167772674"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-sender-ip", imageBytes: 64, patches: [{ offset: 0, bytes: makeArpFrame(2, 0x0a000203) }], steps: [{ symbol: "kotoba_aiueos_net_arp_reply_valid", args: ["@0", "42", "167772674"], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-41", imageBytes: 64, patches: [{ offset: 0, bytes: makeArpFrame(2, 0x0a000202) }], steps: [{ symbol: "kotoba_aiueos_net_arp_reply_valid", args: ["@0", "41", "167772674"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ipv4-icmp-reply-valid", objectFile: "ipv4-icmp-reply-valid.o", symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "valid-echo-reply", imageBytes: 64, patches: [{ offset: 0, bytes: makeIcmpFrame() }], steps: [{ symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", args: ["@0", "46", "167772674", "4660", "7"], expected: 1n, expectMemory: [] }] },
      { vectorName: "refuse-echo-request", imageBytes: 64, patches: [{ offset: 0, bytes: makeIcmpFrame({ type: 8 }) }], steps: [{ symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", args: ["@0", "46", "167772674", "4660", "7"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-ip-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: makeIcmpFrame({ badIpSum: true }) }], steps: [{ symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", args: ["@0", "46", "167772674", "4660", "7"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-icmp-checksum", imageBytes: 64, patches: [{ offset: 0, bytes: makeIcmpFrame({ badIcmpSum: true }) }], steps: [{ symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", args: ["@0", "46", "167772674", "4660", "7"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-seq", imageBytes: 64, patches: [{ offset: 0, bytes: makeIcmpFrame({ seq: 8 }) }], steps: [{ symbol: "kotoba_aiueos_ipv4_icmp_reply_valid", args: ["@0", "46", "167772674", "4660", "7"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:p256-did", objectFile: "p256-did.o", symbol: "kotoba_aiueos_p256_did", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "rfc6979-did-key", imageBytes: 192, patches: [{ offset: 0, bytes: P256_PUB }], steps: [{ symbol: "kotoba_aiueos_p256_did", args: ["@0", "64", "@64", "96"], expected: 1n, expectMemory: [{ label: "did", offset: 64, bytes: P256_DID }] }] },
      { vectorName: "cap-57-too-small", imageBytes: 192, patches: [{ offset: 0, bytes: P256_PUB }], steps: [{ symbol: "kotoba_aiueos_p256_did", args: ["@0", "64", "@64", "57"], expected: 0n, expectMemory: [] }] },
      { vectorName: "pub-len-63", imageBytes: 192, patches: [{ offset: 0, bytes: P256_PUB }], steps: [{ symbol: "kotoba_aiueos_p256_did", args: ["@0", "63", "@64", "96"], expected: 0n, expectMemory: [] }] },
      { vectorName: "null-out", imageBytes: 192, patches: [{ offset: 0, bytes: P256_PUB }], steps: [{ symbol: "kotoba_aiueos_p256_did", args: ["@0", "64", "0", "96"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ecdsa-p256-sign", objectFile: "ecdsa-p256-sign.o", symbol: "kotoba_aiueos_ecdsa_p256_sign", arity: 6, kind: "single" },
    vectors: [
      {
        vectorName: "rfc6979-a-2-5-sample",
        imageBytes: 96 + 64 + 2048,
        patches: [
          { offset: 0, bytes: P256_PRIV },
          { offset: 32, bytes: SAMPLE_DIGEST },
          { offset: 64, bytes: RFC6979_K },
        ],
        steps: [{
          symbol: "kotoba_aiueos_ecdsa_p256_sign",
          args: ["@0", "96", "@96", "64", "@160", "2048"],
          expected: 1n,
          expectMemory: [{ label: "sig", offset: 96, bytes: RFC6979_SIG }],
        }],
      },
      {
        vectorName: "zero-nonce-refused",
        imageBytes: 96 + 64 + 2048,
        patches: [
          { offset: 0, bytes: P256_PRIV },
          { offset: 32, bytes: flip(SAMPLE_DIGEST, 0) },
        ],
        steps: [{
          symbol: "kotoba_aiueos_ecdsa_p256_sign",
          args: ["@0", "96", "@96", "64", "@160", "2048"],
          expected: 0n,
          expectMemory: [],
        }],
      },
    ],
  },
];
