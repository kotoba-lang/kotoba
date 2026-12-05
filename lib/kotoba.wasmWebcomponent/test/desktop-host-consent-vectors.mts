// JUN-1575: builds the desktop host-consent conformance vectors from the canonical runtime.
// `node test/desktop-host-consent-vectors.mts --write` regenerates test/vectors/desktop-host-consent-v1.json;
// verify-client-desktop-ssh.mts checks that the file and the runtime still agree byte for byte.
// A host adapter in another language (Syachi's Rust host) must reproduce every `plan` and `op-digest`,
// refuse every refusal with the given code, and give every ledger step its `expect`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-consent-v1.json', import.meta.url));

// Synthetic values only. The fingerprints are not real host keys.
const FP1 = 'SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s';
const FP2 = 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU';
const OWN_SERVER = Object.freeze({
  recipient: '接続先のホストの管理者（このアプリは確かめていません）',
  country: null, countryStatus: 'pending',
  note: '接続先は、あなたが登録したサーバーです。その国や管理者は、このアプリには分かりません。',
  confirmCondition: '接続先のサーバーの管理者と所在国を、あなたが確かめたとき',
  data: ['入力した文字と、画面に表示される内容', 'ログインのための署名'],
  'special-care': false, purpose: '登録したサーバーで作業するため', frequency: 'one-time',
});
const OPS = [
  { capability: 'ssh/session', service: 'user-ssh-hosts', operation: 'open-shell', consent: 'each-operation', disclosure: OWN_SERVER,
    'data-categories': ['terminal-input', 'terminal-output', 'ssh-auth-signature'], endpoint: { transport: 'ssh', host: 'user-selected', action: 'session' } },
  { capability: 'ssh/exec', service: 'user-ssh-hosts', operation: 'git-read', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['実行するコマンド', 'コマンドの出力'], purpose: '登録したサーバーのリポジトリの状態を読むため' },
    'data-categories': ['remote-command', 'command-output'],
    endpoint: { transport: 'ssh', host: 'user-selected', action: 'exec', 'max-response-bytes': 1048576, 'timeout-ms': 30000, commands: [
      { id: 'git-status', argv: ['git', '-C', ':repo', 'status', '--porcelain=v1'], 'arg-params': { repo: { enum: ['/srv/app', '/home/dev/work-tree'] } } },
      { id: 'git-log', argv: ['git', '-C', '/srv/app', 'log', '-n', ':count', '--oneline'], 'arg-params': { count: { charset: 'digits', 'min-length': 1, 'max-length': 3 } } },
      { id: 'uptime', argv: ['/usr/bin/uptime'] },
    ] } },
  { capability: 'ssh/forward', service: 'user-ssh-hosts', operation: 'forward-dev-server', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['転送するポートに送られるすべての通信'], purpose: 'サーバーで動く開発用サーバーをこの端末から開くため' },
    'data-categories': ['forwarded-traffic'], endpoint: { transport: 'ssh', host: 'user-selected', action: 'forward-local', 'target-ports': [3000, 5173] } },
  { capability: 'ssh/host-key', service: 'user-ssh-hosts', operation: 'fetch-host-key', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['この端末の IP アドレス', 'SSH のクライアントの版と鍵交換のデータ'], purpose: '登録したサーバーのホスト鍵を確かめるため' },
    'data-categories': ['client-address', 'ssh-key-exchange'], endpoint: { transport: 'ssh', host: 'user-selected', action: 'host-key-fetch', 'timeout-ms': 10000 } },
  // JUN-1597: SFTP listing (S7), upload (S9), download (S10) and remote agent launch (S11).
  { capability: 'ssh/sftp-list', service: 'user-ssh-hosts', operation: 'list-folder', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['一覧を取得するフォルダのパス', 'ファイルの名前と大きさ'], purpose: '登録したサーバーのファイルを選ぶため' },
    'data-categories': ['remote-path', 'file-names'], endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-list', 'max-entries': 1000, 'timeout-ms': 30000 } },
  { capability: 'ssh/sftp-upload', service: 'user-ssh-hosts', operation: 'upload-files', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['送るファイルの中身', 'ファイルの名前'], purpose: '登録したサーバーにファイルを置くため' },
    'data-categories': ['file-contents', 'file-names'],
    endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-upload', 'max-files': 16, 'max-total-bytes': 104857600, 'timeout-ms': 600000 } },
  { capability: 'ssh/sftp-download', service: 'user-ssh-hosts', operation: 'download-files', consent: 'each-operation',
    disclosure: { ...OWN_SERVER, data: ['受け取るファイルの名前', '受け取るファイルの中身'], purpose: '登録したサーバーのファイルをワークツリーに置くため' },
    'data-categories': ['file-names', 'file-contents'],
    endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-download', 'max-files': 16, 'max-total-bytes': 104857600, 'timeout-ms': 600000 } },
  { capability: 'ssh/agent', service: 'user-ssh-hosts', operation: 'launch-agent', consent: 'each-operation',
    disclosure: { recipient: 'Anthropic（エージェントの推論サービス）', country: 'US', countryStatus: 'confirmed', 'country-name': 'アメリカ合衆国',
      'foreign-info-url': 'https://example.com/foreign-transfer/us',
      data: ['エージェントへの指示（プロンプト）', 'エージェントが読んだコード', 'コマンドの出力', '入力した文字と、画面に表示される内容'],
      'special-care': false, purpose: '登録したサーバーでエージェントに作業させるため', frequency: 'one-time' },
    'data-categories': ['prompts', 'source-code', 'command-output', 'terminal-input', 'terminal-output', 'ssh-auth-signature'],
    endpoint: { transport: 'ssh', host: 'user-selected', action: 'agent-launch', agents: [
      { id: 'claude-code', argv: ['claude'], cwd: ':repo', 'arg-params': { repo: { charset: 'lower-alnum-dash', 'min-length': 1, 'max-length': 64 } } },
      { id: 'claude-code-home', argv: ['claude'] },
    ] } },
];
export const DESCRIPTOR = Object.freeze({ schema: 'kotoba.app.client-runtime.v1', target: 'desktop-tauri', profile: 'trusted-page-v1', entry: 'index.html',
  'local-state': { adapter: 'indexeddb', schema: 'syachi', version: 1 }, operations: OPS });
