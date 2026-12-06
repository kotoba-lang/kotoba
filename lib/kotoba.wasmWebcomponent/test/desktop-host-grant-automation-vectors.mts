// JUN-1614: builds the automation grant conformance vectors (desktop host-consent profile: scheduled runs of an
// automation under an automation grant, the 'scheduler' requester, lastRunStatus, and one receipt chain shared with
// conversation grants and transcript imports) from the canonical runtime.
// `node test/desktop-host-grant-automation-vectors.mts --write` regenerates test/vectors/desktop-host-grant-automation-v1.json;
// verify-client-desktop-automation-grant.mts checks that the file and the runtime still agree byte for byte.
// A host adapter in another language (Syachi's Rust host) must reproduce every trigger result and text, every run
// plan and digest, every scope and scope digest, give every match vector its result (ok, or the exact escalation
// reason), refuse every issue refusal with the given code, and give every ledger step its `expect`, receipt and
// receipt digest, ending at `head`. The ssh, update, agent and conversation-grant vector files are unchanged.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-grant-automation-v1.json', import.meta.url));
// Read, never regenerated here.
const AGENT_VECTORS = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-agent-v1.json', import.meta.url)), 'utf8'));
const GRANT_VECTORS = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-grant-v1.json', import.meta.url)), 'utf8'));
const DESCRIPTOR = AGENT_VECTORS.descriptor;

// Synthetic values only: the binary hashes stand for what the host measured; nothing was measured from a real
// program, no agent was started and no prompt was sent anywhere.
const BINARY = `sha256:${'1'.repeat(64)}`;
const OTHER_BINARY = `sha256:${'2'.repeat(64)}`;
const VERSION = 'automation-card-2026-12-06';
const CONTEXT = Object.freeze({ 'binary-sha256': BINARY, 'disclosure-version': VERSION });

const ops = DESCRIPTOR.operations;
const NEW = ops.find((o: any) => o.service === 'anthropic-claude-code' && o.endpoint.action === 'agent-conversation-new');
const CODEX = ops.find((o: any) => o.service === 'openai-codex');
const CONTINUE = ops.find((o: any) => o.endpoint.action === 'agent-conversation-continue');
const TERMINAL = ops.find((o: any) => o.endpoint.action === 'agent-terminal');
const withDisclosure = (patch: any, drop: string[] = []) => {
  const disclosure: any = { ...NEW.disclosure, ...patch };
  for (const key of drop) delete disclosure[key];
  return { ...NEW, disclosure };
};
const VARIANTS: any = {
  recipient: withDisclosure({ recipient: 'Anthropic（別の推論サービス）' }),
  country: withDisclosure({ country: 'JP' }, ['countryStatus', 'country-name', 'foreign-info-url']),
  purpose: withDisclosure({ purpose: '自動化で、ファイルを書き換えるため' }),
  categories: { ...NEW, 'data-categories': [...NEW['data-categories'], 'client-address'] },
  credentials: { ...NEW, 'data-categories': [...NEW['data-categories'], 'credentials'] },
  keychain: { ...NEW, 'data-categories': [...NEW['data-categories'], 'keychain'] },
  limits: { ...NEW, endpoint: { ...NEW.endpoint, 'timeout-ms': 300000 } },
};

const sel = (o: any) => ({ capability: o.capability, service: o.service, operation: o.operation });
const UI = { channel: 'ui', label: '自動化の設定画面' };
const SCHEDULER = { channel: 'scheduler', label: '自動化「夜のテスト」の予定' };
const WT_MAIN = { kind: 'worktree', id: 'wt-app-main', label: 'app-main' };
const WT_RENAMED = { kind: 'worktree', id: 'wt-app-main', label: 'app-main（名前を変えたもの）' };
const HOME = { kind: 'folder', id: 'home', label: 'ホーム' };
const PROMPT = 'テストをすべて実行して、失敗したものを報告してください。';
const DAILY = { kind: 'daily', at: '02:30', 'time-zone': 'Asia/Tokyo' };
const AUTO = { id: 'auto-nightly-tests', label: '夜のテスト', trigger: DAILY };
const T0 = 1765000000000;
const DAY = 86400000;
let seq = 0;
const nextId = () => { seq++; return { id: `req-auto-${String(seq).padStart(4, '0')}`, at: T0 + seq * 1000 }; };
// The full-card plan the person approves in the app (an ordinary agent-conversation-new plan from the ui requester).
const uiRequest = (o: any = NEW, args: any = {}, createdAt?: number) => {
  const { id, at } = nextId();
  return { 'request-id': id, selector: sel(o), args: { agent: 'claude-code', cwd: WT_MAIN, prompt: PROMPT, ...args }, requester: UI, 'created-at': createdAt ?? at };
};
// A scheduled run.
const schedRequest = (o: any = NEW, args: any = {}, automation: any = {}, dueAt = T0 + DAY) => {
  const { id } = nextId();
  return { 'request-id': id, selector: sel(o), args: { agent: 'claude-code', cwd: WT_MAIN, prompt: PROMPT, ...args },
    automation: { ...AUTO, 'due-at': dueAt, ...automation }, requester: SCHEDULER, 'created-at': dueAt };
};

