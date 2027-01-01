// Provenance-pinned native contract verifier for qwen35-matvec.o (both
// kotoba_aiueos_qwen35_matvec_check and kotoba_aiueos_qwen35_matvec_row).
// Reproduces byte-for-byte under pinned Amu 2d0978c2e6fb at fuel 16777216 and is
// recorded in native-reproduction.json while retaining SHA-256 + provenance.edn pins.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { rowBytes } from "./builders-qwen35.mts";
import {
  asBigInt,
  asNum,
  asStr,
  asVec,
  type ContractSpec,
  type EdnValue,
  hasKey,
  hexToBytes,
  kwName,
  mapGet,
  type MemoryPatch,
  parseEdn,
  type PreparedVector,
  type StepCall,
  writeLe,
} from "./edn.mts";

export const MATVEC_CONTRACT_FILE = "qwen35-matvec-v1.edn";
export const MATVEC_OBJECT_FILE = "qwen35-matvec.o";
export const MATVEC_PROVENANCE_FILE = "qwen35-matvec.o.provenance.edn";
export const MATVEC_PINNED_BYTES = 216584;
export const MATVEC_PINNED_SHA256 = "96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927";
export const MATVEC_PINNED_FUEL = 16777216;

export const MATVEC_CHECK_SPEC: ContractSpec = {
  contractFile: MATVEC_CONTRACT_FILE,
  objectFile: MATVEC_OBJECT_FILE,
  symbol: "kotoba_aiueos_qwen35_matvec_check",
  arity: 4,
  kind: "single",
};

export const MATVEC_ROW_SPEC: ContractSpec = {
  contractFile: MATVEC_CONTRACT_FILE,
  objectFile: MATVEC_OBJECT_FILE,
  symbol: "kotoba_aiueos_qwen35_matvec_row",
  arity: 7,
  kind: "single",
};

export const MATVEC_PROVENANCE_SPECS: readonly ContractSpec[] = [
  MATVEC_CHECK_SPEC,
  MATVEC_ROW_SPEC,
];

export const verifyMatvecProvenance = async (objectsDir: string): Promise<void> => {
  const objPath = path.join(objectsDir, MATVEC_OBJECT_FILE);
  const objBuf = await readFile(objPath);
  if (objBuf.length !== MATVEC_PINNED_BYTES) {
    throw new Error(`${MATVEC_OBJECT_FILE}: size ${objBuf.length} != pinned ${MATVEC_PINNED_BYTES}`);
  }
  const actualSha = createHash("sha256").update(objBuf).digest("hex");
  if (actualSha !== MATVEC_PINNED_SHA256) {
    throw new Error(`${MATVEC_OBJECT_FILE}: sha256 ${actualSha} != pinned ${MATVEC_PINNED_SHA256}`);
  }
  const provPath = path.join(objectsDir, MATVEC_PROVENANCE_FILE);
  const prov = parseEdn(await readFile(provPath, "utf8"));
  const primary = mapGet(mapGet(prov, "outputs"), "primary");
  const provSize = asNum(mapGet(primary, "size"));
  const provSha = asStr(mapGet(primary, "sha256"));
  const provCmd = asStr(mapGet(prov, "command"));
  if (provSize !== MATVEC_PINNED_BYTES) {
    throw new Error(`${MATVEC_PROVENANCE_FILE}: primary size ${provSize} != pinned ${MATVEC_PINNED_BYTES}`);
  }
  if (provSha !== MATVEC_PINNED_SHA256) {
    throw new Error(`${MATVEC_PROVENANCE_FILE}: primary sha256 ${provSha} != pinned ${MATVEC_PINNED_SHA256}`);
  }
  if (!provCmd.includes(`--fuel ${MATVEC_PINNED_FUEL}`)) {
    throw new Error(`${MATVEC_PROVENANCE_FILE}: command missing --fuel ${MATVEC_PINNED_FUEL}`);
  }
};

