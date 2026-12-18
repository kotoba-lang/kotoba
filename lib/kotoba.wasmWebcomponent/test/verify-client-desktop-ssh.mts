// JUN-1575: desktop host consent, the `ssh` endpoint kind and the desktop-tauri target.
// Runs against the real runtime with a minimal fake DOM. `node test/verify-client-desktop-ssh.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH, DESCRIPTOR, CAPABILITIES } from './desktop-host-consent-vectors.mts';

class FakeMouseEvent { type: string; isTrusted: boolean; currentTarget: unknown; constructor(type: string, trusted: boolean) { this.type = type; this.isTrusted = trusted; } }
let now = 0;
class FakeElement {
  tagName: string; listeners = new Map<string, Function[]>(); isConnected = true; open = false; textContent = ''; disabled = false; lines?: string[];
  constructor(tag: string) { this.tagName = tag; }
  append() {} setAttribute() {} focus() {}
  remove() { this.isConnected = false; }
  addEventListener(type: string, fn: Function) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  removeEventListener() {}
  dispatch(type: string, event: any) { event.currentTarget = this; for (const fn of this.listeners.get(type) ?? []) fn(event); }
  showModal() { this.open = true; }
  close() { this.open = false; }
}
const created: FakeElement[] = [];
const doc: any = { body: new FakeElement('body'), defaultView: { MouseEvent: FakeMouseEvent, performance: { now: () => now } },
  createElement(tag: string) { const el = new FakeElement(tag); created.push(el); return el; } };
(globalThis as any).document = doc;
let fetchCalls = 0;
(globalThis as any).fetch = async () => { fetchCalls++; throw new Error('no fetch expected'); };

const m: any = await import('../src/kotoba-client-runtime.js');
const vectors = JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };

// 1. The vectors file is exactly what the runtime produces now.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'vectors are up to date (node test/desktop-host-consent-vectors.mts --write)'));

// 2. Digest rule, checked with an independent SHA-256 and an independent canonical JSON.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
for (const v of vectors.plans) {
  check(() => {
    assert.equal(canon(JSON.parse(v.plan)), v.plan, `${v.name}: canonical JSON`);
    const hex = createHash('sha256').update(`kotoba.desktop-consent.plan.v1\n${v.plan}`, 'utf8').digest('hex');
    assert.equal(v['op-digest'], `sha256:${hex}`, `${v.name}: digest`);
    const plan = JSON.parse(v.plan);
    assert.equal(plan['local-authentication'], v.request.requester.channel === 'ui' ? 'not-required' : 'required', `${v.name}: decision 3`);
    assert.ok(!('human' === plan.requester.channel), 'no caller is ever human');
  });
}
// The exec argv is the declared template with only constrained values; the line is POSIX single-quoted.
check(() => {
  const plan = JSON.parse(vectors.plans.find((v: any) => v.name === 'exec-agent-enum-path').plan);
  assert.deepEqual(plan.command.argv, ['git', '-C', '/srv/app', 'status', '--porcelain=v1']);
  assert.equal(plan.command.line, "'git' '-C' '/srv/app' 'status' '--porcelain=v1'");
  assert.equal(plan.host.scope, 'private');
  assert.equal(JSON.parse(vectors.plans.find((v: any) => v.name === 'session-ui-dns-host').plan).host.scope, 'unknown', 'a DNS name is not resolved before approval');
  assert.equal(JSON.parse(vectors.plans.find((v: any) => v.name === 'host-key-fetch-ui').plan).host.scope, 'lan-name');
  const fwd = JSON.parse(vectors.plans.find((v: any) => v.name === 'forward-pane').plan);
  assert.deepEqual(fwd.forward, { bind: '127.0.0.1', 'local-port': 41234, 'target-host': 'localhost', 'target-port': 5173 });
  assert.equal(fwd.lifetime, 'connection');
});