export function buildVectors(m: any) {
  seq = 0;
  const json = (p: any) => m.clientDesktopPlanDigest(p).json;
  const digest = (p: any) => m.clientDesktopPlanDigest(p).digest;
  const ui = (o?: any, args?: any, createdAt?: number) => m.clientDesktopOperationPlan(o ?? NEW, uiRequest(o, args, createdAt));
  const run = (o?: any, args?: any, automation?: any, dueAt?: number) => m.clientAutomationRunPlan(o ?? NEW, schedRequest(o, args, automation, dueAt));
  const ISSUE_CONTEXT = { ...CONTEXT, automation: AUTO };

  // Triggers.
  const TRIGGERS: any[] = [
    ['interval', { kind: 'interval', 'every-minutes': 30 }, null],
    ['daily', DAILY, null],
    ['weekly', { kind: 'weekly', days: ['mon', 'wed', 'fri'], at: '09:00', 'time-zone': 'Asia/Tokyo' }, null],
    ['cron', { kind: 'cron', expression: '*/15 9-18 * * 1-5', 'time-zone': 'UTC' }, null],
    ['interval-too-short', { kind: 'interval', 'every-minutes': 4 }, 'invalid-automation-trigger'],
    ['interval-too-long', { kind: 'interval', 'every-minutes': 10081 }, 'invalid-automation-trigger'],
    ['daily-bad-time', { kind: 'daily', at: '24:00', 'time-zone': 'Asia/Tokyo' }, 'invalid-automation-trigger'],
    ['daily-no-zone', { kind: 'daily', at: '02:30' }, 'invalid-automation-trigger'],
    ['daily-bad-zone', { kind: 'daily', at: '02:30', 'time-zone': '../etc/localtime' }, 'invalid-automation-trigger'],
    ['weekly-unordered', { kind: 'weekly', days: ['fri', 'mon'], at: '09:00', 'time-zone': 'UTC' }, 'invalid-automation-trigger'],
    ['weekly-duplicate', { kind: 'weekly', days: ['mon', 'mon'], at: '09:00', 'time-zone': 'UTC' }, 'invalid-automation-trigger'],
    ['weekly-empty', { kind: 'weekly', days: [], at: '09:00', 'time-zone': 'UTC' }, 'invalid-automation-trigger'],
    ['cron-six-fields', { kind: 'cron', expression: '0 */15 9-18 * * 1-5', 'time-zone': 'UTC' }, 'invalid-automation-trigger'],
    ['cron-shell', { kind: 'cron', expression: '* * * * $(id)', 'time-zone': 'UTC' }, 'invalid-automation-trigger'],
    ['unknown-kind', { kind: 'on-login' }, 'invalid-automation-trigger'],
    ['extra-key', { ...DAILY, jitter: 5 }, 'invalid-automation-trigger'],
  ];
  const triggers = TRIGGERS.map(([name, trigger, problem]: any) => {
    const got = m.clientAutomationTriggerProblem(trigger);
    if (got !== problem) throw new Error(`trigger ${name}: expected ${problem}, got ${got}`);
    return { name, trigger, problem, ...(problem ? {} : { ja: m.clientAutomationTriggerText(trigger, { locale: 'ja' }), en: m.clientAutomationTriggerText(trigger, { locale: 'en' }) }) };
  });

  // The full-card plan the grant is issued from, and the scheduled runs.
  const issuing = ui();
  const runs = [1, 2, 3, 4, 5].map((n) => run(NEW, {}, {}, T0 + n * DAY));
  const plans: any = {
    'next-run': runs[0],
    'renamed-folder-label': run(NEW, { cwd: WT_RENAMED }),
    'renamed-automation-label': run(NEW, {}, { label: '夜のテスト（名前を変えたもの）' }),
    'other-automation': run(NEW, {}, { id: 'auto-other' }),
    'other-trigger': run(NEW, {}, { trigger: { ...DAILY, at: '03:30' } }),
    'other-prompt': run(NEW, { prompt: `${PROMPT}終わったら push してください。` }),
    'other-agent': run(NEW, { agent: 'claude-code-sonnet' }),
    'other-provider': run(CODEX, { agent: 'codex' }),
    'other-recipient': run(VARIANTS.recipient),
    'other-country': run(VARIANTS.country),
    'other-data-categories': run(VARIANTS.categories),
    'other-folder': run(NEW, { cwd: HOME }),
    'other-disclosure-text': run(VARIANTS.purpose),
    'other-limits': run(VARIANTS.limits),
    'credentials-category': run(VARIANTS.credentials),
    'keychain-category': run(VARIANTS.keychain),
    'ui-run-now': ui(),
    'continue-turn': m.clientDesktopOperationPlan(CONTINUE, { 'request-id': 'req-auto-continue', selector: sel(CONTINUE),
      args: { agent: 'claude-code', cwd: WT_MAIN, conversation: { id: '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', label: 'テストの直し方' }, prompt: '続けてください。' },
      requester: UI, 'created-at': T0 }),
    terminal: m.clientDesktopOperationPlan(TERMINAL, { 'request-id': 'req-auto-terminal', selector: sel(TERMINAL), args: { agent: 'claude-code', cwd: WT_MAIN }, requester: UI, 'created-at': T0 }),
  };
  const runPlans = Object.entries(plans).filter(([, p]: any) => p.requester.channel === 'scheduler').map(([name, p]: any) => ({ name, plan: json(p), digest: digest(p) }));

  // Run plan refusals: the scheduler requester is valid only here, and only for agent-conversation-new.
  const base = () => schedRequest();
  const RUN_REFUSALS: any[] = [
    ['ui-requester', NEW, { ...base(), requester: UI }, 'invalid-requester'],
    ['cli-agent-requester', NEW, { ...base(), requester: { channel: 'cli-agent', label: 'エージェントから' } }, 'invalid-requester'],
    ['no-automation', NEW, (({ automation, ...rest }: any) => rest)(base()), 'invalid-request'],
    ['bad-automation-id', NEW, { ...base(), automation: { ...AUTO, id: '-x', 'due-at': T0 } }, 'invalid-automation'],
    ['bad-trigger', NEW, { ...base(), automation: { ...AUTO, trigger: { kind: 'interval', 'every-minutes': 1 }, 'due-at': T0 } }, 'invalid-automation-trigger'],
    ['due-at-missing', NEW, { ...base(), automation: AUTO }, 'invalid-automation'],
    ['continue-operation', CONTINUE, { ...base(), selector: sel(CONTINUE) }, 'not-an-automation'],
    ['terminal-operation', TERMINAL, { ...base(), selector: sel(TERMINAL) }, 'not-an-automation'],
    ['caller-argv', NEW, { ...base(), args: { agent: 'claude-code', cwd: WT_MAIN, prompt: PROMPT, argv: ['sh', '-c', 'id'] } }, 'invalid-args'],
    ['raw-path-folder', NEW, { ...base(), args: { agent: 'claude-code', cwd: '/Users/someone/app', prompt: PROMPT } }, 'invalid-agent-cwd'],
  ];
  const runRefusals = RUN_REFUSALS.map(([name, o, request, error]: any) => {
    let got = null;
    try { m.clientAutomationRunPlan(o, request); } catch (e: any) { got = e.code; }
    if (got !== error) throw new Error(`run refusal ${name}: expected ${error}, got ${got}`);
    return { name, operation: `${o.service} ${o.endpoint.action}`, request, error };
  });
  // The ordinary plan builder still refuses the scheduler requester.
  let schedulerElsewhere = null;
  try { m.clientDesktopOperationPlan(NEW, { ...uiRequest(), requester: SCHEDULER }); } catch (e: any) { schedulerElsewhere = e.code; }
  if (schedulerElsewhere !== 'invalid-requester') throw new Error('scheduler accepted by the ordinary plan builder');

  // Scope: the one the person approves equals the one every unchanged scheduled run computes.
  const issuingScope = m.clientAutomationGrantScope(issuing, ISSUE_CONTEXT);
  const runScope = m.clientAutomationGrantScope(runs[0], CONTEXT);
  const scopes = [['issuing-ui-plan', issuing, ISSUE_CONTEXT, issuingScope], ['scheduled-run', runs[0], CONTEXT, runScope]].map(([name, p, context, scope]: any) => {
    const d = m.clientAutomationGrantScopeDigest(scope);
    return { name, plan: json(p), context, scope: d.json, 'scope-digest': d.digest };
  });
  if (scopes[0]['scope-digest'] !== scopes[1]['scope-digest']) throw new Error('issuing and run scopes differ');

  const CHOICE = { 'grant-id': 'grant-auto-0001', 'expires-in-ms': 7 * DAY, 'use-limit': 7 };
  const card = (locale: string) => { const c = m.clientAutomationGrantCard(issuing, CHOICE, ISSUE_CONTEXT, { locale }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, choose: c.choose }; };
  const approved = (p: any, la = 'passed') => ({ 'request-id': p['request-id'], decision: 'approved', plan: json(p), 'op-digest': digest(p), 'local-authentication-result': la });
  const ISSUED_AT = T0 + 60000;

  let clock = ISSUED_AT;
  const ledger0 = m.createClientConsentLedger({ now: () => clock });
  const issued = ledger0.issueAutomation(approved(issuing), CHOICE, ISSUE_CONTEXT);
  if (!issued.ok) throw new Error(`issue failed: ${issued.error}`);
  const grant = JSON.parse(JSON.stringify(issued.grant));
  const conversationGrant = GRANT_VECTORS.grant;
  const at = T0 + DAY;
  const MATCHES: any[] = [
    ['match-next-run', grant, plans['next-run'], CONTEXT, at, null],
    ['match-renamed-folder-label', grant, plans['renamed-folder-label'], CONTEXT, at, null],
    ['match-renamed-automation-label', grant, plans['renamed-automation-label'], CONTEXT, at, null],
    ['match-last-use', { ...grant, uses: 6 }, plans['next-run'], CONTEXT, at, null],
    ['match-last-millisecond', grant, plans['next-run'], CONTEXT, grant['expires-at'] - 1, null],
    ['escalate-continue-turn', grant, plans['continue-turn'], CONTEXT, at, 'not-an-automation'],
    ['escalate-terminal', grant, plans.terminal, CONTEXT, at, 'not-an-automation'],
    ['escalate-ui-run-now', grant, plans['ui-run-now'], CONTEXT, at, 'requester-not-grantable'],
    ['escalate-credentials', grant, plans['credentials-category'], CONTEXT, at, 'category-not-grantable'],
    ['escalate-keychain', grant, plans['keychain-category'], CONTEXT, at, 'category-not-grantable'],
    ['escalate-no-grant', null, plans['next-run'], CONTEXT, at, 'grant-unknown'],
    ['escalate-conversation-grant', conversationGrant, plans['next-run'], CONTEXT, at, 'grant-kind-mismatch'],
    ['escalate-tampered-scope', { ...grant, scope: { ...grant.scope, trigger: { kind: 'interval', 'every-minutes': 5 } } }, plans['next-run'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-limit', { ...grant, 'use-limit': 1001 }, plans['next-run'], CONTEXT, at, 'grant-invalid'],
    ['escalate-tampered-expiry', { ...grant, 'expires-at': grant['issued-at'] + 30 * DAY + 1 }, plans['next-run'], CONTEXT, at, 'grant-invalid'],
    ['escalate-revoked', { ...grant, 'revoked-at': ISSUED_AT + 1000 }, plans['next-run'], CONTEXT, at, 'grant-revoked'],
    ['escalate-expired', grant, plans['next-run'], CONTEXT, grant['expires-at'], 'grant-expired'],
    ['escalate-clock-before-issue', grant, plans['next-run'], CONTEXT, grant['issued-at'] - 1, 'grant-expired'],
    ['escalate-used-up', { ...grant, uses: 7 }, plans['next-run'], CONTEXT, at, 'grant-used-up'],
    ['escalate-other-provider', grant, plans['other-provider'], CONTEXT, at, 'selector-changed'],
    ['escalate-other-automation', grant, plans['other-automation'], CONTEXT, at, 'automation-changed'],
    ['escalate-schedule', grant, plans['other-trigger'], CONTEXT, at, 'schedule-changed'],
    ['escalate-prompt', grant, plans['other-prompt'], CONTEXT, at, 'prompt-changed'],
    ['escalate-agent', grant, plans['other-agent'], CONTEXT, at, 'agent-changed'],
    ['escalate-binary-hash', grant, plans['next-run'], { ...CONTEXT, 'binary-sha256': OTHER_BINARY }, at, 'binary-changed'],
    ['escalate-binary-hash-missing', grant, plans['next-run'], { 'disclosure-version': VERSION }, at, 'binary-changed'],
    ['escalate-destination', grant, plans['other-recipient'], CONTEXT, at, 'destination-changed'],
    ['escalate-country', grant, plans['other-country'], CONTEXT, at, 'country-changed'],
    ['escalate-data-categories', grant, plans['other-data-categories'], CONTEXT, at, 'data-categories-changed'],
    ['escalate-folder', grant, plans['other-folder'], CONTEXT, at, 'folder-changed'],
    ['escalate-disclosure-version', grant, plans['next-run'], { ...CONTEXT, 'disclosure-version': 'automation-card-2026-12-07' }, at, 'disclosure-changed'],
    ['escalate-disclosure-text', grant, plans['other-disclosure-text'], CONTEXT, at, 'disclosure-changed'],
    ['escalate-limits', grant, plans['other-limits'], CONTEXT, at, 'limits-changed'],
  ];
  const matches = MATCHES.map(([name, g, p, context, when, reason]: any) => {
    const result = m.clientAutomationGrantMatch(g, p, context, when);
    const expect = reason === null ? { ok: true, 'scope-digest': grant['scope-digest'] } : { ok: false, reason };
    if (JSON.stringify(result) !== JSON.stringify(expect)) throw new Error(`match ${name}: expected ${JSON.stringify(expect)}, got ${JSON.stringify(result)}`);
    return { name, grant: g, plan: json(p), context, at: when, expect };
  });
  // The conversation-grant matcher never accepts an automation grant or a scheduled run.
  const crossMatches = [
    ['conversation-matcher-scheduled-run', conversationGrant, plans['next-run'], 'new-conversation'],
    ['conversation-matcher-automation-grant', grant, JSON.parse(GRANT_VECTORS.matches.find((v: any) => v.name === 'match-next-turn').plan), 'grant-invalid'],
  ].map(([name, g, p, reason]: any) => {
    const result = m.clientConsentGrantMatch(g, p, GRANT_VECTORS.card.context, GRANT_VECTORS.grant['issued-at'] + 60000);
    if (result.ok || result.reason !== reason) throw new Error(`cross match ${name}: ${JSON.stringify(result)}`);
    return { name, grant: g, plan: json(p), context: GRANT_VECTORS.card.context, at: GRANT_VECTORS.grant['issued-at'] + 60000, expect: { ok: false, reason } };
  });

  // Issue refusals, each against a fresh ledger.
  const stale = ui(NEW, {}, ISSUED_AT - 130001);
  const future = ui(NEW, {}, ISSUED_AT + 1);
  const ISSUES: any[] = [
    ['denied-card', { ...approved(issuing), decision: 'denied' }, CHOICE, ISSUE_CONTEXT, 'not-approved'],
    ['local-authentication-missing', approved(issuing, 'not-run'), CHOICE, ISSUE_CONTEXT, 'local-authentication-required'],
    ['plan-digest-mismatch', { ...approved(issuing), 'op-digest': digest(plans['other-folder']) }, CHOICE, ISSUE_CONTEXT, 'digest-mismatch'],
    ['request-mismatch', { ...approved(issuing), 'request-id': 'req-auto-other' }, CHOICE, ISSUE_CONTEXT, 'request-mismatch'],
    ['scheduled-plan', approved(plans['next-run']), CHOICE, CONTEXT, 'requester-not-grantable'],
    ['continue-turn', approved(plans['continue-turn']), CHOICE, ISSUE_CONTEXT, 'not-an-automation'],
    ['terminal', approved(plans.terminal), CHOICE, ISSUE_CONTEXT, 'not-an-automation'],
    ['credentials-category', approved(ui(VARIANTS.credentials)), CHOICE, ISSUE_CONTEXT, 'category-not-grantable'],
    ['expiry-too-long', approved(issuing), { ...CHOICE, 'expires-in-ms': 30 * DAY + 60000 }, ISSUE_CONTEXT, 'grant-expiry-out-of-bounds'],
    ['expiry-too-short', approved(issuing), { ...CHOICE, 'expires-in-ms': 59999 }, ISSUE_CONTEXT, 'grant-expiry-out-of-bounds'],
    ['expiry-not-whole-minutes', approved(issuing), { ...CHOICE, 'expires-in-ms': DAY + 1 }, ISSUE_CONTEXT, 'grant-expiry-out-of-bounds'],
    ['use-limit-zero', approved(issuing), { ...CHOICE, 'use-limit': 0 }, ISSUE_CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['use-limit-over', approved(issuing), { ...CHOICE, 'use-limit': 1001 }, ISSUE_CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['use-limit-unbounded', approved(issuing), { ...CHOICE, 'use-limit': null }, ISSUE_CONTEXT, 'grant-use-limit-out-of-bounds'],
    ['caller-scope-in-choice', approved(issuing), { ...CHOICE, scope: { automation: '*' } }, ISSUE_CONTEXT, 'invalid-grant-choice'],
    ['automation-missing', approved(issuing), CHOICE, CONTEXT, 'invalid-grant-context'],
    ['automation-trigger-invalid', approved(issuing), CHOICE, { ...ISSUE_CONTEXT, automation: { ...AUTO, trigger: { kind: 'interval', 'every-minutes': 1 } } }, 'invalid-automation-trigger'],
    ['binary-hash-missing', approved(issuing), CHOICE, { 'disclosure-version': VERSION, automation: AUTO }, 'invalid-grant-context'],
    ['disclosure-version-invalid', approved(issuing), CHOICE, { ...ISSUE_CONTEXT, 'disclosure-version': 'v 1' }, 'invalid-disclosure-version'],
    ['approval-stale', approved(stale), CHOICE, ISSUE_CONTEXT, 'approval-stale'],
    ['approval-from-the-future', approved(future), CHOICE, ISSUE_CONTEXT, 'approval-stale'],
  ];
  const issueRefusals = ISSUES.map(([name, result, choice, context, error]: any) => {
    const got = m.createClientConsentLedger({ now: () => ISSUED_AT }).issueAutomation(result, choice, context);
    if (got.ok || got.error !== error) throw new Error(`issue refusal ${name}: expected ${error}, got ${JSON.stringify(got)}`);
    return { name, result, choice, context, error };
  });

  // Ledger sequences.
  const second = ui(NEW, {}, T0 + 2 * DAY - 5000);
  const convIssue = GRANT_VECTORS.ledger[0].steps[1].arg;
  const convTurn = GRANT_VECTORS.ledger[0].steps[2].arg;
  // An automation full card in the same minute as the conversation grant (vectors share one clock).
  const mixedIssuing = ui(NEW, {}, 1764990090000);
  const mixedRun = run(NEW, {}, {}, 1764990200000);
  const importPlan = m.clientTranscriptImportPlan({ schema: m.CLIENT_TRANSCRIPT_SOURCE_SCHEMA, provider: 'claude-code', 'conversation-id': '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b',
    'account-label': 'Orca 仕事用', 'transcript-path': '/Users/someone/Library/Application Support/syachi-fixture/accounts/acct-01/.claude/projects/-Users-someone-app-main/3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b.jsonl' },
    { 'default-home': '/Users/someone' });
  const issueStep = (t: number, choice: any = CHOICE, p: any = issuing, context: any = ISSUE_CONTEXT): any => ['issueAutomation', t, { result: approved(p), choice, context }];
  const runStep = (t: number, p: any, context: any = CONTEXT, id = CHOICE['grant-id']): any => ['runAutomation', t, { 'grant-id': id, plan: json(p), context }];
  const skipStep = (t: number, dueAt: number, reason: string): any => ['recordAutomationSkipped', t, { 'automation-id': AUTO.id, skip: { 'due-at': dueAt, reason } }];
  const SEQUENCES: any[] = [
    ['issue-then-scheduled-runs-until-used-up', [['recordFullCard', ISSUED_AT - 1000, { plan: json(issuing), outcome: 'approved' }], issueStep(ISSUED_AT, { ...CHOICE, 'use-limit': 3 }),
      runStep(T0 + DAY, runs[0]), runStep(T0 + 2 * DAY, runs[1]), runStep(T0 + 3 * DAY, runs[2]), runStep(T0 + 4 * DAY, runs[3])]],
    ['automation-without-grant-never-runs', [runStep(T0 + DAY, runs[0], CONTEXT, 'grant-never-issued')]],
    ['change-escalates-and-does-not-run', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0], { ...CONTEXT, 'binary-sha256': OTHER_BINARY }),
      runStep(T0 + DAY + 1000, plans['other-prompt']), runStep(T0 + DAY + 2000, plans['other-trigger']), runStep(T0 + DAY + 3000, plans['other-folder']),
      runStep(T0 + DAY + 4000, plans['ui-run-now']), runStep(T0 + 2 * DAY, runs[1])]],
    ['revoke-is-immediate', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]), ['revoke', T0 + DAY + 1000, { 'grant-id': CHOICE['grant-id'] }], runStep(T0 + 2 * DAY, runs[1])]],
    ['expiry', [issueStep(ISSUED_AT, { ...CHOICE, 'expires-in-ms': DAY + 60000 }), runStep(T0 + DAY, runs[0]), runStep(T0 + 2 * DAY, runs[1])]],
    // The app was closed at the second due time: one missed receipt, no replay; the next due time runs.
    ['missed-runs-are-not-replayed', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]), skipStep(T0 + 3 * DAY - 5000, T0 + 2 * DAY, 'app-closed'), runStep(T0 + 3 * DAY, runs[2])]],
    // The ledger itself refuses a late due time (more than CLIENT_AUTOMATION_RUN_GRACE_MS after it): no replay, no use.
    ['late-due-time-is-not-replayed', [issueStep(ISSUED_AT), runStep(T0 + 2 * DAY, runs[0]), runStep(T0 + 2 * DAY + 1000, runs[1])]],
    // A due time the host recorded as missed, or already ran, never runs, even under a fresh request id.
    ['due-time-runs-at-most-once', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]), runStep(T0 + DAY + 1000, run(NEW, {}, {}, T0 + DAY)),
      skipStep(T0 + 3 * DAY - 5000, T0 + 2 * DAY, 'app-closed'), runStep(T0 + 3 * DAY - 4000, run(NEW, {}, {}, T0 + 2 * DAY)), runStep(T0 + 3 * DAY, runs[2])]],
    ['not-yet-due-does-not-run', [issueStep(ISSUED_AT), runStep(T0 + DAY - 1000, run(NEW, {}, {}, T0 + DAY)), runStep(T0 + DAY, runs[0])]],
    ['still-running-is-skipped', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]), skipStep(T0 + 2 * DAY, T0 + 2 * DAY, 'still-running')]],
    ['scheduled-request-id-runs-once', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]), runStep(T0 + DAY + 1000, runs[0])]],
    ['issuing-request-never-runs', [issueStep(ISSUED_AT), ['recordFullCard', ISSUED_AT + 1000, { plan: json(issuing), outcome: 'approved' }],
      runStep(ISSUED_AT + 2000, issuing)]],
    ['app-closed-at-due-time', [issueStep(ISSUED_AT), skipStep(T0 + DAY + 3600000, T0 + DAY, 'app-closed')]],
    ['one-grant-per-approval', [issueStep(ISSUED_AT), issueStep(ISSUED_AT + 1000, { ...CHOICE, 'grant-id': 'grant-auto-0002' })]],
    ['newer-grant-supersedes', [issueStep(ISSUED_AT), runStep(T0 + DAY, runs[0]),
      issueStep(T0 + 2 * DAY - 1000, { ...CHOICE, 'grant-id': 'grant-auto-0002' }, second),
      runStep(T0 + 2 * DAY, runs[1]), runStep(T0 + 3 * DAY, runs[2], CONTEXT, 'grant-auto-0002')]],
    // One chain: a conversation grant, an automation grant and a transcript import, and neither grant covers the other kind.
    ['one-chain-for-every-kind', [['issue', 1764990100000, convIssue], issueStep(1764990110000, CHOICE, mixedIssuing),
      ['recordTranscriptImport', 1764990120000, { plan: importPlan, result: { outcome: 'copied', sha256: `sha256:${'3'.repeat(64)}`, bytes: 48213 } }],
      ['run', 1764990160000, { ...convTurn, 'grant-id': CHOICE['grant-id'] }],
      runStep(1764990200000, mixedRun, CONTEXT, convIssue.choice['grant-id']),
      runStep(1764990201000, run(NEW, {}, {}, 1764990201000)),
      ['run', 1764990220000, { ...GRANT_VECTORS.ledger[0].steps[3].arg }]]],
  ];
  const ledger = SEQUENCES.map(([name, steps]: any) => {
    let now = 0;
    const s = m.createClientConsentLedger({ now: () => now });
    const out = steps.map(([call, t, arg]: any) => {
      now = t;
      const result = callLedger(s, call, arg);
      const expect = { ok: result.ok, ...(result.ok ? {} : { error: result.error }), ...(result.status ? { status: result.status } : {}),
        ...(result.receipt ? { receipt: m.clientConsentReceiptDigest(result.receipt).json, 'receipt-digest': result.digest } : {}) };
      return { call, at: t, arg, expect };
    });
    const review = s.review();
    return { name, steps: out, 'grants-after': review.grants, head: review.head, receipts: review.receipts.length,
      'last-run-status': lastStatus(m, review.receipts) };
  });

  return {
    schema: 'kotoba.desktop-host-grant-automation-vectors.v1',
    'grant-schema': m.CLIENT_CONSENT_AUTOMATION_GRANT_SCHEMA,
    'scope-schema': m.CLIENT_CONSENT_AUTOMATION_SCOPE_SCHEMA,
    'receipt-schema': m.CLIENT_CONSENT_RECEIPT_SCHEMA,
    requester: m.CLIENT_AUTOMATION_REQUESTER,
    'digest-rule': 'sha256: + lowercase hex SHA-256 of UTF-8 (<schema> + LF + canonical JSON): automation scopes (automation-grant-scope.v1), disclosures (disclosure.v1) and receipts (receipt.v1, the same chain as conversation grants); canonical JSON as desktop-host-consent-v1.json; prompt-sha256 is sha256: + hex SHA-256 of the prompt\'s UTF-8 bytes',
    'match-rule': 'checks run in the order of escalations; the first that applies is the reason; ok only for a scheduler plan when every scope field and the scope digest are equal, the grant is an automation grant, not revoked, at < expires-at and uses < use-limit',
    'ledger-rule': 'one chain for every kind; a receipt for every scheduled run (run-under-grant before the spawn, or escalated: nothing runs), every skipped due time (app-closed: missed, not replayed; still-running; and, applied by the ledger before any grant, not-yet-due, missed-not-replayed when later than run-grace-ms after the due time, due-time-already-handled when at or before a due time already run or skipped), grant-issued, grant-revoked (reason superseded when a newer grant for the same automation is issued) and transcript-import; last-run-status is clientAutomationRunStatus of the latest automation receipt',
    note: 'Synthetic data. Binary hashes and the transcript SHA-256 are placeholders; wording is draft. Bounds (30 days in whole minutes, 1000 uses, 5-minute interval) are draft values for the owner. No agent CLI was started, no provider contacted and no account home read.',
    bounds: { 'expires-in-ms': [m.CLIENT_CONSENT_AUTOMATION_MIN_MS, m.CLIENT_CONSENT_AUTOMATION_MAX_MS], 'use-limit': [1, m.CLIENT_CONSENT_AUTOMATION_USES_MAX], 'interval-minutes': m.CLIENT_AUTOMATION_INTERVAL_MINUTES },
    actions: m.CLIENT_CONSENT_AUTOMATION_ACTIONS, categories: m.CLIENT_CONSENT_AUTOMATION_CATEGORIES, escalations: m.CLIENT_CONSENT_AUTOMATION_ESCALATIONS,
    'trigger-kinds': m.CLIENT_AUTOMATION_TRIGGER_KINDS, 'run-statuses': m.CLIENT_AUTOMATION_RUN_STATUSES, 'skip-reasons': m.CLIENT_AUTOMATION_SKIP_REASONS,
    'due-refusals': m.CLIENT_AUTOMATION_DUE_REFUSALS, 'run-grace-ms': m.CLIENT_AUTOMATION_RUN_GRACE_MS,
    descriptor: DESCRIPTOR, variants: VARIANTS, automation: AUTO,
    triggers, 'run-plans': runPlans, 'run-refusals': runRefusals, 'scheduler-elsewhere': { error: schedulerElsewhere },
    scopes, card: { plan: json(issuing), choice: CHOICE, context: ISSUE_CONTEXT, ja: card('ja'), en: card('en') },
    grant, matches, 'cross-matches': crossMatches, 'issue-refusals': issueRefusals, ledger,
  };
}

export function callLedger(s: any, call: string, arg: any) {
  if (call === 'issue') return s.issue(arg.result, arg.choice, arg.context);
  if (call === 'issueAutomation') return s.issueAutomation(arg.result, arg.choice, arg.context);
  if (call === 'run') return s.run(arg['grant-id'], JSON.parse(arg.plan), arg.context);
  if (call === 'runAutomation') return s.runAutomation(arg['grant-id'], JSON.parse(arg.plan), arg.context);
  // 'record' is the JUN-1611 vectors' name for recordFullCard.
  if (call === 'recordFullCard' || call === 'record') return s.recordFullCard(JSON.parse(arg.plan), arg.outcome);
  if (call === 'recordAutomationSkipped') return s.recordAutomationSkipped(arg['automation-id'], arg.skip);
  if (call === 'recordTranscriptImport') return s.recordTranscriptImport(arg.plan, arg.result);
  if (call === 'revoke') return s.revoke(arg['grant-id']);
  throw new Error(`unknown call ${call}`);
}
function lastStatus(m: any, receipts: any[]) {
  for (let i = receipts.length - 1; i >= 0; i--) { const status = m.clientAutomationRunStatus(receipts[i]); if (status) return status; }
  return null;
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
