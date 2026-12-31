// Independent vectors for 7 reproduced net/TLS/wrapper AIUEOS `.o` objects
// (15 exported symbols, kotoba-lang/aiueos#406). Wrapper objects execute live
// against their already-reproduced companion objects (device-worker-poll-response.o,
// job-protocol-dispatch.o, aes128-gcm.o, aes128-gcm-selftest.o, bytes.o).
import { asciiBytes, hexToBytes, type PreparedVector } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const rfc1071 = (bytes: Uint8Array, init = 0): number => {
  let sum = init;
  for (let i = 0; i < bytes.length; i += 2) {
    const hi = bytes[i];
    const lo = i + 1 < bytes.length ? bytes[i + 1] : 0;
    sum += (hi << 8) | lo;
  }
  while (sum >= 65536) sum = (sum & 0xffff) + (sum >>> 16);
  return (~sum) & 0xffff;
};
const putBe16 = (b: Uint8Array, off: number, v: number): void => {
  b[off] = (v >>> 8) & 0xff; b[off + 1] = v & 0xff;
};
const putBe32 = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(off, v >>> 0, false);
};
const u16Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(off, v & 0xffff, true);
};
const u32Le = (b: Uint8Array, off: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(off, v >>> 0, true);
};
const u64Le = (b: Uint8Array, off: number, v: bigint): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(off, v, true);
};

// arp-icmp-build
const macPair = Uint8Array.from([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x01, 0x52, 0x54, 0x00, 0x12, 0x34, 0x56]);
const arpBuildExp = new Uint8Array(42);
arpBuildExp.fill(0xff, 0, 6); arpBuildExp.set(macPair.subarray(6, 12), 6);
putBe16(arpBuildExp, 12, 2054); putBe16(arpBuildExp, 14, 1); putBe16(arpBuildExp, 16, 2048);
arpBuildExp[18] = 6; arpBuildExp[19] = 4; putBe16(arpBuildExp, 20, 1);
arpBuildExp.set(macPair.subarray(6, 12), 22);
putBe32(arpBuildExp, 28, 167772687); putBe32(arpBuildExp, 38, 167772674);

const icmpBuildExp = new Uint8Array(42);
icmpBuildExp.set(macPair.subarray(0, 6), 0); icmpBuildExp.set(macPair.subarray(6, 12), 6);
putBe16(icmpBuildExp, 12, 2048); icmpBuildExp[14] = 69; putBe16(icmpBuildExp, 16, 28);
putBe16(icmpBuildExp, 20, 16384); icmpBuildExp[22] = 64; icmpBuildExp[23] = 1;
putBe32(icmpBuildExp, 26, 167772687); putBe32(icmpBuildExp, 30, 167772674);
putBe16(icmpBuildExp, 24, rfc1071(icmpBuildExp.subarray(14, 34)));
icmpBuildExp[34] = 8; putBe16(icmpBuildExp, 38, 41440); putBe16(icmpBuildExp, 40, 1);
putBe16(icmpBuildExp, 36, rfc1071(icmpBuildExp.subarray(34, 42)));

