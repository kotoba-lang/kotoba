// Independent vectors for 7 reproduced parser/builder/crypto AIUEOS `.o`
// objects (9 exported symbols, kotoba-lang/aiueos#406 Wave 10):
// idt-gate-build, rsa2048, device-result-text, dns-answer, ssh-userauth,
// tcp-build, tcp-segment-valid.
import { asciiBytes, bytesToHex, hexToBytes, type PreparedVector } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const rfc1071 = (bytes: Uint8Array, init = 0): number => {
  let sum = init;
  for (let i = 0; i < bytes.length; i += 2) {
    sum += (bytes[i] << 8) | (i + 1 < bytes.length ? bytes[i + 1] : 0);
  }
  while (sum >= 65536) sum = (sum & 0xffff) + (sum >>> 16);
  return (~sum) & 0xffff;
};
const putBe16 = (b: Uint8Array, o: number, v: number): void => { b[o] = (v >>> 8) & 0xff; b[o + 1] = v & 0xff; };
const putBe32 = (b: Uint8Array, o: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false);
};
const putBe64 = (b: Uint8Array, o: number, v: bigint): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(o, v, false);
};
const u32Le = (b: Uint8Array, o: number, v: number): void => {
  new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, true);
};
const sshStr = (data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(4 + data.length);
  putBe32(out, 0, data.length);
  out.set(data, 4);
  return out;
};
const concat = (...parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
};

// 1. idt-gate-build (16-byte IDT gate descriptor)
const idtHandler = 0xffffffff80123456n;
const idtExp = new Uint8Array(16);
idtExp[0] = 0x56; idtExp[1] = 0x34; idtExp[2] = 0x08; idtExp[3] = 0x00;
idtExp[4] = 0x00; idtExp[5] = 0x8e; idtExp[6] = 0x12; idtExp[7] = 0x80;
idtExp[8] = 0xff; idtExp[9] = 0xff; idtExp[10] = 0xff; idtExp[11] = 0xff;

// 2. rsa2048 (committed valid kernel signatures from scripts/rsa2048-native-diff/driver.c)
const RSA_SIG0 = hexToBytes(
  "18dcc35aaebcc3fd2e91bc142ef7c01881329303d6e55d11684be8f34fee898feca0db100edc5e0adaa4b0d19505b4b3" +
  "20a4bb691f11e8c9bbc0f039356c1fa250ccb1fda3f5d272bf5fa83293ae47bede91fc0078ecc96e3b5bb9cff2ef2213" +
  "f8de95df5682ed419307c3776ceb0dec812651169d513adf8c86c8f9e780433541140602ef3dd7f2eb3a33e559f6f006" +
  "8e7195f498e58e5333c59293a485e39dd86e2c977dbd831407c70eea6a5a79eb0abdbc37edda0f780e0f98a2b134c8e1" +
  "e7bea3ab836e02f9118e67e1d4ebf5c66366772d28840fe3edf72c09c008c8e89e1f539f6a66390a3518bbf1e34d6631" +
  "1a223e8f9629eec5b58aa9ea665db3df",
);
const RSA_DIG0 = hexToBytes("fac96374453bb441024d16828ca779d9737829e8a81f78a1cb1fbba98a90c555");
const RSA_SIG1 = hexToBytes(
  "a7c5648eea60ba59cc3b6fe0375034c165a7d9933bb6cfe76b3bb4347d6fd0dd9c915c665ebd62c566281933f5350f00" +
  "30b633f38cf28713646d2295d53a5850f6ef5a47811179b06a3eedfe9626f128e4fcb637844f963d96e180aed9988f0a" +
  "84ed7dee02583f9f9d1d4ce58c3fa2cfc93e2dbf363bed8100f717bbb093303617bb965f3623f0c22e55274cd31b872d" +
  "97f1e1e983f08037f66d12681d5f55442896d35262d42e9f3a1bf31db729264bdb091643cfd8ee315e1850b1d2e2a6bb" +
  "0507e52947f5c6e47d28a0ee1ff88abc5ab6d1cb797246c558ce9cbb4c722f05bd414fd6699a6459c039a02b0f584df7" +
  "314e4639ddfb0e8581c92fd8d57e90fe",
);
const RSA_DIG1 = hexToBytes("1f0e5897831d0de6bbcb15eec82a6e0c4b402b436689cec051bc6de3b5c4e905");
const RSA_DIG0_BAD = new Uint8Array(RSA_DIG0); RSA_DIG0_BAD[0] ^= 1;
const RSA_SIG0_BAD = new Uint8Array(RSA_SIG0); RSA_SIG0_BAD[255] ^= 1;

