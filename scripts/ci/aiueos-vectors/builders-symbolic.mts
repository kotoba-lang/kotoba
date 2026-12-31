// Independent native vectors for the 8 existing `:off-target :impossible`
// AIUEOS `.edn` contracts whose reproduced x86_64 `.o` objects have zero
// undefined symbols (kotoba-lang/aiueos#406). Reads `:native :export`,
// `:rects`, `:codes`, and `:reasons` directly from each `.edn` contract.
import { createHash } from "node:crypto";
import {
  asMap,
  asNum,
  type ContractSpec,
  type EdnValue,
  hexToBytes,
  kwName,
  mapGet,
  type PreparedVector,
  writeBe,
} from "./edn.mts";

export const SYMBOLIC_CONTRACTS: readonly ContractSpec[] = [
  { contractFile: "broker-admit-v1.edn", objectFile: "broker-admit.o", symbol: "kotoba_aiueos_broker_admit", arity: 2, kind: "single" },
  { contractFile: "ime-commit-v1.edn", objectFile: "ime-romaji.o", symbol: "kotoba_aiueos_ime_commit", arity: 2, kind: "single" },
  { contractFile: "scanout-two-v1.edn", objectFile: "scanout-bind.o", symbol: "kotoba_aiueos_scanout_bind", arity: 2, kind: "single" },
  { contractFile: "session-restore-v1.edn", objectFile: "session-restore.o", symbol: "kotoba_aiueos_session_restore", arity: 1, kind: "single" },
  { contractFile: "wm-hit-v1.edn", objectFile: "wm-hit.o", symbol: "kotoba_aiueos_wm_hit", arity: 4, kind: "single" },
  { contractFile: "ecdsa-p256-sha256-verify-v1.edn", objectFile: "ecdsa-p256.o", symbol: "kotoba_aiueos_ecdsa_p256_sha256_verify", arity: 8, kind: "single" },
  { contractFile: "dhcp-reply-valid-v1.edn", objectFile: "dhcp-reply-valid.o", symbol: "kotoba_aiueos_dhcp_reply_valid", arity: 5, kind: "single" },
  { contractFile: "dhcp-option-u32-v1.edn", objectFile: "dhcp-option-u32.o", symbol: "kotoba_aiueos_dhcp_option_u32", arity: 3, kind: "single" },
];

const rfc1071Sum = (bytes: Uint8Array, start: number, len: number): number => {
  let sum = 0;
  for (let i = 0; i + 1 < len; i += 2) {
    sum += (bytes[start + i] << 8) | bytes[start + i + 1];
  }
  if ((len & 1) === 1) sum += bytes[start + len - 1] << 8;
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return (~sum) & 0xffff;
};

const writeU16Be = (buf: Uint8Array, off: number, val: number): void => {
  buf[off] = (val >>> 8) & 0xff;
  buf[off + 1] = val & 0xff;
};

const DHCP_XID = 0x12345678n;
const DHCP_MAC = new Uint8Array([0x52, 0x54, 0x00, 0x12, 0x34, 0x56]);
const DHCP_MAC_U48 = 0x525400123456n;

