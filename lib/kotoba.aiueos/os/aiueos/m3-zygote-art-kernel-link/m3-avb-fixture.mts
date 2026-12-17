#!/usr/bin/env node
/**
 * KOTOBA-1045 lever 2: the AVB 2.0 / A/B fixture disk the M3 kernel verifies on its boot path.
 *
 * The disk is staged here; every verdict about it is made by Kotoba in the guest
 * (native/o1_avb2_ab.kotoba). This file only lays out bytes, runs AOSP avbtool to sign them,
 * and (in --check) re-reads the committed fixture to confirm its layout and pins.
 *
 * Layout (little-endian container, 4 KiB-aligned partitions):
 *   0x0000  "AIUEAB01", u32 version = 1, u32 partition count = 6,
 *           then 6 entries of { name[8], u32 offset, u32 size } at 16
 *   misc      4 KiB; AOSP bootloader_control (32 bytes, "BCAB", CRC-32) at 2048
 *   vbmeta_a  avbtool make_vbmeta_image, SHA256_RSA2048, AOSP test key testkey_rsa2048, rollback index 2
 *   boot_a    the 16 KiB hashed image (deterministic bytes); avbtool add_hash_footer ran on a 128 KiB
 *             copy and its descriptor is in vbmeta_a, so the footer is not kept
 *   vbmeta_b  as vbmeta_a for boot_b, rollback index 3
 *   boot_b
 *   vbmeta_x  boot_b's descriptor signed with testkey_rsa2048_2 (not the trusted key)
 *
 * The keys are the public AOSP external/avb test keys. They are test keys, not a
 * product trust anchor; the guest pins testkey_rsa2048's modulus.
 *
 * Usage:
 *   node m3-avb-fixture.mts --build --avb-dir <dir with avbtool, testkey_rsa2048.pem, testkey_rsa2048_2.pem> [--ssh-host gad]
 *   node m3-avb-fixture.mts --write-rsa   (regenerates native/o1_avb_rsa2048.kotoba from the fixture's key)
 *   node m3-avb-fixture.mts --check
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
export const FIXTURE_NAME = "avb2-ab-disk.img";
export const FIXTURE_PATH = join(FIXTURE_DIR, FIXTURE_NAME);
/** Guest-physical address the QEMU generic loader places the disk at (a 2 MiB page of its own). */
export const FIXTURE_LOAD_ADDR = 0x1000000;
export const FIXTURE_QEMU_ARGS = (path: string): string[] => [
  "-device",
  `loader,file=${path},addr=0x${FIXTURE_LOAD_ADDR.toString(16)},force-raw=on`,
];

export const PARTITIONS = ["misc", "vbmeta_a", "boot_a", "vbmeta_b", "boot_b", "vbmeta_x"] as const;
export const BOOT_IMAGE_BYTES = 16384;
/** avbtool needs room for its footer; the disk keeps only the hashed image (vbmeta carries the descriptor). */
export const BOOT_FOOTER_PARTITION_BYTES = 131072;
export const ROLLBACK_A = 2;
export const ROLLBACK_B = 3;
export const BOOTCTRL_OFFSET = 2048;
export const BOOTCTRL_MAGIC = 0x42414342;

const sha = (b: Buffer | string): Buffer => createHash("sha256").update(b).digest();

/** Deterministic boot image bytes: SHA-256 counter stream of a label. */
export function bootBytes(label: string): Buffer {
  const out = Buffer.alloc(BOOT_IMAGE_BYTES);
  for (let i = 0; i < BOOT_IMAGE_BYTES / 32; i++) sha(`${label}/${i}`).copy(out, i * 32);
  return out;
}

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** AOSP bootloader_control: slot a priority 15 tries 0 successful; slot b priority 14 tries 7 not yet successful. */
export function bootControl(): Buffer {
  const b = Buffer.alloc(32);
  b.write("_a", 0, "latin1");
  b.writeUInt32LE(BOOTCTRL_MAGIC, 4);
  b[8] = 1; // version
  b[9] = 2 | (7 << 3); // nb_slot = 2, recovery_tries_remaining = 7
  b[10] = 0; // merge_status
  b[12] = 15 | (0 << 4) | (1 << 7); // slot a: priority 15, tries 0, successful
  b[14] = 14 | (7 << 4); // slot b: priority 14, tries 7
  b.writeUInt32LE(crc32(b.subarray(0, 28)), 28);
  return b;
}

const align4k = (n: number): number => Math.ceil(n / 4096) * 4096;

export function assembleDisk(parts: Record<(typeof PARTITIONS)[number], Buffer>): Buffer {
  const header = Buffer.alloc(4096);
  header.write("AIUEAB01", 0, "latin1");
  header.writeUInt32LE(1, 8);
  header.writeUInt32LE(PARTITIONS.length, 12);
  let off = 4096;
  const chunks: Buffer[] = [header];
  PARTITIONS.forEach((name, i) => {
    const data = parts[name];
    const e = 16 + i * 16;
    header.write(name, e, "latin1");
    header.writeUInt32LE(off, e + 8);
    header.writeUInt32LE(data.length, e + 12);
    const padded = Buffer.alloc(align4k(data.length));
    data.copy(padded);
    chunks.push(padded);
    off += padded.length;
  });
  return Buffer.concat(chunks);
}

