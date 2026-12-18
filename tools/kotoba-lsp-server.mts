#!/usr/bin/env node
/**
 * Resident Incremental Kotoba Language Server (LSP 3.17, JSON-RPC 2.0 over stdio)
 *
 * Implements:
 * - Strict Content-Length framed JSON-RPC 2.0 transport (fail-closed)
 * - initialize, initialized, shutdown, exit
 * - textDocument/didOpen, didChange (full & incremental), didSave, didClose
 * - textDocument/publishDiagnostics, hover, documentSymbol, definition, formatting
 * - Fast incremental S-expression tokenizer, balanced-delimiter, arity & ambient-capability engine
 *   aligned with lib/kotoba.lsp 0-based { line, character } data contracts
 * - SHA-256 content-addressed diagnostic cache
 * - Optional verified native Amu binary check hook (zero KBB/JVM fallback)
 */

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants as fsConstants,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  closeSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildVsixManifestBundle,
  packDeterministicVsix,
  verifyDeterministicVsix,
  VsixVerificationError,
  VSIX_LSP_VERSION,
  VSIX_INTEGRITY_SCHEMA,
} from "./kotoba-vsix-package.mts";
import {
  formatHostDiagnostic,
  hostDiagnosticHref,
  HOST_CATALOG_AMU,
  loadHostCatalog,
  lookupCoreHead,
  lookupHostDiagnostic,
} from "./kotoba-host-diagnostic-catalog.mts";

export {
  buildVsixManifestBundle,
  packDeterministicVsix,
  verifyDeterministicVsix,
  VsixVerificationError,
  VSIX_LSP_VERSION,
  VSIX_INTEGRITY_SCHEMA,
};

// ---------------------------------------------------------------------------
// Data contracts aligned with lib/kotoba.lsp
// ---------------------------------------------------------------------------

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

/** Matches lib/kotoba.lsp/src/kotoba/lsp/severity_rank.cljk and LSP DiagnosticSeverity */
export type LspDiagnosticSeverity = 1 | 2 | 3 | 4;

export const SEVERITY_RANK = {
  error: 1 as LspDiagnosticSeverity,
  warning: 2 as LspDiagnosticSeverity,
  information: 3 as LspDiagnosticSeverity,
  hint: 4 as LspDiagnosticSeverity,
} as const;

export interface LspDiagnostic {
  range: LspRange;
  severity: LspDiagnosticSeverity;
  code: string;
  source: string;
  message: string;
  /** LSP 3.16 codeDescription: for an amu code, its source at the pinned revision (host catalog). */
  codeDescription?: { href: string };
  data?: { hostCatalog?: { id?: string; kind: string; amuRevision: string } };
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspDocumentSymbol {
  name: string;
  detail?: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
  children?: LspDocumentSymbol[];
}

export interface LspHover {
  contents: {
    kind: "markdown";
    value: string;
  };
  range?: LspRange;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface LspSymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: LspLocation;
}

export interface LspCompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: {
    kind: "markdown";
    value: string;
  };
  insertText?: string;
  sortText?: string;
}

export interface LspParameterInformation {
  label: string;
  documentation?: string;
}

export interface LspSignatureInformation {
  label: string;
  documentation?: {
    kind: "markdown";
    value: string;
  };
  parameters: LspParameterInformation[];
}

export interface LspSignatureHelp {
  signatures: LspSignatureInformation[];
  activeSignature: number;
  activeParameter: number;
}

export interface LspWorkspaceEdit {
  changes: Record<string, LspTextEdit[]>;
}

export interface LspPrepareRenameResult {
  range: LspRange;
  placeholder: string;
}

export interface LspCodeAction {
  title: string;
  kind: "quickfix";
  diagnostics?: LspDiagnostic[];
  isPreferred?: boolean;
  edit?: LspWorkspaceEdit;
}

export interface LspInlayHint {
  position: LspPosition;
  label: string;
  kind: 1 | 2; // 1 = Type, 2 = Parameter
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

export interface LspFullDocumentDiagnosticReport {
  kind: "full";
  resultId: string;
  items: LspDiagnostic[];
}

export interface LspUnchangedDocumentDiagnosticReport {
  kind: "unchanged";
  resultId: string;
}

export type LspDocumentDiagnosticReport =
  | LspFullDocumentDiagnosticReport
  | LspUnchangedDocumentDiagnosticReport;

export const SEMANTIC_TOKEN_TYPES = [
  "keyword",
  "function",
  "type",
  "capability",
  "string",
  "number",
  "comment",
  "variable",
  "namespace",
] as const;

export const SEMANTIC_TOKEN_MODIFIERS = [
  "declaration",
  "definition",
  "readonly",
  "defaultLibrary",
  "deprecated",
] as const;

export interface LspSemanticTokens {
  resultId?: string;
  data: number[];
}

export interface TextDocumentIndex {
  source: string;
  lineCount: number;
  lineStarts: number[];
}

export function buildTextDocument(source: string): TextDocumentIndex {
  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10 /* \n */) {
      // Match lib/kotoba.lsp text-document: trailing newline does not add a phantom line
      if (i + 1 < source.length) {
        lineStarts.push(i + 1);
      }
    }
  }
  return {
    source,
    lineCount: lineStarts.length,
    lineStarts,
  };
}

export function offsetToPosition(doc: TextDocumentIndex, rawOffset: number): LspPosition {
  const offset = Math.max(0, Math.min(rawOffset, doc.source.length));
  const starts = doc.lineStarts;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (starts[mid] <= offset) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return {
    line: lo,
    character: offset - starts[lo],
  };
}

export function positionToOffset(doc: TextDocumentIndex, pos: LspPosition): number {
  if (pos.line < 0) {
    return 0;
  }
  if (pos.line >= doc.lineStarts.length) {
    return doc.source.length;
  }
  const lineStart = doc.lineStarts[pos.line];
  const nextLineStart =
    pos.line + 1 < doc.lineStarts.length ? doc.lineStarts[pos.line + 1] : doc.source.length;
  const maxCharOffset = nextLineStart;
  const candidate = lineStart + Math.max(0, pos.character);
  return Math.min(candidate, maxCharOffset, doc.source.length);
}

export function posLt(a: LspPosition, b: LspPosition): boolean {
  return a.line < b.line || (a.line === b.line && a.character < b.character);
}

export function posGte(a: LspPosition, b: LspPosition): boolean {
  return !posLt(a, b);
}

export function withinRange(range: LspRange, pos: LspPosition): boolean {
  return posGte(pos, range.start) && posLt(pos, range.end);
}

export function makeRange(doc: TextDocumentIndex, start: number, end: number): LspRange {
  const safeStart = Math.max(0, Math.min(start, doc.source.length));
  const safeEnd = Math.max(safeStart, Math.min(end, doc.source.length));
  return {
    start: offsetToPosition(doc, safeStart),
    end: offsetToPosition(doc, safeEnd),
  };
}

export function byteOffsetToCharOffset(source: string, byteOffset: number): number {
  if (byteOffset <= 0) return 0;
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    let charBytes = 1;
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
      // Surrogate pair -> 4 bytes in UTF-8, 2 UTF-16 code units
      if (bytes + 4 > byteOffset) return i;
      bytes += 4;
      i++;
      continue;
    } else if (code < 0x80) {
      charBytes = 1;
    } else if (code < 0x800) {
      charBytes = 2;
    } else {
      charBytes = 3;
    }
    if (bytes + charBytes > byteOffset) {
      return i;
    }
    bytes += charBytes;
  }
  return source.length;
}

// ---------------------------------------------------------------------------
// Native Amu binary verification (fail-closed, zero KBB/JVM/script fallback)
// ---------------------------------------------------------------------------

export interface NativeAmuBinaryInfo {
  ok: true;
  requestedPath: string;
  resolvedPath: string;
  format: "macho" | "elf";
  sha256: string;
}

export interface NativeAmuBinaryError {
  ok: false;
  code:
    | "E_LEGACY_FALLBACK_REFUSED"
    | "E_AMU_BINARY_NOT_FOUND"
    | "E_INVALID_AMU_BINARY";
  reason: string;
}

export type NativeAmuCheckResult = NativeAmuBinaryInfo | NativeAmuBinaryError;

const FORBIDDEN_BINARY_NAMES = new Set([
  "kbb",
  "nbb",
  "kotoba-clj",
  "kotoba",
  "clojure",
  "clj",
  "java",
  "node",
  "bb",
  "babashka",
  "sh",
  "bash",
  "zsh",
  "python",
  "python3",
]);

const FORBIDDEN_EXTENSIONS = new Set([
  ".sh",
  ".mjs",
  ".js",
  ".cjs",
  ".ts",
  ".mts",
  ".clj",
  ".cljk",
  ".cljc",
  ".cljs",
  ".jar",
  ".py",
]);

export function verifyNativeAmuBinary(binPath: string): NativeAmuCheckResult {
  const trimmed = binPath.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "E_AMU_BINARY_NOT_FOUND",
      reason: "Empty --amu-bin path",
    };
  }

  const baseLower = basename(trimmed).toLowerCase();
  const extLower = extname(trimmed).toLowerCase();
  if (FORBIDDEN_BINARY_NAMES.has(baseLower) || FORBIDDEN_EXTENSIONS.has(extLower)) {
    return {
      ok: false,
      code: "E_LEGACY_FALLBACK_REFUSED",
      reason: `Refused legacy/script binary '${trimmed}': native Amu Mach-O/ELF executable required (zero KBB/JVM/shell fallback)`,
    };
  }

  let resolvedPath: string;
  try {
    resolvedPath = realpathSync(trimmed);
  } catch {
    return {
      ok: false,
      code: "E_AMU_BINARY_NOT_FOUND",
      reason: `Amu binary not found at '${trimmed}'`,
    };
  }

  const resolvedBaseLower = basename(resolvedPath).toLowerCase();
  const resolvedExtLower = extname(resolvedPath).toLowerCase();
  if (FORBIDDEN_BINARY_NAMES.has(resolvedBaseLower) || FORBIDDEN_EXTENSIONS.has(resolvedExtLower)) {
    return {
      ok: false,
      code: "E_LEGACY_FALLBACK_REFUSED",
      reason: `Refused resolved legacy/script binary '${resolvedPath}': native Amu Mach-O/ELF executable required`,
    };
  }

  let st;
  try {
    st = statSync(resolvedPath);
  } catch {
    return {
      ok: false,
      code: "E_AMU_BINARY_NOT_FOUND",
      reason: `Cannot stat Amu binary '${resolvedPath}'`,
    };
  }

  if (!st.isFile()) {
    return {
      ok: false,
      code: "E_INVALID_AMU_BINARY",
      reason: `Amu binary path '${resolvedPath}' is not a regular file`,
    };
  }

  try {
    accessSync(resolvedPath, fsConstants.X_OK);
  } catch {
    return {
      ok: false,
      code: "E_INVALID_AMU_BINARY",
      reason: `Amu binary '${resolvedPath}' is not executable`,
    };
  }

  // Read magic header to guarantee authentic native ELF or Mach-O binary (refuse scripts/shebangs)
  const magic = Buffer.alloc(4);
  let fd = -1;
  try {
    fd = openSync(resolvedPath, "r");
    const bytesRead = readSync(fd, magic, 0, 4, 0);
    if (bytesRead < 4) {
      return {
        ok: false,
        code: "E_INVALID_AMU_BINARY",
        reason: `Amu binary '${resolvedPath}' is truncated (< 4 bytes)`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: "E_INVALID_AMU_BINARY",
      reason: `Failed reading Amu binary header '${resolvedPath}': ${String(err)}`,
    };
  } finally {
    if (fd >= 0) closeSync(fd);
  }

  const m0 = magic[0];
  const m1 = magic[1];
  const m2 = magic[2];
  const m3 = magic[3];

  let format: "macho" | "elf" | null = null;
  if (m0 === 0x7f && m1 === 0x45 && m2 === 0x4c && m3 === 0x46) {
    format = "elf";
  } else if (
    (m0 === 0xcf && m1 === 0xfa && m2 === 0xed && m3 === 0xfe) ||
    (m0 === 0xfe && m1 === 0xed && m2 === 0xfa && m3 === 0xcf) ||
    (m0 === 0xce && m1 === 0xfa && m2 === 0xed && m3 === 0xfe) ||
    (m0 === 0xfe && m1 === 0xed && m2 === 0xfa && m3 === 0xce) ||
    (m0 === 0xca && m1 === 0xfe && m2 === 0xba && m3 === 0xbe) ||
    (m0 === 0xbe && m1 === 0xba && m2 === 0xfe && m3 === 0xca)
  ) {
    format = "macho";
  }

  if (!format) {
    return {
      ok: false,
      code: "E_INVALID_AMU_BINARY",
      reason: `Refused non-native Amu binary '${resolvedPath}' (magic ${magic.toString("hex")}; expected native Mach-O or ELF executable)`,
    };
  }

  const sha256 = createHash("sha256").update(readFileSync(resolvedPath)).digest("hex");
  return {
    ok: true,
    requestedPath: trimmed,
    resolvedPath,
    format,
    sha256,
  };
}

export function detectNativeAmuBinary(cwd: string = process.cwd()): NativeAmuBinaryInfo | null {
  const candidates: string[] = [];
  if (process.env.KOTOBA_AMU_BIN) {
    candidates.push(process.env.KOTOBA_AMU_BIN);
  }
  candidates.push(
    join(cwd, "bin", "amu-cli.macho"),
    join(cwd, "bin", "amu"),
    join(cwd, "_native", "amu", "bin", "amu"),
    join(cwd, "_native", "amu", "seed", "bootstrap", "aarch64-macos", "amu-cli.macho"),
    join(cwd, "_native", "amu", "seed", "bootstrap", "aarch64-linux-static-root.elf"),
    resolve(cwd, "..", "amu", "bin", "amu"),
    resolve(cwd, "..", "amu", "seed", "bootstrap", "aarch64-macos", "amu-cli.macho"),
  );

  for (const candidate of candidates) {
    const res = verifyNativeAmuBinary(candidate);
    if (res.ok) {
      // Only accept platform-compatible executable format
      if (process.platform === "darwin" && res.format !== "macho") continue;
      if (process.platform === "linux" && res.format !== "elf") continue;
      return res;
    }
  }
  return null;
}

export function parseAmuCheckOutput(output: string, doc: TextDocumentIndex): LspDiagnostic[] {
  const diagnostics: LspDiagnostic[] = [];
  const lines = output.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === "ok") continue;

    // Example: seed: E2104 type mismatch in 'position': expected :i64 (byte 284)
    const byteMatch = line.match(/^(?:seed|amu):\s*(E[A-Z0-9_-]+)\s+(.*?)(?:\s*\(byte\s+(\d+)\))?$/);
    if (byteMatch) {
      const code = byteMatch[1];
      const message = byteMatch[2].trim();
      const byteOff = byteMatch[3] ? Number.parseInt(byteMatch[3], 10) : 0;
      const charOff = byteOffsetToCharOffset(doc.source, byteOff);
      const endOff = Math.min(doc.source.length, charOff + 1);
      const entry = lookupHostDiagnostic(code);
      diagnostics.push({
        range: makeRange(doc, charOff, endOff),
        severity: SEVERITY_RANK.error,
        code,
        source: "amu-native",
        message,
        ...(entry
          ? {
              codeDescription: { href: hostDiagnosticHref(entry) },
              data: { hostCatalog: { ...(entry.id ? { id: entry.id } : {}), kind: entry.kind, amuRevision: HOST_CATALOG_AMU.revision } },
            }
          : {}),
      });
      continue;
    }

    // Generic native Amu error fallback line
    diagnostics.push({
      range: makeRange(doc, 0, Math.min(1, doc.source.length)),
      severity: SEVERITY_RANK.error,
      code: "AMU-ERR",
      source: "amu-native",
      message: line,
    });
  }
  return diagnostics;
}

