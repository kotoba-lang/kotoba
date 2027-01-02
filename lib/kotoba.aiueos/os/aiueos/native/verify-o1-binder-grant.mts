#!/usr/bin/env node
/**
 * KOTOBA-1049 (parent KOTOBA-1045, Track 3 ipc/hal/security - M2 Wave 2):
 * Pure TypeScript verifier, independent reference model, Dual-ISA ELF64 ET_REL
 * validator (x86_64-aiueos-kernel-v1 & aarch64-aiueos-kernel-v1), live
 * multi-process Binder RPC scenario driver, fail-closed negative control suite,
 * and live targeted mutant-kill harness for o1_binder_grant_engine.kotoba.
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly
 * committed to the repository.
 *
 * KOTOBA-296 claim ceiling: physicalScorePct=0, strictHardwareVerified=false,
 * hardwareGateScore=0, hardwareDrivers<=15, requiresOwnerPhysicalGate=true.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ARENA_BYTES = 4096;
export const ARENA_MAGIC = 0x424e444752414e54n; // "BNDGRANT"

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
  "o1_bg_init",
  "o1_bg_grant_ctl",
  "o1_bg_service",
  "o1_bg_parcel_check",
  "o1_bg_tx",
  "o1_bg_ashmem",
  "o1_bg_shm_rw",
  "o1_bg_query",
] as const;

export const CLAIM_CEILING = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const PINNED_AMU_COMMIT = "4ca9a625ac38b53ef312ce60d9d8c11c724257a6";

export interface MutantSpec {
  readonly name: string;
  readonly target: string;
  readonly replacement: string;
}

export const BINDER_GRANT_MUTANTS: readonly MutantSpec[] = [
  {
    name: "allow-default-grant",
    target:
      "(= (bit-and allowed op-mask) op-mask)\n              (set-audit sr sn 1)\n            :else\n              (set-audit sr sn -221)",
    replacement:
      "(= (bit-and allowed op-mask) op-mask)\n              (set-audit sr sn 1)\n            :else\n              (set-audit sr sn 1)",
  },
  {
    name: "drop-epoch-check",
    target:
      "(or (= (bit-and pflags 2) 2)\n                (= req-ep 0)\n                (not (= req-ep cur-ep))\n                (not (= pepoch cur-ep)))\n              (set-audit sr sn -224)",
    replacement: "(= (bit-and pflags 2) 2)\n              (set-audit sr sn -224)",
  },
  {
    name: "allow-unseal-ashmem",
    target:
      "(and (not (= (bit-and seals 8) 0)) (not (= (bit-and a1 2) 0))) -217",
    replacement:
      "(and (not (= (bit-and seals 8) 0)) (not (= (bit-and a1 2) 0)) false) -217",
  },
  {
    name: "drop-handle-owner-check",
    target:
      "(if (and (= (kernel-load-u32-4k sr sn b) hpid)\n                 (= (kernel-load-u32-4k sr sn (+ b 4)) lhdl))",
    replacement: "(if (= (kernel-load-u32-4k sr sn (+ b 4)) lhdl)",
  },
  {
    name: "drop-offset-bounds",
    target: "(< (- data-sz obj-off) 24) -202",
    replacement: "(< (- data-sz obj-off) 0) -202",
  },
  {
    name: "drop-refcount-underflow",
    target:
      "(if (<= rc 0)\n                -206\n                (let [nr (- rc 1)\n                      w (kernel-store-u32-4k sr sn (+ ab 16) (lo32 nr))]\n                  nr))",
    replacement:
      "(let [nr (- rc 1)\n                      w (kernel-store-u32-4k sr sn (+ ab 16) (lo32 nr))]\n                  nr)",
  },
  {
    name: "drop-align-check",
    target: "(or (< obj-off 0) (not (= (bit-and obj-off 3) 0))) -202",
    replacement: "(< obj-off 0) -202",
  },
  {
    name: "drop-fd-grant-check",
    target:
      "(= (bit-and tflags 16) 0) -213\n              (= (bit-and (kernel-load-u64-4k sr sn (+ (proc-off sslot) 16)) 16) 0) -213",
    replacement: "false -213\n              false -213",
  },
];

export const GAD_VERIFICATION_DIGESTS = {
  amuRevision: "4ca9a625ac38b53ef312ce60d9d8c11c724257a6",
  amuSha256: "52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62",
  sourceSha256: "4e10039cb01462733a93c0be43c681da6088157cfd3d2b3e0110628807384993",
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

// ---------------------------------------------------------------------------
// Wire parcel builder (real 64-bit binder_transaction_data + flat_binder_object)
// ---------------------------------------------------------------------------

export interface FlatObjSpec {
  readonly type: number;
  readonly flags?: number;
  readonly objId: bigint;
  readonly cookie?: bigint;
  readonly relOffset?: number;
}

export function buildBinderParcel(opts: {
  targetHandle: bigint;
  cookie?: bigint;
  code: number;
  flags?: number;
  senderPid: number;
  senderEuid?: number;
  dataSize?: number;
  offsetsSize?: number;
  dataOffset?: number;
  offsetsOffset?: number;
  objects?: readonly FlatObjSpec[];
  extraPayloadWord0?: bigint;
  truncateBytes?: number;
}): Uint8Array {
  const objs = opts.objects ?? [];
  const dataOff = opts.dataOffset ?? 64;
  const minDataSize = objs.length > 0 ? objs.length * 24 : opts.extraPayloadWord0 !== undefined ? 8 : 0;
  const dataSize = opts.dataSize ?? minDataSize;
  const offsetsOff = opts.offsetsOffset ?? Math.ceil((dataOff + dataSize) / 8) * 8;
  const offsetsSize = opts.offsetsSize ?? objs.length * 8;
  const totalLen = Math.max(64, dataOff + dataSize, offsetsOff + offsetsSize);
  const buf = new Uint8Array(totalLen);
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
    if (offsetsOff + i * 8 + 8 <= buf.length) {
      dv.setBigUint64(offsetsOff + i * 8, BigInt(rel), true);
    }
    const abs = dataOff + rel;
    if (abs >= 0 && rel >= 0 && rel + 24 <= dataSize && abs + 24 <= buf.length) {
      dv.setUint32(abs + 0, o.type >>> 0, true);
      dv.setUint32(abs + 4, (o.flags ?? 0) >>> 0, true);
      dv.setBigUint64(abs + 8, BigInt.asUintN(64, o.objId), true);
      dv.setBigUint64(abs + 16, BigInt.asUintN(64, o.cookie ?? 0n), true);
    }
  }

  return opts.truncateBytes !== undefined ? buf.subarray(0, opts.truncateBytes) : buf;
}

// ---------------------------------------------------------------------------
// Independent TypeScript reference model matching o1_binder_grant_engine.kotoba
// ---------------------------------------------------------------------------

const MAX_USER_ID = 0x0000ffffffffffffn;
const u32 = (x: bigint): bigint => BigInt.asUintN(32, x);
const u64 = (x: bigint): bigint => BigInt.asUintN(64, x);
const b8 = (x: bigint, s: bigint): number => Number((u64(x) >> s) & 0xffn);
const ptrSmuggled = (v: bigint): boolean => v < 0n || v > MAX_USER_ID;

export class BinderGrantRefModel {
  readonly arena = new Uint8Array(ARENA_BYTES);
  private readonly dv = new DataView(this.arena.buffer);

  private r32(off: number): bigint {
    return BigInt(this.dv.getUint32(off, true));
  }
  private w32(off: number, v: bigint): void {
    this.dv.setUint32(off, Number(u32(v)), true);
  }
  private r64(off: number): bigint {
    return this.dv.getBigInt64(off, true);
  }
  private w64(off: number, v: bigint): void {
    this.dv.setBigInt64(off, BigInt.asIntN(64, v), true);
  }
  private bump64(off: number): bigint {
    const v = this.r64(off);
    this.w64(off, v + 1n);
    return v;
  }
  private setAudit(code: bigint): bigint {
    this.w64(80, code);
    this.bump64(code > 0n ? 64 : 72);
    return code;
  }
  private procOff = (s: number) => 128 + s * 32;
  private nodeOff = (n: number) => 384 + n * 32;
  private hdlOff = (i: number) => 640 + i * 32;
  private txOff = (q: number) => 1152 + q * 64;
  private ashOff = (r: number) => 1664 + r * 64;
  private polOff = (i: number) => 2176 + i * 32;

  private findProc(pid: bigint): number {
    for (let s = 0; s < 8; s++) if (this.r32(this.procOff(s)) === u32(pid)) return s;
    return -204;
  }
  private findHdl(pid: bigint, lhdl: bigint): number {
    for (let i = 0; i < 16; i++) {
      const b = this.hdlOff(i);
      if (this.r32(b) === u32(pid) && this.r32(b + 4) === u32(lhdl)) return i;
    }
    return -203;
  }
  private findTx(tid: bigint): number {
    for (let q = 0; q < 8; q++) {
      const b = this.txOff(q);
      if (this.r32(b + 4) > 0n && this.r32(b) === u32(tid)) return q;
    }
    return -203;
  }
  private initOk(): boolean {
    return this.r64(0) === ARENA_MAGIC && this.r64(8) === 1n;
  }

  init(initialEpoch: bigint): bigint {
    if (initialEpoch < 1n) return -951n;
    this.arena.fill(0);
    this.w64(0, ARENA_MAGIC);
    this.w64(8, 1n);
    this.w64(16, initialEpoch);
    this.w64(24, 1n);
    this.w64(32, 1n);
    this.w64(88, 1n);
    return initialEpoch;
  }

  private grant5Way(targetInfo: bigint, reqInfo: bigint): bigint {
    const cpid = BigInt(b8(targetInfo, 0n));
    const tdom = b8(targetInfo, 8n);
    const dc = b8(targetInfo, 16n);
    const reqEp = (u64(targetInfo) >> 24n) & 0xffffffffn;
    const opMask = u32(reqInfo);
    const svcCap = (u64(reqInfo) >> 32n) & 0xffffffffn;
    const pslot = this.findProc(cpid);
    const curEp = this.r64(16);
    if (pslot < 0) return this.setAudit(-221n);
    if (tdom === 0 || tdom === 255 || dc === 0 || dc === 255 || opMask === 0n || svcCap === 0n) {
      return this.setAudit(-220n);
    }
    if (tdom < 1 || tdom > 6 || dc < 1 || dc > 5) return this.setAudit(-223n);
    const pb = this.procOff(pslot);
    const cdom = Number(this.r32(pb + 4));
    const pflags = this.r32(pb + 12);
    const pcap = this.r64(pb + 16);
    const pepoch = this.r32(pb + 24);
    let allowed = 0n;
    let never = 0n;
    for (let i = 0; i < 16; i++) {
      const b = this.polOff(i);
      if (this.r32(b + 12) !== 1n) continue;
      const rcd = Number(this.r32(b));
      const rtd = Number(this.r32(b + 4));
      const rdc = Number(this.r32(b + 8));
      if (rtd === tdom && rdc === dc) {
        if (rcd === cdom) allowed |= this.r64(b + 16);
        if (rcd === 0 || rcd === cdom) never |= this.r64(b + 24);
      }
    }
    if ((pflags & 1n) === 0n || cdom < 1 || cdom > 6) return this.setAudit(-221n);
    if ((pflags & 2n) === 2n || reqEp === 0n || reqEp !== curEp || pepoch !== curEp) {
      return this.setAudit(-224n);
    }
    if ((pcap & svcCap) !== svcCap) return this.setAudit(-222n);
    if ((opMask & never) !== 0n || (opMask & 64n) !== 0n) return this.setAudit(-225n);
    if ((allowed & opMask) === opMask) return this.setAudit(1n);
    return this.setAudit(-221n);
  }

  grantCtl(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const cd = b8(a0, 0n);
      const td = b8(a0, 8n);
      const dc = b8(a0, 16n);
      const act = b8(a0, 24n);
      if (cd < 0 || cd > 6 || td < 1 || td > 6 || dc < 1 || dc > 5 || act !== 1) return -223n;
      for (let i = 0; i < 16; i++) {
        const b = this.polOff(i);
        if (this.r32(b + 12) === 0n) {
          this.w32(b, BigInt(cd));
          this.w32(b + 4, BigInt(td));
          this.w32(b + 8, BigInt(dc));
          this.w32(b + 12, 1n);
          this.w64(b + 16, u32(a1));
          this.w64(b + 24, (u64(a1) >> 32n) & 0xffffffffn);
          return BigInt(i);
        }
      }
      return -952n;
    }
    if (op === 2) {
      const pid = BigInt(b8(a0, 0n));
      const dom = BigInt(b8(a0, 8n));
      const uid = (u64(a0) >> 16n) & 0xffffffffn;
      if (pid < 1n || pid > 255n || dom < 1n || dom > 6n || a1 < 0n) return -951n;
      if (this.findProc(pid) >= 0) return -952n;
      for (let s = 0; s < 8; s++) {
        const b = this.procOff(s);
        if (this.r32(b) === 0n) {
          this.w32(b, pid);
          this.w32(b + 4, dom);
          this.w32(b + 8, uid);
          this.w32(b + 12, 1n);
          this.w64(b + 16, a1);
          this.w32(b + 24, u32(this.r64(16)));
          this.w32(b + 28, 0n);
          return BigInt(s);
        }
      }
      return -952n;
    }
    if (op === 3) {
      const s = this.findProc(a0);
      if (s < 0) return -204n;
      const b = this.procOff(s);
      this.w32(b + 12, this.r32(b + 12) | 2n);
      return 1n;
    }
    if (op === 4) {
      const nxt = this.r64(16) + 1n;
      this.w64(16, nxt);
      return nxt;
    }
    if (op === 5) {
      const s = this.findProc(a0);
      if (s < 0) return -204n;
      const b = this.procOff(s);
      if ((this.r32(b + 12) & 2n) !== 0n) return -224n;
      const ep = u32(this.r64(16));
      this.w64(b + 16, a1);
      this.w32(b + 24, ep);
      return ep;
    }
    if (op === 6) return this.grant5Way(a0, a1);
    if (op === 7) {
      const s = this.findProc(a0);
      if (s < 0) return -204n;
      this.w32(this.procOff(s) + 12, 2n);
      let cnt = 0n;
      for (let nid = 1; nid < 8; nid++) {
        const nb = this.nodeOff(nid);
        if (this.r32(nb) === u32(a0) && this.r32(nb + 4) === 1n) {
          this.w32(nb + 4, 0n);
          for (let idx = 0; idx < 16; idx++) {
            const hb = this.hdlOff(idx);
            const lhdl = this.r32(hb + 4);
            const rnid = this.r32(hb + 8);
            const flg = this.r32(hb + 20);
            if (lhdl > 0n && rnid === BigInt(nid) && (flg & 1n) === 1n && (flg & 2n) === 0n) {
              this.w32(hb + 20, flg | 2n);
              const hs = this.findProc(this.r32(hb));
              if (hs >= 0) {
                const pb = this.procOff(hs);
                this.w32(pb + 28, this.r32(pb + 28) + 1n);
                this.bump64(96);
                cnt += 1n;
              }
            }
          }
        }
      }
      return cnt;
    }
    return -951n;
  }

  private hdlAcquire(pid: bigint, lhdl: bigint): bigint {
    const idx = this.findHdl(pid, lhdl);
    if (idx < 0) return -203n;
    const b = this.hdlOff(idx);
    const rc = this.r32(b + 12);
    if (rc >= 65535n) return -206n;
    this.w32(b + 12, rc + 1n);
    return rc + 1n;
  }

  private hdlRelease(pid: bigint, lhdl: bigint): bigint {
    const idx = this.findHdl(pid, lhdl);
    if (idx < 0) return -203n;
    const b = this.hdlOff(idx);
    const rc = this.r32(b + 12);
    if (rc <= 0n) return -206n;
    const nrc = rc - 1n;
    this.w32(b + 12, nrc);
    if (nrc === 0n) {
      const nb = this.nodeOff(Number(this.r32(b + 8)));
      const sc = this.r32(nb + 24);
      if (sc > 0n) this.w32(nb + 24, sc - 1n);
      this.arena.fill(0, b, b + 32);
    }
    return nrc;
  }

  private hdlDeadDone(pid: bigint, lhdl: bigint): bigint {
    const idx = this.findHdl(pid, lhdl);
    const ps = this.findProc(pid);
    if (idx < 0) return -203n;
    if (ps < 0) return -204n;
    const b = this.hdlOff(idx);
    const flg = this.r32(b + 20);
    if ((flg & 2n) === 0n || (flg & 4n) !== 0n) return -208n;
    this.w32(b + 20, flg | 4n);
    const pb = this.procOff(ps);
    const pend = this.r32(pb + 28);
    const np = pend > 0n ? pend - 1n : 0n;
    this.w32(pb + 28, np);
    return np;
  }

  service(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const opid = BigInt(b8(a0, 0n));
      const tag = (u64(a0) >> 8n) & 0xffffn;
      const dc = BigInt(b8(a0, 24n));
      const ps = this.findProc(opid);
      if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
      if (tag < 1n || dc < 1n || dc > 5n || a1 <= 0n) return -951n;
      for (let n = 1; n < 8; n++) {
        const nb = this.nodeOff(n);
        if (this.r32(nb) > 0n && this.r32(nb + 4) === 1n && this.r32(nb + 8) === tag) return -952n;
      }
      for (let n = 1; n < 8; n++) {
        const nb = this.nodeOff(n);
        if (this.r32(nb) === 0n) {
          const gen = this.bump64(88);
          this.w32(nb, opid);
          this.w32(nb + 4, 1n);
          this.w32(nb + 8, tag);
          this.w32(nb + 12, dc);
          this.w64(nb + 16, a1);
          this.w32(nb + 24, 0n);
          this.w32(nb + 28, gen);
          return BigInt(n);
        }
      }
      return -952n;
    }
    if (op === 2) {
      const cpid = BigInt(b8(a0, 0n));
      const tag = (u64(a0) >> 8n) & 0xffffn;
      if (this.findProc(cpid) < 0) return -204n;
      let nid = -203;
      for (let n = 1; n < 8; n++) {
        const nb = this.nodeOff(n);
        if (this.r32(nb) > 0n && this.r32(nb + 4) === 1n && this.r32(nb + 8) === tag) {
          nid = n;
          break;
        }
      }
      if (nid < 0) return -203n;
      for (let i = 0; i < 16; i++) {
        const hb = this.hdlOff(i);
        if (this.r32(hb + 4) === 0n) {
          const lhdl = this.bump64(32);
          const gen = this.bump64(88);
          this.w32(hb, cpid);
          this.w32(hb + 4, lhdl);
          this.w32(hb + 8, BigInt(nid));
          this.w32(hb + 12, 1n);
          this.w32(hb + 16, gen);
          this.w32(hb + 20, 0n);
          this.w64(hb + 24, a1);
          const nb = this.nodeOff(nid);
          this.w32(nb + 24, this.r32(nb + 24) + 1n);
          return u32(lhdl);
        }
      }
      return -952n;
    }
    if (op === 3) return this.hdlAcquire(a0, a1);
    if (op === 4) return this.hdlRelease(a0, a1);
    if (op === 5) {
      const idx = this.findHdl(a0, a1);
      if (idx < 0) return -203n;
      const hb = this.hdlOff(idx);
      this.w32(hb + 20, this.r32(hb + 20) | 1n);
      return 1n;
    }
    if (op === 6) return this.hdlDeadDone(a0, a1);
    return -951n;
  }

  private validateParcel(parcel: Uint8Array): bigint {
    if (parcel.length < 64 || parcel.length > 4096) return -201n;
    const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
    const tgt = dv.getBigInt64(0, true);
    const ck = dv.getBigInt64(8, true);
    const flags = dv.getUint32(20, true);
    const dsize = dv.getBigInt64(32, true);
    const osize = dv.getBigInt64(40, true);
    const doff = dv.getBigInt64(48, true);
    const ooff = dv.getBigInt64(56, true);
    if (ptrSmuggled(tgt) || ptrSmuggled(ck)) return -205n;
    if ((flags & 238) !== 0) return -201n;
    if (dsize < 0n || osize < 0n || doff < 64n || ooff < 64n) return -202n;
    if ((dsize & 3n) !== 0n || (osize & 7n) !== 0n || (doff & 3n) !== 0n || (ooff & 7n) !== 0n) {
      return -202n;
    }
    const plen = BigInt(parcel.length);
    if (doff > plen || dsize > plen - doff || ooff > plen || osize > plen - ooff) return -202n;
    if (dsize > 0n && osize > 0n && doff < ooff + osize && ooff < doff + dsize) return -202n;
    if (osize > 512n) return -202n;
    const cnt = Number(osize / 8n);
    let prevEnd = 0n;
    for (let i = 0; i < cnt; i++) {
      const objOff = dv.getBigInt64(Number(ooff) + i * 8, true);
      if (objOff < 0n || (objOff & 3n) !== 0n || objOff > dsize || dsize - objOff < 24n || objOff < prevEnd) {
        return -202n;
      }
      const abs = Number(doff + objOff);
      const tp = dv.getUint32(abs, true);
      const oid = dv.getBigInt64(abs + 8, true);
      const ock = dv.getBigInt64(abs + 16, true);
      if (ptrSmuggled(oid) || ptrSmuggled(ock)) return -205n;
      if (tp === BINDER_TYPE_BINDER) {
        // ok
      } else if (tp === BINDER_TYPE_HANDLE || tp === BINDER_TYPE_FD) {
        if (ock !== 0n) return -205n;
      } else {
        return -203n;
      }
      prevEnd = objOff + 24n;
    }
    return BigInt(cnt);
  }

  parcelCheck(parcel: Uint8Array, mode: number): bigint {
    if (!this.initOk()) return -951n;
    let res: bigint;
    if (mode === 0) res = this.validateParcel(parcel);
    else if (mode === 1) {
      res = this.validateParcel(parcel);
      if (res >= 0n) {
        const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
        dv.setUint32(20, dv.getUint32(20, true) & 17, true);
        const doff = Number(dv.getBigInt64(48, true));
        const ooff = Number(dv.getBigInt64(56, true));
        for (let i = 0; i < Number(res); i++) {
          const objOff = Number(dv.getBigInt64(ooff + i * 8, true));
          const abs = doff + objOff;
          const tp = dv.getUint32(abs, true);
          dv.setUint32(abs + 4, dv.getUint32(abs + 4, true) & 511, true);
          if (tp !== BINDER_TYPE_BINDER) dv.setBigUint64(abs + 16, 0n, true);
        }
      }
    } else res = -951n;
    this.bump64(res < 0n ? 112 : 104);
    return res;
  }

  tx(cmd: number, parcel: Uint8Array): bigint {
    if (!this.initOk()) return -951n;
    if (cmd === BC_TRANSACTION) {
      const pv = this.validateParcel(parcel);
      if (pv < 0n) {
        this.bump64(112);
        return pv;
      }
      this.bump64(104);
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const lhdl = dv.getBigInt64(0, true);
      const code = dv.getUint32(16, true);
      const flags = dv.getUint32(20, true);
      const spid = BigInt(dv.getUint32(24, true));
      const dsize = dv.getBigInt64(32, true);
      const osize = dv.getBigInt64(40, true);
      const doff = Number(dv.getBigInt64(48, true));
      const ooff = Number(dv.getBigInt64(56, true));
      const sslot = this.findProc(spid);
      const hidx = this.findHdl(spid, lhdl);
      if (sslot < 0) return -204n;
      if (hidx < 0) return -203n;
      if ((flags & 1) === 0 && this.r64(40) >= 4n) return -207n;
      const nid = Number(this.r32(this.hdlOff(hidx) + 8));
      const nb = this.nodeOff(nid);
      if (this.r32(nb + 4) !== 1n) return -203n;
      const tpid = this.r32(nb);
      const tslot = this.findProc(tpid);
      if (tslot < 0) return -204n;
      const tdom = this.r32(this.procOff(tslot) + 4);
      const dc = this.r32(nb + 12);
      const rcap = this.r64(nb + 16);
      const sep = this.r32(this.procOff(sslot) + 24);
      const opBit = [0, 1, 2, 4, 8, 16, 32, 64][code] ?? 0;
      const tinfo = spid | (tdom << 8n) | (dc << 16n) | (sep << 24n);
      const rinfo = BigInt(opBit) | (rcap << 32n);
      const gchk = this.grant5Way(tinfo, rinfo);
      if (gchk < 0n) return gchk;
      let lastFd = 0n;
      const cnt = Number(osize / 8n);
      for (let i = 0; i < cnt; i++) {
        const objOff = Number(dv.getBigInt64(ooff + i * 8, true));
        const abs = doff + objOff;
        if (dv.getUint32(abs, true) === BINDER_TYPE_FD) {
          if ((flags & 16) === 0) return -213n;
          if ((this.r64(this.procOff(sslot) + 16) & 16n) === 0n) return -213n;
          const rid = Number(dv.getBigInt64(abs + 8, true));
          if (rid < 1 || rid > 7) return -214n;
          const ab = this.ashOff(rid);
          const ast = this.r32(ab + 4);
          const acl = this.r64(ab + 32);
          const rc = this.r32(ab + 16);
          if (ast === 0n) return -214n;
          if (ast === 3n) return -215n;
          if ((acl & (1n << BigInt(sslot))) === 0n) return -213n;
          if (rc >= 65535n) return -206n;
          this.w64(ab + 32, acl | (1n << BigInt(tslot)));
          this.w32(ab + 16, rc + 1n);
          lastFd = BigInt(rid);
        }
      }
      for (let q = 0; q < 8; q++) {
        const tb = this.txOff(q);
        if (this.r32(tb + 4) === 0n) {
          const tid = this.bump64(24);
          const st = (flags & 1) !== 0 ? 3n : 1n;
          const p0 = dsize >= 8n ? dv.getBigInt64(doff, true) : 0n;
          this.w32(tb, tid);
          this.w32(tb + 4, st);
          this.w32(tb + 8, spid);
          this.w32(tb + 12, tpid);
          this.w32(tb + 16, BigInt(nid));
          this.w32(tb + 20, BigInt(flags));
          this.w32(tb + 24, BigInt(code));
          this.w32(tb + 28, lastFd);
          this.w32(tb + 32, sep);
          this.w32(tb + 36, 0n);
          this.w64(tb + 40, dsize);
          this.w64(tb + 48, osize);
          this.w64(tb + 56, p0);
          this.bump64(48);
          if (st === 1n) this.bump64(40);
          return u32(tid);
        }
      }
      return -952n;
    }
    if (cmd === BC_REPLY) {
      const pv = this.validateParcel(parcel);
      if (pv < 0n) {
        this.bump64(112);
        return pv;
      }
      this.bump64(104);
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const tid = dv.getBigInt64(0, true);
      const rcode = BigInt(dv.getUint32(16, true));
      const cpid = BigInt(dv.getUint32(24, true));
      const q = this.findTx(tid);
      if (q < 0) return -208n;
      const tb = this.txOff(q);
      if (this.r32(tb + 4) !== 1n) return -208n;
      if (this.r32(tb + 12) !== cpid) return -204n;
      this.w32(tb + 4, 2n);
      this.w32(tb + 36, rcode);
      const dep = this.r64(40);
      if (dep > 0n) this.w64(40, dep - 1n);
      this.bump64(56);
      return u32(tid);
    }
    if (cmd === BC_ACQUIRE || cmd === BC_RELEASE || cmd === BC_DEAD_BINDER_DONE) {
      if (parcel.length < 8 || parcel.length > 4096) return -201n;
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const pid = BigInt(dv.getUint32(0, true));
      const lhdl = BigInt(dv.getUint32(4, true));
      if (cmd === BC_ACQUIRE) return this.hdlAcquire(pid, lhdl);
      if (cmd === BC_RELEASE) return this.hdlRelease(pid, lhdl);
      return this.hdlDeadDone(pid, lhdl);
    }
    return -209n;
  }

  ashmem(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const opid = BigInt(b8(a0, 0n));
      const prot = BigInt(b8(a0, 8n));
      const isDma = BigInt(b8(a0, 16n));
      const ps = this.findProc(opid);
      if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
      if ((this.r32(this.procOff(ps) + 12) & 2n) !== 0n) return -224n;
      if ((this.r64(this.procOff(ps) + 16) & 8n) === 0n) return -213n;
      if (isDma === 1n && (this.r64(this.procOff(ps) + 16) & 32n) === 0n) return -213n;
      if (a1 <= 0n || a1 > 67108864n || (a1 & 4095n) !== 0n) return -210n;
      if (prot < 0n || prot > 7n || (prot & 6n) === 6n) return -212n;
      if (isDma !== 0n && isDma !== 1n) return -951n;
      for (let rid = 1; rid < 8; rid++) {
        const ab = this.ashOff(rid);
        if (this.r32(ab + 4) === 0n) {
          const gen = this.bump64(88);
          this.w32(ab, opid);
          this.w32(ab + 4, 1n);
          this.w32(ab + 8, prot);
          this.w32(ab + 12, 0n);
          this.w32(ab + 16, 1n);
          this.w32(ab + 20, 1n);
          this.w64(ab + 24, a1);
          this.w64(ab + 32, 1n << BigInt(ps));
          this.w32(ab + 40, isDma);
          this.w32(ab + 44, gen);
          this.w64(ab + 48, 0n);
          this.w64(ab + 56, 0n);
          return BigInt(rid);
        }
      }
      return -952n;
    }
    const pid = BigInt(b8(a0, 0n));
    const rid = b8(a0, 8n);
    const ps = this.findProc(pid);
    if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
    if (rid < 1 || rid > 7 || this.r32(this.ashOff(rid) + 4) === 0n) return -214n;
    const ab = this.ashOff(rid);
    if ((this.r64(ab + 32) & (1n << BigInt(ps))) === 0n) return -213n;
    const opid = this.r32(ab);
    const st = this.r32(ab + 4);
    const prot = this.r32(ab + 8);
    const seals = this.r32(ab + 12);
    const rc = this.r32(ab + 16);
    const pins = this.r32(ab + 20);
    const sz = this.r64(ab + 24);
    if (op === 2) {
      if (st === 3n) return -215n;
      if (opid !== pid) return -213n;
      if ((seals & 1n) !== 0n) return -217n;
      if (a1 < 1n || a1 > 15n) return -951n;
      const ns = seals | a1;
      const np = (ns & 8n) !== 0n ? prot & 5n : prot;
      this.w32(ab + 12, ns);
      this.w32(ab + 8, np);
      return ns;
    }
    if (op === 3) {
      if (st === 3n) return -215n;
      if (opid !== pid) return -213n;
      if (a1 < 0n || a1 > 7n || (a1 & 6n) === 6n) return -212n;
      if ((seals & 8n) !== 0n && (a1 & 2n) !== 0n) return -217n;
      this.w32(ab + 8, a1);
      return a1;
    }
    if (op === 4) {
      if (st === 3n) return -215n;
      if (pins >= 65535n) return -206n;
      this.w32(ab + 20, pins + 1n);
      this.w32(ab + 4, 1n);
      return pins + 1n;
    }
    if (op === 5) {
      if (st === 3n) return -215n;
      if (pins <= 0n) return -214n;
      const np = pins - 1n;
      this.w32(ab + 20, np);
      this.w32(ab + 4, np === 0n ? 2n : 1n);
      return np;
    }
    if (op === 6) {
      if (st === 3n) return -215n;
      if (st === 1n || pins > 0n) return -216n;
      this.w64(ab + 48, 0n);
      this.w64(ab + 56, 0n);
      this.w32(ab + 4, 3n);
      return 3n;
    }
    if (op === 7) {
      const rprot = BigInt(b8(a0, 16n));
      if (st === 3n) return -215n;
      if (this.r32(this.procOff(ps) + 24) !== u32(this.r64(16))) return -224n;
      if (a1 <= 0n || a1 > sz || (a1 & 4095n) !== 0n) return -210n;
      if (rprot < 0n || rprot > 7n || (rprot & 6n) === 6n) return -212n;
      if ((rprot & 2n) !== 0n && (seals & 8n) !== 0n) return -217n;
      if ((rprot & prot) !== rprot) return -212n;
      return 1n;
    }
    if (op === 8) {
      if (rc <= 0n) return -206n;
      this.w32(ab + 16, rc - 1n);
      return rc - 1n;
    }
    return -951n;
  }

  shmRw(ridPid: bigint, opWord: number, val: bigint): bigint {
    if (!this.initOk()) return -951n;
    const rid = b8(ridPid, 0n);
    const pid = BigInt(b8(ridPid, 8n));
    const ps = this.findProc(pid);
    if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
    if (opWord >= 2 && opWord <= 3 && this.r32(this.procOff(ps) + 24) !== u32(this.r64(16))) {
      return -224n;
    }
    if (rid < 1 || rid > 7) return -214n;
    const ab = this.ashOff(rid);
    const st = this.r32(ab + 4);
    const prot = this.r32(ab + 8);
    const seals = this.r32(ab + 12);
    const acl = this.r64(ab + 32);
    if (st === 0n) return -214n;
    if (st === 3n) return -215n;
    if ((acl & (1n << BigInt(ps))) === 0n) return -213n;
    if (opWord === 0 || opWord === 1) {
      if ((prot & 1n) === 0n) return -212n;
      return this.r64(ab + (opWord === 0 ? 48 : 56));
    }
    if (opWord === 2 || opWord === 3) {
      if ((prot & 2n) === 0n || (seals & 8n) !== 0n) return -217n;
      this.w64(ab + (opWord === 2 ? 48 : 56), val);
      return val;
    }
    return -214n;
  }

  query(kind: number, arg: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (kind === 0) return this.r64(16);
    if (kind === 1) return this.r64(48);
    if (kind === 2) return this.r64(56);
    if (kind === 3) return this.r64(64);
    if (kind === 4) return this.r64(72);
    if (kind === 5) return this.r64(80);
    if (kind === 6) return this.r64(40);
    if (kind === 7) return this.r64(96);
    if (kind === 8) return this.r64(104);
    if (kind === 9) return this.r64(112);
    if (kind >= 10 && kind <= 15) {
      const rid = Number(arg);
      if (rid < 1 || rid > 7) return -214n;
      const ab = this.ashOff(rid);
      if (kind === 10) return this.r32(ab + 4);
      if (kind === 11) return this.r32(ab + 12);
      if (kind === 12) return this.r32(ab + 8);
      if (kind === 13) return this.r32(ab + 16);
      if (kind === 14) return this.r32(ab + 20);
      return this.r64(ab + 32);
    }
    if (kind >= 16 && kind <= 18) {
      const q = this.findTx(arg);
      if (q < 0) return kind === 18 ? BigInt(BR_FAILED_REPLY) : -203n;
      const tb = this.txOff(q);
      const st = this.r32(tb + 4);
      if (kind === 16) return st;
      if (kind === 17) return this.r32(tb + 28);
      if (st === 1n) return BigInt(BR_TRANSACTION);
      if (st === 2n) return BigInt(BR_REPLY);
      return BigInt(BR_FAILED_REPLY);
    }
    if (kind === 19 || kind === 20) {
      const pid = BigInt(b8(arg, 0n));
      const lhdl = (u64(arg) >> 8n) & 0xffffffffn;
      const idx = this.findHdl(pid, lhdl);
      if (idx < 0) return -203n;
      return this.r32(this.hdlOff(idx) + (kind === 19 ? 12 : 20));
    }
    if (kind === 21) {
      const s = this.findProc(arg);
      return s < 0 ? -204n : this.r32(this.procOff(s) + 28);
    }
    return -951n;
  }
}

// ---------------------------------------------------------------------------
// Reference model live scenario + negative control suite
// ---------------------------------------------------------------------------

export interface ReferenceSuiteReport {
  readonly liveRpcChecks: number;
  readonly negativeControls: readonly string[];
  readonly errors: string[];
}

export function runReferenceSuite(): ReferenceSuiteReport {
  const m = new BinderGrantRefModel();
  const errors: string[] = [];
  const negs: string[] = [];
  let checks = 0;
  const eq = (label: string, got: bigint, exp: bigint) => {
    checks++;
    if (got !== exp) errors.push(`${label}: got=${got} expected=${exp}`);
  };
  const neg = (name: string, got: bigint, exp: bigint) => {
    negs.push(name);
    eq(`neg:${name}`, got, exp);
  };

  const pPol = (cd: number, td: number, dc: number, act = 1) =>
    BigInt(cd | (td << 8) | (dc << 16) | (act << 24));
  const pOp = (allow: number, never: number) => BigInt(allow) | (BigInt(never) << 32n);
  const pProc = (pid: number, dom: number, uid: number) =>
    BigInt(pid) | (BigInt(dom) << 8n) | (BigInt(uid) << 16n);
  const p5 = (pid: number, td: number, dc: number, ep: number) =>
    BigInt(pid) | (BigInt(td) << 8n) | (BigInt(dc) << 16n) | (BigInt(ep) << 24n);
  const pReq = (op: number, cap: number) => BigInt(op) | (BigInt(cap) << 32n);
  const pAsh = (pid: number, rid: number, prot = 0) => BigInt(pid | (rid << 8) | (prot << 16));

  // 1. Init + policy + 3 procs + service + handle + acquire + death link
  eq("init", m.init(1n), 1n);
  eq("pol-sys", m.grantCtl(1, pPol(5, 5, 1), pOp(0x0f, 0x40)), 0n);
  eq("pol-app", m.grantCtl(1, pPol(1, 5, 1), pOp(0x07, 0x40)), 1n);
  eq("pol-iso", m.grantCtl(1, pPol(2, 5, 1), pOp(0x01, 0x7e)), 2n);
  eq("reg-sys", m.grantCtl(2, pProc(10, 5, 1000), 0x3fn), 0n);
  eq("reg-app", m.grantCtl(2, pProc(20, 1, 10001), 0x1fn), 1n);
  eq("reg-iso", m.grantCtl(2, pProc(30, 2, 90001), 0x01n), 2n);
  eq("svc-reg", m.service(1, BigInt(10 | (0x100 << 8) | (1 << 24)), 1n), 1n);
  const hApp = m.service(2, BigInt(20 | (0x100 << 8)), 7n);
  eq("hdl-app", hApp, 1n);
  eq("hdl-link", m.service(5, 20n, hApp), 1n);
  eq("hdl-acq", m.tx(BC_ACQUIRE, u32PairParcel(20, Number(hApp))), 2n);

  // 2. Ashmem alloc + write + Binder wire parcel (BINDER/HANDLE/FD) + round-trip
  const rid = m.ashmem(1, pAsh(20, 3, 0), 4096n);
  eq("ash-alloc", rid, 1n);
  eq("ash-write", m.shmRw(BigInt(1 | (20 << 8)), 2, 0x1122334455667788n), 0x1122334455667788n);

  const wire3 = buildBinderParcel({
    targetHandle: hApp,
    code: 1,
    flags: TF_ACCEPT_FDS,
    senderPid: 20,
    objects: [
      { type: BINDER_TYPE_BINDER, objId: 0x1001n, cookie: 0xabcd1234n },
      { type: BINDER_TYPE_HANDLE, objId: 1n, cookie: 0n },
      { type: BINDER_TYPE_FD, objId: rid, cookie: 0n },
    ],
  });
  eq("parcel-dec", m.parcelCheck(wire3, 0), 3n);
  eq("parcel-enc", m.parcelCheck(wire3, 1), 3n);

  // 3. BC_TRANSACTION with FD transfer -> BR_TRANSACTION + peer read
  const tx1 = m.tx(BC_TRANSACTION, wire3);
  eq("tx1-id", tx1, 1n);
  eq("tx1-br", m.query(18, tx1), BigInt(BR_TRANSACTION));
  eq("tx1-fd", m.query(17, tx1), 1n);
  eq("ash-rc-after-fd", m.query(13, rid), 2n);
  eq("ash-peer-read", m.shmRw(BigInt(1 | (10 << 8)), 0, 0n), 0x1122334455667788n);

  // 4. Monotonic seal (SEAL_WRITE clears PROT_WRITE permanently)
  eq("ash-seal", m.ashmem(2, pAsh(20, Number(rid)), BigInt(SEAL_WRITE)), BigInt(SEAL_WRITE));
  eq("ash-seals", m.query(11, rid), BigInt(SEAL_WRITE));
  eq("ash-prot-ro", m.query(12, rid), BigInt(PROT_READ));
  neg("post-seal-write-reenable", m.ashmem(3, pAsh(20, Number(rid)), BigInt(PROT_READ | PROT_WRITE)), -217n);
  neg("post-seal-shm-write", m.shmRw(BigInt(1 | (20 << 8)), 2, 0xdeadn), -217n);
  neg("post-seal-map-rw", m.ashmem(7, pAsh(20, Number(rid), PROT_READ | PROT_WRITE), 4096n), -217n);
  eq("post-seal-peer-read", m.shmRw(BigInt(1 | (10 << 8)), 0, 0n), 0x1122334455667788n);

  // 5. BC_REPLY -> BR_REPLY
  const rep1 = buildBinderParcel({ targetHandle: tx1, code: 0, senderPid: 10 });
  eq("tx1-reply", m.tx(BC_REPLY, rep1), tx1);
  eq("tx1-br-reply", m.query(18, tx1), BigInt(BR_REPLY));
  eq("tx-depth-zero", m.query(6, 0n), 0n);

  // 6. Fail-closed negative controls (all >= 10)
  const forged = buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 30 });
  neg("forged-handle", m.tx(BC_TRANSACTION, forged), -203n);

  const unaligned = buildBinderParcel({
    targetHandle: hApp,
    code: 1,
    senderPid: 20,
    dataSize: 32,
    objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 2 }],
  });
  neg("unaligned-parcel-offset", m.parcelCheck(unaligned, 0), -202n);

  const oob = buildBinderParcel({
    targetHandle: hApp,
    code: 1,
    senderPid: 20,
    dataSize: 32,
    objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 16 }],
  });
  neg("oob-parcel-offset", m.parcelCheck(oob, 0), -202n);

  const fboOverflow = buildBinderParcel({
    targetHandle: hApp,
    code: 1,
    senderPid: 20,
    dataSize: 20,
    offsetsSize: 8,
    objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 0 }],
  });
  neg("flat-binder-object-overflow", m.parcelCheck(fboOverflow, 0), -202n);

  neg("transaction-data-truncation", m.parcelCheck(buildBinderParcel({ targetHandle: 1n, code: 1, senderPid: 20, truncateBytes: 48 }), 0), -201n);
  neg("unknown-command", m.tx(0xdeadbeef, rep1), -209n);
  neg("pointer-smuggling-cookie", m.parcelCheck(buildBinderParcel({ targetHandle: 1n, code: 1, senderPid: 20, objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, cookie: 0x55n }] }), 0), -205n);
  neg("pointer-smuggling-kernel-ptr", m.parcelCheck(buildBinderParcel({ targetHandle: 0xffff800000001000n, code: 1, senderPid: 20 }), 0), -205n);
  neg("cross-sandbox-fd-no-flag", m.tx(BC_TRANSACTION, buildBinderParcel({ targetHandle: hApp, code: 1, flags: 0, senderPid: 20, objects: [{ type: BINDER_TYPE_FD, objId: rid }] })), -213n);

  // 5-way intersection missing-bit checks
  neg("missing-bit-domain", m.grantCtl(6, p5(30, 5, 1, 1), pReq(2, 1)), -225n);
  neg("missing-bit-cap", m.grantCtl(6, p5(30, 5, 1, 1), pReq(1, 16)), -222n);
  neg("missing-bit-op-never", m.grantCtl(6, p5(20, 5, 1, 1), pReq(64, 1)), -225n);
  neg("missing-bit-class", m.grantCtl(6, p5(20, 5, 9, 1), pReq(1, 1)), -223n);
  neg("missing-bit-policy-default-deny", m.grantCtl(6, p5(20, 4, 1, 1), pReq(1, 1)), -221n);

  // Refcount underflow (ashmem rc 2 -> 1 -> 0 -> -206)
  eq("ash-drop-1", m.ashmem(8, pAsh(20, Number(rid)), 0n), 1n);
  eq("ash-drop-2", m.ashmem(8, pAsh(20, Number(rid)), 0n), 0n);
  neg("refcount-underflow", m.ashmem(8, pAsh(20, Number(rid)), 0n), -206n);

  // Epoch bump -> instant fail-closed denial
  eq("epoch-bump", m.grantCtl(4, 0n, 0n), 2n);
  neg("revoked-grant-epoch", m.tx(BC_TRANSACTION, buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 20 })), -224n);
  eq("epoch-refresh", m.grantCtl(5, 20n, 0x1fn), 2n);

  // Death notify + BC_DEAD_BINDER_DONE + BC_RELEASE
  eq("kill-srv", m.grantCtl(7, 10n, 0n), 1n);
  eq("death-pend", m.query(21, 20n), 1n);
  eq("dead-done", m.tx(BC_DEAD_BINDER_DONE, u32PairParcel(20, Number(hApp))), 0n);
  eq("hdl-rel-1", m.tx(BC_RELEASE, u32PairParcel(20, Number(hApp))), 1n);
  eq("hdl-rel-2", m.tx(BC_RELEASE, u32PairParcel(20, Number(hApp))), 0n);

  return { liveRpcChecks: checks, negativeControls: negs, errors };
}

function u32PairParcel(a: number, b: number): Uint8Array {
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, a >>> 0, true);
  dv.setUint32(4, b >>> 0, true);
  return buf;
}

// ---------------------------------------------------------------------------
// AArch64 ELF64 ET_REL validator (AIUEOS_A64_OBJECT_OK)
// ---------------------------------------------------------------------------

export function validateAarch64Object(objBytes: Uint8Array, exports: readonly string[]): string {
  if (objBytes.length < 64) throw new Error("aarch64 object truncated");
  if (
    objBytes[0] !== 0x7f || objBytes[1] !== 0x45 || objBytes[2] !== 0x4c || objBytes[3] !== 0x46 ||
    objBytes[4] !== 2 || objBytes[5] !== 1 || objBytes[6] !== 1
  ) {
    throw new Error("not canonical ELF64 little-endian");
  }
  const dv = new DataView(objBytes.buffer, objBytes.byteOffset, objBytes.byteLength);
  const eType = dv.getUint16(16, true);
  const eMachine = dv.getUint16(18, true);
  const ePhnum = dv.getUint16(56, true);
  const eShoff = Number(dv.getBigUint64(40, true));
  const eShentsize = dv.getUint16(58, true);
  const eShnum = dv.getUint16(60, true);
  const eShstrndx = dv.getUint16(62, true);
  if (eType !== 1 || eMachine !== 183 || ePhnum !== 0 || eShentsize !== 64) {
    throw new Error(`bad ELF header type=${eType} machine=${eMachine} phnum=${ePhnum}`);
  }
  if (eShnum === 0 || eShstrndx >= eShnum || eShoff + eShnum * 64 > objBytes.length) {
    throw new Error("invalid section table bounds");
  }
  const shstrOff = Number(dv.getBigUint64(eShoff + eShstrndx * 64 + 24, true));
  const shstrSz = Number(dv.getBigUint64(eShoff + eShstrndx * 64 + 32, true));
  const shstr = objBytes.subarray(shstrOff, shstrOff + shstrSz);
  const readStr = (tbl: Uint8Array, off: number) => {
    let end = off;
    while (end < tbl.length && tbl[end] !== 0) end++;
    return Buffer.from(tbl.subarray(off, end)).toString("ascii");
  };
  let textIdx = -1;
  let textBytes = 0;
  let symIdx = -1;
  let strIdx = -1;
  let relaIdx = -1;
  for (let i = 0; i < eShnum; i++) {
    const base = eShoff + i * 64;
    const name = readStr(shstr, dv.getUint32(base, true));
    const stype = dv.getUint32(base + 4, true);
    const sz = Number(dv.getBigUint64(base + 32, true));
    if (name === ".text") {
      if (stype !== 1) throw new Error(".text not PROGBITS");
      textIdx = i;
      textBytes = sz;
    } else if (name === ".bss" || name === ".high_bss") {
      throw new Error(`unexpected ${name} section in pure-arena engine`);
    } else if (name === ".symtab") symIdx = i;
    else if (name === ".strtab") strIdx = i;
    else if (name === ".rela.text") relaIdx = i;
  }
  if (textIdx < 0 || symIdx < 0 || strIdx < 0) throw new Error("missing required ELF sections");
  const symOff = Number(dv.getBigUint64(eShoff + symIdx * 64 + 24, true));
  const symSz = Number(dv.getBigUint64(eShoff + symIdx * 64 + 32, true));
  const strOff = Number(dv.getBigUint64(eShoff + strIdx * 64 + 24, true));
  const strSz = Number(dv.getBigUint64(eShoff + strIdx * 64 + 32, true));
  const strtab = objBytes.subarray(strOff, strOff + strSz);
  const foundExports = new Set<string>();
  for (let o = 0; o < symSz; o += 24) {
    const nm = readStr(strtab, dv.getUint32(symOff + o, true));
    const info = objBytes[symOff + o + 4]!;
    const shndx = dv.getUint16(symOff + o + 6, true);
    const sz = dv.getBigUint64(symOff + o + 16, true);
    if (shndx === 0 && nm) throw new Error(`unexpected undefined symbol ${nm}`);
    if ((info >> 4) === 1 && (info & 0xf) === 2 && shndx === textIdx && sz > 0n) {
      foundExports.add(nm);
    }
  }
  for (const e of exports) {
    if (!foundExports.has(e)) throw new Error(`missing aarch64 GLOBAL FUNC export ${e}`);
  }
  const relocs = relaIdx >= 0 ? Number(dv.getBigUint64(eShoff + relaIdx * 64 + 32, true)) / 24 : 0;
  return `AIUEOS_A64_OBJECT_OK target=aarch64-aiueos-kernel-v1 exports=${exports.length} text_bytes=${textBytes} bytes=${objBytes.length} relocations=${relocs}`;
}

// ---------------------------------------------------------------------------
// Static source, purity, mutant-anchor & claim-ceiling audit
// ---------------------------------------------------------------------------

export interface StaticAuditReport {
  readonly sourcePath: string;
  readonly sourceSha256: string;
  readonly exportCount: number;
  readonly mutantCount: number;
  readonly referenceSuite: ReferenceSuiteReport;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditBinderGrantSource(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): StaticAuditReport {
  const errors: string[] = [];
  const sourcePath = join(nativeDir, "o1_binder_grant_engine.kotoba");
  const referenceSuite = runReferenceSuite();
  errors.push(...referenceSuite.errors);

  if (!existsSync(sourcePath)) {
    errors.push(`missing required file: ${sourcePath}`);
    return {
      sourcePath,
      sourceSha256: "",
      exportCount: BINDER_GRANT_EXPORTS.length,
      mutantCount: BINDER_GRANT_MUTANTS.length,
      referenceSuite,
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

  // Pure caller-arena logic only: zero C/asm/ports/MMIO/bss/globals/atomics.
  if (/#include|__asm__|kernel-in-u|kernel-out-u|bss-addr-|highbss-addr-|kernel-atomic-|kernel-fence-/.test(code)) {
    errors.push("contains forbidden C/asm/port/MMIO/bss/atomic primitive");
  }
  if (/bit-shift-left/.test(code)) {
    errors.push("contains forbidden bit-shift-left (E2101)");
  }

  // Exact 8 exports.
  if (BINDER_GRANT_EXPORTS.length !== 8) {
    errors.push(`expected 8 exports, got ${BINDER_GRANT_EXPORTS.length}`);
  }
  for (const exp of BINDER_GRANT_EXPORTS) {
    if (!code.includes(`(defn ${exp} `)) errors.push(`missing export defn ${exp}`);
  }

  // Every defn/defn- must have <= 5 parameters (AAPCS64 + Dual-ISA safety).
  for (const m of code.matchAll(/\(defn-?\s+([\w-]+)\s+\[([^\]]*)\]/g)) {
    const fnName = m[1]!;
    const params = (m[2]!.match(/:i64|:bool/g) ?? []).length;
    if (params > 5) errors.push(`function ${fnName} has ${params} params (max 5)`);
  }

  // Paired extent + kernel-subregion guards on caller buffers.
  const subregionCount = (code.match(/kernel-subregion/g) ?? []).length;
  if (subregionCount < 12) errors.push(`expected >=12 kernel-subregion narrowings, got ${subregionCount}`);

  // Every mutant target must match exactly once.
  for (const mut of BINDER_GRANT_MUTANTS) {
    const count = src.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }

  // KOTOBA-296 / JUN-1841 claim ceiling.
  if (
    CLAIM_CEILING.physicalScorePct !== 0 ||
    CLAIM_CEILING.strictHardwareVerified !== false ||
    CLAIM_CEILING.hardwareGateScore !== 0 ||
    CLAIM_CEILING.hardwareDrivers > 15 ||
    CLAIM_CEILING.requiresOwnerPhysicalGate !== true
  ) {
    errors.push("claim ceiling violated");
  }

  return {
    sourcePath,
    sourceSha256: createHash("sha256").update(src, "utf8").digest("hex"),
    exportCount: BINDER_GRANT_EXPORTS.length,
    mutantCount: BINDER_GRANT_MUTANTS.length,
    referenceSuite,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

// ---------------------------------------------------------------------------
// Live Dual-ISA compile + native C-ABI execution + mutant harness (--live-gad)
// Generates ephemeral C harness ONLY in /tmp/subsys-binder-* and cleans up.
// ---------------------------------------------------------------------------

function buildEphemeralHarnessC(): string {
  return `#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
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
static void chk(const char *name, int64_t got, int64_t exp) {
  checks++;
  if (got != exp) {
    printf("FAIL %s got=%lld exp=%lld\\n", name, (long long)got, (long long)exp);
    fails++;
  }
}

static void mk_u32pair(uint8_t *b, uint32_t x, uint32_t y) {
  memcpy(b, &x, 4); memcpy(b + 4, &y, 4);
}

static void mk_hdr(uint8_t *b, uint64_t tgt, uint64_t ck, uint32_t code, uint32_t flags,
                   uint32_t spid, uint64_t dsz, uint64_t osz, uint64_t doff, uint64_t ooff) {
  memset(b, 0, 64);
  memcpy(b + 0, &tgt, 8); memcpy(b + 8, &ck, 8);
  memcpy(b + 16, &code, 4); memcpy(b + 20, &flags, 4);
  memcpy(b + 24, &spid, 4);
  memcpy(b + 32, &dsz, 8); memcpy(b + 40, &osz, 8);
  memcpy(b + 48, &doff, 8); memcpy(b + 56, &ooff, 8);
}

static void put_fbo(uint8_t *b, size_t off, uint32_t tp, uint32_t fl, uint64_t oid, uint64_t ck) {
  memcpy(b + off + 0, &tp, 4); memcpy(b + off + 4, &fl, 4);
  memcpy(b + off + 8, &oid, 8); memcpy(b + off + 16, &ck, 8);
}

int main(void) {
  uint8_t ar[4096];
  uint8_t pr[512];
  int64_t A = (int64_t)(uintptr_t)ar;
  int64_t P = (int64_t)(uintptr_t)pr;
  int64_t n = 4096;

  chk("init", o1_bg_init(A, n, 1), 1);
  chk("pol-sys", o1_bg_grant_ctl(A, n, 1, 5 | (5 << 8) | (1 << 16) | (1 << 24), 0x0fLL | (0x40LL << 32)), 0);
  chk("pol-app", o1_bg_grant_ctl(A, n, 1, 1 | (5 << 8) | (1 << 16) | (1 << 24), 0x07LL | (0x40LL << 32)), 1);
  chk("pol-iso", o1_bg_grant_ctl(A, n, 1, 2 | (5 << 8) | (1 << 16) | (1 << 24), 0x01LL | (0x7eLL << 32)), 2);
  chk("reg-sys", o1_bg_grant_ctl(A, n, 2, 10LL | (5LL << 8) | (1000LL << 16), 0x3f), 0);
  chk("reg-app", o1_bg_grant_ctl(A, n, 2, 20LL | (1LL << 8) | (10001LL << 16), 0x1f), 1);
  chk("reg-iso", o1_bg_grant_ctl(A, n, 2, 30LL | (2LL << 8) | (90001LL << 16), 0x01), 2);
  chk("svc-reg", o1_bg_service(A, n, 1, 10 | (0x100 << 8) | (1 << 24), 1), 1);
  int64_t hApp = o1_bg_service(A, n, 2, 20 | (0x100 << 8), 7);
  chk("hdl-app", hApp, 1);
  chk("hdl-link", o1_bg_service(A, n, 5, 20, hApp), 1);
  mk_u32pair(pr, 20, (uint32_t)hApp);
  chk("hdl-acq", o1_bg_tx(A, n, 0x40046305, P, 8), 2);

  /* Ashmem alloc + write */
  int64_t rid = o1_bg_ashmem(A, n, 1, 20 | (3 << 8) | (0 << 16), 4096);
  chk("ash-alloc", rid, 1);
  chk("ash-write", o1_bg_shm_rw(A, n, 1 | (20 << 8), 2, 0x1122334455667788LL), 0x1122334455667788LL);

  /* Wire parcel with BINDER_TYPE_BINDER, BINDER_TYPE_HANDLE, BINDER_TYPE_FD */
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0x10, 20, 72, 24, 64, 136);
  put_fbo(pr, 64, 0x73622a85u, 0x1ff, 0x1001, 0xabcd1234ULL);
  put_fbo(pr, 88, 0x73682a85u, 0, 1, 0);
  put_fbo(pr, 112, 0x66642a85u, 0, (uint64_t)rid, 0);
  uint64_t o0 = 0, o1 = 24, o2 = 48;
  memcpy(pr + 136, &o0, 8); memcpy(pr + 144, &o1, 8); memcpy(pr + 152, &o2, 8);
  chk("parcel-dec", o1_bg_parcel_check(A, n, P, 160, 0), 3);
  chk("parcel-enc", o1_bg_parcel_check(A, n, P, 160, 1), 3);

  /* Live BC_TRANSACTION -> BR_TRANSACTION + FD transfer + peer read */
  int64_t tx1 = o1_bg_tx(A, n, 0x40406300, P, 160);
  chk("tx1-id", tx1, 1);
  chk("tx1-br", o1_bg_query(A, n, 18, tx1), 0x80407202LL);
  chk("tx1-fd", o1_bg_query(A, n, 17, tx1), 1);
  chk("ash-rc-fd", o1_bg_query(A, n, 13, rid), 2);
  chk("ash-peer-read", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), 0x1122334455667788LL);

  /* Monotonic seal */
  chk("ash-seal", o1_bg_ashmem(A, n, 2, 20 | (1 << 8), 8), 8);
  chk("ash-seals", o1_bg_query(A, n, 11, rid), 8);
  chk("ash-prot-ro", o1_bg_query(A, n, 12, rid), 1);
  chk("neg-unseal", o1_bg_ashmem(A, n, 3, 20 | (1 << 8), 3), -217);
  chk("neg-post-seal-wr", o1_bg_shm_rw(A, n, 1 | (20 << 8), 2, 0xdead), -217);
  chk("neg-post-seal-map", o1_bg_ashmem(A, n, 7, 20 | (1 << 8) | (3 << 16), 4096), -217);
  chk("post-seal-rd", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), 0x1122334455667788LL);

  /* BC_REPLY -> BR_REPLY */
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)tx1, 0, 0, 0, 10, 0, 0, 64, 64);
  chk("tx1-reply", o1_bg_tx(A, n, 0x40406301, P, 64), tx1);
  chk("tx1-br-reply", o1_bg_query(A, n, 18, tx1), 0x80407203LL);
  chk("tx-depth-0", o1_bg_query(A, n, 6, 0), 0);

  /* Negative controls */
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 30, 0, 0, 64, 64);
  chk("neg-forged-hdl", o1_bg_tx(A, n, 0x40406300, P, 64), -203);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 32, 8, 64, 96);
  o0 = 2; memcpy(pr + 96, &o0, 8);
  chk("neg-unaligned-off", o1_bg_parcel_check(A, n, P, 104, 0), -202);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 32, 8, 64, 96);
  o0 = 16; memcpy(pr + 96, &o0, 8);
  chk("neg-oob-off", o1_bg_parcel_check(A, n, P, 104, 0), -202);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 20, 8, 64, 88);
  o0 = 0; memcpy(pr + 88, &o0, 8);
  chk("neg-fbo-overflow", o1_bg_parcel_check(A, n, P, 96, 0), -202);

  chk("neg-trunc", o1_bg_parcel_check(A, n, P, 48, 0), -201);
  chk("neg-unk-cmd", o1_bg_tx(A, n, 0xdeadbeefu, P, 64), -209);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, 1, 0, 1, 0, 20, 24, 8, 64, 88);
  put_fbo(pr, 64, 0x73682a85u, 0, 1, 0x55);
  o0 = 0; memcpy(pr + 88, &o0, 8);
  chk("neg-ptr-cookie", o1_bg_parcel_check(A, n, P, 96, 0), -205);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, 0xffff800000001000ULL, 0, 1, 0, 20, 0, 0, 64, 64);
  chk("neg-ptr-hdr", o1_bg_parcel_check(A, n, P, 64, 0), -205);

  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 24, 8, 64, 88);
  put_fbo(pr, 64, 0x66642a85u, 0, (uint64_t)rid, 0);
  o0 = 0; memcpy(pr + 88, &o0, 8);
  chk("neg-fd-no-flag", o1_bg_tx(A, n, 0x40406300, P, 96), -213);

  /* 5-way intersection checks */
  chk("neg-5way-dom-never", o1_bg_grant_ctl(A, n, 6, 30LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 2LL | (1LL << 32)), -225);
  chk("neg-5way-cap", o1_bg_grant_ctl(A, n, 6, 30LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 1LL | (16LL << 32)), -222);
  chk("neg-5way-op64", o1_bg_grant_ctl(A, n, 6, 20LL | (5LL << 8) | (1LL << 16) | (1LL << 24), 64LL | (1LL << 32)), -225);
  chk("neg-5way-class", o1_bg_grant_ctl(A, n, 6, 20LL | (5LL << 8) | (9LL << 16) | (1LL << 24), 1LL | (1LL << 32)), -223);
  chk("neg-5way-default", o1_bg_grant_ctl(A, n, 6, 20LL | (4LL << 8) | (1LL << 16) | (1LL << 24), 1LL | (1LL << 32)), -221);

  /* Refcount underflow */
  chk("ash-drop-1", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), 1);
  chk("ash-drop-2", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), 0);
  chk("neg-rc-underflow", o1_bg_ashmem(A, n, 8, 20 | (1 << 8), 0), -206);

  /* Purge pinned refusal -> unpin -> purge -> post-purge refusal */
  chk("neg-purge-pinned", o1_bg_ashmem(A, n, 6, 20 | (1 << 8), 0), -216);
  chk("ash-unpin", o1_bg_ashmem(A, n, 5, 20 | (1 << 8), 0), 0);
  chk("ash-purge", o1_bg_ashmem(A, n, 6, 20 | (1 << 8), 0), 3);
  chk("neg-post-purge-rd", o1_bg_shm_rw(A, n, 1 | (10 << 8), 0, 0), -215);

  /* Epoch bump -> fail-closed -> refresh */
  chk("epoch-bump", o1_bg_grant_ctl(A, n, 4, 0, 0), 2);
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 0, 0, 64, 64);
  chk("neg-stale-epoch", o1_bg_tx(A, n, 0x40406300, P, 64), -224);
  chk("epoch-refresh", o1_bg_grant_ctl(A, n, 5, 20, 0x1f), 2);
  chk("tx2-after-refresh", o1_bg_tx(A, n, 0x40406300, P, 64), 2);

  /* Forged reply & max depth */
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, 2, 0, 0, 0, 20, 0, 0, 64, 64);
  chk("neg-forged-reply", o1_bg_tx(A, n, 0x40406301, P, 64), -204);
  memset(pr, 0, sizeof(pr));
  mk_hdr(pr, (uint64_t)hApp, 0, 1, 0, 20, 0, 0, 64, 64);
  chk("tx3", o1_bg_tx(A, n, 0x40406300, P, 64), 3);
  chk("tx4", o1_bg_tx(A, n, 0x40406300, P, 64), 4);
  chk("tx5", o1_bg_tx(A, n, 0x40406300, P, 64), 5);
  chk("neg-max-depth", o1_bg_tx(A, n, 0x40406300, P, 64), -207);

  /* Death notify + BC_DEAD_BINDER_DONE + BC_RELEASE */
  chk("kill-srv", o1_bg_grant_ctl(A, n, 7, 10, 0), 1);
  chk("death-pend", o1_bg_query(A, n, 21, 20), 1);
  mk_u32pair(pr, 20, (uint32_t)hApp);
  chk("dead-done", o1_bg_tx(A, n, 0x40086310, P, 8), 0);
  chk("hdl-rel-1", o1_bg_tx(A, n, 0x40046306, P, 8), 1);
  chk("hdl-rel-2", o1_bg_tx(A, n, 0x40046306, P, 8), 0);

  printf("HARNESS_SUMMARY checks=%d fails=%d\\n", checks, fails);
  return fails == 0 ? 0 : 1;
}
`;
}

export function runLiveOnGadHost(amuBin: string, nativeDir: string): Record<string, unknown> {
  const work = mkdtempSync(join(tmpdir(), "subsys-binder-live-"));
  const env = {
    PATH: "/usr/bin:/bin",
    KEXE_STACK_BYTES: "8388608",
    KEXE_CAP_RESOURCES_35: work,
  };
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const exportsCsv = BINDER_GRANT_EXPORTS.join(",");
  const srcPath = join(nativeDir, "o1_binder_grant_engine.kotoba");
  const objVerifier = join(nativeDir, "../scripts/verify-kotoba-kernel-object.py");
  try {
    const stagedSrc = join(work, "o1_binder_grant_engine.kotoba");
    copyFileSync(srcPath, stagedSrc);
    const x86Out = join(work, "bg.x86_64.o");
    const a64Out = join(work, "bg.a64.o");
    const x86Comp = spawnSync(
      amuBin,
      ["compile", stagedSrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", x86Out],
      { cwd: work, env, encoding: "utf8", timeout: 120_000 },
    );
    if (x86Comp.status !== 0) throw new Error(`x86_64 compile failed: ${x86Comp.stderr}`);
    const x86Verify = execFileSync("python3", [objVerifier, x86Out, "", exportsCsv], { encoding: "utf8" }).trim();

    const a64Comp = spawnSync(
      amuBin,
      ["compile", stagedSrc, "--target", "aarch64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", a64Out],
      { cwd: work, env, encoding: "utf8", timeout: 120_000 },
    );
    if (a64Comp.status !== 0) throw new Error(`aarch64 compile failed: ${a64Comp.stderr}`);
    const a64Verify = validateAarch64Object(readFileSync(a64Out), BINDER_GRANT_EXPORTS);

    const harnessC = join(work, "harness.c");
    const harnessBin = join(work, "harness");
    writeFileSync(harnessC, buildEphemeralHarnessC(), "utf8");
    execFileSync("gcc", ["-no-pie", "-O2", "-Wall", "-Werror", harnessC, x86Out, "-o", harnessBin], {
      encoding: "utf8",
    });
    const runOut = execFileSync(harnessBin, [], { encoding: "utf8" }).trim();

    // Mutants: compile each mutated .kotoba, link with harness, confirm killed.
    const baseSrc = readFileSync(srcPath, "utf8");
    const killed: string[] = [];
    for (const mut of BINDER_GRANT_MUTANTS) {
      const mSrc = join(work, `mut_${mut.name}.kotoba`);
      const mObj = join(work, `mut_${mut.name}.o`);
      const mBin = join(work, `mut_${mut.name}`);
      const count = baseSrc.split(mut.target).length - 1;
      if (count !== 1) throw new Error(`mutant ${mut.name} matched ${count} times`);
      writeFileSync(mSrc, baseSrc.replace(mut.target, mut.replacement), "utf8");
      const mc = spawnSync(
        amuBin,
        ["compile", mSrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "object", "--fuel", "4194304", "--output", mObj],
        { cwd: work, env, encoding: "utf8", timeout: 120_000 },
      );
      if (mc.status !== 0) {
        killed.push(`${mut.name}:compile-refused`);
        continue;
      }
      execFileSync("gcc", ["-no-pie", "-O2", harnessC, mObj, "-o", mBin], { encoding: "utf8" });
      const mr = spawnSync(mBin, [], { encoding: "utf8", timeout: 30_000 });
      if (mr.status !== 0) {
        killed.push(`${mut.name}:runtime-killed`);
      } else {
        throw new Error(`MUTANT SURVIVED: ${mut.name}`);
      }
    }

    return {
      x86Verify,
      x86Bytes: readFileSync(x86Out).length,
      x86Sha256: sha(x86Out),
      x86Meta: x86Comp.stdout.trim(),
      a64Verify,
      a64Bytes: readFileSync(a64Out).length,
      a64Sha256: sha(a64Out),
      a64Meta: a64Comp.stdout.trim(),
      harnessSummary: runOut,
      mutantsKilledCount: killed.length,
      mutantsKilled: killed,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const nativeDir = dirname(fileURLToPath(import.meta.url));
  const audit = auditBinderGrantSource(nativeDir);
  if (audit.errors.length > 0) {
    process.stdout.write(`${JSON.stringify(audit, null, 2)}\n`);
    process.exit(1);
  }
  const liveIdx = process.argv.indexOf("--live-local");
  if (liveIdx >= 0) {
    const amuBin = process.argv[liveIdx + 1] ?? "";
    if (!amuBin || !existsSync(amuBin)) {
      throw new Error("--live-local requires path to pinned amu-linux-x86_64 binary");
    }
    const live = runLiveOnGadHost(amuBin, nativeDir);
    process.stdout.write(`${JSON.stringify({ audit, live }, null, 2)}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(audit, null, 2)}\n`);
  }
}
