// JUN-1602: the desktop host updating itself (`transport: 'https'`, app-update-check / app-update-install).
// Runs against the real runtime with a minimal fake DOM. `node test/verify-client-desktop-update.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH, DESCRIPTOR, CAPABILITIES } from './desktop-host-update-vectors.mts';
import * as sshVectors from './desktop-host-consent-vectors.mts';

class FakeMouseEvent { type: string; isTrusted: boolean; currentTarget: unknown; constructor(type: string, trusted: boolean) { this.type = type; this.isTrusted = trusted; } }
let now = 0;
class FakeElement {
  tagName: string; listeners = new Map<string, Function[]>(); isConnected = true; open = false; textContent = ''; disabled = false; lines?: string[];
  attributes = new Map<string, string>();
  constructor(tag: string) { this.tagName = tag; }
  append() {} focus() {}
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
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

// 1. Both vector files are exactly what the runtime produces now: the ssh vectors are unchanged by this profile.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'update vectors are up to date (node test/desktop-host-update-vectors.mts --write)'));
check(() => assert.equal(readFileSync(sshVectors.VECTORS_PATH, 'utf8'), sshVectors.serialize(sshVectors.buildVectors(m)), 'ssh vectors unchanged'));

// 2. Digest rule with an independent canonical JSON and SHA-256; plan shape.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
for (const v of vectors.plans) {
  check(() => {
    assert.equal(canon(JSON.parse(v.plan)), v.plan, `${v.name}: canonical JSON`);
    const hex = createHash('sha256').update(`kotoba.desktop-consent.plan.v1\n${v.plan}`, 'utf8').digest('hex');
    assert.equal(v['op-digest'], `sha256:${hex}`, `${v.name}: digest`);
    const plan = JSON.parse(v.plan);
    assert.deepEqual([plan.transport, plan.lifetime, plan['local-authentication'], plan.requester.channel], ['https', 'once', 'not-required', 'ui']);
    assert.ok(!('host' in plan) && !('command' in plan), 'no ssh fields in an update plan');
  });
}
check(() => {
  const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, JSON.parse(v.plan)]));
  assert.equal(byName['check-ui'].update.manifest, DESCRIPTOR.operations[0].endpoint.manifest);
  assert.ok(!('artifact' in byName['check-ui'].update) && !('target-version' in byName['check-ui'].update), 'a check plan names no artifact or version');
  const install = byName['install-ui'].update;
  assert.deepEqual([install['current-version'], install['target-version'], install['check-request-id'], install.install], ['0.1.0', '0.2.0', 'req-check-0001', 'replace-and-relaunch']);
  assert.equal(install.artifact['key-id'], install['publisher-key']['key-id']);
  // Same-origin redirects of the download stay under the declared prefix, so the plan carries it.
  assert.equal(install.artifact['path-prefix'], DESCRIPTOR.operations[1].endpoint['artifact-path-prefix']);
  assert.ok(install.artifact.url.startsWith(`${DESCRIPTOR.operations[1].endpoint['artifact-origin']}${install.artifact['path-prefix']}`));
  assert.equal(byName['install-ui-numeric-order'].update['target-version'], '0.10.0', 'versions compare as numbers');
  // Release notes are remote text: they are never in a plan or on a card.
  for (const v of vectors.plans) assert.ok(!/notes/.test(v.plan));
});

// 3. minisign helpers and version order.
check(() => {
  const key = DESCRIPTOR.operations[0].endpoint['publisher-key']['public-key'];
  assert.equal(m.clientMinisignPublicKeyId(key), 'C0FFEE0123456789');
  assert.equal(m.clientMinisignPublicKeyId(`${key} `), null);
  assert.equal(m.clientMinisignPublicKeyId('RWQ='), null);
  const sig = JSON.parse(vectors.plans[1].plan).update.artifact.signature;
  assert.equal(m.clientMinisignSignatureKeyId(sig), 'C0FFEE0123456789');
  assert.equal(m.clientMinisignSignatureKeyId(key), null, 'a public key is not a signature');
  assert.equal(m.clientAppVersionCompare('0.10.0', '0.9.12'), 1);
  assert.equal(m.clientAppVersionCompare('1.0.0', '1.0.0'), 0);
  assert.equal(m.clientAppVersionCompare('1.2.3', '1.10.0'), -1);
});