// dhcp-build (346 B)
const ourMac = macPair.subarray(6, 12);
const makeDhcp = (type: number, reqIp: number, srvIp: number, xid: number): Uint8Array => {
  const f = new Uint8Array(346);
  f.fill(0xff, 0, 6); f.set(ourMac, 6);
  putBe16(f, 12, 2048); f[14] = 69; putBe16(f, 16, 332); putBe16(f, 20, 16384); f[22] = 64; f[23] = 17;
  putBe32(f, 30, 0xffffffff);
  putBe16(f, 34, 68); putBe16(f, 36, 67); putBe16(f, 38, 312);
  f[42] = 1; f[43] = 1; f[44] = 6; putBe32(f, 46, xid); putBe16(f, 52, 32768);
  f.set(ourMac, 70);
  putBe32(f, 278, 1669485411);
  f[282] = 53; f[283] = 1; f[284] = type;
  let at = 285;
  if (type === 3) {
    f[285] = 50; f[286] = 4; putBe32(f, 287, reqIp);
    f[291] = 54; f[292] = 4; putBe32(f, 293, srvIp);
    at = 297;
  }
  f.set([55, 4, 1, 3, 6, 51, 255], at);
  putBe16(f, 24, rfc1071(f.subarray(14, 34)));
  const ucsum = rfc1071(f.subarray(34, 346), 0xffff + 0xffff + 17 + 312);
  putBe16(f, 40, ucsum === 0 ? 0xffff : ucsum);
  return f;
};
const dhcpDiscoverExp = makeDhcp(1, 0, 0, 0x12345678);
const dhcpRequestExp = makeDhcp(3, 0x0a00020f, 0x0a000202, 0x12345678);

// dns-query (question: 3www7example3com0 + type A + class IN = 21 B -> total 75 B)
const dnsRec = new Uint8Array(28);
dnsRec.set(macPair.subarray(0, 6), 0);
dnsRec.set(macPair.subarray(6, 12), 6);
u32Le(dnsRec, 12, 0x0a00020f); u32Le(dnsRec, 16, 0x0a000203);
u16Le(dnsRec, 20, 53); u16Le(dnsRec, 22, 49152); u32Le(dnsRec, 24, 0x1234);
const dnsQ = Uint8Array.from([3, 119, 119, 119, 7, 101, 120, 97, 109, 112, 108, 101, 3, 99, 111, 109, 0, 0, 1, 0, 1]);
const dnsExp = new Uint8Array(54 + dnsQ.length);
dnsExp.set(macPair.subarray(0, 6), 0); dnsExp.set(macPair.subarray(6, 12), 6);
putBe16(dnsExp, 12, 2048); dnsExp[14] = 69; putBe16(dnsExp, 16, 40 + dnsQ.length);
putBe16(dnsExp, 20, 16384); dnsExp[22] = 64; dnsExp[23] = 17;
putBe32(dnsExp, 26, 0x0a00020f); putBe32(dnsExp, 30, 0x0a000203);
putBe16(dnsExp, 34, 49152); putBe16(dnsExp, 36, 53); putBe16(dnsExp, 38, 20 + dnsQ.length);
putBe16(dnsExp, 42, 0x1234); putBe16(dnsExp, 44, 0x0100); putBe16(dnsExp, 46, 1);
dnsExp.set(dnsQ, 54);
putBe16(dnsExp, 24, rfc1071(dnsExp.subarray(14, 34)));
const dnsPseudo = (0x0a00 >>> 0) + 0x020f + 0x0a00 + 0x0203 + 17 + (20 + dnsQ.length);
const dnsUcsum = rfc1071(dnsExp.subarray(34, dnsExp.length), dnsPseudo);
putBe16(dnsExp, 40, dnsUcsum === 0 ? 0xffff : dnsUcsum);

// device-worker-protocol (HTTP from contracts/device-worker-poll-response-v1.edn :job-accepted)
const dwpHttp = hexToBytes(
  "485454502f312e3120323030204f4b0d0a436f6e74656e742d547970653a206170706c69636174696f6e2f6a736f6e0d0a0d0a" +
  "7b226163636570746564223a747275652c226f7065726174696f6e223a22706f6c6c222c227265616479223a747275652c226a6f62223a7b226a6f622d6964223a223132333435222c22626f73223a3135313634337d7d",
);
const dwpStructExp = new Uint8Array(40);
u64Le(dwpStructExp, 0, 12345n); u32Le(dwpStructExp, 16, 151643); u32Le(dwpStructExp, 20, 1); u32Le(dwpStructExp, 24, 1);

