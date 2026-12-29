import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const AIUEOS_ROOT = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");
const KERNEL_DIR = path.join(AIUEOS_ROOT, "kernel");
const KOTOBA_DIR = path.join(AIUEOS_ROOT, "kotoba");
const CERT_DIFF_ENTRY = path.join(AIUEOS_ROOT, "scripts/tls13-cert-diff/entry.S");

const TMP_PARENT = fs.existsSync("/Volumes/Extreme SSD/261201-development/tmp")
  ? "/Volumes/Extreme SSD/261201-development/tmp"
  : os.tmpdir();
const WORK = fs.mkdtempSync(path.join(TMP_PARENT, "tls13-pra-test-"));

after(() => {
  fs.rmSync(WORK, { recursive: true, force: true });
});

// ---- Canonical ASN.1 DER helpers ----
function derLen(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x100) return Buffer.from([0x81, n]);
  if (n < 0x10000) return Buffer.from([0x82, (n >> 8) & 0xff, n & 0xff]);
  throw new Error(`DER length too large: ${n}`);
}
function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}
function derSeq(...items: Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}
function derSet(...items: Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}
function derIntBytes(raw: Buffer): Buffer {
  let start = 0;
  while (start + 1 < raw.length && raw[start] === 0 && (raw[start + 1] & 0x80) === 0) start++;
  let slice = raw.subarray(start);
  if ((slice[0] & 0x80) !== 0) slice = Buffer.concat([Buffer.from([0]), slice]);
  return derTlv(0x02, slice);
}
function derIntNum(v: number): Buffer {
  if (v < 0 || v > 0x7fffffff) throw new Error(`unsupported int: ${v}`);
  const bytes: number[] = [];
  let x = v;
  do {
    bytes.unshift(x & 0xff);
    x >>>= 8;
  } while (x > 0);
  if ((bytes[0] & 0x80) !== 0) bytes.unshift(0);
  return derTlv(0x02, Buffer.from(bytes));
}
function derBoolTrue(): Buffer {
  return Buffer.from([0x01, 0x01, 0xff]);
}
function derOctet(content: Buffer): Buffer {
  return derTlv(0x04, content);
}
function derBitString(content: Buffer, unusedBits = 0): Buffer {
  return derTlv(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
}
function derOid(bytes: number[]): Buffer {
  return derTlv(0x06, Buffer.from(bytes));
}
function derUtcTime(iso: string): Buffer {
  // YYYY-MM-DDTHH:MM:SSZ -> YYMMDDHHMMSSZ
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/.exec(iso);
  assert.ok(m, `bad ISO time: ${iso}`);
  const yy = Number(m[1]) % 100;
  const s = `${String(yy).padStart(2, "0")}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}Z`;
  return derTlv(0x17, Buffer.from(s, "ascii"));
}
function derNameCn(cn: string): Buffer {
  return derSeq(derSet(derSeq(derOid([0x55, 0x04, 0x03]), derTlv(0x0c, Buffer.from(cn, "utf8")))));
}
const ECDSA_SHA256_ALG = Buffer.from([
  0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02,
]);
const P256_SPKI_PREFIX = Buffer.from([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
]);
const OID_BC = [0x55, 0x1d, 0x13];
const OID_KU = [0x55, 0x1d, 0x0f];
const OID_SAN = [0x55, 0x1d, 0x11];
const OID_CUSTOM = [0x2b, 0x06, 0x01, 0x04, 0x01, 0x82, 0x37, 0x7f, 0x01];

function extBc(isCa: boolean, pathLen?: number, critical = true): Buffer {
  const parts: Buffer[] = [];
  if (isCa) parts.push(derBoolTrue());
  if (pathLen !== undefined) parts.push(derIntNum(pathLen));
  const seq = [derOid(OID_BC)];
  if (critical) seq.push(derBoolTrue());
  seq.push(derOctet(derSeq(...parts)));
  return derSeq(...seq);
}
function extKu(bitsByte0: number, critical = true): Buffer {
  let unused = 0;
  while (unused < 8 && ((bitsByte0 >>> unused) & 1) === 0) unused++;
  if (bitsByte0 === 0) unused = 0;
  const seq = [derOid(OID_KU)];
  if (critical) seq.push(derBoolTrue());
  seq.push(derOctet(derBitString(Buffer.from([bitsByte0]), unused)));
  return derSeq(...seq);
}
function gnDns(name: string): Buffer {
  return derTlv(0x82, Buffer.from(name, "ascii"));
}
function gnIp(bytes: number[]): Buffer {
  return derTlv(0x87, Buffer.from(bytes));
}
function extSan(entries: Buffer[], critical = false): Buffer {
  const seq = [derOid(OID_SAN)];
  if (critical) seq.push(derBoolTrue());
  seq.push(derOctet(derSeq(...entries)));
  return derSeq(...seq);
}
function extSpoofSpki(fakePoint: Buffer): Buffer {
  return derSeq(derOid(OID_CUSTOM), derOctet(Buffer.concat([P256_SPKI_PREFIX, fakePoint])));
}

interface KeyPair {
  priv: crypto.KeyObject;
  spki: Buffer; // 91-byte DER
  point: Buffer; // 64-byte Qx||Qy
}
function genP256(): KeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ format: "der", type: "spki" });
  assert.equal(spki.length, 91);
  assert.deepEqual(spki.subarray(0, 27), P256_SPKI_PREFIX);
  return { priv: privateKey, spki, point: spki.subarray(27) };
}

