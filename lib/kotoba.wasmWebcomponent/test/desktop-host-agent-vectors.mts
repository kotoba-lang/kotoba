// JUN-1592: builds the local agent CLI conformance vectors (desktop host-consent profile, `transport: 'native-process'`,
// actions agent-conversation-new, agent-conversation-continue and agent-terminal) from the canonical runtime.
// `node test/desktop-host-agent-vectors.mts --write` regenerates test/vectors/desktop-host-agent-v1.json;
// verify-client-desktop-agent.mts checks that the file and the runtime still agree byte for byte.
// A host adapter in another language (Syachi's Rust host) must reproduce every `plan` and `op-digest`, refuse
// every refusal with the given code, reject every descriptor refusal, and give every ledger step its `expect`.
// The ssh and update vectors (desktop-host-consent-v1.json, desktop-host-update-v1.json) are unchanged by this file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-agent-v1.json', import.meta.url));
const SSH_VECTORS_PATH = fileURLToPath(new URL('./vectors/desktop-host-consent-v1.json', import.meta.url));

// Synthetic values only. The foreign-information URL is a placeholder, as in the ssh vectors; the provider
// countries and wording are drafts for Legal, not confirmed against any provider's contract.
const US = Object.freeze({ country: 'US', countryStatus: 'confirmed', 'country-name': 'アメリカ合衆国', 'foreign-info-url': 'https://example.com/foreign-transfer/us' });
const AGENT_DATA = ['エージェントへの指示（プロンプト）', '作業フォルダでエージェントが読んだファイルやコード', 'エージェントの返事とコマンドの出力'];
const CATEGORIES = ['prompts', 'files-read', 'agent-output'];
const LIMITS = { 'max-prompt-bytes': 65536, 'max-output-bytes': 4194304, 'timeout-ms': 600000 };
const CLAUDE_NEW = { capability: 'agent/conversation-new', service: 'anthropic-claude-code', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Anthropic（Claude Code の推論サービス）', ...US, data: AGENT_DATA, 'special-care': false,
    purpose: 'この端末のフォルダでエージェントと新しい会話を始めるため', frequency: 'one-time' },
  'data-categories': CATEGORIES,
  endpoint: { transport: 'native-process', action: 'agent-conversation-new', agents: [
    { id: 'claude-code', argv: ['claude', '-p', '--output-format', 'stream-json', '--verbose'], 'prompt-input': 'stdin' },
    { id: 'claude-code-sonnet', argv: ['claude', '-p', '--model', 'sonnet', '--output-format', 'stream-json', '--verbose'], 'prompt-input': 'stdin' },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const CODEX_NEW = { capability: 'agent/conversation-new', service: 'openai-codex', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: 'OpenAI（Codex の推論サービス）', ...US, data: AGENT_DATA, 'special-care': false,
    purpose: 'この端末のフォルダでエージェントと新しい会話を始めるため', frequency: 'one-time' },
  'data-categories': CATEGORIES,
  endpoint: { transport: 'native-process', action: 'agent-conversation-new', agents: [
    { id: 'codex', argv: ['codex', 'exec', '--json', '-'], 'prompt-input': 'stdin' },
  ], 'cwd-kinds': ['worktree'], ...LIMITS } };
// A provider in Japan: the card has no foreign-transfer line.
const JP_NEW = { capability: 'agent/conversation-new', service: 'example-jp-inference', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: '株式会社サンプル推論（推論サービス）', country: 'JP', data: AGENT_DATA, 'special-care': false,
    purpose: 'この端末のフォルダでエージェントと新しい会話を始めるため', frequency: 'one-time' },
  'data-categories': [...CATEGORIES, 'client-address'],
  endpoint: { transport: 'native-process', action: 'agent-conversation-new', agents: [
    { id: 'sample-agent', argv: ['/opt/sample/bin/sample-agent', '--print'], 'prompt-input': 'stdin' },
  ], 'cwd-kinds': ['folder'], ...LIMITS } };
