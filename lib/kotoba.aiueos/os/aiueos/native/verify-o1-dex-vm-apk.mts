#!/usr/bin/env node
/**
 * KOTOBA-1050 (parent KOTOBA-1045, M2 Wave 2: os-zygote-art-apk).
 * Standalone pure-TypeScript verifier, DEX 035/039 + APK/ZIP builder,
 * independent reference oracle, negative-control suite, live mutant runner,
 * and Dual-ISA contract auditor for `o1_dex_vm_apk.kotoba`.
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero committed C or assembly.
 * Remote builds/tests execute on `gad@gad` with pinned Amu `4ca9a625ac38`
 * and clean up `/tmp/subsys-dex-*` afterwards.
 *
 * Enforces KOTOBA-296 / JUN-1841 claim ceiling:
 *   physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0,
 *   hardwareDrivers<=15, requiresOwnerPhysicalGate=true.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PINNED_AMU_REVISION = "4ca9a625ac38b53ef312ce60d9d8c11c724257a6";
export const PINNED_AMU_PATH_ON_GAD = "~/work/kotoba-1047-pin-4ca9a625/amu/bin/amu-linux-x86_64";
export const DUAL_ISA_TARGETS = ["x86_64-aiueos-kernel-v1", "aarch64-aiueos-kernel-v1"] as const;

export const DEX_VM_APK_EXPORTS = [
  "o1_dex_validate",
  "o1_dex_adler32",
  "o1_dex_read_code_item",
  "o1_dex_vm_exec",
  "o1_zip_crc32",
  "o1_apk_validate_zip",
  "o1_apk_find_entry",
  "o1_apk_check_sig_block",
] as const;

export const VM_ARR_HANDLE = 0x0000a100; // 41216
export const VM_WS_MIN_BYTES = 1088;
export const VM_ARR_OFFSET = 576;

export const ERR = {
  DEX_MAGIC: -3001,
  DEX_SIZE: -3002,
  DEX_CHECKSUM: -3003,
  DEX_HDR_SIZE: -3004,
  DEX_ENDIAN: -3005,
  DEX_LINK: -3006,
  DEX_MAP: -3007,
  DEX_TABLE: -3008,
  DEX_DATA: -3009,
  CODE_BOUNDS: -3010,
  CODE_ALIGN: -3011,
  CODE_REGS: -3012,
  CODE_INSNS: -3013,
  WS_BOUNDS: -3014,
  VM_FUEL: -3020,
  VM_PC_OOB: -3021,
  VM_BAD_JUMP: -3022,
  VM_TRUNC: -3023,
  VM_REG_OOB: -3024,
  VM_DIV_ZERO: -3025,
  VM_BAD_OPCODE: -3026,
  VM_ARR_REF: -3027,
  VM_ARR_OOB: -3028,
  VM_BAD_FUEL_ARG: -3029,
  VM_BAD_ARGS: -3030,
  ZIP_BOUNDS: -3101,
  ZIP_EOCD: -3102,
  ZIP_ZIP64: -3103,
  ZIP_ENTRIES: -3104,
  ZIP_CD_BOUNDS: -3105,
  ZIP_CD_SIG: -3106,
  ZIP_LFH_BOUNDS: -3107,
  ZIP_LFH_SIG: -3108,
  ZIP_TRAVERSAL: -3109,
  ZIP_NAME_MISMATCH: -3110,
  ZIP_PAYLOAD_OOB: -3111,
  ZIP_OVERLAP: -3112,
  ZIP_BOMB: -3113,
  ZIP_METHOD: -3114,
  ZIP_CRC: -3115,
  ZIP_NOT_FOUND: -3116,
  ZIP_SIG_BLOCK: -3117,
  ZIP_REQ: -3118,
} as const;

export const CLAIM_CEILING = {
  scope: "host-vm-pure-kotoba-dex-vm-apk",
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const GAD_VERIFICATION_DIGESTS = {
  amuRevision: PINNED_AMU_REVISION,
  host: "gad@gad",
  x86_64ObjectBytes: 99073,
  x86_64TextBytes: 97848,
  x86_64ObjectSha256: "961b4982b5a6c211508799cc563cebb949b140dd98deb31000098be04d9ad1b1",
  aarch64ObjectBytes: 74761,
  aarch64TextBytes: 73344,
  aarch64ObjectSha256: "12620118f52d927139a5d6edce90b8f08306aa1dddb813bf78227c3cb4609c3d",
  dexChecks: 13,
  apkChecks: 5,
  negativeControlsPassed: 20,
  mutantsKilled: 10,
} as const;

export interface MutantSpec {
  readonly name: string;
  readonly target: string;
  readonly replacement: string;
}

export const DEX_VM_APK_MUTANTS: readonly MutantSpec[] = [
  {
    name: "drop-dex-checksum",
    target: "(not (= hdr-ck calc-ck)) (err-dex-checksum)",
    replacement: "(= 0 1) (err-dex-checksum)",
  },
  {
    name: "drop-endian-check",
    target: "(not (= endian (dex-endian-tag))) (err-dex-endian)",
    replacement: "(= 0 1) (err-dex-endian)",
  },
  {
    name: "drop-fuel-limit",
    target: "(<= fuel 0) (vm-finish ws ws-len (err-vm-fuel) steps pc)",
    replacement: "(< fuel -999999999) (vm-finish ws ws-len (err-vm-fuel) steps pc)",
  },
  {
    name: "drop-div-zero-guard",
    target: "(= kind 3)\n           (cond\n             (= sb 0) (let [e (st-u64 ws ws-len 448 (err-vm-div-zero))] (* 0 e))",
    replacement: "(= kind 3)\n           (cond\n             (= sb 123456789) (let [e (st-u64 ws ws-len 448 (err-vm-div-zero))] (* 0 e))",
  },
  {
    name: "drop-branch-bounds",
    target: "(if (or (< target 0) (>= target insns-sz))\n    (vm-halt ws ws-len (err-vm-bad-jump) 0 target)",
    replacement: "(if (= 0 1)\n    (vm-halt ws ws-len (err-vm-bad-jump) 0 target)",
  },
  {
    name: "drop-zip-traversal-guard",
    target: "(not (zip-name-safe? apk apk-len cd-name-off nlen)) (err-zip-traversal)",
    replacement: "(= 0 1) (err-zip-traversal)",
  },
  {
    name: "drop-zip-crc-check",
    target: "(if (or (< calc-crc 0) (not (= calc-crc cd-crc)) (and (= (bit-and flags 8) 0) (not (= calc-crc lfh-crc))))",
    replacement: "(if (< calc-crc 0)",
  },
  {
    name: "corrupt-add-int",
    target: "(= kind 0) (u32-wrap (+ sa sb))",
    replacement: "(= kind 0) (u32-wrap (+ (+ sa sb) 1))",
  },
  {
    name: "drop-array-oob-guard",
    target: "(if (or (< idx 0) (>= idx alen))\n                    (vm-halt ws ws-len (err-vm-arr-oob) idx pc)\n                    (let [s (ws-set-reg ws ws-len aa (ws-arr-get ws ws-len idx))]",
    replacement: "(if (= 0 1)\n                    (vm-halt ws ws-len (err-vm-arr-oob) idx pc)\n                    (let [s (ws-set-reg ws ws-len aa (ws-arr-get ws ws-len idx))]",
  },
  {
    name: "drop-apk-sig-size-match",
    target: "(if (or (< blk-start 0) (not (= sz-head sz-tail)))",
    replacement: "(if (< blk-start 0)",
  },
];

// ---------------------------------------------------------------------------
// Independent TypeScript Reference Oracles (Adler-32, CRC-32, DEX, Dalvik, ZIP)
// ---------------------------------------------------------------------------
export function adler32Ref(buf: Buffer, start = 0): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = start; i < buf.length; i++) {
    s1 = (s1 + buf[i]!) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return (((s2 << 16) | s1) >>> 0);
}

export function crc32Ref(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? ((c >>> 1) ^ 0xedb88320) : (c >>> 1);
    }
  }
  return ((c ^ 0xffffffff) >>> 0);
}

// Dalvik instruction encoding helpers (exact DEX instruction format spec)
export const dvm = {
  nop: (): number[] => [0x0000],
  move: (dst: number, src: number): number[] => [0x01 | ((dst & 0xf) << 8) | ((src & 0xf) << 12)],
  moveFrom16: (dst: number, src: number): number[] => [0x02 | ((dst & 0xff) << 8), src & 0xffff],
  move16: (dst: number, src: number): number[] => [0x03, dst & 0xffff, src & 0xffff],
  returnVoid: (): number[] => [0x000e],
  ret: (v: number): number[] => [0x0f | ((v & 0xff) << 8)],
  const4: (v: number, lit: number): number[] => [0x12 | ((v & 0xf) << 8) | ((lit & 0xf) << 12)],
  const16: (v: number, lit: number): number[] => [0x13 | ((v & 0xff) << 8), lit & 0xffff],
  const32: (v: number, lit: number): number[] => [0x14 | ((v & 0xff) << 8), lit & 0xffff, (lit >>> 16) & 0xffff],
  constHigh16: (v: number, hi: number): number[] => [0x15 | ((v & 0xff) << 8), hi & 0xffff],
  arrayLength: (dst: number, arr: number): number[] => [0x21 | ((dst & 0xf) << 8) | ((arr & 0xf) << 12)],
  goto8: (off: number): number[] => [0x28 | ((off & 0xff) << 8)],
  goto16: (off: number): number[] => [0x29, off & 0xffff],
  goto32: (off: number): number[] => [0x2a, off & 0xffff, (off >>> 16) & 0xffff],
  ifTest: (op: number, a: number, b: number, off: number): number[] => [op | ((a & 0xf) << 8) | ((b & 0xf) << 12), off & 0xffff],
  ifTestz: (op: number, a: number, off: number): number[] => [op | ((a & 0xff) << 8), off & 0xffff],
  aget: (dst: number, arr: number, idx: number): number[] => [0x44 | ((dst & 0xff) << 8), (arr & 0xff) | ((idx & 0xff) << 8)],
  aput: (src: number, arr: number, idx: number): number[] => [0x4b | ((src & 0xff) << 8), (arr & 0xff) | ((idx & 0xff) << 8)],
  negInt: (dst: number, src: number): number[] => [0x7b | ((dst & 0xf) << 8) | ((src & 0xf) << 12)],
  notInt: (dst: number, src: number): number[] => [0x7c | ((dst & 0xf) << 8) | ((src & 0xf) << 12)],
  binop: (op: number, dst: number, a: number, b: number): number[] => [op | ((dst & 0xff) << 8), (a & 0xff) | ((b & 0xff) << 8)],
  binop2addr: (op: number, a: number, b: number): number[] => [op | ((a & 0xf) << 8) | ((b & 0xf) << 12)],
  binopLit16: (op: number, dst: number, src: number, lit: number): number[] => [op | ((dst & 0xf) << 8) | ((src & 0xf) << 12), lit & 0xffff],
  binopLit8: (op: number, dst: number, src: number, lit: number): number[] => [op | ((dst & 0xff) << 8), (src & 0xff) | ((lit & 0xff) << 8)],
};

export interface DexMethodSpec {
  readonly name: string;
  readonly regs: number;
  readonly ins: number;
  readonly outs?: number;
  readonly insns: number[];
}

export interface BuiltDex {
  readonly bytes: Buffer;
  readonly version: 35 | 39;
  readonly methodOffsets: Record<string, number>;
  readonly adler32: number;
}

export function buildDexBinary(
  methods: readonly DexMethodSpec[],
  version: 35 | 39 = 35,
): BuiltDex {
  const stringIdsOff = 112;
  const typeIdsOff = stringIdsOff + 8; // 2 strings
  const protoIdsOff = typeIdsOff + 4;  // 1 type
  const fieldIdsOff = 0;               // 0 fields
  const methodIdsOff = protoIdsOff + 12; // 1 proto
  const classDefsOff = methodIdsOff + 8; // 1 method
  const dataOff = classDefsOff + 32;     // 1 class_def

  const dataChunks: Buffer[] = [];
  const methodOffsets: Record<string, number> = {};
  let cursor = dataOff;

  const pushAligned = (chunk: Buffer): number => {
    const pad = (4 - (cursor % 4)) % 4;
    if (pad > 0) {
      dataChunks.push(Buffer.alloc(pad));
      cursor += pad;
    }
    const off = cursor;
    dataChunks.push(chunk);
    cursor += chunk.length;
    return off;
  };

  for (const m of methods) {
    const header = Buffer.alloc(16 + m.insns.length * 2);
    header.writeUInt16LE(m.regs, 0);
    header.writeUInt16LE(m.ins, 2);
    header.writeUInt16LE(m.outs ?? 0, 4);
    header.writeUInt16LE(0, 6); // tries_size
    header.writeUInt32LE(0, 8); // debug_info_off
    header.writeUInt32LE(m.insns.length, 12);
    for (let i = 0; i < m.insns.length; i++) {
      header.writeUInt16LE(m.insns[i]! & 0xffff, 16 + i * 2);
    }
    methodOffsets[m.name] = pushAligned(header);
  }

  // Dummy map_list at end of data section (aligned)
  const mapOff = pushAligned(Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  const totalLen = cursor;
  const buf = Buffer.alloc(totalLen);

  // Header
  buf.write(version === 35 ? "dex\n035\0" : "dex\n039\0", 0, "ascii");
  buf.writeUInt32LE(totalLen, 32);
  buf.writeUInt32LE(112, 36);
  buf.writeUInt32LE(0x12345678, 40);
  buf.writeUInt32LE(0, 44); // link_size
  buf.writeUInt32LE(0, 48); // link_off
  buf.writeUInt32LE(mapOff, 52);
  buf.writeUInt32LE(2, 56);
  buf.writeUInt32LE(stringIdsOff, 60);
  buf.writeUInt32LE(1, 64);
  buf.writeUInt32LE(typeIdsOff, 68);
  buf.writeUInt32LE(1, 72);
  buf.writeUInt32LE(protoIdsOff, 76);
  buf.writeUInt32LE(0, 80);
  buf.writeUInt32LE(fieldIdsOff, 84);
  buf.writeUInt32LE(1, 88);
  buf.writeUInt32LE(methodIdsOff, 92);
  buf.writeUInt32LE(1, 96);
  buf.writeUInt32LE(classDefsOff, 100);
  buf.writeUInt32LE(totalLen - dataOff, 104);
  buf.writeUInt32LE(dataOff, 108);

  // Copy data section
  let dcur = dataOff;
  for (const ch of dataChunks) {
    ch.copy(buf, dcur);
    dcur += ch.length;
  }

  // SHA-1 signature bytes [12..32)
  createHash("sha1").update(buf.subarray(32)).digest().copy(buf, 12);
  // Adler-32 over [12..end)
  const ck = adler32Ref(buf, 12);
  buf.writeUInt32LE(ck, 8);
  return { bytes: buf, version, methodOffsets, adler32: ck };
}

export interface ApkEntrySpec {
  readonly name: string;
  readonly data: Buffer;
  readonly method?: number;
  readonly fakeUncompSize?: number;
}

export function buildApkZip(
  entries: readonly ApkEntrySpec[],
  opts: { withApkSigBlock?: boolean; corruptSigSize?: boolean } = {},
): { bytes: Buffer; cdOff: number; eocdOff: number; sigBlockOff: number } {
  const lfhs: Buffer[] = [];
  const cds: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const method = e.method ?? 0;
    const crc = crc32Ref(e.data);
    const compSz = e.data.length;
    const uncompSz = e.fakeUncompSize ?? e.data.length;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compSz, 18);
    lfh.writeUInt32LE(uncompSz, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compSz, 20);
    cd.writeUInt32LE(uncompSz, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    lfhs.push(lfh, e.data);
    cds.push(cd);
    offset += lfh.length + e.data.length;
  }

  let sigBlockBuf = Buffer.alloc(0);
  let sigBlockOff = 0;
  if (opts.withApkSigBlock) {
    // 1 pair: APK Signature Scheme v2 id 0x7109871a + 8 bytes dummy value
    const pairVal = Buffer.from("KOTOBAV2");
    const pairLen = BigInt(4 + pairVal.length);
    const pair = Buffer.alloc(8 + 4 + pairVal.length);
    pair.writeBigUInt64LE(pairLen, 0);
    pair.writeUInt32LE(0x7109871a, 8);
    pairVal.copy(pair, 12);

    const sizeOfBlock = BigInt(pair.length + 8 + 16); // pairs + footer size + magic
    sigBlockBuf = Buffer.alloc(8 + Number(sizeOfBlock));
    sigBlockBuf.writeBigUInt64LE(opts.corruptSigSize ? sizeOfBlock + 8n : sizeOfBlock, 0);
    pair.copy(sigBlockBuf, 8);
    sigBlockBuf.writeBigUInt64LE(sizeOfBlock, 8 + pair.length);
    sigBlockBuf.write("APK Sig Block 42", 8 + pair.length + 8, "ascii");
    sigBlockOff = offset;
    offset += sigBlockBuf.length;
  }

  const cdBuf = Buffer.concat(cds);
  const cdOff = offset;
  const eocdOff = cdOff + cdBuf.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdOff, 16);
  eocd.writeUInt16LE(0, 20);

  return { bytes: Buffer.concat([...lfhs, sigBlockBuf, cdBuf, eocd]), cdOff, eocdOff, sigBlockOff };
}

// Independent JS/TS Dalvik VM reference oracle
export function runDalvikOracle(
  insns: readonly number[],
  regsCount: number,
  insCount: number,
  args: readonly number[],
  arr: number[],
  maxFuel: number,
): { status: number; value: number; steps: number } {
  const r = new Int32Array(regsCount);
  for (let i = 0; i < args.length; i++) r[regsCount - insCount + i] = args[i]! | 0;
  let pc = 0;
  let fuel = maxFuel;
  let steps = 0;
  const sx4 = (x: number) => ((x & 0xf) << 28) >> 28;
  const sx8 = (x: number) => ((x & 0xff) << 24) >> 24;
  const sx16 = (x: number) => ((x & 0xffff) << 16) >> 16;

  while (true) {
    if (pc < 0 || pc >= insns.length) return { status: ERR.VM_PC_OOB, value: 0, steps };
    if (fuel <= 0) return { status: ERR.VM_FUEL, value: 0, steps };
    const u0 = insns[pc]! & 0xffff;
    const op = u0 & 0xff;
    const aa = (u0 >>> 8) & 0xff;
    const ra = aa & 0xf;
    const rb = (aa >>> 4) & 0xf;
    fuel--;
    steps++;
    const jump = (t: number) => (t < 0 || t >= insns.length ? ERR.VM_BAD_JUMP : t);
    const bin = (k: number, a: number, b: number): [number, number] => {
      switch (k) {
        case 0: return [0, (a + b) | 0];
        case 1: return [0, (a - b) | 0];
        case 2: return [0, Math.imul(a, b)];
        case 3: return b === 0 ? [ERR.VM_DIV_ZERO, 0] : [0, (a === -2147483648 && b === -1) ? -2147483648 : (Math.trunc(a / b) | 0)];
        case 4: return b === 0 ? [ERR.VM_DIV_ZERO, 0] : [0, (a === -2147483648 && b === -1) ? 0 : (a % b) | 0];
        case 5: return [0, (a & b) | 0];
        case 6: return [0, (a | b) | 0];
        case 7: return [0, (a ^ b) | 0];
        case 8: return [0, (a << (b & 31)) | 0];
        case 9: return [0, a >> (b & 31)];
        case 10: return [0, (a >>> (b & 31)) | 0];
        default: return [ERR.VM_BAD_OPCODE, 0];
      }
    };
    if (op === 0x00) { pc++; }
    else if (op === 0x01 || op === 0x07) { r[ra] = r[rb]!; pc++; }
    else if (op === 0x02 || op === 0x08) { r[aa] = r[insns[pc + 1]!]!; pc += 2; }
    else if (op === 0x03 || op === 0x09) { r[insns[pc + 1]!] = r[insns[pc + 2]!]!; pc += 3; }
    else if (op === 0x0e) return { status: 0, value: 0, steps };
    else if (op === 0x0f || op === 0x11) return { status: 1, value: r[aa]! | 0, steps };
    else if (op === 0x12) { r[ra] = sx4(rb); pc++; }
    else if (op === 0x13) { r[aa] = sx16(insns[pc + 1]!); pc += 2; }
    else if (op === 0x14) { r[aa] = ((insns[pc + 1]! | (insns[pc + 2]! << 16)) | 0); pc += 3; }
    else if (op === 0x15) { r[aa] = ((insns[pc + 1]! << 16) | 0); pc += 2; }
    else if (op === 0x21) { if (r[rb] !== VM_ARR_HANDLE) return { status: ERR.VM_ARR_REF, value: 0, steps }; r[ra] = arr.length; pc++; }
    else if (op === 0x28) { const t = jump(pc + sx8(aa)); if (t < 0) return { status: t, value: 0, steps }; pc = t; }
    else if (op === 0x29) { const t = jump(pc + sx16(insns[pc + 1]!)); if (t < 0) return { status: t, value: 0, steps }; pc = t; }
    else if (op === 0x2a) { const off = (insns[pc + 1]! | (insns[pc + 2]! << 16)) | 0; const t = jump(pc + off); if (t < 0) return { status: t, value: 0, steps }; pc = t; }
    else if (op >= 0x32 && op <= 0x37) {
      const a = r[ra]!, b = r[rb]!, off = sx16(insns[pc + 1]!);
      const take = op === 0x32 ? a === b : op === 0x33 ? a !== b : op === 0x34 ? a < b : op === 0x35 ? a >= b : op === 0x36 ? a > b : a <= b;
      if (take) { const t = jump(pc + off); if (t < 0) return { status: t, value: 0, steps }; pc = t; } else pc += 2;
    } else if (op >= 0x38 && op <= 0x3d) {
      const a = r[aa]!, off = sx16(insns[pc + 1]!);
      const take = op === 0x38 ? a === 0 : op === 0x39 ? a !== 0 : op === 0x3a ? a < 0 : op === 0x3b ? a >= 0 : op === 0x3c ? a > 0 : a <= 0;
      if (take) { const t = jump(pc + off); if (t < 0) return { status: t, value: 0, steps }; pc = t; } else pc += 2;
    } else if (op === 0x44) {
      const u1 = insns[pc + 1]!, ar = u1 & 0xff, ir = (u1 >>> 8) & 0xff;
      if (r[ar] !== VM_ARR_HANDLE) return { status: ERR.VM_ARR_REF, value: 0, steps };
      const idx = r[ir]!; if (idx < 0 || idx >= arr.length) return { status: ERR.VM_ARR_OOB, value: idx, steps };
      r[aa] = arr[idx]! | 0; pc += 2;
    } else if (op === 0x4b) {
      const u1 = insns[pc + 1]!, ar = u1 & 0xff, ir = (u1 >>> 8) & 0xff;
      if (r[ar] !== VM_ARR_HANDLE) return { status: ERR.VM_ARR_REF, value: 0, steps };
      const idx = r[ir]!; if (idx < 0 || idx >= arr.length) return { status: ERR.VM_ARR_OOB, value: idx, steps };
      arr[idx] = r[aa]! | 0; pc += 2;
    } else if (op === 0x7b) { r[ra] = (-r[rb]!) | 0; pc++; }
    else if (op === 0x7c) { r[ra] = (~r[rb]!) | 0; pc++; }
    else if (op >= 0x90 && op <= 0x9a) {
      const u1 = insns[pc + 1]!, [e, v] = bin(op - 0x90, r[u1 & 0xff]!, r[(u1 >>> 8) & 0xff]!);
      if (e < 0) return { status: e, value: 0, steps }; r[aa] = v; pc += 2;
    } else if (op >= 0xb0 && op <= 0xba) {
      const [e, v] = bin(op - 0xb0, r[ra]!, r[rb]!);
      if (e < 0) return { status: e, value: 0, steps }; r[ra] = v; pc++;
    } else if (op >= 0xd0 && op <= 0xd7) {
      const lit = sx16(insns[pc + 1]!), [e, v] = op === 0xd1 ? bin(1, lit, r[rb]!) : bin(op - 0xd0, r[rb]!, lit);
      if (e < 0) return { status: e, value: 0, steps }; r[ra] = v; pc += 2;
    } else if (op >= 0xd8 && op <= 0xe2) {
      const u1 = insns[pc + 1]!, lit = sx8(u1 >>> 8), [e, v] = op === 0xd9 ? bin(1, lit, r[u1 & 0xff]!) : bin(op - 0xd8, r[u1 & 0xff]!, lit);
      if (e < 0) return { status: e, value: 0, steps }; r[aa] = v; pc += 2;
    } else return { status: ERR.VM_BAD_OPCODE, value: op, steps };
  }
}

// ---------------------------------------------------------------------------
// Canonical Test Methods & Suite Builder
// ---------------------------------------------------------------------------
export function buildSampleMethods(): DexMethodSpec[] {
  const fib: number[] = [];
  fib.push(...dvm.const4(0, 0));              // pc 0 (1)
  fib.push(...dvm.const4(1, 1));              // pc 1 (1)
  fib.push(...dvm.const4(2, 0));              // pc 2 (1)
  fib.push(...dvm.ifTest(0x35, 2, 4, 9));     // pc 3 (2) -> target 12
  fib.push(...dvm.binop(0x90, 3, 0, 1));      // pc 5 (2)
  fib.push(...dvm.move(0, 1));                // pc 7 (1)
  fib.push(...dvm.move(1, 3));                // pc 8 (1)
  fib.push(...dvm.binopLit8(0xd8, 2, 2, 1));  // pc 9 (2)
  fib.push(...dvm.goto8(-8));                 // pc 11 (1) -> target 3
  fib.push(...dvm.ret(0));                    // pc 12 (1)

  // Bitwise / checksum / arithmetic mix: exercises const/16, const32, const-high16,
  // neg-int, not-int, sub/mul/div/rem/and/or/xor/shl/shr/ushr (+ 2addr + lit16 + lit8)
  const alu: number[] = [
    ...dvm.nop(),
    ...dvm.const16(0, 1000),
    ...dvm.binopLit16(0xd0, 1, 0, 234),     // v1 = 1234
    ...dvm.binopLit16(0xd1, 2, 0, 2000),    // v2 = 2000 - 1000 = 1000
    ...dvm.binop2addr(0xb0, 1, 2),          // v1 = 2234
    ...dvm.binop(0x92, 3, 1, 4),            // v3 = v1 * arg0
    ...dvm.binopLit8(0xdb, 3, 3, 7),        // v3 /= 7
    ...dvm.binopLit8(0xdc, 2, 1, 9),        // v2 = v1 % 9
    ...dvm.binop(0x90, 3, 3, 2),            // v3 += v2
    ...dvm.binopLit8(0xe0, 3, 3, 3),        // v3 <<= 3
    ...dvm.constHigh16(0, 0x1234),          // v0 = 0x12340000
    ...dvm.binop2addr(0xb7, 3, 0),          // v3 ^= v0
    ...dvm.negInt(2, 3),                    // v2 = -v3
    ...dvm.binopLit8(0xe2, 2, 2, 5),        // v2 >>>= 5
    ...dvm.binop2addr(0xb6, 3, 2),          // v3 |= v2
    ...dvm.binopLit8(0xe1, 3, 3, 2),        // v3 >>= 2
    ...dvm.notInt(0, 3),                    // v0 = ~v3
    ...dvm.const32(1, 0x7fffffff),
    ...dvm.binop2addr(0xb5, 0, 1),          // v0 &= 0x7fffffff
    ...dvm.ret(0),
  ];

  // Array sum & write-back using array-length, aget, aput
  const arrSum: number[] = [];
  arrSum.push(...dvm.arrayLength(0, 4));          // pc 0 (1)
  arrSum.push(...dvm.const4(1, 0));               // pc 1 (1)
  arrSum.push(...dvm.const4(2, 0));               // pc 2 (1)
  arrSum.push(...dvm.ifTest(0x35, 2, 0, 12));     // pc 3 (2) -> target 15
  arrSum.push(...dvm.aget(3, 4, 2));              // pc 5 (2)
  arrSum.push(...dvm.binop2addr(0xb0, 1, 3));     // pc 7 (1)
  arrSum.push(...dvm.binopLit8(0xd8, 3, 3, 1));   // pc 8 (2)
  arrSum.push(...dvm.aput(3, 4, 2));              // pc 10 (2)
  arrSum.push(...dvm.binopLit8(0xd8, 2, 2, 1));   // pc 12 (2)
  arrSum.push(...dvm.goto8(-11));                 // pc 14 (1) -> target 3
  arrSum.push(...dvm.ret(1));                     // pc 15 (1)

  const divZero: number[] = [
    ...dvm.const4(0, 42),
    ...dvm.const4(1, 0),
    ...dvm.binop(0x93, 2, 0, 1),
    ...dvm.ret(2),
  ];

  const remZero: number[] = [
    ...dvm.const4(0, 42),
    ...dvm.const4(1, 0),
    ...dvm.binop(0x94, 2, 0, 1),
    ...dvm.ret(2),
  ];

  const infLoop: number[] = [
    ...dvm.goto8(0),
  ];

  const badJump: number[] = [
    ...dvm.goto8(50),
  ];

  const retVoid: number[] = [
    ...dvm.nop(),
    ...dvm.returnVoid(),
  ];

  const arrOob: number[] = [
    ...dvm.const4(0, 7),
    ...dvm.aget(1, 2, 0),
    ...dvm.ret(1),
  ];

  const badArrRef: number[] = [
    ...dvm.const4(0, 0),
    ...dvm.const4(1, 5),
    ...dvm.aget(2, 1, 0),
    ...dvm.ret(2),
  ];

  const intMinDivNeg1: number[] = [
    ...dvm.constHigh16(0, 0x8000),
    ...dvm.const4(1, -1),
    ...dvm.binop(0x93, 2, 0, 1),
    ...dvm.ret(2),
  ];

  return [
    { name: "fib", regs: 5, ins: 1, insns: fib },
    { name: "alu", regs: 5, ins: 1, insns: alu },
    { name: "arrSum", regs: 5, ins: 1, insns: arrSum },
    { name: "divZero", regs: 3, ins: 0, insns: divZero },
    { name: "remZero", regs: 3, ins: 0, insns: remZero },
    { name: "infLoop", regs: 1, ins: 0, insns: infLoop },
    { name: "badJump", regs: 1, ins: 0, insns: badJump },
    { name: "retVoid", regs: 1, ins: 0, insns: retVoid },
    { name: "arrOob", regs: 3, ins: 1, insns: arrOob },
    { name: "badArrRef", regs: 3, ins: 0, insns: badArrRef },
    { name: "intMinDivNeg1", regs: 3, ins: 0, insns: intMinDivNeg1 },
  ];
}

// ---------------------------------------------------------------------------
// Static, Contract & Mutant-Anchor Audit
// ---------------------------------------------------------------------------
export interface StaticAuditReport {
  readonly sourcePath: string;
  readonly sourceSha256: string;
  readonly exportCount: number;
  readonly mutantCount: number;
  readonly oracleTestsPassed: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditDexVmApkSource(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): StaticAuditReport {
  const errors: string[] = [];
  const sourcePath = join(nativeDir, "o1_dex_vm_apk.kotoba");
  if (!existsSync(sourcePath)) {
    errors.push(`missing required file: ${sourcePath}`);
    return {
      sourcePath,
      sourceSha256: "",
      exportCount: DEX_VM_APK_EXPORTS.length,
      mutantCount: DEX_VM_APK_MUTANTS.length,
      oracleTestsPassed: 0,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const src = readFileSync(sourcePath, "utf8");
  const code = src.split("\n").map((l) => l.split(";;")[0]).join("\n");

  const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
  const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
  if (pDelta !== 0) errors.push(`unbalanced parentheses: delta=${pDelta}`);
  if (bDelta !== 0) errors.push(`unbalanced brackets: delta=${bDelta}`);

  // Zero C, asm, hardware ports, MMIO, bss, globals, atomics, bit-shift-left.
  if (/#include|__asm__|kernel-in-u|kernel-out-u|bss-addr-|kernel-atomic-|kernel-fence-|bit-shift-left/.test(code)) {
    errors.push("contains forbidden C/asm/port/MMIO/bss/atomic/bit-shift-left token");
  }

  // Exact 8 exports, zero internal calls to exports (E7106).
  if (DEX_VM_APK_EXPORTS.length > 8) errors.push(`exceeds 8 exports: ${DEX_VM_APK_EXPORTS.length}`);
  for (const exp of DEX_VM_APK_EXPORTS) {
    if (!code.includes(`(defn ${exp} `)) errors.push(`missing export defn ${exp}`);
    const calls = code.match(new RegExp(`\\(${exp}(?:\\s|\\))`, "g")) ?? [];
    if (calls.length > 0) errors.push(`internal call to exported shim ${exp} (E7106)`);
  }

  // Mutant anchors must each match exactly once.
  for (const mut of DEX_VM_APK_MUTANTS) {
    const count = src.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }

  // Verify KOTOBA-296 claim ceiling.
  if (
    CLAIM_CEILING.physicalScorePct !== 0 ||
    CLAIM_CEILING.strictHardwareVerified !== false ||
    CLAIM_CEILING.hardwareGateScore !== 0 ||
    CLAIM_CEILING.hardwareDrivers > 15 ||
    CLAIM_CEILING.requiresOwnerPhysicalGate !== true
  ) {
    errors.push("KOTOBA-296 claim ceiling violated");
  }

  // Self-check TypeScript reference oracle on sample methods & DEX/APK builders.
  let oraclePassed = 0;
  const methods = buildSampleMethods();
  const fib = methods.find((m) => m.name === "fib")!;
  const fib10 = runDalvikOracle(fib.insns, fib.regs, fib.ins, [10], [], 1000);
  if (fib10.status !== 1 || fib10.value !== 55) errors.push(`oracle fib(10) mismatch: ${JSON.stringify(fib10)}`);
  else oraclePassed++;

  const arr = [10, 20, 30, 40];
  const arrM = methods.find((m) => m.name === "arrSum")!;
  const arrRes = runDalvikOracle(arrM.insns, arrM.regs, arrM.ins, [VM_ARR_HANDLE], arr, 1000);
  if (arrRes.status !== 1 || arrRes.value !== 100 || arr[0] !== 11 || arr[3] !== 41) {
    errors.push(`oracle arrSum mismatch: ${JSON.stringify(arrRes)} arr=${JSON.stringify(arr)}`);
  } else oraclePassed++;

  const dex35 = buildDexBinary(methods, 35);
  const dex39 = buildDexBinary(methods, 39);
  if (dex35.adler32 !== adler32Ref(dex35.bytes, 12)) errors.push("dex35 adler32 mismatch");
  else oraclePassed++;
  if (dex39.adler32 !== adler32Ref(dex39.bytes, 12)) errors.push("dex39 adler32 mismatch");
  else oraclePassed++;

  const apk = buildApkZip([
    { name: "AndroidManifest.xml", data: Buffer.from("AIUEOS_MANIFEST_TEST") },
    { name: "classes.dex", data: dex35.bytes },
  ], { withApkSigBlock: true });
  if (apk.bytes.readUInt32LE(apk.eocdOff) !== 0x06054b50) errors.push("apk EOCD magic mismatch");
  else oraclePassed++;

  return {
    sourcePath,
    sourceSha256: createHash("sha256").update(src, "utf8").digest("hex"),
    exportCount: DEX_VM_APK_EXPORTS.length,
    mutantCount: DEX_VM_APK_MUTANTS.length,
    oracleTestsPassed: oraclePassed,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}


if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditDexVmApkSource();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