// JUN-1597: SFTP and agent-launch plan shapes.
check(() => {
  const plan = (name: string) => JSON.parse(vectors.plans.find((v: any) => v.name === name).plan);
  const list = plan('sftp-list-agent');
  assert.deepEqual(list.transfer, { direction: 'list', 'remote-path': '/srv/app/logs' });
  assert.deepEqual(list.limits, { 'max-entries': 1000, 'timeout-ms': 30000 }); assert.equal(list.lifetime, 'once'); assert.equal(list.command, null);
  const put = plan('sftp-upload-pane');
  assert.equal(put.transfer['total-bytes'], put.transfer.files.reduce((n: number, f: any) => n + f.size, 0));
  assert.equal(put.transfer['file-count'], 2); assert.equal(put['local-authentication'], 'required');
  // The digest covers the whole manifest: any change to a name, size or SHA-256 is another plan.
  const v = vectors.plans.find((x: any) => x.name === 'sftp-upload-pane');
  for (const change of [(p: any) => { p.transfer.files[1].sha256 = '0'.repeat(64); }, (p: any) => { p.transfer.files[0].size = 2; }, (p: any) => { p.transfer.files[0].name = 'notes.txt'; }, (p: any) => { p.transfer['remote-directory'] = '/tmp'; }]) {
    const other = JSON.parse(v.plan); change(other);
    assert.notEqual(m.clientDesktopPlanDigest(other).digest, v['op-digest']);
  }
  const get = plan('sftp-download-ui');
  assert.deepEqual(get.transfer.destination, { worktree: 'wt-app-main', label: 'app-main' }, 'a worktree id, never a raw path');
  assert.equal(get.transfer['listing-request-id'], 'req-sftp-list-0001');
  const agent = plan('agent-launch-ui-cwd');
  assert.deepEqual(agent.agent, { id: 'claude-code', argv: ['claude'], cwd: 'app', line: "cd -- 'app' && 'claude'" });
  assert.equal(agent.lifetime, 'connection'); assert.equal(agent.command, null);
  assert.equal(plan('agent-launch-agent-home').agent.line, "'claude'");
  // Plans of the earlier actions carry no transfer or agent key, so their bytes are unchanged.
  for (const name of ['session-ui-dns-host', 'exec-agent-enum-path', 'forward-pane', 'host-key-fetch-ui']) assert.ok(!('transfer' in plan(name)) && !('agent' in plan(name)), name);
  // Agent cards carry the egress disclosure and the foreign-transfer line; SFTP cards keep the not-covered line.
  const card = vectors.plans.find((x: any) => x.name === 'agent-launch-ui-cwd').card;
  assert.ok(card.ja.paragraphs.some((p: string) => p.includes('Anthropic') && p.includes('制限できません')));
  assert.ok(card.ja.paragraphs.some((p: string) => p.includes('日本の外')));
  assert.ok(card.en.paragraphs.some((p: string) => p.includes('cannot limit')));
  assert.ok(!card.ja.paragraphs.includes(m.CLIENT_CONSENT_TEXT.ja.sshNotCovered));
  assert.ok(vectors.plans.find((x: any) => x.name === 'sftp-download-ui').card.ja.paragraphs.includes(m.CLIENT_CONSENT_TEXT.ja.sshNotCovered));
});
check(() => {
  for (const v of vectors['sftp-names']) assert.equal(m.clientSftpRemoteNameProblem(v.name, { use: v.use }), v.error, `${v.use} ${JSON.stringify(v.name)}`);
  assert.throws(() => m.clientSftpRemoteNameProblem('a', { use: 'other' }), TypeError);
  const list = JSON.parse(vectors.plans.find((v: any) => v.name === 'sftp-list-agent').plan);
  assert.deepEqual(m.clientSftpListingProblems(list, ['a', 'b c', '資料']), []);
  assert.deepEqual(m.clientSftpListingProblems(list, Array.from({ length: 1001 }, (_, i) => `f${i}`)), ['sftp-listing-too-long']);
  assert.deepEqual(m.clientSftpListingProblems(list, ['a', '../b']), ['invalid-sftp-listing-name']);
  assert.deepEqual(m.clientSftpListingProblems(list, ['a', 'a']), ['duplicate-sftp-listing-name']);
  assert.throws(() => m.clientSftpListingProblems(JSON.parse(vectors.plans[0].plan), []), (e: any) => e.code === 'invalid-plan');
  assert.equal(m.clientSftpRemotePathProblem('/srv/app'), null);
  assert.equal(m.clientSftpRemotePathProblem('/srv/a..b'), null, 'only a .. component is refused');
  assert.equal(m.clientSftpRemotePathProblem('x'.repeat(1025)), 'invalid-sftp-path');
});

