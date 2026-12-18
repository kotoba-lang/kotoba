import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DiagnosticCache,
  JsonRpcFramingParser,
  KTB_LINT_RULE_CATALOG,
  SEMANTIC_TOKEN_TYPES,
  VSIX_INTEGRITY_SCHEMA,
  VSIX_LSP_VERSION,
  VsixVerificationError,
  analyzeKotobaSource,
  buildTextDocument,
  buildVsixManifestBundle,
  computeExpandMacro,
  encodeJsonRpcMessage,
  offsetToPosition,
  packDeterministicVsix,
  parseAmuCheckOutput,
  positionToOffset,
  verifyDeterministicVsix,
  verifyNativeAmuBinary,
  withinRange,
} from "./kotoba-lsp-server.mts";
import { executeNativeCli } from "./kotoba-native-cli.mts";
import { buildDeterministicZip, parseAndVerifyZip } from "./kotoba-vsix-package.mts";

const TOOLS_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)));
const LSP_SERVER_PATH = join(TOOLS_DIR, "kotoba-lsp-server.mts");

interface RpcMessage {
  jsonrpc: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

class StdioLspTestClient {
  public readonly proc: ChildProcessWithoutNullStreams;
  public readonly stderrChunks: string[] = [];
  private readonly pendingResponses = new Map<
    number,
    { resolve: (msg: RpcMessage) => void; reject: (err: Error) => void }
  >();
  private readonly messageQueue: RpcMessage[] = [];
  private readonly waiters: Array<{
    predicate: (msg: RpcMessage) => boolean;
    resolve: (msg: RpcMessage) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];
  private nextId = 1;

  constructor(extraArgs: string[] = []) {
    this.proc = spawn(process.execPath, [LSP_SERVER_PATH, "--no-amu-auto", ...extraArgs], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const parser = new JsonRpcFramingParser(
      (raw) => {
        const msg = raw as RpcMessage;
        this.dispatchIncoming(msg);
      },
      (code, message) => {
        this.dispatchIncoming({
          jsonrpc: "2.0",
          id: null,
          error: { code, message },
        });
      },
    );

    this.proc.stdout.on("data", (chunk: Buffer) => {
      parser.push(chunk);
    });
    this.proc.stderr.on("data", (chunk: Buffer) => {
      this.stderrChunks.push(chunk.toString("utf8"));
    });
  }

  private dispatchIncoming(msg: RpcMessage): void {
    if (typeof msg.id === "number" && this.pendingResponses.has(msg.id)) {
      const pending = this.pendingResponses.get(msg.id)!;
      this.pendingResponses.delete(msg.id);
      pending.resolve(msg);
      return;
    }

    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i].predicate(msg)) {
        const waiter = this.waiters.splice(i, 1)[0];
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
        return;
      }
    }
    this.messageQueue.push(msg);
  }

  public request(method: string, params?: unknown): Promise<RpcMessage> {
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) };
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pendingResponses.delete(id);
        rejectPromise(new Error(`Timeout waiting for response to ${method} (id=${id})`));
      }, 5000);
      this.pendingResponses.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolvePromise(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectPromise(err);
        },
      });
      this.proc.stdin.write(encodeJsonRpcMessage(payload));
    });
  }

  public notify(method: string, params?: unknown): void {
    const payload = { jsonrpc: "2.0", method, ...(params !== undefined ? { params } : {}) };
    this.proc.stdin.write(encodeJsonRpcMessage(payload));
  }

  public waitForMessage(
    predicate: (msg: RpcMessage) => boolean,
    timeoutMs: number = 5000,
  ): Promise<RpcMessage> {
    for (let i = 0; i < this.messageQueue.length; i++) {
      if (predicate(this.messageQueue[i])) {
        return Promise.resolve(this.messageQueue.splice(i, 1)[0]);
      }
    }
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolvePromise);
        if (idx >= 0) this.waiters.splice(idx, 1);
        rejectPromise(new Error(`Timeout waiting for LSP message (${timeoutMs}ms)`));
      }, timeoutMs);
      this.waiters.push({ predicate, resolve: resolvePromise, reject: rejectPromise, timer });
    });
  }

  public waitForDiagnostics(uri: string, version?: number): Promise<RpcMessage> {
    return this.waitForMessage((msg) => {
      if (msg.method !== "textDocument/publishDiagnostics") return false;
      const p = msg.params as { uri?: string; version?: number } | undefined;
      if (p?.uri !== uri) return false;
      if (version !== undefined && p?.version !== version) return false;
      return true;
    });
  }

  public async closeGracefully(): Promise<number> {
    const exitPromise = new Promise<number>((resolveExit) => {
      this.proc.once("exit", (code) => resolveExit(code ?? -1));
    });
    const shutResp = await this.request("shutdown");
    assert.equal(shutResp.result, null);
    this.notify("exit");
    return exitPromise;
  }

  public kill(): void {
    if (!this.proc.killed) {
      this.proc.kill("SIGKILL");
    }
  }
}

test("lib/kotoba.lsp position/offset/range contracts match exact 0-based semantics", () => {
  const doc = buildTextDocument("abc\ndefgh\nij");
  assert.equal(doc.lineCount, 3);
  assert.deepEqual(doc.lineStarts, [0, 4, 10]);

  assert.equal(positionToOffset(doc, { line: 0, character: 0 }), 0);
  assert.equal(positionToOffset(doc, { line: 0, character: 2 }), 2);
  assert.equal(positionToOffset(doc, { line: 1, character: 1 }), 5);
  assert.equal(positionToOffset(doc, { line: 2, character: 2 }), 12);
  assert.equal(positionToOffset(doc, { line: 9, character: 9 }), 12);

  assert.deepEqual(offsetToPosition(doc, 0), { line: 0, character: 0 });
  assert.deepEqual(offsetToPosition(doc, 2), { line: 0, character: 2 });
  assert.deepEqual(offsetToPosition(doc, 5), { line: 1, character: 1 });
  assert.deepEqual(offsetToPosition(doc, 12), { line: 2, character: 2 });

  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } };
  assert.equal(withinRange(range, { line: 0, character: 0 }), true);
  assert.equal(withinRange(range, { line: 0, character: 3 }), true);
  assert.equal(withinRange(range, { line: 0, character: 4 }), false);
  assert.equal(withinRange(range, { line: 1, character: 0 }), false);

  // Amu native error byte-offset parser
  const parsed = parseAmuCheckOutput(
    "seed: E2104 type mismatch in 'position': expected :i64 (byte 5)\n",
    doc,
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].code, "E2104");
  assert.equal(parsed[0].source, "amu-native");
  assert.deepEqual(parsed[0].range.start, { line: 1, character: 1 });
});

