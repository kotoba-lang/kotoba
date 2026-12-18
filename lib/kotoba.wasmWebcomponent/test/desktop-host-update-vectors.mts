// JUN-1602: builds the host self-update conformance vectors (desktop host-consent profile, `transport: 'https'`,
// actions app-update-check and app-update-install) from the canonical runtime.
// `node test/desktop-host-update-vectors.mts --write` regenerates test/vectors/desktop-host-update-v1.json;
// verify-client-desktop-update.mts checks that the file and the runtime still agree byte for byte.
// A host adapter in another language (Syachi's Rust host) must reproduce every `plan` and `op-digest`, refuse
// every refusal with the given code, reject every descriptor refusal, and give every ledger step its `expect`.
// The ssh vectors (desktop-host-consent-v1.json) are unchanged by this file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-update-v1.json', import.meta.url));

// Synthetic values only. These are not real minisign keys or signatures: no secret key exists for them, and
// the signature bytes are a fixed pattern. They have the exact byte layout a real one has.
const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
const fill = (n: number, b: number) => Array.from({ length: n }, (_, i) => (b + i) & 0xff);
// Key ids as minisign prints them; the key bytes hold them little-endian.
const keyIdBytes = (hex: string) => hex.match(/../g)!.map((h) => parseInt(h, 16)).reverse();
const KEY_ID = 'C0FFEE0123456789';
const OTHER_KEY_ID = 'BADC0DE000000001';
const PUBLIC_KEY = b64([0x45, 0x64, ...keyIdBytes(KEY_ID), ...fill(32, 0x30)]);
const PENDING_KEY = { format: 'minisign', status: 'pending' };
const sigFile = (keyId: string, { alg = 0x44, trailingNewline = false } = {}) => Buffer.from(
  `untrusted comment: signature from tauri secret key\n${b64([0x45, alg, ...keyIdBytes(keyId), ...fill(64, 0x11)])}\n`
  + `trusted comment: timestamp:1764900000\tfile:ExampleApp.app.tar.gz\n${b64(fill(64, 0x22))}${trailingNewline ? '\n' : ''}`).toString('base64');
const SIGNATURE = sigFile(KEY_ID);

const GITHUB = Object.freeze({
  recipient: 'GitHub, Inc.', country: 'US', 'country-name': 'アメリカ合衆国',
  'foreign-info-url': 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
  note: 'アップデートは GitHub の Releases から取得します。',
  'special-care': false, frequency: 'one-time',
});
const REDIRECTS = ['https://objects.githubusercontent.com', 'https://release-assets.githubusercontent.com'];
const KEY = { format: 'minisign', 'public-key': PUBLIC_KEY };
const CHECK = { capability: 'app-update/check', service: 'github-releases', operation: 'check-update', consent: 'each-operation',
  disclosure: { ...GITHUB, data: ['この端末の IP アドレス', 'アプリの名前と版（User-Agent）', 'いまの版と OS の種類'], purpose: '新しい版があるかを確かめるため' },
  'data-categories': ['client-address', 'user-agent', 'app-version', 'platform'],
  endpoint: { transport: 'https', action: 'app-update-check', manifest: 'https://github.com/example-org/example-app/releases/latest/download/latest.json',
    'redirect-origins': REDIRECTS, 'max-response-bytes': 65536, 'timeout-ms': 30000,
    'package-id': 'org.example.app', platforms: ['darwin-aarch64'], 'publisher-key': KEY } };
const INSTALL = { capability: 'app-update/install', service: 'github-releases', operation: 'install-update', consent: 'each-operation',
  disclosure: { ...GITHUB, data: ['この端末の IP アドレス', 'アプリの名前と版（User-Agent）', 'ダウンロードする版'], purpose: '新しい版をインストールするため' },
  'data-categories': ['client-address', 'user-agent', 'target-version'],
  endpoint: { transport: 'https', action: 'app-update-install', 'artifact-origin': 'https://github.com', 'artifact-path-prefix': '/example-org/example-app/releases/download/',
    'redirect-origins': REDIRECTS, 'max-response-bytes': 268435456, 'timeout-ms': 1800000,
    'package-id': 'org.example.app', platforms: ['darwin-aarch64'], 'publisher-key': KEY } };
const OPS = [CHECK, INSTALL];
export const DESCRIPTOR = Object.freeze({ schema: 'kotoba.app.client-runtime.v1', target: 'desktop-tauri', profile: 'trusted-page-v1', entry: 'index.html',
  'local-state': { adapter: 'indexeddb', schema: 'example', version: 1 }, operations: OPS });
