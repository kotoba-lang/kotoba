# Desktop host consent and the `ssh` endpoint kind

Tracking: [JUN-1575](https://linear.app/kotobalabs/issue/JUN-1575) (Syachi SSH/CLI design PR 5); SFTP and remote
agent launch: [JUN-1597](https://linear.app/kotobalabs/issue/JUN-1597).
Requirements: cloud-itonami/app-itonami-syachi `docs/design/ssh-hosts-and-cli-consent.md`, sections 6, 9, 11 and 13
and its review notes. Owner decision 1 = (a), 2026-12-05: the canonical runtime gains this profile first, and
Syachi ships only an adapter.
Source: `src/kotoba-client-runtime.js` (section "JUN-1575"). Vectors: `test/vectors/desktop-host-consent-v1.json`.
Tests: `node test/verify-client-desktop-ssh.mts`.

## What this adds

1. **A desktop target.** A descriptor may say `target: 'desktop-tauri'`: a desktop app whose trusted host is a
   native (Tauri) process and whose UI runs in that host's webview. Everything that holds for `browser` holds for
   it. Only this target may declare host-executed operations.
2. **An `ssh` endpoint kind.** SSH through system OpenSSH, run by the desktop host on a host the person added.
3. **The desktop host-consent profile.** The page and any caller (a command-line client, an agent) can only ask.
   The host builds a frozen plan, shows the canonical card on a surface neither can answer, binds the person's
   answer to the plan's digest, keeps the approval in memory only and uses it once. Denial starts nothing.

## The `ssh` endpoint

```js
endpoint: { transport: 'ssh', host: 'user-selected', action: 'session' }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'host-key-fetch', 'timeout-ms': 10000 }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'forward-local', 'target-ports': [3000, 5173] }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'exec', 'max-response-bytes': 1048576, 'timeout-ms': 30000,
  commands: [
    { id: 'git-status', argv: ['git', '-C', ':repo', 'status', '--porcelain=v1'], 'arg-params': { repo: { enum: ['/srv/app'] } } },
    { id: 'git-log', argv: ['git', '-C', '/srv/app', 'log', '-n', ':count'], 'arg-params': { count: { charset: 'digits', 'min-length': 1, 'max-length': 3 } } },
  ] }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-list', 'max-entries': 1000, 'timeout-ms': 30000 }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-upload', 'max-files': 16, 'max-total-bytes': 104857600, 'timeout-ms': 600000 }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'sftp-download', 'max-files': 16, 'max-total-bytes': 104857600, 'timeout-ms': 600000 }
endpoint: { transport: 'ssh', host: 'user-selected', action: 'agent-launch',
  agents: [
    { id: 'claude-code', argv: ['claude'], cwd: ':repo', 'arg-params': { repo: { charset: 'lower-alnum-dash', 'min-length': 1, 'max-length': 64 } } },
  ] }
```

- **User-chosen hosts.** `host` has one value, `'user-selected'`, like `recipient: 'user-selected-app'`. The app
  never names a host. At run time the host passes a **host record** the person created in the host's own UI
  (`clientSshHostRecordProblems`): `id`, `label`, `host-name` (a DNS name whose last label starts with a letter, or an IPv4 dotted-quad or IPv6
  literal; never starting with `-`; forms such as `127.1`, `0` or `0x7f000001` are refused because resolvers read
  them as addresses),
  `port`, `user`, `host-keys` (pinned `SHA256:` fingerprints), `pin-source` (`fetched-compared`,
  `fetched-unverified`, `copied-known-hosts`) and `added-by: 'person'`, the host's attestation that no app, agent or
  CLI created it. Every action but `host-key-fetch` needs at least one pinned key; `host-key-fetch` needs none
  (`pin-source: 'none'`). There is no trust on first use.
- **Not a generic rail.** The destination is only ever a record the person added, with a pinned key, and the
  operation is one of eight declared actions. `exec` runs only declared command templates: `argv[0]` is a fixed
  program, other elements are fixed literals (no quotes, spaces or shell syntax) or `:name` placeholders, and every
  placeholder is constrained by an `enum` of literals or a `charset` rule (`path-params` style). No value may start
  with `-`. `argv[0]` may not start with `-` or `.` and may not be a program that runs another program or code
  from its arguments (shells, `env`, `sudo`, `xargs`, `ssh`, interpreters, `find`, …: `indirect-ssh-program`), so a
  constrained argument cannot become any command. That list is not exhaustive; the card shows the exact line. A free-text argument is refused as `unbounded-ssh-command`, so an unbounded remote command (Syachi S6
  with any argv) stays outside the canonical profile.
- **Actions.** `host-key-fetch` (S4), `session` (S5, an interactive shell), `exec` (S6 with templates),
  `forward-local` (S8: `127.0.0.1:<local>` to `localhost:<target>` on the host; target ports are declared; the local
  port, at least 1024, is in the request the host builds, and the host picks it itself, never from the caller),
  `sftp-list`, `sftp-upload` and `sftp-download` (S7, S9, S10, below) and `agent-launch` (S11, below). Not
  expressible: `-D`, `-R`, agent forwarding, X11, `ProxyJump`, SFTP rename, delete or chmod, recursive transfer.
- **Operation rules.** `ssh` operations need `target: 'desktop-tauri'` (`ssh-requires-desktop-target`), take no
  `scope` (the scope is per host and printed on the card: `ssh-scope-is-per-host`), no HTTP options, and a
  complete `disclosure` with `frequency: 'one-time'`: the approval is never saved, even when the connection lasts.
  For a person's own server, use `countryStatus: 'pending'` with a note, as the vectors do. They never enter
  `connect-src`, and the page broker refuses them (`ssh operations are run by the desktop host`).
- **Scope.** `clientSshHostScope(hostName)` reads the literal form only: no DNS lookup before approval. An IP
  literal gets its class (`loopback`, `private`, `cgnat`, `link-local`, `public`), a `.local` style name gets
  `lan-name`, any other DNS name is `unknown`.

## SFTP: `sftp-list`, `sftp-upload`, `sftp-download`

The host runs these through `sftp-server` only (system `sftp` with the same forced options), never through a
remote shell. Each is one approval for one request (`lifetime: 'once'`), and the operation's disclosure says what
leaves the device or comes back: the file names (and the path) for a listing, the file contents and names for a
transfer, with `frequency: 'one-time'`.

- **Remote paths** (`clientSftpRemotePathProblem`): the path the person chose, 1-1024 UTF-8 bytes, absolute or
  relative to the remote home. Refused (`invalid-sftp-path`): anything `plainWords` refuses (control, bidi-override
  and zero-width characters, lone surrogates, leading or trailing space), a `..` component, a leading `-`, and the
  characters `"`, `'`, `\`, `*`, `?`, `[`, `]` (the host passes the path to `sftp` in double quotes, and `sftp`
  expands globs).
- **`sftp-list`** takes `args: { path }`: one remote path per approval. Its `max-entries` (1-1000) and
  `timeout-ms` (up to 3600000) are declared. The plan has `transfer: { direction: 'list', 'remote-path' }` and
  `limits: { 'max-entries', 'timeout-ms' }`. The host checks what came back with
  `clientSftpListingProblems(plan, names)`: more entries than `max-entries` (`sftp-listing-too-long`), a duplicate,
  or a name that `clientSftpRemoteNameProblem(name, { use: 'listing' })` refuses: empty, over 255 UTF-8 bytes, `.`
  or `..`, a `/`, NUL, C0 or C1 control, DEL, bidi-override or zero-width character, or a lone surrogate
  (`invalid-sftp-listing-name`). The host refuses the listing or drops the name; it never joins, repairs or
  shortens a name. The `sftp-names` vectors list both kinds of name.
- **`sftp-upload`** takes `args: { 'remote-directory', files: [{ name, size, sha256 }] }`: the manifest. Names
  follow the transfer rule (`clientSftpRemoteNameProblem(name)`: the listing rule plus no leading `-` and no quote,
  backslash or glob character; `invalid-sftp-name`), sizes are non-negative safe integers, SHA-256 is lowercase
  hex (`invalid-sftp-manifest`), names are unique (`duplicate-sftp-name`), the count is 1 to the declared
  `max-files` (at most 256; `sftp-too-many-files`), and the total is at most the declared `max-total-bytes` (at most
  4 GiB; `sftp-over-size-limit`). The plan has `transfer: { direction: 'upload', 'remote-directory', files,
  'file-count', 'total-bytes' }`; the digest covers the whole manifest, so any change to a name, size, hash or the
  directory is another plan. The card shows the count, the total and the directory; names, sizes and SHA-256 are
  behind 詳細を見る. The local source paths are not in the plan; the host keeps them with the request.
- **`sftp-download`** takes `args: { 'remote-directory', names, 'expected-total-bytes', 'listing-request-id',
  destination: { worktree, label } }`. The names follow the transfer rule and come from an earlier listing, whose
  request id the plan records. `expected-total-bytes` is 1 to `max-total-bytes`. The destination is a worktree the
  host stores, by id (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`) and the host's label; a raw local path is refused
  (`invalid-sftp-destination`). The plan has `transfer: { direction: 'download', 'remote-directory', names,
  'file-count', 'expected-total-bytes', 'listing-request-id', destination }`.

Host duties for SFTP (not covered by the plan, checked by the host before and while it runs):

- Upload: hash every local file right before the transfer and refuse the whole request, before connecting, if any
  name, size or SHA-256 differs from the consumed plan. Do not follow a local symlink.
- Download: accept only names that the cited listing returned for the same host and directory. Resolve the worktree
  id from the host's own store and check the real path of each target is inside it (realpath prefix). Never follow
  or create a symlink, never overwrite an existing local file, write to a temporary file and rename it, and stop
  and remove the partial file as soon as the received total exceeds `expected-total-bytes`.
- Listing: run `ls` over SFTP, never a remote shell, and apply `clientSftpListingProblems` before anything is shown
  or handed to a caller.

## Remote agent launch: `agent-launch`

**Decision: its own action.** Remote agent launch (Syachi S11) does not fit `session` or `exec`:

- a `session` approval opens a shell the person drives; an agent the app starts acts on its own and sends prompts,
  code and output to its inference provider, so the owner requires its own card, and a `session` approval must
  never cover it. With its own action it has its own selector, plan and digest: a request resolved against the
  session operation is refused (`selector-mismatch`), and a session approval consumed with an agent plan's digest
  is burned (ledger vector `session-approval-does-not-start-agent`);
- an `exec` plan runs once with bounded output and says that what the host sends elsewhere is not covered; an
  agent runs interactively for the connection, and what it sends elsewhere is exactly what its card must disclose.

`agents` declares 1-8 templates `{ id, argv, 'arg-params'?, cwd? }` with the `exec` template rules (fixed
`argv[0]`, no shells or interpreters, every placeholder an enum or charset, `unbounded-ssh-command` for a free-text
argument such as a prompt). `cwd` is an optional working directory: a literal (no `..` component, no leading `-`)
or a constrained placeholder (`invalid-ssh-agent`). The request is `args: { agent, params? }`. The plan has
`agent: { id, argv, cwd, line }`, where `line` is `cd -- '<cwd>' && '<argv0>' …` (or the quoted argv alone), and
`lifetime: 'connection'`. The host passes `plan.agent.line` to OpenSSH as one argument after the destination and
`--`, in an interactive pane (`-tt`), exactly like `exec`.

The disclosure names the inference provider as the recipient (for example Anthropic, `US`), so its country may not
be `pending` (`agent-launch-recipient-unconfirmed`); outside Japan it carries `country-name` and
`foreign-info-url` as every disclosure does, and the card shows the foreign-transfer line. The card replaces the
"not covered" line with three: the agent sends prompts, the code it reads and command output to that recipient and
this app cannot limit what it sends; what starts is whatever `argv[0]` the remote PATH and shell settings find,
unchecked; and this permission starts this agent once, and a shell permission never starts an agent. What the
person types into their own `session` pane stays the person's act.

## The plan and its digest

`clientDesktopOperationPlan(operation, request)` builds the frozen plan from a declared operation and a request the
host sends:

```js
{ 'request-id': 'req-exec-0001',            // host-chosen, 8-64 of [A-Za-z0-9_-]
  selector: { capability, service, operation },
  host: <host record>,
  args: { command: 'git-status', params: { repo: '/srv/app' } },   // exec; {'target-port','local-port'} for forward;
                                                                   // see above for sftp-* and agent-launch; {} otherwise
  requester: { channel: 'ui' | 'cli-pane' | 'cli-agent' | 'cli-unattributed', label: '…' },   // host-derived, never from the caller
  'created-at': 1764900001000 }
```

The plan holds the request id and time, the selector, the action, the host record with its scope, the resolved
command (`argv` and the POSIX single-quoted `line` OpenSSH sends), the forward tuple, the limits, for the SFTP
actions `transfer` and for `agent-launch` `agent` (these two keys appear only in those plans, so plans of the
other actions are unchanged), the lifetime (`once`, or `connection` for `session`, `forward-local` and
`agent-launch`), the data categories, the disclosure, the requester and
`local-authentication` (`required` for every channel but `ui`). The card prints the channel in fixed wording and
the host's label after it in quotes, because the label can carry caller-chosen text such as a worktree name. There is no `human` channel: a person's consent
comes only from the card.

`clientDesktopPlanDigest(plan)` gives `{ json, digest }`: `json` is the canonical JSON (keys sorted by UTF-16 code
units, no whitespace, strings escaped as `JSON.stringify` does, no Unicode normalization; text with a lone
surrogate is refused before it gets here) and `digest` is `sha256:` plus the lowercase hex
SHA-256 of the UTF-8 bytes of `kotoba.desktop-consent.plan.v1`, a line feed, and `json`. The request id and time are
in the plan, so two requests for the same thing never share a digest.

## The flow

1. **Request.** The page (IPC) or a CLI caller (socket) asks the host. The host derives the requester from the
   channel, resolves the host record from its own store, builds the plan and its digest itself, and opens the
   ledger with that digest. A request that fails here is refused; nothing is pending.
2. **Card.** The host sends the request and the record to its consent surface. `createClientDesktopConsentSurface`
   validates the descriptor and eligibility, rebuilds the plan, and shows the canonical modal
   (`createClientConsentHost`). The first screen says what the card vectors say: host and address, scope, pinned
   key and its provenance, the exact operation, recipient, data, purpose, requester, lifetime, then the notices
   (what runs on the host is not checked; a forward is reachable by other local programs and web pages; what the
   host sends elsewhere is not covered; the LocalAuthentication step for non-UI requests) and
   「許可しない場合、接続しません。」. Choices are 許可しない / 許可する with the canonical arming, focus and Escape
   rules. One card at a time (`approval-busy`), each request id once (`duplicate-request`).
3. **Decision.** The surface calls the host's `decide` with `{ request-id, decision, plan, op-digest,
   local-authentication }`. It returns no approval token. For a `required` plan the host then runs a fresh
   LocalAuthentication check (below) and adds `'local-authentication-result': 'passed' | 'failed'`.
4. **Ledger.** `decide` on the ledger accepts an approval only if the plan bytes hash to the digest the host opened
   with. A tampered plan, a re-hashed tampered plan, or a decision for another request is refused. The first
   decision is final. A pending request expires after 120 s.
5. **Run.** Right before it spawns, the host recomputes the digest of the plan it will run and calls `consume`.
   It must start within 10 s of the approval. It succeeds once. A different digest burns the approval. The host
   writes its audit row, then runs exactly the plan. For `exec` the host passes `plan.command.line` to OpenSSH as
   one argument after the destination and `--`; it never passes the argv words separately, because OpenSSH would
   join them with spaces, unquoted, for the remote shell. `end` closes a session or forward approval when the
   connection closes; reconnecting is a new request.

`createClientDesktopApprovalLedger` is the reference implementation of step 4 and 5 and has no export, list or
restore. A finished entry stays as a tombstone until both windows have passed and is then dropped; an id unknown to
the ledger can neither be decided nor consumed. The vectors replay it step by step.

## Adapter duties (what a host such as Syachi implements)

A host adapter reproduces the vectors in its own language and does only this:

- Build plans and digests exactly as the `plans` vectors do, and refuse every `refusals` vector with its code.
  Validate descriptors exactly as `descriptor-refusals` do, or validate them with this module at build time.
- Implement the ledger rules so that every `ledger` step gives its `expect`.
- Derive the requester from the channel; never accept a requester, `human`, or an approval from a caller.
- Return only outcomes to the page and the CLI: never the plan digest as a credential, never an approval id.
- Check SFTP listings with `clientSftpListingProblems` and do the SFTP host duties above.
- Spawn nothing without a successful `consume`. Run exactly the consumed plan (`command.line` or `agent.line` as one argument), under the forced OpenSSH
  options of the Syachi design (section 8.1). The canonical profile does not cover those options.
- Run LocalAuthentication for every plan whose `local-authentication` is `required` (below).

## Decision 2: is a Rust-created consent window a host surface?

**Yes, under all of these conditions.** If any one cannot be met, use the native panel fallback.

1. The native host creates the window, never the page. The main window has no permission to create windows or
   webviews, and it is not granted the decision command. The consent window's capability grants only "next
   request" and "decide".
2. The window loads only host-shipped assets from the app bundle: this module byte for byte (pinned revision and
   digest, as for any product) and a fixed host page that imports it. No remote URL, every navigation is refused,
   and its CSP is `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'` (no inline script,
   no `eval`).
