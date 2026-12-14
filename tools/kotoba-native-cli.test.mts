import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  JsonRpcFramingParser,
  encodeJsonRpcMessage,
} from "./kotoba-lsp-server.mts";
import {
  CliRefusalError,
  executeNativeCli,
  parseNativeCliArgs,
} from "./kotoba-native-cli.mts";

const TOOLS_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)));
const REPO_ROOT = resolve(TOOLS_DIR, "..");
const NATIVE_CLI_PATH = join(TOOLS_DIR, "kotoba-native-cli.mts");

test("kotoba-native-cli doctor and --help report fail-closed Amu-first posture", () => {
  const helpOut = executeNativeCli(["--help"]);
  assert.equal(helpOut.exitCode, 0);
  assert.match(helpOut.stdout, /kotoba-native-cli/);
  assert.match(helpOut.stdout, /zero KBB\/JVM|Refuses legacy KBB/i);

  const docJsonOut = executeNativeCli(["doctor", "--json"], { cwd: REPO_ROOT });
  assert.equal(docJsonOut.exitCode, 0);
  const parsed = JSON.parse(docJsonOut.stdout) as {
    ok: boolean;
    cli: string;
    fallbackPolicy: string;
    legacyLaunchersIgnored: string[];
    lspServer: { available: boolean };
  };
  assert.equal(parsed.ok, true);
  assert.equal(parsed.cli, "kotoba-native-cli");
  assert.equal(parsed.fallbackPolicy, "fail-closed-no-kbb-no-jvm");
  assert.deepEqual(parsed.legacyLaunchersIgnored, ["bin/kotoba", "bin/kbb", "bin/kotoba-clj"]);
  assert.equal(parsed.lspServer.available, true);
});

test("kotoba-native-cli refuses all legacy KBB/JVM/NBB/SCI fallback flags and environment overrides fail-closed", () => {
  const forbiddenFlagCases = [
    ["check", "foo.kotoba", "--kbb"],
    ["check", "foo.kotoba", "--jvm"],
    ["check", "foo.kotoba", "--backend", "sci"],
    ["compile", "foo.kotoba", "--backend=jvm"],
    ["run", "foo.kotoba", "--allow-kbb-fallback"],
    ["run", "foo.kotoba", "--allow-jvm-fallback"],
    ["lsp", "--kbb"],
    ["doctor", "--legacy"],
  ];

  for (const args of forbiddenFlagCases) {
    const res = executeNativeCli([...args, "--json"], { cwd: REPO_ROOT });
    assert.equal(res.exitCode, 2, `Expected exit 2 for ${args.join(" ")}`);
    const body = JSON.parse(res.stdout) as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "E_LEGACY_FALLBACK_REFUSED");
  }

  const forbiddenEnvs: NodeJS.ProcessEnv[] = [
    { KOTOBA_BACKEND: "sci" },
    { KOTOBA_BACKEND: "jvm" },
    { KOTOBA_BACKEND: "kbb" },
    { KOTOBA_ALLOW_JVM_FALLBACK: "1" },
    { KOTOBA_ALLOW_KBB_FALLBACK: "true" },
  ];

  for (const env of forbiddenEnvs) {
    const res = executeNativeCli(["doctor", "--json"], { cwd: REPO_ROOT, env });
    assert.equal(res.exitCode, 2);
    const body = JSON.parse(res.stdout) as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "E_LEGACY_FALLBACK_REFUSED");
  }
});

test("kotoba-native-cli validates commands, flags, runtime profiles, and cross-flag invariants strictly", () => {
  assert.throws(() => parseNativeCliArgs(["unknown-cmd"]), (err: unknown) => {
    return err instanceof CliRefusalError && err.code === "E_UNKNOWN_COMMAND";
  });

  assert.throws(() => parseNativeCliArgs(["check"]), (err: unknown) => {
    return err instanceof CliRefusalError && err.code === "E_MISSING_TARGET";
  });

  assert.throws(
    () => parseNativeCliArgs(["compile", "a.kotoba", "--runtime-profile", "jvm-legacy"]),
    (err: unknown) => err instanceof CliRefusalError && err.code === "E_INVALID_RUNTIME_PROFILE",
  );

  assert.throws(
    () =>
      parseNativeCliArgs([
        "check",
        "a.kotoba",
        "--source-lock",
        "a.ksl",
        "--source-path",
        "src",
      ]),
    (err: unknown) => err instanceof CliRefusalError && err.code === "E_CONFLICTING_FLAGS",
  );

  assert.throws(
    () => parseNativeCliArgs(["check", "a.kotoba", "--unknown-flag"]),
    (err: unknown) => err instanceof CliRefusalError && err.code === "E_INVALID_FLAG",
  );

  // Valid parse cases
  const compileReq = parseNativeCliArgs([
    "compile",
    "app.kotoba",
    "--runtime-profile",
    "amu-program-fs35",
    "-o",
    "out.bin",
    "--source-path",
    "src",
  ]);
  assert.equal(compileReq.command, "compile");
  assert.equal(compileReq.runtimeProfile, "amu-program-fs35");
  assert.equal(compileReq.output, "out.bin");
  assert.deepEqual(compileReq.sourcePaths, ["src"]);

  const runReq = parseNativeCliArgs(["run", "app.kotoba", "--", "--flag", "42"]);
  assert.equal(runReq.command, "run");
  assert.deepEqual(runReq.passthroughArgs, ["--flag", "42"]);
});