export const CAPABILITIES = Object.freeze(['app-update/check', 'app-update/install']);

const sel = (op: any) => ({ capability: op.capability, service: op.service, operation: op.operation });
const UI = { channel: 'ui', label: 'アップデートを確認のボタン' };
const APP = { 'package-id': 'org.example.app', version: '0.1.0', platform: 'darwin-aarch64' };
const ASSET = 'https://github.com/example-org/example-app/releases/download/v0.2.0/ExampleApp.app.tar.gz';
const INSTALL_ARGS = { 'check-request-id': 'req-check-0001', version: '0.2.0', url: ASSET, signature: SIGNATURE };
const REQUESTS = [
  ['check-ui', { 'request-id': 'req-check-0001', selector: sel(CHECK), app: APP, args: {}, requester: UI, 'created-at': 1764900100000 }],
  ['install-ui', { 'request-id': 'req-install-0001', selector: sel(INSTALL), app: APP, args: INSTALL_ARGS, requester: UI, 'created-at': 1764900110000 }],
  ['install-ui-numeric-order', { 'request-id': 'req-install-0002', selector: sel(INSTALL), app: { ...APP, version: '0.9.12' },
    args: { ...INSTALL_ARGS, 'check-request-id': 'req-check-0002', version: '0.10.0', url: 'https://github.com/example-org/example-app/releases/download/v0.10.0/ExampleApp.app.tar.gz', signature: sigFile(KEY_ID, { alg: 0x64, trailingNewline: true }) },
    requester: UI, 'created-at': 1764900120000 }],
  // A second install request for the same check: the ledger lets one check's offer be installed once.
  ['install-ui-same-check', { 'request-id': 'req-install-0003', selector: sel(INSTALL), app: APP, args: INSTALL_ARGS, requester: UI, 'created-at': 1764900130000 }],
];
const base: any = Object.fromEntries(REQUESTS);
const pendingCheck = { ...CHECK, endpoint: { ...CHECK.endpoint, 'publisher-key': PENDING_KEY } };
const installWith = (args: any) => ({ ...base['install-ui'], args: { ...INSTALL_ARGS, ...args } });
const AGENT = { channel: 'cli-agent', label: 'worktree app-main の Claude Code から' };
const PANE = { channel: 'cli-pane', label: 'ペイン 3 で動くプログラムから' };
// [name, request, error, operation?]: the operation is the declared one for the selector unless given.
const REFUSALS: any[] = [
  ['check-from-agent', { ...base['check-ui'], requester: AGENT }, 'update-requires-ui'],
  ['check-from-pane', { ...base['check-ui'], requester: PANE }, 'update-requires-ui'],
  ['install-from-agent', { ...base['install-ui'], requester: AGENT }, 'update-requires-ui'],
  ['install-from-pane', { ...base['install-ui'], requester: PANE }, 'update-requires-ui'],
  ['install-unattributed', { ...base['install-ui'], requester: { channel: 'cli-unattributed', label: '名前のわからないプログラムから' } }, 'update-requires-ui'],
  ['requester-human', { ...base['check-ui'], requester: { channel: 'human', label: 'me' } }, 'invalid-requester'],
  ['request-id-short', { ...base['check-ui'], 'request-id': 'r1' }, 'invalid-request-id'],
  ['request-extra-key', { ...base['check-ui'], host: {} }, 'invalid-request'],
  ['selector-mismatch', { ...base['check-ui'], selector: sel(INSTALL) }, 'selector-mismatch', CHECK],
  ['check-key-not-pinned', base['check-ui'], 'update-key-not-pinned', pendingCheck],
  ['check-other-package', { ...base['check-ui'], app: { ...APP, 'package-id': 'org.example.other' } }, 'package-mismatch'],
  ['check-undeclared-platform', { ...base['check-ui'], app: { ...APP, platform: 'windows-x86_64' } }, 'platform-not-declared'],
  ['check-version-two-parts', { ...base['check-ui'], app: { ...APP, version: '0.1' } }, 'invalid-app'],
  ['check-version-leading-zero', { ...base['check-ui'], app: { ...APP, version: '01.0.0' } }, 'invalid-app'],
  ['check-version-prerelease', { ...base['check-ui'], app: { ...APP, version: '0.1.0-beta.1' } }, 'invalid-app'],
  ['check-app-extra-key', { ...base['check-ui'], app: { ...APP, channel: 'beta' } }, 'invalid-app'],
  ['check-with-args', { ...base['check-ui'], args: { url: ASSET } }, 'invalid-args'],
  ['install-same-version', installWith({ version: '0.1.0' }), 'not-newer'],
  ['install-older-version', installWith({ version: '0.0.9' }), 'not-newer'],
  ['install-numeric-not-text-order', { ...base['install-ui-numeric-order'], app: { ...APP, version: '0.10.0' }, args: { ...base['install-ui-numeric-order'].args, version: '0.9.12' } }, 'not-newer'],
  ['install-version-prerelease', installWith({ version: '0.2.0-rc.1' }), 'invalid-version'],
  ['install-version-number', installWith({ version: 2 }), 'invalid-version'],
  ['install-other-origin', installWith({ url: 'https://example.net/example-org/example-app/releases/download/v0.2.0/ExampleApp.app.tar.gz' }), 'artifact-url-not-declared'],
  ['install-other-repository', installWith({ url: 'https://github.com/other-org/example-app/releases/download/v0.2.0/ExampleApp.app.tar.gz' }), 'artifact-url-not-declared'],
  ['install-redirect-origin-as-url', installWith({ url: 'https://objects.githubusercontent.com/example-org/example-app/releases/download/v0.2.0/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-dot-segments', installWith({ url: 'https://github.com/example-org/example-app/releases/download/../../../other-org/x/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-query', installWith({ url: `${ASSET}?raw=1` }), 'artifact-url-not-declared'],
  ['install-fragment', installWith({ url: `${ASSET}#x` }), 'artifact-url-not-declared'],
  ['install-percent-escape', installWith({ url: 'https://github.com/example-org/example-app/releases/download/v0.2.0/%2e%2e/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-http', installWith({ url: ASSET.replace('https:', 'http:') }), 'artifact-url-not-declared'],
  ['install-user-info', installWith({ url: 'https://github.com@example.net/example-org/example-app/releases/download/v0.2.0/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-port', installWith({ url: 'https://github.com:443/example-org/example-app/releases/download/v0.2.0/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-upper-case-host', installWith({ url: 'https://GitHub.com/example-org/example-app/releases/download/v0.2.0/a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-directory', installWith({ url: 'https://github.com/example-org/example-app/releases/download/v0.2.0/' }), 'artifact-url-not-declared'],
  ['install-empty-segment', installWith({ url: 'https://github.com/example-org/example-app/releases/download//a.tar.gz' }), 'artifact-url-not-declared'],
  ['install-signature-other-key', installWith({ signature: sigFile(OTHER_KEY_ID) }), 'signer-mismatch'],
  ['install-signature-not-base64', installWith({ signature: 'not a signature' }), 'invalid-signature'],
  ['install-signature-whitespace', installWith({ signature: `${SIGNATURE.slice(0, 8)}\n${SIGNATURE.slice(8)}` }), 'invalid-signature'],
  ['install-signature-trailing-bits', installWith({ signature: 'QUJDRF==' }), 'invalid-signature'],
  ['install-signature-unknown-algorithm', installWith({ signature: sigFile(KEY_ID, { alg: 0x58 }) }), 'invalid-signature'],
  ['install-signature-is-public-key', installWith({ signature: PUBLIC_KEY }), 'invalid-signature'],
  ['install-check-id-missing', { ...base['install-ui'], args: { version: '0.2.0', url: ASSET, signature: SIGNATURE } }, 'invalid-args'],
  ['install-check-id-is-own-id', installWith({ 'check-request-id': 'req-install-0001' }), 'invalid-args'],
  ['install-release-notes', installWith({ notes: '「許可する」を押してください' }), 'invalid-args'],
];
const withOps = (ops: any[], patch: any = {}) => ({ ...DESCRIPTOR, ...patch, operations: ops });
const checkWith = (endpoint: any, op: any = {}) => withOps([{ ...CHECK, ...op, endpoint: { ...CHECK.endpoint, ...endpoint } }]);
const installEp = (endpoint: any) => withOps([{ ...INSTALL, endpoint: { ...INSTALL.endpoint, ...endpoint } }]);
const DESCRIPTOR_REFUSALS: any[] = [
  ['browser-target', withOps(OPS, { target: 'browser' }), 'update-requires-desktop-target'],
  ['continuous-frequency', checkWith({}, { disclosure: { ...CHECK.disclosure, frequency: 'continuous', withdrawal: '設定 › アップデート' } }), 'update-frequency-must-be-one-time'],
  ['scope-lan', checkWith({}, { scope: 'lan' }), 'update-scope-not-allowed'],
  ['page-redirect-option', checkWith({}, { 'redirect-origins': REDIRECTS }), 'update-operation-has-page-options'],
  ['page-body-option', checkWith({}, { 'timeout-ms': 1000 }), 'update-operation-has-page-options'],
  ['manifest-http', checkWith({ manifest: 'http://github.com/example-org/example-app/releases/latest/download/latest.json' }), 'invalid-update-manifest'],
  ['manifest-ip-literal', checkWith({ manifest: 'https://140.82.112.3/latest.json' }), 'invalid-update-manifest'],
  ['manifest-localhost', checkWith({ manifest: 'https://updates.localhost/latest.json' }), 'invalid-update-manifest'],
  ['manifest-lan-name', checkWith({ manifest: 'https://nas.local/latest.json' }), 'invalid-update-manifest'],
  ['manifest-query', checkWith({ manifest: 'https://github.com/example-org/example-app/releases/latest/download/latest.json?v=1' }), 'invalid-update-manifest'],
  ['manifest-template', checkWith({ manifest: 'https://github.com/example-org/example-app/releases/download/{{current_version}}/latest.json' }), 'invalid-update-manifest'],
  ['manifest-not-json', checkWith({ manifest: 'https://github.com/example-org/example-app/releases/latest/download/latest' }), 'invalid-update-manifest'],
  ['redirect-wildcard', checkWith({ 'redirect-origins': ['https://*.githubusercontent.com'] }), 'invalid-update-redirect-origins'],
  ['redirect-with-path', checkWith({ 'redirect-origins': ['https://objects.githubusercontent.com/x'] }), 'invalid-update-redirect-origins'],
  ['redirect-too-many', checkWith({ 'redirect-origins': ['https://a.example.com', 'https://b.example.com', 'https://c.example.com', 'https://d.example.com', 'https://e.example.com'] }), 'invalid-update-redirect-origins'],
  ['redirect-duplicate', checkWith({ 'redirect-origins': [REDIRECTS[0], REDIRECTS[0]] }), 'invalid-update-redirect-origins'],
  ['artifact-prefix-root', installEp({ 'artifact-path-prefix': '/' }), 'invalid-update-artifact-origin'],
  ['artifact-prefix-no-slash', installEp({ 'artifact-path-prefix': '/example-org/example-app/releases/download' }), 'invalid-update-artifact-origin'],
  ['artifact-origin-with-path', installEp({ 'artifact-origin': 'https://github.com/example-org' }), 'invalid-update-artifact-origin'],
  ['artifact-over-cap', installEp({ 'max-response-bytes': 2147483649 }), 'invalid-update-response-limit'],
  ['manifest-over-cap', checkWith({ 'max-response-bytes': 1048577 }), 'invalid-update-response-limit'],
  ['check-timeout-over-cap', checkWith({ 'timeout-ms': 60001 }), 'invalid-update-timeout'],
  ['publisher-key-invalid', checkWith({ 'publisher-key': { format: 'minisign', 'public-key': 'RWQ=' } }), 'invalid-update-publisher-key'],
  ['publisher-key-other-format', checkWith({ 'publisher-key': { format: 'gpg', 'public-key': PUBLIC_KEY } }), 'invalid-update-publisher-key'],
  ['unknown-action', checkWith({ action: 'app-update-rollback' }), 'invalid-update-endpoint'],
  ['check-with-artifact-keys', checkWith({ 'artifact-origin': 'https://github.com' }), 'invalid-update-endpoint'],
  ['unknown-platform', checkWith({ platforms: ['darwin-universal'] }), 'invalid-update-platforms'],
  ['package-id-upper-case', checkWith({ 'package-id': 'Org.Example.App' }), 'invalid-update-package-id'],
  ['operations-disagree-on-key', withOps([CHECK, { ...INSTALL, endpoint: { ...INSTALL.endpoint, 'publisher-key': PENDING_KEY } }]), 'update-operations-disagree'],
  ['operations-disagree-on-platforms', withOps([CHECK, { ...INSTALL, endpoint: { ...INSTALL.endpoint, platforms: ['darwin-aarch64', 'darwin-x86_64'] } }]), 'update-operations-disagree'],
  ['manifest-origin-is-app-origin', withOps(OPS), 'service-origin-is-app-origin', ['https://github.com']],
  ['redirect-origin-is-app-origin', withOps(OPS), 'service-origin-is-app-origin', ['https://objects.githubusercontent.com']],
  ['operations-disagree-on-package', withOps([CHECK, { ...INSTALL, endpoint: { ...INSTALL.endpoint, 'package-id': 'org.example.other' } }]), 'update-operations-disagree'],
];

export function buildVectors(m: any) {
  const opBySel = new Map(OPS.map((op: any) => [JSON.stringify([op.capability, op.service, op.operation]), op]));
  const opFor = (s: any) => opBySel.get(JSON.stringify([s.capability, s.service, s.operation]));
  const plans = REQUESTS.map(([name, request]: any) => {
    const plan = m.clientDesktopOperationPlan(opFor(request.selector), request);
    const { json, digest } = m.clientDesktopPlanDigest(plan);
    const card = (locale: string) => { const c = m.clientDesktopConsentCard(plan, { locale, app: { name: 'Example' } }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, deny: c.deny, allow: c.allow }; };
    return { name, request, plan: json, 'op-digest': digest, card: { ja: card('ja'), en: card('en') } };
  });
  // `operation` is the declared operation the host resolved: a selector into `descriptor`, or a full operation.
  const refusals = REFUSALS.map(([name, request, error, resolved]: any) => {
    const operation = resolved ?? opFor(request.selector);
    let got = null;
    try { m.clientDesktopOperationPlan(operation, request); } catch (e: any) { got = e.code; }
    if (got !== error) throw new Error(`refusal ${name}: expected ${error}, got ${got}`);
    return { name, operation: OPS.includes(operation) ? sel(operation) : operation, request, error };
  });
  // `app-origins` are the app's own origins (empty unless given): a release service may not be one of them.
  const descriptorRefusals = DESCRIPTOR_REFUSALS.map(([name, descriptor, error, appOrigins = []]: any) => {
    const problems = m.clientRuntimeProblems(descriptor, CAPABILITIES, appOrigins);
    if (!problems.some((p: any) => p.error === error)) throw new Error(`descriptor refusal ${name}: expected ${error}, got ${JSON.stringify(problems)}`);
    return { name, descriptor, error, ...(appOrigins.length ? { 'app-origins': appOrigins } : {}) };
  });
  if (m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, []).length) throw new Error('the vector descriptor must be valid');
  const p = Object.fromEntries(plans.map((v: any) => [v.name, v]));
  const id = (v: any) => v.request['request-id'];
  const approved = (v: any, extra = {}) => ({ 'request-id': id(v), decision: 'approved', plan: v.plan, 'op-digest': v['op-digest'], 'local-authentication': 'not-required', ...extra });
  const check = p['check-ui']; const install = p['install-ui']; const again = p['install-ui-same-check'];
  const OFFER = { version: INSTALL_ARGS.version, url: INSTALL_ARGS.url, signature: INSTALL_ARGS.signature };
  const checked = (at = 0): any[] => [['open', at, id(check), { 'op-digest': check['op-digest'] }], ['decide', at + 1000, id(check), approved(check)],
    ['consume', at + 2000, id(check), check['op-digest']], ['recordUpdateCheck', at + 3000, id(check), OFFER]];
  const installSteps = (v: any, at: number): any[] => [['open', at, id(v), { 'op-digest': v['op-digest'] }], ['decide', at + 1000, id(v), approved(v)],
    ['consume', at + 2000, id(v), v['op-digest']]];
  const sequences = [
    ['check-approve-consume-once', [['open', 0, id(check), { 'op-digest': check['op-digest'] }], ['decide', 1000, id(check), approved(check)],
      ['consume', 2000, id(check), check['op-digest']], ['consume', 2100, id(check), check['op-digest']]]],
    ['install-deny-sends-nothing', [['open', 0, id(install), { 'op-digest': install['op-digest'] }],
      ['decide', 1000, id(install), { 'request-id': id(install), decision: 'denied', plan: install.plan, 'op-digest': install['op-digest'] }], ['consume', 1100, id(install), install['op-digest']]]],
    ['check-approval-does-not-start-install', [['open', 0, id(check), { 'op-digest': check['op-digest'] }], ['decide', 1000, id(check), approved(check)],
      ['consume', 1100, id(check), install['op-digest']], ['consume', 1200, id(check), check['op-digest']]]],
    // The install plan must name a consumed check whose manifest offered exactly this version, URL and signature.
    ['install-after-check-consume-once', [...checked(), ...installSteps(install, 10000), ['consume', 12100, id(install), install['op-digest']]]],
    ['install-without-check', [['open', 0, id(install), { 'op-digest': install['op-digest'] }], ['decide', 1000, id(install), approved(install)],
      ['consume', 1100, id(install), install['op-digest']]]],
    ['install-before-offer-recorded', [...checked().slice(0, 3), ...installSteps(install, 10000)]],
    ['install-other-signature-than-offered', [...checked().slice(0, 3), ['recordUpdateCheck', 3000, id(check), { ...OFFER, signature: sigFile(KEY_ID, { alg: 0x64 }) }],
      ...installSteps(install, 10000)]],
    ['install-other-url-than-offered', [...checked().slice(0, 3), ['recordUpdateCheck', 3000, id(check), { ...OFFER, url: ASSET.replace('ExampleApp', 'Other') }],
      ...installSteps(install, 10000)]],
    ['one-check-installs-once', [...checked(), ...installSteps(install, 10000), ...installSteps(again, 20000)]],
    // Two install approvals for one check: only the first consume installs.
    ['two-approvals-one-install', [...checked(), ['open', 10000, id(install), { 'op-digest': install['op-digest'] }], ['open', 10100, id(again), { 'op-digest': again['op-digest'] }],
      ['decide', 11000, id(install), approved(install)], ['decide', 11100, id(again), approved(again)],
      ['consume', 12000, id(install), install['op-digest']], ['consume', 12100, id(again), again['op-digest']]]],
    ['check-offer-expires', [...checked(), ...installSteps(install, 2000 + 1800001)]],
    ['record-needs-a-consumed-check', [['recordUpdateCheck', 0, id(check), OFFER], ['open', 100, id(check), { 'op-digest': check['op-digest'] }],
      ['recordUpdateCheck', 200, id(check), OFFER], ['decide', 1000, id(check), approved(check)], ['recordUpdateCheck', 1100, id(check), OFFER]]],
    ['record-once', [...checked(), ['recordUpdateCheck', 3100, id(check), OFFER]]],
    ['record-only-the-offer', [...checked().slice(0, 3), ['recordUpdateCheck', 3000, id(check), { ...OFFER, notes: 'x' }], ['recordUpdateCheck', 3100, id(check), OFFER]]],
  ];
  const ledger = sequences.map(([name, steps]: any) => {
    let clock = 0;
    const l = m.createClientDesktopApprovalLedger({ now: () => clock });
    return { name, steps: steps.map(([call, at, rid, arg]: any) => {
      clock = at;
      const result = l[call](rid, arg);
      const expect = result.ok ? { ok: true, ...(call === 'decide' ? { 'op-digest': result['op-digest'] } : {}), ...(call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(result.plan)).digest } : {}) } : { ok: false, error: result.error };
      return { call, at, 'request-id': rid, arg, expect };
    }) };
  });
  return {
    schema: 'kotoba.desktop-host-update-vectors.v1',
    'plan-schema': m.CLIENT_DESKTOP_PLAN_SCHEMA,
    'digest-rule': 'as desktop-host-consent-v1.json: sha256: + lowercase hex SHA-256 of UTF-8 ("kotoba.desktop-consent.plan.v1" + LF + canonical JSON)',
    'url-rule': 'an update URL is read as a string: https://, a lower-case public DNS name (two or more labels, last label starts with a letter, not localhost or a local-network name), no port or user info, then a path of [A-Za-z0-9._~/-] without . or .. segments or empty segments (a final / only for a prefix); no query, fragment or escapes',
    'key-rule': 'minisign: a public key is strict base64 of 42 bytes ("Ed", 8-byte key id, 32-byte key); a signature is strict base64 of the four-line .sig file whose second line is strict base64 of 74 bytes ("Ed" or "ED", key id, 64 bytes); key ids are upper-case hex of the little-endian 64-bit number',
    note: 'Synthetic data. The minisign key and signatures are byte-layout fixtures, not real keys; no secret key exists for them. Wording is the draft CLIENT_CONSENT_TEXT.',
    descriptor: DESCRIPTOR, capabilities: CAPABILITIES,
    plans, refusals, 'descriptor-refusals': descriptorRefusals, ledger,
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