export const CAPABILITIES = Object.freeze(['ssh/session', 'ssh/exec', 'ssh/forward', 'ssh/host-key', 'ssh/sftp-list', 'ssh/sftp-upload', 'ssh/sftp-download', 'ssh/agent']);
// Synthetic SHA-256 values (of the strings "a" and "b"), not real files.
const SHA_A = 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb';
const SHA_B = '3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d';

const HOSTS = {
  build: { id: 'build-box', label: 'ビルド用マシン', 'host-name': '10.20.0.5', port: 22, user: 'dev', 'host-keys': [{ type: 'ssh-ed25519', sha256: FP1 }], 'pin-source': 'fetched-compared', 'added-by': 'person' },
  cloud: { id: 'cloud-vm', label: 'cloud vm', 'host-name': 'vm.example.net', port: 2222, user: 'ubuntu', 'host-keys': [{ type: 'ecdsa-sha2-nistp256', sha256: FP2 }], 'pin-source': 'copied-known-hosts', 'added-by': 'person' },
  fresh: { id: 'new-host', label: 'new host', 'host-name': 'pi.local', port: 22, user: 'pi', 'host-keys': [], 'pin-source': 'none', 'added-by': 'person' },
};
const sel = (op) => ({ capability: op.capability, service: op.service, operation: op.operation });
const UI = { channel: 'ui', label: 'Syachi の画面から' };
const AGENT = { channel: 'cli-agent', label: 'worktree app-main の Claude Code から' };
const PANE = { channel: 'cli-pane', label: 'worktree app-main のペイン 3 で動くプログラムから（あなたかエージェントかは区別できません）' };
const REQUESTS = [
  ['session-ui-dns-host', { 'request-id': 'req-session-0001', selector: sel(OPS[0]), host: HOSTS.cloud, args: {}, requester: UI, 'created-at': 1764900000000 }],
  ['exec-agent-enum-path', { 'request-id': 'req-exec-0001', selector: sel(OPS[1]), host: HOSTS.build, args: { command: 'git-status', params: { repo: '/srv/app' } }, requester: AGENT, 'created-at': 1764900001000 }],
  ['exec-pane-charset', { 'request-id': 'req-exec-0002', selector: sel(OPS[1]), host: HOSTS.build, args: { command: 'git-log', params: { count: '20' } }, requester: PANE, 'created-at': 1764900002000 }],
  ['exec-ui-no-params', { 'request-id': 'req-exec-0003', selector: sel(OPS[1]), host: HOSTS.cloud, args: { command: 'uptime' }, requester: UI, 'created-at': 1764900003000 }],
  ['forward-pane', { 'request-id': 'req-forward-0001', selector: sel(OPS[2]), host: HOSTS.build, args: { 'target-port': 5173, 'local-port': 41234 }, requester: PANE, 'created-at': 1764900004000 }],
  ['host-key-fetch-ui', { 'request-id': 'req-hostkey-0001', selector: sel(OPS[3]), host: HOSTS.fresh, args: {}, requester: UI, 'created-at': 1764900005000 }],
  ['sftp-list-agent', { 'request-id': 'req-sftp-list-0001', selector: sel(OPS[4]), host: HOSTS.build, args: { path: '/srv/app/logs' }, requester: AGENT, 'created-at': 1764900006000 }],
  ['sftp-list-ui-relative-path', { 'request-id': 'req-sftp-list-0002', selector: sel(OPS[4]), host: HOSTS.cloud, args: { path: 'work tree/資料' }, requester: UI, 'created-at': 1764900007000 }],
  ['sftp-upload-pane', { 'request-id': 'req-sftp-put-0001', selector: sel(OPS[5]), host: HOSTS.build, requester: PANE, 'created-at': 1764900008000,
    args: { 'remote-directory': '/srv/app/incoming', files: [{ name: 'notes.md', size: 1, sha256: SHA_A }, { name: 'build 2026.tar.gz', size: 3145728, sha256: SHA_B }] } }],
  ['sftp-download-ui', { 'request-id': 'req-sftp-get-0001', selector: sel(OPS[6]), host: HOSTS.build, requester: UI, 'created-at': 1764900009000,
    args: { 'remote-directory': '/srv/app/logs', names: ['build.log', 'report 2026.pdf'], 'expected-total-bytes': 2097152, 'listing-request-id': 'req-sftp-list-0001',
      destination: { worktree: 'wt-app-main', label: 'app-main' } } }],
  ['agent-launch-ui-cwd', { 'request-id': 'req-agent-0001', selector: sel(OPS[7]), host: HOSTS.build, args: { agent: 'claude-code', params: { repo: 'app' } }, requester: UI, 'created-at': 1764900010000 }],
  ['agent-launch-agent-home', { 'request-id': 'req-agent-0002', selector: sel(OPS[7]), host: HOSTS.cloud, args: { agent: 'claude-code-home' }, requester: AGENT, 'created-at': 1764900011000 }],
];
const base = Object.fromEntries(REQUESTS);
const REFUSALS = [
  ['undeclared-command', { ...base['exec-agent-enum-path'], args: { command: 'rm-rf', params: {} } }, 'undeclared-command'],
  ['param-not-in-enum', { ...base['exec-agent-enum-path'], args: { command: 'git-status', params: { repo: '/etc' } } }, 'invalid-args'],
  ['param-charset', { ...base['exec-pane-charset'], args: { command: 'git-log', params: { count: '1;id' } } }, 'invalid-args'],
  ['param-too-long', { ...base['exec-pane-charset'], args: { command: 'git-log', params: { count: '1000' } } }, 'invalid-args'],
  ['extra-param', { ...base['exec-pane-charset'], args: { command: 'git-log', params: { count: '2', extra: 'x' } } }, 'invalid-args'],
  ['forward-undeclared-port', { ...base['forward-pane'], args: { 'target-port': 22, 'local-port': 41234 } }, 'invalid-args'],
  ['forward-privileged-local-port', { ...base['forward-pane'], args: { 'target-port': 5173, 'local-port': 80 } }, 'invalid-args'],
  ['unpinned-host', { ...base['session-ui-dns-host'], host: HOSTS.fresh }, 'ssh-host-key-unpinned'],
  ['fetch-for-pinned-host', { ...base['host-key-fetch-ui'], host: HOSTS.build }, 'ssh-host-already-pinned'],
  ['host-not-added-by-person', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, 'added-by': 'agent' } }, 'ssh-host-not-added-by-person'],
  ['host-name-option', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, 'host-name': '-oProxyCommand=x' } }, 'invalid-ssh-host-name'],
  ['host-name-unspecified', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, 'host-name': '0.0.0.0' } }, 'invalid-ssh-host-name'],
  ...['0', '127.1', '10.1', '0177.0.0.1', '2130706433', '0x7f000001', '1e100', 'host.123'].map((name) =>
    [`host-name-numeric-${name}`, { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, 'host-name': name } }, 'invalid-ssh-host-name']),
  ['label-lone-surrogate', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, label: 'a\ud800b' } }, 'invalid-ssh-host-label'],
  ['user-option', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, user: '-l' } }, 'invalid-ssh-user'],
  ['bad-fingerprint', { ...base['session-ui-dns-host'], host: { ...HOSTS.cloud, 'host-keys': [{ type: 'ssh-ed25519', sha256: 'MD5:00' }] } }, 'invalid-ssh-host-keys'],
  ['requester-human', { ...base['session-ui-dns-host'], requester: { channel: 'human', label: 'me' } }, 'invalid-requester'],
  ['requester-label-bidi', { ...base['session-ui-dns-host'], requester: { channel: 'cli-agent', label: 'agent‮' } }, 'invalid-requester'],
  ['request-id-short', { ...base['session-ui-dns-host'], 'request-id': 'r1' }, 'invalid-request-id'],
  ['selector-mismatch', { ...base['session-ui-dns-host'], selector: sel(OPS[1]) }, 'selector-mismatch', sel(OPS[0])],
  ['session-with-args', { ...base['session-ui-dns-host'], args: { command: 'x' } }, 'invalid-args'],
  // JUN-1597
  ...([['dotdot', '/srv/../etc'], ['glob', '/srv/*'], ['option', '-la'], ['newline', '/srv/a\nb'], ['quote', '/srv/"a"'], ['bidi', '/srv/a\u202eb'], ['empty', '']] as const)
    .map(([what, path]) => [`sftp-list-path-${what}`, { ...base['sftp-list-agent'], args: { path } }, 'invalid-sftp-path']),
  ['sftp-list-two-paths', { ...base['sftp-list-agent'], args: { path: '/srv/app', paths: ['/etc'] } }, 'invalid-sftp-path'],
  ...([['slash', 'a/b'], ['dotdot', '..'], ['dot', '.'], ['nul', 'a\u0000b'], ['escape', 'a\u001b[2Jb'], ['c1', 'a\u0085b'], ['glob', 'a*'], ['option', '-rf'], ['backslash', 'a\\b'], ['too-long', 'あ'.repeat(86)]] as const)
    .map(([what, name]) => [`sftp-upload-name-${what}`, { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name, size: 1, sha256: SHA_A }] } }, 'invalid-sftp-name']),
  ['sftp-upload-bad-sha256', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name: 'a', size: 1, sha256: SHA_A.toUpperCase() }] } }, 'invalid-sftp-manifest'],
  ['sftp-upload-negative-size', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name: 'a', size: -1, sha256: SHA_A }] } }, 'invalid-sftp-manifest'],
  ['sftp-upload-local-path-in-manifest', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name: 'a', size: 1, sha256: SHA_A, path: '/Users/me/.ssh/id_ed25519' }] } }, 'invalid-sftp-manifest'],
  ['sftp-upload-duplicate-name', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name: 'a', size: 1, sha256: SHA_A }, { name: 'a', size: 1, sha256: SHA_B }] } }, 'duplicate-sftp-name'],
  ['sftp-upload-over-total', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [{ name: 'a', size: 104857600, sha256: SHA_A }, { name: 'b', size: 1, sha256: SHA_B }] } }, 'sftp-over-size-limit'],
  ['sftp-upload-too-many-files', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: Array.from({ length: 17 }, (_, i) => ({ name: `f${i}`, size: 1, sha256: SHA_A })) } }, 'sftp-too-many-files'],
  ['sftp-upload-no-files', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, files: [] } }, 'sftp-too-many-files'],
  ['sftp-upload-bad-destination', { ...base['sftp-upload-pane'], args: { ...base['sftp-upload-pane'].args, 'remote-directory': '/srv/app/../../etc' } }, 'invalid-sftp-path'],
  ['sftp-download-raw-local-path', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, destination: { path: '/Users/me/Desktop' } } }, 'invalid-sftp-destination'],
  ['sftp-download-worktree-id-path', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, destination: { worktree: '../other', label: 'other' } } }, 'invalid-sftp-destination'],
  ['sftp-download-over-cap', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, 'expected-total-bytes': 104857601 } }, 'sftp-over-size-limit'],
  ['sftp-download-no-size', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, 'expected-total-bytes': 0 } }, 'sftp-over-size-limit'],
  ['sftp-download-name-dotdot', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, names: ['build.log', '..'] } }, 'invalid-sftp-name'],
  ['sftp-download-name-slash', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, names: ['../../.zshrc'] } }, 'invalid-sftp-name'],
  ['sftp-download-duplicate-name', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, names: ['a', 'a'] } }, 'duplicate-sftp-name'],
  ['sftp-download-no-listing', { ...base['sftp-download-ui'], args: { ...base['sftp-download-ui'].args, 'listing-request-id': 'x' } }, 'invalid-args'],
  ['agent-undeclared', { ...base['agent-launch-ui-cwd'], args: { agent: 'codex' } }, 'undeclared-agent'],
  ['agent-param-charset', { ...base['agent-launch-ui-cwd'], args: { agent: 'claude-code', params: { repo: 'app;id' } } }, 'invalid-args'],
  ['agent-missing-param', { ...base['agent-launch-ui-cwd'], args: { agent: 'claude-code' } }, 'invalid-args'],
  ['agent-extra-argv', { ...base['agent-launch-agent-home'], args: { agent: 'claude-code-home', params: { prompt: 'rm -rf ~' } } }, 'invalid-args'],
  // A session approval never covers an agent launch: the host resolves the request against the session operation.
  ['agent-request-under-session', base['agent-launch-ui-cwd'], 'selector-mismatch', sel(OPS[0])],
  ['session-request-under-agent', base['session-ui-dns-host'], 'selector-mismatch', sel(OPS[7])],
];
const DESCRIPTOR_REFUSALS = [
  ['browser-target', { target: 'browser' }, null, 'ssh-requires-desktop-target'],
  ['unknown-target', { target: 'desktop-electron' }, null, 'invalid-target'],
  ['declared-host', null, { endpoint: { ...OPS[0].endpoint, host: 'vm.example.net' } }, 'invalid-ssh-host'],
  ['free-text-arg', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'run', argv: ['git', 'log', ':range'] }] } }, 'unbounded-ssh-command'],
  ['unconstrained-arg', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'cat', argv: ['cat', ':file'], 'arg-params': {} }] } }, 'unbounded-ssh-command'],
  ['shell-syntax-literal', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['ls', '$(id)'] }] } }, 'invalid-ssh-command'],
  ['shell-program', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['sh', '-c', ':x'], 'arg-params': { x: { charset: 'lower-alnum-dash', 'min-length': 1, 'max-length': 16 } } }] } }, 'indirect-ssh-program'],
  ['env-by-path', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['/usr/bin/env', 'ls'] }] } }, 'indirect-ssh-program'],
  ['versioned-interpreter', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['python3.12', '-V'] }] } }, 'indirect-ssh-program'],
  ['dot-program', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['.', 'f'] }] } }, 'invalid-ssh-command'],
  ['option-program', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['-oProxyCommand=x'] }] } }, 'invalid-ssh-command'],
  ['program-with-space', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['sh -c'] }] } }, 'invalid-ssh-command'],
  ['enum-option-value', null, { endpoint: { ...OPS[1].endpoint, commands: [{ id: 'x', argv: ['ls', ':o'], 'arg-params': { o: { enum: ['-la'] } } }] } }, 'unbounded-ssh-command'],
  ['exec-output-over-cap', null, { endpoint: { ...OPS[1].endpoint, 'max-response-bytes': 4194305 } }, 'invalid-ssh-response-limit'],
  ['session-scope-lan', null, { scope: 'lan' }, 'ssh-scope-is-per-host'],
  ['session-http-option', null, { 'redirect-origins': ['https://a.example'] }, 'ssh-operation-has-http-options'],
  ['continuous-frequency', null, { disclosure: { ...OWN_SERVER, frequency: 'continuous', withdrawal: '設定 › 許可した送信' } }, 'ssh-frequency-must-be-one-time'],
  ['forward-any-port', null, { endpoint: { ...OPS[2].endpoint, 'target-ports': [] } }, 'invalid-ssh-ports'],
  ['socks-action', null, { endpoint: { transport: 'ssh', host: 'user-selected', action: 'forward-dynamic' } }, 'invalid-ssh-endpoint'],
  // JUN-1597. The fifth element is the declared operation the patch applies to.
  ['sftp-list-entries-over-cap', null, { endpoint: { ...OPS[4].endpoint, 'max-entries': 1001 } }, 'invalid-sftp-limit', 4],
  ['sftp-list-declared-path', null, { endpoint: { ...OPS[4].endpoint, path: '/srv' } }, 'invalid-ssh-endpoint', 4],
  ['sftp-upload-over-transfer-cap', null, { endpoint: { ...OPS[5].endpoint, 'max-total-bytes': 4294967297 } }, 'invalid-sftp-limit', 5],
  ['sftp-upload-too-many-files', null, { endpoint: { ...OPS[5].endpoint, 'max-files': 257 } }, 'invalid-sftp-limit', 5],
  ['sftp-download-timeout-over-cap', null, { endpoint: { ...OPS[6].endpoint, 'timeout-ms': 3600001 } }, 'invalid-ssh-timeout', 6],
  ['sftp-download-continuous', null, { disclosure: { ...OPS[6].disclosure, frequency: 'continuous', withdrawal: '設定 › 許可した送信' } }, 'ssh-frequency-must-be-one-time', 6],
  ['sftp-get-action', null, { endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-get' } }, 'invalid-ssh-endpoint', 6],
  ['agent-shell-program', null, { endpoint: { ...OPS[7].endpoint, agents: [{ id: 'x', argv: ['bash', '-l'] }] } }, 'indirect-ssh-program', 7],
  ['agent-free-text-prompt', null, { endpoint: { ...OPS[7].endpoint, agents: [{ id: 'x', argv: ['claude', '-p', ':prompt'] }] } }, 'unbounded-ssh-command', 7],
  ['agent-cwd-dotdot', null, { endpoint: { ...OPS[7].endpoint, agents: [{ id: 'x', argv: ['claude'], cwd: '../etc' }] } }, 'invalid-ssh-agent', 7],
  ['agent-cwd-shell-syntax', null, { endpoint: { ...OPS[7].endpoint, agents: [{ id: 'x', argv: ['claude'], cwd: '$HOME' }] } }, 'invalid-ssh-agent', 7],
  ['agent-duplicate-id', null, { endpoint: { ...OPS[7].endpoint, agents: [{ id: 'x', argv: ['claude'] }, { id: 'x', argv: ['codex'] }] } }, 'duplicate-ssh-agent', 7],
  ['agent-recipient-unconfirmed', null, { disclosure: { ...OWN_SERVER, data: ['プロンプト'] } }, 'agent-launch-recipient-unconfirmed', 7],
  ['agent-foreign-without-info-url', null, { disclosure: (({ 'foreign-info-url': _, ...rest }) => rest)(OPS[7].disclosure as any) }, 'invalid-disclosure', 7],
];
// JUN-1597: remote names an SFTP listing returns, and names in a transfer manifest.
const SFTP_NAMES: [string, string, string | null][] = [
  ['listing', 'build.log', null], ['listing', 'report 2026.pdf', null], ['listing', '資料.txt', null], ['listing', '-rf', null], ['listing', 'a*b', null], ['listing', '.env', null],
  ['listing', 'a/b', 'invalid-sftp-listing-name'], ['listing', '..', 'invalid-sftp-listing-name'], ['listing', '.', 'invalid-sftp-listing-name'],
  ['listing', 'a\u0000b', 'invalid-sftp-listing-name'], ['listing', 'a\nb', 'invalid-sftp-listing-name'], ['listing', 'a\u001b]8;;x\u0007b', 'invalid-sftp-listing-name'],
  ['listing', 'a\u202eexe.txt', 'invalid-sftp-listing-name'], ['listing', 'a\u200bb', 'invalid-sftp-listing-name'], ['listing', 'a\ud800b', 'invalid-sftp-listing-name'],
  ['listing', '', 'invalid-sftp-listing-name'], ['listing', 'x'.repeat(256), 'invalid-sftp-listing-name'], ['listing', 'x'.repeat(255), null],
  ['transfer', 'build.log', null], ['transfer', '.env', null], ['transfer', '-rf', 'invalid-sftp-name'], ['transfer', 'a*b', 'invalid-sftp-name'],
  ['transfer', 'a"b', 'invalid-sftp-name'], ['transfer', "a'b", 'invalid-sftp-name'], ['transfer', 'a[1]', 'invalid-sftp-name'], ['transfer', 'a/b', 'invalid-sftp-name'],
];

export function buildVectors(m: any) {
  const opBySel = new Map(OPS.map((op) => [JSON.stringify([op.capability, op.service, op.operation]), op]));
  const opFor = (request: any) => opBySel.get(JSON.stringify([request.selector.capability, request.selector.service, request.selector.operation]));
  const plans = REQUESTS.map(([name, request]: any) => {
    const plan = m.clientDesktopOperationPlan(opFor(request), request);
    const { json, digest } = m.clientDesktopPlanDigest(plan);
    const card = (locale: string) => { const c = m.clientDesktopConsentCard(plan, { locale, app: { name: 'Syachi' } }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, deny: c.deny, allow: c.allow }; };
    return { name, request, plan: json, 'op-digest': digest, card: { ja: card('ja'), en: card('en') } };
  });
  // `operation` is the declared operation the host resolved; the request is checked against it.
  const refusals = REFUSALS.map(([name, request, error, resolved]: any) => {
    const operation = resolved ?? request.selector;
    let got = null;
    try { m.clientDesktopOperationPlan(opFor({ selector: operation }), request); } catch (e: any) { got = e.code; }
    if (got !== error) throw new Error(`refusal ${name}: expected ${error}, got ${got}`);
    return { name, operation, request, error };
  });
  const descriptorRefusals = DESCRIPTOR_REFUSALS.map(([name, runtimePatch, opPatch, error, baseIndex]: any) => {
    const operation = { ...OPS[baseIndex ?? (opPatch?.endpoint?.action === 'forward-local' || opPatch?.endpoint?.commands ? (opPatch.endpoint.commands ? 1 : 2) : 0)], ...(opPatch ?? {}) };
    const descriptor = { ...DESCRIPTOR, ...(runtimePatch ?? {}), operations: [operation] };
    const problems = m.clientRuntimeProblems(descriptor, CAPABILITIES, []);
    if (!problems.some((p: any) => p.error === error)) throw new Error(`descriptor refusal ${name}: expected ${error}, got ${JSON.stringify(problems)}`);
    return { name, descriptor, error };
  });
  const sftpNames = SFTP_NAMES.map(([use, name, error]) => {
    const got = m.clientSftpRemoteNameProblem(name, { use });
    if (got !== error) throw new Error(`sftp name ${JSON.stringify(name)} (${use}): expected ${error}, got ${got}`);
    return { use, name, error };
  });
  // Ledger sequences. `at` is the host clock (ms) when the call is made.
  const p = Object.fromEntries(plans.map((v: any) => [v.name, v]));
  const expectFor = (v: any) => ({ 'op-digest': v['op-digest'] });
  const approved = (v: any, extra = {}) => ({ 'request-id': v.request['request-id'], decision: 'approved', plan: v.plan, 'op-digest': v['op-digest'], 'local-authentication': JSON.parse(v.plan)['local-authentication'], ...extra });
  const ui = p['session-ui-dns-host']; const agent = p['exec-agent-enum-path']; const fwd = p['forward-pane'];
  const put = p['sftp-upload-pane']; const launch = p['agent-launch-ui-cwd'];
  // The same upload with one file's SHA-256 changed: the digest covers the manifest, so it is another plan.
  const otherManifest = JSON.parse(put.plan); otherManifest.transfer.files[0].sha256 = SHA_B;
  const otherManifestDigest = m.clientDesktopPlanDigest(otherManifest).digest;
  const id = (v: any) => v.request['request-id'];
  const otherDigest = p['exec-ui-no-params']['op-digest'];
  const tampered = JSON.parse(agent.plan); tampered.command.argv[2] = '/etc'; tampered.command.line = tampered.command.line.replace('/srv/app', '/etc');
  const tamperedJson = m.clientDesktopPlanDigest(tampered);
  const sequences = [
    ['ui-approve-consume-once', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), approved(ui)], ['consume', 2000, id(ui), ui['op-digest']], ['consume', 2100, id(ui), ui['op-digest']]]],
    ['deny-sends-nothing', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), { 'request-id': id(ui), decision: 'denied', plan: ui.plan, 'op-digest': ui['op-digest'] }], ['consume', 1100, id(ui), ui['op-digest']]]],
    ['agent-needs-local-authentication', [
      ['open', 0, id(agent), expectFor(agent)], ['decide', 1000, id(agent), approved(agent)], ['consume', 1100, id(agent), agent['op-digest']]]],
    ['agent-local-authentication-failed', [
      ['open', 0, id(agent), expectFor(agent)], ['decide', 1000, id(agent), approved(agent, { 'local-authentication-result': 'failed' })], ['consume', 1100, id(agent), agent['op-digest']]]],
    ['agent-local-authentication-passed', [
      ['open', 0, id(agent), expectFor(agent)], ['decide', 1000, id(agent), approved(agent, { 'local-authentication-result': 'passed' })], ['consume', 1100, id(agent), agent['op-digest']]]],
    ['digest-of-another-plan-at-start-burns-approval', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), approved(ui)], ['consume', 1100, id(ui), otherDigest], ['consume', 1200, id(ui), ui['op-digest']]]],
    ['tampered-plan-in-decision', [
      ['open', 0, id(agent), expectFor(agent)], ['decide', 1000, id(agent), approved(agent, { plan: tamperedJson.json, 'op-digest': agent['op-digest'], 'local-authentication-result': 'passed' })]]],
    ['re-hashed-tampered-plan', [
      ['open', 0, id(agent), expectFor(agent)], ['decide', 1000, id(agent), approved(agent, { plan: tamperedJson.json, 'op-digest': tamperedJson.digest, 'local-authentication-result': 'passed' })]]],
    ['decision-for-another-plan', [
      ['open', 0, id(agent), { 'op-digest': otherDigest }], ['decide', 1000, id(agent), approved(agent, { 'local-authentication-result': 'passed' })]]],
    ['decision-after-pending-expiry', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 120001, id(ui), approved(ui)], ['consume', 120002, id(ui), ui['op-digest']]]],
    ['start-after-approval-expiry', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), approved(ui)], ['consume', 11001, id(ui), ui['op-digest']]]],
    ['second-decision-ignored', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), { 'request-id': id(ui), decision: 'denied' }], ['decide', 1100, id(ui), approved(ui)], ['consume', 1200, id(ui), ui['op-digest']]]],
    ['duplicate-open', [['open', 0, id(ui), expectFor(ui)], ['open', 10, id(ui), expectFor(ui)]]],
    ['unknown-request', [['decide', 0, 'req-unknown-0001', approved(ui)], ['consume', 0, 'req-unknown-0001', ui['op-digest']]]],
    ['upload-approve-consume-once', [
      ['open', 0, id(put), expectFor(put)], ['decide', 1000, id(put), approved(put, { 'local-authentication-result': 'passed' })], ['consume', 1100, id(put), put['op-digest']], ['consume', 1200, id(put), put['op-digest']]]],
    ['upload-manifest-changed-at-start', [
      ['open', 0, id(put), expectFor(put)], ['decide', 1000, id(put), approved(put, { 'local-authentication-result': 'passed' })], ['consume', 1100, id(put), otherManifestDigest], ['consume', 1200, id(put), put['op-digest']]]],
    ['session-approval-does-not-start-agent', [
      ['open', 0, id(ui), expectFor(ui)], ['decide', 1000, id(ui), approved(ui)], ['consume', 1100, id(ui), launch['op-digest']], ['consume', 1200, id(ui), ui['op-digest']]]],
    ['agent-launch-connection-ends', [
      ['open', 0, id(launch), expectFor(launch)], ['decide', 1000, id(launch), approved(launch)], ['consume', 1100, id(launch), launch['op-digest']], ['end', 9000, id(launch), null], ['consume', 9001, id(launch), launch['op-digest']]]],
    ['connection-ends', [
      ['open', 0, id(fwd), expectFor(fwd)], ['decide', 1000, id(fwd), approved(fwd, { 'local-authentication-result': 'passed' })], ['consume', 1100, id(fwd), fwd['op-digest']], ['end', 5000, id(fwd), null], ['consume', 5001, id(fwd), fwd['op-digest']]]],
  ];
  const ledger = sequences.map(([name, steps]: any) => {
    let clock = 0;
    const l = m.createClientDesktopApprovalLedger({ now: () => clock });
    return { name, steps: steps.map(([call, at, rid, arg]: any) => {
      clock = at;
      const result = call === 'end' ? l.end(rid) : l[call](rid, arg);
      const expect = result.ok ? { ok: true, ...(call === 'decide' ? { 'op-digest': result['op-digest'] } : {}), ...(call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(result.plan)).digest } : {}) } : { ok: false, error: result.error };
      return { call, at, 'request-id': rid, ...(arg === null ? {} : { arg }), expect };
    }) };
  });
  return {
    schema: 'kotoba.desktop-host-consent-vectors.v1',
    'plan-schema': m.CLIENT_DESKTOP_PLAN_SCHEMA,
    'digest-rule': 'sha256: + lowercase hex SHA-256 of UTF-8 ("kotoba.desktop-consent.plan.v1" + LF + canonical JSON); canonical JSON sorts object keys by UTF-16 code units, has no whitespace, and escapes strings as JSON.stringify does',
    'exec-rule': 'for exec the host passes plan.command.line to OpenSSH as one argument after the destination and --, never the argv words separately',
    'agent-launch-rule': 'for agent-launch the host passes plan.agent.line the same way, in an interactive pane; a session approval never starts it',
    'sftp-rule': 'sftp-list, sftp-upload and sftp-download run sftp-server only; names an SFTP listing returns are checked with sftp-names (use listing), manifest names with use transfer',
    'ledger-timeouts-ms': { pending: m.CLIENT_DESKTOP_PENDING_MS, start: m.CLIENT_DESKTOP_START_MS },
    note: 'Synthetic data. Fingerprints are not real host keys. Wording is the draft CLIENT_CONSENT_TEXT.',
    descriptor: DESCRIPTOR, capabilities: CAPABILITIES,
    plans, refusals, 'descriptor-refusals': descriptorRefusals, 'sftp-names': sftpNames, ledger,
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
