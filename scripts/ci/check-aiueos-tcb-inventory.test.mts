import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  documentDigest,
  parseEdn,
  verifyAiueosTcbInventory,
} from "./check-aiueos-tcb-inventory.mts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

async function withTempAiueosCopy(fn: (root: string, aiueosRoot: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "kotoba-aiueos-tcb-"));
  const aiueosRoot = join(dir, "lib/kotoba.aiueos");
  try {
    await cp(join(REPO_ROOT, "lib/kotoba.aiueos"), aiueosRoot, {
      recursive: true,
      filter: (src) => !src.includes("/os/aiueos/kotoba/") && !src.includes("/.nbb-deps"),
    });
    await fn(dir, aiueosRoot);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("checked-in lib/kotoba.aiueos TCB inventory, adoption, and build-identity verify cleanly", async () => {
  const result = await verifyAiueosTcbInventory(REPO_ROOT);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.files, 24);
  assert.equal(result.external, 11);
  assert.equal(result.classpath, 10);
  assert.equal(result.properties, 6);
  assert.equal(result.contentDigest, result.computedContentDigest);
  assert.equal(result.buildIdentityDigest, result.computedBuildIdentityDigest);
});

test("negative controls: digest drift, missing file, stale digest, duplicate path, missing boundary, adoption drift, unpinned mechanism", async () => {
  // 1. 1-byte source mutation -> digest-drift
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const target = join(aiueosRoot, "src/aiueos/tcb.cljk");
    await writeFile(target, `${await readFile(target, "utf8")}\n`, "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "digest-drift" && e.detail.path === "src/aiueos/tcb.cljk"));
  });

  // 2. Missing TCB source file -> missing-file
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    await unlink(join(aiueosRoot, "src/aiueos/entropy.cljk"));
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "missing-file" && e.detail.path === "src/aiueos/entropy.cljk"));
  });

  // 3. Role change without updating :tcb/content-digest -> as-of-stale
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const invPath = join(aiueosRoot, "qualification/tcb-inventory.edn");
    const txt = await readFile(invPath, "utf8");
    await writeFile(invPath, txt.replace(":role :security-entropy-provider", ":role :other-role"), "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "as-of-stale"));
  });

  // 4. Duplicate path in :tcb/files -> duplicate-path
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const invPath = join(aiueosRoot, "qualification/tcb-inventory.edn");
    const txt = await readFile(invPath, "utf8");
    const entry = '  {:path "src/aiueos/entropy.cljk" :role :security-entropy-provider\n   :sha256 "9598756ca4093a0fe8756d7c2bf878729a34545f2dfbe264f9a806d71f067323"}';
    await writeFile(invPath, txt.replace(entry, `${entry}\n${entry}`), "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "duplicate-path"));
  });

  // 5. Missing required boundary path -> required-tcb-path-missing
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const invPath = join(aiueosRoot, "qualification/tcb-inventory.edn");
    const txt = await readFile(invPath, "utf8");
    const entry = '  {:path "src/aiueos/entropy.cljk" :role :security-entropy-provider\n   :sha256 "9598756ca4093a0fe8756d7c2bf878729a34545f2dfbe264f9a806d71f067323"}\n';
    assert.ok(txt.includes(entry));
    await writeFile(invPath, txt.replace(entry, ""), "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "required-tcb-path-missing"));
  });

  // 6. security-adoption.edn mismatch -> external-adoption-drift
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const saPath = join(aiueosRoot, "security-adoption.edn");
    const txt = await readFile(saPath, "utf8");
    await writeFile(saPath, txt.replace(/:security\/git-sha "[0-9a-f]{40}"/, `:security/git-sha "${"f".repeat(40)}"`), "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "external-adoption-drift"));
  });

  // 7. build-identity.edn src/ mechanism omitted from :tcb/files -> property-mechanism-not-in-tcb
  await withTempAiueosCopy(async (root, aiueosRoot) => {
    const biPath = join(aiueosRoot, "qualification/build-identity.edn");
    const txt = await readFile(biPath, "utf8");
    const updated = txt.replace('"src/aiueos/tcb.cljk"', '"src/aiueos/tcb.cljk"\n               "src/aiueos/topic.cljk"');
    const invPath = join(aiueosRoot, "qualification/tcb-inventory.edn");
    const invTxt = await readFile(invPath, "utf8");
    const entry = '  {:path "src/aiueos/topic.cljk" :role :data-channel-isolation\n   :sha256 "984e9235043e601f860772e54ecd5f621fd566f03ff6b8ef90acef61da4ef05a"}\n';
    assert.ok(invTxt.includes(entry));
    await writeFile(biPath, updated, "utf8");
    await writeFile(invPath, invTxt.replace(entry, ""), "utf8");
    const res = await verifyAiueosTcbInventory(root);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.kind === "property-mechanism-not-in-tcb" && e.detail.path === "src/aiueos/topic.cljk"));
  });
});

test("canonical EDN documentDigest is order-insensitive for maps and sets", () => {
  const a = parseEdn('{:b 2 :a #{:z :a} :tcb/as-of "2026-08-29" :tcb/content-digest "old"}');
  const b = parseEdn('{:a #{:a :z} :b 2 :tcb/as-of "2026-12-31" :tcb/content-digest "new"}');
  assert.equal(
    documentDigest(a, [":tcb/as-of", ":tcb/content-digest"]),
    documentDigest(b, [":tcb/as-of", ":tcb/content-digest"]),
  );
});
