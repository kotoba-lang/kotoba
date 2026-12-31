// Argument builders for the 9 standalone reproduced Qwen3.5 AIUEOS kernel
// objects (matches os/aiueos/scripts/verify-admissions.cljk verbatim).
import {
  asBigInt,
  asMap,
  asNum,
  asStr,
  asVec,
  type ContractSpec,
  type EdnValue,
  hasKey,
  hexToBytes,
  kwName,
  mapGet,
  type MemoryExpect,
  type MemoryPatch,
  type PreparedVector,
  writeLe,
} from "./edn.mts";

export const rowBytes = (qtype: number, count: number): number => {
  switch (qtype) {
    case 0: return count * 4;
    case 8: return Math.trunc(count / 32) * 34;
    case 10: return Math.trunc(count / 256) * 84;
    case 11: return Math.trunc(count / 256) * 110;
    case 12: return Math.trunc(count / 256) * 144;
    case 13: return Math.trunc(count / 256) * 176;
    case 14: return Math.trunc(count / 256) * 210;
    case 16: return Math.trunc(count / 256) * 66;
    case 17: return Math.trunc(count / 256) * 74;
    case 18: return Math.trunc(count / 256) * 98;
    case 19: return Math.trunc(count / 256) * 50;
    case 21: return Math.trunc(count / 256) * 110;
    case 22: return Math.trunc(count / 256) * 82;
    case 23: return Math.trunc(count / 256) * 136;
    case 29: return Math.trunc(count / 256) * 56;
    case 30: return count * 2;
    case 143: return Math.trunc(count / 128) * 28;
    case 15: return Math.trunc(count / 256) * 176;
    default: throw new Error(`no row byte count for qtype ${qtype}`);
  }
};

const ptrOrOverride = (v: EdnValue, key: string, defaultOffset: number): string =>
  hasKey(v, key) ? String(asBigInt(mapGet(v, key))) : `@${defaultOffset}`;

const arenaPlanPrepare = (
  contract: EdnValue,
  v: EdnValue,
  spec: ContractSpec,
  baseSlots: ReadonlyMap<number, bigint>,
  regionKeys: readonly [string, string][],
  expectSpecs: readonly [string, string, string][],
): PreparedVector => {
  const m = mapGet(mapGet(contract, "verification"), "memory");
  const imgBytes = asNum(mapGet(m, "image-bytes"));
  const arenaOff = asNum(mapGet(m, "arena-offset"));
  const arenaBytes = asBigInt(mapGet(m, "arena-bytes"));
  const planOff = asNum(mapGet(m, "plan-offset"));
  const name = kwName(mapGet(v, "name")) ?? "unnamed";

  const patches: MemoryPatch[] = [];
  for (const [regionKey, hexKey] of regionKeys) {
    const hx = mapGet(v, hexKey);
    if (typeof hx === "string" && hx.length > 0) {
      patches.push({ offset: arenaOff + asNum(mapGet(m, regionKey)), bytes: hexToBytes(hx) });
    }
  }
  const slots = new Map<number, bigint>(baseSlots);
  const override = mapGet(v, "plan-override");
  if (override !== undefined) {
    for (const [ok, ov] of asMap(override).entries) {
      slots.set(asNum(ok), asBigInt(ov));
    }
  }
  const plan = new Uint8Array(96);
  for (const [slot, val] of slots.entries()) {
    writeLe(plan, slot, val, slot < 8 ? 4 : 8);
  }
  patches.push({ offset: planOff, bytes: plan });

  const expectMemory: MemoryExpect[] = [];
  for (const [label, regionKey, hexKey] of expectSpecs) {
    const hx = mapGet(v, hexKey);
    if (typeof hx === "string") {
      expectMemory.push({ label, offset: arenaOff + asNum(mapGet(m, regionKey)), bytes: hexToBytes(hx) });
    }
  }
  const args = [
    ptrOrOverride(v, "arena-override", arenaOff),
    String(arenaBytes),
    ptrOrOverride(v, "plan-base-override", planOff),
    String(hasKey(v, "plan-length") ? asBigInt(mapGet(v, "plan-length")) : 96n),
  ];
  return {
    vectorName: name,
    imageBytes: imgBytes,
    patches,
    steps: [{ symbol: spec.symbol, args, expected: asBigInt(mapGet(v, "expected")), expectMemory }],
  };
};