export interface DiskPartition {
  name: string;
  offset: number;
  size: number;
}

export function readPartitions(disk: Buffer): DiskPartition[] {
  if (disk.toString("latin1", 0, 8) !== "AIUEAB01") throw new Error("not an AIUEAB01 disk");
  const n = disk.readUInt32LE(12);
  return Array.from({ length: n }, (_, i) => ({
    name: disk.toString("latin1", 16 + i * 16, 24 + i * 16).replace(/\0+$/, ""),
    offset: disk.readUInt32LE(24 + i * 16),
    size: disk.readUInt32LE(28 + i * 16),
  }));
}

function run(cmd: string, args: string[]): string {
  const p = spawnSync(cmd, args, { encoding: "utf8", timeout: 120_000 });
  if (p.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed: ${p.stderr}`);
  return p.stdout;
}

/** Sign on a Linux host (AOSP avbtool is an x86-64 Linux executable), in a private temp directory removed afterwards. */
export function buildFixture(opts: { avbDir: string; sshHost: string }): Buffer {
  const remote = `/tmp/kotoba1045-avb-fixture-${process.pid}`;
  const local = join(FIXTURE_DIR, `.build-${process.pid}`);
  mkdirSync(local, { recursive: true });
  try {
    writeFileSync(join(local, "boot_a.img"), bootBytes("AIUEOS-AVB-boot_a"));
    writeFileSync(join(local, "boot_b.img"), bootBytes("AIUEOS-AVB-boot_b"));
    run("ssh", [opts.sshHost, "mkdir", "-p", remote]);
    run("scp", [
      "-q",
      join(opts.avbDir, "avbtool"),
      join(opts.avbDir, "testkey_rsa2048.pem"),
      join(opts.avbDir, "testkey_rsa2048_2.pem"),
      join(local, "boot_a.img"),
      join(local, "boot_b.img"),
      `${opts.sshHost}:${remote}/`,
    ]);
    const avb = (args: string[]): string => run("ssh", [opts.sshHost, `${remote}/avbtool`, ...args]);
    for (const s of ["a", "b"]) {
      avb([
        "add_hash_footer", "--image", `${remote}/boot_${s}.img`, "--partition_name", "boot",
        "--partition_size", String(BOOT_FOOTER_PARTITION_BYTES), "--salt", sha(`AIUEOS-AVB-salt_${s}`).toString("hex"),
      ]);
    }
    const vb = (out: string, boot: string, key: string, rollback: number): string =>
      avb([
        "make_vbmeta_image", "--output", `${remote}/${out}`, "--algorithm", "SHA256_RSA2048", "--key", `${remote}/${key}`,
        "--rollback_index", String(rollback), "--include_descriptors_from_image", `${remote}/${boot}`,
      ]);
    vb("vbmeta_a.img", "boot_a.img", "testkey_rsa2048.pem", ROLLBACK_A);
    vb("vbmeta_b.img", "boot_b.img", "testkey_rsa2048.pem", ROLLBACK_B);
    vb("vbmeta_x.img", "boot_b.img", "testkey_rsa2048_2.pem", ROLLBACK_B);
    for (const f of ["vbmeta_a.img", "vbmeta_b.img", "vbmeta_x.img", "boot_a.img", "boot_b.img"]) {
      run("scp", ["-q", `${opts.sshHost}:${remote}/${f}`, join(local, f)]);
    }
    const misc = Buffer.alloc(4096);
    bootControl().copy(misc, BOOTCTRL_OFFSET);
    const r = (f: string): Buffer => readFileSync(join(local, f));
    return assembleDisk({
      misc,
      vbmeta_a: r("vbmeta_a.img"),
      boot_a: r("boot_a.img").subarray(0, BOOT_IMAGE_BYTES),
      vbmeta_b: r("vbmeta_b.img"),
      boot_b: r("boot_b.img").subarray(0, BOOT_IMAGE_BYTES),
      vbmeta_x: r("vbmeta_x.img"),
    });
  } finally {
    spawnSync("ssh", [opts.sshHost, "rm", "-rf", remote]);
    spawnSync("rm", ["-rf", local]);
  }
}

/** RSA-2048 modulus (64 little-endian u32 limbs) of the AvbRSAPublicKeyHeader blob in a vbmeta image's auxiliary block. */
export function vbmetaModulusLimbs(vbmeta: Buffer): number[] {
  const authSize = Number(vbmeta.readBigUInt64BE(12));
  const pkOff = Number(vbmeta.readBigUInt64BE(64));
  const pk = vbmeta.subarray(256 + authSize + pkOff);
  if (pk.readUInt32BE(0) !== 2048) throw new Error("public key is not RSA-2048");
  const n = pk.subarray(8, 8 + 256);
  return Array.from({ length: 64 }, (_, i) => n.readUInt32BE(252 - i * 4));
}

/** Repo-relative source of the bounded RSA-2048 PKCS#1 v1.5 / SHA-256 verifier the AVB object is derived from. */
export const RSA_BASE_REL = "lib/kotoba.aiueos/os/aiueos/kotoba/rsa2048.kotoba";
export const AVB_RSA_REL = "lib/kotoba.aiueos/os/aiueos/native/o1_avb_rsa2048.kotoba";
export const AVB_RSA_EXPORT = "o1_avb_rsa2048_sha256_verify";

/**
 * The AVB verifier is kotoba/rsa2048.kotoba with two textual changes: its namespace and
 * export name, and the modulus table, which becomes the trusted key read from vbmeta_a.
 * The arithmetic, windows and refusals are the base file's.
 */
export function deriveAvbRsaSource(baseSrc: string, limbs: readonly number[]): string {
  if (limbs.length !== 64) throw new Error("need 64 modulus limbs");
  const ns = "(ns aiueos.rsa2048 (:export [kotoba_aiueos_rsa2048_sha256_verify]))";
  const exp = "(defn kotoba_aiueos_rsa2048_sha256_verify";
  const start = baseSrc.indexOf("(defn- modulus-word [i]");
  const end = baseSrc.indexOf("(defn- signature-word");
  if (!baseSrc.includes(ns) || !baseSrc.includes(exp) || start < 0 || end < start) {
    throw new Error("rsa2048.kotoba no longer has the expected shape");
  }
  let table = String(limbs[63]);
  for (let i = 62; i >= 0; i--) table = `(if (= i ${i}) ${limbs[i]} ${table})`;
  const head = [
    ";; GENERATED by m3-avb-fixture.mts (KOTOBA-1045 lever 2). Do not edit by hand.",
    ";; kotoba/rsa2048.kotoba with its namespace, its export name and its modulus table replaced: the",
    ";; modulus is the AVB trusted key, the public AOSP external/avb test key testkey_rsa2048 (read",
    ";; from vbmeta_a of m3-zygote-art-kernel-link/fixtures/avb2-ab-disk.img). A test key, not a",
    ";; product trust anchor. Everything else is the base file, byte for byte.",
    "",
  ].join("\n");
  return (
    head +
    baseSrc
      .slice(0, start)
      .replace(ns, `(ns aiueos.o1-avb-rsa2048 (:export [${AVB_RSA_EXPORT}]))`) +
    `(defn- modulus-word [i]\n  ${table})\n\n` +
    baseSrc.slice(end).replace(exp, `(defn ${AVB_RSA_EXPORT}`)
  );
}

export function expectedAvbRsaSource(repoRoot: string): string {
  const disk = readFileSync(FIXTURE_PATH);
  const vb = readPartitions(disk).find((p) => p.name === "vbmeta_a")!;
  const limbs = vbmetaModulusLimbs(disk.subarray(vb.offset, vb.offset + vb.size));
  return deriveAvbRsaSource(readFileSync(join(repoRoot, RSA_BASE_REL), "utf8"), limbs);
}

const repoRootOf = (): string => join(dirname(fileURLToPath(import.meta.url)), "../../../../..");

function main(argv: string[]): number {
  if (argv.includes("--build")) {
    const i = argv.indexOf("--avb-dir");
    const h = argv.indexOf("--ssh-host");
    if (i < 0 || !argv[i + 1]) throw new Error("--avb-dir <dir> is required");
    const disk = buildFixture({ avbDir: argv[i + 1], sshHost: h >= 0 ? argv[h + 1] : "gad" });
    mkdirSync(FIXTURE_DIR, { recursive: true });
    writeFileSync(FIXTURE_PATH, disk);
    process.stdout.write(`${FIXTURE_NAME}: ${disk.length} bytes sha256 ${sha(disk).toString("hex")}\n`);
    return 0;
  }
  if (argv.includes("--write-rsa")) {
    const out = join(repoRootOf(), AVB_RSA_REL);
    writeFileSync(out, expectedAvbRsaSource(repoRootOf()));
    process.stdout.write(`wrote ${AVB_RSA_REL}\n`);
    return 0;
  }
  if (!existsSync(FIXTURE_PATH)) {
    process.stderr.write(`missing ${FIXTURE_PATH}\n`);
    return 1;
  }
  const disk = readFileSync(FIXTURE_PATH);
  for (const p of readPartitions(disk)) process.stdout.write(`${p.name.padEnd(9)} 0x${p.offset.toString(16).padStart(5, "0")} ${p.size}\n`);
  process.stdout.write(`sha256 ${sha(disk).toString("hex")}\n`);
  const rsaPath = join(repoRootOf(), AVB_RSA_REL);
  if (!existsSync(rsaPath) || readFileSync(rsaPath, "utf8") !== expectedAvbRsaSource(repoRootOf())) {
    process.stderr.write(`${AVB_RSA_REL} is stale (run --write-rsa)\n`);
    return 1;
  }
  return 0;
}

const isMain = (() => {
  try {
    return process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;
  } catch {
    return false;
  }
})();
if (isMain) process.exit(main(process.argv.slice(2)));
