#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone contract & mutant-anchor verifier for the pure-Kotoba
 * Dual-ISA native-drivers admission & queue-plan modules:
 *   - o1_native_dma.kotoba     (mirrors native-drivers/native_dma.h)
 *   - o1_nvme_admit.kotoba     (mirrors native-drivers/nvme.{h,c})
 *   - o1_ethernet_admit.kotoba (mirrors native-drivers/ethernet.{h,c})
 *   - o1_xhci_admit.kotoba     (mirrors native-drivers/xhci.{h,c})
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero C, zero new assembly.
 *
 * Scope & claim ceiling (KOTOBA-296 / JUN-1841):
 *   Host/VM-verified pure-Kotoba admission & queue-plan logic ONLY.
 *   NOT physical 7735HS hardware driver bring-up.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CLAIM_CEILING = {
  scope: "host-vm-pure-kotoba-admission-and-queue-plan",
  physicalScorePct: 0,
  strictHardwareVerified: false,
  hardwareGateScore: 0,
  hardwareDrivers: 15,
  requiresOwnerPhysicalGate: true,
} as const;

export const MODULE_SPECS = [
  {
    name: "o1_native_dma",
    file: "o1_native_dma.kotoba",
    exports: ["o1_dma_range_admit", "o1_dma_ranges_disjoint"],
  },
  {
    name: "o1_nvme_admit",
    file: "o1_nvme_admit.kotoba",
    exports: [
      "o1_nvme_pci_admit",
      "o1_nvme_bar0_admit",
      "o1_nvme_bar0_base",
      "o1_nvme_capability_parse",
      "o1_nvme_queue_plan",
      "o1_nvme_identify_plan",
      "o1_nvme_read_plan",
      "o1_nvme_read_prp2",
    ],
  },
  {
    name: "o1_ethernet_admit",
    file: "o1_ethernet_admit.kotoba",
    exports: ["o1_ethernet_inventory", "o1_ethernet_driver_family"],
  },
  {
    name: "o1_xhci_admit",
    file: "o1_xhci_admit.kotoba",
    exports: [
      "o1_xhci_pci_admit",
      "o1_xhci_capability_parse",
      "o1_xhci_extended_cap_next",
      "o1_xhci_port_plan",
      "o1_xhci_ring_plan",
      "o1_usb_boot_keyboard_plan",
      "o1_usb_boot_report_parse",
      "o1_usb_boot_report_event_count",
    ],
  },
] as const;

export const ORACLE_C_FILES = [
  "native_dma.h",
  "nvme.h",
  "nvme.c",
  "ethernet.h",
  "ethernet.c",
  "xhci.h",
  "xhci.c",
] as const;

export interface MutantSpec {
  readonly name: string;
  readonly module: string;
  readonly target: string;
  readonly replacement: string;
}

export const NATIVE_DRIVER_ADMIT_MUTANTS: readonly MutantSpec[] = [
  {
    name: "drop-nvme-bit37",
    module: "o1_nvme_admit.kotoba",
    target: "(if (= (bit-and raw 137438953472) 0)",
    replacement: "(if (= (bit-and raw 0) 1)",
  },
  {
    name: "drop-dma-overflow-guard",
    module: "o1_native_dma.kotoba",
    target: "(u64-gt? (- length 1) (bit-not address)) 0",
    replacement: "(u64-gt? 0 1) 0",
  },
  {
    name: "drop-nvme-disjoint-check",
    module: "o1_nvme_admit.kotoba",
    target: "(dma-ranges-disjoint? sq-dma sq-bytes cq-dma cq-bytes))",
    replacement: "true)",
  },
  {
    name: "drop-nvme-bar0-4k-align",
    module: "o1_nvme_admit.kotoba",
    target: "(not (= (bit-and base 4095) 0)) 0",
    replacement: "(= 0 1) 0",
  },
  {
    name: "wrong-eth-pci-id",
    module: "o1_ethernet_admit.kotoba",
    target: "(= did 5619)",
    replacement: "(= did 5620)",
  },
  {
    name: "drop-dma-range-upper-bound",
    module: "o1_native_dma.kotoba",
    target: "(and (u64-ge? address win-first)\n               (u64-le? end win-last))",
    replacement: "(and (u64-ge? address win-first)\n               true)",
  },
  {
    name: "drop-xhci-64k-ring-boundary",
    module: "o1_xhci_admit.kotoba",
    target: "(> (+ (bit-and cmd-dma 65535) cmd-bytes) 65536) 0",
    replacement: "(= 0 1) 0",
  },
  {
    name: "drop-xhci-ext-cap-u32-overflow",
    module: "o1_xhci_admit.kotoba",
    target: "(> delta (- 4294967295 cur)) -1",
    replacement: "(= 0 1) -1",
  },
];

