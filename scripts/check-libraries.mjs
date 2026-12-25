import strict from "node:assert/strict";
import { createHash } from "node:crypto";
import nodeFs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Every library is checked and every problem is printed: one gap must not hide
// the state of the other libraries (KOTOBA-1090).
const problems = [];
const soft = check => (...args) => {
  try { check(...args); } catch (error) { 
    // The line of the failed check, for the assertions without a message.
    const line = error.stack.split("\n").filter(frame => frame.includes("check-libraries.mjs:"))[1]?.match(/:(\d+):\d+\)?$/)?.[1];
    problems.push(`line ${line}: ${String(error).split("\n").slice(0, 6).join("\n")}`);
  }
};
const assert = Object.fromEntries(["ok", "equal", "notEqual", "deepEqual", "match", "doesNotMatch", "throws"].map(name => [name, soft(strict[name])]));
// A named file that is missing is one more problem, not the end of the run.
const orProblem = (call, instead) => (...args) => {
  try { return call(...args); } catch (error) { problems.push(error.message); return instead(...args); }
};
const fs = { ...nodeFs,
  readFileSync: orProblem(nodeFs.readFileSync, (_file, encoding) => encoding ? "" : Buffer.alloc(0)),
  lstatSync: orProblem(nodeFs.lstatSync, () => ({ isFile: () => false, isDirectory: () => false, mode: 0 })),
  statSync: orProblem(nodeFs.statSync, () => ({ isFile: () => false, isDirectory: () => false, mode: 0 })) };
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const readJSON = file => JSON.parse(fs.readFileSync(file, "utf8"));
const shaPattern = /^[0-9a-f]{64}$/;
let origins = 0;
let files = 0;
const ids = fs.readdirSync(path.join(repo, "lib"))
  .filter(id => fs.existsSync(path.join(repo, "lib", id, "imports.json"))).sort();
const catalogIDs = [...fs.readFileSync(path.join(repo, "lib/catalog.edn"), "utf8")
  .matchAll(/:id\s+"([^"]+)"/g)].map(match => match[1]).sort();
assert.deepEqual(ids, catalogIDs, "every catalog package must have a checked import inventory");
const hostNamespaces = new Map();
// Namespaces that two libraries define with different contents, each with its
// reason. Byte-identical copies cannot disagree and need no entry.
const duplicates = readJSON(path.join(repo, "lib/duplicate-namespaces.json"));
assert.equal(duplicates.schema, "kotoba.library-duplicate-namespaces.v1");
const recorded = (namespace, file) => duplicates.duplicates.some(row => row.namespace === namespace && row.reason?.trim() && row.paths.includes(`lib/${file}`));