const CLAUDE_CONTINUE = { capability: 'agent/conversation-continue', service: 'anthropic-claude-code', operation: 'continue-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Anthropic（Claude Code の推論サービス）', ...US, data: [...AGENT_DATA, 'これまでの会話のやりとり'], 'special-care': false,
    purpose: '保存した会話をエージェントと続けるため', frequency: 'one-time' },
  'data-categories': [...CATEGORIES, 'conversation-history'],
  endpoint: { transport: 'native-process', action: 'agent-conversation-continue', agents: [
    { id: 'claude-code', argv: ['claude', '-p', '--resume', ':conversation', '--output-format', 'stream-json', '--verbose'], 'prompt-input': 'stdin' },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const CLAUDE_TERMINAL = { capability: 'agent/terminal', service: 'anthropic-claude-code', operation: 'open-terminal', consent: 'each-operation',
  disclosure: { recipient: 'Anthropic（Claude Code の推論サービス）', ...US, data: [...AGENT_DATA, 'ペインに入力した文字'], 'special-care': false,
    purpose: 'ワークツリーのペインでエージェントに作業させるため', frequency: 'one-time' },
  'data-categories': [...CATEGORIES, 'terminal-input'],
  endpoint: { transport: 'native-process', action: 'agent-terminal', agents: [{ id: 'claude-code', argv: ['claude'] }], 'cwd-kinds': ['worktree'] } };
const OPS = [CLAUDE_NEW, CODEX_NEW, JP_NEW, CLAUDE_CONTINUE, CLAUDE_TERMINAL];
export const DESCRIPTOR = Object.freeze({ schema: 'kotoba.app.client-runtime.v1', target: 'desktop-tauri', profile: 'trusted-page-v1', entry: 'index.html',
  'local-state': { adapter: 'indexeddb', schema: 'example', version: 1 }, operations: OPS });
export const CAPABILITIES = Object.freeze(['agent/conversation-new', 'agent/conversation-continue', 'agent/terminal']);
// JUN-1608: agents that read the prompt from a file the host writes (`prompt-input: 'file'`, placeholder
// `:prompt-file`). They live in their own descriptor so the descriptor above, and every vector built from it, keeps
// its bytes. The program is synthetic; one operation declares a file agent and a stdin agent of the same provider, so
// the only difference between their plans is how the prompt is passed.
const FILE_NEW = { capability: 'agent/conversation-new', service: 'example-file-agent', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Example Inference（推論サービス）', ...US, data: AGENT_DATA, 'special-care': false,
    purpose: 'この端末のフォルダでエージェントと新しい会話を始めるため', frequency: 'one-time' },
  'data-categories': CATEGORIES,
  endpoint: { transport: 'native-process', action: 'agent-conversation-new', agents: [
    { id: 'file-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' },
    { id: 'stdin-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json', '-'], 'prompt-input': 'stdin' },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const FILE_CONTINUE = { capability: 'agent/conversation-continue', service: 'example-file-agent', operation: 'continue-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Example Inference（推論サービス）', ...US, data: [...AGENT_DATA, 'これまでの会話のやりとり'], 'special-care': false,
    purpose: '保存した会話をエージェントと続けるため', frequency: 'one-time' },
  'data-categories': [...CATEGORIES, 'conversation-history'],
  endpoint: { transport: 'native-process', action: 'agent-conversation-continue', agents: [
    { id: 'file-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json', '--session-id', ':conversation', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const FILE_OPS = [FILE_NEW, FILE_CONTINUE];
export const PROMPT_FILE_DESCRIPTOR = Object.freeze({ ...DESCRIPTOR, operations: FILE_OPS });
export const PROMPT_FILE_CAPABILITIES = Object.freeze(['agent/conversation-new', 'agent/conversation-continue']);
// JUN-1627: an agent whose host mints the new conversation's id (`new-conversation-id: 'host-uuid'`, `:conversation`
// in a new template) and an agent that reads its prompt as one JSON line on stdin (`prompt-input: 'stdin-json-line'`).
// Their own descriptor, so every vector above keeps its bytes. The programs are synthetic.
const ENVELOPE = { event: 'user', message: { role: 'user', content: ':prompt' } };
const LINE_ARGV = ['/opt/example/bin/line-agent', '--input-format', 'stream-json', '--output-format', 'stream-json', '-p='];
const HOST_ID_NEW = { capability: 'agent/conversation-new', service: 'example-session-agent', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Example Inference（推論サービス）', ...US, data: AGENT_DATA, 'special-care': false,
    purpose: 'この端末のフォルダでエージェントと新しい会話を始めるため', frequency: 'one-time' },
  'data-categories': CATEGORIES,
  endpoint: { transport: 'native-process', action: 'agent-conversation-new', agents: [
    { id: 'session-agent', argv: ['/opt/example/bin/session-agent', 'exec', '--session-id', ':conversation', '--prompt-file', ':prompt-file'], 'prompt-input': 'file', 'new-conversation-id': 'host-uuid' },
    { id: 'line-agent', argv: LINE_ARGV, 'prompt-input': 'stdin-json-line', 'stdin-envelope': ENVELOPE },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const LINE_CONTINUE = { capability: 'agent/conversation-continue', service: 'example-session-agent', operation: 'continue-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Example Inference（推論サービス）', ...US, data: [...AGENT_DATA, 'これまでの会話のやりとり'], 'special-care': false,
    purpose: '保存した会話をエージェントと続けるため', frequency: 'one-time' },
  'data-categories': [...CATEGORIES, 'conversation-history'],
  endpoint: { transport: 'native-process', action: 'agent-conversation-continue', agents: [
    { id: 'line-agent', argv: [...LINE_ARGV, '--conversation', ':conversation'], 'prompt-input': 'stdin-json-line', 'stdin-envelope': ENVELOPE },
  ], 'cwd-kinds': ['worktree', 'folder'], ...LIMITS } };
const HOST_ID_OPS = [HOST_ID_NEW, LINE_CONTINUE];
export const HOST_ID_DESCRIPTOR = Object.freeze({ ...DESCRIPTOR, operations: HOST_ID_OPS });
export const HOST_ID_CAPABILITIES = Object.freeze(['agent/conversation-new', 'agent/conversation-continue']);
const NEW_ID = { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', label: 'Example の新しい会話' };

const sel = (op: any) => ({ capability: op.capability, service: op.service, operation: op.operation });
const UI = { channel: 'ui', label: '新規 Claude Code チャットのメニュー' };
const AGENT = { channel: 'cli-agent', label: 'worktree app-main の Claude Code から' };
const PANE = { channel: 'cli-pane', label: 'ペイン 3 で動くプログラムから（あなたかエージェントかは区別できません）' };
const WT_MAIN = { kind: 'worktree', id: 'wt-app-main', label: 'app-main' };
const WT_DOCS = { kind: 'worktree', id: 'wt-app-docs', label: 'app-docs' };
const HOME = { kind: 'folder', id: 'home', label: 'ホーム' };
const PROMPT = 'README を読んで、テストの実行方法を教えてください。';
const LONG_PROMPT = 'このリポジトリのテストが失敗する理由を調べてください。\n\n1. まず `npm test` の出力を読む\n2. 失敗しているテストのファイルを開く\n3. 直し方を提案する（まだ書き換えない）\n\tタブと改行もそのまま送ります。';
const CONVERSATION = { id: '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', label: 'テストの直し方' };
const REQUESTS: any[] = [
  ['new-ui-worktree', { 'request-id': 'req-agent-new-0001', selector: sel(CLAUDE_NEW), args: { agent: 'claude-code', cwd: WT_MAIN, prompt: PROMPT }, requester: UI, 'created-at': 1764900200000 }],
  ['new-ui-home-folder-long-prompt', { 'request-id': 'req-agent-new-0002', selector: sel(CLAUDE_NEW), args: { agent: 'claude-code', cwd: HOME, prompt: LONG_PROMPT }, requester: UI, 'created-at': 1764900201000 }],
  ['new-agent-codex', { 'request-id': 'req-agent-new-0003', selector: sel(CODEX_NEW), args: { agent: 'codex', cwd: WT_MAIN, prompt: PROMPT }, requester: AGENT, 'created-at': 1764900202000 }],
  ['new-pane-jp-provider', { 'request-id': 'req-agent-new-0004', selector: sel(JP_NEW), args: { agent: 'sample-agent', cwd: HOME, prompt: PROMPT }, requester: PANE, 'created-at': 1764900203000 }],
  // Same request as new-ui-worktree but another worktree, then another agent: different plans, different digests.
  ['new-ui-other-worktree', { 'request-id': 'req-agent-new-0005', selector: sel(CLAUDE_NEW), args: { agent: 'claude-code', cwd: WT_DOCS, prompt: PROMPT }, requester: UI, 'created-at': 1764900204000 }],
  ['new-ui-other-agent', { 'request-id': 'req-agent-new-0006', selector: sel(CLAUDE_NEW), args: { agent: 'claude-code-sonnet', cwd: WT_MAIN, prompt: PROMPT }, requester: UI, 'created-at': 1764900205000 }],
  ['continue-ui', { 'request-id': 'req-agent-cont-0001', selector: sel(CLAUDE_CONTINUE), args: { agent: 'claude-code', cwd: WT_MAIN, conversation: CONVERSATION, prompt: 'では、その直し方で書き換えてください。' }, requester: UI, 'created-at': 1764900210000 }],
  ['continue-agent', { 'request-id': 'req-agent-cont-0002', selector: sel(CLAUDE_CONTINUE), args: { agent: 'claude-code', cwd: HOME, conversation: CONVERSATION, prompt: PROMPT }, requester: AGENT, 'created-at': 1764900211000 }],
  ['terminal-ui', { 'request-id': 'req-agent-term-0001', selector: sel(CLAUDE_TERMINAL), args: { agent: 'claude-code', cwd: WT_MAIN }, requester: UI, 'created-at': 1764900220000 }],
  // JUN-1608: prompt-file agents. The request is the same shape; the plan adds prompt-bytes and prompt-sha256.
  ['file-new-ui', { 'request-id': 'req-agent-file-0001', selector: sel(FILE_NEW), args: { agent: 'file-agent', cwd: WT_MAIN, prompt: PROMPT }, requester: UI, 'created-at': 1764900230000 }],
  ['file-new-agent-home-long-prompt', { 'request-id': 'req-agent-file-0002', selector: sel(FILE_NEW), args: { agent: 'file-agent', cwd: HOME, prompt: LONG_PROMPT }, requester: AGENT, 'created-at': 1764900231000 }],
  // Same as file-new-ui with another prompt, then with the stdin agent: different plans, different digests.
  ['file-new-ui-other-prompt', { 'request-id': 'req-agent-file-0003', selector: sel(FILE_NEW), args: { agent: 'file-agent', cwd: WT_MAIN, prompt: 'テストを実行してください。' }, requester: UI, 'created-at': 1764900232000 }],
  ['file-op-stdin-agent', { 'request-id': 'req-agent-file-0004', selector: sel(FILE_NEW), args: { agent: 'stdin-agent', cwd: WT_MAIN, prompt: PROMPT }, requester: UI, 'created-at': 1764900233000 }],
  ['file-continue-ui', { 'request-id': 'req-agent-file-0005', selector: sel(FILE_CONTINUE), args: { agent: 'file-agent', cwd: WT_MAIN, conversation: CONVERSATION, prompt: 'では、その直し方で書き換えてください。' }, requester: UI, 'created-at': 1764900234000 }],
];
// JUN-1627. Appended, so the earlier plan vectors keep their order and bytes.
REQUESTS.push(
  ['host-id-new-ui', { 'request-id': 'req-agent-hostid-0001', selector: sel(HOST_ID_NEW), args: { agent: 'session-agent', cwd: WT_MAIN, conversation: NEW_ID, prompt: PROMPT }, requester: UI, 'created-at': 1764900240000 }],
  ['host-id-new-ui-other-id', { 'request-id': 'req-agent-hostid-0002', selector: sel(HOST_ID_NEW), args: { agent: 'session-agent', cwd: WT_MAIN, conversation: { ...NEW_ID, id: '0b4f2c6e-9d1a-4e3b-8c5d-7f6a5b4c3d2e' }, prompt: PROMPT }, requester: UI, 'created-at': 1764900241000 }],
  ['line-new-ui', { 'request-id': 'req-agent-line-0001', selector: sel(HOST_ID_NEW), args: { agent: 'line-agent', cwd: WT_MAIN, prompt: LONG_PROMPT }, requester: UI, 'created-at': 1764900242000 }],
  ['line-continue-agent', { 'request-id': 'req-agent-line-0002', selector: sel(LINE_CONTINUE), args: { agent: 'line-agent', cwd: HOME, conversation: CONVERSATION, prompt: 'では、その直し方で書き換えてください。"引用" と \\ も含みます。' }, requester: AGENT, 'created-at': 1764900243000 }],
);
const base: any = Object.fromEntries(REQUESTS);
const newWith = (args: any) => ({ ...base['new-ui-worktree'], args: { ...base['new-ui-worktree'].args, ...args } });
const contWith = (args: any) => ({ ...base['continue-ui'], args: { ...base['continue-ui'].args, ...args } });
const { prompt: _p, ...newNoPrompt } = base['new-ui-worktree'].args;
const { conversation: _c, ...contNoConversation } = base['continue-ui'].args;
const fileWith = (args: any) => ({ ...base['file-new-ui'], args: { ...base['file-new-ui'].args, ...args } });
const { prompt: _fp, ...fileNoPrompt } = base['file-new-ui'].args;
const { conversation: _fc, ...fileContNoConversation } = base['file-continue-ui'].args;
// [name, request, error, operation?]: the operation is the declared one for the selector unless given.
const hostIdWith = (args: any) => ({ ...base['host-id-new-ui'], args: { ...base['host-id-new-ui'].args, ...args } });
const { conversation: _hc, ...hostIdNoConversation } = base['host-id-new-ui'].args;
const REFUSALS: any[] = [
  ['undeclared-agent', newWith({ agent: 'codex' }), 'undeclared-agent'],
  ['agent-is-a-path', newWith({ agent: '/usr/local/bin/claude' }), 'undeclared-agent'],
  ['caller-argv', newWith({ argv: ['claude', '--dangerously-skip-permissions'] }), 'invalid-args'],
  ['caller-flags', newWith({ flags: ['--model', 'opus'] }), 'invalid-args'],
  ['caller-environment', newWith({ env: { ANTHROPIC_BASE_URL: 'https://example.net' } }), 'invalid-args'],
  ['new-without-prompt', { ...base['new-ui-worktree'], args: newNoPrompt }, 'invalid-args'],
  ['new-with-conversation', newWith({ conversation: CONVERSATION }), 'invalid-args'],
  ['cwd-raw-path', newWith({ cwd: { kind: 'worktree', id: '/Users/someone/src/app', label: 'app' } }), 'invalid-agent-cwd'],
  ['cwd-string', newWith({ cwd: '/Users/someone/src/app' }), 'invalid-agent-cwd'],
  ['cwd-home-tilde', newWith({ cwd: { kind: 'folder', id: '~', label: 'home' } }), 'invalid-agent-cwd'],
  ['cwd-unknown-kind', newWith({ cwd: { kind: 'path', id: 'home', label: 'home' } }), 'invalid-agent-cwd'],
  ['cwd-extra-key', newWith({ cwd: { ...WT_MAIN, path: '/tmp' } }), 'invalid-agent-cwd'],
  ['cwd-label-bidi', newWith({ cwd: { ...WT_MAIN, label: 'app\u202emain' } }), 'invalid-agent-cwd'],
  ['cwd-kind-not-declared', { ...base['new-agent-codex'], args: { ...base['new-agent-codex'].args, cwd: HOME } }, 'agent-cwd-not-declared'],
  ['prompt-empty', newWith({ prompt: '' }), 'invalid-agent-prompt'],
  ['prompt-blank', newWith({ prompt: ' \n\t ' }), 'invalid-agent-prompt'],
  ['prompt-not-text', newWith({ prompt: ['a'] }), 'invalid-agent-prompt'],
  ['prompt-nul', newWith({ prompt: 'a\u0000b' }), 'invalid-agent-prompt'],
  ['prompt-escape-sequence', newWith({ prompt: 'a\u001b[2Jb' }), 'invalid-agent-prompt'],
  ['prompt-bidi-override', newWith({ prompt: 'rm \u202e-rf' }), 'invalid-agent-prompt'],
  ['prompt-zero-width', newWith({ prompt: 'a\u200bb' }), 'invalid-agent-prompt'],
  ['prompt-lone-surrogate', newWith({ prompt: 'a\ud800b' }), 'invalid-agent-prompt'],
  ['prompt-over-limit', newWith({ prompt: 'あ'.repeat(21846) }), 'agent-prompt-too-long'],
  ['continue-without-conversation', { ...base['continue-ui'], args: contNoConversation }, 'invalid-args'],
  ['conversation-id-option', contWith({ conversation: { id: '-rf', label: 'x' } }), 'invalid-agent-conversation'],
  ['conversation-id-path', contWith({ conversation: { id: '../../etc/passwd', label: 'x' } }), 'invalid-agent-conversation'],
  ['conversation-id-space', contWith({ conversation: { id: 'a b', label: 'x' } }), 'invalid-agent-conversation'],
  ['conversation-id-only', contWith({ conversation: CONVERSATION.id }), 'invalid-agent-conversation'],
  ['terminal-with-prompt', { ...base['terminal-ui'], args: { ...base['terminal-ui'].args, prompt: PROMPT } }, 'invalid-args'],
  ['requester-human', { ...base['new-ui-worktree'], requester: { channel: 'human', label: 'me' } }, 'invalid-requester'],
  ['requester-label-bidi', { ...base['new-ui-worktree'], requester: { channel: 'cli-agent', label: 'agent\u202e' } }, 'invalid-requester'],
  ['request-id-short', { ...base['new-ui-worktree'], 'request-id': 'r1' }, 'invalid-request-id'],
  ['request-with-host', { ...base['new-ui-worktree'], host: {} }, 'invalid-request'],
  // A request for a new conversation resolved against the continue operation (or the reverse) is refused.
  ['new-request-under-continue', base['new-ui-worktree'], 'selector-mismatch', CLAUDE_CONTINUE],
  ['continue-request-under-new', base['continue-ui'], 'selector-mismatch', CLAUDE_NEW],
  ['terminal-request-under-new', base['terminal-ui'], 'selector-mismatch', CLAUDE_NEW],
  // JUN-1608: a prompt-file request takes no path, file name or file content from a caller: only the prompt.
  ['file-caller-path', fileWith({ 'prompt-file': '/tmp/prompt.txt' }), 'invalid-args'],
  ['file-caller-argv', fileWith({ argv: ['/opt/example/bin/example-agent', 'exec', '--prompt-file', '/etc/passwd'] }), 'invalid-args'],
  ['file-without-prompt', { ...base['file-new-ui'], args: fileNoPrompt }, 'invalid-args'],
  ['file-prompt-blank', fileWith({ prompt: ' \n ' }), 'invalid-agent-prompt'],
  ['file-prompt-nul', fileWith({ prompt: 'a\u0000b' }), 'invalid-agent-prompt'],
  ['file-prompt-over-limit', fileWith({ prompt: 'あ'.repeat(21846) }), 'agent-prompt-too-long'],
  ['file-agent-from-other-provider', fileWith({ agent: 'claude-code' }), 'undeclared-agent'],
  ['file-continue-without-conversation', { ...base['file-continue-ui'], args: fileContNoConversation }, 'invalid-args'],
  ['file-new-request-under-file-continue', base['file-new-ui'], 'selector-mismatch', FILE_CONTINUE],
];
// JUN-1627: a host-minted id is a lowercase UUID v4 the request names; only such an agent takes one in a new request.
REFUSALS.push(
  ['host-id-without-conversation', { ...base['host-id-new-ui'], args: hostIdNoConversation }, 'invalid-args'],
  ['host-id-not-a-uuid', hostIdWith({ conversation: { ...NEW_ID, id: 'saved-conversation-1' } }), 'invalid-agent-conversation'],
  ['host-id-uppercase-uuid', hostIdWith({ conversation: { ...NEW_ID, id: '7C9E6679-7425-40DE-944B-E07FC1F90AE7' } }), 'invalid-agent-conversation'],
  ['host-id-not-version-4', hostIdWith({ conversation: { ...NEW_ID, id: '7c9e6679-7425-10de-944b-e07fc1f90ae7' } }), 'invalid-agent-conversation'],
  ['host-id-option-like', hostIdWith({ conversation: { ...NEW_ID, id: '-rf' } }), 'invalid-agent-conversation'],
  ['line-new-with-conversation', { ...base['line-new-ui'], args: { ...base['line-new-ui'].args, conversation: NEW_ID } }, 'invalid-args'],
  ['line-new-caller-envelope', { ...base['line-new-ui'], args: { ...base['line-new-ui'].args, 'stdin-envelope': ENVELOPE } }, 'invalid-args'],
);
const withOps = (ops: any[], patch: any = {}) => ({ ...DESCRIPTOR, ...patch, operations: ops });
const opWith = (op: any, endpoint: any, patch: any = {}) => withOps([{ ...op, ...patch, endpoint: { ...op.endpoint, ...endpoint } }]);
const agentsWith = (op: any, agents: any[]) => opWith(op, { agents });
const DESCRIPTOR_REFUSALS: any[] = [
  ['browser-target', withOps(OPS, { target: 'browser' }), 'agent-requires-desktop-target'],
  ['scope-lan', opWith(CLAUDE_NEW, {}, { scope: 'lan' }), 'agent-scope-not-allowed'],
  ['page-body-option', opWith(CLAUDE_NEW, {}, { 'timeout-ms': 1000 }), 'agent-operation-has-page-options'],
  ['page-redirect-option', opWith(CLAUDE_NEW, {}, { 'redirect-origins': ['https://api.anthropic.com'] }), 'agent-operation-has-page-options'],
  ['continuous-frequency', opWith(CLAUDE_NEW, {}, { disclosure: { ...CLAUDE_NEW.disclosure, frequency: 'continuous', withdrawal: '設定 › エージェント' } }), 'agent-frequency-must-be-one-time'],
  ['recipient-pending', opWith(CLAUDE_NEW, {}, { disclosure: { recipient: 'エージェントの推論サービス', country: null, countryStatus: 'pending', note: '送信先の国は確かめていません。',
    confirmCondition: '推論サービスの所在国を確かめたとき', data: AGENT_DATA, 'special-care': false, purpose: 'エージェントと会話するため', frequency: 'one-time' } }), 'agent-recipient-unconfirmed'],
  ['categories-missing-files-read', opWith(CLAUDE_NEW, {}, { 'data-categories': ['prompts', 'agent-output'] }), 'agent-data-categories-incomplete'],
  ['continue-categories-missing-history', opWith(CLAUDE_CONTINUE, {}, { 'data-categories': CATEGORIES }), 'agent-data-categories-incomplete'],
  ['argv-free-prompt-placeholder', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p', ':prompt'], 'prompt-input': 'stdin' }]), 'unbounded-agent-argv'],
  ['argv-conversation-in-new', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '--resume', ':conversation'], 'prompt-input': 'stdin' }]), 'unbounded-agent-argv'],
  ['argv-other-placeholder-in-continue', agentsWith(CLAUDE_CONTINUE, [{ id: 'claude-code', argv: ['claude', '--resume', ':conversation', '--model', ':model'], 'prompt-input': 'stdin' }]), 'unbounded-agent-argv'],
  ['continue-without-conversation-placeholder', agentsWith(CLAUDE_CONTINUE, [{ id: 'claude-code', argv: ['claude', '--continue'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['continue-conversation-twice', agentsWith(CLAUDE_CONTINUE, [{ id: 'claude-code', argv: ['claude', '--resume', ':conversation', ':conversation'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['program-shell', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['/bin/sh', '-c', 'claude'], 'prompt-input': 'stdin' }]), 'indirect-agent-program'],
  ['program-env', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['env', 'claude'], 'prompt-input': 'stdin' }]), 'indirect-agent-program'],
  ['program-node', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['node', 'cli.js'], 'prompt-input': 'stdin' }]), 'indirect-agent-program'],
  ['program-relative', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['../bin/claude'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['argv-shell-syntax', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p', '$(id)'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['argv-space', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '--append-system-prompt', 'be brief'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['prompt-input-argv', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p'], 'prompt-input': 'argv' }]), 'invalid-agent'],
  ['prompt-input-missing', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p'] }]), 'invalid-agent'],
  ['terminal-prompt-input', agentsWith(CLAUDE_TERMINAL, [{ id: 'claude-code', argv: ['claude'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['agent-id-upper-case', agentsWith(CLAUDE_NEW, [{ id: 'Claude', argv: ['claude', '-p'], 'prompt-input': 'stdin' }]), 'invalid-agent'],
  ['agents-empty', agentsWith(CLAUDE_NEW, []), 'invalid-agent'],
  ['agents-duplicate', agentsWith(CLAUDE_NEW, [CLAUDE_NEW.endpoint.agents[0], CLAUDE_NEW.endpoint.agents[0]]), 'duplicate-agent'],
  ['cwd-kinds-path', opWith(CLAUDE_NEW, { 'cwd-kinds': ['path'] }), 'invalid-agent-cwd-kinds'],
  ['cwd-kinds-empty', opWith(CLAUDE_NEW, { 'cwd-kinds': [] }), 'invalid-agent-cwd-kinds'],
  ['prompt-limit-over-cap', opWith(CLAUDE_NEW, { 'max-prompt-bytes': 262145 }), 'invalid-agent-limit'],
  ['output-limit-over-cap', opWith(CLAUDE_NEW, { 'max-output-bytes': 16777217 }), 'invalid-agent-limit'],
  ['timeout-over-cap', opWith(CLAUDE_NEW, { 'timeout-ms': 3600001 }), 'invalid-agent-limit'],
  ['terminal-with-limits', opWith(CLAUDE_TERMINAL, LIMITS), 'invalid-agent-endpoint'],
  ['unknown-action', opWith(CLAUDE_NEW, { action: 'agent-run' }), 'invalid-agent-endpoint'],
  ['endpoint-env', opWith(CLAUDE_NEW, { env: { ANTHROPIC_BASE_URL: 'https://example.net' } }), 'invalid-agent-endpoint'],
  // JUN-1608: `:prompt-file` exactly once, as a whole word, only in a `prompt-input: 'file'` template.
  ['file-placeholder-missing', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json'], 'prompt-input': 'file' }]), 'invalid-agent-prompt-file'],
  ['file-placeholder-duplicated', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file', ':prompt-file', '--system-file', ':prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent-prompt-file'],
  ['file-placeholder-inside-word', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file=:prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent-prompt-file'],
  ['file-placeholder-inside-word-and-whole', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file', ':prompt-file', '--x=:prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent-prompt-file'],
  ['file-placeholder-as-program', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: [':prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent-prompt-file'],
  ['stdin-with-file-placeholder', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file', ':prompt-file'], 'prompt-input': 'stdin' }]), 'invalid-agent-prompt-file'],
  ['stdin-with-file-placeholder-inside-word', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p', '--x=:prompt-file'], 'prompt-input': 'stdin' }]), 'invalid-agent-prompt-file'],
  ['continue-stdin-with-file-placeholder', agentsWith(CLAUDE_CONTINUE, [{ id: 'claude-code', argv: ['claude', '-p', '--resume', ':conversation', ':prompt-file'], 'prompt-input': 'stdin' }]), 'invalid-agent-prompt-file'],
  ['terminal-file-placeholder', agentsWith(CLAUDE_TERMINAL, [{ id: 'claude-code', argv: ['claude', ':prompt-file'] }]), 'invalid-agent-prompt-file'],
  ['terminal-prompt-input-file', agentsWith(CLAUDE_TERMINAL, [{ id: 'claude-code', argv: ['claude', ':prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent'],
  ['file-continue-without-conversation-placeholder', agentsWith(FILE_CONTINUE, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--continue', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' }]), 'invalid-agent'],
  ['file-free-prompt-placeholder', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file', ':prompt-file', ':prompt'], 'prompt-input': 'file' }]), 'unbounded-agent-argv'],
  ['file-program-shell', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['sh', ':prompt-file'], 'prompt-input': 'file' }]), 'indirect-agent-program'],
  ['prompt-input-unknown', agentsWith(FILE_NEW, [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', '--prompt-file', ':prompt-file'], 'prompt-input': 'pipe' }]), 'invalid-agent'],
];
// JUN-1627: declaration rules for the two new template keys.
const lineAgent = (patch: any) => [{ id: 'line-agent', argv: LINE_ARGV, 'prompt-input': 'stdin-json-line', 'stdin-envelope': ENVELOPE, ...patch }];
const sessionAgent = (patch: any) => [{ id: 'session-agent', argv: ['/opt/example/bin/session-agent', 'exec', '--session-id', ':conversation', '--prompt-file', ':prompt-file'], 'prompt-input': 'file', 'new-conversation-id': 'host-uuid', ...patch }];
DESCRIPTOR_REFUSALS.push(
  ['host-id-on-continue', agentsWith(FILE_CONTINUE, [{ ...FILE_CONTINUE.endpoint.agents[0], 'new-conversation-id': 'host-uuid' }]), 'invalid-agent'],
  ['host-id-on-terminal', agentsWith(CLAUDE_TERMINAL, [{ id: 'claude-code', argv: ['claude'], 'new-conversation-id': 'host-uuid' }]), 'invalid-agent'],
  ['host-id-unknown-kind', agentsWith(HOST_ID_NEW, sessionAgent({ 'new-conversation-id': 'caller' })), 'invalid-agent'],
  ['host-id-without-placeholder', agentsWith(HOST_ID_NEW, sessionAgent({ argv: ['/opt/example/bin/session-agent', 'exec', '--prompt-file', ':prompt-file'] })), 'invalid-agent'],
  ['host-id-placeholder-twice', agentsWith(HOST_ID_NEW, sessionAgent({ argv: ['/opt/example/bin/session-agent', '--session-id', ':conversation', '--name', ':conversation', '--prompt-file', ':prompt-file'] })), 'invalid-agent'],
  ['new-conversation-placeholder-without-host-id', agentsWith(HOST_ID_NEW, [{ id: 'session-agent', argv: ['/opt/example/bin/session-agent', '--session-id', ':conversation', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' }]), 'unbounded-agent-argv'],
  ['host-id-free-placeholder', agentsWith(HOST_ID_NEW, sessionAgent({ argv: ['/opt/example/bin/session-agent', '--session-id', ':conversation', '--model', ':model', '--prompt-file', ':prompt-file'] })), 'unbounded-agent-argv'],
  ['line-without-envelope', agentsWith(HOST_ID_NEW, [{ id: 'line-agent', argv: LINE_ARGV, 'prompt-input': 'stdin-json-line' }]), 'invalid-agent'],
  ['envelope-on-stdin', agentsWith(CLAUDE_NEW, [{ id: 'claude-code', argv: ['claude', '-p'], 'prompt-input': 'stdin', 'stdin-envelope': ENVELOPE }]), 'invalid-agent'],
  ['envelope-without-prompt', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', message: { role: 'user' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-prompt-twice', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', message: { content: ':prompt', echo: ':prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-prompt-inside-literal', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', message: { content: ':prompt', note: 'x:prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-array', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', message: { content: [':prompt'] } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-number', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', turn: 1, message: { content: ':prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-too-deep', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { a: { b: { c: { d: { content: ':prompt' } } } } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-non-ascii-literal', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'ユーザー', message: { content: ':prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-bad-key', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { 'event type': 'user', message: { content: ':prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-empty-object', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': { event: 'user', meta: {}, message: { content: ':prompt' } } })), 'invalid-agent-stdin-envelope'],
  ['envelope-not-an-object', agentsWith(HOST_ID_NEW, lineAgent({ 'stdin-envelope': ':prompt' })), 'invalid-agent-stdin-envelope'],
  ['line-with-file-placeholder', agentsWith(HOST_ID_NEW, lineAgent({ argv: [...LINE_ARGV, ':prompt-file'] })), 'invalid-agent-prompt-file'],
);

export function buildVectors(m: any) {
  const opFor = (s: any) => [...OPS, ...FILE_OPS, ...HOST_ID_OPS].find((op: any) => op.capability === s.capability && op.service === s.service && op.operation === s.operation);
  const plans = REQUESTS.map(([name, request]: any) => {
    const plan = m.clientDesktopOperationPlan(opFor(request.selector), request);
    const { json, digest } = m.clientDesktopPlanDigest(plan);
    const card = (locale: string) => { const c = m.clientDesktopConsentCard(plan, { locale, app: { name: 'Example' } }); return { title: c.title, lines: c.lines, paragraphs: c.paragraphs, deny: c.deny, allow: c.allow }; };
    // JUN-1627: a stdin-json-line plan also carries the exact standard input the host writes.
    const line = m.clientAgentStdinLine(plan);
    return { name, request, plan: json, 'op-digest': digest, card: { ja: card('ja'), en: card('en') }, ...(line === null ? {} : { 'stdin-line': line }) };
  });
  const refusals = REFUSALS.map(([name, request, error, resolved]: any) => {
    const operation = resolved ?? opFor(request.selector);
    let got = null;
    try { m.clientDesktopOperationPlan(operation, request); } catch (e: any) { got = e.code; }
    if (got !== error) throw new Error(`refusal ${name}: expected ${error}, got ${got}`);
    return { name, operation: sel(operation), request, error };
  });
  const descriptorRefusals = DESCRIPTOR_REFUSALS.map(([name, descriptor, error]: any) => {
    const problems = m.clientRuntimeProblems(descriptor, CAPABILITIES, []);
    if (!problems.some((p: any) => p.error === error)) throw new Error(`descriptor refusal ${name}: expected ${error}, got ${JSON.stringify(problems)}`);
    return { name, descriptor, error };
  });
  if (m.clientRuntimeProblems(DESCRIPTOR, CAPABILITIES, []).length) throw new Error('the vector descriptor must be valid');
  if (m.clientRuntimeProblems(PROMPT_FILE_DESCRIPTOR, PROMPT_FILE_CAPABILITIES, []).length) throw new Error('the prompt-file descriptor must be valid');
  if (m.clientRuntimeProblems(HOST_ID_DESCRIPTOR, HOST_ID_CAPABILITIES, []).length) throw new Error(`the host-id descriptor must be valid: ${JSON.stringify(m.clientRuntimeProblems(HOST_ID_DESCRIPTOR, HOST_ID_CAPABILITIES, []))}`);
  const p = Object.fromEntries(plans.map((v: any) => [v.name, v]));
  // An ssh session plan from the unchanged ssh vector file: its approval must not start a conversation.
  const sshSession = JSON.parse(readFileSync(SSH_VECTORS_PATH, 'utf8')).plans.find((v: any) => v.name === 'session-ui-dns-host');
  const id = (v: any) => v.request['request-id'];
  const la = (v: any) => JSON.parse(v.plan)['local-authentication'];
  const approved = (v: any, extra = {}) => ({ 'request-id': id(v), decision: 'approved', plan: v.plan, 'op-digest': v['op-digest'], 'local-authentication': la(v), ...extra });
  const opened = (v: any, at = 0): any => ['open', at, id(v), { 'op-digest': v['op-digest'] }];
  const n = p['new-ui-worktree'];
  const f = p['file-new-ui'];
  const sequences = [
    // One approval runs one turn: the next turn (or a second run of the same one) needs a new card.
    ['new-approve-consume-once', [opened(n), ['decide', 1000, id(n), approved(n)], ['consume', 2000, id(n), n['op-digest']], ['consume', 2100, id(n), n['op-digest']]]],
    ['new-deny-starts-nothing', [opened(n), ['decide', 1000, id(n), { 'request-id': id(n), decision: 'denied', plan: n.plan, 'op-digest': n['op-digest'] }],
      ['consume', 1100, id(n), n['op-digest']]]],
    // The approval names one agent and one working folder; a plan for another burns it.
    ['approval-for-one-cwd-not-another', [opened(n), ['decide', 1000, id(n), approved(n)],
      ['consume', 1100, id(n), p['new-ui-other-worktree']['op-digest']], ['consume', 1200, id(n), n['op-digest']]]],
    ['approval-for-one-agent-not-another', [opened(n), ['decide', 1000, id(n), approved(n)],
      ['consume', 1100, id(n), p['new-ui-other-agent']['op-digest']], ['consume', 1200, id(n), n['op-digest']]]],
    ['approval-for-one-provider-not-another', [opened(n), ['decide', 1000, id(n), approved(n)],
      ['consume', 1100, id(n), p['new-agent-codex']['op-digest']]]],
    // A decision carrying another request's plan is refused.
    ['decision-with-other-plan', [opened(n), ['decide', 1000, id(n), { ...approved(p['new-ui-other-worktree']), 'request-id': id(n) }], ['consume', 1100, id(n), n['op-digest']]]],
    ['continue-approval-does-not-start-new', [opened(p['continue-ui']), ['decide', 1000, id(p['continue-ui']), approved(p['continue-ui'])],
      ['consume', 1100, id(p['continue-ui']), n['op-digest']], ['consume', 1200, id(p['continue-ui']), p['continue-ui']['op-digest']]]],
    ['terminal-approval-does-not-start-new', [opened(p['terminal-ui']), ['decide', 1000, id(p['terminal-ui']), approved(p['terminal-ui'])],
      ['consume', 1100, id(p['terminal-ui']), n['op-digest']]]],
    ['ssh-session-approval-does-not-start-new', [opened(sshSession), ['decide', 1000, id(sshSession), approved(sshSession)],
      ['consume', 1100, id(sshSession), n['op-digest']], ['consume', 1200, id(sshSession), sshSession['op-digest']]]],
    // CLI and agent requests need a fresh LocalAuthentication check after Allow.
    ['agent-request-needs-local-authentication', [opened(p['new-agent-codex']), ['decide', 1000, id(p['new-agent-codex']), approved(p['new-agent-codex'])],
      ['consume', 1100, id(p['new-agent-codex']), p['new-agent-codex']['op-digest']]]],
    ['agent-request-local-authentication-failed', [opened(p['continue-agent']),
      ['decide', 1000, id(p['continue-agent']), approved(p['continue-agent'], { 'local-authentication-result': 'failed' })], ['consume', 1100, id(p['continue-agent']), p['continue-agent']['op-digest']]]],
    ['agent-request-local-authentication-passed', [opened(p['continue-agent']),
      ['decide', 1000, id(p['continue-agent']), approved(p['continue-agent'], { 'local-authentication-result': 'passed' })], ['consume', 1100, id(p['continue-agent']), p['continue-agent']['op-digest']]]],
    ['new-start-window-expires', [opened(n), ['decide', 1000, id(n), approved(n)], ['consume', 11001, id(n), n['op-digest']]]],
    ['terminal-pane-end', [opened(p['terminal-ui']), ['decide', 1000, id(p['terminal-ui']), approved(p['terminal-ui'])],
      ['consume', 1100, id(p['terminal-ui']), p['terminal-ui']['op-digest']], ['end', 60000, id(p['terminal-ui'])], ['consume', 60100, id(p['terminal-ui']), p['terminal-ui']['op-digest']]]],
    // JUN-1608: the approval covers exactly one prompt passed one way.
    ['file-new-approve-consume-once', [opened(f), ['decide', 1000, id(f), approved(f)], ['consume', 2000, id(f), f['op-digest']], ['consume', 2100, id(f), f['op-digest']]]],
    ['file-approval-for-one-prompt-not-another', [opened(f), ['decide', 1000, id(f), approved(f)],
      ['consume', 1100, id(f), p['file-new-ui-other-prompt']['op-digest']], ['consume', 1200, id(f), f['op-digest']]]],
    ['file-approval-does-not-start-stdin', [opened(f), ['decide', 1000, id(f), approved(f)],
      ['consume', 1100, id(f), p['file-op-stdin-agent']['op-digest']], ['consume', 1200, id(f), f['op-digest']]]],
    ['stdin-approval-does-not-start-file', [opened(p['file-op-stdin-agent']), ['decide', 1000, id(p['file-op-stdin-agent']), approved(p['file-op-stdin-agent'])],
      ['consume', 1100, id(p['file-op-stdin-agent']), f['op-digest']]]],
    ['file-continue-approval-does-not-start-file-new', [opened(p['file-continue-ui']), ['decide', 1000, id(p['file-continue-ui']), approved(p['file-continue-ui'])],
      ['consume', 1100, id(p['file-continue-ui']), f['op-digest']]]],
    ['file-agent-request-needs-local-authentication', [opened(p['file-new-agent-home-long-prompt']),
      ['decide', 1000, id(p['file-new-agent-home-long-prompt']), approved(p['file-new-agent-home-long-prompt'])],
      ['consume', 1100, id(p['file-new-agent-home-long-prompt']), p['file-new-agent-home-long-prompt']['op-digest']]]],
    ['file-agent-request-local-authentication-passed', [opened(p['file-new-agent-home-long-prompt']),
      ['decide', 1000, id(p['file-new-agent-home-long-prompt']), approved(p['file-new-agent-home-long-prompt'], { 'local-authentication-result': 'passed' })],
      ['consume', 1100, id(p['file-new-agent-home-long-prompt']), p['file-new-agent-home-long-prompt']['op-digest']]]],
    // JUN-1627: the approval names one minted id; a plan with another id burns it. A line plan is used once.
    ['host-id-approval-for-one-id-not-another', [opened(p['host-id-new-ui']), ['decide', 1000, id(p['host-id-new-ui']), approved(p['host-id-new-ui'])],
      ['consume', 1100, id(p['host-id-new-ui']), p['host-id-new-ui-other-id']['op-digest']], ['consume', 1200, id(p['host-id-new-ui']), p['host-id-new-ui']['op-digest']]]],
    ['host-id-new-approve-consume-once', [opened(p['host-id-new-ui']), ['decide', 1000, id(p['host-id-new-ui']), approved(p['host-id-new-ui'])],
      ['consume', 2000, id(p['host-id-new-ui']), p['host-id-new-ui']['op-digest']], ['consume', 2100, id(p['host-id-new-ui']), p['host-id-new-ui']['op-digest']]]],
    ['line-new-approve-consume-once', [opened(p['line-new-ui']), ['decide', 1000, id(p['line-new-ui']), approved(p['line-new-ui'])],
      ['consume', 2000, id(p['line-new-ui']), p['line-new-ui']['op-digest']], ['consume', 2100, id(p['line-new-ui']), p['line-new-ui']['op-digest']]]],
    ['line-continue-approval-does-not-start-line-new', [opened(p['line-continue-agent']),
      ['decide', 1000, id(p['line-continue-agent']), approved(p['line-continue-agent'], { 'local-authentication-result': 'passed' })],
      ['consume', 1100, id(p['line-continue-agent']), p['line-new-ui']['op-digest']]]],
  ];
  const ledger = sequences.map(([name, steps]: any) => {
    let clock = 0;
    const l = m.createClientDesktopApprovalLedger({ now: () => clock });
    return { name, steps: steps.map(([call, at, rid, arg]: any) => {
      clock = at;
      const result = l[call](rid, arg);
      const expect = result.ok ? { ok: true, ...(call === 'decide' ? { 'op-digest': result['op-digest'] } : {}), ...(call === 'consume' ? { 'plan-digest': m.clientDesktopPlanDigest(JSON.parse(result.plan)).digest } : {}) } : { ok: false, error: result.error };
      return { call, at, 'request-id': rid, ...(arg === undefined ? {} : { arg }), expect };
    }) };
  });
  return {
    schema: 'kotoba.desktop-host-agent-vectors.v1',
    'plan-schema': m.CLIENT_DESKTOP_PLAN_SCHEMA,
    'digest-rule': 'as desktop-host-consent-v1.json: sha256: + lowercase hex SHA-256 of UTF-8 ("kotoba.desktop-consent.plan.v1" + LF + canonical JSON)',
    'process-rule': 'the host starts plan.agent.argv as an argument array (no shell), with the working directory it resolves from its own store for plan.agent.cwd, and writes plan.agent.prompt (UTF-8) to the process stdin when prompt-input is stdin; the prompt never enters argv',
    note: 'Synthetic data. Provider countries and the foreign-information URL are placeholders; wording is the draft CLIENT_CONSENT_TEXT.',
    descriptor: DESCRIPTOR, capabilities: CAPABILITIES,
    plans, refusals, 'descriptor-refusals': descriptorRefusals, ledger,
    // JUN-1608. Keys added after the earlier ones, so every earlier vector keeps its bytes.
    'prompt-file-descriptor': PROMPT_FILE_DESCRIPTOR, 'prompt-file-capabilities': PROMPT_FILE_CAPABILITIES,
    'prompt-file-rule': 'when plan.agent.prompt-input is file, the host creates a new file (O_CREAT|O_EXCL|O_NOFOLLOW, mode 0600) with an unpredictable name in a host-private 0700 directory, writes plan.agent.prompt (UTF-8) to it, checks the written bytes against plan.agent.prompt-bytes and plan.agent.prompt-sha256, replaces the one argv word :prompt-file with that absolute path, starts the process with stdin closed, and deletes the file on every exit path; a path is never reused and never enters the plan or the digest',
    // JUN-1627. Keys added after the earlier ones, so every earlier vector keeps its bytes.
    'host-id-descriptor': HOST_ID_DESCRIPTOR, 'host-id-capabilities': HOST_ID_CAPABILITIES,
    'host-id-rule': 'when plan.agent.new-conversation-id is host-uuid, the host minted plan.agent.conversation.id (a new lowercase UUID v4) before the card and keeps it for the rebuild after Allow; the id replaces :conversation in argv, the card names it, and after the run the host stores the conversation under that id',
    'stdin-line-rule': 'when plan.agent.prompt-input is stdin-json-line, the host writes exactly stdin-line to the process stdin (plan.agent.stdin-envelope with the one value :prompt replaced by plan.agent.prompt, as canonical JSON with keys sorted and no spaces, then LF) and closes it; the prompt never enters argv',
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