export function runNativeAmuCheck(
  amu: NativeAmuBinaryInfo,
  source: string,
  doc: TextDocumentIndex,
  sourcePaths: string[] = [],
  timeoutMs: number = 4000,
): LspDiagnostic[] {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-lsp-amu-"));
  const filePath = join(dir, "buffer.kotoba");
  try {
    writeFileSync(filePath, source, "utf8");
    const args = ["check", filePath];
    for (const sp of sourcePaths) {
      args.push("--source-path", sp);
    }
    const sanitizedEnv: Record<string, string> = {
      PATH: "/usr/bin:/bin",
      HOME: process.env.HOME ?? tmpdir(),
    };
    const proc = spawnSync(amu.resolvedPath, args, {
      encoding: "utf8",
      timeout: timeoutMs,
      env: sanitizedEnv,
      shell: false,
    });
    if (proc.error) {
      return [
        {
          range: makeRange(doc, 0, Math.min(1, doc.source.length)),
          severity: SEVERITY_RANK.error,
          code: "AMU-EXEC-FAIL",
          source: "amu-native",
          message: `Native Amu check failed to execute: ${proc.error.message}`,
        },
      ];
    }
    if (proc.status === 0) {
      return [];
    }
    const combined = `${proc.stderr ?? ""}\n${proc.stdout ?? ""}`.trim();
    const parsed = parseAmuCheckOutput(combined, doc);
    if (parsed.length > 0) return parsed;
    return [
      {
        range: makeRange(doc, 0, Math.min(1, doc.source.length)),
        severity: SEVERITY_RANK.error,
        code: "AMU-EXIT-NONZERO",
        source: "amu-native",
        message: `Native Amu check exited with status ${proc.status ?? -1}`,
      },
    ];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Tokenizer & S-Expression AST
// ---------------------------------------------------------------------------

export type TokenKind =
  | "lparen"
  | "rparen"
  | "lbracket"
  | "rbracket"
  | "lbrace"
  | "rbrace"
  | "lset"
  | "lcond"
  | "string"
  | "keyword"
  | "number"
  | "symbol"
  | "comment"
  | "reader";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
}

export interface TokenizeResult {
  tokens: Token[];
  diagnostics: LspDiagnostic[];
}

function isWhitespace(ch: number): boolean {
  return ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 44; // space, tab, LF, CR, comma
}

function isDelimiterChar(ch: number): boolean {
  return (
    ch === 40 || // (
    ch === 41 || // )
    ch === 91 || // [
    ch === 93 || // ]
    ch === 123 || // {
    ch === 125 || // }
    ch === 34 || // "
    ch === 59 // ;
  );
}

const NUMBER_RE = /^-?(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;

export function tokenizeKotoba(source: string, doc: TextDocumentIndex): TokenizeResult {
  const tokens: Token[] = [];
  const diagnostics: LspDiagnostic[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source.charCodeAt(i);
    if (isWhitespace(ch)) {
      i++;
      continue;
    }

    // Line comment
    if (ch === 59 /* ; */) {
      const start = i;
      while (i < len && source.charCodeAt(i) !== 10 /* \n */) {
        i++;
      }
      tokens.push({ kind: "comment", text: source.slice(start, i), start, end: i });
      continue;
    }

    // String literal
    if (ch === 34 /* " */) {
      const start = i;
      i++;
      let closed = false;
      while (i < len) {
        const c = source.charCodeAt(i);
        if (c === 92 /* \ */) {
          i += 2;
          continue;
        }
        if (c === 34 /* " */) {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        diagnostics.push({
          range: makeRange(doc, start, Math.min(len, start + 1)),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-SYN-001",
          source: "kotoba-lsp",
          message: "Unterminated string literal",
        });
      }
      tokens.push({ kind: "string", text: source.slice(start, Math.min(i, len)), start, end: Math.min(i, len) });
      continue;
    }

    // Dispatch macros #{, #?(, #_
    if (ch === 35 /* # */) {
      if (i + 1 < len && source.charCodeAt(i + 1) === 123 /* { */) {
        tokens.push({ kind: "lset", text: "#{", start: i, end: i + 2 });
        i += 2;
        continue;
      }
      if (
        i + 2 < len &&
        source.charCodeAt(i + 1) === 63 /* ? */ &&
        source.charCodeAt(i + 2) === 40 /* ( */
      ) {
        tokens.push({ kind: "lcond", text: "#?(", start: i, end: i + 3 });
        i += 3;
        continue;
      }
      if (i + 1 < len && source.charCodeAt(i + 1) === 95 /* _ */) {
        tokens.push({ kind: "reader", text: "#_", start: i, end: i + 2 });
        i += 2;
        continue;
      }
    }

    // Single-char delimiters
    if (ch === 40) {
      tokens.push({ kind: "lparen", text: "(", start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 41) {
      tokens.push({ kind: "rparen", text: ")", start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 91) {
      tokens.push({ kind: "lbracket", text: "[", start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 93) {
      tokens.push({ kind: "rbracket", text: "]", start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 123) {
      tokens.push({ kind: "lbrace", text: "{", start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 125) {
      tokens.push({ kind: "rbrace", text: "}", start: i, end: i + 1 });
      i++;
      continue;
    }

    // Reader macros ', `, ~@, ~, ^, @
    if (ch === 39 || ch === 96 || ch === 94 || ch === 64) {
      tokens.push({ kind: "reader", text: source[i], start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 126 /* ~ */) {
      if (i + 1 < len && source.charCodeAt(i + 1) === 64 /* @ */) {
        tokens.push({ kind: "reader", text: "~@", start: i, end: i + 2 });
        i += 2;
      } else {
        tokens.push({ kind: "reader", text: "~", start: i, end: i + 1 });
        i++;
      }
      continue;
    }

    // Atom: keyword, number, or symbol
    const start = i;
    while (i < len) {
      const c = source.charCodeAt(i);
      if (isWhitespace(c) || isDelimiterChar(c)) break;
      i++;
    }
    const text = source.slice(start, i);
    if (text.startsWith(":")) {
      tokens.push({ kind: "keyword", text, start, end: i });
    } else if (NUMBER_RE.test(text)) {
      tokens.push({ kind: "number", text, start, end: i });
    } else {
      tokens.push({ kind: "symbol", text, start, end: i });
    }
  }

  return { tokens, diagnostics };
}

export type SExprNode =
  | {
      kind: "list" | "vector" | "map" | "set" | "cond";
      openToken: Token;
      closeToken?: Token;
      items: SExprNode[];
      start: number;
      end: number;
    }
  | {
      kind: "atom";
      token: Token;
      start: number;
      end: number;
    }
  | {
      kind: "reader";
      prefix: Token;
      target?: SExprNode;
      start: number;
      end: number;
    };

interface OpenFrame {
  kind: "list" | "vector" | "map" | "set" | "cond";
  expectedClose: "rparen" | "rbracket" | "rbrace";
  expectedChar: string;
  openToken: Token;
  items: SExprNode[];
}

export interface ParseResult {
  forms: SExprNode[];
  diagnostics: LspDiagnostic[];
  hasDelimiterErrors: boolean;
}

export function parseKotobaTokens(tokens: Token[], doc: TextDocumentIndex): ParseResult {
  const diagnostics: LspDiagnostic[] = [];
  const rootForms: SExprNode[] = [];
  const stack: OpenFrame[] = [];
  let hasDelimiterErrors = false;

  // Filter out comments for AST structure
  const codeTokens = tokens.filter((t) => t.kind !== "comment");

  const pushNode = (node: SExprNode): void => {
    if (stack.length > 0) {
      stack[stack.length - 1].items.push(node);
    } else {
      rootForms.push(node);
    }
  };

  const pendingReaders: Token[] = [];

  const attachReaders = (node: SExprNode): SExprNode => {
    let wrapped = node;
    while (pendingReaders.length > 0) {
      const prefix = pendingReaders.pop()!;
      wrapped = {
        kind: "reader",
        prefix,
        target: wrapped,
        start: prefix.start,
        end: wrapped.end,
      };
    }
    return wrapped;
  };

  for (const tok of codeTokens) {
    if (tok.kind === "reader") {
      pendingReaders.push(tok);
      continue;
    }

    if (
      tok.kind === "lparen" ||
      tok.kind === "lbracket" ||
      tok.kind === "lbrace" ||
      tok.kind === "lset" ||
      tok.kind === "lcond"
    ) {
      let frameKind: OpenFrame["kind"];
      let expectedClose: OpenFrame["expectedClose"];
      let expectedChar: string;
      if (tok.kind === "lparen") {
        frameKind = "list";
        expectedClose = "rparen";
        expectedChar = ")";
      } else if (tok.kind === "lbracket") {
        frameKind = "vector";
        expectedClose = "rbracket";
        expectedChar = "]";
      } else if (tok.kind === "lbrace") {
        frameKind = "map";
        expectedClose = "rbrace";
        expectedChar = "}";
      } else if (tok.kind === "lset") {
        frameKind = "set";
        expectedClose = "rbrace";
        expectedChar = "}";
      } else {
        frameKind = "cond";
        expectedClose = "rparen";
        expectedChar = ")";
      }
      stack.push({
        kind: frameKind,
        expectedClose,
        expectedChar,
        openToken: tok,
        items: [],
      });
      continue;
    }

    if (tok.kind === "rparen" || tok.kind === "rbracket" || tok.kind === "rbrace") {
      if (stack.length === 0) {
        hasDelimiterErrors = true;
        diagnostics.push({
          range: makeRange(doc, tok.start, tok.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-SYN-002",
          source: "kotoba-lsp",
          message: `Unexpected closing delimiter '${tok.text}'`,
        });
        continue;
      }

      const top = stack[stack.length - 1];
      if (top.expectedClose === tok.kind) {
        stack.pop();
        const node: SExprNode = {
          kind: top.kind,
          openToken: top.openToken,
          closeToken: tok,
          items: top.items,
          start: top.openToken.start,
          end: tok.end,
        };
        pushNode(attachReaders(node));
      } else {
        hasDelimiterErrors = true;
        const openPos = offsetToPosition(doc, top.openToken.start);
        diagnostics.push({
          range: makeRange(doc, tok.start, tok.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-SYN-003",
          source: "kotoba-lsp",
          message: `Mismatched delimiter: expected '${top.expectedChar}' to close '${top.openToken.text}' opened at line ${openPos.line + 1}, got '${tok.text}'`,
        });
        // Check if an enclosing frame matches this closer to recover cleanly
        let matchIdx = -1;
        for (let k = stack.length - 2; k >= 0; k--) {
          if (stack[k].expectedClose === tok.kind) {
            matchIdx = k;
            break;
          }
        }
        if (matchIdx >= 0) {
          while (stack.length - 1 > matchIdx) {
            const unclosed = stack.pop()!;
            diagnostics.push({
              range: makeRange(doc, unclosed.openToken.start, unclosed.openToken.end),
              severity: SEVERITY_RANK.error,
              code: "KOTOBA-SYN-004",
              source: "kotoba-lsp",
              message: `Unclosed delimiter '${unclosed.openToken.text}': missing '${unclosed.expectedChar}'`,
            });
            const partial: SExprNode = {
              kind: unclosed.kind,
              openToken: unclosed.openToken,
              items: unclosed.items,
              start: unclosed.openToken.start,
              end: tok.start,
            };
            pushNode(partial);
          }
          const matched = stack.pop()!;
          const node: SExprNode = {
            kind: matched.kind,
            openToken: matched.openToken,
            closeToken: tok,
            items: matched.items,
            start: matched.openToken.start,
            end: tok.end,
          };
          pushNode(attachReaders(node));
        }
      }
      continue;
    }

    // Atom node
    pushNode(
      attachReaders({
        kind: "atom",
        token: tok,
        start: tok.start,
        end: tok.end,
      }),
    );
  }

  // Remaining unclosed openers at EOF
  while (stack.length > 0) {
    hasDelimiterErrors = true;
    const unclosed = stack.pop()!;
    diagnostics.push({
      range: makeRange(doc, unclosed.openToken.start, unclosed.openToken.end),
      severity: SEVERITY_RANK.error,
      code: "KOTOBA-SYN-004",
      source: "kotoba-lsp",
      message: `Unclosed delimiter '${unclosed.openToken.text}': missing '${unclosed.expectedChar}'`,
    });
    const partial: SExprNode = {
      kind: unclosed.kind,
      openToken: unclosed.openToken,
      items: unclosed.items,
      start: unclosed.openToken.start,
      end: doc.source.length,
    };
    pushNode(partial);
  }

  return { forms: rootForms, diagnostics, hasDelimiterErrors };
}

// ---------------------------------------------------------------------------
// Semantic Analysis: Symbols, Arity, Ambient Capability Checks, Hover & Def
// ---------------------------------------------------------------------------

export interface ParamSpec {
  name: string;
  type?: string;
}

export interface NamespaceRequire {
  targetNs: string;
  alias?: string;
  refers: string[];
  nsRange: LspRange;
  nsStart: number;
  nsEnd: number;
  aliasRange?: LspRange;
}

export interface SonzaiFieldSpec {
  name: string;
  type: string;
}

export interface SonzaiSymbolMeta {
  formKind:
    | "deftype"
    | "defaction"
    | "defontology"
    | "ontology"
    | "datatype"
    | "class"
    | "property"
    | "relation"
    | "action";
  fields?: SonzaiFieldSpec[];
  cidKind?: string;
  capabilities?: string[];
  authoritySource?: string;
  requiresOwner?: boolean;
}

export interface MacroDefAst {
  name: string;
  params: string[];
  restParam?: string;
  body: SExprNode[];
  range: LspRange;
  selectionRange: LspRange;
}

export interface SymbolDefinition {
  name: string;
  namespaceName?: string;
  kind: "namespace" | "function" | "value" | "local" | "type" | "action" | "ontology" | "macro";
  lspKind: number;
  signature: string;
  docString?: string;
  params?: ParamSpec[];
  minArity?: number;
  maxArity?: number;
  returnType?: string;
  /** How a local's type was obtained: "declared", "inferred", or a generic settlement note (KOTOBA-988). */
  typeOrigin?: string;
  effectRow?: string[];
  isPrivate: boolean;
  sonzaiMeta?: SonzaiSymbolMeta;
  range: LspRange;
  selectionRange: LspRange;
  scopeStart: number;
  scopeEnd: number;
}

export interface SymbolOccurrence {
  text: string;
  qualifier?: string;
  localName: string;
  start: number;
  end: number;
  nameStart: number;
  nameEnd: number;
  range: LspRange;
  nameRange: LspRange;
  isDefinition: boolean;
  isRequireNs?: boolean;
}

export interface DocumentAnalysis {
  sha256: string;
  doc: TextDocumentIndex;
  tokens: Token[];
  forms: SExprNode[];
  hasDelimiterErrors: boolean;
  diagnostics: LspDiagnostic[];
  namespaceName?: string;
  exports: Set<string>;
  requires: NamespaceRequire[];
  symbols: SymbolDefinition[];
  occurrences: SymbolOccurrence[];
  documentSymbols: LspDocumentSymbol[];
  declaredCapabilities: Set<string>;
  fnDeclStarts: Set<number>;
  callHeadStarts: Set<number>;
  nsNameStarts: Set<number>;
  declaredPureFns: Set<string>;
  macros: Map<string, MacroDefAst>;
}

const SYMBOL_KIND_NAMESPACE = 3;
const SYMBOL_KIND_CLASS = 5;
const SYMBOL_KIND_METHOD = 6;
const SYMBOL_KIND_INTERFACE = 11;
const SYMBOL_KIND_FUNCTION = 12;
const SYMBOL_KIND_VARIABLE = 13;
const SYMBOL_KIND_CONSTANT = 14;
const SYMBOL_KIND_STRUCT = 23;

export type KtbLintCode =
  | "KTB-L001"
  | "KTB-L002"
  | "KTB-L003"
  | "KTB-L004"
  | "KTB-L005"
  | "KTB-L006"
  | "KTB-L007"
  | "KTB-L008";

export const KTB_LINT_RULE_CATALOG: Record<
  KtbLintCode,
  { code: KtbLintCode; severity: LspDiagnosticSeverity; title: string; summary: string }
> = {
  "KTB-L001": {
    code: "KTB-L001",
    severity: SEVERITY_RANK.error,
    title: "Forbidden ambient process/shell execution",
    summary:
      "Ambient shell/process heads (process/exec, os/system, cmd/run, exec/sh, shell/exec) are forbidden; migrate to capability-gated proc/spawn.",
  },
  "KTB-L002": {
    code: "KTB-L002",
    severity: SEVERITY_RANK.error,
    title: "Forbidden ambient secret/keychain read",
    summary:
      "Direct secret/env/keychain reads violate ADR-0093 credential card custody; migrate to cred/use-handle.",
  },
  "KTB-L003": {
    code: "KTB-L003",
    severity: SEVERITY_RANK.error,
    title: "Forbidden unreviewed network egress",
    summary:
      "Unreviewed network heads (http/unsafe-get, net/raw-socket, curl/fetch) violate Green-Cross egress-off policy.",
  },
  "KTB-L004": {
    code: "KTB-L004",
    severity: SEVERITY_RANK.error,
    title: "Forbidden ambient wall clock or unseeded RNG",
    summary:
      "Ambient wall-clock or unseeded RNG calls break deterministic execution; pass explicit clock or RNG seed capability.",
  },
  "KTB-L005": {
    code: "KTB-L005",
    severity: SEVERITY_RANK.error,
    title: "Forbidden unchecked/destructive filesystem mutation",
    summary:
      "Unchecked or recursive filesystem mutation heads must migrate to bounded capability-gated fs/delete-bounded or fs/write.",
  },
  "KTB-L006": {
    code: "KTB-L006",
    severity: SEVERITY_RANK.error,
    title: "Forbidden dynamic bypass or CID-possession authority",
    summary:
      "Dynamic reflection/coercion/dlopen and ':authority-source :cid-possession' fail closed; require static dispatch and explicit ':kotoba/grant'.",
  },
  "KTB-L007": {
    code: "KTB-L007",
    severity: SEVERITY_RANK.warning,
    title: "Duplicate top-level definition in namespace",
    summary: "Top-level definitions within a Kotoba/Sonzai namespace must have unique names.",
  },
  "KTB-L008": {
    code: "KTB-L008",
    severity: SEVERITY_RANK.hint,
    title: "Missing explicit return type hint on typed function",
    summary:
      "Typed functions with annotated parameters should declare an explicit return type keyword (e.g. :i64, :bool).",
  },
};

export const SONZAI_SCALAR_TYPE_DOCS: Record<string, { signature: string; description: string }> = {
  ":i64": {
    signature: ":i64 (kotoba.sonzai/v1 scalar integer)",
    description: "Signed 64-bit canonical Kotoba/Sonzai integer (`Long` / ELF64 register word).",
  },
  ":u64": {
    signature: ":u64 (kotoba.sonzai/v1 scalar unsigned integer)",
    description: "Unsigned 64-bit integer used for physical addresses, masks, fuel budgets, and sizes.",
  },
  ":i32": {
    signature: ":i32 (kotoba.sonzai/v1 scalar integer)",
    description: "Signed 32-bit fixed-width integer.",
  },
  ":u32": {
    signature: ":u32 (kotoba.sonzai/v1 scalar unsigned integer)",
    description: "Unsigned 32-bit fixed-width integer.",
  },
  ":f64": {
    signature: ":f64 (kotoba.sonzai/v1 scalar float)",
    description: "IEEE-754 double-precision 64-bit floating-point number (canonical deterministic encoding).",
  },
  ":f32": {
    signature: ":f32 (kotoba.sonzai/v1 scalar float)",
    description: "IEEE-754 single-precision 32-bit floating-point number.",
  },
  ":bool": {
    signature: ":bool (kotoba.sonzai/v1 boolean)",
    description: "Boolean proposition value (`true` | `false`).",
  },
  ":str": {
    signature: ":str (kotoba.sonzai/v1 UTF-8 text)",
    description: "Canonical immutable UTF-8 string validated without ambient truncation.",
  },
  ":string": {
    signature: ":string (kotoba.sonzai/v1 UTF-8 text alias)",
    description: "Alias for `:str` canonical immutable UTF-8 text.",
  },
  ":bytes": {
    signature: ":bytes (kotoba.sonzai/v1 binary octet sequence)",
    description: "Immutable byte buffer used for ELF artifacts, digests, and PQ signatures.",
  },
  ":cid": {
    signature: ":cid (kotoba.sonzai/v1 content identifier)",
    description: "DAG-CBOR / SHA-256 content-addressed identifier (`bafyrei...`); identity only, never ambient authority.",
  },
  ":instant": {
    signature: ":instant (kotoba.sonzai/v1 timestamp)",
    description: "RFC-3339 / UTC monotonic instant supplied via explicit `:clock/read` capability.",
  },
  ":uuid": {
    signature: ":uuid (kotoba.sonzai/v1 RFC-4122 identifier)",
    description: "128-bit universally unique identifier for entity primary keys.",
  },
  ":keyword": {
    signature: ":keyword (kotoba.sonzai/v1 canonical interned keyword)",
    description: "Namespaced canonical S-form keyword (`:ns/name`).",
  },
  ":unit": {
    signature: ":unit (kotoba.sonzai/v1 void/unit)",
    description: "Canonical empty/unit return value.",
  },
};

export const SONZAI_COMPOUND_FORM_DOCS: Record<string, { signature: string; description: string }> = {
  ":vec": {
    signature: "[:vec <elem-type>] (kotoba.sonzai/v1 vector)",
    description: "Ordered homogeneous sequence type in `kotoba.sonzai/v1` S-form schemas.",
  },
  ":map": {
    signature: "[:map <key-type> <val-type>] (kotoba.sonzai/v1 map)",
    description: "Canonical key-ordered associative map in `kotoba.sonzai/v1`.",
  },
  ":set": {
    signature: "[:set <elem-type>] (kotoba.sonzai/v1 set)",
    description: "Deterministic canonical-order unique element set.",
  },
  ":opt": {
    signature: "[:opt <inner-type>] (kotoba.sonzai/v1 optional)",
    description: "Nullable/optional value (`nil` or `<inner-type>`), fail-closed when missing where required.",
  },
  ":tuple": {
    signature: "[:tuple <t0> <t1> ...] (kotoba.sonzai/v1 positional product)",
    description: "Fixed-arity heterogenous positional product type.",
  },
  ":record": {
    signature: "[:record {:field <type> ...}] (kotoba.sonzai/v1 closed product)",
    description: "Closed named-field record schema for `deftype` / `defaction` payloads.",
  },
  ":enum": {
    signature: "[:enum :v1 :v2 ...] (kotoba.sonzai/v1 closed enumeration)",
    description: "Finite closed set of allowed keyword enumerants.",
  },
  ":union": {
    signature: "[:union <t1> <t2> ...] (kotoba.sonzai/v1 tagged sum)",
    description: "Disjoint tagged union validated exhaustively at boundary.",
  },
  ":fn": {
    signature: "[:fn [<arg-types>...] <ret-type> {:effects [...]}] (kotoba.sonzai/v1 typed callable)",
    description: "Typed first-class function signature with explicit effect row.",
  },
  ":effect": {
    signature: "[:effect <cap-keyword> ...] (kotoba.sonzai/v1 effect row)",
    description: "Bounded capability effect row required for fail-closed sandboxed execution.",
  },
};

export const SONZAI_CID_KIND_DOCS: Record<string, { signature: string; description: string }> = {
  ":cid/source-form": {
    signature: ":cid/source-form (kotoba.sonzai/v1 CID kind)",
    description: "Canonical DAG-CBOR digest of an immutable Kotoba / Sonzai source S-form.",
  },
  ":cid/module": {
    signature: ":cid/module (kotoba.sonzai/v1 CID kind)",
    description: "Content identifier for a pinned Kotoba / Amu module and its exports.",
  },
  ":cid/type": {
    signature: ":cid/type (kotoba.sonzai/v1 CID kind)",
    description: "Content identifier committing to a closed `deftype` / `class` schema definition.",
  },
  ":cid/ontology": {
    signature: ":cid/ontology (kotoba.sonzai/v1 CID kind)",
    description: "Content identifier of a frozen `kotoba.sonzai/v1` / `kotoba/oac/v1` ontology graph (must use `:kotoba/grant`, never `:cid-possession`).",
  },
  ":cid/action": {
    signature: ":cid/action (kotoba.sonzai/v1 CID kind)",
    description: "Content identifier of a declarative `defaction` / `action` contract.",
  },
  ":cid/grant": {
    signature: ":cid/grant (kotoba.sonzai/v1 CID kind)",
    description: "Content identifier of an explicit capability grant object (`:authority-source :kotoba/grant`).",
  },
  ":cid/proof": {
    signature: ":cid/proof (kotoba.sonzai/v1 CID kind)",
    description: "Cryptographic verification / PQ ML-DSA-65 proof object CID.",
  },
  ":cid/evidence": {
    signature: ":cid/evidence (kotoba.sonzai/v1 CID kind)",
    description: "Immutable verification evidence CID (test logs, QEMU traces, ELF hashes).",
  },
  ":cid/artifact": {
    signature: ":cid/artifact (kotoba.sonzai/v1 CID kind)",
    description: "Content-addressed build output artifact CID (ELF64 / KEXE / VSIX).",
  },
  ":cid/receipt": {
    signature: ":cid/receipt (kotoba.sonzai/v1 CID kind)",
    description: "Fail-closed execution / qualification proposal receipt CID.",
  },
  ":cid/selfhost-artifact": {
    signature: ":cid/selfhost-artifact (kotoba.sonzai/v1 CID kind)",
    description: "Pinned Amu selfhost compiler / ET_REL kernel object artifact CID.",
  },
};

export const SONZAI_FORM_DOCS: Record<string, { signature: string; description: string }> = {
  deftype: {
    signature: "(deftype Name doc? attrs? [field :type ...])",
    description:
      "`kotoba.sonzai/v1` closed product type declaration. Sugar expanding to `(class Name ...)` with immutable field types and optional `:cid-kind`.",
  },
  defaction: {
    signature: "(defaction Name doc? {:params [...] :returns <type> :capabilities [...] :authority-source :kotoba/grant})",
    description:
      "`kotoba.sonzai/v1` capability-gated action declaration. Expands to `(action Name ...)` and forbids `:authority-source :cid-possession` (`KTB-L006`).",
  },
  defontology: {
    signature: "(defontology Name doc? attrs? & body)",
    description:
      "`kotoba.sonzai/v1` top-level Ontology-as-Code (`kotoba/oac/v1`) declaration. Expands to `(ontology Name ...)` containing `datatype`, `class`, `property`, `relation`, and `action` declarations.",
  },
  ontology: {
    signature: "(ontology :ns/name {:version ... :authority-source :kotoba/grant} & decls)",
    description: "Canonical `kotoba/oac/v1` ontology block grouping typed classes, properties, relations, and actions.",
  },
  datatype: {
    signature: "(datatype :ns/name {:base :i64 | :str | :cid ...})",
    description: "Declares a constrained scalar datatype inside a `kotoba/oac/v1` ontology.",
  },
  class: {
    signature: "(class :ns/name {:fields [...] :cid-kind :cid/type ...})",
    description: "Declares an entity class / object type inside a `kotoba/oac/v1` ontology.",
  },
  property: {
    signature: "(property :ns/name {:domain :class :range :type})",
    description: "Declares a functional typed property attached to an ontology class.",
  },
  relation: {
    signature: "(relation :ns/name {:from :class :to :class :cardinality ...})",
    description: "Declares a directional link/relation between ontology classes.",
  },
  action: {
    signature: "(action :ns/name {:params ... :returns ... :capabilities [...] :authority-source :kotoba/grant})",
    description: "Declares a governed ontology action executed inside capability & TOC bounds.",
  },
  defmacro: {
    signature: "(defmacro name doc? [params...] template)",
    description:
      "Declares a bounded compile-time Kotoba AST macro previewable deterministically via `kotoba/expandMacro`.",
  },
};

export const SONZAI_CAPABILITY_ATTR_DOCS: Record<string, { signature: string; description: string }> = {
  ":capabilities": {
    signature: ":capabilities [:<cap> ...]",
    description: "Explicit capability grant list admitted by the deny-by-default Kotoba capability host.",
  },
  ":kotoba/capabilities": {
    signature: ":kotoba/capabilities [:<cap> ...]",
    description: "Canonical qualified capability grant vector in `(ns ...)` or Sonzai declarations.",
  },
  ":authority-source": {
    signature: ":authority-source :kotoba/grant",
    description:
      "Specifies authority provenance. Must be `:kotoba/grant` or `:owner-gate`; `:cid-possession` is rejected fail-closed (`KTB-L006`).",
  },
  ":grant": {
    signature: ":grant :cid/grant",
    description: "Explicit immutable capability grant binding.",
  },
  ":effects": {
    signature: ":effects [:<cap> ...]",
    description: "Declared effect row validated against calls inside the function body (`KTB-H004`).",
  },
  ":pure": {
    signature: ":pure true|false",
    description: "Declares zero-effect pure function verified statically (`KTB-H004`).",
  },
  ":async": {
    signature: ":async true|false",
    description: "Marks function as non-blocking async; synchronous I/O inside triggers `KTB-H002`.",
  },
  ":fuel": {
    signature: ":fuel <u64>",
    description: "Deterministic execution fuel ceiling required for bounded KEXE/Wasm/LSP evaluation.",
  },
  ":timeout-ms": {
    signature: ":timeout-ms <u64>",
    description: "Upper-bound latency budget in milliseconds for async/I/O operations (`KTB-H003`).",
  },
  ":idempotent": {
    signature: ":idempotent true|false",
    description: "Declares whether an ontology action is safely repeatable without duplicate side effects.",
  },
  ":rollback": {
    signature: ":rollback <action-ref|boolean>",
    description: "Identifies verified rollback path for `handan-deploy-policy` / OSDK mutations.",
  },
  ":requires-owner": {
    signature: ":requires-owner true|false",
    description: "Isolates owner-gated steps (`KOTOBA-296` physical hardware / irreversible operations) fail-closed.",
  },
  ":cid-kind": {
    signature: ":cid-kind :cid/*",
    description: "Constrains the expected `:cid/*` content-identifier kind for a type or action.",
  },
  ":schema": {
    signature: ":schema <version-or-form>",
    description: "Declares schema identifier (`kotoba.sonzai/v1`, `kotoba/oac/v1`).",
  },
  ":fields": {
    signature: ":fields [{:name ... :type ...}]",
    description: "Structured field specification for `deftype` / `class` forms.",
  },
  ":params": {
    signature: ":params [name :type ...]",
    description: "Typed parameter schema vector on `defaction` / `action`.",
  },
  ":returns": {
    signature: ":returns <sonzai-type>",
    description: "Explicit return type contract for a `defaction` / `action`.",
  },
  ":extends": {
    signature: ":extends :<base-type>",
    description: "Ontology subtyping relation inheriting properties from a base class.",
  },
  ":implements": {
    signature: ":implements [:<interface> ...]",
    description: "Declares implemented ontology interfaces (`kotoba.sonzai/v1`).",
  },
};

const BUILTIN_DOCS: Record<string, { signature: string; description: string }> = {
  ns: {
    signature: "(ns name & clauses)",
    description:
      "Declares a Kotoba module namespace, optional capability grants `(:capabilities [...])`, exports `(:export [...])`, and explicit imports `(:require [...])`.",
  },
  defn: {
    signature: "(defn name doc? [params...] return-type? body...)",
    description: "Defines a public function in the current Kotoba namespace.",
  },
  "defn-": {
    signature: "(defn- name doc? [params...] return-type? body...)",
    description: "Defines a namespace-private helper function.",
  },
  def: {
    signature: "(def name doc? expr)",
    description: "Defines a top-level immutable binding.",
  },
  "def-": {
    signature: "(def- name doc? expr)",
    description: "Defines a namespace-private top-level immutable binding.",
  },
  let: {
    signature: "(let [binding expr ...] body...)",
    description: "Evaluates `body` with lexical immutable bindings.",
  },
  loop: {
    signature: "(loop [binding init ...] body...)",
    description: "Establishes a bounded tail-recursion point targeted by `recur`.",
  },
  recur: {
    signature: "(recur expr...)",
    description: "Tail-recursively rebinds the enclosing `loop` or `defn` parameters.",
  },
  if: {
    signature: "(if test then else?)",
    description: "Conditional branch; evaluates `then` when `test` is truthy, otherwise `else` (or `nil`).",
  },
  when: {
    signature: "(when test body...)",
    description: "Evaluates `body` sequentially when `test` is truthy.",
  },
  do: {
    signature: "(do expr...)",
    description: "Evaluates expressions in order and returns the value of the last expression.",
  },
  fn: {
    signature: "(fn name? [params...] body...)",
    description: "Creates an anonymous lexical function value.",
  },
  "option-or": {
    signature: "(option-or opt fallback)",
    description: "Unwraps an optional value or returns `fallback` when absent.",
  },
  "document-map": {
    signature: "(document-map k1 v1 ...)",
    description: "Constructs an immutable Kotoba `:document` map value.",
  },
  "document-get": {
    signature: "(document-get doc key)",
    description: "Looks up `key` in a `:document` map, returning an option.",
  },
  "document-vector": {
    signature: "(document-vector item...)",
    description: "Constructs an immutable Kotoba `:document` vector value.",
  },
  "document-vector-at": {
    signature: "(document-vector-at vec idx)",
    description: "Indexes a `:document` vector at `idx`, returning an option.",
  },
  "document-count": {
    signature: "(document-count doc)",
    description: "Returns the element count of a `:document` collection.",
  },
  "document-i64": {
    signature: "(document-i64 n)",
    description: "Wraps an `:i64` integer as a `:document` scalar.",
  },
};

const CORE_FIXED_ARITY: Record<string, { min: number; max: number }> = {
  not: { min: 1, max: 1 },
  inc: { min: 1, max: 1 },
  dec: { min: 1, max: 1 },
  "option-or": { min: 2, max: 2 },
  "document-get": { min: 2, max: 2 },
  "document-vector-at": { min: 2, max: 2 },
  "document-count": { min: 1, max: 1 },
  "document-i64": { min: 1, max: 1 },
  "document-i64-value": { min: 1, max: 1 },
};

const CAPABILITY_PREFIXES = new Set([
  "fs",
  "net",
  "http",
  "proc",
  "shell",
  "sys",
  "env",
  "clock",
  "time",
  "io",
  "ambient",
]);

const BANNED_HOST_INTEROP_PREFIXES = [
  "js/",
  "System/",
  "Runtime/",
  "java.",
  "javax.",
  "nbb.",
  "kbb.",
  "clojure.java.shell/",
];

const BANNED_HOST_INTEROP_EXACT = new Set([
  "eval",
  "load-file",
  "slurp",
  "spit",
]);

export interface ForbiddenAmbientLintRule {
  code: string;
  message: string;
  replacementHead?: string;
  requiredCap?: string;
  quickFixTitle: string;
}

const FORBIDDEN_AMBIENT_LINT_HEADS: Record<string, ForbiddenAmbientLintRule> = {
  "process/exec": {
    code: "KTB-L001",
    message: "Forbidden ambient process/shell head 'process/exec': migrate to explicit capability-gated 'proc/spawn'",
    replacementHead: "proc/spawn",
    requiredCap: "proc/spawn",
    quickFixTitle: "Migrate 'process/exec' to capability-gated 'proc/spawn'",
  },
  "os/system": {
    code: "KTB-L001",
    message: "Forbidden ambient process/shell head 'os/system': migrate to explicit capability-gated 'proc/spawn'",
    replacementHead: "proc/spawn",
    requiredCap: "proc/spawn",
    quickFixTitle: "Migrate 'os/system' to capability-gated 'proc/spawn'",
  },
  "cmd/run": {
    code: "KTB-L001",
    message: "Forbidden ambient process/shell head 'cmd/run': migrate to explicit capability-gated 'proc/spawn'",
    replacementHead: "proc/spawn",
    requiredCap: "proc/spawn",
    quickFixTitle: "Migrate 'cmd/run' to capability-gated 'proc/spawn'",
  },
  "exec/sh": {
    code: "KTB-L001",
    message: "Forbidden ambient shell head 'exec/sh': shell execution is forbidden; migrate to 'proc/spawn'",
    replacementHead: "proc/spawn",
    requiredCap: "proc/spawn",
    quickFixTitle: "Migrate 'exec/sh' to capability-gated 'proc/spawn'",
  },
  "shell/exec": {
    code: "KTB-L001",
    message: "Forbidden ambient shell head 'shell/exec': shell execution is forbidden; migrate to 'proc/spawn'",
    replacementHead: "proc/spawn",
    requiredCap: "proc/spawn",
    quickFixTitle: "Migrate 'shell/exec' to capability-gated 'proc/spawn'",
  },
  "env/get-secret": {
    code: "KTB-L002",
    message: "Forbidden ambient secret read 'env/get-secret': secrets must arrive via ADR-0093 credential card handle",
    replacementHead: "cred/use-handle",
    quickFixTitle: "Migrate 'env/get-secret' to ADR-0093 'cred/use-handle'",
  },
  "secret/read": {
    code: "KTB-L002",
    message: "Forbidden ambient secret read 'secret/read': secrets must arrive via ADR-0093 credential card handle",
    replacementHead: "cred/use-handle",
    quickFixTitle: "Migrate 'secret/read' to ADR-0093 'cred/use-handle'",
  },
  "keychain/get": {
    code: "KTB-L002",
    message: "Forbidden ambient keychain access 'keychain/get': use ADR-0093 credential card handle",
    replacementHead: "cred/use-handle",
    quickFixTitle: "Migrate 'keychain/get' to ADR-0093 'cred/use-handle'",
  },
  "http/unsafe-get": {
    code: "KTB-L003",
    message: "Forbidden unreviewed network head 'http/unsafe-get': violates Green-Cross egress-off policy",
    replacementHead: "net/reviewed-get",
    requiredCap: "net/egress",
    quickFixTitle: "Migrate 'http/unsafe-get' to Green-Cross 'net/reviewed-get'",
  },
  "net/raw-socket": {
    code: "KTB-L003",
    message: "Forbidden ambient raw socket head 'net/raw-socket': violates Green-Cross egress-off policy",
    replacementHead: "net/reviewed-connect",
    requiredCap: "net/egress",
    quickFixTitle: "Migrate 'net/raw-socket' to Green-Cross 'net/reviewed-connect'",
  },
  "curl/fetch": {
    code: "KTB-L003",
    message: "Forbidden ambient fetch head 'curl/fetch': migrate to Green-Cross reviewed 'net/reviewed-get'",
    replacementHead: "net/reviewed-get",
    requiredCap: "net/egress",
    quickFixTitle: "Migrate 'curl/fetch' to Green-Cross 'net/reviewed-get'",
  },
  "time/now-unchecked": {
    code: "KTB-L004",
    message: "Forbidden ambient wall-clock read 'time/now-unchecked': pass explicit monotonic clock capability",
    replacementHead: "clock/monotonic-ns",
    requiredCap: "clock/read",
    quickFixTitle: "Migrate 'time/now-unchecked' to explicit 'clock/monotonic-ns'",
  },
  "rand/unseeded": {
    code: "KTB-L004",
    message: "Forbidden ambient unseeded RNG 'rand/unseeded': pass explicit deterministic seed",
    replacementHead: "rng/next-seeded",
    quickFixTitle: "Migrate 'rand/unseeded' to deterministic 'rng/next-seeded'",
  },
  "math/random": {
    code: "KTB-L004",
    message: "Forbidden ambient unseeded RNG 'math/random': pass explicit deterministic seed",
    replacementHead: "rng/next-seeded",
    quickFixTitle: "Migrate 'math/random' to deterministic 'rng/next-seeded'",
  },
  "fs/rm-rf": {
    code: "KTB-L005",
    message: "Forbidden destructive ambient filesystem head 'fs/rm-rf': use bounded capability-gated 'fs/delete-bounded'",
    replacementHead: "fs/delete-bounded",
    requiredCap: "fs/write",
    quickFixTitle: "Migrate 'fs/rm-rf' to bounded 'fs/delete-bounded'",
  },
  "fs/write-unchecked": {
    code: "KTB-L005",
    message: "Forbidden unchecked filesystem write 'fs/write-unchecked': migrate to capability-gated 'fs/write'",
    replacementHead: "fs/write",
    requiredCap: "fs/write",
    quickFixTitle: "Migrate 'fs/write-unchecked' to capability-gated 'fs/write'",
  },
  "file/delete-tree": {
    code: "KTB-L005",
    message: "Forbidden destructive filesystem head 'file/delete-tree': migrate to bounded 'fs/delete-bounded'",
    replacementHead: "fs/delete-bounded",
    requiredCap: "fs/write",
    quickFixTitle: "Migrate 'file/delete-tree' to bounded 'fs/delete-bounded'",
  },
  "reflect/invoke": {
    code: "KTB-L006",
    message: "Forbidden dynamic reflection bypass 'reflect/invoke': static Kotoba dispatch required",
    quickFixTitle: "Remove forbidden 'reflect/invoke' call",
  },
  "unsafe/coerce": {
    code: "KTB-L006",
    message: "Forbidden type-safety bypass 'unsafe/coerce': explicit typed conversion required",
    quickFixTitle: "Remove forbidden 'unsafe/coerce' call",
  },
  "ffi/dlopen": {
    code: "KTB-L006",
    message: "Forbidden ambient dynamic library loader 'ffi/dlopen': static Amu FFI boundary required",
    quickFixTitle: "Remove forbidden 'ffi/dlopen' call",
  },
};

const KNOWN_CAPABILITY_KEYWORDS = [
  ":io/write",
  ":io/read",
  ":fs/read",
  ":fs/write",
  ":net/egress",
  ":proc/spawn",
  ":clock/read",
  ":env/read",
  ":cred/use-handle",
  ":async/spawn",
];

export const KNOWN_TYPE_KEYWORDS = new Set([
  ":i64",
  ":u64",
  ":i32",
  ":u32",
  ":i16",
  ":u16",
  ":i8",
  ":u8",
  ":f64",
  ":f32",
  ":bool",
  ":str",
  ":string",
  ":bytes",
  ":cid",
  ":instant",
  ":uuid",
  ":keyword",
  ":unit",
  ":void",
  ":any",
  ":document",
  ":option",
  ":opt",
  ":result",
  ":vec",
  ":map",
  ":set",
  ":tuple",
  ":record",
  ":enum",
  ":union",
  ":effect",
  ":handle",
  ":ptr",
  ":fn",
]);

const COARSE_CAP_SUGGESTIONS: Record<string, string> = {
  fs: ":fs/read",
  net: ":net/egress",
  io: ":io/write",
  proc: ":proc/spawn",
  clock: ":clock/read",
  env: ":env/read",
  sys: ":proc/spawn",
  http: ":net/egress",
  shell: ":proc/spawn",
  ambient: ":io/write",
};

const BLOCKING_ASYNC_HEADS: Record<string, string> = {
  "async/block-on": "async/await",
  "thread/sleep": "async/sleep-bounded",
  "clock/sleep-blocking": "async/sleep-bounded",
  "io/read-blocking": "async/await",
  "net/blocking-get": "net/reviewed-get",
};

const SYNC_IO_IN_ASYNC_HEADS: Record<string, string> = {
  "fs/read": "async/fs-read",
  "fs/write": "async/fs-write",
  "io/read": "async/await",
  "io/read-line": "async/await",
  "http/get": "net/reviewed-get",
  "http/post": "net/reviewed-get",
  "clock/sleep": "async/sleep-bounded",
};

const UNBOUNDED_ASYNC_IO_HEADS = new Set([
  "async/spawn",
  "async/await",
  "async/fetch",
  "net/reviewed-get",
  "net/reviewed-connect",
]);

function isCapabilityKeyword(kw: string): boolean {
  if (!kw.startsWith(":") || KNOWN_TYPE_KEYWORDS.has(kw)) return false;
  const bare = kw.slice(1);
  if (CAPABILITY_PREFIXES.has(bare)) return true;
  const slashIdx = bare.indexOf("/");
  if (slashIdx > 0) {
    const prefix = bare.slice(0, slashIdx);
    return CAPABILITY_PREFIXES.has(prefix) || prefix === "cred" || prefix === "async";
  }
  return false;
}

function isCapabilityCallHead(head: string): boolean {
  const slashIdx = head.indexOf("/");
  if (slashIdx <= 0) return false;
  const prefix = head.slice(0, slashIdx);
  return (
    CAPABILITY_PREFIXES.has(prefix) ||
    prefix === "cred" ||
    head === "async/spawn" ||
    head === "async/fetch" ||
    head === "async/block-on"
  );
}

const RESERVED_SPECIAL_FORMS = new Set([
  "ns",
  "defn",
  "defn-",
  "defmacro",
  "deftype",
  "defaction",
  "defontology",
  "ontology",
  "datatype",
  "class",
  "property",
  "relation",
  "action",
  "declare",
  "def",
  "def-",
  "let",
  "loop",
  "recur",
  "if",
  "when",
  "cond",
  "do",
  "fn",
  "and",
  "or",
  "not",
  "true",
  "false",
  "nil",
]);

function atomSymbol(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "symbol") return null;
  return node.token.text;
}

function atomKeyword(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "keyword") return null;
  return node.token.text;
}

// ---------------------------------------------------------------------------
// Type forms (KOTOBA-988): `:i64`, `[:set :any]`, `[:map :keyword :i64]`,
// `[:fn [[:i64] :bool]]`. A vector is a type form when its head is one of the
// type heads below and every item is itself a keyword or a nested vector of
// keywords; that keeps a body vector literal such as `[1 2]` out.
// ---------------------------------------------------------------------------
export const TYPE_FORM_HEADS: ReadonlySet<string> = new Set([
  ":vector", ":set", ":list", ":map", ":fn", ":option", ":result", ":ref", ":tuple", ":record",
]);

function renderTypeItems(node: SExprNode): string | null {
  const kw = atomKeyword(node);
  if (kw) return kw;
  if (node.kind !== "vector") return null;
  const parts: string[] = [];
  for (const item of node.items) {
    const r = renderTypeItems(item);
    if (r === null) return null;
    parts.push(r);
  }
  return `[${parts.join(" ")}]`;
}

/** The canonical text of a type form, or null when the node is not one. */
export function renderTypeForm(node: SExprNode | undefined): string | null {
  if (!node) return null;
  const kw = atomKeyword(node);
  if (kw) return kw;
  if (node.kind !== "vector" || node.items.length === 0) return null;
  const head = atomKeyword(node.items[0]);
  if (!head || !TYPE_FORM_HEADS.has(head)) return null;
  return renderTypeItems(node);
}

function atomString(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "string") return null;
  const raw = node.token.text;
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return raw;
}

function atomName(node: SExprNode | undefined): { name: string; isKeyword: boolean } | null {
  const sym = atomSymbol(node);
  if (sym) return { name: sym, isKeyword: false };
  const kw = atomKeyword(node);
  if (kw) return { name: kw, isKeyword: true };
  return null;
}

function unwrapReaderMeta(node: SExprNode | undefined): {
  inner: SExprNode | undefined;
  isPrivateMeta: boolean;
} {
  let cur = node;
  let isPrivateMeta = false;
  while (cur && cur.kind === "reader") {
    if (cur.prefix.text === "^" && cur.target) {
      if (atomKeyword(cur.target) === ":private") {
        isPrivateMeta = true;
      } else if (cur.target.kind === "map") {
        for (let i = 0; i + 1 < cur.target.items.length; i += 2) {
          if (atomKeyword(cur.target.items[i]) === ":private" && atomSymbol(cur.target.items[i + 1]) === "true") {
            isPrivateMeta = true;
          }
        }
      }
      cur = cur.target;
    } else {
      break;
    }
  }
  return { inner: cur, isPrivateMeta };
}

function consumeLeadingMeta(
  items: SExprNode[],
  startIndex: number,
): { index: number; isPrivateMeta: boolean } {
  let idx = startIndex;
  let isPrivateMeta = false;
  while (idx < items.length) {
    const item = items[idx];
    if (item.kind === "reader" && item.prefix.text === "^") {
      const check = unwrapReaderMeta(item);
      if (check.isPrivateMeta) isPrivateMeta = true;
      idx++;
      continue;
    }
    break;
  }
  return { index: idx, isPrivateMeta };
}

interface ParsedParams {
  params: Array<{ name: string; type?: string; node: SExprNode }>;
  minArity: number;
  maxArity: number;
  signaturePart: string;
}

function parseParamVector(vecNode: SExprNode): ParsedParams {
  const params: Array<{ name: string; type?: string; node: SExprNode }> = [];
  if (vecNode.kind !== "vector") {
    return { params, minArity: 0, maxArity: 0, signaturePart: "[]" };
  }
  let variadic = false;
  const items = vecNode.items;
  let i = 0;
  while (i < items.length) {
    const item = items[i];
    if (item.kind === "reader" && item.prefix.text === "^") {
      i++;
      continue;
    }
    const sym = atomSymbol(item);
    if (sym === "&") {
      variadic = true;
      i++;
      if (i < items.length) {
        const restSym = atomSymbol(items[i]);
        if (restSym) {
          params.push({ name: restSym, node: items[i] });
        }
        i++;
      }
      continue;
    }
    if (sym) {
      let typeAnnotation: string | undefined;
      if (i + 1 < items.length) {
        const nextType = renderTypeForm(items[i + 1]);
        if (nextType) {
          typeAnnotation = nextType;
          i++;
        }
      }
      params.push({ name: sym, type: typeAnnotation, node: item });
    }
    i++;
  }

  const fixedCount = variadic ? Math.max(0, params.length - 1) : params.length;
  const sigPieces = params.map((p, idx) => {
    const prefix = variadic && idx === params.length - 1 ? "& " : "";
    return p.type ? `${prefix}${p.name} ${p.type}` : `${prefix}${p.name}`;
  });
  return {
    params,
    minArity: fixedCount,
    maxArity: variadic ? Number.POSITIVE_INFINITY : fixedCount,
    signaturePart: `[${sigPieces.join(" ")}]`,
  };
}

function extractDeclaredCapabilities(forms: SExprNode[]): Set<string> {
  const caps = new Set<string>();
  const addCapNode = (node: SExprNode): void => {
    const kw = atomKeyword(node);
    if (kw) {
      caps.add(kw.slice(1)); // store without leading ':'
      return;
    }
    const sym = atomSymbol(node);
    if (sym) {
      caps.add(sym);
    }
  };

  for (const form of forms) {
    if (form.kind !== "list" || form.items.length === 0) continue;
    const head = atomSymbol(form.items[0]);
    if (head === "ns") {
      for (let i = 2; i < form.items.length; i++) {
        const clause = form.items[i];
        // (:capabilities [:io/write :fs/read]) or (:require-cap [:io/write])
        if (clause.kind === "list" && clause.items.length >= 2) {
          const clauseKey = atomKeyword(clause.items[0]);
          if (clauseKey === ":capabilities" || clauseKey === ":require-cap" || clauseKey === ":caps") {
            for (let j = 1; j < clause.items.length; j++) {
              const entry = clause.items[j];
              if (entry.kind === "vector" || entry.kind === "set") {
                for (const c of entry.items) addCapNode(c);
              } else {
                addCapNode(entry);
              }
            }
          }
        }
        // {:kotoba/capabilities [:io/write]}
        if (clause.kind === "map") {
          for (let j = 0; j + 1 < clause.items.length; j += 2) {
            const k = atomKeyword(clause.items[j]);
            if (k === ":kotoba/capabilities" || k === ":capabilities") {
              const v = clause.items[j + 1];
              if (v.kind === "vector" || v.kind === "set") {
                for (const c of v.items) addCapNode(c);
              }
            }
          }
        }
      }
    } else if (head === "capability" || head === "require-capability") {
      for (let i = 1; i < form.items.length; i++) {
        const arg = form.items[i];
        if (arg.kind === "vector" || arg.kind === "set") {
          for (const c of arg.items) addCapNode(c);
        } else {
          addCapNode(arg);
        }
      }
    }
  }
  return caps;
}

function isCapabilityGranted(declared: Set<string>, callName: string): boolean {
  if (declared.has(callName)) return true;
  const slashIdx = callName.indexOf("/");
  if (slashIdx > 0) {
    const nsPart = callName.slice(0, slashIdx);
    if (declared.has(nsPart) || declared.has(`${nsPart}/*`)) return true;
  }
  return false;
}

function formatArity(min: number, max: number): string {
  if (min === max) return `${min}`;
  if (!Number.isFinite(max)) return `at least ${min}`;
  return `${min}..${max}`;
}

function extractNamespaceMetadata(
  forms: SExprNode[],
  doc: TextDocumentIndex,
): { namespaceName?: string; exports: Set<string>; requires: NamespaceRequire[] } {
  let namespaceName: string | undefined;
  const exports = new Set<string>();
  const requires: NamespaceRequire[] = [];

  const addExportNode = (node: SExprNode): void => {
    const sym = atomSymbol(node);
    if (sym) exports.add(sym);
  };

  const parseRequireSpec = (spec: SExprNode): void => {
    const bareSym = atomSymbol(spec);
    if (bareSym) {
      requires.push({
        targetNs: bareSym,
        refers: [],
        nsRange: makeRange(doc, spec.start, spec.end),
        nsStart: spec.start,
        nsEnd: spec.end,
      });
      return;
    }
    if (spec.kind === "vector" && spec.items.length >= 1) {
      const nsNode = spec.items[0];
      const targetNs = atomSymbol(nsNode);
      if (!targetNs) return;
      let alias: string | undefined;
      let aliasRange: LspRange | undefined;
      const refers: string[] = [];
      for (let i = 1; i < spec.items.length; i++) {
        const kw = atomKeyword(spec.items[i]);
        if (kw === ":as" && i + 1 < spec.items.length) {
          const aliasNode = spec.items[i + 1];
          const aliasSym = atomSymbol(aliasNode);
          if (aliasSym) {
            alias = aliasSym;
            aliasRange = makeRange(doc, aliasNode.start, aliasNode.end);
          }
          i++;
        } else if (kw === ":refer" && i + 1 < spec.items.length) {
          const refNode = spec.items[i + 1];
          if (refNode.kind === "vector") {
            for (const item of refNode.items) {
              const s = atomSymbol(item);
              if (s) refers.push(s);
            }
          }
          i++;
        }
      }
      requires.push({
        targetNs,
        alias,
        refers,
        nsRange: makeRange(doc, nsNode.start, nsNode.end),
        nsStart: nsNode.start,
        nsEnd: nsNode.end,
        aliasRange,
      });
    }
  };

  for (const form of forms) {
    if (form.kind !== "list" || form.items.length < 2) continue;
    if (atomSymbol(form.items[0]) !== "ns") continue;
    const nsMeta = consumeLeadingMeta(form.items, 1);
    const nsSym = atomSymbol(form.items[nsMeta.index]);
    if (nsSym && !namespaceName) {
      namespaceName = nsSym;
    }
    for (let i = nsMeta.index + 1; i < form.items.length; i++) {
      const clause = form.items[i];
      if (clause.kind === "list" && clause.items.length >= 2) {
        const key = atomKeyword(clause.items[0]);
        if (key === ":export") {
          for (let j = 1; j < clause.items.length; j++) {
            const entry = clause.items[j];
            if (entry.kind === "vector" || entry.kind === "set") {
              for (const item of entry.items) addExportNode(item);
            } else {
              addExportNode(entry);
            }
          }
        } else if (key === ":require") {
          for (let j = 1; j < clause.items.length; j++) {
            parseRequireSpec(clause.items[j]);
          }
        }
      } else if (clause.kind === "map") {
        for (let j = 0; j + 1 < clause.items.length; j += 2) {
          const k = atomKeyword(clause.items[j]);
          if (k === ":kotoba/export" || k === ":export") {
            const v = clause.items[j + 1];
            if (v.kind === "vector" || v.kind === "set") {
              for (const item of v.items) addExportNode(item);
            }
          }
        }
      }
    }
  }

  return { namespaceName, exports, requires };
}

function collectBodyEffects(nodes: SExprNode[], effects: Set<string>): void {
  for (const node of nodes) {
    if (node.kind === "reader") {
      if (node.prefix.text === "#_" || node.prefix.text === "'" || node.prefix.text === "`") continue;
      if (node.target) collectBodyEffects([node.target], effects);
      continue;
    }
    if (node.kind === "list" && node.items.length > 0) {
      const head = atomSymbol(node.items[0]);
      if (head) {
        const slashIdx = head.indexOf("/");
        if (slashIdx > 0) {
          const prefix = head.slice(0, slashIdx);
          if (CAPABILITY_PREFIXES.has(prefix)) {
            effects.add(`:${head}`);
          }
        }
      }
      collectBodyEffects(node.items, effects);
    } else if (node.kind === "vector" || node.kind === "map" || node.kind === "set" || node.kind === "cond") {
      collectBodyEffects(node.items, effects);
    }
  }
}

interface WalkHygieneContext {
  inAsyncOrLoop: boolean;
  inTimeout: boolean;
  fnEffect?: {
    fnName: string;
    pureMode: boolean;
    declaredEffects: Set<string> | null;
  };
}

function parseDefnAttrEffects(mapNode: SExprNode): {
  isPure: boolean;
  isAsync: boolean;
  declaredEffects: Set<string> | null;
} {
  let isPure = false;
  let isAsync = false;
  let declaredEffects: Set<string> | null = null;
  if (mapNode.kind !== "map") return { isPure, isAsync, declaredEffects };
  for (let i = 0; i + 1 < mapNode.items.length; i += 2) {
    const k = atomKeyword(mapNode.items[i]);
    const v = mapNode.items[i + 1];
    if (k === ":pure" && atomSymbol(v) === "true") {
      isPure = true;
    } else if (k === ":async" && atomSymbol(v) === "true") {
      isAsync = true;
    } else if (k === ":effects" && (v.kind === "vector" || v.kind === "set")) {
      declaredEffects = new Set<string>();
      for (const item of v.items) {
        const kw = atomKeyword(item);
        if (kw) declaredEffects.add(kw.slice(1));
        else {
          const sym = atomSymbol(item);
          if (sym) declaredEffects.add(sym);
        }
      }
    }
  }
  return { isPure, isAsync, declaredEffects };
}

function hasTimeoutOrFuelArg(args: SExprNode[]): boolean {
  for (const arg of args) {
    const kw = atomKeyword(arg);
    if (kw === ":timeout-ms" || kw === ":timeout" || kw === ":fuel") return true;
    if (arg.kind === "map") {
      for (let i = 0; i + 1 < arg.items.length; i += 2) {
        const mk = atomKeyword(arg.items[i]);
        if (mk === ":timeout-ms" || mk === ":timeout" || mk === ":fuel") return true;
      }
    }
  }
  return false;
}

export function analyzeKotobaSource(source: string): DocumentAnalysis {
  const sha256 = createHash("sha256").update(source).digest("hex");
  const doc = buildTextDocument(source);
  const { tokens, diagnostics: tokDiags } = tokenizeKotoba(source, doc);
  const { forms, diagnostics: parseDiags, hasDelimiterErrors } = parseKotobaTokens(tokens, doc);

  const diagnostics: LspDiagnostic[] = [...tokDiags, ...parseDiags];
  const symbols: SymbolDefinition[] = [];
  const occurrences: SymbolOccurrence[] = [];
  const documentSymbols: LspDocumentSymbol[] = [];
  const declaredCapabilities = extractDeclaredCapabilities(forms);
  const { namespaceName, exports: explicitExports, requires } = extractNamespaceMetadata(forms, doc);
  const exportsSet = new Set<string>(explicitExports);
  const seenTopLevelDefs = new Map<string, SymbolDefinition>();
  const defTokenStarts = new Set<number>();
  const fnDeclStarts = new Set<number>();
  const callHeadStarts = new Set<number>();
  const nsNameStarts = new Set<number>();
  const requireNsStarts = new Set<number>();
  const declaredPureFns = new Set<string>();
  const macros = new Map<string, MacroDefAst>();

  for (const req of requires) {
    requireNsStarts.add(req.nsStart);
  }

  const checkCapabilityNodeHygiene = (node: SExprNode): void => {
    const kw = atomKeyword(node);
    const sym = atomSymbol(node);
    const raw = kw ? kw.slice(1) : sym;
    if (!raw) return;
    if (raw.endsWith("/*") || raw in COARSE_CAP_SUGGESTIONS) {
      const base = raw.endsWith("/*") ? raw.slice(0, -2) : raw;
      const suggestion = COARSE_CAP_SUGGESTIONS[base] ?? `:${base}/read`;
      diagnostics.push({
        range: makeRange(doc, node.start, node.end),
        severity: SEVERITY_RANK.hint,
        code: "KTB-H001",
        source: "kotoba-lsp",
        message: `Coarse or wildcard capability ':${raw}' violates least-privilege hygiene; prefer scoped capability '${suggestion}'`,
      });
    }
  };

  const inspectSonzaiAttrsAndAuthority = (nodes: SExprNode[]): SonzaiSymbolMeta => {
    const caps: string[] = [];
    const fields: SonzaiFieldSpec[] = [];
    let cidKind: string | undefined;
    let authoritySource: string | undefined;
    let requiresOwner: boolean | undefined;

    const visitNode = (n: SExprNode): void => {
      if (n.kind === "reader") {
        if (n.target) visitNode(n.target);
        return;
      }
      if (n.kind === "vector") {
        // Check typed field vectors like [name :i64 owner :bool]
        let vi = 0;
        while (vi + 1 < n.items.length) {
          const fnNode = n.items[vi];
          const ftNode = n.items[vi + 1];
          const fSym = atomSymbol(fnNode);
          const fType = atomKeyword(ftNode);
          if (fSym && fSym !== "&" && fType) {
            fields.push({ name: fSym, type: fType });
            vi += 2;
            continue;
          }
          break;
        }
        for (const item of n.items) visitNode(item);
        return;
      }
      if (n.kind === "map") {
        for (let i = 0; i + 1 < n.items.length; i += 2) {
          const kNode = n.items[i];
          const vNode = n.items[i + 1];
          const k = atomKeyword(kNode);
          if (k === ":authority-source") {
            const v = atomKeyword(vNode) ?? atomSymbol(vNode) ?? atomString(vNode) ?? undefined;
            if (v) authoritySource = v;
            if (v === ":cid-possession") {
              diagnostics.push({
                range: makeRange(doc, vNode.start, vNode.end),
                severity: SEVERITY_RANK.error,
                code: "KTB-L006",
                source: "kotoba-lsp",
                message:
                  "Forbidden ':authority-source :cid-possession': CID possession never grants authority; require explicit ':kotoba/grant'",
              });
            }
          } else if (k === ":cid-kind") {
            cidKind = atomKeyword(vNode) ?? cidKind;
          } else if (k === ":requires-owner") {
            const b = atomSymbol(vNode);
            if (b === "true") requiresOwner = true;
            else if (b === "false") requiresOwner = false;
          } else if (k === ":capabilities" || k === ":kotoba/capabilities") {
            if (vNode.kind === "vector" || vNode.kind === "set") {
              for (const c of vNode.items) {
                const ck = atomKeyword(c);
                if (ck) caps.push(ck);
              }
            }
          } else if (k === ":fields" && (vNode.kind === "vector" || vNode.kind === "map")) {
            if (vNode.kind === "map") {
              for (let fi = 0; fi + 1 < vNode.items.length; fi += 2) {
                const fn = atomKeyword(vNode.items[fi]) ?? atomSymbol(vNode.items[fi]);
                const ft = atomKeyword(vNode.items[fi + 1]) ?? atomSymbol(vNode.items[fi + 1]);
                if (fn && ft) fields.push({ name: fn, type: ft });
              }
            } else {
              for (const item of vNode.items) {
                if (item.kind === "map") {
                  let fn: string | undefined;
                  let ft: string | undefined;
                  for (let mi = 0; mi + 1 < item.items.length; mi += 2) {
                    const mk = atomKeyword(item.items[mi]);
                    if (mk === ":name") fn = atomKeyword(item.items[mi + 1]) ?? atomSymbol(item.items[mi + 1]) ?? undefined;
                    if (mk === ":type" || mk === ":range")
                      ft = atomKeyword(item.items[mi + 1]) ?? atomSymbol(item.items[mi + 1]) ?? undefined;
                  }
                  if (fn && ft) fields.push({ name: fn, type: ft });
                }
              }
            }
          } else if (k === ":params" && vNode.kind === "vector") {
            let pi = 0;
            while (pi + 1 < vNode.items.length) {
              const pn = atomSymbol(vNode.items[pi]) ?? atomKeyword(vNode.items[pi]);
              const pt = atomKeyword(vNode.items[pi + 1]) ?? atomSymbol(vNode.items[pi + 1]);
              if (pn && pt) {
                fields.push({ name: pn, type: pt });
                pi += 2;
              } else {
                break;
              }
            }
          }
          visitNode(vNode);
        }
        return;
      }
      if (n.kind === "list" || n.kind === "set" || n.kind === "cond") {
        for (const item of n.items) visitNode(item);
      }
    };

    for (const node of nodes) visitNode(node);
    return {
      formKind: "ontology",
      ...(fields.length > 0 ? { fields } : {}),
      ...(cidKind ? { cidKind } : {}),
      ...(caps.length > 0 ? { capabilities: caps } : {}),
      ...(authoritySource ? { authoritySource } : {}),
      ...(requiresOwner !== undefined ? { requiresOwner } : {}),
    };
  };

  // Pass 1: collect top-level definitions (ns, defn, defn-, def, def-, defmacro, deftype, defaction, defontology)
  const topLevelFunctions = new Map<string, SymbolDefinition>();

  for (const form of forms) {
    if (form.kind !== "list" || form.items.length === 0) continue;
    const head = atomSymbol(form.items[0]);
    if (!head) continue;

    if (head === "ns") {
      const nsMeta = consumeLeadingMeta(form.items, 1);
      if (nsMeta.index >= form.items.length || !atomSymbol(form.items[nsMeta.index])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-001",
          source: "kotoba-lsp",
          message: "'ns' requires a namespace symbol as its first argument",
        });
        continue;
      }
      const nsNode = form.items[nsMeta.index];
      const nsName = atomSymbol(nsNode)!;
      defTokenStarts.add(nsNode.start);
      nsNameStarts.add(nsNode.start);
      for (let i = nsMeta.index + 1; i < form.items.length; i++) {
        const clause = form.items[i];
        if (clause.kind === "list" && clause.items.length >= 2) {
          const ck = atomKeyword(clause.items[0]);
          if (ck === ":capabilities" || ck === ":require-cap" || ck === ":caps") {
            for (let j = 1; j < clause.items.length; j++) {
              const entry = clause.items[j];
              if (entry.kind === "vector" || entry.kind === "set") {
                for (const c of entry.items) checkCapabilityNodeHygiene(c);
              } else {
                checkCapabilityNodeHygiene(entry);
              }
            }
          }
        } else if (clause.kind === "map") {
          for (let j = 0; j + 1 < clause.items.length; j += 2) {
            const mk = atomKeyword(clause.items[j]);
            if (mk === ":kotoba/capabilities" || mk === ":capabilities") {
              const mv = clause.items[j + 1];
              if (mv.kind === "vector" || mv.kind === "set") {
                for (const c of mv.items) checkCapabilityNodeHygiene(c);
              }
            }
          }
        }
      }
      const docStr = nsMeta.index + 1 < form.items.length ? atomString(form.items[nsMeta.index + 1]) ?? undefined : undefined;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nsNode.start, nsNode.end);
      const sym: SymbolDefinition = {
        name: nsName,
        namespaceName: nsName,
        kind: "namespace",
        lspKind: SYMBOL_KIND_NAMESPACE,
        signature: `(ns ${nsName})`,
        docString: docStr,
        effectRow: Array.from(declaredCapabilities)
          .sort()
          .map((c) => `:${c}`),
        isPrivate: false,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      symbols.push(sym);
      documentSymbols.push({
        name: nsName,
        detail: "namespace",
        kind: SYMBOL_KIND_NAMESPACE,
        range: fullRange,
        selectionRange: selRange,
      });
    } else if (head === "capability" || head === "require-capability") {
      for (let i = 1; i < form.items.length; i++) {
        const arg = form.items[i];
        if (arg.kind === "vector" || arg.kind === "set") {
          for (const c of arg.items) checkCapabilityNodeHygiene(c);
        } else {
          checkCapabilityNodeHygiene(arg);
        }
      }
    } else if (head === "declare") {
      for (let i = 1; i < form.items.length; i++) {
        const dName = atomSymbol(form.items[i]);
        if (!dName) continue;
        defTokenStarts.add(form.items[i].start);
        const sym: SymbolDefinition = {
          name: dName,
          namespaceName,
          kind: "value",
          lspKind: SYMBOL_KIND_CONSTANT,
          signature: `(declare ${dName})`,
          effectRow: [],
          isPrivate: false,
          range: makeRange(doc, form.items[i].start, form.items[i].end),
          selectionRange: makeRange(doc, form.items[i].start, form.items[i].end),
          scopeStart: 0,
          scopeEnd: source.length,
        };
        symbols.push(sym);
      }
    } else if (head === "defn" || head === "defn-") {
      const meta = consumeLeadingMeta(form.items, 1);
      const isPrivate = head === "defn-" || meta.isPrivateMeta;
      if (meta.index >= form.items.length || !atomSymbol(form.items[meta.index])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: `'${head}' requires a function name symbol, parameter vector, and body`,
        });
        continue;
      }
      const nameNode = form.items[meta.index];
      const fnName = atomSymbol(nameNode)!;
      defTokenStarts.add(nameNode.start);
      fnDeclStarts.add(nameNode.start);
      let idx = meta.index + 1;
      let docStr: string | undefined;
      if (idx < form.items.length && atomString(form.items[idx]) !== null) {
        docStr = atomString(form.items[idx])!;
        idx++;
      }
      if (idx < form.items.length && form.items[idx].kind === "map") {
        const attrs = parseDefnAttrEffects(form.items[idx]);
        if (attrs.isPure) declaredPureFns.add(fnName);
        idx++; // optional attr map
      }
      if (fnName.startsWith("pure-")) declaredPureFns.add(fnName);

      // Support both single-arity `[params] ...` and multi-arity `([params] ...) ...`
      if (idx < form.items.length && form.items[idx].kind === "list") {
        const arityClauses: Array<{
          parsed: ParsedParams;
          returnType?: string;
          bodyNodes: SExprNode[];
          clauseNode: SExprNode;
        }> = [];
        let malformedClause = false;
        for (let ci = idx; ci < form.items.length; ci++) {
          const clause = form.items[ci];
          if (clause.kind === "map" && ci === form.items.length - 1) continue; // trailing attr map
          if (clause.kind !== "list" || clause.items.length < 2 || clause.items[0].kind !== "vector") {
            malformedClause = true;
            break;
          }
          const parsed = parseParamVector(clause.items[0]);
          let cIdx = 1;
          let retType: string | undefined;
          if (cIdx < clause.items.length && renderTypeForm(clause.items[cIdx]) !== null && cIdx + 1 < clause.items.length) {
            retType = renderTypeForm(clause.items[cIdx])!;
            cIdx++;
          }
          const hasTypedParams = parsed.params.some((p) => p.type !== undefined);
          if (hasTypedParams && !retType && cIdx < clause.items.length) {
            diagnostics.push({
              range: makeRange(doc, clause.items[0].start, clause.items[0].end),
              severity: SEVERITY_RANK.hint,
              code: "KTB-L008",
              source: "kotoba-lsp",
              message: `Typed function '${fnName}' is missing an explicit return type keyword (e.g. :i64)`,
            });
          }
          arityClauses.push({
            parsed,
            returnType: retType,
            bodyNodes: clause.items.slice(cIdx),
            clauseNode: clause,
          });
        }
        if (malformedClause || arityClauses.length === 0) {
          diagnostics.push({
            range: makeRange(doc, form.start, form.end),
            severity: SEVERITY_RANK.error,
            code: "KOTOBA-ARITY-002",
            source: "kotoba-lsp",
            message: `'${head} ${fnName}' is missing a valid parameter vector [...] or arity clauses ([...] ...)`,
          });
          continue;
        }
        let minArity = Number.POSITIVE_INFINITY;
        let maxArity = 0;
        const bodyEffects = new Set<string>();
        for (const ac of arityClauses) {
          if (ac.parsed.minArity < minArity) minArity = ac.parsed.minArity;
          if (ac.parsed.maxArity > maxArity) maxArity = ac.parsed.maxArity;
          collectBodyEffects(ac.bodyNodes, bodyEffects);
        }
        const sigClauseText = arityClauses.map((ac) => ac.parsed.signaturePart).join(" ");
        const firstRet = arityClauses.find((ac) => ac.returnType)?.returnType;
        const fullRange = makeRange(doc, form.start, form.end);
        const selRange = makeRange(doc, nameNode.start, nameNode.end);
        const fnSym: SymbolDefinition = {
          name: fnName,
          namespaceName,
          kind: "function",
          lspKind: SYMBOL_KIND_FUNCTION,
          signature: `(${head} ${fnName} ${sigClauseText})`,
          docString: docStr,
          params: arityClauses[0].parsed.params.map((p) => ({ name: p.name, type: p.type })),
          minArity,
          maxArity,
          returnType: firstRet,
          effectRow: Array.from(bodyEffects).sort(),
          isPrivate,
          range: fullRange,
          selectionRange: selRange,
          scopeStart: 0,
          scopeEnd: source.length,
        };
        if (seenTopLevelDefs.has(fnName)) {
          diagnostics.push({
            range: selRange,
            severity: SEVERITY_RANK.warning,
            code: "KTB-L007",
            source: "kotoba-lsp",
            message: `Duplicate top-level definition '${fnName}' in namespace`,
          });
        } else {
          seenTopLevelDefs.set(fnName, fnSym);
        }
        if (!isPrivate && explicitExports.size === 0) {
          exportsSet.add(fnName);
        }
        symbols.push(fnSym);
        topLevelFunctions.set(fnName, fnSym);
        documentSymbols.push({
          name: fnName,
          detail: sigClauseText,
          kind: SYMBOL_KIND_FUNCTION,
          range: fullRange,
          selectionRange: selRange,
        });
        for (const ac of arityClauses) {
          for (const p of ac.parsed.params) {
            defTokenStarts.add(p.node.start);
            symbols.push({
              name: p.name,
              namespaceName,
              kind: "local",
              lspKind: SYMBOL_KIND_VARIABLE,
              signature: p.type ? `param ${p.name} ${p.type}` : `param ${p.name}`,
              returnType: p.type,
              isPrivate: true,
              range: makeRange(doc, p.node.start, p.node.end),
              selectionRange: makeRange(doc, p.node.start, p.node.end),
              scopeStart: ac.clauseNode.start,
              scopeEnd: ac.clauseNode.end,
            });
          }
        }
        continue;
      }

      if (idx >= form.items.length || form.items[idx].kind !== "vector") {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: `'${head} ${fnName}' is missing a parameter vector [...]`,
        });
        continue;
      }
      const paramVec = form.items[idx];
      idx++;
      let returnType: string | undefined;
      if (idx < form.items.length && renderTypeForm(form.items[idx]) !== null && idx + 1 < form.items.length) {
        returnType = renderTypeForm(form.items[idx])!;
        idx++;
      }
      if (idx >= form.items.length) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: `'${head} ${fnName}' requires at least one body expression`,
        });
      }

      const parsedParams = parseParamVector(paramVec);
      const hasTypedParams = parsedParams.params.some((p) => p.type !== undefined);
      if (hasTypedParams && !returnType && idx < form.items.length) {
        diagnostics.push({
          range: makeRange(doc, paramVec.start, paramVec.end),
          severity: SEVERITY_RANK.hint,
          code: "KTB-L008",
          source: "kotoba-lsp",
          message: `Typed function '${fnName}' is missing an explicit return type keyword (e.g. :i64)`,
        });
      }

      const bodyEffects = new Set<string>();
      collectBodyEffects(form.items.slice(idx), bodyEffects);

      const retPart = returnType ? ` ${returnType}` : "";
      const signature = `(${head} ${fnName} ${parsedParams.signaturePart}${retPart})`;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      const fnSym: SymbolDefinition = {
        name: fnName,
        namespaceName,
        kind: "function",
        lspKind: SYMBOL_KIND_FUNCTION,
        signature,
        docString: docStr,
        params: parsedParams.params.map((p) => ({ name: p.name, type: p.type })),
        minArity: parsedParams.minArity,
        maxArity: parsedParams.maxArity,
        returnType,
        effectRow: Array.from(bodyEffects).sort(),
        isPrivate,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      if (seenTopLevelDefs.has(fnName)) {
        diagnostics.push({
          range: selRange,
          severity: SEVERITY_RANK.warning,
          code: "KTB-L007",
          source: "kotoba-lsp",
          message: `Duplicate top-level definition '${fnName}' in namespace`,
        });
      } else {
        seenTopLevelDefs.set(fnName, fnSym);
      }
      if (!isPrivate && explicitExports.size === 0) {
        exportsSet.add(fnName);
      }
      symbols.push(fnSym);
      topLevelFunctions.set(fnName, fnSym);
      documentSymbols.push({
        name: fnName,
        detail: `${parsedParams.signaturePart}${retPart}`,
        kind: SYMBOL_KIND_FUNCTION,
        range: fullRange,
        selectionRange: selRange,
      });

      // Register parameter symbols scoped to this defn
      for (const p of parsedParams.params) {
        defTokenStarts.add(p.node.start);
        symbols.push({
          name: p.name,
          namespaceName,
          kind: "local",
          lspKind: SYMBOL_KIND_VARIABLE,
          signature: p.type ? `param ${p.name} ${p.type}` : `param ${p.name}`,
          returnType: p.type,
          isPrivate: true,
          range: makeRange(doc, p.node.start, p.node.end),
          selectionRange: makeRange(doc, p.node.start, p.node.end),
          scopeStart: form.start,
          scopeEnd: form.end,
        });
      }
    } else if (head === "def" || head === "def-") {
      const meta = consumeLeadingMeta(form.items, 1);
      const isPrivate = head === "def-" || meta.isPrivateMeta;
      const remainingCount = form.items.length - meta.index;
      if (remainingCount < 2 || remainingCount > 3 || !atomSymbol(form.items[meta.index])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-003",
          source: "kotoba-lsp",
          message: `'${head}' requires a symbol name and value expression (optional docstring)`,
        });
        continue;
      }
      const nameNode = form.items[meta.index];
      const defName = atomSymbol(nameNode)!;
      defTokenStarts.add(nameNode.start);
      const docStr =
        remainingCount === 3 ? atomString(form.items[meta.index + 1]) ?? undefined : undefined;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      const sym: SymbolDefinition = {
        name: defName,
        namespaceName,
        kind: "value",
        lspKind: SYMBOL_KIND_CONSTANT,
        signature: `(${head} ${defName})`,
        docString: docStr,
        effectRow: [],
        isPrivate,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      if (seenTopLevelDefs.has(defName)) {
        diagnostics.push({
          range: selRange,
          severity: SEVERITY_RANK.warning,
          code: "KTB-L007",
          source: "kotoba-lsp",
          message: `Duplicate top-level definition '${defName}' in namespace`,
        });
      } else {
        seenTopLevelDefs.set(defName, sym);
      }
      if (!isPrivate && explicitExports.size === 0) {
        exportsSet.add(defName);
      }
      symbols.push(sym);
      documentSymbols.push({
        name: defName,
        detail: isPrivate ? "private value" : "value",
        kind: SYMBOL_KIND_CONSTANT,
        range: fullRange,
        selectionRange: selRange,
      });
    } else if (head === "defmacro") {
      const meta = consumeLeadingMeta(form.items, 1);
      const isPrivate = meta.isPrivateMeta;
      if (meta.index >= form.items.length || !atomSymbol(form.items[meta.index])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: "'defmacro' requires a macro name symbol, parameter vector, and template body",
        });
        continue;
      }
      const nameNode = form.items[meta.index];
      const macroName = atomSymbol(nameNode)!;
      defTokenStarts.add(nameNode.start);
      fnDeclStarts.add(nameNode.start);
      let idx = meta.index + 1;
      let docStr: string | undefined;
      if (idx < form.items.length && atomString(form.items[idx]) !== null) {
        docStr = atomString(form.items[idx])!;
        idx++;
      }
      if (idx >= form.items.length || form.items[idx].kind !== "vector" || idx + 1 >= form.items.length) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: `'defmacro ${macroName}' requires a parameter vector [...] and template body`,
        });
        continue;
      }
      const parsed = parseParamVector(form.items[idx]);
      const rawItems = form.items[idx].items;
      const ampIdx = rawItems.findIndex((n) => atomSymbol(n) === "&");
      const paramNames: string[] = [];
      let restParam: string | undefined;
      for (let pi = 0; pi < parsed.params.length; pi++) {
        if (ampIdx >= 0 && pi === parsed.params.length - 1) {
          restParam = parsed.params[pi].name;
        } else {
          paramNames.push(parsed.params[pi].name);
        }
      }
      const bodyNodes = form.items.slice(idx + 1);
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      macros.set(macroName, {
        name: macroName,
        params: paramNames,
        restParam,
        body: bodyNodes,
        range: fullRange,
        selectionRange: selRange,
      });
      const macroSym: SymbolDefinition = {
        name: macroName,
        namespaceName,
        kind: "macro",
        lspKind: SYMBOL_KIND_METHOD,
        signature: `(defmacro ${macroName} ${parsed.signaturePart})`,
        docString: docStr,
        params: parsed.params.map((p) => ({ name: p.name, type: p.type })),
        minArity: parsed.minArity,
        maxArity: parsed.maxArity,
        effectRow: [],
        isPrivate,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      if (seenTopLevelDefs.has(macroName)) {
        diagnostics.push({
          range: selRange,
          severity: SEVERITY_RANK.warning,
          code: "KTB-L007",
          source: "kotoba-lsp",
          message: `Duplicate top-level definition '${macroName}' in namespace`,
        });
      } else {
        seenTopLevelDefs.set(macroName, macroSym);
      }
      if (!isPrivate && explicitExports.size === 0) {
        exportsSet.add(macroName);
      }
      symbols.push(macroSym);
      documentSymbols.push({
        name: macroName,
        detail: `macro ${parsed.signaturePart}`,
        kind: SYMBOL_KIND_METHOD,
        range: fullRange,
        selectionRange: selRange,
      });
    } else if (head === "deftype" || head === "defaction" || head === "defontology" || head === "ontology") {
      const meta = consumeLeadingMeta(form.items, 1);
      const nameNode = form.items[meta.index];
      const named = atomName(nameNode);
      if (!named) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-003",
          source: "kotoba-lsp",
          message: `'${head}' requires a symbol or keyword identifier as its first argument`,
        });
        continue;
      }
      const defName = named.name;
      defTokenStarts.add(nameNode.start);
      let idx = meta.index + 1;
      let docStr: string | undefined;
      if (idx < form.items.length && atomString(form.items[idx]) !== null) {
        docStr = atomString(form.items[idx])!;
        idx++;
      }
      const bodyNodes = form.items.slice(idx);
      const sonzaiMeta = inspectSonzaiAttrsAndAuthority(bodyNodes);
      sonzaiMeta.formKind = head;
      const symKind: SymbolDefinition["kind"] =
        head === "deftype" ? "type" : head === "defaction" ? "action" : "ontology";
      const lspKind =
        head === "deftype"
          ? SYMBOL_KIND_STRUCT
          : head === "defaction"
            ? SYMBOL_KIND_METHOD
            : SYMBOL_KIND_INTERFACE;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      const sym: SymbolDefinition = {
        name: defName,
        namespaceName,
        kind: symKind,
        lspKind,
        signature: `(${head} ${defName})`,
        docString: docStr,
        effectRow: sonzaiMeta.capabilities ?? [],
        isPrivate: meta.isPrivateMeta,
        sonzaiMeta,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      if (seenTopLevelDefs.has(defName)) {
        diagnostics.push({
          range: selRange,
          severity: SEVERITY_RANK.warning,
          code: "KTB-L007",
          source: "kotoba-lsp",
          message: `Duplicate top-level definition '${defName}' in namespace`,
        });
      } else {
        seenTopLevelDefs.set(defName, sym);
      }
      if (!meta.isPrivateMeta && explicitExports.size === 0) {
        exportsSet.add(defName);
      }
      symbols.push(sym);

      const children: LspDocumentSymbol[] = [];
      if (head === "defontology" || head === "ontology") {
        for (const child of bodyNodes) {
          if (child.kind !== "list" || child.items.length < 2) continue;
          const chHead = atomSymbol(child.items[0]);
          if (
            chHead !== "datatype" &&
            chHead !== "class" &&
            chHead !== "property" &&
            chHead !== "relation" &&
            chHead !== "action" &&
            chHead !== "deftype" &&
            chHead !== "defaction"
          ) {
            continue;
          }
          const chNameNode = child.items[1];
          const chNamed = atomName(chNameNode);
          if (!chNamed) continue;
          defTokenStarts.add(chNameNode.start);
          const chRest = child.items.slice(2);
          const chDoc = chRest.length > 0 ? atomString(chRest[0]) ?? undefined : undefined;
          const chMeta = inspectSonzaiAttrsAndAuthority(chRest);
          chMeta.formKind = chHead;
          const chSymKind: SymbolDefinition["kind"] =
            chHead === "action" || chHead === "defaction" ? "action" : chHead === "datatype" || chHead === "class" || chHead === "deftype" ? "type" : "ontology";
          const chLspKind =
            chSymKind === "action"
              ? SYMBOL_KIND_METHOD
              : chHead === "class" || chHead === "deftype"
                ? SYMBOL_KIND_CLASS
                : SYMBOL_KIND_STRUCT;
          const chFullRange = makeRange(doc, child.start, child.end);
          const chSelRange = makeRange(doc, chNameNode.start, chNameNode.end);
          symbols.push({
            name: chNamed.name,
            namespaceName,
            kind: chSymKind,
            lspKind: chLspKind,
            signature: `(${chHead} ${chNamed.name})`,
            docString: chDoc,
            effectRow: chMeta.capabilities ?? [],
            isPrivate: false,
            sonzaiMeta: chMeta,
            range: chFullRange,
            selectionRange: chSelRange,
            scopeStart: 0,
            scopeEnd: source.length,
          });
          if (explicitExports.size === 0) {
            exportsSet.add(chNamed.name);
          }
          children.push({
            name: chNamed.name,
            detail: chHead,
            kind: chLspKind,
            range: chFullRange,
            selectionRange: chSelRange,
          });
        }
      }
      documentSymbols.push({
        name: defName,
        detail: `kotoba.sonzai/v1 ${head}`,
        kind: lspKind,
        range: fullRange,
        selectionRange: selRange,
        ...(children.length > 0 ? { children } : {}),
      });
    }
  }

  // Pass 2: walk all expressions for special-form arity, local function call arity,
  // local bindings, ambient capability enforcement, and v2.1 hygiene hints
  const walk = (
    node: SExprNode,
    lexicalLocals: Set<string>,
    isQuoted: boolean,
    hygiene: WalkHygieneContext = { inAsyncOrLoop: false, inTimeout: false },
  ): void => {
    if (node.kind === "reader") {
      const nextQuoted = isQuoted || node.prefix.text === "'" || node.prefix.text === "`";
      if (node.prefix.text === "#_") return; // discard reader macro
      if (node.target) walk(node.target, lexicalLocals, nextQuoted, hygiene);
      return;
    }

    if (node.kind === "vector" || node.kind === "map" || node.kind === "set" || node.kind === "cond") {
      for (const item of node.items) {
        walk(item, lexicalLocals, isQuoted, hygiene);
      }
      return;
    }

    if (node.kind !== "list" || node.items.length === 0) {
      return;
    }

    if (isQuoted) {
      return;
    }

    const headNode = node.items[0];
    const head = atomSymbol(headNode);
    const args = node.items.slice(1);
    if (head) {
      callHeadStarts.add(headNode.start);
    }

    if (head === "ns") {
      // Do not treat ns clauses as runtime calls
      return;
    }

    if (head === "defn" || head === "defn-") {
      const meta = consumeLeadingMeta(node.items, 1);
      const fnName = atomSymbol(node.items[meta.index]) ?? "<anon>";
      let idx = meta.index + 1;
      if (idx < node.items.length && atomString(node.items[idx]) !== null) idx++;
      let pureMode = fnName.startsWith("pure-");
      let isAsyncFn = fnName.endsWith("-async");
      let declaredEffects: Set<string> | null = null;
      if (idx < node.items.length && node.items[idx].kind === "map") {
        const attrs = parseDefnAttrEffects(node.items[idx]);
        if (attrs.isPure) pureMode = true;
        if (attrs.isAsync) isAsyncFn = true;
        if (attrs.declaredEffects) declaredEffects = attrs.declaredEffects;
        idx++;
      }
      const fnHygiene: WalkHygieneContext = {
        inAsyncOrLoop: isAsyncFn,
        inTimeout: false,
        fnEffect: pureMode || declaredEffects ? { fnName, pureMode, declaredEffects } : undefined,
      };
      if (idx < node.items.length && node.items[idx].kind === "list") {
        for (let ci = idx; ci < node.items.length; ci++) {
          const clause = node.items[ci];
          if (clause.kind !== "list" || clause.items.length < 2 || clause.items[0].kind !== "vector") continue;
          const clauseLocals = new Set(lexicalLocals);
          const parsed = parseParamVector(clause.items[0]);
          for (const p of parsed.params) clauseLocals.add(p.name);
          let cIdx = 1;
          if (cIdx < clause.items.length && atomKeyword(clause.items[cIdx]) !== null && cIdx + 1 < clause.items.length) {
            cIdx++;
          }
          for (let i = cIdx; i < clause.items.length; i++) {
            walk(clause.items[i], clauseLocals, false, fnHygiene);
          }
        }
        return;
      }
      const nextLocals = new Set(lexicalLocals);
      if (idx < node.items.length && node.items[idx].kind === "vector") {
        const parsed = parseParamVector(node.items[idx]);
        for (const p of parsed.params) nextLocals.add(p.name);
        idx++;
      }
      if (idx < node.items.length && atomKeyword(node.items[idx]) !== null && idx + 1 < node.items.length) {
        idx++;
      }
      for (let i = idx; i < node.items.length; i++) {
        walk(node.items[i], nextLocals, false, fnHygiene);
      }
      return;
    }

    if (head === "def" || head === "def-") {
      const meta = consumeLeadingMeta(node.items, 1);
      const remainingCount = node.items.length - meta.index;
      const valIdx = remainingCount === 3 ? meta.index + 2 : meta.index + 1;
      if (valIdx < node.items.length) {
        walk(node.items[valIdx], lexicalLocals, false, hygiene);
      }
      return;
    }

    if (
      head === "defmacro" ||
      head === "deftype" ||
      head === "defaction" ||
      head === "defontology" ||
      head === "ontology" ||
      head === "datatype" ||
      head === "class" ||
      head === "property" ||
      head === "relation" ||
      head === "action" ||
      head === "declare"
    ) {
      return;
    }

    if (head === "if") {
      if (args.length < 2 || args.length > 3) {
        diagnostics.push({
          range: makeRange(doc, node.start, node.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-004",
          source: "kotoba-lsp",
          message: `Wrong number of arguments (${args.length}) to 'if'; expected 2..3`,
        });
      }
      for (const a of args) walk(a, lexicalLocals, false, hygiene);
      return;
    }

    if (head === "let" || head === "loop") {
      const nextLocals = new Set(lexicalLocals);
      const nextHygiene: WalkHygieneContext =
        head === "loop" ? { ...hygiene, inAsyncOrLoop: true } : hygiene;
      if (args.length < 2 || args[0].kind !== "vector") {
        diagnostics.push({
          range: makeRange(doc, node.start, node.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-005",
          source: "kotoba-lsp",
          message: `'${head}' requires a binding vector [name expr ...] and at least one body expression`,
        });
      } else {
        const bindings = args[0].items;
        if (bindings.length % 2 !== 0) {
          diagnostics.push({
            range: makeRange(doc, args[0].start, args[0].end),
            severity: SEVERITY_RANK.error,
            code: "KOTOBA-ARITY-005",
            source: "kotoba-lsp",
            message: `'${head}' binding vector requires an even number of forms (got ${bindings.length})`,
          });
        }
        for (let b = 0; b + 1 < bindings.length; b += 2) {
          walk(bindings[b + 1], nextLocals, false, nextHygiene);
          const bindName = atomSymbol(bindings[b]);
          if (bindName) {
            defTokenStarts.add(bindings[b].start);
            nextLocals.add(bindName);
            const bindingSym: SymbolDefinition = {
              name: bindName,
              namespaceName,
              kind: "local",
              lspKind: SYMBOL_KIND_VARIABLE,
              signature: `${head} binding ${bindName}`,
              isPrivate: true,
              range: makeRange(doc, bindings[b].start, bindings[b].end),
              selectionRange: makeRange(doc, bindings[b].start, bindings[b].end),
              scopeStart: node.start,
              scopeEnd: node.end,
            };
            LOCAL_BINDING_INIT.set(bindingSym, bindings[b + 1]);
            symbols.push(bindingSym);
          }
        }
      }
      for (let i = 1; i < args.length; i++) {
        walk(args[i], nextLocals, false, nextHygiene);
      }
      return;
    }

    if (head === "when") {
      if (args.length < 2) {
        diagnostics.push({
          range: makeRange(doc, node.start, node.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-006",
          source: "kotoba-lsp",
          message: `Wrong number of arguments (${args.length}) to 'when'; expected at least 2`,
        });
      }
      for (const a of args) walk(a, lexicalLocals, false, hygiene);
      return;
    }

    if (head === "fn") {
      let idx = 1;
      const nextLocals = new Set(lexicalLocals);
      if (idx < node.items.length && atomSymbol(node.items[idx])) {
        nextLocals.add(atomSymbol(node.items[idx])!);
        idx++;
      }
      if (idx >= node.items.length || node.items[idx].kind !== "vector" || idx + 1 >= node.items.length) {
        diagnostics.push({
          range: makeRange(doc, node.start, node.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-007",
          source: "kotoba-lsp",
          message: "'fn' requires a parameter vector [...] and at least one body expression",
        });
      } else {
        const parsed = parseParamVector(node.items[idx]);
        for (const p of parsed.params) {
          defTokenStarts.add(p.node.start);
          nextLocals.add(p.name);
          symbols.push({
            name: p.name,
            namespaceName,
            kind: "local",
            lspKind: SYMBOL_KIND_VARIABLE,
            signature: p.type ? `param ${p.name} ${p.type}` : `param ${p.name}`,
            returnType: p.type,
            isPrivate: true,
            range: makeRange(doc, p.node.start, p.node.end),
            selectionRange: makeRange(doc, p.node.start, p.node.end),
            scopeStart: node.start,
            scopeEnd: node.end,
          });
        }
        idx++;
        for (let i = idx; i < node.items.length; i++) {
          walk(node.items[i], nextLocals, false, hygiene);
        }
      }
      return;
    }

    if (head) {
      // 0. Check KTB-L001..L006 forbidden ambient heads (with deterministic quick-fixes)
      const lintRule = FORBIDDEN_AMBIENT_LINT_HEADS[head];
      if (lintRule) {
        diagnostics.push({
          range: makeRange(doc, headNode.start, headNode.end),
          severity: SEVERITY_RANK.error,
          code: lintRule.code,
          source: "kotoba-lsp",
          message: lintRule.message,
        });
      } else {
        // 1. Check banned legacy host-interop escape hatches (always fail-closed)
        const isBannedHost =
          BANNED_HOST_INTEROP_EXACT.has(head) ||
          BANNED_HOST_INTEROP_PREFIXES.some((prefix) => head.startsWith(prefix));
        if (isBannedHost) {
          diagnostics.push({
            range: makeRange(doc, headNode.start, headNode.end),
            severity: SEVERITY_RANK.error,
            code: "KOTOBA-CAP-002",
            source: "kotoba-lsp",
            message: `Disallowed host interop or ambient bypass '${head}': Kotoba forbids implicit JVM/JS/KBB host authority`,
          });
        } else {
          // 2. Check ambient capability calls (deny-by-default unless declared in ns :capabilities)
          const slashIdx = head.indexOf("/");
          if (slashIdx > 0) {
            const nsPrefix = head.slice(0, slashIdx);
            if (CAPABILITY_PREFIXES.has(nsPrefix) && !isCapabilityGranted(declaredCapabilities, head)) {
              diagnostics.push({
                range: makeRange(doc, headNode.start, headNode.end),
                severity: SEVERITY_RANK.error,
                code: "KOTOBA-CAP-001",
                source: "kotoba-lsp",
                message: `Ambient capability '${head}' requires explicit declaration ':${head}' in (ns ... (:capabilities [...]))`,
              });
            }
          }
        }
      }

      // 2b. Check KTB-H002..KTB-H004 static capability/effect/async-I/O hygiene hints
      if (head in BLOCKING_ASYNC_HEADS) {
        diagnostics.push({
          range: makeRange(doc, headNode.start, headNode.end),
          severity: SEVERITY_RANK.hint,
          code: "KTB-H002",
          source: "kotoba-lsp",
          message: `Blocking call '${head}' stalls cooperative scheduler; prefer non-blocking '${BLOCKING_ASYNC_HEADS[head]}'`,
        });
      } else if (hygiene.inAsyncOrLoop && head in SYNC_IO_IN_ASYNC_HEADS) {
        diagnostics.push({
          range: makeRange(doc, headNode.start, headNode.end),
          severity: SEVERITY_RANK.hint,
          code: "KTB-H002",
          source: "kotoba-lsp",
          message: `Synchronous I/O '${head}' inside loop/async context; prefer non-blocking '${SYNC_IO_IN_ASYNC_HEADS[head]}'`,
        });
      }

      if (UNBOUNDED_ASYNC_IO_HEADS.has(head) && !hygiene.inTimeout && !hasTimeoutOrFuelArg(args)) {
        diagnostics.push({
          range: makeRange(doc, headNode.start, headNode.end),
          severity: SEVERITY_RANK.hint,
          code: "KTB-H003",
          source: "kotoba-lsp",
          message: `Unbounded async/I/O call '${head}'; wrap in (async/with-timeout <ms> ...) or pass explicit :timeout-ms / :fuel bound`,
        });
      }

      if (hygiene.fnEffect && isCapabilityCallHead(head)) {
        const { fnName, pureMode, declaredEffects } = hygiene.fnEffect;
        if (pureMode && (!declaredEffects || !isCapabilityGranted(declaredEffects, head))) {
          diagnostics.push({
            range: makeRange(doc, headNode.start, headNode.end),
            severity: SEVERITY_RANK.hint,
            code: "KTB-H004",
            source: "kotoba-lsp",
            message: `Effectful capability call '${head}' inside pure function '${fnName}'; remove side effect or declare ':effects [:${head}]'`,
          });
        } else if (!pureMode && declaredEffects && !isCapabilityGranted(declaredEffects, head)) {
          diagnostics.push({
            range: makeRange(doc, headNode.start, headNode.end),
            severity: SEVERITY_RANK.hint,
            code: "KTB-H004",
            source: "kotoba-lsp",
            message: `Undeclared effect '${head}' in '${fnName}' (:effects row missing ':${head}')`,
          });
        }
      }

      // 3. Check arity of local top-level functions (when not shadowed)
      if (!lexicalLocals.has(head)) {
        const localFn = topLevelFunctions.get(head);
        if (
          localFn &&
          localFn.minArity !== undefined &&
          localFn.maxArity !== undefined &&
          (args.length < localFn.minArity || args.length > localFn.maxArity)
        ) {
          diagnostics.push({
            range: makeRange(doc, node.start, node.end),
            severity: SEVERITY_RANK.error,
            code: "KOTOBA-ARITY-008",
            source: "kotoba-lsp",
            message: `Wrong number of arguments (${args.length}) passed to '${head}'; expected ${formatArity(localFn.minArity, localFn.maxArity)}`,
          });
        } else if (head in CORE_FIXED_ARITY) {
          const spec = CORE_FIXED_ARITY[head];
          if (args.length < spec.min || args.length > spec.max) {
            diagnostics.push({
              range: makeRange(doc, node.start, node.end),
              severity: SEVERITY_RANK.error,
              code: "KOTOBA-ARITY-008",
              source: "kotoba-lsp",
              message: `Wrong number of arguments (${args.length}) passed to '${head}'; expected ${formatArity(spec.min, spec.max)}`,
            });
          }
        }
      }
    }

    const childHygiene: WalkHygieneContext = {
      inAsyncOrLoop:
        hygiene.inAsyncOrLoop ||
        head === "async/spawn" ||
        head === "async/task" ||
        head === "async/fn",
      inTimeout:
        hygiene.inTimeout ||
        head === "async/with-timeout" ||
        head === "with-timeout" ||
        head === "with-budget",
      fnEffect: hygiene.fnEffect,
    };

    for (const item of node.items) {
      walk(item, lexicalLocals, false, childHygiene);
    }
  };

  for (const form of forms) {
    walk(form, new Set(), false, { inAsyncOrLoop: false, inTimeout: false });
  }

  // Build symbol occurrences index for references, rename, and cross-file navigation
  for (const tok of tokens) {
    if (tok.kind !== "symbol") continue;
    const slashIdx = tok.text.indexOf("/");
    const hasQualifier = slashIdx > 0 && slashIdx < tok.text.length - 1;
    const qualifier = hasQualifier ? tok.text.slice(0, slashIdx) : undefined;
    const localName = hasQualifier ? tok.text.slice(slashIdx + 1) : tok.text;
    const nameStart = hasQualifier ? tok.start + slashIdx + 1 : tok.start;
    const nameEnd = tok.end;
    occurrences.push({
      text: tok.text,
      qualifier,
      localName,
      start: tok.start,
      end: tok.end,
      nameStart,
      nameEnd,
      range: makeRange(doc, tok.start, tok.end),
      nameRange: makeRange(doc, nameStart, nameEnd),
      isDefinition: defTokenStarts.has(tok.start),
      isRequireNs: requireNsStarts.has(tok.start),
    });
  }

  // Sort diagnostics by severity rank then position (matching lib/kotoba.lsp diagnostics-by-severity)
  diagnostics.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity - b.severity;
    if (a.range.start.line !== b.range.start.line) return a.range.start.line - b.range.start.line;
    return a.range.start.character - b.range.start.character;
  });

  inferLocalBindingTypes(symbols, documentTypeResolver(symbols));

  return {
    sha256,
    doc,
    tokens,
    forms,
    hasDelimiterErrors,
    diagnostics,
    namespaceName,
    exports: exportsSet,
    requires,
    symbols,
    occurrences,
    documentSymbols,
    declaredCapabilities,
    fnDeclStarts,
    callHeadStarts,
    nsNameStarts,
    declaredPureFns,
    macros,
  };
}

// ---------------------------------------------------------------------------
// Type hover inference (KOTOBA-988). A let / loop binding takes the type of its
// init expression; a call to a generic settles its :any result per call the way
// amu ADR 0417 / amu#1951 do: a scalar :any result is the element type of the
// first :any collection argument, and an :any collection result is the type of
// the first argument passed at the same collection shape. A binding whose type
// cannot be derived this way says so in its hover instead of guessing.
// ---------------------------------------------------------------------------

/** Callee lookup: same document, or a workspace export for a qualified name at hover time. */
export type CalleeTypeResolver = (name: string) => { params?: readonly ParamSpec[]; returnType?: string } | undefined;

export interface InferredType {
  readonly type: string;
  /** Set when a generic :any result was settled at this call. */
  readonly settledFrom?: string;
}

const LOCAL_BINDING_INIT = new WeakMap<SymbolDefinition, SExprNode>();

const ANY_COLLECTIONS = ["[:vector :any]", "[:set :any]", "[:list :any]"] as const;

/** `[:set :i64]` -> `:i64`; `[:map K V]` -> undefined (no single element). */
export function elementTypeOf(t: string | undefined): string | undefined {
  if (!t) return undefined;
  const m = /^\[:(vector|set|list) (.+)\]$/.exec(t);
  return m ? m[2] : undefined;
}

function collectionShape(t: string | undefined): string | undefined {
  if (!t) return undefined;
  const m = /^\[:(vector|set|list|map) /.exec(t);
  return m ? m[1] : undefined;
}

export function isGenericSignature(params: readonly ParamSpec[] | undefined): boolean {
  return (params ?? []).some((p) => p.type !== undefined && p.type.includes(":any"));
}

/**
 * Result types of the core heads hover knows. Each entry maps the argument types
 * (undefined where unknown) to a result type, or undefined when it depends on an
 * argument that is not known.
 */
export const BUILTIN_TYPE_RULES: Readonly<Record<string, { signature: string; result: (args: readonly (string | undefined)[]) => string | undefined }>> = (() => {
  const i64 = () => ":i64";
  const bool = () => ":bool";
  const str = () => ":string";
  const first = (a: readonly (string | undefined)[]) => a[0];
  const elem = (a: readonly (string | undefined)[]) => elementTypeOf(a[0]);
  const rules: Record<string, { signature: string; result: (args: readonly (string | undefined)[]) => string | undefined }> = {};
  for (const n of ["+", "-", "*", "quot", "rem", "mod", "inc", "dec", "abs", "min", "max", "bit-and", "bit-or", "bit-xor", "bit-not", "bit-shift-left", "bit-shift-right"]) {
    rules[n] = { signature: `(${n} x :i64 ...) :i64`, result: i64 };
  }
  for (const n of ["=", "not=", "<", ">", "<=", ">=", "zero?", "pos?", "neg?", "even?", "odd?"]) {
    rules[n] = { signature: `(${n} x ...) :bool`, result: bool };
  }
  for (const n of ["not", "and", "or"]) rules[n] = { signature: `(${n} x ...) :bool`, result: bool };
  rules["contains?"] = { signature: "(contains? coll x) :bool", result: bool };
  rules["empty?"] = { signature: "(empty? coll) :bool", result: bool };
  rules["string=?"] = { signature: "(string=? a :string b :string) :bool", result: bool };
  for (const n of ["count", "vector-count", "string-length", "document-count"]) {
    rules[n] = { signature: `(${n} coll) :i64`, result: i64 };
  }
  rules["str"] = { signature: "(str x ...) :string", result: str };
  rules["subs"] = { signature: "(subs s :string start :i64 end? :i64) :string", result: str };
  for (const n of ["conj", "disj", "assoc", "dissoc", "into"]) {
    rules[n] = { signature: `(${n} coll x ...) ; the type of coll`, result: first };
  }
  for (const n of ["nth", "first", "last"]) {
    rules[n] = { signature: `(${n} coll ...) ; the element type of coll`, result: elem };
  }
  return rules;
})();

const TYPE_ARG_CONSTRUCTORS = new Set(["typed-set-new", "typed-map-new", "typed-vector-new"]);

/** Settle a generic callee's declared result at one call (amu ADR 0417). */
export function settleGenericResult(params: readonly ParamSpec[], returnType: string, argTypes: readonly (string | undefined)[]): string | undefined {
  if (returnType === ":any") {
    for (let i = 0; i < params.length; i++) {
      if ((ANY_COLLECTIONS as readonly string[]).includes(params[i]!.type ?? "")) return elementTypeOf(argTypes[i]);
    }
    return undefined;
  }
  if (returnType.includes(":any")) {
    const shape = collectionShape(returnType);
    for (let i = 0; i < params.length; i++) {
      if (params[i]!.type === returnType && collectionShape(argTypes[i]) === shape) return argTypes[i];
    }
    return undefined;
  }
  return returnType;
}

/** Infer the type of an expression; undefined when it is not derivable. */
export function inferExprType(
  node: SExprNode | undefined,
  localType: (name: string, offset: number) => string | undefined,
  resolveCallee: CalleeTypeResolver,
  depth = 0,
): InferredType | undefined {
  if (!node || depth > 32) return undefined;
  const plain = (t: string | undefined): InferredType | undefined => (t ? { type: t } : undefined);
  if (node.kind === "atom") {
    const t = node.token;
    if (t.kind === "number") return { type: /[.eE]/.test(t.text) && !/^-?0x/i.test(t.text) ? ":f64" : ":i64" };
    if (t.kind === "string") return { type: ":string" };
    if (t.kind === "keyword") return { type: ":keyword" };
    if (t.kind === "symbol") {
      if (t.text === "true" || t.text === "false") return { type: ":bool" };
      return plain(localType(t.text, node.start));
    }
    return undefined;
  }
  if (node.kind === "vector") {
    const items = node.items.map((it) => inferExprType(it, localType, resolveCallee, depth + 1)?.type);
    if (items.length > 0 && items.every((x) => x !== undefined && x === items[0])) return { type: `[:vector ${items[0]}]` };
    return undefined;
  }
  if (node.kind !== "list" || node.items.length === 0) return undefined;
  const head = atomSymbol(node.items[0]);
  if (!head) return undefined;
  const args = node.items.slice(1);
  const sub = (n: SExprNode | undefined) => inferExprType(n, localType, resolveCallee, depth + 1);
  if (TYPE_ARG_CONSTRUCTORS.has(head)) return plain(renderTypeForm(args[0]) ?? undefined);
  if (head === "typed-set-nth") return plain(elementTypeOf(renderTypeForm(args[0]) ?? undefined));
  if (head === "let" || head === "loop" || head === "do" || head === "when" || head === "when-not") {
    return sub(args[args.length - 1]);
  }
  if (head === "if") {
    const a = sub(args[1]);
    const b = args.length > 2 ? sub(args[2]) : undefined;
    return a && b && a.type === b.type ? { type: a.type } : undefined;
  }
  const callee = resolveCallee(head);
  if (callee?.returnType) {
    const argTypes = args.map((a) => sub(a)?.type);
    if (isGenericSignature(callee.params) && callee.returnType.includes(":any")) {
      const settled = settleGenericResult(callee.params ?? [], callee.returnType, argTypes);
      return settled ? { type: settled, settledFrom: callee.returnType } : undefined;
    }
    return { type: callee.returnType };
  }
  const rule = BUILTIN_TYPE_RULES[head];
  if (rule) return plain(rule.result(args.map((a) => sub(a)?.type)));
  return undefined;
}

/** Same-document callee resolver: top-level functions only (locals shadow them). */
export function documentTypeResolver(symbols: readonly SymbolDefinition[]): CalleeTypeResolver {
  const fns = new Map<string, SymbolDefinition>();
  for (const s of symbols) if (s.kind === "function" && !fns.has(s.name)) fns.set(s.name, s);
  return (name) => fns.get(name);
}

function localTypeLookup(symbols: readonly SymbolDefinition[], resolveCallee: CalleeTypeResolver, memo: Map<SymbolDefinition, InferredType | null>, visiting: Set<SymbolDefinition>) {
  const lookup = (name: string, offset: number): string | undefined => {
    let best: SymbolDefinition | undefined;
    let span = Number.POSITIVE_INFINITY;
    for (const s of symbols) {
      if (s.kind !== "local" || s.name !== name) continue;
      if (offset < s.scopeStart || offset > s.scopeEnd) continue;
      // a let / loop binding is visible only after its own init, so (let [x (+ x 1)] ..)
      // reads the outer x and a later binding is not visible in an earlier init
      const init = LOCAL_BINDING_INIT.get(s);
      if (init && offset <= init.end) continue;
      const w = s.scopeEnd - s.scopeStart;
      if (w < span) { best = s; span = w; }
    }
    if (!best) return undefined;
    return inferLocal(best)?.type;
  };
  const inferLocal = (sym: SymbolDefinition): InferredType | undefined => {
    if (sym.returnType && !LOCAL_BINDING_INIT.has(sym)) return { type: sym.returnType };
    if (memo.has(sym)) return memo.get(sym) ?? undefined;
    const init = LOCAL_BINDING_INIT.get(sym);
    if (!init || visiting.has(sym)) return undefined;
    visiting.add(sym);
    const r = inferExprType(init, lookup, resolveCallee);
    visiting.delete(sym);
    memo.set(sym, r ?? null);
    return r;
  };
  return { lookup, inferLocal };
}

/** Fill returnType / typeOrigin / signature of every let / loop binding the document can type. */
export function inferLocalBindingTypes(symbols: SymbolDefinition[], resolveCallee: CalleeTypeResolver): void {
  const { inferLocal } = localTypeLookup(symbols, resolveCallee, new Map(), new Set());
  for (const s of symbols) {
    if (s.kind !== "local" || !LOCAL_BINDING_INIT.has(s)) continue;
    const r = inferLocal(s);
    if (!r) continue;
    s.returnType = r.type;
    s.typeOrigin = r.settledFrom ? `inferred; generic ${r.settledFrom} settled at this call` : "inferred";
    s.signature = `${s.signature} ${r.type}`;
  }
}

/** Re-infer an untyped binding at hover time with a workspace-backed resolver (qualified callees). */
export function inferBindingWithResolver(def: SymbolDefinition, analysis: DocumentAnalysis, resolveCallee: CalleeTypeResolver): InferredType | undefined {
  if (!LOCAL_BINDING_INIT.has(def)) return undefined;
  const { inferLocal } = localTypeLookup(analysis.symbols, resolveCallee, new Map(), new Set());
  return inferLocal(def);
}

// ---------------------------------------------------------------------------
// Multi-file Workspace Index & LSP v2 Providers
// ---------------------------------------------------------------------------

export interface WorkspaceDocumentEntry {
  uri: string;
  text: string;
  analysis: DocumentAnalysis;
  isOpen: boolean;
}

export interface ResolvedWorkspaceSymbol {
  uri: string;
  definition: SymbolDefinition;
  analysis: DocumentAnalysis;
  token: Token;
  isCrossFile: boolean;
}

const SKIP_INDEX_DIRS = new Set([
  ".git",
  "node_modules",
  "_native",
  "target",
  ".jvm-analysis",
  "dist",
  "build",
]);

const MAX_WORKSPACE_INDEX_FILES = 400;

export class WorkspaceIndex {
  private readonly entries = new Map<string, WorkspaceDocumentEntry>();
  private readonly nsToUri = new Map<string, string>();
  private readonly indexedRoots = new Set<string>();

  public upsertDocument(uri: string, text: string, analysis: DocumentAnalysis, isOpen: boolean): void {
    const prev = this.entries.get(uri);
    if (prev?.analysis.namespaceName && this.nsToUri.get(prev.analysis.namespaceName) === uri) {
      this.nsToUri.delete(prev.analysis.namespaceName);
    }
    this.entries.set(uri, { uri, text, analysis, isOpen });
    if (analysis.namespaceName) {
      this.nsToUri.set(analysis.namespaceName, uri);
    }
  }

  public closeDocument(uri: string): void {
    const existing = this.entries.get(uri);
    if (!existing) return;
    // If file exists on disk under an indexed root, refresh from disk; otherwise remove
    if (uri.startsWith("file://")) {
      try {
        const fsPath = fileURLToPath(uri);
        if (existsSync(fsPath)) {
          const st = statSync(fsPath);
          if (st.isFile() && st.size <= 512 * 1024) {
            const diskText = readFileSync(fsPath, "utf8");
            const diskAnalysis = analyzeKotobaSource(diskText);
            this.upsertDocument(uri, diskText, diskAnalysis, false);
            return;
          }
        }
      } catch {
        // Fall through to removal
      }
    }
    if (existing.analysis.namespaceName && this.nsToUri.get(existing.analysis.namespaceName) === uri) {
      this.nsToUri.delete(existing.analysis.namespaceName);
    }
    this.entries.delete(uri);
  }

  public indexDirectory(rootDir: string, maxFiles: number = MAX_WORKSPACE_INDEX_FILES): number {
    const absRoot = resolve(rootDir);
    if (!existsSync(absRoot)) {
      return 0;
    }
    if (this.indexedRoots.has(absRoot)) return 0;
    this.indexedRoots.add(absRoot);

    let indexed = 0;
    const queue: string[] = [absRoot];
    while (queue.length > 0 && indexed < maxFiles) {
      const dir = queue.shift()!;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (indexed >= maxFiles) break;
        if (entry.isSymbolicLink()) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_INDEX_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
            queue.push(full);
          }
        } else if (entry.isFile() && (entry.name.endsWith(".kotoba") || entry.name.endsWith(".cljk"))) {
          const uri = pathToFileURL(full).href;
          if (this.entries.get(uri)?.isOpen) continue;
          try {
            const st = statSync(full);
            if (st.size > 512 * 1024) continue;
            const text = readFileSync(full, "utf8");
            const analysis = analyzeKotobaSource(text);
            this.upsertDocument(uri, text, analysis, false);
            indexed++;
          } catch {
            // Skip unreadable file
          }
        }
      }
    }
    return indexed;
  }

  public getEntry(uri: string): WorkspaceDocumentEntry | undefined {
    return this.entries.get(uri);
  }

  public getByNamespace(nsName: string): WorkspaceDocumentEntry | undefined {
    const uri = this.nsToUri.get(nsName);
    return uri ? this.entries.get(uri) : undefined;
  }

  public allEntries(): WorkspaceDocumentEntry[] {
    return Array.from(this.entries.values()).sort((a, b) => a.uri.localeCompare(b.uri));
  }

  public resolveExportedSymbol(
    targetNs: string,
    symName: string,
  ): { uri: string; definition: SymbolDefinition; analysis: DocumentAnalysis } | null {
    const entry = this.getByNamespace(targetNs);
    if (!entry) return null;
    for (const sym of entry.analysis.symbols) {
      if (sym.kind === "local" || sym.kind === "namespace") continue;
      if (sym.name === symName && !sym.isPrivate) {
        return { uri: entry.uri, definition: sym, analysis: entry.analysis };
      }
    }
    return null;
  }

  public resolveSymbolInContext(
    uri: string,
    analysis: DocumentAnalysis,
    pos: LspPosition,
  ): ResolvedWorkspaceSymbol | null {
    const tok = tokenAtPosition(analysis, pos);
    if (!tok || (tok.kind !== "symbol" && tok.kind !== "keyword")) return null;
    if (tok.kind === "keyword") {
      const localKw = resolveSymbolAtPosition(analysis, pos);
      if (localKw?.definition) {
        return {
          uri,
          definition: localKw.definition,
          analysis,
          token: tok,
          isCrossFile: false,
        };
      }
      let kwMatch: { uri: string; definition: SymbolDefinition; analysis: DocumentAnalysis } | null = null;
      for (const entry of this.allEntries()) {
        if (entry.uri === uri) continue;
        for (const sym of entry.analysis.symbols) {
          if (sym.kind === "local" || sym.isPrivate) continue;
          if (sym.name === tok.text) {
            if (kwMatch) return null;
            kwMatch = { uri: entry.uri, definition: sym, analysis: entry.analysis };
          }
        }
      }
      if (kwMatch) {
        return {
          uri: kwMatch.uri,
          definition: kwMatch.definition,
          analysis: kwMatch.analysis,
          token: tok,
          isCrossFile: true,
        };
      }
      return null;
    }
    const offset = positionToOffset(analysis.doc, pos);

    // 1. Check if token is a namespace symbol inside (:require [target.ns ...])
    for (const req of analysis.requires) {
      if (tok.start === req.nsStart && tok.end === req.nsEnd) {
        const targetEntry = this.getByNamespace(req.targetNs);
        if (targetEntry) {
          const nsDef = targetEntry.analysis.symbols.find((s) => s.kind === "namespace");
          if (nsDef) {
            return {
              uri: targetEntry.uri,
              definition: nsDef,
              analysis: targetEntry.analysis,
              token: tok,
              isCrossFile: targetEntry.uri !== uri,
            };
          }
        }
      }
    }

    // 2. Qualified symbol: alias/name or full.ns/name
    const slashIdx = tok.text.indexOf("/");
    if (slashIdx > 0 && slashIdx < tok.text.length - 1) {
      const qual = tok.text.slice(0, slashIdx);
      const localName = tok.text.slice(slashIdx + 1);
      const reqMatch = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
      const targetNs = reqMatch ? reqMatch.targetNs : qual;
      const resolved = this.resolveExportedSymbol(targetNs, localName);
      if (resolved) {
        return {
          uri: resolved.uri,
          definition: resolved.definition,
          analysis: resolved.analysis,
          token: tok,
          isCrossFile: resolved.uri !== uri,
        };
      }
      return null;
    }

    // 3. Lexical local or same-file top-level definition
    const localResolved = resolveSymbolAtPosition(analysis, pos);
    if (localResolved?.definition) {
      return {
        uri,
        definition: localResolved.definition,
        analysis,
        token: tok,
        isCrossFile: false,
      };
    }

    // 4. Referred symbol via (:require [target.ns :refer [sym]])
    for (const req of analysis.requires) {
      if (req.refers.includes(tok.text)) {
        const resolved = this.resolveExportedSymbol(req.targetNs, tok.text);
        if (resolved) {
          return {
            uri: resolved.uri,
            definition: resolved.definition,
            analysis: resolved.analysis,
            token: tok,
            isCrossFile: resolved.uri !== uri,
          };
        }
      }
    }

    // 5. Fallback: unique exported symbol across workspace if unambiguous
    let uniqueMatch: { uri: string; definition: SymbolDefinition; analysis: DocumentAnalysis } | null = null;
    for (const entry of this.allEntries()) {
      if (entry.uri === uri) continue;
      for (const sym of entry.analysis.symbols) {
        if (sym.kind === "local" || sym.kind === "namespace" || sym.isPrivate) continue;
        if (sym.name === tok.text && entry.analysis.exports.has(sym.name)) {
          if (uniqueMatch) {
            uniqueMatch = null; // ambiguous
            return null;
          }
          uniqueMatch = { uri: entry.uri, definition: sym, analysis: entry.analysis };
        }
      }
    }
    if (uniqueMatch) {
      return {
        uri: uniqueMatch.uri,
        definition: uniqueMatch.definition,
        analysis: uniqueMatch.analysis,
        token: tok,
        isCrossFile: true,
      };
    }

    // Avoid unused variable warning on offset
    void offset;
    return null;
  }

  public searchWorkspaceSymbols(query: string): LspSymbolInformation[] {
    const q = query.trim().toLowerCase();
    const results: Array<{ score: number; info: LspSymbolInformation }> = [];
    for (const entry of this.allEntries()) {
      const ns = entry.analysis.namespaceName;
      for (const sym of entry.analysis.symbols) {
        if (sym.kind === "local") continue;
        const nameLower = sym.name.toLowerCase();
        const fqLower = ns && sym.kind !== "namespace" ? `${ns}/${sym.name}`.toLowerCase() : nameLower;
        let score = -1;
        if (q === "") {
          score = 2;
        } else if (nameLower === q || fqLower === q) {
          score = 0;
        } else if (nameLower.startsWith(q)) {
          score = 1;
        } else if (nameLower.includes(q) || fqLower.includes(q)) {
          score = 2;
        }
        if (score >= 0) {
          results.push({
            score,
            info: {
              name: sym.name,
              kind: sym.lspKind,
              ...(ns && sym.kind !== "namespace" ? { containerName: ns } : {}),
              location: {
                uri: entry.uri,
                range: sym.selectionRange,
              },
            },
          });
        }
      }
    }
    results.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      const nameCmp = a.info.name.localeCompare(b.info.name);
      if (nameCmp !== 0) return nameCmp;
      return a.info.location.uri.localeCompare(b.info.location.uri);
    });
    return results.map((r) => r.info);
  }
}

