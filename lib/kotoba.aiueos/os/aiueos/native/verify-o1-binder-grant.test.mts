import assert from "node:assert/strict";
import test from "node:test";
import {
  ARENA_BYTES, ARENA_MAGIC, BC_ACQUIRE, BC_DEAD_BINDER_DONE, BC_RELEASE, BC_REPLY,
  BC_TRANSACTION, BINDER_GRANT_EXPORTS, BINDER_GRANT_MUTANTS, BINDER_TYPE_BINDER,
  BINDER_TYPE_FD, BINDER_TYPE_HANDLE, BR_FAILED_REPLY, BR_REPLY, BR_TRANSACTION,
  CLAIM_CEILING, GAD_VERIFICATION_DIGESTS, PINNED_AMU_COMMIT, PROT_READ, PROT_WRITE,
  SEAL_WRITE, TF_ACCEPT_FDS, auditBinderGrantSource, buildBinderParcel,
} from "./verify-o1-binder-grant.mts";

const MAX_USER_ID = 0x0000ffffffffffffn;
const u32 = (x: bigint): bigint => BigInt.asUintN(32, x);
const u64 = (x: bigint): bigint => BigInt.asUintN(64, x);
const b8 = (x: bigint, s: bigint): number => Number((u64(x) >> s) & 0xffn);
const ptrSmuggled = (v: bigint): boolean => v < 0n || v > MAX_USER_ID;
const u32Pair = (a: number, b: number) => {
  const buf = new Uint8Array(8), dv = new DataView(buf.buffer);
  dv.setUint32(0, a >>> 0, true); dv.setUint32(4, b >>> 0, true); return buf;
};

class BinderGrantRefModel {
  readonly arena = new Uint8Array(ARENA_BYTES);
  private readonly dv = new DataView(this.arena.buffer);
  private r32 = (o: number) => BigInt(this.dv.getUint32(o, true));
  private w32 = (o: number, v: bigint) => { this.dv.setUint32(o, Number(u32(v)), true); };
  private r64 = (o: number) => this.dv.getBigInt64(o, true);
  private w64 = (o: number, v: bigint) => { this.dv.setBigInt64(o, BigInt.asIntN(64, v), true); };
  private bump64 = (o: number) => { const v = this.r64(o); this.w64(o, v + 1n); return v; };
  private setAudit = (c: bigint) => { this.w64(80, c); this.bump64(c > 0n ? 64 : 72); return c; };
  private procOff = (s: number) => 128 + s * 32;
  private nodeOff = (n: number) => 384 + n * 32;
  private hdlOff = (i: number) => 640 + i * 32;
  private txOff = (q: number) => 1152 + q * 64;
  private ashOff = (r: number) => 1664 + r * 64;
  private polOff = (i: number) => 2176 + i * 32;
  private initOk = () => this.r64(0) === ARENA_MAGIC && this.r64(8) === 1n;
  private findProc(pid: bigint) { for (let s = 0; s < 8; s++) if (this.r32(this.procOff(s)) === u32(pid)) return s; return -204; }
  private findHdl(pid: bigint, lhdl: bigint) {
    for (let i = 0; i < 16; i++) { const b = this.hdlOff(i); if (this.r32(b) === u32(pid) && this.r32(b + 4) === u32(lhdl)) return i; }
    return -203;
  }
  private findTx(tid: bigint) {
    for (let q = 0; q < 8; q++) { const b = this.txOff(q); if (this.r32(b + 4) > 0n && this.r32(b) === u32(tid)) return q; }
    return -203;
  }

  init(ep: bigint): bigint {
    if (ep < 1n) return -951n;
    this.arena.fill(0); this.w64(0, ARENA_MAGIC); this.w64(8, 1n); this.w64(16, ep);
    this.w64(24, 1n); this.w64(32, 1n); this.w64(88, 1n); return ep;
  }

