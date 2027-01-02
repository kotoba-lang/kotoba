#!/usr/bin/env node
/**
 * KOTOBA-1048 (parent KOTOBA-1045): Standalone static/ABI/ELF64/mutant-anchor
 * verifier for the pure-Kotoba Dual-ISA dynamic ELF64 loader & relocator
 * (o1_elf_dyn_linker.kotoba) and live KVM harness
 * (o1_elf_dyn_linker_harness.kotoba).
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 * Reuses existing m3_entry.S and m3_kernel.ld unchanged. Enforces KOTOBA-296 /
 * JUN-1841 claim ceiling (physicalScorePct=0, strictHardwareVerified=false,
 * hardwareGateScore=0, hardwareDrivers<=15, requiresOwnerPhysicalGate=true).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const LINKER_EXPORTS = [
  "o1_elf_dyn_validate_ehdr",
  "o1_elf_dyn_validate_phdrs",
  "o1_elf_dyn_parse_dynamic",
  "o1_elf_dyn_bind_sym",
  "o1_elf_dyn_clear_syms",
  "o1_elf_dyn_load_and_relocate",
  "o1_elf_dyn_last_rela_count",
  "o1_elf_dyn_segment_info",
] as const;

export const FIXTURE_RT_BYTES = 12304;
export const FIXTURE_RT_NONZERO_QWORDS = 126;
export const FIXTURE_RT_SHA256 =
  "10c519a457cee2d02eb46ad1a911cf567ad48731ff2abfa4de00d6ed068dd967";

export const FIXTURE_MSG = "AIUEOS_DYN_MSG!";
export const FIXTURE_MSG_FNV1A_I64 = -1089651837372554456n;
export const FIXTURE_SYM_G_MSG_PTR_FNV1A_I64 = 4423925999699094077n;
export const FIXTURE_RAN_MAGIC_I64 = 4925053838765535281n;

export const EXPECTED_RELOC_BASE = 0xc0000000n;
export const EXPECTED_RELOC_ENTRY = 0xc0001000n;
export const EXPECTED_RELOC_FN = 0xc0001090n;
export const EXPECTED_RELOC_MSG = 0xc0002000n;

export const EXPECTED_OK_LINE =
  `AIUEOS_O1_ELF_DYN_OK base=${EXPECTED_RELOC_BASE} fn=${EXPECTED_RELOC_FN} msg=${EXPECTED_RELOC_MSG} csum=${FIXTURE_MSG_FNV1A_I64} checks=29`;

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

export const ELF_DYN_MUTANTS: readonly MutantSpec[] = [
  {
    name: "drop-wx-check",
    target: "(= (bit-and fl 3) 3) -2020",
    replacement: "(= (bit-and fl 3) 99) -2020",
  },
  {
    name: "drop-filesz-le-memsz",
    target: "(u64-gt? fs ms) -2022",
    replacement: "(u64-gt? 0 1) -2022",
  },
  {
    name: "drop-rela-in-writable-segment",
    target: "(not (vaddr-in-load? img img-len r-off 8 2))) -2040",
    replacement: "false) -2040",
  },
  {
    name: "drop-rela-align",
    target: "(not (= (bit-and r-off 7) 0)) -2041",
    replacement: "false -2041",
  },
  {
    name: "skip-bss-zero",
    target: "(zero-bss arena arena-len (+ va fs) (- ms fs))",
    replacement: "0",
  },
  {
    name: "skip-add-base-on-relative",
    target: "(mem-store-u64 arena arena-len r-off (+ base-addr r-add))",
    replacement: "(mem-store-u64 arena arena-len r-off r-add)",
  },
  {
    name: "accept-dt-textrel",
    target: "(= tag 22) -2032",
    replacement: "(= tag 22) 0",
  },
  {
    name: "accept-unknown-reloc",
    target: "(= r-type 1) 3\n      :else -2042",
    replacement: "(= r-type 1) 3\n      :else 1",
  },
];

export interface NegativeControlSpec {
  readonly id: number;
  readonly name: string;
  readonly expectedCode: number;
}

export const NEGATIVE_CONTROLS: readonly NegativeControlSpec[] = [
  { id: 10, name: "bad-elf-magic", expectedCode: -2001 },
  { id: 11, name: "elfclass32", expectedCode: -2002 },
  { id: 12, name: "wrong-emachine", expectedCode: -2006 },
  { id: 13, name: "et-exec-non-dyn", expectedCode: -2005 },
  { id: 14, name: "pt-load-wx-violation", expectedCode: -2020 },
  { id: 15, name: "filesz-gt-memsz", expectedCode: -2022 },
  { id: 16, name: "offset-plus-filesz-gt-len", expectedCode: -2023 },
  { id: 17, name: "dt-textrel-tag", expectedCode: -2032 },
  { id: 18, name: "df-textrel-flag", expectedCode: -2032 },
  { id: 19, name: "rela-target-rx-text", expectedCode: -2040 },
  { id: 20, name: "rela-unaligned-offset", expectedCode: -2041 },
  { id: 21, name: "rela-oob-offset", expectedCode: -2040 },
  { id: 22, name: "unknown-reloc-type", expectedCode: -2042 },
  { id: 23, name: "unresolved-symbol-glob-dat", expectedCode: -2043 },
  { id: 26, name: "malformed-dt-relaent", expectedCode: -2033 },
  { id: 27, name: "zero-base-addr", expectedCode: -2050 },
];

export function fnv1aI64(buf: Buffer | string): bigint {
  const bytes = typeof buf === "string" ? Buffer.from(buf, "ascii") : buf;
  let h = 0xcbf29ce484222325n;
  for (const byte of bytes) {
    h ^= BigInt(byte);
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  return BigInt.asIntN(64, h);
}

export function reconstructStagedFixture(harnessSrc: string): { buffer: Buffer; qwordCount: number } {
  const buf = Buffer.alloc(FIXTURE_RT_BYTES);
  const re = /\(stage-q\s+(\d+)\s+(-?\d+)\)/g;
  let count = 0;
  for (const m of harnessSrc.matchAll(re)) {
    const off = Number(m[1]);
    const val = BigInt(m[2]);
    if (off < 0 || off + 8 > FIXTURE_RT_BYTES || off % 8 !== 0) {
      throw new Error(`stage-q offset out of bounds or unaligned: ${off}`);
    }
    buf.writeBigInt64LE(val, off);
    count++;
  }
  return { buffer: buf, qwordCount: count };
}

export interface Elf64Summary {
  readonly eType: number;
  readonly eMachine: number;
  readonly eEntry: bigint;
  readonly loadSegments: ReadonlyArray<{
    readonly pFlags: number;
    readonly pOffset: bigint;
    readonly pVaddr: bigint;
    readonly pFilesz: bigint;
    readonly pMemsz: bigint;
    readonly pAlign: bigint;
  }>;
  readonly relaEntries: ReadonlyArray<{
    readonly rOffset: bigint;
    readonly rType: number;
    readonly rAddend: bigint;
  }>;
  readonly hasTextrel: boolean;
  readonly relaEnt: bigint;
}

export function inspectFixtureElf64(buf: Buffer): Elf64Summary {
  if (buf.length < 64 || buf.readUInt32LE(0) !== 0x464c457f) {
    throw new Error("invalid ELF magic");
  }
  const eClass = buf[4];
  const eData = buf[5];
  if (eClass !== 2 || eData !== 1) {
    throw new Error(`expected ELF64 LE, got class=${eClass} data=${eData}`);
  }
  const eType = buf.readUInt16LE(16);
  const eMachine = buf.readUInt16LE(18);
  const eEntry = buf.readBigUInt64LE(24);
  const ePhoff = Number(buf.readBigUInt64LE(32));
  const ePhentsize = buf.readUInt16LE(54);
  const ePhnum = buf.readUInt16LE(56);

  const loadSegments: Array<{
    pFlags: number;
    pOffset: bigint;
    pVaddr: bigint;
    pFilesz: bigint;
    pMemsz: bigint;
    pAlign: bigint;
  }> = [];
  let dynOff = -1;
  let dynSz = 0;

  for (let i = 0; i < ePhnum; i++) {
    const off = ePhoff + i * ePhentsize;
    const pType = buf.readUInt32LE(off);
    const pFlags = buf.readUInt32LE(off + 4);
    const pOffset = buf.readBigUInt64LE(off + 8);
    const pVaddr = buf.readBigUInt64LE(off + 16);
    const pFilesz = buf.readBigUInt64LE(off + 32);
    const pMemsz = buf.readBigUInt64LE(off + 40);
    const pAlign = buf.readBigUInt64LE(off + 48);
    if (pType === 1) {
      loadSegments.push({ pFlags, pOffset, pVaddr, pFilesz, pMemsz, pAlign });
    } else if (pType === 2) {
      dynOff = Number(pOffset);
      dynSz = Number(pFilesz);
    }
  }

  let relaVa = 0n;
  let relaSz = 0n;
  let relaEnt = 0n;
  let hasTextrel = false;
  if (dynOff >= 0) {
    for (let o = 0; o < dynSz; o += 16) {
      const tag = buf.readBigUInt64LE(dynOff + o);
      const val = buf.readBigUInt64LE(dynOff + o + 8);
      if (tag === 0n) break;
      if (tag === 22n || (tag === 30n && (val & 4n) !== 0n)) hasTextrel = true;
      if (tag === 7n) relaVa = val;
      if (tag === 8n) relaSz = val;
      if (tag === 9n) relaEnt = val;
    }
  }

  const vaToFile = (va: bigint): number => {
    for (const seg of loadSegments) {
      if (va >= seg.pVaddr && va < seg.pVaddr + seg.pFilesz) {
        return Number(seg.pOffset + (va - seg.pVaddr));
      }
    }
    throw new Error(`vaddr 0x${va.toString(16)} not in any PT_LOAD file range`);
  };

  const relaEntries: Array<{ rOffset: bigint; rType: number; rAddend: bigint }> = [];
  if (relaSz > 0n && relaEnt === 24n) {
    const rfo = vaToFile(relaVa);
    for (let i = 0; i < Number(relaSz); i += 24) {
      const rOffset = buf.readBigUInt64LE(rfo + i);
      const rInfo = buf.readBigUInt64LE(rfo + i + 8);
      const rAddend = buf.readBigInt64LE(rfo + i + 16);
      relaEntries.push({ rOffset, rType: Number(rInfo & 0xffffffffn), rAddend });
    }
  }

  return { eType, eMachine, eEntry, loadSegments, relaEntries, hasTextrel, relaEnt };
}

export interface DryRunReport {
  readonly linkerPath: string;
  readonly harnessPath: string;
  readonly linkerSha256: string;
  readonly harnessSha256: string;
  readonly fixtureSha256: string;
  readonly fixtureBytes: number;
  readonly fixtureNonzeroQwords: number;
  readonly negativeControlCount: number;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditElfDynLinkerSources(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): DryRunReport {
  const errors: string[] = [];
  const linkerPath = join(nativeDir, "o1_elf_dyn_linker.kotoba");
  const harnessPath = join(nativeDir, "o1_elf_dyn_linker_harness.kotoba");
  const entryPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_entry.S");
  const ldPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_kernel.ld");

  for (const p of [linkerPath, harnessPath, entryPath, ldPath]) {
    if (!existsSync(p)) errors.push(`missing required file: ${p}`);
  }
  if (errors.length > 0) {
    return {
      linkerPath,
      harnessPath,
      linkerSha256: "",
      harnessSha256: "",
      fixtureSha256: "",
      fixtureBytes: 0,
      fixtureNonzeroQwords: 0,
      negativeControlCount: NEGATIVE_CONTROLS.length,
      mutantCount: ELF_DYN_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const lnk = readFileSync(linkerPath, "utf8");
  const hrn = readFileSync(harnessPath, "utf8");
  const stripComments = (s: string) => s.split("\n").map((l) => l.split(";;")[0]).join("\n");

  for (const [label, src] of [["linker", lnk], ["harness", hrn]] as const) {
    const code = stripComments(src);
    const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
    const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
    if (pDelta !== 0) errors.push(`${label} unbalanced parentheses: delta=${pDelta}`);
    if (bDelta !== 0) errors.push(`${label} unbalanced brackets: delta=${bDelta}`);
    if (/#include|__asm__/.test(src)) errors.push(`${label} contains forbidden C/asm token`);
  }

  // Linker must be pure Dual-ISA: zero hardware ports/MMIO, zero bit-shift-left, zero externs, exact 8 exports.
  const lnkCode = stripComments(lnk);
  if (/kernel-(?:in|out)-u/.test(lnkCode)) errors.push("linker must not touch hardware I/O ports");
  if (/bit-shift-left/.test(lnkCode)) errors.push("linker contains forbidden bit-shift-left (E2101)");
  const lnkExterns = [...lnk.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (lnkExterns !== 0) errors.push(`linker must have 0 externs, found ${lnkExterns}`);
  for (const exp of LINKER_EXPORTS) {
    if (!lnk.includes(`(defn ${exp} `)) errors.push(`linker missing export ${exp}`);
  }

  // Harness extern ceiling (<= 16 per Amu object route).
  const hrnExterns = [...hrn.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (hrnExterns > 16) errors.push(`harness declares ${hrnExterns} externs (max 16)`);

  // Reconstruct staged compiler-emitted ET_DYN fixture and verify exact digest & W^X layout.
  const { buffer: fixBuf, qwordCount } = reconstructStagedFixture(hrn);
  const fixSha = createHash("sha256").update(fixBuf).digest("hex");
  if (fixSha !== FIXTURE_RT_SHA256) errors.push(`fixture sha256 mismatch: ${fixSha}`);
  if (qwordCount !== FIXTURE_RT_NONZERO_QWORDS) {
    errors.push(`fixture qword count mismatch: got ${qwordCount}, want ${FIXTURE_RT_NONZERO_QWORDS}`);
  }

  const elf = inspectFixtureElf64(fixBuf);
  if (elf.eType !== 3) errors.push(`fixture e_type expected ET_DYN(3), got ${elf.eType}`);
  if (elf.eMachine !== 62) errors.push(`fixture e_machine expected EM_X86_64(62), got ${elf.eMachine}`);
  if (elf.loadSegments.length !== 3) errors.push(`expected 3 PT_LOAD segments, got ${elf.loadSegments.length}`);
  if (elf.loadSegments.some((s) => (s.pFlags & 3) === 3)) errors.push("fixture has RWX PT_LOAD");
  if (elf.hasTextrel) errors.push("fixture unexpectedly has DT_TEXTREL/DF_TEXTREL");
  if (elf.relaEnt !== 24n) errors.push(`fixture DT_RELAENT expected 24, got ${elf.relaEnt}`);
  if (elf.relaEntries.length !== 2) errors.push(`fixture expected 2 DT_RELA entries, got ${elf.relaEntries.length}`);
  if (elf.relaEntries.some((r) => r.rType !== 8)) errors.push("fixture DT_RELA entries must be R_X86_64_RELATIVE(8)");

  // FNV-1a and expected constants match harness literals.
  if (fnv1aI64(FIXTURE_MSG) !== FIXTURE_MSG_FNV1A_I64) errors.push("fixture msg FNV-1a mismatch");
  if (fnv1aI64("g_msg_ptr") !== FIXTURE_SYM_G_MSG_PTR_FNV1A_I64) errors.push("fixture sym FNV-1a mismatch");
  for (const lit of [
    FIXTURE_MSG_FNV1A_I64,
    FIXTURE_SYM_G_MSG_PTR_FNV1A_I64,
    FIXTURE_RAN_MAGIC_I64,
    EXPECTED_RELOC_BASE,
    EXPECTED_RELOC_ENTRY,
    EXPECTED_RELOC_FN,
    EXPECTED_RELOC_MSG,
  ]) {
    if (!hrn.includes(lit.toString())) errors.push(`harness missing constant ${lit}`);
  }

  // Negative controls present in harness.
  for (const neg of NEGATIVE_CONTROLS) {
    if (!hrn.includes(`${neg.expectedCode})`)) {
      errors.push(`harness missing negative control ${neg.name} (${neg.expectedCode})`);
    }
  }

  // Every mutant target must match linker source exactly once.
  for (const mut of ELF_DYN_MUTANTS) {
    const count = lnk.split(mut.target).length - 1;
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
    linkerPath,
    harnessPath,
    linkerSha256: createHash("sha256").update(lnk, "utf8").digest("hex"),
    harnessSha256: createHash("sha256").update(hrn, "utf8").digest("hex"),
    fixtureSha256: fixSha,
    fixtureBytes: fixBuf.length,
    fixtureNonzeroQwords: qwordCount,
    negativeControlCount: NEGATIVE_CONTROLS.length,
    mutantCount: ELF_DYN_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditElfDynLinkerSources();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
