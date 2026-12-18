// KOTOBA-988 (lang-s2): full type hover and the host diagnostic catalog.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildHostCatalog,
  HOST_CATALOG_AMU,
  HOST_CATALOG_PATH,
  HOST_CATALOG_SCHEMA,
  loadHostCatalog,
  serializeHostCatalog,
  type HostDiagnosticCatalog,
} from "./kotoba-host-diagnostic-catalog.mts";
import {
  analyzeKotobaSource,
  buildTextDocument,
  computeHover,
  KotobaLspServer,
  parseAmuCheckOutput,
  WorkspaceIndex,
  type LspPosition,
} from "./kotoba-lsp-server.mts";

const hoverText = (src: string, line: number, needle: string, nth = 0, ws?: WorkspaceIndex, uri = "file:///demo.kotoba"): string => {
  const a = analyzeKotobaSource(src);
  if (ws) ws.upsertDocument(uri, src, a, true);
  const text = src.split("\n")[line]!;
  let col = -1;
  for (let k = 0; k <= nth; k++) col = text.indexOf(needle, col + 1);
  assert.ok(col >= 0, `${needle} on line ${line}`);
  const h = computeHover(a, { line, character: col }, ws ? uri : undefined, ws);
  assert.ok(h, `hover for ${needle}`);
  return (h.contents as { value: string }).value;
};

const DEMO = `(ns demo (:export [main pick]))
(defn- add1 [x :i64] :i64 (+ x 1))
(defn pick [v [:vector :any] i :i64] :any (nth v i))
(defn- u [a [:set :any] b [:set :any]] [:set :any] (conj a (nth b 0)))
(defn main [] :i64
  (let [y (add1 2)
        s (typed-set-new [:set :i64] 1 2)
        t (u s s)
        n 5
        w "str"
        k (pick [7 8] 0)
        c (count t)
        z (mystery 1)]
    (+ y n c k (string-length w))))
`;

test("let bindings carry their inferred type: literal, typed call, constructor, builtin, settled generic", () => {
  assert.match(hoverText(DEMO, 5, "y"), /let binding y :i64[\s\S]*Type: `:i64` \(inferred\)/);
  assert.match(hoverText(DEMO, 6, "s"), /Type: `\[:set :i64\]` \(inferred\)/);
  assert.match(hoverText(DEMO, 7, "t"), /Type: `\[:set :i64\]` \(inferred; generic \[:set :any\] settled at this call\)/);
  assert.match(hoverText(DEMO, 8, "n"), /Type: `:i64`/);
  assert.match(hoverText(DEMO, 9, "w"), /Type: `:string`/);
  // a scalar :any result settles to the element type of the first :any collection parameter (ADR 0417)
  assert.match(hoverText(DEMO, 10, "k"), /Type: `:i64` \(inferred; generic :any settled at this call\)/);
  assert.match(hoverText(DEMO, 11, "c"), /Type: `:i64` \(inferred\)/);
  // an unknown callee is said, not guessed
  assert.match(hoverText(DEMO, 12, "z"), /Type: not inferred/);
  // a use site shows the binding's type
  assert.match(hoverText(DEMO, 13, "y"), /Type: `:i64`/);
});

test("compound parameter and return types are part of the signature", () => {
  const pick = hoverText(DEMO, 2, "pick");
  assert.match(pick, /\(defn pick \[v \[:vector :any\] i :i64\] :any\)/);
  assert.match(pick, /Generic: `:any` parameters are specialized per call/);
  const u = hoverText(DEMO, 3, "u");
  assert.match(u, /\(defn- u \[a \[:set :any\] b \[:set :any\]\] \[:set :any\]\)/);
  assert.match(u, /Type: `\[:set :any\]`/);
  const fnTyped = `(ns f (:export [main]))\n(defn- sel [p [:fn [[:i64] :bool]] s [:set :i64]] [:set :i64] s)\n(defn main [] :i64 1)\n`;
  assert.match(hoverText(fnTyped, 1, "sel"), /\[p \[:fn \[\[:i64\] :bool\]\] s \[:set :i64\]\] \[:set :i64\]/);
  // a compound return type is not mistaken for a body expression (no KTB-L008 "missing return type")
  const a = analyzeKotobaSource(DEMO);
  assert.equal(a.diagnostics.filter((d) => d.code === "KTB-L008").length, 0);
  // a body vector literal is not read as a type
  const lit = analyzeKotobaSource(`(ns v (:export [main]))\n(defn main [] [1 2] 3)\n`);
  assert.equal(lit.symbols.find((s) => s.name === "main")!.returnType, undefined);
});