for (const id of ids) {
  const root = path.join(repo, "lib", id);
  const provenance = readJSON(path.join(root, "imports.json"));
  const changes = readJSON(path.join(root, "local-changes.json"));
  assert.equal(provenance.schema, "kotoba.library-imports.v1");
  assert.equal(changes.schema, "kotoba.library-local-changes.v1");
  const seen = new Map();
  const usedChanges = new Set();
  const removals = new Set();
  for (const origin of provenance.imports) {
    assert.match(origin.commit, /^[0-9a-f]{40}$/);
    assert.match(origin.tree, /^[0-9a-f]{40}$/);
    // network-awai origins (KOTOBA-959) are private repositories published here.
    const org = /^network-awai\//.test(origin.repo) || origin.url.startsWith("https://github.com/network-awai/")
      ? "network-awai" : "kotoba-lang";
    assert.equal(origin.url, `https://github.com/${org}/${origin.repo}.git`);
    assert.ok(origin.files.some(file => file.source === "LICENSE") || changes.added?.LICENSE,
              `${origin.repo}: license missing`);
    for (const file of origin.files) {
      assert.match(file.sha256, shaPattern);
      const destination = path.resolve(root, file.path);
      assert.ok(destination.startsWith(root + path.sep), `unconfined import: ${file.path}`);
      const removal = changes.removed?.[file.path];
      if (removal) {
        // A deleted import keeps its record, and the file may not come back unnoticed.
        assert.equal(removal["imported-sha256"], file.sha256);
        assert.ok(removal.reason?.trim(), `unexplained removal: ${file.path}`);
        assert.ok(!fs.existsSync(destination), `${id}/${file.path}: recorded as removed but present`);
        seen.set(file.path, file.sha256);
        removals.add(file.path);
        continue;
      }
      assert.ok(fs.lstatSync(destination).isFile(), `not a regular file: ${destination}`);
      const previous = seen.get(file.path);
      assert.ok(!previous || previous === file.sha256, `conflicting source origins: ${file.path}`);
      seen.set(file.path, file.sha256);
      const change = changes.files[file.path];
      if (change) {
        usedChanges.add(file.path);
        assert.equal(change["imported-sha256"], file.sha256);
        assert.ok(change.reason?.trim(), `unexplained local change: ${file.path}`);
        assert.match(change.sha256, shaPattern);
      }
      assert.equal(digest(fs.readFileSync(destination)), change?.sha256 ?? file.sha256,
                   `${id}/${file.path}: source drift needs an explicit local-change record`);
      assert.equal(Boolean(fs.statSync(destination).mode & 0o111), file.mode === "100755",
                   `${id}/${file.path}: executable mode changed`);
      files++;
    }
    origins++;
  }
  assert.deepEqual([...usedChanges].sort(), Object.keys(changes.files).sort(), "unused local-change entry");
  assert.deepEqual([...removals].sort(), Object.keys(changes.removed ?? {}).sort(), "unused removal entry");
  for (const [file, addition] of Object.entries(changes.added ?? {})) {
    const destination = path.resolve(root, file);
    assert.ok(destination.startsWith(root + path.sep), `unconfined addition: ${file}`);
    assert.ok(!seen.has(file), `imported source mislabeled as an addition: ${file}`);
    assert.ok(addition.reason?.trim(), `unexplained addition: ${file}`);
    assert.match(addition.sha256, shaPattern);
    assert.ok(fs.lstatSync(destination).isFile(), `non-regular addition: ${file}`);
    assert.equal(digest(fs.readFileSync(destination)), addition.sha256, `added source drift: ${file}`);
  }
  // A deterministic source inventory digest, NOT a fabricated package CID or
  // DefCID. It covers implementation and dependency declarations, not repo HEAD.
  // A library that is .kotoba only has no deps.edn.
  const implementationFiles = ["deps.edn"].filter(file => fs.existsSync(path.join(root, file)));
  const collect = directory => {
    if (!fs.existsSync(path.join(root, directory))) return;
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relative = `${directory}/${entry.name}`;
      if (entry.isDirectory()) collect(relative);
      else {
        assert.ok(entry.isFile(), `${id}/${relative}: non-regular source`);
        // A portable .cljc source may be written here (kotoba.ontologyViz); an
        // imported one is renamed, so it needs its own addition record.
        assert.ok(!/\.(clj|cljs|cljc)$/.test(relative) || (relative.endsWith(".cljc") && !seen.has(relative) && changes.added?.[relative]),
                  `${id}/${relative}: imported Clojure-family sources must use .cljk`);
        implementationFiles.push(relative);
        assert.ok(seen.has(relative) || changes.added?.[relative],
                  `${id}/${relative}: source has no origin or explicit addition record`);
        if (relative.startsWith("src/") && relative.endsWith(".cljk")) {
          const namespace = fs.readFileSync(path.join(root, relative), "utf8")
            .match(/\(ns\s+([^\s()]+)/)?.[1];
          if (namespace) {
            const other = hostNamespaces.get(namespace), here = `${id}/${relative}`;
            assert.ok(!other || (recorded(namespace, other) && recorded(namespace, here)) ||
                      digest(fs.readFileSync(path.join(repo, "lib", other))) === digest(fs.readFileSync(path.join(root, relative))),
                      `${namespace}: duplicate active host source in ${other} and ${here}`);
            hostNamespaces.set(namespace, here);
          }
        }
      }
    }
  };
  collect("src");
  collect("kotoba");
  collect("compiled");
  const source = implementationFiles.sort().map(file =>
      [file, digest(fs.readFileSync(path.join(root, file)))]);
  console.log(`${id}: ${provenance.imports.length} source origins; source-sha256:${digest(JSON.stringify(source))}`);
}

