/**
 * KOTOBA-1045 gap node os-aarch64-smp-kernel: build KERNEL_A64_O1.ELF, an AArch64 EL1
 * kernel of Amu-compiled Kotoba objects, and boot it on QEMU virt with 4 cores.
 *
 * Objects (all `--target aarch64-aiueos-kernel-v1 --artifact object`):
 *   - the three O1 modules M3 links on x86_64 (o1_pmm_vmm_pt_wx, o1_smp_irq_sched,
 *     o1_gki_binder_grant_dispatch), byte-for-byte the same sources;
 *   - M3's generated O1 harness stages (m3_harness_o1_a / _b), the same sources;
 *   - native/o1_a64_smp_kernel.kotoba: MMU with W^X, SMP atomics, system registers, PL011 MMIO;
 *   - harness/a64_harness_main.kotoba, generated here.
 * a64_entry.S sets stacks, zeroes .bss and provides three primitives (PL011 byte, PSCI CPU_ON, PSCI SYSTEM_OFF).
 *
 * The kernel prints its exit code itself (AIUEOS_A64_EXIT code=85 or 87) and powers off through PSCI, which
 * works under TCG and HVF alike; a fault prints AIUEOS_A64_FAULT (code 86). The image is linked once (zig
 * ld.lld) and the same bytes boot on gad (QEMU TCG; gad is x86_64, so no KVM for an aarch64 guest), locally
 * (QEMU TCG) and on an Apple-silicon Lab LAN host under HVF (hardware virtualization, 4 vCPUs on real cores).
 * PASS needs exit line 85, a clean QEMU exit and the serial markers below. Mutants change one source each
 * and must not pass.
 *
 *   node verify-a64-o1-smp-kernel.mts --write-harness | --check-harness
 *   node verify-a64-o1-smp-kernel.mts --verify-live [--backend gad|local|hvf|both] [--hvf-host <host>]
 *     [--run-all-mutants] [--amu <root>] [--json-out <file>]
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { EMIT_FNS, emitSum, packWords, PUT_FN, FAIL_SCALE, externAlias } from "../m3-zygote-art-kernel-link/m3-harness-kotoba.mts";
import {
  compileKotobaObject,
  discoverAmuCompiler,
  inspectElf64ObjectBuffer,
  M3_SOURCE_MUTATIONS,
  O1_MODULES,
} from "../m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts";

export const A64_TARGET = "aarch64-aiueos-kernel-v1";
export const A64_TEXT_PA = 0x40200000;
export const A64_CORES = 4;
export const A64_ITERATIONS = 20000;
export const A64_KERNEL_FUEL = 1099511627776;
export const A64_O1_FUEL = 4194304;
export const A64_KERNEL_SOURCE = "lib/kotoba.aiueos/os/aiueos/native/o1_a64_smp_kernel.kotoba";
export const A64_HARNESS_FILE = "a64_harness_main.kotoba";
export const A64_ALIAS_FILE = "a64_extern_aliases.ld";
export const A64_O1_STAGE_SOURCES = ["m3_harness_o1_a", "m3_harness_o1_b"] as const;
export const A64_ENTRY_ASM = "a64_entry.S";
export const A64_LINKER_SCRIPT = "a64_kernel.ld";
export const A64_KERNEL_NAME = "KERNEL_A64_O1.ELF";
export const EXIT_PASS = 85;
export const EXIT_FAIL = 87;
export const EXIT_FAULT = 86;
export const A64_EXIT_PREFIX = "AIUEOS_A64_EXIT code=";
export const A64_FAULT_LINE = "AIUEOS_A64_FAULT";
/** The HVF host must keep at least this much reclaimable RAM before boot (Splash guard 1.0 GiB + the 512 MiB guest). */
export const HVF_MIN_RECLAIMABLE_BYTES = 1.5 * 1024 ** 3;

