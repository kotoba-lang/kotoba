// JUN-1611: the scoped ConsentGrant of the desktop host-consent profile (agent-conversation-continue only). Runs
// against the real runtime: an independent canonical JSON and SHA-256 recompute every digest, every vector is
// replayed, and the ssh, update and agent vector files are checked unchanged.
// `node test/verify-client-desktop-grant.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH } from './desktop-host-grant-vectors.mts';
import * as sshVectors from './desktop-host-consent-vectors.mts';
import * as updateVectors from './desktop-host-update-vectors.mts';
import * as agentVectors from './desktop-host-agent-vectors.mts';

let fetchCalls = 0;
(globalThis as any).fetch = async () => { fetchCalls++; throw new Error('no fetch expected'); };
const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

// 1. Every vector file is exactly what the runtime produces now: the earlier ones are unchanged.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'grant vectors are up to date (node test/desktop-host-grant-vectors.mts --write)'));
check(() => assert.equal(readFileSync(sshVectors.VECTORS_PATH, 'utf8'), sshVectors.serialize(sshVectors.buildVectors(m)), 'ssh vectors unchanged'));
check(() => assert.equal(readFileSync(updateVectors.VECTORS_PATH, 'utf8'), updateVectors.serialize(updateVectors.buildVectors(m)), 'update vectors unchanged'));
check(() => assert.equal(readFileSync(agentVectors.VECTORS_PATH, 'utf8'), agentVectors.serialize(agentVectors.buildVectors(m)), 'agent vectors unchanged'));

// 2. Digest rules with an independent canonical JSON and SHA-256.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const sha = (domain: string, json: string) => `sha256:${createHash('sha256').update(`${domain}\n${json}`, 'utf8').digest('hex')}`;
for (const v of vectors.scopes) {
  check(() => {
    const scope = JSON.parse(v.scope);
    assert.equal(canon(scope), v.scope, `${v.name}: canonical scope`);
    assert.equal(v['scope-digest'], sha('kotoba.desktop-consent.grant-scope.v1', v.scope), `${v.name}: scope digest`);
    const plan = JSON.parse(v.plan);
    assert.equal(scope.action, 'agent-conversation-continue');
    assert.equal(scope.conversation.id, plan.agent.conversation.id);
    assert.deepEqual(scope.workspace, { kind: plan.agent.cwd.kind, id: plan.agent.cwd.id });
    assert.equal(scope['binary-sha256'], v.context['binary-sha256']);
    // No prompt, request id, time or label in a scope: those vary per turn.
    assert.ok(!v.scope.includes(plan.agent.prompt) && !v.scope.includes(plan['request-id']) && !v.scope.includes(JSON.stringify(plan.agent.cwd.label)) && !v.scope.includes('"label"'));
  });
}
for (const v of vectors.disclosures) {
  check(() => {
    const plan = JSON.parse(v.plan);
    assert.equal(v.disclosure.sha256, sha('kotoba.desktop-consent.disclosure.v1', canon({ disclosure: plan.disclosure, 'data-categories': [...new Set(plan['data-categories'] as string[])].sort() })), `${v.name}: disclosure digest`);
    assert.equal(v.disclosure.version, v.version);
  });
}
check(() => {
  const [base, nextVersion, otherText] = vectors.disclosures;
  assert.equal(base.disclosure.sha256, nextVersion.disclosure.sha256, 'a version bump keeps the text hash');
  assert.notEqual(base.disclosure.sha256, otherText.disclosure.sha256, 'other text, other hash');
});
check(() => {
  const g = vectors.grant;
  assert.equal(g['scope-digest'], sha('kotoba.desktop-consent.grant-scope.v1', canon(g.scope)));
  assert.equal(g['expires-at'] - g['issued-at'], 3600000);
  assert.equal(g.uses, 0);
  assert.equal(g['revoked-at'], null);
  assert.equal(g['scope-digest'], vectors.scopes[0]['scope-digest']);
});

