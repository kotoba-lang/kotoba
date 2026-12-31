// Offline synthetic Qwen3.8 GGUF header generator and native contract vector
// builders for qwen35-gguf-kv-scan-v1.edn and qwen35-tensor-table-bind-v1.edn
// (kotoba-lang/aiueos#406). Ports os/aiueos/tests/make_qwen35_header_fixture.py
// directly into TypeScript with fail-closed SHA-256 verification and zero
// external egress. Note: the 11 MB Bonsai-2 HuggingFace file remains external.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  type ContractSpec,
  type EdnValue,
  hexToBytes,
  mapGet,
  type PreparedVector,
} from "./edn.mts";

export const GGUF_SYNTHETIC_CONTRACTS: readonly ContractSpec[] = [
  { contractFile: "qwen35-gguf-kv-scan-v1.edn", objectFile: "qwen35-gguf-kv-scan.o", symbol: "kotoba_aiueos_qwen35_gguf_kv_scan", arity: 4, kind: "single" },
  { contractFile: "qwen35-tensor-table-bind-v1.edn", objectFile: "qwen35-tensor-table-bind.o", symbol: "kotoba_aiueos_qwen35_tensor_table_bind", arity: 5, kind: "single" },
];

const TENSOR_COUNT = 866;
const METADATA_COUNT = 50;
const METADATA_END = 10_945_379;
const TENSOR_INFO_END = 10_996_621;
const DATA_OFFSET = 10_996_640;
const PINNED_META_SHA256 = "3d8de66dcd73318a4a8b176934eba1db2d3fadf39b51da8fea431e6b79260196";
const PINNED_FULL_SHA256 = "fd9e9cb08cd7b6e353b1f93f574097fc0c1a1a3d15915fae54d8fcafc65edc52";
const PINNED_KV_PLAN_SHA256 = "9c94a301a1f73351894a2b98d62329bd6aa02f41f8ffd9528ec2daecba65ca46";

const U32 = 4;
const I32 = 5;
const F32 = 6;
const STRING = 8;
const ARRAY = 9;

const u32Le = (v: number): Buffer => {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
};

const i32Le = (v: number): Buffer => {
  const b = Buffer.allocUnsafe(4);
  b.writeInt32LE(v, 0);
  return b;
};

const f32Le = (v: number): Buffer => {
  const b = Buffer.allocUnsafe(4);
  b.writeFloatLE(v, 0);
  return b;
};

const u64Le = (v: number | bigint): Buffer => {
  const b = Buffer.allocUnsafe(8);
  b.writeBigUInt64LE(BigInt(v), 0);
  return b;
};

const ggufStr = (s: string): Buffer => {
  const enc = Buffer.from(s, "utf8");
  return Buffer.concat([u64Le(enc.length), enc]);
};

const kv = (k: string, t: number, val: Buffer): Buffer => Buffer.concat([ggufStr(k), u32Le(t), val]);
const kvStr = (k: string, v: string): Buffer => kv(k, STRING, ggufStr(v));
const kvU32 = (k: string, v: number): Buffer => kv(k, U32, u32Le(v));
const kvI32 = (k: string, v: number): Buffer => kv(k, I32, i32Le(v));
const kvF32 = (k: string, v: number): Buffer => kv(k, F32, f32Le(v));
const arrayHdr = (k: string, et: number, n: number): Buffer =>
  Buffer.concat([ggufStr(k), u32Le(ARRAY), u32Le(et), u64Le(n)]);

const MATRIX_TYPES_HEX =
  "0c0a17171113130808000c12161210100808000c1212151616080800170c0c0a0c12161615161616160808001515" +
  "121616120808001712121616110808001515120a0c0a161612101016160808000b16101111100808001516121111" +
  "100808000b15120a0c1010101210101113080800121610131d1308080012100a1d10130808001215100a0c1d1310" +
  "16151110100808001611121013100808000b0a0a161011080800120c15100c161110121515121508080015151212" +
  "120b080800151212151215080800151515150d15121215120b121208080012151215150b08080017121512151508" +
  "0800151717150d1512151515121212080800151515121216080800121512121112080800150c17120d1616121215" +
  "121612080800151215161612080800151215151212080800150c17120d1516121212151212080800151212151212" +
  "080800151216151215080800121517120c1512151212151215080800151212151515080800151212121215080800" +
  "150c0c150c1212151212121212080800151615121212080800121215121612080800150c15120c12121216151212" +
  "12080800150a15151215080800151212151212080800170c17150d15121512121512150808001712121512150808" +
  "00171212171515080800150c17120c1712151515171517080800171512171717080800171515171717080800170c" +
  "17120d1717171515171717080800171515171717080800151215151717080800170c17170d0c170c080e0e080e0e" +
  "0e0e";

