import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DiagnosticCache,
  JsonRpcFramingParser,
  analyzeKotobaSource,
  buildTextDocument,
  encodeJsonRpcMessage,
  offsetToPosition,
  parseAmuCheckOutput,
  positionToOffset,
  verifyNativeAmuBinary,
  withinRange,
} from "./kotoba-lsp-server.mts";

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

test("LSP stdio incremental edit-to-diagnostic latency benchmark (n = 15, median < 100 ms) + SHA-256 cache", async () => {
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

    // Measure n = 15 real incremental didChange -> publishDiagnostics roundtrips over stdio
    const iterations = 15;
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
    assert.ok(latenciesMs.length >= 10, `Expected n >= 10 samples, got ${latenciesMs.length}`);
    assert.ok(
      medianMs < 100,
      `Expected median incremental edit-to-diagnostic latency < 100 ms, got ${medianMs.toFixed(3)} ms`,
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
