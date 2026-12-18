// JUN-1592: a local agent CLI the desktop host starts (`transport: 'native-process'`: agent-conversation-new,
// agent-conversation-continue, agent-terminal). Runs against the real runtime with a minimal fake DOM.
// `node test/verify-client-desktop-agent.mts`
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildVectors, serialize, VECTORS_PATH, DESCRIPTOR, CAPABILITIES, PROMPT_FILE_DESCRIPTOR, PROMPT_FILE_CAPABILITIES, HOST_ID_DESCRIPTOR, HOST_ID_CAPABILITIES } from './desktop-host-agent-vectors.mts';
import * as sshVectors from './desktop-host-consent-vectors.mts';
import * as updateVectors from './desktop-host-update-vectors.mts';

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

// 1. All three vector files are exactly what the runtime produces now: ssh and update vectors are unchanged.
check(() => assert.equal(readFileSync(VECTORS_PATH, 'utf8'), serialize(buildVectors(m)), 'agent vectors are up to date (node test/desktop-host-agent-vectors.mts --write)'));
check(() => assert.equal(readFileSync(sshVectors.VECTORS_PATH, 'utf8'), sshVectors.serialize(sshVectors.buildVectors(m)), 'ssh vectors unchanged'));
check(() => assert.equal(readFileSync(updateVectors.VECTORS_PATH, 'utf8'), updateVectors.serialize(updateVectors.buildVectors(m)), 'update vectors unchanged'));

// 2. Digest rule with an independent canonical JSON and SHA-256; plan shape.
const canon = (v: any): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
for (const v of vectors.plans) {
  check(() => {
    assert.equal(canon(JSON.parse(v.plan)), v.plan, `${v.name}: canonical JSON`);
    const hex = createHash('sha256').update(`kotoba.desktop-consent.plan.v1\n${v.plan}`, 'utf8').digest('hex');
    assert.equal(v['op-digest'], `sha256:${hex}`, `${v.name}: digest`);
    const plan = JSON.parse(v.plan);
    assert.equal(plan.transport, 'native-process');
    assert.ok(!('host' in plan) && !('command' in plan) && !('update' in plan), 'no ssh or update fields in an agent plan');
    assert.equal(plan['local-authentication'], plan.requester.channel === 'ui' ? 'not-required' : 'required', 'LocalAuthentication for cli and agent channels');
    const a = plan.agent;
    // The prompt is data on stdin or in a host-written file, never an argv word; the cwd is a stored id, never a path.
    if (a.prompt !== null) assert.ok(!a.argv.some((word: string) => word.includes(a.prompt)) && ['stdin', 'file', 'stdin-json-line'].includes(a['prompt-input']));
    // JUN-1627: only a stdin-json-line plan carries an envelope, and only a host-uuid plan names a new conversation.
    assert.equal('stdin-envelope' in a, a['prompt-input'] === 'stdin-json-line', `${v.name}: envelope only for stdin-json-line`);
    assert.equal('stdin-line' in v, a['prompt-input'] === 'stdin-json-line', `${v.name}: stdin-line only for stdin-json-line`);
    if ('new-conversation-id' in a) assert.ok(a['new-conversation-id'] === 'host-uuid' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a.conversation.id), v.name);
    // JUN-1608: a file plan holds `:prompt-file` once and the prompt's exact byte length and SHA-256; no other plan
    // holds either, so stdin and terminal plans keep their earlier bytes.
    const placeholders = a.argv.filter((word: string) => word.includes(':prompt-file'));
    if (a['prompt-input'] === 'file') {
      assert.deepEqual(placeholders, [':prompt-file'], `${v.name}: one whole :prompt-file word`);
      const bytes = Buffer.from(a.prompt, 'utf8');
      assert.equal(a['prompt-bytes'], bytes.length, `${v.name}: prompt-bytes`);
      assert.equal(a['prompt-sha256'], `sha256:${createHash('sha256').update(bytes).digest('hex')}`, `${v.name}: prompt-sha256`);
    } else {
      assert.equal(placeholders.length, 0);
      assert.ok(!('prompt-bytes' in a) && !('prompt-sha256' in a), `${v.name}: no prompt-file fields`);
    }
    assert.ok(!a.cwd.id.includes('/') && !a.cwd.id.startsWith('~'));
    assert.equal(plan.lifetime, plan.action === 'agent-terminal' ? 'process' : 'once');
    assert.equal(plan.disclosure.frequency, 'one-time');
  });
}
check(() => {
  const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, JSON.parse(v.plan)]));
  assert.deepEqual(byName['continue-ui'].agent.argv, ['claude', '-p', '--resume', '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', '--output-format', 'stream-json', '--verbose']);
  assert.equal(byName['terminal-ui'].agent.prompt, null);
  assert.equal(byName['terminal-ui'].limits, null);
  assert.notEqual(vectors.plans.find((v: any) => v.name === 'new-ui-worktree')['op-digest'], vectors.plans.find((v: any) => v.name === 'new-ui-other-worktree')['op-digest']);
});