interface CertOpts {
  serial: number;
  issuerCn: string;
  subjectCn: string;
  notBefore: string;
  notAfter: string;
  subjectKey: KeyPair;
  issuerKey: KeyPair;
  extensions?: Buffer[];
  tamperTbsByte?: number;
  outerAlgOverride?: Buffer;
}
function makeCert(opts: CertOpts): { der: Buffer; spkiSha256: Buffer } {
  const ver = derTlv(0xa0, derIntNum(2));
  const serial = derIntNum(opts.serial);
  const issuer = derNameCn(opts.issuerCn);
  const validity = derSeq(derUtcTime(opts.notBefore), derUtcTime(opts.notAfter));
  const subject = derNameCn(opts.subjectCn);
  const tbsFields: Buffer[] = [ver, serial, ECDSA_SHA256_ALG, issuer, validity, subject, opts.subjectKey.spki];
  if (opts.extensions && opts.extensions.length > 0) {
    tbsFields.push(derTlv(0xa3, derSeq(...opts.extensions)));
  }
  const tbs = derSeq(...tbsFields);
  const sigDer = crypto.sign("sha256", tbs, opts.issuerKey.priv);
  const tbsOut = Buffer.from(tbs);
  if (opts.tamperTbsByte !== undefined) {
    tbsOut[opts.tamperTbsByte] ^= 0x01;
  }
  const der = derSeq(tbsOut, opts.outerAlgOverride ?? ECDSA_SHA256_ALG, derBitString(sigDer, 0));
  const spkiSha256 = crypto.createHash("sha256").update(opts.subjectKey.spki).digest();
  return { der, spkiSha256 };
}

function makeTlsCertMsg(certs: Buffer[], ctx: Buffer = Buffer.alloc(0), trailing: Buffer = Buffer.alloc(0)): Buffer {
  const entries = certs.map((c) => {
    const len = Buffer.from([(c.length >> 16) & 0xff, (c.length >> 8) & 0xff, c.length & 0xff]);
    return Buffer.concat([len, c, Buffer.from([0x00, 0x00])]);
  });
  const listBody = Buffer.concat(entries);
  const listLen = Buffer.from([(listBody.length >> 16) & 0xff, (listBody.length >> 8) & 0xff, listBody.length & 0xff]);
  const hsBody = Buffer.concat([Buffer.from([ctx.length]), ctx, listLen, listBody, trailing]);
  const hsLen = Buffer.from([(hsBody.length >> 16) & 0xff, (hsBody.length >> 8) & 0xff, hsBody.length & 0xff]);
  return Buffer.concat([Buffer.from([0x0b]), hsLen, hsBody]);
}

function cArray(name: string, buf: Buffer): string {
  const lines: string[] = [];
  for (let i = 0; i < buf.length; i += 16) {
    const slice = buf.subarray(i, Math.min(i + 16, buf.length));
    lines.push("  " + Array.from(slice, (b) => `0x${b.toString(16).padStart(2, "0")}`).join(","));
  }
  return `static const uint8_t ${name}[${buf.length}] = {\n${lines.join(",\n")}\n};\n`;
}

// Build deterministic-structure live P-256 chains
const rootKey = genP256();
const interKey = genP256();
const inter2Key = genP256();
const wrongRootKey = genP256();
const leafKey = genP256();
const fakeKey = genP256();

const NOW_UNIX = 1798502400n; // 2026-12-29T00:00:00Z
const VALID_NB = "2026-01-01T00:00:00Z";
const VALID_NA = "2028-01-01T00:00:00Z";
const EXP_NB = "2024-01-01T00:00:00Z";
const EXP_NA = "2025-01-01T00:00:00Z";
const FUT_NB = "2027-06-01T00:00:00Z";
const FUT_NA = "2029-06-01T00:00:00Z";

const rootCert = makeCert({
  serial: 1, issuerCn: "Test Root CA", subjectCn: "Test Root CA",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: rootKey, issuerKey: rootKey,
  extensions: [extBc(true), extKu(0x06)], // keyCertSign | cRLSign
});
const wrongRootCert = makeCert({
  serial: 2, issuerCn: "Wrong Root CA", subjectCn: "Wrong Root CA",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: wrongRootKey, issuerKey: wrongRootKey,
  extensions: [extBc(true), extKu(0x06)],
});
const expRootCert = makeCert({
  serial: 3, issuerCn: "Exp Root CA", subjectCn: "Exp Root CA",
  notBefore: EXP_NB, notAfter: EXP_NA, subjectKey: rootKey, issuerKey: rootKey,
  extensions: [extBc(true), extKu(0x06)],
});
const interCert = makeCert({
  serial: 10, issuerCn: "Test Root CA", subjectCn: "Test Inter CA",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: interKey, issuerKey: rootKey,
  extensions: [extBc(true, 0), extKu(0x06)],
});
const interNoCapPathlen = makeCert({
  serial: 11, issuerCn: "Test Root CA", subjectCn: "Test Inter Deep",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: interKey, issuerKey: rootKey,
  extensions: [extBc(true, 1), extKu(0x06)],
});
const interBelowPathlen0 = makeCert({
  serial: 12, issuerCn: "Test Inter CA", subjectCn: "Test Sub Inter",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: inter2Key, issuerKey: interKey,
  extensions: [extBc(true, 0), extKu(0x06)],
});
const interNotCa = makeCert({
  serial: 13, issuerCn: "Test Root CA", subjectCn: "Not CA Inter",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: interKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x06)],
});
const interNoCertSign = makeCert({
  serial: 14, issuerCn: "Test Root CA", subjectCn: "No KCS Inter",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: interKey, issuerKey: rootKey,
  extensions: [extBc(true), extKu(0x80)], // digitalSignature only, missing keyCertSign
});
const expInterCert = makeCert({
  serial: 15, issuerCn: "Test Root CA", subjectCn: "Exp Inter CA",
  notBefore: EXP_NB, notAfter: EXP_NA, subjectKey: interKey, issuerKey: rootKey,
  extensions: [extBc(true, 0), extKu(0x06)],
});