// 3. device-result-text (independent canonical + JSON body from old.c)
const drRec = new Uint8Array(288);
drRec.set([0x52, 0x54, 0x00, 0x12, 0x34, 0x56], 0);
for (let i = 0; i < 64; i++) drRec[8 + i] = i + 1;
for (let i = 0; i < 8; i++) drRec[72 + i] = 0xa0 + i;
for (let i = 0; i < 32; i++) drRec[80 + i] = 0x20 + i;
for (let i = 0; i < 16; i++) drRec[112 + i] = 0x80 + i;
for (let i = 0; i < 64; i++) drRec[128 + i] = 0xc0 + i;
const drNums = [75n, 99n, 8n, 7n, 1000n, 2000n, 3000n, 5000n, 256n, 4n, 2400000000n];
for (let k = 0; k < drNums.length; k++) putBe64(drRec, 192 + k * 8, drNums[k]);
const drNode = `aiueos-k16-${bytesToHex(drRec.subarray(0, 6))}`;
const drPub = bytesToHex(drRec.subarray(8, 72));
const drBoot = bytesToHex(drRec.subarray(72, 80));
const drModel = bytesToHex(drRec.subarray(80, 112));
const drNonce = bytesToHex(drRec.subarray(112, 128));
const drSig = bytesToHex(drRec.subarray(128, 192));
const drCanonical = asciiBytes(
  ["aiueos-k16-result-v2", drNode, drPub, drBoot, drModel, "Qwen3.8-27B-UD-IQ3_XXS.gguf", "2", ...drNums.map(String), drNonce].join("\n"),
);
const drJson = asciiBytes(
  `{"node":"${drNode}","public-key":"${drPub}","boot":"${drBoot}","model-sha256":"${drModel}",` +
  `"model":"Qwen3.8-27B-UD-IQ3_XXS.gguf","protocol":2,"token":75,"second-token":99,"generated-tokens":8,` +
  `"decode-tokens":7,"model-load-cycles":1000,"first-token-cycles":2000,"decode-cycles":3000,` +
  `"inference-cycles":5000,"vector-bits":256,"worker-threads":4,"tsc-hz":2400000000,"nonce":"${drNonce}","signature":"${drSig}"}`,
);

