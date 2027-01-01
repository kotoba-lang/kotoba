import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SPEC_CLAUSES } from "./spec-clauses.mts";

const read = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const words = (s: string): string => s.replace(/\s+/g, " ");

for (const c of SPEC_CLAUSES) test(`spec clause ${c.id}`, () => {
  assert.ok(words(read(c.spec)).includes(words(c.says)), `${c.spec} no longer says: ${c.says}`);
  for (const { path, has = [], lacks = [] } of c.code) {
    const code = read(path);
    for (const t of has) assert.ok(code.includes(t), `${path} no longer has: ${t}; compare ${c.spec}`);
    for (const t of lacks) assert.ok(!code.includes(t), `${path} now has: ${t}; correct ${c.spec}`);
  }
});

test("catalog: it has grown past the 21 package IDs of wave 2", () => {
  assert.match(words(read("docs/library-wave2.md")), /After this wave the catalog contained 21 package IDs and 58 exact aliases; it has grown since/);
  assert.ok((read("lib/catalog.edn").match(/\{:id "/g) ?? []).length > 21);
});

test("updates: an operation that the policy calls not built is not implemented in the app records", () => {
  for (const name of ["itonami-apps", "updates"]) {
    const record = JSON.parse(read(`lib/kotoba.aiueos/distributions/awai/dapps/${name}.json`)) as Record<string, unknown>;
    const operations = Object.values(record).filter(Array.isArray).flat().filter((o): o is { operation: string; state: string } => typeof o === "object" && o !== null && "operation" in o && "state" in o);
    assert.ok(operations.length > 0, name);
    for (const o of operations) if (/^(fetch|check|download|install)/.test(o.operation)) assert.equal(o.state, "not-implemented", `${name}: ${o.operation} is built; correct update-policy.json`);
  }
});