// 4. Descriptor rules.
check(() => {
  assert.deepEqual(m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, []), []);
  assert.equal(m.clientRuntimeConnectSrc(DESCRIPTOR, CAPABILITIES, [], []), "connect-src 'none'", 'host update origins never enter the page connect-src');
  for (const v of vectors['descriptor-refusals']) {
    assert.ok(m.clientRuntimeProblems(v.descriptor, CAPABILITIES, v['app-origins'] ?? []).some((p: any) => p.error === v.error), v.name);
  }
  // The release service may not be the app's own origin.
  assert.ok(m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, ['https://github.com']).some((p: any) => p.error === 'service-origin-is-app-origin'));
  assert.ok(m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, ['https://objects.githubusercontent.com']).some((p: any) => p.error === 'service-origin-is-app-origin'));
  // A missing disclosure is refused as for every operation.
  const { disclosure, ...bare } = DESCRIPTOR.operations[0] as any;
  assert.ok(m.clientRuntimeProblems({ ...DESCRIPTOR, operations: [bare] }, CAPABILITIES, []).some((p: any) => p.error === 'invalid-disclosure'));
  // The capability must be requested.
  assert.ok(m.clientRuntimeProblems(DESCRIPTOR, ['app-update/check'], []).some((p: any) => p.error === 'capability-not-requested'));
  // A pending key is a valid declaration (it plans nothing), shared by both operations.
  const pending = { format: 'minisign', status: 'pending' };
  const pendingDescriptor = { ...DESCRIPTOR, operations: DESCRIPTOR.operations.map((op: any) => ({ ...op, endpoint: { ...op.endpoint, 'publisher-key': pending } })) };
  assert.deepEqual(m.clientRuntimeProblems(pendingDescriptor, CAPABILITIES, []), []);
  // ssh and update operations live together in one desktop descriptor.
  const mixed = { ...sshVectors.DESCRIPTOR, operations: [...sshVectors.DESCRIPTOR.operations, ...DESCRIPTOR.operations] };
  assert.deepEqual(m.clientRuntimeProblems(mixed, [...sshVectors.CAPABILITIES, ...CAPABILITIES], []), []);
});
const opFor = (selector: any) => vectors.descriptor.operations.find((o: any) => o.capability === selector.capability && o.service === selector.service && o.operation === selector.operation);
for (const v of vectors.refusals) {
  check(() => {
    const op = v.operation.endpoint ? v.operation : opFor(v.operation);
    assert.throws(() => m.clientDesktopOperationPlan(op, v.request), (e: any) => e.code === v.error, v.name);
  });
}

// 5. The page broker never runs an update operation.
const consentHost = m.createClientConsentHost({ document: doc });
const dialog = created.find((el) => el.tagName === 'dialog')!;
const summary = created.find((el) => el.tagName === 'ul')!;
const [deny, allow] = created.filter((el) => el.tagName === 'button');
const selectors = DESCRIPTOR.operations.map((o: any) => [o.capability, o.service, o.operation]);
{
  const broker = m.createClientOperationBroker({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, approvedOperations: DESCRIPTOR.operations,
    hostSupportedOperations: selectors, consentHost });
  await assert.rejects(broker.invoke({ capability: 'app-update/check', service: 'github-releases', operation: 'check-update' }, {}), /desktop host, not the page broker/);
  assert.equal(dialog.open, false); assert.equal(fetchCalls, 0); checks++;
}

// 6. The consent surface: the canonical card, deny sends nothing, approve binds the exact plan.
const decided: any[] = [];
const surface = m.createClientDesktopConsentSurface({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, approvedOperations: DESCRIPTOR.operations,
  hostSupportedOperations: selectors, consentHost, app: { name: 'Example' }, decide: (r: any) => decided.push(r) });