// job-protocol end-to-end fixtures (from contracts/job-protocol-v1.edn)
const jpReq = asciiBytes("AIUEOS_JOB_V1 boot=0123456789abcdef id=209 kind=aiueos-micro-infer prompt=6d7572616b756d");
const jpReqExp = new Uint8Array(104);
const jpBoot = 0x0123456789abcdefn;
u64Le(jpReqExp, 0, jpBoot);
jpReqExp.set(asciiBytes("209"), 8);
jpReqExp.set(asciiBytes("murakum"), 29);
u32Le(jpReqExp, 96, 7);
const jpJobId = new Uint8Array(24);
jpJobId.set(asciiBytes("209"), 0);
const jpResIn = new Uint8Array(8);
jpResIn[0] = 0x75; u16Le(jpResIn, 4, 3); u16Le(jpResIn, 6, 5);
const jpResLine = asciiBytes("AIUEOS_JOB_RESULT_V1 boot=0123456789abcdef id=209 model=aiueos-char-bigram-v1 token=75 score=3 total=5 cycles=123456789");
const jpCommit = asciiBytes("AIUEOS_JOB_COMMIT_V1 boot=0123456789abcdef id=209 state=recorded");
const jpPing = asciiBytes("AIUEOS_NODE_PING_V1 boot=0123456789abcdef seq=4294967295");
const jpPongLine = asciiBytes("AIUEOS_NODE_PONG_V1 boot=0123456789abcdef seq=4294967295 state=ready");

// tls-aes-gcm (SP 800-38D 64-byte vector with AAD from contracts/aes128-gcm-v1.edn)
const gcmKey = hexToBytes("feffe9928665731c6d6a8d0340314de8");
const gcmNonce = hexToBytes("cafebabefacedbaddecaf888");
const gcmAad = hexToBytes("feedfacedeadbeeffeedfacedeadbeefabaddad2");
const gcmPt = hexToBytes("d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255");
const gcmCt = hexToBytes("4faa3ccbf07a91cfddce27c8578abaa1ed73bed1c3d08eb8b08021ff5d3549d4a282d3a85835e52d2da9e496273474dcccdbc9a28661dd66b87c441bd9ebbde7");
const gcmTag = hexToBytes("2b956e81820664242d50872ba9f521ee");
const gcmBadTag = new Uint8Array(gcmTag);
gcmBadTag[0] ^= 1;

const jpSeqExp = new Uint8Array(8);
u32Le(jpSeqExp, 0, 0xffffffff);