// 4. dns-answer (uncompressed + compressed-pointer 0xc00c A record responses)
const dnsQ = Uint8Array.from([3, 119, 119, 119, 7, 101, 120, 97, 109, 112, 108, 101, 3, 99, 111, 109, 0, 0, 1, 0, 1]);
const makeDnsAnswer = (compressed: boolean, ip: number, txid: number, flags: number, badIpSum = false): Uint8Array => {
  const ansName = compressed ? Uint8Array.from([0xc0, 0x0c]) : dnsQ.subarray(0, dnsQ.length - 4);
  const ans = concat(ansName, Uint8Array.from([0, 1, 0, 1, 0, 0, 0, 60, 0, 4]), Uint8Array.from([(ip >>> 24) & 255, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255]));
  const total = 20 + 8 + 12 + dnsQ.length + ans.length;
  const f = new Uint8Array(14 + total);
  putBe16(f, 12, 2048); f[14] = 69; putBe16(f, 16, total); f[22] = 64; f[23] = 17;
  putBe32(f, 26, 0x0a000203); putBe32(f, 30, 0x0a00020f);
  putBe16(f, 34, 53); putBe16(f, 36, 49152); putBe16(f, 38, 8 + 12 + dnsQ.length + ans.length);
  putBe16(f, 42, txid); putBe16(f, 44, flags); putBe16(f, 46, 1); putBe16(f, 48, 1);
  f.set(dnsQ, 54); f.set(ans, 54 + dnsQ.length);
  putBe16(f, 24, (rfc1071(f.subarray(14, 34)) ^ (badIpSum ? 1 : 0)) & 0xffff);
  const pseudo = 0x0a00 + 0x0203 + 0x0a00 + 0x020f + 17 + (8 + 12 + dnsQ.length + ans.length);
  const uc = rfc1071(f.subarray(34, f.length), pseudo);
  putBe16(f, 40, uc === 0 ? 0xffff : uc);
  return f;
};
const dnsPorts = (53 | (49152 << 16)) >>> 0;
const dnsComp = makeDnsAnswer(true, 0x5db8d822, 0x1234, 0x8180);
const dnsFull = makeDnsAnswer(false, 0x01020304, 0x1234, 0x8180);
const dnsBadSum = makeDnsAnswer(true, 0x5db8d822, 0x1234, 0x8180, true);
const dnsBadTxid = makeDnsAnswer(true, 0x5db8d822, 0x1235, 0x8180);

// 5. ssh-userauth
const sshNone = concat(Uint8Array.from([50]), sshStr(asciiBytes("runtime")), sshStr(asciiBytes("ssh-connection")), sshStr(asciiBytes("none")));
const sshKeyAlgo = asciiBytes("ecdsa-sha2-nistp256");
const sshQ = new Uint8Array(65); sshQ[0] = 4; for (let i = 0; i < 64; i++) sshQ[1 + i] = i + 1;
const sshBlob = concat(sshStr(sshKeyAlgo), sshStr(asciiBytes("nistp256")), sshStr(sshQ));
const sshPubMsg = concat(Uint8Array.from([50]), sshStr(asciiBytes("runtime")), sshStr(asciiBytes("ssh-connection")), sshStr(asciiBytes("publickey")), Uint8Array.from([1]), sshStr(sshKeyAlgo), sshStr(sshBlob));
const sshPubOutExp = new Uint8Array(24);
sshPubOutExp[0] = 1;
u32Le(sshPubOutExp, 4, sshPubMsg.length - sshBlob.length - 4 - sshKeyAlgo.length);
u32Le(sshPubOutExp, 8, sshKeyAlgo.length);
u32Le(sshPubOutExp, 12, sshPubMsg.length - sshBlob.length);
u32Le(sshPubOutExp, 16, sshBlob.length);
u32Le(sshPubOutExp, 20, sshPubMsg.length);
const sshAuthOk = sshQ.subarray(1, 65);
const sshAuthBad = new Uint8Array(sshAuthOk); sshAuthBad[63] ^= 1;