export const A64_BANNER = "AIUEOS_A64_KOTOBA_MMIO";
export const A64_O1_OK = "AIUEOS_M3_O1_BOUNDARY_OK";
export const A64_SMP_OK = "AIUEOS_A64_SMP_OK counter=";
export const A64_SMP_FAIL = "AIUEOS_A64_SMP_FAIL counter=";
export const A64_PASS_PREFIX = "AIUEOS_A64_O1_PASS cores=4 checks=";
export const A64_FAIL_PREFIX = "AIUEOS_A64_O1_FAIL checks=";
export const A64_MISMATCH_PREFIX = "AIUEOS_A64_MISMATCH ";
export const EXPECTED_A64_MARKERS = [A64_BANNER, A64_O1_OK, A64_SMP_OK, A64_PASS_PREFIX] as const;

/** SCTLR_EL1 bits the kernel sets: M | C | I | WXN. */
export const SCTLR_BITS = 528389;

/** The kernel's own checks, in order: [id, name]. The mismatch line prints the id. */
export const A64_CHECKS: ReadonlyArray<readonly [number, string]> = [
  [1, "mmu.rx_blocks"],
  [2, "mmu.sctlr_core0"],
  [3, "psci.cpu_on_1"],
  [4, "psci.cpu_on_2"],
  [5, "psci.cpu_on_3"],
  [6, "smp.counter"],
  [7, "smp.plain"],
  ...[0, 1, 2, 3].flatMap((c) => [
    [10 + 4 * c, `core${c}.mpidr_aff0`] as const,
    [11 + 4 * c, `core${c}.tpidr`] as const,
    [12 + 4 * c, `core${c}.cntvct_mono`] as const,
    [13 + 4 * c, `core${c}.sctlr`] as const,
  ]),
];

const KERNEL_EXTERNS = [
  "a64k_uart_banner [u un]",
  "a64k_mmu_build [kd kdn tpa]",
  "a64k_mmu_on [kd]",
  "a64k_core_rec [sh shn s]",
  "a64k_smp_work [sh shn k]",
  "a64k_smp_join [sh shn n]",
  "a64k_peek [sh shn off]",
] as const;

function linkDir(): string {
  return dirname(fileURLToPath(import.meta.url));
}

function repoRoot(): string {
  return resolve(linkDir(), "..", "..", "..", "..", "..");
}

function chkFn(): string {
  const [m0, m1, m2] = packWords(`${A64_MISMATCH_PREFIX}id=`);
  const [g] = packWords(" got=");
  const [w] = packWords(" want=");
  return `(defn- chk [id got want]
  ;; 1 when got = want; otherwise prints the mismatch line and returns 0.
  (if (= got want)
    1
    (let [a (emit-word ${m0})
          b (emit-word ${m1})
          c (emit-word ${m2 ?? 0n})
          d (emit-dec id)
          e (emit-word ${g})
          f (emit-dec got)
          h (emit-word ${w})
          i (emit-dec want)
          j (put 10)]
      0)))`;
}

