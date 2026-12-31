// Independent RFC 2104/4231/5280/6125/8446 vectors for the 7 reproduced
// TLS 1.3 AIUEOS `.o` objects (14 exported symbols, kotoba-lang/aiueos#406
// Wave 10): tls13-cert, tls13-x509, tls13-san, tls13-hello,
// tls13-keyschedule, tls13-keys, tls13-verify.
import { createHash, createHmac } from "node:crypto";
import { asciiBytes, hexToBytes } from "./edn.mts";
import type { StandaloneSuite } from "./standalone-vectors.mts";

const concat = (...parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
};
const putBe16 = (b: Uint8Array, o: number, v: number): void => {
  b[o] = (v >>> 8) & 0xff;
  b[o + 1] = v & 0xff;
};
const putBe24 = (b: Uint8Array, o: number, v: number): void => {
  b[o] = (v >>> 16) & 0xff;
  b[o + 1] = (v >>> 8) & 0xff;
  b[o + 2] = v & 0xff;
};
const u32Le = (v: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, v >>> 0, true);
  return out;
};
const u64Le = (v: bigint): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, v, true);
  return out;
};
const derLen = (n: number): Uint8Array => {
  if (n < 128) return Uint8Array.from([n]);
  if (n < 256) return Uint8Array.from([0x81, n]);
  return Uint8Array.from([0x82, (n >>> 8) & 0xff, n & 0xff]);
};
const derTlv = (tag: number, content: Uint8Array): Uint8Array =>
  concat(Uint8Array.from([tag]), derLen(content.length), content);
const derSeq = (...items: readonly Uint8Array[]): Uint8Array => derTlv(0x30, concat(...items));
const derSet = (...items: readonly Uint8Array[]): Uint8Array => derTlv(0x31, concat(...items));

const sha256 = (data: Uint8Array): Uint8Array =>
  new Uint8Array(createHash("sha256").update(data).digest());
const hmacSha256 = (key: Uint8Array, data: Uint8Array): Uint8Array =>
  new Uint8Array(createHmac("sha256", key).update(data).digest());
const hkdfExpandLabel = (
  secret: Uint8Array,
  label: string,
  ctx: Uint8Array,
  outLen: number,
): Uint8Array => {
  const lbl = asciiBytes(`tls13 ${label}`);
  const info = concat(
    Uint8Array.from([(outLen >>> 8) & 0xff, outLen & 0xff, lbl.length]),
    lbl,
    Uint8Array.from([ctx.length]),
    ctx,
    Uint8Array.from([1]),
  );
  return hmacSha256(secret, info).subarray(0, outLen);
};
const deriveSecret = (secret: Uint8Array, label: string, transcript: Uint8Array): Uint8Array =>
  hkdfExpandLabel(secret, label, sha256(transcript), 32);