3. Request data reaches it only as structured data and is rendered only by the canonical modal (`textContent`).
   The host never builds markup from labels, host names or remote text.
4. The host opens the ledger with the digest it computed itself. The surface can then only approve exactly the
   plan the host built, or deny. Script running in that window could approve, which is why conditions 1-3 exist,
   but it could not change what runs.
5. A pending card is brought forward by the host; notifications about it carry no actions.

Known limits, unchanged by either surface: the host cannot tell whether `decide` came from a trusted click, and
OS-synthesized clicks (Accessibility) arrive as trusted in a webview and in a native panel alike. Decision 3 is what
stops an agent. A desktop host must never request or hold Accessibility, Automation or Screen Recording, because
programs in its panes inherit them.

**Native panel fallback.** The text still comes from the canonical module: run `clientDesktopOperationPlan` and
`clientDesktopConsentCard(plan, { locale, app })` in a host-only webview that shows nothing and has the same
conditions 1-3, and draw an AppKit `NSPanel` with the returned `title`, `lines`, `paragraphs`, `details` (behind
詳細を見る), `deny` and `allow` as plain strings. The decision comes from the panel's buttons. The panel keeps the
canonical rules: equal-weight buttons, no default button and no key equivalent for Return, Escape and closing deny,
Allow enabled only 600 ms after the panel became key, and a click that started before that does not count.