/** harness/a64_harness_main.kotoba: the kernel's main on core 0 and the work of cores 1..3. */
export function generateA64HarnessSource(): string {
  const n = A64_CHECKS.length;
  const want = A64_CORES * A64_ITERATIONS;
  const L: string[] = [];
  L.push(`(ns aiueos.a64-harness.main`);
  L.push(`  ;; GENERATED by verify-a64-o1-smp-kernel.mts (KOTOBA-1045, os-aarch64-smp-kernel). Do not edit by hand.`);
  L.push(`  ;; Core 0: PL011 banner through Kotoba MMIO, the Kotoba-built identity map with W^X, the M3 O1`);
  L.push(`  ;; boundary stage, then PSCI CPU_ON of cores 1..3 and the SMP counter / lock run on all four cores.`);
  L.push(`  ;; Prints and returns the exit code: ${EXIT_PASS} when every check holds, ${EXIT_FAIL} otherwise.`);
  L.push(`  (:export [a64_kmain a64_ksecondary]))`);
  L.push("");
  L.push(`(defn- extern-m3_com1_put [ch] 0)`);
  L.push(`(defn- extern-m3_part_o1_b [acc] 0)`);
  L.push(`(defn- extern-a64_psci_cpu_on [target entry ctx] 0)`);
  for (const e of KERNEL_EXTERNS) L.push(`(defn- extern-${e} 0)`);
  L.push("");
  L.push(PUT_FN);
  L.push("");
  L.push(EMIT_FNS);
  L.push("");
  L.push(chkFn());
  L.push("");
  L.push(`(defn- stage-checks [res] (rem res ${FAIL_SCALE}))`);
  L.push(`(defn- stage-fails [res] (quot res ${FAIL_SCALE}))`);
  L.push("");
  L.push(`(defn a64_ksecondary [kd kdn idx]`);
  L.push(`  ;; Cores 1..3 after PSCI CPU_ON: the same MMU, their record, then the shared SMP work.`);
  L.push(`  (let [s (extern-a64k_mmu_on kd)`);
  L.push(`        sh (+ kd 8192)`);
  L.push(`        r (extern-a64k_core_rec sh 4096 s)`);
  L.push(`        w (extern-a64k_smp_work sh 4096 ${A64_ITERATIONS})]`);
  L.push(`    r))`);
  L.push("");
  const b: string[] = [];
  b.push(`b (extern-a64k_uart_banner u un)`);
  b.push(`rx (extern-a64k_mmu_build kd kdn ${A64_TEXT_PA})`);
  b.push(`s (extern-a64k_mmu_on kd)`);
  b.push(`k1 (chk 1 rx 1)`);
  b.push(`k2 (chk 2 (bit-and s ${SCTLR_BITS}) ${SCTLR_BITS})`);
  b.push(`o1 (extern-m3_part_o1_b 0)`);
  b.push(`sh (+ kd 8192)`);
  b.push(`r0 (extern-a64k_core_rec sh 4096 s)`);
  for (const c of [1, 2, 3]) b.push(`p${c} (extern-a64_psci_cpu_on ${c} sec ${c})`);
  for (const c of [1, 2, 3]) b.push(`k${c + 2} (chk ${c + 2} p${c} 0)`);
  b.push(`w (extern-a64k_smp_work sh 4096 ${A64_ITERATIONS})`);
  b.push(`tot (extern-a64k_smp_join sh 4096 ${A64_CORES})`);
  b.push(`pl (extern-a64k_peek sh 4096 128)`);
  b.push(`k6 (chk 6 tot ${want})`);
  b.push(`k7 (chk 7 pl ${want})`);
  const coreKs: string[] = [];
  for (const c of [0, 1, 2, 3]) {
    const o = 256 + 32 * c;
    b.push(`m${c} (extern-a64k_peek sh 4096 ${o})`);
    b.push(`c${c}a (chk ${10 + 4 * c} (bit-and m${c} 255) ${c})`);
    b.push(`c${c}b (chk ${11 + 4 * c} (extern-a64k_peek sh 4096 ${o + 8}) ${160 + c})`);
    b.push(`c${c}c (chk ${12 + 4 * c} (extern-a64k_peek sh 4096 ${o + 16}) 1)`);
    b.push(`c${c}d (chk ${13 + 4 * c} (bit-and (extern-a64k_peek sh 4096 ${o + 24}) ${SCTLR_BITS}) ${SCTLR_BITS})`);
    coreKs.push(`c${c}a c${c}b c${c}c c${c}d`);
  }
  b.push(`ok (+ k1 k2 k3 k4 k5 k6 k7 ${coreKs.join(" ")})`);
  b.push(`smp (if (= (+ k6 k7) 2) ${emitSum(A64_SMP_OK)} ${emitSum(A64_SMP_FAIL)})`);
  b.push(`sc (emit-dec tot)`);
  b.push(`sp ${emitSum(" plain=")}`);
  b.push(`sv (emit-dec pl)`);
  b.push(`sn (put 10)`);
  b.push(`checks (+ ${n} (stage-checks o1))`);
  b.push(`fails (+ (- ${n} ok) (stage-fails o1))`);
  b.push(`line (if (= fails 0) ${emitSum(A64_PASS_PREFIX)} ${emitSum(A64_FAIL_PREFIX)})`);
  b.push(`count (emit-dec checks)`);
  b.push(`nl (put 10)`);
  b.push(`ex (if (= fails 0) ${EXIT_PASS} ${EXIT_FAIL})`);
  b.push(`xl ${emitSum(A64_EXIT_PREFIX)}`);
  b.push(`xc (emit-dec ex)`);
  b.push(`xn (put 10)`);
  L.push(`(defn a64_kmain [u un kd kdn sec]`);
  L.push(`  ;; u un: PL011 window; kd kdn: tables + SMP block; sec: entry of cores 1..3.`);
  L.push(`  (let [${b.join("\n        ")}]`);
  L.push(`    ex))`);
  L.push("");
  return L.join("\n");
}

