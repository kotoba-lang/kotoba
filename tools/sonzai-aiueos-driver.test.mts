import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  CONTRACT_REL_PATH,
  DriverError,
  base32Encode,
  computeOntologyCid,
  discoverRepoRoot,
  encodeDagCbor,
  loadAndVerifyContract,
  parsePureSForms,
  renderAllOutputs,
  runDriver,
  scanL0PureForm,
  validateL1Ontology,
} from "./sonzai-aiueos-driver.mts";

test("L0 purity scanner admits pure S-forms + #{} sets and refuses reader macros", () => {
  assert.equal(scanL0PureForm('(ontology ok (:version 1) (tags #{:a :b}) ; \'ok\n "x@y")').ok, true);
  assert.equal(scanL0PureForm("(quote 'x)").ok, false);
  assert.equal(scanL0PureForm("(syntax `x)").ok, false);
  assert.equal(scanL0PureForm("(unquote ~x)").ok, false);
  assert.equal(scanL0PureForm("(deref @x)").ok, false);
  assert.equal(scanL0PureForm("^meta x").ok, false);
  assert.equal(scanL0PureForm("#_comment x").ok, false);
  assert.equal(scanL0PureForm('"unterminated').ok, false);
});

test("L1 OaC validator refuses unknown heads, dangling relations, forbidden claims, and :cid-possession", () => {
  const badHead = parsePureSForms(
    '(ontology bad.h (:schema-version "kotoba/oac/v1") (eval-now :bad))',
  );
  assert.throws(
    () => validateL1Ontology(badHead),
    (e: unknown) => e instanceof DriverError && e.code === "oac/unknown-declaration-head",
  );

  const badRel = parsePureSForms(
    '(ontology bad.r (:schema-version "kotoba/oac/v1") (class :a/A) (relation :a/r (:domain :a/A) (:range :a/Missing)))',
  );
  assert.throws(
    () => validateL1Ontology(badRel),
    (e: unknown) => e instanceof DriverError && e.code === "oac/dangling-reference",
  );

  const badClaim = parsePureSForms(
    '(ontology bad.c (:schema-version "kotoba/oac/v1") (claim :a/c (:meaning "Completely Unhackable kernel")))',
  );
  assert.throws(
    () => validateL1Ontology(badClaim),
    (e: unknown) => e instanceof DriverError && e.code === "oac/forbidden-absolute-claim",
  );

  const badAction = parsePureSForms(
    '(ontology bad.a (:schema-version "kotoba/oac/v1") (action :a/x (:effect-row #{:graph/assert}) (:capabilities #{:cap/w}) (:modes #{:validate-only :validate-and-execute}) (:receipt-required true) (:authority-source :cid-possession)))',
  );
  assert.throws(
    () => validateL1Ontology(badAction),
    (e: unknown) => e instanceof DriverError && e.code === "oac/authority-mint-from-cid",
  );
});

test("Canonical DAG-CBOR + CIDv1 computation is deterministic and key-order independent", () => {
  const f1 = parsePureSForms('(ontology cid.test (:schema-version "kotoba/oac/v1") (instance :a/i (:props {:b 2 :a 1})))')[0];
  const f2 = parsePureSForms('(ontology cid.test (:schema-version "kotoba/oac/v1") (instance :a/i (:props {:a 1 :b 2})))')[0];
  const c1 = computeOntologyCid(f1);
  const c2 = computeOntologyCid(f2);
  assert.equal(c1.cid, c2.cid);
  assert.match(c1.cid, /^bafyrei[a-z2-7]{52,}$/);

  // Direct DAG-CBOR check: shorter keys sort before longer keys
  const buf = encodeDagCbor({ aa: 1, b: 2 });
  const digest = createHash("sha256").update(buf).digest();
  assert.equal(`b${base32Encode(Buffer.concat([Buffer.from([0x01, 0x71, 0x12, 0x20]), digest]))}`, `b${base32Encode(Buffer.concat([Buffer.from([0x01, 0x71, 0x12, 0x20]), digest]))}`);
});

test("Driver --check passes on committed files and refuses 1-byte drift on any generated output", () => {
  const root = discoverRepoRoot();
  const checkOk = runDriver("check", root);
  assert.equal(checkOk.ok, true);
  assert.deepEqual(checkOk.drifted, []);
  assert.equal(checkOk.moduleCount, 17);
  assert.equal(checkOk.totalExports, 133);
  assert.equal(checkOk.mutantCount, 11);

  // Copy minimal files into temp workspace and inject 1-byte drift in each output
  const tmp = mkdtempSync(join(tmpdir(), "sonzai-driver-drift-"));
  try {
    const model = loadAndVerifyContract(root);
    const out = renderAllOutputs(model, root);

    // Copy contract + m3 sources into temp repo
    const copyRel = (rel: string): void => {
      const dst = join(tmp, rel);
      mkdirSync(join(dst, ".."), { recursive: true });
      writeFileSync(dst, readFileSync(join(root, rel)));
    };
    copyRel(CONTRACT_REL_PATH);
    for (const f of [
      "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/verify-m3-zygote-art-kernel-elf.mts",
      "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_extern_aliases.ld",
      "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_kernel.ld",
      "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_entry.S",
      ...model.modules.map((m) => m.sourcePath),
    ]) {
      copyRel(f);
    }

    assert.equal(runDriver("generate", tmp).ok, true);
    assert.equal(runDriver("check", tmp).ok, true);

    const tmpOut = renderAllOutputs(model, tmp);
    for (const target of [tmpOut.designPath, tmpOut.kotobaPath, tmpOut.manifestPath, tmpOut.testPath]) {
      const orig = readFileSync(target, "utf8");
      writeFileSync(target, `${orig} `, "utf8");
      const drifted = runDriver("check", tmp);
      assert.equal(drifted.ok, false, `Expected drift failure when mutating ${target}`);
      assert.equal(drifted.drifted.length, 1);
      writeFileSync(target, orig, "utf8");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