test("LSP stdio end-to-end: valid .kotoba module supports hover, documentSymbol, definition, formatting, and empty diagnostics", async () => {
  const client = new StdioLspTestClient();
  try {
    const initResp = await client.request("initialize", {
      processId: process.pid,
      rootUri: null,
      capabilities: {},
    });
    const initResult = initResp.result as {
      capabilities: {
        textDocumentSync: { change: number; openClose: boolean };
        hoverProvider: boolean;
        documentSymbolProvider: boolean;
        definitionProvider: boolean;
        documentFormattingProvider: boolean;
      };
      serverInfo: { name: string };
    };
    assert.equal(initResult.serverInfo.name, "kotoba-lsp-server");
    assert.equal(initResult.capabilities.textDocumentSync.change, 2);
    assert.equal(initResult.capabilities.hoverProvider, true);
    assert.equal(initResult.capabilities.documentSymbolProvider, true);
    assert.equal(initResult.capabilities.definitionProvider, true);
    assert.equal(initResult.capabilities.documentFormattingProvider, true);

    client.notify("initialized", {});

    const uri = "file:///workspace/math.kotoba";
    const validSource = [
      "(ns kotoba.sample.math",
      "  (:capabilities [:io/write])",
      "  (:export [add main]))",
      "",
      '(def default-offset 10)',
      "",
      '(defn add "Add two i64 numbers." [a :i64 b :i64] :i64',
      "  (+ a b))",
      "",
      "(defn main [] :i64",
      "  (let [base default-offset",
      "        total (add base 32)]",
      '    (io/write "done")',
      "    total))",
      "",
    ].join("\n");

    const diagPromise = client.waitForDiagnostics(uri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: "kotoba",
        version: 1,
        text: validSource,
      },
    });

    const diagMsg = await diagPromise;
    const diags = (diagMsg.params as { diagnostics: unknown[] }).diagnostics;
    assert.deepEqual(diags, []);

    // documentSymbol
    const symResp = await client.request("textDocument/documentSymbol", {
      textDocument: { uri },
    });
    const syms = symResp.result as Array<{ name: string; kind: number }>;
    assert.deepEqual(
      syms.map((s) => s.name),
      ["kotoba.sample.math", "default-offset", "add", "main"],
    );

    // hover on call to `add` at line 11, character 16: "        total (add base 32)]"
    const hoverResp = await client.request("textDocument/hover", {
      textDocument: { uri },
      position: { line: 11, character: 16 },
    });
    const hover = hoverResp.result as { contents: { kind: string; value: string } };
    assert.equal(hover.contents.kind, "markdown");
    assert.match(hover.contents.value, /\(defn add \[a :i64 b :i64\] :i64\)/);
    assert.match(hover.contents.value, /Add two i64 numbers\./);

    // definition from call to `add` -> line 6, col 6..9
    const defResp = await client.request("textDocument/definition", {
      textDocument: { uri },
      position: { line: 11, character: 16 },
    });
    const loc = defResp.result as { uri: string; range: { start: { line: number; character: number } } };
    assert.equal(loc.uri, uri);
    assert.equal(loc.range.start.line, 6);
    assert.equal(loc.range.start.character, 6);

    // definition from local let variable `total` at line 13, col 5 -> line 11, col 8
    const localDefResp = await client.request("textDocument/definition", {
      textDocument: { uri },
      position: { line: 13, character: 5 },
    });
    const localLoc = localDefResp.result as { range: { start: { line: number; character: number } } };
    assert.equal(localLoc.range.start.line, 11);
    assert.equal(localLoc.range.start.character, 8);

    // formatting on unformatted document
    const messyUri = "file:///workspace/messy.kotoba";
    const messyDiag = client.waitForDiagnostics(messyUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: {
        uri: messyUri,
        languageId: "kotoba",
        version: 1,
        text: "(ns demo)\n(defn f [x]\n(+ x 1))   ",
      },
    });
    await messyDiag;

    const fmtResp = await client.request("textDocument/formatting", {
      textDocument: { uri: messyUri },
      options: { tabSize: 2, insertSpaces: true },
    });
    const edits = fmtResp.result as Array<{ newText: string }>;
    assert.equal(edits.length, 1);
    assert.equal(edits[0].newText, "(ns demo)\n(defn f [x]\n  (+ x 1))\n");

    // didClose clears diagnostics
    const closeDiagPromise = client.waitForDiagnostics(uri);
    client.notify("textDocument/didClose", { textDocument: { uri } });
    const closeDiag = await closeDiagPromise;
    assert.deepEqual((closeDiag.params as { diagnostics: unknown[] }).diagnostics, []);

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
  }
});

test("LSP stdio end-to-end: syntax, unclosed-paren, arity, and ambient-capability diagnostics report exact 0-based spans", async () => {
  const client = new StdioLspTestClient();
  try {
    await client.request("initialize", { processId: process.pid, rootUri: null, capabilities: {} });
    client.notify("initialized", {});

    const uri = "file:///workspace/broken.kotoba";
    const brokenSource = [
      "(ns kotoba.broken)",
      "(defn pair [a b]",
      "  (let [x 1 y]",
      "    (if true 1 2 3)))",
      "(defn caller []",
      "  (pair 1)",
      '  (fs/read "/etc/passwd")',
      "  (js/eval \"x\")",
      "  (def unclosed (+ 1 2)",
    ].join("\n");

    const diagPromise = client.waitForDiagnostics(uri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "kotoba", version: 1, text: brokenSource },
    });
    const diagMsg = await diagPromise;
    const diags = (diagMsg.params as {
      diagnostics: Array<{
        code: string;
        severity: number;
        message: string;
        range: { start: { line: number; character: number }; end: { line: number; character: number } };
      }>;
    }).diagnostics;

    const byCode = (code: string) => diags.filter((d) => d.code === code);

    // Odd let binding vector at line 2, char 7..14
    const letErr = byCode("KOTOBA-ARITY-005");
    assert.equal(letErr.length, 1);
    assert.deepEqual(letErr[0].range.start, { line: 2, character: 7 });

    // `if` with 4 arguments at line 3, char 4
    const ifErr = byCode("KOTOBA-ARITY-004");
    assert.equal(ifErr.length, 1);
    assert.deepEqual(ifErr[0].range.start, { line: 3, character: 4 });

    // Wrong call arity to local `pair` (1 instead of 2) at line 5, char 2
    const callErr = byCode("KOTOBA-ARITY-008");
    assert.equal(callErr.length, 1);
    assert.deepEqual(callErr[0].range.start, { line: 5, character: 2 });
    assert.match(callErr[0].message, /pair/);

    // Undeclared ambient capability `fs/read` at line 6, char 3..10
    const capErr = byCode("KOTOBA-CAP-001");
    assert.equal(capErr.length, 1);
    assert.deepEqual(capErr[0].range.start, { line: 6, character: 3 });
    assert.deepEqual(capErr[0].range.end, { line: 6, character: 10 });

    // Banned host interop `js/eval` at line 7, char 3..10
    const hostErr = byCode("KOTOBA-CAP-002");
    assert.equal(hostErr.length, 1);
    assert.deepEqual(hostErr[0].range.start, { line: 7, character: 3 });

    // Unclosed delimiter '(' on line 4 and line 8
    const unclosed = byCode("KOTOBA-SYN-004");
    assert.ok(unclosed.length >= 2);
    assert.ok(unclosed.some((d) => d.range.start.line === 8 && d.range.start.character === 2));

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
  }
});

test("LSP stdio incremental edit-to-diagnostic latency benchmark (n = 20, median < 5 ms) + SHA-256 cache", async () => {
  const client = new StdioLspTestClient();
  try {
    await client.request("initialize", { processId: process.pid, rootUri: null, capabilities: {} });
    client.notify("initialized", {});

    const uri = "file:///workspace/bench.kotoba";
    const baseLines = [
      "(ns kotoba.bench",
      "  (:capabilities [:io/write]))",
      "(defn compute [x :i64 y :i64] :i64",
      "  (+ x y))",
      "(defn entry [] :i64",
      "  (compute 10 20))",
    ];

    const openDiag = client.waitForDiagnostics(uri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: "kotoba",
        version: 1,
        text: `${baseLines.join("\n")}\n`,
      },
    });
    const first = await openDiag;
    assert.deepEqual((first.params as { diagnostics: unknown[] }).diagnostics, []);

    // Measure n = 20 real incremental didChange -> publishDiagnostics roundtrips over stdio
    const iterations = 20;
    const latenciesMs: number[] = [];
    let currentLine5 = "  (compute 10 20))";

    for (let i = 0; i < iterations; i++) {
      const version = i + 2;
      const introduceError = i % 2 === 0;
      const nextLine5 = introduceError
        ? `  (compute ${i}))` // arity error (1 arg instead of 2)
        : `  (compute ${i} ${i + 1}))`; // valid

      const diagPromise = client.waitForDiagnostics(uri, version);
      const t0 = performance.now();
      client.notify("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [
          {
            range: {
              start: { line: 5, character: 0 },
              end: { line: 5, character: currentLine5.length },
            },
            text: nextLine5,
          },
        ],
      });
      const notif = await diagPromise;
      const elapsed = performance.now() - t0;
      latenciesMs.push(elapsed);
      currentLine5 = nextLine5;

      const diags = (notif.params as { diagnostics: Array<{ code: string }> }).diagnostics;
      if (introduceError) {
        assert.equal(diags.length, 1);
        assert.equal(diags[0].code, "KOTOBA-ARITY-008");
      } else {
        assert.equal(diags.length, 0);
      }
    }

    const sorted = [...latenciesMs].sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length / 2)];
    assert.ok(latenciesMs.length >= 20, `Expected n >= 20 samples, got ${latenciesMs.length}`);
    assert.ok(
      medianMs < 5,
      `Expected median incremental edit-to-diagnostic latency < 5 ms, got ${medianMs.toFixed(3)} ms`,
    );

    // Verify SHA-256 cache hits on repeated content directly
    const cache = new DiagnosticCache(16);
    const a1 = analyzeKotobaSource("(ns cache.demo)\n(defn f [x] x)\n");
    cache.set(a1.sha256, a1);
    assert.equal(cache.get(a1.sha256), a1);
    assert.equal(cache.hits, 1);
    assert.equal(cache.misses, 0);

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
  }
});