// Shared canonical DER X.509 v3 P-256 certificate (RFC 6979 A.2.5 public point,
// BasicConstraints CA=true pathlen=2, KeyUsage digitalSignature+keyCertSign,
// SAN dNSName + iPAddress v4/v6) for tls13-cert, tls13-x509, and tls13-san.
const P256_PUB_64 = hexToBytes(
  "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6" +
  "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299",
);
const SPKI_PREFIX = hexToBytes(
  "3059301306072a8648ce3d020106082a8648ce3d03010703420004",
);
const ECDSA_SHA256_ALG = hexToBytes("300a06082a8648ce3d040302");
const DER_SIG_R = hexToBytes("400102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
const DER_SIG_S = hexToBytes("90112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");
const DER_SIG_RS = concat(DER_SIG_R, DER_SIG_S);
const DER_SIG_VALID = derSeq(
  derTlv(0x02, DER_SIG_R),
  derTlv(0x02, concat(Uint8Array.from([0x00]), DER_SIG_S)),
);
const DER_SIG_NONCANON = derSeq(
  derTlv(0x02, concat(Uint8Array.from([0x00]), DER_SIG_R)),
  derTlv(0x02, concat(Uint8Array.from([0x00]), DER_SIG_S)),
);

const cnName = (cn: string): Uint8Array =>
  derSeq(derSet(derSeq(derTlv(0x06, Uint8Array.from([0x55, 0x04, 0x03])), derTlv(0x0c, asciiBytes(cn)))));
const ISSUER_DER = cnName("ca");
const SUBJECT_DER = cnName("example.com");
const NOT_BEFORE_STR = "260101000000Z";
const NOT_AFTER_STR = "300101000000Z";
const NOT_BEFORE_EPOCH = BigInt(Date.UTC(2026, 0, 1, 0, 0, 0) / 1000);
const NOT_AFTER_EPOCH = BigInt(Date.UTC(2030, 0, 1, 0, 0, 0) / 1000);
const VALIDITY_DER = derSeq(
  derTlv(0x17, asciiBytes(NOT_BEFORE_STR)),
  derTlv(0x17, asciiBytes(NOT_AFTER_STR)),
);
const SPKI_DER = concat(SPKI_PREFIX, P256_PUB_64);
const BC_EXT = derSeq(
  derTlv(0x06, Uint8Array.from([0x55, 0x1d, 0x13])),
  derTlv(0x01, Uint8Array.from([0xff])),
  derTlv(0x04, derSeq(derTlv(0x01, Uint8Array.from([0xff])), derTlv(0x02, Uint8Array.from([0x02])))),
);
const KU_EXT = derSeq(
  derTlv(0x06, Uint8Array.from([0x55, 0x1d, 0x0f])),
  derTlv(0x01, Uint8Array.from([0xff])),
  derTlv(0x04, derTlv(0x03, Uint8Array.from([0x02, 0x84]))),
);
const SAN_ITEMS = concat(
  derTlv(0x82, asciiBytes("example.com")),
  derTlv(0x82, asciiBytes("*.sub.example.com")),
  derTlv(0x87, Uint8Array.from([192, 0, 2, 1])),
  derTlv(0x87, hexToBytes("20010db8000000000000000000000001")),
);
const SAN_EXT = derSeq(
  derTlv(0x06, Uint8Array.from([0x55, 0x1d, 0x11])),
  derTlv(0x04, derTlv(0x30, SAN_ITEMS)),
);
const EXT_CTX = derTlv(0xa3, derSeq(BC_EXT, KU_EXT, SAN_EXT));
const TBS_BODY = concat(
  derTlv(0xa0, derTlv(0x02, Uint8Array.from([0x02]))),
  derTlv(0x02, Uint8Array.from([0x01])),
  ECDSA_SHA256_ALG,
  ISSUER_DER,
  VALIDITY_DER,
  SUBJECT_DER,
  SPKI_DER,
  EXT_CTX,
);
const TBS_DER = derTlv(0x30, TBS_BODY);
const SIG_BS = derTlv(0x03, concat(Uint8Array.from([0x00]), DER_SIG_VALID));
const DER_X509_CERT = derSeq(TBS_DER, ECDSA_SHA256_ALG, SIG_BS);

// Exact offsets inside DER_X509_CERT for parse_x509[0..192)
const certHdrLen = 1 + derLen(TBS_DER.length + ECDSA_SHA256_ALG.length + SIG_BS.length).length;
const tbsHdrLen = 1 + derLen(TBS_BODY.length).length;
const issuerOff = certHdrLen + tbsHdrLen + 5 + 3 + ECDSA_SHA256_ALG.length;
const subjectOff = issuerOff + ISSUER_DER.length + VALIDITY_DER.length;
const spkiOff = subjectOff + SUBJECT_DER.length;
const sanItemsLen = SAN_ITEMS.length;
const sanItemsOff = DER_X509_CERT.length - ECDSA_SHA256_ALG.length - SIG_BS.length - sanItemsLen;
const X509_EXP = concat(
  P256_PUB_64,
  DER_SIG_RS,
  u64Le(NOT_BEFORE_EPOCH),
  u64Le(NOT_AFTER_EPOCH),
  u32Le(certHdrLen), u32Le(TBS_DER.length),
  u32Le(issuerOff), u32Le(ISSUER_DER.length),
  u32Le(subjectOff), u32Le(SUBJECT_DER.length),
  u32Le(spkiOff), u32Le(SPKI_DER.length),
  u32Le(sanItemsOff), u32Le(sanItemsLen),
  u32Le(0xff), // has_bc|is_ca|has_pathlen|has_ku|ku_digsig|ku_keycertsign|has_san|is_v3
  u32Le(2),    // pathlen
);
const DER_X509_TAMPER = concat(
  DER_X509_CERT.subarray(0, spkiOff),
  Uint8Array.from([0x31]),
  DER_X509_CERT.subarray(spkiOff + 1),
);

// Wrap DER_X509_CERT in RFC 8446 Section 4.4.2 TLS 1.3 Certificate message
const certEntry0 = concat(new Uint8Array(3), DER_X509_CERT, Uint8Array.from([0, 0]));
putBe24(certEntry0, 0, DER_X509_CERT.length);
const certEntry1 = concat(new Uint8Array(3), asciiBytes("ICA"), Uint8Array.from([0, 0]));
putBe24(certEntry1, 0, 3);
const certList = concat(certEntry0, certEntry1);
const TLS_CERT_MSG = new Uint8Array(8 + certList.length);
TLS_CERT_MSG[0] = 11;
putBe24(TLS_CERT_MSG, 1, 4 + certList.length);
TLS_CERT_MSG[4] = 0;
putBe24(TLS_CERT_MSG, 5, certList.length);
TLS_CERT_MSG.set(certList, 8);
const CERT_ENTRY_0_EXP = concat(u32Le(2), u32Le(11), u32Le(DER_X509_CERT.length));
const CERT_ENTRY_1_EXP = concat(u32Le(2), u32Le(8 + certEntry0.length + 3), u32Le(3));

// tls13-hello fixtures (template from lib/kotoba.aiueos/os/aiueos/scripts/tls13-hello-diff/driver.c)
const CH_TEMPLATE = hexToBytes(
  "1603010098010000940303a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0a1e0" +
  "00000213010100006900000011000f00000c6b6f746f626173652e6e6574" +
  "000a00040002001d000d00080006040308040401002b00030203040010000b000908687474702f312e31" +
  "003300260024001d00200102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20",
);
const CH_HOST = asciiBytes("example.com");
const CH_RAND = Uint8Array.from({ length: 32 }, (_, i) => (0x10 + i) & 0xff);
const CH_KEY = Uint8Array.from({ length: 32 }, (_, i) => (0x50 + i) & 0xff);
const buildClientHello = (host: Uint8Array, rand: Uint8Array | null, key: Uint8Array): Uint8Array => {
  const tail = CH_TEMPLATE.subarray(73);
  const total = 61 + host.length + tail.length;
  const out = new Uint8Array(total);
  out.set(CH_TEMPLATE.subarray(0, 61), 0);
  putBe16(out, 3, total - 5);
  putBe24(out, 6, total - 9);
  if (rand) out.set(rand, 11);
  putBe16(out, 50, 93 + host.length);
  putBe16(out, 54, 5 + host.length);
  putBe16(out, 56, 3 + host.length);
  putBe16(out, 59, host.length);
  out.set(host, 61);
  out.set(tail, 61 + host.length);
  out.set(key, 113 + host.length);
  return out;
};
const CH_EXP_CFG = buildClientHello(CH_HOST, CH_RAND, CH_KEY);
const CH_EXP_DEFAULT_RAND = buildClientHello(CH_HOST, null, CH_KEY);

const SH_PUB = Uint8Array.from({ length: 32 }, (_, i) => (0xc0 + i) & 0xff);
const makeServerHello = (withV13: boolean, cipherLow: number): Uint8Array => {
  const extVer = withV13 ? Uint8Array.from([0x00, 0x2b, 0x00, 0x03, 0x02, 0x03, 0x04]) : new Uint8Array(0);
  const extShare = concat(Uint8Array.from([0x00, 0x33, 0x00, 0x24, 0x00, 0x1d, 0x00, 0x20]), SH_PUB);
  const exts = concat(extVer, extShare);
  const body = concat(
    Uint8Array.from([0x03, 0x03]),
    CH_RAND,
    Uint8Array.from([4, 1, 2, 3, 4, 0x13, cipherLow, 0x00, (exts.length >>> 8) & 0xff, exts.length & 0xff]),
    exts,
  );
  const msg = new Uint8Array(4 + body.length);
  msg[0] = 0x02;
  putBe24(msg, 1, body.length);
  msg.set(body, 4);
  return msg;
};
const SH_VALID = makeServerHello(true, 0x01);
const SH_NO_V13 = makeServerHello(false, 0x01);
const SH_BAD_CIPHER = makeServerHello(true, 0x02);

// tls13-keyschedule / tls13-keys / tls13-verify independent Node crypto vectors
const HMAC_K1 = new Uint8Array(20).fill(0x0b);
const HMAC_D1 = asciiBytes("Hi There");
const HMAC_EXP1 = hmacSha256(HMAC_K1, HMAC_D1);
const HMAC_K6 = new Uint8Array(131).fill(0xaa);
const HMAC_D6 = asciiBytes("Test Using Larger Than Block-Size Key - Hash Key First");
const HMAC_EXP6 = hmacSha256(HMAC_K6, HMAC_D6);
const KS_SECRET = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff);
const KS_CTX = sha256(asciiBytes("transcript"));
const HKDF_KEY_EXP = hkdfExpandLabel(KS_SECRET, "key", new Uint8Array(0), 16);
const HKDF_CHS_EXP = hkdfExpandLabel(KS_SECRET, "c hs traffic", KS_CTX, 32);