// 6 & 7. tcp-build + tcp-segment-valid
const tcpRec = new Uint8Array(48);
tcpRec.set([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x01, 0x52, 0x54, 0x00, 0x12, 0x34, 0x56], 0);
u32Le(tcpRec, 12, 0x0a00020f); u32Le(tcpRec, 16, 0x0a000202);
u32Le(tcpRec, 20, 49152 | (443 << 16)); u32Le(tcpRec, 24, 1000); u32Le(tcpRec, 28, 2000);
u32Le(tcpRec, 32, 0x18); u32Le(tcpRec, 36, 7); u32Le(tcpRec, 40, 4096);
const tcpPayload = asciiBytes("hello");
const tcpFrameExp = new Uint8Array(54 + tcpPayload.length);
tcpFrameExp.set(tcpRec.subarray(0, 12), 0);
putBe16(tcpFrameExp, 12, 2048); tcpFrameExp[14] = 69; putBe16(tcpFrameExp, 16, 40 + tcpPayload.length);
putBe16(tcpFrameExp, 18, 7); putBe16(tcpFrameExp, 20, 16384); tcpFrameExp[22] = 64; tcpFrameExp[23] = 6;
putBe32(tcpFrameExp, 26, 0x0a00020f); putBe32(tcpFrameExp, 30, 0x0a000202);
putBe16(tcpFrameExp, 34, 49152); putBe16(tcpFrameExp, 36, 443);
putBe32(tcpFrameExp, 38, 1000); putBe32(tcpFrameExp, 42, 2000);
tcpFrameExp[46] = 0x50; tcpFrameExp[47] = 0x18; putBe16(tcpFrameExp, 48, 4096);
tcpFrameExp.set(tcpPayload, 54);
putBe16(tcpFrameExp, 24, rfc1071(tcpFrameExp.subarray(14, 34)));
const tcpPseudo = 0x0a00 + 0x020f + 0x0a00 + 0x0202 + 6 + (20 + tcpPayload.length);
putBe16(tcpFrameExp, 50, rfc1071(tcpFrameExp.subarray(34, tcpFrameExp.length), tcpPseudo));
const tcpFrameBadCsum = new Uint8Array(tcpFrameExp); tcpFrameBadCsum[54] ^= 1;

