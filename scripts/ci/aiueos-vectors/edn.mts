// EDN parser, typed accessors, and binary helpers for native AIUEOS contract
// vector verification (kotoba-lang/aiueos#406). Pure Node 24 erasable TS.

export type EdnValue =
  | null
  | boolean
  | bigint
  | number
  | string
  | { kind: "kw"; name: string }
  | { kind: "sym"; name: string }
  | { kind: "vec"; items: EdnValue[] }
  | { kind: "list"; items: EdnValue[] }
  | { kind: "set"; items: EdnValue[] }
  | { kind: "map"; entries: [EdnValue, EdnValue][] };

export type EdnMap = { kind: "map"; entries: [EdnValue, EdnValue][] };

export type MemoryPatch = { offset: number; bytes: Uint8Array };
export type MemoryExpect = { label: string; offset: number; bytes: Uint8Array };
export type StepCall = {
  symbol: string;
  args: string[];
  expected: bigint;
  expectedRelToBuf?: boolean;
  expectedRange?: readonly [bigint, bigint];
  expectMemory: MemoryExpect[];
};
export type PreparedVector = {
  vectorName: string;
  imageBytes: number;
  copyFileSlot?: { slot: number; offset: number };
  patches: MemoryPatch[];
  steps: StepCall[];
};
export type ContractSpec = {
  contractFile: string;
  objectFile: string;
  symbol: string;
  arity: number;
  kind: "single" | "steps";
};