## Decision 3: LocalAuthentication for CLI and agent requests

Every plan with `local-authentication: 'required'` (channels `cli-pane`, `cli-agent`, `cli-unattributed`) needs,
after Allow and before the ledger accepts it:

- `LAContext.evaluatePolicy(.deviceOwnerAuthentication)` on a **new** `LAContext` for each card, with
  `touchIDAuthenticationAllowableReuseDuration = 0`, so one Touch ID never covers a second card;
- the reason string names the operation (the card's operation line), not just the app;
- failure, cancel or an unavailable policy is `'local-authentication-result': 'failed'`, which denies.

Requests from the app window (`ui`) stay one click. Still to be tested before relying on it (Syachi design review
notes): whether the password fallback sheet rejects synthetic keystrokes.

## Profiles

The 2026-11-22 owner decision says an app that communicates with an external service must use
`restricted-wasm-v1`, because a `trusted-page-v1` page shares the host document and can send without the dialog.
That reason does not reach host-executed operations: the page cannot open an SSH connection at all, and the host
runs nothing without a consumed approval. So the desktop card uses the enforcing wording (許可しない / 許可する and
「許可しない場合、接続しません。」) whatever the page profile, and a `trusted-page-v1` desktop app may declare `ssh`
operations. The page's own network egress stays under the existing profile rule. **This reading is for the owner
to confirm** (JUN-1575); it does not change the rule for page-originated sending.

## Contract

Owner decision 1 chose this route. The proposed contract wording that names host-executed desktop operations is a
separate pull request for the owner; it is not merged without his approval.

## Not covered

A `native-process` endpoint for local agent CLIs (Syachi `agent continue` and local `agent launch`, its D2-D4),
SFTP rename, delete, chmod and recursive transfer, ProxyJump,
bounded batch consent for repeated reads (AWAI-3276), and any Windows or Linux desktop host. The wording is the
draft `CLIENT_CONSENT_TEXT` and needs Legal like the rest of it.
