#!/usr/bin/env node
/**
 * Kotoba Native Amu-First CLI Dispatcher (KOTOBA-988 / KOTOBA-989 / KOTOBA-1045)
 *
 * Commands: check, compile, run, lsp, doctor
 *
 * Security & Architecture Posture:
 * - Amu-first native execution only; strictly refuses legacy KBB/JVM/NBB/SCI fallbacks fail-closed.
 * - Strict flag and runtime-profile validation.
 * - Verifies native Mach-O/ELF executable magic before delegating to Amu (zero .sh/.mjs/JVM wrappers).
 * - Leaves legacy bin/kotoba untouched for existing CI boundaries.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  analyzeKotobaSource,
  buildTextDocument,
  computeCodeActions,
  detectNativeAmuBinary,
  formatKotobaSource,
  parseAmuCheckOutput,
  startStdioServer,
  verifyNativeAmuBinary,
  type LspDiagnostic,
  type LspRange,
  type NativeAmuBinaryInfo,
} from "./kotoba-lsp-server.mts";

export const CLI_DIAGNOSTICS_SCHEMA = "kotoba.native-cli.diagnostics.v1";

export interface StructuredCliDiagnostic {
  file: string;
  code: string;
  severity: number;
  severityName: "error" | "warning" | "information" | "hint";
  source: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  range: LspRange;
  message: string;
  quickFixes: string[];
}

export interface StructuredDiagnosticSummary {
  total: number;
  errors: number;
  warnings: number;
  info: number;
  hints: number;
}

function severityNameForRank(severity: number): "error" | "warning" | "information" | "hint" {
  if (severity === 1) return "error";
  if (severity === 2) return "warning";
  if (severity === 3) return "information";
  return "hint";
}

function toStructuredDiagnostic(
  file: string,
  diag: LspDiagnostic,
  quickFixes: string[] = [],
): StructuredCliDiagnostic {
  return {
    file,
    code: diag.code,
    severity: diag.severity,
    severityName: severityNameForRank(diag.severity),
    source: diag.source,
    line: diag.range.start.line + 1,
    character: diag.range.start.character + 1,
    endLine: diag.range.end.line + 1,
    endCharacter: diag.range.end.character + 1,
    range: diag.range,
    message: diag.message,
    quickFixes,
  };
}

function summarizeStructuredDiagnostics(diags: StructuredCliDiagnostic[]): StructuredDiagnosticSummary {
  let errors = 0;
  let warnings = 0;
  let info = 0;
  let hints = 0;
  for (const d of diags) {
    if (d.severity === 1) errors++;
    else if (d.severity === 2) warnings++;
    else if (d.severity === 3) info++;
    else hints++;
  }
  return { total: diags.length, errors, warnings, info, hints };
}

function parseAmuOutputToStructuredDiagnostics(
  filePath: string,
  source: string,
  combinedOutput: string,
  exitCode: number,
  fallbackCode: string,
): StructuredCliDiagnostic[] {
  const doc = buildTextDocument(source);
  const parsed = parseAmuCheckOutput(combinedOutput, doc);
  const out = parsed.map((d) => toStructuredDiagnostic(filePath, d, []));
  if (exitCode !== 0 && out.length === 0) {
    const trimmed = combinedOutput.trim();
    const firstLine = trimmed.split(/\r?\n/)[0] || `Amu exited with status ${exitCode}`;
    out.push({
      file: filePath,
      code: fallbackCode,
      severity: 1,
      severityName: "error",
      source: "amu-native",
      line: 1,
      character: 1,
      endLine: 1,
      endCharacter: 1,
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      message: firstLine,
      quickFixes: [],
    });
  }
  return out;
}

export type NativeCliCommand =
  | "check"
  | "compile"
  | "run"
  | "fmt"
  | "lint"
  | "test"
  | "pkg-verify"
  | "lsp"
  | "doctor"
  | "help";

export const ALLOWED_RUNTIME_PROFILES = new Set([
  "amu-program",
  "amu-program-fs35",
  "amu-program-metal",
  "amu-command",
  "amu-command-fs35",
  "amu-program-llm-v1",
  "amu-program-resident-v1",
]);

const FORBIDDEN_LEGACY_FLAGS = new Set([
  "--kbb",
  "--jvm",
  "--nbb",
  "--sci",
  "--clojure",
  "--clj",
  "--graal",
  "--fallback",
  "--legacy",
  "--allow-kbb-fallback",
  "--allow-jvm-fallback",
  "--backend",
  "-b",
]);

export interface ParsedNativeCliRequest {
  command: NativeCliCommand;
  target?: string;
  targets: string[];
  amuBin?: string;
  sourceLock?: string;
  sourcePaths: string[];
  runtimeProfile?: string;
  output?: string;
  receipt?: string;
  lockFile?: string;
  trustFile?: string;
  rootDir?: string;
  checkMode: boolean;
  writeMode: boolean;
  json: boolean;
  strict: boolean;
  staticOnly: boolean;
  noAmuAuto: boolean;
  amuOnChange: boolean;
  passthroughArgs: string[];
}

export class CliRefusalError extends Error {
  public readonly code: string;
  public readonly exitCode: number;

  constructor(code: string, message: string, exitCode: number = 2) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function checkForbiddenEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  const backend = (env.KOTOBA_BACKEND ?? "").trim().toLowerCase();
  if (backend && ["kbb", "jvm", "nbb", "sci", "clojure", "legacy"].includes(backend)) {
    throw new CliRefusalError(
      "E_LEGACY_FALLBACK_REFUSED",
      `Refused KOTOBA_BACKEND='${backend}': kotoba-native-cli enforces native Amu-only execution with zero KBB/JVM fallback`,
      2,
    );
  }
  if (env.KOTOBA_ALLOW_JVM_FALLBACK === "1" || env.KOTOBA_ALLOW_JVM_FALLBACK === "true") {
    throw new CliRefusalError(
      "E_LEGACY_FALLBACK_REFUSED",
      "Refused KOTOBA_ALLOW_JVM_FALLBACK: JVM fallback is permanently disabled",
      2,
    );
  }
  if (env.KOTOBA_ALLOW_KBB_FALLBACK === "1" || env.KOTOBA_ALLOW_KBB_FALLBACK === "true") {
    throw new CliRefusalError(
      "E_LEGACY_FALLBACK_REFUSED",
      "Refused KOTOBA_ALLOW_KBB_FALLBACK: KBB fallback is permanently disabled",
      2,
    );
  }
}

function assertNotLegacyFlag(arg: string): void {
  const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
  if (FORBIDDEN_LEGACY_FLAGS.has(flagName)) {
    throw new CliRefusalError(
      "E_LEGACY_FALLBACK_REFUSED",
      `Refused legacy fallback flag '${arg}': kotoba-native-cli never falls back to KBB/JVM/NBB/SCI`,
      2,
    );
  }
}

function readFlagValue(argv: string[], idx: number, flag: string): { value: string; nextIdx: number } {
  const arg = argv[idx];
  const eqIdx = arg.indexOf("=");
  if (eqIdx >= 0) {
    const val = arg.slice(eqIdx + 1);
    if (!val) {
      throw new CliRefusalError("E_MISSING_FLAG_VALUE", `Flag '${flag}' requires a non-empty value`, 2);
    }
    return { value: val, nextIdx: idx };
  }
  const next = argv[idx + 1];
  if (!next || next.startsWith("-")) {
    throw new CliRefusalError("E_MISSING_FLAG_VALUE", `Flag '${flag}' requires a value`, 2);
  }
  return { value: next, nextIdx: idx + 1 };
}

export function parseNativeCliArgs(argv: string[]): ParsedNativeCliRequest {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
    return {
      command: "help",
      targets: [],
      sourcePaths: [],
      checkMode: false,
      writeMode: false,
      json: false,
      strict: false,
      staticOnly: false,
      noAmuAuto: false,
      amuOnChange: false,
      passthroughArgs: [],
    };
  }

  assertNotLegacyFlag(argv[0]);

  const rawCmd = argv[0];
  if (!["check", "compile", "run", "fmt", "lint", "test", "pkg-verify", "lsp", "doctor"].includes(rawCmd)) {
    throw new CliRefusalError(
      "E_UNKNOWN_COMMAND",
      `Unknown command '${rawCmd}'. Supported commands: check, compile, run, fmt, lint, test, pkg-verify, lsp, doctor`,
      2,
    );
  }

  const command = rawCmd as NativeCliCommand;
  const req: ParsedNativeCliRequest = {
    command,
    targets: [],
    sourcePaths: [],
    checkMode: false,
    writeMode: false,
    json: false,
    strict: false,
    staticOnly: false,
    noAmuAuto: false,
    amuOnChange: false,
    passthroughArgs: [],
  };

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      if (command !== "run") {
        throw new CliRefusalError(
          "E_INVALID_FLAG",
          `Argument separator '--' is only supported for the 'run' command`,
          2,
        );
      }
      req.passthroughArgs = argv.slice(i + 1);
      break;
    }

    if (arg === "--help" || arg === "-h") {
      req.command = "help";
      return req;
    }

    assertNotLegacyFlag(arg);

    if (arg === "--amu-bin" || arg.startsWith("--amu-bin=")) {
      const { value, nextIdx } = readFlagValue(argv, i, "--amu-bin");
      req.amuBin = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--json") {
      if (command === "lsp") {
        throw new CliRefusalError("E_INVALID_FLAG", "Flag '--json' is not valid for 'lsp'", 2);
      }
      req.json = true;
      continue;
    }

    if (arg === "--source-path" || arg.startsWith("--source-path=")) {
      if (!["check", "compile", "run", "test", "lsp"].includes(command)) {
        throw new CliRefusalError(
          "E_INVALID_FLAG",
          `Flag '--source-path' is not valid for '${command}'`,
          2,
        );
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--source-path");
      req.sourcePaths.push(value);
      i = nextIdx;
      continue;
    }

    if (arg === "--source-lock" || arg.startsWith("--source-lock=")) {
      if (!["check", "compile", "run"].includes(command)) {
        throw new CliRefusalError(
          "E_INVALID_FLAG",
          `Flag '--source-lock' is not valid for '${command}'`,
          2,
        );
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--source-lock");
      req.sourceLock = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--runtime-profile" || arg.startsWith("--runtime-profile=")) {
      if (command !== "compile") {
        throw new CliRefusalError(
          "E_INVALID_FLAG",
          `Flag '--runtime-profile' is only valid for 'compile'`,
          2,
        );
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--runtime-profile");
      if (!ALLOWED_RUNTIME_PROFILES.has(value)) {
        throw new CliRefusalError(
          "E_INVALID_RUNTIME_PROFILE",
          `Unsupported --runtime-profile '${value}'. Allowed: ${Array.from(ALLOWED_RUNTIME_PROFILES).join(", ")}`,
          2,
        );
      }
      req.runtimeProfile = value;
      i = nextIdx;
      continue;
    }

    if (arg === "-o" || arg === "--output" || arg.startsWith("--output=")) {
      if (command !== "compile") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '${arg}' is only valid for 'compile'`, 2);
      }
      const { value, nextIdx } = readFlagValue(argv, i, arg.startsWith("--output") ? "--output" : "-o");
      req.output = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--receipt" || arg.startsWith("--receipt=")) {
      if (command !== "run") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--receipt' is only valid for 'run'`, 2);
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--receipt");
      req.receipt = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--lock" || arg.startsWith("--lock=")) {
      if (command !== "pkg-verify") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--lock' is only valid for 'pkg-verify'`, 2);
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--lock");
      req.lockFile = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--trust" || arg.startsWith("--trust=")) {
      if (command !== "pkg-verify") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--trust' is only valid for 'pkg-verify'`, 2);
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--trust");
      req.trustFile = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--root" || arg.startsWith("--root=")) {
      if (command !== "pkg-verify") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--root' is only valid for 'pkg-verify'`, 2);
      }
      const { value, nextIdx } = readFlagValue(argv, i, "--root");
      req.rootDir = value;
      i = nextIdx;
      continue;
    }

    if (arg === "--check") {
      if (command !== "fmt") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--check' is only valid for 'fmt'`, 2);
      }
      req.checkMode = true;
      continue;
    }

    if (arg === "--write" || arg === "-w") {
      if (command !== "fmt") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '${arg}' is only valid for 'fmt'`, 2);
      }
      req.writeMode = true;
      continue;
    }

    if (arg === "--strict") {
      if (command !== "doctor" && command !== "lint") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--strict' is only valid for 'doctor' or 'lint'`, 2);
      }
      req.strict = true;
      continue;
    }

    if (arg === "--static-only") {
      if (command !== "check" && command !== "test") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--static-only' is only valid for 'check' or 'test'`, 2);
      }
      req.staticOnly = true;
      continue;
    }

    if (arg === "--no-amu-auto") {
      if (command !== "lsp") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--no-amu-auto' is only valid for 'lsp'`, 2);
      }
      req.noAmuAuto = true;
      continue;
    }

    if (arg === "--amu-on-change") {
      if (command !== "lsp") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--amu-on-change' is only valid for 'lsp'`, 2);
      }
      req.amuOnChange = true;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new CliRefusalError("E_INVALID_FLAG", `Unknown flag '${arg}' for command '${command}'`, 2);
    }

    if (command === "check" || command === "compile" || command === "run") {
      if (req.target) {
        throw new CliRefusalError(
          "E_EXTRA_ARGUMENT",
          `Unexpected extra positional argument '${arg}' (target '${req.target}' already specified)`,
          2,
        );
      }
      req.target = arg;
      req.targets.push(arg);
      continue;
    }

    if (command === "fmt" || command === "lint" || command === "test") {
      if (!req.target) req.target = arg;
      req.targets.push(arg);
      continue;
    }

    if (command === "pkg-verify") {
      if (req.lockFile) {
        throw new CliRefusalError(
          "E_EXTRA_ARGUMENT",
          `Unexpected extra positional argument '${arg}' (lock '${req.lockFile}' already specified)`,
          2,
        );
      }
      req.lockFile = arg;
      continue;
    }

    throw new CliRefusalError(
      "E_EXTRA_ARGUMENT",
      `Command '${command}' does not accept positional argument '${arg}'`,
      2,
    );
  }

  // Cross-flag invariants
  if ((command === "check" || command === "compile" || command === "run") && !req.target) {
    throw new CliRefusalError(
      "E_MISSING_TARGET",
      `Command '${command}' requires a target Kotoba file or program path`,
      2,
    );
  }

  if ((command === "fmt" || command === "lint" || command === "test") && req.targets.length === 0) {
    throw new CliRefusalError(
      "E_MISSING_TARGET",
      `Command '${command}' requires at least one Kotoba file or directory target`,
      2,
    );
  }

  if (command === "pkg-verify" && !req.lockFile) {
    throw new CliRefusalError(
      "E_MISSING_LOCK",
      "Command 'pkg-verify' requires '--lock <manifest>' (or a positional lock file path)",
      2,
    );
  }

  if (req.checkMode && req.writeMode) {
    throw new CliRefusalError(
      "E_CONFLICTING_FLAGS",
      "Cannot combine '--check' with '--write' for 'fmt'",
      2,
    );
  }

  if (req.sourceLock && req.sourcePaths.length > 0) {
    throw new CliRefusalError(
      "E_CONFLICTING_FLAGS",
      "Cannot combine '--source-lock' with '--source-path'; specify one explicitly",
      2,
    );
  }

  return req;
}

export function formatHelpText(): string {
  return [
    "kotoba-native-cli v2.2 — Native Amu-First Kotoba CLI & Resident LSP v2.2 Bridge",
    "",
    "Usage:",
    "  node tools/kotoba-native-cli.mts check <file.kotoba> [--source-lock <file.ksl> | --source-path <dir>...] [--amu-bin <path>] [--static-only] [--json]",
    "  node tools/kotoba-native-cli.mts compile <file.kotoba> [--source-lock <file.ksl> | --source-path <dir>...] [--runtime-profile <profile>] [-o <out>] [--amu-bin <path>] [--json]",
    "  node tools/kotoba-native-cli.mts run <file.kotoba|program> [--source-lock <file.ksl> | --source-path <dir>...] [--receipt <file>] [--amu-bin <path>] [--json] [-- <args>...]",
    "  node tools/kotoba-native-cli.mts fmt <file|dir>... [--check | --write] [--json]",
    "  node tools/kotoba-native-cli.mts lint <file|dir>... [--strict] [--json]",
    "  node tools/kotoba-native-cli.mts test <file|dir>... [--source-path <dir>...] [--amu-bin <path>] [--static-only] [--json]",
    "  node tools/kotoba-native-cli.mts pkg-verify --lock <file> [--trust <file>] [--root <dir>] [--json]",
    "  node tools/kotoba-native-cli.mts lsp [--amu-bin <path>] [--source-path <dir>...] [--amu-on-change] [--no-amu-auto]",
    "  node tools/kotoba-native-cli.mts doctor [--amu-bin <path>] [--strict] [--json]",
    "",
    "Runtime Profiles (compile):",
    `  ${Array.from(ALLOWED_RUNTIME_PROFILES).join(", ")}`,
    "",
    "Security Posture:",
    "  - Strictly Amu-first native execution (Mach-O / ELF magic verified).",
    "  - Refuses legacy KBB, JVM, NBB, SCI, and shell/mjs fallbacks fail-closed.",
    "  - Legacy bin/kotoba is never invoked.",
    "",
  ].join("\n");
}

function assertBoundedRegularFile(filePath: string, label: string): string {
  const abs = resolve(filePath);
  let lst;
  try {
    lst = lstatSync(abs);
  } catch {
    throw new CliRefusalError("E_INPUT_NOT_FOUND", `${label} not found: '${filePath}'`, 2);
  }
  if (lst.isSymbolicLink()) {
    throw new CliRefusalError(
      "E_SYMLINK_REFUSED",
      `${label} '${filePath}' is a symlink; native Amu requires bounded regular input files`,
      2,
    );
  }
  if (!lst.isFile()) {
    throw new CliRefusalError("E_INPUT_NOT_REGULAR", `${label} '${filePath}' is not a regular file`, 2);
  }
  return abs;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

function collectKotobaTargets(
  rawTargets: string[],
  cwd: string,
  options: { testFilesOnly?: boolean } = {},
): string[] {
  const files: string[] = [];
  const seen = new Set<string>();

  const visitDir = (dirPath: string): void => {
    const entries = readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "_native") {
          continue;
        }
        visitDir(full);
      } else if (entry.isFile() && entry.name.endsWith(".kotoba")) {
        if (options.testFilesOnly && !entry.name.endsWith("_test.kotoba") && !entry.name.endsWith("-test.kotoba")) {
          continue;
        }
        if (!seen.has(full)) {
          seen.add(full);
          files.push(full);
        }
      }
    }
  };

  for (const raw of rawTargets) {
    const abs = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);
    let lst;
    try {
      lst = lstatSync(abs);
    } catch {
      throw new CliRefusalError("E_INPUT_NOT_FOUND", `Target not found: '${raw}'`, 2);
    }
    if (lst.isSymbolicLink()) {
      throw new CliRefusalError(
        "E_SYMLINK_REFUSED",
        `Target '${raw}' is a symlink; native CLI requires bounded regular inputs`,
        2,
      );
    }
    if (lst.isFile()) {
      if (!seen.has(abs)) {
        seen.add(abs);
        files.push(abs);
      }
    } else if (lst.isDirectory()) {
      visitDir(abs);
    } else {
      throw new CliRefusalError("E_INPUT_NOT_REGULAR", `Target '${raw}' is neither a file nor directory`, 2);
    }
  }
  return files;
}

function sha256FileHex(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function executeFmtCommand(req: ParsedNativeCliRequest, cwd: string): CliExecutionOutput {
  const files = collectKotobaTargets(req.targets, cwd);
  if (files.length === 0) {
    throw new CliRefusalError("E_NO_KOTOBA_FILES", "No .kotoba files found in specified target(s)", 2);
  }

  const results: Array<{
    path: string;
    changed: boolean;
    written: boolean;
    syntaxError: boolean;
    diagnostics: StructuredCliDiagnostic[];
  }> = [];
  const allDiagnostics: StructuredCliDiagnostic[] = [];
  let hasChanged = false;
  let hasSyntaxError = false;
  let singleFormatted = "";

  for (const filePath of files) {
    const source = readFileSync(filePath, "utf8");
    const analysis = analyzeKotobaSource(source);
    const uri = pathToFileURL(filePath).href;
    if (analysis.hasDelimiterErrors) {
      hasSyntaxError = true;
      const synDiags = analysis.diagnostics
        .filter((d) => d.severity === 1)
        .map((d) => toStructuredDiagnostic(filePath, d, computeCodeActions(uri, analysis, d.range, [d]).map((a) => a.title)));
      allDiagnostics.push(...synDiags);
      results.push({ path: filePath, changed: false, written: false, syntaxError: true, diagnostics: synDiags });
      continue;
    }
    const formatted = formatKotobaSource(source, analysis);
    const changed = formatted !== source;
    if (changed) hasChanged = true;
    let written = false;
    if (req.writeMode && changed) {
      writeFileSync(filePath, formatted, "utf8");
      written = true;
    }
    if (files.length === 1) {
      singleFormatted = formatted;
    }
    const fileDiags: StructuredCliDiagnostic[] = [];
    if (req.checkMode && changed) {
      const fmtDiag = toStructuredDiagnostic(
        filePath,
        {
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
          severity: 2,
          code: "KTB-FMT-001",
          source: "kotoba-fmt",
          message: `File '${filePath}' is not canonically formatted`,
        },
        ["Run 'kotoba-native-cli fmt --write'"],
      );
      fileDiags.push(fmtDiag);
      allDiagnostics.push(fmtDiag);
    }
    results.push({ path: filePath, changed, written, syntaxError: false, diagnostics: fileDiags });
  }

  const ok = !hasSyntaxError && (!req.checkMode || !hasChanged);
  const exitCode = hasSyntaxError ? 2 : ok ? 0 : 1;

  if (req.json) {
    return {
      exitCode,
      stdout: `${JSON.stringify(
        {
          schema: CLI_DIAGNOSTICS_SCHEMA,
          ok,
          command: "fmt",
          mode: req.checkMode ? "check" : req.writeMode ? "write" : "stdout",
          filesChecked: results.length,
          filesChanged: results.filter((r) => r.changed).length,
          syntaxErrors: results.filter((r) => r.syntaxError).length,
          summary: summarizeStructuredDiagnostics(allDiagnostics),
          diagnostics: allDiagnostics,
          results,
        },
        null,
        2,
      )}\n`,
      stderr: "",
    };
  }

  if (hasSyntaxError) {
    const broken = results.filter((r) => r.syntaxError).map((r) => r.path);
    return {
      exitCode: 2,
      stdout: "",
      stderr: `kotoba-native-cli: E_FMT_SYNTAX_ERROR: Refusing to format syntax-broken file(s): ${broken.join(", ")}\n`,
    };
  }

  if (!req.checkMode && !req.writeMode && files.length === 1) {
    return { exitCode: 0, stdout: singleFormatted, stderr: "" };
  }

  if (req.checkMode) {
    const unformatted = results.filter((r) => r.changed).map((r) => r.path);
    if (unformatted.length === 0) {
      return { exitCode: 0, stdout: `fmt: ok (${results.length} file(s) canonical)\n`, stderr: "" };
    }
    return {
      exitCode: 1,
      stdout: "",
      stderr: unformatted.map((p) => `fmt: needs formatting: ${p}`).join("\n") + "\n",
    };
  }

  const writtenCount = results.filter((r) => r.written).length;
  return {
    exitCode: 0,
    stdout: `fmt: formatted ${writtenCount}/${results.length} file(s)\n`,
    stderr: "",
  };
}

function executeLintCommand(req: ParsedNativeCliRequest, cwd: string): CliExecutionOutput {
  const files = collectKotobaTargets(req.targets, cwd);
  if (files.length === 0) {
    throw new CliRefusalError("E_NO_KOTOBA_FILES", "No .kotoba files found in specified target(s)", 2);
  }

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let hintCount = 0;
  const allDiagnostics: StructuredCliDiagnostic[] = [];
  const fileReports: Array<{
    path: string;
    sha256: string;
    diagnostics: StructuredCliDiagnostic[];
  }> = [];

  for (const filePath of files) {
    const source = readFileSync(filePath, "utf8");
    const analysis = analyzeKotobaSource(source);
    const uri = pathToFileURL(filePath).href;
    const diags = analysis.diagnostics.map((d) => {
      if (d.severity === 1) errorCount++;
      else if (d.severity === 2) warningCount++;
      else if (d.severity === 3) infoCount++;
      else hintCount++;
      const fixes = computeCodeActions(uri, analysis, d.range, [d]).map((a) => a.title);
      const sd = toStructuredDiagnostic(filePath, d, fixes);
      allDiagnostics.push(sd);
      return sd;
    });
    fileReports.push({ path: filePath, sha256: analysis.sha256, diagnostics: diags });
  }

  const ok = errorCount === 0 && (!req.strict || (warningCount === 0 && infoCount === 0 && hintCount === 0));
  const exitCode = ok ? 0 : 1;

  if (req.json) {
    return {
      exitCode,
      stdout: `${JSON.stringify(
        {
          schema: CLI_DIAGNOSTICS_SCHEMA,
          ok,
          command: "lint",
          strict: req.strict,
          filesChecked: fileReports.length,
          errorCount,
          warningCount,
          infoCount,
          hintCount,
          summary: summarizeStructuredDiagnostics(allDiagnostics),
          diagnostics: allDiagnostics,
          files: fileReports,
        },
        null,
        2,
      )}\n`,
      stderr: "",
    };
  }

  if (ok) {
    return {
      exitCode: 0,
      stdout: `lint: ok (${fileReports.length} file(s), 0 errors, ${warningCount} warnings, ${hintCount} hints)\n`,
      stderr: "",
    };
  }

  const lines: string[] = [];
  for (const fr of fileReports) {
    for (const d of fr.diagnostics) {
      lines.push(`${fr.path}:${d.line}:${d.character}: [${d.code}] ${d.message}`);
    }
  }
  return { exitCode: 1, stdout: "", stderr: `${lines.join("\n")}\n` };
}

function executeTestCommand(
  req: ParsedNativeCliRequest,
  cwd: string,
  env: NodeJS.ProcessEnv,
): CliExecutionOutput {
  // For directory targets, discover *_test.kotoba; for explicit files, run them directly
  const files = collectKotobaTargets(req.targets, cwd, { testFilesOnly: true });
  if (files.length === 0) {
    throw new CliRefusalError("E_NO_TEST_FILES", "No Kotoba test files found in specified target(s)", 2);
  }

  if (req.staticOnly) {
    const allDiagnostics: StructuredCliDiagnostic[] = [];
    const results = files.map((filePath) => {
      const source = readFileSync(filePath, "utf8");
      const analysis = analyzeKotobaSource(source);
      const uri = pathToFileURL(filePath).href;
      const diags = analysis.diagnostics.map((d) =>
        toStructuredDiagnostic(filePath, d, computeCodeActions(uri, analysis, d.range, [d]).map((a) => a.title)),
      );
      allDiagnostics.push(...diags);
      const errorCount = diags.filter((d) => d.severity === 1).length;
      const passed = errorCount === 0;
      return {
        path: filePath,
        passed,
        sha256: analysis.sha256,
        errorCount,
        diagnostics: diags,
      };
    });
    const ok = results.every((r) => r.passed);
    if (req.json) {
      return {
        exitCode: ok ? 0 : 1,
        stdout: `${JSON.stringify(
          {
            schema: CLI_DIAGNOSTICS_SCHEMA,
            ok,
            command: "test",
            mode: "static-only",
            total: results.length,
            passed: results.filter((r) => r.passed).length,
            failed: results.filter((r) => !r.passed).length,
            summary: summarizeStructuredDiagnostics(allDiagnostics),
            diagnostics: allDiagnostics,
            results,
          },
          null,
          2,
        )}\n`,
        stderr: "",
      };
    }
    return {
      exitCode: ok ? 0 : 1,
      stdout: `test (static-only): ${results.filter((r) => r.passed).length}/${results.length} passed\n`,
      stderr: ok ? "" : `test (static-only): ${results.filter((r) => !r.passed).length} failed\n`,
    };
  }

  // Native Amu execution (fail-closed if Amu missing; zero KBB/JVM fallback)
  const amu = resolveRequiredAmuBinary(req.amuBin ?? env.KOTOBA_AMU_BIN, cwd);
  const allDiagnostics: StructuredCliDiagnostic[] = [];
  const results: Array<{
    path: string;
    passed: boolean;
    phase: "check" | "run";
    exitCode: number;
    stdout: string;
    stderr: string;
    diagnostics: StructuredCliDiagnostic[];
  }> = [];

  for (const filePath of files) {
    const source = readFileSync(filePath, "utf8");
    const checkArgs = ["check", filePath];
    for (const sp of req.sourcePaths) {
      checkArgs.push("--source-path", resolve(cwd, sp));
    }
    const checkProc = spawnSync(amu.resolvedPath, checkArgs, {
      encoding: "utf8",
      cwd,
      env: buildSanitizedAmuEnv(),
      shell: false,
    });
    if (checkProc.error || (checkProc.status ?? 1) !== 0) {
      const exitCode = checkProc.status ?? 1;
      const out = (checkProc.stdout ?? "").trimEnd();
      const err = (checkProc.stderr ?? checkProc.error?.message ?? "").trimEnd();
      const diags = parseAmuOutputToStructuredDiagnostics(
        filePath,
        source,
        `${err}\n${out}`,
        exitCode,
        "E_AMU_CHECK_FAILED",
      );
      allDiagnostics.push(...diags);
      results.push({
        path: filePath,
        passed: false,
        phase: "check",
        exitCode,
        stdout: out,
        stderr: err,
        diagnostics: diags,
      });
      continue;
    }

    const runArgs = ["run", filePath];
    for (const sp of req.sourcePaths) {
      runArgs.push("--source-path", resolve(cwd, sp));
    }
    const runProc = spawnSync(amu.resolvedPath, runArgs, {
      encoding: "utf8",
      cwd,
      env: buildSanitizedAmuEnv(),
      shell: false,
    });
    const runExit = runProc.status ?? 1;
    const out = (runProc.stdout ?? "").trimEnd();
    const err = (runProc.stderr ?? runProc.error?.message ?? "").trimEnd();
    const passed = !runProc.error && runExit === 0;
    const diags = passed
      ? []
      : parseAmuOutputToStructuredDiagnostics(filePath, source, `${err}\n${out}`, runExit, "E_AMU_TEST_FAILED");
    allDiagnostics.push(...diags);
    results.push({
      path: filePath,
      passed,
      phase: "run",
      exitCode: runExit,
      stdout: out,
      stderr: err,
      diagnostics: diags,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const ok = passedCount === results.length;
  if (req.json) {
    return {
      exitCode: ok ? 0 : 1,
      stdout: `${JSON.stringify(
        {
          schema: CLI_DIAGNOSTICS_SCHEMA,
          ok,
          command: "test",
          mode: "amu-native",
          amuBinary: amu.resolvedPath,
          amuSha256: amu.sha256,
          total: results.length,
          passed: passedCount,
          failed: results.length - passedCount,
          summary: summarizeStructuredDiagnostics(allDiagnostics),
          diagnostics: allDiagnostics,
          results,
        },
        null,
        2,
      )}\n`,
      stderr: "",
    };
  }

  const summary = `test (amu-native): ${passedCount}/${results.length} passed\n`;
  if (ok) {
    return { exitCode: 0, stdout: summary, stderr: "" };
  }
  const failLines = results
    .filter((r) => !r.passed)
    .map((r) => `FAIL ${r.path} (${r.phase}, exit=${r.exitCode}): ${r.stderr || r.stdout}`);
  return { exitCode: 1, stdout: summary, stderr: `${failLines.join("\n")}\n` };
}

function executePkgVerifyCommand(req: ParsedNativeCliRequest, cwd: string): CliExecutionOutput {
  const lockPath = assertBoundedRegularFile(
    isAbsolute(req.lockFile!) ? req.lockFile! : resolve(cwd, req.lockFile!),
    "Lock manifest",
  );
  const rootDir = req.rootDir
    ? resolve(cwd, req.rootDir)
    : dirname(lockPath);

  let rootReal: string;
  try {
    rootReal = realpathSync(rootDir);
  } catch {
    throw new CliRefusalError("E_PKG_ROOT_NOT_FOUND", `Package root not found: '${rootDir}'`, 2);
  }

  const rawText = readFileSync(lockPath, "utf8");
  const lockSha256 = sha256FileHex(lockPath);
  const trimmed = rawText.trimStart();

  // Case 1: JSON lock / local-changes manifest (e.g. kotoba.library-local-changes.v1 or source-lock JSON)
  const isEdnLock = lockPath.toLowerCase().endsWith(".edn");
  if (!isEdnLock && trimmed.startsWith("{")) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch (err) {
      throw new CliRefusalError(
        "E_PKG_INVALID_MANIFEST",
        `Invalid JSON lock manifest '${lockPath}': ${(err as Error).message}`,
        2,
      );
    }

    const schema = typeof parsed.schema === "string" ? parsed.schema : "kotoba.source-lock.v1";
    const groups: Array<{ group: string; map: Record<string, unknown> }> = [];
    for (const key of ["files", "added", "entries"]) {
      const val = parsed[key];
      if (val && typeof val === "object" && !Array.isArray(val)) {
        groups.push({ group: key, map: val as Record<string, unknown> });
      }
    }
    if (groups.length === 0) {
      throw new CliRefusalError(
        "E_PKG_INVALID_MANIFEST",
        `Lock manifest '${lockPath}' has no 'files', 'added', or 'entries' digest table`,
        2,
      );
    }

    const mismatches: Array<{ path: string; reason: string }> = [];
    const seenPins = new Map<string, string>();
    let verifiedCount = 0;

    for (const { group, map } of groups) {
      for (const [relPath, meta] of Object.entries(map)) {
        if (
          !relPath ||
          isAbsolute(relPath) ||
          relPath.split(/[\\/]/).some((part) => part === "." || part === "..")
        ) {
          mismatches.push({ path: relPath, reason: `invalid ${group} relative path` });
          continue;
        }
        const expectedSha =
          typeof meta === "string"
            ? meta
            : meta && typeof meta === "object" && typeof (meta as { sha256?: unknown }).sha256 === "string"
              ? (meta as { sha256: string }).sha256
              : null;
        if (!expectedSha || !SHA256_HEX_RE.test(expectedSha)) {
          mismatches.push({ path: relPath, reason: `invalid ${group} sha256 digest` });
          continue;
        }
        const absFile = resolve(rootReal, relPath);
        const relCheck = relative(rootReal, absFile);
        if (relCheck.startsWith("..") || isAbsolute(relCheck)) {
          mismatches.push({ path: relPath, reason: "path escapes package root" });
          continue;
        }
        let lst;
        try {
          lst = lstatSync(absFile);
        } catch {
          mismatches.push({ path: relPath, reason: `missing ${group} file` });
          continue;
        }
        if (lst.isSymbolicLink() || !lst.isFile()) {
          mismatches.push({ path: relPath, reason: `symlink or non-regular ${group} file refused` });
          continue;
        }
        const actualSha = sha256FileHex(absFile);
        if (actualSha !== expectedSha) {
          mismatches.push({
            path: relPath,
            reason: `sha256 mismatch (expected ${expectedSha.slice(0, 12)}, got ${actualSha.slice(0, 12)})`,
          });
          continue;
        }
        const prev = seenPins.get(relPath);
        if (prev && prev !== expectedSha) {
          mismatches.push({ path: relPath, reason: "conflicting digest pins across groups" });
          continue;
        }
        seenPins.set(relPath, expectedSha);
        verifiedCount++;
      }
    }

    const ok = mismatches.length === 0;
    const report = {
      ok,
      command: "pkg-verify",
      format: "json-digest-manifest",
      schema,
      lockFile: lockPath,
      lockSha256,
      rootDir: rootReal,
      verifiedCount,
      uniquePaths: seenPins.size,
      mismatches,
    };

    if (req.json) {
      return { exitCode: ok ? 0 : 1, stdout: `${JSON.stringify(report, null, 2)}\n`, stderr: "" };
    }
    if (ok) {
      return {
        exitCode: 0,
        stdout: `pkg-verify: PASS (${verifiedCount} entries verified, ${seenPins.size} unique paths, schema=${schema})\n`,
        stderr: "",
      };
    }
    return {
      exitCode: 1,
      stdout: "",
      stderr:
        mismatches.map((m) => `pkg-verify: FAIL ${m.path}: ${m.reason}`).join("\n") + "\n",
    };
  }

  // Case 2: EDN package lock + optional trust policy (enforces ML-DSA-65 PQ floor fail-closed)
  const trustText = req.trustFile
    ? readFileSync(
        assertBoundedRegularFile(
          isAbsolute(req.trustFile) ? req.trustFile : resolve(cwd, req.trustFile),
          "Trust policy",
        ),
        "utf8",
      )
    : null;

  const hasPqAlg =
    /:ml-dsa-65\b|"ml-dsa-65"|"ML-DSA-65"/i.test(rawText) &&
    (trustText === null || /:ml-dsa-65\b|"ml-dsa-65"|"ML-DSA-65"/i.test(trustText));
  const shaMatches = Array.from(rawText.matchAll(/"([0-9a-f]{64})"/g)).map((m) => m[1]);
  const hasRevoked = /:revoked\s+true\b/i.test(rawText) || (trustText !== null && /:revoked\s+true\b/i.test(trustText));

  const reasons: string[] = [];
  if (!hasPqAlg) {
    reasons.push("missing required post-quantum ML-DSA-65 signature algorithm floor");
  }
  if (shaMatches.length === 0) {
    reasons.push("no SHA-256 content digests found in lock file");
  }
  if (hasRevoked) {
    reasons.push("revoked trust entry detected");
  }

  const ok = reasons.length === 0;
  const report = {
    ok,
    command: "pkg-verify",
    format: "edn-pq-lock",
    lockFile: lockPath,
    lockSha256,
    pqFloorVerified: hasPqAlg,
    digestCount: shaMatches.length,
    reasons,
  };
  if (req.json) {
    return { exitCode: ok ? 0 : 1, stdout: `${JSON.stringify(report, null, 2)}\n`, stderr: "" };
  }
  if (ok) {
    return {
      exitCode: 0,
      stdout: `pkg-verify: PASS (edn-pq-lock, ml-dsa-65 floor verified, ${shaMatches.length} digests)\n`,
      stderr: "",
    };
  }
  return {
    exitCode: 1,
    stdout: "",
    stderr: reasons.map((r) => `pkg-verify: FAIL: ${r}`).join("\n") + "\n",
  };
}

function resolveRequiredAmuBinary(explicitPath: string | undefined, cwd: string): NativeAmuBinaryInfo {
  const candidate = explicitPath ?? process.env.KOTOBA_AMU_BIN;
  if (candidate) {
    const check = verifyNativeAmuBinary(candidate);
    if (!check.ok) {
      throw new CliRefusalError(check.code, check.reason, 2);
    }
    return check;
  }

  const detected = detectNativeAmuBinary(cwd);
  if (!detected) {
    throw new CliRefusalError(
      "E_AMU_BINARY_NOT_FOUND",
      "No verified native Amu binary found (set --amu-bin <path> or KOTOBA_AMU_BIN). Refusing legacy KBB/JVM fallback fail-closed.",
      2,
    );
  }
  return detected;
}

function buildSanitizedAmuEnv(): Record<string, string> {
  return {
    PATH: "/usr/bin:/bin",
    HOME: process.env.HOME ?? tmpdir(),
    LANG: process.env.LANG ?? "C.UTF-8",
  };
}

export interface CliExecutionOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export function executeNativeCli(
  argv: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): CliExecutionOutput {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;

  let req: ParsedNativeCliRequest;
  try {
    checkForbiddenEnvironment(env);
    req = parseNativeCliArgs(argv);
  } catch (err) {
    if (err instanceof CliRefusalError) {
      const wantsJson = argv.includes("--json");
      if (wantsJson) {
        return {
          exitCode: err.exitCode,
          stdout: `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
          stderr: "",
        };
      }
      return {
        exitCode: err.exitCode,
        stdout: "",
        stderr: `kotoba-native-cli: ${err.code}: ${err.message}\n`,
      };
    }
    throw err;
  }

  if (req.command === "help") {
    return {
      exitCode: 0,
      stdout: formatHelpText(),
      stderr: "",
    };
  }

  if (req.command === "doctor") {
    const explicitPath = req.amuBin ?? env.KOTOBA_AMU_BIN;
    let amuStatus: "verified" | "not-found" | "refused";
    let amuInfo: NativeAmuBinaryInfo | null = null;
    let amuError: { code: string; reason: string } | null = null;

    if (explicitPath) {
      const check = verifyNativeAmuBinary(explicitPath);
      if (check.ok) {
        amuStatus = "verified";
        amuInfo = check;
      } else {
        amuStatus = "refused";
        amuError = { code: check.code, reason: check.reason };
      }
    } else {
      const detected = detectNativeAmuBinary(cwd);
      if (detected) {
        amuStatus = "verified";
        amuInfo = detected;
      } else {
        amuStatus = "not-found";
      }
    }

    const thisDir = dirname(fileURLToPath(import.meta.url));
    const lspPath = join(thisDir, "kotoba-lsp-server.mts");
    const lspAvailable = existsSync(lspPath);

    const ok = amuStatus !== "refused" && (!req.strict || amuStatus === "verified") && lspAvailable;
    const report = {
      ok,
      cli: "kotoba-native-cli",
      version: "2.2.0",
      fallbackPolicy: "fail-closed-no-kbb-no-jvm",
      legacyLaunchersIgnored: ["bin/kotoba", "bin/kbb", "bin/kotoba-clj"],
      lspServer: {
        path: lspPath,
        available: lspAvailable,
        transport: "stdio-jsonrpc-2.0",
        version: "0.2.2",
        features: [
          "textDocument/diagnostic",
          "textDocument/semanticTokens/full",
          "kotoba/expandMacro",
          "kotoba.sonzai/v1",
          "KTB-L001..L008",
          "KTB-H001..H004",
          "workspace/symbol(.kotoba,.cljk)",
          "vsix-pack-verify",
        ],
      },
      amu: {
        status: amuStatus,
        ...(amuInfo
          ? {
              requestedPath: amuInfo.requestedPath,
              resolvedPath: amuInfo.resolvedPath,
              format: amuInfo.format,
              sha256: amuInfo.sha256,
            }
          : {}),
        ...(amuError ? { error: amuError } : {}),
      },
      runtime: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
    };

    const exitCode = amuStatus === "refused" ? 2 : ok ? 0 : 1;
    if (req.json) {
      return {
        exitCode,
        stdout: `${JSON.stringify(report, null, 2)}\n`,
        stderr: "",
      };
    }

    const lines = [
      "Kotoba Native CLI Doctor",
      `  Fallback policy : ${report.fallbackPolicy}`,
      `  Legacy launchers: ignored (${report.legacyLaunchersIgnored.join(", ")})`,
      `  Resident LSP    : ${lspAvailable ? "ready" : "missing"} (${lspPath})`,
      `  Native Amu      : ${amuStatus}${amuInfo ? ` (${amuInfo.format}, ${amuInfo.resolvedPath}, sha256=${amuInfo.sha256.slice(0, 12)}...)` : ""}`,
      ...(amuError ? [`  Amu error       : ${amuError.code}: ${amuError.reason}`] : []),
      `  Host runtime    : node ${process.version} (${process.platform}/${process.arch})`,
    ];
    return {
      exitCode,
      stdout: `${lines.join("\n")}\n`,
      stderr: amuError ? `kotoba-native-cli: ${amuError.code}: ${amuError.reason}\n` : "",
    };
  }

  if (req.command === "fmt" || req.command === "lint" || req.command === "test" || req.command === "pkg-verify") {
    try {
      if (req.command === "fmt") return executeFmtCommand(req, cwd);
      if (req.command === "lint") return executeLintCommand(req, cwd);
      if (req.command === "test") return executeTestCommand(req, cwd, env);
      return executePkgVerifyCommand(req, cwd);
    } catch (err) {
      if (err instanceof CliRefusalError) {
        return req.json
          ? {
              exitCode: err.exitCode,
              stdout: `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
              stderr: "",
            }
          : { exitCode: err.exitCode, stdout: "", stderr: `kotoba-native-cli: ${err.code}: ${err.message}\n` };
      }
      throw err;
    }
  }

  // Static-only check mode (explicitly opted in; still zero KBB/JVM)
  if (req.command === "check" && req.staticOnly) {
    try {
      const targetPath = assertBoundedRegularFile(req.target!, "Target file");
      const source = readFileSync(targetPath, "utf8");
      const analysis = analyzeKotobaSource(source);
      const uri = pathToFileURL(targetPath).href;
      const structuredDiags = analysis.diagnostics.map((d) =>
        toStructuredDiagnostic(
          targetPath,
          d,
          computeCodeActions(uri, analysis, d.range, [d]).map((a) => a.title),
        ),
      );
      const summary = summarizeStructuredDiagnostics(structuredDiags);
      const ok = summary.errors === 0 && structuredDiags.length === 0;
      if (req.json) {
        return {
          exitCode: ok ? 0 : 1,
          stdout: `${JSON.stringify(
            {
              schema: CLI_DIAGNOSTICS_SCHEMA,
              ok,
              command: "check",
              mode: "static-only",
              target: targetPath,
              sha256: analysis.sha256,
              summary,
              diagnostics: structuredDiags,
            },
            null,
            2,
          )}\n`,
          stderr: "",
        };
      }
      if (ok) {
        return { exitCode: 0, stdout: `ok (static-only, sha256=${analysis.sha256.slice(0, 12)})\n`, stderr: "" };
      }
      const diagLines = structuredDiags.map(
        (d) =>
          `${targetPath}:${d.line}:${d.character}: [${d.code}] ${d.message}`,
      );
      return { exitCode: 1, stdout: "", stderr: `${diagLines.join("\n")}\n` };
    } catch (err) {
      if (err instanceof CliRefusalError) {
        return req.json
          ? {
              exitCode: err.exitCode,
              stdout: `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
              stderr: "",
            }
          : { exitCode: err.exitCode, stdout: "", stderr: `kotoba-native-cli: ${err.code}: ${err.message}\n` };
      }
      throw err;
    }
  }

  // Native Amu delegation for check / compile / run
  try {
    const amu = resolveRequiredAmuBinary(req.amuBin ?? env.KOTOBA_AMU_BIN, cwd);
    const targetPath = assertBoundedRegularFile(req.target!, "Target file");
    const amuArgs: string[] = [req.command, targetPath];

    if (req.sourceLock) {
      const lockPath = assertBoundedRegularFile(req.sourceLock, "Source lock");
      amuArgs.push("--source-lock", lockPath);
    }
    for (const sp of req.sourcePaths) {
      amuArgs.push("--source-path", resolve(sp));
    }
    if (req.runtimeProfile) {
      amuArgs.push("--runtime-profile", req.runtimeProfile);
    }
    if (req.output) {
      amuArgs.push("-o", resolve(req.output));
    }
    if (req.receipt) {
      amuArgs.push("--receipt", resolve(req.receipt));
    }
    if (req.passthroughArgs.length > 0) {
      amuArgs.push("--", ...req.passthroughArgs);
    }

    const proc = spawnSync(amu.resolvedPath, amuArgs, {
      encoding: "utf8",
      cwd,
      env: buildSanitizedAmuEnv(),
      shell: false,
    });

    if (proc.error) {
      throw new CliRefusalError(
        "E_AMU_EXEC_FAILED",
        `Failed to spawn verified native Amu binary '${amu.resolvedPath}': ${proc.error.message}`,
        1,
      );
    }

    const exitCode = proc.status ?? 1;
    const stdout = proc.stdout ?? "";
    const stderr = proc.stderr ?? "";

    if (req.json) {
      const targetSource = readFileSync(targetPath, "utf8");
      const structuredDiags =
        req.command === "check"
          ? parseAmuOutputToStructuredDiagnostics(
              targetPath,
              targetSource,
              `${stderr}\n${stdout}`,
              exitCode,
              "E_AMU_CHECK_FAILED",
            )
          : [];
      return {
        exitCode,
        stdout: `${JSON.stringify(
          {
            ...(req.command === "check" ? { schema: CLI_DIAGNOSTICS_SCHEMA } : {}),
            ok: exitCode === 0,
            command: req.command,
            target: targetPath,
            amuBinary: amu.resolvedPath,
            amuFormat: amu.format,
            amuSha256: amu.sha256,
            exitCode,
            ...(req.command === "check"
              ? {
                  summary: summarizeStructuredDiagnostics(structuredDiags),
                  diagnostics: structuredDiags,
                }
              : {}),
            stdout: stdout.trimEnd(),
            stderr: stderr.trimEnd(),
          },
          null,
          2,
        )}\n`,
        stderr: "",
      };
    }

    return { exitCode, stdout, stderr };
  } catch (err) {
    if (err instanceof CliRefusalError) {
      if (req.json) {
        return {
          exitCode: err.exitCode,
          stdout: `${JSON.stringify({ ok: false, code: err.code, message: err.message }, null, 2)}\n`,
          stderr: "",
        };
      }
      return {
        exitCode: err.exitCode,
        stdout: "",
        stderr: `kotoba-native-cli: ${err.code}: ${err.message}\n`,
      };
    }
    throw err;
  }
}

export function runCliMain(argv: string[] = process.argv.slice(2)): void {
  // Handle `lsp` command by starting the resident stdio server directly
  if (argv[0] === "lsp") {
    try {
      checkForbiddenEnvironment(process.env);
      const req = parseNativeCliArgs(argv);
      if (req.command === "help") {
        process.stdout.write(formatHelpText());
        process.exit(0);
      }
      const lspArgv: string[] = [];
      if (req.amuBin) lspArgv.push("--amu-bin", req.amuBin);
      for (const sp of req.sourcePaths) lspArgv.push("--source-path", sp);
      if (req.noAmuAuto) lspArgv.push("--no-amu-auto");
      if (req.amuOnChange) lspArgv.push("--amu-on-change");
      startStdioServer(lspArgv);
      return;
    } catch (err) {
      if (err instanceof CliRefusalError) {
        process.stderr.write(`kotoba-native-cli: ${err.code}: ${err.message}\n`);
        process.exit(err.exitCode);
      }
      throw err;
    }
  }

  const out = executeNativeCli(argv);
  if (out.stdout) process.stdout.write(out.stdout);
  if (out.stderr) process.stderr.write(out.stderr);
  process.exit(out.exitCode);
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
  runCliMain(process.argv.slice(2));
}