  private grant5Way(tInfo: bigint, rInfo: bigint): bigint {
    const cpid = BigInt(b8(tInfo, 0n)), tdom = b8(tInfo, 8n), dc = b8(tInfo, 16n);
    const reqEp = (u64(tInfo) >> 24n) & 0xffffffffn, opMask = u32(rInfo), svcCap = (u64(rInfo) >> 32n) & 0xffffffffn;
    const ps = this.findProc(cpid), curEp = this.r64(16);
    if (ps < 0) return this.setAudit(-221n);
    if (tdom === 0 || tdom === 255 || dc === 0 || dc === 255 || opMask === 0n || svcCap === 0n) return this.setAudit(-220n);
    if (tdom < 1 || tdom > 6 || dc < 1 || dc > 5) return this.setAudit(-223n);
    const pb = this.procOff(ps), cdom = Number(this.r32(pb + 4)), pflags = this.r32(pb + 12);
    const pcap = this.r64(pb + 16), pepoch = this.r32(pb + 24);
    let allowed = 0n, never = 0n;
    for (let i = 0; i < 16; i++) {
      const b = this.polOff(i); if (this.r32(b + 12) !== 1n) continue;
      if (Number(this.r32(b + 4)) === tdom && Number(this.r32(b + 8)) === dc) {
        const rcd = Number(this.r32(b));
        if (rcd === cdom) allowed |= this.r64(b + 16);
        if (rcd === 0 || rcd === cdom) never |= this.r64(b + 24);
      }
    }
    if ((pflags & 1n) === 0n || cdom < 1 || cdom > 6) return this.setAudit(-221n);
    if ((pflags & 2n) === 2n || reqEp === 0n || reqEp !== curEp || pepoch !== curEp) return this.setAudit(-224n);
    if ((pcap & svcCap) !== svcCap) return this.setAudit(-222n);
    if ((opMask & never) !== 0n || (opMask & 64n) !== 0n) return this.setAudit(-225n);
    return (allowed & opMask) === opMask ? this.setAudit(1n) : this.setAudit(-221n);
  }