/** a64_extern_aliases.ld: underscore aliases for the hyphenated O1 exports the O1 stages call. */
export function generateA64AliasLd(): string {
  const lines = [
    "/* GENERATED by verify-a64-o1-smp-kernel.mts (KOTOBA-1045). Do not edit by hand.",
    " * Underscore aliases for the hyphenated O1 exports (the object route admits",
    " * extern names matching [a-z_][a-z0-9_]* only). */",
  ];
  for (const m of O1_MODULES) for (const e of m.exports) lines.push(`${externAlias(e)} = "${e}";`);
  return lines.join("\n") + "\n";
}

export function expectedA64Files(): Map<string, string> {
  return new Map([
    [join(linkDir(), "harness", A64_HARNESS_FILE), generateA64HarnessSource()],
    [join(linkDir(), A64_ALIAS_FILE), generateA64AliasLd()],
  ]);
}

export function staleA64Files(): string[] {
  const stale: string[] = [];
  for (const [p, text] of expectedA64Files()) if (!existsSync(p) || readFileSync(p, "utf8") !== text) stale.push(p);
  return stale;
}

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function run(cmd: string, args: string[], timeout = 120_000): { status: number; stdout: string; stderr: string } {
  const p = spawnSync(cmd, args, { encoding: "utf8", timeout, shell: false, maxBuffer: 64 * 1024 * 1024 });
  if (p.error && (p.error as NodeJS.ErrnoException).code !== "ETIMEDOUT") throw new Error(`${cmd}: ${p.error.message}`);
  return { status: p.status ?? -1, stdout: p.stdout ?? "", stderr: p.stderr ?? "" };
}

function runChecked(cmd: string, args: string[], timeout = 120_000): string {
  const r = run(cmd, args, timeout);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

/** PT_LOAD segments of an ELF64 AArch64 executable; W^X means no segment is both writable and executable. */
export function auditA64Elf(buf: Buffer): { ok: boolean; error: string; segments: { vaddr: number; memsz: number; flags: string }[]; textBytes: number } {
  if (buf.readUInt32BE(0) !== 0x7f454c46 || buf[4] !== 2 || buf[5] !== 1) return { ok: false, error: "not ELF64 LE", segments: [], textBytes: 0 };
  const type = buf.readUInt16LE(16);
  const machine = buf.readUInt16LE(18);
  if (type !== 2 || machine !== 183) return { ok: false, error: `expected ET_EXEC / EM_AARCH64, got ${type} / ${machine}`, segments: [], textBytes: 0 };
  const phoff = Number(buf.readBigUInt64LE(32));
  const phentsize = buf.readUInt16LE(54);
  const phnum = buf.readUInt16LE(56);
  const segments: { vaddr: number; memsz: number; flags: string }[] = [];
  let error = "";
  let textBytes = 0;
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize;
    if (buf.readUInt32LE(o) !== 1) continue;
    const f = buf.readUInt32LE(o + 4);
    const vaddr = Number(buf.readBigUInt64LE(o + 16));
    const memsz = Number(buf.readBigUInt64LE(o + 40));
    const flags = `${f & 4 ? "R" : "-"}${f & 2 ? "W" : "-"}${f & 1 ? "X" : "-"}`;
    segments.push({ vaddr, memsz, flags });
    if (f & 2 && f & 1) error = `segment at 0x${vaddr.toString(16)} is W+X`;
    if (f & 1) {
      textBytes += memsz;
      if (vaddr < A64_TEXT_PA || vaddr + memsz > A64_TEXT_PA + 0x200000) error = `executable segment outside the text block`;
    }
  }
  return { ok: error === "", error, segments, textBytes };
}

export type A64Backend = "gad" | "local" | "hvf";

/** The kernel's exit code from its serial: the exit line, 86 after a fault line, -1 when neither appears. */
export function serialExitCode(serial: string): number {
  const text = serial.replace(/\r/g, "");
  const m = /AIUEOS_A64_EXIT code=(\d+)/.exec(text);
  if (m) return Number(m[1]);
  return text.includes(A64_FAULT_LINE) ? EXIT_FAULT : -1;
}

