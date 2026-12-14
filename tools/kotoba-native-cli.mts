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
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  analyzeKotobaSource,
  detectNativeAmuBinary,
  startStdioServer,
  verifyNativeAmuBinary,
  type NativeAmuBinaryInfo,
} from "./kotoba-lsp-server.mts";

export type NativeCliCommand = "check" | "compile" | "run" | "lsp" | "doctor" | "help";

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
  amuBin?: string;
  sourceLock?: string;
  sourcePaths: string[];
  runtimeProfile?: string;
  output?: string;
  receipt?: string;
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
      sourcePaths: [],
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
  if (!["check", "compile", "run", "lsp", "doctor"].includes(rawCmd)) {
    throw new CliRefusalError(
      "E_UNKNOWN_COMMAND",
      `Unknown command '${rawCmd}'. Supported commands: check, compile, run, lsp, doctor`,
      2,
    );
  }

  const command = rawCmd as NativeCliCommand;
  const req: ParsedNativeCliRequest = {
    command,
    sourcePaths: [],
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
      if (!["check", "compile", "lsp"].includes(command)) {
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

    if (arg === "--strict") {
      if (command !== "doctor") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--strict' is only valid for 'doctor'`, 2);
      }
      req.strict = true;
      continue;
    }

    if (arg === "--static-only") {
      if (command !== "check") {
        throw new CliRefusalError("E_INVALID_FLAG", `Flag '--static-only' is only valid for 'check'`, 2);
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
    "kotoba-native-cli — Native Amu-First Kotoba CLI & Resident LSP Bridge",
    "",
    "Usage:",
    "  node tools/kotoba-native-cli.mts check <file.kotoba> [--source-lock <file.ksl> | --source-path <dir>...] [--amu-bin <path>] [--static-only] [--json]",
    "  node tools/kotoba-native-cli.mts compile <file.kotoba> [--source-lock <file.ksl> | --source-path <dir>...] [--runtime-profile <profile>] [-o <out>] [--amu-bin <path>] [--json]",
    "  node tools/kotoba-native-cli.mts run <file.kotoba|program> [--source-lock <file.ksl>] [--receipt <file>] [--amu-bin <path>] [--json] [-- <args>...]",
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
      fallbackPolicy: "fail-closed-no-kbb-no-jvm",
      legacyLaunchersIgnored: ["bin/kotoba", "bin/kbb", "bin/kotoba-clj"],
      lspServer: {
        path: lspPath,
        available: lspAvailable,
        transport: "stdio-jsonrpc-2.0",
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

  // Static-only check mode (explicitly opted in; still zero KBB/JVM)
  if (req.command === "check" && req.staticOnly) {
    try {
      const targetPath = assertBoundedRegularFile(req.target!, "Target file");
      const source = readFileSync(targetPath, "utf8");
      const analysis = analyzeKotobaSource(source);
      const ok = analysis.diagnostics.length === 0;
      if (req.json) {
        return {
          exitCode: ok ? 0 : 1,
          stdout: `${JSON.stringify(
            {
              ok,
              mode: "static-only",
              target: targetPath,
              sha256: analysis.sha256,
              diagnostics: analysis.diagnostics,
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
      const diagLines = analysis.diagnostics.map(
        (d) =>
          `${targetPath}:${d.range.start.line + 1}:${d.range.start.character + 1}: [${d.code}] ${d.message}`,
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
      return {
        exitCode,
        stdout: `${JSON.stringify(
          {
            ok: exitCode === 0,
            command: req.command,
            target: targetPath,
            amuBinary: amu.resolvedPath,
            amuFormat: amu.format,
            amuSha256: amu.sha256,
            exitCode,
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