// 3. Descriptor rules.
check(() => {
  assert.deepEqual(m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, []), []);
  assert.equal(m.clientRuntimeConnectSrc(DESCRIPTOR, CAPABILITIES, [], []), "connect-src 'none'", 'ssh never enters connect-src');
  assert.deepEqual(m.CLIENT_RUNTIME_TARGETS, ['browser', 'desktop-tauri']);
  const plain = { ...DESCRIPTOR, operations: [] };
  assert.deepEqual(m.clientRuntimeProblems(plain, [], []), [], 'a desktop-tauri app without operations is valid');
  for (const v of vectors['descriptor-refusals']) {
    assert.ok(m.clientRuntimeProblems(v.descriptor, CAPABILITIES, []).some((p: any) => p.error === v.error), v.name);
  }
  // A missing disclosure is still refused for ssh operations.
  const { disclosure, ...bare } = DESCRIPTOR.operations[0] as any;
  assert.ok(m.clientRuntimeProblems({ ...DESCRIPTOR, operations: [bare] }, CAPABILITIES, []).some((p: any) => p.error === 'invalid-disclosure'));
  assert.equal(m.clientSshHostScope('192.168.1.2'), 'private');
  assert.equal(m.clientSshHostScope('100.64.0.1'), 'cgnat');
  assert.equal(m.clientSshHostScope('example.com'), 'unknown');
  assert.equal(m.clientSshHostScope('8.8.8.8'), 'public');
  assert.equal(m.clientSshHostScope('::1'), 'loopback');
});
for (const v of vectors.refusals) {
  check(() => {
    const op = DESCRIPTOR.operations.find((o: any) => o.capability === v.operation.capability && o.operation === v.operation.operation);
    assert.throws(() => m.clientDesktopOperationPlan(op, v.request), (e: any) => e.code === v.error, v.name);
  });
}

// 4. The page broker never runs an ssh operation.
const consentHost = m.createClientConsentHost({ document: doc });
const dialog = created.find((el) => el.tagName === 'dialog')!;
const summary = created.find((el) => el.tagName === 'ul')!;
const [deny, allow] = created.filter((el) => el.tagName === 'button' && (el.textContent === '許可しない' || el.textContent === '許可する' || el.textContent === '閉じる' || el.textContent === '続ける'));
const selectors = DESCRIPTOR.operations.map((o: any) => [o.capability, o.service, o.operation]);
{
  const broker = m.createClientOperationBroker({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, approvedOperations: DESCRIPTOR.operations,
    hostSupportedOperations: selectors, consentHost });
  await assert.rejects(broker.invoke({ capability: 'ssh/session', service: 'user-ssh-hosts', operation: 'open-shell' }, {}), /desktop host, not the page broker/);
  assert.equal(dialog.open, false, 'no card from the page broker'); assert.equal(fetchCalls, 0); checks++;
}

// 5. The consent surface in the host's consent window.
const decided: any[] = [];
const surfaceFor = (approvedOperations = DESCRIPTOR.operations) => m.createClientDesktopConsentSurface({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES,
  approvedOperations, hostSupportedOperations: selectors, consentHost, app: { name: 'Syachi' }, decide: (r: any) => decided.push(r) });