export const parseEdn = (source: string): EdnValue => {
  let pos = 0;
  const skip = (): void => {
    for (;;) {
      while (pos < source.length && /[\s,]/.test(source[pos])) pos++;
      if (source[pos] === ";") {
        while (pos < source.length && source[pos] !== "\n") pos++;
      } else if (source.startsWith("#_", pos)) {
        pos += 2;
        readForm();
      } else {
        return;
      }
    }
  };
  const readUntil = (close: string): EdnValue[] => {
    const out: EdnValue[] = [];
    for (;;) {
      skip();
      if (pos >= source.length) throw new Error(`EDN: missing ${close}`);
      if (source[pos] === close) { pos++; return out; }
      out.push(readForm());
    }
  };
  const readString = (): string => {
    pos++;
    let out = "";
    while (pos < source.length && source[pos] !== '"') {
      const ch = source[pos++];
      if (ch === "\\") {
        const esc = source[pos++];
        if (esc === "n") out += "\n";
        else if (esc === "r") out += "\r";
        else if (esc === "t") out += "\t";
        else if (esc === '"' || esc === "\\") out += esc;
        else if (esc === "u") {
          out += String.fromCharCode(Number.parseInt(source.slice(pos, pos + 4), 16));
          pos += 4;
        } else out += esc;
      } else out += ch;
    }
    if (pos >= source.length) throw new Error("EDN: unterminated string");
    pos++;
    return out;
  };
  const readForm = (): EdnValue => {
    skip();
    if (pos >= source.length) throw new Error("EDN: unexpected EOF");
    const ch = source[pos];
    if (ch === "{") {
      pos++;
      const items = readUntil("}");
      if (items.length % 2 !== 0) throw new Error("EDN: odd map form count");
      const entries: [EdnValue, EdnValue][] = [];
      for (let i = 0; i < items.length; i += 2) entries.push([items[i], items[i + 1]]);
      return { kind: "map", entries };
    }
    if (ch === "[") { pos++; return { kind: "vec", items: readUntil("]") }; }
    if (ch === "(") { pos++; return { kind: "list", items: readUntil(")") }; }
    if (source.startsWith("#{", pos)) { pos += 2; return { kind: "set", items: readUntil("}") }; }
    if (ch === '"') return readString();
    if (source.startsWith("#:", pos)) {
      pos += 2;
      let nsEnd = pos;
      while (nsEnd < source.length && !/[\s{]/.test(source[nsEnd])) nsEnd++;
      const ns = source.slice(pos, nsEnd);
      pos = nsEnd;
      const inner = readForm();
      if (typeof inner !== "object" || inner === null || inner.kind !== "map") {
        throw new Error("EDN: namespaced map must wrap a map");
      }
      return {
        kind: "map",
        entries: inner.entries.map(([k, v]) => {
          if (typeof k === "object" && k !== null && k.kind === "kw" && !k.name.includes("/")) {
            return [{ kind: "kw", name: `${ns}/${k.name}` }, v];
          }
          return [k, v];
        }),
      };
    }
    let end = pos;
    while (end < source.length && !/[\s,;"{}()[\]]/.test(source[end])) end++;
    const tok = source.slice(pos, end);
    pos = end;
    if (tok === "nil") return null;
    if (tok === "true") return true;
    if (tok === "false") return false;
    if (tok.startsWith(":")) return { kind: "kw", name: tok.slice(1) };
    if (/^-?0[xX][0-9a-fA-F]+$/.test(tok)) {
      return tok.startsWith("-") ? -BigInt(tok.slice(1)) : BigInt(tok);
    }
    if (/^-?\d+$/.test(tok)) return BigInt(tok);
    if (/^-?\d+\.\d+$/.test(tok)) return Number(tok);
    return { kind: "sym", name: tok };
  };
  return readForm();
};

export const isMap = (v: EdnValue | undefined): v is EdnMap =>
  typeof v === "object" && v !== null && v.kind === "map";
export const kwName = (v: EdnValue | undefined): string | undefined =>
  typeof v === "object" && v !== null && v.kind === "kw" ? v.name : undefined;
export const hasKey = (m: EdnValue | undefined, key: string): boolean =>
  isMap(m) && m.entries.some(([k]) => kwName(k) === key);
export const mapGet = (m: EdnValue | undefined, key: string): EdnValue | undefined =>
  isMap(m) ? m.entries.find(([k]) => kwName(k) === key)?.[1] : undefined;
export const asMap = (v: EdnValue | undefined): EdnMap => {
  if (!isMap(v)) throw new Error("expected EDN map");
  return v;
};
export const asVec = (v: EdnValue | undefined): EdnValue[] => {
  if (typeof v === "object" && v !== null && (v.kind === "vec" || v.kind === "list")) return v.items;
  return [];
};
export const asBigInt = (v: EdnValue | undefined, fallback?: bigint): bigint => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (fallback !== undefined) return fallback;
  throw new Error(`expected integer, got ${JSON.stringify(v)}`);
};
export const asNum = (v: EdnValue | undefined, fallback?: number): number => {
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`expected number, got ${JSON.stringify(v)}`);
};
export const asStr = (v: EdnValue | undefined, fallback = ""): string =>
  typeof v === "string" ? v : fallback;

export const hexToBytes = (hex: string): Uint8Array => {
  if (hex.length % 2 !== 0) throw new Error(`odd-length hex: ${hex.length}`);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};
export const bytesToHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
export const writeAt = (buf: Uint8Array, offset: number, bytes: Uint8Array): void => {
  buf.set(bytes, offset);
};
export const writeLe = (buf: Uint8Array, offset: number, value: bigint, width: number): void => {
  let v = BigInt.asUintN(width * 8, value);
  for (let i = 0; i < width; i++) {
    buf[offset + i] = Number(v & 0xffn);
    v >>= 8n;
  }
};
export const writeBe = (buf: Uint8Array, offset: number, value: bigint, width: number): void => {
  let v = BigInt.asUintN(width * 8, value);
  for (let i = width - 1; i >= 0; i--) {
    buf[offset + i] = Number(v & 0xffn);
    v >>= 8n;
  }
};
export const leBytes = (value: bigint, width: number): Uint8Array => {
  const out = new Uint8Array(width);
  writeLe(out, 0, value, width);
  return out;
};
export const beBytes = (value: bigint, width: number): Uint8Array => {
  const out = new Uint8Array(width);
  writeBe(out, 0, value, width);
  return out;
};
export const asciiBytes = (s: string): Uint8Array => new TextEncoder().encode(s);
export const putSlot = (buf: Uint8Array, offset: number, s: string): void => {
  const utf8 = asciiBytes(s);
  if (utf8.length > 48) throw new Error(`slot overflow (${utf8.length} > 48)`);
  writeLe(buf, offset, BigInt(utf8.length), 8);
  writeAt(buf, offset + 8, utf8);
};
export const ednBytes = (entry: EdnValue): Uint8Array => {
  const hx = mapGet(entry, "hex");
  if (typeof hx === "string") return hexToBytes(hx);
  const raw = asVec(mapGet(entry, "bytes"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = asNum(raw[i]) & 0xff;
  return out;
};
export const messageBytes = (v: EdnValue): Uint8Array => {
  const asc = mapGet(v, "message-ascii");
  if (typeof asc === "string") return asciiBytes(asc);
  const hx = mapGet(v, "message-hex");
  if (typeof hx === "string") return hexToBytes(hx);
  const n = mapGet(v, "message-bytes");
  if (n !== undefined) {
    const out = new Uint8Array(asNum(n));
    out.fill(asNum(mapGet(v, "fill-byte"), 0));
    return out;
  }
  throw new Error("vector declares no message");
};
