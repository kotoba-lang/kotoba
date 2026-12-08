// JUN-1614: automation grants of the desktop host-consent profile. Runs against the real runtime: an independent
// canonical JSON and SHA-256 recompute every digest, every vector is replayed, the JUN-1611 conversation-grant
// vectors are replayed through the combined consent ledger, and every earlier vector file is checked unchanged.
// `node test/verify-client-desktop-automation-grant.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, callLedger, serialize, VECTORS_PATH } from './desktop-host-grant-automation-vectors.mts';
import * as sshVectors from './desktop-host-consent-vectors.mts';
import * as updateVectors from './desktop-host-update-vectors.mts';
import * as agentVectors from './desktop-host-agent-vectors.mts';
import * as grantVectors from './desktop-host-grant-vectors.mts';

let fetchCalls = 0;
(globalThis as any).fetch = async () => { fetchCalls++; throw new Error('no fetch expected'); };
const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
const grantFile = JSON.parse(readFileSync(grantVectors.VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

// 1. Every vector file is exactly what the runtime produces now: the earlier ones are unchanged.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'automation vectors are up to date (node test/desktop-host-grant-automation-vectors.mts --write)'));
check(() => assert.equal(readFileSync(sshVectors.VECTORS_PATH, 'utf8'), sshVectors.serialize(sshVectors.buildVectors(m)), 'ssh vectors unchanged'));
check(() => assert.equal(readFileSync(updateVectors.VECTORS_PATH, 'utf8'), updateVectors.serialize(updateVectors.buildVectors(m)), 'update vectors unchanged'));
check(() => assert.equal(readFileSync(agentVectors.VECTORS_PATH, 'utf8'), agentVectors.serialize(agentVectors.buildVectors(m)), 'agent vectors unchanged'));
check(() => assert.equal(readFileSync(grantVectors.VECTORS_PATH, 'utf8'), grantVectors.serialize(grantVectors.buildVectors(m)), 'conversation grant vectors unchanged'));

const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const sha = (domain: string, json: string) => `sha256:${createHash('sha256').update(`${domain}\n${json}`, 'utf8').digest('hex')}`;
const shaText = (text: string) => `sha256:${createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')}`;

// 2. Triggers.
for (const v of vectors.triggers) {
  check(() => {
    assert.equal(m.clientAutomationTriggerProblem(v.trigger), v.problem, v.name);
    if (!v.problem) for (const locale of ['ja', 'en']) assert.equal(m.clientAutomationTriggerText(v.trigger, { locale }), v[locale]);
    else assert.throws(() => m.clientAutomationTriggerText(v.trigger), /invalid-automation-trigger/);
  });
}
check(() => {
  const kinds = new Set(vectors.triggers.filter((v: any) => !v.problem).map((v: any) => v.trigger.kind));
  assert.deepEqual([...kinds].sort(), [...m.CLIENT_AUTOMATION_TRIGGER_KINDS].sort(), 'every trigger kind has a valid vector');
});

// 3. Run plans: the scheduler requester, the stored automation, digests recomputed.
for (const v of vectors['run-plans']) {
  check(() => {
    const plan = JSON.parse(v.plan);
    assert.equal(canon(plan), v.plan);
    assert.equal(v.digest, sha('kotoba.desktop-consent.plan.v1', v.plan), `${v.name}: plan digest`);
    assert.equal(plan.requester.channel, 'scheduler');
    assert.equal(plan['local-authentication'], 'grant');
    assert.equal(plan.action, 'agent-conversation-new');
    assert.equal(plan.agent.conversation, null);
    assert.deepEqual(Object.keys(plan.automation).sort(), ['due-at', 'id', 'label', 'trigger']);
    assert.equal(m.clientAutomationTriggerProblem(plan.automation.trigger), null);
  });
}
for (const v of vectors['run-refusals']) {
  check(() => {
    const operation = vectors.descriptor.operations.find((o: any) => `${o.service} ${o.endpoint.action}` === v.operation);
    assert.throws(() => m.clientAutomationRunPlan(operation, v.request), (e: any) => e.code === v.error, v.name);
  });
}
// The scheduler requester is valid only with an automation: the ordinary plan builder refuses it.
check(() => {
  assert.equal(vectors['scheduler-elsewhere'].error, 'invalid-requester');
  const NEW = vectors.descriptor.operations[0];
  const plan = JSON.parse(vectors['run-plans'][0].plan);
  assert.throws(() => m.clientDesktopOperationPlan(NEW, { 'request-id': 'req-auto-elsewhere', selector: { capability: NEW.capability, service: NEW.service, operation: NEW.operation },
    args: { agent: 'claude-code', cwd: { kind: 'worktree', id: 'wt-app-main', label: 'app-main' }, prompt: plan.agent.prompt }, requester: plan.requester, 'created-at': 1 }),
  (e: any) => e.code === 'invalid-requester');
  // A scheduled plan is never a card: the conversation-grant matcher and the JUN-1611 store refuse it.
  assert.equal(m.clientConsentGrantMatch(grantFile.grant, plan, grantFile.card.context, grantFile.grant['issued-at'] + 1).reason, 'new-conversation');
});

// 4. Scopes: equal for the approved card and an unchanged scheduled run; no prompt text, labels or times.
for (const v of vectors.scopes) {
  check(() => {
    const scope = JSON.parse(v.scope);
    const plan = JSON.parse(v.plan);
    assert.equal(canon(scope), v.scope);
    assert.equal(v['scope-digest'], sha('kotoba.desktop-consent.automation-grant-scope.v1', v.scope), `${v.name}: scope digest`);
    assert.equal(scope['prompt-sha256'], shaText(plan.agent.prompt));
    assert.equal(scope['requester-channel'], 'scheduler');
    assert.equal(scope.automation.id, vectors.automation.id);
    assert.deepEqual(scope.trigger, vectors.automation.trigger);
    assert.deepEqual(scope.workspace, { kind: plan.agent.cwd.kind, id: plan.agent.cwd.id });
    assert.equal(scope.disclosure.sha256, sha('kotoba.desktop-consent.disclosure.v1', canon({ disclosure: plan.disclosure, 'data-categories': [...new Set(plan['data-categories'] as string[])].sort() })));
    assert.ok(!v.scope.includes(plan.agent.prompt) && !v.scope.includes(plan['request-id']) && !v.scope.includes('"label"') && !v.scope.includes('due-at'));
  });
}
check(() => assert.equal(vectors.scopes[0]['scope-digest'], vectors.scopes[1]['scope-digest'], 'card scope equals run scope'));
check(() => {
  const g = vectors.grant;
  assert.equal(g.schema, 'kotoba.desktop-consent.automation-grant.v1');
  assert.equal(g['scope-digest'], vectors.scopes[0]['scope-digest']);
  assert.equal(g['expires-at'] - g['issued-at'], 7 * 86400000);
  assert.equal(g.uses, 0);
  assert.equal(g['revoked-at'], null);
});

// 5. Matches: every escalation reason a vector can reach has one.
for (const v of [...vectors.matches, ...vectors['cross-matches']]) {
  const fn = vectors.matches.includes(v) ? m.clientAutomationGrantMatch : m.clientConsentGrantMatch;
  check(() => assert.deepEqual({ ...fn(v.grant, JSON.parse(v.plan), v.context, v.at) }, v.expect, v.name));
}
check(() => {
  const seen = new Set(vectors.matches.filter((v: any) => !v.expect.ok).map((v: any) => v.expect.reason));
  for (const reason of m.CLIENT_CONSENT_AUTOMATION_ESCALATIONS) if (reason !== 'scope-changed') assert.ok(seen.has(reason), `escalation ${reason} has a vector`);
  for (const category of ['credentials', 'keychain', 'payment', 'keys']) assert.ok(!m.CLIENT_CONSENT_AUTOMATION_CATEGORIES.includes(category), `${category} never grantable`);
  assert.deepEqual([...m.CLIENT_CONSENT_AUTOMATION_ACTIONS], ['agent-conversation-new', 'agent-conversation-continue']);
});
// Labels, due time and request id are not scope; the trigger is exact (no normalization).
check(() => {
  const g = vectors.grant;
  const v = vectors.matches.find((x: any) => x.name === 'match-next-run');
  const plan = JSON.parse(v.plan);
  assert.equal(m.clientAutomationGrantMatch(g, { ...plan, automation: { ...plan.automation, 'due-at': plan.automation['due-at'] + 1 } }, v.context, v.at).ok, true);
  assert.equal(m.clientAutomationGrantMatch(g, { ...plan, automation: { ...plan.automation, trigger: { ...plan.automation.trigger, 'time-zone': 'UTC' } } }, v.context, v.at).reason, 'schedule-changed');
  assert.equal(m.clientAutomationGrantMatch(g, { ...plan, agent: { ...plan.agent, prompt: `${plan.agent.prompt} ` } }, v.context, v.at).reason, 'prompt-changed');
  assert.equal(m.clientAutomationGrantMatch(g, plan, { ...v.context, automation: vectors.automation }, v.at).reason, 'binary-changed', 'run context is exact');
  assert.equal(m.clientAutomationGrantMatch(g, plan, v.context, 'later').reason, 'grant-invalid');
  assert.equal(m.clientAutomationGrantMatch(g, { ...plan, automation: undefined }, v.context, v.at).reason, 'not-an-automation');
});

// 6. Issue refusals.
for (const v of vectors['issue-refusals']) {
  check(() => {
    const got = m.createClientConsentLedger({ now: () => vectors.grant['issued-at'] }).issueAutomation(v.result, v.choice, v.context);
    assert.equal(got.ok, false, v.name);
    assert.equal(got.error, v.error, v.name);
  });
}

// 7. Ledger sequences: receipts, chain, head and lastRunStatus, recomputed independently.
const replay = (sequence: any, label: string) => {
  let now = 0;
  const s = m.createClientConsentLedger({ now: () => now });
  let previous: string | null = null;
  const prompts: string[] = [];
  for (const step of sequence.steps) {
    now = step.at;
    const call = step.call ?? 'recordTranscriptImport';
    const result = callLedger(s, call, step.arg);
    for (const p of [step.arg?.plan, step.arg?.result?.plan]) if (typeof p === 'string') { const plan = JSON.parse(p); if (plan.agent?.prompt) prompts.push(plan.agent.prompt); }
    assert.equal(result.ok, step.expect.ok, `${label} ${call}@${step.at}`);
    // matchAutomation (JUN-1647) answers like clientAutomationGrantMatch: a reason, never a receipt.
    if (!result.ok) assert.equal(call === 'matchAutomation' ? result.reason : result.error, step.expect.error, `${label} ${call}@${step.at}`);
    if (call === 'matchAutomation' && result.ok) assert.equal(result['scope-digest'], step.expect['scope-digest']);
    if (step.expect.status) assert.equal(result.status, step.expect.status);
    if (step.expect.receipt) {
      const receipt = JSON.parse(step.expect.receipt);
      assert.equal(canon(receipt), step.expect.receipt);
      assert.equal(step.expect['receipt-digest'], sha('kotoba.desktop-consent.receipt.v1', step.expect.receipt), 'receipt digest');
      assert.equal(result.digest, step.expect['receipt-digest']);
      // A superseded grant writes its own receipt first, so only the last link is checked step by step.
      if (call !== 'issueAutomation') assert.equal(receipt.previous, previous, 'receipt chain');
      assert.equal(receipt.at, step.at);
      previous = step.expect['receipt-digest'];
      if (call === 'runAutomation' && m.CLIENT_AUTOMATION_DUE_REFUSALS.includes(result.error)) {
        // Refused on its due time before any grant was looked at: a skip receipt, nothing runs, no use.
        const plan = JSON.parse(step.arg.plan);
        assert.equal(receipt.event, 'automation-skipped');
        assert.equal(receipt.reason, result.error);
        assert.deepEqual(receipt.request.automation, { id: plan.automation.id, 'due-at': plan.automation['due-at'] });
        assert.deepEqual(receipt.basis, { kind: 'none' });
      } else if (call === 'runAutomation') {
        assert.equal(receipt.event, 'automation-run');
        assert.equal(receipt.outcome, result.ok ? 'run-under-grant' : 'escalated');
        const plan = JSON.parse(step.arg.plan);
        assert.equal(receipt.request['prompt-sha256'], shaText(plan.agent.prompt));
        assert.equal(receipt.request['op-digest'], sha('kotoba.desktop-consent.plan.v1', canon(plan)));
      }
    } else {
      assert.ok(!result.receipt, 'no receipt when the ledger refuses the call itself');
    }
  }
  const review = s.review();
  // The whole chain links, superseded receipts included.
  let link: string | null = null;
  for (const receipt of review.receipts) { assert.equal(receipt.previous, link); link = m.clientConsentReceiptDigest(receipt).digest; assert.equal(link, sha('kotoba.desktop-consent.receipt.v1', canon(receipt))); }
  assert.equal(review.head, link);
  assert.equal(review.head, sequence.head);
  assert.equal(review.receipts.length, sequence.receipts);
  assert.deepEqual(JSON.parse(JSON.stringify(review.grants)), sequence['grants-after']);
  const text = JSON.stringify(review.receipts);
  for (const prompt of prompts) assert.ok(!text.includes(prompt), 'no prompt text in a receipt');
  assert.ok(!text.includes('"label"') && !text.includes('夜のテスト') && !text.includes('Orca'), 'no labels in receipts');
  return review;
};
for (const sequence of vectors.ledger) {
  check(() => {
    const review = replay(sequence, sequence.name);
    let status = null;
    for (let i = review.receipts.length - 1; i >= 0 && status === null; i--) status = m.clientAutomationRunStatus(review.receipts[i]);
    assert.equal(status, sequence['last-run-status']);
  });
}
const byName = (name: string) => vectors.ledger.find((x: any) => x.name === name);
check(() => {
  const used = byName('issue-then-scheduled-runs-until-used-up');
  assert.deepEqual(used.steps.map((x: any) => x.expect.error ?? null), [null, null, null, null, null, 'grant-used-up']);
  assert.equal(used['grants-after'][0].uses, 3);
  assert.equal(byName('automation-without-grant-never-runs').steps[0].expect.error, 'grant-unknown');
  assert.equal(byName('automation-without-grant-never-runs')['last-run-status'], 'needs-approval');
  const changed = byName('change-escalates-and-does-not-run');
  assert.deepEqual(changed.steps.map((x: any) => x.expect.error ?? null), [null, 'binary-changed', 'prompt-changed', 'schedule-changed', 'folder-changed', 'requester-not-grantable', null]);
  assert.equal(changed['grants-after'][0].uses, 1, 'escalations never count a use');
  assert.equal(byName('revoke-is-immediate').steps[3].expect.error, 'grant-revoked');
  assert.equal(byName('expiry').steps[2].expect.error, 'grant-expired');
  const missed = byName('missed-runs-are-not-replayed');
  assert.deepEqual(missed.steps.map((x: any) => x.call), ['issueAutomation', 'runAutomation', 'recordAutomationSkipped', 'runAutomation']);
  assert.equal(missed.steps[2].expect.status, 'missed');
  assert.equal(missed['grants-after'][0].uses, 2, 'a missed due time spends no use and is not replayed');
  assert.equal(byName('app-closed-at-due-time')['last-run-status'], 'missed');
  assert.equal(byName('still-running-is-skipped')['last-run-status'], 'skipped');
  assert.equal(byName('scheduled-request-id-runs-once').steps[2].expect.error, 'duplicate-request');
  assert.equal(byName('issuing-request-never-runs').steps[2].expect.error, 'duplicate-request');
  assert.equal(byName('one-grant-per-approval').steps[1].expect.error, 'duplicate-grant-request');
  const sup = byName('newer-grant-supersedes');
  assert.equal(sup.steps[3].expect.error, 'grant-revoked');
  assert.equal(sup['grants-after'][0]['revoked-at'], sup.steps[2].at);
  assert.equal(sup['grants-after'][1]['revoked-at'], null);
  const late = byName('late-due-time-is-not-replayed');
  assert.deepEqual(late.steps.map((x: any) => x.expect.error ?? null), [null, 'missed-not-replayed', null]);
  assert.equal(late.steps[1].expect.status, 'missed');
  assert.equal(late['grants-after'][0].uses, 1, 'a late due time is not replayed and spends no use');
  const once = byName('due-time-runs-at-most-once');
  assert.deepEqual(once.steps.map((x: any) => x.expect.error ?? null), [null, null, 'due-time-already-handled', null, 'due-time-already-handled', null]);
  assert.equal(once['grants-after'][0].uses, 2, 'a due time already run or recorded as missed never runs');
  const early = byName('not-yet-due-does-not-run');
  assert.deepEqual(early.steps.map((x: any) => x.expect.error ?? null), [null, 'not-yet-due', null]);
  assert.equal(early['grants-after'][0].uses, 1);
  assert.equal(m.CLIENT_AUTOMATION_RUN_GRACE_MS, vectors['run-grace-ms']);
  const chain = byName('one-chain-for-every-kind');
  assert.deepEqual(chain.steps.map((x: any) => x.expect.error ?? null), [null, null, null, 'grant-invalid', 'grant-kind-mismatch', null, null]);
  assert.deepEqual(chain.steps.map((x: any) => JSON.parse(x.expect.receipt).event), ['grant-issued', 'grant-issued', 'transcript-import', 'run', 'automation-run', 'automation-run', 'run']);
});

// 8. The combined ledger keeps the JUN-1611 store's behaviour: every conversation-grant sequence replays to the same
// receipts, head and grants; and the JUN-1611 store itself is unchanged.
for (const sequence of grantFile.ledger) check(() => replay(sequence, `conversation ${sequence.name}`));
for (const v of grantFile['issue-refusals']) {
  check(() => assert.equal(m.createClientConsentLedger({ now: () => 1764990100000 }).issue(v.result, v.choice, v.context).error, v.error, v.name));
}
check(() => {
  assert.deepEqual(Object.keys(m.createClientConsentGrantStore()).sort(), ['issue', 'recordFullCard', 'review', 'revoke', 'run']);
  assert.deepEqual(Object.keys(m.createClientConsentLedger()).sort(),
    ['issue', 'issueAutomation', 'matchAutomation', 'recordAutomationSkipped', 'recordFullCard', 'recordTranscriptImport', 'review', 'revoke', 'run', 'runAutomation'], 'no export, import or mint method');
});

// 9. Host custody: returned grants are frozen copies; a grant object is never accepted as an id.
check(() => {
  let clock = vectors.grant['issued-at'];
  const s = m.createClientConsentLedger({ now: () => clock });
  const step = byName('issue-then-scheduled-runs-until-used-up').steps[1];
  const issued = s.issueAutomation(step.arg.result, step.arg.choice, step.arg.context);
  assert.ok(issued.ok && Object.isFrozen(issued.grant) && Object.isFrozen(issued.grant.scope));
  assert.throws(() => { (issued.grant as any)['use-limit'] = 1000; });
  const run = byName('issue-then-scheduled-runs-until-used-up').steps[2];
  clock = run.at;
  assert.equal(s.runAutomation(issued.grant as any, JSON.parse(run.arg.plan), run.arg.context).error, 'grant-unknown');
});

// 10. The scope-choice card prints the exact schedule, expiry and use limit.
check(() => {
  const c = vectors.card;
  const plan = JSON.parse(c.plan);
  for (const locale of ['ja', 'en']) {
    const card = m.clientAutomationGrantCard(plan, c.choice, c.context, { locale });
    assert.deepEqual(JSON.parse(JSON.stringify({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, choose: card.choose })), c[locale]);
  }
  assert.ok(c.ja.lines.some((l: string) => l.includes('毎日 02:30')) && c.ja.lines.some((l: string) => l.includes('7 日')) && c.ja.lines.some((l: string) => l.includes('7 回')));
  assert.ok(c.en.paragraphs.some((p: string) => p.includes('only while this app is open')));
  assert.equal(m.clientAutomationGrantCard(plan, { ...c.choice, 'expires-in-ms': 93780000 }, c.context, { locale: 'en' }).lines[6], 'Expires: 1 days 2 hours 3 minutes from now');
  assert.throws(() => m.clientAutomationGrantCard(plan, { ...c.choice, 'use-limit': 0 }, c.context), /grant-use-limit-out-of-bounds/);
  assert.throws(() => m.clientAutomationGrantCard(plan, { ...c.choice, 'expires-in-ms': 61000 }, c.context), /grant-expiry-out-of-bounds/);
});
// 11. JUN-1647: once triggers, continuation runs and prechecks.
check(() => {
  // A scope without a precheck or a conversation keeps the JUN-1614 fields (and so its digest).
  for (const v of vectors.scopes) { const scope = JSON.parse(v.scope); assert.ok(!('precheck' in scope) && !('conversation' in scope)); }
  for (const v of vectors['more-run-plans']) {
    const plan = JSON.parse(v.plan);
    assert.equal(canon(plan), v.plan);
    assert.equal(v.digest, sha('kotoba.desktop-consent.plan.v1', v.plan), `${v.name}: plan digest`);
    assert.equal(plan.requester.channel, 'scheduler');
    assert.ok(m.CLIENT_CONSENT_AUTOMATION_ACTIONS.includes(plan.action));
    assert.equal(plan.action === 'agent-conversation-continue', plan.agent.conversation !== null, `${v.name}: only a continuation names a conversation`);
  }
  const more = vectors['more-scopes'];
  for (let i = 0; i < more.length; i += 2) assert.equal(more[i]['scope-digest'], more[i + 1]['scope-digest'], `${more[i].name}: card scope equals run scope`);
  for (const v of more) {
    const scope = JSON.parse(v.scope);
    const plan = JSON.parse(v.plan);
    assert.equal(canon(scope), v.scope);
    assert.equal(v['scope-digest'], sha('kotoba.desktop-consent.automation-grant-scope.v1', v.scope), `${v.name}: scope digest`);
    const automation = plan.requester.channel === 'ui' ? v.context.automation : plan.automation;
    if (automation.precheck) {
      assert.deepEqual(scope.precheck, { 'command-sha256': shaText(automation.precheck.command), 'timeout-seconds': automation.precheck['timeout-seconds'] });
      assert.ok(!v.scope.includes(automation.precheck.command.slice(0, 12)), 'the precheck command itself is not in the scope');
    } else assert.ok(!('precheck' in scope));
    if (plan.action === 'agent-conversation-continue') assert.deepEqual(scope.conversation, { id: plan.agent.conversation.id });
    else assert.ok(!('conversation' in scope));
    assert.ok(!v.scope.includes('"label"'));
  }
  for (const c of vectors['more-cards']) {
    const plan = JSON.parse(c.plan);
    for (const locale of ['ja', 'en']) {
      const card = m.clientAutomationGrantCard(plan, c.choice, c.context, { locale });
      assert.deepEqual(JSON.parse(JSON.stringify({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, choose: card.choose })), c[locale]);
    }
  }
  const pre = vectors['more-cards'].find((c: any) => c.name === 'precheck');
  assert.ok(pre.ja.lines.some((l: string) => l.includes(pre.context.automation.precheck.command)), 'the card shows the precheck command in full');
  assert.ok(vectors['more-cards'].find((c: any) => c.name === 'once').en.lines.some((l: string) => l.includes('once, at 2025-12-08 14:47')));
  assert.ok(vectors['more-cards'].find((c: any) => c.name === 'continue').ja.lines[0].includes('続きとして'));
  assert.equal(m.clientAutomationPrecheckProblem({ command: 'x'.repeat(4097), 'timeout-seconds': 1 }), 'invalid-automation-precheck');
  assert.equal(m.clientAutomationPrecheckProblem({ command: 'true\u0000', 'timeout-seconds': 1 }), 'invalid-automation-precheck');
  assert.equal(m.clientAutomationPrecheckProblem({ command: 'true', 'timeout-seconds': 600 }), null);

  const cont = byName('continue-runs-in-the-stored-conversation');
  assert.deepEqual(cont.steps.map((x: any) => x.expect.error ?? null), [null, null, 'conversation-changed', null]);
  assert.equal(cont['grants-after'][0].uses, 2);
  const gate = byName('precheck-gates-the-run');
  assert.deepEqual(gate.steps.map((x: any) => x.call), ['issueAutomation', 'matchAutomation', 'recordAutomationSkipped', 'matchAutomation', 'recordAutomationSkipped', 'matchAutomation', 'runAutomation']);
  assert.deepEqual(gate.steps.map((x: any) => x.expect.receipt ? JSON.parse(x.expect.receipt).reason ?? null : 'no-receipt'),
    [null, 'no-receipt', 'precheck-declined', 'no-receipt', 'precheck-failed', 'no-receipt', null]);
  assert.equal(gate['grants-after'][0].uses, 1, 'a declined or failed precheck spends no use; a match alone spends none');
  const never = byName('precheck-never-runs-without-a-matching-grant');
  assert.deepEqual(never.steps.map((x: any) => x.expect.error ?? null), [null, 'precheck-changed', 'grant-unknown', 'precheck-changed']);
  assert.equal(never['last-run-status'], 'needs-approval');
  const grace = byName('precheck-time-extends-the-grace');
  assert.deepEqual(grace.steps.map((x: any) => x.expect.error ?? null), [null, null, 'missed-not-replayed']);
  assert.equal(m.clientAutomationRunGraceMs({ precheck: { command: 'true', 'timeout-seconds': 60 } }), 120000);
  assert.equal(m.clientAutomationRunGraceMs({ precheck: { command: '', 'timeout-seconds': 60 } }), m.CLIENT_AUTOMATION_RUN_GRACE_MS);
  assert.equal(m.clientAutomationRunGraceMs({ id: 'x' }), m.CLIENT_AUTOMATION_RUN_GRACE_MS);
  const onceSeq = byName('once-runs-once');
  assert.deepEqual(onceSeq.steps.map((x: any) => x.expect.error ?? null), [null, null, 'due-time-already-handled']);
});
check(() => assert.equal(fetchCalls, 0, 'nothing is sent'));
console.log(`desktop host automation grant: ${checks} checks passed`);
