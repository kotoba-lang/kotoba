// node --test scripts/library-declarations.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { check, coordinates, isDeclaration, readEdn, repository, type Listed } from "./check-library-coordinates.mts";
import { better, classify, runnerSource, testNamespaces, type Row } from "./measure-library-tests.mts";
import { record, type Ledger } from "./record-library-changes.mts";

const A = "a".repeat(40), B = "b".repeat(40);
const listed: Listed = { repositories: { "kotoba-lang/amu": "compiler" }, private: [] };
const amu = (sha: string) => `{:deps {io.github.kotoba-lang/amu {:git/url "https://github.com/kotoba-lang/amu.git" :git/sha "${sha}"}}}`;
const lib = (deps: string) => ({ "vendor/amu/deps.edn": amu(A), "lib/kotoba.x/deps.edn": `{:deps {${deps}}}` });
const present = (dir: string) => ["vendor/amu", "lib/kotoba.text"].includes(dir);

test("a declaration that names bundled libraries and the one vendor pin passes", () => {
  assert.deepEqual(check(lib(`x/text {:local/root "../kotoba.text"} x/amu {:local/root "../../vendor/amu"}`), listed, present), []);
});

test("a repository that is not in the list is refused: the next deletion is noticed", () => {
  const files = lib(`io.github.kotoba-lang/text {:git/sha "${A}"}`);
  assert.match(check(files, listed, present).join("\n"), /names kotoba-lang\/text, which is not in vendor\/repositories\.json/);
});

test("removing a library from the list refuses the pin that needs it", () => {
  assert.match(check({ "vendor/amu/deps.edn": amu(A) }, { repositories: {}, private: [] }, present).join("\n"), /kotoba-lang\/amu, which is not in/);
});

test("a local root that does not exist is refused", () => {
  assert.match(check(lib(`x/gone {:local/root "../kotoba.gone"}`), listed, present).join("\n"), /which does not exist/);
});

test("a second commit of one repository, a pin outside vendor and a pin of this repository are refused", () => {
  const problems = check(lib(`io.github.kotoba-lang/amu {:git/sha "${B}"} x/self {:git/url "https://github.com/kotoba-lang/kotoba" :git/sha "${A}"}`), listed, present).join("\n");
  assert.match(problems, /pins kotoba-lang\/amu itself/);
  assert.match(problems, /at bbbbbbbbb, but vendor\/amu\/deps\.edn pins aaaaaaaaa/);
  assert.match(problems, /pins this repository by git/);
});

test("an unused list entry and an unreadable file are reported", () => {
  assert.match(check({}, listed, present).join("\n"), /kotoba-lang\/amu is not used/);
  assert.match(check({ "deps.edn": "{:deps {" }, listed, present)[0], /does not read as EDN/);
});

test("the reader handles comments, discards, strings, namespaced maps and aliases", () => {
  const found = coordinates(readEdn(`; {:deps {no/no {:git/sha "x"}}}
    {:deps #:io.github.org{lib #:git{:sha "${A}"} #_gone #_{:git/sha "y"}}
     :note "a \\" } quote" :aliases {:t {:extra-deps {x/y {:local/root "../y"}}}}}`));
  assert.deepEqual(found.map(c => [c.lib, c.repo, c.sha, c.local, c.alias]),
    [["io.github.org/lib", "org/lib", A, undefined, false], ["x/y", undefined, undefined, "../y", true]]);
  assert.equal(repository("git@github.com:kotoba-lang/amu.git"), "kotoba-lang/amu");
  assert.ok(isDeclaration("lib/a/nbb.edn") && !isDeclaration("lib/a/provenance/x/deps.edn"));
});

const row = (r: Partial<Row>): Row => ({ id: "x", outcome: "pass", namespaces: 2, loaded: 2, tests: 1, pass: 1, fail: 0, error: 0, ms: 1, ...r });

test("a run counts as passed only when every namespace loaded and nothing failed", () => {
  assert.equal(classify(0, '{"loaded":2,"fail":0,"error":0}', 2), "pass");
  assert.equal(classify(0, '{"loaded":1,"fail":0,"error":0}', 2), "load-failure");
  assert.equal(classify(0, '{"loaded":2,"fail":1,"error":0}', 2), "fail");
  assert.equal(classify(0, undefined, 2), "crash");
  assert.equal(classify(null, undefined, 2), "timeout");
  assert.equal(better(row({ outcome: "fail", fail: 1 }), row({})).outcome, "pass");
  assert.equal(better(row({ outcome: "crash", tests: 0, loaded: 0 }), row({ outcome: "fail", fail: 3 })).outcome, "fail");
});

test("the runner requires each namespace on its own", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-ns-"));
  try {
    fs.mkdirSync(path.join(root, "a"));
    fs.writeFileSync(path.join(root, "a/b_test.cljk"), "(ns ^:slow a.b-test (:require [x]))");
    fs.writeFileSync(path.join(root, "a/c_test.cljc"), ";; note\n(ns a.c-test)");
    fs.writeFileSync(path.join(root, "a/helper.cljk"), "(ns a.helper)");
    assert.deepEqual(testNamespaces(root), ["a.b-test", "a.c-test"]);
    assert.match(runnerSource(testNamespaces(root)), /'\[a\.b-test a\.c-test\]/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a change is recorded with its reason, and the import record decides which kind it is", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-record-"));
  const sha = (text: string) => { fs.writeFileSync(path.join(root, "t"), text); const h = record(root, { imports: [] }, { schema: "s", files: {}, added: { t: { sha256: "", reason: "r" } } }, () => "n").ledger.added!.t.sha256!; fs.rmSync(path.join(root, "t")); return h; };
  try {
    const imports = { imports: [{ files: [{ path: "src/a", sha256: sha("a") }, { path: "src/b", sha256: sha("b") }, { path: "src/gone", sha256: sha("g") }] }] };
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "src/a"), "a");
    fs.writeFileSync(path.join(root, "src/b"), "b2");
    fs.writeFileSync(path.join(root, "src/new"), "n");
    const before: Ledger = { schema: "s", files: { "src/b": { "imported-sha256": sha("b"), sha256: sha("b1"), reason: "Old." } } };
    const { ledger, changed } = record(root, imports, before, () => "New.");
    assert.deepEqual(ledger, { schema: "s",
      files: { "src/b": { "imported-sha256": sha("b"), sha256: sha("b2"), reason: "Old. New." } },
      added: { "src/new": { sha256: sha("n"), reason: "New." } },
      removed: { "src/gone": { "imported-sha256": sha("g"), reason: "New." } } });
    assert.deepEqual(changed.sort(), ["src/b", "src/gone", "src/new"]);
    assert.deepEqual(record(root, imports, ledger, () => "again").changed, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