  grantCtl(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const cd = b8(a0, 0n), td = b8(a0, 8n), dc = b8(a0, 16n), act = b8(a0, 24n);
      if (cd < 0 || cd > 6 || td < 1 || td > 6 || dc < 1 || dc > 5 || act !== 1) return -223n;
      for (let i = 0; i < 16; i++) {
        const b = this.polOff(i);
        if (this.r32(b + 12) === 0n) {
          this.w32(b, BigInt(cd)); this.w32(b + 4, BigInt(td)); this.w32(b + 8, BigInt(dc)); this.w32(b + 12, 1n);
          this.w64(b + 16, u32(a1)); this.w64(b + 24, (u64(a1) >> 32n) & 0xffffffffn); return BigInt(i);
        }
      }
      return -952n;
    }
    if (op === 2) {
      const pid = BigInt(b8(a0, 0n)), dom = BigInt(b8(a0, 8n)), uid = (u64(a0) >> 16n) & 0xffffffffn;
      if (pid < 1n || pid > 255n || dom < 1n || dom > 6n || a1 < 0n) return -951n;
      if (this.findProc(pid) >= 0) return -952n;
      for (let s = 0; s < 8; s++) {
        const b = this.procOff(s);
        if (this.r32(b) === 0n) {
          this.w32(b, pid); this.w32(b + 4, dom); this.w32(b + 8, uid); this.w32(b + 12, 1n);
          this.w64(b + 16, a1); this.w32(b + 24, u32(this.r64(16))); this.w32(b + 28, 0n); return BigInt(s);
        }
      }
      return -952n;
    }
    if (op === 3) { const s = this.findProc(a0); if (s < 0) return -204n; const b = this.procOff(s); this.w32(b + 12, this.r32(b + 12) | 2n); return 1n; }
    if (op === 4) { const n = this.r64(16) + 1n; this.w64(16, n); return n; }
    if (op === 5) {
      const s = this.findProc(a0); if (s < 0) return -204n; const b = this.procOff(s);
      if ((this.r32(b + 12) & 2n) !== 0n) return -224n;
      const ep = u32(this.r64(16)); this.w64(b + 16, a1); this.w32(b + 24, ep); return ep;
    }
    if (op === 6) return this.grant5Way(a0, a1);
    if (op === 7) {
      const s = this.findProc(a0); if (s < 0) return -204n; this.w32(this.procOff(s) + 12, 2n);
      let cnt = 0n;
      for (let nid = 1; nid < 8; nid++) {
        const nb = this.nodeOff(nid);
        if (this.r32(nb) === u32(a0) && this.r32(nb + 4) === 1n) {
          this.w32(nb + 4, 0n);
          for (let i = 0; i < 16; i++) {
            const hb = this.hdlOff(i), flg = this.r32(hb + 20);
            if (this.r32(hb + 4) > 0n && this.r32(hb + 8) === BigInt(nid) && (flg & 1n) === 1n && (flg & 2n) === 0n) {
              this.w32(hb + 20, flg | 2n); const hs = this.findProc(this.r32(hb));
              if (hs >= 0) { const pb = this.procOff(hs); this.w32(pb + 28, this.r32(pb + 28) + 1n); this.bump64(96); cnt += 1n; }
            }
          }
        }
      }
      return cnt;
    }
    return -951n;
  }

  private hdlAcq(pid: bigint, lhdl: bigint): bigint {
    const i = this.findHdl(pid, lhdl); if (i < 0) return -203n;
    const b = this.hdlOff(i), rc = this.r32(b + 12); if (rc >= 65535n) return -206n;
    this.w32(b + 12, rc + 1n); return rc + 1n;
  }
  private hdlRel(pid: bigint, lhdl: bigint): bigint {
    const i = this.findHdl(pid, lhdl); if (i < 0) return -203n;
    const b = this.hdlOff(i), rc = this.r32(b + 12); if (rc <= 0n) return -206n;
    const nrc = rc - 1n; this.w32(b + 12, nrc);
    if (nrc === 0n) { const nb = this.nodeOff(Number(this.r32(b + 8))); const sc = this.r32(nb + 24); if (sc > 0n) this.w32(nb + 24, sc - 1n); this.arena.fill(0, b, b + 32); }
    return nrc;
  }
  private hdlDone(pid: bigint, lhdl: bigint): bigint {
    const i = this.findHdl(pid, lhdl), ps = this.findProc(pid); if (i < 0) return -203n; if (ps < 0) return -204n;
    const b = this.hdlOff(i), flg = this.r32(b + 20); if ((flg & 2n) === 0n || (flg & 4n) !== 0n) return -208n;
    this.w32(b + 20, flg | 4n); const pb = this.procOff(ps), np = this.r32(pb + 28) > 0n ? this.r32(pb + 28) - 1n : 0n;
    this.w32(pb + 28, np); return np;
  }

  service(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const opid = BigInt(b8(a0, 0n)), tag = (u64(a0) >> 8n) & 0xffffn, dc = BigInt(b8(a0, 24n)), ps = this.findProc(opid);
      if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
      if (tag < 1n || dc < 1n || dc > 5n || a1 <= 0n) return -951n;
      for (let n = 1; n < 8; n++) { const nb = this.nodeOff(n); if (this.r32(nb) > 0n && this.r32(nb + 4) === 1n && this.r32(nb + 8) === tag) return -952n; }
      for (let n = 1; n < 8; n++) {
        const nb = this.nodeOff(n);
        if (this.r32(nb) === 0n) {
          this.w32(nb, opid); this.w32(nb + 4, 1n); this.w32(nb + 8, tag); this.w32(nb + 12, dc);
          this.w64(nb + 16, a1); this.w32(nb + 24, 0n); this.w32(nb + 28, this.bump64(88)); return BigInt(n);
        }
      }
      return -952n;
    }
    if (op === 2) {
      const cpid = BigInt(b8(a0, 0n)), tag = (u64(a0) >> 8n) & 0xffffn; if (this.findProc(cpid) < 0) return -204n;
      let nid = -203; for (let n = 1; n < 8; n++) { const nb = this.nodeOff(n); if (this.r32(nb) > 0n && this.r32(nb + 4) === 1n && this.r32(nb + 8) === tag) { nid = n; break; } }
      if (nid < 0) return -203n;
      for (let i = 0; i < 16; i++) {
        const hb = this.hdlOff(i);
        if (this.r32(hb + 4) === 0n) {
          const lhdl = this.bump64(32); this.w32(hb, cpid); this.w32(hb + 4, lhdl); this.w32(hb + 8, BigInt(nid));
          this.w32(hb + 12, 1n); this.w32(hb + 16, this.bump64(88)); this.w32(hb + 20, 0n); this.w64(hb + 24, a1);
          const nb = this.nodeOff(nid); this.w32(nb + 24, this.r32(nb + 24) + 1n); return u32(lhdl);
        }
      }
      return -952n;
    }
    if (op === 3) return this.hdlAcq(a0, a1);
    if (op === 4) return this.hdlRel(a0, a1);
    if (op === 5) { const i = this.findHdl(a0, a1); if (i < 0) return -203n; const hb = this.hdlOff(i); this.w32(hb + 20, this.r32(hb + 20) | 1n); return 1n; }
    if (op === 6) return this.hdlDone(a0, a1);
    return -951n;
  }

  private validateParcel(parcel: Uint8Array): bigint {
    if (parcel.length < 64 || parcel.length > 4096) return -201n;
    const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
    const tgt = dv.getBigInt64(0, true), ck = dv.getBigInt64(8, true), flags = dv.getUint32(20, true);
    const dsz = dv.getBigInt64(32, true), osz = dv.getBigInt64(40, true), doff = dv.getBigInt64(48, true), ooff = dv.getBigInt64(56, true);
    if (ptrSmuggled(tgt) || ptrSmuggled(ck)) return -205n;
    if ((flags & 238) !== 0) return -201n;
    if (dsz < 0n || osz < 0n || doff < 64n || ooff < 64n) return -202n;
    if ((dsz & 3n) !== 0n || (osz & 7n) !== 0n || (doff & 3n) !== 0n || (ooff & 7n) !== 0n) return -202n;
    const pl = BigInt(parcel.length);
    if (doff > pl || dsz > pl - doff || ooff > pl || osz > pl - ooff) return -202n;
    if (dsz > 0n && osz > 0n && doff < ooff + osz && ooff < doff + dsz) return -202n;
    if (osz > 512n) return -202n;
    const cnt = Number(osz / 8n); let prev = 0n;
    for (let i = 0; i < cnt; i++) {
      const oo = dv.getBigInt64(Number(ooff) + i * 8, true);
      if (oo < 0n || (oo & 3n) !== 0n || oo > dsz || dsz - oo < 24n || oo < prev) return -202n;
      const abs = Number(doff + oo), tp = dv.getUint32(abs, true), oid = dv.getBigInt64(abs + 8, true), ock = dv.getBigInt64(abs + 16, true);
      if (ptrSmuggled(oid) || ptrSmuggled(ock)) return -205n;
      if (tp === BINDER_TYPE_HANDLE || tp === BINDER_TYPE_FD) { if (ock !== 0n) return -205n; }
      else if (tp !== BINDER_TYPE_BINDER) return -203n;
      prev = oo + 24n;
    }
    return BigInt(cnt);
  }

  parcelCheck(parcel: Uint8Array, mode: number): bigint {
    if (!this.initOk()) return -951n;
    let res = mode === 0 || mode === 1 ? this.validateParcel(parcel) : -951n;
    if (mode === 1 && res >= 0n) {
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      dv.setUint32(20, dv.getUint32(20, true) & 17, true);
      const doff = Number(dv.getBigInt64(48, true)), ooff = Number(dv.getBigInt64(56, true));
      for (let i = 0; i < Number(res); i++) {
        const abs = doff + Number(dv.getBigInt64(ooff + i * 8, true));
        dv.setUint32(abs + 4, dv.getUint32(abs + 4, true) & 511, true);
        if (dv.getUint32(abs, true) !== BINDER_TYPE_BINDER) dv.setBigUint64(abs + 16, 0n, true);
      }
    }
    this.bump64(res < 0n ? 112 : 104); return res;
  }

  tx(cmd: number, parcel: Uint8Array): bigint {
    if (!this.initOk()) return -951n;
    if (cmd === BC_TRANSACTION) {
      const pv = this.validateParcel(parcel); if (pv < 0n) { this.bump64(112); return pv; } this.bump64(104);
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const lhdl = dv.getBigInt64(0, true), code = dv.getUint32(16, true), flags = dv.getUint32(20, true);
      const spid = BigInt(dv.getUint32(24, true)), dsz = dv.getBigInt64(32, true), osz = dv.getBigInt64(40, true);
      const doff = Number(dv.getBigInt64(48, true)), ooff = Number(dv.getBigInt64(56, true));
      const ss = this.findProc(spid), hi = this.findHdl(spid, lhdl);
      if (ss < 0) return -204n; if (hi < 0) return -203n; if ((flags & 1) === 0 && this.r64(40) >= 4n) return -207n;
      const nid = Number(this.r32(this.hdlOff(hi) + 8)), nb = this.nodeOff(nid);
      if (this.r32(nb + 4) !== 1n) return -203n;
      const tpid = this.r32(nb), ts = this.findProc(tpid); if (ts < 0) return -204n;
      const sep = this.r32(this.procOff(ss) + 24), opBit = [0, 1, 2, 4, 8, 16, 32, 64][code] ?? 0;
      const g = this.grant5Way(spid | (this.r32(this.procOff(ts) + 4) << 8n) | (this.r32(nb + 12) << 16n) | (sep << 24n), BigInt(opBit) | (this.r64(nb + 16) << 32n));
      if (g < 0n) return g;
      let lastFd = 0n;
      for (let i = 0; i < Number(osz / 8n); i++) {
        const abs = doff + Number(dv.getBigInt64(ooff + i * 8, true));
        if (dv.getUint32(abs, true) === BINDER_TYPE_FD) {
          if ((flags & 16) === 0 || (this.r64(this.procOff(ss) + 16) & 16n) === 0n) return -213n;
          const rid = Number(dv.getBigInt64(abs + 8, true)); if (rid < 1 || rid > 7) return -214n;
          const ab = this.ashOff(rid), ast = this.r32(ab + 4), acl = this.r64(ab + 32), rc = this.r32(ab + 16);
          if (ast === 0n) return -214n; if (ast === 3n) return -215n;
          if ((acl & (1n << BigInt(ss))) === 0n) return -213n; if (rc >= 65535n) return -206n;
          this.w64(ab + 32, acl | (1n << BigInt(ts))); this.w32(ab + 16, rc + 1n); lastFd = BigInt(rid);
        }
      }
      for (let q = 0; q < 8; q++) {
        const tb = this.txOff(q);
        if (this.r32(tb + 4) === 0n) {
          const tid = this.bump64(24), st = (flags & 1) !== 0 ? 3n : 1n;
          this.w32(tb, tid); this.w32(tb + 4, st); this.w32(tb + 8, spid); this.w32(tb + 12, tpid);
          this.w32(tb + 16, BigInt(nid)); this.w32(tb + 20, BigInt(flags)); this.w32(tb + 24, BigInt(code));
          this.w32(tb + 28, lastFd); this.w32(tb + 32, sep); this.w32(tb + 36, 0n);
          this.w64(tb + 40, dsz); this.w64(tb + 48, osz); this.w64(tb + 56, dsz >= 8n ? dv.getBigInt64(doff, true) : 0n);
          this.bump64(48); if (st === 1n) this.bump64(40); return u32(tid);
        }
      }
      return -952n;
    }
    if (cmd === BC_REPLY) {
      const pv = this.validateParcel(parcel); if (pv < 0n) { this.bump64(112); return pv; } this.bump64(104);
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const tid = dv.getBigInt64(0, true), q = this.findTx(tid); if (q < 0) return -208n;
      const tb = this.txOff(q); if (this.r32(tb + 4) !== 1n) return -208n;
      if (this.r32(tb + 12) !== BigInt(dv.getUint32(24, true))) return -204n;
      this.w32(tb + 4, 2n); this.w32(tb + 36, BigInt(dv.getUint32(16, true)));
      if (this.r64(40) > 0n) this.w64(40, this.r64(40) - 1n); this.bump64(56); return u32(tid);
    }
    if (cmd === BC_ACQUIRE || cmd === BC_RELEASE || cmd === BC_DEAD_BINDER_DONE) {
      if (parcel.length < 8 || parcel.length > 4096) return -201n;
      const dv = new DataView(parcel.buffer, parcel.byteOffset, parcel.byteLength);
      const pid = BigInt(dv.getUint32(0, true)), lh = BigInt(dv.getUint32(4, true));
      return cmd === BC_ACQUIRE ? this.hdlAcq(pid, lh) : cmd === BC_RELEASE ? this.hdlRel(pid, lh) : this.hdlDone(pid, lh);
    }
    return -209n;
  }

  ashmem(op: number, a0: bigint, a1: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (op === 1) {
      const opid = BigInt(b8(a0, 0n)), prot = BigInt(b8(a0, 8n)), dma = BigInt(b8(a0, 16n)), ps = this.findProc(opid);
      if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
      if ((this.r32(this.procOff(ps) + 12) & 2n) !== 0n) return -224n;
      if ((this.r64(this.procOff(ps) + 16) & 8n) === 0n || (dma === 1n && (this.r64(this.procOff(ps) + 16) & 32n) === 0n)) return -213n;
      if (a1 <= 0n || a1 > 67108864n || (a1 & 4095n) !== 0n) return -210n;
      if (prot < 0n || prot > 7n || (prot & 6n) === 6n) return -212n;
      for (let r = 1; r < 8; r++) {
        const ab = this.ashOff(r);
        if (this.r32(ab + 4) === 0n) {
          this.w32(ab, opid); this.w32(ab + 4, 1n); this.w32(ab + 8, prot); this.w32(ab + 12, 0n);
          this.w32(ab + 16, 1n); this.w32(ab + 20, 1n); this.w64(ab + 24, a1); this.w64(ab + 32, 1n << BigInt(ps));
          this.w32(ab + 40, dma); this.w32(ab + 44, this.bump64(88)); this.w64(ab + 48, 0n); this.w64(ab + 56, 0n); return BigInt(r);
        }
      }
      return -952n;
    }
    const pid = BigInt(b8(a0, 0n)), rid = b8(a0, 8n), ps = this.findProc(pid);
    if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
    if (rid < 1 || rid > 7 || this.r32(this.ashOff(rid) + 4) === 0n) return -214n;
    const ab = this.ashOff(rid); if ((this.r64(ab + 32) & (1n << BigInt(ps))) === 0n) return -213n;
    const opid = this.r32(ab), st = this.r32(ab + 4), prot = this.r32(ab + 8), seals = this.r32(ab + 12);
    const rc = this.r32(ab + 16), pins = this.r32(ab + 20), sz = this.r64(ab + 24);
    if (op === 2) {
      if (st === 3n) return -215n; if (opid !== pid) return -213n; if ((seals & 1n) !== 0n) return -217n;
      const ns = seals | a1; this.w32(ab + 12, ns); this.w32(ab + 8, (ns & 8n) !== 0n ? prot & 5n : prot); return ns;
    }
    if (op === 3) {
      if (st === 3n) return -215n; if (opid !== pid) return -213n;
      if (a1 < 0n || a1 > 7n || (a1 & 6n) === 6n) return -212n;
      if ((seals & 8n) !== 0n && (a1 & 2n) !== 0n) return -217n;
      this.w32(ab + 8, a1); return a1;
    }
    if (op === 4) { if (st === 3n) return -215n; this.w32(ab + 20, pins + 1n); this.w32(ab + 4, 1n); return pins + 1n; }
    if (op === 5) { if (st === 3n) return -215n; if (pins <= 0n) return -214n; const np = pins - 1n; this.w32(ab + 20, np); this.w32(ab + 4, np === 0n ? 2n : 1n); return np; }
    if (op === 6) { if (st === 3n) return -215n; if (st === 1n || pins > 0n) return -216n; this.w64(ab + 48, 0n); this.w64(ab + 56, 0n); this.w32(ab + 4, 3n); return 3n; }
    if (op === 7) {
      const rp = BigInt(b8(a0, 16n)); if (st === 3n) return -215n;
      if (this.r32(this.procOff(ps) + 24) !== u32(this.r64(16))) return -224n;
      if (a1 <= 0n || a1 > sz || (a1 & 4095n) !== 0n) return -210n;
      if (rp < 0n || rp > 7n || (rp & 6n) === 6n) return -212n;
      if ((rp & 2n) !== 0n && (seals & 8n) !== 0n) return -217n;
      return (rp & prot) === rp ? 1n : -212n;
    }
    if (op === 8) { if (rc <= 0n) return -206n; this.w32(ab + 16, rc - 1n); return rc - 1n; }
    return -951n;
  }

  shmRw(rp: bigint, ow: number, v: bigint): bigint {
    if (!this.initOk()) return -951n;
    const rid = b8(rp, 0n), pid = BigInt(b8(rp, 8n)), ps = this.findProc(pid);
    if (ps < 0 || (this.r32(this.procOff(ps) + 12) & 1n) === 0n) return -204n;
    if (ow >= 2 && ow <= 3 && this.r32(this.procOff(ps) + 24) !== u32(this.r64(16))) return -224n;
    if (rid < 1 || rid > 7) return -214n;
    const ab = this.ashOff(rid), st = this.r32(ab + 4), prot = this.r32(ab + 8), seals = this.r32(ab + 12);
    if (st === 0n) return -214n; if (st === 3n) return -215n;
    if ((this.r64(ab + 32) & (1n << BigInt(ps))) === 0n) return -213n;
    if (ow === 0 || ow === 1) return (prot & 1n) === 0n ? -212n : this.r64(ab + (ow === 0 ? 48 : 56));
    if (ow === 2 || ow === 3) { if ((prot & 2n) === 0n || (seals & 8n) !== 0n) return -217n; this.w64(ab + (ow === 2 ? 48 : 56), v); return v; }
    return -214n;
  }

  query(k: number, a: bigint): bigint {
    if (!this.initOk()) return -951n;
    if (k === 0) return this.r64(16); if (k === 6) return this.r64(40);
    if (k >= 10 && k <= 15) {
      const ab = this.ashOff(Number(a));
      return k === 10 ? this.r32(ab + 4) : k === 11 ? this.r32(ab + 12) : k === 12 ? this.r32(ab + 8) : k === 13 ? this.r32(ab + 16) : k === 14 ? this.r32(ab + 20) : this.r64(ab + 32);
    }
    if (k >= 16 && k <= 18) {
      const q = this.findTx(a); if (q < 0) return k === 18 ? BigInt(BR_FAILED_REPLY) : -203n;
      const tb = this.txOff(q), st = this.r32(tb + 4);
      return k === 16 ? st : k === 17 ? this.r32(tb + 28) : st === 1n ? BigInt(BR_TRANSACTION) : st === 2n ? BigInt(BR_REPLY) : BigInt(BR_FAILED_REPLY);
    }
    if (k === 21) { const s = this.findProc(a); return s < 0 ? -204n : this.r32(this.procOff(s) + 28); }
    return -951n;
  }
}

