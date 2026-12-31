#!/usr/bin/env node
/**
 * AIUEOS OaC-Driven Design -> Implementation -> Test Codegen & Drift Driver
 * Scope: KOTOBA-985 / KOTOBA-1045 / KOTOBA-1048 / KOTOBA-296
 *
 * Pure Node 22/26 TypeScript (.mts) — zero .sh, zero .mjs, zero external npm deps.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CONTRACT_REL_PATH =
  "lib/kotoba.aiueos/os/aiueos/sonzai-oac/aiueos_kernel_contract.kotoba";

export const CLOSED_L1_HEADS = new Set([
  "ontology",
  "datatype",
  "interface",
  "class",
  "property",
  "relation",
  "qualification-state",
  "forbidden-claim",
  "claim",
  "evidence-locator",
  "instance",
  "invariant",
  "action",
  "ruleset",
  "projection",
]);

export const FORBIDDEN_ABSOLUTE_CLAIMS = [
  "unhackable",
  "unlimited physical storage",
] as const;

export type SFormValue =
  | { kind: "list"; items: SFormValue[] }
  | { kind: "vector"; items: SFormValue[] }
  | { kind: "set"; items: SFormValue[] }
  | { kind: "map"; entries: Array<[SFormValue, SFormValue]> }
  | { kind: "string"; value: string }
  | { kind: "keyword"; value: string }
  | { kind: "symbol"; value: string }
  | { kind: "int"; value: number }
  | { kind: "bool"; value: boolean }
  | { kind: "nil" };

export class DriverError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function sha256Hex(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function discoverRepoRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..");
}

// ---------------------------------------------------------------------------
// L0 Pure Kotoba S-Form Lexical Purity Scanner
// ---------------------------------------------------------------------------

const REFUSED_L0_CHARS = new Set(["'", "`", "~", "@", "^", "\\"]);

export function scanL0PureForm(source: string): {
  ok: boolean;
  reason?: string;
  offset?: number;
  message?: string;
} {
  let state: "normal" | "string" | "string_esc" | "comment" = "normal";
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\0") {
      return {
        ok: false,
        reason: "oac/non-pure-form-syntax",
        offset: i,
        message: `NUL byte at offset ${i}`,
      };
    }
    if (state === "comment") {
      if (ch === "\n") state = "normal";
      continue;
    }
    if (state === "string_esc") {
      state = "string";
      continue;
    }
    if (state === "string") {
      if (ch === "\\") state = "string_esc";
      else if (ch === '"') state = "normal";
      continue;
    }
    if (ch === ";") {
      state = "comment";
      continue;
    }
    if (ch === '"') {
      state = "string";
      continue;
    }
    if (REFUSED_L0_CHARS.has(ch)) {
      return {
        ok: false,
        reason: "oac/non-pure-form-syntax",
        offset: i,
        message: `Forbidden reader char '${ch}' at offset ${i}`,
      };
    }
    if (ch === "#") {
      if (source[i + 1] === "{") {
        i += 1;
        continue;
      }
      return {
        ok: false,
        reason: "oac/non-pure-form-syntax",
        offset: i,
        message: `Forbidden reader dispatch '#' at offset ${i}`,
      };
    }
  }
  if (state === "string" || state === "string_esc") {
    return {
      ok: false,
      reason: "oac/non-pure-form-syntax",
      offset: source.length,
      message: "Unclosed string literal",
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Recursive-Descent Pure S-Expression Parser
// ---------------------------------------------------------------------------

export function parsePureSForms(source: string): SFormValue[] {
  const l0 = scanL0PureForm(source);
  if (!l0.ok) {
    throw new DriverError(l0.reason ?? "oac/non-pure-form-syntax", l0.message ?? "L0 purity check failed");
  }

  let pos = 0;
  const n = source.length;

  const skipWs = (): void => {
    while (pos < n) {
      const ch = source[pos];
      if (ch === ";") {
        while (pos < n && source[pos] !== "\n") pos++;
      } else if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
        pos++;
      } else {
        break;
      }
    }
  };

  const readString = (): SFormValue => {
    pos++; // skip opening "
    let out = "";
    while (pos < n) {
      const ch = source[pos++];
      if (ch === '"') return { kind: "string", value: out };
      if (ch === "\\") {
        const esc = source[pos++];
        if (esc === "n") out += "\n";
        else if (esc === "t") out += "\t";
        else if (esc === "r") out += "\r";
        else if (esc === '"' || esc === "\\") out += esc;
        else out += esc;
      } else {
        out += ch;
      }
    }
    throw new DriverError("oac/syntax-error", "Unterminated string literal");
  };

  const isDelim = (ch: string): boolean =>
    ch === "(" ||
    ch === ")" ||
    ch === "[" ||
    ch === "]" ||
    ch === "{" ||
    ch === "}" ||
    ch === '"' ||
    ch === ";" ||
    ch === " " ||
    ch === "\t" ||
    ch === "\n" ||
    ch === "\r" ||
    ch === ",";

  const readAtom = (): SFormValue => {
    const start = pos;
    while (pos < n && !isDelim(source[pos])) pos++;
    const tok = source.slice(start, pos);
    if (!tok) {
      throw new DriverError("oac/syntax-error", `Unexpected character '${source[pos]}' at ${pos}`);
    }
    if (tok === "true") return { kind: "bool", value: true };
    if (tok === "false") return { kind: "bool", value: false };
    if (tok === "nil") return { kind: "nil" };
    if (/^-?\d+$/.test(tok)) return { kind: "int", value: Number.parseInt(tok, 10) };
    if (tok.startsWith(":")) return { kind: "keyword", value: tok };
    return { kind: "symbol", value: tok };
  };

  const readDelimited = (closeCh: string): SFormValue[] => {
    const items: SFormValue[] = [];
    while (true) {
      skipWs();
      if (pos >= n) {
        throw new DriverError("oac/syntax-error", `Expected '${closeCh}' before EOF`);
      }
      if (source[pos] === closeCh) {
        pos++;
        return items;
      }
      items.push(readForm());
    }
  };

  const readForm = (): SFormValue => {
    skipWs();
    if (pos >= n) {
      throw new DriverError("oac/syntax-error", "Unexpected EOF");
    }
    const ch = source[pos];
    if (ch === "(") {
      pos++;
      return { kind: "list", items: readDelimited(")") };
    }
    if (ch === "[") {
      pos++;
      return { kind: "vector", items: readDelimited("]") };
    }
    if (ch === "#" && source[pos + 1] === "{") {
      pos += 2;
      return { kind: "set", items: readDelimited("}") };
    }
    if (ch === "{") {
      pos++;
      const flat = readDelimited("}");
      if (flat.length % 2 !== 0) {
        throw new DriverError("oac/syntax-error", "Map literal must have even number of forms");
      }
      const entries: Array<[SFormValue, SFormValue]> = [];
      for (let i = 0; i < flat.length; i += 2) {
        entries.push([flat[i], flat[i + 1]]);
      }
      return { kind: "map", entries };
    }
    if (ch === '"') return readString();
    return readAtom();
  };

  const forms: SFormValue[] = [];
  while (true) {
    skipWs();
    if (pos >= n) break;
    forms.push(readForm());
  }
  return forms;
}

// ---------------------------------------------------------------------------
// Canonical DAG-CBOR & CIDv1 (sha2-256) Encoder
// ---------------------------------------------------------------------------

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function cborHead(major: number, arg: number): Buffer {
  if (arg < 24) return Buffer.from([(major << 5) | arg]);
  if (arg <= 0xff) return Buffer.from([(major << 5) | 24, arg]);
  if (arg <= 0xffff) {
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(arg, 1);
    return b;
  }
  if (arg <= 0xffffffff) {
    const b = Buffer.alloc(5);
    b[0] = (major << 5) | 26;
    b.writeUInt32BE(arg, 1);
    return b;
  }
  const b = Buffer.alloc(9);
  b[0] = (major << 5) | 27;
  b.writeBigUInt64BE(BigInt(arg), 1);
  return b;
}

export function encodeDagCbor(val: unknown): Buffer {
  if (val === null || val === undefined) return Buffer.from([0xf6]);
  if (typeof val === "boolean") return Buffer.from([val ? 0xf5 : 0xf4]);
  if (typeof val === "number") {
    if (!Number.isInteger(val)) {
      throw new DriverError("oac/cbor-error", "Non-integer float not supported in canonical OaC DAG-CBOR");
    }
    if (val >= 0) return cborHead(0, val);
    return cborHead(1, -1 - val);
  }
  if (typeof val === "string") {
    const utf8 = Buffer.from(val, "utf8");
    return Buffer.concat([cborHead(3, utf8.length), utf8]);
  }
  if (Array.isArray(val)) {
    return Buffer.concat([cborHead(4, val.length), ...val.map((el) => encodeDagCbor(el))]);
  }
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const encodedEntries = Object.entries(rec)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => {
        const keyBuf = encodeDagCbor(k);
        const valBuf = encodeDagCbor(v);
        return { keyBuf, valBuf };
      })
      .sort((a, b) => {
        if (a.keyBuf.length !== b.keyBuf.length) return a.keyBuf.length - b.keyBuf.length;
        return Buffer.compare(a.keyBuf, b.keyBuf);
      });
    return Buffer.concat([
      cborHead(5, encodedEntries.length),
      ...encodedEntries.flatMap((e) => [e.keyBuf, e.valBuf]),
    ]);
  }
  throw new DriverError("oac/cbor-error", `Unsupported DAG-CBOR value type: ${typeof val}`);
}

export function sformToCanonicalJson(node: SFormValue): unknown {
  switch (node.kind) {
    case "nil":
      return null;
    case "bool":
    case "int":
    case "string":
    case "keyword":
    case "symbol":
      return node.value;
    case "list":
      return { __list: node.items.map(sformToCanonicalJson) };
    case "vector":
      return node.items.map(sformToCanonicalJson);
    case "set":
      return {
        __set: node.items
          .map(sformToCanonicalJson)
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      };
    case "map": {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of node.entries) {
        const ks =
          k.kind === "keyword" || k.kind === "symbol" || k.kind === "string"
            ? k.value
            : JSON.stringify(sformToCanonicalJson(k));
        obj[ks] = sformToCanonicalJson(v);
      }
      return obj;
    }
  }
}

export function computeOntologyCid(ontForm: SFormValue): {
  cid: string;
  cborBytes: number;
  digestHex: string;
} {
  const payload = {
    format: "kotoba/oac/v1",
    form: sformToCanonicalJson(ontForm),
  };
  const cbor = encodeDagCbor(payload);
  const digest = createHash("sha256").update(cbor).digest();
  // CIDv1 (0x01) + dag-cbor (0x71) + sha2-256 (0x12) + 32-byte length (0x20)
  const cidBytes = Buffer.concat([Buffer.from([0x01, 0x71, 0x12, 0x20]), digest]);
  return {
    cid: `b${base32Encode(cidBytes)}`,
    cborBytes: cbor.length,
    digestHex: digest.toString("hex"),
  };
}

// ---------------------------------------------------------------------------
// L1 Validator & AIUEOS Contract Extractor
// ---------------------------------------------------------------------------

function extractClauseMap(clauses: SFormValue[]): Map<string, SFormValue[]> {
  const map = new Map<string, SFormValue[]>();
  for (const c of clauses) {
    if (c.kind === "list" && c.items.length >= 2 && c.items[0].kind === "keyword") {
      map.set(c.items[0].value, c.items.slice(1));
    }
  }
  return map;
}

function asString(v: SFormValue | undefined, ctx: string): string {
  if (v && (v.kind === "string" || v.kind === "keyword" || v.kind === "symbol")) return v.value;
  throw new DriverError("oac/invalid-field", `Expected string/keyword/symbol for ${ctx}`);
}

function asInt(v: SFormValue | undefined, ctx: string): number {
  if (v && v.kind === "int") return v.value;
  throw new DriverError("oac/invalid-field", `Expected integer for ${ctx}`);
}

function asBool(v: SFormValue | undefined, ctx: string): boolean {
  if (v && v.kind === "bool") return v.value;
  throw new DriverError("oac/invalid-field", `Expected boolean for ${ctx}`);
}

function asStringList(v: SFormValue | undefined, ctx: string): string[] {
  if (!v || (v.kind !== "vector" && v.kind !== "set")) {
    throw new DriverError("oac/invalid-field", `Expected vector/set for ${ctx}`);
  }
  return v.items.map((x) => asString(x, ctx));
}

export function validateL1Ontology(forms: SFormValue[]): {
  ok: true;
  ontologyName: string;
  schemaVersion: string;
  rootForm: SFormValue & { kind: "list" };
  decls: Array<SFormValue & { kind: "list" }>;
} {
  if (forms.length !== 1 || forms[0].kind !== "list") {
    throw new DriverError("oac/invalid-module-header", "OaC source must contain a single top-level (ontology ...) form");
  }
  const root = forms[0];
  if (root.items.length < 3 || root.items[0].kind !== "symbol" || root.items[0].value !== "ontology") {
    throw new DriverError("oac/invalid-module-header", "Top-level head must be 'ontology'");
  }
  if (root.items[1].kind !== "symbol") {
    throw new DriverError("oac/invalid-module-header", "Ontology name must be a symbol");
  }
  const ontologyName = root.items[1].value;
  const headerClauses: SFormValue[] = [];
  const decls: Array<SFormValue & { kind: "list" }> = [];
  for (const child of root.items.slice(2)) {
    if (child.kind !== "list" || child.items.length === 0) {
      throw new DriverError("oac/invalid-module-header", "Ontology children must be non-empty lists");
    }
    if (child.items[0].kind === "keyword") headerClauses.push(child);
    else if (child.items[0].kind === "symbol") decls.push(child);
    else throw new DriverError("oac/invalid-module-header", "Unexpected form in ontology body");
  }

  const headerMap = extractClauseMap(headerClauses);
  const schemaVersion = asString(headerMap.get(":schema-version")?.[0], ":schema-version");
  if (schemaVersion !== "kotoba/oac/v1" && schemaVersion !== "kotoba.sonzai/v1") {
    throw new DriverError("oac/invalid-schema-version", `Unsupported schema-version '${schemaVersion}'`);
  }

  const declaredClasses = new Set<string>();
  for (const d of decls) {
    const head = (d.items[0] as { kind: "symbol"; value: string }).value;
    if (!CLOSED_L1_HEADS.has(head)) {
      throw new DriverError("oac/unknown-declaration-head", `Unknown L1 OaC head '${head}'`);
    }
    if (head === "class" && d.items[1]) {
      declaredClasses.add(asString(d.items[1], "class name"));
    }
  }

  for (const d of decls) {
    const head = (d.items[0] as { kind: "symbol"; value: string }).value;
    const attrs = extractClauseMap(d.items.slice(2));
    if (head === "action") {
      const id = asString(d.items[1], "action id");
      const eff = attrs.get(":effect-row")?.[0];
      const caps = attrs.get(":capabilities")?.[0];
      const modes = asStringList(attrs.get(":modes")?.[0], `${id}.:modes`);
      const auth = asString(attrs.get(":authority-source")?.[0], `${id}.:authority-source`);
      const rcpt = attrs.get(":receipt-required")?.[0];
      const effectful = Boolean(eff && (eff.kind === "set" || eff.kind === "vector") && eff.items.length > 0);
      if (auth === ":cid-possession") {
        throw new DriverError("oac/authority-mint-from-cid", `Action ${id} illegally uses :authority-source :cid-possession`);
      }
      if (effectful && auth !== ":host-grant-intersection") {
        throw new DriverError("oac/authority-mint-from-cid", `Effectful action ${id} must use :authority-source :host-grant-intersection`);
      }
      if (effectful && (!rcpt || rcpt.kind !== "bool" || !rcpt.value)) {
        throw new DriverError("oac/authority-mint-from-cid", `Effectful action ${id} requires :receipt-required true`);
      }
      if (effectful && (!caps || (caps.kind !== "set" && caps.kind !== "vector") || caps.items.length === 0)) {
        throw new DriverError("oac/action-missing-capability", `Effectful action ${id} missing required :capabilities`);
      }
      if (modes.includes(":validate-and-execute") && !modes.includes(":validate-only")) {
        throw new DriverError("oac/action-missing-capability", `Action ${id} with :validate-and-execute must include :validate-only`);
      }
    } else if (head === "relation") {
      const id = asString(d.items[1], "relation id");
      const dom = asString(attrs.get(":domain")?.[0], `${id}.:domain`);
      const rng = asString(attrs.get(":range")?.[0], `${id}.:range`);
      if (!declaredClasses.has(dom) || !declaredClasses.has(rng)) {
        throw new DriverError("oac/dangling-reference", `Relation ${id} references undeclared class (${dom} -> ${rng})`);
      }
    } else if (head === "claim") {
      const meaning = (attrs.get(":meaning")?.[0]?.kind === "string"
        ? (attrs.get(":meaning")?.[0] as { kind: "string"; value: string }).value
        : "").toLowerCase();
      for (const bad of FORBIDDEN_ABSOLUTE_CLAIMS) {
        if (meaning.includes(bad)) {
          throw new DriverError("oac/forbidden-absolute-claim", `Forbidden claim phrase '${bad}'`);
        }
      }
    }
  }

  return { ok: true, ontologyName, schemaVersion, rootForm: root, decls };
}

// ---------------------------------------------------------------------------
// Extracted Contract Model + M3 Cross-Check
// ---------------------------------------------------------------------------

export interface KernelModuleContract {
  name: string;
  sourcePath: string;
  sourceSha256: string;
  layer: string;
  exportCount: number;
  exports: string[];
}

export interface WxSegmentContract {
  segmentId: string;
  flagsStr: string;
  linkerFlag: string;
  pageAligned: boolean;
  executable: boolean;
  writable: boolean;
}

export interface NegativeMutantContract {
  mutantId: string;
  moduleName: string;
  expectedFailMarker: string;
  meaning: string;
}

export interface ActionContractSpec {
  id: string;
  params: Array<[string, string]>;
  capabilities: string[];
  authoritySource: string;
  meaning: string;
}

export interface ClaimCeilingContract {
  physicalScorePct: 0;
  strictHardwareVerified: false;
  requiresOwnerPhysicalGate: true;
  devicePassCounted: false;
}

export interface AiueosContractModel {
  ontologyName: string;
  schemaVersion: string;
  contractRelPath: string;
  contractSha256: string;
  ontologyCid: string;
  cborBytes: number;
  modules: KernelModuleContract[];
  totalExports: number;
  wxSegments: WxSegmentContract[];
  mutants: NegativeMutantContract[];
  actions: ActionContractSpec[];
  serialMarkers: string[];
  qemuExitCode: number;
  harnessCLines: number;
  maxHarnessCLines: number;
  pageBytes: number;
  maxBssEnd: number;
  claimCeiling: ClaimCeilingContract;
}

function parseKotobaExports(source: string, path: string): string[] {
  const m = source.match(/\(:export\s+\[([^\]]+)\]\)/s);
  if (!m) {
    throw new DriverError("m3/missing-export-vector", `Module ${path} missing (:export [...])`);
  }
  return m[1]
    .replace(/;[^\n]*/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function parseVerifierModules(verifierSource: string): Array<{ name: string; relPath: string; exports: string[] }> {
  const start = verifierSource.indexOf("export const M3_MODULES");
  const end = verifierSource.indexOf("export type M3MutationName");
  if (start < 0 || end < 0) {
    throw new DriverError("m3/verifier-parse-failed", "Could not locate M3_MODULES in verify-m3-zygote-art-kernel-elf.mts");
  }
  const block = verifierSource.slice(start, end);
  const entryRe =
    /\{\s*name:\s*"([^"]+)",\s*relPath:\s*"([^"]+)",\s*exports:\s*\[([^\]]+)\]/gs;
  const out: Array<{ name: string; relPath: string; exports: string[] }> = [];
  for (const match of block.matchAll(entryRe)) {
    const exps = [...match[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    out.push({ name: match[1], relPath: match[2], exports: exps });
  }
  return out;
}

function parseVerifierMutants(verifierSource: string): string[] {
  const m = verifierSource.match(/export const ALL_MUTANT_NAMES[^=]*=\s*\[([^\]]+)\]/s);
  if (!m) {
    throw new DriverError("m3/verifier-parse-failed", "Could not locate ALL_MUTANT_NAMES");
  }
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

export function loadAndVerifyContract(
  repoRoot: string = discoverRepoRoot(),
  overrideContractSource?: string,
): AiueosContractModel {
  const contractAbs = join(repoRoot, CONTRACT_REL_PATH);
  const contractSource = overrideContractSource ?? readFileSync(contractAbs, "utf8");
  const contractSha256 = sha256Hex(contractSource);
  const forms = parsePureSForms(contractSource);
  const l1 = validateL1Ontology(forms);
  const { cid: ontologyCid, cborBytes } = computeOntologyCid(l1.rootForm);

  const rawModules: Array<{
    name: string;
    sourcePath: string;
    layer: string;
    exportCount: number;
    exports: string[];
  }> = [];
  const wxSegments: WxSegmentContract[] = [];
  const mutants: NegativeMutantContract[] = [];
  const actions: ActionContractSpec[] = [];
  let ceilSpec: {
    physicalScorePct: number;
    strictHardwareVerified: boolean;
    requiresOwnerPhysicalGate: boolean;
    devicePassCounted: boolean;
  } | null = null;
  let qualStateCeiling: {
    physicalScorePct: number;
    strictHardwareVerified: boolean;
    requiresOwnerPhysicalGate: boolean;
    devicePassCounted: boolean;
    qemuExitCode: number;
  } | null = null;
  let wxPolicy: { pageBytes: number; maxBssEnd: number; maxHarnessCLines: number } | null = null;
  let serialMarkers: string[] = [];

  for (const d of l1.decls) {
    const head = (d.items[0] as { kind: "symbol"; value: string }).value;
    const id = asString(d.items[1], "decl id");
    const attrs = extractClauseMap(d.items.slice(2));

    if (head === "qualification-state" && id === ":aiueos/m3-kvm-verified") {
      qualStateCeiling = {
        physicalScorePct: asInt(attrs.get(":physical-score-pct")?.[0], "qual physical-score-pct"),
        strictHardwareVerified: asBool(attrs.get(":strict-hardware-verified")?.[0], "qual strict-hardware-verified"),
        requiresOwnerPhysicalGate: asBool(attrs.get(":requires-owner-physical-gate")?.[0], "qual requires-owner-physical-gate"),
        devicePassCounted: asBool(attrs.get(":device-pass-counted")?.[0], "qual device-pass-counted"),
        qemuExitCode: asInt(attrs.get(":qemu-exit-code")?.[0], "qual qemu-exit-code"),
      };
    } else if (head === "invariant" && id === ":aiueos/wx-strict-4k") {
      wxPolicy = {
        pageBytes: asInt(attrs.get(":page-bytes")?.[0], "wx page-bytes"),
        maxBssEnd: asInt(attrs.get(":max-bss-end")?.[0], "wx max-bss-end"),
        maxHarnessCLines: asInt(attrs.get(":max-harness-c-loc")?.[0], "wx max-harness-c-loc"),
      };
    } else if (head === "action") {
      const pNode = attrs.get(":params")?.[0];
      const params: Array<[string, string]> = [];
      if (pNode && pNode.kind === "vector") {
        for (const pair of pNode.items) {
          if (pair.kind === "vector" && pair.items.length === 2) {
            params.push([asString(pair.items[0], "param name"), asString(pair.items[1], "param type")]);
          }
        }
      }
      actions.push({
        id,
        params,
        capabilities: asStringList(attrs.get(":capabilities")?.[0], `${id}.:capabilities`),
        authoritySource: asString(attrs.get(":authority-source")?.[0], `${id}.:authority-source`),
        meaning: asString(attrs.get(":meaning")?.[0], `${id}.:meaning`),
      });
    } else if (head === "projection" && id === ":aiueos/sonzai-design-impl-test") {
      serialMarkers = asStringList(attrs.get(":serial-markers")?.[0], "projection :serial-markers");
    } else if (head === "instance") {
      const cls = asString(attrs.get(":class")?.[0], `${id}.:class`);
      if (cls === ":aiueos/KernelModule") {
        rawModules.push({
          name: asString(attrs.get(":module-name")?.[0], `${id}.:module-name`),
          sourcePath: asString(attrs.get(":source-path")?.[0], `${id}.:source-path`),
          layer: asString(attrs.get(":layer")?.[0], `${id}.:layer`),
          exportCount: asInt(attrs.get(":export-count")?.[0], `${id}.:export-count`),
          exports: asStringList(attrs.get(":exports")?.[0], `${id}.:exports`),
        });
      } else if (cls === ":aiueos/WxSegmentPolicy") {
        wxSegments.push({
          segmentId: asString(attrs.get(":segment-id")?.[0], `${id}.:segment-id`),
          flagsStr: asString(attrs.get(":flags-str")?.[0], `${id}.:flags-str`),
          linkerFlag: asString(attrs.get(":linker-flag")?.[0], `${id}.:linker-flag`),
          pageAligned: asBool(attrs.get(":page-aligned")?.[0], `${id}.:page-aligned`),
          executable: asBool(attrs.get(":executable")?.[0], `${id}.:executable`),
          writable: asBool(attrs.get(":writable")?.[0], `${id}.:writable`),
        });
      } else if (cls === ":aiueos/NegativeMutant") {
        mutants.push({
          mutantId: asString(attrs.get(":mutant-id")?.[0], `${id}.:mutant-id`),
          moduleName: asString(attrs.get(":module-name")?.[0], `${id}.:module-name`),
          expectedFailMarker: asString(attrs.get(":expected-fail-marker")?.[0], `${id}.:expected-fail-marker`),
          meaning: asString(attrs.get(":meaning")?.[0], `${id}.:meaning`),
        });
      } else if (cls === ":aiueos/QualificationCeiling") {
        ceilSpec = {
          physicalScorePct: asInt(attrs.get(":physical-score-pct")?.[0], `${id}.:physical-score-pct`),
          strictHardwareVerified: asBool(attrs.get(":strict-hw-verified")?.[0], `${id}.:strict-hw-verified`),
          requiresOwnerPhysicalGate: asBool(attrs.get(":requires-owner-gate")?.[0], `${id}.:requires-owner-gate`),
          devicePassCounted: asBool(attrs.get(":device-pass-counted")?.[0], `${id}.:device-pass-counted`),
        };
      }
    }
  }

  // Enforce KOTOBA-296 physical ceiling fail-closed
  if (
    !ceilSpec ||
    !qualStateCeiling ||
    ceilSpec.physicalScorePct !== 0 ||
    qualStateCeiling.physicalScorePct !== 0 ||
    ceilSpec.strictHardwareVerified !== false ||
    qualStateCeiling.strictHardwareVerified !== false ||
    ceilSpec.requiresOwnerPhysicalGate !== true ||
    qualStateCeiling.requiresOwnerPhysicalGate !== true ||
    ceilSpec.devicePassCounted !== false ||
    qualStateCeiling.devicePassCounted !== false
  ) {
    throw new DriverError(
      "kotoba-296/hardware-score-inflation",
      "KOTOBA-296 ceiling violation: physicalScorePct MUST remain 0 with strictHardwareVerified=false, requiresOwnerPhysicalGate=true, devicePassCounted=false",
    );
  }

  if (!wxPolicy) {
    throw new DriverError("oac/missing-wx-policy", "Missing :aiueos/wx-strict-4k invariant");
  }
  for (const seg of wxSegments) {
    if (seg.writable && seg.executable) {
      throw new DriverError("m3/wx-violation", `Segment ${seg.segmentId} violates W^X (both writable and executable)`);
    }
  }

  // Live Cross-Check against m3-zygote-art-kernel-link & actual module sources
  const linkDir = join(repoRoot, "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link");
  const verifierSrc = readFileSync(join(linkDir, "verify-m3-zygote-art-kernel-elf.mts"), "utf8");
  // KOTOBA-1045: the harness is Kotoba (harness/*.kotoba); the exports are reached
  // through the generated underscore aliases, which name each export in quotes.
  const harnessSrc = readFileSync(join(linkDir, "m3_extern_aliases.ld"), "utf8");
  const ldSrc = readFileSync(join(linkDir, "m3_kernel.ld"), "utf8");
  const entrySrc = readFileSync(join(linkDir, "m3_entry.S"), "utf8");

  // Lines of C left in the link directory; the C-free O1 path has none.
  const harnessCLines = readdirSync(linkDir)
    .filter((f) => f.endsWith(".c"))
    .reduce(
      (n, f) =>
        n +
        readFileSync(join(linkDir, f), "utf8")
          .split(/\r?\n/)
          .filter((_, idx, arr) => idx < arr.length - 1 || arr[idx] !== "").length,
      0,
    );
  if (harnessCLines > wxPolicy.maxHarnessCLines) {
    throw new DriverError(
      "m3/harness-loc-exceeded",
      `link directory has ${harnessCLines} lines of C (> ${wxPolicy.maxHarnessCLines})`,
    );
  }

  if (wxPolicy.maxBssEnd !== 0x400000) {
    throw new DriverError(
      "m3/bss-ceiling-mismatch",
      `Contract maxBssEnd=0x${wxPolicy.maxBssEnd.toString(16)} must equal 0x400000 (4 MiB pt0+pt1 ceiling)`,
    );
  }
  const bssEndToken = `aiueos_m3_bss_end <= 0x${wxPolicy.maxBssEnd.toString(16)}`;
  for (const tok of ["FLAGS(5)", "FLAGS(4)", "FLAGS(6)", "PT_NOTE", "ALIGN(4096)", bssEndToken]) {
    if (!ldSrc.includes(tok)) {
      throw new DriverError("m3/ld-missing-wx-token", `m3_kernel.ld missing '${tok}'`);
    }
  }
  for (const tok of ["0x80010001", "0x900", "0x80000000", "aiueos_m3_pt1", "aiueos_m3_pd+8", "aiueos_m3_harness_main"]) {
    if (!entrySrc.includes(tok)) {
      throw new DriverError("m3/entry-missing-token", `m3_entry.S missing '${tok}'`);
    }
  }

  const verifierModules = parseVerifierModules(verifierSrc);
  if (verifierModules.length !== rawModules.length) {
    throw new DriverError(
      "m3/module-count-mismatch",
      `Contract has ${rawModules.length} modules vs M3_MODULES ${verifierModules.length}`,
    );
  }

  const verifierMutants = parseVerifierMutants(verifierSrc);
  const contractMutantIds = mutants.map((m) => m.mutantId);
  if (JSON.stringify([...contractMutantIds].sort()) !== JSON.stringify([...verifierMutants].sort())) {
    throw new DriverError(
      "m3/mutant-mismatch",
      `Contract mutants [${contractMutantIds.join(",")}] != ALL_MUTANT_NAMES [${verifierMutants.join(",")}]`,
    );
  }

  const verifiedModules: KernelModuleContract[] = [];
  const seenGlobals = new Set<string>();
  let totalExports = 0;

  for (let i = 0; i < rawModules.length; i++) {
    const cm = rawModules[i];
    const vm = verifierModules.find((x) => x.name === cm.name);
    if (!vm) {
      throw new DriverError("m3/unknown-module", `Module '${cm.name}' absent from M3_MODULES`);
    }
    if (cm.sourcePath !== vm.relPath) {
      throw new DriverError("m3/path-mismatch", `Module ${cm.name} path '${cm.sourcePath}' != '${vm.relPath}'`);
    }
    if (cm.exports.length !== cm.exportCount || cm.exports.length > 8) {
      throw new DriverError("m3/export-count-mismatch", `Module ${cm.name} export count mismatch`);
    }
    if (JSON.stringify(cm.exports) !== JSON.stringify(vm.exports)) {
      throw new DriverError("m3/exports-mismatch", `Module ${cm.name} exports diverge from M3_MODULES`);
    }

    const modAbs = join(repoRoot, cm.sourcePath);
    if (!existsSync(modAbs)) {
      throw new DriverError("m3/missing-module-file", `Missing module source: ${cm.sourcePath}`);
    }
    const modSrc = readFileSync(modAbs, "utf8");
    const actualExports = parseKotobaExports(modSrc, cm.sourcePath);
    if (
      actualExports.length !== cm.exports.length ||
      JSON.stringify([...actualExports].sort()) !== JSON.stringify([...cm.exports].sort())
    ) {
      throw new DriverError(
        "m3/source-export-mismatch",
        `Module ${cm.name} (:export [...]) does not match contract exports`,
      );
    }
    for (const exp of cm.exports) {
      if (seenGlobals.has(exp)) {
        throw new DriverError("m3/duplicate-export", `Duplicate global export '${exp}'`);
      }
      seenGlobals.add(exp);
      if (!harnessSrc.includes(`"${exp}"`)) {
        throw new DriverError("m3/harness-missing-export", `m3_extern_aliases.ld missing alias for '${exp}'`);
      }
    }
    totalExports += cm.exports.length;
    verifiedModules.push({
      name: cm.name,
      sourcePath: cm.sourcePath,
      sourceSha256: sha256Hex(modSrc),
      layer: cm.layer,
      exportCount: cm.exports.length,
      exports: cm.exports,
    });
  }

  return {
    ontologyName: l1.ontologyName,
    schemaVersion: l1.schemaVersion,
    contractRelPath: CONTRACT_REL_PATH,
    contractSha256,
    ontologyCid,
    cborBytes,
    modules: verifiedModules,
    totalExports,
    wxSegments,
    mutants,
    actions,
    serialMarkers,
    qemuExitCode: qualStateCeiling.qemuExitCode,
    harnessCLines,
    maxHarnessCLines: wxPolicy.maxHarnessCLines,
    pageBytes: wxPolicy.pageBytes,
    maxBssEnd: wxPolicy.maxBssEnd,
    claimCeiling: {
      physicalScorePct: 0,
      strictHardwareVerified: false,
      requiresOwnerPhysicalGate: true,
      devicePassCounted: false,
    },
  };
}

// ---------------------------------------------------------------------------
// Deterministic Generators: Design (.md), Implementation (.kotoba + .json), Tests (.test.mts)
// ---------------------------------------------------------------------------

export function generateDesignMarkdown(model: AiueosContractModel): string {
  const modRows = model.modules
    .map(
      (m, idx) =>
        `| ${idx + 1} | \`${m.name}\` | ${m.layer} | ${m.exportCount} | \`${m.sourceSha256.slice(0, 16)}...\` | \`${m.sourcePath}\` |`,
    )
    .join("\n");
  const segRows = model.wxSegments
    .map(
      (s) =>
        `| \`${s.segmentId}\` | \`${s.flagsStr.trim()}\` | \`${s.linkerFlag}\` | ${s.pageAligned} | ${s.writable} | ${s.executable} |`,
    )
    .join("\n");
  const actRows = model.actions
    .map(
      (a) =>
        `| \`${a.id}\` | ${a.params.length} | \`${a.capabilities.join(", ")}\` | \`${a.authoritySource}\` | ${a.meaning} |`,
    )
    .join("\n");
  const mutRows = model.mutants
    .map(
      (m, idx) =>
        `| ${idx + 1} | \`${m.mutantId}\` | \`${m.moduleName}\` | \`${m.expectedFailMarker}\` | ${m.meaning} |`,
    )
    .join("\n");

  return `<!-- GENERATED FILE: DO NOT EDIT BY HAND.
     Source: ${model.contractRelPath}
     Ontology CID: ${model.ontologyCid}
     Driver: tools/sonzai-aiueos-driver.mts -->
# AIUEOS M3 Kernel Contract (OaC-Driven Design Projection)

- **Ontology Module**: \`${model.ontologyName}\`
- **Schema Version**: \`${model.schemaVersion}\`
- **Ontology CID (\`:cid/ontology\`)**: \`${model.ontologyCid}\` (\`${model.cborBytes}\` DAG-CBOR bytes)
- **Canonical Source SHA-256**: \`${model.contractSha256}\`
- **M3 Scope**: \`${model.modules.length}\` pure-Kotoba \`ELF64 ET_REL\` modules, \`${model.totalExports}\` C-ABI exports, \`${model.mutants.length}\` fail-closed negative mutation controls
- **Harness**: Amu-compiled Kotoba (\`harness/*.kotoba\`); C = \`${model.harnessCLines}/${model.maxHarnessCLines}\` LOC, QEMU exit code = \`${model.qemuExitCode}\`, expected serial markers = \`${model.serialMarkers.length}\`

## KOTOBA-296 Physical Claim Ceiling

| Field | Value |
| --- | --- |
| \`physicalScorePct\` | \`${model.claimCeiling.physicalScorePct}\` |
| \`strictHardwareVerified\` | \`${model.claimCeiling.strictHardwareVerified}\` |
| \`requiresOwnerPhysicalGate\` | \`${model.claimCeiling.requiresOwnerPhysicalGate}\` |
| \`devicePassCounted\` | \`${model.claimCeiling.devicePassCounted}\` |

## 1. All ${model.modules.length} Pure-Kotoba Kernel Modules (${model.totalExports} Exports)

| # | Module | Layer | Exports | Source SHA-256 | Source Path |
| ---: | --- | --- | ---: | --- | --- |
${modRows}

## 2. Strict ${model.pageBytes}-Byte Page-Aligned W^X Segments

| Segment | Flags | Linker Phdr | 4 KiB Aligned | Writable | Executable |
| --- | --- | --- | --- | --- | --- |
${segRows}

## 3. SELinux / \`kotoba.grant\` & Kernel Action Contracts

| Action | Params | Required Capabilities | Authority Source | Meaning |
| --- | ---: | --- | --- | --- |
${actRows}

## 4. All ${model.mutants.length} Mandatory Negative Mutation Controls

| # | Mutant ID | Target | Expected Fail Marker | Description |
| ---: | --- | --- | --- | --- |
${mutRows}
`;
}

export function generateContractKotoba(model: AiueosContractModel): string {
  const modCases = model.modules
    .map((m, idx) => `    (= mod-idx ${idx}) (if (= expected-exports ${m.exportCount}) ${m.exportCount} -402)`)
    .join("\n");
  const fullMarkerMask = (1 << model.serialMarkers.length) - 1;

  return `(ns aiueos.sonzai-oac.generated-contract
  ;; GENERATED FILE: DO NOT EDIT BY HAND.
  ;; Source: ${model.contractRelPath}
  ;; Ontology CID: ${model.ontologyCid}
  ;;
  ;; Amu-selfhost compilable contract core (aarch64-macos & x86_64-aiueos-kernel-v1).
  ;; Invariants: <= 8 exports, <= 5 params per export, zero internal calls to
  ;; exported shims, pure i64 scalar ABI.
  (:export [aiueos-contract-module-count
            aiueos-contract-export-count
            aiueos-contract-mutant-count
            aiueos-contract-check-module
            aiueos-contract-check-wx
            aiueos-contract-check-k296
            aiueos-contract-grant-gate
            aiueos-contract-verify-boot]))

(defn module-count-impl [] :i64 ${model.modules.length})
(defn export-count-impl [] :i64 ${model.totalExports})
(defn mutant-count-impl [] :i64 ${model.mutants.length})

(defn aiueos-contract-module-count [] :i64 (module-count-impl))
(defn aiueos-contract-export-count [] :i64 (export-count-impl))
(defn aiueos-contract-mutant-count [] :i64 (mutant-count-impl))

(defn check-module-impl [mod-idx :i64 expected-exports :i64] :i64
  (cond
${modCases}
    :else -401))

(defn aiueos-contract-check-module [mod-idx :i64 expected-exports :i64] :i64
  (check-module-impl mod-idx expected-exports))

(defn check-wx-impl [seg-flags :i64 page-aligned :i64 bss-end :i64 cr0-wp :i64 efer-nxe :i64] :i64
  (cond
    ;; Refuse W+X (bits 1 and 2 simultaneously set) or flags outside 1..7
    (or (< seg-flags 1) (> seg-flags 7)) -403
    (and (not (= (bit-and seg-flags 2) 0)) (not (= (bit-and seg-flags 1) 0))) -403
    (not (= page-aligned 1)) -404
    (or (<= bss-end 0) (> bss-end ${model.maxBssEnd})) -405
    (or (not (= cr0-wp 1)) (not (= efer-nxe 1))) -406
    :else 1))

(defn aiueos-contract-check-wx [seg-flags :i64 page-aligned :i64 bss-end :i64 cr0-wp :i64 efer-nxe :i64] :i64
  (check-wx-impl seg-flags page-aligned bss-end cr0-wp efer-nxe))

(defn check-k296-impl [phys-pct :i64 hw-ver :i64 owner-gate :i64 qemu-only :i64] :i64
  (cond
    (or (< phys-pct 0) (> phys-pct 100)) -255
    (and (> phys-pct 0)
         (not (and (= hw-ver 1) (= owner-gate 1) (= qemu-only 0)))) -255
    :else phys-pct))

(defn aiueos-contract-check-k296 [phys-pct :i64 hw-ver :i64 owner-gate :i64 qemu-only :i64] :i64
  (check-k296-impl phys-pct hw-ver owner-gate qemu-only))

(defn grant-gate-impl [scontext :i64 tcontext :i64 tclass :i64 perm :i64 gp-word :i64] :i64
  (let [grant-mask (bit-and gp-word 65535)
        profile (bit-and (u64-shift-right gp-word 16) 255)
        wc-flag (bit-and (u64-shift-right gp-word 24) 1)
        revoked (bit-and (u64-shift-right gp-word 25) 1)
        has-wc (or (= wc-flag 1)
                   (= scontext 0) (= scontext 255)
                   (= tcontext 0) (= tcontext 255)
                   (= tclass 0) (= tclass 255)
                   (= perm 0) (= perm 255)
                   (= grant-mask 65535))]
    (cond
      (< gp-word 0) -223
      (and (= profile 1) has-wc) -220
      (and (not (= profile 1)) (not (= profile 2))) -223
      (or (< scontext 1) (> scontext 6)
          (< tcontext 1) (> tcontext 6)
          (< tclass 1) (> tclass 5)
          (<= perm 0) (> perm 127)) -223
      (not (= (bit-and perm 64) 0)) -221
      (= revoked 1) -222
      (= (bit-and (bit-and grant-mask 63) perm) perm) 1
      :else -222)))

(defn aiueos-contract-grant-gate [scontext :i64 tcontext :i64 tclass :i64 perm :i64 gp-word :i64] :i64
  (grant-gate-impl scontext tcontext tclass perm gp-word))

(defn verify-boot-impl [exit-code :i64 marker-mask :i64 fail-flag :i64 harness-loc :i64] :i64
  (cond
    (not (= exit-code ${model.qemuExitCode})) -410
    (not (= marker-mask ${fullMarkerMask})) -411
    (not (= fail-flag 0)) -412
    (or (<= harness-loc 0) (> harness-loc ${model.maxHarnessCLines})) -413
    :else 1))

(defn aiueos-contract-verify-boot [exit-code :i64 marker-mask :i64 fail-flag :i64 harness-loc :i64] :i64
  (verify-boot-impl exit-code marker-mask fail-flag harness-loc))
`;
}

export function generateM3ManifestJson(model: AiueosContractModel): string {
  const payload = {
    schema: "kotoba.sonzai.aiueos-m3-manifest.v1",
    generatedBy: "tools/sonzai-aiueos-driver.mts",
    ontologyName: model.ontologyName,
    schemaVersion: model.schemaVersion,
    contractPath: model.contractRelPath,
    contractSha256: model.contractSha256,
    ontologyCid: model.ontologyCid,
    cborBytes: model.cborBytes,
    moduleCount: model.modules.length,
    totalExports: model.totalExports,
    mutantCount: model.mutants.length,
    qemuExitCode: model.qemuExitCode,
    harnessCLines: model.harnessCLines,
    maxHarnessCLines: model.maxHarnessCLines,
    pageBytes: model.pageBytes,
    maxBssEnd: model.maxBssEnd,
    claimCeiling: model.claimCeiling,
    modules: model.modules,
    wxSegments: model.wxSegments,
    mutants: model.mutants,
    actions: model.actions,
    serialMarkers: model.serialMarkers,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function generateContractTestMts(model: AiueosContractModel): string {
  return `/**
 * GENERATED FILE: DO NOT EDIT BY HAND.
 * Source: ${model.contractRelPath}
 * Ontology CID: ${model.ontologyCid}
 * Driver: tools/sonzai-aiueos-driver.mts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  DriverError,
  discoverRepoRoot,
  loadAndVerifyContract,
  parsePureSForms,
  scanL0PureForm,
  validateL1Ontology,
} from "../../../../../tools/sonzai-aiueos-driver.mts";

const EXPECTED_ONTOLOGY_CID = ${JSON.stringify(model.ontologyCid)};
const EXPECTED_MODULE_COUNT = ${model.modules.length};
const EXPECTED_EXPORT_COUNT = ${model.totalExports};
const EXPECTED_MUTANT_COUNT = ${model.mutants.length};
const EXPECTED_QEMU_EXIT = ${model.qemuExitCode};

test("Generated AIUEOS M3 contract passes L0 purity, L1 OaC, Ontology CID, and live cross-check", () => {
  const root = discoverRepoRoot();
  const model = loadAndVerifyContract(root);
  assert.equal(model.ontologyCid, EXPECTED_ONTOLOGY_CID);
  assert.equal(model.modules.length, EXPECTED_MODULE_COUNT);
  assert.equal(model.totalExports, EXPECTED_EXPORT_COUNT);
  assert.equal(model.mutants.length, EXPECTED_MUTANT_COUNT);
  assert.equal(model.qemuExitCode, EXPECTED_QEMU_EXIT);
  assert.equal(model.claimCeiling.physicalScorePct, 0);
  assert.equal(model.claimCeiling.strictHardwareVerified, false);
  assert.equal(model.claimCeiling.requiresOwnerPhysicalGate, true);
  assert.equal(model.claimCeiling.devicePassCounted, false);
  assert.equal(model.serialMarkers.length, ${model.serialMarkers.length});

  const manifest = JSON.parse(
    readFileSync(join(root, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_m3_manifest.json"), "utf8"),
  );
  assert.equal(manifest.ontologyCid, EXPECTED_ONTOLOGY_CID);
  assert.equal(manifest.moduleCount, EXPECTED_MODULE_COUNT);
  assert.equal(manifest.totalExports, EXPECTED_EXPORT_COUNT);

  const generatedKotoba = readFileSync(
    join(root, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_contract.kotoba"),
    "utf8",
  );
  const expMatch = generatedKotoba.match(/\\(:export\\s+\\[([^\\]]+)\\]\\)/s);
  assert.ok(expMatch, "generated_contract.kotoba missing :export vector");
  const exports = expMatch[1].trim().split(/\\s+/).filter(Boolean);
  assert.equal(exports.length, 8);
});

test("Generated conformance refuses L0 non-pure syntax, :cid-possession, and KOTOBA-296 inflation fail-closed", () => {
  const root = discoverRepoRoot();
  const raw = readFileSync(join(root, ${JSON.stringify(CONTRACT_REL_PATH)}), "utf8");

  // 1. L0 purity negative control
  const impure = raw + "\\n(quote 'forbid)\\n";
  const l0 = scanL0PureForm(impure);
  assert.equal(l0.ok, false);
  assert.throws(() => parsePureSForms(impure), DriverError);

  // 2. Data != Authority negative control (:cid-possession)
  const cidMint = raw.replace(
    ":authority-source :host-grant-intersection",
    ":authority-source :cid-possession",
  );
  assert.notEqual(cidMint, raw);
  assert.throws(
    () => validateL1Ontology(parsePureSForms(cidMint)),
    (err: unknown) => err instanceof DriverError && err.code === "oac/authority-mint-from-cid",
  );

  // 3. KOTOBA-296 physical score inflation negative control
  const inflated = raw.replace("(:physical-score-pct 0)", "(:physical-score-pct 42)");
  assert.notEqual(inflated, raw);
  assert.throws(
    () => loadAndVerifyContract(root, inflated),
    (err: unknown) => err instanceof DriverError && err.code === "kotoba-296/hardware-score-inflation",
  );

  // 4. Missing export negative control
  const missingExport = raw.replace('"acpi-verify-rsdp"', '"acpi-verify-rsdp-mutated"');
  assert.notEqual(missingExport, raw);
  assert.throws(
    () => loadAndVerifyContract(root, missingExport),
    (err: unknown) => err instanceof DriverError && err.code === "m3/exports-mismatch",
  );
});
`;
}

export interface DriverOutputs {
  designPath: string;
  kotobaPath: string;
  manifestPath: string;
  testPath: string;
  designContent: string;
  kotobaContent: string;
  manifestContent: string;
  testContent: string;
}

export function renderAllOutputs(model: AiueosContractModel, repoRoot: string = discoverRepoRoot()): DriverOutputs {
  return {
    designPath: join(repoRoot, "lib/kotoba.aiueos/docs/sonzai-kernel-contract.generated.md"),
    kotobaPath: join(repoRoot, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_contract.kotoba"),
    manifestPath: join(repoRoot, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_m3_manifest.json"),
    testPath: join(repoRoot, "lib/kotoba.aiueos/os/aiueos/sonzai-oac/generated_contract.test.mts"),
    designContent: generateDesignMarkdown(model),
    kotobaContent: generateContractKotoba(model),
    manifestContent: generateM3ManifestJson(model),
    testContent: generateContractTestMts(model),
  };
}

export function runDriver(
  mode: "generate" | "check",
  repoRoot: string = discoverRepoRoot(),
): {
  ok: boolean;
  mode: "generate" | "check";
  ontologyCid: string;
  moduleCount: number;
  totalExports: number;
  mutantCount: number;
  drifted: string[];
} {
  const model = loadAndVerifyContract(repoRoot);
  const out = renderAllOutputs(model, repoRoot);
  const pairs: Array<[string, string]> = [
    [out.designPath, out.designContent],
    [out.kotobaPath, out.kotobaContent],
    [out.manifestPath, out.manifestContent],
    [out.testPath, out.testContent],
  ];

  if (mode === "generate") {
    for (const [filePath, content] of pairs) {
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, content, "utf8");
    }
    return {
      ok: true,
      mode,
      ontologyCid: model.ontologyCid,
      moduleCount: model.modules.length,
      totalExports: model.totalExports,
      mutantCount: model.mutants.length,
      drifted: [],
    };
  }

  const drifted: string[] = [];
  for (const [filePath, expected] of pairs) {
    if (!existsSync(filePath)) {
      drifted.push(`${filePath} (missing)`);
      continue;
    }
    const actual = readFileSync(filePath, "utf8");
    if (actual !== expected) {
      drifted.push(`${filePath} (content drift)`);
    }
  }
  return {
    ok: drifted.length === 0,
    mode,
    ontologyCid: model.ontologyCid,
    moduleCount: model.modules.length,
    totalExports: model.totalExports,
    mutantCount: model.mutants.length,
    drifted,
  };
}

function main(argv: string[]): number {
  let mode: "generate" | "check" = "check";
  let json = false;
  for (const arg of argv) {
    if (arg === "--generate") mode = "generate";
    else if (arg === "--check") mode = "check";
    else if (arg === "--json") json = true;
    else if (arg === "--help" || arg === "-h") {
      process.stdout.write("Usage: node tools/sonzai-aiueos-driver.mts [--generate | --check] [--json]\n");
      return 0;
    } else {
      process.stderr.write(`Unknown argument: ${arg}\n`);
      return 2;
    }
  }

  try {
    const res = runDriver(mode, discoverRepoRoot());
    if (json) {
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else if (res.ok) {
      process.stdout.write(
        `sonzai-aiueos-driver ${mode}: PASS (cid=${res.ontologyCid}, modules=${res.moduleCount}, exports=${res.totalExports}, mutants=${res.mutantCount})\n`,
      );
    } else {
      process.stderr.write(`sonzai-aiueos-driver check: DRIFT DETECTED:\n`);
      for (const d of res.drifted) process.stderr.write(`  - ${d}\n`);
    }
    return res.ok ? 0 : 1;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = err instanceof DriverError ? err.code : "driver/error";
    if (json) {
      process.stdout.write(`${JSON.stringify({ ok: false, code, message: msg }, null, 2)}\n`);
    } else {
      process.stderr.write(`sonzai-aiueos-driver REFUSED [${code}]: ${msg}\n`);
    }
    return 1;
  }
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(realpathSync(resolve(process.argv[1]))).href === import.meta.url;
  } catch {
    return fileURLToPath(import.meta.url) === resolve(process.argv[1]);
  }
})();

if (isMainModule) {
  process.exit(main(process.argv.slice(2)));
}