export function tokenAtPosition(analysis: DocumentAnalysis, pos: LspPosition): Token | null {
  const offset = positionToOffset(analysis.doc, pos);
  for (const tok of analysis.tokens) {
    if (offset >= tok.start && offset <= tok.end) {
      if (tok.kind === "symbol" || tok.kind === "keyword") {
        return tok;
      }
    }
  }
  return null;
}

export function resolveSymbolAtPosition(
  analysis: DocumentAnalysis,
  pos: LspPosition,
): { token: Token; definition: SymbolDefinition | null } | null {
  const tok = tokenAtPosition(analysis, pos);
  if (!tok || (tok.kind !== "symbol" && tok.kind !== "keyword")) return null;
  const offset = positionToOffset(analysis.doc, pos);

  // Prefer narrowest enclosing lexical scope match, then top-level match
  let best: SymbolDefinition | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const sym of analysis.symbols) {
    if (sym.name !== tok.text) continue;
    if (offset >= sym.scopeStart && offset <= sym.scopeEnd) {
      const span = sym.scopeEnd - sym.scopeStart;
      if (span < bestSpan) {
        best = sym;
        bestSpan = span;
      }
    }
  }
  return { token: tok, definition: best };
}

function formatHoverMarkdown(def: SymbolDefinition, defAnalysis: DocumentAnalysis): string {
  const parts = [`\`\`\`kotoba\n${def.signature}\n\`\`\``];
  if (def.docString) {
    parts.push(def.docString);
  }
  const metaParts: string[] = [];
  if (def.namespaceName && def.kind !== "namespace") {
    metaParts.push(`Namespace: \`${def.namespaceName}\``);
  }
  if (
    def.kind === "function" ||
    def.kind === "value" ||
    def.kind === "type" ||
    def.kind === "action" ||
    def.kind === "ontology" ||
    def.kind === "macro"
  ) {
    metaParts.push(`Visibility: \`${def.isPrivate ? "private" : "public"}\``);
  }
  if ((def.kind === "function" || def.kind === "macro") && def.minArity !== undefined && def.maxArity !== undefined) {
    metaParts.push(`Arity: \`${formatArity(def.minArity, def.maxArity)}\``);
  }
  if (def.returnType) {
    metaParts.push(def.typeOrigin ? `Type: \`${def.returnType}\` (${def.typeOrigin})` : `Type: \`${def.returnType}\``);
  } else if (def.kind === "local" && LOCAL_BINDING_INIT.has(def)) {
    metaParts.push("Type: not inferred (the init is not a literal, a typed call or a settled generic call)");
  }
  if (def.kind === "function" && isGenericSignature(def.params)) {
    metaParts.push("Generic: `:any` parameters are specialized per call (amu ADR 0417)");
  }
  if (def.kind === "function" || def.kind === "namespace") {
    const effects =
      def.effectRow && def.effectRow.length > 0
        ? def.effectRow
        : def.kind === "namespace"
          ? Array.from(defAnalysis.declaredCapabilities)
              .sort()
              .map((c) => `:${c}`)
          : [];
    metaParts.push(effects.length > 0 ? `Effect row: \`[${effects.join(" ")}]\`` : "Effect row: `pure`");
  }
  if (def.sonzaiMeta) {
    metaParts.push(`Schema: \`kotoba.sonzai/v1 (${def.sonzaiMeta.formKind})\``);
    if (def.sonzaiMeta.cidKind) {
      metaParts.push(`CID kind: \`${def.sonzaiMeta.cidKind}\``);
    }
    if (def.sonzaiMeta.authoritySource) {
      metaParts.push(`Authority: \`${def.sonzaiMeta.authoritySource}\``);
    }
    if (def.sonzaiMeta.requiresOwner !== undefined) {
      metaParts.push(`requiresOwner: \`${def.sonzaiMeta.requiresOwner}\``);
    }
    if (def.sonzaiMeta.capabilities && def.sonzaiMeta.capabilities.length > 0) {
      metaParts.push(`Capabilities: \`[${def.sonzaiMeta.capabilities.join(" ")}]\``);
    }
    if (def.sonzaiMeta.fields && def.sonzaiMeta.fields.length > 0) {
      const fieldsPreview = def.sonzaiMeta.fields.map((f) => `${f.name} ${f.type}`).join(", ");
      parts.push(`Fields: \`${fieldsPreview}\``);
    }
  }
  metaParts.push(`Defined at line ${def.selectionRange.start.line + 1}`);
  parts.push(metaParts.join(" | "));
  return parts.join("\n\n");
}