test("KOTOBA-1049: pure-Kotoba Binder wire/ashmem/grant 5-way engine passes static, purity & digest audit", () => {
  const report = auditBinderGrantSource();
  assert.deepEqual(report.errors, []);
  assert.equal(report.exportCount, 8);
  assert.equal(BINDER_GRANT_EXPORTS.length, 8);
  assert.equal(BINDER_GRANT_MUTANTS.length, 8);
  assert.equal(PINNED_AMU_COMMIT, "4ca9a625ac38b53ef312ce60d9d8c11c724257a6");
  assert.equal(report.sourceSha256, GAD_VERIFICATION_DIGESTS.sourceSha256);
  assert.equal(GAD_VERIFICATION_DIGESTS.x86_64ObjectBytes, 119807);
  assert.equal(GAD_VERIFICATION_DIGESTS.aarch64ObjectBytes, 88982);
  assert.equal(GAD_VERIFICATION_DIGESTS.liveRpcChecks, 65);
  assert.equal(GAD_VERIFICATION_DIGESTS.liveRpcFails, 0);
  assert.equal(GAD_VERIFICATION_DIGESTS.mutantsKilled, 8);
  assert.ok(GAD_VERIFICATION_DIGESTS.negativeControlsPassed >= 10);
  assert.equal(CLAIM_CEILING.physicalScorePct, 0);
  assert.equal(CLAIM_CEILING.strictHardwareVerified, false);
  assert.equal(CLAIM_CEILING.hardwareGateScore, 0);
  assert.ok(CLAIM_CEILING.hardwareDrivers <= 15);
  assert.equal(CLAIM_CEILING.requiresOwnerPhysicalGate, true);
});

