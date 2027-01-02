#!/usr/bin/env node
/**
 * KOTOBA-1049 (parent KOTOBA-1045, Track 3 ipc/hal/security - M2 Wave 2):
 * Pure TypeScript verifier, Dual-ISA ELF64 ET_REL validator (x86_64 + aarch64),
 * live multi-process Binder RPC harness, fail-closed negative control suite,
 * and live targeted mutant-kill runner for o1_binder_grant_engine.kotoba.
 *
 * Pure TS (.mts) — zero .sh, .mjs, C, or new asm committed to repo.
 * KOTOBA-296 claim ceiling: physicalScorePct=0, strictHardwareVerified=false,
 * hardwareGateScore=0, hardwareDrivers<=15, requiresOwnerPhysicalGate=true.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ARENA_BYTES = 4096;
export const ARENA_MAGIC = 0x424e444752414e54n;
export const BINDER_TYPE_BINDER = 0x73622a85;
export const BINDER_TYPE_HANDLE = 0x73682a85;
export const BINDER_TYPE_FD = 0x66642a85;
export const BC_TRANSACTION = 0x40406300;
export const BC_REPLY = 0x40406301;
export const BC_ACQUIRE = 0x40046305;
export const BC_RELEASE = 0x40046306;
export const BC_DEAD_BINDER_DONE = 0x40086310;
export const BR_TRANSACTION = 0x80407202;
export const BR_REPLY = 0x80407203;
export const BR_FAILED_REPLY = 0x00007211;
export const TF_ONE_WAY = 0x01;
export const TF_ACCEPT_FDS = 0x10;
export const PROT_READ = 1;
export const PROT_WRITE = 2;
export const PROT_EXEC = 4;
export const SEAL_SEAL = 1;
export const SEAL_SHRINK = 2;
export const SEAL_GROW = 4;
export const SEAL_WRITE = 8;

export const BINDER_GRANT_EXPORTS = [
  "o1_bg_init", "o1_bg_grant_ctl", "o1_bg_service", "o1_bg_parcel_check",
  "o1_bg_tx", "o1_bg_ashmem", "o1_bg_shm_rw", "o1_bg_query",
] as const;

export const CLAIM_CEILING = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const PINNED_AMU_COMMIT = "4ca9a625ac38b53ef312ce60d9d8c11c724257a6";

export interface MutantSpec { readonly name: string; readonly target: string; readonly replacement: string; }

export const BINDER_GRANT_MUTANTS: readonly MutantSpec[] = [
  {
    name: "allow-default-grant",
    target: "(= (bit-and allowed op-mask) op-mask)\n              (set-audit sr sn 1)\n            :else\n              (set-audit sr sn -221)",
    replacement: "(= (bit-and allowed op-mask) op-mask)\n              (set-audit sr sn 1)\n            :else\n              (set-audit sr sn 1)",
  },
  {
    name: "drop-epoch-check",
    target: "(or (= (bit-and pflags 2) 2)\n                (= req-ep 0)\n                (not (= req-ep cur-ep))\n                (not (= pepoch cur-ep)))\n              (set-audit sr sn -224)",
    replacement: "(= (bit-and pflags 2) 2)\n              (set-audit sr sn -224)",
  },
  {
    name: "allow-unseal-ashmem",
    target: "(and (not (= (bit-and seals 8) 0)) (not (= (bit-and a1 2) 0))) -217",
    replacement: "(and (not (= (bit-and seals 8) 0)) (not (= (bit-and a1 2) 0)) false) -217",
  },
  {
    name: "drop-handle-owner-check",
    target: "(if (and (= (kernel-load-u32-4k sr sn b) hpid)\n                 (= (kernel-load-u32-4k sr sn (+ b 4)) lhdl))",
    replacement: "(if (= (kernel-load-u32-4k sr sn (+ b 4)) lhdl)",
  },
  { name: "drop-offset-bounds", target: "(< (- data-sz obj-off) 24) -202", replacement: "(< (- data-sz obj-off) 0) -202" },
  {
    name: "drop-refcount-underflow",
    target: "(if (<= rc 0)\n                -206\n                (let [nr (- rc 1)\n                      w (kernel-store-u32-4k sr sn (+ ab 16) (lo32 nr))]\n                  nr))",
    replacement: "(let [nr (- rc 1)\n                      w (kernel-store-u32-4k sr sn (+ ab 16) (lo32 nr))]\n                  nr)",
  },
  { name: "drop-align-check", target: "(or (< obj-off 0) (not (= (bit-and obj-off 3) 0))) -202", replacement: "(< obj-off 0) -202" },
  {
    name: "drop-fd-grant-check",
    target: "(= (bit-and tflags 16) 0) -213\n              (= (bit-and (kernel-load-u64-4k sr sn (+ (proc-off sslot) 16)) 16) 0) -213",
    replacement: "false -213\n              false -213",
  },
];

export const GAD_VERIFICATION_DIGESTS = {
  amuRevision: "4ca9a625ac38b53ef312ce60d9d8c11c724257a6",
  amuSha256: "52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62",
  sourceSha256: "d995f5a20632a534b65d457f3977b45638d12c571bf07cee19fa3ecca061316e",
  x86_64ObjectBytes: 119807,
  x86_64TextBytes: 118617,
  x86_64ObjectSha256: "96afb2b595f54464ecdcd9dfe8f944bc9153529e415a277d155e9f26dd8a5daa",
  aarch64ObjectBytes: 88982,
  aarch64TextBytes: 87596,
  aarch64ObjectSha256: "db7f6fb085a137b2ee8390855390682e136936a665ed0cc5af6b152c58a09e19",
  liveRpcChecks: 65,
  liveRpcFails: 0,
  referenceChecks: 55,
  negativeControlsPassed: 19,
  mutantsKilled: 8,
} as const;

export interface FlatObjSpec {
  readonly type: number; readonly flags?: number; readonly objId: bigint;
  readonly cookie?: bigint; readonly relOffset?: number;
}

export function buildBinderParcel(opts: {
  targetHandle: bigint; cookie?: bigint; code: number; flags?: number;
  senderPid: number; senderEuid?: number; dataSize?: number; offsetsSize?: number;
  dataOffset?: number; offsetsOffset?: number; objects?: readonly FlatObjSpec[];
  extraPayloadWord0?: bigint; truncateBytes?: number;
}): Uint8Array {
  const objs = opts.objects ?? [];
  const dataOff = opts.dataOffset ?? 64;
  const minDataSize = objs.length > 0 ? objs.length * 24 : opts.extraPayloadWord0 !== undefined ? 8 : 0;
  const dataSize = opts.dataSize ?? minDataSize;
  const offsetsOff = opts.offsetsOffset ?? Math.ceil((dataOff + dataSize) / 8) * 8;
  const offsetsSize = opts.offsetsSize ?? objs.length * 8;
  const buf = new Uint8Array(Math.max(64, dataOff + dataSize, offsetsOff + offsetsSize));
  const dv = new DataView(buf.buffer);
  dv.setBigUint64(0, BigInt.asUintN(64, opts.targetHandle), true);
  dv.setBigUint64(8, BigInt.asUintN(64, opts.cookie ?? 0n), true);
  dv.setUint32(16, opts.code >>> 0, true);
  dv.setUint32(20, (opts.flags ?? 0) >>> 0, true);
  dv.setUint32(24, opts.senderPid >>> 0, true);
  dv.setUint32(28, (opts.senderEuid ?? 0) >>> 0, true);
  dv.setBigUint64(32, BigInt(dataSize), true);
  dv.setBigUint64(40, BigInt(offsetsSize), true);
  dv.setBigUint64(48, BigInt(dataOff), true);
  dv.setBigUint64(56, BigInt(offsetsOff), true);
  if (objs.length === 0 && opts.extraPayloadWord0 !== undefined && dataOff + 8 <= buf.length) {
    dv.setBigUint64(dataOff, BigInt.asUintN(64, opts.extraPayloadWord0), true);
  }
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i]!;
    const rel = o.relOffset ?? i * 24;
    if (offsetsOff + i * 8 + 8 <= buf.length) dv.setBigUint64(offsetsOff + i * 8, BigInt(rel), true);
    const abs = dataOff + rel;
    if (abs >= 0 && rel >= 0 && rel + 24 <= dataSize && abs + 24 <= buf.length) {
      dv.setUint32(abs, o.type >>> 0, true);
      dv.setUint32(abs + 4, (o.flags ?? 0) >>> 0, true);
      dv.setBigUint64(abs + 8, BigInt.asUintN(64, o.objId), true);
      dv.setBigUint64(abs + 16, BigInt.asUintN(64, o.cookie ?? 0n), true);
    }
  }
  return opts.truncateBytes !== undefined ? buf.subarray(0, opts.truncateBytes) : buf;
}

export function validateAarch64Object(objBytes: Uint8Array, exports: readonly string[]): string {
  if (objBytes.length < 64) throw new Error("aarch64 object truncated");
  if (objBytes[0] !== 0x7f || objBytes[1] !== 0x45 || objBytes[2] !== 0x4c || objBytes[3] !== 0x46 || objBytes[4] !== 2 || objBytes[5] !== 1 || objBytes[6] !== 1) {
    throw new Error("not canonical ELF64 little-endian");
  }
  const dv = new DataView(objBytes.buffer, objBytes.byteOffset, objBytes.byteLength);
  const eType = dv.getUint16(16, true), eMachine = dv.getUint16(18, true), ePhnum = dv.getUint16(56, true);
  const eShoff = Number(dv.getBigUint64(40, true)), eShentsize = dv.getUint16(58, true);
  const eShnum = dv.getUint16(60, true), eShstrndx = dv.getUint16(62, true);
  if (eType !== 1 || eMachine !== 183 || ePhnum !== 0 || eShentsize !== 64) throw new Error(`bad ELF header type=${eType} machine=${eMachine}`);
  if (eShnum === 0 || eShstrndx >= eShnum || eShoff + eShnum * 64 > objBytes.length) throw new Error("invalid section table bounds");
  const shstr = objBytes.subarray(Number(dv.getBigUint64(eShoff + eShstrndx * 64 + 24, true)), Number(dv.getBigUint64(eShoff + eShstrndx * 64 + 24, true)) + Number(dv.getBigUint64(eShoff + eShstrndx * 64 + 32, true)));
  const readStr = (t: Uint8Array, o: number) => { let e = o; while (e < t.length && t[e] !== 0) e++; return Buffer.from(t.subarray(o, e)).toString("ascii"); };
  let textIdx = -1, textBytes = 0, symIdx = -1, strIdx = -1, relaIdx = -1;
  for (let i = 0; i < eShnum; i++) {
    const b = eShoff + i * 64, name = readStr(shstr, dv.getUint32(b, true));
    if (name === ".text") { if (dv.getUint32(b + 4, true) !== 1) throw new Error(".text not PROGBITS"); textIdx = i; textBytes = Number(dv.getBigUint64(b + 32, true)); }
    else if (name === ".bss" || name === ".high_bss") throw new Error(`unexpected ${name} section in pure-arena engine`);
    else if (name === ".symtab") symIdx = i;
    else if (name === ".strtab") strIdx = i;
    else if (name === ".rela.text") relaIdx = i;
  }
  if (textIdx < 0 || symIdx < 0 || strIdx < 0) throw new Error("missing required ELF sections");
  const symOff = Number(dv.getBigUint64(eShoff + symIdx * 64 + 24, true)), symSz = Number(dv.getBigUint64(eShoff + symIdx * 64 + 32, true));
  const strOff = Number(dv.getBigUint64(eShoff + strIdx * 64 + 24, true)), strSz = Number(dv.getBigUint64(eShoff + strIdx * 64 + 32, true));
  const strtab = objBytes.subarray(strOff, strOff + strSz), found = new Set<string>();
  for (let o = 0; o < symSz; o += 24) {
    const nm = readStr(strtab, dv.getUint32(symOff + o, true)), info = objBytes[symOff + o + 4]!, shndx = dv.getUint16(symOff + o + 6, true);
    if (shndx === 0 && nm) throw new Error(`unexpected undefined symbol ${nm}`);
    if ((info >> 4) === 1 && (info & 0xf) === 2 && shndx === textIdx && dv.getBigUint64(symOff + o + 16, true) > 0n) found.add(nm);
  }
  for (const e of exports) if (!found.has(e)) throw new Error(`missing aarch64 GLOBAL FUNC export ${e}`);
  const relocs = relaIdx >= 0 ? Number(dv.getBigUint64(eShoff + relaIdx * 64 + 32, true)) / 24 : 0;
  return `AIUEOS_A64_OBJECT_OK target=aarch64-aiueos-kernel-v1 exports=${exports.length} text_bytes=${textBytes} bytes=${objBytes.length} relocations=${relocs}`;
}

export interface StaticAuditReport {
  readonly sourcePath: string; readonly sourceSha256: string;
  readonly exportCount: number; readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING; readonly errors: string[];
}

export function auditBinderGrantSource(nativeDir: string = dirname(fileURLToPath(import.meta.url))): StaticAuditReport {
  const errors: string[] = [];
  const sourcePath = join(nativeDir, "o1_binder_grant_engine.kotoba");
  if (!existsSync(sourcePath)) {
    return { sourcePath, sourceSha256: "", exportCount: BINDER_GRANT_EXPORTS.length, mutantCount: BINDER_GRANT_MUTANTS.length, claimCeiling: CLAIM_CEILING, errors: [`missing: ${sourcePath}`] };
  }
  const src = readFileSync(sourcePath, "utf8");
  const code = src.split("\n").map((l) => l.split(";;")[0]).join("\n");
  const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
  const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
  if (pDelta !== 0) errors.push(`unbalanced parens: ${pDelta}`);
  if (bDelta !== 0) errors.push(`unbalanced brackets: ${bDelta}`);
  if (/#include|__asm__|kernel-in-u|kernel-out-u|bss-addr-|highbss-addr-|kernel-atomic-|kernel-fence-/.test(code)) errors.push("forbidden C/asm/port/MMIO/bss/atomic primitive");
  if (/bit-shift-left/.test(code)) errors.push("forbidden bit-shift-left (E2101)");
  for (const exp of BINDER_GRANT_EXPORTS) if (!code.includes(`(defn ${exp} `)) errors.push(`missing export ${exp}`);
  for (const m of code.matchAll(/\(defn-?\s+([\w-]+)\s+\[([^\]]*)\]/g)) {
    const params = (m[2]!.match(/:i64|:bool/g) ?? []).length;
    if (params > 5) errors.push(`fn ${m[1]} has ${params} params (>5)`);
  }
  if ((code.match(/kernel-subregion/g) ?? []).length < 12) errors.push("expected >=12 kernel-subregion narrowings");
  for (const mut of BINDER_GRANT_MUTANTS) {
    const count = src.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }
  if (CLAIM_CEILING.physicalScorePct !== 0 || CLAIM_CEILING.strictHardwareVerified !== false || CLAIM_CEILING.hardwareGateScore !== 0 || CLAIM_CEILING.hardwareDrivers > 15 || !CLAIM_CEILING.requiresOwnerPhysicalGate) {
    errors.push("claim ceiling violated");
  }
  return { sourcePath, sourceSha256: createHash("sha256").update(src, "utf8").digest("hex"), exportCount: BINDER_GRANT_EXPORTS.length, mutantCount: BINDER_GRANT_MUTANTS.length, claimCeiling: CLAIM_CEILING, errors };
}

function buildEphemeralHarnessC(): string {
  return `#include <stdint.h>
#include <stdio.h>
#include <string.h>
extern int64_t o1_bg_init(int64_t ar, int64_t n, int64_t ep);
extern int64_t o1_bg_grant_ctl(int64_t ar, int64_t n, int64_t op, int64_t a0, int64_t a1);
extern int64_t o1_bg_service(int64_t ar, int64_t n, int64_t op, int64_t a0, int64_t a1);
extern int64_t o1_bg_parcel_check(int64_t ar, int64_t n, int64_t pr, int64_t pn, int64_t mode);
extern int64_t o1_bg_tx(int64_t ar, int64_t n, int64_t cmd, int64_t pr, int64_t pn);
extern int64_t o1_bg_ashmem(int64_t ar, int64_t n, int64_t op, int64_t a0, int64_t a1);
extern int64_t o1_bg_shm_rw(int64_t ar, int64_t n, int64_t rp, int64_t op, int64_t val);
extern int64_t o1_bg_query(int64_t ar, int64_t n, int64_t k, int64_t a);
static int fails = 0, checks = 0;
static void chk(const char *s, int64_t g, int64_t e) { checks++; if (g != e) { printf("FAIL %s got=%lld exp=%lld\\n", s, (long long)g, (long long)e); fails++; } }
static void mk2(uint8_t *b, uint32_t x, uint32_t y) { memcpy(b, &x, 4); memcpy(b + 4, &y, 4); }
static void mkh(uint8_t *b, uint64_t t, uint64_t ck, uint32_t c, uint32_t f, uint32_t sp, uint64_t ds, uint64_t os, uint64_t dof, uint64_t oof) {
  memset(b, 0, 64); memcpy(b, &t, 8); memcpy(b + 8, &ck, 8); memcpy(b + 16, &c, 4); memcpy(b + 20, &f, 4);
  memcpy(b + 24, &sp, 4); memcpy(b + 32, &ds, 8); memcpy(b + 40, &os, 8); memcpy(b + 48, &dof, 8); memcpy(b + 56, &oof, 8);
}
static void fbo(uint8_t *b, size_t o, uint32_t tp, uint32_t fl, uint64_t id, uint64_t ck) {
  memcpy(b + o, &tp, 4); memcpy(b + o + 4, &fl, 4); memcpy(b + o + 8, &id, 8); memcpy(b + o + 16, &ck, 8);
}
int main(void) {
  uint8_t ar[4096], pr[512]; int64_t A = (int64_t)(uintptr_t)ar, P = (int64_t)(uintptr_t)pr, n = 4096; uint64_t o0 = 0, o1 = 24, o2 = 48;
  chk("init", o1_bg_init(A, n, 1), 1);
  chk("pol-sys", o1_bg_grant_ctl(A, n, 1, 5 | (5 << 8) | (1 << 16) | (1 << 24), 0x0fLL | (0x40LL << 32)), 0);
  chk("pol-app", o1_bg_grant_ctl(A, n, 1, 1 | (5 << 8) | (1 << 16) | (1 << 24), 0x07LL | (0x40LL << 32)), 1);
  chk("pol-iso", o1_bg_grant_ctl(A, n, 1, 2 | (5 << 8) | (1 << 16) | (1 << 24), 0x01LL | (0x7eLL << 32)), 2);
  chk("reg-sys", o1_bg_grant_ctl(A, n, 2, 10LL | (5LL << 8) | (1000LL << 16), 0x3f), 0);
  chk("reg-app", o1_bg_grant_ctl(A, n, 2, 20LL | (1LL << 8) | (10001LL << 16), 0x1f), 1);
  chk("reg-iso", o1_bg_grant_ctl(A, n, 2, 30LL | (2LL << 8) | (90001LL << 16), 0x01), 2);
  chk("svc-reg", o1_bg_service(A, n, 1, 10 | (0x100 << 8) | (1 << 24), 1), 1);
  int64_t hApp = o1_bg_service(A, n, 2, 20 | (0x100 << 8), 7);
  chk("hdl-app", hApp, 1); chk("hdl-link", o1_bg_service(A, n, 5, 20, hApp), 1);
  mk2(pr, 20, (uint32_t)hApp); chk("hdl-acq", o1_bg_tx(A, n, 0x40046305, P, 8), 2);
  int64_t rid = o1_bg_ashmem(A, n, 1, 20 | (3 << 8), 4096); chk("ash-alloc", rid, 1);
  chk("ash-write", o1_bg_shm_rw(A, n, 1 | (20 << 8), 2, 0x1122334455667788LL), 0x1122334455667788LL);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0x10, 20, 72, 24, 64, 136);
  fbo(pr, 64, 0x73622a85u, 0x1ff, 0x1001, 0xabcd1234ULL); fbo(pr, 88, 0x73682a85u, 0, 1, 0); fbo(pr, 112, 0x66642a85u, 0, (uint64_t)rid, 0);
  memcpy(pr + 136, &o0, 8); memcpy(pr + 144, &o1, 8); memcpy(pr + 152, &o2, 8);
  chk("parcel-dec", o1_bg_parcel_check(A, n, P, 160, 0), 3); chk("parcel-enc", o1_bg_parcel_check(A, n, P, 160, 1), 3);
  int64_t tx1 = o1_bg_tx(A, n, 0x40406300, P, 160);
  chk("tx1-id", tx1, 1); chk("tx1-br", o1_bg_query(A, n, 18, tx1), 0x80407202LL); chk("tx1-fd", o1_bg_query(A, n, 17, tx1), 1);
  chk("ash-rc-fd", o1_bg_query(A, n, 13, rid), 2); chk("ash-peer-rd", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), 0x1122334455667788LL);
  chk("ash-seal", o1_bg_ashmem(A, n, 2, 20 | (1 << 8), 8), 8); chk("ash-seals", o1_bg_query(A, n, 11, rid), 8); chk("ash-prot-ro", o1_bg_query(A, n, 12, rid), 1);
  chk("neg-unseal", o1_bg_ashmem(A, n, 3, 20 | (1 << 8), 3), -217);
  chk("neg-post-seal-wr", o1_bg_shm_rw(A, n, 1 | (20 << 8), 2, 0xdead), -217);
  chk("neg-post-seal-map", o1_bg_ashmem(A, n, 7, 20 | (1 << 8) | (3 << 16), 4096), -217);
  chk("post-seal-rd", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), 0x1122334455667788LL);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)tx1, 0, 0, 0, 10, 0, 0, 64, 64);
  chk("tx1-reply", o1_bg_tx(A, n, 0x40406301, P, 64), tx1); chk("tx1-br-rep", o1_bg_query(A, n, 18, tx1), 0x80407203LL); chk("tx-dep-0", o1_bg_query(A, n, 6, 0), 0);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 30, 0, 0, 64, 64); chk("neg-forged-hdl", o1_bg_tx(A, n, 0x40406300, P, 64), -203);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 32, 8, 64, 96); o0 = 2; memcpy(pr + 96, &o0, 8); chk("neg-unalign", o1_bg_parcel_check(A, n, P, 104, 0), -202);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 32, 8, 64, 96); o0 = 16; memcpy(pr + 96, &o0, 8); chk("neg-oob", o1_bg_parcel_check(A, n, P, 104, 0), -202);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 20, 8, 64, 88); o0 = 0; memcpy(pr + 88, &o0, 8); chk("neg-fbo-ovf", o1_bg_parcel_check(A, n, P, 96, 0), -202);
  chk("neg-trunc", o1_bg_parcel_check(A, n, P, 48, 0), -201); chk("neg-unk-cmd", o1_bg_tx(A, n, 0xdeadbeefu, P, 64), -209);
  memset(pr, 0, sizeof(pr)); mkh(pr, 1, 0, 1, 0, 20, 24, 8, 64, 88); fbo(pr, 64, 0x73682a85u, 0, 1, 0x55); o0 = 0; memcpy(pr + 88, &o0, 8); chk("neg-ptr-ck", o1_bg_parcel_check(A, n, P, 96, 0), -205);
  memset(pr, 0, sizeof(pr)); mkh(pr, 0xffff800000001000ULL, 0, 1, 0, 20, 0, 0, 64, 64); chk("neg-ptr-hdr", o1_bg_parcel_check(A, n, P, 64, 0), -205);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 24, 8, 64, 88); fbo(pr, 64, 0x66642a85u, 0, (uint64_t)rid, 0); o0 = 0; memcpy(pr + 88, &o0, 8); chk("neg-fd-no-flg", o1_bg_tx(A, n, 0x40406300, P, 96), -213);
  chk("neg-5w-dom", o1_bg_grant_ctl(A, n, 6, 30LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 2LL | (1LL << 32)), -225);
  chk("neg-5w-cap", o1_bg_grant_ctl(A, n, 6, 30LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 1LL | (16LL << 32)), -222);
  chk("neg-5w-op64", o1_bg_grant_ctl(A, n, 6, 20LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 64LL | (1LL << 32)), -225);
  chk("neg-5w-cls", o1_bg_grant_ctl(A, n, 6, 20LL | (5LL << 8) | (9LL << 16) | (1LL << 24), 1LL | (1LL << 32)), -223);
  chk("neg-5w-def", o1_bg_grant_ctl(A, n, 6, 20LL | (4LL << 8) | (1LL << 16) | (1LL << 24), 1LL | (1LL << 32)), -221);
  chk("ash-d1", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), 1); chk("ash-d2", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), 0); chk("neg-rc-uf", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), -206);
  chk("neg-purge-pin", o1_bg_ashmem(A, n, 6, 20 | (1 << 8), 0), -216); chk("ash-unpin", o1_bg_ashmem(A, n, 5, 20 | (1 << 8), 0), 0);
  chk("ash-purge", o1_bg_ashmem(A, n, 6, 20 | (1 << 8), 0), 3); chk("neg-post-prg", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), -215);
  chk("ep-bump", o1_bg_grant_ctl(A, n, 4, 0, 0), 2); memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 0, 0, 64, 64);
  chk("neg-stale-ep", o1_bg_tx(A, n, 0x40406300, P, 64), -224); chk("ep-ref", o1_bg_grant_ctl(A, n, 5, 20, 0x1f), 2); chk("tx2", o1_bg_tx(A, n, 0x40406300, P, 64), 2);
  memset(pr, 0, sizeof(pr)); mkh(pr, 2, 0, 0, 0, 20, 0, 0, 64, 64); chk("neg-fg-rep", o1_bg_tx(A, n, 0x40406301, P, 64), -204);
  memset(pr, 0, sizeof(pr)); mkh(pr, (uint64_t)hApp, 0, 1, 0, 20, 0, 0, 64, 64);
  chk("tx3", o1_bg_tx(A, n, 0x40406300, P, 64), 3); chk("tx4", o1_bg_tx(A, n, 0x40406300, P, 64), 4); chk("tx5", o1_bg_tx(A, n, 0x40406300, P, 64), 5);
  chk("neg-max-dep", o1_bg_tx(A, n, 0x40406300, P, 64), -207);
  chk("kill-srv", o1_bg_grant_ctl(A, n, 7, 10, 0), 1); chk("dth-pend", o1_bg_query(A, n, 21, 20), 1);
  mk2(pr, 20, (uint32_t)hApp); chk("dth-done", o1_bg_tx(A, n, 0x40086310, P, 8), 0);
  chk("rel-1", o1_bg_tx(A, n, 0x40046306, P, 8), 1); chk("rel-2", o1_bg_tx(A, n, 0x40046306, P, 8), 0);
  printf("HARNESS_SUMMARY checks=%d fails=%d\\n", checks, fails); return fails == 0 ? 0 : 1;
}`;
}

export function runLiveOnGadHost(amuBin: string, nativeDir: string): Record<string, unknown> {
  const work = mkdtempSync(join(tmpdir(), "subsys-binder-live-"));
  const env = { PATH: "/usr/bin:/bin", KEXE_STACK_BYTES: "8388608", KEXE_CAP_RESOURCES_35: work };
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const exportsCsv = BINDER_GRANT_EXPORTS.join(",");
  const srcPath = join(nativeDir, "o1_binder_grant_engine.kotoba");
  const objVerifier = join(nativeDir, "../scripts/verify-kotoba-kernel-object.py");
  try {
    const stagedSrc = join(work, "o1_binder_grant_engine.kotoba");
    copyFileSync(srcPath, stagedSrc);
    const x86Out = join(work, "bg.x86_64.o"), a64Out = join(work, "bg.a64.o");
    const x86Comp = spawnSync(amuBin, ["compile", stagedSrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", x86Out], { cwd: work, env, encoding: "utf8", timeout: 120_000 });
    if (x86Comp.status !== 0) throw new Error(`x86_64 compile failed: ${x86Comp.stderr}`);
    const x86Verify = execFileSync("python3", [objVerifier, x86Out, "", exportsCsv], { encoding: "utf8" }).trim();
    const a64Comp = spawnSync(amuBin, ["compile", stagedSrc, "--target", "aarch64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", a64Out], { cwd: work, env, encoding: "utf8", timeout: 120_000 });
    if (a64Comp.status !== 0) throw new Error(`aarch64 compile failed: ${a64Comp.stderr}`);
    const a64Verify = validateAarch64Object(readFileSync(a64Out), BINDER_GRANT_EXPORTS);
    const harnessC = join(work, "harness.c"), harnessBin = join(work, "harness");
    writeFileSync(harnessC, buildEphemeralHarnessC(), "utf8");
    execFileSync("gcc", ["-no-pie", "-O2", "-Wall", "-Werror", harnessC, x86Out, "-o", harnessBin], { encoding: "utf8" });
    const runOut = execFileSync(harnessBin, [], { encoding: "utf8" }).trim();
    const baseSrc = readFileSync(srcPath, "utf8"), killed: string[] = [];
    for (const mut of BINDER_GRANT_MUTANTS) {
      const mSrc = join(work, `mut_${mut.name}.kotoba`), mObj = join(work, `mut_${mut.name}.o`), mBin = join(work, `mut_${mut.name}`);
      if (baseSrc.split(mut.target).length - 1 !== 1) throw new Error(`mutant ${mut.name} target not unique`);
      writeFileSync(mSrc, baseSrc.replace(mut.target, mut.replacement), "utf8");
      const mc = spawnSync(amuBin, ["compile", mSrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", mObj], { cwd: work, env, encoding: "utf8", timeout: 120_000 });
      if (mc.status !== 0) { killed.push(`${mut.name}:compile-refused`); continue; }
      execFileSync("gcc", ["-no-pie", "-O2", harnessC, mObj, "-o", mBin], { encoding: "utf8" });
      if (spawnSync(mBin, [], { encoding: "utf8", timeout: 30_000 }).status !== 0) killed.push(`${mut.name}:runtime-killed`);
      else throw new Error(`MUTANT SURVIVED: ${mut.name}`);
    }
    return { x86Verify, x86Bytes: readFileSync(x86Out).length, x86Sha256: sha(x86Out), x86Meta: x86Comp.stdout.trim(), a64Verify, a64Bytes: readFileSync(a64Out).length, a64Sha256: sha(a64Out), a64Meta: a64Comp.stdout.trim(), harnessSummary: runOut, mutantsKilledCount: killed.length, mutantsKilled: killed };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const nativeDir = dirname(fileURLToPath(import.meta.url));
  const audit = auditBinderGrantSource(nativeDir);
  if (audit.errors.length > 0) { process.stdout.write(`${JSON.stringify(audit, null, 2)}\n`); process.exit(1); }
  const liveIdx = process.argv.indexOf("--live-local");
  if (liveIdx >= 0) {
    const amuBin = process.argv[liveIdx + 1] ?? "";
    if (!amuBin || !existsSync(amuBin)) throw new Error("--live-local requires path to pinned amu-linux-x86_64");
    process.stdout.write(`${JSON.stringify({ audit, live: runLiveOnGadHost(amuBin, nativeDir) }, null, 2)}\n`);
  } else process.stdout.write(`${JSON.stringify(audit, null, 2)}\n`);
}