// 3. Descriptor rules.
check(() => {
  assert.deepEqual(m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, []), []);
  assert.equal(m.clientRuntimeConnectSrc(DESCRIPTOR, CAPABILITIES, [], []), "connect-src 'none'", 'agent operations never enter the page connect-src');
  for (const v of vectors['descriptor-refusals']) assert.ok(m.clientRuntimeProblems(v.descriptor, CAPABILITIES, []).some((p: any) => p.error === v.error), v.name);
  const { disclosure, ...bare } = DESCRIPTOR.operations[0] as any;
  assert.ok(m.clientRuntimeProblems({ ...DESCRIPTOR, operations: [bare] }, CAPABILITIES, []).some((p: any) => p.error === 'invalid-disclosure'));
  assert.ok(m.clientRuntimeProblems(DESCRIPTOR, ['agent/conversation-new'], []).some((p: any) => p.error === 'capability-not-requested'));
  // A foreign recipient needs the foreign-transfer fields, as every disclosure does.
  const { 'country-name': _n, ...noForeign } = (DESCRIPTOR.operations[0] as any).disclosure;
  assert.ok(m.clientRuntimeProblems({ ...DESCRIPTOR, operations: [{ ...DESCRIPTOR.operations[0], disclosure: noForeign }] }, CAPABILITIES, []).some((p: any) => p.error === 'invalid-disclosure'));
  // ssh, update and agent operations live together in one desktop descriptor.
  const mixed = { ...sshVectors.DESCRIPTOR, operations: [...sshVectors.DESCRIPTOR.operations, ...updateVectors.DESCRIPTOR.operations, ...DESCRIPTOR.operations] };
  assert.deepEqual(m.clientRuntimeProblems(mixed, [...sshVectors.CAPABILITIES, ...updateVectors.CAPABILITIES, ...CAPABILITIES], []), []);
  assert.deepEqual(m.clientAgentEndpointProblems({ transport: 'ssh' }), ['invalid-agent-endpoint']);
  assert.equal(m.clientAgentPromptProblem('こんにちは\n\tよろしく'), null);
});
const opFor = (selector: any) => [...vectors.descriptor.operations, ...vectors['prompt-file-descriptor'].operations, ...vectors['host-id-descriptor'].operations].find((o: any) => o.capability === selector.capability && o.service === selector.service && o.operation === selector.operation);
for (const v of vectors.refusals) {
  check(() => assert.throws(() => m.clientDesktopOperationPlan(opFor(v.operation), v.request), (e: any) => e.code === v.error, v.name));
}

// 4. The page broker never runs an agent operation.
const consentHost = m.createClientConsentHost({ document: doc });
const dialog = created.find((el) => el.tagName === 'dialog')!;
const summary = created.find((el) => el.tagName === 'ul')!;
const [deny, allow] = created.filter((el) => el.tagName === 'button');
const selectors = DESCRIPTOR.operations.map((o: any) => [o.capability, o.service, o.operation]);
{
  const broker = m.createClientOperationBroker({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, approvedOperations: DESCRIPTOR.operations,
    hostSupportedOperations: selectors, consentHost });
  await assert.rejects(broker.invoke({ capability: 'agent/conversation-new', service: 'anthropic-claude-code', operation: 'new-conversation' }, {}), /desktop host, not the page broker/);
  assert.equal(dialog.open, false); assert.equal(fetchCalls, 0); checks++;
}

