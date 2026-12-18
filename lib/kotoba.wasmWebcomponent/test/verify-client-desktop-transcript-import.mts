// JUN-1614: the transcript import of an Orca-managed account's conversation (desktop host-consent profile). Runs
// against the real runtime with synthetic paths only (no account home is read): an independent canonical JSON and
// SHA-256 recompute every digest, every vector is replayed, and the earlier vector files are checked unchanged.
// `node test/verify-client-desktop-transcript-import.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH } from './desktop-host-transcript-import-vectors.mts';
import * as agentVectors from './desktop-host-agent-vectors.mts';
import * as grantVectors from './desktop-host-grant-vectors.mts';

let fetchCalls = 0;
(globalThis as any).fetch = async () => { fetchCalls++; throw new Error('no fetch expected'); };
const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'transcript import vectors are up to date (node test/desktop-host-transcript-import-vectors.mts --write)'));
check(() => assert.equal(readFileSync(agentVectors.VECTORS_PATH, 'utf8'), agentVectors.serialize(agentVectors.buildVectors(m)), 'agent vectors unchanged'));
check(() => assert.equal(readFileSync(grantVectors.VECTORS_PATH, 'utf8'), grantVectors.serialize(grantVectors.buildVectors(m)), 'conversation grant vectors unchanged'));

const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const sha = (domain: string, json: string) => `sha256:${createHash('sha256').update(`${domain}\n${json}`, 'utf8').digest('hex')}`;

