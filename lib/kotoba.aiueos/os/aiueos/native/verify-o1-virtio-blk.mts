#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone dry-run & contract verifier for the pure-Kotoba
 * modern virtio-blk driver (o1_virtio_blk_driver.kotoba) and boot harness
 * (o1_virtio_blk_harness.kotoba).
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 *
 * Reuses existing m3_entry.S and m3_kernel.ld unchanged. Enforces KOTOBA-296 /
 * JUN-1841 claim ceiling (physicalScorePct=0, strictHardwareVerified=false,
 * hardwareGateScore=0, hardwareDrivers<=15).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DISK_SECTOR_COUNT = 64;
export const DISK_SECTOR_BYTES = 512;
export const DISK_MAGIC = "AIUEVBLK";
export const DISK_MAGIC_U64 = 5425784589372442945n;
export const DISK_WORD1_SECTOR0 = 5426648775395442688n;
export const DISK_FNV0_I64 = 3545912506488583954n;
export const DISK_FNV7_I64 = 3712291707837058045n;

export const EXPECTED_OK_PREFIX = "AIUEOS_O1_VIRTIO_BLK_OK cap=64 fnv0=3545912506488583954 fnv7=3712291707837058045 checks=17";
export const EXPECTED_FAIL_MARKER = "AIUEOS_O1_VIRTIO_BLK_FAIL";

export const DRIVER_EXPORTS = [
  "o1_virtio_blk_probe",
  "o1_virtio_blk_map_bar",
  "o1_virtio_blk_init",
  "o1_virtio_blk_capacity",
  "o1_virtio_blk_read_sector",
  "o1_virtio_blk_sector_word",
  "o1_virtio_blk_sector_fnv1a",
] as const;

export const CLAIM_CEILING = {
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export interface MutantSpec {
  readonly name: string;
  readonly target: string;
  readonly replacement: string;
}

export const VIRTIO_BLK_MUTANTS: readonly MutantSpec[] = [
  {
    name: "skip-features-ok",
    target: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 11)",
    replacement: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 3)",
  },
  {
    name: "invert-version1-check",
    target: "(if (= (bit-and fhi 1) 0)\n              -1221",
    replacement: "(if (= (bit-and fhi 1) 1)\n              -1221",
  },
  {
    name: "skip-capacity-oob",
    target: "(or (< sector 0) (>= sector cap)) -1230",
    replacement: "(or (< sector 0) (>= sector (+ cap 1000))) -1230",
  },
  {
    name: "corrupt-status-check",
    target: "(not (= st-b 0)) -1233",
    replacement: "(not (= st-b 1)) -1233",
  },
  {
    name: "skip-bar-ram-guard",
    target: "(or (< bar 3221225472) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1210",
    replacement: "(or (< bar 0) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1210",
  },
  {
    name: "skip-bar-cross-guard",
    target: "(or (<= size 0) (> size 2097152) (> (+ in-page size) 2097152)) -1211",
    replacement: "(or (<= size 0) (> size 2097152) (> (+ in-page size) 4194304)) -1211",
  },
  {
    name: "corrupt-used-len-check",
    target: "(or (not (= u-id 0)) (not (= u-len 513))) -1234",
    replacement: "(or (not (= u-id 0)) (not (= u-len 512))) -1234",
  },
];

export function makeSector(idx: number): Buffer {
  const buf = Buffer.alloc(DISK_SECTOR_BYTES);
  buf.write(DISK_MAGIC, 0, "ascii");
  buf.writeBigUInt64LE(0x4b4f544f42410000n | BigInt(idx), 8);
  for (let i = 16; i < DISK_SECTOR_BYTES; i++) {
    buf[i] = (idx * 37 + i * 13 + 0x5a) & 0xff;
  }
  return buf;
}

export function makeDiskImage(sectorCount: number = DISK_SECTOR_COUNT): Buffer {
  const parts: Buffer[] = [];
  for (let s = 0; s < sectorCount; s++) parts.push(makeSector(s));
  return Buffer.concat(parts);
}