// 5. The consent surface: the canonical card, deny starts nothing, approve binds the exact plan.
const decided: any[] = [];
const surface = m.createClientDesktopConsentSurface({ runtime: DESCRIPTOR, requestedCapabilities: CAPABILITIES, approvedOperations: DESCRIPTOR.operations,
  hostSupportedOperations: selectors, consentHost, app: { name: 'Example' }, decide: (r: any) => decided.push(r) });
const byName = Object.fromEntries(vectors.plans.map((v: any) => [v.name, v]));
check(() => assert.equal(surface.operations.length, DESCRIPTOR.operations.length));
{
  const v = byName['continue-ui'];
  const pending = surface.present(v.request);
  await Promise.resolve();
  assert.equal(dialog.open, true);
  assert.equal(dialog.attributes.get('aria-label'), 'エージェントの起動の確認');
  assert.deepEqual(summary.lines, v.card.ja.lines, 'the modal shows the card vector lines');
  assert.deepEqual([deny.textContent, allow.textContent], ['許可しない', '許可する'], 'enforcing choices whatever the page profile');
  deny.dispatch('click', new FakeMouseEvent('click', true));
  const result = await pending;
  assert.equal(result.decision, 'denied');
  const ledger = m.createClientDesktopApprovalLedger({ now: () => 0 });
  ledger.open(v.request['request-id'], { 'op-digest': v['op-digest'] });
  assert.equal(ledger.decide(v.request['request-id'], result).ok, false);
  assert.equal(ledger.consume(v.request['request-id'], v['op-digest']).ok, false, 'denial starts nothing');
  checks++;
}
{
  const v = byName['new-ui-worktree'];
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
  assert.equal(ledger.consume(v.request['request-id'], expected).error, 'already-consumed', 'one approval, one turn');
  checks++;
}
{
  // A raw path or a caller-chosen argv is refused before any card.
  const path = await surface.present({ ...byName['new-ui-worktree'].request, 'request-id': 'req-path-00001', args: { ...byName['new-ui-worktree'].request.args, cwd: '/Users/x/app' } });
  assert.deepEqual([path.decision, path.error], ['refused', 'invalid-agent-cwd']); assert.equal(dialog.open, false);
  const argv = await surface.present({ ...byName['new-ui-worktree'].request, 'request-id': 'req-argv-00001', args: { ...byName['new-ui-worktree'].request.args, argv: ['claude'] } });
  assert.deepEqual([argv.decision, argv.error], ['refused', 'invalid-args']); assert.equal(dialog.open, false);
  checks++;
}
// The card discloses the provider, the data and the program; a continued conversation also resends its history.
check(() => {
  const ja = byName['new-ui-worktree'].card.ja;
  assert.ok(ja.paragraphs.some((p: string) => p.includes('Anthropic') && p.includes('制限できません')));
  assert.ok(ja.paragraphs.some((p: string) => p.includes('アメリカ合衆国') && p.includes('https://example.com/foreign-transfer/us')), 'foreign-transfer line');
  assert.ok(!byName['new-pane-jp-provider'].card.ja.paragraphs.some((p: string) => p.includes('日本の外')), 'no foreign line for a provider in Japan');
  assert.ok(byName['new-pane-jp-provider'].card.ja.paragraphs.some((p: string) => p.includes('Touch ID')), 'LocalAuthentication notice for a pane request');
  assert.ok(byName['continue-ui'].card.en.paragraphs.some((p: string) => p.includes('earlier messages')));
  assert.ok(!byName['new-ui-worktree'].card.en.paragraphs.some((p: string) => p.includes('earlier messages')));
  assert.ok(byName['terminal-ui'].card.en.lines.includes('Lasts: until you close this pane or the agent exits'));
});
// The native-panel fallback text is the same canonical text; 詳細 holds the whole prompt and the digest.
check(() => {
  for (const v of vectors.plans) {
    for (const locale of ['ja', 'en']) {
      const plan = JSON.parse(v.plan);
      const card = m.clientDesktopConsentCard(plan, { locale, app: { name: 'Example' } });
      assert.deepEqual({ title: card.title, lines: card.lines, paragraphs: card.paragraphs, deny: card.deny, allow: card.allow }, v.card[locale], `${v.name} ${locale}`);
      assert.match(card.details, /Plan digest: sha256:[0-9a-f]{64}/);
      if (plan.agent.prompt !== null) assert.ok(card.details.includes(plan.agent.prompt), `${v.name}: whole prompt in details`);
    }
  }
});
// The preview counts code points and never splits a surrogate pair.
check(() => {
  const v = byName['new-ui-worktree'];
  const plan = m.clientDesktopOperationPlan(DESCRIPTOR.operations[0], { ...v.request, args: { ...v.request.args, prompt: '😀'.repeat(100) } });
  const line = m.clientDesktopConsentCard(plan, { locale: 'en' }).lines[2];
  assert.equal(line, `Instruction (100 characters): "${'😀'.repeat(80)}…"`);
});

