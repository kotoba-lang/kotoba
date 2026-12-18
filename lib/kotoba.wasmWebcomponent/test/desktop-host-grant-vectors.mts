// JUN-1611: builds the scoped ConsentGrant conformance vectors (desktop host-consent profile, grants for
// agent-conversation-continue only) from the canonical runtime.
// `node test/desktop-host-grant-vectors.mts --write` regenerates test/vectors/desktop-host-grant-v1.json;
// verify-client-desktop-grant.mts checks that the file and the runtime still agree byte for byte.
// A host adapter in another language (Syachi's Rust host) must reproduce every scope and scope digest, every
// disclosure record, give every match vector its result (ok, or the exact escalation reason), refuse every issue
// refusal with the given code, and give every store step its `expect`, receipt and receipt digest, ending at `head`.
// The ssh, update and agent vectors are unchanged by this file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-grant-v1.json', import.meta.url));
const SSH_VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-consent-v1.json', import.meta.url));
// The agent operations come from the unchanged agent vector file (read, never regenerated here).
const AGENT_VECTORS = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-agent-v1.json', import.meta.url)), 'utf8'));
const DESCRIPTOR = AGENT_VECTORS.descriptor;
const PROMPT_FILE_DESCRIPTOR = AGENT_VECTORS['prompt-file-descriptor'];

// Synthetic values only. The binary hashes stand for what the host measured of the installed CLI; nothing here was
// measured from a real program, and no prompt was sent anywhere.
const BINARY = `sha256:${'1'.repeat(64)}`;
const OTHER_BINARY = `sha256:${'2'.repeat(64)}`;
const VERSION = 'agent-card-2026-12-06';
const CONTEXT = Object.freeze({ 'binary-sha256': BINARY, 'disclosure-version': VERSION });

const op = (descriptor: any, action: string) => descriptor.operations.find((o: any) => o.endpoint.action === action);
const CONTINUE = op(DESCRIPTOR, 'agent-conversation-continue');
const NEW = op(DESCRIPTOR, 'agent-conversation-new');
const TERMINAL = op(DESCRIPTOR, 'agent-terminal');
const FILE_CONTINUE = op(PROMPT_FILE_DESCRIPTOR, 'agent-conversation-continue');
const withDisclosure = (patch: any, drop: string[] = []) => {
  const disclosure: any = { ...CONTINUE.disclosure, ...patch };
  for (const key of drop) delete disclosure[key];
  return { ...CONTINUE, disclosure };
};
// Operation variants: one scope field changes in each.
const VARIANTS: any = {
  recipient: withDisclosure({ recipient: 'Anthropic（別の推論サービス）' }),
  country: withDisclosure({ country: 'JP' }, ['countryStatus', 'country-name', 'foreign-info-url']),
  purpose: withDisclosure({ purpose: '保存した会話をエージェントと続けて、ファイルを書き換えるため' }),
  categories: { ...CONTINUE, 'data-categories': [...CONTINUE['data-categories'], 'client-address'] },
  credentials: { ...CONTINUE, 'data-categories': [...CONTINUE['data-categories'], 'credentials'] },
  keychain: { ...CONTINUE, 'data-categories': [...CONTINUE['data-categories'], 'keychain'] },
  payment: { ...CONTINUE, 'data-categories': [...CONTINUE['data-categories'], 'payment'] },
  keys: { ...CONTINUE, 'data-categories': [...CONTINUE['data-categories'], 'keys'] },
  argv: { ...CONTINUE, endpoint: { ...CONTINUE.endpoint, agents: [{ ...CONTINUE.endpoint.agents[0], argv: ['claude', '-p', '--resume', ':conversation', '--model', 'opus', '--output-format', 'stream-json', '--verbose'] }] } },
  limits: { ...CONTINUE, endpoint: { ...CONTINUE.endpoint, 'max-output-bytes': 8388608 } },
};

