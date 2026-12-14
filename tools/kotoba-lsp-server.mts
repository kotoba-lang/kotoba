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
  mkdtempSync,
  openSync,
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
      diagnostics.push({
        range: makeRange(doc, charOff, endOff),
        severity: SEVERITY_RANK.error,
        code,
        source: "amu-native",
        message,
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

export interface SymbolDefinition {
  name: string;
  kind: "namespace" | "function" | "value" | "local";
  lspKind: number;
  signature: string;
  docString?: string;
  minArity?: number;
  maxArity?: number;
  returnType?: string;
  isPrivate: boolean;
  range: LspRange;
  selectionRange: LspRange;
  scopeStart: number;
  scopeEnd: number;
}

export interface DocumentAnalysis {
  sha256: string;
  doc: TextDocumentIndex;
  tokens: Token[];
  forms: SExprNode[];
  hasDelimiterErrors: boolean;
  diagnostics: LspDiagnostic[];
  symbols: SymbolDefinition[];
  documentSymbols: LspDocumentSymbol[];
  declaredCapabilities: Set<string>;
}

const SYMBOL_KIND_NAMESPACE = 3;
const SYMBOL_KIND_FUNCTION = 12;
const SYMBOL_KIND_VARIABLE = 13;
const SYMBOL_KIND_CONSTANT = 14;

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

function atomSymbol(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "symbol") return null;
  return node.token.text;
}

function atomKeyword(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "keyword") return null;
  return node.token.text;
}

