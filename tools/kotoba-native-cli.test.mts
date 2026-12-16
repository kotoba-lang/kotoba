import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  JsonRpcFramingParser,
  encodeJsonRpcMessage,
} from "./kotoba-lsp-server.mts";
import {
  CLI_DIAGNOSTICS_SCHEMA,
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
      schema: string;
      ok: boolean;
      summary: { total: number; errors: number };
      diagnostics: Array<{ file: string; line: number; character: number; severityName: string; code: string }>;
    };
    assert.equal(badReport.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(badReport.ok, false);
    assert.equal(badReport.summary.total, 1);
    assert.equal(badReport.summary.errors, 1);
    assert.equal(badReport.diagnostics[0].code, "KOTOBA-CAP-001");
    assert.equal(badReport.diagnostics[0].severityName, "error");
    assert.equal(badReport.diagnostics[0].line, 2);
    assert.equal(badReport.diagnostics[0].file, badFile);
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

test("kotoba-native-cli v2 fmt, lint, test, and pkg-verify subcommands operate fail-closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-cli-v2-test-"));
  const messyFile = join(dir, "messy.kotoba");
  const brokenSyntax = join(dir, "broken.kotoba");
  const lintBad = join(dir, "lint_bad.kotoba");
  const cleanTestFile = join(dir, "sample_test.kotoba");
  const lockJson = join(dir, "manifest.json");
  const ednGood = join(dir, "good.lock.edn");
  const ednBad = join(dir, "bad.lock.edn");

  writeFileSync(messyFile, "(ns demo.fmt)\n(defn f [x :i64] :i64\n(+ x 1))  \n", "utf8");
  writeFileSync(brokenSyntax, "(ns demo.broken\n(defn f [x] (+ x 1)\n", "utf8");
  writeFileSync(
    lintBad,
    [
      "(ns demo.lint)",
      '(defn danger [x :i64]',
      '  (process/exec "id")',
      '  (env/get-secret "TOKEN")',
      '  (http/unsafe-get "https://example.com")',
      "  (time/now-unchecked)",
      '  (fs/rm-rf "/tmp/x")',
      '  (reflect/invoke "x")',
      "  x)",
      "(defn danger [x :i64] :i64 x)",
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    cleanTestFile,
    "(ns demo.sample-test)\n(defn main [] :i64\n  0)\n",
    "utf8",
  );

  try {
    // 1. fmt --check catches unformatted file (exit 1) with structured diagnostics, --write fixes it (exit 0)
    const fmtCheck1 = executeNativeCli(["fmt", messyFile, "--check", "--json"], { cwd: dir });
    assert.equal(fmtCheck1.exitCode, 1);
    const fmtCheckJson = JSON.parse(fmtCheck1.stdout) as {
      schema: string;
      filesChanged: number;
      summary: { total: number; warnings: number };
      diagnostics: Array<{ code: string; file: string }>;
    };
    assert.equal(fmtCheckJson.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(fmtCheckJson.filesChanged, 1);
    assert.equal(fmtCheckJson.summary.warnings, 1);
    assert.equal(fmtCheckJson.diagnostics[0].code, "KTB-FMT-001");

    const fmtWrite = executeNativeCli(["fmt", messyFile, "--write", "--json"], { cwd: dir });
    assert.equal(fmtWrite.exitCode, 0);
    assert.equal(readFileSync(messyFile, "utf8"), "(ns demo.fmt)\n(defn f [x :i64] :i64\n  (+ x 1))\n");

    const fmtCheck2 = executeNativeCli(["fmt", messyFile, "--check", "--json"], { cwd: dir });
    assert.equal(fmtCheck2.exitCode, 0);

    // fmt refuses syntax-broken file fail-closed (exit 2) and emits structured syntax diagnostic
    const fmtBroken = executeNativeCli(["fmt", brokenSyntax, "--check", "--json"], { cwd: dir });
    assert.equal(fmtBroken.exitCode, 2);
    const fmtBrokenJson = JSON.parse(fmtBroken.stdout) as {
      schema: string;
      syntaxErrors: number;
      summary: { errors: number };
      diagnostics: Array<{ code: string }>;
    };
    assert.equal(fmtBrokenJson.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(fmtBrokenJson.syntaxErrors, 1);
    assert.ok(fmtBrokenJson.summary.errors >= 1);
    assert.ok(fmtBrokenJson.diagnostics.some((d) => d.code === "KOTOBA-SYN-004"));

    // 2. lint catches KTB-L001..L008 with structured diagnostics and passes on clean file
    const lintRes = executeNativeCli(["lint", lintBad, "--strict", "--json"], { cwd: dir });
    assert.equal(lintRes.exitCode, 1);
    const lintBody = JSON.parse(lintRes.stdout) as {
      schema: string;
      ok: boolean;
      errorCount: number;
      warningCount: number;
      hintCount: number;
      summary: { total: number; errors: number; warnings: number; hints: number };
      diagnostics: Array<{ code: string; severityName: string; quickFixes: string[] }>;
      files: Array<{ diagnostics: Array<{ code: string; quickFixes: string[] }> }>;
    };
    assert.equal(lintBody.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(lintBody.ok, false);
    assert.equal(lintBody.summary.total, lintBody.diagnostics.length);
    const lintCodes = new Set(lintBody.files[0].diagnostics.map((d) => d.code));
    for (const code of [
      "KTB-L001",
      "KTB-L002",
      "KTB-L003",
      "KTB-L004",
      "KTB-L005",
      "KTB-L006",
      "KTB-L007",
      "KTB-L008",
    ]) {
      assert.ok(lintCodes.has(code), `Expected lint code ${code}`);
    }
    assert.ok(
      lintBody.files[0].diagnostics.some((d) => d.code === "KTB-L001" && d.quickFixes.length > 0),
    );

    const lintClean = executeNativeCli(["lint", cleanTestFile, "--strict", "--json"], { cwd: dir });
    assert.equal(lintClean.exitCode, 0);

    // 3. test --static-only discovers *_test.kotoba in dir; emits structured diagnostics schema
    const testStatic = executeNativeCli(["test", dir, "--static-only", "--json"], { cwd: dir });
    assert.equal(testStatic.exitCode, 0);
    const testStaticJson = JSON.parse(testStatic.stdout) as {
      schema: string;
      passed: number;
      summary: { total: number; errors: number };
      diagnostics: unknown[];
    };
    assert.equal(testStaticJson.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(testStaticJson.passed, 1);
    assert.equal(testStaticJson.summary.total, 0);
    assert.deepEqual(testStaticJson.diagnostics, []);

    const testNoAmu = executeNativeCli(["test", cleanTestFile, "--json"], { cwd: dir, env: {} });
    assert.equal(testNoAmu.exitCode, 2);
    assert.equal(JSON.parse(testNoAmu.stdout).code, "E_AMU_BINARY_NOT_FOUND");

    // 4. pkg-verify JSON digest manifest (pass + tamper refusal) and real repo local-changes.json
    const goodSha = createHash("sha256").update(readFileSync(cleanTestFile)).digest("hex");
    writeFileSync(
      lockJson,
      JSON.stringify({
        schema: "kotoba.library-local-changes.v1",
        files: { "sample_test.kotoba": { sha256: goodSha } },
        added: {},
      }),
      "utf8",
    );
    const pkgOk = executeNativeCli(["pkg-verify", "--lock", lockJson, "--root", dir, "--json"], { cwd: dir });
    assert.equal(pkgOk.exitCode, 0);
    assert.equal(JSON.parse(pkgOk.stdout).verifiedCount, 1);

    // Tamper file -> fail closed
    writeFileSync(cleanTestFile, "(ns demo.sample-test)\n(defn main [] :i64 99)\n", "utf8");
    const pkgTampered = executeNativeCli(["pkg-verify", "--lock", lockJson, "--root", dir, "--json"], { cwd: dir });
    assert.equal(pkgTampered.exitCode, 1);
    assert.equal(JSON.parse(pkgTampered.stdout).ok, false);

    // Verify real lib/kotoba.aiueos/local-changes.json
    const aiueosManifest = join(REPO_ROOT, "lib", "kotoba.aiueos", "local-changes.json");
    if (existsSync(aiueosManifest)) {
      const repoPkg = executeNativeCli(
        ["pkg-verify", "--lock", aiueosManifest, "--root", join(REPO_ROOT, "lib", "kotoba.aiueos"), "--json"],
        { cwd: REPO_ROOT },
      );
      assert.equal(repoPkg.exitCode, 0);
      assert.equal(JSON.parse(repoPkg.stdout).ok, true);
    }

    // EDN PQ lock: accepts ML-DSA-65 + SHA-256, refuses classical-only
    writeFileSync(ednGood, `{:alg :ml-dsa-65 :sha256 "${goodSha}"}\n`, "utf8");
    writeFileSync(ednBad, `{:alg :ed25519 :sha256 "${goodSha}"}\n`, "utf8");
    assert.equal(executeNativeCli(["pkg-verify", "--lock", ednGood, "--json"], { cwd: dir }).exitCode, 0);
    assert.equal(executeNativeCli(["pkg-verify", "--lock", ednBad, "--json"], { cwd: dir }).exitCode, 1);

    // Legacy fallback flags refused on all new v2 subcommands
    for (const cmd of ["fmt", "lint", "test", "pkg-verify"]) {
      const ref = executeNativeCli([cmd, "--kbb", "--json"], { cwd: dir });
      assert.equal(ref.exitCode, 2);
      assert.equal(JSON.parse(ref.stdout).code, "E_LEGACY_FALLBACK_REFUSED");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("kotoba-native-cli v2 native Amu end-to-end check/test when amu-cli.macho is present", (t) => {
  const candidates = [
    process.env.KOTOBA_AMU_BIN,
    join(REPO_ROOT, "_native", "amu", "seed", "bootstrap", "aarch64-macos", "amu-cli.macho"),
    "/Volumes/Extreme SSD/261201-development/worktrees/wave7-amu-98/seed/bootstrap/aarch64-macos/amu-cli.macho",
    "/Volumes/Extreme SSD/261201-development/worktrees/amu-aiueos-a64-kernel-t1/seed/bootstrap/aarch64-macos/amu-cli.macho",
  ].filter((p): p is string => Boolean(p));

  const amuCli = candidates.find((p) => existsSync(p));
  if (!amuCli) {
    t.skip("amu-cli.macho not present on this host");
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), "kotoba-cli-amu-e2e-"));
  const prog = join(dir, "add_test.kotoba");
  writeFileSync(
    prog,
    [
      "(ns demo.add-test)",
      "(defn add [a :i64 b :i64] :i64",
      "  (+ a b))",
      "(defn main [] :i64",
      "  (if (= (add 20 22) 42) 0 1))",
      "",
    ].join("\n"),
    "utf8",
  );
  try {
    const docRes = executeNativeCli(["doctor", "--amu-bin", amuCli, "--strict", "--json"], { cwd: dir });
    assert.equal(docRes.exitCode, 0);
    assert.equal(JSON.parse(docRes.stdout).amu.status, "verified");

    const chkRes = executeNativeCli(["check", prog, "--amu-bin", amuCli, "--json"], { cwd: dir });
    assert.equal(chkRes.exitCode, 0);
    const chkJson = JSON.parse(chkRes.stdout) as { schema: string; ok: boolean; summary: { errors: number } };
    assert.equal(chkJson.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(chkJson.ok, true);
    assert.equal(chkJson.summary.errors, 0);

    const testRes = executeNativeCli(["test", prog, "--amu-bin", amuCli, "--json"], { cwd: dir });
    assert.equal(testRes.exitCode, 0);
    const testJson = JSON.parse(testRes.stdout) as { schema: string; mode: string; passed: number; summary: { total: number } };
    assert.equal(testJson.schema, CLI_DIAGNOSTICS_SCHEMA);
    assert.equal(testJson.mode, "amu-native");
    assert.equal(testJson.passed, 1);
    assert.equal(testJson.summary.total, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