// All imported suites have exactly one registered host. "jvm-only" suites come
// from a .clj source and are executed by run-library-jvm-tests; "portable" ones
// share one SCI process in run-library-tests; "per-library" ones run on SCI in a
// process of their own library, by measure-library-tests.mts. A null namespace
// marks a script that is run as a file.
const suites = readJSON(path.join(repo, "lib/test-suites.json"));
assert.equal(suites.schema, "kotoba.library-test-suites.v1");
const jvmRunner = ["run-library-jvm-tests.cljk", "run-library-async-tests.cljk"]
  .map(file => fs.readFileSync(path.join(repo, "scripts", file), "utf8")).join("\n");
const runner = fs.readFileSync(path.join(repo, "scripts/run-library-tests.cljk"), "utf8");
const registered = new Set();
for (const id of ids) {
  const tests = path.join(repo, "lib", id, "test");
  if (!fs.existsSync(tests)) continue;
  const visit = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/_test\.clj[ck]$/.test(entry.name)) {
        const relative = path.relative(tests, file);
        const fullPath = path.relative(repo, file);
        const jvm = suites["jvm-only"].find(row => row.path === fullPath);
        const portable = suites.portable.find(row => row.path === fullPath);
        const own = suites["per-library"].find(row => row.path === fullPath);
        assert.equal([jvm, portable, own].filter(Boolean).length, 1, `${fullPath}: choose exactly one test host`);
        registered.add(fullPath);
        if (own) {
          assert.equal(fs.readFileSync(file, "utf8").match(/^\(ns\s+(?:\^\S+\s+)?([^\s()]+)/m)?.[1], own.namespace ?? undefined,
                       `${fullPath}: registered under another namespace`);
          continue;
        }
        if (jvm) {
          const origins = fs.readFileSync(path.join(repo, "lib", id, "cljk-origin.edn"), "utf8");
          assert.ok(origins.includes(`"test/${relative}" ".clj"`), `${fullPath}: no JVM-only origin`);
          assert.ok(jvmRunner.includes(`[${jvm.namespace}]`) && jvmRunner.includes(`'${jvm.namespace}`));
          continue;
        }
        const source = fs.readFileSync(file, "utf8");
        const namespace = source.match(/\(ns\s+([^\s()]+)/)?.[1];
        assert.ok(namespace, `${file}: missing test namespace`);
        assert.ok(runner.includes(`[${namespace}]`), `${namespace}: not required`);
        assert.ok(runner.includes(`'${namespace}`), `${namespace}: not executed`);
      }
    }
  };
  visit(tests);
}
assert.deepEqual([...registered].sort(), [...suites.portable, ...suites["jvm-only"], ...suites["per-library"]].map(row => row.path).sort(),
                 "test registry contains a missing or duplicate suite");
console.log(`libraries: ${origins} pinned origins, ${files} imported files, portable test inventory verified`);