test("LSP stdio transport fails closed on missing Content-Length framing and malformed JSON-RPC", async () => {
  // Case 1: Raw JSON sent without Content-Length header
  const proc1 = spawn(process.execPath, [LSP_SERVER_PATH, "--no-amu-auto"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    const received: RpcMessage[] = [];
    const parser = new JsonRpcFramingParser(
      (msg) => received.push(msg as RpcMessage),
      () => {},
    );
    proc1.stdout.on("data", (chunk: Buffer) => parser.push(chunk));

    const exitPromise = new Promise<number>((resolveExit) => {
      proc1.once("exit", (code) => resolveExit(code ?? -1));
    });

    proc1.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
    proc1.stdin.end();

    const code = await exitPromise;
    assert.equal(code, 1);
    assert.equal(received.length, 1);
    assert.equal(received[0].error?.code, -32700);
    assert.match(received[0].error?.message ?? "", /Content-Length/);
  } finally {
    if (!proc1.killed) proc1.kill("SIGKILL");
  }

  // Case 2: Valid Content-Length frame with broken JSON body
  const proc2 = spawn(process.execPath, [LSP_SERVER_PATH, "--no-amu-auto"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    const received: RpcMessage[] = [];
    const parser = new JsonRpcFramingParser(
      (msg) => received.push(msg as RpcMessage),
      () => {},
    );
    proc2.stdout.on("data", (chunk: Buffer) => parser.push(chunk));

    const exitPromise = new Promise<number>((resolveExit) => {
      proc2.once("exit", (code) => resolveExit(code ?? -1));
    });

    const brokenJson = "{not valid json";
    proc2.stdin.write(`Content-Length: ${Buffer.byteLength(brokenJson)}\r\n\r\n${brokenJson}`);
    proc2.stdin.end();

    await exitPromise;
    assert.equal(received.length, 1);
    assert.equal(received[0].error?.code, -32700);
    assert.match(received[0].error?.message ?? "", /JSON parse error/);
  } finally {
    if (!proc2.killed) proc2.kill("SIGKILL");
  }
});

test("LSP refuses invalid or legacy --amu-bin executables fail-closed (zero KBB/JVM fallback)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-lsp-test-"));
  const fakeScript = join(dir, "fake-amu");
  writeFileSync(fakeScript, "#!/bin/sh\necho fake\n", "utf8");
  chmodSync(fakeScript, 0o755);

  try {
    // Unit verification check
    const legacyRes = verifyNativeAmuBinary(join(TOOLS_DIR, "..", "bin", "kbb"));
    assert.equal(legacyRes.ok, false);
    if (!legacyRes.ok) {
      assert.equal(legacyRes.code, "E_LEGACY_FALLBACK_REFUSED");
    }

    const fakeRes = verifyNativeAmuBinary(fakeScript);
    assert.equal(fakeRes.ok, false);
    if (!fakeRes.ok) {
      assert.equal(fakeRes.code, "E_INVALID_AMU_BINARY");
    }

    // End-to-end process startup refusal on non-native script
    const proc = spawn(process.execPath, [LSP_SERVER_PATH, "--amu-bin", fakeScript], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "";
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const exitCode = await new Promise<number>((resolveExit) => {
      proc.once("exit", (code) => resolveExit(code ?? -1));
    });
    assert.equal(exitCode, 2);
    assert.match(stderr, /E_INVALID_AMU_BINARY/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("LSP v2 stdio end-to-end: workspace index, cross-file def/refs, completion, signatureHelp, rich hover, rename, codeAction, inlayHint", async () => {
  const wsDir = mkdtempSync(join(tmpdir(), "kotoba-lsp-v2-ws-"));
  const mathPath = join(wsDir, "math.kotoba");
  const appPath = join(wsDir, "app.kotoba");
  const mathUri = `file://${mathPath}`;
  const appUri = `file://${appPath}`;

  const mathSource = [
    "(ns kotoba.ws.math",
    "  (:capabilities [:io/write])",
    "  (:export [add scale emit-sum]))",
    "",
    '(defn add "Add two i64 integers." [a :i64 b :i64] :i64',
    "  (+ a b))",
    "",
    '(defn scale "Scale value by factor." [x :i64 factor :i64] :i64',
    "  (* x factor))",
    "",
    '(defn emit-sum "Log and return sum." [a :i64 b :i64] :i64',
    '  (io/write "sum")',
    "  (add a b))",
    "",
    "(defn- hidden-helper [x :i64] :i64",
    "  x)",
    "",
  ].join("\n");

  const appSource = [
    "(ns kotoba.ws.app",
    "  (:require [kotoba.ws.math :as m :refer [scale]]))",
    "",
    "(defn run [seed :i64] :i64",
    "  (let [total (m/add seed 10)",
    "        scaled (scale total 2)]",
    "    scaled))",
    "",
  ].join("\n");

  writeFileSync(mathPath, mathSource, "utf8");
  writeFileSync(appPath, appSource, "utf8");

  const client = new StdioLspTestClient();
  try {
    const initResp = await client.request("initialize", {
      processId: process.pid,
      rootUri: `file://${wsDir}`,
      capabilities: {},
    });
    const initResult = initResp.result as {
      capabilities: {
        workspaceSymbolProvider: boolean;
        referencesProvider: boolean;
        completionProvider: { triggerCharacters: string[] };
        signatureHelpProvider: { triggerCharacters: string[] };
        renameProvider: { prepareProvider: boolean };
        codeActionProvider: { codeActionKinds: string[] };
        inlayHintProvider: boolean;
      };
      serverInfo: { name: string; version: string };
    };
    assert.equal(initResult.serverInfo.name, "kotoba-lsp-server");
    assert.equal(initResult.serverInfo.version, "0.2.3");
    assert.equal(initResult.capabilities.workspaceSymbolProvider, true);
    assert.equal(initResult.capabilities.referencesProvider, true);
    assert.deepEqual(initResult.capabilities.completionProvider.triggerCharacters, ["/", ":", "("]);
    assert.equal(initResult.capabilities.renameProvider.prepareProvider, true);
    assert.deepEqual(initResult.capabilities.codeActionProvider.codeActionKinds, ["quickfix"]);
    assert.equal(initResult.capabilities.inlayHintProvider, true);
    client.notify("initialized", {});

    // Open app.kotoba (math.kotoba is already indexed from disk via rootUri!)
    const appDiagPromise = client.waitForDiagnostics(appUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: appUri, languageId: "kotoba", version: 1, text: appSource },
    });
    assert.deepEqual(((await appDiagPromise).params as { diagnostics: unknown[] }).diagnostics, []);

    // 1. workspace/symbol finds symbols across both math.kotoba (disk-indexed) and app.kotoba (open)
    const wsSymResp = await client.request("workspace/symbol", { query: "add" });
    const wsSyms = wsSymResp.result as Array<{ name: string; containerName?: string; location: { uri: string } }>;
    assert.ok(wsSyms.some((s) => s.name === "add" && s.containerName === "kotoba.ws.math"));

    // 2. Cross-file textDocument/definition on `m/add` (line 4, col 17) -> math.kotoba line 4
    const defResp = await client.request("textDocument/definition", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
    });
    const defLoc = defResp.result as { uri: string; range: { start: { line: number; character: number } } };
    assert.ok(defLoc.uri.endsWith("math.kotoba"));
    assert.equal(defLoc.range.start.line, 4);
    assert.equal(defLoc.range.start.character, 6);

    // Cross-file definition on `:refer`'d `scale` (line 5, col 16) -> math.kotoba line 7
    const referDefResp = await client.request("textDocument/definition", {
      textDocument: { uri: appUri },
      position: { line: 5, character: 16 },
    });
    const referLoc = referDefResp.result as { uri: string; range: { start: { line: number } } };
    assert.ok(referLoc.uri.endsWith("math.kotoba"));
    assert.equal(referLoc.range.start.line, 7);

    // 3. Cross-file textDocument/references on `m/add` returns math.kotoba export + def + emit-sum call + app.kotoba call
    const refsResp = await client.request("textDocument/references", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
      context: { includeDeclaration: true },
    });
    const refs = refsResp.result as Array<{ uri: string; range: { start: { line: number } } }>;
    assert.equal(refs.length, 4);
    assert.ok(refs.some((r) => r.uri.endsWith("math.kotoba") && r.range.start.line === 2));
    assert.ok(refs.some((r) => r.uri.endsWith("math.kotoba") && r.range.start.line === 4));
    assert.ok(refs.some((r) => r.uri.endsWith("math.kotoba") && r.range.start.line === 12));
    assert.ok(refs.some((r) => r.uri.endsWith("app.kotoba") && r.range.start.line === 4));

    const refsNoDeclResp = await client.request("textDocument/references", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
      context: { includeDeclaration: false },
    });
    assert.equal((refsNoDeclResp.result as unknown[]).length, 3);

    // 4. Rich cross-file hover with arity, return type, docstring, and effect-row
    const hoverResp = await client.request("textDocument/hover", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
    });
    const hoverVal = (hoverResp.result as { contents: { value: string } }).contents.value;
    assert.match(hoverVal, /\(defn add \[a :i64 b :i64\] :i64\)/);
    assert.match(hoverVal, /Add two i64 integers\./);
    assert.match(hoverVal, /Effect row: `pure`/);
    assert.match(hoverVal, /Namespace: `kotoba\.ws\.math`/);

    // Also open math.kotoba and check hover on effectful `emit-sum` shows `[:io/write]` effect row
    const mathDiagPromise = client.waitForDiagnostics(mathUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: mathUri, languageId: "kotoba", version: 1, text: mathSource },
    });
    assert.deepEqual(((await mathDiagPromise).params as { diagnostics: unknown[] }).diagnostics, []);
    const effHoverResp = await client.request("textDocument/hover", {
      textDocument: { uri: mathUri },
      position: { line: 10, character: 8 },
    });
    assert.match(
      (effHoverResp.result as { contents: { value: string } }).contents.value,
      /Effect row: `\[:io\/write\]`/,
    );

    // 5. Context-aware completion: `m/` lists exported symbols (and excludes private `hidden-helper`)
    const compUri = "file:///workspace/comp.kotoba";
    const compSrc = [
      "(ns kotoba.ws.comp",
      "  (:capabilities [:io/])",
      "  (:require [kotoba.ws.math :as m]))",
      "(defn f [x :i64] :i64",
      "  (m/",
      "  ))",
      "",
    ].join("\n");
    const compDiag = client.waitForDiagnostics(compUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: compUri, languageId: "kotoba", version: 1, text: compSrc },
    });
    await compDiag;

    const qualCompResp = await client.request("textDocument/completion", {
      textDocument: { uri: compUri },
      position: { line: 4, character: 5 },
    });
    const qualLabels = (qualCompResp.result as Array<{ label: string }>).map((c) => c.label);
    assert.ok(qualLabels.includes("m/add"));
    assert.ok(qualLabels.includes("m/scale"));
    assert.ok(!qualLabels.includes("m/hidden-helper"));

    const capCompResp = await client.request("textDocument/completion", {
      textDocument: { uri: compUri },
      position: { line: 1, character: 22 },
    });
    const capLabels = (capCompResp.result as Array<{ label: string }>).map((c) => c.label);
    assert.ok(capLabels.includes(":io/write"));

    // 6. signatureHelp inside `(m/add seed 10)` at second argument
    const sigResp = await client.request("textDocument/signatureHelp", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 27 },
    });
    const sig = sigResp.result as {
      activeSignature: number;
      activeParameter: number;
      signatures: Array<{ label: string; parameters: Array<{ label: string }> }>;
    };
    assert.equal(sig.activeSignature, 0);
    assert.equal(sig.activeParameter, 1);
    assert.match(sig.signatures[0].label, /defn add/);
    assert.deepEqual(
      sig.signatures[0].parameters.map((p) => p.label),
      ["a :i64", "b :i64"],
    );

    // 7. prepareRename & cross-file rename preserving alias prefix `m/`
    const prepResp = await client.request("textDocument/prepareRename", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
    });
    const prep = prepResp.result as { placeholder: string; range: { start: { character: number }; end: { character: number } } };
    assert.equal(prep.placeholder, "add");
    assert.equal(prep.range.end.character - prep.range.start.character, 3);

    const renameResp = await client.request("textDocument/rename", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
      newName: "sum-i64",
    });
    const wsEdit = renameResp.result as { changes: Record<string, Array<{ newText: string }>> };
    const changedUris = Object.keys(wsEdit.changes);
    assert.equal(changedUris.length, 2);
    assert.ok(changedUris.some((u) => u.endsWith("math.kotoba") && wsEdit.changes[u].length === 3));
    assert.ok(changedUris.some((u) => u.endsWith("app.kotoba") && wsEdit.changes[u].length === 1));
    assert.equal(wsEdit.changes[appUri][0].newText, "sum-i64");

    // Invalid rename newName fails closed with -32602
    const badRename = await client.request("textDocument/rename", {
      textDocument: { uri: appUri },
      position: { line: 4, character: 17 },
      newName: "bad name",
    });
    assert.equal(badRename.error?.code, -32602);

    // 8. inlayHint emits parameter hints and let return-type hints
    const hintsResp = await client.request("textDocument/inlayHint", {
      textDocument: { uri: appUri },
      range: { start: { line: 0, character: 0 }, end: { line: 7, character: 0 } },
    });
    const hints = hintsResp.result as Array<{ label: string; kind: number }>;
    assert.ok(hints.some((h) => h.kind === 1 && h.label === ":i64"));
    assert.ok(hints.some((h) => h.kind === 2 && h.label === "a:"));
    assert.ok(hints.some((h) => h.kind === 2 && h.label === "b:"));
    assert.ok(hints.some((h) => h.kind === 2 && h.label === "factor:"));

    // 9. codeAction quick-fixes for KTB-L001..L008 + unclosed delimiter
    const fixUri = "file:///workspace/fixes.kotoba";
    const fixSrc = [
      "(ns kotoba.ws.fixes)",
      "(defn typed-no-ret [x :i64]",
      '  (process/exec "ls")',
      '  (fs/rm-rf "/tmp/x")',
      "  (+ x 1)",
    ].join("\n");
    const fixDiagPromise = client.waitForDiagnostics(fixUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: fixUri, languageId: "kotoba", version: 1, text: fixSrc },
    });
    const fixDiags = ((await fixDiagPromise).params as { diagnostics: Array<{ code: string }> }).diagnostics;
    const codes = new Set(fixDiags.map((d) => d.code));
    assert.ok(codes.has("KTB-L001"));
    assert.ok(codes.has("KTB-L005"));
    assert.ok(codes.has("KTB-L008"));
    assert.ok(codes.has("KOTOBA-SYN-004"));

    const caResp = await client.request("textDocument/codeAction", {
      textDocument: { uri: fixUri },
      range: { start: { line: 0, character: 0 }, end: { line: 5, character: 0 } },
      context: { diagnostics: fixDiags },
    });
    const actions = caResp.result as Array<{ title: string; kind: string; edit?: { changes: Record<string, unknown[]> } }>;
    assert.ok(actions.some((a) => a.kind === "quickfix" && a.title.includes("proc/spawn") && Boolean(a.edit)));
    assert.ok(actions.some((a) => a.kind === "quickfix" && a.title.includes("fs/delete-bounded") && Boolean(a.edit)));
    assert.ok(actions.some((a) => a.kind === "quickfix" && a.title.includes(":i64") && Boolean(a.edit)));
    assert.ok(actions.some((a) => a.kind === "quickfix" && a.title.includes("closing delimiter") && Boolean(a.edit)));

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test("LSP v2.1 stdio end-to-end: pull diagnostics (textDocument/diagnostic), semanticTokens/full, and KTB-H001..H004 hygiene hints", async () => {
  const client = new StdioLspTestClient();
  try {
    const initResp = await client.request("initialize", {
      processId: process.pid,
      rootUri: null,
      capabilities: {},
    });
    const initResult = initResp.result as {
      capabilities: {
        diagnosticProvider: { identifier: string; interFileDependencies: boolean; workspaceDiagnostics: boolean };
        semanticTokensProvider: {
          legend: { tokenTypes: string[]; tokenModifiers: string[] };
          full: boolean;
        };
      };
      serverInfo: { name: string; version: string };
    };
    assert.equal(initResult.serverInfo.version, "0.2.3");
    assert.equal(initResult.capabilities.diagnosticProvider.identifier, "kotoba-lsp");
    assert.equal(initResult.capabilities.semanticTokensProvider.full, true);
    for (const expectedType of ["keyword", "function", "type", "capability", "string", "number", "comment"]) {
      assert.ok(
        initResult.capabilities.semanticTokensProvider.legend.tokenTypes.includes(expectedType),
        `Missing semantic token type '${expectedType}'`,
      );
    }
    client.notify("initialized", {});

    // 1. Pull diagnostics (full -> unchanged -> didChange -> full with updated resultId)
    const cleanUri = "file:///workspace/v21_clean.kotoba";
    const cleanSrc = [
      ";; Clean Kotoba module",
      "(ns kotoba.v21.clean",
      "  (:capabilities [:io/write]))",
      '(defn greet [x :i64] :i64',
      '  (io/write "hi")',
      "  (+ x 42))",
      "",
    ].join("\n");
    const cleanPush = client.waitForDiagnostics(cleanUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: cleanUri, languageId: "kotoba", version: 1, text: cleanSrc },
    });
    await cleanPush;

    const pull1 = (
      await client.request("textDocument/diagnostic", { textDocument: { uri: cleanUri } })
    ).result as { kind: string; resultId: string; items: unknown[] };
    assert.equal(pull1.kind, "full");
    assert.deepEqual(pull1.items, []);
    assert.ok(pull1.resultId.length > 0);

    const pullUnchanged = (
      await client.request("textDocument/diagnostic", {
        textDocument: { uri: cleanUri },
        previousResultId: pull1.resultId,
      })
    ).result as { kind: string; resultId: string };
    assert.equal(pullUnchanged.kind, "unchanged");
    assert.equal(pullUnchanged.resultId, pull1.resultId);

    // Edit to introduce an arity error and pull again
    const editPush = client.waitForDiagnostics(cleanUri, 2);
    client.notify("textDocument/didChange", {
      textDocument: { uri: cleanUri, version: 2 },
      contentChanges: [
        {
          range: { start: { line: 5, character: 0 }, end: { line: 5, character: 11 } },
          text: "  (greet 1 2))",
        },
      ],
    });
    await editPush;
    const pull2 = (
      await client.request("textDocument/diagnostic", {
        textDocument: { uri: cleanUri },
        previousResultId: pull1.resultId,
      })
    ).result as { kind: string; resultId: string; items: Array<{ code: string }> };
    assert.equal(pull2.kind, "full");
    assert.notEqual(pull2.resultId, pull1.resultId);
    assert.ok(pull2.items.some((d) => d.code === "KOTOBA-ARITY-008"));

    // 2. Semantic tokens full (decode delta-encoded 5-tuples and assert keyword/function/type/capability/string/number/comment)
    const tokUri = "file:///workspace/v21_tokens.kotoba";
    const tokSrc = [
      ";; header comment",
      "(ns kotoba.v21.tokens",
      "  (:capabilities [:io/write]))",
      '(defn add-log [n :i64] :i64',
      '  (io/write "ok")',
      "  (+ n 7))",
      "",
    ].join("\n");
    const tokPush = client.waitForDiagnostics(tokUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: tokUri, languageId: "kotoba", version: 1, text: tokSrc },
    });
    await tokPush;

    const semResp = (
      await client.request("textDocument/semanticTokens/full", { textDocument: { uri: tokUri } })
    ).result as { data: number[] };
    assert.ok(semResp.data.length > 0 && semResp.data.length % 5 === 0);
    const decoded: Array<{ line: number; char: number; len: number; type: string; text: string }> = [];
    const lines = tokSrc.split("\n");
    let curLine = 0;
    let curChar = 0;
    for (let i = 0; i < semResp.data.length; i += 5) {
      const dLine = semResp.data[i];
      const dChar = semResp.data[i + 1];
      const len = semResp.data[i + 2];
      const typeIdx = semResp.data[i + 3];
      curLine += dLine;
      curChar = dLine === 0 ? curChar + dChar : dChar;
      const tokenType = SEMANTIC_TOKEN_TYPES[typeIdx];
      decoded.push({
        line: curLine,
        char: curChar,
        len,
        type: tokenType,
        text: lines[curLine].slice(curChar, curChar + len),
      });
    }
    assert.ok(decoded.some((t) => t.type === "comment" && t.text === ";; header comment"));
    assert.ok(decoded.some((t) => t.type === "keyword" && t.text === "defn"));
    assert.ok(decoded.some((t) => t.type === "function" && t.text === "add-log"));
    assert.ok(decoded.some((t) => t.type === "type" && t.text === ":i64"));
    assert.ok(decoded.some((t) => t.type === "capability" && t.text === ":io/write"));
    assert.ok(decoded.some((t) => t.type === "capability" && t.text === "io/write"));
    assert.ok(decoded.some((t) => t.type === "string" && t.text === '"ok"'));
    assert.ok(decoded.some((t) => t.type === "number" && t.text === "7"));

    // 3. Static capability, effect-row, and async-I/O hygiene hints (KTB-H001..H004) + quickfixes
    const hygUri = "file:///workspace/v21_hygiene.kotoba";
    const hygSrc = [
      "(ns kotoba.v21.hygiene",
      "  (:capabilities [:fs/* :io/write :net/egress]))",
      "(defn pure-calc {:pure true} [x :i64] :i64",
      '  (io/write "leak")',
      "  (async/block-on (async/await x))",
      "  (loop [i 0]",
      '    (fs/read "/tmp/f")',
      "    i))",
      "",
    ].join("\n");
    const hygPush = client.waitForDiagnostics(hygUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: hygUri, languageId: "kotoba", version: 1, text: hygSrc },
    });
    await hygPush;

    const hygPull = (
      await client.request("textDocument/diagnostic", { textDocument: { uri: hygUri } })
    ).result as { kind: string; items: Array<{ code: string; severity: number }> };
    const hygCodes = new Set(hygPull.items.map((d) => d.code));
    assert.ok(hygCodes.has("KTB-H001"), "Expected KTB-H001 for wildcard capability :fs/*");
    assert.ok(hygCodes.has("KTB-H002"), "Expected KTB-H002 for async/block-on and sync fs/read in loop");
    assert.ok(hygCodes.has("KTB-H003"), "Expected KTB-H003 for unbounded async/await without timeout");
    assert.ok(hygCodes.has("KTB-H004"), "Expected KTB-H004 for pure function performing io/write");

    const hygActionsResp = await client.request("textDocument/codeAction", {
      textDocument: { uri: hygUri },
      range: { start: { line: 0, character: 0 }, end: { line: 8, character: 0 } },
      context: { diagnostics: hygPull.items },
    });
    const hygActions = hygActionsResp.result as Array<{ title: string; kind: string }>;
    assert.ok(hygActions.some((a) => a.title.includes(":fs/read")));
    assert.ok(hygActions.some((a) => a.title.includes("async/await")));
    assert.ok(hygActions.some((a) => a.title.includes("async/with-timeout")));
    assert.ok(hygActions.some((a) => a.title.includes("effect row")));

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
  }
});