// ---------------------------------------------------------------------------
// LSP v2.3 Deterministic Macro Expansion Engine (bounded fuel & AST nodes)
// ---------------------------------------------------------------------------

export const MAX_MACRO_EXPANSION_DEPTH = 16;
export const DEFAULT_MACRO_EXPANSION_DEPTH = 8;
export const MAX_MACRO_EXPANSION_NODES = 256;

export class MacroExpansionError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface MacroExpansionStep {
  depth: number;
  macro: string;
  before: string;
  after: string;
}

export interface ExpandMacroResult {
  ok: true;
  macroName: string;
  range: LspRange;
  original: string;
  expanded: string;
  depthReached: number;
  steps: MacroExpansionStep[];
}

type MacroSExpr =
  | { kind: "atom"; tokenKind: Token["kind"]; text: string }
  | { kind: "list" | "vector" | "map" | "set" | "cond"; items: MacroSExpr[] }
  | { kind: "reader"; prefix: string; target?: MacroSExpr };

const BUILTIN_MACRO_DOCS: Record<string, { signature: string; description: string }> = {
  "->": {
    signature: "(-> expr & forms)",
    description: "Thread-first macro inserting `expr` as the first argument of each subsequent form.",
  },
  "->>": {
    signature: "(->> expr & forms)",
    description: "Thread-last macro inserting `expr` as the last argument of each subsequent form.",
  },
  "when-not": {
    signature: "(when-not test & body)",
    description: "Negated conditional macro expanding to `(if (not test) (do ...) nil)`.",
  },
  "if-let": {
    signature: "(if-let [sym expr] then else?)",
    description: "Anaphoric binding conditional expanding to `(let [sym expr] (if sym then else))`.",
  },
  "when-let": {
    signature: "(when-let [sym expr] & body)",
    description: "Binds `sym` and evaluates `body` when truthy; expands via `let` + `when`.",
  },
  "cond->": {
    signature: "(cond-> expr & clauses)",
    description: "Conditional thread-first pipeline applying each form only when its paired test holds.",
  },
  "cond->>": {
    signature: "(cond->> expr & clauses)",
    description: "Conditional thread-last pipeline applying each form only when its paired test holds.",
  },
  doto: {
    signature: "(doto expr & forms)",
    description: "Evaluates `expr`, threads it into side-effecting forms, and returns `expr`.",
  },
  comment: {
    signature: "(comment & body)",
    description: "Rich-comment block macro expanding deterministically to `nil`.",
  },
};

