import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-provenance-"));
try {
  fs.cpSync(path.join(repo, "lib"), path.join(temporary, "lib"), { recursive: true });
  fs.cpSync(path.join(repo, "ontology"), path.join(temporary, "ontology"), { recursive: true });
  fs.mkdirSync(path.join(temporary, "scripts"));
  const checker = path.join(temporary, "scripts/check-libraries.mjs");
  fs.copyFileSync(path.join(repo, "scripts/check-libraries.mjs"), checker);
  for (const name of ["run-library-tests.cljk", "run-library-jvm-tests.cljk", "run-library-async-tests.cljk"]) {
    fs.copyFileSync(path.join(repo, "scripts", name), path.join(temporary, "scripts", name));
  }
  const check = () => spawnSync(process.execPath, [checker], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  const baseline = check();
  assert.equal(baseline.status, 0, baseline.stderr);
  const mutate = (relative, alter, message) => {
    const file = path.join(temporary, relative);
    const original = fs.readFileSync(file);
    try {
      fs.writeFileSync(file, alter(original));
      const result = check();
      assert.notEqual(result.status, 0, "mutation was accepted");
      assert.match(result.stderr, message);
    } finally { fs.writeFileSync(file, original); }
  };
  const reviews = JSON.parse(fs.readFileSync(path.join(temporary, "lib/branch-reviews.json"), "utf8"));
  const adapted = reviews.reviews.find(review => review["integrated-files"]);
  assert.ok(adapted, "exercise an adapted immutable branch");
  mutate(Object.values(adapted["source-snapshots"])[0],
         bytes => Buffer.concat([bytes, Buffer.from("; drift\n")]), /AssertionError/);
  mutate("lib/kotoba.async/src/kotoba/async.kotoba",
         bytes => Buffer.concat([bytes, Buffer.from("\n; changed facade\n")]), /added source drift/);
  const unexpected = path.join(temporary, "lib/kotoba.async/src/unreviewed.kotoba");
  fs.writeFileSync(unexpected, "(ns unreviewed)\n");
  try {
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no origin or explicit addition record/);
  } finally { fs.unlinkSync(unexpected); }

  const output = adapted["integrated-files"].find(file => file.path.includes("/src/"));
  const packageRoot = output.path.split("/").slice(0, 2).join("/");
  const relative = output.path.slice(packageRoot.length + 1);
  const changeFile = path.join(temporary, packageRoot, "local-changes.json");
  const originalChanges = fs.readFileSync(changeFile);
  const sourceFile = path.join(temporary, output.path);
  const originalSource = fs.readFileSync(sourceFile);
  try {
    const changed = Buffer.concat([originalSource, Buffer.from("\n; output drift\n")]);
    fs.writeFileSync(sourceFile, changed);
    const changes = JSON.parse(originalChanges);
    changes.files[relative].sha256 = createHash("sha256").update(changed).digest("hex");
    fs.writeFileSync(changeFile, JSON.stringify(changes));
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /adapted source drift/,
                 "local-change receipts cannot replace reviewed branch-output bindings");
  } finally {
    fs.writeFileSync(sourceFile, originalSource);
    fs.writeFileSync(changeFile, originalChanges);
  }
  const worktrees = JSON.parse(fs.readFileSync(path.join(temporary, "lib/worktree-reviews.json"), "utf8"));
  mutate(worktrees.reviews[0]["source-snapshot"],
    bytes => Buffer.concat([bytes, Buffer.from("invalid")]), /AssertionError/);
  mutate("lib/worktree-reviews.json", bytes => {
    const data = JSON.parse(bytes);
    data.reviews[0]["integrated-files"][0].sha256 = "0".repeat(64);
    return JSON.stringify(data);
  }, /reviewed worktree output drift/);
  mutate("lib/worktree-reviews.json", bytes => {
    const data = JSON.parse(bytes); data.reviews.pop();
    return JSON.stringify(data);
  }, /worktree review inventory mismatch/);
  // KOTOBA-262: a retired Hermes profile tree may not return, and a record may
  // not drop or rebind a retired file digest.
  fs.mkdirSync(path.join(temporary, "hermes/profiles/restored"), { recursive: true });
  try {
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /retired Hermes profile tree was restored/);
  } finally { fs.rmSync(path.join(temporary, "hermes"), { recursive: true, force: true }); }
  const retiredReview = reviews.reviews.find(review => review["retired-by"]);
  assert.ok(retiredReview, "exercise a retired branch output");
  mutate("ontology/agent-profile-records.json", bytes => {
    const data = JSON.parse(bytes);
    const target = retiredReview["integrated-files"][0].path;
    for (const profile of data.profiles) profile["retired-files"] = profile["retired-files"].filter(row => row.path !== target);
    return JSON.stringify(data);
  }, /retired branch output is not bound to a profile record/);
  mutate("ontology/agent-profile-records.json", bytes => {
    const data = JSON.parse(bytes); data.profiles[0].jobs[0].model = "pinned/model";
    return JSON.stringify(data);
  }, /job record pins an inference rail/);
  // KOTOBA-262 stage 4: a retired runtime adapter may not return.
  const restored = path.join(temporary, "lib/kotoba.kuro/src/kuro/host/hermes");
  fs.mkdirSync(restored, { recursive: true });
  try {
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /retired runtime adapter was restored/);
  } finally { fs.rmSync(restored, { recursive: true, force: true }); }
  mutate("ontology/runtime-adapter-records.json", bytes => {
    const data = JSON.parse(bytes); data.adapters[0]["retired-files"] = [];
    return JSON.stringify(data);
  }, /incomplete runtime adapter record/);
  mutate("lib/kotoba.lsp/derivations.json", bytes => {
    const data = JSON.parse(bytes);
    data.derivations[0]["licensed-origin"].repository = "kotoba-lang/lsp-position";
    return JSON.stringify(data);
  }, /AssertionError/);
  mutate("lib/kotoba.lsp/derivations.json", bytes => {
    const data = JSON.parse(bytes);
    data.derivations[0]["licensed-origin"]["license-sha256"] = "0".repeat(64);
    return JSON.stringify(data);
  }, /derived input is not the immutable owner input/);
  mutate("lib/kotoba.lsp/derivations.json", bytes => {
    const data = JSON.parse(bytes);
    data.derivations[0]["reviewed-compatibility"]["source-imported"] = true;
    return JSON.stringify(data);
  }, /AssertionError/);
  console.log("library provenance: thirteen source/receipt/rail/derivation mutation refusals passed");
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