const sel = (o: any) => ({ capability: o.capability, service: o.service, operation: o.operation });
const UI = { channel: 'ui', label: '保存した会話の入力欄' };
const UI_OTHER = { channel: 'ui', label: '会話の一覧から' };
const AGENT = { channel: 'cli-agent', label: 'worktree app-main の Claude Code から' };
const WT_MAIN = { kind: 'worktree', id: 'wt-app-main', label: 'app-main' };
const WT_RENAMED = { kind: 'worktree', id: 'wt-app-main', label: 'app-main（名前を変えたもの）' };
const HOME = { kind: 'folder', id: 'home', label: 'ホーム' };
const CONVERSATION = { id: '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', label: 'テストの直し方' };
const OTHER_CONVERSATION = { id: '9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e', label: '別の会話' };
let seq = 0;
const request = (o: any, args: any, requester: any = UI) => {
  seq++;
  return { 'request-id': `req-grant-${String(seq).padStart(4, '0')}`, selector: sel(o), args, requester, 'created-at': 1764990000000 + seq * 1000 };
};
const cont = (patch: any = {}, o: any = CONTINUE, requester: any = UI) =>
  request(o, { agent: 'claude-code', cwd: WT_MAIN, conversation: CONVERSATION, prompt: 'では、その直し方で書き換えてください。', ...patch }, requester);