const BUILTIN_MACRO_HEADS = new Set([
  "->",
  "->>",
  "when",
  "when-not",
  "if-let",
  "when-let",
  "cond->",
  "cond->>",
  "doto",
  "comment",
  "deftype",
  "defaction",
  "defontology",
]);

function toMacroSExpr(node: SExprNode): MacroSExpr {
  if (node.kind === "atom") {
    return { kind: "atom", tokenKind: node.token.kind, text: node.token.text };
  }
  if (node.kind === "reader") {
    return {
      kind: "reader",
      prefix: node.prefix.text,
      target: node.target ? toMacroSExpr(node.target) : undefined,
    };
  }
  return {
    kind: node.kind,
    items: node.items.map(toMacroSExpr),
  };
}

function serializeMacroSExpr(expr: MacroSExpr): string {
  if (expr.kind === "atom") return expr.text;
  if (expr.kind === "reader") {
    return `${expr.prefix}${expr.target ? serializeMacroSExpr(expr.target) : ""}`;
  }
  const inner = expr.items.map(serializeMacroSExpr).join(" ");
  switch (expr.kind) {
    case "list":
      return `(${inner})`;
    case "vector":
      return `[${inner}]`;
    case "map":
      return `{${inner}}`;
    case "set":
      return `#{${inner}}`;
    case "cond":
      return `#?(${inner})`;
  }
}