test("kotoba-native-cli refuses non-native/legacy --amu-bin and symlinks fail-closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-cli-test-"));
  const validFile = join(dir, "ok.kotoba");
  const badFile = join(dir, "bad.kotoba");
  const linkFile = join(dir, "link.kotoba");
  const fakeBin = join(dir, "fake-amu");

  writeFileSync(validFile, "(ns demo.ok)\n(defn f [x] x)\n", "utf8");
  writeFileSync(badFile, '(ns demo.bad)\n(defn f [] (fs/read "/etc/hosts"))\n', "utf8");
  symlinkSync(validFile, linkFile);
  writeFileSync(fakeBin, "#!/bin/sh\necho nope\n", "utf8");
  chmodSync(fakeBin, 0o755);

  try {
    // Refusing bin/kbb as --amu-bin
    const kbbRefusal = executeNativeCli(
      ["doctor", "--amu-bin", join(REPO_ROOT, "bin", "kbb"), "--json"],
      { cwd: REPO_ROOT },
    );
    assert.equal(kbbRefusal.exitCode, 2);
    const kbbJson = JSON.parse(kbbRefusal.stdout) as { amu: { status: string; error: { code: string } } };
    assert.equal(kbbJson.amu.status, "refused");
    assert.equal(kbbJson.amu.error.code, "E_LEGACY_FALLBACK_REFUSED");

    // Refusing shell script as --amu-bin
    const fakeRefusal = executeNativeCli(["check", validFile, "--amu-bin", fakeBin, "--json"], {
      cwd: REPO_ROOT,
    });
    assert.equal(fakeRefusal.exitCode, 2);
    assert.equal(JSON.parse(fakeRefusal.stdout).code, "E_INVALID_AMU_BINARY");

    // Refusing missing Amu binary (no KBB/JVM fallback)
    const missingAmu = executeNativeCli(["compile", validFile, "--json"], {
      cwd: dir,
      env: {},
    });
    assert.equal(missingAmu.exitCode, 2);
    assert.equal(JSON.parse(missingAmu.stdout).code, "E_AMU_BINARY_NOT_FOUND");

    // Refusing symlink input file
    const symlinkRes = executeNativeCli(["check", linkFile, "--static-only", "--json"], {
      cwd: dir,
    });
    assert.equal(symlinkRes.exitCode, 2);
    assert.equal(JSON.parse(symlinkRes.stdout).code, "E_SYMLINK_REFUSED");

    // Static-only check passes on clean file and catches ambient capability on broken file
    const staticOk = executeNativeCli(["check", validFile, "--static-only", "--json"], { cwd: dir });
    assert.equal(staticOk.exitCode, 0);
    assert.equal(JSON.parse(staticOk.stdout).ok, true);

    const staticBad = executeNativeCli(["check", badFile, "--static-only", "--json"], { cwd: dir });
    assert.equal(staticBad.exitCode, 1);
    const badReport = JSON.parse(staticBad.stdout) as {
      ok: boolean;
      diagnostics: Array<{ code: string }>;
    };
    assert.equal(badReport.ok, false);
    assert.equal(badReport.diagnostics[0].code, "KOTOBA-CAP-001");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("kotoba-native-cli lsp subcommand bridges cleanly to resident stdio JSON-RPC server", async () => {
  const proc = spawn(process.execPath, [NATIVE_CLI_PATH, "lsp", "--no-amu-auto"], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  try {
    const messages: Array<{ id?: number | null; result?: unknown }> = [];
    let onMsg: (() => void) | null = null;
    const parser = new JsonRpcFramingParser(
      (msg) => {
        messages.push(msg as { id?: number | null; result?: unknown });
        if (onMsg) onMsg();
      },
      () => {},
    );
    proc.stdout.on("data", (chunk: Buffer) => parser.push(chunk));

    const waitCount = (count: number) =>
      new Promise<void>((resolveWait, rejectWait) => {
        if (messages.length >= count) return resolveWait();
        const timer = setTimeout(() => rejectWait(new Error("LSP bridge timeout")), 5000);
        onMsg = () => {
          if (messages.length >= count) {
            clearTimeout(timer);
            onMsg = null;
            resolveWait();
          }
        };
      });

    proc.stdin.write(
      encodeJsonRpcMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { processId: process.pid, rootUri: null, capabilities: {} },
      }),
    );
    await waitCount(1);
    const initRes = messages[0].result as { serverInfo: { name: string } };
    assert.equal(initRes.serverInfo.name, "kotoba-lsp-server");

    proc.stdin.write(encodeJsonRpcMessage({ jsonrpc: "2.0", id: 2, method: "shutdown" }));
    await waitCount(2);
    assert.equal(messages[1].result, null);

    const exitPromise = new Promise<number>((resolveExit) => {
      proc.once("exit", (code) => resolveExit(code ?? -1));
    });
    proc.stdin.write(encodeJsonRpcMessage({ jsonrpc: "2.0", method: "exit" }));
    const code = await exitPromise;
    assert.equal(code, 0);
  } finally {
    if (!proc.killed) proc.kill("SIGKILL");
  }
});

test("kotoba-native-cli process entrypoint executes doctor cleanly", () => {
  const proc = spawnSync(process.execPath, [NATIVE_CLI_PATH, "doctor"], {
    encoding: "utf8",
    cwd: REPO_ROOT,
  });
  assert.equal(proc.status, 0);
  assert.match(proc.stdout, /Kotoba Native CLI Doctor/);
  assert.match(proc.stdout, /fail-closed-no-kbb-no-jvm/);
});