export const STANDALONE_SUITES_PARSERS: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:idt-gate-build", objectFile: "idt-gate-build.o", symbol: "kotoba_aiueos_idt_gate_build", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "canonical-high-handler", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_idt_gate_build", args: [String(BigInt.asIntN(64, idtHandler)), "8", "0", "142", "@0", "16"], expected: 1n, expectMemory: [{ label: "idt", offset: 0, bytes: idtExp }] }] },
      { vectorName: "bad-selector", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_idt_gate_build", args: ["4096", "16", "0", "142", "@0", "16"], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-out-len", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_idt_gate_build", args: ["4096", "8", "0", "142", "@0", "8"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:rsa2048", objectFile: "rsa2048.o", symbol: "kotoba_aiueos_rsa2048_sha256_verify", arity: 7, kind: "single" },
    vectors: [
      { vectorName: "committed-sig-0-valid", imageBytes: 2048, patches: [{ offset: 0, bytes: RSA_SIG0 }, { offset: 256, bytes: RSA_DIG0 }], steps: [{ symbol: "kotoba_aiueos_rsa2048_sha256_verify", args: ["@0", "256", "@256", "32", "@320", "1284", "0"], expected: 1n, expectMemory: [] }] },
      { vectorName: "committed-sig-1-valid", imageBytes: 2048, patches: [{ offset: 0, bytes: RSA_SIG1 }, { offset: 256, bytes: RSA_DIG1 }], steps: [{ symbol: "kotoba_aiueos_rsa2048_sha256_verify", args: ["@0", "256", "@256", "32", "@320", "1284", "0"], expected: 1n, expectMemory: [] }] },
      { vectorName: "tampered-digest-refused", imageBytes: 2048, patches: [{ offset: 0, bytes: RSA_SIG0 }, { offset: 256, bytes: RSA_DIG0_BAD }], steps: [{ symbol: "kotoba_aiueos_rsa2048_sha256_verify", args: ["@0", "256", "@256", "32", "@320", "1284", "0"], expected: 0n, expectMemory: [] }] },
      { vectorName: "tampered-sig-refused", imageBytes: 2048, patches: [{ offset: 0, bytes: RSA_SIG0_BAD }, { offset: 256, bytes: RSA_DIG0 }], steps: [{ symbol: "kotoba_aiueos_rsa2048_sha256_verify", args: ["@0", "256", "@256", "32", "@320", "1284", "0"], expected: 0n, expectMemory: [] }] },
      { vectorName: "workspace-1283-refused", imageBytes: 2048, patches: [{ offset: 0, bytes: RSA_SIG0 }, { offset: 256, bytes: RSA_DIG0 }], steps: [{ symbol: "kotoba_aiueos_rsa2048_sha256_verify", args: ["@0", "256", "@256", "32", "@320", "1283", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:device-result-text", objectFile: "device-result-text.o", symbol: "kotoba_aiueos_device_result_text", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "mode-0-canonical", imageBytes: 1536, patches: [{ offset: 0, bytes: drRec }], steps: [{ symbol: "kotoba_aiueos_device_result_text", args: ["@0", "288", "0", "@512", "1024"], expected: BigInt(drCanonical.length), expectMemory: [{ label: "canonical", offset: 512, bytes: drCanonical }] }] },
      { vectorName: "mode-1-json-body", imageBytes: 1536, patches: [{ offset: 0, bytes: drRec }], steps: [{ symbol: "kotoba_aiueos_device_result_text", args: ["@0", "288", "1", "@512", "1024"], expected: BigInt(drJson.length), expectMemory: [{ label: "json", offset: 512, bytes: drJson }] }] },
      { vectorName: "cap-one-short", imageBytes: 1536, patches: [{ offset: 0, bytes: drRec }], steps: [{ symbol: "kotoba_aiueos_device_result_text", args: ["@0", "288", "0", "@512", String(drCanonical.length - 1)], expected: 0n, expectMemory: [] }] },
      { vectorName: "bad-mode-2", imageBytes: 1536, patches: [{ offset: 0, bytes: drRec }], steps: [{ symbol: "kotoba_aiueos_device_result_text", args: ["@0", "288", "2", "@512", "1024"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:dns-answer", objectFile: "dns-answer.o", symbol: "kotoba_aiueos_dns_answer", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "compressed-ptr-a-record", imageBytes: 256, patches: [{ offset: 0, bytes: dnsComp }, { offset: 192, bytes: dnsQ }], steps: [{ symbol: "kotoba_aiueos_dns_answer", args: ["@0", String(dnsComp.length), String(0x0a000203), String(0x0a00020f), String(dnsPorts), "@192", String(dnsQ.length), String(0x1234)], expected: 4294967296n + 0x5db8d822n, expectMemory: [] }] },
      { vectorName: "full-name-a-record", imageBytes: 256, patches: [{ offset: 0, bytes: dnsFull }, { offset: 192, bytes: dnsQ }], steps: [{ symbol: "kotoba_aiueos_dns_answer", args: ["@0", String(dnsFull.length), String(0x0a000203), String(0x0a00020f), String(dnsPorts), "@192", String(dnsQ.length), String(0x1234)], expected: 4294967296n + 0x01020304n, expectMemory: [] }] },
      { vectorName: "bad-ip-checksum", imageBytes: 256, patches: [{ offset: 0, bytes: dnsBadSum }, { offset: 192, bytes: dnsQ }], steps: [{ symbol: "kotoba_aiueos_dns_answer", args: ["@0", String(dnsBadSum.length), String(0x0a000203), String(0x0a00020f), String(dnsPorts), "@192", String(dnsQ.length), String(0x1234)], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-txid", imageBytes: 256, patches: [{ offset: 0, bytes: dnsBadTxid }, { offset: 192, bytes: dnsQ }], steps: [{ symbol: "kotoba_aiueos_dns_answer", args: ["@0", String(dnsBadTxid.length), String(0x0a000203), String(0x0a00020f), String(dnsPorts), "@192", String(dnsQ.length), String(0x1234)], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ssh-userauth-method", objectFile: "ssh-userauth.o", symbol: "kotoba_aiueos_ssh_userauth_method", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "method-none", imageBytes: 64, patches: [{ offset: 0, bytes: sshNone }], steps: [{ symbol: "kotoba_aiueos_ssh_userauth_method", args: ["@0", String(sshNone.length), "0"], expected: 1n, expectMemory: [] }] },
      { vectorName: "method-publickey", imageBytes: 256, patches: [{ offset: 0, bytes: sshPubMsg }], steps: [{ symbol: "kotoba_aiueos_ssh_userauth_method", args: ["@0", String(sshPubMsg.length), "1"], expected: 1n, expectMemory: [] }] },
      { vectorName: "method-mismatch", imageBytes: 64, patches: [{ offset: 0, bytes: sshNone }], steps: [{ symbol: "kotoba_aiueos_ssh_userauth_method", args: ["@0", String(sshNone.length), "1"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ssh-userauth-publickey", objectFile: "ssh-userauth.o", symbol: "kotoba_aiueos_ssh_userauth_publickey", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "parse-ecdsa-publickey", imageBytes: 320, patches: [{ offset: 0, bytes: sshPubMsg }], steps: [{ symbol: "kotoba_aiueos_ssh_userauth_publickey", args: ["@0", String(sshPubMsg.length), "@256", "24"], expected: 1n, expectMemory: [{ label: "parsed", offset: 256, bytes: sshPubOutExp }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ssh-authorized-blob", objectFile: "ssh-userauth.o", symbol: "kotoba_aiueos_ssh_authorized_blob", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "match-authorized-key", imageBytes: 384, patches: [{ offset: 0, bytes: sshBlob }, { offset: 128, bytes: sshAuthOk }], steps: [{ symbol: "kotoba_aiueos_ssh_authorized_blob", args: ["@0", String(sshBlob.length), "@128", "64", "@256", "64"], expected: 1n, expectMemory: [{ label: "key", offset: 256, bytes: sshAuthOk }] }] },
      { vectorName: "mismatch-key-refused", imageBytes: 384, patches: [{ offset: 0, bytes: sshBlob }, { offset: 128, bytes: sshAuthBad }], steps: [{ symbol: "kotoba_aiueos_ssh_authorized_blob", args: ["@0", String(sshBlob.length), "@128", "64", "@256", "64"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tcp-build", objectFile: "tcp-build.o", symbol: "kotoba_aiueos_tcp_build", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "build-psh-ack-hello", imageBytes: 256, patches: [{ offset: 128, bytes: tcpRec }, { offset: 192, bytes: tcpPayload }], steps: [{ symbol: "kotoba_aiueos_tcp_build", args: ["@0", String(tcpFrameExp.length), "@128", "48", "@192", String(tcpPayload.length)], expected: BigInt(tcpFrameExp.length), expectMemory: [{ label: "tcp", offset: 0, bytes: tcpFrameExp }] }] },
      { vectorName: "bad-rec-len", imageBytes: 256, patches: [{ offset: 128, bytes: tcpRec }], steps: [{ symbol: "kotoba_aiueos_tcp_build", args: ["@0", "54", "@128", "47", "0", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tcp-segment-valid", objectFile: "tcp-segment-valid.o", symbol: "kotoba_aiueos_tcp_segment_valid", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "valid-segment", imageBytes: 128, patches: [{ offset: 0, bytes: tcpFrameExp }], steps: [{ symbol: "kotoba_aiueos_tcp_segment_valid", args: ["@0", String(tcpFrameExp.length), String(0x0a00020f), "2000", String(0x18)], expected: 1n, expectMemory: [] }] },
      { vectorName: "bad-checksum", imageBytes: 128, patches: [{ offset: 0, bytes: tcpFrameBadCsum }], steps: [{ symbol: "kotoba_aiueos_tcp_segment_valid", args: ["@0", String(tcpFrameBadCsum.length), String(0x0a00020f), "2000", String(0x18)], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-ack", imageBytes: 128, patches: [{ offset: 0, bytes: tcpFrameExp }], steps: [{ symbol: "kotoba_aiueos_tcp_segment_valid", args: ["@0", String(tcpFrameExp.length), String(0x0a00020f), "2001", String(0x18)], expected: 0n, expectMemory: [] }] },
    ],
  },
];
