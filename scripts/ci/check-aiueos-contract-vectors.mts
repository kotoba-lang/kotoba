// Native x86_64 ELF64 contract vector verifier for reproduced AIUEOS kernel
// objects (kotoba-lang/aiueos#406). Links committed reproduced `.o` files with
// one tiny freestanding-compatible C driver via `cc -no-pie -Wl,-z,noexecstack`
// and executes contract `.edn` vectors directly without JVM, nbb, or QEMU.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OS_DIR = path.join(REPO_ROOT, "lib/kotoba.aiueos/os/aiueos");

export type EdnValue =
  | null
  | boolean
  | bigint
  | number
  | string
  | { kind: "kw"; name: string }
  | { kind: "sym"; name: string }
  | { kind: "vec"; items: EdnValue[] }
  | { kind: "list"; items: EdnValue[] }
  | { kind: "set"; items: EdnValue[] }
  | { kind: "map"; entries: [EdnValue, EdnValue][] };

export type EdnMap = { kind: "map"; entries: [EdnValue, EdnValue][] };

export const parseEdn = (source: string): EdnValue => {
  let pos = 0;
  const skip = (): void => {
    for (;;) {
      while (pos < source.length && /[\s,]/.test(source[pos])) pos++;
      if (source[pos] === ";") {
        while (pos < source.length && source[pos] !== "\n") pos++;
      } else if (source.startsWith("#_", pos)) {
        pos += 2;
        readForm();
      } else {
        return;
      }
    }
  };
  const readUntil = (close: string): EdnValue[] => {
    const out: EdnValue[] = [];
    for (;;) {
      skip();
      if (pos >= source.length) throw new Error(`EDN: missing ${close}`);
      if (source[pos] === close) { pos++; return out; }
      out.push(readForm());
    }
  };
  const readString = (): string => {
    pos++;
    let out = "";
    while (pos < source.length && source[pos] !== '"') {
      const ch = source[pos++];
      if (ch === "\\") {
        const esc = source[pos++];
        if (esc === "n") out += "\n";
        else if (esc === "r") out += "\r";
        else if (esc === "t") out += "\t";
        else if (esc === '"' || esc === "\\") out += esc;
        else if (esc === "u") {
          out += String.fromCharCode(Number.parseInt(source.slice(pos, pos + 4), 16));
          pos += 4;
        } else out += esc;
      } else out += ch;
    }
    if (pos >= source.length) throw new Error("EDN: unterminated string");
    pos++;
    return out;
  };
  const readForm = (): EdnValue => {
    skip();
    if (pos >= source.length) throw new Error("EDN: unexpected EOF");
    const ch = source[pos];
    if (ch === "{") {
      pos++;
      const items = readUntil("}");
      if (items.length % 2 !== 0) throw new Error("EDN: odd map form count");
      const entries: [EdnValue, EdnValue][] = [];
      for (let i = 0; i < items.length; i += 2) entries.push([items[i], items[i + 1]]);
      return { kind: "map", entries };
    }
    if (ch === "[") { pos++; return { kind: "vec", items: readUntil("]") }; }
    if (ch === "(") { pos++; return { kind: "list", items: readUntil(")") }; }
    if (source.startsWith("#{", pos)) { pos += 2; return { kind: "set", items: readUntil("}") }; }
    if (ch === '"') return readString();
    if (source.startsWith("#:", pos)) {
      pos += 2;
      let nsEnd = pos;
      while (nsEnd < source.length && !/[\s{]/.test(source[nsEnd])) nsEnd++;
      const ns = source.slice(pos, nsEnd);
      pos = nsEnd;
      const inner = readForm();
      if (typeof inner !== "object" || inner === null || inner.kind !== "map") {
        throw new Error("EDN: namespaced map must wrap a map");
      }
      return {
        kind: "map",
        entries: inner.entries.map(([k, v]) => {
          if (typeof k === "object" && k !== null && k.kind === "kw" && !k.name.includes("/")) {
            return [{ kind: "kw", name: `${ns}/${k.name}` }, v];
          }
          return [k, v];
        }),
      };
    }
    let end = pos;
    while (end < source.length && !/[\s,;"{}()[\]]/.test(source[end])) end++;
    const tok = source.slice(pos, end);
    pos = end;
    if (tok === "nil") return null;
    if (tok === "true") return true;
    if (tok === "false") return false;
    if (tok.startsWith(":")) return { kind: "kw", name: tok.slice(1) };
    if (/^-?\d+$/.test(tok)) return BigInt(tok);
    if (/^-?\d+\.\d+$/.test(tok)) return Number(tok);
    return { kind: "sym", name: tok };
  };
  return readForm();
};

const isMap = (v: EdnValue | undefined): v is EdnMap =>
  typeof v === "object" && v !== null && v.kind === "map";
const kwName = (v: EdnValue | undefined): string | undefined =>
  typeof v === "object" && v !== null && v.kind === "kw" ? v.name : undefined;
const mapGet = (m: EdnValue | undefined, key: string): EdnValue | undefined =>
  isMap(m) ? m.entries.find(([k]) => kwName(k) === key)?.[1] : undefined;
const asMap = (v: EdnValue | undefined): EdnMap => {
  if (!isMap(v)) throw new Error("expected EDN map");
  return v;
};
const asVec = (v: EdnValue | undefined): EdnValue[] => {
  if (typeof v === "object" && v !== null && (v.kind === "vec" || v.kind === "list")) return v.items;
  return [];
};
const asBigInt = (v: EdnValue | undefined, fallback?: bigint): bigint => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (fallback !== undefined) return fallback;
  throw new Error(`expected integer, got ${JSON.stringify(v)}`);
};
const asNum = (v: EdnValue | undefined, fallback?: number): number => {
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`expected number, got ${JSON.stringify(v)}`);
};
const asStr = (v: EdnValue | undefined, fallback = ""): string =>
  typeof v === "string" ? v : fallback;

const hexToBytes = (hex: string): Uint8Array => {
  if (hex.length % 2 !== 0) throw new Error(`odd-length hex: ${hex.length}`);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};
const writeAt = (buf: Uint8Array, offset: number, bytes: Uint8Array): void => {
  buf.set(bytes, offset);
};
const writeLe = (buf: Uint8Array, offset: number, value: bigint, width: number): void => {
  let v = BigInt.asUintN(width * 8, value);
  for (let i = 0; i < width; i++) {
    buf[offset + i] = Number(v & 0xffn);
    v >>= 8n;
  }
};
const writeBe = (buf: Uint8Array, offset: number, value: bigint, width: number): void => {
  let v = BigInt.asUintN(width * 8, value);
  for (let i = width - 1; i >= 0; i--) {
    buf[offset + i] = Number(v & 0xffn);
    v >>= 8n;
  }
};
const beBytes = (value: bigint, width: number): Uint8Array => {
  const out = new Uint8Array(width);
  writeBe(out, 0, value, width);
  return out;
};
const asciiBytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const putSlot = (buf: Uint8Array, offset: number, s: string): void => {
  const utf8 = asciiBytes(s);
  if (utf8.length > 48) throw new Error(`slot overflow (${utf8.length} > 48)`);
  writeLe(buf, offset, BigInt(utf8.length), 8);
  writeAt(buf, offset + 8, utf8);
};
const messageBytes = (v: EdnValue): Uint8Array => {
  const asc = mapGet(v, "message-ascii");
  if (typeof asc === "string") return asciiBytes(asc);
  const hx = mapGet(v, "message-hex");
  if (typeof hx === "string") return hexToBytes(hx);
  const n = mapGet(v, "message-bytes");
  if (n !== undefined) {
    const out = new Uint8Array(asNum(n));
    out.fill(asNum(mapGet(v, "fill-byte"), 0));
    return out;
  }
  throw new Error("vector declares no message");
};

type MemoryExpect = { label: string; offset: number; bytes: Uint8Array };
type Invocation = {
  symbol: string;
  image: Uint8Array;
  args: string[]; // "@off" for pointer into image buffer, else decimal int64
  expected: bigint;
  expectMemory: MemoryExpect[];
  vectorName: string;
  stepIndex?: number;
};

type ContractSpec = {
  contractFile: string;
  objectFile: string;
  symbol: string;
  kind: "single" | "steps";
};

export const WIRED_CONTRACTS: readonly ContractSpec[] = [
  { contractFile: "sha256-region-v1.edn", objectFile: "sha256-region.o", symbol: "kotoba_aiueos_sha256_region", kind: "single" },
  { contractFile: "sha256-stream-v1.edn", objectFile: "sha256-stream.o", symbol: "kotoba_aiueos_sha256_stream", kind: "steps" },
  { contractFile: "hkdf-sha256-v1.edn", objectFile: "hkdf-sha256.o", symbol: "kotoba_aiueos_hkdf_sha256", kind: "single" },
  { contractFile: "aes128-gcm-v1.edn", objectFile: "aes128-gcm.o", symbol: "kotoba_aiueos_aes128_gcm", kind: "single" },
  { contractFile: "tls13-record-v1.edn", objectFile: "tls13-record.o", symbol: "kotoba_aiueos_tls13_record", kind: "single" },
  { contractFile: "device-worker-canonical-v1.edn", objectFile: "device-worker-canonical.o", symbol: "kotoba_aiueos_device_worker_canonical", kind: "single" },
  { contractFile: "install-intent-admit-v1.edn", objectFile: "install-intent-admit.o", symbol: "kotoba_aiueos_install_intent_admit", kind: "single" },
];

export const BLOCKED_BY_COMPILER: readonly { contract: string; reason: string }[] = [
  { contract: "cid-v1-admit-v1.edn", reason: "E2004: requires aiueos.sha256 (multi-module compile unsupported)" },
  { contract: "value-runtime-cas-verify-v1.edn", reason: "E2004: requires other modules (single-file compile unsupported)" },
  { contract: "value-handle-arena-v1.edn", reason: "E2101: unknown or unsupported form kernel-try-lock-u32" },
];

export const NOT_STANDALONE_KERNEL_OBJECTS: readonly { contract: string; reason: string }[] = [
  { contract: "uefi-window-reason-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "uefi-elf-admit-v1.edn", reason: "UEFI loader module; no standalone kotoba_aiueos_* kernel .o" },
  { contract: "unixfs-file-admit-v1.edn", reason: "No committed unixfs-file-admit.o in os/aiueos/kotoba/" },
];

const C_HARNESS = `
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef int64_t (*fn2_t)(uintptr_t, uintptr_t);
typedef int64_t (*fn3_t)(uintptr_t, uintptr_t, uintptr_t);
typedef int64_t (*fn4_t)(uintptr_t, uintptr_t, uintptr_t, uintptr_t);
typedef int64_t (*fn5_t)(uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t);

extern int64_t kotoba_aiueos_sha256_region(uintptr_t, uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_sha256_stream(uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_hkdf_sha256(uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_aes128_gcm(uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_tls13_record(uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_device_worker_canonical(uintptr_t, uintptr_t, uintptr_t, uintptr_t);
extern int64_t kotoba_aiueos_install_intent_admit(uintptr_t, uintptr_t);

static int hex_val(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
  if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
  return -1;
}

static int decode_hex(const char *s, uint8_t *dst, size_t n) {
  for (size_t i = 0; i < n; i++) {
    int hi = hex_val(s[i * 2]), lo = hex_val(s[i * 2 + 1]);
    if (hi < 0 || lo < 0) return -1;
    dst[i] = (uint8_t)((hi << 4) | lo);
  }
  return 0;
}

static uintptr_t parse_arg(const char *tok, uint8_t *buf) {
  if (tok[0] == '@') return (uintptr_t)(buf + strtoull(tok + 1, NULL, 10));
  return (uintptr_t)strtoll(tok, NULL, 10);
}

int main(void) {
  char sym[128], tok[5][64];
  size_t img_len = 0;
  int nargs = 0;
  size_t hex_cap = 1 << 20;
  char *hex = (char *)malloc(hex_cap);
  if (!hex) return 2;
  while (scanf("%127s %zu %1048575s %d", sym, &img_len, hex, &nargs) == 4) {
    if (nargs < 0 || nargs > 5) return 3;
    for (int i = 0; i < nargs; i++) {
      if (scanf("%63s", tok[i]) != 1) return 4;
    }
    uint8_t *buf = (uint8_t *)calloc(1, img_len + 64);
    if (!buf) return 5;
    if (img_len > 0 && strcmp(hex, "-") != 0) {
      if (decode_hex(hex, buf, img_len) != 0) { free(buf); return 6; }
    }
    uintptr_t a[5] = {0, 0, 0, 0, 0};
    for (int i = 0; i < nargs; i++) a[i] = parse_arg(tok[i], buf);
    int64_t rc = -999999;
    if (strcmp(sym, "kotoba_aiueos_sha256_region") == 0) rc = kotoba_aiueos_sha256_region(a[0], a[1], a[2], a[3]);
    else if (strcmp(sym, "kotoba_aiueos_sha256_stream") == 0) rc = kotoba_aiueos_sha256_stream(a[0], a[1], a[2], a[3], a[4]);
    else if (strcmp(sym, "kotoba_aiueos_hkdf_sha256") == 0) rc = kotoba_aiueos_hkdf_sha256(a[0], a[1], a[2]);
    else if (strcmp(sym, "kotoba_aiueos_aes128_gcm") == 0) rc = kotoba_aiueos_aes128_gcm(a[0], a[1], a[2], a[3], a[4]);
    else if (strcmp(sym, "kotoba_aiueos_tls13_record") == 0) rc = kotoba_aiueos_tls13_record(a[0], a[1], a[2], a[3], a[4]);
    else if (strcmp(sym, "kotoba_aiueos_device_worker_canonical") == 0) rc = kotoba_aiueos_device_worker_canonical(a[0], a[1], a[2], a[3]);
    else if (strcmp(sym, "kotoba_aiueos_install_intent_admit") == 0) rc = kotoba_aiueos_install_intent_admit(a[0], a[1]);
    else { free(buf); return 7; }
    printf("%lld ", (long long)rc);
    for (size_t i = 0; i < img_len; i++) printf("%02x", buf[i]);
    putchar('\\n');
    fflush(stdout);
    free(buf);
  }
  free(hex);
  return 0;
}
`;

const prepareSingle = (contract: EdnValue, v: EdnValue, spec: ContractSpec): Invocation => {
  const fmt = kwName(mapGet(contract, "format"));
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const imgBytes = asNum(mapGet(mem, "image-bytes"));
  const image = new Uint8Array(imgBytes);
  const name = kwName(mapGet(v, "name")) ?? "unnamed";
  const expected = asBigInt(mapGet(v, "expected"));
  const expectMemory: MemoryExpect[] = [];

  if (fmt === "aiueos.sha256-region/v1") {
    const stOff = asNum(mapGet(mem, "st-offset"));
    const srcOff = asNum(mapGet(mem, "src-offset"));
    const msg = messageBytes(v);
    writeAt(image, srcOff, msg);
    const stLen = asBigInt(mapGet(v, "st-len"), 512n);
    const srcLen = asBigInt(mapGet(v, "src-len"), BigInt(msg.length));
    const dh = mapGet(v, "digest-hex");
    if (typeof dh === "string") expectMemory.push({ label: "digest", offset: stOff + 424, bytes: hexToBytes(dh) });
    return { symbol: spec.symbol, image, args: [`@${stOff}`, String(stLen), `@${srcOff}`, String(srcLen)], expected, expectMemory, vectorName: name };
  }

  if (fmt === "aiueos.hkdf-sha256/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const key = hexToBytes(asStr(mapGet(v, "key-hex")));
    const label = hexToBytes(asStr(mapGet(v, "label-hex")));
    const context = hexToBytes(asStr(mapGet(v, "context-hex")));
    writeAt(image, ctxOff, key);
    image[ctxOff + 96] = asNum(mapGet(v, "key-len-override"), key.length);
    image[ctxOff + 97] = asNum(mapGet(v, "label-len-override"), label.length);
    image[ctxOff + 98] = asNum(mapGet(v, "context-len-override"), context.length);
    image[ctxOff + 99] = asNum(mapGet(v, "out-len"), 32);
    writeAt(image, ctxOff + 112, label);
    writeAt(image, ctxOff + 128, context);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const mode = asBigInt(mapGet(v, "mode"));
    const outHex = mapGet(v, "expect-out-hex");
    if (typeof outHex === "string") expectMemory.push({ label: "out", offset: ctxOff + 64, bytes: hexToBytes(outHex) });
    return { symbol: spec.symbol, image, args: [`@${ctxOff}`, String(ctxLen), String(mode)], expected, expectMemory, vectorName: name };
  }

  if (fmt === "aiueos.aes128-gcm/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const dataOff = asNum(mapGet(mem, "data-offset"));
    const aad = hexToBytes(asStr(mapGet(v, "aad-hex")));
    const data = hexToBytes(asStr(mapGet(v, "data-hex")));
    const aadLen = asNum(mapGet(v, "aad-len-override"), aad.length);
    const dataLen = asBigInt(mapGet(v, "data-len-override"), BigInt(data.length));
    writeAt(image, ctxOff, hexToBytes(asStr(mapGet(v, "key-hex"))));
    writeAt(image, ctxOff + 16, hexToBytes(asStr(mapGet(v, "nonce-hex"))));
    image[ctxOff + 28] = aadLen;
    writeAt(image, ctxOff + 32, hexToBytes(asStr(mapGet(v, "tag-hex"))));
    writeAt(image, ctxOff + 64, aad);
    writeAt(image, dataOff, data);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const mode = asBigInt(mapGet(v, "mode"));
    const ed = mapGet(v, "expect-data-hex");
    if (typeof ed === "string") expectMemory.push({ label: "data", offset: dataOff, bytes: hexToBytes(ed) });
    const et = mapGet(v, "expect-tag-hex");
    if (typeof et === "string") expectMemory.push({ label: "tag", offset: ctxOff + 32, bytes: hexToBytes(et) });
    return { symbol: spec.symbol, image, args: [`@${ctxOff}`, String(ctxLen), `@${dataOff}`, String(dataLen), String(mode)], expected, expectMemory, vectorName: name };
  }

  if (fmt === "aiueos.tls13-record/v1") {
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const recOff = asNum(mapGet(mem, "rec-offset"));
    const rec = hexToBytes(asStr(mapGet(v, "record-hex")));
    const pt = hexToBytes(asStr(mapGet(v, "plaintext-hex")));
    const mode = asNum(mapGet(v, "mode"));
    const fillBytes = mapGet(v, "record-fill-bytes");
    const recImgLen = fillBytes !== undefined ? asNum(fillBytes) : rec.length;
    const ptLen = asBigInt(mapGet(v, "plaintext-length-override"), BigInt(pt.length));
    const recLen = asBigInt(mapGet(v, "rec-len"), mode === 1 ? BigInt(22 + pt.length) : BigInt(recImgLen));
    writeAt(image, ctxOff, hexToBytes(asStr(mapGet(v, "key-hex"))));
    writeAt(image, ctxOff + 16, hexToBytes(asStr(mapGet(v, "iv-hex"))));
    writeBe(image, ctxOff + 48, asBigInt(mapGet(v, "sequence"), 0n), 8);
    image[ctxOff + 56] = asNum(mapGet(v, "content-type"), 0);
    writeBe(image, ctxOff + 58, ptLen, 2);
    writeAt(image, recOff, rec);
    if (mode === 1) writeAt(image, recOff + 5, pt);
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(mapGet(contract, "ctx"), "bytes")));
    const er = mapGet(v, "expect-record-hex");
    if (typeof er === "string") expectMemory.push({ label: "record", offset: recOff, bytes: hexToBytes(er) });
    const ep = mapGet(v, "expect-plaintext-hex");
    if (typeof ep === "string") expectMemory.push({ label: "plaintext", offset: recOff + 5, bytes: hexToBytes(ep) });
    const ect = mapGet(v, "expect-content-type");
    if (ect !== undefined) expectMemory.push({ label: "content-type", offset: ctxOff + 56, bytes: new Uint8Array([asNum(ect)]) });
    const epl = mapGet(v, "expect-plaintext-length");
    if (epl !== undefined) expectMemory.push({ label: "plaintext-length", offset: ctxOff + 58, bytes: beBytes(asBigInt(epl), 2) });
    const erl = mapGet(v, "expect-record-length");
    if (erl !== undefined) expectMemory.push({ label: "record-length", offset: ctxOff + 60, bytes: beBytes(asBigInt(erl), 2) });
    return { symbol: spec.symbol, image, args: [`@${ctxOff}`, String(ctxLen), `@${recOff}`, String(recLen), String(mode)], expected, expectMemory, vectorName: name };
  }

  if (fmt === "aiueos.device-worker-canonical/v1") {
    const ctx = mapGet(contract, "ctx");
    const fixture = mapGet(contract, "fixture");
    const ctxOff = asNum(mapGet(mem, "ctx-offset"));
    const outOff = asNum(mapGet(mem, "out-offset"));
    const field = (k: string): EdnValue | undefined => {
      const val = mapGet(v, k);
      return val !== undefined ? val : mapGet(fixture, k);
    };
    const opCode = mapGet(v, "operation-code") ?? mapGet(mapGet(contract, "operations"), kwName(field("operation")) ?? "");
    const stopCode = mapGet(v, "stop-reason-code") ?? mapGet(mapGet(contract, "stop-reasons"), kwName(field("stop-reason")) ?? "");
    image[ctxOff + asNum(mapGet(mapGet(ctx, "protocol"), "offset"))] = asNum(field("protocol"));
    image[ctxOff + asNum(mapGet(mapGet(ctx, "operation"), "offset"))] = asNum(opCode);
    image[ctxOff + asNum(mapGet(mapGet(ctx, "stop-reason"), "offset"))] = asNum(stopCode);
    for (const [k, off] of asMap(mapGet(ctx, "numbers")).entries) {
      writeBe(image, ctxOff + asNum(off), asBigInt(field(kwName(k) ?? ""), 0n), 8);
    }
    for (const [k, specVal] of asMap(mapGet(ctx, "text")).entries) {
      const [off, width] = asVec(specVal);
      const s = asStr(field(kwName(k) ?? ""));
      if (s.length > 0 && s.length !== asNum(width)) throw new Error(`field ${kwName(k)} width mismatch`);
      writeAt(image, ctxOff + asNum(off), asciiBytes(s));
    }
    const ctxLen = asBigInt(mapGet(v, "ctx-len"), asBigInt(mapGet(ctx, "bytes")));
    const outCap = asBigInt(mapGet(v, "out-cap"), asBigInt(mapGet(mapGet(contract, "out"), "bytes")));
    const lines = asVec(mapGet(v, "expect-lines")).map((l) => asStr(l));
    if (lines.length > 0) {
      const joined = lines.join("\n");
      if (expected > 0n && BigInt(joined.length) !== expected) throw new Error(`${name}: expected length ${expected} != ${joined.length}`);
      expectMemory.push({ label: "canonical", offset: outOff, bytes: asciiBytes(joined) });
    }
    return { symbol: spec.symbol, image, args: [`@${ctxOff}`, String(ctxLen), `@${outOff}`, String(outCap)], expected, expectMemory, vectorName: name };
  }

  if (fmt === "aiueos.install-intent-admit/v1") {
    const layout = mapGet(mapGet(contract, "envelope"), "layout");
    const cap = asVec(mapGet(v, "capacity"));
    const minGb = asBigInt(cap[0]), maxGb = asBigInt(cap[1]), probedGb = asBigInt(cap[2]);
    const now = asBigInt(mapGet(v, "now-ms"), 1757900000000n);
    const expires = now + asBigInt(mapGet(v, "expires-in-minutes"), 60n) * 60000n;
    const corrupt = kwName(mapGet(v, "corrupt"));
    const relDigest = new Uint8Array(32);
    if (corrupt === "intent-release-digest") relDigest[1] = 0xff;
    const salt = "0123456789abcdef";
    const boundSerial = mapGet(v, "serial");
    const probedSerial = mapGet(v, "probe-serial") !== undefined ? asStr(mapGet(v, "probe-serial")) : asStr(boundSerial);
    const serialSlot = new Uint8Array(64).fill(32);
    writeAt(serialSlot, 0, asciiBytes(probedSerial));
    writeLe(image, asNum(mapGet(layout, "expires-ms")), expires, 8);
    writeLe(image, asNum(mapGet(layout, "now-ms")), now, 8);
    writeAt(image, asNum(mapGet(layout, "intent-release-disk-sha256")), relDigest);
    writeAt(image, asNum(mapGet(layout, "report-image-sha256")), new Uint8Array(32));
    putSlot(image, asNum(mapGet(layout, "intent-model")), asStr(mapGet(v, "model")));
    putSlot(image, asNum(mapGet(layout, "report-model")), asStr(mapGet(v, "probe-model")));
    putSlot(image, asNum(mapGet(layout, "intent-transport")), asStr(mapGet(v, "transport")));
    putSlot(image, asNum(mapGet(layout, "report-transport")), asStr(mapGet(v, "probe-transport")));
    writeLe(image, asNum(mapGet(layout, "report-target-bytes")), probedGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "intent-min-bytes")), minGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "intent-max-bytes")), maxGb * 1000000000n, 8);
    writeLe(image, asNum(mapGet(layout, "flags")), asBigInt(mapGet(v, "flags"), 0n), 8);
    if (typeof boundSerial === "string") {
      const digest = createHash("sha256").update(`${salt}:${boundSerial.trim()}`, "utf8").digest();
      writeAt(image, asNum(mapGet(layout, "intent-serial-digest")), new Uint8Array(digest));
    }
    const siOff = asNum(mapGet(layout, "serial-input"));
    writeAt(image, siOff, asciiBytes(`${salt}:`));
    writeAt(image, siOff + salt.length + 1, serialSlot);
    const callLen = corrupt === "image-length" ? imgBytes + 1 : imgBytes;
    return { symbol: spec.symbol, image, args: ["@0", String(callLen)], expected, expectMemory, vectorName: name };
  }

  throw new Error(`unsupported single contract format: ${fmt}`);
};