// 5b. JUN-1608: prompt-file agents.
check(() => {
  assert.deepEqual(vectors['prompt-file-descriptor'], JSON.parse(JSON.stringify(PROMPT_FILE_DESCRIPTOR)));
  assert.deepEqual(m.clientRuntimeProblems(PROMPT_FILE_DESCRIPTOR, PROMPT_FILE_CAPABILITIES, []), []);
  assert.equal(m.clientRuntimeConnectSrc(PROMPT_FILE_DESCRIPTOR, PROMPT_FILE_CAPABILITIES, [], []), "connect-src 'none'");
  // The same plan for a stdin agent and a file agent of one provider differs only in how the prompt is passed.
  const file = JSON.parse(byName['file-new-ui'].plan); const stdin = JSON.parse(byName['file-op-stdin-agent'].plan);
  assert.equal(file.agent.prompt, stdin.agent.prompt);
  assert.notEqual(byName['file-new-ui']['op-digest'], byName['file-op-stdin-agent']['op-digest']);
  assert.notEqual(byName['file-new-ui']['op-digest'], byName['file-new-ui-other-prompt']['op-digest']);
  // A continue file plan resolves `:conversation` and keeps `:prompt-file` for the host.
  assert.deepEqual(JSON.parse(byName['file-continue-ui'].plan).agent.argv,
    ['/opt/example/bin/example-agent', 'exec', '--json', '--session-id', '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', '--prompt-file', ':prompt-file']);
  // The card shows the byte length on its own line; 詳細 has the bytes and the SHA-256. A stdin card has neither.
  for (const name of ['file-new-ui', 'file-new-agent-home-long-prompt', 'file-continue-ui']) {
    const plan = JSON.parse(byName[name].plan);
    assert.ok(byName[name].card.ja.lines.includes(`指示の渡し方: 一時ファイル（${plan.agent['prompt-bytes']} バイト）。:prompt-file はそのファイルの場所に置き換わり、終わったら消します。`), name);
    assert.ok(byName[name].card.en.lines.some((line: string) => line.startsWith(`Instruction passed as: a temporary file (${plan.agent['prompt-bytes']} bytes)`)), name);
    const details = m.clientDesktopConsentCard(plan, { locale: 'en' }).details;
    assert.ok(details.includes(plan.agent['prompt-sha256']) && details.includes('Prompt (temporary file)'), name);
  }
  assert.ok(!byName['file-op-stdin-agent'].card.en.lines.some((line: string) => line.includes('temporary file')));
  // Every agent operation lives together in one desktop descriptor.
  const mixed = { ...DESCRIPTOR, operations: [...DESCRIPTOR.operations, ...PROMPT_FILE_DESCRIPTOR.operations.filter((o: any) => !DESCRIPTOR.operations.some((d: any) => d.service === o.service && d.operation === o.operation))] };
  assert.deepEqual(m.clientRuntimeProblems(mixed, CAPABILITIES, []), []);
});
{
  // The consent surface shows a prompt-file card the same way and binds the exact plan.
  const fileSurface = m.createClientDesktopConsentSurface({ runtime: PROMPT_FILE_DESCRIPTOR, requestedCapabilities: PROMPT_FILE_CAPABILITIES,
    approvedOperations: PROMPT_FILE_DESCRIPTOR.operations, hostSupportedOperations: PROMPT_FILE_DESCRIPTOR.operations.map((o: any) => [o.capability, o.service, o.operation]),
    consentHost, app: { name: 'Example' }, decide: (r: any) => decided.push(r) });
  const v = byName['file-new-ui'];
  const pending = fileSurface.present(v.request);
  await Promise.resolve();
  assert.deepEqual(summary.lines, v.card.ja.lines);
  now += 600; allow.dispatch('pointerdown', new FakeMouseEvent('pointerdown', true)); allow.dispatch('click', new FakeMouseEvent('click', true));
  const result = await pending;
  assert.deepEqual([result.decision, result.plan], ['approved', v.plan]);
  // A caller-chosen file path is refused before any card.
  const path = await fileSurface.present({ ...v.request, 'request-id': 'req-file-path-0001', args: { ...v.request.args, 'prompt-file': '/tmp/p' } });
  assert.deepEqual([path.decision, path.error], ['refused', 'invalid-args']); assert.equal(dialog.open, false);
  checks++;
}