export interface A64Run {
  backend: A64Backend;
  qemuStatus: number;
  exitCode: number;
  serial: string;
  ok: boolean;
  reason: string;
  counter: number | null;
  plain: number | null;
  checks: number | null;
  seconds: number;
}

export function judgeSerial(serial: string, exitCode: number, qemuStatus = 0): { ok: boolean; reason: string; counter: number | null; plain: number | null; checks: number | null } {
  const text = serial.replace(/\r/g, "");
  const smp = /AIUEOS_A64_SMP_(OK|FAIL) counter=(-?\d+) plain=(-?\d+)/.exec(text);
  const pass = /AIUEOS_A64_O1_PASS cores=4 checks=(\d+)/.exec(text);
  const counter = smp ? Number(smp[2]) : null;
  const plain = smp ? Number(smp[3]) : null;
  const checks = pass ? Number(pass[1]) : null;
  const base = { counter, plain, checks };
  if (exitCode !== EXIT_PASS) return { ok: false, reason: `exit ${exitCode} (expected ${EXIT_PASS})`, ...base };
  if (qemuStatus !== 0) return { ok: false, reason: `qemu status ${qemuStatus} (expected a PSCI power-off, 0)`, ...base };
  let at = -1;
  for (const m of EXPECTED_A64_MARKERS) {
    const i = text.indexOf(m);
    if (i < 0) return { ok: false, reason: `missing marker ${m}`, ...base };
    if (i < at) return { ok: false, reason: `marker ${m} out of order`, ...base };
    at = i;
  }
  if (text.includes(A64_MISMATCH_PREFIX) || text.includes("_FAIL")) return { ok: false, reason: "a mismatch or FAIL line", ...base };
  const want = A64_CORES * A64_ITERATIONS;
  if (counter !== want || plain !== want) return { ok: false, reason: `counter ${counter} plain ${plain}, want ${want}`, ...base };
  return { ok: true, reason: "", ...base };
}

const QEMU_ARGS = (kernel: string, serial: string) => [
  "-M", "virt", "-smp", String(A64_CORES), "-m", "512M",
  "-nographic", "-monitor", "none", "-serial", `file:${serial}`,
  "-kernel", kernel,
];
const TCG_ARGS = ["-cpu", "cortex-a72", "-accel", "tcg,thread=multi"];
const HVF_ARGS = ["-cpu", "host", "-accel", "hvf"];

type Boot = Pick<A64Run, "backend" | "qemuStatus" | "exitCode" | "serial" | "seconds">;

function finish(backend: A64Backend, qemuStatus: number, serial: string, t0: number): Boot {
  return { backend, qemuStatus, exitCode: serialExitCode(serial), serial, seconds: (Date.now() - t0) / 1000 };
}

/** Bytes vm_stat reports as free, inactive, speculative or purgeable. */
export function reclaimableFromVmStat(text: string): number {
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1] ?? NaN);
  const get = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(text)?.[1] ?? 0);
  if (!Number.isFinite(page)) return 0;
  return page * (get("Pages free") + get("Pages inactive") + get("Pages speculative") + get("Pages purgeable"));
}

interface Built { elf: string; elfSha256: string; elfBytes: number; objects: { name: string; sha256: string; textBytes: number }[]; entryTextBytes: number; kotobaTextBytes: number; audit: ReturnType<typeof auditA64Elf> }