// 3. Every match vector, and every escalation reason is exercised.
for (const v of vectors.matches) {
  check(() => assert.deepEqual({ ...m.clientConsentGrantMatch(v.grant, JSON.parse(v.plan), v.context, v.at) }, v.expect, v.name));
}
check(() => {
  const seen = new Set(vectors.matches.filter((v: any) => !v.expect.ok).map((v: any) => v.expect.reason));
  for (const reason of ['destination-changed', 'country-changed', 'data-categories-changed', 'folder-changed', 'binary-changed', 'disclosure-changed',
    'grant-expired', 'grant-used-up', 'grant-revoked', 'new-conversation', 'terminal-not-grantable', 'category-not-grantable',
    'action-not-grantable', 'requester-not-grantable', 'conversation-changed', 'agent-changed', 'limits-changed', 'selector-changed', 'grant-unknown', 'grant-invalid']) {
    assert.ok(seen.has(reason), `escalation ${reason} has a vector`);
    assert.ok(m.CLIENT_CONSENT_GRANT_ESCALATIONS.includes(reason));
  }
  for (const category of ['credentials', 'keychain', 'payment', 'keys']) assert.ok(!m.CLIENT_CONSENT_GRANT_CATEGORIES.includes(category), `${category} never grantable`);
  assert.deepEqual([...m.CLIENT_CONSENT_GRANT_ACTIONS], ['agent-conversation-continue']);
});
// Labels and the prompt are not in the scope, so a renamed folder label and a new prompt still match; ids are.
check(() => {
  const g = vectors.grant;
  const v = vectors.matches.find((x: any) => x.name === 'match-next-turn');
  const plan = JSON.parse(v.plan);
  assert.equal(m.clientConsentGrantMatch(g, { ...plan, agent: { ...plan.agent, cwd: { ...plan.agent.cwd, id: 'wt-other' } } }, v.context, v.at).reason, 'folder-changed');
  assert.equal(m.clientConsentGrantMatch(g, { ...plan, agent: { ...plan.agent, 'prompt-input': 'file' } }, v.context, v.at).reason, 'agent-changed');
  assert.equal(m.clientConsentGrantMatch(g, { ...plan, 'data-categories': [...plan['data-categories']].reverse() }, v.context, v.at).ok, true, 'category order is not scope');
  assert.equal(m.clientConsentGrantMatch(g, plan, { ...v.context, extra: 1 }, v.at).reason, 'binary-changed', 'context is exact');
  assert.equal(m.clientConsentGrantMatch(g, plan, v.context, 'later').reason, 'grant-invalid');
});

// 4. Issue refusals.
for (const v of vectors['issue-refusals']) {
  check(() => {
    const got = m.createClientConsentGrantStore({ now: () => 1764990100000 }).issue(v.result, v.choice, v.context);
    assert.equal(got.ok, false, v.name);
    assert.equal(got.error, v.error, v.name);
  });
}

// 5. Store sequences: receipts, chain and head, recomputed independently.
const PROMPT_FREE = (receipt: any, plans: string[]) => plans.every((p) => { const plan = JSON.parse(p); return !plan.agent?.prompt || !JSON.stringify(receipt).includes(plan.agent.prompt); });
for (const sequence of vectors.ledger) {
  check(() => {
    let now = 0;
    const s = m.createClientConsentGrantStore({ now: () => now });
    let previous: string | null = null;
    const plans: string[] = [];
    for (const step of sequence.steps) {
      now = step.at;
      let result: any;
      if (step.call === 'issue') { result = s.issue(step.arg.result, step.arg.choice, step.arg.context); plans.push(step.arg.result.plan); }
      else if (step.call === 'run') { result = s.run(step.arg['grant-id'], JSON.parse(step.arg.plan), step.arg.context); plans.push(step.arg.plan); }
      else if (step.call === 'record') { result = s.recordFullCard(JSON.parse(step.arg.plan), step.arg.outcome); plans.push(step.arg.plan); }
      else result = s.revoke(step.arg['grant-id']);
      assert.equal(result.ok, step.expect.ok, `${sequence.name} ${step.call}@${step.at}`);
      if (!result.ok) assert.equal(result.error, step.expect.error);
      if (step.expect.receipt) {
        const receipt = JSON.parse(step.expect.receipt);
        assert.equal(canon(receipt), step.expect.receipt);
        assert.equal(step.expect['receipt-digest'], sha('kotoba.desktop-consent.receipt.v1', step.expect.receipt), 'receipt digest');
        assert.equal(result.digest, step.expect['receipt-digest']);
        assert.equal(receipt.previous, previous, 'receipt chain');
        assert.equal(receipt.at, step.at, 'receipt written at the step');
        previous = step.expect['receipt-digest'];
        // The receipt records the request by size and SHA-256 only.
        if (receipt.request['prompt-sha256']) {
          const plan = JSON.parse(step.arg.plan ?? step.arg.result.plan);
          const bytes = Buffer.from(plan.agent.prompt, 'utf8');
          assert.equal(receipt.request['prompt-bytes'], bytes.length);
          assert.equal(receipt.request['prompt-sha256'], `sha256:${createHash('sha256').update(bytes).digest('hex')}`);
          assert.equal(receipt.request['op-digest'], sha('kotoba.desktop-consent.plan.v1', canon(plan)));
        }
        if (step.call === 'run' && !result.ok) assert.equal(receipt.outcome, 'escalated');
        if (step.call === 'run' && result.ok) assert.equal(receipt.outcome, 'run-under-grant');
      } else {
        assert.ok(!result.receipt, 'no receipt when the store refuses the call itself');
      }
    }
    const review = s.review();
    assert.equal(review.head, sequence.head);
    assert.equal(review.head, previous);
    assert.equal(review.receipts.length, sequence.receipts);
    assert.deepEqual(JSON.parse(JSON.stringify(review.grants)), sequence['grants-after']);
    for (const receipt of review.receipts) assert.ok(PROMPT_FREE(receipt, plans), 'no prompt text in a receipt');
    assert.ok(!JSON.stringify(review.receipts).includes('"label"'), 'no labels in receipts');
  });
}
check(() => {
  const used = vectors.ledger.find((x: any) => x.name === 'issue-then-run-until-used-up');
  assert.deepEqual(used.steps.map((x: any) => x.expect.ok), [true, true, true, true, true, false, true]);
  assert.equal(used['grants-after'][0].uses, 3);
  const esc = vectors.ledger.find((x: any) => x.name === 'escalations-do-not-use-the-grant');
  assert.equal(esc['grants-after'][0].uses, 1, 'escalations never count a use');
  const once = vectors.ledger.find((x: any) => x.name === 'one-grant-per-approval');
  assert.deepEqual(once.steps.map((x: any) => x.expect.error ?? null), [null, 'duplicate-grant-request']);
  assert.equal(once['grants-after'].length, 1, 'one approval, one grant');
  for (const name of ['issuing-request-never-runs-under-grant', 'full-card-request-never-runs-under-grant']) {
    const v = vectors.ledger.find((x: any) => x.name === name);
    const last = v.steps[v.steps.length - 1];
    assert.equal(last.expect.error, 'duplicate-request', name);
    assert.equal(v['grants-after'][0].uses, 0, `${name}: no use spent`);
  }
  const refusals = new Set(vectors['issue-refusals'].map((x: any) => x.name));
  for (const name of ['approval-stale', 'approval-from-the-future']) assert.ok(refusals.has(name), `issue refusal ${name} has a vector`);
});

