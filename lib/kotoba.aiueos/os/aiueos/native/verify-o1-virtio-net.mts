#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone dry-run & contract verifier for the pure-Kotoba
 * modern virtio-net driver (o1_virtio_net_driver.kotoba) and boot harness
 * (o1_virtio_net_harness.kotoba).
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

export const VIRTIO_NET_PCI_ID = 0x10411af4;
export const VIRTIO_NET_PCI_ID_DEC = 272702196;
export const GUEST_MAC_STR = "52:54:00:12:34:56";
export const GUEST_MAC_LE = 94781640299602n;
export const GATEWAY_MAC_STR = "52:55:0a:00:02:02";
export const GATEWAY_MAC_LE = 2207613867346n;
export const GUEST_IPV4_BE = 167772687; // 10.0.2.15
export const GATEWAY_IPV4_BE = 167772674; // 10.0.2.2

export const EXPECTED_OK_PREFIX =
  `AIUEOS_O1_VIRTIO_NET_OK mac=${GUEST_MAC_STR} peer=${GATEWAY_MAC_STR} checks=18`;
export const EXPECTED_FAIL_MARKER = "AIUEOS_O1_VIRTIO_NET_FAIL";

export const DRIVER_EXPORTS = [
  "o1_virtio_net_probe",
  "o1_virtio_net_map_bar",
  "o1_virtio_net_init",
  "o1_virtio_net_mac",
  "o1_virtio_net_link",
  "o1_virtio_net_arp",
  "o1_virtio_net_validate_arp",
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

export const VIRTIO_NET_MUTANTS: readonly MutantSpec[] = [
  {
    name: "skip-features-ok",
    target: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 11)",
    replacement: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 3)",
  },
  {
    name: "invert-version1-check",
    target: "(= (bit-and fhi 1) 0) -1321",
    replacement: "(= (bit-and fhi 1) 1) -1321",
  },
  {
    name: "invert-mac-feature-check",
    target: "(= (bit-and flo 32) 0) -1328",
    replacement: "(= (bit-and flo 32) 32) -1328",
  },
  {
    name: "skip-bar-ram-guard",
    target: "(or (< bar 3221225472) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1310",
    replacement: "(or (< bar 0) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1310",
  },
  {
    name: "skip-bar-cross-guard",
    target: "(or (<= size 0) (> size 2097152) (> (+ in-page size) 2097152)) -1311",
    replacement: "(or (<= size 0) (> size 2097152) (> (+ in-page size) 4194304)) -1311",
  },
  {
    name: "corrupt-arp-oper-check",
    target: "(= oper 2)",
    replacement: "(= oper 1)",
  },
  {
    name: "skip-oversized-rx-guard",
    target: "(or (< rx-len 54) (> rx-len 1526)) -1335",
    replacement: "(or (< rx-len 54) (> rx-len 4096)) -1335",
  },
  {
    name: "skip-dst-mac-check",
    target: "(= eth-dst guest-mac)",
    replacement: "(not (= eth-dst guest-mac))",
  },
];

export function macToLe(mac: string): bigint {
  const parts = mac.split(":");
  if (parts.length !== 6) throw new Error(`invalid MAC: ${mac}`);
  let v = 0n;
  for (let i = 0; i < 6; i++) {
    const b = Number.parseInt(parts[i] ?? "", 16);
    if (!Number.isInteger(b) || b < 0 || b > 255) throw new Error(`invalid MAC octet: ${parts[i]}`);
    v |= BigInt(b) << BigInt(i * 8);
  }
  return v;
}