const TYPE_LAYOUT: Record<number, readonly [number, number]> = {
  0: [1, 4], 8: [32, 34], 10: [256, 84], 11: [256, 110], 12: [256, 144],
  13: [256, 176], 14: [256, 210], 16: [256, 66], 17: [256, 74], 18: [256, 98],
  19: [256, 50], 21: [256, 110], 22: [256, 82], 23: [256, 136], 29: [256, 56],
};

const layerRows = (index: number): [string, number[]][] => {
  const p = `blk.${index}.`;
  if (index === 64) {
    return [
      [p + "attn_k.weight", [5120, 1024]], [p + "attn_k_norm.weight", [256]],
      [p + "attn_norm.weight", [5120]], [p + "attn_output.weight", [6144, 5120]],
      [p + "attn_q.weight", [5120, 12288]], [p + "attn_q_norm.weight", [256]],
      [p + "attn_v.weight", [5120, 1024]], [p + "ffn_down.weight", [17408, 5120]],
      [p + "ffn_gate.weight", [5120, 17408]], [p + "ffn_up.weight", [5120, 17408]],
      [p + "nextn.eh_proj.weight", [10240, 5120]], [p + "nextn.enorm.weight", [5120]],
      [p + "nextn.hnorm.weight", [5120]], [p + "nextn.shared_head_norm.weight", [5120]],
      [p + "post_attention_norm.weight", [5120]],
    ];
  }
  if ((index + 1) % 4 === 0) {
    return [
      [p + "attn_k.weight", [5120, 1024]], [p + "attn_k_norm.weight", [256]],
      [p + "attn_norm.weight", [5120]], [p + "attn_output.weight", [6144, 5120]],
      [p + "attn_q.weight", [5120, 12288]], [p + "attn_q_norm.weight", [256]],
      [p + "attn_v.weight", [5120, 1024]], [p + "ffn_down.weight", [17408, 5120]],
      [p + "ffn_gate.weight", [5120, 17408]], [p + "ffn_up.weight", [5120, 17408]],
      [p + "post_attention_norm.weight", [5120]],
    ];
  }
  return [
    [p + "attn_gate.weight", [5120, 6144]], [p + "attn_norm.weight", [5120]],
    [p + "attn_qkv.weight", [5120, 10240]], [p + "ffn_down.weight", [17408, 5120]],
    [p + "ffn_gate.weight", [5120, 17408]], [p + "ffn_up.weight", [5120, 17408]],
    [p + "post_attention_norm.weight", [5120]], [p + "ssm_a", [48]],
    [p + "ssm_alpha.weight", [5120, 48]], [p + "ssm_beta.weight", [5120, 48]],
    [p + "ssm_conv1d.weight", [4, 10240]], [p + "ssm_dt.bias", [48]],
    [p + "ssm_norm.weight", [128]], [p + "ssm_out.weight", [6144, 5120]],
  ];
};

export type TensorRecordOffset = {
  nameLenOff: number;
  nameOff: number;
  ndimsOff: number;
  dim0Off: number;
  typeOff: number;
  dataOff: number;
};

export type SyntheticGgufFixture = {
  full: Buffer;
  table: Buffer;
  blockCountValueOffset: number;
  recordOffsets: TensorRecordOffset[];
};