test("LSP v2.2 stdio: kotoba/expandMacro, hover preview, and fail-closed fuel/syntax/param checks", async () => {
  const client = new StdioLspTestClient(["--no-amu-auto"]);
  try {
    const initResp = await client.request("initialize", {
      processId: process.pid,
      rootUri: null,
      capabilities: {},
    });
    const initResult = initResp.result as {
      capabilities: {
        experimental?: {
          kotoba?: {
            version: string;
            macroExpansionProvider: boolean;
            sonzaiHoverProvider: boolean;
            lintRules: string[];
            workspaceExtensions: string[];
            vsixPackaging: boolean;
          };
        };
      };
      serverInfo: { name: string; version: string };
    };
    assert.equal(initResult.serverInfo.version, "0.2.3");
    assert.equal(initResult.capabilities.experimental?.kotoba?.version, "2.3");
    assert.equal(initResult.capabilities.experimental?.kotoba?.macroExpansionProvider, true);
    assert.equal(initResult.capabilities.experimental?.kotoba?.sonzaiHoverProvider, true);
    assert.equal(initResult.capabilities.experimental?.kotoba?.vsixPackaging, true);
    assert.deepEqual(initResult.capabilities.experimental?.kotoba?.workspaceExtensions, [".kotoba", ".cljk"]);
    client.notify("initialized", {});

    const uri = "file:///workspace/v22_macros.kotoba";
    const macroSrc = [
      "(ns demo.v22-macros)",
      "(defmacro when-pos [x body] (if (> x 0) body nil))",
      "(defmacro loop-self [x] (loop-self x))",
      "(deftype Point \"2D point\" [x :i64 y :i64])",
      "(defn pipe-a [x :i64] :i64 (-> x (+ 5) (* 2)))",
      "(defn pipe-b [x :i64] :i64 (->> x (+ 1) (* 3)))",
      "(defn maybe-inc [n :i64] :i64 (when-let [v n] (+ v 1)))",
      "(defn use-user [n :i64] :i64 (when-pos n (+ n 1)))",
      "(defn bad-loop [n :i64] :i64 (loop-self n))",
      "",
    ].join("\n");

    const openDiag = client.waitForDiagnostics(uri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "kotoba", version: 1, text: macroSrc },
    });
    await openDiag;

    // 1. Thread-first `->`
    const firstResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 4, character: 29 },
    });
    const firstExp = firstResp.result as {
      ok: boolean;
      macroName: string;
      expanded: string;
      depthReached: number;
    };
    assert.equal(firstExp.ok, true);
    assert.equal(firstExp.macroName, "->");
    assert.equal(firstExp.expanded, "(* (+ x 5) 2)");
    assert.equal(firstExp.depthReached, 2);

    // 2. Thread-last `->>`
    const lastResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 5, character: 29 },
    });
    const lastExp = lastResp.result as { macroName: string; expanded: string };
    assert.equal(lastExp.macroName, "->>");
    assert.equal(lastExp.expanded, "(* 3 (+ 1 x))");

    // 3. Nested macro expansion: `when-let` -> `let` + `when` -> `let` + `if`
    const wlResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 6, character: 32 },
    });
    const wlExp = wlResp.result as { macroName: string; expanded: string; depthReached: number };
    assert.equal(wlExp.macroName, "when-let");
    assert.equal(wlExp.expanded, "(let [v n] (if v (+ v 1) nil))");
    assert.equal(wlExp.depthReached, 2);

    // 4. Sonzai S-form sugar `deftype` -> `class`
    const dtResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 3, character: 2 },
    });
    const dtExp = dtResp.result as { macroName: string; expanded: string };
    assert.equal(dtExp.macroName, "deftype");
    assert.equal(dtExp.expanded, '(class Point :sonzai/sugar :deftype "2D point" [x :i64 y :i64])');

    // 5. User defmacro expansion + structured hover preview
    const usrResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 7, character: 31 },
    });
    const usrExp = usrResp.result as { macroName: string; expanded: string };
    assert.equal(usrExp.macroName, "when-pos");
    assert.equal(usrExp.expanded, "(if (> n 0) (+ n 1) nil)");

    const hoverPreviewResp = await client.request("textDocument/hover", {
      textDocument: { uri },
      position: { line: 7, character: 32 },
    });
    const hoverPreview = hoverPreviewResp.result as { contents: { value: string } };
    assert.match(hoverPreview.contents.value, /\*\*Macro Expansion Preview\*\*/);
    assert.match(hoverPreview.contents.value, /\(if \(> n 0\) \(\+ n 1\) nil\)/);

    const arrowHover = (
      await client.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 4, character: 29 },
      })
    ).result as { contents: { value: string } };
    assert.match(arrowHover.contents.value, /\*\*Macro Expansion Preview\*\*/);
    assert.match(arrowHover.contents.value, /\(\* \(\+ x 5\) 2\)/);

    // 6. Direct computeExpandMacro + fail-closed negative controls
    const unitAnalysis = analyzeKotobaSource(macroSrc);
    const unitExp = computeExpandMacro(unitAnalysis, { line: 4, character: 29 });
    assert.equal(unitExp?.expanded, "(* (+ x 5) 2)");

    const fuelResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 8, character: 31 },
      maxDepth: 4,
    });
    assert.equal(fuelResp.error?.code, -32003);
    assert.match(fuelResp.error?.message ?? "", /E_MACRO_FUEL_EXCEEDED/);

    const badDepthResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
      position: { line: 4, character: 29 },
      maxDepth: 99,
    });
    assert.equal(badDepthResp.error?.code, -32602);

    const badParamsResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri },
    });
    assert.equal(badParamsResp.error?.code, -32602);

    const brokenUri = "file:///workspace/v22_broken.kotoba";
    const brokenDiag = client.waitForDiagnostics(brokenUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: brokenUri, languageId: "kotoba", version: 1, text: "(defn f [] :i64 (when a" },
    });
    await brokenDiag;
    const synErrResp = await client.request("kotoba/expandMacro", {
      textDocument: { uri: brokenUri },
      position: { line: 0, character: 18 },
    });
    assert.equal(synErrResp.error?.code, -32003);
    assert.match(synErrResp.error?.message ?? "", /E_SYNTAX_ERROR/);

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
  }
});