const leafDirect = makeCert({
  serial: 100, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafViaInter = makeCert({
  serial: 101, issuerCn: "Test Inter CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: interKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("API.Murakumo.Cloud")])],
});
const leafViaSubInter = makeCert({
  serial: 102, issuerCn: "Test Sub Inter", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: inter2Key,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafWrongIssuer = makeCert({
  serial: 103, issuerCn: "Wrong Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: wrongRootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafSelfSigned = makeCert({
  serial: 104, issuerCn: "api.murakumo.cloud", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: leafKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafTamperedTbs = makeCert({
  serial: 105, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
  tamperTbsByte: 10,
});
const leafExpired = makeCert({
  serial: 106, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: EXP_NB, notAfter: EXP_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafNotYetValid = makeCert({
  serial: 107, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: FUT_NB, notAfter: FUT_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafCaTrue = makeCert({
  serial: 108, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(true), extKu(0x86), extSan([gnDns("api.murakumo.cloud")])],
});
const leafNoDigSig = makeCert({
  serial: 109, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x06), extSan([gnDns("api.murakumo.cloud")])],
});
const leafNoSan = makeCert({
  serial: 110, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80)],
});
const leafWildcard = makeCert({
  serial: 111, issuerCn: "Test Root CA", subjectCn: "ignored.example",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("*.murakumo.cloud")])],
});
const leafBadWildcardPartial = makeCert({
  serial: 112, issuerCn: "Test Root CA", subjectCn: "ignored.example",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("a*.murakumo.cloud")])],
});
const leafBadWildcardTld = makeCert({
  serial: 113, issuerCn: "Test Root CA", subjectCn: "ignored.example",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("*.cloud")])],
});
const leafBadWildcardMulti = makeCert({
  serial: 114, issuerCn: "Test Root CA", subjectCn: "ignored.example",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("*.*.murakumo.cloud")])],
});
const leafIpv4San = makeCert({
  serial: 115, issuerCn: "Test Root CA", subjectCn: "192.0.2.1",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnIp([192, 0, 2, 1])])],
});
const leafIpv4AsDns = makeCert({
  serial: 116, issuerCn: "Test Root CA", subjectCn: "192.0.2.1",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("192.0.2.1")])],
});
const leafIpv6San = makeCert({
  serial: 117, issuerCn: "Test Root CA", subjectCn: "v6",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnIp([0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])])],
});
const leafSpoofExt = makeCert({
  serial: 118, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extSpoofSpki(fakeKey.point), extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafMismatchedAlg = makeCert({
  serial: 119, issuerCn: "Test Root CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: rootKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
  outerAlgOverride: Buffer.from([0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x03]),
});
const leafViaNotCa = makeCert({
  serial: 120, issuerCn: "Not CA Inter", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: interKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafViaNoKcs = makeCert({
  serial: 121, issuerCn: "No KCS Inter", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: interKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});
const leafViaExpInter = makeCert({
  serial: 122, issuerCn: "Exp Inter CA", subjectCn: "api.murakumo.cloud",
  notBefore: VALID_NB, notAfter: VALID_NA, subjectKey: leafKey, issuerKey: interKey,
  extensions: [extBc(false), extKu(0x80), extSan([gnDns("api.murakumo.cloud")])],
});

// Malformed DER negative vectors
const derCertIndef = Buffer.concat([Buffer.from([0x30, 0x80]), leafDirect.der.subarray(4), Buffer.from([0x00, 0x00])]);
const derCertNonMinimalLen = Buffer.concat([Buffer.from([0x30, 0x82, 0x00, 0x70]), Buffer.alloc(0x70, 0x01)]);
const derCertTrunc = leafDirect.der.subarray(0, leafDirect.der.length - 5);
const derCertTrailing = Buffer.concat([leafDirect.der, Buffer.from([0x00])]);
const derSigValid = derSeq(derIntBytes(Buffer.alloc(32, 0x11)), derIntBytes(Buffer.alloc(32, 0x22)));
const derSigNonMinR = Buffer.concat([Buffer.from([0x30, 0x45, 0x02, 0x21, 0x00]), Buffer.alloc(32, 0x11), derIntBytes(Buffer.alloc(32, 0x22))]);
const derSigNegR = Buffer.concat([Buffer.from([0x30, 0x44, 0x02, 0x20, 0x80]), Buffer.alloc(31, 0x11), derIntBytes(Buffer.alloc(32, 0x22))]);
const derSigZeroR = derSeq(Buffer.from([0x02, 0x01, 0x00]), derIntBytes(Buffer.alloc(32, 0x22)));
const derSigIndef = Buffer.concat([Buffer.from([0x30, 0x80]), derIntBytes(Buffer.alloc(32, 0x11)), derIntBytes(Buffer.alloc(32, 0x22)), Buffer.from([0x00, 0x00])]);
const derSigTrailing = Buffer.concat([derSigValid, Buffer.from([0x00])]);
const derSigNonMinSeq = Buffer.concat([Buffer.from([0x30, 0x81, derSigValid.length - 2]), derSigValid.subarray(2)]);
const badPin = Buffer.from(leafDirect.spkiSha256);
badPin[0] ^= 1;

// TLS 1.3 Certificate messages
const msgDirect = makeTlsCertMsg([leafDirect.der]);
const msgChain3 = makeTlsCertMsg([leafViaInter.der, interCert.der]);
const msgPathlenExceeded = makeTlsCertMsg([leafViaSubInter.der, interBelowPathlen0.der, interCert.der]);
const msgWrongIssuer = makeTlsCertMsg([leafWrongIssuer.der]);
const msgSelfSigned = makeTlsCertMsg([leafSelfSigned.der]);
const msgTampered = makeTlsCertMsg([leafTamperedTbs.der]);
const msgExpired = makeTlsCertMsg([leafExpired.der]);
const msgNotYetValid = makeTlsCertMsg([leafNotYetValid.der]);
const msgCaLeaf = makeTlsCertMsg([leafCaTrue.der]);
const msgNoDigSig = makeTlsCertMsg([leafNoDigSig.der]);
const msgNoSan = makeTlsCertMsg([leafNoSan.der]);
const msgWildcard = makeTlsCertMsg([leafWildcard.der]);
const msgBadCtx = makeTlsCertMsg([leafDirect.der], Buffer.from([0x01]));
const msgTrailing = makeTlsCertMsg([leafDirect.der], Buffer.alloc(0), Buffer.from([0x00]));
// fix header length on msgTrailing
msgTrailing[1] = ((msgTrailing.length - 4) >> 16) & 0xff;
msgTrailing[2] = ((msgTrailing.length - 4) >> 8) & 0xff;
msgTrailing[3] = (msgTrailing.length - 4) & 0xff;
const msgSpoofExt = makeTlsCertMsg([leafSpoofExt.der]);
const msgViaNotCa = makeTlsCertMsg([leafViaNotCa.der, interNotCa.der]);
const msgViaNoKcs = makeTlsCertMsg([leafViaNoKcs.der, interNoCertSign.der]);
const msgViaExpInter = makeTlsCertMsg([leafViaExpInter.der, expInterCert.der]);
const msgDerIndef = makeTlsCertMsg([derCertIndef]);
const msgDerTrailing = makeTlsCertMsg([derCertTrailing]);
const msgDerTrunc = makeTlsCertMsg([derCertTrunc]);
const msgDerNonMin = makeTlsCertMsg([derCertNonMinimalLen]);
const msgAlgMismatch = makeTlsCertMsg([leafMismatchedAlg.der]);
const msgFakeSpkiRaw = Buffer.concat([
  Buffer.from([0x0b, 0x00, 0x00, 0x84, 0x00, 0x00, 0x00, 0x80, 0x00, 0x00, 0x79]),
  Buffer.alloc(10, 0x41), P256_SPKI_PREFIX, fakeKey.point, Buffer.alloc(20, 0x42), Buffer.from([0x00, 0x00]),
]);

const vectorsHeader = [
  `#include <stdint.h>`,
  `#define TEST_NOW_UNIX ${NOW_UNIX.toString()}ull`,
  cArray("v_root_cert", rootCert.der),
  cArray("v_wrong_root_cert", wrongRootCert.der),
  cArray("v_exp_root_cert", expRootCert.der),
  cArray("v_leaf_direct_der", leafDirect.der),
  cArray("v_leaf_pub_expect", leafKey.point),
  cArray("v_leaf_spki_pin", leafDirect.spkiSha256),
  cArray("v_bad_pin", badPin),
  cArray("v_leaf_wc_der", leafWildcard.der),
  cArray("v_leaf_bad_wc_partial", leafBadWildcardPartial.der),
  cArray("v_leaf_bad_wc_tld", leafBadWildcardTld.der),
  cArray("v_leaf_bad_wc_multi", leafBadWildcardMulti.der),
  cArray("v_leaf_nosan_der", leafNoSan.der),
  cArray("v_leaf_ipv4_der", leafIpv4San.der),
  cArray("v_leaf_ipv4_as_dns_der", leafIpv4AsDns.der),
  cArray("v_leaf_ipv6_der", leafIpv6San.der),
  cArray("v_leaf_spoof_ext_der", leafSpoofExt.der),
  cArray("v_msg_direct", msgDirect),
  cArray("v_msg_chain3", msgChain3),
  cArray("v_msg_pathlen_exceeded", msgPathlenExceeded),
  cArray("v_msg_wrong_issuer", msgWrongIssuer),
  cArray("v_msg_self_signed", msgSelfSigned),
  cArray("v_msg_tampered", msgTampered),
  cArray("v_msg_expired", msgExpired),
  cArray("v_msg_not_yet_valid", msgNotYetValid),
  cArray("v_msg_ca_leaf", msgCaLeaf),
  cArray("v_msg_no_digsig", msgNoDigSig),
  cArray("v_msg_no_san", msgNoSan),
  cArray("v_msg_wildcard", msgWildcard),
  cArray("v_msg_bad_ctx", msgBadCtx),
  cArray("v_msg_trailing", msgTrailing),
  cArray("v_msg_spoof_ext", msgSpoofExt),
  cArray("v_msg_via_not_ca", msgViaNotCa),
  cArray("v_msg_via_no_kcs", msgViaNoKcs),
  cArray("v_msg_via_exp_inter", msgViaExpInter),
  cArray("v_msg_der_indef", msgDerIndef),
  cArray("v_msg_der_trailing", msgDerTrailing),
  cArray("v_msg_der_trunc", msgDerTrunc),
  cArray("v_msg_der_nonmin", msgDerNonMin),
  cArray("v_msg_alg_mismatch", msgAlgMismatch),
  cArray("v_msg_fake_spki_raw", msgFakeSpkiRaw),
  cArray("v_der_cert_indef", derCertIndef),
  cArray("v_der_cert_nonmin", derCertNonMinimalLen),
  cArray("v_der_cert_trunc", derCertTrunc),
  cArray("v_der_cert_trailing", derCertTrailing),
  cArray("v_der_sig_valid", derSigValid),
  cArray("v_der_sig_nonmin_r", derSigNonMinR),
  cArray("v_der_sig_neg_r", derSigNegR),
  cArray("v_der_sig_zero_r", derSigZeroR),
  cArray("v_der_sig_indef", derSigIndef),
  cArray("v_der_sig_trailing", derSigTrailing),
  cArray("v_der_sig_nonmin_seq", derSigNonMinSeq),
].join("\n");

const suiteBody = `
static unsigned g_pass = 0, g_fail = 0;
static void check_case(const char *name, int got, int want) {
  if ((got != 0) == (want != 0)) {
    g_pass++;
  } else {
    g_fail++;
    log_str("FAIL "); log_str(name); log_str("\\n");
  }
}
static int cfg_host(const char *host) {
  static const uint8_t req[] = "GET / HTTP/1.1\\r\\n\\r\\n";
  static const uint8_t rnd[32] = {1};
  static const uint8_t sca[32] = {2};
  return aiueos_tls13_configure(host, req, sizeof(req) - 1, rnd, sca);
}
static int mem_eq(const uint8_t *a, const uint8_t *b, uint32_t n) {
  uint32_t i;
  for (i = 0; i < n; i++) if (a[i] != b[i]) return 0;
  return 1;
}
static void run_all_tests(void) {
  uint8_t rs[64], pt[64], parsed[192], ch[256], pub_in[32], rnd_in[32];
  static uint8_t ws[2048];
  static const uint8_t rfc_sig[64] = {
    0xef,0xd4,0x8b,0x2a,0xac,0xb6,0xa8,0xfd,0x11,0x40,0xdd,0x9c,0xd4,0x5e,0x81,0xd6,
    0x9d,0x2c,0x87,0x7b,0x56,0xaa,0xf9,0x91,0xc3,0x4d,0x0e,0xa8,0x4e,0xaf,0x37,0x16,
    0xf7,0xcb,0x1c,0x94,0x2d,0x65,0x7c,0x41,0xd4,0x36,0xc7,0xa1,0xb6,0xe2,0x9f,0x65,
    0xf3,0xe9,0x00,0xdb,0xb9,0xaf,0xf4,0x06,0x4d,0xc4,0xab,0x2f,0x84,0x3a,0xcd,0xa8};
  static const uint8_t rfc_dig[32] = {
    0xaf,0x2b,0xdb,0xe1,0xaa,0x9b,0x6e,0xc1,0xe2,0xad,0xe1,0xd6,0x94,0xf4,0x1f,0xc7,
    0x1a,0x83,0x1d,0x02,0x68,0xe9,0x89,0x15,0x62,0x11,0x3d,0x8a,0x62,0xad,0xd1,0xbf};
  static const uint8_t rfc_pub[64] = {
    0x60,0xfe,0xd4,0xba,0x25,0x5a,0x9d,0x31,0xc9,0x61,0xeb,0x74,0xc6,0x35,0x6d,0x68,
    0xc0,0x49,0xb8,0x92,0x3b,0x61,0xfa,0x6c,0xe6,0x69,0x62,0x2e,0x60,0xf2,0x9f,0xb6,
    0x79,0x03,0xfe,0x10,0x08,0xb8,0xbc,0x99,0xa4,0x1a,0xe9,0xe9,0x56,0x28,0xbc,0x64,
    0xf2,0xf1,0xb2,0x0c,0x2d,0x7e,0x9f,0x51,0x77,0xa3,0xc2,0x94,0xd4,0x46,0x22,0x99};
  uint32_t i;
  for (i = 0; i < 32; i++) { pub_in[i] = (uint8_t)(i + 1); rnd_in[i] = (uint8_t)(i + 3); }

  // ---- VULN-002: strict ASN.1 DER TLV & ECDSA DER ----
  check_case("der-sig-valid", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_valid, sizeof(v_der_sig_valid), rs, sizeof(rs)), 1);
  check_case("der-sig-nonmin-r", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_nonmin_r, sizeof(v_der_sig_nonmin_r), rs, sizeof(rs)), 0);
  check_case("der-sig-neg-r", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_neg_r, sizeof(v_der_sig_neg_r), rs, sizeof(rs)), 0);
  check_case("der-sig-zero-r", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_zero_r, sizeof(v_der_sig_zero_r), rs, sizeof(rs)), 0);
  check_case("der-sig-indef", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_indef, sizeof(v_der_sig_indef), rs, sizeof(rs)), 0);
  check_case("der-sig-trailing", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_trailing, sizeof(v_der_sig_trailing), rs, sizeof(rs)), 0);
  check_case("der-sig-nonmin-seq", (int)kotoba_aiueos_tls13_parse_ecdsa_der(v_der_sig_nonmin_seq, sizeof(v_der_sig_nonmin_seq), rs, sizeof(rs)), 0);
  check_case("x509-valid-root", (int)kotoba_aiueos_tls13_parse_x509(v_root_cert, sizeof(v_root_cert), parsed, sizeof(parsed)), 1);
  check_case("x509-valid-leaf-spoof-ext-real-key",
             (int)(kotoba_aiueos_tls13_parse_x509(v_leaf_spoof_ext_der, sizeof(v_leaf_spoof_ext_der), parsed, sizeof(parsed)) &&
                   mem_eq(parsed, v_leaf_pub_expect, 64)), 1);
  check_case("find-spki-spoof-ext-returns-real-key",
             (int)(kotoba_aiueos_tls13_find_p256_point(v_msg_spoof_ext, sizeof(v_msg_spoof_ext), pt, sizeof(pt)) &&
                   mem_eq(pt, v_leaf_pub_expect, 64)), 1);
  check_case("find-spki-fake-raw-refused", (int)kotoba_aiueos_tls13_find_p256_point(v_msg_fake_spki_raw, sizeof(v_msg_fake_spki_raw), pt, sizeof(pt)), 0);
  check_case("x509-indef-refused", (int)kotoba_aiueos_tls13_parse_x509(v_der_cert_indef, sizeof(v_der_cert_indef), parsed, sizeof(parsed)), 0);
  check_case("x509-nonmin-len-refused", (int)kotoba_aiueos_tls13_parse_x509(v_der_cert_nonmin, sizeof(v_der_cert_nonmin), parsed, sizeof(parsed)), 0);
  check_case("x509-trunc-refused", (int)kotoba_aiueos_tls13_parse_x509(v_der_cert_trunc, sizeof(v_der_cert_trunc), parsed, sizeof(parsed)), 0);
  check_case("x509-trailing-refused", (int)kotoba_aiueos_tls13_parse_x509(v_der_cert_trailing, sizeof(v_der_cert_trailing), parsed, sizeof(parsed)), 0);

  // ---- VULN-001: fail-closed cert chain validation ----
  check_case("cfg-host", cfg_host("api.murakumo.cloud"), 1);
  aiueos_tls13_clear_trust_anchors();
  aiueos_tls13_clear_spki_pin();
  aiueos_tls13_set_current_time(TEST_NOW_UNIX);
  check_case("chain-no-anchor-refused", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 0);

  check_case("add-root-anchor", aiueos_tls13_add_trust_anchor_der(v_root_cert, sizeof(v_root_cert)), 1);
  aiueos_tls13_set_current_time(0);
  check_case("chain-unset-clock-refused", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 0);
  aiueos_tls13_set_current_time(TEST_NOW_UNIX);

  check_case("chain-direct-valid", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 1);
  check_case("chain-3cert-inter-valid", aiueos_tls13_verify_cert_message(v_msg_chain3, sizeof(v_msg_chain3)), 1);
  check_case("chain-pathlen0-exceeded-refused", aiueos_tls13_verify_cert_message(v_msg_pathlen_exceeded, sizeof(v_msg_pathlen_exceeded)), 0);
  check_case("chain-wrong-issuer-refused", aiueos_tls13_verify_cert_message(v_msg_wrong_issuer, sizeof(v_msg_wrong_issuer)), 0);
  check_case("chain-self-signed-refused", aiueos_tls13_verify_cert_message(v_msg_self_signed, sizeof(v_msg_self_signed)), 0);
  check_case("chain-tampered-tbs-refused", aiueos_tls13_verify_cert_message(v_msg_tampered, sizeof(v_msg_tampered)), 0);
  check_case("chain-expired-leaf-refused", aiueos_tls13_verify_cert_message(v_msg_expired, sizeof(v_msg_expired)), 0);
  check_case("chain-not-yet-valid-refused", aiueos_tls13_verify_cert_message(v_msg_not_yet_valid, sizeof(v_msg_not_yet_valid)), 0);
  check_case("chain-ca-as-leaf-refused", aiueos_tls13_verify_cert_message(v_msg_ca_leaf, sizeof(v_msg_ca_leaf)), 0);
  check_case("chain-no-digsig-leaf-refused", aiueos_tls13_verify_cert_message(v_msg_no_digsig, sizeof(v_msg_no_digsig)), 0);
  check_case("chain-bad-ctx-refused", aiueos_tls13_verify_cert_message(v_msg_bad_ctx, sizeof(v_msg_bad_ctx)), 0);
  check_case("chain-trailing-refused", aiueos_tls13_verify_cert_message(v_msg_trailing, sizeof(v_msg_trailing)), 0);
  check_case("chain-not-ca-inter-refused", aiueos_tls13_verify_cert_message(v_msg_via_not_ca, sizeof(v_msg_via_not_ca)), 0);
  check_case("chain-no-kcs-inter-refused", aiueos_tls13_verify_cert_message(v_msg_via_no_kcs, sizeof(v_msg_via_no_kcs)), 0);
  check_case("chain-exp-inter-refused", aiueos_tls13_verify_cert_message(v_msg_via_exp_inter, sizeof(v_msg_via_exp_inter)), 0);
  check_case("chain-der-indef-refused", aiueos_tls13_verify_cert_message(v_msg_der_indef, sizeof(v_msg_der_indef)), 0);
  check_case("chain-der-trailing-refused", aiueos_tls13_verify_cert_message(v_msg_der_trailing, sizeof(v_msg_der_trailing)), 0);
  check_case("chain-der-trunc-refused", aiueos_tls13_verify_cert_message(v_msg_der_trunc, sizeof(v_msg_der_trunc)), 0);
  check_case("chain-der-nonmin-refused", aiueos_tls13_verify_cert_message(v_msg_der_nonmin, sizeof(v_msg_der_nonmin)), 0);
  check_case("chain-alg-mismatch-refused", aiueos_tls13_verify_cert_message(v_msg_alg_mismatch, sizeof(v_msg_alg_mismatch)), 0);

  // SPKI pin positive and negative
  aiueos_tls13_clear_trust_anchors();
  check_case("pin-set-good", aiueos_tls13_set_spki_pin(v_leaf_spki_pin), 1);
  check_case("pin-match-valid", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 1);
  check_case("pin-set-bad", aiueos_tls13_set_spki_pin(v_bad_pin), 1);
  check_case("pin-mismatch-refused", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 0);
  aiueos_tls13_clear_spki_pin();

  // Expired trust anchor rejected
  check_case("add-exp-anchor", aiueos_tls13_add_trust_anchor_der(v_exp_root_cert, sizeof(v_exp_root_cert)), 1);
  check_case("chain-exp-anchor-refused", aiueos_tls13_verify_cert_message(v_msg_direct, sizeof(v_msg_direct)), 0);
  aiueos_tls13_clear_trust_anchors();

  // ---- VULN-006: RFC 6125 SAN dNSName + iPAddress + non-empty SNI ----
  check_case("san-exact-match", aiueos_tls13_match_hostname_san(v_leaf_direct_der, sizeof(v_leaf_direct_der), "api.murakumo.cloud"), 1);
  check_case("san-case-insensitive", aiueos_tls13_match_hostname_san(v_leaf_direct_der, sizeof(v_leaf_direct_der), "API.MURAKUMO.CLOUD"), 1);
  check_case("san-mismatch-refused", aiueos_tls13_match_hostname_san(v_leaf_direct_der, sizeof(v_leaf_direct_der), "other.murakumo.cloud"), 0);
  check_case("san-missing-refused", aiueos_tls13_match_hostname_san(v_leaf_nosan_der, sizeof(v_leaf_nosan_der), "api.murakumo.cloud"), 0);
  check_case("san-wc-single-label", aiueos_tls13_match_hostname_san(v_leaf_wc_der, sizeof(v_leaf_wc_der), "api.murakumo.cloud"), 1);
  check_case("san-wc-apex-refused", aiueos_tls13_match_hostname_san(v_leaf_wc_der, sizeof(v_leaf_wc_der), "murakumo.cloud"), 0);
  check_case("san-wc-multi-label-refused", aiueos_tls13_match_hostname_san(v_leaf_wc_der, sizeof(v_leaf_wc_der), "a.b.murakumo.cloud"), 0);
  check_case("san-wc-partial-refused", aiueos_tls13_match_hostname_san(v_leaf_bad_wc_partial, sizeof(v_leaf_bad_wc_partial), "api.murakumo.cloud"), 0);
  check_case("san-wc-tld-refused", aiueos_tls13_match_hostname_san(v_leaf_bad_wc_tld, sizeof(v_leaf_bad_wc_tld), "murakumo.cloud"), 0);
  check_case("san-wc-multi-star-refused", aiueos_tls13_match_hostname_san(v_leaf_bad_wc_multi, sizeof(v_leaf_bad_wc_multi), "a.b.murakumo.cloud"), 0);
  check_case("san-ipv4-exact", aiueos_tls13_match_hostname_san(v_leaf_ipv4_der, sizeof(v_leaf_ipv4_der), "192.0.2.1"), 1);
  check_case("san-ipv4-mismatch-refused", aiueos_tls13_match_hostname_san(v_leaf_ipv4_der, sizeof(v_leaf_ipv4_der), "192.0.2.2"), 0);
  check_case("san-ipv4-as-dns-refused", aiueos_tls13_match_hostname_san(v_leaf_ipv4_as_dns_der, sizeof(v_leaf_ipv4_as_dns_der), "192.0.2.1"), 0);
  check_case("san-ipv6-exact", aiueos_tls13_match_hostname_san(v_leaf_ipv6_der, sizeof(v_leaf_ipv6_der), "2001:db8::1"), 1);
  check_case("san-ipv6-mismatch-refused", aiueos_tls13_match_hostname_san(v_leaf_ipv6_der, sizeof(v_leaf_ipv6_der), "2001:db8::2"), 0);
  check_case("ch-empty-sni-refused", (int)kotoba_aiueos_tls13_clienthello((const uint8_t *)"", 0, rnd_in, 32, pub_in, 32, ch, sizeof(ch)), 0);
  check_case("ch-nonempty-sni-ok", (int)(kotoba_aiueos_tls13_clienthello((const uint8_t *)"a.b", 3, rnd_in, 32, pub_in, 32, ch, sizeof(ch)) > 0), 1);

  // ---- VULN-009: ECDSA P-256 workspace size precondition ----
  check_case("ecdsa-ws-2048-ok", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 2048), 1);
  check_case("ecdsa-ws-2047-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 2047), 0);
  check_case("ecdsa-ws-1024-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 1024), 0);
  check_case("ecdsa-ws-0-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 0), 0);
  check_case("ecdsa-ws-null-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, 0, 2048), 0);
  check_case("ecdsa-ws-highbit-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 2048ull | (1ull << 32)), 0);
  check_case("ecdsa-raw-ws-2047-refused", (int)kotoba_aiueos_ecdsa_p256_sha256_verify(rfc_sig, 64, rfc_dig, 32, rfc_pub, 64, ws, 2047), 0);
  check_case("ecdsa-sig-len-63-refused", aiueos_tls13_ecdsa_verify_checked(rfc_sig, 63, rfc_dig, 32, rfc_pub, 64, ws, 2048), 0);
  check_case("ecdsa-selftest-ok", aiueos_tls13_ecdsa_selftest(), 1);
}
`;

fs.writeFileSync(path.join(WORK, "vectors.h"), vectorsHeader);

const hostDriver = `#include "tls13.h"
#include "vectors.h"
#include <stdio.h>
extern int64_t kotoba_aiueos_tls13_find_p256_point(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_parse_ecdsa_der(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_parse_x509(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_clienthello(const uint8_t *, uint64_t, const uint8_t *, uint64_t, const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern uint64_t kotoba_aiueos_ecdsa_p256_sha256_verify(const uint8_t *, uint64_t, const uint8_t *, uint64_t, const uint8_t *, uint64_t, uint8_t *, uint64_t);
static void log_str(const char *s) { fputs(s, stdout); }
int aiueos_aes128_gcm_selftest(void) { return 1; }
${suiteBody}
int main(void) {
  run_all_tests();
  printf("SUMMARY pass=%u fail=%u\\n", g_pass, g_fail);
  return g_fail ? 1 : 0;
}
`;
fs.writeFileSync(path.join(WORK, "driver_host.c"), hostDriver);

const qemuDriver = `#include "tls13.h"
#include "vectors.h"
extern uint8_t _bss_start[], _bss_end[];
extern int64_t kotoba_aiueos_tls13_find_p256_point(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_parse_ecdsa_der(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_parse_x509(const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern int64_t kotoba_aiueos_tls13_clienthello(const uint8_t *, uint64_t, const uint8_t *, uint64_t, const uint8_t *, uint64_t, uint8_t *, uint64_t);
extern uint64_t kotoba_aiueos_ecdsa_p256_sha256_verify(const uint8_t *, uint64_t, const uint8_t *, uint64_t, const uint8_t *, uint64_t, uint8_t *, uint64_t);
static void putc_(char c) { __asm__ volatile("outb %0, %1" :: "a"(c), "Nd"((uint16_t)0xe9)); }
static void log_str(const char *s) { while (*s) putc_(*s++); }
static void log_u32(uint32_t v) {
  char buf[16]; int i = 0;
  if (!v) { putc_('0'); return; }
  while (v) { buf[i++] = (char)('0' + (v % 10)); v /= 10; }
  while (i > 0) putc_(buf[--i]);
}
${suiteBody}
void test_main(void) {
  uint8_t *p;
  for (p = _bss_start; p < _bss_end; p++) *p = 0;
  run_all_tests();
  log_str("SUMMARY pass="); log_u32(g_pass); log_str(" fail="); log_u32(g_fail); log_str("\\nDONE\\n");
}
`;
fs.writeFileSync(path.join(WORK, "driver_qemu.c"), qemuDriver);

const qemuLinker = `SECTIONS {
  . = 0x100000;
  .text : { *(.text.entry) *(.text*) }
  .rodata : { *(.rodata*) }
  .data : { *(.data*) }
  _edata = .;
  .bss.boot (NOLOAD) : ALIGN(4096) { *(.bss.boot) }
  _bss_start = .;
  .bss (NOLOAD) : ALIGN(4096) { *(.bss*) *(COMMON) }
  .high_bss (NOLOAD) : ALIGN(4096) { *(.high_bss*) }
  _bss_end = .;
  _end = .;
  /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame) }
}
`;
fs.writeFileSync(path.join(WORK, "link.ld"), qemuLinker);

function hasCmd(cmd: string): boolean {
  return spawnSync("which", [cmd], { stdio: "ignore" }).status === 0;
}

describe("TLS 1.3 security hardening (VULN-001, VULN-002, VULN-006, VULN-009)", () => {
  it("passes all positive and negative-control vectors on host-compiled tls13.c + tls13_host_probe.c", () => {
    const osslFlags: string[] = [];
    const osslLd: string[] = [];
    if (hasCmd("brew")) {
      try {
        const prefix = execFileSync("brew", ["--prefix", "openssl@3"], { encoding: "utf8" }).trim();
        osslFlags.push(`-I${prefix}/include`);
        osslLd.push(`-L${prefix}/lib`);
      } catch {
        // use system openssl include/lib paths
      }
    }
    const bin = path.join(WORK, "host_test");
    execFileSync(
      "cc",
      [
        "-O2",
        "-Werror",
        "-Wno-deprecated-declarations",
        "-DAIUEOS_TLS13_HOST_PROBE",
        "-DAIUEOS_TLS13_HOST_PROBE_NO_MAIN",
        `-I${KERNEL_DIR}`,
        `-I${WORK}`,
        ...osslFlags,
        path.join(KERNEL_DIR, "tls13.c"),
        path.join(KERNEL_DIR, "tls13_host_probe.c"),
        path.join(WORK, "driver_host.c"),
        ...osslLd,
        "-lcrypto",
        "-o",
        bin,
      ],
      { stdio: "inherit" },
    );
    const out = execFileSync(bin, { encoding: "utf8" });
    const m = /SUMMARY pass=(\d+) fail=(\d+)/.exec(out);
    assert.ok(m, `missing SUMMARY line in host output:\n${out}`);
    assert.equal(Number(m[2]), 0, `host failures:\n${out}`);
    assert.ok(Number(m[1]) >= 60, `expected >=60 checks, got ${m[1]}`);
  });

  it("passes all positive and negative-control vectors on real x86_64 Kotoba objects under QEMU", { timeout: 600_000 }, () => {
    if (!hasCmd("zig") || !hasCmd("qemu-system-x86_64")) {
      return;
    }
    const cf = [
      "-target", "x86_64-freestanding-none",
      "-std=c11", "-O2",
      "-ffreestanding", "-fno-stack-protector", "-mno-red-zone", "-fno-pic",
      `-I${KERNEL_DIR}`, `-I${WORK}`,
    ];
    execFileSync("zig", ["cc", "-target", "x86_64-freestanding-none", "-c", "-o", path.join(WORK, "entry.o"), CERT_DIFF_ENTRY], { stdio: "inherit" });
    execFileSync("zig", ["cc", ...cf, "-c", "-o", path.join(WORK, "tls13.o"), path.join(KERNEL_DIR, "tls13.c")], { stdio: "inherit" });
    execFileSync("zig", ["cc", ...cf, "-c", "-o", path.join(WORK, "driver_qemu.o"), path.join(WORK, "driver_qemu.c")], { stdio: "inherit" });

    const kotobaObjs = [
      "tls13-cert.o", "tls13-x509.o", "tls13-san.o", "tls13-hello.o",
      "tls13-verify.o", "tls13-keys.o", "tls13-keyschedule.o", "tls13-hs.o",
      "tls13-record.o", "tls-aes-gcm.o", "bytes.o", "aes128-gcm.o",
      "aes128-gcm-selftest.o", "x25519.o", "ecdsa-p256.o", "sha256.o",
    ].map((f) => path.join(KOTOBA_DIR, f));

    const img = path.join(WORK, "tls13-pra.bin");
    execFileSync(
      "zig",
      [
        "ld.lld", "-nostdlib", "-static",
        "-T", path.join(WORK, "link.ld"),
        "--oformat", "binary",
        "-o", img,
        path.join(WORK, "entry.o"),
        path.join(WORK, "driver_qemu.o"),
        path.join(WORK, "tls13.o"),
        ...kotobaObjs,
      ],
      { stdio: "inherit" },
    );

    const serialPath = path.join(WORK, "serial.txt");
    spawnSync(
      "qemu-system-x86_64",
      [
        "-kernel", img,
        "-display", "none",
        "-no-reboot",
        "-m", "128",
        "-cpu", "qemu64",
        "-debugcon", `file:${serialPath}`,
        "-device", "isa-debug-exit,iobase=0xf4,iosize=4",
      ],
      { timeout: 300_000, stdio: "ignore" },
    );
    const serial = fs.readFileSync(serialPath, "utf8");
    assert.ok(serial.includes("DONE"), `QEMU test did not finish:\n${serial}`);
    const m = /SUMMARY pass=(\d+) fail=(\d+)/.exec(serial);
    assert.ok(m, `missing SUMMARY in QEMU output:\n${serial}`);
    assert.equal(Number(m[2]), 0, `QEMU Kotoba object failures:\n${serial}`);
    assert.ok(Number(m[1]) >= 60, `expected >=60 checks, got ${m[1]}`);
  });
});