// Compatibility modules derived from a licensed owner are not imports from
// license-less split repositories. Bind each output to the original owner's
// exact source and license. The portable/JVM suite also compares the actual
// definition forms and the namespace's permitted dependency bindings.
const derivedRoot = path.join(repo, "lib/kotoba.lsp");
const derivations = readJSON(path.join(derivedRoot, "derivations.json"));
assert.equal(derivations.schema, "kotoba.library-source-derivations.v1");
assert.equal(derivations.derivations.length, 12);
const derivedOrigins = readJSON(path.join(derivedRoot, "imports.json")).imports;
const derivedChanges = readJSON(path.join(derivedRoot, "local-changes.json"));
const derivedPaths = new Set();
for (const row of derivations.derivations) {
  assert.ok(!derivedPaths.has(row.path), "duplicate derived output");
  derivedPaths.add(row.path);
  assert.equal(row.path, `src/${row.namespace.replaceAll(".", "/").replaceAll("-", "_")}.cljk`);
  const input = row["licensed-origin"];
  assert.equal(input.repository, "kotoba-lang/lsp");
  const owner = derivedOrigins.find(origin => origin.repo === "lsp" && origin.commit === input.commit);
  assert.ok(owner, "derived source does not name the imported licensed owner");
  for (const kind of ["source", "license"]) {
    const original = owner.files.find(file => file.source === input[kind]);
    assert.ok(original, "derived input is absent from the owner inventory");
    assert.equal(input[`${kind}-sha256`], original.sha256, "derived input is not the immutable owner input");
    const bytes = fs.readFileSync(path.join(derivedRoot, original.path));
    if (kind === "license" && digest(bytes) !== original.sha256) {
      // As with other imported LICENSE files, only an inherited empty final
      // line may be removed. The exact original is retained in the bundle.
      assert.equal(digest(Buffer.concat([bytes, Buffer.from("\n")])), original.sha256,
                   "licensed derivation input drift");
    } else assert.equal(digest(bytes), original.sha256, "licensed derivation input drift");
  }
  assert.equal(input.license, "LICENSE");
  assert.equal(input.source, "src/kotoba/lang/lsp.cljk");
  const output = path.resolve(derivedRoot, row.path);
  assert.ok(output.startsWith(derivedRoot + path.sep), "unconfined derived output");
  assert.equal(digest(fs.readFileSync(output)), row.sha256, "derived output drift");
  assert.equal(derivedChanges.added[row.path]?.sha256, row.sha256, "derived output addition binding drift");
  const compatibility = row["reviewed-compatibility"];
  assert.match(compatibility.commit, /^[0-9a-f]{40}$/);
  assert.match(compatibility["source-sha256"], shaPattern);
  assert.equal(compatibility["normalized-implementation-equal"], true);
  assert.equal(compatibility["source-imported"], false);
  assert.ok(!derivedOrigins.some(origin => `kotoba-lang/${origin.repo}` === compatibility.repository),
            "license-less compatibility input mislabeled as a source import");
}
console.log("licensed owner derivations: 12 compatibility modules bound to original source and license");

// Retirement eligibility is bound to reviewed default-source bytes, not just
// an old import commit. The live archive operation must still recheck GitHub
// and local WIP; this offline gate does not perform repository mutations.
const migrations = readJSON(path.join(repo, "lib/repository-migrations.json"));
const reviews = readJSON(path.join(repo, "lib/branch-reviews.json"));
// Checked below: each of these files is absent and bound by its digest.
const retiredPaths = new Set(readJSON(path.join(repo, "ontology/runtime-adapter-records.json"))
  .adapters.flatMap(adapter => adapter["retired-files"].map(file => file.path)));
assert.equal(migrations.schema, "kotoba.library-repository-migrations.v1");
// One row per kotoba-lang repository, also where two libraries took files from
// it. The network-awai origins stay live private repositories and never retire.
const importedRepos = [...new Set(ids.flatMap(id => readJSON(path.join(repo, "lib", id, "imports.json"))
  .imports.filter(origin => origin.url.startsWith("https://github.com/kotoba-lang/"))
  .map(origin => `kotoba-lang/${origin.repo}`)))].sort();
