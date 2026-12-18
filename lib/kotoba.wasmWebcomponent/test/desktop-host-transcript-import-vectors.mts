// JUN-1614: builds the transcript import conformance vectors (desktop host-consent profile: continuing a
// conversation of an Orca-managed account by copying only its transcript into the person's default account, the
// account-origin lines on the continue card, the derived disclosure version, and the import receipts) from the
// canonical runtime.
// `node test/desktop-host-transcript-import-vectors.mts --write` regenerates test/vectors/desktop-host-transcript-import-v1.json;
// verify-client-desktop-transcript-import.mts checks that the file and the runtime still agree byte for byte.
// Every path here is synthetic: no account home was read, listed or copied to build these vectors.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-transcript-import-v1.json', import.meta.url));
const AGENT_VECTORS = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-agent-v1.json', import.meta.url)), 'utf8'));
const CONTINUE = AGENT_VECTORS.descriptor.operations.find((o: any) => o.endpoint.action === 'agent-conversation-continue');

const HOME = '/Users/someone';
const ACCOUNT = `${HOME}/Library/Application Support/syachi-fixture/accounts/acct-01`;
const CLAUDE_ID = '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const CODEX_ID = '0193a5c2-7e41-7b2d-9f10-4c5d6e7f8a9b';
const CLAUDE_PATH = `${ACCOUNT}/.claude/projects/-Users-someone-app-main/${CLAUDE_ID}.jsonl`;
const CODEX_PATH = `${ACCOUNT}/.codex/sessions/2026/12/01/rollout-2026-12-01T09-15-30-${CODEX_ID}.jsonl`;
// JUN-1615 (owner decision 2026-12-06): an Orca-managed Codex home is not named .codex; the record names it.
const ORCA_CODEX_HOME = `${HOME}/Library/Application Support/syachi-fixture/codex-accounts/acct-02/home`;
const ORCA_CODEX_PATH = `${ORCA_CODEX_HOME}/sessions/2026/12/01/rollout-2026-12-01T09-15-30-${CODEX_ID}.jsonl`;
const BINARY = `sha256:${'1'.repeat(64)}`;
const VERSION = 'agent-card-2026-12-06';