export function formatSExprNode(node: SExprNode, _source?: string): string {
  return serializeMacroSExpr(toMacroSExpr(node));
}

function countMacroNodes(expr: MacroSExpr): number {
  if (expr.kind === "atom") return 1;
  if (expr.kind === "reader") return 1 + (expr.target ? countMacroNodes(expr.target) : 0);
  let total = 1;
  for (const item of expr.items) {
    total += countMacroNodes(item);
    if (total > MAX_MACRO_EXPANSION_NODES * 2) return total;
  }
  return total;
}

function symAtom(text: string): MacroSExpr {
  return { kind: "atom", tokenKind: "symbol", text };
}

function kwAtom(text: string): MacroSExpr {
  return { kind: "atom", tokenKind: "keyword", text };
}

function listExpr(...items: MacroSExpr[]): MacroSExpr {
  return { kind: "list", items };
}

function threadInto(arg: MacroSExpr, form: MacroSExpr, threadLast: boolean): MacroSExpr {
  if (form.kind === "list") {
    if (form.items.length === 0) return listExpr(arg);
    if (threadLast) {
      return listExpr(...form.items, arg);
    }
    return listExpr(form.items[0], arg, ...form.items.slice(1));
  }
  return listExpr(form, arg);
}

function wrapBodyDo(body: MacroSExpr[]): MacroSExpr {
  if (body.length === 0) return symAtom("nil");
  if (body.length === 1) return body[0];
  return listExpr(symAtom("do"), ...body);
}

function substituteMacroTemplate(
  tmpl: MacroSExpr,
  env: Map<string, MacroSExpr | MacroSExpr[]>,
  hasSyntaxQuote: boolean,
): MacroSExpr {
  const substItems = (items: MacroSExpr[]): MacroSExpr[] => {
    const out: MacroSExpr[] = [];
    for (const item of items) {
      if (item.kind === "reader" && item.prefix === "~@" && item.target?.kind === "atom") {
        const bound = env.get(item.target.text);
        if (Array.isArray(bound)) {
          out.push(...bound);
          continue;
        }
        if (bound && (bound.kind === "list" || bound.kind === "vector")) {
          out.push(...bound.items);
          continue;
        }
      }
      out.push(substituteMacroTemplate(item, env, hasSyntaxQuote));
    }
    return out;
  };

  if (tmpl.kind === "reader") {
    if (tmpl.prefix === "`" && tmpl.target) {
      return substituteMacroTemplate(tmpl.target, env, true);
    }
    if (tmpl.prefix === "~" && tmpl.target?.kind === "atom") {
      const bound = env.get(tmpl.target.text);
      if (bound && !Array.isArray(bound)) return bound;
      if (Array.isArray(bound)) return listExpr(...bound);
    }
    return {
      kind: "reader",
      prefix: tmpl.prefix,
      target: tmpl.target ? substituteMacroTemplate(tmpl.target, env, hasSyntaxQuote) : undefined,
    };
  }
  if (tmpl.kind === "atom") {
    if (!hasSyntaxQuote && tmpl.tokenKind === "symbol") {
      const bound = env.get(tmpl.text);
      if (bound && !Array.isArray(bound)) return bound;
    }
    return tmpl;
  }
  return { kind: tmpl.kind, items: substItems(tmpl.items) };
}

function containsSyntaxQuote(node: MacroSExpr): boolean {
  if (node.kind === "reader") {
    if (node.prefix === "`" || node.prefix === "~" || node.prefix === "~@") return true;
    return node.target ? containsSyntaxQuote(node.target) : false;
  }
  if (node.kind === "atom") return false;
  return node.items.some(containsSyntaxQuote);
}

function resolveMacroForAnalysis(
  name: string,
  analysis: DocumentAnalysis,
  workspace?: WorkspaceIndex,
): MacroDefAst | undefined {
  const local = analysis.macros.get(name);
  if (local) return local;
  if (!workspace) return undefined;

  const slashIdx = name.indexOf("/");
  if (slashIdx > 0 && slashIdx < name.length - 1) {
    const qual = name.slice(0, slashIdx);
    const localName = name.slice(slashIdx + 1);
    const req = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
    const targetEntry = workspace.getByNamespace(req ? req.targetNs : qual);
    return targetEntry?.analysis.macros.get(localName);
  }
  for (const req of analysis.requires) {
    if (req.refers.includes(name)) {
      const targetEntry = workspace.getByNamespace(req.targetNs);
      const found = targetEntry?.analysis.macros.get(name);
      if (found) return found;
    }
  }
  return undefined;
}

function expandMacroHeadOnce(
  expr: MacroSExpr,
  analysis: DocumentAnalysis,
  workspace?: WorkspaceIndex,
): { macro: string; expanded: MacroSExpr } | null {
  if (expr.kind !== "list" || expr.items.length === 0) return null;
  const headNode = expr.items[0];
  if (headNode.kind !== "atom" || headNode.tokenKind !== "symbol") return null;
  const head = headNode.text;
  const args = expr.items.slice(1);

  if (head === "->" || head === "->>") {
    if (args.length === 0) return null;
    if (args.length === 1) return { macro: head, expanded: args[0] };
    const stepped = threadInto(args[0], args[1], head === "->>");
    const next = args.length === 2 ? stepped : listExpr(symAtom(head), stepped, ...args.slice(2));
    return { macro: head, expanded: next };
  }

  if (head === "when") {
    if (args.length < 2) return null;
    return {
      macro: "when",
      expanded: listExpr(symAtom("if"), args[0], wrapBodyDo(args.slice(1)), symAtom("nil")),
    };
  }

  if (head === "when-not") {
    if (args.length < 2) return null;
    return {
      macro: "when-not",
      expanded: listExpr(
        symAtom("if"),
        listExpr(symAtom("not"), args[0]),
        wrapBodyDo(args.slice(1)),
        symAtom("nil"),
      ),
    };
  }

  if (head === "if-let") {
    if (args.length < 2 || args.length > 3 || args[0].kind !== "vector" || args[0].items.length !== 2) {
      return null;
    }
    const [bindSym, bindExpr] = args[0].items;
    const thenBranch = args[1];
    const elseBranch = args.length === 3 ? args[2] : symAtom("nil");
    return {
      macro: "if-let",
      expanded: listExpr(
        symAtom("let"),
        { kind: "vector", items: [bindSym, bindExpr] },
        listExpr(symAtom("if"), bindSym, thenBranch, elseBranch),
      ),
    };
  }

  if (head === "when-let") {
    if (args.length < 2 || args[0].kind !== "vector" || args[0].items.length !== 2) {
      return null;
    }
    const [bindSym, bindExpr] = args[0].items;
    return {
      macro: "when-let",
      expanded: listExpr(
        symAtom("let"),
        { kind: "vector", items: [bindSym, bindExpr] },
        listExpr(symAtom("when"), bindSym, ...args.slice(1)),
      ),
    };
  }

  if (head === "cond->" || head === "cond->>") {
    if (args.length === 0) return null;
    if (args.length === 1) return { macro: head, expanded: args[0] };
    if (args.length < 3 || (args.length - 1) % 2 !== 0) return null;
    const threadLast = head === "cond->>";
    const stepVar = symAtom("g__cond");
    const stepCond = listExpr(
      symAtom("if"),
      args[1],
      threadInto(stepVar, args[2], threadLast),
      stepVar,
    );
    const remaining = args.slice(3);
    const body =
      remaining.length === 0
        ? stepCond
        : listExpr(symAtom(head), stepCond, ...remaining);
    return {
      macro: head,
      expanded: listExpr(symAtom("let"), { kind: "vector", items: [stepVar, args[0]] }, body),
    };
  }

  if (head === "doto") {
    if (args.length === 0) return null;
    if (args.length === 1) return { macro: "doto", expanded: args[0] };
    const sym = symAtom("g__doto");
    const threadedForms = args.slice(1).map((f) => threadInto(sym, f, false));
    return {
      macro: "doto",
      expanded: listExpr(
        symAtom("let"),
        { kind: "vector", items: [sym, args[0]] },
        ...threadedForms,
        sym,
      ),
    };
  }

  if (head === "comment") {
    return { macro: "comment", expanded: symAtom("nil") };
  }

  if (head === "deftype" || head === "defaction" || head === "defontology") {
    if (args.length === 0) return null;
    const canonicalHead = head === "deftype" ? "class" : head === "defaction" ? "action" : "ontology";
    return {
      macro: head,
      expanded: listExpr(symAtom(canonicalHead), args[0], kwAtom(":sonzai/sugar"), kwAtom(`:${head}`), ...args.slice(1)),
    };
  }

  const userMacro = resolveMacroForAnalysis(head, analysis, workspace);
  if (userMacro && userMacro.body.length > 0) {
    const env = new Map<string, MacroSExpr | MacroSExpr[]>();
    for (let i = 0; i < userMacro.params.length; i++) {
      env.set(userMacro.params[i], args[i] ?? symAtom("nil"));
    }
    if (userMacro.restParam) {
      env.set(userMacro.restParam, args.slice(userMacro.params.length));
    }
    const templates = userMacro.body.map(toMacroSExpr);
    const tpl = templates.length === 1 ? templates[0] : listExpr(symAtom("do"), ...templates);
    const expanded = substituteMacroTemplate(tpl, env, containsSyntaxQuote(tpl));
    return { macro: head, expanded };
  }

  return null;
}

function expandAnyNestedMacroStep(
  expr: MacroSExpr,
  analysis: DocumentAnalysis,
  workspace?: WorkspaceIndex,
): { macro: string; expanded: MacroSExpr } | null {
  const outer = expandMacroHeadOnce(expr, analysis, workspace);
  if (outer) return outer;

  if (expr.kind === "atom") return null;
  if (expr.kind === "reader") {
    if (expr.prefix === "'" || expr.prefix === "`" || expr.prefix === "#_" || !expr.target) return null;
    const sub = expandAnyNestedMacroStep(expr.target, analysis, workspace);
    if (!sub) return null;
    return { macro: sub.macro, expanded: { kind: "reader", prefix: expr.prefix, target: sub.expanded } };
  }

  // Do not expand inside quoted template bodies of defmacro
  if (
    expr.kind === "list" &&
    expr.items.length > 0 &&
    expr.items[0].kind === "atom" &&
    expr.items[0].tokenKind === "symbol" &&
    expr.items[0].text === "defmacro"
  ) {
    return null;
  }

  for (let i = 0; i < expr.items.length; i++) {
    const sub = expandAnyNestedMacroStep(expr.items[i], analysis, workspace);
    if (sub) {
      const nextItems = expr.items.slice();
      nextItems[i] = sub.expanded;
      return { macro: sub.macro, expanded: { kind: expr.kind, items: nextItems } };
    }
  }
  return null;
}

function findInnermostMacroForm(
  forms: SExprNode[],
  offset: number,
  analysis: DocumentAnalysis,
  workspace?: WorkspaceIndex,
): { node: Extract<SExprNode, { kind: "list" }>; headNode: Extract<SExprNode, { kind: "atom" }>; macroName: string } | null {
  let best: {
    node: Extract<SExprNode, { kind: "list" }>;
    headNode: Extract<SExprNode, { kind: "atom" }>;
    macroName: string;
    span: number;
  } | null = null;

  const visit = (node: SExprNode): void => {
    if (offset < node.start || offset > node.end) return;
    if (node.kind === "reader") {
      if (node.prefix.text !== "#_" && node.target) visit(node.target);
      return;
    }
    if (node.kind === "list" && node.items.length > 0) {
      const h = node.items[0];
      if (h.kind === "atom" && h.token.kind === "symbol") {
        const name = h.token.text;
        if (BUILTIN_MACRO_HEADS.has(name) || resolveMacroForAnalysis(name, analysis, workspace) !== undefined) {
          const span = node.end - node.start;
          if (!best || span <= best.span) {
            best = { node, headNode: h, macroName: name, span };
          }
        }
      }
    }
    if ("items" in node) {
      for (const child of node.items) visit(child);
    }
  };

  for (const form of forms) visit(form);
  return best ? { node: best.node, headNode: best.headNode, macroName: best.macroName } : null;
}

export function computeExpandMacro(
  analysis: DocumentAnalysis,
  pos: LspPosition,
  opts?: { maxDepth?: number; workspace?: WorkspaceIndex },
): ExpandMacroResult | null {
  const maxDepth = opts?.maxDepth ?? DEFAULT_MACRO_EXPANSION_DEPTH;
  if (typeof maxDepth !== "number" || !Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > MAX_MACRO_EXPANSION_DEPTH) {
    throw new MacroExpansionError(
      "E_INVALID_MAX_DEPTH",
      `maxDepth must be an integer between 1 and ${MAX_MACRO_EXPANSION_DEPTH}`,
    );
  }
  if (analysis.hasDelimiterErrors) {
    throw new MacroExpansionError(
      "E_SYNTAX_ERROR",
      "Cannot expand macro while document has delimiter or syntax errors",
    );
  }

  const offset = positionToOffset(analysis.doc, pos);
  const found = findInnermostMacroForm(analysis.forms, offset, analysis, opts?.workspace);
  if (!found) return null;

  const targetNode = found.node;
  let current = toMacroSExpr(targetNode);
  const original = serializeMacroSExpr(current);
  const steps: MacroExpansionStep[] = [];

  for (let d = 0; d < maxDepth; d++) {
    const step = expandAnyNestedMacroStep(current, analysis, opts?.workspace);
    if (!step) {
      return {
        ok: true,
        macroName: found.macroName,
        range: makeRange(analysis.doc, targetNode.start, targetNode.end),
        original,
        expanded: serializeMacroSExpr(current),
        depthReached: steps.length,
        steps,
      };
    }
    if (countMacroNodes(step.expanded) > MAX_MACRO_EXPANSION_NODES) {
      throw new MacroExpansionError(
        "E_MACRO_FUEL_EXCEEDED",
        `Macro '${step.macro}' exceeded AST node budget (${MAX_MACRO_EXPANSION_NODES})`,
      );
    }
    const beforeStr = serializeMacroSExpr(current);
    const afterStr = serializeMacroSExpr(step.expanded);
    steps.push({
      depth: d + 1,
      macro: step.macro,
      before: beforeStr,
      after: afterStr,
    });
    current = step.expanded;
  }

  // Check if another macro reduction remains after exhausting maxDepth fuel -> fail closed
  const remaining = expandAnyNestedMacroStep(current, analysis, opts?.workspace);
  if (remaining) {
    throw new MacroExpansionError(
      "E_MACRO_FUEL_EXCEEDED",
      `Macro expansion exceeded fuel budget (maxDepth=${maxDepth})`,
    );
  }

  return {
    ok: true,
    macroName: found.macroName,
    range: makeRange(analysis.doc, targetNode.start, targetNode.end),
    original,
    expanded: serializeMacroSExpr(current),
    depthReached: steps.length,
    steps,
  };
}

function tryBuildMacroHoverPreview(
  analysis: DocumentAnalysis,
  pos: LspPosition,
  tok: Token,
  workspace?: WorkspaceIndex,
): string | null {
  if (tok.kind !== "symbol" || analysis.hasDelimiterErrors) return null;
  const offset = positionToOffset(analysis.doc, pos);
  const found = findInnermostMacroForm(analysis.forms, offset, analysis, workspace);
  if (!found || found.headNode.start !== tok.start || found.headNode.end !== tok.end) {
    return null;
  }
  try {
    const res = computeExpandMacro(analysis, pos, { maxDepth: 4, workspace });
    if (!res || res.steps.length === 0) return null;
    return `**Macro Expansion Preview** (\`depth=${res.depthReached}\`)\n\n\`\`\`kotoba\n${res.expanded}\n\`\`\``;
  } catch (err) {
    if (err instanceof MacroExpansionError) {
      return `**Macro Expansion Preview** (\`${err.code}\`: ${err.message})`;
    }
    return null;
  }
}

function findCallWithHeadAt(nodes: readonly SExprNode[], start: number): Extract<SExprNode, { kind: "list" }> | null {
  for (const n of nodes) {
    if (n.kind === "atom") continue;
    if (n.kind === "reader") {
      if (n.target) {
        const r = findCallWithHeadAt([n.target], start);
        if (r) return r;
      }
      continue;
    }
    if (start < n.start || start > n.end) continue;
    if (n.kind === "list" && n.items.length > 0 && n.items[0]!.start === start) return n as Extract<SExprNode, { kind: "list" }>;
    const r = findCallWithHeadAt(n.items, start);
    if (r) return r;
  }
  return null;
}

/** Callee resolver for hover: same document, then a qualified name through :require and the workspace. */
function hoverTypeResolver(analysis: DocumentAnalysis, workspace?: WorkspaceIndex): CalleeTypeResolver {
  const local = documentTypeResolver(analysis.symbols);
  return (name) => {
    const slash = name.indexOf("/");
    if (slash <= 0 || !workspace) return local(name);
    const qual = name.slice(0, slash);
    const req = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
    return workspace.resolveExportedSymbol(req ? req.targetNs : qual, name.slice(slash + 1))?.definition;
  };
}

/**
 * Hover type additions (KOTOBA-988): a local binding re-inferred through the workspace
 * (qualified callees), and the specialization of a generic at the call whose head is
 * under the cursor.
 */
function hoverTypeAdditions(def: SymbolDefinition, analysis: DocumentAnalysis, tok: Token, workspace?: WorkspaceIndex): { def: SymbolDefinition; extra?: string } {
  const resolver = hoverTypeResolver(analysis, workspace);
  let shown = def;
  if (def.kind === "local" && !def.returnType && workspace) {
    const r = inferBindingWithResolver(def, analysis, resolver);
    if (r) {
      shown = { ...def, returnType: r.type, signature: `${def.signature} ${r.type}`, typeOrigin: r.settledFrom ? `inferred; generic ${r.settledFrom} settled at this call` : "inferred" };
      LOCAL_BINDING_INIT.set(shown, LOCAL_BINDING_INIT.get(def)!);
    }
  }
  if (def.kind !== "function" || !isGenericSignature(def.params) || !def.params) return { def: shown };
  const call = findCallWithHeadAt(analysis.forms, tok.start);
  if (!call) return { def: shown };
  const { lookup } = localTypeLookup(analysis.symbols, resolver, new Map(), new Set());
  const argTypes = call.items.slice(1).map((a) => inferExprType(a, lookup, resolver)?.type);
  const settled = def.returnType ? settleGenericResult(def.params, def.returnType, argTypes) : undefined;
  const argText = argTypes.map((t) => t ?? "?").join(" ");
  return { def: shown, extra: `At this call: \`(${tok.text} ${argText})\` -> \`${settled ?? "not settled"}\`` };
}

export function computeHover(
  analysis: DocumentAnalysis,
  pos: LspPosition,
  uri?: string,
  workspace?: WorkspaceIndex,
): LspHover | null {
  const hostNotes = analysis.diagnostics
    .filter((d) => d.source === "amu-native" && withinRange(d.range, pos))
    .map((d) => lookupHostDiagnostic(d.code))
    .filter((e): e is NonNullable<typeof e> => e !== undefined)
    .map((e) => formatHostDiagnostic(e));
  if (hostNotes.length > 0) {
    const inner = computeHoverInner(analysis, pos, uri, workspace);
    const note = hostNotes.join("\n\n");
    if (inner) {
      const value = typeof inner.contents === "string" ? inner.contents : (inner.contents as { value: string }).value;
      return { contents: { kind: "markdown", value: `${value}\n\n${note}` }, range: inner.range };
    }
    const d = analysis.diagnostics.find((x) => x.source === "amu-native" && withinRange(x.range, pos))!;
    return { contents: { kind: "markdown", value: note }, range: d.range };
  }
  return computeHoverInner(analysis, pos, uri, workspace);
}

function computeHoverInner(
  analysis: DocumentAnalysis,
  pos: LspPosition,
  uri?: string,
  workspace?: WorkspaceIndex,
): LspHover | null {
  const tok = tokenAtPosition(analysis, pos);
  if (!tok) return null;

  const range = makeRange(analysis.doc, tok.start, tok.end);

  if (tok.kind === "keyword") {
    const capName = tok.text.slice(1);
    const granted = analysis.declaredCapabilities.has(capName);
    const sonzaiKwDoc =
      SONZAI_CID_KIND_DOCS[tok.text] ??
      SONZAI_SCALAR_TYPE_DOCS[tok.text] ??
      SONZAI_COMPOUND_FORM_DOCS[tok.text] ??
      SONZAI_CAPABILITY_ATTR_DOCS[tok.text];

    if (workspace && uri) {
      const wsResolved = workspace.resolveSymbolInContext(uri, analysis, pos);
      if (wsResolved) {
        let md = formatHoverMarkdown(wsResolved.definition, wsResolved.analysis);
        if (granted) {
          md += `\n\nDeclared Kotoba capability grant \`${tok.text}\`.`;
        }
        return { contents: { kind: "markdown", value: md }, range };
      }
    } else {
      const resolved = resolveSymbolAtPosition(analysis, pos);
      if (resolved?.definition) {
        let md = formatHoverMarkdown(resolved.definition, analysis);
        if (granted) {
          md += `\n\nDeclared Kotoba capability grant \`${tok.text}\`.`;
        }
        return { contents: { kind: "markdown", value: md }, range };
      }
    }

    if (sonzaiKwDoc) {
      const lines = [`\`\`\`kotoba\n${sonzaiKwDoc.signature}\n\`\`\``, sonzaiKwDoc.description];
      if (granted) {
        lines.push(`Declared Kotoba capability grant \`${tok.text}\`.`);
      }
      return {
        contents: { kind: "markdown", value: lines.join("\n\n") },
        range,
      };
    }

    const lines = [`\`\`\`kotoba\n${tok.text}\n\`\`\``];
    if (granted) {
      lines.push(`Declared Kotoba capability grant \`${tok.text}\`.`);
    } else {
      lines.push(`Kotoba keyword \`${tok.text}\`.`);
    }
    return {
      contents: { kind: "markdown", value: lines.join("\n\n") },
      range,
    };
  }

  const previewMd = tryBuildMacroHoverPreview(analysis, pos, tok, workspace);

  if (workspace && uri) {
    const wsResolved = workspace.resolveSymbolInContext(uri, analysis, pos);
    if (wsResolved) {
      const typed = hoverTypeAdditions(wsResolved.definition, wsResolved.isCrossFile ? wsResolved.analysis : analysis, tok, workspace);
      const callTyped = wsResolved.isCrossFile ? hoverTypeAdditions(wsResolved.definition, analysis, tok, workspace) : typed;
      let md = formatHoverMarkdown(typed.def, wsResolved.analysis);
      if (callTyped.extra) md += `\n\n${callTyped.extra}`;
      if (previewMd) md += `\n\n${previewMd}`;
      return {
        contents: { kind: "markdown", value: md },
        range,
      };
    }
  } else {
    const resolved = resolveSymbolAtPosition(analysis, pos);
    if (resolved?.definition) {
      const typed = hoverTypeAdditions(resolved.definition, analysis, tok);
      let md = formatHoverMarkdown(typed.def, analysis);
      if (typed.extra) md += `\n\n${typed.extra}`;
      if (previewMd) md += `\n\n${previewMd}`;
      return {
        contents: { kind: "markdown", value: md },
        range,
      };
    }
  }

  const typeRule = BUILTIN_TYPE_RULES[tok.text];
  const coreHead = lookupCoreHead(tok.text);
  const docInfo =
    SONZAI_FORM_DOCS[tok.text] ??
    BUILTIN_DOCS[tok.text] ??
    BUILTIN_MACRO_DOCS[tok.text] ??
    (typeRule ? { signature: typeRule.signature, description: "Kotoba core head." } : undefined) ??
    (coreHead ? { signature: `(${coreHead.head} ...)`, description: "Kotoba core head." } : undefined);
  if (docInfo) {
    let md = `\`\`\`kotoba\n${docInfo.signature}\n\`\`\`\n\n${docInfo.description}`;
    if (coreHead) md += `\n\nChecker rule (amu seed/HEADS \`${coreHead.id}\` at ${HOST_CATALOG_AMU.revision.slice(0, 8)}): ${coreHead.doc}`;
    if (previewMd) md += `\n\n${previewMd}`;
    return {
      contents: {
        kind: "markdown",
        value: md,
      },
      range,
    };
  }

  if (previewMd) {
    return {
      contents: { kind: "markdown", value: previewMd },
      range,
    };
  }

  return null;
}

export function computeDefinition(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  workspace?: WorkspaceIndex,
): LspLocation | null {
  if (workspace) {
    const resolved = workspace.resolveSymbolInContext(uri, analysis, pos);
    if (resolved) {
      return {
        uri: resolved.uri,
        range: resolved.definition.selectionRange,
      };
    }
    return null;
  }
  const resolved = resolveSymbolAtPosition(analysis, pos);
  if (!resolved?.definition) return null;
  return {
    uri,
    range: resolved.definition.selectionRange,
  };
}

function isOccurrenceBoundByLocal(analysis: DocumentAnalysis, occ: SymbolOccurrence): boolean {
  if (occ.qualifier) return false;
  for (const sym of analysis.symbols) {
    if (sym.kind === "local" && sym.name === occ.localName) {
      if (occ.start >= sym.scopeStart && occ.end <= sym.scopeEnd) {
        return true;
      }
    }
  }
  return false;
}

export function computeReferences(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  includeDeclaration: boolean,
  workspace: WorkspaceIndex,
): LspLocation[] {
  const resolved = workspace.resolveSymbolInContext(uri, analysis, pos);
  if (!resolved) return [];

  const targetDef = resolved.definition;
  const targetUri = resolved.uri;
  const targetNs = resolved.analysis.namespaceName;
  const locations: LspLocation[] = [];

  if (targetDef.kind === "local") {
    // Only search within the local symbol's lexical scope in the same document
    for (const occ of analysis.occurrences) {
      if (occ.qualifier || occ.localName !== targetDef.name) continue;
      if (occ.start < targetDef.scopeStart || occ.end > targetDef.scopeEnd) continue;
      if (!includeDeclaration && occ.isDefinition) continue;
      locations.push({ uri, range: occ.nameRange });
    }
    return locations;
  }

  // Top-level symbol or namespace: search across all indexed documents
  for (const entry of workspace.allEntries()) {
    const docAnalysis = entry.analysis;
    const isDefiningDoc = entry.uri === targetUri;

    // Determine which qualifiers/refers in this doc bind to targetNs
    const matchingAliases = new Set<string>();
    let isReferredHere = false;
    if (targetNs) {
      matchingAliases.add(targetNs);
      for (const req of docAnalysis.requires) {
        if (req.targetNs === targetNs) {
          if (req.alias) matchingAliases.add(req.alias);
          if (req.refers.includes(targetDef.name)) isReferredHere = true;
        }
      }
    }

    for (const occ of docAnalysis.occurrences) {
      if (targetDef.kind === "namespace") {
        if (occ.text === targetDef.name && (occ.isDefinition || occ.isRequireNs)) {
          if (!includeDeclaration && isDefiningDoc && occ.isDefinition) continue;
          locations.push({ uri: entry.uri, range: occ.range });
        }
        continue;
      }

      if (occ.localName !== targetDef.name) continue;

      if (occ.qualifier) {
        if (matchingAliases.has(occ.qualifier)) {
          locations.push({ uri: entry.uri, range: occ.nameRange });
        }
      } else if (isDefiningDoc) {
        if (isOccurrenceBoundByLocal(docAnalysis, occ)) continue;
        if (!includeDeclaration && occ.isDefinition) continue;
        locations.push({ uri: entry.uri, range: occ.nameRange });
      } else if (isReferredHere) {
        if (isOccurrenceBoundByLocal(docAnalysis, occ)) continue;
        locations.push({ uri: entry.uri, range: occ.nameRange });
      }
    }
  }

  return locations;
}

const COMPLETION_KIND_FUNCTION = 3;
const COMPLETION_KIND_VARIABLE = 6;
const COMPLETION_KIND_MODULE = 9;
const COMPLETION_KIND_KEYWORD = 14;
const COMPLETION_KIND_CONSTANT = 21;