const runHarness = async (binPath: string, inv: Invocation): Promise<{ rc: bigint; outImage: Uint8Array }> => {
  const hex = inv.image.length > 0 ? Buffer.from(inv.image).toString("hex") : "-";
  const line = `${inv.symbol} ${inv.image.length} ${hex} ${inv.args.length} ${inv.args.join(" ")}\n`;
  const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
    const child = execFile(binPath, [], { maxBuffer: 64 * 1024 * 1024, timeout: 30000 }, (err, out) => {
      if (err) reject(err);
      else resolve({ stdout: out });
    });
    child.stdin?.end(line, "utf8");
  });
  const [rcStr, outHex] = stdout.trim().split(" ");
  return { rc: BigInt(rcStr), outImage: inv.image.length > 0 ? hexToBytes(outHex ?? "") : new Uint8Array(0) };
};

export type ContractResult = {
  contract: string;
  object: string;
  vectors: number;
  steps: number;
  memoryAssertions: number;
  observedReasons: string[];
  errors: string[];
};

export type Receipt = {
  valid: boolean;
  executedCount: number;
  totalVectors: number;
  totalSteps: number;
  totalMemoryAssertions: number;
  executed: ContractResult[];
  blockedByCompiler: typeof BLOCKED_BY_COMPILER;
  notStandaloneKernelObjects: typeof NOT_STANDALONE_KERNEL_OBJECTS;
  otherReproducedObjectsNotYetWired: number;
  errors: string[];
};