export function buildVectors(m: any) {
  seq = 0;
  const plan = (o: any, r: any) => m.clientDesktopOperationPlan(o, r);
  const json = (p: any) => m.clientDesktopPlanDigest(p).json;
  const digest = (p: any) => m.clientDesktopPlanDigest(p).digest;
  // The full-card turn the person approved and issued the grant from (UI, LocalAuthentication passed).
  const issuing = plan(CONTINUE, cont());
  const turns = [1, 2, 3, 4].map((n) => plan(CONTINUE, cont({ prompt: `続けてください（${n} 回目）。テストも実行してください。` }, CONTINUE, n === 2 ? UI_OTHER : UI)));
  const plans: any = {
    'same-scope-next-turn': turns[0],
    'same-scope-other-requester-label': turns[1],
    'same-scope-renamed-folder-label': plan(CONTINUE, cont({ cwd: WT_RENAMED, prompt: 'フォルダの名前を変えました。続けてください。' })),
    'other-recipient': plan(VARIANTS.recipient, cont()),
    'other-country': plan(VARIANTS.country, cont()),
    'other-data-categories': plan(VARIANTS.categories, cont()),
    'other-folder': plan(CONTINUE, cont({ cwd: HOME })),
    'other-conversation': plan(CONTINUE, cont({ conversation: OTHER_CONVERSATION })),
    'other-disclosure-text': plan(VARIANTS.purpose, cont()),
    'other-argv': plan(VARIANTS.argv, cont()),
    'other-limits': plan(VARIANTS.limits, cont()),
    'other-provider-file-agent': plan(FILE_CONTINUE, request(FILE_CONTINUE, { agent: 'file-agent', cwd: WT_MAIN, conversation: CONVERSATION, prompt: '続けてください。' })),
    'agent-requester': plan(CONTINUE, cont({}, CONTINUE, AGENT)),
    'new-conversation': plan(NEW, request(NEW, { agent: 'claude-code', cwd: WT_MAIN, prompt: '新しい会話を始めます。' })),
    terminal: plan(TERMINAL, request(TERMINAL, { agent: 'claude-code', cwd: WT_MAIN })),
    'credentials-category': plan(VARIANTS.credentials, cont()),
    'keychain-category': plan(VARIANTS.keychain, cont()),
    'payment-category': plan(VARIANTS.payment, cont()),
    'keys-category': plan(VARIANTS.keys, cont()),
  };
  const sshSession = JSON.parse(JSON.parse(readFileSync(SSH_VECTORS_PATH, 'utf8')).plans.find((v: any) => v.name === 'session-ui-dns-host').plan);
  plans['ssh-session'] = sshSession;

  const approved = (p: any, la = 'passed') => ({ 'request-id': p['request-id'], decision: 'approved', plan: json(p), 'op-digest': digest(p), 'local-authentication-result': la });
  const CHOICE = { 'grant-id': 'grant-0001-continue', 'expires-in-ms': 3600000, 'use-limit': 3 };
  const ISSUED_AT = 1764990100000;

  // Scope, disclosure and card.
  const scopes = [['continue-ui', issuing], ['file-continue-ui', plans['other-provider-file-agent']]].map(([name, p]: any) => {
    const scope = m.clientConsentGrantScope(p, CONTEXT);
    const d = m.clientConsentGrantScopeDigest(scope);
    return { name, plan: json(p), context: CONTEXT, scope: d.json, 'scope-digest': d.digest };
  });
  const disclosures = [['continue-ui', issuing, VERSION], ['continue-ui-next-version', issuing, 'agent-card-2026-12-07'], ['other-disclosure-text', plans['other-disclosure-text'], VERSION]]
    .map(([name, p, version]: any) => ({ name, plan: json(p), version, disclosure: m.clientConsentDisclosure(p, version) }));
  const card = (locale: string) => { const c = m.clientConsentGrantCard(issuing, CHOICE, CONTEXT, { locale }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, choose: c.choose }; };

  // The grant every match vector starts from.
  let clock = ISSUED_AT;
  const store = m.createClientConsentGrantStore({ now: () => clock });
  const issued = store.issue(approved(issuing), CHOICE, CONTEXT);
  if (!issued.ok) throw new Error(`issue failed: ${issued.error}`);
  const grant = JSON.parse(JSON.stringify(issued.grant));
  const at = ISSUED_AT + 60000;
  const MATCHES: any[] = [
    ['match-next-turn', grant, plans['same-scope-next-turn'], CONTEXT, at, null],
    ['match-other-requester-label', grant, plans['same-scope-other-requester-label'], CONTEXT, at, null],
    ['match-renamed-folder-label', grant, plans['same-scope-renamed-folder-label'], CONTEXT, at, null],
    ['match-last-use', { ...grant, uses: 2 }, plans['same-scope-next-turn'], CONTEXT, at, null],
    ['match-last-millisecond', grant, plans['same-scope-next-turn'], CONTEXT, grant['expires-at'] - 1, null],
    ['escalate-destination', grant, plans['other-recipient'], CONTEXT, at, 'destination-changed'],
    ['escalate-country', grant, plans['other-country'], CONTEXT, at, 'country-changed'],
    ['escalate-data-categories', grant, plans['other-data-categories'], CONTEXT, at, 'data-categories-changed'],
    ['escalate-folder', grant, plans['other-folder'], CONTEXT, at, 'folder-changed'],
    ['escalate-conversation', grant, plans['other-conversation'], CONTEXT, at, 'conversation-changed'],
    ['escalate-binary-hash', grant, plans['same-scope-next-turn'], { ...CONTEXT, 'binary-sha256': OTHER_BINARY }, at, 'binary-changed'],
    ['escalate-binary-hash-missing', grant, plans['same-scope-next-turn'], { 'disclosure-version': VERSION }, at, 'binary-changed'],
    ['escalate-disclosure-version', grant, plans['same-scope-next-turn'], { ...CONTEXT, 'disclosure-version': 'agent-card-2026-12-07' }, at, 'disclosure-changed'],
    ['escalate-disclosure-text', grant, plans['other-disclosure-text'], CONTEXT, at, 'disclosure-changed'],
    ['escalate-argv', grant, plans['other-argv'], CONTEXT, at, 'agent-changed'],
    ['escalate-limits', grant, plans['other-limits'], CONTEXT, at, 'limits-changed'],
    ['escalate-other-provider', grant, plans['other-provider-file-agent'], CONTEXT, at, 'selector-changed'],
    ['escalate-expired', grant, plans['same-scope-next-turn'], CONTEXT, grant['expires-at'], 'grant-expired'],
    ['escalate-clock-before-issue', grant, plans['same-scope-next-turn'], CONTEXT, grant['issued-at'] - 1, 'grant-expired'],
    ['escalate-used-up', { ...grant, uses: 3 }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-used-up'],
    ['escalate-revoked', { ...grant, 'revoked-at': ISSUED_AT + 1000 }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-revoked'],
    ['escalate-no-grant', null, plans['same-scope-next-turn'], CONTEXT, at, 'grant-unknown'],
    // A scope widened in storage without its digest (or the reverse) never matches.
    ['escalate-tampered-scope', { ...grant, scope: { ...grant.scope, conversation: { id: OTHER_CONVERSATION.id } } }, plans['other-conversation'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-limit', { ...grant, 'use-limit': 'unlimited' }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-limit-over-bound', { ...grant, 'use-limit': 101 }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-expiry', { ...grant, 'expires-at': grant['issued-at'] + 86400001 }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-revocation', { ...grant, 'revoked-at': 'never' }, plans['same-scope-next-turn'], CONTEXT, at, 'grant-invalid'],
    ['escalate-new-conversation', grant, plans['new-conversation'], CONTEXT, at, 'new-conversation'],
    ['escalate-terminal', grant, plans.terminal, CONTEXT, at, 'terminal-not-grantable'],
    ['escalate-ssh-session', grant, plans['ssh-session'], CONTEXT, at, 'action-not-grantable'],
    ['escalate-agent-requester', grant, plans['agent-requester'], CONTEXT, at, 'requester-not-grantable'],
    ['escalate-credentials', grant, plans['credentials-category'], CONTEXT, at, 'category-not-grantable'],
    ['escalate-keychain', grant, plans['keychain-category'], CONTEXT, at, 'category-not-grantable'],
    ['escalate-payment', grant, plans['payment-category'], CONTEXT, at, 'category-not-grantable'],
    ['escalate-keys', grant, plans['keys-category'], CONTEXT, at, 'category-not-grantable'],
  ];
  const matches = MATCHES.map(([name, g, p, context, when, reason]: any) => {
    const result = m.clientConsentGrantMatch(g, p, context, when);
    const expect = reason === null ? { ok: true, 'scope-digest': grant['scope-digest'] } : { ok: false, reason };
    if (JSON.stringify(result) !== JSON.stringify(expect)) throw new Error(`match ${name}: expected ${JSON.stringify(expect)}, got ${JSON.stringify(result)}`);
    return { name, grant: g, plan: json(p), context, at: when, expect };
  });

  // Issue refusals, each against a fresh store. The stale plans are built without the sequence counter, so every
  // other vector keeps its request ids.
  const timed = (id: string, createdAt: number) => plan(CONTINUE, { 'request-id': id, selector: sel(CONTINUE),
    args: { agent: 'claude-code', cwd: WT_MAIN, conversation: CONVERSATION, prompt: 'では、その直し方で書き換えてください。' }, requester: UI, 'created-at': createdAt });
  const ISSUES: any[] = [
    ['denied-card', { ...approved(issuing), decision: 'denied' }, CHOICE, CONTEXT, 'not-approved'],
    ['local-authentication-missing', approved(issuing, 'not-run'), CHOICE, CONTEXT, 'local-authentication-required'],
    ['plan-digest-mismatch', { ...approved(issuing), 'op-digest': digest(plans['other-folder']) }, CHOICE, CONTEXT, 'digest-mismatch'],
    ['request-mismatch', { ...approved(issuing), 'request-id': 'req-grant-other' }, CHOICE, CONTEXT, 'request-mismatch'],
    ['new-conversation', approved(plans['new-conversation']), CHOICE, CONTEXT, 'new-conversation'],
    ['terminal', approved(plans.terminal), CHOICE, CONTEXT, 'terminal-not-grantable'],
    ['ssh-session', approved(plans['ssh-session']), CHOICE, CONTEXT, 'action-not-grantable'],
    ['agent-requester', approved(plans['agent-requester']), CHOICE, CONTEXT, 'requester-not-grantable'],
    ['credentials-category', approved(plans['credentials-category']), CHOICE, CONTEXT, 'category-not-grantable'],
    ['expiry-too-long', approved(issuing), { ...CHOICE, 'expires-in-ms': 86400001 }, CONTEXT, 'grant-expiry-out-of-bounds'],
    ['expiry-too-short', approved(issuing), { ...CHOICE, 'expires-in-ms': 59999 }, CONTEXT, 'grant-expiry-out-of-bounds'],
    ['expiry-missing', approved(issuing), { 'grant-id': CHOICE['grant-id'], 'use-limit': 3 }, CONTEXT, 'invalid-grant-choice'],
    ['use-limit-zero', approved(issuing), { ...CHOICE, 'use-limit': 0 }, CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['use-limit-over', approved(issuing), { ...CHOICE, 'use-limit': 101 }, CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['use-limit-unbounded', approved(issuing), { ...CHOICE, 'use-limit': null }, CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['grant-id-invalid', approved(issuing), { ...CHOICE, 'grant-id': 'g1' }, CONTEXT, 'invalid-grant-choice'],
    ['caller-scope-in-choice', approved(issuing), { ...CHOICE, scope: { conversation: '*' } }, CONTEXT, 'invalid-grant-choice'],
    ['binary-hash-missing', approved(issuing), CHOICE, { 'disclosure-version': VERSION }, 'invalid-grant-context'],
    ['binary-hash-not-sha256', approved(issuing), CHOICE, { ...CONTEXT, 'binary-sha256': 'md5:abc' }, 'invalid-grant-context'],
    ['disclosure-version-invalid', approved(issuing), CHOICE, { ...CONTEXT, 'disclosure-version': 'v 1' }, 'invalid-disclosure-version'],
    // An approval older than the ledger's pending and start windows, or dated after the host clock, issues nothing.
    ['approval-stale', approved(timed('req-grant-stale', ISSUED_AT - 130001)), CHOICE, CONTEXT, 'approval-stale'],
    ['approval-from-the-future', approved(timed('req-grant-future', ISSUED_AT + 1)), CHOICE, CONTEXT, 'approval-stale'],
  ];
  const issueRefusals = ISSUES.map(([name, result, choice, context, error]: any) => {
    const got = m.createClientConsentGrantStore({ now: () => ISSUED_AT }).issue(result, choice, context);
    if (got.ok || got.error !== error) throw new Error(`issue refusal ${name}: expected ${error}, got ${JSON.stringify(got)}`);
    return { name, result, choice, context, error };
  });

  // Store sequences: issue, run under the grant, escalate, record full-card turns, revoke, review.
  const issueStep = (t: number, choice: any = CHOICE): any => ['issue', t, { result: approved(issuing), choice, context: CONTEXT }];
  const runStep = (t: number, p: any, context: any = CONTEXT, id = CHOICE['grant-id']): any => ['run', t, { 'grant-id': id, plan: json(p), context }];
  const recordStep = (t: number, p: any, outcome: string): any => ['record', t, { plan: json(p), outcome }];
  const t0 = ISSUED_AT;
  const SEQUENCES: any[] = [
    ['issue-then-run-until-used-up', [recordStep(t0 - 5000, issuing, 'approved'), issueStep(t0),
      runStep(t0 + 60000, turns[0]), runStep(t0 + 120000, turns[1]), runStep(t0 + 180000, turns[2]),
      runStep(t0 + 240000, turns[3]), recordStep(t0 + 250000, turns[3], 'approved')]],
    ['revoke-is-immediate', [issueStep(t0), runStep(t0 + 60000, turns[0]), ['revoke', t0 + 61000, { 'grant-id': CHOICE['grant-id'] }],
      runStep(t0 + 62000, turns[1]), ['revoke', t0 + 63000, { 'grant-id': CHOICE['grant-id'] }]]],
    ['expiry', [issueStep(t0), runStep(t0 + 3599999, turns[0]), runStep(t0 + 3600000, turns[1])]],
    ['escalate-then-deny-sends-nothing', [issueStep(t0), runStep(t0 + 60000, plans['other-folder']), recordStep(t0 + 70000, plans['other-folder'], 'denied'),
      runStep(t0 + 80000, turns[0])]],
    ['escalations-do-not-use-the-grant', [issueStep(t0, { ...CHOICE, 'use-limit': 1 }), runStep(t0 + 1000, plans['other-recipient']), runStep(t0 + 2000, plans['other-country']),
      runStep(t0 + 3000, turns[0], { ...CONTEXT, 'binary-sha256': OTHER_BINARY }), runStep(t0 + 4000, turns[2], { ...CONTEXT, 'disclosure-version': 'agent-card-2026-12-07' }),
      runStep(t0 + 5000, plans['new-conversation']), runStep(t0 + 6000, plans.terminal), runStep(t0 + 7000, turns[1])]],
    ['request-id-runs-once', [issueStep(t0), runStep(t0 + 1000, turns[0]), runStep(t0 + 2000, turns[0])]],
    ['unknown-grant-escalates', [runStep(t0, turns[0], CONTEXT, 'grant-never-issued')]],
    ['grant-id-is-issued-once', [issueStep(t0), issueStep(t0 + 1000)]],
    // One approval issues one grant: a second grant id from the same full card would double the chosen uses.
    ['one-grant-per-approval', [issueStep(t0), issueStep(t0 + 1000, { ...CHOICE, 'grant-id': 'grant-0002-continue' })]],
    // The issuing turn ran on its full card; it never runs again under the grant.
    ['issuing-request-never-runs-under-grant', [issueStep(t0), runStep(t0 + 1000, issuing)]],
    // A turn decided on the full card (here denied) never runs under a grant afterwards.
    ['full-card-request-never-runs-under-grant', [issueStep(t0), recordStep(t0 + 1000, turns[0], 'denied'), runStep(t0 + 2000, turns[0])]],
  ];
  const ledger = SEQUENCES.map(([name, steps]: any) => {
    let now = 0;
    const s = m.createClientConsentGrantStore({ now: () => now });
    const out = steps.map(([call, t, arg]: any) => {
      now = t;
      let result: any;
      if (call === 'issue') result = s.issue(arg.result, arg.choice, arg.context);
      else if (call === 'run') result = s.run(arg['grant-id'], JSON.parse(arg.plan), arg.context);
      else if (call === 'record') result = s.recordFullCard(JSON.parse(arg.plan), arg.outcome);
      else result = s.revoke(arg['grant-id']);
      const expect = { ok: result.ok, ...(result.ok ? {} : { error: result.error }),
        ...(result.receipt ? { receipt: m.clientConsentReceiptDigest(result.receipt).json, 'receipt-digest': result.digest } : {}) };
      return { call, at: t, arg, expect };
    });
    const review = s.review();
    return { name, steps: out, 'grants-after': review.grants, head: review.head, receipts: review.receipts.length };
  });

  return {
    schema: 'kotoba.desktop-host-grant-vectors.v1',
    'grant-schema': m.CLIENT_CONSENT_GRANT_SCHEMA,
    'scope-schema': m.CLIENT_CONSENT_GRANT_SCOPE_SCHEMA,
    'receipt-schema': m.CLIENT_CONSENT_RECEIPT_SCHEMA,
    'disclosure-schema': m.CLIENT_CONSENT_DISCLOSURE_SCHEMA,
    'digest-rule': 'sha256: + lowercase hex SHA-256 of UTF-8 (<schema> + LF + canonical JSON), for scopes (grant-scope.v1), disclosures (disclosure.v1, over { disclosure, data-categories } of the plan) and receipts (receipt.v1); canonical JSON as desktop-host-consent-v1.json',
    'match-rule': 'checks run in the order of escalations; the first that applies is the reason; ok only when every scope field and the scope digest are equal, the grant is not revoked, at < expires-at and uses < use-limit',
    'ledger-rule': 'a receipt is written for every run (run-under-grant, escalated, approved, denied) and for grant-issued and grant-revoked; each names the previous receipt digest; head is the last digest; receipts hold no prompt text and no labels',
    note: 'Synthetic data. Binary hashes are placeholders; wording is draft. Bounds (24 h, 100 uses) are draft values for the owner.',
    bounds: { 'expires-in-ms': [m.CLIENT_CONSENT_GRANT_MIN_MS, m.CLIENT_CONSENT_GRANT_MAX_MS], 'use-limit': [1, m.CLIENT_CONSENT_GRANT_USES_MAX] },
    actions: m.CLIENT_CONSENT_GRANT_ACTIONS, categories: m.CLIENT_CONSENT_GRANT_CATEGORIES, escalations: m.CLIENT_CONSENT_GRANT_ESCALATIONS,
    descriptor: DESCRIPTOR, 'prompt-file-descriptor': PROMPT_FILE_DESCRIPTOR, variants: VARIANTS,
    scopes, disclosures, card: { plan: json(issuing), choice: CHOICE, context: CONTEXT, ja: card('ja'), en: card('en') },
    grant, matches, 'issue-refusals': issueRefusals, ledger,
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
