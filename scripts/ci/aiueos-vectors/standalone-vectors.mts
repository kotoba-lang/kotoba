// Independent RFC / standard algorithmic vectors for 105 standalone reproduced
// AIUEOS kernel `.o` objects (137 exported symbols) that have no `.edn` contract
// file yet (kotoba-lang/aiueos#406).
import { asciiBytes, type ContractSpec, hexToBytes, type PreparedVector } from "./edn.mts";
import { STANDALONE_SUITES_DRIVERS } from "./standalone-vectors-drivers.mts";
import { STANDALONE_SUITES_EXTRA } from "./standalone-vectors-extra.mts";
import { STANDALONE_SUITES_KERNEL } from "./standalone-vectors-kernel.mts";
import { STANDALONE_SUITES_NET } from "./standalone-vectors-net.mts";
import { STANDALONE_SUITES_PARSERS } from "./standalone-vectors-parsers.mts";
import { STANDALONE_SUITES_STORAGE } from "./standalone-vectors-storage.mts";
import { STANDALONE_SUITES_SYS } from "./standalone-vectors-sys.mts";
import { STANDALONE_SUITES_TLS13 } from "./standalone-vectors-tls13.mts";

export type StandaloneSuite = {
  spec: ContractSpec;
  vectors: PreparedVector[];
};

const f32VecBytes = (vals: readonly number[]): Uint8Array => {
  const buf = new ArrayBuffer(vals.length * 4);
  const view = new DataView(buf);
  for (let i = 0; i < vals.length; i++) view.setFloat32(i * 4, vals[i], true);
  return new Uint8Array(buf);
};

const u32LeBytes = (vals: readonly number[]): Uint8Array => {
  const buf = new ArrayBuffer(vals.length * 4);
  const view = new DataView(buf);
  for (let i = 0; i < vals.length; i++) view.setUint32(i * 4, vals[i] >>> 0, true);
  return new Uint8Array(buf);
};

const scalar = (symbol: string, name: string, args: (number | bigint)[], expected: number | bigint): PreparedVector => ({
  vectorName: name,
  imageBytes: 16,
  patches: [],
  steps: [{ symbol, args: args.map(String), expected: BigInt(expected), expectMemory: [] }],
});