function atomString(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "atom" || node.token.kind !== "string") return null;
  const raw = node.token.text;
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return raw;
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
        const nextKw = atomKeyword(items[i + 1]);
        if (nextKw) {
          typeAnnotation = nextKw;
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

export function analyzeKotobaSource(source: string): DocumentAnalysis {
  const sha256 = createHash("sha256").update(source).digest("hex");
  const doc = buildTextDocument(source);
  const { tokens, diagnostics: tokDiags } = tokenizeKotoba(source, doc);
  const { forms, diagnostics: parseDiags, hasDelimiterErrors } = parseKotobaTokens(tokens, doc);

  const diagnostics: LspDiagnostic[] = [...tokDiags, ...parseDiags];
  const symbols: SymbolDefinition[] = [];
  const documentSymbols: LspDocumentSymbol[] = [];
  const declaredCapabilities = extractDeclaredCapabilities(forms);

  // Pass 1: collect top-level definitions (ns, defn, defn-, def, def-)
  const topLevelFunctions = new Map<string, SymbolDefinition>();

  for (const form of forms) {
    if (form.kind !== "list" || form.items.length === 0) continue;
    const head = atomSymbol(form.items[0]);
    if (!head) continue;

    if (head === "ns") {
      if (form.items.length < 2 || !atomSymbol(form.items[1])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-001",
          source: "kotoba-lsp",
          message: "'ns' requires a namespace symbol as its first argument",
        });
        continue;
      }
      const nsNode = form.items[1];
      const nsName = atomSymbol(nsNode)!;
      const docStr = form.items.length >= 3 ? atomString(form.items[2]) ?? undefined : undefined;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nsNode.start, nsNode.end);
      const sym: SymbolDefinition = {
        name: nsName,
        kind: "namespace",
        lspKind: SYMBOL_KIND_NAMESPACE,
        signature: `(ns ${nsName})`,
        docString: docStr,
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
    } else if (head === "defn" || head === "defn-") {
      const isPrivate = head === "defn-";
      if (form.items.length < 2 || !atomSymbol(form.items[1])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-002",
          source: "kotoba-lsp",
          message: `'${head}' requires a function name symbol, parameter vector, and body`,
        });
        continue;
      }
      const nameNode = form.items[1];
      const fnName = atomSymbol(nameNode)!;
      let idx = 2;
      let docStr: string | undefined;
      if (idx < form.items.length && atomString(form.items[idx]) !== null) {
        docStr = atomString(form.items[idx])!;
        idx++;
      }
      if (idx < form.items.length && form.items[idx].kind === "map") {
        idx++; // optional attr map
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
      if (idx < form.items.length && atomKeyword(form.items[idx]) !== null && idx + 1 < form.items.length) {
        returnType = atomKeyword(form.items[idx])!;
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
      const retPart = returnType ? ` ${returnType}` : "";
      const signature = `(${head} ${fnName} ${parsedParams.signaturePart}${retPart})`;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      const fnSym: SymbolDefinition = {
        name: fnName,
        kind: "function",
        lspKind: SYMBOL_KIND_FUNCTION,
        signature,
        docString: docStr,
        minArity: parsedParams.minArity,
        maxArity: parsedParams.maxArity,
        returnType,
        isPrivate,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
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
        symbols.push({
          name: p.name,
          kind: "local",
          lspKind: SYMBOL_KIND_VARIABLE,
          signature: p.type ? `param ${p.name} ${p.type}` : `param ${p.name}`,
          isPrivate: true,
          range: makeRange(doc, p.node.start, p.node.end),
          selectionRange: makeRange(doc, p.node.start, p.node.end),
          scopeStart: form.start,
          scopeEnd: form.end,
        });
      }
    } else if (head === "def" || head === "def-") {
      const isPrivate = head === "def-";
      if (form.items.length < 3 || form.items.length > 4 || !atomSymbol(form.items[1])) {
        diagnostics.push({
          range: makeRange(doc, form.start, form.end),
          severity: SEVERITY_RANK.error,
          code: "KOTOBA-ARITY-003",
          source: "kotoba-lsp",
          message: `'${head}' requires a symbol name and value expression (optional docstring)`,
        });
        continue;
      }
      const nameNode = form.items[1];
      const defName = atomSymbol(nameNode)!;
      const docStr = form.items.length === 4 ? atomString(form.items[2]) ?? undefined : undefined;
      const fullRange = makeRange(doc, form.start, form.end);
      const selRange = makeRange(doc, nameNode.start, nameNode.end);
      const sym: SymbolDefinition = {
        name: defName,
        kind: "value",
        lspKind: SYMBOL_KIND_CONSTANT,
        signature: `(${head} ${defName})`,
        docString: docStr,
        isPrivate,
        range: fullRange,
        selectionRange: selRange,
        scopeStart: 0,
        scopeEnd: source.length,
      };
      symbols.push(sym);
      documentSymbols.push({
        name: defName,
        detail: isPrivate ? "private value" : "value",
        kind: SYMBOL_KIND_CONSTANT,
        range: fullRange,
        selectionRange: selRange,
      });
    }
  }

  // Pass 2: walk all expressions for special-form arity, local function call arity,
  // local bindings, and ambient capability enforcement
  const walk = (node: SExprNode, lexicalLocals: Set<string>, isQuoted: boolean): void => {
    if (node.kind === "reader") {
      const nextQuoted = isQuoted || node.prefix.text === "'" || node.prefix.text === "`";
      if (node.prefix.text === "#_") return; // discard reader macro
      if (node.target) walk(node.target, lexicalLocals, nextQuoted);
      return;
    }

    if (node.kind === "vector" || node.kind === "map" || node.kind === "set" || node.kind === "cond") {
      for (const item of node.items) {
        walk(item, lexicalLocals, isQuoted);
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

    if (head === "ns") {
      // Do not treat ns clauses as runtime calls
      return;
    }

    if (head === "defn" || head === "defn-") {
      let idx = 2;
      if (idx < node.items.length && atomString(node.items[idx]) !== null) idx++;
      if (idx < node.items.length && node.items[idx].kind === "map") idx++;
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
        walk(node.items[i], nextLocals, false);
      }
      return;
    }

    if (head === "def" || head === "def-") {
      const valIdx = node.items.length === 4 ? 3 : 2;
      if (valIdx < node.items.length) {
        walk(node.items[valIdx], lexicalLocals, false);
      }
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
      for (const a of args) walk(a, lexicalLocals, false);
      return;
    }

    if (head === "let" || head === "loop") {
      const nextLocals = new Set(lexicalLocals);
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
          walk(bindings[b + 1], nextLocals, false);
          const bindName = atomSymbol(bindings[b]);
          if (bindName) {
            nextLocals.add(bindName);
            symbols.push({
              name: bindName,
              kind: "local",
              lspKind: SYMBOL_KIND_VARIABLE,
              signature: `${head} binding ${bindName}`,
              isPrivate: true,
              range: makeRange(doc, bindings[b].start, bindings[b].end),
              selectionRange: makeRange(doc, bindings[b].start, bindings[b].end),
              scopeStart: node.start,
              scopeEnd: node.end,
            });
          }
        }
      }
      for (let i = 1; i < args.length; i++) {
        walk(args[i], nextLocals, false);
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
      for (const a of args) walk(a, lexicalLocals, false);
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
          nextLocals.add(p.name);
          symbols.push({
            name: p.name,
            kind: "local",
            lspKind: SYMBOL_KIND_VARIABLE,
            signature: p.type ? `param ${p.name} ${p.type}` : `param ${p.name}`,
            isPrivate: true,
            range: makeRange(doc, p.node.start, p.node.end),
            selectionRange: makeRange(doc, p.node.start, p.node.end),
            scopeStart: node.start,
            scopeEnd: node.end,
          });
        }
        idx++;
        for (let i = idx; i < node.items.length; i++) {
          walk(node.items[i], nextLocals, false);
        }
      }
      return;
    }

    if (head) {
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

    for (const item of node.items) {
      walk(item, lexicalLocals, false);
    }
  };

  for (const form of forms) {
    walk(form, new Set(), false);
  }

  // Sort diagnostics by severity rank then position (matching lib/kotoba.lsp diagnostics-by-severity)
  diagnostics.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity - b.severity;
    if (a.range.start.line !== b.range.start.line) return a.range.start.line - b.range.start.line;
    return a.range.start.character - b.range.start.character;
  });

  return {
    sha256,
    doc,
    tokens,
    forms,
    hasDelimiterErrors,
    diagnostics,
    symbols,
    documentSymbols,
    declaredCapabilities,
  };
}