test("a generic call site shows its specialization, also across modules through the workspace", () => {
  assert.match(hoverText(DEMO, 7, "u"), /At this call: `\(u \[:set :i64\] \[:set :i64\]\)` -> `\[:set :i64\]`/);
  const lib = `(ns lib.gen (:export [union*]))\n(defn union* [s1 [:set :any] s2 [:set :any]] [:set :any]\n  (loop [i 0 acc s1] (if (< i (count s2)) (recur (+ i 1) (conj acc (nth s2 i))) acc)))\n`;
  const app = `(ns app (:require [lib.gen :as g]) (:export [main]))\n(defn main [] :i64\n  (let [s (typed-set-new [:set :string] "a")\n        q (g/union* s s)]\n    (count q)))\n`;
  const ws = new WorkspaceIndex();
  ws.upsertDocument("file:///lib/gen.kotoba", lib, analyzeKotobaSource(lib), true);
  assert.match(hoverText(app, 3, "q", 0, ws, "file:///app.kotoba"), /Type: `\[:set :string\]` \(inferred; generic \[:set :any\] settled at this call\)/);
  assert.match(hoverText(app, 3, "g/union*", 0, ws, "file:///app.kotoba"), /At this call: `\(g\/union\* \[:set :string\] \[:set :string\]\)` -> `\[:set :string\]`/);
  // without the workspace the qualified callee is unknown, and the hover says so
  assert.match(hoverText(app, 3, "q"), /Type: not inferred/);
});

test("a binding is not visible inside its own init; an earlier one is", () => {
  const src = `(ns sh (:export [main]))\n(defn- f [x :string] :i64\n  (let [x (string-length x)\n        y (+ x 1)]\n    y))\n(defn main [] :i64 (f "ab"))\n`;
  assert.match(hoverText(src, 2, "x"), /let binding x :i64/); // reads the :string parameter
  assert.match(hoverText(src, 3, "y"), /Type: `:i64`/);
});

test("core heads show the checker rule from the pinned amu seed/HEADS", () => {
  const md = hoverText(DEMO, 11, "count");
  assert.match(md, /\(count coll\) :i64/);
  assert.match(md, new RegExp(`Checker rule \\(amu seed/HEADS \`HD-[A-Z0-9-]+\` at ${HOST_CATALOG_AMU.revision.slice(0, 8)}\\)`));
});

test("the checked-in host catalog is well formed and self-consistent", () => {
  const c = loadHostCatalog()!;
  assert.ok(c, "catalog loads");
  assert.equal(c.schema, HOST_CATALOG_SCHEMA);
  assert.match(c.amu.revision, /^[0-9a-f]{40}$/);
  const codes = c.diagnostics.map((d) => d.code);
  assert.deepEqual(codes, [...codes].sort(), "sorted");
  assert.equal(new Set(codes).size, codes.length, "unique");
  for (const d of c.diagnostics) {
    assert.ok(d.origins.length > 0, d.code);
    // HEADS and the driver agree wherever both define a seed code
    if (d.kind === "seed") assert.equal(d.templates.length, 1, `${d.code}: one seed template`);
  }
  const ids = c.diagnostics.flatMap((d) => (d.id ? [d.id] : []));
  assert.equal(new Set(ids).size, ids.length);
  for (const code of ["E2104", "E2105", "E2183", "E6004", "E6027", "E7107", "ELOCK", "EABI", "ECACHE"]) {
    assert.ok(codes.includes(code), code);
  }
  assert.ok(c.heads.length > 100);
  for (const h of c.heads) assert.ok(h.doc.length > 0 && (h.head.length > 0 || h.id === "HD-VECLIT"), h.id);
  assert.ok(!c.heads.some((h) => h.id === "HD-COUNT"), "HD-COUNT is the table size, not a head");
  assert.ok(c.sources.some((s) => s.path === "seed/HEADS") && c.sources.some((s) => s.path === "seed/90-drv.kotoba"));
});