check(() => {
  assert.throws(() => m.createClientDesktopConsentSurface({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, consentHost }), /decision callback/);
  assert.throws(() => m.createClientDesktopConsentSurface({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, consentHost: {}, decide() {} }), /canonical trusted consent host/);
  assert.throws(() => m.createClientDesktopConsentSurface({ runtime: { ...DESCRIPTOR, target: 'browser', operations: [] }, consentHost, decide() {} }), /desktop-tauri/);
});
const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, v]));
const trustedAllow = () => { now += 600; allow.dispatch('pointerdown', new FakeMouseEvent('pointerdown', true)); allow.dispatch('click', new FakeMouseEvent('click', true)); };
{
  // Deny: the decision is 'denied', and a ledger refuses to start anything.
  const surface = surfaceFor();
  const v = byName['session-ui-dns-host'];
  const pending = surface.present(v.request);
  await Promise.resolve();
  assert.equal(dialog.open, true);
  assert.deepEqual(summary.lines, v.card.ja.lines, 'the modal shows the card vector lines');
  assert.equal(deny.textContent, '許可しない'); assert.equal(allow.textContent, '許可する', 'enforcing choices even for a trusted-page-v1 app');
  // A synthetic click, or a click before the arm delay, does not approve.
  allow.dispatch('click', new FakeMouseEvent('click', false));
  allow.dispatch('pointerdown', new FakeMouseEvent('pointerdown', true)); allow.dispatch('click', new FakeMouseEvent('click', true));
  assert.equal(dialog.open, true, 'not approved by a synthetic or unarmed click');
  deny.dispatch('click', new FakeMouseEvent('click', true));
  const result = await pending;
  assert.equal(result.decision, 'denied'); assert.equal(result['op-digest'], v['op-digest']); assert.equal(decided.at(-1), result);
  const ledger = m.createClientDesktopApprovalLedger({ now: () => 0 });
  ledger.open(v.request['request-id'], { 'op-digest': v['op-digest'] });
  assert.equal(ledger.decide(v.request['request-id'], result).ok, false);
  assert.equal(ledger.consume(v.request['request-id'], v['op-digest']).ok, false, 'denial starts nothing');
  // The same request id is never shown twice.
  const again = await surface.present(v.request);
  assert.deepEqual([again.decision, again.error], ['refused', 'duplicate-request']); assert.equal(dialog.open, false);
  checks++;
}
{
  // Approve from an agent: approved, then the host runs LocalAuthentication before the ledger accepts it.
  const surface = surfaceFor();
  const v = byName['exec-agent-enum-path'];
  let clock = 0; const ledger = m.createClientDesktopApprovalLedger({ now: () => clock });
  // The host computes the expected digest itself from the request it sends.
  const expected = m.clientDesktopPlanDigest(m.clientDesktopOperationPlan(DESCRIPTOR.operations[1], v.request)).digest;
  assert.equal(expected, v['op-digest']);
  assert.equal(ledger.open(v.request['request-id'], { 'op-digest': expected }).ok, true);
  const pending = surface.present(v.request);
  await Promise.resolve();
  assert.deepEqual(summary.lines, v.card.ja.lines);
  trustedAllow();
  const result = await pending;
  assert.equal(result.decision, 'approved'); assert.equal(result.plan, v.plan); assert.equal(result['local-authentication'], 'required');
  assert.ok(!('approval-id' in result) && !('token' in result), 'no approval token leaves the surface');
  clock = 1000;
  assert.deepEqual(ledger.decide(v.request['request-id'], { ...result, 'local-authentication-result': 'passed' }), { ok: true, 'op-digest': expected });
  let spawned = 0;
  const run = (digest: string) => { const r = ledger.consume(v.request['request-id'], digest); if (r.ok) spawned++; return r; };
  clock = 2000;
  assert.equal(run(expected).ok, true); assert.equal(run(expected).error, 'already-consumed'); assert.equal(spawned, 1, 'used once');
  checks++;
}
{
  // Invalid or ineligible requests are refused without a card; a second request while one shows is busy.
  const surface = surfaceFor([DESCRIPTOR.operations[0]]);
  const notEligible = await surface.present(byName['exec-ui-no-params'].request);
  assert.deepEqual([notEligible.decision, notEligible.error], ['refused', 'not-eligible']); assert.equal(dialog.open, false);
  const bad = await surface.present({ ...byName['session-ui-dns-host'].request, 'request-id': 'req-bad-host-01', host: { ...byName['session-ui-dns-host'].request.host, 'host-keys': [], 'pin-source': 'none' } });
  assert.deepEqual([bad.decision, bad.error], ['refused', 'ssh-host-key-unpinned']); assert.equal(dialog.open, false);
  const first = surface.present({ ...byName['session-ui-dns-host'].request, 'request-id': 'req-busy-00001' });
  await Promise.resolve();
  const second = await surface.present({ ...byName['session-ui-dns-host'].request, 'request-id': 'req-busy-00002' });
  assert.deepEqual([second.decision, second.error], ['refused', 'approval-busy']);
  dialog.dispatch('cancel', { preventDefault() {} });
  assert.equal((await first).decision, 'denied', 'Escape denies');
  checks++;
}
{
  // The native-panel fallback text is the same canonical text.
  for (const v of vectors.plans) {
    for (const locale of ['ja', 'en']) {
      const card = m.clientDesktopConsentCard(JSON.parse(v.plan), { locale, app: { name: 'Syachi' } });
      assert.deepEqual({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, deny: card.deny, allow: card.allow }, v.card[locale], `${v.name} ${locale}`);
      assert.match(card.details, /Plan digest: sha256:[0-9a-f]{64}/);
    }
  }
  const once = byName['exec-agent-enum-path'].card.ja.paragraphs.at(-1);
  assert.equal(once, '許可しない場合、接続しません。この許可は今回の 1 回だけです。保存しません。');
  checks++;
}

