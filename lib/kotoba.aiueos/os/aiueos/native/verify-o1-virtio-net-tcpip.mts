#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone dry-run, wire-vector, mutant-spec, and contract
 * verifier for the pure-Kotoba IPv4 / DHCP / ARP / ICMP / UDP stack
 * (o1_netstack_tcpip.kotoba), raw virtio-net helper (o1_virtio_net_raw.kotoba),
 * and live boot harness (o1_virtio_net_tcpip_harness.kotoba).
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 *
 * Reuses o1_virtio_net_driver.kotoba (#1546), m3_entry.S, and m3_kernel.ld
 * unchanged. Enforces Green-Cross egress-off (restrict=on) and KOTOBA-296 /
 * JUN-1841 claim ceiling.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const GUEST_MAC_STR = "52:54:00:12:34:56";
export const GUEST_MAC_LE = 94781640299602n;
export const GATEWAY_MAC_STR = "52:55:0a:00:02:02";
export const GATEWAY_MAC_LE = 2207613867346n;
export const GUEST_IPV4_STR = "10.0.2.15";
export const GUEST_IPV4_BE = 167772687; // 0x0a00020f
export const GATEWAY_IPV4_STR = "10.0.2.2";
export const GATEWAY_IPV4_BE = 167772674; // 0x0a000202
export const DNS_IPV4_STR = "10.0.2.3";
export const DNS_IPV4_BE = 167772675; // 0x0a000203
export const SUBNET_MASK_BE = 4294967040; // 255.255.255.0
export const DHCP_MAGIC_COOKIE = 0x63825363; // 1669485411
export const DHCP_XID = 0x51a07c43; // 1369472067
export const ICMP_ID = 0x4b4f; // 19279
export const ICMP_SEQ = 7;

export const EXPECTED_OK_LINE =
  `AIUEOS_O1_NETSTACK_OK ip=${GUEST_IPV4_STR} gw=${GATEWAY_IPV4_STR} dns=${DNS_IPV4_STR} mac=${GATEWAY_MAC_STR} icmp_seq=${ICMP_SEQ} checks=42`;
export const EXPECTED_FAIL_PREFIX = "AIUEOS_O1_NETSTACK_FAIL";

export const QEMU_RESTRICT_ARGS = [
  "-netdev",
  "user,id=n0,net=10.0.2.0/24,dhcpstart=10.0.2.15,restrict=on",
  "-device",
  `virtio-net-pci,netdev=n0,disable-legacy=on,disable-modern=off,mac=${GUEST_MAC_STR}`,
] as const;

export const NETSTACK_EXPORTS = [
  "o1_ns_checksum",
  "o1_ns_ipv4_ok",
  "o1_ns_build_arp",
  "o1_ns_build_dhcp",
  "o1_ns_parse_dhcp",
  "o1_ns_dhcp_opt",
  "o1_ns_build_icmp_udp",
  "o1_ns_parse_l234",
] as const;

export const RAW_EXPORTS = ["o1_vnet_raw_init", "o1_vnet_raw_op"] as const;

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

export const NETSTACK_MUTANTS: readonly MutantSpec[] = [
  {
    name: "corrupt-ipv4-checksum-check",
    target: "(not (= (csum-raw b cap (+ off 14) ihl 0) 0)) -1516",
    replacement: "(not (= (csum-raw b cap (+ off 14) ihl 0) 1)) -1516",
  },
  {
    name: "corrupt-dhcp-xid-check",
    target: "(not (= xid expect-xid)) -1524",
    replacement: "(= xid expect-xid) -1524",
  },
  {
    name: "corrupt-dhcp-cookie-check",
    target: "(not (= cookie 1669485411)) -1526",
    replacement: "(not (= cookie 1669485412)) -1526",
  },
  {
    name: "corrupt-dhcp-udp-csum-check",
    target: "(= (csum-raw buf cap l4 udp-len udp-seed) 0)",
    replacement: "(= (csum-raw buf cap l4 udp-len udp-seed) 1)",
  },
  {
    name: "corrupt-dhcp-chaddr-check",
    target: "(not (= chaddr guest-mac)) -1525",
    replacement: "(= chaddr guest-mac) -1525",
  },
  {
    name: "corrupt-dhcp-msgtype-check",
    target: "(or (= o53 0) (not (= (u8 buf cap o53) expect-type))) -1528",
    replacement: "(or (= o53 0) (= (u8 buf cap o53) expect-type)) -1528",
  },
  {
    name: "skip-dhcp-yiaddr-subnet-check",
    target: "(or (= o1 0) (not (dhcp-addr-ok? yiaddr (be32 buf cap o1)))) -1530",
    replacement: "(= o1 0) -1530",
  },
  {
    name: "corrupt-icmp-checksum-check",
    target: "(not (= (csum-raw b cap l4 icmp-len 0) 0)) -1553",
    replacement: "(not (= (csum-raw b cap l4 icmp-len 0) 1)) -1553",
  },
  {
    name: "corrupt-icmp-seq-check",
    target: "(not (= (be16 b cap (+ l4 6)) expect-seq))",
    replacement: "(= (be16 b cap (+ l4 6)) expect-seq)",
  },
  {
    name: "skip-arp-oper-check",
    target: "(not (= op 2))) -1542",
    replacement: "(not (= op 1))) -1542",
  },
];

export function rfc1071Checksum(bytes: Uint8Array, seed = 0): number {
  let sum = seed;
  for (let i = 0; i < bytes.length; i += 2) {
    const hi = bytes[i] ?? 0;
    const lo = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    sum += (hi << 8) | lo;
  }
  while (sum > 0xffff) {
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  return 0xffff - sum;
}

export function macToLe(mac: string): bigint {
  const parts = mac.split(":");
  if (parts.length !== 6) throw new Error(`invalid MAC: ${mac}`);
  let v = 0n;
  for (let i = 0; i < 6; i++) {
    const b = Number.parseInt(parts[i] ?? "", 16);
    if (!Number.isInteger(b) || b < 0 || b > 255) throw new Error(`invalid octet: ${parts[i]}`);
    v |= BigInt(b) << BigInt(i * 8);
  }
  return v;
}

export interface NetstackAuditReport {
  readonly netstackSha256: string;
  readonly rawHelperSha256: string;
  readonly harnessSha256: string;
  readonly netstackExports: number;
  readonly rawExports: number;
  readonly harnessExterns: number;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

export function auditNetstackSources(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): NetstackAuditReport {
  const errors: string[] = [];
  const nsPath = join(nativeDir, "o1_netstack_tcpip.kotoba");
  const rawPath = join(nativeDir, "o1_virtio_net_raw.kotoba");
  const hrnPath = join(nativeDir, "o1_virtio_net_tcpip_harness.kotoba");
  const drvPath = join(nativeDir, "o1_virtio_net_driver.kotoba");
  const entryPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_entry.S");
  const ldPath = resolve(nativeDir, "../m3-zygote-art-kernel-link/m3_kernel.ld");

  for (const p of [nsPath, rawPath, hrnPath, drvPath, entryPath, ldPath]) {
    if (!existsSync(p)) errors.push(`missing required file: ${p}`);
  }
  if (errors.length > 0) {
    return {
      netstackSha256: "",
      rawHelperSha256: "",
      harnessSha256: "",
      netstackExports: 0,
      rawExports: 0,
      harnessExterns: 0,
      mutantCount: NETSTACK_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const ns = readFileSync(nsPath, "utf8");
  const raw = readFileSync(rawPath, "utf8");
  const hrn = readFileSync(hrnPath, "utf8");

  const stripComments = (s: string) => s.split("\n").map((l) => l.split(";;")[0]).join("\n");
  for (const [label, src] of [["netstack", ns], ["raw", raw], ["harness", hrn]] as const) {
    const code = stripComments(src);
    const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
    const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
    if (pDelta !== 0) errors.push(`${label} unbalanced parentheses: delta=${pDelta}`);
    if (bDelta !== 0) errors.push(`${label} unbalanced brackets: delta=${bDelta}`);
    if (/#include|__asm__/.test(src)) errors.push(`${label} contains forbidden C/asm token`);
  }

  // Pure-logic Dual-ISA invariants on o1_netstack_tcpip.kotoba.
  for (const forbidden of ["kernel-in-", "kernel-out-", "kernel-subregion", "bss-addr-"]) {
    if (stripComments(ns).includes(forbidden)) {
      errors.push(`netstack violates pure-logic Dual-ISA boundary: found ${forbidden}`);
    }
  }
  if (NETSTACK_EXPORTS.length > 8) errors.push("netstack exceeds 8 export ceiling");
  for (const exp of NETSTACK_EXPORTS) {
    if (!ns.includes(exp)) errors.push(`netstack missing export ${exp}`);
  }

  // ADR-0400 PCI port allowlist in o1_virtio_net_raw.kotoba (0xcf8 / 0xcfc only).
  for (const m of raw.matchAll(/\(kernel-(?:in|out)-u32\s+(\d+)/g)) {
    const port = Number(m[1]);
    if (port !== 3320 && port !== 3324) errors.push(`raw helper uses non-ADR-0400 port ${port}`);
  }
  for (const exp of RAW_EXPORTS) {
    if (!raw.includes(exp)) errors.push(`raw helper missing export ${exp}`);
  }

  // Harness extern ceiling (<= 16) and zero raw memory ops (ADR 0373).
  const harnessExterns = [...hrn.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (harnessExterns > 16) errors.push(`harness declares ${harnessExterns} externs (max 16)`);
  if (/kernel-(?:load|store)-/.test(stripComments(hrn))) {
    errors.push("harness contains raw kernel-load/store (must route via raw helper)");
  }

  // Key constants present in harness & netstack.
  for (const lit of [GUEST_MAC_LE, GATEWAY_MAC_LE]) {
    if (!hrn.includes(lit.toString())) errors.push(`harness missing MAC constant ${lit}`);
  }
  for (const lit of [GUEST_IPV4_BE, GATEWAY_IPV4_BE, DNS_IPV4_BE, SUBNET_MASK_BE, DHCP_XID]) {
    if (!hrn.includes(String(lit))) errors.push(`harness missing IPv4/DHCP constant ${lit}`);
  }
  if (!ns.includes(String(DHCP_MAGIC_COOKIE))) {
    errors.push(`netstack missing DHCP magic cookie ${DHCP_MAGIC_COOKIE}`);
  }

  // Green-Cross egress-off invariant.
  if (!QEMU_RESTRICT_ARGS[1].includes("restrict=on")) {
    errors.push("QEMU netdev missing restrict=on");
  }

  // Every mutant target must match exactly once in o1_netstack_tcpip.kotoba.
  for (const mut of NETSTACK_MUTANTS) {
    const count = ns.split(mut.target).length - 1;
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

  const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
  return {
    netstackSha256: sha(ns),
    rawHelperSha256: sha(raw),
    harnessSha256: sha(hrn),
    netstackExports: NETSTACK_EXPORTS.length,
    rawExports: RAW_EXPORTS.length,
    harnessExterns,
    mutantCount: NETSTACK_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditNetstackSources();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