// 1. Plans: only the recorded source and one destination in the provider's layout; read-only source; 0600, O_EXCL,
// O_NOFOLLOW destination; digests recomputed.
for (const v of vectors.plans) {
  check(() => {
    const plan = JSON.parse(v.plan);
    assert.equal(canon(plan), v.plan);
    assert.equal(v.digest, sha('kotoba.desktop-consent.transcript-import.v1', v.plan), `${v.name}: plan digest`);
    assert.equal(plan['source-record-digest'], sha('kotoba.desktop-consent.transcript-source.v1', canon(v.source)));
    assert.deepEqual({ ...m.clientTranscriptImportPlan(v.source, { 'default-home': v['default-home'] }) }, plan);
    assert.equal(plan.source.path, v.source['transcript-path'], 'the source is the recorded path, nothing else');
    assert.deepEqual(plan.source['open-flags'], ['O_RDONLY', 'O_NOFOLLOW', 'O_CLOEXEC']);
    assert.deepEqual(plan.destination['open-flags'], ['O_WRONLY', 'O_CREAT', 'O_EXCL', 'O_NOFOLLOW', 'O_CLOEXEC']);
    assert.equal(plan.destination.mode, '0600');
    assert.equal(plan.destination['parent-mode'], '0700');
    const root = { 'claude-code': '.claude', codex: '.codex' }[plan.provider as 'claude-code' | 'codex'];
    assert.equal(plan.destination['account-root'], `${v['default-home']}/${root}`);
    const marker = plan.provider === 'codex' ? '/sessions/' : '/projects/';
    // JUN-1615: a Codex record may name its account root (Orca's recorded CODEX_HOME) instead of a `.codex` directory.
    const recordedRoot = v.source['account-root'];
    const relative = recordedRoot
      ? v.source['transcript-path'].slice(recordedRoot.length + 1)
      : v.source['transcript-path'].slice(v.source['transcript-path'].lastIndexOf(`/${root}${marker}`) + root.length + 2);
    if (recordedRoot) assert.ok(relative.startsWith('sessions/'), 'the recorded root is the dated layout root');
    assert.equal(plan.destination.path, `${v['default-home']}/${root}/${relative}`, 'same relative path in the default account');
    assert.ok(plan.destination.path.endsWith(`${plan['conversation-id']}.jsonl`));
    // Exactly two paths in the plan: no other file of the account home is ever named.
    assert.equal((v.plan.match(/"\/[^"]*"/g) ?? []).filter((p: string) => p !== JSON.stringify(plan.destination['account-root'])).length, 2);
    assert.ok(!v.plan.includes('credentials') && !v.plan.includes('auth') && !v.plan.includes('config'));
  });
}
for (const v of vectors.refusals) {
  check(() => assert.throws(() => m.clientTranscriptImportPlan(v.source, { 'default-home': v['default-home'] }), (e: any) => e.code === v.error, v.name));
}
check(() => {
  const names = new Set(vectors.refusals.map((v: any) => v.name));
  for (const name of ['credentials-file', 'config-file', 'other-conversation-file', 'already-default-account', 'dot-dot', 'extra-key']) assert.ok(names.has(name), `refusal ${name} has a vector`);
  // `*` is a literal segment: the plan names it exactly and the host never globs.
  const literal = JSON.parse(vectors['literal-segment-plan']);
  assert.ok(literal.source.path.includes('/projects/*/'));
});
for (const v of vectors.results) check(() => assert.equal(m.clientTranscriptImportResultProblem(v.result), v.problem, v.name));
check(() => {
  assert.deepEqual([...m.CLIENT_TRANSCRIPT_IMPORT_OUTCOMES], ['copied', 'not-found', 'destination-exists', 'refused']);
  // A not-found result carries nothing else: no other path tried, no search.
  assert.equal(m.clientTranscriptImportResultProblem({ outcome: 'not-found', reason: null, 'tried-path': '/x' }), 'invalid-import-result');
});

// 2. The continue card's account-origin lines and the disclosure version that binds them.
check(() => {
  const a = vectors['account-origin'];
  const plan = JSON.parse(a.plan);
  const importPlan = JSON.parse(a['import-plan']);
  for (const locale of ['ja', 'en']) {
    const card = m.clientAgentAccountOriginCard(plan, importPlan, { locale });
    assert.deepEqual(JSON.parse(JSON.stringify({ lines: card.lines, paragraphs: card.paragraphs })), a[locale]);
    assert.ok(card.lines[0].includes(importPlan['original-account-label']), 'names the original account label');
  }
  assert.ok(a.ja.lines[0].includes('あなた自身のアカウント') && a.ja.lines[0].includes('Orca'));
  assert.ok(a.en.lines[0].includes('your own account') && a.en.lines[0].includes('Orca'));
  assert.equal(a['derived-disclosure-version'], `${a['disclosure-version']}.ao-${sha('kotoba.desktop-consent.transcript-import.v1', a['import-plan']).slice(7, 23)}`);
  assert.equal(m.clientAccountOriginDisclosureVersion(a['disclosure-version'], importPlan), a['derived-disclosure-version']);
  assert.throws(() => m.clientAgentAccountOriginCard(plan, JSON.parse(a.mismatch['import-plan'])), (e: any) => e.code === 'account-origin-mismatch');
  const next = JSON.parse(a['next-turn']);
  for (const g of a['grant-matches']) {
    assert.deepEqual({ ...m.clientConsentGrantMatch(a.grant, next, { 'binary-sha256': a.grant.scope['binary-sha256'], 'disclosure-version': g['disclosure-version'] }, a.grant['issued-at'] + 60000) }, g.expect, g.name);
  }
  assert.equal(a.grant.scope.disclosure.version, a['derived-disclosure-version']);
});

// 3. Receipts.
for (const sequence of vectors.ledger) {
  check(() => {
    let now = 0;
    const s = m.createClientConsentLedger({ now: () => now });
    let previous: string | null = null;
    for (const step of sequence.steps) {
      now = step.at;
      const plan = JSON.parse(step.plan);
      const result = s.recordTranscriptImport(plan, step.result);
      assert.equal(result.ok, step.expect.ok);
      if (!result.ok) assert.equal(result.error, step.expect.error);
      if (step.expect.receipt) {
        const receipt = JSON.parse(step.expect.receipt);
        assert.equal(step.expect['receipt-digest'], sha('kotoba.desktop-consent.receipt.v1', step.expect.receipt));
        assert.equal(receipt.previous, previous);
        previous = step.expect['receipt-digest'];
        assert.equal(receipt.event, 'transcript-import');
        assert.equal(receipt.outcome, step.result.outcome);
        assert.equal(receipt.request['conversation-id'], plan['conversation-id']);
        assert.equal(receipt.request.destination, plan.destination.path);
        assert.equal(receipt.request.mode, '0600');
        assert.equal(receipt.request['import-digest'], sha('kotoba.desktop-consent.transcript-import.v1', step.plan));
        assert.equal(receipt.basis['source-record-digest'], plan['source-record-digest']);
        assert.equal(receipt.request.sha256, step.result.outcome === 'copied' ? step.result.sha256 : null);
        assert.equal(receipt.request.bytes, step.result.outcome === 'copied' ? step.result.bytes : null);
        assert.ok(!step.expect.receipt.includes(plan['original-account-label']), 'no labels in receipts');
      } else {
        assert.ok(!result.receipt);
      }
    }
    const review = s.review();
    assert.equal(review.head, sequence.head);
    assert.equal(review.head, previous);
    assert.equal(review.receipts.length, sequence.receipts);
  });
}
check(() => {
  const s = m.createClientConsentLedger({ now: () => 1 });
  const plan = JSON.parse(vectors.plans[0].plan);
  assert.equal(s.recordTranscriptImport({ ...plan, destination: { ...plan.destination, mode: '0644' } }, { outcome: 'copied', sha256: `sha256:${'3'.repeat(64)}`, bytes: 1 }).error, 'invalid-import-plan');
  assert.equal(s.recordTranscriptImport({ ...plan, extra: 1 }, { outcome: 'not-found', reason: null }).error, 'invalid-import-plan');
  assert.equal(s.review().receipts.length, 0);
});
check(() => assert.equal(fetchCalls, 0, 'nothing is sent'));
console.log(`desktop host transcript import: ${checks} checks passed`);
