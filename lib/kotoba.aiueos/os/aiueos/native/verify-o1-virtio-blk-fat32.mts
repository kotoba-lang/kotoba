#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone dry-run & contract verifier for the Dual-ISA
 * pure-Kotoba FAT32 filesystem (o1_fat32_fs.kotoba) and live QEMU/KVM
 * virtio-blk FAT32 harness (o1_virtio_blk_fat32_harness.kotoba).
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 *
 * Reuses o1_virtio_blk_driver.kotoba, m3_entry.S, and m3_kernel.ld unchanged.
 * Enforces KOTOBA-296 / JUN-1841 claim ceiling (physicalScorePct=0,
 * strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const FAT32_SECTOR_BYTES = 512;
export const FAT32_DISK_MIB = 36;
export const FAT32_DISK_SECTORS = (FAT32_DISK_MIB * 1024 * 1024) / FAT32_SECTOR_BYTES; // 73728

export const HELLO_SFN = "HELLO   TXT";
export const HELLO_SFN_LO = 2314885733423007048n;
export const HELLO_SFN_HI = 5527636n;
export const HELLO_LEN = 1300;
export const HELLO_FNV_I64 = -4783805317865486098n;
export const HELLO_SHA256 = "5ec4eb4eeae5f8cc817a497f618d0098ed125c5381b12643ef45efd60c724f1f";

export const OUT_SFN = "OUT     TXT";
export const OUT_SFN_LO = 2314885530821875023n;
export const OUT_SFN_HI = 5527636n;
export const OUT_LEN = 700;
export const OUT_FNV_I64 = 1003868545406041346n;
export const OUT_SHA256 = "26e81303f0bed3a3c008eb918d9c88416f5fa3cccbacc7a7add5c70c38c60548";

export const EXPECTED_OK_PREFIX =
  `AIUEOS_O1_FAT32_OK  h=${HELLO_FNV_I64} out=${OUT_FNV_I64} fl=1`;
export const EXPECTED_FAIL_MARKER = "AIUEOS_O1_FAT32_FAIL";
export const EXPECTED_OK_QEXIT = 85;
export const EXPECTED_FAIL_QEXIT = 87;

export const FAT32_EXPORTS = [
  "o1_fat32_buf_op",
  "o1_fat32_parse_bpb",
  "o1_fat32_cluster_to_lba",
  "o1_fat32_fat_op",
  "o1_fat32_dir_op",
] as const;

export const CLAIM_CEILING = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const FAT32_NEGATIVE_CONTROLS = [
  { name: "no-disk", expectedCode: -1201, qexit: EXPECTED_FAIL_QEXIT },
  { name: "corrupt-boot-sig", expectedCode: -2001, qexit: EXPECTED_FAIL_QEXIT },
  { name: "non-pow2-spc", expectedCode: -2003, qexit: EXPECTED_FAIL_QEXIT },
  { name: "bpb-exceeds-capacity", expectedCode: -2007, qexit: EXPECTED_FAIL_QEXIT },
  { name: "missing-hello", expectedCode: -2040, qexit: EXPECTED_FAIL_QEXIT },
  { name: "fat-chain-cycle", expectedCode: -2032, qexit: EXPECTED_FAIL_QEXIT },
  { name: "readonly-disk", expectedCode: -1240, qexit: EXPECTED_FAIL_QEXIT },
  { name: "invalid-cluster", expectedCode: -2043, qexit: EXPECTED_FAIL_QEXIT },
] as const;

export interface MutantSpec {
  readonly name: string;
  readonly file: "fs" | "harness";
  readonly target: string;
  readonly replacement: string;
  readonly killBy: "valid" | "corrupt-boot-sig" | "non-pow2-spc" | "bpb-exceeds-capacity" | "fat-chain-cycle" | "host-fsck-fat2";
}

export const FAT32_MUTANTS: readonly MutantSpec[] = [
  {
    name: "drop-boot-sig-check",
    file: "fs",
    target: "(not (= boot-sig 43605)) -2001",
    replacement: "(= boot-sig -1) -2001",
    killBy: "corrupt-boot-sig",
  },
  {
    name: "drop-spc-pow2-check",
    file: "fs",
    target: "(or (< spc 1) (> spc 128) (not (= (bit-and spc (- spc 1)) 0))) -2003",
    replacement: "(or (< spc 1) (> spc 128)) -2003",
    killBy: "non-pow2-spc",
  },
  {
    name: "drop-cap-bounds-check",
    file: "fs",
    target: "(> tot32 cap-sectors) -2007",
    replacement: "(> tot32 (+ cap-sectors 1000000)) -2007",
    killBy: "bpb-exceeds-capacity",
  },
  {
    name: "drop-cluster-min2-check",
    file: "fs",
    target: "(or (< cluster 2) (> cluster max-cl)) -2021",
    replacement: "(or (< cluster 0) (> cluster max-cl)) -2021",
    killBy: "valid",
  },
  {
    name: "drop-fat-cycle-guard",
    file: "fs",
    target: "(>= arg1 cl-count) -2033\n          (= (bm-test-and-set entry) 1) -2032",
    replacement: "(>= arg1 (+ cl-count 100000000)) -2033\n          (= entry -1) -2032",
    killBy: "fat-chain-cycle",
  },
  {
    name: "skip-flush-after-write",
    file: "harness",
    target: "(let [fl (flush-disk bar)\n                                                                    fl-ok (if (= fl 0) 1 0)]",
    replacement: "(let [fl 0\n                                                                    fl-ok 0]",
    killBy: "valid",
  },
  {
    name: "corrupt-dir-size-update",
    file: "fs",
    target: "ws (b-set-u32 buf-id (+ off 28) new-sz)",
    replacement: "ws (b-set-u32 buf-id (+ off 28) (if (> new-sz 0) (- new-sz 1) 0))",
    killBy: "valid",
  },
  {
    name: "skip-fat2-mirror",
    file: "harness",
    target: "(let [w2 (write-lba-from bar lba2 1)]\n                            (if (not (= w2 512)) w2 0))",
    replacement: "0",
    killBy: "host-fsck-fat2",
  },
];

export function makeHelloBytes(): Buffer {
  const buf = Buffer.alloc(HELLO_LEN);
  for (let i = 0; i < HELLO_LEN; i++) buf[i] = 32 + ((i * 37 + 17) % 95);
  return buf;
}

export function makeOutBytes(): Buffer {
  const buf = Buffer.alloc(OUT_LEN);
  for (let i = 0; i < OUT_LEN; i++) buf[i] = 32 + ((i * 53 + 29) % 95);
  return buf;
}

export function fnv1aI64(buf: Buffer): bigint {
  let h = 0xcbf29ce484222325n;
  for (const byte of buf) {
    h ^= BigInt(byte);
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  return BigInt.asIntN(64, h);
}

export function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function packSfn(name11: string): { lo: bigint; hi: bigint } {
  const b = Buffer.from(name11, "ascii");
  if (b.length !== 11) throw new Error(`SFN must be 11 ASCII bytes: ${JSON.stringify(name11)}`);
  const lo = b.readBigUInt64LE(0);
  const hi = BigInt(b[8] | (b[9] << 8) | (b[10] << 16));
  return { lo, hi };
}

export interface DryRunReport {
  readonly fsPath: string;
  readonly harnessPath: string;
  readonly fsSha256: string;
  readonly harnessSha256: string;
  readonly exportCount: number;
  readonly harnessExternCount: number;
  readonly negativeControlCount: number;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditVirtioBlkFat32Sources(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): DryRunReport {
  const errors: string[] = [];
  const fsPath = join(nativeDir, "o1_fat32_fs.kotoba");
  const harnessPath = join(nativeDir, "o1_virtio_blk_fat32_harness.kotoba");
  const driverPath = join(nativeDir, "o1_virtio_blk_driver.kotoba");
  const entryPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_entry.S");
  const ldPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_kernel.ld");

  for (const p of [fsPath, harnessPath, driverPath, entryPath, ldPath]) {
    if (!existsSync(p)) errors.push(`missing required file: ${p}`);
  }
  if (errors.length > 0) {
    return {
      fsPath,
      harnessPath,
      fsSha256: "",
      harnessSha256: "",
      exportCount: 0,
      harnessExternCount: 0,
      negativeControlCount: FAT32_NEGATIVE_CONTROLS.length,
      mutantCount: FAT32_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const fsSrc = readFileSync(fsPath, "utf8");
  const hrnSrc = readFileSync(harnessPath, "utf8");
  const stripComments = (s: string) => s.split("\n").map((l) => l.split(";;")[0]).join("\n");

  for (const [label, src] of [["o1_fat32_fs", fsSrc], ["harness", hrnSrc]] as const) {
    const code = stripComments(src);
    const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
    const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
    if (pDelta !== 0) errors.push(`${label} unbalanced parentheses: delta=${pDelta}`);
    if (bDelta !== 0) errors.push(`${label} unbalanced brackets: delta=${bDelta}`);
    if (/#include|__asm__/.test(src)) errors.push(`${label} contains forbidden C/asm token`);
  }

  // o1_fat32_fs must be strictly Dual-ISA pure logic (zero hardware ports/MMIO/subregion).
  const fsCode = stripComments(fsSrc);
  for (const banned of ["kernel-in-", "kernel-out-", "kernel-subregion", "bit-shift-left"]) {
    if (fsCode.includes(banned)) {
      errors.push(`o1_fat32_fs contains forbidden Dual-ISA/hardware token: ${banned}`);
    }
  }

  // Exports ceiling (<= 8) and exact list.
  const exportBlock = fsCode.match(/\(:export\s+\[([^\]]+)\]\)/);
  const declaredExports = exportBlock ? exportBlock[1].trim().split(/\s+/) : [];
  if (declaredExports.length > 8) errors.push(`o1_fat32_fs declares ${declaredExports.length} exports (max 8)`);
  for (const exp of FAT32_EXPORTS) {
    if (!declaredExports.includes(exp)) errors.push(`o1_fat32_fs missing export ${exp}`);
  }

  // Harness extern ceiling (<= 16 per Amu object route).
  const harnessExternCount = [...hrnSrc.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (harnessExternCount > 16) errors.push(`harness declares ${harnessExternCount} externs (max 16)`);

  // Payload vectors consistency.
  const hello = makeHelloBytes();
  const out = makeOutBytes();
  const hSfn = packSfn(HELLO_SFN);
  const oSfn = packSfn(OUT_SFN);
  if (hSfn.lo !== HELLO_SFN_LO || hSfn.hi !== HELLO_SFN_HI) errors.push("HELLO.TXT SFN packing mismatch");
  if (oSfn.lo !== OUT_SFN_LO || oSfn.hi !== OUT_SFN_HI) errors.push("OUT.TXT SFN packing mismatch");
  if (fnv1aI64(hello) !== HELLO_FNV_I64) errors.push("HELLO.TXT FNV-1a mismatch");
  if (sha256Hex(hello) !== HELLO_SHA256) errors.push("HELLO.TXT SHA-256 mismatch");
  if (fnv1aI64(out) !== OUT_FNV_I64) errors.push("OUT.TXT FNV-1a mismatch");
  if (sha256Hex(out) !== OUT_SHA256) errors.push("OUT.TXT SHA-256 mismatch");

  for (const lit of [
    HELLO_SFN_LO,
    HELLO_SFN_HI,
    BigInt(HELLO_LEN),
    HELLO_FNV_I64,
    OUT_SFN_LO,
    OUT_SFN_HI,
    BigInt(OUT_LEN),
    OUT_FNV_I64,
  ]) {
    if (!hrnSrc.includes(lit.toString())) errors.push(`harness missing constant ${lit}`);
  }

  // Mutant target uniqueness.
  for (const mut of FAT32_MUTANTS) {
    const src = mut.file === "fs" ? fsSrc : hrnSrc;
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
    fsPath,
    harnessPath,
    fsSha256: createHash("sha256").update(fsSrc, "utf8").digest("hex"),
    harnessSha256: createHash("sha256").update(hrnSrc, "utf8").digest("hex"),
    exportCount: declaredExports.length,
    harnessExternCount,
    negativeControlCount: FAT32_NEGATIVE_CONTROLS.length,
    mutantCount: FAT32_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditVirtioBlkFat32Sources();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