export const STANDALONE_SUITES_NET: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:arp-request-build", objectFile: "arp-icmp-build.o", symbol: "kotoba_aiueos_arp_request_build", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "build-arp-42", imageBytes: 128, patches: [{ offset: 64, bytes: macPair }], steps: [{ symbol: "kotoba_aiueos_arp_request_build", args: ["@0", "42", "@64", "12"], expected: 42n, expectMemory: [{ label: "arp", offset: 0, bytes: arpBuildExp }] }] },
      { vectorName: "bad-len", imageBytes: 128, patches: [], steps: [{ symbol: "kotoba_aiueos_arp_request_build", args: ["@0", "41", "@64", "12"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:icmp-echo-build", objectFile: "arp-icmp-build.o", symbol: "kotoba_aiueos_icmp_echo_build", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "build-icmp-42", imageBytes: 128, patches: [{ offset: 64, bytes: macPair }], steps: [{ symbol: "kotoba_aiueos_icmp_echo_build", args: ["@0", "42", "@64", "12"], expected: 42n, expectMemory: [{ label: "icmp", offset: 0, bytes: icmpBuildExp }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:dhcp-build", objectFile: "dhcp-build.o", symbol: "kotoba_aiueos_dhcp_build", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "discover-346", imageBytes: 512, patches: [{ offset: 384, bytes: ourMac }], steps: [{ symbol: "kotoba_aiueos_dhcp_build", args: ["@0", "346", "@384", "6", "1", "0", "0", String(0x12345678)], expected: 346n, expectMemory: [{ label: "discover", offset: 0, bytes: dhcpDiscoverExp }] }] },
      { vectorName: "request-346", imageBytes: 512, patches: [{ offset: 384, bytes: ourMac }], steps: [{ symbol: "kotoba_aiueos_dhcp_build", args: ["@0", "346", "@384", "6", "3", String(0x0a00020f), String(0x0a000202), String(0x12345678)], expected: 346n, expectMemory: [{ label: "request", offset: 0, bytes: dhcpRequestExp }] }] },
      { vectorName: "zero-xid-refused", imageBytes: 512, patches: [{ offset: 384, bytes: ourMac }], steps: [{ symbol: "kotoba_aiueos_dhcp_build", args: ["@0", "346", "@384", "6", "1", "0", "0", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:dns-query", objectFile: "dns-query.o", symbol: "kotoba_aiueos_dns_query_build", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "build-www-example-com", imageBytes: 256, patches: [{ offset: 128, bytes: dnsRec }, { offset: 160, bytes: dnsQ }], steps: [{ symbol: "kotoba_aiueos_dns_query_build", args: ["@0", String(dnsExp.length), "@128", "28", "@160", String(dnsQ.length)], expected: BigInt(dnsExp.length), expectMemory: [{ label: "dns", offset: 0, bytes: dnsExp }] }] },
      { vectorName: "short-qlen-refused", imageBytes: 256, patches: [{ offset: 128, bytes: dnsRec }], steps: [{ symbol: "kotoba_aiueos_dns_query_build", args: ["@0", "58", "@128", "28", "@160", "4"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-hs-step", objectFile: "tls13-hs.o", symbol: "kotoba_aiueos_tls13_hs_step", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "cert-msg-action-3", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([11, 0, 0, 2, 0, 0]) }], steps: [{ symbol: "kotoba_aiueos_tls13_hs_step", args: ["@0", "6", "0"], expected: 3n + 6n * 256n, expectMemory: [] }] },
      { vectorName: "finished-before-cv-refused", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([20, 0, 0, 0]) }], steps: [{ symbol: "kotoba_aiueos_tls13_hs_step", args: ["@0", "4", "0"], expected: 0n, expectMemory: [] }] },
      { vectorName: "finished-after-cv-ok", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([20, 0, 0, 0]) }], steps: [{ symbol: "kotoba_aiueos_tls13_hs_step", args: ["@0", "4", "1"], expected: 2n + 4n * 256n, expectMemory: [] }] },
      { vectorName: "need-more-bytes", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([11, 0, 0, 10]) }], steps: [{ symbol: "kotoba_aiueos_tls13_hs_step", args: ["@0", "4", "0"], expected: 1n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-record-step", objectFile: "tls13-hs.o", symbol: "kotoba_aiueos_tls13_record_step", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "server-hello", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([22, 3, 3, 0, 40]) }], steps: [{ symbol: "kotoba_aiueos_tls13_record_step", args: ["@0", "5", "0"], expected: 3n + 40n * 256n, expectMemory: [] }] },
      { vectorName: "unprotect-hs", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([23, 3, 3, 0, 20]) }], steps: [{ symbol: "kotoba_aiueos_tls13_record_step", args: ["@0", "5", "4"], expected: 5n, expectMemory: [] }] },
      { vectorName: "unprotect-ap", imageBytes: 32, patches: [{ offset: 0, bytes: Uint8Array.from([23, 3, 3, 0, 20]) }], steps: [{ symbol: "kotoba_aiueos_tls13_record_step", args: ["@0", "5", "5"], expected: 6n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-inner-step", objectFile: "tls13-hs.o", symbol: "kotoba_aiueos_tls13_inner_step", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "hs-msg", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_inner_step", args: ["@0", "4", "22", "0"], expected: 4n, expectMemory: [] }] },
      { vectorName: "ap-data", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_inner_step", args: ["@0", "4", "23", "1"], expected: 8n, expectMemory: [] }] },
      { vectorName: "close-notify", imageBytes: 16, patches: [{ offset: 0, bytes: Uint8Array.from([1, 0]) }], steps: [{ symbol: "kotoba_aiueos_tls13_inner_step", args: ["@0", "2", "21", "1"], expected: 9n, expectMemory: [] }] },
      { vectorName: "fatal-alert", imageBytes: 16, patches: [{ offset: 0, bytes: Uint8Array.from([2, 40]) }], steps: [{ symbol: "kotoba_aiueos_tls13_inner_step", args: ["@0", "2", "21", "1"], expected: 2n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:device-worker-protocol", objectFile: "device-worker-protocol.o", symbol: "aiueos_device_worker_poll_response", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "job-accepted-40b", imageBytes: 512, patches: [{ offset: 0, bytes: dwpHttp }, { offset: 256, bytes: new Uint8Array(40).fill(0xee) }], steps: [{ symbol: "aiueos_device_worker_poll_response", args: ["@0", String(dwpHttp.length), "@256"], expected: 1n, expectMemory: [{ label: "poll", offset: 256, bytes: dwpStructExp }] }] },
      { vectorName: "null-http-refused", imageBytes: 512, patches: [{ offset: 256, bytes: new Uint8Array(40).fill(0xee) }], steps: [{ symbol: "aiueos_device_worker_poll_response", args: ["0", "10", "@256"], expected: 0n, expectMemory: [{ label: "poll-untouched", offset: 256, bytes: new Uint8Array(40).fill(0xee) }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:job-request-parse", objectFile: "job-protocol.o", symbol: "aiueos_job_request_parse", arity: 4, kind: "single" },
    vectors: [{ vectorName: "parse-valid-req", imageBytes: 512, patches: [{ offset: 0, bytes: jpReq }], steps: [{ symbol: "aiueos_job_request_parse", args: ["@0", String(jpReq.length), String(jpBoot), "@256"], expected: 1n, expectMemory: [{ label: "req", offset: 256, bytes: jpReqExp }] }] }],
  },
  {
    spec: { contractFile: "standalone:job-result-payload", objectFile: "job-protocol.o", symbol: "aiueos_job_result_payload", arity: 6, kind: "single" },
    vectors: [{ vectorName: "format-result-119", imageBytes: 512, patches: [{ offset: 256, bytes: jpJobId }, { offset: 288, bytes: jpResIn }], steps: [{ symbol: "aiueos_job_result_payload", args: ["@0", "256", String(jpBoot), "@256", "@288", "123456789"], expected: BigInt(jpResLine.length), expectMemory: [{ label: "res", offset: 0, bytes: jpResLine }] }] }],
  },
  {
    spec: { contractFile: "standalone:job-commit-valid", objectFile: "job-protocol.o", symbol: "aiueos_job_commit_valid", arity: 4, kind: "single" },
    vectors: [{ vectorName: "valid-commit", imageBytes: 256, patches: [{ offset: 0, bytes: jpCommit }, { offset: 128, bytes: jpJobId }], steps: [{ symbol: "aiueos_job_commit_valid", args: ["@0", String(jpCommit.length), String(jpBoot), "@128"], expected: 1n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:node-ping-parse", objectFile: "job-protocol.o", symbol: "aiueos_node_ping_parse", arity: 4, kind: "single" },
    vectors: [{ vectorName: "valid-ping-max", imageBytes: 256, patches: [{ offset: 0, bytes: jpPing }], steps: [{ symbol: "aiueos_node_ping_parse", args: ["@0", String(jpPing.length), String(jpBoot), "@128"], expected: 1n, expectMemory: [{ label: "seq", offset: 128, bytes: jpSeqExp }] }] }],
  },
  {
    spec: { contractFile: "standalone:node-pong-payload", objectFile: "job-protocol.o", symbol: "aiueos_node_pong_payload", arity: 4, kind: "single" },
    vectors: [{ vectorName: "format-pong-68", imageBytes: 256, patches: [], steps: [{ symbol: "aiueos_node_pong_payload", args: ["@0", "256", String(jpBoot), "4294967295"], expected: BigInt(jpPongLine.length), expectMemory: [{ label: "pong", offset: 0, bytes: jpPongLine }] }] }],
  },
  {
    spec: { contractFile: "standalone:tls-aes-gcm-selftest", objectFile: "tls-aes-gcm.o", symbol: "aiueos_aes128_gcm_selftest", arity: 0, kind: "single" },
    vectors: [{ vectorName: "selftest-ok", imageBytes: 16, patches: [], steps: [{ symbol: "aiueos_aes128_gcm_selftest", args: [], expected: 1n, expectMemory: [] }] }],
  },
  {
    spec: { contractFile: "standalone:tls-aes-gcm-encrypt", objectFile: "tls-aes-gcm.o", symbol: "aiueos_aes128_gcm_encrypt", arity: 8, kind: "single" },
    vectors: [{ vectorName: "sp800-38d-seal", imageBytes: 512, patches: [{ offset: 0, bytes: gcmKey }, { offset: 32, bytes: gcmNonce }, { offset: 64, bytes: gcmAad }, { offset: 128, bytes: gcmPt }], steps: [{ symbol: "aiueos_aes128_gcm_encrypt", args: ["@0", "@32", "@64", String(gcmAad.length), "@128", String(gcmPt.length), "@256", "@384"], expected: 1n, expectMemory: [{ label: "ct", offset: 256, bytes: gcmCt }, { label: "tag", offset: 384, bytes: gcmTag }] }] }],
  },
  {
    spec: { contractFile: "standalone:tls-aes-gcm-decrypt", objectFile: "tls-aes-gcm.o", symbol: "aiueos_aes128_gcm_decrypt", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "sp800-38d-open", imageBytes: 512, patches: [{ offset: 0, bytes: gcmKey }, { offset: 32, bytes: gcmNonce }, { offset: 64, bytes: gcmAad }, { offset: 128, bytes: gcmCt }, { offset: 256, bytes: gcmTag }], steps: [{ symbol: "aiueos_aes128_gcm_decrypt", args: ["@0", "@32", "@64", String(gcmAad.length), "@128", String(gcmCt.length), "@256", "@384"], expected: 1n, expectMemory: [{ label: "pt", offset: 384, bytes: gcmPt }] }] },
      { vectorName: "tampered-tag-refused", imageBytes: 512, patches: [{ offset: 0, bytes: gcmKey }, { offset: 32, bytes: gcmNonce }, { offset: 64, bytes: gcmAad }, { offset: 128, bytes: gcmCt }, { offset: 256, bytes: gcmBadTag }], steps: [{ symbol: "aiueos_aes128_gcm_decrypt", args: ["@0", "@32", "@64", String(gcmAad.length), "@128", String(gcmCt.length), "@256", "@384"], expected: 0n, expectMemory: [{ label: "ct-preserved", offset: 384, bytes: gcmCt }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls-aes-gcm-unwrap", objectFile: "tls-aes-gcm.o", symbol: "aiueos_aes128_gcm_unwrap", arity: 5, kind: "single" },
    vectors: [{ vectorName: "sp800-38d-ctr-unwrap", imageBytes: 512, patches: [{ offset: 0, bytes: gcmKey }, { offset: 32, bytes: gcmNonce }, { offset: 128, bytes: gcmCt }], steps: [{ symbol: "aiueos_aes128_gcm_unwrap", args: ["@0", "@32", "@128", String(gcmCt.length), "@256"], expected: 1n, expectMemory: [{ label: "pt", offset: 256, bytes: gcmPt }] }] }],
  },
];