// 6. Ledger vectors.
for (const seq of vectors.ledger) {
  check(() => {
    let clock = 0;
    const ledger = m.createClientDesktopApprovalLedger({ now: () => clock });
    for (const step of seq.steps) {
      clock = step.at;
      const r = step.call === 'end' ? ledger.end(step['request-id']) : ledger[step.call](step['request-id'], step.arg);
      const got = r.ok ? { ok: true, ...(step.call === 'decide' ? { 'op-digest': r['op-digest'] } : {}), ...(step.call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(r.plan)).digest } : {}) } : { ok: false, error: r.error };
      assert.deepEqual(got, step.expect, `${seq.name}: ${step.call} at ${step.at}`);
    }
  });
}
check(() => {
  // A finished entry is swept after both windows; its id is then unknown and still cannot run.
  let clock = 0; const v = byName['session-ui-dns-host']; const w = byName['exec-ui-no-params'];
  const ledger: any = m.createClientDesktopApprovalLedger({ now: () => clock });
  ledger.open(v.request['request-id'], { 'op-digest': v['op-digest'] });
  ledger.decide(v.request['request-id'], { 'request-id': v.request['request-id'], decision: 'approved', plan: v.plan, 'op-digest': v['op-digest'] });
  assert.equal(ledger.consume(v.request['request-id'], v['op-digest']).ok, true);
  clock = 200000; ledger.open(w.request['request-id'], { 'op-digest': w['op-digest'] });
  assert.equal(ledger.consume(v.request['request-id'], v['op-digest']).error, 'unknown-request');
  assert.equal(ledger.consume(w.request['request-id'], w['op-digest']).error, 'not-decided', 'the pending entry is kept');
});
check(() => {
  const ledger: any = m.createClientDesktopApprovalLedger();
  assert.deepEqual(Object.keys(ledger).sort(), ['consume', 'decide', 'end', 'open', 'recordUpdateCheck'], 'no export, list or restore (recordUpdateCheck: JUN-1602)');
});

assert.equal(fetchCalls, 0);
console.log(`desktop host consent: ${checks} checks passed`);