export function computeCompletion(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  workspace: WorkspaceIndex,
): LspCompletionItem[] {
  const offset = positionToOffset(analysis.doc, pos);
  const source = analysis.doc.source;

  // Scan backwards to find the typed token prefix
  let start = offset;
  while (start > 0) {
    const ch = source.charCodeAt(start - 1);
    if (isWhitespace(ch) || isDelimiterChar(ch)) break;
    start--;
  }
  const prefix = source.slice(start, offset);

  const items: LspCompletionItem[] = [];
  const seen = new Set<string>();
  const addItem = (item: LspCompletionItem): void => {
    if (seen.has(item.label)) return;
    seen.add(item.label);
    items.push(item);
  };

  // 1. Capability keyword completion when typing ':'
  if (prefix.startsWith(":")) {
    for (const kw of KNOWN_CAPABILITY_KEYWORDS) {
      if (kw.startsWith(prefix)) {
        addItem({
          label: kw,
          kind: COMPLETION_KIND_KEYWORD,
          detail: "Kotoba capability grant",
          sortText: `0_${kw}`,
        });
      }
    }
    for (const ty of [":i64", ":bool", ":string", ":document", ":bytes", ":option"]) {
      if (ty.startsWith(prefix)) {
        addItem({
          label: ty,
          kind: COMPLETION_KIND_KEYWORD,
          detail: "Kotoba primitive type",
          sortText: `1_${ty}`,
        });
      }
    }
    return items;
  }

  // 2. Qualified completion: `alias/` or `ns.name/`
  const slashIdx = prefix.indexOf("/");
  if (slashIdx > 0) {
    const qual = prefix.slice(0, slashIdx);
    const memberPrefix = prefix.slice(slashIdx + 1);
    const req = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
    const targetNs = req ? req.targetNs : qual;
    const targetEntry = workspace.getByNamespace(targetNs);
    if (targetEntry) {
      for (const sym of targetEntry.analysis.symbols) {
        if (sym.kind === "local" || sym.kind === "namespace" || sym.isPrivate) continue;
        if (!targetEntry.analysis.exports.has(sym.name)) continue;
        if (memberPrefix && !sym.name.startsWith(memberPrefix)) continue;
        addItem({
          label: `${qual}/${sym.name}`,
          kind: sym.kind === "function" ? COMPLETION_KIND_FUNCTION : COMPLETION_KIND_CONSTANT,
          detail: sym.signature,
          documentation: {
            kind: "markdown",
            value: formatHoverMarkdown(sym, targetEntry.analysis),
          },
          sortText: `0_${sym.name}`,
        });
      }
    }
    return items;
  }

  // 3. Lexical locals in scope
  for (const sym of analysis.symbols) {
    if (sym.kind !== "local") continue;
    if (offset >= sym.scopeStart && offset <= sym.scopeEnd) {
      if (!prefix || sym.name.startsWith(prefix)) {
        addItem({
          label: sym.name,
          kind: COMPLETION_KIND_VARIABLE,
          detail: sym.signature,
          sortText: `0_${sym.name}`,
        });
      }
    }
  }

  // 4. Same-file top-level definitions
  for (const sym of analysis.symbols) {
    if (sym.kind === "local" || sym.kind === "namespace") continue;
    if (!prefix || sym.name.startsWith(prefix)) {
      addItem({
        label: sym.name,
        kind: sym.kind === "function" ? COMPLETION_KIND_FUNCTION : COMPLETION_KIND_CONSTANT,
        detail: sym.signature,
        documentation: {
          kind: "markdown",
          value: formatHoverMarkdown(sym, analysis),
        },
        sortText: `1_${sym.name}`,
      });
    }
  }

  // 5. Required aliases and referred symbols from other workspace files
  for (const req of analysis.requires) {
    if (req.alias && (!prefix || req.alias.startsWith(prefix))) {
      addItem({
        label: req.alias,
        kind: COMPLETION_KIND_MODULE,
        detail: `alias -> ${req.targetNs}`,
        sortText: `2_${req.alias}`,
      });
    }
    const targetEntry = workspace.getByNamespace(req.targetNs);
    if (targetEntry) {
      for (const refName of req.refers) {
        if (prefix && !refName.startsWith(prefix)) continue;
        const def = targetEntry.analysis.symbols.find(
          (s) => s.name === refName && s.kind !== "local" && !s.isPrivate,
        );
        if (def) {
          addItem({
            label: def.name,
            kind: def.kind === "function" ? COMPLETION_KIND_FUNCTION : COMPLETION_KIND_CONSTANT,
            detail: `${def.signature} (from ${req.targetNs})`,
            documentation: {
              kind: "markdown",
              value: formatHoverMarkdown(def, targetEntry.analysis),
            },
            sortText: `2_${def.name}`,
          });
        }
      }
    }
  }

  // 6. Builtin special forms & core functions
  for (const [name, info] of Object.entries(BUILTIN_DOCS)) {
    if (!prefix || name.startsWith(prefix)) {
      addItem({
        label: name,
        kind: COMPLETION_KIND_KEYWORD,
        detail: info.signature,
        documentation: {
          kind: "markdown",
          value: `\`\`\`kotoba\n${info.signature}\n\`\`\`\n\n${info.description}`,
        },
        sortText: `3_${name}`,
      });
    }
  }

  // Avoid unused uri lint
  void uri;
  return items;
}

export function computeSignatureHelp(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  workspace: WorkspaceIndex,
): LspSignatureHelp | null {
  const offset = positionToOffset(analysis.doc, pos);

  // Scan code tokens before cursor to find the innermost open list `(` and count completed args
  const codeTokens = analysis.tokens.filter((t) => t.kind !== "comment");
  interface CallFrame {
    openStart: number;
    callee?: string;
    argCount: number;
    hasCurrentArgToken: boolean;
  }
  const stack: CallFrame[] = [];

  for (const tok of codeTokens) {
    if (tok.start >= offset) break;
    if (tok.kind === "lparen" || tok.kind === "lcond") {
      stack.push({ openStart: tok.start, argCount: 0, hasCurrentArgToken: false });
      continue;
    }
    if (tok.kind === "lbracket" || tok.kind === "lbrace" || tok.kind === "lset") {
      stack.push({ openStart: tok.start, callee: undefined, argCount: -1, hasCurrentArgToken: false });
      continue;
    }
    if (tok.kind === "rparen" || tok.kind === "rbracket" || tok.kind === "rbrace") {
      if (tok.end <= offset && stack.length > 0) {
        stack.pop();
        if (stack.length > 0 && stack[stack.length - 1].argCount >= 0 && stack[stack.length - 1].callee) {
          stack[stack.length - 1].argCount++;
        }
      }
      continue;
    }
    if (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.argCount >= 0) {
        if (top.callee === undefined && tok.kind === "symbol") {
          top.callee = tok.text;
        } else if (top.callee !== undefined) {
          if (tok.end <= offset) {
            top.argCount++;
          } else {
            top.hasCurrentArgToken = true;
          }
        }
      }
    }
  }

  // Find innermost frame with a callee
  let callFrame: CallFrame | null = null;
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].callee && stack[i].argCount >= 0) {
      callFrame = stack[i];
      break;
    }
  }
  if (!callFrame || !callFrame.callee) return null;

  const calleeName = callFrame.callee;
  // Determine whether cursor is starting/typing the next argument vs sitting at end of previous arg
  const prevChar = offset > 0 ? analysis.doc.source.charCodeAt(offset - 1) : 0;
  const afterSpace = isWhitespace(prevChar);
  const activeParamRaw =
    callFrame.argCount === 0
      ? 0
      : afterSpace || callFrame.hasCurrentArgToken
        ? callFrame.argCount
        : Math.max(0, callFrame.argCount - 1);

  // Resolve callee: same-file, qualified, referred, or builtin
  let resolvedDef: SymbolDefinition | null = null;
  let resolvedAnalysis: DocumentAnalysis = analysis;

  const slashIdx = calleeName.indexOf("/");
  if (slashIdx > 0 && slashIdx < calleeName.length - 1) {
    const qual = calleeName.slice(0, slashIdx);
    const localName = calleeName.slice(slashIdx + 1);
    const req = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
    const targetNs = req ? req.targetNs : qual;
    const hit = workspace.resolveExportedSymbol(targetNs, localName);
    if (hit) {
      resolvedDef = hit.definition;
      resolvedAnalysis = hit.analysis;
    }
  } else {
    resolvedDef =
      analysis.symbols.find((s) => s.kind === "function" && s.name === calleeName) ?? null;
    if (!resolvedDef) {
      for (const req of analysis.requires) {
        if (req.refers.includes(calleeName)) {
          const hit = workspace.resolveExportedSymbol(req.targetNs, calleeName);
          if (hit) {
            resolvedDef = hit.definition;
            resolvedAnalysis = hit.analysis;
            break;
          }
        }
      }
    }
  }

  if (resolvedDef && resolvedDef.kind === "function") {
    const params = resolvedDef.params ?? [];
    const paramInfos: LspParameterInformation[] = params.map((p) => ({
      label: p.type ? `${p.name} ${p.type}` : p.name,
      documentation: p.type ? `Parameter \`${p.name}\` of type \`${p.type}\`` : `Parameter \`${p.name}\``,
    }));
    const activeParameter =
      paramInfos.length === 0 ? 0 : Math.min(activeParamRaw, paramInfos.length - 1);
    return {
      signatures: [
        {
          label: resolvedDef.signature,
          documentation: {
            kind: "markdown",
            value: formatHoverMarkdown(resolvedDef, resolvedAnalysis),
          },
          parameters: paramInfos,
        },
      ],
      activeSignature: 0,
      activeParameter,
    };
  }

  if (calleeName in BUILTIN_DOCS) {
    const info = BUILTIN_DOCS[calleeName];
    return {
      signatures: [
        {
          label: info.signature,
          documentation: { kind: "markdown", value: info.description },
          parameters: [],
        },
      ],
      activeSignature: 0,
      activeParameter: activeParamRaw,
    };
  }

  void uri;
  return null;
}

const VALID_KOTOBA_SYMBOL_RE = /^[a-zA-Z_*+!?<>=][a-zA-Z0-9_*+!?<>=\-]*$/;

export function computePrepareRename(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  workspace: WorkspaceIndex,
): LspPrepareRenameResult | null {
  const tok = tokenAtPosition(analysis, pos);
  if (!tok || tok.kind !== "symbol") return null;
  if (RESERVED_SPECIAL_FORMS.has(tok.text) || tok.text in BUILTIN_DOCS) return null;

  const resolved = workspace.resolveSymbolInContext(uri, analysis, pos);
  if (!resolved) return null;
  if (resolved.definition.kind === "namespace") return null;

  const slashIdx = tok.text.indexOf("/");
  if (slashIdx > 0 && slashIdx < tok.text.length - 1) {
    const nameStart = tok.start + slashIdx + 1;
    return {
      range: makeRange(analysis.doc, nameStart, tok.end),
      placeholder: tok.text.slice(slashIdx + 1),
    };
  }

  return {
    range: makeRange(analysis.doc, tok.start, tok.end),
    placeholder: tok.text,
  };
}

export function computeRename(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
  newName: string,
  workspace: WorkspaceIndex,
): { ok: true; edit: LspWorkspaceEdit } | { ok: false; message: string } {
  const trimmed = newName.trim();
  if (!VALID_KOTOBA_SYMBOL_RE.test(trimmed) || RESERVED_SPECIAL_FORMS.has(trimmed)) {
    return {
      ok: false,
      message: `Invalid Kotoba symbol name '${newName}' for rename`,
    };
  }

  const prep = computePrepareRename(uri, analysis, pos, workspace);
  if (!prep) {
    return {
      ok: false,
      message: "Symbol at position cannot be renamed",
    };
  }

  const refs = computeReferences(uri, analysis, pos, true, workspace);
  const changes: Record<string, LspTextEdit[]> = {};
  for (const loc of refs) {
    if (!changes[loc.uri]) changes[loc.uri] = [];
    changes[loc.uri].push({
      range: loc.range,
      newText: trimmed,
    });
  }

  // Deterministic edit ordering (descending offset per file avoids overlap on sequential application)
  for (const fileUri of Object.keys(changes)) {
    changes[fileUri].sort((a, b) => {
      if (a.range.start.line !== b.range.start.line) return b.range.start.line - a.range.start.line;
      return b.range.start.character - a.range.start.character;
    });
  }

  return { ok: true, edit: { changes } };
}

function rangesIntersect(a: LspRange, b: LspRange): boolean {
  if (posLt(a.end, b.start)) return false;
  if (posLt(b.end, a.start)) return false;
  return true;
}

function buildCapabilityGrantEdit(analysis: DocumentAnalysis, capKeyword: string): LspTextEdit | null {
  const nsForm = analysis.forms.find(
    (f) => f.kind === "list" && f.items.length >= 2 && atomSymbol(f.items[0]) === "ns",
  );
  if (!nsForm || nsForm.kind !== "list") return null;

  // Check if (:capabilities [...]) clause already exists
  for (let i = 2; i < nsForm.items.length; i++) {
    const clause = nsForm.items[i];
    if (clause.kind === "list" && clause.items.length >= 2 && atomKeyword(clause.items[0]) === ":capabilities") {
      const vec = clause.items[1];
      if (vec.kind === "vector" && vec.closeToken) {
        const insertPos = offsetToPosition(analysis.doc, vec.closeToken.start);
        const prefix = vec.items.length > 0 ? " " : "";
        return {
          range: { start: insertPos, end: insertPos },
          newText: `${prefix}${capKeyword}`,
        };
      }
    }
  }

  if (nsForm.closeToken) {
    const insertPos = offsetToPosition(analysis.doc, nsForm.closeToken.start);
    return {
      range: { start: insertPos, end: insertPos },
      newText: `\n  (:capabilities [${capKeyword}])`,
    };
  }
  return null;
}

function findEnclosingCallRange(analysis: DocumentAnalysis, targetRange: LspRange): LspRange | null {
  const targetStart = positionToOffset(analysis.doc, targetRange.start);
  const targetEnd = positionToOffset(analysis.doc, targetRange.end);
  let match: LspRange | null = null;
  const search = (node: SExprNode): void => {
    if (node.kind === "list" && node.items.length > 0) {
      const head = node.items[0];
      if (head.start === targetStart && head.end === targetEnd) {
        match = makeRange(analysis.doc, node.start, node.end);
        return;
      }
      for (const item of node.items) search(item);
    } else if (node.kind === "vector" || node.kind === "map" || node.kind === "set" || node.kind === "cond") {
      for (const item of node.items) search(item);
    } else if (node.kind === "reader" && node.target) {
      search(node.target);
    }
  };
  for (const form of analysis.forms) search(form);
  return match;
}

export function computeCodeActions(
  uri: string,
  analysis: DocumentAnalysis,
  range: LspRange,
  contextDiagnostics?: LspDiagnostic[],
): LspCodeAction[] {
  const actions: LspCodeAction[] = [];
  const relevantDiags = analysis.diagnostics.filter((d) => rangesIntersect(d.range, range));
  // Also consider context diagnostics if any weren't already matched
  if (contextDiagnostics) {
    for (const cd of contextDiagnostics) {
      const exists = relevantDiags.some(
        (d) =>
          d.code === cd.code &&
          d.range.start.line === cd.range.start.line &&
          d.range.start.character === cd.range.start.character,
      );
      if (!exists && rangesIntersect(cd.range, range)) {
        relevantDiags.push(cd);
      }
    }
  }

  for (const diag of relevantDiags) {
    // 1. KTB-L001..KTB-L006 forbidden ambient heads
    if (
      diag.code === "KTB-L001" ||
      diag.code === "KTB-L002" ||
      diag.code === "KTB-L003" ||
      diag.code === "KTB-L004" ||
      diag.code === "KTB-L005" ||
      diag.code === "KTB-L006"
    ) {
      const startOff = positionToOffset(analysis.doc, diag.range.start);
      const endOff = positionToOffset(analysis.doc, diag.range.end);
      const headText = analysis.doc.source.slice(startOff, endOff);
      const rule = FORBIDDEN_AMBIENT_LINT_HEADS[headText];
      if (rule?.replacementHead) {
        const edits: LspTextEdit[] = [{ range: diag.range, newText: rule.replacementHead }];
        if (rule.requiredCap && !analysis.declaredCapabilities.has(rule.requiredCap)) {
          const capEdit = buildCapabilityGrantEdit(analysis, `:${rule.requiredCap}`);
          if (capEdit) edits.push(capEdit);
        }
        actions.push({
          title: rule.quickFixTitle,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: { changes: { [uri]: edits } },
        });
      }
      const callRange = findEnclosingCallRange(analysis, diag.range);
      if (callRange) {
        actions.push({
          title: `Remove forbidden ambient call '${headText}'`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: !rule?.replacementHead,
          edit: { changes: { [uri]: [{ range: callRange, newText: "nil" }] } },
        });
      }
      continue;
    }

    // 2. KTB-L008 missing explicit return type hint
    if (diag.code === "KTB-L008") {
      const insertPos = diag.range.end;
      actions.push({
        title: "Insert explicit ':i64' return type annotation",
        kind: "quickfix",
        diagnostics: [diag],
        isPreferred: true,
        edit: {
          changes: {
            [uri]: [{ range: { start: insertPos, end: insertPos }, newText: " :i64" }],
          },
        },
      });
      continue;
    }

    // 3. KOTOBA-CAP-001 undeclared ambient capability -> declare in (ns ... (:capabilities [...]))
    if (diag.code === "KOTOBA-CAP-001") {
      const startOff = positionToOffset(analysis.doc, diag.range.start);
      const endOff = positionToOffset(analysis.doc, diag.range.end);
      const headText = analysis.doc.source.slice(startOff, endOff);
      const capEdit = buildCapabilityGrantEdit(analysis, `:${headText}`);
      if (capEdit) {
        actions.push({
          title: `Declare capability ':${headText}' in (ns ... (:capabilities [...]))`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: { changes: { [uri]: [capEdit] } },
        });
      }
      continue;
    }

    // 4. KOTOBA-CAP-002 disallowed JVM/JS/KBB host interop -> remove call
    if (diag.code === "KOTOBA-CAP-002") {
      const callRange = findEnclosingCallRange(analysis, diag.range);
      if (callRange) {
        actions.push({
          title: "Remove disallowed legacy host-interop call",
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: { changes: { [uri]: [{ range: callRange, newText: "nil" }] } },
        });
      }
      continue;
    }

    // 5. KOTOBA-SYN-004 unclosed delimiter -> append expected closing delimiter
    if (diag.code === "KOTOBA-SYN-004") {
      const m = diag.message.match(/missing '([)\]}])'/);
      if (m) {
        const closeChar = m[1];
        const eofPos = offsetToPosition(analysis.doc, analysis.doc.source.length);
        actions.push({
          title: `Insert missing closing delimiter '${closeChar}'`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: { start: eofPos, end: eofPos }, newText: closeChar }],
            },
          },
        });
      }
      continue;
    }

    // 6. KOTOBA-SYN-003 mismatched closing delimiter -> replace with expected delimiter
    if (diag.code === "KOTOBA-SYN-003") {
      const m = diag.message.match(/expected '([)\]}])'/);
      if (m) {
        const expectedChar = m[1];
        actions.push({
          title: `Replace mismatched delimiter with '${expectedChar}'`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: diag.range, newText: expectedChar }],
            },
          },
        });
      }
      continue;
    }

    // 7. KTB-H001 coarse/wildcard capability -> least-privilege scoped capability
    if (diag.code === "KTB-H001") {
      const m = diag.message.match(/prefer scoped capability '(:[^']+)'/);
      if (m) {
        const scopedCap = m[1];
        actions.push({
          title: `Narrow capability to least-privilege '${scopedCap}'`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: diag.range, newText: scopedCap }],
            },
          },
        });
      }
      continue;
    }

    // 8. KTB-H002 blocking call -> non-blocking async/bounded alternative
    if (diag.code === "KTB-H002") {
      const startOff = positionToOffset(analysis.doc, diag.range.start);
      const endOff = positionToOffset(analysis.doc, diag.range.end);
      const headText = analysis.doc.source.slice(startOff, endOff);
      const replacement = BLOCKING_ASYNC_HEADS[headText] ?? SYNC_IO_IN_ASYNC_HEADS[headText];
      if (replacement) {
        actions.push({
          title: `Replace blocking '${headText}' with non-blocking '${replacement}'`,
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: diag.range, newText: replacement }],
            },
          },
        });
      }
      continue;
    }

    // 9. KTB-H003 unbounded async/I/O -> wrap with (async/with-timeout 5000 ...)
    if (diag.code === "KTB-H003") {
      const callRange = findEnclosingCallRange(analysis, diag.range);
      if (callRange) {
        const callStart = positionToOffset(analysis.doc, callRange.start);
        const callEnd = positionToOffset(analysis.doc, callRange.end);
        const callSrc = analysis.doc.source.slice(callStart, callEnd);
        actions.push({
          title: "Wrap call with bounded (async/with-timeout 5000 ...)",
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: callRange, newText: `(async/with-timeout 5000 ${callSrc})` }],
            },
          },
        });
      }
      continue;
    }

    // 10. KTB-H004 pure/effect-row mismatch -> remove effectful call
    if (diag.code === "KTB-H004") {
      const callRange = findEnclosingCallRange(analysis, diag.range);
      if (callRange) {
        actions.push({
          title: "Remove undeclared effectful call to satisfy effect row",
          kind: "quickfix",
          diagnostics: [diag],
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [{ range: callRange, newText: "nil" }],
            },
          },
        });
      }
      continue;
    }
  }

  return actions;
}

export function computePullDiagnostics(
  analysis: DocumentAnalysis,
  version: number,
  previousResultId?: string,
): LspDocumentDiagnosticReport {
  const resultId = `${analysis.sha256.slice(0, 16)}:v${version}:${analysis.diagnostics.length}`;
  if (previousResultId && previousResultId === resultId) {
    return { kind: "unchanged", resultId };
  }
  return {
    kind: "full",
    resultId,
    items: analysis.diagnostics,
  };
}

const SEMANTIC_TYPE_INDEX: Record<(typeof SEMANTIC_TOKEN_TYPES)[number], number> = {
  keyword: 0,
  function: 1,
  type: 2,
  capability: 3,
  string: 4,
  number: 5,
  comment: 6,
  variable: 7,
  namespace: 8,
};

const SEMANTIC_MOD_BIT = {
  declaration: 1 << 0,
  definition: 1 << 1,
  readonly: 1 << 2,
  defaultLibrary: 1 << 3,
  deprecated: 1 << 4,
} as const;

function classifySemanticToken(
  tok: Token,
  analysis: DocumentAnalysis,
  requireNsStarts: Set<number>,
  defStarts: Set<number>,
): { tokenType: number; modifiers: number } | null {
  if (tok.kind === "comment") {
    return { tokenType: SEMANTIC_TYPE_INDEX.comment, modifiers: 0 };
  }
  if (tok.kind === "string") {
    return { tokenType: SEMANTIC_TYPE_INDEX.string, modifiers: 0 };
  }
  if (tok.kind === "number") {
    return { tokenType: SEMANTIC_TYPE_INDEX.number, modifiers: 0 };
  }
  if (tok.kind === "keyword") {
    if (KNOWN_TYPE_KEYWORDS.has(tok.text)) {
      return { tokenType: SEMANTIC_TYPE_INDEX.type, modifiers: SEMANTIC_MOD_BIT.defaultLibrary };
    }
    if (isCapabilityKeyword(tok.text)) {
      return { tokenType: SEMANTIC_TYPE_INDEX.capability, modifiers: 0 };
    }
    return { tokenType: SEMANTIC_TYPE_INDEX.keyword, modifiers: 0 };
  }
  if (tok.kind === "symbol") {
    if (isCapabilityCallHead(tok.text)) {
      const mods = tok.text in FORBIDDEN_AMBIENT_LINT_HEADS ? SEMANTIC_MOD_BIT.deprecated : SEMANTIC_MOD_BIT.defaultLibrary;
      return { tokenType: SEMANTIC_TYPE_INDEX.capability, modifiers: mods };
    }
    if (tok.text in FORBIDDEN_AMBIENT_LINT_HEADS) {
      return { tokenType: SEMANTIC_TYPE_INDEX.capability, modifiers: SEMANTIC_MOD_BIT.deprecated };
    }
    if (analysis.nsNameStarts.has(tok.start)) {
      return {
        tokenType: SEMANTIC_TYPE_INDEX.namespace,
        modifiers: SEMANTIC_MOD_BIT.declaration | SEMANTIC_MOD_BIT.definition,
      };
    }
    if (requireNsStarts.has(tok.start)) {
      return { tokenType: SEMANTIC_TYPE_INDEX.namespace, modifiers: 0 };
    }
    if (RESERVED_SPECIAL_FORMS.has(tok.text)) {
      return { tokenType: SEMANTIC_TYPE_INDEX.keyword, modifiers: SEMANTIC_MOD_BIT.defaultLibrary };
    }
    if (analysis.fnDeclStarts.has(tok.start)) {
      return {
        tokenType: SEMANTIC_TYPE_INDEX.function,
        modifiers: SEMANTIC_MOD_BIT.declaration | SEMANTIC_MOD_BIT.definition,
      };
    }
    if (analysis.callHeadStarts.has(tok.start)) {
      const isBuiltin = tok.text in BUILTIN_DOCS || tok.text in CORE_FIXED_ARITY;
      return {
        tokenType: SEMANTIC_TYPE_INDEX.function,
        modifiers: isBuiltin ? SEMANTIC_MOD_BIT.defaultLibrary : 0,
      };
    }
    const isDecl = defStarts.has(tok.start);
    return {
      tokenType: SEMANTIC_TYPE_INDEX.variable,
      modifiers: isDecl ? SEMANTIC_MOD_BIT.declaration | SEMANTIC_MOD_BIT.definition : 0,
    };
  }
  return null;
}

export function computeSemanticTokens(analysis: DocumentAnalysis): LspSemanticTokens {
  const data: number[] = [];
  let prevLine = 0;
  let prevChar = 0;
  const requireNsStarts = new Set<number>(analysis.requires.map((r) => r.nsStart));
  const defStarts = new Set<number>();
  for (const occ of analysis.occurrences) {
    if (occ.isDefinition) defStarts.add(occ.start);
  }

  for (const tok of analysis.tokens) {
    const cls = classifySemanticToken(tok, analysis, requireNsStarts, defStarts);
    if (!cls) continue;
    const rawText = analysis.doc.source.slice(tok.start, tok.end);
    const startPos = offsetToPosition(analysis.doc, tok.start);
    if (!rawText.includes("\n")) {
      const len = tok.end - tok.start;
      if (len <= 0) continue;
      const deltaLine = startPos.line - prevLine;
      const deltaChar = deltaLine === 0 ? startPos.character - prevChar : startPos.character;
      data.push(deltaLine, deltaChar, len, cls.tokenType, cls.modifiers);
      prevLine = startPos.line;
      prevChar = startPos.character;
    } else {
      const parts = rawText.split("\n");
      for (let i = 0; i < parts.length; i++) {
        const segLen = parts[i].length;
        if (segLen <= 0) continue;
        const line = startPos.line + i;
        const char = i === 0 ? startPos.character : 0;
        const deltaLine = line - prevLine;
        const deltaChar = deltaLine === 0 ? char - prevChar : char;
        data.push(deltaLine, deltaChar, segLen, cls.tokenType, cls.modifiers);
        prevLine = line;
        prevChar = char;
      }
    }
  }

  return {
    resultId: analysis.sha256.slice(0, 16),
    data,
  };
}

export function computeInlayHints(
  uri: string,
  analysis: DocumentAnalysis,
  range: LspRange,
  workspace: WorkspaceIndex,
): LspInlayHint[] {
  const hints: LspInlayHint[] = [];

  const lookupFn = (head: string): SymbolDefinition | null => {
    const slashIdx = head.indexOf("/");
    if (slashIdx > 0 && slashIdx < head.length - 1) {
      const qual = head.slice(0, slashIdx);
      const localName = head.slice(slashIdx + 1);
      const req = analysis.requires.find((r) => r.alias === qual || r.targetNs === qual);
      const targetNs = req ? req.targetNs : qual;
      return workspace.resolveExportedSymbol(targetNs, localName)?.definition ?? null;
    }
    const localFn = analysis.symbols.find((s) => s.kind === "function" && s.name === head);
    if (localFn) return localFn;
    for (const req of analysis.requires) {
      if (req.refers.includes(head)) {
        const hit = workspace.resolveExportedSymbol(req.targetNs, head);
        if (hit && hit.definition.kind === "function") return hit.definition;
      }
    }
    return null;
  };

  const visit = (node: SExprNode): void => {
    const nodeRange = makeRange(analysis.doc, node.start, node.end);
    if (!rangesIntersect(nodeRange, range)) return;

    if (node.kind === "reader") {
      if (node.prefix.text === "#_" || node.prefix.text === "'" || node.prefix.text === "`") return;
      if (node.target) visit(node.target);
      return;
    }

    if (node.kind === "vector" || node.kind === "map" || node.kind === "set" || node.kind === "cond") {
      for (const item of node.items) visit(item);
      return;
    }

    if (node.kind !== "list" || node.items.length === 0) return;

    const head = atomSymbol(node.items[0]);
    if (head === "ns") return;

    // Type inlay hints for `let` / `loop` bindings initialized from typed function calls
    if ((head === "let" || head === "loop") && node.items.length >= 2 && node.items[1].kind === "vector") {
      const bindings = node.items[1].items;
      for (let b = 0; b + 1 < bindings.length; b += 2) {
        const bindSym = atomSymbol(bindings[b]);
        const initExpr = bindings[b + 1];
        if (bindSym && initExpr.kind === "list" && initExpr.items.length > 0) {
          const callHead = atomSymbol(initExpr.items[0]);
          if (callHead) {
            const callee = lookupFn(callHead);
            if (callee?.returnType) {
              const bindEnd = offsetToPosition(analysis.doc, bindings[b].end);
              if (withinRange(range, bindEnd) || rangesIntersect({ start: bindEnd, end: bindEnd }, range)) {
                hints.push({
                  position: bindEnd,
                  label: callee.returnType,
                  kind: 1,
                  paddingLeft: true,
                });
              }
            }
          }
        }
        visit(initExpr);
      }
      for (let i = 2; i < node.items.length; i++) visit(node.items[i]);
      return;
    }

    // Parameter inlay hints on calls with >= 2 arguments to known functions
    if (head && !RESERVED_SPECIAL_FORMS.has(head)) {
      const callee = lookupFn(head);
      if (callee?.params && node.items.length >= 3) {
        const args = node.items.slice(1);
        for (let i = 0; i < args.length && i < callee.params.length; i++) {
          const arg = args[i];
          const pName = callee.params[i].name;
          // Skip redundant hint if the argument is already the exact same symbol name
          if (atomSymbol(arg) === pName) continue;
          const argPos = offsetToPosition(analysis.doc, arg.start);
          if (rangesIntersect({ start: argPos, end: argPos }, range)) {
            hints.push({
              position: argPos,
              label: `${pName}:`,
              kind: 2,
              paddingRight: true,
            });
          }
        }
      }
    }

    for (let i = 1; i < node.items.length; i++) {
      visit(node.items[i]);
    }
  };

  for (const form of analysis.forms) {
    visit(form);
  }

  void uri;
  return hints;
}