// 5c. JUN-1627: host-minted conversation ids and stdin JSON line prompts.
check(() => {
  assert.deepEqual(vectors['host-id-descriptor'], JSON.parse(JSON.stringify(HOST_ID_DESCRIPTOR)));
  assert.deepEqual(m.clientRuntimeProblems(HOST_ID_DESCRIPTOR, HOST_ID_CAPABILITIES, []), []);
  assert.equal(m.clientRuntimeConnectSrc(HOST_ID_DESCRIPTOR, HOST_ID_CAPABILITIES, [], []), "connect-src 'none'");
  // The minted id replaces the one :conversation word; the card names it; another id is another digest.
  const hostId = JSON.parse(byName['host-id-new-ui'].plan);
  assert.equal(hostId.action, 'agent-conversation-new');
  assert.deepEqual(hostId.agent.argv, ['/opt/example/bin/session-agent', 'exec', '--session-id', '7c9e6679-7425-40de-944b-e07fc1f90ae7', '--prompt-file', ':prompt-file']);
  assert.ok(byName['host-id-new-ui'].card.ja.lines.some((l: string) => l.startsWith('新しい会話の ID: 7c9e6679-7425-40de-944b-e07fc1f90ae7')));
  assert.notEqual(byName['host-id-new-ui']['op-digest'], byName['host-id-new-ui-other-id']['op-digest']);
  // The stdin line is the envelope with :prompt replaced, as canonical JSON, then LF; computed independently here.
  const fill = (x: any, prompt: string): any => x === ':prompt' ? prompt : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fill(y, prompt)])) : x;
  for (const name of ['line-new-ui', 'line-continue-agent']) {
    const v = byName[name]; const a = JSON.parse(v.plan).agent;
    assert.equal(v['stdin-line'], `${canon(fill(a['stdin-envelope'], a.prompt))}\n`, name);
    assert.equal(m.clientAgentStdinLine(JSON.parse(v.plan)), v['stdin-line'], name);
    assert.equal(JSON.parse(v['stdin-line']).message.content, a.prompt, name);
    assert.ok(!a.argv.includes(':prompt') && !a.argv.includes(':prompt-file'), name);
    assert.ok(v.card.ja.lines.some((l: string) => l.startsWith('指示の渡し方: 標準入力に、宣言された形の JSON 1 行で渡します')), name);
  }
  assert.deepEqual(JSON.parse(byName['line-continue-agent'].plan).agent.argv.slice(-2), ['--conversation', JSON.parse(byName['line-continue-agent'].plan).agent.conversation.id]);
  // Plans of other modes have no stdin line.
  assert.equal(m.clientAgentStdinLine(JSON.parse(byName['new-ui-worktree'].plan)), null);
  assert.equal(m.clientAgentStdinLine(JSON.parse(byName['host-id-new-ui'].plan)), null);
});

// 6. Ledger vectors.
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
console.log(`desktop host local agent: ${checks} checks passed`);