test("the catalog is complete against the pinned amu sources (KOTOBA_AMU_SRC)", (t) => {
  const src = process.env.KOTOBA_AMU_SRC;
  if (!src) {
    t.skip("set KOTOBA_AMU_SRC to a directory holding seed/ of the pinned amu revision");
    return;
  }
  assert.equal(serializeHostCatalog(buildHostCatalog(src)), readFileSync(HOST_CATALOG_PATH, "utf8"));
});

test("a malformed catalog is refused, not half-read", () => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-catalog-"));
  try {
    const p = join(dir, "c.json");
    writeFileSync(p, JSON.stringify({ schema: "other", diagnostics: [], heads: [] }));
    assert.equal(loadHostCatalog(p), null);
    writeFileSync(p, JSON.stringify({ schema: HOST_CATALOG_SCHEMA, diagnostics: {} }));
    assert.equal(loadHostCatalog(p), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("amu diagnostics carry the catalog entry; hover over one explains the code", () => {
  const src = `(ns p (:export [main]))\n(defn- cnt [s [:set [:map :keyword :i64]]] :i64 (count s))\n(defn main [] :i64 1)\n`;
  const doc = buildTextDocument(src);
  const [d] = parseAmuCheckOutput("seed: E2105 unsupported type '[' (byte 39)", doc);
  assert.equal(d!.code, "E2105");
  assert.equal(d!.data?.hostCatalog?.id, "E-CHECK-TYPENAME");
  assert.equal(d!.codeDescription?.href, `https://github.com/kotoba-lang/amu/blob/${HOST_CATALOG_AMU.revision}/seed/HEADS`);
  const [unknown] = parseAmuCheckOutput("seed: E9999 something new (byte 0)", doc);
  assert.equal(unknown!.data, undefined);
  const a = analyzeKotobaSource(src);
  a.diagnostics.push(d!);
  const pos: LspPosition = d!.range.start;
  const md = (computeHover(a, pos)!.contents as { value: string }).value;
  assert.match(md, /\*\*amu E2105\*\* \(`E-CHECK-TYPENAME`\) — seed checker/);
  assert.match(md, /unsupported type '\{name\}'/);
});

test("kotoba/hostDiagnosticCatalog answers the catalog or one code; initialize advertises it", () => {
  const sent: Array<Record<string, unknown>> = [];
  const server = new KotobaLspServer({ send: (m) => sent.push(m as Record<string, unknown>), onExit: () => {} });
  server.handleRawMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { capabilities: {} } });
  const init = sent.find((m) => m.id === 1)!.result as { capabilities: { experimental: { kotoba: { version: string; typeHoverProvider: boolean; hostDiagnosticCatalog: { amuRevision: string; codes: number } } } } };
  assert.equal(init.capabilities.experimental.kotoba.version, "2.3");
  assert.equal(init.capabilities.experimental.kotoba.typeHoverProvider, true);
  assert.equal(init.capabilities.experimental.kotoba.hostDiagnosticCatalog.amuRevision, HOST_CATALOG_AMU.revision);
  const catalog: HostDiagnosticCatalog = loadHostCatalog()!;
  assert.equal(init.capabilities.experimental.kotoba.hostDiagnosticCatalog.codes, catalog.diagnostics.length);
  server.handleRawMessage({ jsonrpc: "2.0", id: 2, method: "kotoba/hostDiagnosticCatalog", params: {} });
  assert.equal((sent.find((m) => m.id === 2)!.result as { diagnostics: unknown[] }).diagnostics.length, catalog.diagnostics.length);
  server.handleRawMessage({ jsonrpc: "2.0", id: 3, method: "kotoba/hostDiagnosticCatalog", params: { code: "E6027" } });
  const one = (sent.find((m) => m.id === 3)!.result as { diagnostics: { code: string }[] }).diagnostics;
  assert.deepEqual(one.map((d) => d.code), ["E6027"]);
});