test("LSP v2.2 stdio: kotoba.sonzai/v1 S-form & :cid/* hover, :cid-possession refusal, and KTB-L001..L008 parity", async () => {
  assert.deepEqual(Object.keys(KTB_LINT_RULE_CATALOG).sort(), [
    "KTB-L001",
    "KTB-L002",
    "KTB-L003",
    "KTB-L004",
    "KTB-L005",
    "KTB-L006",
    "KTB-L007",
    "KTB-L008",
  ]);

  const client = new StdioLspTestClient(["--no-amu-auto"]);
  const dir = mkdtempSync(join(tmpdir(), "kotoba-v22-sonzai-lint-"));
  try {
    await client.request("initialize", { processId: process.pid, rootUri: null, capabilities: {} });
    client.notify("initialized", {});

    const sonzaiUri = "file:///workspace/sonzai_oac.kotoba";
    const sonzaiSrc = [
      "(ns demo.sonzai-oac (:capabilities [:proc/spawn]))",
      "(defontology :aiueos/o1-spec \"O1 boundary contract\" {:authority-source :kotoba/grant}",
      "  (class :aiueos/gate {:cid-kind :cid/type :fields [addr :u64]}))",
      "(defaction :aiueos/admit {:params [g :cid/grant] :returns :bool :capabilities [:proc/spawn] :authority-source :kotoba/grant :requires-owner true})",
      "(defaction :bad/cid-possession-act {:authority-source :cid-possession})",
      "(defn typed-no-ret [n :i64] (+ n 1))",
      "",
    ].join("\n");

    const diagWait = client.waitForDiagnostics(sonzaiUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: sonzaiUri, languageId: "kotoba", version: 1, text: sonzaiSrc },
    });
    const pushed = (await diagWait).params as { diagnostics: Array<{ code: string }> };
    const pushedCodes = new Set(pushed.diagnostics.map((d) => d.code));
    assert.ok(pushedCodes.has("KTB-L006"), "Expected KTB-L006 for :authority-source :cid-possession");
    assert.ok(pushedCodes.has("KTB-L008"), "Expected KTB-L008 for typed function missing return type");

    // Hover checks for :cid/grant, :cid/type, :u64, :authority-source, defaction, :aiueos/gate, defontology
    const hoverTargets: Array<[number, number, RegExp]> = [
      [3, 38, /kotoba\.sonzai\/v1 CID kind/],
      [2, 26, /Constrains the expected `:cid\/\*`/],
      [2, 35, /:cid\/type \(kotoba\.sonzai\/v1 CID kind\)/],
      [2, 57, /:u64 \(kotoba\.sonzai\/v1 scalar unsigned integer\)/],
      [1, 56, /kotoba\/grant/],
      [3, 2, /kotoba\.sonzai\/v1` capability-gated action declaration/],
      [2, 11, /kotoba\.sonzai\/v1 \(class\)/],
      [1, 2, /kotoba\.sonzai\/v1` top-level Ontology-as-Code/],
    ];
    for (const [line, character, pattern] of hoverTargets) {
      const h = (
        await client.request("textDocument/hover", {
          textDocument: { uri: sonzaiUri },
          position: { line, character },
        })
      ).result as { contents: { value: string } } | null;
      assert.ok(h, `Expected hover at ${line}:${character}`);
      assert.match(h.contents.value, pattern);
    }

    // KTB-L001..KTB-L008 parity between LSP and kotoba-native-cli lint
    const allLintPath = join(dir, "all_lint.kotoba");
    const allLintSrc = [
      "(ns demo.all-lint)",
      "(def dup 1)",
      "(def dup 2)",
      "(defaction :bad/auth {:authority-source :cid-possession})",
      "(defn noisy [x :i64]",
      "  (process/exec \"id\")",
      "  (env/get-secret \"K\")",
      "  (http/unsafe-get \"https://example.invalid\")",
      "  (time/now-unchecked)",
      "  (fs/rm-rf \"/tmp/x\"))",
      "",
    ].join("\n");
    writeFileSync(allLintPath, allLintSrc, "utf8");
    const allLintUri = pathToFileURL(allLintPath).href;
    const allWait = client.waitForDiagnostics(allLintUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: allLintUri, languageId: "kotoba", version: 1, text: allLintSrc },
    });
    await allWait;

    const pullRes = (
      await client.request("textDocument/diagnostic", { textDocument: { uri: allLintUri } })
    ).result as { items: Array<{ code: string }> };
    const lspCodes = new Set(pullRes.items.map((d) => d.code));

    const cliLint = executeNativeCli(["lint", allLintPath, "--json"], { cwd: dir });
    assert.equal(cliLint.exitCode, 1);
    const cliLintJson = JSON.parse(cliLint.stdout) as { diagnostics: Array<{ code: string }> };
    const cliCodes = new Set(cliLintJson.diagnostics.map((d) => d.code));

    for (const code of Object.keys(KTB_LINT_RULE_CATALOG)) {
      assert.ok(lspCodes.has(code), `LSP missing ${code}`);
      assert.ok(cliCodes.has(code), `CLI lint missing ${code}`);
    }

    const actions = (
      await client.request("textDocument/codeAction", {
        textDocument: { uri: allLintUri },
        range: { start: { line: 0, character: 0 }, end: { line: 10, character: 0 } },
        context: { diagnostics: pullRes.items },
      })
    ).result as Array<{ title: string }>;
    assert.ok(actions.some((a) => a.title.includes("proc/spawn")));
    assert.ok(actions.some((a) => a.title.includes(":i64")));

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("LSP v2.2 stdio: cross-file definition and workspace/symbol across .kotoba and .cljk (^:private + multi-arity)", async () => {
  const wsDir = mkdtempSync(join(tmpdir(), "kotoba-v22-cljk-ws-"));
  const cljkPath = join(wsDir, "sonzai_core.cljk");
  const kotobaPath = join(wsDir, "consumer.kotoba");
  const cljkSrc = [
    "(ns demo.sonzai-core)",
    "(def ^:private hidden-factor 99)",
    "(defn ^:private internal-helper [n] n)",
    "(defn multi-op",
    "  ([a] (+ a 1))",
    "  ([a b] (+ a b)))",
    "(defontology :demo/ont {:authority-source :kotoba/grant})",
    "",
  ].join("\n");
  const kotobaSrc = [
    "(ns demo.consumer",
    "  (:require [demo.sonzai-core :as sc]))",
    "(defn main [] :i64",
    "  (+ (sc/multi-op 20 22) 0))",
    "(def target-ref :demo/ont)",
    "",
  ].join("\n");
  writeFileSync(cljkPath, cljkSrc, "utf8");
  writeFileSync(kotobaPath, kotobaSrc, "utf8");

  const cljkUri = pathToFileURL(cljkPath).href;
  const kotobaUri = pathToFileURL(kotobaPath).href;
  const client = new StdioLspTestClient(["--no-amu-auto"]);
  try {
    await client.request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(wsDir).href,
      capabilities: {},
    });
    client.notify("initialized", {});

    // Opening .cljk must emit 0 false arity errors for ^:private and multi-arity defn
    const cljkDiagWait = client.waitForDiagnostics(cljkUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: cljkUri, languageId: "clojure", version: 1, text: cljkSrc },
    });
    const cljkDiags = ((await cljkDiagWait).params as { diagnostics: Array<{ code: string }> }).diagnostics;
    assert.equal(cljkDiags.filter((d) => String(d.code).startsWith("KOTOBA-ARITY")).length, 0);

    const kotobaDiagWait = client.waitForDiagnostics(kotobaUri, 1);
    client.notify("textDocument/didOpen", {
      textDocument: { uri: kotobaUri, languageId: "kotoba", version: 1, text: kotobaSrc },
    });
    await kotobaDiagWait;

    // workspace/symbol indexes both .cljk and .kotoba definitions
    const wsSyms = (
      await client.request("workspace/symbol", { query: "" })
    ).result as Array<{ name: string; location: { uri: string } }>;
    assert.ok(wsSyms.some((s) => s.name === "multi-op" && s.location.uri === cljkUri));
    assert.ok(wsSyms.some((s) => s.name === ":demo/ont" && s.location.uri === cljkUri));
    assert.ok(wsSyms.some((s) => s.name === "main" && s.location.uri === kotobaUri));

    // Cross-file definition from .kotoba -> .cljk on sc/multi-op and :demo/ont
    const defFn = (
      await client.request("textDocument/definition", {
        textDocument: { uri: kotobaUri },
        position: { line: 3, character: 9 },
      })
    ).result as { uri: string; range: { start: { line: number } } } | null;
    assert.ok(defFn);
    assert.equal(defFn.uri, cljkUri);
    assert.equal(defFn.range.start.line, 3);

    const defOnt = (
      await client.request("textDocument/definition", {
        textDocument: { uri: kotobaUri },
        position: { line: 4, character: 18 },
      })
    ).result as { uri: string; range: { start: { line: number } } } | null;
    assert.ok(defOnt);
    assert.equal(defOnt.uri, cljkUri);
    assert.equal(defOnt.range.start.line, 6);

    const exitCode = await client.closeGracefully();
    assert.equal(exitCode, 0);
  } finally {
    client.kill();
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test("LSP v2.2 VSIX packaging: deterministic CLI round-trip, zero Hermes, and fail-closed tamper refusal", () => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-v22-vsix-"));
  const vsixA = join(dir, "a.vsix");
  const vsixB = join(dir, "b.vsix");
  const badCrc = join(dir, "bad_crc.vsix");
  const badDigest = join(dir, "bad_digest.vsix");
  const badHermes = join(dir, "bad_hermes.vsix");
  const badMissing = join(dir, "bad_missing.vsix");

  try {
    const cliPackA = spawnSync(process.execPath, [LSP_SERVER_PATH, "--pack-vsix", vsixA, "--json"], {
      encoding: "utf8",
    });
    const cliPackB = spawnSync(process.execPath, [LSP_SERVER_PATH, "--pack-vsix", vsixB, "--json"], {
      encoding: "utf8",
    });
    assert.equal(cliPackA.status, 0, cliPackA.stderr);
    assert.equal(cliPackB.status, 0, cliPackB.stderr);

    const packJsonA = JSON.parse(cliPackA.stdout) as {
      ok: boolean;
      lspVersion: string;
      bytes: number;
      sha256: string;
      entryCount: number;
      manifest: { schema: string; lspVersion: string; files: Record<string, { bytes: number; sha256: string }> };
    };
    const packJsonB = JSON.parse(cliPackB.stdout) as typeof packJsonA;
    assert.equal(packJsonA.ok, true);
    assert.equal(packJsonA.lspVersion, VSIX_LSP_VERSION);
    assert.equal(packJsonA.manifest.schema, VSIX_INTEGRITY_SCHEMA);
    assert.equal(packJsonA.bytes, packJsonB.bytes);
    assert.equal(packJsonA.sha256, packJsonB.sha256);

    const verifyCli = spawnSync(process.execPath, [LSP_SERVER_PATH, "--verify-vsix", vsixA, "--json"], {
      encoding: "utf8",
    });
    assert.equal(verifyCli.status, 0, verifyCli.stderr);
    const verifyJson = JSON.parse(verifyCli.stdout) as {
      ok: boolean;
      entryCount: number;
      lspVersion: string;
      sha256: string;
      verifiedFiles: string[];
    };
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.lspVersion, "0.2.3");
    assert.equal(verifyJson.sha256, packJsonA.sha256);
    assert.equal(verifyJson.entryCount, 6);
    assert.ok(verifyJson.verifiedFiles.includes("extension/package.json"));

    // Doctor check reports v0.2.3 LSP
    const docCli = executeNativeCli(["doctor", "--json"], { cwd: dir });
    assert.equal(docCli.exitCode, 0);
    assert.equal(JSON.parse(docCli.stdout).lspServer.version, "0.2.3");

    const origBuf = readFileSync(vsixA);
    assert.equal(origBuf.toString("utf8").toLowerCase().includes("hermes"), false);
    const parsed = parseAndVerifyZip(origBuf);

    // 1. CRC corruption inside payload -> E_VSIX_CRC_MISMATCH + CLI exit 1
    const crcCorrupt = Buffer.from(origBuf);
    crcCorrupt[60] ^= 0xff;
    writeFileSync(badCrc, crcCorrupt);
    const crcRes = verifyDeterministicVsix(badCrc);
    assert.equal(crcRes.ok, false);
    if (!crcRes.ok) assert.equal(crcRes.code, "E_VSIX_CRC_MISMATCH");
    assert.equal(
      spawnSync(process.execPath, [LSP_SERVER_PATH, "--verify-vsix", badCrc, "--json"], { encoding: "utf8" }).status,
      1,
    );

    // 2. Digest mismatch (modified payload without updating integrity manifest) -> E_VSIX_DIGEST_MISMATCH
    const modEntries = Array.from(parsed.values()).map((e) =>
      e.path === "extension/package.json"
        ? { path: e.path, content: `${e.data.toString("utf8")}\n` }
        : { path: e.path, content: e.data },
    );
    writeFileSync(badDigest, buildDeterministicZip(modEntries));
    const digestRes = verifyDeterministicVsix(badDigest);
    assert.equal(digestRes.ok, false);
    if (!digestRes.ok) assert.equal(digestRes.code, "E_VSIX_DIGEST_MISMATCH");

    // 3. Forbidden Hermes dependency -> E_VSIX_FORBIDDEN_DEP
    const hermesPkg = Buffer.from(
      JSON.stringify({
        ...JSON.parse(parsed.get("extension/package.json")!.data.toString("utf8")),
        dependencies: { hermes: "^1.0.0" },
      }),
      "utf8",
    );
    const hermesManifest = JSON.parse(parsed.get("extension/kotoba-vsix-integrity.json")!.data.toString("utf8")) as {
      files: Record<string, { bytes: number; sha256: string }>;
    };
    const origPkgHash = hermesManifest.files["extension/package.json"].sha256;
    const bundle = buildVsixManifestBundle();
    assert.equal(bundle.integrityManifest.files["extension/package.json"].sha256, origPkgHash);
    const hermesPkgHash = createHash("sha256").update(hermesPkg).digest("hex");
    const hermesZip = buildDeterministicZip([
      ...Array.from(parsed.values())
        .filter((e) => e.path !== "extension/package.json" && e.path !== "extension/kotoba-vsix-integrity.json")
        .map((e) => ({ path: e.path, content: e.data })),
      { path: "extension/package.json", content: hermesPkg },
      {
        path: "extension/kotoba-vsix-integrity.json",
        content: JSON.stringify({
          ...hermesManifest,
          files: {
            ...hermesManifest.files,
            "extension/package.json": { bytes: hermesPkg.length, sha256: hermesPkgHash },
          },
        }),
      },
    ]);
    writeFileSync(badHermes, hermesZip);
    const hermesRes = verifyDeterministicVsix(badHermes);
    assert.equal(hermesRes.ok, false);
    if (!hermesRes.ok) assert.equal(hermesRes.code, "E_VSIX_FORBIDDEN_DEP");

    // 4. Missing required entry -> E_VSIX_MISSING_ENTRY
    writeFileSync(
      badMissing,
      buildDeterministicZip(
        Array.from(parsed.values())
          .filter((e) => e.path !== "extension/syntaxes/kotoba.tmLanguage.json")
          .map((e) => ({ path: e.path, content: e.data })),
      ),
    );
    const missingRes = verifyDeterministicVsix(badMissing);
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) assert.equal(missingRes.code, "E_VSIX_MISSING_ENTRY");

    // 5. Path traversal refusal inside buildDeterministicZip
    assert.throws(
      () => buildDeterministicZip([{ path: "../evil", content: "x" }]),
      (e: unknown) => e instanceof VsixVerificationError && e.code === "E_VSIX_PATH_TRAVERSAL",
    );

    // Also test packDeterministicVsix direct export
    const apiPacked = packDeterministicVsix(vsixB);
    assert.equal(apiPacked.sha256, packJsonA.sha256);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
