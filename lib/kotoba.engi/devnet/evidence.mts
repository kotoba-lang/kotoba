// What a run of the deployment has to show, checked against its answers. The
// same check runs on a live run and on the recorded one (devnet.test.mts).
import assert from "node:assert/strict";
import type { Evidence } from "./run-devnet.mts";

const same = <T>(values: T[], what: string): T => {
  for (const value of values) assert.deepEqual(value, values[0], `${what} differs between replicas`);
  return values[0];
};

export function checkEvidence(run: Evidence): void {
  const { agents, entries, replicas } = run;
  const quorum = 3;

  assert.equal(replicas.length, 4);
  const pids = [...replicas.map((r) => r.pid), run.clientPid];
  assert.equal(new Set(pids).size, 5, "every replica and the client is its own process");
  assert.deepEqual([...pids].sort(), run.processes.map((p) => p.pid).sort(), "the processes that were started are the ones that answered");
  assert.equal(new Set(replicas.map((r) => r.did)).size, 4, "every replica has its own key");

  // One committed height, one block, one state root.
  same(replicas.map((r) => r.height), "height");
  same(replicas.map((r) => r.blockHash), "block hash");
  assert.match(same(replicas.map((r) => r.stateRoot), "state root"), /^bafy/);
  const heads = same(replicas.map((r) => r.heads), "heads");
  const forks = same(replicas.map((r) => r.forks), "forks");
  const balances = same(replicas.map((r) => r.balances), "balances");

  // Each ordered entry is in exactly one block, certified by a quorum.
  const ordered = same(replicas.map((r) => r.orderedBlocks.map(({ height, blockHash, proposals }) => ({ height, blockHash, proposals }))), "order");
  for (const replica of replicas) {
    for (const block of replica.orderedBlocks) assert.ok(block.certificateSignatures >= quorum, `block ${block.height} has ${block.certificateSignatures} signatures`);
  }
  const heightOf = (id: string): number | undefined => {
    const found = ordered.filter((b) => b.proposals.includes(id));
    assert.ok(found.length <= 1, `${id} is ordered twice`);
    return found[0]?.height;
  };

  // The transfer committed: both halves are the heads of their chains.
  assert.deepEqual(heads[agents.alice], { entry: entries.committedDebit, seq: 1 });
  assert.deepEqual(heads[agents.bob], { entry: entries.committedCredit, seq: 1 });
  assert.equal(heads[agents.carol], null);
  assert.deepEqual(balances, { [agents.alice]: -40, [agents.bob]: 40, [agents.carol]: 0 });

  // The second advance from the same head: ordered later, refused, recorded.
  const forkHeight = heightOf(entries.secondAdvanceFromSharedHead);
  assert.ok(forkHeight! > heightOf(entries.committedDebit)!, "the second advance is ordered after the first");
  assert.deepEqual(forks[agents.alice], [{
    height: forkHeight,
    head: entries.committedDebit,
    "claimed-prev": entries.sharedHead,
    attempt: entries.secondAdvanceFromSharedHead,
    seq: 1,
  }]);
  assert.deepEqual([forks[agents.bob], forks[agents.carol]], [[], []]);

  // The overspend was proposed, refused before the vote, and never ordered.
  assert.equal(heightOf(entries.overFloorDebit), undefined);
  const faulty = replicas[3].did;
  for (const replica of replicas.slice(0, 3)) {
    assert.ok(replica.refusedBlocks.some((b) => b.proposer === faulty
      && b.refusal.id === entries.overFloorDebit && b.refusal.reason === "credit-floor"), "refused by engi.pool before the vote");
  }
  for (const replica of replicas) assert.equal(replica.equivocations, 0);
}
