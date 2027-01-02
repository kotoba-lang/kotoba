#!/usr/bin/env node
/**
 * KOTOBA-1048: Standalone dry-run, PPM pixel verifier, and contract auditor
 * for the pure-Kotoba modern virtio-gpu 2D driver (o1_virtio_gpu_driver.kotoba)
 * and boot harness (o1_virtio_gpu_harness.kotoba).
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

export const VIRTIO_GPU_PCI_ID = 0x10501af4;
export const VIRTIO_GPU_PCI_ID_DEC = 273685236;

export const FB_WIDTH = 128;
export const FB_HEIGHT = 128;
export const FB_BYTES = FB_WIDTH * FB_HEIGHT * 4; // 65536 (exact bss-addr-3-65536)
export const EXPECTED_FB_FNV1A_I64 = -5094179335293699035n;
export const EXPECTED_RGB_SHA256 =
  "f8ddcebdc4ef261fb957ed48b51f09151c6a158503e42e4970c9102bee706b9f";
export const EXPECTED_PPM_SHA256 =
  "b5000c097be6538a6f35e24c4123bc5de05005b4f12ae433a3cc417cc3d913be";

export const EXPECTED_OK_LINE =
  `AIUEOS_O1_VIRTIO_GPU_OK w=${FB_WIDTH} h=${FB_HEIGHT} fnv=${EXPECTED_FB_FNV1A_I64} checks=26`;
export const EXPECTED_FAIL_MARKER = "AIUEOS_O1_VIRTIO_GPU_FAIL";

export const DRIVER_EXPORTS = [
  "o1_virtio_gpu_probe",
  "o1_virtio_gpu_map_bar",
  "o1_virtio_gpu_init",
  "o1_virtio_gpu_create_and_attach",
  "o1_virtio_gpu_set_scanout",
  "o1_virtio_gpu_fill_pattern",
  "o1_virtio_gpu_present",
  "o1_virtio_gpu_op",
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
  readonly expectKillBy: "guest" | "qmp" | "both";
}

export const VIRTIO_GPU_MUTANTS: readonly MutantSpec[] = [
  {
    name: "skip-features-ok",
    target: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 11)",
    replacement: "s3 (kernel-store-u8-4k cw 4096 (+ co 20) 3)",
    expectKillBy: "guest",
  },
  {
    name: "invert-version1",
    target: "(= (bit-and fhi 1) 0)\n              -1421",
    replacement: "(= (bit-and fhi 1) 1)\n              -1421",
    expectKillBy: "guest",
  },
  {
    name: "skip-bar-ram-guard",
    target: "(or (< bar 3221225472) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1410",
    replacement: "(or (< bar 0) (> bar 4294967295) (not (= (rem bar 4096) 0))) -1410",
    expectKillBy: "guest",
  },
  {
    name: "skip-resp-ok-check",
    target: "(not (= rtype expect-resp)) -1433",
    replacement: "(= rtype expect-resp) -1433",
    expectKillBy: "guest",
  },
  {
    name: "skip-transfer-to-host",
    target: "(let [tr (transfer-to-host-2d bar bar-len res-id x y w h)]\n        (if (< tr 0)\n          tr\n          (resource-flush bar bar-len res-id x y w h)))",
    replacement: "(let [tr 0]\n        (if (< tr 0)\n          tr\n          (resource-flush bar bar-len res-id x y w h)))",
    expectKillBy: "both",
  },
  {
    name: "skip-flush",
    target: "(resource-flush bar bar-len res-id x y w h)",
    replacement: "0",
    expectKillBy: "guest",
  },
  {
    name: "skip-oob-rect-guard",
    target: "(not (= scanout-id 0)) -1443\n      (or (<= act-w 0) (<= act-h 0) (not (valid-rect? x y w h act-w act-h))) -1443",
    replacement: "(not (= scanout-id 0)) -1443\n      (or (<= act-w 0) (<= act-h 0) (and (< x 0) (< y 0))) -1443",
    expectKillBy: "guest",
  },
  {
    name: "corrupt-pixel-pattern",
    target: "(and (< x hw) (< y hh)) 4294901760",
    replacement: "(and (< x hw) (< y hh)) 4278255615",
    expectKillBy: "both",
  },
  {
    name: "skip-res-id-zero-guard",
    target: "(not (= (st-get 0) 1)) -1436\n    (not (valid-res-id? res-id)) -1440",
    replacement: "(not (= (st-get 0) 1)) -1436\n    (< res-id 0) -1440",
    expectKillBy: "guest",
  },
  {
    name: "skip-backing-len-guard",
    target: "(or (< backing-len need) (> backing-len 65536)) -1442",
    replacement: "(or (< backing-len 0) (> backing-len 65536)) -1442",
    expectKillBy: "guest",
  },
];

export interface ExpectedFrame {
  readonly width: number;
  readonly height: number;
  readonly bgra: Buffer;
  readonly rgb: Buffer;
  readonly ppm: Buffer;
  readonly fnv1aI64: bigint;
  readonly rgbSha256: string;
  readonly ppmSha256: string;
}

export function buildExpectedFrame(width = FB_WIDTH, height = FB_HEIGHT): ExpectedFrame {
  const bgra = Buffer.alloc(width * height * 4);
  const rgb = Buffer.alloc(width * height * 3);
  const hw = Math.trunc(width / 2);
  const hh = Math.trunc(height / 2);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r: number;
      let g: number;
      let b: number;
      if (width >= 32 && height >= 32 && x >= hw - 8 && x < hw + 8 && y >= hh - 8 && y < hh + 8) {
        r = 255; g = 255; b = 255;
      } else if (x < hw && y < hh) {
        r = 255; g = 0; b = 0;
      } else if (x >= hw && y < hh) {
        r = 0; g = 255; b = 0;
      } else if (x < hw && y >= hh) {
        r = 0; g = 0; b = 255;
      } else {
        r = 255; g = 255; b = 0;
      }
      const off = (y * width + x) * 4;
      bgra[off] = b;
      bgra[off + 1] = g;
      bgra[off + 2] = r;
      bgra[off + 3] = 255;
      const roff = (y * width + x) * 3;
      rgb[roff] = r;
      rgb[roff + 1] = g;
      rgb[roff + 2] = b;
    }
  }

  let h = 0xcbf29ce484222325n;
  for (const byte of bgra) {
    h ^= BigInt(byte);
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  const fnv1aI64 = BigInt.asIntN(64, h);
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`, "ascii");
  const ppm = Buffer.concat([header, rgb]);

  return {
    width,
    height,
    bgra,
    rgb,
    ppm,
    fnv1aI64,
    rgbSha256: createHash("sha256").update(rgb).digest("hex"),
    ppmSha256: createHash("sha256").update(ppm).digest("hex"),
  };
}

export interface ParsedPpm {
  readonly width: number;
  readonly height: number;
  readonly maxval: number;
  readonly rgb: Buffer;
}

export function parsePpmP6(data: Buffer): ParsedPpm {
  let pos = 0;
  const tokens: string[] = [];
  while (tokens.length < 4 && pos < data.length) {
    const ch = data[pos];
    if (ch === 0x23) {
      while (pos < data.length && data[pos] !== 0x0a) pos++;
      continue;
    }
    if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
      pos++;
      continue;
    }
    const start = pos;
    while (pos < data.length) {
      const c = data[pos];
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x23) break;
      pos++;
    }
    tokens.push(data.subarray(start, pos).toString("ascii"));
  }
  if (tokens.length !== 4 || tokens[0] !== "P6") {
    throw new Error(`invalid PPM header: ${JSON.stringify(tokens)}`);
  }
  // Single whitespace byte separates maxval from raw RGB payload.
  pos++;
  const width = Number.parseInt(tokens[1] ?? "", 10);
  const height = Number.parseInt(tokens[2] ?? "", 10);
  const maxval = Number.parseInt(tokens[3] ?? "", 10);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || maxval !== 255) {
    throw new Error(`unsupported PPM geometry/maxval: ${width}x${height} max=${maxval}`);
  }
  const rgb = data.subarray(pos);
  if (rgb.length !== width * height * 3) {
    throw new Error(`PPM pixel length mismatch: got ${rgb.length}, want ${width * height * 3}`);
  }
  return { width, height, maxval, rgb };
}

export interface PpmVerifyResult {
  readonly ok: boolean;
  readonly width: number;
  readonly height: number;
  readonly rgbSha256: string;
  readonly exactMismatches: number;
  readonly samples: {
    readonly topLeft: [number, number, number];
    readonly topRight: [number, number, number];
    readonly bottomLeft: [number, number, number];
    readonly bottomRight: [number, number, number];
    readonly center: [number, number, number];
  };
  readonly errors: string[];
}

export function verifyPpmFrame(ppmBytes: Buffer, expected = buildExpectedFrame()): PpmVerifyResult {
  const parsed = parsePpmP6(ppmBytes);
  const errors: string[] = [];
  if (parsed.width !== expected.width || parsed.height !== expected.height) {
    errors.push(`dimensions mismatch: got ${parsed.width}x${parsed.height}, want ${expected.width}x${expected.height}`);
  }
  const sample = (x: number, y: number): [number, number, number] => {
    const off = (y * parsed.width + x) * 3;
    return [parsed.rgb[off] ?? -1, parsed.rgb[off + 1] ?? -1, parsed.rgb[off + 2] ?? -1];
  };
  const samples = {
    topLeft: sample(Math.min(32, parsed.width - 1), Math.min(32, parsed.height - 1)),
    topRight: sample(Math.min(96, parsed.width - 1), Math.min(32, parsed.height - 1)),
    bottomLeft: sample(Math.min(32, parsed.width - 1), Math.min(96, parsed.height - 1)),
    bottomRight: sample(Math.min(96, parsed.width - 1), Math.min(96, parsed.height - 1)),
    center: sample(Math.trunc(parsed.width / 2), Math.trunc(parsed.height / 2)),
  };
  let exactMismatches = 0;
  if (parsed.rgb.length === expected.rgb.length) {
    for (let i = 0; i < parsed.rgb.length; i++) {
      if (parsed.rgb[i] !== expected.rgb[i]) exactMismatches++;
    }
    if (exactMismatches > 0) errors.push(`pixel byte mismatches: ${exactMismatches}`);
  }
  const rgbSha256 = createHash("sha256").update(parsed.rgb).digest("hex");
  return {
    ok: errors.length === 0,
    width: parsed.width,
    height: parsed.height,
    rgbSha256,
    exactMismatches,
    samples,
    errors,
  };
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

export function auditVirtioGpuSources(nativeDir: string = dirname(fileURLToPath(import.meta.url))): DryRunReport {
  const errors: string[] = [];
  const driverPath = join(nativeDir, "o1_virtio_gpu_driver.kotoba");
  const harnessPath = join(nativeDir, "o1_virtio_gpu_harness.kotoba");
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
      mutantCount: VIRTIO_GPU_MUTANTS.length,
      claimCeiling: CLAIM_CEILING,
      errors,
    };
  }

  const drv = readFileSync(driverPath, "utf8");
  const hrn = readFileSync(harnessPath, "utf8");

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
  if (DRIVER_EXPORTS.length > 8) errors.push(`driver exports ${DRIVER_EXPORTS.length} (max 8)`);

  // ADR 0400 PCI port allowlist: only 0xcf8 (3320) and 0xcfc (3324).
  for (const m of drv.matchAll(/\(kernel-(?:in|out)-u32\s+(\d+)/g)) {
    const port = Number(m[1]);
    if (port !== 3320 && port !== 3324) errors.push(`driver uses non-ADR-0400 port ${port}`);
  }

  // Modern virtio-gpu PCI ID (1af4:1050 = 273685236).
  if (!drv.includes(String(VIRTIO_GPU_PCI_ID_DEC))) {
    errors.push(`driver missing modern virtio-gpu PCI ID ${VIRTIO_GPU_PCI_ID_DEC}`);
  }

  // Expected framebuffer checksum must match harness.
  const expected = buildExpectedFrame();
  if (expected.fnv1aI64 !== EXPECTED_FB_FNV1A_I64) errors.push("FNV-1a constant mismatch");
  if (expected.rgbSha256 !== EXPECTED_RGB_SHA256) errors.push("RGB SHA-256 constant mismatch");
  if (expected.ppmSha256 !== EXPECTED_PPM_SHA256) errors.push("PPM SHA-256 constant mismatch");
  if (!hrn.includes(EXPECTED_FB_FNV1A_I64.toString())) {
    errors.push(`harness missing FNV-1a constant ${EXPECTED_FB_FNV1A_I64}`);
  }

  // Harness extern ceiling (<= 16 per Amu object route).
  const externCount = [...hrn.matchAll(/^\(defn- extern-[a-z0-9_]+ /gm)].length;
  if (externCount > 16) errors.push(`harness declares ${externCount} externs (max 16)`);

  // Every mutant target must match inside driver exactly once.
  for (const mut of VIRTIO_GPU_MUTANTS) {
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
    mutantCount: VIRTIO_GPU_MUTANTS.length,
    claimCeiling: CLAIM_CEILING,
    errors,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const ppmArg = process.argv[2];
  if (ppmArg) {
    const res = verifyPpmFrame(readFileSync(ppmArg));
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (!res.ok) process.exit(1);
  } else {
    const report = auditVirtioGpuSources();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.errors.length > 0) process.exit(1);
  }
}