const buildDhcpFrame = (opts?: {
  msgType?: number;
  omitMsgType?: boolean;
  omitServerId?: boolean;
  badMask?: boolean;
  badLease?: number;
  badCookie?: boolean;
  badOptLen?: boolean;
  badXid?: boolean;
  badMac?: boolean;
  badOp?: boolean;
  badUdpPort?: boolean;
  badIpChecksum?: boolean;
}): Uint8Array => {
  const frame = new Uint8Array(340);
  // Ethernet header (14 bytes)
  frame.set([0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 0);
  frame.set([0x52, 0x55, 0x0a, 0x00, 0x02, 0x02], 6);
  writeU16Be(frame, 12, 0x0800);
  // IPv4 header (20 bytes at offset 14)
  // Options at 282: 53(3) + 1(6) + 3(6) + 6(6) + 51(6) + 54(6) + END(1) = 34 bytes
  const ipTotal = 20 + 8 + 240 + 34;
  frame[14] = 0x45;
  writeU16Be(frame, 16, ipTotal);
  frame[22] = 64;
  frame[23] = 17; // UDP
  frame.set([10, 0, 2, 2], 26); // src
  frame.set([10, 0, 2, 15], 30); // dst
  const ipCsum = rfc1071Sum(frame, 14, 20);
  writeU16Be(frame, 24, opts?.badIpChecksum ? ipCsum ^ 0x01 : ipCsum);
  // UDP header (8 bytes at offset 34)
  writeU16Be(frame, 34, opts?.badUdpPort ? 9999 : 67);
  writeU16Be(frame, 36, 68);
  writeU16Be(frame, 38, ipTotal - 20);
  writeU16Be(frame, 40, 0); // optional UDP checksum over IPv4
  // BOOTP header (236 bytes at offset 42)
  frame[42] = opts?.badOp ? 1 : 2; // BOOTREPLY = 2
  frame[43] = 1; // Ethernet
  frame[44] = 6; // MAC length
  writeBe(frame, 46, opts?.badXid ? DHCP_XID ^ 1n : DHCP_XID, 4);
  frame.set([10, 0, 2, 15], 58); // yiaddr
  frame.set(opts?.badMac ? [0x00, 0x11, 0x22, 0x33, 0x44, 0x55] : DHCP_MAC, 70);
  // Magic cookie at offset 278 (99.130.83.99)
  frame.set(opts?.badCookie ? [0, 0, 0, 0] : [99, 130, 83, 99], 278);
  // Options at offset 282
  let p = 282;
  if (!opts?.omitMsgType) {
    frame.set([53, 1, opts?.msgType ?? 5], p);
    p += 3;
  }
  // Option 1: subnet mask
  frame.set([1, 4, ...(opts?.badMask ? [255, 255, 255, 255] : [255, 255, 255, 0])], p);
  p += 6;
  // Option 3: router
  frame.set([3, 4, 10, 0, 2, 2], p);
  p += 6;
  // Option 6: DNS
  frame.set([6, 4, 10, 0, 2, 3], p);
  p += 6;
  // Option 51: lease time (86400s)
  const lease = opts?.badLease ?? 86400;
  frame.set([51, 4, (lease >>> 24) & 0xff, (lease >>> 16) & 0xff, (lease >>> 8) & 0xff, lease & 0xff], p);
  p += 6;
  // Option 54: server identifier
  if (!opts?.omitServerId) {
    frame.set([54, 4, 10, 0, 2, 2], p);
    p += 6;
  }
  if (opts?.badOptLen) {
    frame.set([200, 250], p); // runs past frame end
  } else {
    frame[p] = 255; // END
  }
  return frame.subarray(0, 14 + ipTotal);
};

// Official RFC 6979 Appendix A.2.5 (P-256, SHA-256, message="sample")
const RFC6979_UX = "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6";
const RFC6979_UY = "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299";
const RFC6979_R = "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716";
const RFC6979_S = "f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8";
const RFC6979_S_PLUS_1 = "f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda9";

const scalarVec = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

export const prepareSymbolicContract = (
  spec: ContractSpec,
  contract: EdnValue,
): { vectors: PreparedVector[]; declaredReasons: bigint[] } => {
  const exported = mapGet(mapGet(contract, "native"), "export");
  if (exported !== spec.symbol) {
    throw new Error(`${spec.contractFile}: export mismatch (${String(exported)} != ${spec.symbol})`);
  }
  const reasonsMap = mapGet(contract, "reasons");
  const declaredReasons = reasonsMap ? asMap(reasonsMap).entries.map(([k]) => BigInt(String(k))) : [];

  if (spec.contractFile === "broker-admit-v1.edn") {
    return {
      declaredReasons,
      vectors: [
        scalarVec(spec.symbol, "clipboard-granted", [1, 1], 1),
        scalarVec(spec.symbol, "picker-denied-on-clipboard-grant", [2, 1], 0),
        scalarVec(spec.symbol, "empty-grant", [1, 0], 0),
        scalarVec(spec.symbol, "clipboard-denied-on-picker-grant", [1, 2], 0),
        scalarVec(spec.symbol, "picker-granted", [2, 2], 1),
        scalarVec(spec.symbol, "unknown-op", [3, 3], 0),
      ],
    };
  }

  if (spec.contractFile === "ime-commit-v1.edn") {
    return {
      declaredReasons,
      vectors: [
        scalarVec(spec.symbol, "k-then-a-ka", [107, 97], 0x304b),
        scalarVec(spec.symbol, "k-then-i-ki", [107, 105], 0x304d),
        scalarVec(spec.symbol, "a-alone", [97, 0], 0x3042),
        scalarVec(spec.symbol, "latin-refused", [97, 98], 0),
        scalarVec(spec.symbol, "unknown-letter", [120, 0], 0),
      ],
    };
  }

  if (spec.contractFile === "scanout-two-v1.edn") {
    return {
      declaredReasons,
      vectors: [
        scalarVec(spec.symbol, "two-scanouts-bound", [2, 2], 2),
        scalarVec(spec.symbol, "one-resource", [1, 2], 0),
        scalarVec(spec.symbol, "one-scanout", [2, 1], 0),
        scalarVec(spec.symbol, "extra-enabled-still-binds-two", [4, 3], 2),
      ],
    };
  }

  if (spec.contractFile === "session-restore-v1.edn") {
    return {
      declaredReasons,
      vectors: [
        scalarVec(spec.symbol, "empty-session", [0], 0),
        scalarVec(spec.symbol, "front-one", [1], 1),
        scalarVec(spec.symbol, "boot-front-two", [2], 2),
        scalarVec(spec.symbol, "unknown-surface", [3], 0),
        scalarVec(spec.symbol, "negative-surface", [-1], 0),
      ],
    };
  }

  if (spec.contractFile === "wm-hit-v1.edn") {
    const rects = mapGet(contract, "rects");
    const ov = mapGet(rects, "overlap-point");
    const w1 = mapGet(rects, "win1-only");
    const ox = asNum(mapGet(ov, "x")), oy = asNum(mapGet(ov, "y"));
    const wx = asNum(mapGet(w1, "x")), wy = asNum(mapGet(w1, "y"));
    return {
      declaredReasons,
      vectors: [
        scalarVec(spec.symbol, "one-surface", [1, 2, ox, oy], 0),
        scalarVec(spec.symbol, "overlap-front-2", [2, 2, ox, oy], 2),
        scalarVec(spec.symbol, "miss-front-at-win1-only", [2, 2, wx, wy], 1),
        scalarVec(spec.symbol, "raised-front-1", [2, 1, ox, oy], 1),
        scalarVec(spec.symbol, "miss-outside", [2, 2, 10, 10], 0),
        scalarVec(spec.symbol, "negative-coord-vuln-007", [2, 2, -1, oy], 0),
        scalarVec(spec.symbol, "high32-spoofed-vuln-007", [2, 2, (1n << 32n) | BigInt(ox), oy], 0),
      ],
    };
  }

  if (spec.contractFile === "ecdsa-p256-sha256-verify-v1.edn") {
    const digest = new Uint8Array(createHash("sha256").update("sample", "utf8").digest());
    const badDigest = new Uint8Array(digest);
    badDigest[0] ^= 0x01;
    const pub = hexToBytes(RFC6979_UX + RFC6979_UY);
    const sigOk = hexToBytes(RFC6979_R + RFC6979_S);
    const sigBad = hexToBytes(RFC6979_R + RFC6979_S_PLUS_1);
    const makeVec = (name: string, sig: Uint8Array, dg: Uint8Array, wsLen: number, expected: number): PreparedVector => ({
      vectorName: name,
      imageBytes: 64 + 32 + 64 + 2048,
      patches: [
        { offset: 0, bytes: sig },
        { offset: 64, bytes: dg },
        { offset: 96, bytes: pub },
      ],
      steps: [{
        symbol: spec.symbol,
        args: ["@0", "64", "@64", "32", "@96", "64", "@160", String(wsLen)],
        expected: BigInt(expected),
        expectMemory: [],
      }],
    });
    return {
      declaredReasons,
      vectors: [
        makeVec("rfc6979-a-2-5-sha256-sample", sigOk, digest, 2048, 1),
        makeVec("same-with-s-plus-1", sigBad, digest, 2048, 0),
        makeVec("mutated-digest", sigOk, badDigest, 2048, 0),
        makeVec("workspace-below-2048", sigOk, digest, 2047, 0),
      ],
    };
  }

  if (spec.contractFile === "dhcp-reply-valid-v1.edn") {
    const valid = buildDhcpFrame();
    const cases: [string, Uint8Array, number, bigint, bigint, number, number][] = [
      ["admitted-dhcpack", valid, valid.length, DHCP_XID, DHCP_MAC_U48, 5, 0],
      ["reason-1-short-frame", valid, 282, DHCP_XID, DHCP_MAC_U48, 5, 1],
      ["reason-2-bad-ip-checksum", buildDhcpFrame({ badIpChecksum: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 2],
      ["reason-3-bad-udp-port", buildDhcpFrame({ badUdpPort: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 3],
      ["reason-4-not-bootreply", buildDhcpFrame({ badOp: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 4],
      ["reason-5-foreign-xid", buildDhcpFrame({ badXid: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 5],
      ["reason-6-foreign-mac", buildDhcpFrame({ badMac: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 6],
      ["reason-7-no-magic-cookie", buildDhcpFrame({ badCookie: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 7],
      ["reason-8-option-past-end", buildDhcpFrame({ badOptLen: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 8],
      ["reason-9-unexpected-msg-type", buildDhcpFrame({ msgType: 2 }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 9],
      ["reason-10-no-server-id", buildDhcpFrame({ omitServerId: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 10],
      ["reason-11-slash-32-mask", buildDhcpFrame({ badMask: true }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 11],
      ["reason-12-short-lease", buildDhcpFrame({ badLease: 10 }), valid.length, DHCP_XID, DHCP_MAC_U48, 5, 12],
    ];
    return {
      declaredReasons,
      vectors: cases.map(([name, frame, len, xid, mac, typ, exp]) => ({
        vectorName: name,
        imageBytes: frame.length,
        patches: [{ offset: 0, bytes: frame }],
        steps: [{
          symbol: spec.symbol,
          args: ["@0", String(len), String(xid), String(mac), String(typ)],
          expected: BigInt(exp),
          expectMemory: [],
        }],
      })),
    };
  }

  if (spec.contractFile === "dhcp-option-u32-v1.edn") {
    const frame = buildDhcpFrame();
    const codes = mapGet(contract, "codes");
    const expectedByCode: Record<number, number> = {
      1: 0xffffff00,
      3: 0x0a000202,
      6: 0x0a000203,
      51: 86400,
      54: 0x0a000202,
    };
    const vectors: PreparedVector[] = asMap(codes).entries.map(([k, v]) => {
      const code = Number(String(k));
      const exp = expectedByCode[code];
      if (exp === undefined) throw new Error(`dhcp-option-u32: unexpected code ${code}`);
      return {
        vectorName: `code-${code}-${kwName(v) ?? "opt"}`,
        imageBytes: frame.length,
        patches: [{ offset: 0, bytes: frame }],
        steps: [{ symbol: spec.symbol, args: ["@0", String(frame.length), String(code)], expected: BigInt(exp), expectMemory: [] }],
      };
    });
    vectors.push(
      {
        vectorName: "absent-code-42",
        imageBytes: frame.length,
        patches: [{ offset: 0, bytes: frame }],
        steps: [{ symbol: spec.symbol, args: ["@0", String(frame.length), "42"], expected: 0n, expectMemory: [] }],
      },
      {
        vectorName: "short-frame-282",
        imageBytes: frame.length,
        patches: [{ offset: 0, bytes: frame }],
        steps: [{ symbol: spec.symbol, args: ["@0", "282", "1"], expected: 0n, expectMemory: [] }],
      },
    );
    return { declaredReasons, vectors };
  }

  throw new Error(`no symbolic builder for ${spec.contractFile}`);
};