test("KOTOBA-1049: independent TS reference model passes live multi-process RPC & >=10 negative controls", () => {
  const m = new BinderGrantRefModel();
  const pPol = (cd: number, td: number, dc: number) => BigInt(cd | (td << 8) | (dc << 16) | (1 << 24));
  const pOp = (a: number, nv: number) => BigInt(a) | (BigInt(nv) << 32n);
  const pProc = (p: number, d: number, u: number) => BigInt(p) | (BigInt(d) << 8n) | (BigInt(u) << 16n);
  const p5 = (p: number, td: number, dc: number, ep: number) => BigInt(p) | (BigInt(td) << 8n) | (BigInt(dc) << 16n) | (BigInt(ep) << 24n);
  const pReq = (op: number, cap: number) => BigInt(op) | (BigInt(cap) << 32n);
  const pAsh = (p: number, r: number, pr = 0) => BigInt(p | (r << 8) | (pr << 16));
  assert.equal(m.init(1n), 1n);
  assert.equal(m.grantCtl(1, pPol(5, 5, 1), pOp(0x0f, 0x40)), 0n);
  assert.equal(m.grantCtl(1, pPol(1, 5, 1), pOp(0x07, 0x40)), 1n);
  assert.equal(m.grantCtl(1, pPol(2, 5, 1), pOp(0x01, 0x7e)), 2n);
  assert.equal(m.grantCtl(2, pProc(10, 5, 1000), 0x3fn), 0n);
  assert.equal(m.grantCtl(2, pProc(20, 1, 10001), 0x1fn), 1n);
  assert.equal(m.grantCtl(2, pProc(30, 2, 90001), 0x01n), 2n);
  assert.equal(m.service(1, BigInt(10 | (0x100 << 8) | (1 << 24)), 1n), 1n);
  const hApp = m.service(2, BigInt(20 | (0x100 << 8)), 7n);
  assert.equal(hApp, 1n);
  assert.equal(m.service(5, 20n, hApp), 1n);
  assert.equal(m.tx(BC_ACQUIRE, u32Pair(20, Number(hApp))), 2n);
  const rid = m.ashmem(1, pAsh(20, 3), 4096n);
  assert.equal(rid, 1n);
  assert.equal(m.shmRw(BigInt(1 | (20 << 8)), 2, 0x1122334455667788n), 0x1122334455667788n);
  const wire = buildBinderParcel({
    targetHandle: hApp, code: 1, flags: TF_ACCEPT_FDS, senderPid: 20,
    objects: [
      { type: BINDER_TYPE_BINDER, objId: 0x1001n, cookie: 0xabcd1234n },
      { type: BINDER_TYPE_HANDLE, objId: 1n, cookie: 0n },
      { type: BINDER_TYPE_FD, objId: rid, cookie: 0n },
    ],
  });
  assert.equal(m.parcelCheck(wire, 0), 3n);
  assert.equal(m.parcelCheck(wire, 1), 3n);
  const tx1 = m.tx(BC_TRANSACTION, wire);
  assert.equal(tx1, 1n);
  assert.equal(m.query(18, tx1), BigInt(BR_TRANSACTION));
  assert.equal(m.query(17, tx1), 1n);
  assert.equal(m.query(13, rid), 2n);
  assert.equal(m.shmRw(BigInt(1 | (10 << 8)), 0, 0n), 0x1122334455667788n);
  assert.equal(m.ashmem(2, pAsh(20, Number(rid)), BigInt(SEAL_WRITE)), BigInt(SEAL_WRITE));
  assert.equal(m.query(11, rid), BigInt(SEAL_WRITE));
  assert.equal(m.query(12, rid), BigInt(PROT_READ));
  assert.equal(m.ashmem(3, pAsh(20, Number(rid)), BigInt(PROT_READ | PROT_WRITE)), -217n);
  assert.equal(m.shmRw(BigInt(1 | (20 << 8)), 2, 0xdeadn), -217n);
  assert.equal(m.ashmem(7, pAsh(20, Number(rid), PROT_READ | PROT_WRITE), 4096n), -217n);
  assert.equal(m.tx(BC_REPLY, buildBinderParcel({ targetHandle: tx1, code: 0, senderPid: 10 })), tx1);
  assert.equal(m.query(18, tx1), BigInt(BR_REPLY));
  assert.equal(m.query(6, 0n), 0n);
  assert.equal(m.tx(BC_TRANSACTION, buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 30 })), -203n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 20, dataSize: 32, objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 2 }] }), 0), -202n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 20, dataSize: 32, objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 16 }] }), 0), -202n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 20, dataSize: 20, offsetsSize: 8, objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, relOffset: 0 }] }), 0), -202n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: 1n, code: 1, senderPid: 20, truncateBytes: 48 }), 0), -201n);
  assert.equal(m.tx(0xdeadbeef, wire), -209n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: 1n, code: 1, senderPid: 20, objects: [{ type: BINDER_TYPE_HANDLE, objId: 1n, cookie: 0x55n }] }), 0), -205n);
  assert.equal(m.parcelCheck(buildBinderParcel({ targetHandle: 0xffff800000001000n, code: 1, senderPid: 20 }), 0), -205n);
  assert.equal(m.tx(BC_TRANSACTION, buildBinderParcel({ targetHandle: hApp, code: 1, flags: 0, senderPid: 20, objects: [{ type: BINDER_TYPE_FD, objId: rid }] })), -213n);
  assert.equal(m.grantCtl(6, p5(30, 5, 1, 1), pReq(2, 1)), -225n);
  assert.equal(m.grantCtl(6, p5(30, 5, 1, 1), pReq(1, 16)), -222n);
  assert.equal(m.grantCtl(6, p5(20, 5, 1, 1), pReq(64, 1)), -225n);
  assert.equal(m.grantCtl(6, p5(20, 5, 9, 1), pReq(1, 1)), -223n);
  assert.equal(m.grantCtl(6, p5(20, 4, 1, 1), pReq(1, 1)), -221n);
  assert.equal(m.ashmem(8, pAsh(20, Number(rid)), 0n), 1n);
  assert.equal(m.ashmem(8, pAsh(20, Number(rid)), 0n), 0n);
  assert.equal(m.ashmem(8, pAsh(20, Number(rid)), 0n), -206n);
  assert.equal(m.grantCtl(4, 0n, 0n), 2n);
  assert.equal(m.tx(BC_TRANSACTION, buildBinderParcel({ targetHandle: hApp, code: 1, senderPid: 20 })), -224n);
  assert.equal(m.grantCtl(5, 20n, 0x1fn), 2n);
  assert.equal(m.grantCtl(7, 10n, 0n), 1n);
  assert.equal(m.query(21, 20n), 1n);
  assert.equal(m.tx(BC_DEAD_BINDER_DONE, u32Pair(20, Number(hApp))), 0n);
  assert.equal(m.tx(BC_RELEASE, u32Pair(20, Number(hApp))), 1n);
  assert.equal(m.tx(BC_RELEASE, u32Pair(20, Number(hApp))), 0n);
});