// ---------------------------------------------------------------------------
// Hover, Definition, and Formatting providers
// ---------------------------------------------------------------------------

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
  if (!tok || tok.kind !== "symbol") return null;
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

export function computeHover(analysis: DocumentAnalysis, pos: LspPosition): LspHover | null {
  const tok = tokenAtPosition(analysis, pos);
  if (!tok) return null;

  const range = makeRange(analysis.doc, tok.start, tok.end);

  if (tok.kind === "keyword") {
    const capName = tok.text.slice(1);
    const granted = analysis.declaredCapabilities.has(capName);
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

  const resolved = resolveSymbolAtPosition(analysis, pos);
  if (resolved?.definition) {
    const def = resolved.definition;
    const parts = [`\`\`\`kotoba\n${def.signature}\n\`\`\``];
    if (def.docString) {
      parts.push(def.docString);
    }
    if (def.kind === "function" && def.minArity !== undefined && def.maxArity !== undefined) {
      parts.push(
        `Arity: \`${formatArity(def.minArity, def.maxArity)}\` | Defined at line ${def.selectionRange.start.line + 1}`,
      );
    } else {
      parts.push(`Defined at line ${def.selectionRange.start.line + 1}`);
    }
    return {
      contents: { kind: "markdown", value: parts.join("\n\n") },
      range,
    };
  }

  if (tok.text in BUILTIN_DOCS) {
    const info = BUILTIN_DOCS[tok.text];
    return {
      contents: {
        kind: "markdown",
        value: `\`\`\`kotoba\n${info.signature}\n\`\`\`\n\n${info.description}`,
      },
      range,
    };
  }

  return null;
}

export function computeDefinition(
  uri: string,
  analysis: DocumentAnalysis,
  pos: LspPosition,
): LspLocation | null {
  const resolved = resolveSymbolAtPosition(analysis, pos);
  if (!resolved?.definition) return null;
  return {
    uri,
    range: resolved.definition.selectionRange,
  };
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
              definitionProvider: true,
              documentFormattingProvider: true,
            },
            serverInfo: {
              name: "kotoba-lsp-server",
              version: "0.1.0",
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
      this.publishDiagnostics(td.uri, version, analysis.diagnostics);
      return;
    }

    if (method === "textDocument/didClose") {
      const td = params.textDocument as { uri?: string } | undefined;
      if (!td?.uri) return;
      this.documents.delete(td.uri);
      this.publishDiagnostics(td.uri, undefined, []);
      return;
    }

    // Requests
    if (method === "textDocument/hover") {
      const td = params.textDocument as { uri?: string } | undefined;
      const pos = params.position as LspPosition | undefined;
      const docState = td?.uri ? this.documents.get(td.uri) : undefined;
      const result = docState && pos ? computeHover(docState.analysis, pos) : null;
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
      const result = docState && td?.uri && pos ? computeDefinition(td.uri, docState.analysis, pos) : null;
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
  help: boolean;
}

export function parseLspCliArgs(argv: string[]): LspCliArgs {
  const result: LspCliArgs = {
    noAmuAuto: false,
    amuOnChange: false,
    sourcePaths: [],
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      result.help = true;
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
        "kotoba-lsp-server (Resident Incremental Kotoba LSP, stdio JSON-RPC 2.0)",
        "",
        "Usage:",
        "  node tools/kotoba-lsp-server.mts [--amu-bin <path>] [--source-path <dir>...] [--amu-on-change] [--no-amu-auto]",
        "",
        "Security posture:",
        "  Fail-closed JSON-RPC 2.0 Content-Length framing; zero KBB/JVM fallback.",
        "  Explicit --amu-bin paths are strictly verified as native Mach-O/ELF binaries.",
        "",
      ].join("\n"),
    );
    process.exit(0);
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