export const buildSyntheticQwen38Gguf = (): SyntheticGgufFixture => {
  const entries: Buffer[] = [
    kvStr("general.architecture", "qwen35"),
    kvStr("general.type", "model"),
    kvI32("general.sampling.top_k", 20),
    kvF32("general.sampling.top_p", 0.95),
    kvF32("general.sampling.temp", 1.0),
    kvStr("general.name", "Qwen3.8-27B"),
    kvStr("general.basename", "Qwen3.8-27B"),
    kvStr("general.description", "Renewal of the beloved Qwen model, delivering unmatched intelligence density."),
    kvStr("general.quantized_by", "Unsloth"),
    kvStr("general.size_label", "27B"),
    kvStr("general.license", "apache-2.0"),
    kvStr("general.repo_url", "https://huggingface.co/unsloth"),
    kvU32("general.base_model.count", 1),
    kvStr("general.base_model.0.name", "Qwen3.8 27B"),
    kvStr("general.base_model.0.organization", "Qwen"),
    kvStr("general.base_model.0.repo_url", "https://huggingface.co/Qwen/Qwen3.8-27B"),
    Buffer.concat([arrayHdr("general.tags", STRING, 1), ggufStr("unsloth")]),
    kvU32("qwen35.block_count", 65),
    kvU32("qwen35.context_length", 262_144),
    kvU32("qwen35.embedding_length", 5_120),
    kvU32("qwen35.feed_forward_length", 17_408),
    kvU32("qwen35.attention.head_count", 24),
    kvU32("qwen35.attention.head_count_kv", 4),
    Buffer.concat([arrayHdr("qwen35.rope.dimension_sections", I32, 4), i32Le(11), i32Le(11), i32Le(10), i32Le(0)]),
    kvF32("qwen35.rope.freq_base", 10_000_000.0),
    kvF32("qwen35.attention.layer_norm_rms_epsilon", 1e-6),
    kvU32("qwen35.attention.key_length", 256),
    kvU32("qwen35.attention.value_length", 256),
    kvU32("qwen35.nextn_predict_layers", 1),
    kvU32("qwen35.ssm.conv_kernel", 4),
    kvU32("qwen35.ssm.state_size", 128),
    kvU32("qwen35.ssm.group_count", 16),
    kvU32("qwen35.ssm.time_step_rank", 48),
    kvU32("qwen35.ssm.inner_size", 6_144),
    kvU32("qwen35.full_attention_interval", 4),
    kvU32("qwen35.rope.dimension_count", 64),
    kvStr("tokenizer.ggml.model", "gpt2"),
    kvStr("tokenizer.ggml.pre", "qwen35"),
    Buffer.concat([arrayHdr("tokenizer.ggml.tokens", STRING, 248_320), Buffer.alloc(8 * 248_320)]),
    Buffer.concat([arrayHdr("tokenizer.ggml.token_type", I32, 248_320), Buffer.alloc(4 * 248_320)]),
    Buffer.concat([arrayHdr("tokenizer.ggml.merges", STRING, 247_587), Buffer.alloc(8 * 247_587)]),
    kvU32("tokenizer.ggml.eos_token_id", 248_046),
    kvU32("tokenizer.ggml.padding_token_id", 248_055),
    kvU32("tokenizer.ggml.bos_token_id", 248_044),
    kvU32("general.quantization_version", 2),
    kvU32("general.file_type", 23),
    kvStr("quantize.imatrix.file", "Qwen3.8-27B-GGUF/imatrix_unsloth.gguf"),
    kvU32("quantize.imatrix.entries_count", 496),
    kvU32("quantize.imatrix.chunks_count", 1_251),
  ];
  let blockCountValueOffset = 24;
  for (let i = 0; i < 17; i++) blockCountValueOffset += entries[i].length;
  blockCountValueOffset += 8 + "qwen35.block_count".length + 4;

  const fixedLen = 24 + entries.reduce((acc, b) => acc + b.length, 0);
  const padOverhead = 8 + "tokenizer.chat_template".length + 4 + 8;
  const padding = METADATA_END - fixedLen - padOverhead;
  if (padding < 0) throw new Error(`negative chat_template padding: ${padding}`);
  entries.push(kvStr("tokenizer.chat_template", "x".repeat(padding)));

  const rows: [string, number[]][] = [
    ["output.weight", [5120, 248320]],
    ["output_norm.weight", [5120]],
    ["token_embd.weight", [5120, 248320]],
  ];
  for (let i = 0; i < 65; i++) rows.push(...layerRows(i));
  if (rows.length !== TENSOR_COUNT) throw new Error(`expected ${TENSOR_COUNT} rows, got ${rows.length}`);

  const matrixTypes = hexToBytes(MATRIX_TYPES_HEX);
  let mIdx = 0;
  let dataOffset = 0n;
  let relPos = 0;
  const tableParts: Buffer[] = [];
  const recordOffsets: TensorRecordOffset[] = [];
  for (const [name, dims] of rows) {
    const tType = dims.length === 1 ? 0 : matrixTypes[mIdx++];
    const [block, blockBytes] = TYPE_LAYOUT[tType];
    const elems = dims.reduce((a, b) => a * b, 1);
    if (elems % block !== 0) throw new Error(`${name}: ${elems} not divisible by ${block}`);
    const storage = BigInt(elems / block) * BigInt(blockBytes);
    const nameBuf = ggufStr(name);
    const dimBufs = dims.map((d) => u64Le(d));
    const rec = Buffer.concat([nameBuf, u32Le(dims.length), ...dimBufs, u32Le(tType), u64Le(dataOffset)]);
    const ndimsOff = relPos + nameBuf.length;
    const dim0Off = ndimsOff + 4;
    const typeOff = dim0Off + 8 * dims.length;
    recordOffsets.push({
      nameLenOff: relPos,
      nameOff: relPos + 8,
      ndimsOff,
      dim0Off,
      typeOff,
      dataOff: typeOff + 4,
    });
    tableParts.push(rec);
    relPos += rec.length;
    dataOffset = (dataOffset + storage + 31n) & ~31n;
  }
  const full = Buffer.concat([
    Buffer.from("GGUF", "ascii"),
    u32Le(3),
    u64Le(TENSOR_COUNT),
    u64Le(METADATA_COUNT),
    ...entries,
    ...tableParts,
    Buffer.alloc(DATA_OFFSET - TENSOR_INFO_END),
  ]);
  if (full.length !== DATA_OFFSET) throw new Error(`unexpected GGUF length ${full.length}`);
  const metaSha = createHash("sha256").update(full.subarray(0, METADATA_END)).digest("hex");
  if (metaSha !== PINNED_META_SHA256) throw new Error(`metadata sha256 mismatch: ${metaSha}`);
  const fullSha = createHash("sha256").update(full).digest("hex");
  if (fullSha !== PINNED_FULL_SHA256) throw new Error(`full header sha256 mismatch: ${fullSha}`);
  return {
    full,
    table: full.subarray(METADATA_END, DATA_OFFSET),
    blockCountValueOffset,
    recordOffsets,
  };
};