/**
 * Canonical Kotoba S-expression formatter.
 * Refuses to rewrite syntactically broken sources with unclosed/mismatched delimiters.
 */
export function formatKotobaSource(source: string, analysis?: DocumentAnalysis): string {
  const current = analysis ?? analyzeKotobaSource(source);
  if (current.hasDelimiterErrors) {
    return source;
  }

  const normalized = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  // Trim trailing blank lines; we append a single trailing newline at the end
  while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === "") {
    rawLines.pop();
  }
  if (rawLines.length === 0) {
    return "";
  }

  const indentStack: number[] = [];
  const outLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (trimmed === "") {
      outLines.push("");
      continue;
    }

    // Count leading closing delimiters so they align cleanly
    let leadingCloses = 0;
    while (
      leadingCloses < trimmed.length &&
      (trimmed[leadingCloses] === ")" ||
        trimmed[leadingCloses] === "]" ||
        trimmed[leadingCloses] === "}")
    ) {
      leadingCloses++;
    }

    const effectiveDepth = Math.max(0, indentStack.length - leadingCloses);
    const indentSpaces = effectiveDepth === 0 ? 0 : indentStack[effectiveDepth - 1];
    const formattedLine = `${" ".repeat(indentSpaces)}${trimmed}`;
    outLines.push(formattedLine);

    // Update delimiter indent stack scanning this line (ignoring strings and comments)
    let inString = false;
    let escaped = false;
    for (let i = 0; i < formattedLine.length; i++) {
      const ch = formattedLine[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === ";") break; // comment
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") {
        // Lisp body indent: +2 spaces for forms like (ns, (defn, (let, (if, etc., else +2 from opener
        const nextIndent = ch === "[" || ch === "{" ? i + 1 : i + 2;
        indentStack.push(nextIndent);
      } else if (ch === ")" || ch === "]" || ch === "}") {
        if (indentStack.length > 0) indentStack.pop();
      }
    }
  }

  return `${outLines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// SHA-256 Content-Addressed Diagnostic Cache (bounded LRU)
// ---------------------------------------------------------------------------

export class DiagnosticCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, DocumentAnalysis>();
  public hits = 0;
  public misses = 0;

  constructor(maxEntries: number = 512) {
    this.maxEntries = maxEntries;
  }

  public get(key: string): DocumentAnalysis | undefined {
    const existing = this.map.get(key);
    if (!existing) {
      this.misses++;
      return undefined;
    }
    this.hits++;
    // Refresh LRU order
    this.map.delete(key);
    this.map.set(key, existing);
    return existing;
  }

  public set(key: string, value: DocumentAnalysis): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  public get size(): number {
    return this.map.size;
  }
}

// ---------------------------------------------------------------------------
// Strict Content-Length JSON-RPC 2.0 Framing (Fail-Closed)
// ---------------------------------------------------------------------------

const MAX_FRAME_BYTES = 16 * 1024 * 1024; // 16 MiB hard bound

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export function encodeJsonRpcMessage(payload: object): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii");
  return Buffer.concat([header, body]);
}

export class JsonRpcFramingParser {
  private buffer: Buffer = Buffer.alloc(0);
  private readonly onMessage: (msg: unknown) => void;
  private readonly onError: (code: number, message: string) => void;
  private poisoned = false;

  constructor(
    onMessage: (msg: unknown) => void,
    onError: (code: number, message: string) => void,
  ) {
    this.onMessage = onMessage;
    this.onError = onError;
  }

  public push(chunk: Buffer): void {
    if (this.poisoned) return;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (!this.poisoned && this.buffer.length > 0) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        // Fail closed if raw JSON or garbage arrives without Content-Length headers
        const lfEnd = this.buffer.indexOf("\n");
        const firstLine = (lfEnd >= 0 ? this.buffer.subarray(0, lfEnd) : this.buffer).toString("utf8");
        if (
          this.buffer.length > 8192 ||
          (lfEnd >= 0 && !firstLine.includes(":")) ||
          firstLine.trimStart().startsWith("{") ||
          firstLine.trimStart().startsWith("[")
        ) {
          this.poisoned = true;
          this.buffer = Buffer.alloc(0);
          this.onError(-32700, "Malformed LSP framing: missing Content-Length header");
        }
        return;
      }

      const headerBlock = this.buffer.subarray(0, headerEnd).toString("ascii");
      const headerLines = headerBlock.split("\r\n");
      let contentLength: number | null = null;
      let badHeader = false;

      for (const line of headerLines) {
        const colonIdx = line.indexOf(":");
        if (colonIdx <= 0) {
          badHeader = true;
          break;
        }
        const name = line.slice(0, colonIdx).trim().toLowerCase();
        const value = line.slice(colonIdx + 1).trim();
        if (name === "content-length") {
          if (!/^\d+$/.test(value)) {
            badHeader = true;
            break;
          }
          contentLength = Number.parseInt(value, 10);
        }
      }

      if (badHeader || contentLength === null || contentLength < 0 || contentLength > MAX_FRAME_BYTES) {
        this.poisoned = true;
        this.buffer = Buffer.alloc(0);
        this.onError(
          -32700,
          "Malformed LSP framing: missing, invalid, or oversized Content-Length header",
        );
        return;
      }

      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;
      if (this.buffer.length < bodyEnd) {
        return; // wait for remaining bytes of this frame
      }

      const bodyBytes = this.buffer.subarray(bodyStart, bodyEnd);
      this.buffer = this.buffer.subarray(bodyEnd);

      let parsed: unknown;
      try {
        parsed = JSON.parse(bodyBytes.toString("utf8"));
      } catch (err) {
        this.onError(-32700, `JSON parse error: ${(err as Error).message}`);
        continue;
      }

      this.onMessage(parsed);
    }
  }
}

// ---------------------------------------------------------------------------
// Incremental Document Edit Application
// ---------------------------------------------------------------------------

export interface TextDocumentContentChangeEvent {
  range?: LspRange;
  rangeLength?: number;
  text: string;
}

export function applyContentChanges(
  source: string,
  changes: TextDocumentContentChangeEvent[],
): string {
  let current = source;
  for (const change of changes) {
    if (!change.range) {
      current = change.text;
    } else {
      const doc = buildTextDocument(current);
      const startOff = positionToOffset(doc, change.range.start);
      const endOff = positionToOffset(doc, change.range.end);
      const safeStart = Math.min(startOff, endOff);
      const safeEnd = Math.max(startOff, endOff);
      current = `${current.slice(0, safeStart)}${change.text}${current.slice(safeEnd)}`;
    }
  }
  return current;
}

// ---------------------------------------------------------------------------
// Resident LSP Server State Machine
// ---------------------------------------------------------------------------

export interface KotobaLspServerOptions {
  send: (message: JsonRpcResponse | JsonRpcNotification) => void;
  onExit?: (code: number) => void;
  amuBinary?: NativeAmuBinaryInfo | null;
  sourcePaths?: string[];
  amuRunOnChange?: boolean;
  cacheMaxEntries?: number;
}

interface OpenDocumentState {
  uri: string;
  version: number;
  text: string;
  analysis: DocumentAnalysis;
}

export class KotobaLspServer {
  private readonly send: (message: JsonRpcResponse | JsonRpcNotification) => void;
  private readonly onExit: (code: number) => void;
  private readonly amuBinary: NativeAmuBinaryInfo | null;
  private readonly sourcePaths: string[];
  private readonly amuRunOnChange: boolean;
  public readonly cache: DiagnosticCache;
  public readonly workspace: WorkspaceIndex;
  private readonly documents = new Map<string, OpenDocumentState>();
  private initialized = false;
  private shutdownRequested = false;

  constructor(options: KotobaLspServerOptions) {
    this.send = options.send;
    this.onExit = options.onExit ?? ((code) => process.exit(code));
    this.amuBinary = options.amuBinary ?? null;
    this.sourcePaths = options.sourcePaths ?? [];
    this.amuRunOnChange = options.amuRunOnChange ?? false;
    this.cache = new DiagnosticCache(options.cacheMaxEntries ?? 512);
    this.workspace = new WorkspaceIndex();
    for (const sp of this.sourcePaths) {
      this.workspace.indexDirectory(sp);
    }
  }

  public analyzeWithCache(text: string, runAmu: boolean): DocumentAnalysis {
    const amuKey = runAmu && this.amuBinary ? `${this.amuBinary.sha256}:${this.sourcePaths.join("|")}` : "static";
    const cacheKey = createHash("sha256").update(`${amuKey}\0${text}`).digest("hex");
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const analysis = analyzeKotobaSource(text);
    if (runAmu && this.amuBinary && !analysis.hasDelimiterErrors) {
      const amuDiags = runNativeAmuCheck(this.amuBinary, text, analysis.doc, this.sourcePaths);
      if (amuDiags.length > 0) {
        analysis.diagnostics.push(...amuDiags);
        analysis.diagnostics.sort((a, b) => {
          if (a.severity !== b.severity) return a.severity - b.severity;
          if (a.range.start.line !== b.range.start.line) return a.range.start.line - b.range.start.line;
          return a.range.start.character - b.range.start.character;
        });
      }
    }

    this.cache.set(cacheKey, analysis);
    return analysis;
  }

  private publishDiagnostics(uri: string, version: number | undefined, diagnostics: LspDiagnostic[]): void {
    this.send({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: {
        uri,
        ...(version !== undefined ? { version } : {}),
        diagnostics,
      },
    });
  }

  public handleRawMessage(raw: unknown): void {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      this.send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC request object" },
      });
      return;
    }

    const msg = raw as Record<string, unknown>;
    const id =
      typeof msg.id === "string" || typeof msg.id === "number" || msg.id === null
        ? (msg.id as string | number | null)
        : undefined;

    if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      this.send({
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32600, message: "Invalid Request: jsonrpc must be '2.0' and method must be a string" },
      });
      return;
    }

    const method = msg.method;
    const params = (msg.params ?? {}) as Record<string, unknown>;

    if (method === "exit") {
      this.onExit(this.shutdownRequested ? 0 : 1);
      return;
    }

    if (this.shutdownRequested) {
      if (id !== undefined) {
        this.send({
          jsonrpc: "2.0",
          id,
          error: { code: -32600, message: "Server is shutting down; only 'exit' is accepted" },
        });
      }
      return;
    }

    if (method === "initialize") {
      this.initialized = true;
      // Index workspace roots from initialize params if provided
      const rootUri = typeof params.rootUri === "string" ? params.rootUri : null;
      if (rootUri && rootUri.startsWith("file://")) {
        try {
          this.workspace.indexDirectory(fileURLToPath(rootUri));
        } catch {
          // Ignore invalid rootUri
        }
      }
      const folders = params.workspaceFolders as Array<{ uri?: string }> | undefined;
      if (Array.isArray(folders)) {
        for (const folder of folders) {
          if (typeof folder?.uri === "string" && folder.uri.startsWith("file://")) {
            try {
              this.workspace.indexDirectory(fileURLToPath(folder.uri));
            } catch {
              // Ignore invalid folder uri
            }
          }
        }
      }
      if (id !== undefined) {
        this.send({
          jsonrpc: "2.0",
          id,
          result: {
            capabilities: {
              positionEncoding: "utf-16",
              textDocumentSync: {
                openClose: true,
                change: 2, // TextDocumentSyncKind.Incremental
                save: { includeText: true },
              },
              hoverProvider: true,
              documentSymbolProvider: true,
              workspaceSymbolProvider: true,
              definitionProvider: true,
              referencesProvider: true,
              completionProvider: {
                triggerCharacters: ["/", ":", "("],
                resolveProvider: false,
              },
              signatureHelpProvider: {
                triggerCharacters: [" ", "("],
              },
              renameProvider: {
                prepareProvider: true,
              },
              codeActionProvider: {
                codeActionKinds: ["quickfix"],
              },
              documentFormattingProvider: true,
              inlayHintProvider: true,
              diagnosticProvider: {
                identifier: "kotoba-lsp",
                interFileDependencies: false,
                workspaceDiagnostics: false,
              },
              semanticTokensProvider: {
                legend: {
                  tokenTypes: [...SEMANTIC_TOKEN_TYPES],
                  tokenModifiers: [...SEMANTIC_TOKEN_MODIFIERS],
                },
                full: true,
                range: false,
              },
              experimental: {
                kotoba: {
                  version: "2.3",
                  macroExpansionProvider: true,
                  sonzaiHoverProvider: true,
                  typeHoverProvider: true,
                  hostDiagnosticCatalog: loadHostCatalog()
                    ? { amuRevision: HOST_CATALOG_AMU.revision, codes: loadHostCatalog()!.diagnostics.length, heads: loadHostCatalog()!.heads.length }
                    : null,
                  lintRules: Object.keys(KTB_LINT_RULE_CATALOG),
                  workspaceExtensions: [".kotoba", ".cljk"],
                  vsixPackaging: true,
                },
              },
            },
            serverInfo: {
              name: "kotoba-lsp-server",
              version: "0.2.3",
            },
          },
        });
      }
      return;
    }

    if (method === "initialized") {
      return;
    }

    if (method === "shutdown") {
      this.shutdownRequested = true;
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result: null });
      }
      return;
    }

    if (!this.initialized) {
      if (id !== undefined) {
        this.send({
          jsonrpc: "2.0",
          id,
          error: { code: -32002, message: "ServerNotInitialized: send 'initialize' first" },
        });
      }
      return;
    }

    // Notifications
    if (method === "textDocument/didOpen") {
      const td = params.textDocument as { uri?: string; version?: number; text?: string } | undefined;
      if (!td?.uri || typeof td.text !== "string") return;
      const version = typeof td.version === "number" ? td.version : 0;
      const analysis = this.analyzeWithCache(td.text, this.amuRunOnChange);
      this.documents.set(td.uri, { uri: td.uri, version, text: td.text, analysis });
      this.workspace.upsertDocument(td.uri, td.text, analysis, true);
      this.publishDiagnostics(td.uri, version, analysis.diagnostics);
      return;
    }

    if (method === "textDocument/didChange") {
      const td = params.textDocument as { uri?: string; version?: number } | undefined;
      const changes = params.contentChanges as TextDocumentContentChangeEvent[] | undefined;
      if (!td?.uri || !Array.isArray(changes)) return;
      const prev = this.documents.get(td.uri);
      const baseText = prev ? prev.text : "";
      const nextText = applyContentChanges(baseText, changes);
      const version = typeof td.version === "number" ? td.version : (prev?.version ?? 0) + 1;
      const analysis = this.analyzeWithCache(nextText, this.amuRunOnChange);
      this.documents.set(td.uri, { uri: td.uri, version, text: nextText, analysis });
      this.workspace.upsertDocument(td.uri, nextText, analysis, true);
      this.publishDiagnostics(td.uri, version, analysis.diagnostics);
      return;
    }

    if (method === "textDocument/didSave") {
      const td = params.textDocument as { uri?: string } | undefined;
      if (!td?.uri) return;
      const prev = this.documents.get(td.uri);
      const text = typeof params.text === "string" ? params.text : prev?.text;
      if (text === undefined) return;
      const version = prev?.version ?? 0;
      const analysis = this.analyzeWithCache(text, Boolean(this.amuBinary));
      this.documents.set(td.uri, { uri: td.uri, version, text, analysis });
      this.workspace.upsertDocument(td.uri, text, analysis, true);
      this.publishDiagnostics(td.uri, version, analysis.diagnostics);
      return;
    }

    if (method === "textDocument/didClose") {
      const td = params.textDocument as { uri?: string } | undefined;
      if (!td?.uri) return;
      this.documents.delete(td.uri);
      this.workspace.closeDocument(td.uri);
      this.publishDiagnostics(td.uri, undefined, []);
      return;
    }

    // Requests
    if (method === "workspace/symbol") {
      const query = typeof params.query === "string" ? params.query : "";
      const result = this.workspace.searchWorkspaceSymbols(query);
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/hover") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result = docState && td?.uri && pos ? computeHover(docState.analysis, pos, td.uri, this.workspace) : null;
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/documentSymbol") {
      const td = params.textDocument as { uri?: string } | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result = docState ? docState.analysis.documentSymbols : [];
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/definition") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && pos ? computeDefinition(td.uri, docState.analysis, pos, this.workspace) : null;
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/references") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const ctx = params.context as { includeDeclaration?: boolean } | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const includeDeclaration = ctx?.includeDeclaration ?? true;
      const result =
        docState && td?.uri && pos
          ? computeReferences(td.uri, docState.analysis, pos, includeDeclaration, this.workspace)
          : [];
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/completion") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && pos ? computeCompletion(td.uri, docState.analysis, pos, this.workspace) : [];
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/signatureHelp") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && pos ? computeSignatureHelp(td.uri, docState.analysis, pos, this.workspace) : null;
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/prepareRename") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && pos ? computePrepareRename(td.uri, docState.analysis, pos, this.workspace) : null;
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/rename") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const newName = typeof params.newName === "string" ? params.newName : "";
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      if (!docState || !td?.uri || !pos) {
        if (id !== undefined) {
          this.send({ jsonrpc: "2.0", id, result: null });
        }
        return;
      }
      const outcome = computeRename(td.uri, docState.analysis, pos, newName, this.workspace);
      if (id !== undefined) {
        if (outcome.ok) {
          this.send({ jsonrpc: "2.0", id, result: outcome.edit });
        } else {
          this.send({ jsonrpc: "2.0", id, error: { code: -32602, message: outcome.message } });
        }
      }
      return;
    }

    if (method === "textDocument/codeAction") {
      const td = params.textDocument as { uri?: string } | undefined;
      const range = params.range as LspRange | undefined;
      const ctx = params.context as { diagnostics?: LspDiagnostic[] } | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && range
          ? computeCodeActions(td.uri, docState.analysis, range, ctx?.diagnostics)
          : [];
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/inlayHint") {
      const td = params.textDocument as { uri?: string } | undefined;
      const range = params.range as LspRange | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result =
        docState && td?.uri && range
          ? computeInlayHints(td.uri, docState.analysis, range, this.workspace)
          : [];
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/diagnostic") {
      const td = params.textDocument as { uri?: string } | undefined;
      const previousResultId = typeof params.previousResultId === "string" ? params.previousResultId : undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const wsEntry = !docState && td?.uri ? this.workspace.getEntry(td.uri) : undefined;
      const analysis = docState?.analysis ?? wsEntry?.analysis;
      const version = docState?.version ?? 0;
      const result: LspDocumentDiagnosticReport = analysis
        ? computePullDiagnostics(analysis, version, previousResultId)
        : { kind: "full", resultId: "missing", items: [] };
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/semanticTokens/full") {
      const td = params.textDocument as { uri?: string } | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const wsEntry = !docState && td?.uri ? this.workspace.getEntry(td.uri) : undefined;
      const analysis = docState?.analysis ?? wsEntry?.analysis;
      const result: LspSemanticTokens = analysis
        ? computeSemanticTokens(analysis)
        : { resultId: "missing", data: [] };
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result });
      }
      return;
    }

    if (method === "textDocument/formatting") {
      const td = params.textDocument as { uri?: string } | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      let edits: LspTextEdit[] = [];
      if (docState && !docState.analysis.hasDelimiterErrors) {
        const formatted = formatKotobaSource(docState.text, docState.analysis);
        if (formatted !== docState.text) {
          const endPos = docState.text.endsWith("\n")
            ? { line: docState.analysis.doc.lineCount, character: 0 }
            : offsetToPosition(docState.analysis.doc, docState.text.length);
          edits = [
            {
              range: { start: { line: 0, character: 0 }, end: endPos },
              newText: formatted,
            },
          ];
        }
      }
      if (id !== undefined) {
        this.send({ jsonrpc: "2.0", id, result: edits });
      }
      return;
    }

    if (method === "kotoba/hostDiagnosticCatalog") {
      // Custom request (KOTOBA-988): the amu diagnostic catalog at the pinned revision, or one code.
      const catalog = loadHostCatalog();
      const code = typeof params.code === "string" ? params.code : undefined;
      if (id !== undefined) {
        if (!catalog) {
          this.send({ jsonrpc: "2.0", id, error: { code: -32603, message: "host diagnostic catalog is missing or malformed" } });
        } else {
          const diagnostics = code ? catalog.diagnostics.filter((d) => d.code === code) : catalog.diagnostics;
          this.send({ jsonrpc: "2.0", id, result: { schema: catalog.schema, amu: catalog.amu, diagnostics } });
        }
      }
      return;
    }

    if (method === "kotoba/expandMacro") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const rawMaxDepth = params.maxDepth;
      if (
        !td?.uri ||
        !pos ||
        typeof pos.line !== "number" ||
        typeof pos.character !== "number"
      ) {
        if (id !== undefined) {
          this.send({
            jsonrpc: "2.0",
            id,
            error: {
              code: -32602,
              message: "Invalid params: 'textDocument.uri' and numeric 'position' are required",
            },
          });
        }
        return;
      }
      const docState = this.documents.get(td.uri);
      if (!docState) {
        if (id !== undefined) {
          this.send({ jsonrpc: "2.0", id, result: null });
        }
        return;
      }
      if (
        rawMaxDepth !== undefined &&
        (typeof rawMaxDepth !== "number" ||
          !Number.isInteger(rawMaxDepth) ||
          rawMaxDepth < 1 ||
          rawMaxDepth > MAX_MACRO_EXPANSION_DEPTH)
      ) {
        if (id !== undefined) {
          this.send({
            jsonrpc: "2.0",
            id,
            error: {
              code: -32602,
              message: `Invalid params: 'maxDepth' must be an integer between 1 and ${MAX_MACRO_EXPANSION_DEPTH}`,
            },
          });
        }
        return;
      }
      try {
        const result = computeExpandMacro(docState.analysis, pos, {
          maxDepth: rawMaxDepth as number | undefined,
          workspace: this.workspace,
        });
        if (id !== undefined) {
          this.send({ jsonrpc: "2.0", id, result });
        }
      } catch (err) {
        if (id !== undefined) {
          if (err instanceof MacroExpansionError) {
            this.send({
              jsonrpc: "2.0",
              id,
              error: {
                code: err.code === "E_INVALID_MAX_DEPTH" ? -32602 : -32003,
                message: `${err.code}: ${err.message}`,
              },
            });
          } else {
            this.send({
              jsonrpc: "2.0",
              id,
              error: { code: -32603, message: (err as Error).message },
            });
          }
        }
      }
      return;
    }

    // Ignore unknown $/... notifications per LSP spec
    if (method.startsWith("$/") && id === undefined) {
      return;
    }

    if (id !== undefined) {
      this.send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// CLI Arguments & Stdio Entrypoint
// ---------------------------------------------------------------------------

export interface LspCliArgs {
  amuBin?: string;
  noAmuAuto: boolean;
  amuOnChange: boolean;
  sourcePaths: string[];
  packVsix?: string;
  verifyVsix?: string;
  json: boolean;
  help: boolean;
}

export function parseLspCliArgs(argv: string[]): LspCliArgs {
  const result: LspCliArgs = {
    noAmuAuto: false,
    amuOnChange: false,
    sourcePaths: [],
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--json") {
      result.json = true;
    } else if (arg === "--pack-vsix") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) {
        throw new Error("--pack-vsix requires an output .vsix path");
      }
      result.packVsix = val;
    } else if (arg.startsWith("--pack-vsix=")) {
      result.packVsix = arg.slice("--pack-vsix=".length);
    } else if (arg === "--verify-vsix") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) {
        throw new Error("--verify-vsix requires a .vsix file path");
      }
      result.verifyVsix = val;
    } else if (arg.startsWith("--verify-vsix=")) {
      result.verifyVsix = arg.slice("--verify-vsix=".length);
    } else if (arg === "--amu-bin") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) {
        throw new Error("--amu-bin requires a native Amu executable path");
      }
      result.amuBin = val;
    } else if (arg.startsWith("--amu-bin=")) {
      result.amuBin = arg.slice("--amu-bin=".length);
    } else if (arg === "--no-amu-auto") {
      result.noAmuAuto = true;
    } else if (arg === "--amu-on-change") {
      result.amuOnChange = true;
    } else if (arg === "--source-path") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) {
        throw new Error("--source-path requires a directory path");
      }
      result.sourcePaths.push(val);
    } else if (arg.startsWith("--source-path=")) {
      result.sourcePaths.push(arg.slice("--source-path=".length));
    } else if (
      arg === "--kbb" ||
      arg === "--jvm" ||
      arg === "--backend" ||
      arg.startsWith("--backend=") ||
      arg === "--allow-kbb-fallback"
    ) {
      throw new Error(
        `E_LEGACY_FALLBACK_REFUSED: flag '${arg}' is refused (resident Kotoba LSP never falls back to KBB/JVM)`,
      );
    } else {
      throw new Error(`Unknown flag '${arg}'`);
    }
  }
  if (result.packVsix && result.verifyVsix) {
    throw new Error("--pack-vsix and --verify-vsix are mutually exclusive");
  }
  return result;
}

export function startStdioServer(argv: string[] = process.argv.slice(2)): void {
  let cli: LspCliArgs;
  try {
    cli = parseLspCliArgs(argv);
  } catch (err) {
    process.stderr.write(`kotoba-lsp-server: ${(err as Error).message}\n`);
    process.exit(2);
  }

  if (cli.help) {
    process.stdout.write(
      [
        "kotoba-lsp-server v0.2.3 (Resident Incremental Kotoba LSP v2.3, stdio JSON-RPC 2.0)",
        "",
        "Usage:",
        "  node tools/kotoba-lsp-server.mts [--amu-bin <path>] [--source-path <dir>...] [--amu-on-change] [--no-amu-auto]",
        "  node tools/kotoba-lsp-server.mts --pack-vsix <out.vsix> [--json]",
        "  node tools/kotoba-lsp-server.mts --verify-vsix <file.vsix> [--json]",
        "",
        "Security posture:",
        "  Fail-closed JSON-RPC 2.0 Content-Length framing; zero KBB/JVM fallback; zero Hermes.",
        "  Explicit --amu-bin paths are strictly verified as native Mach-O/ELF binaries.",
        "",
      ].join("\n"),
    );
    process.exit(0);
  }

  if (cli.packVsix) {
    try {
      const res = packDeterministicVsix(cli.packVsix);
      if (cli.json) {
        process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        process.stdout.write(
          `kotoba-lsp-server: packed ${res.outputPath} (${res.bytes} bytes, sha256=${res.sha256})\n`,
        );
      }
      process.exit(0);
    } catch (err) {
      const code = err instanceof VsixVerificationError ? err.code : "E_VSIX_PACK_FAILED";
      const message = (err as Error).message;
      if (cli.json) {
        process.stdout.write(`${JSON.stringify({ ok: false, command: "pack-vsix", code, message }, null, 2)}\n`);
      } else {
        process.stderr.write(`kotoba-lsp-server: ${code}: ${message}\n`);
      }
      process.exit(1);
    }
  }

  if (cli.verifyVsix) {
    const res = verifyDeterministicVsix(cli.verifyVsix);
    if (cli.json) {
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else if (res.ok) {
      process.stdout.write(
        `kotoba-lsp-server: verified ${res.vsixPath} (version=${res.lspVersion}, entries=${res.entryCount}, sha256=${res.sha256})\n`,
      );
    } else {
      process.stderr.write(`kotoba-lsp-server: ${res.code}: ${res.message}\n`);
    }
    process.exit(res.ok ? 0 : 1);
  }

  let amuBinary: NativeAmuBinaryInfo | null = null;
  const explicitAmuBin = cli.amuBin ?? process.env.KOTOBA_AMU_BIN;
  if (explicitAmuBin) {
    const check = verifyNativeAmuBinary(explicitAmuBin);
    if (!check.ok) {
      process.stderr.write(`kotoba-lsp-server: ${check.code}: ${check.reason}\n`);
      process.exit(2);
    }
    amuBinary = check;
  } else if (!cli.noAmuAuto) {
    amuBinary = detectNativeAmuBinary(process.cwd());
  }

  const send = (message: JsonRpcResponse | JsonRpcNotification): void => {
    process.stdout.write(encodeJsonRpcMessage(message));
  };

  const server = new KotobaLspServer({
    send,
    amuBinary,
    sourcePaths: cli.sourcePaths,
    amuRunOnChange: cli.amuOnChange,
    onExit: (code) => process.exit(code),
  });

  const parser = new JsonRpcFramingParser(
    (msg) => server.handleRawMessage(msg),
    (code, message) => {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code, message },
      });
      // Fail closed on framing corruption so the transport cannot desync
      if (message.startsWith("Malformed LSP framing")) {
        process.stdin.pause();
        process.exitCode = 1;
      }
    },
  );

  process.stdin.on("data", (chunk: Buffer | string) => {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    parser.push(buf);
  });

  process.stdin.on("end", () => {
    process.exit(process.exitCode ?? 0);
  });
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
  startStdioServer(process.argv.slice(2));
}