const ZERO32 = new Uint8Array(32);
const TR_SAMPLE = asciiBytes("hello-tls13-transcript");
const EARLY_SEC = hmacSha256(ZERO32, ZERO32);
const DERIVED_HS = deriveSecret(EARLY_SEC, "derived", new Uint8Array(0));
const HS_SEC = hmacSha256(DERIVED_HS, CH_KEY);
const C_HS = deriveSecret(HS_SEC, "c hs traffic", TR_SAMPLE);
const S_HS = deriveSecret(HS_SEC, "s hs traffic", TR_SAMPLE);
const HS_KEYS_EXP = concat(
  HS_SEC, C_HS, S_HS,
  hkdfExpandLabel(C_HS, "key", new Uint8Array(0), 16),
  hkdfExpandLabel(C_HS, "iv", new Uint8Array(0), 12),
  hkdfExpandLabel(S_HS, "key", new Uint8Array(0), 16),
  hkdfExpandLabel(S_HS, "iv", new Uint8Array(0), 12),
);
const DERIVED_AP = deriveSecret(HS_SEC, "derived", new Uint8Array(0));
const MASTER_SEC = hmacSha256(DERIVED_AP, ZERO32);
const C_AP = deriveSecret(MASTER_SEC, "c ap traffic", TR_SAMPLE);
const S_AP = deriveSecret(MASTER_SEC, "s ap traffic", TR_SAMPLE);
const AP_KEYS_EXP = concat(
  hkdfExpandLabel(C_AP, "key", new Uint8Array(0), 16),
  hkdfExpandLabel(C_AP, "iv", new Uint8Array(0), 12),
  hkdfExpandLabel(S_AP, "key", new Uint8Array(0), 16),
  hkdfExpandLabel(S_AP, "iv", new Uint8Array(0), 12),
);
const FIN_KEY = hkdfExpandLabel(C_HS, "finished", new Uint8Array(0), 32);
const FIN_MAC_EXP = hmacSha256(FIN_KEY, sha256(TR_SAMPLE));
const FIN_MAC_BAD = new Uint8Array(FIN_MAC_EXP);
FIN_MAC_BAD[31] ^= 0x01;