export function fnv1aI64(buf: Buffer): bigint {
  let h = 0xcbf29ce484222325n;
  for (const byte of buf) {
    h ^= BigInt(byte);
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  return BigInt.asIntN(64, h);
}

export interface DryRunReport {
  readonly driverPath: string;
  readonly harnessPath: string;
  readonly driverSha256: string;
  readonly harnessSha256: string;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditVirtioBlkSources(nativeDir: string = dirname(fileURLToPath(import.meta.url))): DryRunReport {
  const errors: string[] = [];
  const driverPath = join(nativeDir, "o1_virtio_blk_driver.kotoba");
  const harnessPath = join(nativeDir, "o1_virtio_blk_harness.kotoba");
  const entryPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_entry.S");
  const ldPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_kernel.ld");

  for (const p of [driverPath, harnessPath, entryPath, ldPath]) {
    if (!existsSync(p)) errors.push(`missing required file: ${p}`);
  }
  if (errors.length > 0) {
    return {
      driverPath,
      harnessPath,
      driverSha256: "",
      harnessSha256: "",
      mutantCount: VIRTIO_BLK_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const drv = readFileSync(driverPath, "utf8");
  const hrn = readFileSync(harnessPath, "utf8");

  // Pure Kotoba: balanced parens/brackets and exact exports.
  const stripComments = (s: string) => s.split("\n").map((l) => l.split(";;")[0]).join("\n");
  for (const [label, src] of [["driver", drv], ["harness", hrn]] as const) {
    const code = stripComments(src);
    const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
    const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
    if (pDelta !== 0) errors.push(`${label} unbalanced parentheses: delta=${pDelta}`);
    if (bDelta !== 0) errors.push(`${label} unbalanced brackets: delta=${bDelta}`);
    if (/#include|__asm__/.test(src)) errors.push(`${label} contains forbidden C/asm token`);
  }

  for (const exp of DRIVER_EXPORTS) {
    if (!drv.includes(exp)) errors.push(`driver missing export ${exp}`);
  }

  // ADR 0400 PCI port allowlist: only 0xcf8 (3320) and 0xcfc (3324).
  for (const m of drv.matchAll(/\(kernel-(?:in|out)-u32\s+(\d+)/g)) {
    const port = Number(m[1]);
    if (port !== 3320 && port !== 3324) errors.push(`driver uses non-ADR-0400 port ${port}`);
  }

  // Deterministic disk vector consistency with harness literals.
  const s0 = makeSector(0);
  const s7 = makeSector(7);
  if (s0.readBigUInt64LE(0) !== DISK_MAGIC_U64) errors.push("sector 0 magic mismatch");
  if (s0.readBigUInt64LE(8) !== DISK_WORD1_SECTOR0) errors.push("sector 0 word1 mismatch");
  if (fnv1aI64(s0) !== DISK_FNV0_I64) errors.push("sector 0 FNV-1a mismatch");
  if (fnv1aI64(s7) !== DISK_FNV7_I64) errors.push("sector 7 FNV-1a mismatch");
  for (const lit of [DISK_MAGIC_U64, DISK_WORD1_SECTOR0, DISK_FNV0_I64, DISK_FNV7_I64]) {
    if (!hrn.includes(lit.toString())) errors.push(`harness missing constant ${lit}`);
  }

  // Harness extern ceiling (<= 16 per Amu object route).
  const externCount = [...hrn.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (externCount > 16) errors.push(`harness declares ${externCount} externs (max 16)`);

  // Every mutant target must match exactly once.
  for (const mut of VIRTIO_BLK_MUTANTS) {
    const count = drv.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }

  // KOTOBA-296 / JUN-1841 claim ceiling.
  if (CLAIM_CEILING.physicalScorePct !== 0 || CLAIM_CEILING.strictHardwareVerified !== false || CLAIM_CEILING.hardwareGateScore !== 0 || CLAIM_CEILING.hardwareDrivers > 15) {
    errors.push("claim ceiling violated");
  }

  return {
    driverPath,
    harnessPath,
    driverSha256: createHash("sha256").update(drv, "utf8").digest("hex"),
    harnessSha256: createHash("sha256").update(hrn, "utf8").digest("hex"),
    mutantCount: VIRTIO_BLK_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditVirtioBlkSources();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