const wordsLe = (words: readonly number[]): Uint8Array => {
  const b = Buffer.allocUnsafe(words.length * 4);
  for (let i = 0; i < words.length; i++) b.writeUInt32LE(words[i] >>> 0, i * 4);
  return new Uint8Array(b);
};

export const prepareGgufSyntheticContract = async (
  spec: ContractSpec,
  contract: EdnValue,
  osDir: string,
  fullSlot: number,
  tableSlot: number,
  fixture: SyntheticGgufFixture,
): Promise<PreparedVector[]> => {
  const exported = mapGet(mapGet(contract, "native"), "export");
  if (exported !== spec.symbol) {
    throw new Error(`${spec.contractFile}: export mismatch (${String(exported)} != ${spec.symbol})`);
  }

  if (spec.contractFile === "qwen35-gguf-kv-scan-v1.edn") {
    const planPath = path.join(osDir, "tests/fixtures/qwen35-kv-plan.bin");
    const committedPlan = await readFile(planPath);
    if (committedPlan.length !== 128) {
      throw new Error(`qwen35-kv-plan.bin: length ${committedPlan.length} != 128`);
    }
    const planSha = createHash("sha256").update(committedPlan).digest("hex");
    if (planSha !== PINNED_KV_PLAN_SHA256) {
      throw new Error(`qwen35-kv-plan.bin: sha256 ${planSha} != pinned ${PINNED_KV_PLAN_SHA256}`);
    }
    const mk = (
      name: string,
      opts: { args?: string[]; patch?: [number, number][]; expected: number; checkPlan?: boolean },
    ): PreparedVector => ({
      vectorName: name,
      imageBytes: DATA_OFFSET + 128,
      copyFileSlot: { slot: fullSlot, offset: 0 },
      patches: (opts.patch ?? []).map(([offset, byte]) => ({ offset, bytes: new Uint8Array([byte]) })),
      steps: [{
        symbol: spec.symbol,
        args: opts.args ?? ["@0", String(DATA_OFFSET), `@${DATA_OFFSET}`, "128"],
        expected: BigInt(opts.expected),
        expectMemory: opts.checkPlan ? [{ label: "plan", offset: DATA_OFFSET, bytes: new Uint8Array(committedPlan) }] : [],
      }],
    });
    return [
      mk("qwen38-admitted-128-byte-workspace", { expected: 0, checkPlan: true }),
      mk("null-base", { args: ["0", String(DATA_OFFSET), `@${DATA_OFFSET}`, "128"], expected: -1 }),
      mk("null-plan", { args: ["@0", String(DATA_OFFSET), "0", "128"], expected: -2 }),
      mk("plan-len-127", { args: ["@0", String(DATA_OFFSET), `@${DATA_OFFSET}`, "127"], expected: -3 }),
      mk("accessible-23", { args: ["@0", "23", `@${DATA_OFFSET}`, "128"], expected: -4 }),
      mk("bad-magic", { patch: [[0, 0x48]], expected: -5 }),
      mk("version-2", { patch: [[4, 0x02]], expected: -6 }),
      mk("tensors-865", { patch: [[8, 0x61]], expected: -7 }),
      mk("pairs-49", { patch: [[16, 0x31]], expected: -8 }),
      mk("high-bit-key-len", { patch: [[31, 0x80]], expected: -9 }),
      mk("arch-not-string", { patch: [[52, 0x04]], expected: -100 }),
      mk("arch-qwen34", { patch: [[69, 0x34]], expected: -200 }),
      mk("block-count-66-full-walk", { patch: [[fixture.blockCountValueOffset, 0x42]], expected: -51 }),
    ];
  }

  if (spec.contractFile === "qwen35-tensor-table-bind-v1.edn") {
    const tableLen = fixture.table.length; // 51261
    const planOff = 51_264;
    const rec0 = fixture.recordOffsets[0];
    const rec1 = fixture.recordOffsets[1];
    const mk = (
      name: string,
      opts: {
        args?: string[];
        patch?: [number, number][];
        expected: number;
        expectMemory?: { label: string; offset: number; bytes: Uint8Array }[];
      },
    ): PreparedVector => ({
      vectorName: name,
      imageBytes: planOff + 28_160,
      copyFileSlot: { slot: tableSlot, offset: 0 },
      patches: (opts.patch ?? []).map(([offset, byte]) => ({ offset, bytes: new Uint8Array([byte]) })),
      steps: [{
        symbol: spec.symbol,
        args: opts.args ?? ["@0", String(tableLen), String(METADATA_END), `@${planOff}`, "28160"],
        expected: BigInt(opts.expected),
        expectMemory: opts.expectMemory ?? [],
      }],
    });
    return [
      mk("qwen38-tensor-table-admitted", {
        expected: 0,
        expectMemory: [
          { label: "header", offset: planOff, bytes: wordsLe([866, DATA_OFFSET, 0, 32, TENSOR_INFO_END, 0, 48, 16]) },
          { label: "slot0-output-weight", offset: planOff + 32, bytes: wordsLe([27, 65, 12, 5120, 248320, DATA_OFFSET, 0, 715161600]) },
          { label: "tail", offset: planOff + 28_144, bytes: wordsLe([METADATA_END, 866, 0, 0]) },
        ],
      }),
      mk("null-table", { args: ["0", String(tableLen), String(METADATA_END), `@${planOff}`, "28160"], expected: -1 }),
      mk("null-plan", { args: ["@0", String(tableLen), String(METADATA_END), "0", "28160"], expected: -2 }),
      mk("plan-len-28156", { args: ["@0", String(tableLen), String(METADATA_END), `@${planOff}`, "28156"], expected: -3 }),
      mk("unknown-metadata-end", { args: ["@0", String(tableLen), String(METADATA_END + 1), `@${planOff}`, "28160"], expected: -4 }),
      mk("short-limit-1000", { args: ["@0", "1000", String(METADATA_END), `@${planOff}`, "28160"], expected: -5 }),
      mk("name-len-past-window", { patch: [[rec0.nameLenOff + 7, 0x80]], expected: -10 }),
      mk("invalid-ggml-type", { patch: [[rec0.typeOff, 99]], expected: -13 }),
      mk("misaligned-offset", { patch: [[rec1.dataOff, fixture.table[rec1.dataOff] ^ 0x20]], expected: -16 }),
      mk("unknown-role-name", { patch: [[rec0.nameOff, fixture.table[rec0.nameOff] ^ 0x01]], expected: -18 }),
      mk("wrong-dim", { patch: [[rec0.dim0Off, fixture.table[rec0.dim0Off] ^ 0x01]], expected: -20 }),
      mk("wrong-model-type", { patch: [[rec0.typeOff, 0]], expected: -21 }),
    ];
  }

  throw new Error(`no synthetic GGUF builder for ${spec.contractFile}`);
};
