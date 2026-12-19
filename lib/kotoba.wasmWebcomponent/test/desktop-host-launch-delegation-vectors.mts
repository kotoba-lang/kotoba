// Bot item 1321 / JUN-1611 follow-up: builds the launch-delegation conformance vectors (a scoped delegation for
// agent-conversation-new from the host's own window, expressed as a dango chain) from the canonical runtime.
// `node test/desktop-host-launch-delegation-vectors.mts --write` regenerates
// test/vectors/desktop-host-launch-delegation-v1.json; verify-client-desktop-launch-delegation.mts checks that the file
// and the runtime still agree byte for byte. A host adapter in another language (Itonami's Rust host,
// src-tauri/src/launch_delegation.rs) must reproduce every scope and scope digest, every dango description, give every
// match vector its result (ok with the dango request facts, or the exact escalation reason) and refuse every issue
// refusal with the given code. The signed chain bytes are the dango oracle's vectors
// (lib/kotoba.dango/oracle/vectors/launch-delegation-chain-v1.json). Earlier vector files are unchanged.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-launch-delegation-v1.json', import.meta.url));
const AGENT_VECTORS = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-agent-v1.json', import.meta.url)), 'utf8'));
const DESCRIPTOR = AGENT_VECTORS.descriptor;

// Synthetic values only.
const BINARY = `sha256:${'1'.repeat(64)}`;
const OTHER_BINARY = `sha256:${'2'.repeat(64)}`;
const VERSION = 'agent-card-2026-12-18';
const CONTEXT = Object.freeze({ 'binary-sha256': BINARY, 'disclosure-version': VERSION });

const op = (action: string) => DESCRIPTOR.operations.find((o: any) => o.endpoint.action === action);
const NEW = op('agent-conversation-new');
const CONTINUE = op('agent-conversation-continue');
const TERMINAL = op('agent-terminal');
const withDisclosure = (patch: any, drop: string[] = []) => {
  const disclosure: any = { ...NEW.disclosure, ...patch };
  for (const key of drop) delete disclosure[key];
  return { ...NEW, disclosure };
};
const VARIANTS: any = {
  recipient: withDisclosure({ recipient: 'Anthropic（別の推論サービス）' }),
  country: withDisclosure({ country: 'JP' }, ['countryStatus', 'country-name', 'foreign-info-url']),
  purpose: withDisclosure({ purpose: '新しい会話をエージェントと始めて、ファイルを書き換えるため' }),
  categories: { ...NEW, 'data-categories': [...NEW['data-categories'], 'client-address'] },
  credentials: { ...NEW, 'data-categories': [...NEW['data-categories'], 'credentials'] },
  argv: { ...NEW, endpoint: { ...NEW.endpoint, agents: [{ ...NEW.endpoint.agents[0], argv: [...NEW.endpoint.agents[0].argv, '--model', 'opus'] }] } },
  limits: { ...NEW, endpoint: { ...NEW.endpoint, 'max-output-bytes': 8388608 } },
};

const sel = (o: any) => ({ capability: o.capability, service: o.service, operation: o.operation });
const UI = { channel: 'ui', label: '新しい会話' };
const UI_OTHER = { channel: 'ui', label: 'Bot の一覧から' };
const AGENT = { channel: 'cli-agent', label: 'worktree app-main の Claude Code から' };
const WT_MAIN = { kind: 'worktree', id: 'wt-app-main', label: 'app-main' };
const WT_RENAMED = { kind: 'worktree', id: 'wt-app-main', label: 'app-main（名前を変えたもの）' };
const HOME = { kind: 'folder', id: 'home', label: 'ホーム' };
const CONVERSATION = { id: '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', label: 'テストの直し方' };
let seq = 0;
const request = (o: any, args: any, requester: any = UI) => {
  seq++;
  return { 'request-id': `req-launch-${String(seq).padStart(4, '0')}`, selector: sel(o), args, requester, 'created-at': 1796600000000 + seq * 1000 };
};
const fresh = (patch: any = {}, o: any = NEW, requester: any = UI) =>
  request(o, { agent: 'claude-code', cwd: WT_MAIN, prompt: '新しい会話を始めます。', ...patch }, requester);