export const prepareQwen35Vector = (
  contract: EdnValue,
  v: EdnValue,
  spec: ContractSpec,
): PreparedVector | null => {
  const fmt = kwName(mapGet(contract, "format"));
  const m = mapGet(mapGet(contract, "verification"), "memory");
  const name = kwName(mapGet(v, "name")) ?? "unnamed";
  const expected = asBigInt(mapGet(v, "expected"));

  if (fmt === "aiueos.qwen35-gguf-header-valid/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const header = hexToBytes(asStr(mapGet(v, "header-hex")));
    if (header.length !== 24) throw new Error(`${spec.contractFile}:${name}: header-hex is not 24 bytes`);
    const args = [
      ptrOrOverride(v, "base-override", 0),
      String(asBigInt(mapGet(v, "accessible"))),
      String(asBigInt(mapGet(v, "artifact"))),
    ];
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: [{ offset: 0, bytes: header }],
      steps: [{ symbol: spec.symbol, args, expected, expectMemory: [] }],
    };
  }

  if (fmt === "aiueos.qwen35-dot-f32/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const leftOff = asNum(mapGet(m, "left-offset"));
    const rightOff = asNum(mapGet(m, "right-offset"));
    const left = hexToBytes(asStr(mapGet(v, "left-hex")));
    const right = hexToBytes(asStr(mapGet(v, "right-hex")));
    const count = hasKey(v, "count-override") ? asBigInt(mapGet(v, "count-override")) : asBigInt(mapGet(v, "count"));
    const defaultLen = 4n * (count > 0n ? count : 0n);
    const aLen = mapGet(v, "a-len-override") ?? mapGet(v, "len-override");
    const bLen = mapGet(v, "b-len-override") ?? mapGet(v, "len-override");
    const patches: MemoryPatch[] = [];
    if (left.length > 0) patches.push({ offset: leftOff, bytes: left });
    if (right.length > 0) patches.push({ offset: rightOff, bytes: right });
    const args = [
      `@${leftOff}`,
      String(aLen !== undefined ? asBigInt(aLen) : defaultLen),
      `@${rightOff}`,
      String(bLen !== undefined ? asBigInt(bLen) : defaultLen),
      String(count),
    ];
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches,
      steps: [{ symbol: spec.symbol, args, expected, expectMemory: [] }],
    };
  }

  if (fmt === "aiueos.qwen35-dequant-row/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const srcOff = asNum(mapGet(m, "src-offset"));
    const dstOff = asNum(mapGet(m, "dst-offset"));
    const qtype = asNum(mapGet(v, "qtype"));
    const count = asNum(mapGet(v, "count"));
    const row = hexToBytes(asStr(mapGet(v, "row-hex")));
    const srcLen = hasKey(v, "src-len-override") ? asBigInt(mapGet(v, "src-len-override")) : BigInt(rowBytes(qtype, count));
    const dstLen = hasKey(v, "dst-len-override") ? asBigInt(mapGet(v, "dst-len-override")) : BigInt(count * 4);
    const expectMemory: MemoryExpect[] = [];
    const er = mapGet(v, "expect-row-hex");
    if (typeof er === "string") expectMemory.push({ label: "row", offset: dstOff, bytes: hexToBytes(er) });
    const args = [
      String(qtype),
      ptrOrOverride(v, "src-base-override", srcOff),
      String(srcLen),
      ptrOrOverride(v, "dst-base-override", dstOff),
      String(dstLen),
    ];
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: row.length > 0 ? [{ offset: srcOff, bytes: row }] : [],
      steps: [{ symbol: spec.symbol, args, expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.qwen35-activation/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const aOff = asNum(mapGet(m, "a-offset"));
    const bOff = asNum(mapGet(m, "b-offset"));
    const hOff = asNum(mapGet(m, "h-offset"));
    const mode = asBigInt(mapGet(v, "mode"));
    const count = asBigInt(mapGet(v, "count"));
    const posCount = count > 0n ? count : 0n;
    const a = hexToBytes(asStr(mapGet(v, "a-hex")));
    const b = hexToBytes(asStr(mapGet(v, "b-hex")));
    const h = hexToBytes(asStr(mapGet(v, "h-hex")));
    const patches: MemoryPatch[] = [];
    if (a.length > 0) patches.push({ offset: aOff, bytes: a });
    if (b.length > 0) patches.push({ offset: bOff, bytes: b });
    if (h.length > 0) patches.push({ offset: hOff, bytes: h });
    const aPtr = ptrOrOverride(v, "a-base-override", aOff);
    const bPtr = ptrOrOverride(v, "b-base-override", bOff);
    const hPtr = hasKey(v, "h-base-override")
      ? String(asBigInt(mapGet(v, "h-base-override")))
      : mode === 5n || mode === 6n ? `@${hOff}` : "0";
    const aLen = String(posCount * 4n);
    const bLen = String(mode === 4n ? posCount * 4n : mode === 5n || mode === 6n ? posCount * 16n : 0n);
    const hLen = String(hPtr !== "0" ? posCount * 12n : 0n);
    const expectMemory: MemoryExpect[] = [];
    const ea = mapGet(v, "expect-a-hex");
    if (typeof ea === "string") expectMemory.push({ label: "a", offset: aOff, bytes: hexToBytes(ea) });
    const eh = mapGet(v, "expect-h-hex");
    if (typeof eh === "string") expectMemory.push({ label: "h", offset: hOff, bytes: hexToBytes(eh) });
    // JUN-633 native ABI: (mode | channel<<8, a, a-len, b, b-len, h, h-len, count).
    // Modes 5 and 6 compute one channel per call; C loops ch = 0 .. count-1.
    if ((mode === 5n || mode === 6n) && expected === 0n) {
      const steps = Array.from({ length: Number(count) }, (_, i) => ({
        symbol: spec.symbol,
        args: [String(mode | (BigInt(i) << 8n)), aPtr, aLen, bPtr, bLen, hPtr, hLen, String(count)],
        expected: 0n,
        expectMemory: i === Number(count) - 1 ? expectMemory : [],
      }));
      return { vectorName: name, imageBytes: imgBytes, patches, steps };
    }
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches,
      steps: [{ symbol: spec.symbol, args: [String(mode), aPtr, aLen, bPtr, bLen, hPtr, hLen, String(count)], expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.qwen35-norm/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const aOff = asNum(mapGet(m, "a-offset"));
    const bOff = asNum(mapGet(m, "b-offset"));
    const outOff = asNum(mapGet(m, "out-offset"));
    const mode = asBigInt(mapGet(v, "mode"));
    const a = hexToBytes(asStr(mapGet(v, "a-hex")));
    const b = hexToBytes(asStr(mapGet(v, "b-hex")));
    const patches: MemoryPatch[] = [];
    if (a.length > 0) patches.push({ offset: aOff, bytes: a });
    if (b.length > 0) patches.push({ offset: bOff, bytes: b });
    const baseA = ptrOrOverride(v, "a-base-override", aOff);
    const baseB = ptrOrOverride(v, "b-base-override", bOff);
    const baseD = ptrOrOverride(v, "d-base-override", bOff);
    // JUN-633 native ABI: (mode | heads<<8, a, a-len, w, w-len, o, o-len, count).
    let args: string[];
    if (mode === 0n) {
      const c = asBigInt(mapGet(v, "count"));
      const posC = c > 0n ? c : 0n;
      args = ["0", baseA, String(posC * 4n), baseB, String(posC * 4n), `@${outOff}`, String(posC * 4n), String(c)];
    } else if (mode === 1n) {
      const heads = asBigInt(mapGet(v, "heads"));
      const width = asBigInt(mapGet(v, "width"));
      const aLen = heads > 0n && width > 0n ? heads * width * 4n : 0n;
      args = [String(1n | (heads << 8n)), baseA, String(aLen), "0", "0", "0", "0", String(width)];
    } else if (mode === 2n || mode === 3n) {
      const heads = asBigInt(mapGet(v, "heads"));
      const width = asBigInt(mapGet(v, "width"));
      const aLen = heads > 0n && width > 0n ? heads * width * 4n : 0n;
      const wLen = width > 0n ? width * 4n : 0n;
      args = [String(mode | (heads << 8n)), baseA, String(aLen), baseD, String(wLen), "0", "0", String(width)];
    } else {
      const c = asBigInt(mapGet(v, "width") ?? mapGet(v, "count"), 8n);
      args = [String(mode), baseA, String((c > 0n ? c : 0n) * 4n), "0", "0", "0", "0", String(c)];
    }
    const expectMemory: MemoryExpect[] = [];
    const eo = mapGet(v, "expect-out-hex");
    if (typeof eo === "string") expectMemory.push({ label: "out", offset: outOff, bytes: hexToBytes(eo) });
    const ea = mapGet(v, "expect-a-hex");
    if (typeof ea === "string") expectMemory.push({ label: "a", offset: aOff, bytes: hexToBytes(ea) });
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches,
      steps: [{ symbol: spec.symbol, args, expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.qwen35-hadamard/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const arenaOff = asNum(mapGet(m, "arena-offset"));
    const width = asNum(mapGet(v, "width"));
    const wb = width * 4;
    const input = hexToBytes(asStr(mapGet(v, "input-hex")));
    const signs = new Uint8Array(hexToBytes(asStr(mapGet(v, "signs-hex"))));
    if (input.length !== wb) throw new Error(`${spec.contractFile}:${name}: input-hex != width*4`);
    if (signs.length !== wb) throw new Error(`${spec.contractFile}:${name}: signs-hex != width*4`);
    const signPatch = mapGet(v, "sign-patch");
    if (signPatch !== undefined) {
      const [idx, word] = asVec(signPatch);
      writeLe(signs, asNum(idx) * 4, asBigInt(word), 4);
    }
    const perm = asVec(mapGet(v, "perm-override") ?? mapGet(v, "perm"));
    const outputOff = wb * 2;
    const arenaBytes = wb * 3;
    const planOff = arenaOff + arenaBytes;
    if (planOff + 64 > imgBytes) throw new Error(`${spec.contractFile}:${name}: arena exceeds image-bytes`);
    const plan = new Uint8Array(64);
    writeLe(plan, 0, hasKey(v, "mode-override") ? asBigInt(mapGet(v, "mode-override")) : asBigInt(mapGet(v, "mode")), 4);
    writeLe(plan, 4, asBigInt(mapGet(v, "reserved-4"), 0n), 4);
    writeLe(plan, 8, hasKey(v, "width-override") ? asBigInt(mapGet(v, "width-override")) : BigInt(width), 8);
    writeLe(plan, 16, 0n, 8);
    writeLe(plan, 24, BigInt(wb), 8);
    writeLe(plan, 32, hasKey(v, "output-offset-override") ? asBigInt(mapGet(v, "output-offset-override")) : BigInt(outputOff), 8);
    writeLe(plan, 40, asBigInt(perm[0]), 8);
    writeLe(plan, 48, asBigInt(perm[1]), 8);
    writeLe(plan, 56, asBigInt(perm[2]), 8);
    const expectMemory: MemoryExpect[] = [];
    const eo = mapGet(v, "expect-output-hex");
    if (typeof eo === "string") expectMemory.push({ label: "output", offset: arenaOff + outputOff, bytes: hexToBytes(eo) });
    const args = [
      ptrOrOverride(v, "arena-base-override", arenaOff),
      String(arenaBytes),
      ptrOrOverride(v, "plan-base-override", planOff),
      String(hasKey(v, "plan-len-override") ? asBigInt(mapGet(v, "plan-len-override")) : 64n),
    ];
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: [
        { offset: arenaOff, bytes: input },
        { offset: arenaOff + wb, bytes: signs },
        { offset: planOff, bytes: plan },
      ],
      steps: [{ symbol: spec.symbol, args, expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.qwen35-rope/v1") {
    const imgBytes = asNum(mapGet(m, "image-bytes"));
    const valOff = asNum(mapGet(m, "values-offset"));
    const heads = asNum(mapGet(v, "heads"));
    const inputHex = mapGet(v, "input-hex");
    const input = typeof inputHex === "string" ? hexToBytes(inputHex) : new Uint8Array(0);
    if (typeof inputHex === "string" && input.length !== heads * 1024) {
      throw new Error(`${spec.contractFile}:${name}: input-hex != heads*1024`);
    }
    if (valOff + input.length > imgBytes) throw new Error(`${spec.contractFile}:${name}: heads exceed image-bytes`);
    const expectMemory: MemoryExpect[] = [];
    const ev = mapGet(v, "expect-values-hex");
    if (typeof ev === "string") expectMemory.push({ label: "values", offset: valOff, bytes: hexToBytes(ev) });
    const args = [
      ptrOrOverride(v, "values-base-override", valOff),
      String(hasKey(v, "values-bytes-override") ? asBigInt(mapGet(v, "values-bytes-override")) : BigInt(heads * 1024)),
      String(heads),
      String(asBigInt(mapGet(v, "position"))),
    ];
    return {
      vectorName: name,
      imageBytes: imgBytes,
      patches: input.length > 0 ? [{ offset: valOff, bytes: input }] : [],
      steps: [{ symbol: spec.symbol, args, expected, expectMemory }],
    };
  }

  if (fmt === "aiueos.qwen35-recurrent-step/v1") {
    const slots = new Map<number, bigint>([
      [0, 0n], [4, 0n],
      [8, asBigInt(mapGet(v, "dim"))],
      [16, asBigInt(mapGet(m, "state"))],
      [24, asBigInt(mapGet(m, "key"))],
      [32, asBigInt(mapGet(m, "query"))],
      [40, asBigInt(mapGet(m, "value"))],
      [48, asBigInt(mapGet(m, "correction"))],
      [56, asBigInt(mapGet(m, "output"))],
      [64, asBigInt(mapGet(v, "decay-bits"))],
      [72, asBigInt(mapGet(v, "beta-bits"))],
      [80, 0n], [88, 0n],
    ]);
    return arenaPlanPrepare(
      contract, v, spec, slots,
      [["state", "state-hex"], ["key", "key-hex"], ["query", "query-hex"], ["value", "value-hex"]],
      [["state", "state", "expect-state-hex"], ["output", "output", "expect-output-hex"]],
    );
  }

  if (fmt === "aiueos.qwen35-attention/v1") {
    const mode = asBigInt(mapGet(v, "mode"));
    const slot40 = mode === 1n ? asBigInt(mapGet(m, "key")) : mode === 2n ? asBigInt(mapGet(m, "value")) : 0n;
    const slots = new Map<number, bigint>([
      [0, mode], [4, 0n],
      [8, asBigInt(mapGet(v, "heads"))],
      [16, 256n],
      [24, mode === 1n ? 0n : asBigInt(mapGet(m, "out"))],
      [32, asBigInt(mapGet(m, "qg"))],
      [40, slot40],
      [48, mode === 1n ? asBigInt(mapGet(m, "value")) : 0n],
      [56, mode === 1n ? asBigInt(mapGet(m, "query")) : 0n],
      [64, mode === 1n ? 1024n : 0n],
      [72, mode === 0n ? 0n : asBigInt(mapGet(v, "group"), 0n)],
      [80, mode === 1n ? asBigInt(mapGet(v, "position"), 0n) : 0n],
      [88, mode === 1n ? asBigInt(mapGet(m, "scratch")) : 0n],
    ]);
    return arenaPlanPrepare(
      contract, v, spec, slots,
      [["qg", "qg-hex"], ["query", "query-hex"], ["key", "key-hex"], ["value", "value-hex"]],
      [["qg", "qg", "expect-qg-hex"], ["out", "out", "expect-out-hex"]],
    );
  }

  return null;
};