export function buildA64Kernel(opts: { amu: string; workDir: string; mutation?: string }): Built {
  const root = repoRoot();
  const dir = linkDir();
  const scope = join(opts.workDir, "scope");
  mkdirSync(scope, { recursive: true });
  const m3Harness = join(dir, "..", "m3-zygote-art-kernel-link", "harness");
  const mut = opts.mutation ? A64_MUTATIONS[opts.mutation] : undefined;
  const sources: { name: string; text: string; fuel: number }[] = [
    ...O1_MODULES.map((m) => ({ name: m.name, text: readFileSync(join(root, m.relPath), "utf8"), fuel: A64_O1_FUEL })),
    ...A64_O1_STAGE_SOURCES.map((n) => ({ name: n, text: readFileSync(join(m3Harness, `${n}.kotoba`), "utf8"), fuel: A64_O1_FUEL })),
    { name: "o1_a64_smp_kernel", text: readFileSync(join(root, A64_KERNEL_SOURCE), "utf8"), fuel: A64_KERNEL_FUEL },
    { name: "a64_harness_main", text: generateA64HarnessSource(), fuel: A64_KERNEL_FUEL },
  ];
  if (mut) {
    const s = sources.find((x) => x.name === mut.moduleName);
    if (!s || !s.text.includes(mut.oldSnippet)) throw new Error(`mutation ${opts.mutation}: snippet not found in ${mut.moduleName}`);
    s.text = s.text.replace(mut.oldSnippet, mut.newSnippet);
  }
  const objects: Built["objects"] = [];
  const objPaths: string[] = [];
  let kotobaTextBytes = 0;
  for (const s of sources) {
    const c = compileKotobaObject(opts.amu, scope, s.name, s.text, A64_TARGET, s.fuel);
    if (c.inspection.eMachine !== 183) throw new Error(`${s.name}: not EM_AARCH64`);
    objects.push({ name: s.name, sha256: c.info.objSha256, textBytes: c.inspection.textBytes });
    objPaths.push(c.objPath);
    kotobaTextBytes += c.inspection.textBytes;
  }
  const entryO = join(opts.workDir, "a64_entry.o");
  runChecked("zig", ["cc", "-target", "aarch64-freestanding-none", "-c", join(dir, A64_ENTRY_ASM), "-o", entryO]);
  const aliasLd = join(opts.workDir, A64_ALIAS_FILE);
  writeFileSync(aliasLd, generateA64AliasLd());
  const elf = join(opts.workDir, A64_KERNEL_NAME);
  runChecked("zig", ["ld.lld", "-z", "max-page-size=0x1000", "-z", "noexecstack", "-T", join(dir, A64_LINKER_SCRIPT), "-o", elf, entryO, ...objPaths, aliasLd]);
  const buf = readFileSync(elf);
  return {
    elf, elfSha256: sha256(buf), elfBytes: buf.length, objects,
    entryTextBytes: inspectElf64ObjectBuffer(readFileSync(entryO)).textBytes, kotobaTextBytes, audit: auditA64Elf(buf),
  };
}

function bootLocal(elf: string, workDir: string, timeoutMs: number): Boot {
  const serial = join(workDir, `serial-local-${Date.now()}.log`);
  const qemu = existsSync("/opt/homebrew/bin/qemu-system-aarch64") ? "/opt/homebrew/bin/qemu-system-aarch64" : "qemu-system-aarch64";
  const t0 = Date.now();
  const r = run(qemu, [...QEMU_ARGS(elf, serial), ...TCG_ARGS], timeoutMs);
  return finish("local", r.status, existsSync(serial) ? readFileSync(serial, "utf8") : "", t0);
}

/**
 * Boot on a remote host. The QEMU run gets a kill timer on the remote side (macOS has no timeout(1)), so a
 * hung guest ends at the deadline with status -1 instead of outliving the verifier. The timer's output is
 * detached and the timer is reaped when QEMU exits first, so ssh returns as soon as the guest powers off. The remote directory is
 * removed afterwards in every case.
 */