export interface AuditReport {
  readonly modules: Record<string, string>;
  readonly oracleFilesPresent: number;
  readonly mutantCount: number;
  readonly claimCeiling: typeof CLAIM_CEILING;
  readonly errors: string[];
}

function stripComments(src: string): string {
  return src.split("\n").map((line) => line.split(";;")[0]).join("\n");
}

export function auditNativeDriversAdmit(
  nativeDir: string = dirname(fileURLToPath(import.meta.url)),
): AuditReport {
  const errors: string[] = [];
  const modules: Record<string, string> = {};
  const driversDir = resolve(nativeDir, "../native-drivers");

  let oracleFilesPresent = 0;
  for (const rel of ORACLE_C_FILES) {
    const p = join(driversDir, rel);
    if (!existsSync(p)) errors.push(`missing intact C oracle file: ${rel}`);
    else oracleFilesPresent++;
  }

  for (const spec of MODULE_SPECS) {
    const p = join(nativeDir, spec.file);
    if (!existsSync(p)) {
      errors.push(`missing module: ${spec.file}`);
      continue;
    }
    const src = readFileSync(p, "utf8");
    modules[spec.name] = createHash("sha256").update(src, "utf8").digest("hex");
    const code = stripComments(src);

    const pDelta = (code.match(/\(/g)?.length ?? 0) - (code.match(/\)/g)?.length ?? 0);
    const bDelta = (code.match(/\[/g)?.length ?? 0) - (code.match(/\]/g)?.length ?? 0);
    if (pDelta !== 0) errors.push(`${spec.file} unbalanced parens: delta=${pDelta}`);
    if (bDelta !== 0) errors.push(`${spec.file} unbalanced brackets: delta=${bDelta}`);
    if (/#include|__asm__|bit-shift-left/.test(code)) {
      errors.push(`${spec.file} contains forbidden C/asm/bit-shift-left token`);
    }
    if (spec.exports.length > 8) errors.push(`${spec.file} exceeds 8 exports`);
    for (const exp of spec.exports) {
      if (!new RegExp(`\\(defn\\s+${exp}\\s+\\[`).test(code)) {
        errors.push(`${spec.file} missing defn for export ${exp}`);
      }
      // Ensure zero internal calls to exported shims (E7106).
      const callMatches = code.match(new RegExp(`\\(${exp}(?:\\s|\\))`, "g")) ?? [];
      if (callMatches.length > 0) {
        errors.push(`${spec.file} calls exported shim ${exp} internally (E7106)`);
      }
    }
  }

  for (const mut of NATIVE_DRIVER_ADMIT_MUTANTS) {
    const p = join(nativeDir, mut.module);
    if (!existsSync(p)) {
      errors.push(`mutant ${mut.name}: missing ${mut.module}`);
      continue;
    }
    const src = readFileSync(p, "utf8");
    const count = src.split(mut.target).length - 1;
    if (count !== 1) errors.push(`mutant ${mut.name}: target matched ${count} times (expected 1)`);
  }

  if (
    CLAIM_CEILING.physicalScorePct !== 0 ||
    CLAIM_CEILING.strictHardwareVerified !== false ||
    CLAIM_CEILING.hardwareGateScore !== 0 ||
    CLAIM_CEILING.hardwareDrivers > 15 ||
    CLAIM_CEILING.requiresOwnerPhysicalGate !== true
  ) {
    errors.push("KOTOBA-296 claim ceiling violated");
  }

  return {
    modules,
    oracleFilesPresent,
    mutantCount: NATIVE_DRIVER_ADMIT_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = auditNativeDriversAdmit();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.errors.length > 0) process.exit(1);
}