export const verifyContractVectors = async (osDir = DEFAULT_OS_DIR): Promise<Receipt> => {
  const contractsDir = path.join(osDir, "contracts");
  const objectsDir = path.join(osDir, "kotoba");
  const errors: string[] = [];
  const repro = JSON.parse(await readFile(path.join(objectsDir, "native-reproduction.json"), "utf8")) as {
    reproduced: Record<string, unknown>;
  };

  for (const spec of WIRED_CONTRACTS) {
    if (!repro.reproduced[spec.objectFile]) errors.push(`${spec.objectFile}: missing from native-reproduction.json reproduced`);
    try { await access(path.join(objectsDir, spec.objectFile)); }
    catch { errors.push(`${spec.objectFile}: missing object file`); }
  }
  if (errors.length > 0) {
    return {
      valid: false, executedCount: 0, totalVectors: 0, totalSteps: 0, totalMemoryAssertions: 0,
      executed: [], blockedByCompiler: BLOCKED_BY_COMPILER, notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS,
      otherReproducedObjectsNotYetWired: 0, errors,
    };
  }

  const tmp = await mkdtemp(path.join(os.tmpdir(), "aiueos-vectors-"));
  const results: ContractResult[] = [];
  try {
    const harnessC = path.join(tmp, "harness.c");
    const harnessBin = path.join(tmp, "harness");
    await writeFile(harnessC, C_HARNESS, "utf8");
    const objPaths = WIRED_CONTRACTS.map((s) => path.join(objectsDir, s.objectFile));
    await execFileAsync("cc", ["-no-pie", "-Wl,-z,noexecstack", "-O2", harnessC, ...objPaths, "-o", harnessBin], { timeout: 30000 });

    for (const spec of WIRED_CONTRACTS) {
      const contract = parseEdn(await readFile(path.join(contractsDir, spec.contractFile), "utf8"));
      const vectors = asVec(mapGet(contract, "vectors"));
      const mem = mapGet(mapGet(contract, "verification"), "memory");
      const floors = mapGet(mapGet(contract, "verification"), "floors");
      const cErrors: string[] = [];
      let stepsCount = 0;
      let memChecks = 0;
      const seenReasons = new Set<bigint>();

      for (const v of vectors) {
        const vName = kwName(mapGet(v, "name")) ?? "unnamed";
        if (spec.kind === "single") {
          const inv = prepareSingle(contract, v, spec);
          const { rc, outImage } = await runHarness(harnessBin, inv);
          stepsCount++;
          seenReasons.add(inv.expected);
          if (rc !== inv.expected) cErrors.push(`${spec.contractFile}:${vName}: expected rc=${inv.expected}, got ${rc}`);
          for (const exp of inv.expectMemory) {
            memChecks++;
            const actual = outImage.subarray(exp.offset, exp.offset + exp.bytes.length);
            if (Buffer.compare(actual, exp.bytes) !== 0) {
              cErrors.push(`${spec.contractFile}:${vName}:${exp.label}: memory mismatch at offset ${exp.offset}`);
            }
          }
        } else {
          const stOff = asNum(mapGet(mem, "st-offset"));
          const srcOff = asNum(mapGet(mem, "src-offset"));
          const imgBytes = asNum(mapGet(mem, "image-bytes"));
          let image = new Uint8Array(imgBytes);
          writeAt(image, srcOff, messageBytes(v));
          const steps = asVec(mapGet(v, "steps"));
          for (let si = 0; si < steps.length; si++) {
            const st = steps[si];
            const sArgs = asVec(mapGet(st, "args")).map((x) => asBigInt(x));
            const expected = asBigInt(mapGet(st, "expected"));
            const mode = sArgs[0], off = sArgs[1], len = sArgs[2];
            const stLen = sArgs.length >= 4 ? sArgs[3] : 512n;
            const inv: Invocation = {
              symbol: spec.symbol,
              image,
              args: [String(mode), `@${stOff}`, String(stLen), `@${srcOff + Number(off)}`, String(len)],
              expected,
              expectMemory: asVec(mapGet(st, "expect-memory")).map((m) => ({
                label: kwName(mapGet(m, "label")) ?? "mem",
                offset: asNum(mapGet(m, "offset")),
                bytes: hexToBytes(asStr(mapGet(m, "hex"))),
              })),
              vectorName: vName,
              stepIndex: si,
            };
            const { rc, outImage } = await runHarness(harnessBin, inv);
            image = outImage;
            stepsCount++;
            seenReasons.add(expected);
            if (rc !== expected) cErrors.push(`${spec.contractFile}:${vName}[${si}]: expected rc=${expected}, got ${rc}`);
            for (const exp of inv.expectMemory) {
              memChecks++;
              const actual = outImage.subarray(exp.offset, exp.offset + exp.bytes.length);
              if (Buffer.compare(actual, exp.bytes) !== 0) {
                cErrors.push(`${spec.contractFile}:${vName}[${si}]:${exp.label}: memory mismatch at offset ${exp.offset}`);
              }
            }
          }
        }
      }

      const minVec = asNum(mapGet(floors, "minimum-vectors"), 0);
      const minSteps = asNum(mapGet(floors, "minimum-steps"), 0);
      const minMem = asNum(mapGet(floors, "minimum-memory-assertions"), 0);
      if (vectors.length < minVec) cErrors.push(`${spec.contractFile}: vectors ${vectors.length} < floor ${minVec}`);
      if (stepsCount < minSteps) cErrors.push(`${spec.contractFile}: steps ${stepsCount} < floor ${minSteps}`);
      if (memChecks < minMem) cErrors.push(`${spec.contractFile}: memory assertions ${memChecks} < floor ${minMem}`);
      if (mapGet(floors, "every-reachable-reason-observed") === true) {
        const declaredReasons = asMap(mapGet(contract, "reasons")).entries.map(([k]) => asBigInt(k));
        for (const r of declaredReasons) {
          if (!seenReasons.has(r)) cErrors.push(`${spec.contractFile}: reason ${r} declared but never observed`);
        }
      }
      results.push({
        contract: spec.contractFile, object: spec.objectFile,
        vectors: vectors.length, steps: stepsCount, memoryAssertions: memChecks,
        observedReasons: [...seenReasons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String),
        errors: cErrors,
      });
      errors.push(...cErrors);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  const totalRepro = Object.keys(repro.reproduced).length;
  return {
    valid: errors.length === 0,
    executedCount: results.length,
    totalVectors: results.reduce((n, r) => n + r.vectors, 0),
    totalSteps: results.reduce((n, r) => n + r.steps, 0),
    totalMemoryAssertions: results.reduce((n, r) => n + r.memoryAssertions, 0),
    executed: results,
    blockedByCompiler: BLOCKED_BY_COMPILER,
    notStandaloneKernelObjects: NOT_STANDALONE_KERNEL_OBJECTS,
    otherReproducedObjectsNotYetWired: Math.max(0, totalRepro - WIRED_CONTRACTS.length),
    errors,
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--os-dir");
  const osDir = idx >= 0 && args[idx + 1] ? path.resolve(args[idx + 1]) : DEFAULT_OS_DIR;
  const receipt = await verifyContractVectors(osDir);
  console.log(JSON.stringify(receipt, null, 2));
  if (!receipt.valid) process.exit(1);
}