function bootRemote(backend: "gad" | "hvf", elf: string, host: string, timeoutMs: number): Boot {
  const remote = `/tmp/kotoba-a64-o1-${process.pid}-${Date.now()}`;
  if (backend === "hvf") {
    const vm = run("ssh", [host, "vm_stat"]);
    const bytes = reclaimableFromVmStat(vm.stdout);
    if (vm.status !== 0 || bytes < HVF_MIN_RECLAIMABLE_BYTES) {
      throw new Error(`hvf host ${host}: reclaimable RAM ${(bytes / 1024 ** 3).toFixed(2)} GiB < ${(HVF_MIN_RECLAIMABLE_BYTES / 1024 ** 3).toFixed(2)} GiB; not booting`);
    }
  }
  runChecked("ssh", [host, "mkdir", "-p", remote]);
  try {
    runChecked("scp", ["-q", elf, `${host}:${remote}/${A64_KERNEL_NAME}`]);
    const t0 = Date.now();
    const secs = Math.ceil(timeoutMs / 1000);
    const qemu = backend === "hvf" ? "/opt/homebrew/bin/qemu-system-aarch64" : "qemu-system-aarch64";
    const args = [...QEMU_ARGS(`${remote}/${A64_KERNEL_NAME}`, `${remote}/serial.log`), ...(backend === "hvf" ? HVF_ARGS : TCG_ARGS)]
      .map((a) => `'${a}'`).join(" ");
    const cmd = `${qemu} ${args} >/dev/null 2>&1 & q=$!; (sleep ${secs}; kill -9 $q) >/dev/null 2>&1 & t=$!; wait $q; s=$?; pkill -P $t; kill $t; echo "EXIT=$s"; cat ${remote}/serial.log`;
    const r = run("ssh", [host, cmd], timeoutMs + 30_000);
    const em = /EXIT=(\d+)/.exec(r.stdout);
    const serial = em ? r.stdout.slice(r.stdout.indexOf("\n", r.stdout.indexOf("EXIT=")) + 1) : "";
    const status = em ? Number(em[1]) : -1;
    return finish(backend, status === 137 ? -1 : status, serial, t0);
  } finally {
    spawnSync("ssh", [host, "rm", "-rf", remote], { shell: false });
  }
}

export interface A64Mutation { moduleName: string; oldSnippet: string; newSnippet: string; description: string }

/** One source change each; none of them may reach the PASS line. */
export const A64_MUTATIONS: Record<string, A64Mutation> = {
  "a64-wxn-off": {
    moduleName: "o1_a64_smp_kernel",
    oldSnippet: "(bit-or s 528389)",
    newSnippet: "(bit-or s 4101)",
    description: "SCTLR_EL1 without WXN: a writable block could execute",
  },
  "a64-text-writable": {
    moduleName: "o1_a64_smp_kernel",
    oldSnippet: "(defn- ram-ro-x [] :i64 18014398509483909)",
    newSnippet: "(defn- ram-ro-x [] :i64 18014398509483781)",
    description: "the text block mapped writable: with WXN the CPU stops fetching it",
  },
  "a64-smp-unlocked": {
    moduleName: "o1_a64_smp_kernel",
    oldSnippet: "y (spin (+ sh 64))",
    newSnippet: "y 0",
    description: "the plain increment without the CAS lock loses updates",
  },
  "o1-pte-wx": {
    moduleName: M3_SOURCE_MUTATIONS["o1-pte-wx"].moduleName,
    oldSnippet: M3_SOURCE_MUTATIONS["o1-pte-wx"].oldSnippet,
    newSnippet: M3_SOURCE_MUTATIONS["o1-pte-wx"].newSnippet,
    description: M3_SOURCE_MUTATIONS["o1-pte-wx"].description,
  },
};