export function buildVectors(m: any) {
  seq = 0;
  const plan = (o: any, r: any) => m.clientDesktopOperationPlan(o, r);
  const json = (p: any) => m.clientDesktopPlanDigest(p).json;
  const setup = plan(NEW, fresh({ prompt: '委任の設定' }));
  const plans: any = {
    'same-scope-other-prompt': plan(NEW, fresh({ prompt: '別のお願いです。テストを直してください。' })),
    'same-scope-other-requester-label': plan(NEW, fresh({}, NEW, UI_OTHER)),
    'same-scope-renamed-folder-label': plan(NEW, fresh({ cwd: WT_RENAMED })),
    'other-recipient': plan(VARIANTS.recipient, fresh()),
    'other-country': plan(VARIANTS.country, fresh()),
    'other-data-categories': plan(VARIANTS.categories, fresh()),
    'other-folder': plan(NEW, fresh({ cwd: HOME })),
    'other-disclosure-text': plan(VARIANTS.purpose, fresh()),
    'other-argv': plan(VARIANTS.argv, fresh()),
    'other-limits': plan(VARIANTS.limits, fresh()),
    'agent-requester': plan(NEW, fresh({}, NEW, AGENT)),
    continue: plan(CONTINUE, request(CONTINUE, { agent: 'claude-code', cwd: WT_MAIN, conversation: CONVERSATION, prompt: '続けてください。' })),
    terminal: plan(TERMINAL, request(TERMINAL, { agent: 'claude-code', cwd: WT_MAIN })),
    'credentials-category': plan(VARIANTS.credentials, fresh()),
  };
  const CHOICE = { 'grant-id': 'delegation-0001-new', 'expires-in-ms': 3600000, 'use-limit': 3 };
  const ISSUED_AT = 1796600100000;
  const scope = m.clientLaunchDelegationScope(setup, CONTEXT);
  const d = m.clientLaunchDelegationScopeDigest(scope);
  const scopes = [{ name: 'new-ui', plan: json(setup), context: CONTEXT, scope: d.json, 'scope-digest': d.digest }];
  const delegation = JSON.parse(JSON.stringify(m.clientLaunchDelegation(setup, CHOICE, CONTEXT, ISSUED_AT)));
  const at = ISSUED_AT + 60000;
  const DANGO_CASES: any[] = [
    ['issued-on-a-second', `sha256:${'a'.repeat(64)}`, 1796600000000, 1796603600000],
    ['issued-inside-a-second', `sha256:${'b'.repeat(64)}`, 1796600000999, 1796600060500],
    ['delegation', delegation['scope-digest'], delegation['issued-at'], delegation['expires-at']],
  ];
  const dango = DANGO_CASES.map(([name, digest, issued, expires]) => ({ name, 'scope-digest': digest, 'issued-at': issued, 'expires-at': expires, dango: m.clientLaunchDelegationDango(digest, issued, expires) }));
  const edited = (patch: any) => ({ ...delegation, ...patch });
  const MATCHES: any[] = [
    ['match-other-prompt', delegation, plans['same-scope-other-prompt'], CONTEXT, at, null],
    ['match-other-requester-label', delegation, plans['same-scope-other-requester-label'], CONTEXT, at, null],
    ['match-renamed-folder-label', delegation, plans['same-scope-renamed-folder-label'], CONTEXT, at, null],
    ['match-last-use', edited({ uses: 2 }), plans['same-scope-other-prompt'], CONTEXT, at, null],
    ['match-last-millisecond', delegation, plans['same-scope-other-prompt'], CONTEXT, delegation['expires-at'] - 1, null],
    ['escalate-destination', delegation, plans['other-recipient'], CONTEXT, at, 'destination-changed'],
    ['escalate-country', delegation, plans['other-country'], CONTEXT, at, 'country-changed'],
    ['escalate-data-categories', delegation, plans['other-data-categories'], CONTEXT, at, 'data-categories-changed'],
    ['escalate-folder', delegation, plans['other-folder'], CONTEXT, at, 'folder-changed'],
    ['escalate-binary-hash', delegation, plans['same-scope-other-prompt'], { ...CONTEXT, 'binary-sha256': OTHER_BINARY }, at, 'binary-changed'],
    ['escalate-binary-hash-missing', delegation, plans['same-scope-other-prompt'], { 'disclosure-version': VERSION }, at, 'binary-changed'],
    ['escalate-disclosure-version', delegation, plans['same-scope-other-prompt'], { ...CONTEXT, 'disclosure-version': 'agent-card-2026-12-19' }, at, 'disclosure-changed'],
    ['escalate-disclosure-text', delegation, plans['other-disclosure-text'], CONTEXT, at, 'disclosure-changed'],
    ['escalate-argv', delegation, plans['other-argv'], CONTEXT, at, 'agent-changed'],
    ['escalate-limits', delegation, plans['other-limits'], CONTEXT, at, 'limits-changed'],
    ['escalate-expired', delegation, plans['same-scope-other-prompt'], CONTEXT, delegation['expires-at'], 'grant-expired'],
    ['escalate-clock-before-issue', delegation, plans['same-scope-other-prompt'], CONTEXT, delegation['issued-at'] - 1, 'grant-expired'],
    ['escalate-used-up', edited({ uses: 3 }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-used-up'],
    ['escalate-revoked', edited({ 'revoked-at': at - 1 }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-revoked'],
    ['escalate-unknown', null, plans['same-scope-other-prompt'], CONTEXT, at, 'grant-unknown'],
    ['escalate-agent-requester', delegation, plans['agent-requester'], CONTEXT, at, 'requester-not-grantable'],
    ['escalate-continue', delegation, plans.continue, CONTEXT, at, 'action-not-grantable'],
    ['escalate-terminal', delegation, plans.terminal, CONTEXT, at, 'terminal-not-grantable'],
    ['escalate-credentials', delegation, plans['credentials-category'], CONTEXT, at, 'category-not-grantable'],
    ['invalid-longer-expiry', edited({ 'expires-at': delegation['issued-at'] + 86400001 }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-invalid'],
    ['invalid-more-uses', edited({ 'use-limit': 101 }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-invalid'],
    ['invalid-widened-scope', edited({ scope: { ...delegation.scope, workspace: { kind: 'folder', id: 'home' } } }), plans['other-folder'], CONTEXT, at, 'grant-invalid'],
    ['invalid-dango-edited', edited({ dango: { ...delegation.dango, before: delegation.dango.before + 3600 } }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-invalid'],
    ['invalid-dango-missing', (({ dango: _, ...rest }) => rest)(delegation), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-invalid'],
    ['invalid-conversation-grant-schema', edited({ schema: m.CLIENT_CONSENT_GRANT_SCHEMA }), plans['same-scope-other-prompt'], CONTEXT, at, 'grant-invalid'],
  ];
  const matches = MATCHES.map(([name, g, p, context, t, expected]) => {
    const r = m.clientLaunchDelegationMatch(g, p, context, t);
    if ((r.ok ? null : r.reason) !== expected) throw new Error(`${name}: expected ${expected}, got ${r.ok ? 'ok' : r.reason}`);
    return { name, delegation: g, plan: json(p), context, at: t, expect: r.ok ? { ok: true, 'scope-digest': r['scope-digest'], request: r.request } : { ok: false, reason: r.reason } };
  });
  // The conversation grant keeps refusing a new conversation: the two kinds stay separate.
  const conversationGrantOnNew = m.clientConsentGrantMatch({ schema: m.CLIENT_CONSENT_GRANT_SCHEMA }, plans['same-scope-other-prompt'], CONTEXT, at);
  const REFUSALS: any[] = [
    ['expiry-too-short', setup, { ...CHOICE, 'expires-in-ms': 59999 }],
    ['expiry-too-long', setup, { ...CHOICE, 'expires-in-ms': 86400001 }],
    ['uses-zero', setup, { ...CHOICE, 'use-limit': 0 }],
    ['uses-too-many', setup, { ...CHOICE, 'use-limit': 101 }],
    ['choice-extra-key', setup, { ...CHOICE, scope: 'wider' }],
    ['agent-requester', plans['agent-requester'], CHOICE],
    ['continue', plans.continue, CHOICE],
    ['credentials', plans['credentials-category'], CHOICE],
  ];
  const refusals = REFUSALS.map(([name, p, choice]) => {
    let code = null;
    try { m.clientLaunchDelegation(p, choice, CONTEXT, ISSUED_AT); } catch (error: any) { code = error.code; }
    if (!code) throw new Error(`${name}: not refused`);
    return { name, plan: json(p), choice, code };
  });
  return {
    schema: 'kotoba.desktop-host-launch-delegation-vectors.v1',
    'delegation-schema': m.CLIENT_LAUNCH_DELEGATION_SCHEMA,
    'scope-schema': m.CLIENT_LAUNCH_DELEGATION_SCOPE_SCHEMA,
    'digest-rule': 'scope digest: sha256: + lowercase hex SHA-256 of UTF-8 (kotoba.desktop-consent.launch-delegation-scope.v1 + LF + canonical JSON); caveat-digest: sha256: + hex SHA-256 of the UTF-8 caveats text',
    'dango-rule': 'kind agent/conversation-new; resource kotoba://desktop/launch-delegation/<scope digest hex>; before = floor(expires-at / 1000); caveats [[:= :req/holder "ui"] [:>= :req/now floor(issued-at / 1000)]]; the host root key signs the root block and seals it (lib/kotoba.dango/oracle/vectors/launch-delegation-chain-v1.json)',
    'match-rule': 'checks run in the order of escalations; ok only when every scope field and the scope digest are equal, the dango description is the one bound to the scope digest and window, the delegation is not revoked, issued-at <= at < expires-at and uses < use-limit; the host also verifies the signed chain against the returned request facts',
    'kind-rule': 'a second named grant kind beside the JUN-1611 conversation grant; clientConsentGrantMatch still refuses agent-conversation-new with new-conversation',
    note: 'Synthetic data. Binary hashes are placeholders.',
    bounds: { 'expires-in-ms': [m.CLIENT_CONSENT_GRANT_MIN_MS, m.CLIENT_CONSENT_GRANT_MAX_MS], 'use-limit': [1, m.CLIENT_CONSENT_GRANT_USES_MAX] },
    categories: m.CLIENT_CONSENT_GRANT_CATEGORIES, escalations: m.CLIENT_LAUNCH_DELEGATION_ESCALATIONS, 'dango-profile': m.CLIENT_LAUNCH_DELEGATION_DANGO,
    variants: VARIANTS, scopes, dango, choice: CHOICE, 'issued-at': ISSUED_AT, delegation, matches,
    'conversation-grant-on-new': conversationGrantOnNew, 'issue-refusals': refusals,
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