const digestA = hexToBytes("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
const flipAt = (src: Uint8Array, idx: number): Uint8Array => {
  const out = new Uint8Array(src);
  out[idx] ^= 0x01;
  return out;
};

// RFC 1071 standard IPv4 header example (zeroed checksum -> 0xb861)
const IP_HDR_OK = hexToBytes("45000073000040004011b861c0a80001c0a800c7");
const IP_HDR_ZERO = hexToBytes("450000730000400040110000c0a80001c0a800c7");

// Valid ACPI table (36 bytes whose byte sum mod 256 == 0)
const makeAcpi = (corrupt: boolean): Uint8Array => {
  const t = new Uint8Array(36);
  t.set(asciiBytes("FACP"), 0);
  t[4] = 36;
  let sum = 0;
  for (let i = 0; i < t.length; i++) sum = (sum + t[i]) & 0xff;
  t[9] = (256 - sum) & 0xff;
  if (corrupt) t[10] ^= 0x01;
  return t;
};

// RFC 7748 Section 6.1 X25519 vectors
const X25519_ALICE_PRIV = hexToBytes("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
const X25519_BASEPOINT = hexToBytes("0900000000000000000000000000000000000000000000000000000000000000");
const X25519_ALICE_PUB = hexToBytes("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
const X25519_BOB_PUB = hexToBytes("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f");
const X25519_SHARED = hexToBytes("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742");
const X25519_ZERO = new Uint8Array(32);

// RFC 6979 Appendix A.2.5 P-256 private scalar -> uncompressed public key
const P256_PRIV = hexToBytes("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721");
const P256_PUB = hexToBytes(
  "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6" +
  "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299",
);

export const STANDALONE_SUITES_CORE: readonly StandaloneSuite[] = [
  {
    // fnv1a.kotoba computes unmasked 64-bit wrapping FNV-1a with the 32-bit FNV offset basis (2166136261) and prime (16777619).
    spec: { contractFile: "standalone:fnv1a", objectFile: "fnv1a.o", symbol: "kotoba_aiueos_fnv1a", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "empty", imageBytes: 16, patches: [], steps: [{ symbol: "kotoba_aiueos_fnv1a", args: ["@0", "0"], expected: 0x811c9dc5n, expectMemory: [] }] },
      { vectorName: "a", imageBytes: 16, patches: [{ offset: 0, bytes: asciiBytes("a") }], steps: [{ symbol: "kotoba_aiueos_fnv1a", args: ["@0", "1"], expected: 0x00811d68e40c292cn, expectMemory: [] }] },
      { vectorName: "foobar", imageBytes: 16, patches: [{ offset: 0, bytes: asciiBytes("foobar") }], steps: [{ symbol: "kotoba_aiueos_fnv1a", args: ["@0", "6"], expected: 0x2998276fbf9cf968n, expectMemory: [] }] },
      { vectorName: "hello", imageBytes: 16, patches: [{ offset: 0, bytes: asciiBytes("hello") }], steps: [{ symbol: "kotoba_aiueos_fnv1a", args: ["@0", "5"], expected: 0x1444f3c04f9f2cabn, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:digest-equal", objectFile: "digest-equal.o", symbol: "kotoba_aiueos_digest_equal", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "equal-32", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: digestA }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "32"], expected: 1n, expectMemory: [] }] },
      { vectorName: "flip-lane-0", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: flipAt(digestA, 0) }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "flip-lane-1", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: flipAt(digestA, 8) }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "flip-lane-2", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: flipAt(digestA, 16) }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "flip-lane-3", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: flipAt(digestA, 31) }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "32"], expected: 0n, expectMemory: [] }] },
      { vectorName: "wrong-length-31", imageBytes: 64, patches: [{ offset: 0, bytes: digestA }, { offset: 32, bytes: digestA }], steps: [{ symbol: "kotoba_aiueos_digest_equal", args: ["@0", "@32", "31"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:bytes-copy", objectFile: "bytes.o", symbol: "kotoba_aiueos_bytes_copy", arity: 4, kind: "single" },
    vectors: [
      { vectorName: "copy-16", imageBytes: 64, patches: [{ offset: 32, bytes: digestA.subarray(0, 16) }], steps: [{ symbol: "kotoba_aiueos_bytes_copy", args: ["@0", "16", "@32", "16"], expected: 0n, expectMemory: [{ label: "dst", offset: 0, bytes: digestA.subarray(0, 16) }] }] },
      { vectorName: "self-copy-noop", imageBytes: 64, patches: [{ offset: 0, bytes: digestA.subarray(0, 16) }], steps: [{ symbol: "kotoba_aiueos_bytes_copy", args: ["@0", "16", "@0", "16"], expected: 0n, expectMemory: [{ label: "dst", offset: 0, bytes: digestA.subarray(0, 16) }] }] },
      { vectorName: "length-mismatch-noop", imageBytes: 64, patches: [{ offset: 32, bytes: digestA.subarray(0, 16) }], steps: [{ symbol: "kotoba_aiueos_bytes_copy", args: ["@0", "8", "@32", "16"], expected: 0n, expectMemory: [{ label: "dst", offset: 0, bytes: new Uint8Array(8) }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:bytes-fill", objectFile: "bytes.o", symbol: "kotoba_aiueos_bytes_fill", arity: 3, kind: "single" },
    vectors: [
      { vectorName: "fill-12-with-0xab", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_bytes_fill", args: ["@0", "12", "171"], expected: 0n, expectMemory: [{ label: "dst", offset: 0, bytes: new Uint8Array(12).fill(0xab) }] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:ipv4-checksum", objectFile: "ipv4-checksum.o", symbol: "kotoba_aiueos_ipv4_checksum", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "rfc1071-valid-header", imageBytes: 32, patches: [{ offset: 0, bytes: IP_HDR_OK }], steps: [{ symbol: "kotoba_aiueos_ipv4_checksum", args: ["@0", "20"], expected: 0n, expectMemory: [] }] },
      { vectorName: "rfc1071-zeroed-checksum", imageBytes: 32, patches: [{ offset: 0, bytes: IP_HDR_ZERO }], steps: [{ symbol: "kotoba_aiueos_ipv4_checksum", args: ["@0", "20"], expected: 0xb861n, expectMemory: [] }] },
      { vectorName: "over-2048-refused", imageBytes: 32, patches: [], steps: [{ symbol: "kotoba_aiueos_ipv4_checksum", args: ["@0", "2049"], expected: 0xffffn, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:acpi-checksum-ok", objectFile: "acpi-checksum-ok.o", symbol: "kotoba_aiueos_acpi_checksum_ok", arity: 2, kind: "single" },
    vectors: [
      { vectorName: "valid-table", imageBytes: 64, patches: [{ offset: 0, bytes: makeAcpi(false) }], steps: [{ symbol: "kotoba_aiueos_acpi_checksum_ok", args: ["@0", "36"], expected: 1n, expectMemory: [] }] },
      { vectorName: "corrupted-byte", imageBytes: 64, patches: [{ offset: 0, bytes: makeAcpi(true) }], steps: [{ symbol: "kotoba_aiueos_acpi_checksum_ok", args: ["@0", "36"], expected: 0n, expectMemory: [] }] },
      { vectorName: "null-table", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_acpi_checksum_ok", args: ["0", "36"], expected: 0n, expectMemory: [] }] },
      { vectorName: "zero-length", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_acpi_checksum_ok", args: ["@0", "0"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:qwen35-row-bytes", objectFile: "qwen35-row-bytes.o", symbol: "kotoba_aiueos_qwen35_row_bytes", arity: 2, kind: "single" },
    vectors: [
      scalar("kotoba_aiueos_qwen35_row_bytes", "f32-16", [0, 16], 64),
      scalar("kotoba_aiueos_qwen35_row_bytes", "q8-0-64", [8, 64], 68),
      scalar("kotoba_aiueos_qwen35_row_bytes", "q4-k-256", [12, 256], 144),
      scalar("kotoba_aiueos_qwen35_row_bytes", "q6-k-256", [14, 256], 210),
      scalar("kotoba_aiueos_qwen35_row_bytes", "q8-0-unaligned-31", [8, 31], 0),
      scalar("kotoba_aiueos_qwen35_row_bytes", "invalid-type-15", [15, 256], 0),
      scalar("kotoba_aiueos_qwen35_row_bytes", "zero-elements", [0, 0], 0),
    ],
  },
  {
    spec: { contractFile: "standalone:qwen35-residual", objectFile: "qwen35-residual.o", symbol: "kotoba_aiueos_qwen35_residual_add", arity: 4, kind: "single" },
    vectors: [
      {
        vectorName: "add-4-f32",
        imageBytes: 64,
        patches: [
          { offset: 0, bytes: f32VecBytes([1.5, -2.25, 0.5, 4.0]) },
          { offset: 32, bytes: f32VecBytes([0.25, 1.0, -0.5, 2.5]) },
        ],
        steps: [{
          symbol: "kotoba_aiueos_qwen35_residual_add",
          args: ["@0", "16", "@32", "16"],
          expected: 1n,
          expectMemory: [{ label: "state", offset: 0, bytes: f32VecBytes([1.75, -1.25, 0.0, 6.5]) }],
        }],
      },
      scalar("kotoba_aiueos_qwen35_residual_add", "null-state", [0, 16, 16, 16], 0),
      { vectorName: "length-mismatch", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_qwen35_residual_add", args: ["@0", "16", "@32", "8"], expected: 0n, expectMemory: [] }] },
      { vectorName: "misaligned-length", imageBytes: 64, patches: [], steps: [{ symbol: "kotoba_aiueos_qwen35_residual_add", args: ["@0", "12", "@32", "12"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:qwen35-select", objectFile: "qwen35-select.o", symbol: "kotoba_aiueos_qwen35_select", arity: 4, kind: "single" },
    vectors: [
      {
        vectorName: "top2-with-tie-keeps-earlier",
        imageBytes: 96,
        patches: [{ offset: 0, bytes: f32VecBytes([-1.0, 3.5, 2.0, 3.5, 0.0, -5.0]) }],
        steps: [{
          symbol: "kotoba_aiueos_qwen35_select",
          args: ["@0", "24", "@64", "24"],
          expected: 1n,
          expectMemory: [{
            label: "top2",
            offset: 64,
            bytes: new Uint8Array([...u32LeBytes([1, 3]), ...f32VecBytes([3.5, 3.5])]),
          }],
        }],
      },
      { vectorName: "bad-state-len", imageBytes: 96, patches: [], steps: [{ symbol: "kotoba_aiueos_qwen35_select", args: ["@0", "24", "@64", "20"], expected: 0n, expectMemory: [] }] },
      { vectorName: "null-logits", imageBytes: 96, patches: [], steps: [{ symbol: "kotoba_aiueos_qwen35_select", args: ["0", "24", "@64", "24"], expected: 0n, expectMemory: [] }] },
    ],
  },
  {
    spec: { contractFile: "standalone:x25519", objectFile: "x25519.o", symbol: "kotoba_aiueos_x25519", arity: 8, kind: "single" },
    vectors: [
      {
        vectorName: "rfc7748-alice-pubkey",
        imageBytes: 1024,
        patches: [{ offset: 0, bytes: X25519_ALICE_PRIV }, { offset: 32, bytes: X25519_BASEPOINT }],
        steps: [{ symbol: "kotoba_aiueos_x25519", args: ["@0", "32", "@32", "32", "@64", "32", "@128", "646"], expected: 1n, expectMemory: [{ label: "pub", offset: 64, bytes: X25519_ALICE_PUB }] }],
      },
      {
        vectorName: "rfc7748-shared-secret",
        imageBytes: 1024,
        patches: [{ offset: 0, bytes: X25519_ALICE_PRIV }, { offset: 32, bytes: X25519_BOB_PUB }],
        steps: [{ symbol: "kotoba_aiueos_x25519", args: ["@0", "32", "@32", "32", "@64", "32", "@128", "646"], expected: 1n, expectMemory: [{ label: "shared", offset: 64, bytes: X25519_SHARED }] }],
      },
      {
        vectorName: "low-order-zero-point-refused",
        imageBytes: 1024,
        patches: [{ offset: 0, bytes: X25519_ALICE_PRIV }, { offset: 32, bytes: X25519_ZERO }],
        steps: [{ symbol: "kotoba_aiueos_x25519", args: ["@0", "32", "@32", "32", "@64", "32", "@128", "646"], expected: 0n, expectMemory: [] }],
      },
    ],
  },
  {
    spec: { contractFile: "standalone:ecdsa-p256-public", objectFile: "ecdsa-p256-public.o", symbol: "kotoba_aiueos_ecdsa_p256_public", arity: 6, kind: "single" },
    vectors: [
      {
        vectorName: "rfc6979-a-2-5-pubkey",
        imageBytes: 2240,
        patches: [{ offset: 0, bytes: P256_PRIV }],
        steps: [{ symbol: "kotoba_aiueos_ecdsa_p256_public", args: ["@0", "32", "@32", "64", "@128", "2048"], expected: 1n, expectMemory: [{ label: "pub", offset: 32, bytes: P256_PUB }] }],
      },
    ],
  },
];

export const STANDALONE_SUITES: readonly StandaloneSuite[] = [
  ...STANDALONE_SUITES_CORE,
  ...STANDALONE_SUITES_EXTRA,
  ...STANDALONE_SUITES_KERNEL,
  ...STANDALONE_SUITES_STORAGE,
  ...STANDALONE_SUITES_DRIVERS,
  ...STANDALONE_SUITES_NET,
  ...STANDALONE_SUITES_TLS13,
  ...STANDALONE_SUITES_PARSERS,
  ...STANDALONE_SUITES_SYS,
];