const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, v]));
check(() => assert.equal(surface.operations.length, 2));
{
  const v = byName['install-ui'];
  const pending = surface.present(v.request);
  await Promise.resolve();
  assert.equal(dialog.open, true);
  assert.equal(dialog.attributes.get('aria-label'), 'アプリのアップデートの確認');
  assert.deepEqual(summary.lines, v.card.ja.lines, 'the modal shows the card vector lines');
  assert.deepEqual([deny.textContent, allow.textContent], ['許可しない', '許可する'], 'enforcing choices whatever the page profile');
  deny.dispatch('click', new FakeMouseEvent('click', true));
  const result = await pending;
  assert.equal(result.decision, 'denied');
  const ledger = m.createClientDesktopApprovalLedger({ now: () => 0 });
  ledger.open(v.request['request-id'], { 'op-digest': v['op-digest'] });
  assert.equal(ledger.decide(v.request['request-id'], result).ok, false);
  assert.equal(ledger.consume(v.request['request-id'], v['op-digest']).ok, false, 'denial downloads nothing');
  checks++;
}
{
  const v = byName['check-ui'];
  let clock = 0; const ledger = m.createClientDesktopApprovalLedger({ now: () => clock });
  const expected = m.clientDesktopPlanDigest(m.clientDesktopOperationPlan(DESCRIPTOR.operations[0], v.request)).digest;
  assert.equal(expected, v['op-digest']);
  ledger.open(v.request['request-id'], { 'op-digest': expected });
  const pending = surface.present(v.request);
  await Promise.resolve();
  assert.deepEqual(summary.lines, v.card.ja.lines);
  now += 600; allow.dispatch('pointerdown', new FakeMouseEvent('pointerdown', true)); allow.dispatch('click', new FakeMouseEvent('click', true));
  const result = await pending;
  assert.deepEqual([result.decision, result.plan, result['local-authentication']], ['approved', v.plan, 'not-required']);
  clock = 1000;
  assert.deepEqual(ledger.decide(v.request['request-id'], result), { ok: true, 'op-digest': expected });
  clock = 2000;
  assert.equal(ledger.consume(v.request['request-id'], expected).ok, true);
  assert.equal(ledger.consume(v.request['request-id'], expected).error, 'already-consumed');
  checks++;
}
{
  // A request from an agent or a pending key is refused without a card.
  const agent = await surface.present({ ...byName['check-ui'].request, 'request-id': 'req-agent-00001', requester: { channel: 'cli-agent', label: 'agent' } });
  assert.deepEqual([agent.decision, agent.error], ['refused', 'update-requires-ui']); assert.equal(dialog.open, false);
  const pendingDescriptor = { ...DESCRIPTOR, operations: DESCRIPTOR.operations.map((op: any) => ({ ...op, endpoint: { ...op.endpoint, 'publisher-key': { format: 'minisign', status: 'pending' } } })) };
  const pendingSurface = m.createClientDesktopConsentSurface({ runtime: pendingDescriptor, requestedCapabilities: CAPABILITIES, approvedOperations: pendingDescriptor.operations,
    hostSupportedOperations: selectors, consentHost, decide() {} });
  const unpinned = await pendingSurface.present({ ...byName['check-ui'].request, 'request-id': 'req-pending-0001' });
  assert.deepEqual([unpinned.decision, unpinned.error], ['refused', 'update-key-not-pinned']); assert.equal(dialog.open, false);
  checks++;
}
// The install card says that the new version replaces this gate (its permissions, operations and key).
check(() => {
  assert.ok(byName['install-ui'].card.ja.paragraphs.some((p: string) => p.includes('許可') && p.includes('鍵も新しい版')));
  assert.ok(byName['install-ui'].card.en.paragraphs.some((p: string) => p.includes('may change the permissions')));
  assert.ok(!byName['check-ui'].card.en.paragraphs.some((p: string) => p.includes('may change the permissions')));
});
// The native-panel fallback text is the same canonical text.
check(() => {
  for (const v of vectors.plans) {
    for (const locale of ['ja', 'en']) {
      const card = m.clientDesktopConsentCard(JSON.parse(v.plan), { locale, app: { name: 'Example' } });
      assert.deepEqual({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, deny: card.deny, allow: card.allow }, v.card[locale], `${v.name} ${locale}`);
      assert.match(card.details, /Plan digest: sha256:[0-9a-f]{64}/);
    }
  }
});

// 7. Ledger vectors.
for (const seq of vectors.ledger) {
  check(() => {
    let clock = 0;
    const ledger = m.createClientDesktopApprovalLedger({ now: () => clock });
    for (const step of seq.steps) {
      clock = step.at;
      const r = ledger[step.call](step['request-id'], step.arg);
      const got = r.ok ? { ok: true, ...(step.call === 'decide' ? { 'op-digest': r['op-digest'] } : {}), ...(step.call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(r.plan)).digest } : {}) } : { ok: false, error: r.error };
      assert.deepEqual(got, step.expect, `${seq.name}: ${step.call} at ${step.at}`);
    }
  });
}

assert.equal(fetchCalls, 0);
console.log(`desktop host self-update: ${checks} checks passed`);
