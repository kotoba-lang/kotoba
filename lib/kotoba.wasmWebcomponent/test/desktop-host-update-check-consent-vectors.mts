// AWAI-4815 / JUN-1602 follow-up: builds the standing update-check consent vectors (desktop host-consent profile)
// from the canonical runtime.
// `node test/desktop-host-update-check-consent-vectors.mts --write` regenerates
// test/vectors/desktop-host-update-check-consent-v1.json; verify-client-desktop-update-check-consent.mts checks that
// the file and the runtime still agree byte for byte. A host adapter in another language (Itonami's Rust host) must
// reproduce every plan, digest, scope digest, issued consent, approval and refusal, and every ledger step's `expect`.
// The JUN-1602 vectors (desktop-host-update-v1.json) are unchanged by this file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DESCRIPTOR } from './desktop-host-update-vectors.mts';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-update-check-consent-v1.json', import.meta.url));

const [CHECK, INSTALL] = DESCRIPTOR.operations as any[];
const sel = (op: any) => ({ capability: op.capability, service: op.service, operation: op.operation });
const APP = { 'package-id': 'org.example.app', version: '0.1.0', platform: 'darwin-aarch64' };
const ISSUED = 1764900100000;
const HOUR = 3600000;
const DAY = 86400000;

export function buildVectors(m: any) {
  const ENABLE = { channel: 'ui', label: m.CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL };
  const RUN = { channel: 'ui', label: m.CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL };
  const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
  const otherKey = { format: 'minisign', 'public-key': b64([0x45, 0x64, 0x01, 0, 0, 0, 0, 0xde, 0xc0, 0xba, ...Array.from({ length: 32 }, (_, i) => (0x40 + i) & 0xff)]) };
  const ops: Record<string, any> = {
    declared: CHECK,
    'other-key': { ...CHECK, endpoint: { ...CHECK.endpoint, 'publisher-key': otherKey } },
    'other-manifest': { ...CHECK, endpoint: { ...CHECK.endpoint, manifest: 'https://github.com/example-org/other-app/releases/latest/download/latest.json' } },
    'other-disclosure': { ...CHECK, disclosure: { ...CHECK.disclosure, data: [...CHECK.disclosure.data, '端末の名前'] } },
  };
  const request = (id: string, requester: any, createdAt: number, app: any = APP) => ({ 'request-id': id, selector: sel(CHECK), app, args: {}, requester, 'created-at': createdAt });
  const PLANS: [string, string, any][] = [
    ['enable', 'declared', request('req-auto-enable-0001', ENABLE, ISSUED)],
    ['run-after-launch', 'declared', request('req-auto-check-0001', RUN, ISSUED + 120000)],
    ['run-next-day', 'declared', request('req-auto-check-0002', RUN, ISSUED + 120000 + DAY)],
    ['run-after-update', 'declared', request('req-auto-check-0003', RUN, ISSUED + 2 * DAY, { ...APP, version: '0.2.0' })],
    ['run-too-soon', 'declared', request('req-auto-check-0004', RUN, ISSUED + 120000 + 60000)],
    ['run-other-key', 'other-key', request('req-auto-check-0005', RUN, ISSUED + DAY)],
    ['run-other-manifest', 'other-manifest', request('req-auto-check-0006', RUN, ISSUED + DAY)],
    ['run-other-disclosure', 'other-disclosure', request('req-auto-check-0007', RUN, ISSUED + DAY)],
    ['run-button-label', 'declared', request('req-auto-check-0008', { channel: 'ui', label: 'アップデートを確認のボタン' }, ISSUED + DAY)],
    ['enable-as-run', 'declared', request('req-auto-check-0009', ENABLE, ISSUED + DAY)],
  ];
  const plans = PLANS.map(([name, op, req]) => {
    const plan = m.clientDesktopOperationPlan(ops[op], req);
    const { json, digest } = m.clientDesktopPlanDigest(plan);
    const scope = m.clientUpdateCheckConsentScope(plan);
    return { name, operation: op, request: req, plan: json, 'op-digest': digest, 'scope-digest': m.clientUpdateCheckConsentScopeDigest(scope).digest };
  });
  const p = Object.fromEntries(plans.map((v) => [v.name, v]));
  const card = (locale: string) => { const c = m.clientDesktopConsentCard(JSON.parse(p.enable.plan), { locale, app: { name: 'Example' } }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, deny: c.deny, allow: c.allow }; };
  const issued = m.clientUpdateCheckConsentIssue(p.enable.plan, { at: ISSUED + 5000 });
  if (!issued.ok) throw new Error('enable must issue');
  const consent = issued.consent;
  const revoked = m.clientUpdateCheckConsentRevoke(consent, { at: ISSUED + DAY - 1 }).consent;
  const tampered = { ...consent, scope: { ...consent.scope, manifest: 'https://github.com/example-org/other-app/releases/latest/download/latest.json' } };
  const issues = [
    ['enable', p.enable.plan, ISSUED + 5000],
    ['from-run-plan', p['run-after-launch'].plan, ISSUED + 200000],
    ['from-button-plan', p['run-button-label'].plan, ISSUED + DAY + 1000],
    ['clock-before-plan', p.enable.plan, ISSUED - 1],
    ['not-canonical-bytes', ` ${p.enable.plan}`, ISSUED + 5000],
  ].map(([name, plan, at]: any) => ({ name, plan, at, expect: m.clientUpdateCheckConsentIssue(plan, { at }) }));
  const runAt = (v: any, d = 1000) => v.request['created-at'] + d;
  const APPROVALS: [string, any, any, number, number | null][] = [
    ['after-launch', consent, p['run-after-launch'], runAt(p['run-after-launch']), null],
    ['next-day', consent, p['run-next-day'], runAt(p['run-next-day']), runAt(p['run-after-launch'])],
    ['survives-update', consent, p['run-after-update'], runAt(p['run-after-update']), runAt(p['run-next-day'])],
    ['too-soon', consent, p['run-too-soon'], runAt(p['run-too-soon']), runAt(p['run-after-launch'])],
    ['exactly-min-interval', consent, p['run-next-day'], runAt(p['run-next-day']), runAt(p['run-next-day']) - HOUR],
    ['other-key', consent, p['run-other-key'], runAt(p['run-other-key']), null],
    ['other-manifest', consent, p['run-other-manifest'], runAt(p['run-other-manifest']), null],
    ['other-disclosure', consent, p['run-other-disclosure'], runAt(p['run-other-disclosure']), null],
    ['button-label', consent, p['run-button-label'], runAt(p['run-button-label']), null],
    ['enable-label', consent, p['enable-as-run'], runAt(p['enable-as-run']), null],
    ['revoked', revoked, p['run-next-day'], runAt(p['run-next-day']), null],
    ['tampered-scope', tampered, p['run-next-day'], runAt(p['run-next-day']), null],
    ['stale-plan', consent, p['run-next-day'], runAt(p['run-next-day'], 60001), null],
    ['clock-before-last-run', consent, p['run-next-day'], runAt(p['run-next-day']), runAt(p['run-next-day']) + 1],
    ['clock-before-issue', consent, p['run-after-launch'], ISSUED + 1000, null],
  ];
  const approvals = APPROVALS.map(([name, c, v, at, lastRunAt]) => ({ name, consent: c, plan: v.plan, at, 'last-run-at': lastRunAt,
    expect: m.clientUpdateCheckConsentApproval(c, v.plan, { at, lastRunAt }) }));
  const revocations = [
    ['revoke', consent, ISSUED + DAY - 1], ['revoke-twice', revoked, ISSUED + DAY], ['revoke-before-issue', consent, ISSUED],
  ].map(([name, c, at]: any) => ({ name, consent: c, at, expect: m.clientUpdateCheckConsentRevoke(c, { at }) }));
  // The ledger is createClientDesktopApprovalLedger, unchanged: a standing decision opens a check slot like a card's.
  const run = p['run-after-launch'];
  const t0 = runAt(run);
  const decision = m.clientUpdateCheckConsentApproval(consent, run.plan, { at: t0, lastRunAt: null }).decision;
  const ASSET = 'https://github.com/example-org/example-app/releases/download/v0.2.0/ExampleApp.app.tar.gz';
  const update = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/desktop-host-update-v1.json', import.meta.url)), 'utf8'));
  const SIG = update.plans.find((v: any) => v.name === 'install-ui').request.args.signature;
  const installReq = { 'request-id': 'req-install-0101', selector: sel(INSTALL), app: APP,
    args: { 'check-request-id': run.request['request-id'], version: '0.2.0', url: ASSET, signature: SIG },
    requester: { channel: 'ui', label: 'アップデートして再起動のボタン' }, 'created-at': t0 + 60000 };
  const install = m.clientDesktopPlanDigest(m.clientDesktopOperationPlan(INSTALL, installReq));
  const rid = run.request['request-id'];
  const installApproved = { 'request-id': installReq['request-id'], decision: 'approved', plan: install.json, 'op-digest': install.digest, 'local-authentication': 'not-required' };
  const sequences: [string, any[]][] = [
    ['standing-check-then-install-on-card', [
      ['open', t0, rid, { 'op-digest': run['op-digest'] }], ['decide', t0 + 10, rid, decision], ['consume', t0 + 20, rid, run['op-digest']],
      ['recordUpdateCheck', t0 + 30, rid, { version: '0.2.0', url: ASSET, signature: SIG }],
      ['open', t0 + 60000, installReq['request-id'], { 'op-digest': install.digest }], ['decide', t0 + 61000, installReq['request-id'], installApproved],
      ['consume', t0 + 62000, installReq['request-id'], install.digest]]],
    // A standing decision for one plan cannot approve another request.
    ['standing-decision-is-bound-to-its-plan', [
      ['open', t0, 'req-auto-check-0099', { 'op-digest': run['op-digest'] }], ['decide', t0 + 10, 'req-auto-check-0099', decision]]],
  ];
  const ledger = sequences.map(([name, steps]) => {
    let clock = 0;
    const l = m.createClientDesktopApprovalLedger({ now: () => clock });
    return { name, steps: steps.map(([call, at, id, arg]: any) => {
      clock = at;
      const result = l[call](id, arg);
      const expect = result.ok ? { ok: true, ...(call === 'decide' ? { 'op-digest': result['op-digest'] } : {}), ...(call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(result.plan)).digest } : {}) } : { ok: false, error: result.error };
      return { call, at, 'request-id': id, arg, expect };
    }) };
  });
  return JSON.parse(JSON.stringify({
    schema: 'kotoba.desktop-host-update-check-consent-vectors.v1',
    'consent-schema': m.CLIENT_UPDATE_CHECK_CONSENT_SCHEMA, 'scope-schema': m.CLIENT_UPDATE_CHECK_CONSENT_SCOPE_SCHEMA,
    'digest-rule': 'scope digest: sha256: + lowercase hex SHA-256 of UTF-8 ("kotoba.desktop-consent.update-check-consent-scope.v1" + LF + canonical JSON of the scope); plans as desktop-host-update-v1.json',
    'scope-rule': 'the scope of an app-update-check plan: selector, transport, action, package-id, platform, manifest, redirect-origins, publisher-key, limits, data-categories and disclosure; not the current version, request id, time or requester',
    'match-rule': 'checks run in the order of errors; a decision is given only for a canonical app-update-check plan whose requester is { ui, run-label }, under a consent that recomputes, is not revoked, has the same scope digest, at >= issued-at and >= last-run-at, created-at <= at <= created-at + plan-ms, and at - last-run-at >= min-interval-ms',
    note: 'Synthetic data, as desktop-host-update-v1.json. Wording is draft.',
    labels: { enable: m.CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL, run: m.CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL },
    bounds: { 'min-interval-ms': m.CLIENT_UPDATE_CHECK_CONSENT_MIN_MS, 'plan-ms': m.CLIENT_UPDATE_CHECK_CONSENT_PLAN_MS, cadence: m.CLIENT_UPDATE_CHECK_CONSENT_CADENCE },
    errors: m.CLIENT_UPDATE_CHECK_CONSENT_ERRORS,
    operations: ops, plans, 'enable-card': { ja: card('ja'), en: card('en') },
    issues, approvals, revocations, ledger,
  }));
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
