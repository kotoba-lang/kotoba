import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { problems, repositories } from "./check-security-policy.mts";

const policy = readFileSync(new URL("../../SECURITY.md", import.meta.url), "utf8");
const alive = async () => 200;

test("the policy in this repository passes when its links answer", async () => {
  assert.deepEqual(await problems(policy, alive), []);
  assert.deepEqual(repositories(policy), ["https://github.com/kotoba-lang/kotoba"]);
});

test("a delegate that answers 404 is refused", async () => {
  const delegated = `${policy}\nSee https://github.com/kotoba-lang/security for more.\n`;
  const gone = async (url: string) => (url.endsWith("/security") ? 404 : 200);
  assert.deepEqual(await problems(delegated, gone), ["https://github.com/kotoba-lang/security answered 404, not 200"]);
});

test("no answer is not taken as an answer", async () => {
  assert.equal((await problems(policy, async () => 0)).length, 1);
});

test("the old policy, which sent reports to another repository, is refused", async () => {
  const old = policy.replaceAll("kotoba-lang/kotoba/security/advisories/new", "kotoba-lang/security/security/advisories/new");
  const found = await problems(old, alive);
  assert.equal(found.length, 2);
  assert.match(found.join("\n"), /another repository/);
});

test("response times and supported versions have to be stated", async () => {
  for (const heading of ["## Response times", "## Supported versions"]) {
    assert.deepEqual(await problems(policy.replace(heading, "## Other"), alive), [`section missing: ${heading}`]);
  }
});