export function verifyA64Live(opts: { amu: string; backend: A64Backend | "both"; runAllMutants: boolean; host: string; hvfHost: string; timeoutMs: number }) {
  const ssd = "/Volumes/Extreme SSD/261201-development/tmp";
  const work = mkdtempSync(join(existsSync(ssd) ? ssd : tmpdir(), "kotoba-a64-o1-"));
  try {
    const built = buildA64Kernel({ amu: opts.amu, workDir: work });
    const runs: A64Run[] = [];
    const boot = (backend: A64Backend, elf: string): Boot =>
      backend === "local" ? bootLocal(elf, work, opts.timeoutMs)
        : bootRemote(backend, elf, backend === "hvf" ? opts.hvfHost : opts.host, opts.timeoutMs);
    const backends: A64Backend[] = opts.backend === "both" ? ["gad", "local"] : [opts.backend];
    for (const b of backends) {
      const r = boot(b, built.elf);
      runs.push({ ...r, ...judgeSerial(r.serial, r.exitCode, r.qemuStatus) });
    }
    const mutants: { name: string; exitCode: number; trapped: boolean; firstFail: string; seconds: number }[] = [];
    if (opts.runAllMutants) {
      for (const name of Object.keys(A64_MUTATIONS)) {
        const mw = join(work, `mut-${name}`);
        mkdirSync(mw, { recursive: true });
        const mb = buildA64Kernel({ amu: opts.amu, workDir: mw, mutation: name });
        const r = boot(backends[0]!, mb.elf);
        const j = judgeSerial(r.serial, r.exitCode, r.qemuStatus);
        const firstFail = (r.serial.replace(/\r/g, "").split("\n").find((l) => l.includes("MISMATCH") || l.includes("_FAIL") || l.includes("_FAULT")) ?? (r.exitCode === -1 ? "timeout: no exit" : "")).trim();
        mutants.push({ name, exitCode: r.exitCode, trapped: !j.ok, firstFail, seconds: r.seconds });
      }
    }
    const ok = built.audit.ok && runs.every((r) => r.ok) && mutants.every((m) => m.trapped);
    return {
      ok, mode: "verify-a64-live", amu: { path: opts.amu, sha256: sha256(readFileSync(opts.amu)) },
      kernel: { name: A64_KERNEL_NAME, sha256: built.elfSha256, bytes: built.elfBytes, segments: built.audit.segments, wx: built.audit },
      objects: built.objects, kotobaTextBytes: built.kotobaTextBytes, entryTextBytes: built.entryTextBytes,
      kotobaTextSharePct: Math.round((10000 * built.kotobaTextBytes) / (built.kotobaTextBytes + built.entryTextBytes)) / 100,
      runs: runs.map((r) => ({ ...r, serialSha256: sha256(r.serial) })), mutants,
      claimCeiling: { physicalScorePct: 0, requiresOwner: true, note: "KOTOBA-296: QEMU TCG / HVF only; no bare-metal AArch64 boot" },
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const val = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
  if (argv.includes("--write-harness")) {
    for (const [p, t] of expectedA64Files()) {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, t);
    }
    process.stdout.write(`wrote ${expectedA64Files().size} files\n`);
  } else if (argv.includes("--check-harness")) {
    const stale = staleA64Files();
    process.stdout.write(stale.length ? `stale: ${stale.map((p) => basename(p)).join(", ")}\n` : "harness up to date\n");
    process.exit(stale.length ? 1 : 0);
  } else if (argv.includes("--verify-live")) {
    const amu = discoverAmuCompiler(val("--amu"), repoRoot());
    if (!amu) throw new Error("no amu-full-root.macho; pass --amu or set AMU_FULL_ROOT_MACHO");
    const backend = (val("--backend") ?? "both") as A64Backend | "both";
    if (!["gad", "local", "hvf", "both"].includes(backend)) throw new Error(`unknown backend ${backend}`);
    const hvfHost = val("--hvf-host") ?? "";
    if (backend === "hvf" && !hvfHost) throw new Error("--backend hvf needs --hvf-host <inventoried Lab LAN host>");
    const report = verifyA64Live({ amu, backend, runAllMutants: argv.includes("--run-all-mutants"), host: val("--ssh-host") ?? "gad", hvfHost, timeoutMs: Number(val("--timeout-ms") ?? 180_000) });
    const out = val("--json-out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 2));
    process.stdout.write(`A64 O1 verify-live: ${report.ok ? "PASS" : "FAIL"} kernel=${report.kernel.sha256.slice(0, 16)} bytes=${report.kernel.bytes} wx=${report.kernel.wx.ok ? "ok" : report.kernel.wx.error} kotoba=${report.kotobaTextSharePct}%\n`);
    for (const r of report.runs) process.stdout.write(`  [${r.backend}] ${r.ok ? "PASS" : "FAIL"} exit=${r.exitCode} qemu=${r.qemuStatus} counter=${r.counter} plain=${r.plain} checks=${r.checks} ${r.seconds}s ${r.reason}\n`);
    for (const m of report.mutants) process.stdout.write(`  [mutant:${m.name}] ${m.trapped ? "TRAPPED" : "NOT TRAPPED"} exit=${m.exitCode} ${m.firstFail}\n`);
    process.exit(report.ok ? 0 : 1);
  } else {
    process.stderr.write("Usage: node verify-a64-o1-smp-kernel.mts --write-harness | --check-harness | --verify-live [--backend gad|local|hvf|both] [--hvf-host <host>] [--run-all-mutants] [--amu <root>] [--json-out <file>]\n");
    process.exit(2);
  }
}
