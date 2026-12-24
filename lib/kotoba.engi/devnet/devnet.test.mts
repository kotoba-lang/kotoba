// npm run test:devnet
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkEvidence } from "./evidence.mts";
import { engiDir } from "./kbb.mts";
import { runDevnet, type Evidence } from "./run-devnet.mts";

const recorded = (): Evidence =>
  JSON.parse(fs.readFileSync(path.join(engiDir, "docs/evidence/ordered-devnet-run.json"), "utf8"));

test("four replica processes order a transfer and record the fork in one state root", { timeout: 600_000 }, async () => {
  checkEvidence(await runDevnet());
});

test("the recorded run shows the same", () => checkEvidence(recorded()));

test("the check refuses a run that does not show it", () => {
  const broken: Array<[string, (e: Evidence) => void]> = [
    ["another state root", (e) => { e.replicas[2].stateRoot = "bafyother"; }],
    ["no fork record", (e) => { for (const r of e.replicas) r.forks[e.agents.alice] = []; }],
    ["one process answering twice", (e) => { e.replicas[1].pid = e.replicas[0].pid; }],
    ["a block without a quorum", (e) => { e.replicas[0].orderedBlocks[0].certificateSignatures = 2; }],
    ["no refusal before the vote", (e) => { e.replicas[0].refusedBlocks = []; }],
  ];
  for (const [name, breakIt] of broken) {
    const run = recorded();
    breakIt(run);
    assert.throws(() => checkEvidence(run), name);
  }
});