export type MatvecPrepared = {
  vectors: PreparedVector[];
  rowRefusalVectors: PreparedVector[];
  declaredReasons: Set<bigint>;
  unreachable: Set<bigint>;
  minVectors: number;
  minRowAssertions: number;
  rowAssertionCount: number;
};

export const prepareMatvecContract = (contract: EdnValue): MatvecPrepared => {
  const mem = mapGet(mapGet(contract, "verification"), "memory");
  const imageBytes = asNum(mapGet(mem, "image-bytes"));
  const arenaOffset = asNum(mapGet(mem, "arena-offset"));
  const floors = mapGet(mapGet(contract, "verification"), "floors");
  const minVectors = asNum(mapGet(floors, "minimum-vectors"), 1);
  const minRowAssertions = asNum(mapGet(floors, "minimum-memory-assertions"), 0);
  const unreachable = new Set(asVec(mapGet(contract, "unreachable-by-construction")).map((x) => asBigInt(x)));
  const declaredReasons = new Set<bigint>();
  for (const [k] of (mapGet(contract, "reasons") as { kind: "map"; entries: [EdnValue, EdnValue][] }).entries) {
    declaredReasons.add(asBigInt(k));
  }

  const vectors: PreparedVector[] = [];
  let rowAssertionCount = 0;

  for (const v of asVec(mapGet(contract, "vectors"))) {
    const name = kwName(mapGet(v, "name")) ?? "unnamed";
    const qtype = asNum(mapGet(v, "qtype"));
    const rows = asNum(mapGet(v, "rows"));
    const cols = asNum(mapGet(v, "cols"));
    const rb = rowBytes(qtype, cols);
    const weightsHex = mapGet(v, "weights-hex");
    const inputHex = mapGet(v, "input-hex");
    const weights = typeof weightsHex === "string" && weightsHex.length > 0 ? hexToBytes(weightsHex) : new Uint8Array(0);
    const input = typeof inputHex === "string" && inputHex.length > 0 ? hexToBytes(inputHex) : new Uint8Array(0);
    const weightsBytes = rows * rb;
    const inputOffset = weightsBytes;
    const outputOffset = inputOffset + cols * 4;
    const scratchOffset = outputOffset + rows * 4;
    const arenaBytes = scratchOffset + cols * 4;
    const planOffset = arenaOffset + arenaBytes;
    if (planOffset + 96 > imageBytes) {
      throw new Error(`${MATVEC_CONTRACT_FILE}:${name}: arena+plan ${planOffset + 96} > imageBytes ${imageBytes}`);
    }

    const plan = new Uint8Array(96);
    writeLe(plan, 0, BigInt(qtype), 4);
    writeLe(plan, 4, hasKey(v, "reserved-4") ? asBigInt(mapGet(v, "reserved-4")) : 0n, 4);
    writeLe(plan, 8, hasKey(v, "rows-override") ? asBigInt(mapGet(v, "rows-override")) : BigInt(rows), 8);
    writeLe(plan, 16, hasKey(v, "cols-override") ? asBigInt(mapGet(v, "cols-override")) : BigInt(cols), 8);
    writeLe(plan, 24, hasKey(v, "weights-offset-override") ? asBigInt(mapGet(v, "weights-offset-override")) : 0n, 8);
    writeLe(plan, 32, hasKey(v, "weights-bytes-override") ? asBigInt(mapGet(v, "weights-bytes-override")) : BigInt(weightsBytes), 8);
    writeLe(plan, 40, BigInt(inputOffset), 8);
    writeLe(plan, 48, BigInt(outputOffset), 8);
    writeLe(plan, 56, BigInt(scratchOffset), 8);
    const first = hasKey(v, "first-override")
      ? asNum(mapGet(v, "first-override"))
      : hasKey(v, "first")
        ? asNum(mapGet(v, "first"))
        : 0;
    const end = hasKey(v, "end-override")
      ? asNum(mapGet(v, "end-override"))
      : hasKey(v, "end")
        ? asNum(mapGet(v, "end"))
        : rows;
    writeLe(plan, 64, BigInt(first), 8);
    writeLe(plan, 72, BigInt(end), 8);
    writeLe(plan, 80, hasKey(v, "reserved-80") ? asBigInt(mapGet(v, "reserved-80")) : 0n, 8);
    writeLe(plan, 88, hasKey(v, "reserved-88") ? asBigInt(mapGet(v, "reserved-88")) : 0n, 8);

    const patches: MemoryPatch[] = [];
    if (weights.length > 0) patches.push({ offset: arenaOffset, bytes: weights });
    if (input.length > 0) patches.push({ offset: arenaOffset + inputOffset, bytes: input });
    patches.push({ offset: planOffset, bytes: plan });

    const expected = asBigInt(mapGet(v, "expected"));
    const checkArgs = [
      hasKey(v, "arena-base-override") ? String(asBigInt(mapGet(v, "arena-base-override"))) : `@${arenaOffset}`,
      String(arenaBytes),
      hasKey(v, "plan-base-override") ? String(asBigInt(mapGet(v, "plan-base-override"))) : `@${planOffset}`,
      hasKey(v, "plan-len-override") ? String(asBigInt(mapGet(v, "plan-len-override"))) : "96",
    ];
    const steps: StepCall[] = [
      { symbol: MATVEC_CHECK_SPEC.symbol, args: checkArgs, expected, expectMemory: [] },
    ];

    if (expected === 0n) {
      const expectHex = asStr(mapGet(v, "expect-output-hex"));
      const expectOut = hexToBytes(expectHex);
      if (expectOut.length !== rows * 4) {
        throw new Error(`${MATVEC_CONTRACT_FILE}:${name}: expect-output-hex len ${expectOut.length} != ${rows * 4}`);
      }
      const view = new DataView(expectOut.buffer, expectOut.byteOffset, expectOut.byteLength);
      for (let r = 0; r < rows; r++) {
        if (r < first || r >= end) {
          if (view.getUint32(r * 4, true) !== 0) {
            throw new Error(`${MATVEC_CONTRACT_FILE}:${name}: expected row ${r} outside [${first},${end}) to be 0`);
          }
          continue;
        }
        const expectedBits = BigInt(view.getUint32(r * 4, true));
        steps.push({
          symbol: MATVEC_ROW_SPEC.symbol,
          args: [
            String(qtype),
            `@${arenaOffset + r * rb}`,
            String(rb),
            `@${arenaOffset + inputOffset}`,
            String(cols * 4),
            `@${arenaOffset + scratchOffset}`,
            String(cols * 4),
          ],
          expected: expectedBits,
          expectMemory: [],
        });
        rowAssertionCount++;
      }
    }

    vectors.push({ vectorName: name, imageBytes, patches, steps });
  }

  const rowRefusalVectors: PreparedVector[] = [
    {
      vectorName: "row-null-weights",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["8", "0", "34", "@0", "128", "@128", "128"], expected: -1n, expectMemory: [] }],
    },
    {
      vectorName: "row-null-input",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["8", "@0", "34", "0", "128", "@128", "128"], expected: -2n, expectMemory: [] }],
    },
    {
      vectorName: "row-null-scratch",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["8", "@0", "34", "@64", "128", "0", "128"], expected: -2n, expectMemory: [] }],
    },
    {
      vectorName: "row-invalid-qtype-15",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["15", "@0", "34", "@64", "128", "@192", "128"], expected: -5n, expectMemory: [] }],
    },
    {
      vectorName: "row-input-len-2",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["8", "@0", "34", "@64", "2", "@192", "2"], expected: -6n, expectMemory: [] }],
    },
    {
      vectorName: "row-wrong-weights-len",
      imageBytes: 512,
      patches: [],
      steps: [{ symbol: MATVEC_ROW_SPEC.symbol, args: ["8", "@0", "33", "@64", "128", "@192", "128"], expected: -8n, expectMemory: [] }],
    },
  ];

  return {
    vectors,
    rowRefusalVectors,
    declaredReasons,
    unreachable,
    minVectors,
    minRowAssertions,
    rowAssertionCount,
  };
};