assert.deepEqual(migrations.repositories.map(row => row.repo).sort(), importedRepos);
for (const row of migrations.repositories) {
  assert.match(row["reviewed-default-commit"], /^[0-9a-f]{40}$/);
  assert.ok(ids.some(id => row.destination === `lib/${id}`));
  assert.ok(["hold", "archive-after-main-verification"].includes(row.disposition));
  assert.equal(row.disposition === "hold", row.holds.length > 0);
  if (row.disposition === "hold") continue;
  const root = path.join(repo, row.destination);
  const ledger = readJSON(path.join(root, "local-changes.json")), changes = ledger.files;
  const inventory = readJSON(path.join(root, "imports.json")).imports
    .filter(origin => `kotoba-lang/${origin.repo}` === row.repo).flatMap(origin => origin.files);
  // Some repositories held only pages, lexicons or contracts.
  assert.ok(row["current-source-files"].length > 0 || !inventory.some(file => /^(src|test|kotoba)\//.test(file.source)),
            `${row.repo}: no reviewed source files`);
  for (const reviewed of row["current-source-files"]) {
    // A reviewed file that moved here is the inventory's file with the same
    // source and bytes; one that was retired is bound by its own record.
    const file = fs.existsSync(path.join(root, reviewed.path)) ? reviewed
      : inventory.find(entry => entry.source === reviewed.source && entry.sha256 === reviewed.sha256) ?? reviewed;
    if (ledger.removed?.[file.path]?.["imported-sha256"] === reviewed.sha256) continue;
    if (retiredPaths.has(`${row.destination}/${file.path}`)) continue;
    const destination = path.resolve(root, file.path);
    assert.ok(destination.startsWith(root + path.sep));
    const actual = digest(fs.readFileSync(destination));
    const approved = changes[file.path];
    const adaptedDefault = reviews.reviews.some(review => review.repo === row.repo &&
      review.decision !== "hold" && review["source-sha256"]?.[file.source] === file.sha256 &&
      review["integrated-files"]?.some(output =>
        output.path === `${row.destination}/${file.path}` && output.sha256 === actual));
    assert.ok(actual === file.sha256 ||
      (approved?.["imported-sha256"] === file.sha256 && approved.sha256 === actual) || adaptedDefault,
      `${row.repo}/${file.source}: reviewed default source is no longer integrated`);
    assert.equal(Boolean(fs.statSync(destination).mode & 0o111), file.mode === "100755");
  }
}
console.log(`repository migrations: ${migrations.repositories.filter(row => row.disposition !== "hold").length} eligible; held repositories retained`);

// A reviewed branch is bound to exact source bytes and its retained tip.
// A prose decision cannot silently authorize different branch contents.
assert.equal(reviews.schema, "kotoba.library-branch-reviews.v1");
for (const review of reviews.reviews) {
  assert.match(review.commit, /^[0-9a-f]{40}$/);
  assert.ok(["integrate", "superseded", "hold"].includes(review.decision));
  assert.ok(review.reason?.trim());
  if (review.decision === "hold") continue;
  for (const removed of review["removed-destinations"] ?? []) {
    const destination = path.resolve(repo, removed);
    assert.ok(destination.startsWith(repo + path.sep));
    assert.ok(!fs.existsSync(destination), "retired predecessor was restored");
  }
  const migration = migrations.repositories.find(row => row.repo === review.repo);
  assert.ok(migration, `reviewed branch without source migration: ${review.repo}`);
  assert.ok(migration["reviewed-branches"].some(row => row.commit === review.commit && row.branch === review.branch));
  if (review["integrated-files"]) {
    // Adapted ports retain the exact reviewed input beside separately bound
    // output bytes. Neither a prose decision nor an output hash alone proves
    // which immutable branch was reviewed.
    for (const file of review.files) {
      const snapshot = review["source-snapshots"]?.[file];
      assert.ok(snapshot?.startsWith(`${migration.destination}/provenance/branches/${review.commit}/`));
      const source = path.resolve(repo, snapshot);
      assert.ok(source.startsWith(repo + path.sep));
      assert.ok(fs.lstatSync(source).isFile());
      let bytes = fs.readFileSync(source);
      if (review["source-snapshot-encoding"] === "base64") {
        const encoded = bytes.toString("utf8").trimEnd();
        bytes = Buffer.from(encoded, "base64");
        assert.equal(bytes.toString("base64"), encoded, "noncanonical branch snapshot");
      } else {
        assert.equal(review["source-snapshot-encoding"], undefined);
      }
      assert.equal(digest(bytes), review["source-sha256"][file]);
      assert.ok(review["integrated-files"].some(row => row.sources.includes(file)),
                `${review.repo}/${file}: reviewed intent has no integrated destination`);
    }
    for (const file of review["integrated-files"]) {
      const destination = path.resolve(repo, file.path);
      assert.ok(destination.startsWith(repo + path.sep));
      assert.ok(file.reason?.trim() && file.sources.length > 0);
      assert.ok(file.sources.every(source => review.files.includes(source)));
      assert.match(file.sha256, shaPattern);
      // A retired output keeps its reviewed digest; the profile-record check
      // below binds it to the record that replaced it.
      if (review["retired-by"]) {
        assert.ok(!fs.existsSync(destination), "retired branch output was restored");
        continue;
      }
      assert.ok(fs.lstatSync(destination).isFile());
      assert.equal(digest(fs.readFileSync(destination)), file.sha256,
                   `${review.repo}@${review.commit}: adapted source drift`);
    }
    continue;
  }
  for (const file of review.files) {
    const source = path.resolve(repo, migration.destination, file);
    assert.ok(source.startsWith(path.resolve(repo, migration.destination) + path.sep));
    assert.equal(digest(fs.readFileSync(source)), review["source-sha256"][file],
                 `${review.repo}@${review.commit}: reviewed source changed`);
  }
}

// Retired worktrees keep their exact original input, independently of the
// corrected implementation. A local-change receipt cannot erase WIP history.
const worktrees = readJSON(path.join(repo, "lib/worktree-reviews.json"));
assert.equal(worktrees.schema, "kotoba.library-worktree-reviews.v1");
assert.deepEqual(worktrees.reviews.map(review => review.id).sort(),
  migrations.repositories.flatMap(row => row["reviewed-worktrees"] ?? []).sort(), "worktree review inventory mismatch");
const snapshotBytes = (snapshot, expected, prefix) => {
  assert.ok(snapshot.startsWith(prefix + "/"), "unconfined retained input");
  const source = path.resolve(repo, snapshot);
  assert.ok(source.startsWith(repo + path.sep));
  assert.ok(fs.lstatSync(source).isFile(), "non-regular retained input");
  const encoded = fs.readFileSync(source, "utf8").trimEnd();
  const bytes = Buffer.from(encoded, "base64");
  assert.equal(bytes.toString("base64"), encoded, "noncanonical retained input");
  assert.match(expected, shaPattern);
  assert.equal(digest(bytes), expected, "retained worktree input drift");
};
for (const review of worktrees.reviews) {
  assert.match(review.id, /^[a-z0-9-]+$/);
  assert.match(review["base-commit"], /^[0-9a-f]{40}$/);
  assert.ok(review.reason?.trim());
  const migration = migrations.repositories.find(row => row.repo === review.repo);
  assert.ok(migration);
  const prefix = `${migration.destination}/provenance/worktrees/${review.id}`;
  for (const kind of ["base", "source", "diff"]) {
    snapshotBytes(review[`${kind}-snapshot`], review[`${kind}-sha256`], prefix);
  }
  assert.ok(review["integrated-files"].length > 0);
  for (const output of review["integrated-files"]) {
    const destination = path.resolve(repo, output.path);
    assert.ok(destination.startsWith(repo + path.sep));
    assert.equal(digest(fs.readFileSync(destination)), output.sha256, "reviewed worktree output drift");
  }
}

// KOTOBA-262 (owner decision 2026-12-16): no Hermes dependency. The resident
// agent profiles are Kotoba OaC data; every retired profile file stays bound
// by its digest, and no hermes/ profile tree may return.
const profileRecords = readJSON(path.join(repo, "ontology/agent-profile-records.json"));
assert.equal(profileRecords.schema, "kotoba.agent-profile-records.v1");
assert.equal(profileRecords.ontology, "ontology/agent-profiles.kotoba");
assert.match(profileRecords["retired-from-commit"], /^[0-9a-f]{40}$/);
assert.match(fs.readFileSync(path.join(repo, profileRecords.ontology), "utf8"),
  /\(ontology kotoba\.agent-profiles\.oac[\s\S]*\(:schema-version "kotoba\/oac\/v1"\)/, "agent profile ontology missing");
const retiredProfileFiles = new Map();
const bindRetired = row => {
  assert.match(row.sha256, shaPattern);
  assert.ok(!retiredProfileFiles.has(row.path), "duplicate retired profile file");
  retiredProfileFiles.set(row.path, row.sha256);
};
for (const home of profileRecords.homes) {
  assert.ok(home === "hermes" || /^lib\/kotoba\.[A-Za-z0-9]+\/hermes$/.test(home));
  assert.ok(!fs.existsSync(path.join(repo, home)), `retired Hermes profile tree was restored: ${home}`);
}
for (const row of profileRecords["retired-home-files"]) bindRetired(row);
const profileKeys = new Set();
for (const profile of profileRecords.profiles) {
  assert.match(profile.id, /^[a-z][a-z0-9-]+$/);
  assert.ok(profileRecords.homes.includes(profile.home));
  assert.ok(!profileKeys.has(`${profile.home}/${profile.id}`), "duplicate agent profile");
  profileKeys.add(`${profile.home}/${profile.id}`);
  assert.ok(profile["retired-files"].length > 0);
  for (const row of profile["retired-files"]) {
    assert.ok(row.path.startsWith(`${profile.home}/profiles/${profile.id}/`));
    bindRetired(row);
  }
  for (const job of profile.jobs) {
    assert.ok(job.id && job.name && job.schedule, "incomplete scheduled job record");
    for (const pin of ["model", "provider", "base_url"]) assert.equal(job[pin], undefined, "job record pins an inference rail");
  }
}
for (const review of reviews.reviews.filter(review => review["retired-by"])) {
  assert.equal(review["retired-by"], profileRecords.ontology);
  for (const output of review["integrated-files"]) {
    assert.equal(retiredProfileFiles.get(output.path), output.sha256, "retired branch output is not bound to a profile record");
  }
}
console.log(`retained worktrees: ${worktrees.reviews.length}; agent profiles as OaC records: ${profileRecords.profiles.length}`);
// KOTOBA-262 stage 4: the Hermes plugin, the kuro Hermes host and the Hermes
// receipt gate and A/B harness are retired into Kotoba OaC records. Each
// retired file stays bound by its digest and may not return.
const adapterRecords = readJSON(path.join(repo, "ontology/runtime-adapter-records.json"));
assert.equal(adapterRecords.schema, "kotoba.runtime-adapter-records.v1");
assert.equal(adapterRecords.ontology, "ontology/agent-tools.kotoba");
assert.match(adapterRecords["retired-from-commit"], /^[0-9a-f]{40}$/);
assert.match(fs.readFileSync(path.join(repo, adapterRecords.ontology), "utf8"),
  /\(ontology kotoba\.agent-tools\.oac[\s\S]*\(:schema-version "kotoba\/oac\/v1"\)/, "agent tools ontology missing");
const retiredAdapterFiles = new Set();
for (const adapter of adapterRecords.adapters) {
  assert.ok(["library", "host-adapter", "receipt-gate", "benchmark-harness"].includes(adapter.kind));
  assert.ok(adapter.purpose?.trim() && adapter["retired-files"].length > 0, "incomplete runtime adapter record");
  assert.ok(!fs.existsSync(path.join(repo, adapter.path)), `retired runtime adapter was restored: ${adapter.path}`);
  for (const row of adapter["retired-files"]) {
    assert.match(row.sha256, shaPattern);
    assert.ok(!retiredAdapterFiles.has(row.path), "duplicate retired adapter file");
    retiredAdapterFiles.add(row.path);
    assert.ok(!fs.existsSync(path.join(repo, row.path)), `retired runtime adapter file was restored: ${row.path}`);
  }
}
assert.ok(!catalogIDs.some(id => /hermes/i.test(id)), "a Hermes package is back in the catalog");
console.log(`retired runtime adapters as OaC records: ${adapterRecords.adapters.length}`);
if (problems.length) {
  for (const problem of problems) console.error(problem);
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