export function buildArpReplyFrame(opts: {
  guestMac?: string;
  gwMac?: string;
  spa?: number;
  tpa?: number;
  oper?: number;
  ethType?: number;
  hdrFlags?: number;
  hdrGso?: number;
  hdrNbufs?: number;
} = {}): Buffer {
  const buf = Buffer.alloc(72); // 12 B virtio_net_hdr + 60 B Ethernet/ARP frame
  buf.writeUInt8(opts.hdrFlags ?? 0, 0);
  buf.writeUInt8(opts.hdrGso ?? 0, 1);
  buf.writeUInt16LE(opts.hdrNbufs ?? 1, 10);
  const dst = (opts.guestMac ?? GUEST_MAC_STR).split(":").map((x) => Number.parseInt(x, 16));
  const src = (opts.gwMac ?? GATEWAY_MAC_STR).split(":").map((x) => Number.parseInt(x, 16));
  Buffer.from(dst).copy(buf, 12);
  Buffer.from(src).copy(buf, 18);
  buf.writeUInt16BE(opts.ethType ?? 0x0806, 24);
  buf.writeUInt16BE(1, 26); // HTYPE Ethernet
  buf.writeUInt16BE(0x0800, 28); // PTYPE IPv4
  buf.writeUInt8(6, 30); // HLEN
  buf.writeUInt8(4, 31); // PLEN
  buf.writeUInt16BE(opts.oper ?? 2, 32); // OPER reply
  Buffer.from(src).copy(buf, 34); // SHA
  buf.writeUInt32BE(opts.spa ?? GATEWAY_IPV4_BE, 40); // SPA
  Buffer.from(dst).copy(buf, 44); // THA
  buf.writeUInt32BE(opts.tpa ?? GUEST_IPV4_BE, 50); // TPA
  return buf;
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

export function auditVirtioNetSources(nativeDir: string = dirname(fileURLToPath(import.meta.url))): DryRunReport {
  const errors: string[] = [];
  const driverPath = join(nativeDir, "o1_virtio_net_driver.kotoba");
  const harnessPath = join(nativeDir, "o1_virtio_net_harness.kotoba");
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
      mutantCount: VIRTIO_NET_MUTANTS.length,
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

  // Modern virtio-net PCI ID (1af4:1041 = 272702196).
  if (!drv.includes(String(VIRTIO_NET_PCI_ID_DEC))) {
    errors.push(`driver missing modern virtio-net PCI ID ${VIRTIO_NET_PCI_ID_DEC}`);
  }
  if (macToLe(GUEST_MAC_STR) !== GUEST_MAC_LE) errors.push("guest MAC constant mismatch");
  if (macToLe(GATEWAY_MAC_STR) !== GATEWAY_MAC_LE) errors.push("gateway MAC constant mismatch");
  for (const lit of [GUEST_MAC_LE, GATEWAY_MAC_LE]) {
    if (!hrn.includes(lit.toString())) errors.push(`harness missing constant ${lit}`);
  }
  for (const lit of [GUEST_IPV4_BE, GATEWAY_IPV4_BE]) {
    if (!drv.includes(String(lit))) errors.push(`driver missing IPv4 constant ${lit}`);
  }

  // Harness extern ceiling (<= 16 per Amu object route).
  const externCount = [...hrn.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (externCount > 16) errors.push(`harness declares ${externCount} externs (max 16)`);

  // Every mutant target must match exactly once.
  for (const mut of VIRTIO_NET_MUTANTS) {
    const count = drv.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name} target matched ${count} times (expected 1)`);
  }

  // KOTOBA-296 / JUN-1841 claim ceiling.
  if (
    CLAIM_CEILING.physicalScorePct !== 0 ||
    CLAIM_CEILING.strictHardwareVerified !== false ||
    CLAIM_CEILING.hardwareGateScore !== 0 ||
    CLAIM_CEILING.hardwareDrivers > 15
  ) {
    errors.push("claim ceiling violated");
  }

  return {
    driverPath,
    harnessPath,
    driverSha256: createHash("sha256").update(drv, "utf8").digest("hex"),
    harnessSha256: createHash("sha256").update(hrn, "utf8").digest("hex"),
    mutantCount: VIRTIO_NET_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditVirtioNetSources();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