const makeCertVerify = (msgType: number, scheme: number, sig: Uint8Array): Uint8Array => {
  const msg = new Uint8Array(8 + sig.length);
  msg[0] = msgType;
  putBe24(msg, 1, 4 + sig.length);
  putBe16(msg, 4, scheme);
  putBe16(msg, 6, sig.length);
  msg.set(sig, 8);
  return msg;
};
const CV_VALID = makeCertVerify(0x0f, 0x0403, DER_SIG_VALID);
const CV_BAD_SCHEME = makeCertVerify(0x0f, 0x0804, DER_SIG_VALID);
const CV_BAD_TYPE = makeCertVerify(0x0e, 0x0403, DER_SIG_VALID);
const CV_BAD_DER = makeCertVerify(0x0f, 0x0403, DER_SIG_NONCANON);
const CV_CONTENT = concat(
  new Uint8Array(64).fill(0x20),
  asciiBytes("TLS 1.3, server CertificateVerify"),
  Uint8Array.from([0x00]),
  sha256(TR_SAMPLE),
);
const CV_DIGEST_EXP = sha256(CV_CONTENT);

export const STANDALONE_SUITES_TLS13: readonly StandaloneSuite[] = [
  {
    spec: { contractFile: "standalone:tls13-parse-ecdsa-der", objectFile: "tls13-cert.o", symbol: "kotoba_aiueos_tls13_parse_ecdsa_der", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "canonical-der-rs", imageBytes: 256, patches: [{ offset: 0, bytes: DER_SIG_VALID }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_ecdsa_der", args: ["@0", String(DER_SIG_VALID.length), "@128", "64"], expected: 1n, expectMemory: [{ label: "rs", offset: 128, bytes: DER_SIG_RS }] }] },
      { vectorName: "noncanonical-leading-zero", imageBytes: 256, patches: [{ offset: 0, bytes: DER_SIG_NONCANON }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_ecdsa_der", args: ["@0", String(DER_SIG_NONCANON.length), "@128", "64"], expected: 0n, expectMemory: [] }] },
      { vectorName: "truncated-der", imageBytes: 256, patches: [{ offset: 0, bytes: DER_SIG_VALID }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_ecdsa_der", args: ["@0", String(DER_SIG_VALID.length - 1), "@128", "64"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-parse-cert-entry", objectFile: "tls13-cert.o", symbol: "kotoba_aiueos_tls13_parse_cert_entry", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "entry-0-leaf", imageBytes: 1024, patches: [{ offset: 0, bytes: TLS_CERT_MSG }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_cert_entry", args: ["@0", String(TLS_CERT_MSG.length), "0", "@768", "12"], expected: 1n, expectMemory: [{ label: "entry0", offset: 768, bytes: CERT_ENTRY_0_EXP }] }] },
      { vectorName: "entry-1-ica", imageBytes: 1024, patches: [{ offset: 0, bytes: TLS_CERT_MSG }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_cert_entry", args: ["@0", String(TLS_CERT_MSG.length), "1", "@768", "12"], expected: 1n, expectMemory: [{ label: "entry1", offset: 768, bytes: CERT_ENTRY_1_EXP }] }] },
      { vectorName: "entry-2-oob", imageBytes: 1024, patches: [{ offset: 0, bytes: TLS_CERT_MSG }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_cert_entry", args: ["@0", String(TLS_CERT_MSG.length), "2", "@768", "12"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-find-p256-point", objectFile: "tls13-cert.o", symbol: "kotoba_aiueos_tls13_find_p256_point", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "extract-leaf-spki-p256", imageBytes: 1024, patches: [{ offset: 0, bytes: TLS_CERT_MSG }], steps: [{ symbol: "kotoba_aiueos_tls13_find_p256_point", args: ["@0", String(TLS_CERT_MSG.length), "@768", "64"], expected: 1n, expectMemory: [{ label: "pub", offset: 768, bytes: P256_PUB_64 }] }] },
      { vectorName: "short-buffer-refused", imageBytes: 1024, patches: [{ offset: 0, bytes: TLS_CERT_MSG }], steps: [{ symbol: "kotoba_aiueos_tls13_find_p256_point", args: ["@0", "127", "@768", "64"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-parse-x509", objectFile: "tls13-x509.o", symbol: "kotoba_aiueos_tls13_parse_x509", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "valid-x509-v3-p256", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_x509", args: ["@0", String(DER_X509_CERT.length), "@768", "192"], expected: 1n, expectMemory: [{ label: "x509", offset: 768, bytes: X509_EXP }] }] },
      { vectorName: "tampered-spki-tag-refused", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_TAMPER }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_x509", args: ["@0", String(DER_X509_TAMPER.length), "@768", "192"], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-out-refused", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }], steps: [{ symbol: "kotoba_aiueos_tls13_parse_x509", args: ["@0", String(DER_X509_CERT.length), "@768", "191"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-match-san", objectFile: "tls13-san.o", symbol: "kotoba_aiueos_tls13_match_san", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "exact-dns-ci-match", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("Example.COM") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "11"], expected: 1n, expectMemory: [] }] },
      { vectorName: "wildcard-single-label-match", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("a.sub.example.com") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "17"], expected: 1n, expectMemory: [] }] },
      { vectorName: "wildcard-two-labels-refused", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("a.b.sub.example.com") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "19"], expected: 0n, expectMemory: [] }] },
      { vectorName: "ipv4-match", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("192.0.2.1") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "9"], expected: 1n, expectMemory: [] }] },
      { vectorName: "ipv6-compressed-match", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("2001:db8::1") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "11"], expected: 1n, expectMemory: [] }] },
      { vectorName: "ipv4-mismatch-refused", imageBytes: 1024, patches: [{ offset: 0, bytes: DER_X509_CERT }, { offset: 768, bytes: asciiBytes("192.0.2.2") }], steps: [{ symbol: "kotoba_aiueos_tls13_match_san", args: ["@0", String(DER_X509_CERT.length), String(sanItemsOff), String(sanItemsLen), "@768", "9"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-clienthello", objectFile: "tls13-hello.o", symbol: "kotoba_aiueos_tls13_clienthello", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "configured-example-com", imageBytes: 512, patches: [{ offset: 0, bytes: CH_HOST }, { offset: 64, bytes: CH_RAND }, { offset: 128, bytes: CH_KEY }], steps: [{ symbol: "kotoba_aiueos_tls13_clienthello", args: ["@0", String(CH_HOST.length), "@64", "32", "@128", "32", "@256", "256"], expected: BigInt(CH_EXP_CFG.length), expectMemory: [{ label: "ch", offset: 256, bytes: CH_EXP_CFG }] }] },
      { vectorName: "default-template-random", imageBytes: 512, patches: [{ offset: 0, bytes: CH_HOST }, { offset: 128, bytes: CH_KEY }], steps: [{ symbol: "kotoba_aiueos_tls13_clienthello", args: ["@0", String(CH_HOST.length), "0", "0", "@128", "32", "@256", "256"], expected: BigInt(CH_EXP_DEFAULT_RAND.length), expectMemory: [{ label: "ch", offset: 256, bytes: CH_EXP_DEFAULT_RAND }] }] },
      { vectorName: "bad-key-len", imageBytes: 512, patches: [{ offset: 0, bytes: CH_HOST }], steps: [{ symbol: "kotoba_aiueos_tls13_clienthello", args: ["@0", String(CH_HOST.length), "0", "0", "@128", "31", "@256", "256"], expected: 0n, expectMemory: [] }] },
      { vectorName: "empty-host-refused", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_clienthello", args: ["@0", "0", "0", "0", "@128", "32", "@256", "256"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-serverhello-parse", objectFile: "tls13-hello.o", symbol: "kotoba_aiueos_tls13_serverhello_parse", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "valid-tls13-x25519", imageBytes: 256, patches: [{ offset: 0, bytes: SH_VALID }], steps: [{ symbol: "kotoba_aiueos_tls13_serverhello_parse", args: ["@0", String(SH_VALID.length), "@192", "32"], expected: 1n, expectMemory: [{ label: "pub", offset: 192, bytes: SH_PUB }] }] },
      { vectorName: "missing-supported-versions", imageBytes: 256, patches: [{ offset: 0, bytes: SH_NO_V13 }], steps: [{ symbol: "kotoba_aiueos_tls13_serverhello_parse", args: ["@0", String(SH_NO_V13.length), "@192", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-cipher-suite", imageBytes: 256, patches: [{ offset: 0, bytes: SH_BAD_CIPHER }], steps: [{ symbol: "kotoba_aiueos_tls13_serverhello_parse", args: ["@0", String(SH_BAD_CIPHER.length), "@192", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "truncated-length", imageBytes: 256, patches: [{ offset: 0, bytes: SH_VALID }], steps: [{ symbol: "kotoba_aiueos_tls13_serverhello_parse", args: ["@0", String(SH_VALID.length - 1), "@192", "32"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-hmac", objectFile: "tls13-keyschedule.o", symbol: "kotoba_aiueos_tls13_hmac", arity: 5, kind: "single" },
    vectors: [
      { vectorName: "rfc4231-tc1", imageBytes: 256, patches: [{ offset: 0, bytes: HMAC_K1 }, { offset: 64, bytes: HMAC_D1 }], steps: [{ symbol: "kotoba_aiueos_tls13_hmac", args: ["@0", "20", "@64", String(HMAC_D1.length), "@192"], expected: 1n, expectMemory: [{ label: "mac", offset: 192, bytes: HMAC_EXP1 }] }] },
      { vectorName: "rfc4231-tc6-long-key", imageBytes: 512, patches: [{ offset: 0, bytes: HMAC_K6 }, { offset: 192, bytes: HMAC_D6 }], steps: [{ symbol: "kotoba_aiueos_tls13_hmac", args: ["@0", "131", "@192", String(HMAC_D6.length), "@384"], expected: 1n, expectMemory: [{ label: "mac", offset: 384, bytes: HMAC_EXP6 }] }] },
      { vectorName: "data-over-12224-refused", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_hmac", args: ["@0", "20", "@64", "12225", "@192"], expected: 0n, expectMemory: [] }] },
      { vectorName: "noncanonical-key-len", imageBytes: 256, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_hmac", args: ["@0", String((1n << 32n) | 20n), "@64", "8", "@192"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-hkdf-expand-label", objectFile: "tls13-keyschedule.o", symbol: "kotoba_aiueos_tls13_hkdf_expand_label", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "key-16-empty-ctx", imageBytes: 256, patches: [{ offset: 0, bytes: KS_SECRET }, { offset: 64, bytes: asciiBytes("key") }], steps: [{ symbol: "kotoba_aiueos_tls13_hkdf_expand_label", args: ["@0", "32", "@64", "3", "0", "0", "@192", "16"], expected: 1n, expectMemory: [{ label: "okm", offset: 192, bytes: HKDF_KEY_EXP }] }] },
      { vectorName: "c-hs-traffic-32-ctx", imageBytes: 256, patches: [{ offset: 0, bytes: KS_SECRET }, { offset: 64, bytes: asciiBytes("c hs traffic") }, { offset: 96, bytes: KS_CTX }], steps: [{ symbol: "kotoba_aiueos_tls13_hkdf_expand_label", args: ["@0", "32", "@64", "12", "@96", "32", "@192", "32"], expected: 1n, expectMemory: [{ label: "okm", offset: 192, bytes: HKDF_CHS_EXP }] }] },
      { vectorName: "out-len-33-refused", imageBytes: 256, patches: [{ offset: 0, bytes: KS_SECRET }, { offset: 64, bytes: asciiBytes("key") }], steps: [{ symbol: "kotoba_aiueos_tls13_hkdf_expand_label", args: ["@0", "32", "@64", "3", "0", "0", "@192", "33"], expected: 0n, expectMemory: [] }] },
      { vectorName: "noncanonical-label-len", imageBytes: 256, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_hkdf_expand_label", args: ["@0", "32", "@64", String((1n << 40n) | 3n), "0", "0", "@192", "16"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-hs-keys", objectFile: "tls13-keys.o", symbol: "kotoba_aiueos_tls13_hs_keys", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "derive-hs-152", imageBytes: 512, patches: [{ offset: 0, bytes: CH_KEY }, { offset: 64, bytes: TR_SAMPLE }], steps: [{ symbol: "kotoba_aiueos_tls13_hs_keys", args: ["@0", "32", "@64", String(TR_SAMPLE.length), "@256", "152"], expected: 1n, expectMemory: [{ label: "hs", offset: 256, bytes: HS_KEYS_EXP }] }] },
      { vectorName: "bad-shared-len", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_hs_keys", args: ["@0", "31", "@64", "0", "@256", "152"], expected: 0n, expectMemory: [] }] },
      { vectorName: "short-out-151", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_hs_keys", args: ["@0", "32", "@64", "0", "@256", "151"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-ap-keys", objectFile: "tls13-keys.o", symbol: "kotoba_aiueos_tls13_ap_keys", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "derive-ap-56", imageBytes: 512, patches: [{ offset: 0, bytes: HS_SEC }, { offset: 64, bytes: TR_SAMPLE }], steps: [{ symbol: "kotoba_aiueos_tls13_ap_keys", args: ["@0", "32", "@64", String(TR_SAMPLE.length), "@256", "56"], expected: 1n, expectMemory: [{ label: "ap", offset: 256, bytes: AP_KEYS_EXP }] }] },
      { vectorName: "short-out-55", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_ap_keys", args: ["@0", "32", "@64", "0", "@256", "55"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-finished-mac", objectFile: "tls13-keys.o", symbol: "kotoba_aiueos_tls13_finished_mac", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "derive-finished-32", imageBytes: 512, patches: [{ offset: 0, bytes: C_HS }, { offset: 64, bytes: TR_SAMPLE }], steps: [{ symbol: "kotoba_aiueos_tls13_finished_mac", args: ["@0", "32", "@64", String(TR_SAMPLE.length), "@256", "32"], expected: 1n, expectMemory: [{ label: "mac", offset: 256, bytes: FIN_MAC_EXP }] }] },
      { vectorName: "short-out-31", imageBytes: 512, patches: [], steps: [{ symbol: "kotoba_aiueos_tls13_finished_mac", args: ["@0", "32", "@64", "0", "@256", "31"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-finished-ok", objectFile: "tls13-verify.o", symbol: "kotoba_aiueos_tls13_finished_ok", arity: 6, kind: "single" },
    vectors: [
      { vectorName: "valid-verify-data", imageBytes: 256, patches: [{ offset: 0, bytes: C_HS }, { offset: 64, bytes: TR_SAMPLE }, { offset: 128, bytes: FIN_MAC_EXP }], steps: [{ symbol: "kotoba_aiueos_tls13_finished_ok", args: ["@0", "32", "@64", String(TR_SAMPLE.length), "@128", "32"], expected: 1n, expectMemory: [] }] },
      { vectorName: "flipped-last-bit-refused", imageBytes: 256, patches: [{ offset: 0, bytes: C_HS }, { offset: 64, bytes: TR_SAMPLE }, { offset: 128, bytes: FIN_MAC_BAD }], steps: [{ symbol: "kotoba_aiueos_tls13_finished_ok", args: ["@0", "32", "@64", String(TR_SAMPLE.length), "@128", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-verify-len-31", imageBytes: 256, patches: [{ offset: 0, bytes: C_HS }], steps: [{ symbol: "kotoba_aiueos_tls13_finished_ok", args: ["@0", "32", "@64", "0", "@128", "31"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:tls13-certverify", objectFile: "tls13-verify.o", symbol: "kotoba_aiueos_tls13_certverify", arity: 8, kind: "single" },
    vectors: [
      { vectorName: "valid-ecdsa-p256-sha256", imageBytes: 512, patches: [{ offset: 0, bytes: CV_VALID }, { offset: 128, bytes: TR_SAMPLE }], steps: [{ symbol: "kotoba_aiueos_tls13_certverify", args: ["@0", String(CV_VALID.length), "@128", String(TR_SAMPLE.length), "@256", "64", "@320", "32"], expected: 2055n, expectMemory: [{ label: "rs", offset: 256, bytes: DER_SIG_RS }, { label: "digest", offset: 320, bytes: CV_DIGEST_EXP }] }] },
      { vectorName: "wrong-scheme-returns-shifted", imageBytes: 512, patches: [{ offset: 0, bytes: CV_BAD_SCHEME }], steps: [{ symbol: "kotoba_aiueos_tls13_certverify", args: ["@0", String(CV_BAD_SCHEME.length), "@128", "0", "@256", "64", "@320", "32"], expected: 4104n, expectMemory: [] }] },
      { vectorName: "wrong-msg-type-returns-0", imageBytes: 512, patches: [{ offset: 0, bytes: CV_BAD_TYPE }], steps: [{ symbol: "kotoba_aiueos_tls13_certverify", args: ["@0", String(CV_BAD_TYPE.length), "@128", "0", "@256", "64", "@320", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "noncanon-der-sig-returns-2054", imageBytes: 512, patches: [{ offset: 0, bytes: CV_BAD_DER }], steps: [{ symbol: "kotoba_aiueos_tls13_certverify", args: ["@0", String(CV_BAD_DER.length), "@128", "0", "@256", "64", "@320", "32"], expected: 2054n, expectMemory: [] }] },
    ],
  },
];