// 6. Host custody: what the store returns cannot widen what it holds; a grant from a caller is never trusted.
check(() => {
  let now = 1764990100000;
  const s = m.createClientConsentGrantStore({ now: () => now });
  const issueStep = vectors.ledger[0].steps[1];
  const issued = s.issue(issueStep.arg.result, issueStep.arg.choice, issueStep.arg.context);
  assert.ok(issued.ok && Object.isFrozen(issued.grant) && Object.isFrozen(issued.grant.scope));
  assert.throws(() => { (issued.grant as any).uses = -100; });
  assert.throws(() => { (issued.grant.scope as any).conversation = { id: 'any' }; });
  const review = s.review();
  assert.ok(Object.isFrozen(review.grants) && Object.isFrozen(review.receipts));
  assert.deepEqual(Object.keys(s).sort(), ['issue', 'recordFullCard', 'review', 'revoke', 'run'], 'no export, import or mint method');
  // The store looks grants up by id; a grant object passed as the id is not one.
  now += 1000;
  const turn = vectors.matches.find((x: any) => x.name === 'match-next-turn');
  const forged = s.run(issued.grant as any, JSON.parse(turn.plan), turn.context);
  assert.equal(forged.error, 'grant-unknown');
  // An app-shaped approval (no LocalAuthentication, or another channel) cannot mint one.
  const plan = JSON.parse(issueStep.arg.result.plan);
  assert.equal(s.issue({ ...issueStep.arg.result, 'local-authentication-result': undefined }, { ...issueStep.arg.choice, 'grant-id': 'grant-0002-continue' }, issueStep.arg.context).error, 'local-authentication-required');
  assert.equal(plan.requester.channel, 'ui');
});
// 7. The scope choice card prints the exact expiry and use limit.
check(() => {
  const c = vectors.card;
  const plan = JSON.parse(c.plan);
  for (const locale of ['ja', 'en']) {
    const card = m.clientConsentGrantCard(plan, c.choice, c.context, { locale });
    assert.deepEqual(JSON.parse(JSON.stringify({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, choose: card.choose })), c[locale]);
  }
  assert.ok(c.ja.lines.some((l: string) => l.includes('60 分')) && c.ja.lines.some((l: string) => l.includes('3 回')));
  assert.throws(() => m.clientConsentGrantCard(plan, { ...c.choice, 'use-limit': 0 }, c.context), /grant-use-limit-out-of-bounds/);
  assert.throws(() => m.clientConsentGrantCard(plan, { ...c.choice, 'expires-in-ms': 86400001 }, c.context), /grant-expiry-out-of-bounds/);
});
check(() => assert.equal(fetchCalls, 0, 'nothing is sent'));
console.log(`desktop host consent grant: ${checks} checks passed`);