export function buildVectors(m: any) {
  const src = (patch: any = {}) => ({ schema: m.CLIENT_TRANSCRIPT_SOURCE_SCHEMA, provider: 'claude-code', 'conversation-id': CLAUDE_ID,
    'account-label': 'Orca 仕事用', 'transcript-path': CLAUDE_PATH, ...patch });
  const SOURCES: any[] = [
    ['claude-code', src(), HOME],
    ['codex', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'account-label': 'Orca personal', 'transcript-path': CODEX_PATH }), HOME],
    ['codex-recorded-account-root', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'account-label': 'Orca personal', 'transcript-path': ORCA_CODEX_PATH, 'account-root': ORCA_CODEX_HOME }), HOME],
  ];
  const plans = SOURCES.map(([name, source, home]: any) => {
    const plan = m.clientTranscriptImportPlan(source, { 'default-home': home });
    const d = m.clientTranscriptImportPlanDigest(plan);
    return { name, source, 'default-home': home, plan: d.json, digest: d.digest };
  });
  const REFUSALS: any[] = [
    ['wrong-schema', src({ schema: 'x' }), HOME, 'invalid-transcript-source'],
    ['extra-key', { ...src(), 'auth-path': `${ACCOUNT}/.claude/.credentials.json` }, HOME, 'invalid-transcript-source'],
    ['unknown-provider', src({ provider: 'gemini' }), HOME, 'invalid-transcript-provider'],
    ['conversation-id-dash', src({ 'conversation-id': '-rf' }), HOME, 'invalid-agent-conversation'],
    ['account-label-control', src({ 'account-label': 'Orca‮evil' }), HOME, 'invalid-account-label'],
    ['relative-path', src({ 'transcript-path': `projects/x/${CLAUDE_ID}.jsonl` }), HOME, 'invalid-transcript-path'],
    ['dot-dot', src({ 'transcript-path': `${ACCOUNT}/.claude/projects/../projects/x/${CLAUDE_ID}.jsonl` }), HOME, 'invalid-transcript-path'],
    ['double-slash', src({ 'transcript-path': `${ACCOUNT}/.claude//projects/x/${CLAUDE_ID}.jsonl` }), HOME, 'invalid-transcript-path'],
    ['credentials-file', src({ 'transcript-path': `${ACCOUNT}/.claude/.credentials.json` }), HOME, 'transcript-layout-mismatch'],
    ['config-file', src({ 'transcript-path': `${ACCOUNT}/.codex/config.toml`, provider: 'codex', 'conversation-id': CODEX_ID }), HOME, 'transcript-layout-mismatch'],
    ['other-conversation-file', src({ 'transcript-path': `${ACCOUNT}/.claude/projects/-Users-someone-app-main/9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e.jsonl` }), HOME, 'transcript-layout-mismatch'],
    ['wildcard', src({ 'transcript-path': `${ACCOUNT}/.claude/projects/*/${CLAUDE_ID}.jsonl` }), HOME, null],
    ['claude-not-under-dot-claude', src({ 'transcript-path': `${ACCOUNT}/Documents/projects/x/${CLAUDE_ID}.jsonl` }), HOME, 'transcript-layout-mismatch'],
    ['codex-not-under-dot-codex', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': `${ACCOUNT}/notes/sessions/2026/12/01/rollout-2026-12-01T09-15-30-${CODEX_ID}.jsonl` }), HOME, 'transcript-layout-mismatch'],
    ['codex-layout-for-claude', src({ 'transcript-path': CODEX_PATH }), HOME, 'transcript-layout-mismatch'],
    ['already-default-account', src({ 'transcript-path': `${HOME}/.claude/projects/-Users-someone-app-main/${CLAUDE_ID}.jsonl` }), HOME, 'source-is-default-account'],
    ['inside-default-account', src({ 'transcript-path': `${HOME}/.claude/nested/.claude/projects/p/${CLAUDE_ID}.jsonl` }), HOME, 'source-is-default-account'],
    ['account-root-for-claude', src({ 'account-root': `${ACCOUNT}/.claude` }), HOME, 'invalid-account-root'],
    ['account-root-relative', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': ORCA_CODEX_PATH, 'account-root': 'codex-accounts/acct-02/home' }), HOME, 'invalid-account-root'],
    ['account-root-dot-dot', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': ORCA_CODEX_PATH, 'account-root': `${ORCA_CODEX_HOME}/../home` }), HOME, 'invalid-account-root'],
    ['account-root-not-the-path-root', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': ORCA_CODEX_PATH, 'account-root': `${ACCOUNT}/elsewhere` }), HOME, 'transcript-layout-mismatch'],
    ['account-root-too-shallow', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': ORCA_CODEX_PATH, 'account-root': `${HOME}/Library` }), HOME, 'transcript-layout-mismatch'],
    ['account-root-undated', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': `${ORCA_CODEX_HOME}/sessions/rollout-2026-12-01T09-15-30-${CODEX_ID}.jsonl`, 'account-root': ORCA_CODEX_HOME }), HOME, 'transcript-layout-mismatch'],
    ['account-root-auth-file', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': `${ORCA_CODEX_HOME}/auth.json`, 'account-root': ORCA_CODEX_HOME }), HOME, 'transcript-layout-mismatch'],
    ['account-root-other-conversation', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': `${ORCA_CODEX_HOME}/sessions/2026/12/01/rollout-2026-12-01T09-15-30-0193a5c2-7e41-7b2d-9f10-000000000000.jsonl`, 'account-root': ORCA_CODEX_HOME }), HOME, 'transcript-layout-mismatch'],
    ['account-root-is-default-home', src({ provider: 'codex', 'conversation-id': CODEX_ID, 'transcript-path': `${HOME}/.codex/sessions/2026/12/01/rollout-2026-12-01T09-15-30-${CODEX_ID}.jsonl`, 'account-root': `${HOME}/.codex` }), HOME, 'source-is-default-account'],
    ['home-relative', src(), '~', 'invalid-default-home'],
    ['home-dot-dot', src(), '/Users/../root', 'invalid-default-home'],
  ];
  const refusals = REFUSALS.filter(([, , , code]: any) => code !== null).map(([name, source, home, error]: any) => {
    let got = null;
    try { m.clientTranscriptImportPlan(source, { 'default-home': home }); } catch (e: any) { got = e.code; }
    if (got !== error) throw new Error(`import refusal ${name}: expected ${error}, got ${got}`);
    return { name, source, 'default-home': home, error };
  });
  // A path segment named `*` is a literal name, not a pattern: the host never globs. It plans to open exactly it.
  const literal = REFUSALS.find(([name]: any) => name === 'wildcard');
  const literalPlan = m.clientTranscriptImportPlan(literal[1], { 'default-home': HOME });

  const RESULTS: any[] = [
    ['copied', { outcome: 'copied', sha256: `sha256:${'3'.repeat(64)}`, bytes: 48213 }, null],
    ['copied-empty', { outcome: 'copied', sha256: `sha256:${'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'}`, bytes: 0 }, null],
    ['not-found', { outcome: 'not-found', reason: null }, null],
    ['destination-exists', { outcome: 'destination-exists', reason: null }, null],
    ['refused-link', { outcome: 'refused', reason: 'not-a-regular-file' }, null],
    ['refused-too-large', { outcome: 'refused', reason: 'too-large' }, null],
    ['refused-changed', { outcome: 'refused', reason: 'changed-during-copy' }, null],
    ['copied-without-hash', { outcome: 'copied', bytes: 10 }, 'invalid-import-result'],
    ['copied-over-limit', { outcome: 'copied', sha256: `sha256:${'3'.repeat(64)}`, bytes: 268435457 }, 'invalid-import-result'],
    ['not-found-with-other-path', { outcome: 'not-found', reason: null, 'tried-path': `${ACCOUNT}/.claude/projects` }, 'invalid-import-result'],
    ['searched', { outcome: 'found-elsewhere', reason: null }, 'invalid-import-result'],
    ['refused-unknown-reason', { outcome: 'refused', reason: 'other' }, 'invalid-import-result'],
  ];
  const results = RESULTS.map(([name, result, problem]: any) => {
    const got = m.clientTranscriptImportResultProblem(result);
    if (got !== problem) throw new Error(`result ${name}: expected ${problem}, got ${got}`);
    return { name, result, problem };
  });

  // The continue card's account-origin lines, and the disclosure version that binds them into a grant.
  const claudePlan = JSON.parse(plans[0].plan);
  const turn = m.clientDesktopOperationPlan(CONTINUE, { 'request-id': 'req-import-0001', selector: { capability: CONTINUE.capability, service: CONTINUE.service, operation: CONTINUE.operation },
    args: { agent: 'claude-code', cwd: { kind: 'worktree', id: 'wt-app-main', label: 'app-main' }, conversation: { id: CLAUDE_ID, label: 'テストの直し方' }, prompt: '続けてください。' },
    requester: { channel: 'ui', label: '保存した会話の入力欄' }, 'created-at': 1765100000000 });
  const origin = (locale: string) => { const c = m.clientAgentAccountOriginCard(turn, claudePlan, { locale }); return { lines: c.lines, paragraphs: c.paragraphs }; };
  const derived = m.clientAccountOriginDisclosureVersion(VERSION, claudePlan);
  let mismatch = null;
  try { m.clientAgentAccountOriginCard(turn, JSON.parse(plans[1].plan)); } catch (e: any) { mismatch = e.code; }
  if (mismatch !== 'account-origin-mismatch') throw new Error('account origin mismatch not refused');
  // A grant issued on the card with the account-origin lines escalates when the card is shown without them.
  const store = m.createClientConsentLedger({ now: () => 1765100060000 });
  const approved = { 'request-id': turn['request-id'], decision: 'approved', plan: m.clientDesktopPlanDigest(turn).json, 'op-digest': m.clientDesktopPlanDigest(turn).digest, 'local-authentication-result': 'passed' };
  const issued = store.issue(approved, { 'grant-id': 'grant-import-0001', 'expires-in-ms': 3600000, 'use-limit': 3 }, { 'binary-sha256': BINARY, 'disclosure-version': derived });
  if (!issued.ok) throw new Error(`grant: ${issued.error}`);
  const next = m.clientDesktopOperationPlan(CONTINUE, { 'request-id': 'req-import-0002', selector: { capability: CONTINUE.capability, service: CONTINUE.service, operation: CONTINUE.operation },
    args: { agent: 'claude-code', cwd: { kind: 'worktree', id: 'wt-app-main', label: 'app-main' }, conversation: { id: CLAUDE_ID, label: 'テストの直し方' }, prompt: 'テストも実行してください。' },
    requester: { channel: 'ui', label: '保存した会話の入力欄' }, 'created-at': 1765100100000 });
  const grantMatches = [['with-account-origin', derived, null], ['without-account-origin', VERSION, 'disclosure-changed']].map(([name, version, reason]: any) => {
    const result = m.clientConsentGrantMatch(issued.grant, next, { 'binary-sha256': BINARY, 'disclosure-version': version }, 1765100120000);
    const expect = reason === null ? { ok: true, 'scope-digest': issued.grant['scope-digest'] } : { ok: false, reason };
    if (JSON.stringify(result) !== JSON.stringify(expect)) throw new Error(`account-origin grant ${name}: ${JSON.stringify(result)}`);
    return { name, 'disclosure-version': version, expect };
  });

  // Receipts: the copy, or why nothing was copied; one chain with the grants.
  const SEQUENCES: any[] = [
    ['copied', [[1765100000000, plans[0], RESULTS[0][1]]]],
    ['not-found-starts-nothing', [[1765100000000, plans[0], RESULTS[2][1]]]],
    ['destination-exists-is-not-overwritten', [[1765100000000, plans[1], RESULTS[3][1]]]],
    ['refused-link', [[1765100000000, plans[0], RESULTS[4][1]]]],
    ['invalid-result-writes-nothing', [[1765100000000, plans[0], RESULTS[7][1]], [1765100001000, plans[1], RESULTS[0][1]]]],
  ];
  const ledger = SEQUENCES.map(([name, steps]: any) => {
    let now = 0;
    const s = m.createClientConsentLedger({ now: () => now });
    const out = steps.map(([t, p, result]: any) => {
      now = t;
      const plan = JSON.parse(p.plan);
      const got = s.recordTranscriptImport(plan, result);
      const expect = { ok: got.ok, ...(got.ok ? {} : { error: got.error }), ...(got.receipt ? { receipt: m.clientConsentReceiptDigest(got.receipt).json, 'receipt-digest': got.digest } : {}) };
      return { at: t, plan: p.plan, result, expect };
    });
    const review = s.review();
    return { name, steps: out, head: review.head, receipts: review.receipts.length };
  });

  return {
    schema: 'kotoba.desktop-host-transcript-import-vectors.v1',
    'source-schema': m.CLIENT_TRANSCRIPT_SOURCE_SCHEMA,
    'plan-schema': m.CLIENT_TRANSCRIPT_IMPORT_SCHEMA,
    'receipt-schema': m.CLIENT_CONSENT_RECEIPT_SCHEMA,
    'digest-rule': 'sha256: + lowercase hex SHA-256 of UTF-8 (<schema> + LF + canonical JSON): the source record (transcript-source.v1, as source-record-digest), the import plan (transcript-import.v1) and receipts (receipt.v1, the consent ledger chain)',
    'layout-rule': 'claude-code: <account-root=…/.claude>/projects/<one segment>/<conversation-id>.jsonl; codex: <account-root=…/.codex, or the record account-root (the CODEX_HOME Orca recorded, JUN-1615)>/sessions/YYYY/MM/DD/rollout-YYYY-MM-DDTHH-MM-SS-<conversation-id>.jsonl; the destination is <default-home>/.claude or /.codex plus the same relative path',
    'host-rule': 'open only plan.source.path, read-only with O_RDONLY|O_NOFOLLOW|O_CLOEXEC; ENOENT is not-found and nothing else is looked up, listed or searched; create plan.destination.path with O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC and mode 0600 (missing parents 0700, never through a link); EEXIST is destination-exists and nothing is overwritten; never modify the original; record the receipt before the continuation is started',
    note: 'Synthetic paths, labels and hashes. No account home was read. Wording is draft.',
    providers: m.CLIENT_TRANSCRIPT_PROVIDERS, outcomes: m.CLIENT_TRANSCRIPT_IMPORT_OUTCOMES, 'refusal-reasons': m.CLIENT_TRANSCRIPT_IMPORT_REFUSALS,
    'max-bytes': m.CLIENT_TRANSCRIPT_IMPORT_BYTES_MAX,
    plans, 'literal-segment-plan': m.clientTranscriptImportPlanDigest(literalPlan).json, refusals, results,
    'account-origin': { plan: m.clientDesktopPlanDigest(turn).json, 'import-plan': plans[0].plan, ja: origin('ja'), en: origin('en'),
      'disclosure-version': VERSION, 'derived-disclosure-version': derived, mismatch: { 'import-plan': plans[1].plan, error: mismatch },
      grant: issued.grant, 'next-turn': m.clientDesktopPlanDigest(next).json, 'grant-matches': grantMatches },
    ledger,
  };
}

export const serialize = (vectors: unknown) => `${JSON.stringify(vectors, null, 2)}\n`;

if (process.argv.includes('--write')) {
  const m = await import('../src/kotoba-client-runtime.js');
  writeFileSync(VECTORS_PATH, serialize(buildVectors(m)));
  console.log(`wrote ${VECTORS_PATH}`);
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const m = await import('../src/kotoba-client-runtime.js');
  const same = readFileSync(VECTORS_PATH, 'utf8') === serialize(buildVectors(m));
  console.log(same ? 'vectors up to date' : 'vectors differ: run with --write');
  process.exitCode = same ? 0 : 1;
}
