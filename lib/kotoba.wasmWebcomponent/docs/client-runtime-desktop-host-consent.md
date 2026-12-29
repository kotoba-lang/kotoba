# Desktop host consent and the `ssh` endpoint kind

Tracking: [JUN-1575](https://linear.app/kotobalabs/issue/JUN-1575) (Syachi SSH/CLI design PR 5); SFTP and remote
agent launch: [JUN-1597](https://linear.app/kotobalabs/issue/JUN-1597); host self-update:
[JUN-1602](https://linear.app/kotobalabs/issue/JUN-1602); local agent CLI (`native-process`):
[JUN-1592](https://linear.app/kotobalabs/issue/JUN-1592); scoped grant for continuing a conversation:
[JUN-1611](https://linear.app/kotobalabs/issue/JUN-1611).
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

## Host self-update (`transport: 'https'`, JUN-1602)

Tracking: [JUN-1602](https://linear.app/kotobalabs/issue/JUN-1602) (parent JUN-1601, Syachi updater). Source:
`src/kotoba-client-runtime.js`, section "JUN-1602". Vectors: `test/vectors/desktop-host-update-v1.json`, built by
`test/desktop-host-update-vectors.mts`. Tests: `node test/verify-client-desktop-update.mts`.

**Why it is needed.** Downloading an application artifact is an external operation (contract). The standing-update
exception covers apps a trusted host installed (the Itonami Store case), not the host updating itself. So a desktop
host that checks for, downloads and installs its own new version does each step as a host-executed operation under
this profile: a declared operation, a frozen plan, the canonical card, the in-memory ledger, used once.

```js
{ capability: 'app-update/check', service: 'github-releases', operation: 'check-update', consent: 'each-operation', disclosure, 'data-categories',
  endpoint: { transport: 'https', action: 'app-update-check',
    manifest: 'https://github.com/OWNER/REPO/releases/latest/download/latest.json',
    'redirect-origins': ['https://objects.githubusercontent.com', 'https://release-assets.githubusercontent.com'],
    'max-response-bytes': 65536, 'timeout-ms': 30000,
    'package-id': 'network.itonami.syachi', platforms: ['darwin-aarch64'],
    'publisher-key': { format: 'minisign', 'public-key': 'RW…' } } }
{ capability: 'app-update/install', service: 'github-releases', operation: 'install-update', consent: 'each-operation', disclosure, 'data-categories',
  endpoint: { transport: 'https', action: 'app-update-install',
    'artifact-origin': 'https://github.com', 'artifact-path-prefix': '/OWNER/REPO/releases/download/',
    'redirect-origins': [ …the same… ], 'max-response-bytes': 268435456, 'timeout-ms': 1800000,
    'package-id': 'network.itonami.syachi', platforms: ['darwin-aarch64'], 'publisher-key': { … the same … } } }
```

**Declaration rules** (`clientAppUpdateEndpointProblems`, plus the per-operation and descriptor rules):

- `target: 'desktop-tauri'` only (`update-requires-desktop-target`); no `scope` (`update-scope-not-allowed`), no page
  options such as an operation-level `redirect-origins`, `artifact` or body keys (`update-operation-has-page-options`);
  `disclosure.frequency: 'one-time'` (`update-frequency-must-be-one-time`). Nothing about an update is standing.
- **One fixed manifest URL.** The check reads exactly `manifest`: no template (`{{current_version}}`), query or
  fragment, ending in `.json` (`invalid-update-manifest`).
- **Bounded artifact URLs.** The install accepts only a URL on `artifact-origin` whose path starts with
  `artifact-path-prefix`, a directory of at least one segment (`invalid-update-artifact-origin`).
- **Update URLs are read as strings**, so every adapter reads them alike: `https://`, a lower-case public DNS name
  with two or more labels whose last label starts with a letter (never an IP literal, `localhost` or a local-network
  name), no port or user info, then a path of `[A-Za-z0-9._~/-]` without `.`, `..` or empty segments. No query,
  fragment or percent escapes.
- **Redirects.** `redirect-origins` lists at most 4 exact origins under the same host rule; no wildcard
  (`invalid-update-redirect-origins`). This is the contract's redirect rule: both requests are GET with no
  caller-chosen query. The host follows a redirect only to a declared origin or to the request's own origin, checks the
  final origin, and refuses any other. For the install, a redirect to the request's own origin must also keep the path
  under `artifact-path-prefix` (the plan carries it as `update.artifact['path-prefix']`), so a same-origin redirect
  cannot reach another repository's assets. The check's same-origin redirects are not bounded by a path (GitHub sends
  `releases/latest/download/…` to the tagged release's path); the manifest's offer is bound later by the install plan. GitHub release downloads redirect to `objects.githubusercontent.com` or
  `release-assets.githubusercontent.com`.
- Limits: manifest at most 1 MiB and 60 s; artifact at most 2 GiB and 1 h.
- `package-id` is a reverse-DNS id (the macOS bundle identifier / Tauri `identifier`); `platforms` are Tauri updater
  keys (`darwin-aarch64`, …).
- **A pinned publisher key.** `publisher-key` is `{ format: 'minisign', 'public-key' }`, the base64 line of the
  minisign `.pub` file (`RW…`, 42 bytes: `Ed`, key id, key). Before the publisher has a key, the app may declare
  `{ format: 'minisign', status: 'pending' }`: the descriptor is valid, and every plan is refused with
  `update-key-not-pinned`, so nothing connects. The key lives in the descriptor; the host must use exactly this key
  to verify, never one from elsewhere.
- Every update operation of one descriptor names the same package, platforms and key (`update-operations-disagree`).
- Update origins never enter the page `connect-src`, the release service may not be an app origin
  (`service-origin-is-app-origin`), and the page broker refuses these operations
  (`app update operations are run by the desktop host`).

**Requests and plans.** The host builds the request itself:

```js
{ 'request-id', selector, created-at,
  app: { 'package-id': <its own bundle id>, version: <its own version>, platform: <its own target> },   // host-derived
  args: {},                                                                                         // check
  args: { 'check-request-id', version, url, signature },                                            // install, from the manifest
  requester: { channel: 'ui', label } }
```

- **Only the app window starts an update** (`update-requires-ui`): a command-line client or an agent can never
  request one, so LocalAuthentication is never needed and the plan says `not-required`.
- Versions are `MAJOR.MINOR.PATCH`, digits only, no leading zeros, compared as numbers (`0.10.0` is above
  `0.9.12`). Pre-release and build suffixes are refused (`invalid-app`, `invalid-version`): adapters would otherwise
  need SemVer precedence rules they might read differently.
- Install: the target version must be strictly higher than the running one (`not-newer`); the URL must be declared
  (`artifact-url-not-declared`); the signature must be a minisign signature (`invalid-signature`: strict base64 of the
  four-line `.sig` file, algorithm `Ed` or prehashed `ED`) whose key id is the pinned key's (`signer-mismatch`).
  `check-request-id` names the check this manifest came from and differs from the request's own id. **The ledger
  enforces the link:** consuming an `app-update-check` approval opens a slot for that check; the host records what the
  manifest offered with `recordUpdateCheck(check-id, { version, url, signature })`, once, within
  `CLIENT_APP_UPDATE_CHECK_MS` (30 minutes) of the consume; an install plan is approved and consumed only for an unused
  slot holding exactly its `target-version`, `artifact.url` and `artifact.signature` (`update-check-mismatch`,
  `update-check-expired`). The first consumed install uses the slot: one check installs at most once.
- **Release notes are never in a plan or on a card.** They are remote text that could imitate the card's wording.

The plan has the common fields (`schema`, request id and time, selector, `transport: 'https'`, `action`, `limits`,
`lifetime: 'once'`, data categories, disclosure, requester, `local-authentication: 'not-required'`) and an `update`
object: `package-id`, `platform`, `current-version`, `publisher-key: { format, key-id }`, `redirect-origins`, and
`manifest` (check) or `check-request-id`, `target-version`, `artifact: { url, signature, key-id, path-prefix }` and
`install: 'replace-and-relaunch'` (install). The digest rule and the ledger are the ones above, unchanged.

**Two approvals, not one.** The check and the install are separate operations with separate cards, for three
reasons. (1) What the install card must show (the target version, the exact artifact URL, the signer) is not known
until the check has run; one approval up front would approve an artifact nobody has seen, which is what the
contract's operation-specific approval rules out. (2) The two send different data to different places: the check
reaches one manifest URL; the install reaches the asset origin and its redirect, and its effect (replacing the app
and restarting it) is of a different kind. (3) A person who only wants to know whether there is a new version can
check without agreeing to install. A check approval cannot start an install (vector
`check-approval-does-not-start-install`); denial of either sends nothing further.

**Host duties** (what an adapter such as Syachi does around the plan):

1. Check: after `consume`, GET exactly `plan.update.manifest`, following redirects only to declared origins, reading at
   most `max-response-bytes` within `timeout-ms`. From the manifest take only `version` and
   `platforms[<platform>].{url, signature}`; build the install request from them and the check's request id.
   Show a newer version only as "available"; nothing is downloaded yet.
2. Install: after `consume`, GET exactly `plan.update.artifact.url` under the same redirect rule (same-origin
   redirects under `artifact['path-prefix']`) and byte limit, then verify the downloaded bytes against **exactly
   `plan.update.artifact.signature`**, the signature the person approved, with the descriptor's pinned key: the
   signature over the bytes and the global signature over its trusted comment must both verify, and the key id must be
   `plan.update.artifact.key-id`. Never verify with a `.sig` fetched afresh, one from the manifest again, or any other
   signature from the same key: a release asset replaced after the approval (same version, re-signed) must not
   install. Signers bind the version into the trusted comment (`tauri signer sign --app-version`), and the host
   requires the signed version to equal `plan.update['target-version']`. A Tauri `latest.json` itself is not signed: its `version` is only a claim. So
   **before installing, the host also reads the package id and version from inside the signed artifact** (for a
   macOS `.app.tar.gz`, `Contents/Info.plist` `CFBundleIdentifier` and `CFBundleShortVersionString`) and installs only
   if they equal `plan.update['package-id']` and `plan.update['target-version']`. That stops an altered manifest from
   presenting an older signed build as a newer one. Any failure installs nothing.
3. Then replace the app and relaunch it. Log each step where the person can see it.
4. Never check on a timer or at launch: each check starts from the person's own action in the app window.

**Card (draft wording, ja/en; vectors carry the full text).** Check: 「Syachi が、新しい版があるかを確かめようとしています」,
recipient and country, the manifest URL, the redirect origins, 「操作: 新しい版があるかを確かめます。ダウンロードもインストールもしません。」,
package and platform, current version, the pinned key id, data, purpose, requester, lifetime; then
「確かめるだけです。新しい版が見つかっても、ダウンロードとインストールの前にもう一度たずねます。」, 「許可しない場合、接続しません。この許可は今回の 1 回だけです。保存しません。」
and the foreign-transfer line. Install: 「… が、新しい版をダウンロードしてインストールしようとしています」, the artifact URL, the
version change, the key id, the download size limit, and 「署名が固定された鍵と合わない場合、版が上がらない場合、パッケージが違う場合は、インストールしません。」
「新しい版は、このアプリが求める許可や、接続する先と操作を変えることがあります。この確認画面と、署名を確かめる鍵も新しい版のものに替わります。」
「インストールすると、このアプリは終了して、新しい版で起動し直します。保存していない作業は失われることがあります。」 English text is in
`CLIENT_CONSENT_TEXT.en`. Like the rest, it is a draft for Legal.

**Open questions for the owner.**

1. **Signature instead of a digest.** Contract line 39 asks a downloaded artifact to pin an immutable revision and
   verify a digest where the source provides one. Here the release service provides no digest the app could know in
   advance; the plan instead pins the exact minisign signature (over the bytes and the trusted comment with the
   version) from a key pinned in the descriptor, and the ledger binds it to the check's offer. Does a pinned
   signature satisfy line 39, or should a SHA-256 of the artifact also be carried (for example in a signed manifest)?
2. **A self-update replaces the consent gate.** Installing replaces the app's descriptor, its publisher key, its
   declared operations and this card: after the update, the new version decides what it asks for. The install card now
   says so (「新しい版は、このアプリが求める許可や、接続する先と操作を変えることがあります。…」), but it cannot show what will
   change, because the new descriptor is not known before the download. Whether a key rotation or a new operation
   needs more than this (for example showing the new descriptor before relaunch) is the owner's decision.

**Not covered.** Automatic or scheduled checks (that would be a standing approval for the host itself, which the
contract does not provide; the owner would have to extend the standing-update exception), pre-release channels,
delta updates, rollback, a signed manifest format, and Windows and Linux installers (the platform keys are accepted,
the host duties above are written for macOS).

## Local agent CLI (`transport: 'native-process'`, JUN-1592)

Tracking: [JUN-1592](https://linear.app/kotobalabs/issue/JUN-1592) (Syachi decision 13, deviations D2 to D4);
prompt-file input: [JUN-1608](https://linear.app/kotobalabs/issue/JUN-1608); host-minted new conversation ids and
stdin JSON line input: [JUN-1627](https://linear.app/kotobalabs/issue/JUN-1627). Source:
`src/kotoba-client-runtime.js`, section "JUN-1592". Vectors: `test/vectors/desktop-host-agent-v1.json`, built by
`test/desktop-host-agent-vectors.mts`. Tests: `node test/verify-client-desktop-agent.mts`.

**Why it is needed.** The desktop host starts a provider's agent CLI on this device (Syachi's menu 「新規 <CLI> チャット」
and 「新規ホームチャット」, `agent continue`, local `agent launch`). Nothing leaves the device through the host itself, but
the agent sends the prompt, the files and code it reads and its output to its inference provider. That is an external
operation under the contract: a fresh approval that names the service, the program, the operation and the data, on the
canonical card, bound to the plan digest, used once. The app never mints or keeps the approval.

```js
{ capability: 'agent/conversation-new', service: 'anthropic-claude-code', operation: 'new-conversation', consent: 'each-operation',
  disclosure: { recipient: 'Anthropic（Claude Code の推論サービス）', country: 'US', countryStatus: 'confirmed', 'country-name': 'アメリカ合衆国',
    'foreign-info-url': 'https://…', data: [ … ], 'special-care': false, purpose: '…', frequency: 'one-time' },
  'data-categories': ['prompts', 'files-read', 'agent-output'],
  endpoint: { transport: 'native-process', action: 'agent-conversation-new',
    agents: [{ id: 'claude-code', argv: ['claude', '-p', '--output-format', 'stream-json', '--verbose'], 'prompt-input': 'stdin' }],
    'cwd-kinds': ['worktree', 'folder'], 'max-prompt-bytes': 65536, 'max-output-bytes': 4194304, 'timeout-ms': 600000 } }
endpoint: { transport: 'native-process', action: 'agent-conversation-continue',
  agents: [{ id: 'claude-code', argv: ['claude', '-p', '--resume', ':conversation', '--output-format', 'stream-json', '--verbose'], 'prompt-input': 'stdin' }],
  'cwd-kinds': ['worktree', 'folder'], 'max-prompt-bytes': 65536, 'max-output-bytes': 4194304, 'timeout-ms': 600000 }
endpoint: { transport: 'native-process', action: 'agent-terminal', agents: [{ id: 'claude-code', argv: ['claude'] }], 'cwd-kinds': ['worktree'] }
```

**Three actions, three selectors.** `agent-conversation-new` (required now: one new conversation and its first
prompt), `agent-conversation-continue` (one more turn of a saved conversation) and `agent-terminal` (the agent CLI in a
terminal pane the person then drives). Each has its own endpoint shape, plan and digest, so an approval for one can
never start another: a request resolved against another action's operation is refused (`selector-mismatch`), and an
approval consumed with another plan's digest is burned (ledger vectors `continue-approval-does-not-start-new`,
`terminal-approval-does-not-start-new`, `ssh-session-approval-does-not-start-new`). The kind is the same, so the
declaration, card and host duties are shared.

**Declaration rules** (`clientAgentEndpointProblems`, plus the per-operation rules):

- `target: 'desktop-tauri'` only (`agent-requires-desktop-target`); no `scope` (`agent-scope-not-allowed`); no page
  options (`agent-operation-has-page-options`). The page broker refuses these operations
  (`agent operations are run by the desktop host`) and they never enter `connect-src`.
- **A closed set of agents.** `agents` declares 1-8 templates `{ id, argv, 'prompt-input' }` (`agent-terminal`: `{ id,
  argv }`). `argv[0]` is a fixed program name or absolute path under the `exec` rules: never a shell, `env`, an
  interpreter or another program that runs code from its arguments (`indirect-agent-program`). Every other word is a
  fixed literal (`[A-Za-z0-9._,:=@%+/-]`, no spaces, quotes or shell syntax; `invalid-agent`). There is one
  placeholder, `:conversation`, exactly once and only in `agent-conversation-continue` (or in a new template that
  declares `'new-conversation-id': 'host-uuid'`, JUN-1627, below); any other placeholder is a
  free-form argument and is refused (`unbounded-agent-argv`). Ids are unique (`duplicate-agent`).
- **The prompt is data, never argv.** `'prompt-input'` is `stdin`, `file` (JUN-1608) or `stdin-json-line` (JUN-1627,
  both below); any other value is
  `invalid-agent`. With `stdin` the host writes the prompt, UTF-8, to the process's standard input and closes it.
  No template can put a prompt into argv (`:prompt` is `unbounded-agent-argv`), and the host never builds a shell line.
- `cwd-kinds` lists which stored working folders the operation may use: `worktree`, `folder` (`invalid-agent-cwd-kinds`).
- Limits (conversation actions): `max-prompt-bytes` 1 to 262144, `max-output-bytes` 1 to 16 MiB, `timeout-ms` up to 1 h
  (`invalid-agent-limit`). `agent-terminal` takes none: the person drives the pane.
- **Disclosure.** The recipient is the inference provider, so its country may not be `pending`
  (`agent-recipient-unconfirmed`, as for the remote `agent-launch`); outside Japan it carries `country-name` and
  `foreign-info-url`, and the card shows the foreign-transfer line. One operation names one provider, so an app
  declares one operation per provider (the vectors: Anthropic, OpenAI and a provider in Japan).
- **Data categories.** The operation must declare at least `prompts`, `files-read` and `agent-output`; a continued
  conversation also `conversation-history` (`agent-data-categories-incomplete`). The disclosure's `data` lists say the
  same in words.
- **Frequency: `one-time` (`agent-frequency-must-be-one-time`). Decision: one approval per turn, not per
  conversation.** Every turn sends a new prompt the person has not seen on any earlier card, plus whatever the agent
  then reads; an approval for a whole conversation would be a standing approval over future prompts and reads, which
  the contract's fresh, operation-specific approval rules out and which this in-memory, use-once ledger cannot hold.
  So `agent-conversation-new` covers the first turn, and each later turn is an `agent-conversation-continue` card
  (Syachi's agent-continue already shows a card before every turn, JUN-1598). A terminal pane is one approval for the
  pane (`lifetime: 'process'`, like an ssh session's `connection`): what the person types into it is the person's own
  act, as in their own ssh pane, and the card says so.
  JUN-1611 adds one bounded exception for later turns of a saved conversation: the scoped grant below. Each turn still
  has its own plan, digest and receipt; the grant replaces only the card, within an exact scope.

**Prompt in a file (`'prompt-input': 'file'`, JUN-1608).** Some agent CLIs read the prompt only from a file named
on the command line (for example `--prompt-file <path>`), not from standard input. Such an agent declares
`'prompt-input': 'file'`, and its argv holds the fixed word `:prompt-file` exactly once, as a whole word after `argv[0]`:

```js
agents: [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' }]
// agent-conversation-continue: both placeholders
agents: [{ id: 'file-agent', argv: ['/opt/example/bin/example-agent', 'exec', '--json', '--session-id', ':conversation', '--prompt-file', ':prompt-file'], 'prompt-input': 'file' }]
```

- Declaration rules (`invalid-agent-prompt-file`): a `file` template without `:prompt-file`, with it twice, with it
  inside another word (`--prompt-file=:prompt-file`) or as `argv[0]`; a `stdin` template that holds `:prompt-file`
  anywhere (whole word or inside a word); an `agent-terminal` template that holds it (a pane has no prompt). An
  `agent-terminal` template with `'prompt-input'` stays `invalid-agent`. Every other rule (program, literals,
  `:conversation`, free placeholders) is the same as for `stdin`.
- The request is unchanged: the caller gives only the prompt. A path, file name, file content or argv from a caller
  is refused (`invalid-args`), and the prompt rules and `max-prompt-bytes` are the same.
- The plan keeps `:prompt-file` in `agent.argv` (the path is chosen by the host after approval, so it is never in
  the plan or the digest), sets `agent['prompt-input']` to `file`, and adds `agent['prompt-bytes']` (the UTF-8 byte
  length) and `agent['prompt-sha256']` (`sha256:` + lowercase hex of those bytes) next to the whole `prompt`. The
  digest therefore covers exactly that prompt passed that way: an approval for a file plan never starts the stdin
  plan of the same prompt or a file plan of another prompt (ledger vectors `file-approval-does-not-start-stdin`,
  `stdin-approval-does-not-start-file`, `file-approval-for-one-prompt-not-another`). Stdin and terminal plans have
  neither key and keep their bytes.
- The card adds one line after the prompt line: 「指示の渡し方: 一時ファイル（N バイト）。:prompt-file はそのファイルの場所に
  置き換わり、終わったら消します。」; 詳細 shows the prompt, its byte length and its SHA-256.
- **Host duties for a file plan** (in addition to the ones below):
  1. After a successful `consume`, create a new directory for this one run inside a host-private directory (mode
     0700, owned by the host user, not the shared temporary directory, not inside the working folder or any folder
     the agent is pointed at), and in it create the prompt file with `open(O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW
     | O_CLOEXEC, 0600)` under an unpredictable name. If either already exists or is a link, start nothing.
  2. Write exactly the UTF-8 bytes of `plan.agent.prompt` (no BOM, no added newline), then check that the count is
     `plan.agent['prompt-bytes']` and the SHA-256 is `plan.agent['prompt-sha256']`; on a mismatch, delete the file and
     start nothing. Close the write handle before the spawn.
  3. Replace the one argv word `:prompt-file` with the file's absolute path (the path has no space and never starts
     with `-`); every other word is passed as the plan says. Start the process with standard input closed (or
     `/dev/null`), never with the prompt on it.
  4. Delete the file and its run directory on every exit path: normal exit, error exit, kill at `timeout-ms` or
     `max-output-bytes`, spawn failure, a check that failed before the spawn, and cancellation. On start, the host
     removes any run directory a crash left behind. A file or path is never reused for another run, another turn or
     another agent.
  5. The path is not shown on the card, not written to the audit row and not sent back to the page or the requester.
- The research behind this kind (which CLIs take the prompt only from a file) is in JUN-1608. The vectors use a
  synthetic program; the argv of a real CLI belongs in the app's own declaration, checked against that CLI.

**New conversation with a host-minted id (`'new-conversation-id': 'host-uuid'`, JUN-1627).** Some agent CLIs start a
new conversation under an id the caller names (for example `--session-id <uuid>`) and print nothing the host could
read it back from. Such a template in `agent-conversation-new` declares `'new-conversation-id': 'host-uuid'` and holds
`:conversation` exactly once:

```js
agents: [{ id: 'session-agent', argv: ['/opt/example/bin/session-agent', 'exec', '--session-id', ':conversation', '--prompt-file', ':prompt-file'],
  'prompt-input': 'file', 'new-conversation-id': 'host-uuid' }]
```

- Declaration rules: the key only on an `agent-conversation-new` template and only with the value `host-uuid`
  (`invalid-agent`); such a template must hold `:conversation` exactly once (`invalid-agent`); a new template that holds
  `:conversation` without the key stays `unbounded-agent-argv`.
- The request for that agent is `{ agent, cwd, conversation: { id, label }, prompt }`: the host mints `id` as a new
  lowercase UUID v4 (`[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`) before it shows the card and
  keeps the same id for the rebuild after Allow. A request without it is `invalid-args`; another id form is
  `invalid-agent-conversation`; a request for an agent without the key that names a conversation stays `invalid-args`.
- The plan resolves `:conversation` to that id, keeps `conversation: { id, label }` and adds
  `agent['new-conversation-id']: 'host-uuid'` (other plans have no such key and keep their bytes). The card adds
  「新しい会話の ID: … （この端末が作った ID です。続きを送るときにも使います）」 after the operation line. Another id is another
  digest (ledger vector `host-id-approval-for-one-id-not-another`).
- Host duty: mint the id with a cryptographic random source, never reuse it and never take it from a caller; after
  the run, store the conversation under that id, so a later turn is an ordinary `agent-conversation-continue`. A plan
  with a conversation is never an automation (the automation grant requires `conversation: null`).

**Prompt as one JSON line on stdin (`'prompt-input': 'stdin-json-line'`, JUN-1627).** Some agent CLIs read the prompt
only as a structured event on standard input (for example a stream-JSON input mode). Such a template declares
`'prompt-input': 'stdin-json-line'` and a `'stdin-envelope'`: a JSON object in which exactly one value is the string
`:prompt`:

```js
agents: [{ id: 'line-agent', argv: ['/opt/example/bin/line-agent', '--input-format', 'stream-json', '--output-format', 'stream-json', '-p='],
  'prompt-input': 'stdin-json-line', 'stdin-envelope': { event: 'user', message: { role: 'user', content: ':prompt' } } }]
```

- Declaration rules (`invalid-agent-stdin-envelope`): the envelope is a non-empty object of at most depth 4 and 16 keys
  per object; keys match `[A-Za-z][A-Za-z0-9_-]{0,31}`; values are non-empty objects, booleans, or printable-ASCII
  strings of at most 128 characters (no numbers, arrays or `null`); exactly one value is `:prompt` and no other string
  contains it; its canonical JSON is at most 1024 bytes. `stdin-envelope` is required with `stdin-json-line` and
  refused with any other `prompt-input` (`invalid-agent`). The argv rules are the same as for `stdin`.
- The request is unchanged; an envelope from a caller is `invalid-args`. The plan sets `prompt-input` to
  `stdin-json-line` and carries `stdin-envelope`, so the digest covers the exact envelope; the scoped grant's scope
  includes it. The card adds 「指示の渡し方: 標準入力に、宣言された形の JSON 1 行で渡します（:prompt が指示に置き換わります）。」;
  詳細 shows the envelope.
- Host duty: write exactly `clientAgentStdinLine(plan)` (the envelope with `:prompt` replaced by `plan.agent.prompt`,
  canonical JSON with sorted keys and no spaces, then one LF) to standard input and close it. The vectors carry that
  line as `stdin-line` for every such plan; a host port must produce the same bytes.

**Requests and plans.** The host builds the request:

```js
{ 'request-id', selector, 'created-at',
  args: { agent, cwd: { kind: 'worktree' | 'folder', id, label }, prompt },                       // agent-conversation-new
  args: { agent, cwd, conversation: { id, label }, prompt },                                      // agent-conversation-continue,
                                                                                                  // or new with a host-uuid agent
  args: { agent, cwd },                                                                           // agent-terminal
  requester: { channel, label } }                                                                 // host-derived
```

- `agent` is a declared id; a path, argv, flags or environment from a caller are refused (`undeclared-agent`,
  `invalid-args`).
- `cwd` is a worktree or folder **the host stores**, by id (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`, the SFTP destination
  rule) and the host's label; a raw path, `~` or a string is refused (`invalid-agent-cwd`); a kind the operation did
  not declare is `agent-cwd-not-declared`. 「新規ホームチャット」 is a `folder` the host stores (for example id `home`).
- `conversation` is a saved conversation the host stores, by id (`[A-Za-z0-9][A-Za-z0-9_-]{0,127}`, so it never starts
  with `-` and holds no `/` or space) and label (`invalid-agent-conversation`). The id replaces `:conversation`.
- `prompt` (`clientAgentPromptProblem`): text with at least one non-space character; tab, CR and LF are allowed; NUL and
  other C0 and C1 controls (terminal escapes), bidi-override, isolate and zero-width characters (they could make the
  card show other text than is sent) and lone surrogates are refused (`invalid-agent-prompt`); at most the declared
  `max-prompt-bytes` UTF-8 bytes (`agent-prompt-too-long`).
- LocalAuthentication is `required` for every channel but `ui`, exactly as for ssh (Decision 3).

The plan has the common fields (`schema`, request id and time, selector, `transport: 'native-process'`, `action`,
`data-categories`, `disclosure`, `requester`, `local-authentication`), `limits` (`null` for `agent-terminal`),
`lifetime` (`once`, or `process` for `agent-terminal`) and an `agent` object: `id`, the resolved `argv`,
`prompt-input` (`stdin`, `file`, `stdin-json-line` or `none`), `cwd: { kind, id, label }`, `conversation` (or `null`) and the whole
`prompt` (or `null`); a `file` plan also has `prompt-bytes` and `prompt-sha256`; a `stdin-json-line` plan has `stdin-envelope`; a host-uuid plan has `new-conversation-id`. The digest covers the prompt, the agent, the argv and the folder, so an approval for one agent, folder,
conversation or prompt is never one for another (ledger vectors `approval-for-one-cwd-not-another`,
`approval-for-one-agent-not-another`, `approval-for-one-provider-not-another`). The digest rule and the ledger are
the ones above, unchanged; `end` closes a terminal approval when the pane closes.

**Card (draft wording, ja/en; vectors carry the full text).** Title 「… が、この端末でエージェントを動かそうとしています」;
the operation with the argv joined by spaces (unambiguous: no word holds a space); the working folder by label; for a
conversation turn the prompt's length in Unicode code points and its first 80 code points on one line (tab, CR, LF
and space runs folded to one space; the whole prompt is behind 詳細を見る); recipient and country, data, purpose,
requester, lifetime. Then: the agent sends the prompt, the files and code it reads and command output to the
recipient, and this app cannot limit what it sends; for a continued conversation, the earlier messages may be sent
again; the program is whatever `argv[0]` the host found on this device, unchecked; what the agent sends to other
services through its tools is not covered; this permission covers this one instruction (or starts this agent once);
the LocalAuthentication line for non-UI requests; 「許可しない場合、エージェントを起動せず、何も送りません。」; the
foreign-transfer line.

**Host duties** (what an adapter such as Syachi does around the plan):

1. Resolve `plan.agent.cwd` from the host's own store (worktree or folder id) and `argv[0]` to the installed program
   the host itself found; never take either from a caller. After Allow, rebuild the plan from live state and consume
   with that digest: a changed program, folder, conversation or prompt is another plan and starts nothing.
2. Spawn `plan.agent.argv` as an argument array with no shell, in that folder. For `stdin`, write exactly
   `plan.agent.prompt` and close standard input; for `stdin-json-line`, write exactly `clientAgentStdinLine(plan)` and close it; for `file`, follow the prompt-file duties above; for a conversation action stop reading after `max-output-bytes` and
   kill the process after `timeout-ms`.
3. Start nothing without a successful `consume`; write the audit row first. The card states what the host could tell
   about the endpoint; reading the CLI's configured endpoint (Syachi D4) stays a host duty and does not change the
   declared recipient.

**Not covered.** A standing or per-conversation approval (except the scoped grant for `agent-conversation-continue` and the automation grant, below); agent CLIs with free-form arguments, a caller-chosen
program or environment; a prompt in argv; a prompt file the caller names or keeps; what the agent sends through its own tools; Windows and Linux hosts.

## Scoped grant for continuing a saved agent conversation (JUN-1611)

Owner decision 2026-12-06 ([JUN-1596](https://linear.app/kotobalabs/issue/JUN-1596), comment 5aade9e1): reading the
full card before every turn of a saved conversation is redundant, so the person may issue a **scoped grant** (a
`ConsentGrant`) on the full card. Later turns of that one conversation then run without a card, inside an exact scope,
until a bounded expiry and use limit. Every run is still recorded. This is the bounded exception the contract names
([app-environment-contract.md](app-environment-contract.md)); everything outside it keeps the fresh, use-once
approval above. Source: `src/kotoba-client-runtime.js` (section "JUN-1611"). Vectors:
`test/vectors/desktop-host-grant-v1.json` (`node test/desktop-host-grant-vectors.mts --write`). Tests:
`node test/verify-client-desktop-grant.mts`.

**Objects.**

| Object | What it is | Where it lives in the scope |
|---|---|---|
| Agent | the declared agent id, its resolved argv and prompt input, and the SHA-256 of the CLI binary the host found (`binary-sha256`, measured by the host) | `agent`, `binary-sha256` |
| Destination | the service (selector) and the operator (`disclosure.recipient`); the country (`country`, `countryStatus`, `country-name`) | `selector`, `destination`, `country` |
| DataCategory | the operation's data categories (sorted, unique) | `data-categories` |
| Workspace | the stored worktree or folder id (`kind`, `id`; never a path, never the label) | `workspace` |
| Conversation | the stored conversation id | `conversation` |
| Disclosure | `{ version, sha256 }`: the host's label for the card wording it showed, and `sha256` over `{ disclosure, data-categories }` of the plan (`clientConsentDisclosure`) | `disclosure` |
| ConsentGrant | `{ schema, grant-id, issued-at, expires-at, use-limit, uses, revoked-at, scope, scope-digest, issued-from }` | — |
| OperationRequest | one turn: request id, plan digest, time, action, prompt UTF-8 byte length and prompt SHA-256 | `receipt.request` |
| ConsentReceipt | one per run, also for issue and revoke: `{ schema, seq, at, event, request, basis, outcome, reason, previous }` | — |

The scope also binds `requester-channel` (`ui` only) and the operation's `limits`. Labels, the prompt, the request id
and its time are **not** in the scope: they change every turn, and the receipt records them (the prompt only by size
and hash). `clientConsentGrantScope(plan, { 'binary-sha256', 'disclosure-version' })` builds the scope and
`clientConsentGrantScopeDigest(scope)` its digest: `sha256:` + hex SHA-256 of UTF-8
(`kotoba.desktop-consent.grant-scope.v1` + LF + canonical JSON). Disclosures and receipts use the same rule with
`kotoba.desktop-consent.disclosure.v1` and `kotoba.desktop-consent.receipt.v1`.

**Links.** A grant covers one Agent (with its binary hash), one Destination and country, one set of DataCategories, one
Workspace and one Conversation, and acknowledges one Disclosure at one version. An OperationRequest is either under a
grant (it matches every scope field) or out of scope (escalated to the full card). A receipt records one request and
names the grant (`basis.kind: 'grant'`, with grant id, scope digest, expiry, use number and limit) or the full-card
approval (`basis.kind: 'full-card'`, `approval-id` = the request id the card approved).

**Actions.**

- **acknowledgeDisclosure.** The disclosure is acknowledged on the full card. A grant names the disclosure version and
  hash it was issued under; when either changes, the next request escalates (`disclosure-changed`) and the person reads
  the full card again. The host bumps the version whenever the card wording it shows changes.
- **issueGrant** (`store.issue(result, choice, context)`). Only from the full card of an `agent-conversation-continue`
  plan from the host's own UI (`requester.channel: 'ui'`), approved on the host surface, with
  `local-authentication-result: 'passed'` (Touch ID or the device password) for every grant, and with a scope choice
  the person made on that card: `{ 'grant-id', 'expires-in-ms', 'use-limit' }`. Expiry is 1 minute to 24 hours, the use
  limit 1 to 100 (draft bounds for the owner); both are printed on the card (`clientConsentGrantCard`, draft ja/en). The
  scope itself is computed from the plan and the host's measurements, never taken from a caller: a choice with any other
  key is `invalid-grant-choice`. One approval issues at most one grant (`duplicate-grant-request`), and only while it
  is fresh: the plan's `created-at` is not after the host clock and at most `CLIENT_DESKTOP_PENDING_MS` +
  `CLIENT_DESKTOP_START_MS` before it (`approval-stale`). The issuing turn runs as an ordinary full-card approval
  (recorded with `recordFullCard`) and does not count as a use; its request id never runs under the grant.
- **runUnderGrant** (`store.run(grantId, plan, context)`). No card. The store checks the match, increments `uses` and
  writes a `run-under-grant` receipt in one synchronous step, and returns it; the host makes that receipt durable
  **before** it spawns. A request id is accepted once (`duplicate-request`).
- **escalate.** No match writes an `escalated` receipt with the reason and returns it; the host then shows the full card
  for the same request. Its answer is recorded with `recordFullCard(plan, 'approved' | 'denied')`. An escalation never
  counts a use. Deny sends nothing and starts nothing. A request id decided on the full card, approved or denied,
  never runs under a grant afterwards (`duplicate-request`).
- **revokeGrant** (`store.revoke(grantId)`). The person's act in the host's settings; immediate. A revoked grant never
  matches again (`grant-revoked`); revoking twice is `already-revoked`.
- **reviewLedger** (`store.review()`). The grants, every receipt and the ledger head digest. Each receipt names the
  digest of the one before (`previous`), so the head covers the whole ledger. Receipts hold no prompt text and no labels.

**State machine.**

```
              issue (full card + LocalAuthentication + scope choice)
   (none) ─────────────────────────────────────────────────────────▶ active ──run (match)──▶ active (uses + 1)
                                                                     │  │  │
                                       uses = use-limit ─────────────┘  │  └──── now ≥ expires-at ───▶ expired
                                                  ▼                     │
                                               used-up        revoke ───┴──────────────────────────▶ revoked
   expired, used-up and revoked are final: every request escalates to the full card.
   Any request that does not match escalates without changing the grant.
```

**Matching** (`clientConsentGrantMatch(grant, plan, context, at)`): exact on every scope field. The first reason that
applies, in this order (`CLIENT_CONSENT_GRANT_ESCALATIONS`), is returned:

| Reason | When |
|---|---|
| `new-conversation` | the request starts a new conversation: `agent-conversation-new` is never grantable |
| `terminal-not-grantable` | `agent-terminal` is never grantable |
| `action-not-grantable` | any other action (ssh, sftp, agent-launch, self-update, page operations) |
| `category-not-grantable` | a data category outside `CLIENT_CONSENT_GRANT_CATEGORIES` (`prompts`, `files-read`, `agent-output`, `conversation-history`, `client-address`): credentials, keys, payment, Keychain and anything new are never grantable |
| `requester-not-grantable` | a CLI, pane or agent request: they keep the full card with a fresh LocalAuthentication check (Decision 3) |
| `grant-unknown` | no grant with that id |
| `grant-invalid` | the stored scope does not hash to its scope digest, or a stored bound (expiry span, use limit, uses, revocation time) is malformed or out of bounds |
| `grant-revoked`, `grant-expired` (`at ≥ expires-at`, or `at < issued-at`), `grant-used-up` (`uses ≥ use-limit`) | as named |
| `selector-changed` | another capability, service or operation |
| `conversation-changed` | another conversation id (checked before the agent, whose argv holds it) |
| `agent-changed` | another agent id, argv or prompt input |
| `binary-changed` | another or missing CLI binary hash |
| `destination-changed` | another operator (recipient) |
| `country-changed` | another country, country status or country name |
| `data-categories-changed` | another set of data categories |
| `folder-changed` | another stored worktree or folder id (a renamed label still matches) |
| `disclosure-changed` | another disclosure version or text hash |
| `limits-changed` | other prompt, output or time limits |
| `scope-changed` | any remaining difference of the scope digest |

**Host duties.**

1. **The host alone holds grants.** It stores grants and receipts only in host-private storage, sealed (encrypted and
   integrity-protected at rest with a host key that app code cannot read), and never exports them: no grant, scope,
   grant id or receipt is passed to the app page, a bot, a CLI or an agent, and none of them can mint, persist, widen or
   extend one. A grant is looked up by the id the host stored; a grant object from anywhere else is never trusted.
2. **Measure, then match.** Before matching, rebuild the plan from live state (as for every desktop plan), measure the
   SHA-256 of the CLI binary it will start (`argv[0]` as resolved on this device) and pass the disclosure version of the
   card wording it currently ships. The binary it then starts must be the file it hashed.
3. **Receipt before spawn.** Call `run` only immediately before the spawn; start the process only after it returned
   `ok: true` and the receipt is durable. If the spawn fails afterwards, the receipt stays (the use is spent).
4. **Atomic use.** Check expiry and the use limit and increment `uses` in one step (one transaction in a persistent
   store); two runs never take the same use.
5. **No match sends nothing.** On escalation or denial, start nothing and send nothing; show the full card for the
   request and record its answer with `recordFullCard`.
6. **Revocation and review** are in the host's own settings (for example 「設定 › 許可の記録」), with the grants, their
   expiry, uses and limit, and every receipt. Revocation is effective before the next `run` returns.
7. **Wall clock.** `issued-at`, `expires-at` and receipt times are the host's clock in ms; a clock moved backwards does
   not extend a grant: a time before `issued-at` is `grant-expired`, and a grant whose stored span exceeds the bound is
   `grant-invalid`. A host should also count elapsed time with a monotonic clock while it runs and expire the grant
   on whichever of the two passes first.

**Not covered.** Conversation grants for any action other than `agent-conversation-continue` (scheduled automation
runs have their own grant kind, below); grants for CLI, pane or agent
requesters; grants that cover more than one conversation, folder, agent or provider; extending or widening a grant
(a new scope is a new full card); Windows and Linux hosts. The bounds and wording are drafts for the owner and Legal.

## Automation grant: scheduled runs of an imported automation (JUN-1614)

Owner decisions 2026-12-06 part 3 ([JUN-1596](https://linear.app/kotobalabs/issue/JUN-1596), comment 54ed6ff7;
[JUN-1614](https://linear.app/kotobalabs/issue/JUN-1614)): the automations a host imported once from Orca run on their
schedule only under an **automation grant**, a second grant kind next to the conversation grant above. It is the
bounded exception the contract names for automations; everything else keeps the full card. Source:
`src/kotoba-client-runtime.js` (section "JUN-1614"). Vectors: `test/vectors/desktop-host-grant-automation-v1.json`
(`node test/desktop-host-grant-automation-vectors.mts --write`). Tests: `node test/verify-client-desktop-automation-grant.mts`.

**Runtime independence (owner correction 2026-12-06).** Syachi is an Orca clone and never depends on Orca at runtime:
no call to Orca's process, API or CLI and no read of Orca's live data files. The Orca import is a one-time migration
that reads Orca's data files read-only and writes Syachi's own records (automations, transcript paths, bots). After
that, everything below works only on Syachi's records. This applies to automations, transcript imports and all UI.

**What runs.** One scheduled run is one `agent-conversation-new` operation the app declared (each run is a new
conversation), with the automation's stored prompt and stored folder. The host builds its plan with
`clientAutomationRunPlan(operation, request)`:

```js
{ 'request-id', selector, args: { agent, cwd: { kind, id, label }, prompt },
  automation: { id, label, trigger, 'due-at' },              // the host's stored automation, and this due time
  requester: { channel: 'scheduler', label },                 // host-derived
  'created-at' }
```

The plan is the agent plan (every agent, folder, prompt and limit rule above applies) with `requester.channel:
'scheduler'`, `local-authentication: 'grant'` and an `automation` object. **The `scheduler` requester is valid only
here and only under an automation grant**: `clientDesktopOperationPlan` keeps refusing it (`invalid-requester`), a
scheduler plan is never shown on a card and never consumed by the approval ledger, and a scheduler plan for any other
operation is `not-an-automation`. A conversation grant never covers a scheduler plan (`new-conversation`).

**Trigger rule** (`clientAutomationTriggerProblem`; stored and matched exactly, never normalized):
`{ kind: 'interval', 'every-minutes' }` (5 to 10080), `{ kind: 'daily', at: 'HH:MM', 'time-zone' }`,
`{ kind: 'weekly', days: [mon … sun, in order, unique], at, 'time-zone' }`, `{ kind: 'cron', expression, 'time-zone' }`
(five fields of `[0-9*/,-]`). The time zone is an IANA name or `UTC`. `clientAutomationTriggerText` gives the words.

**Scope** (`clientAutomationGrantScope(plan, context)`, digest domain `kotoba.desktop-consent.automation-grant-scope.v1`):

| Field | What it binds |
|---|---|
| `kind`, `action`, `selector` | `automation`, `agent-conversation-new`, capability, service and operation |
| `automation` | the stored automation id |
| `trigger` | the stored trigger rule, exactly |
| `prompt-sha256` | `sha256:` + hex SHA-256 of the stored prompt's UTF-8 bytes |
| `agent`, `binary-sha256` | agent id, argv, prompt input, and the CLI binary hash the host measured |
| `destination`, `country` | service and operator (recipient); country, status and name |
| `data-categories` | sorted, unique; only `CLIENT_CONSENT_AUTOMATION_CATEGORIES` (`prompts`, `files-read`, `agent-output`, `client-address`) are grantable |
| `workspace` | the stored worktree or folder id (never a path or label) |
| `disclosure` | the disclosure version and hash (as for conversation grants) |
| `requester-channel` | always `scheduler` |
| `limits` | prompt, output and time limits |

Labels, the request id, the time and the due time are not scope. The full-card plan the person approves in the app
and every unchanged scheduled run compute the same scope (vector `scopes`). Expiry and use limit are the grant's.

**Issue** (`ledger.issueAutomation(result, choice, context)`). Only from the full card of the automation's `ui` plan
(an ordinary `agent-conversation-new` plan of the stored prompt in the stored folder, approved on the host surface)
with `local-authentication-result: 'passed'` (Touch ID or the device password), from a fresh approval (same windows
as conversation grants), and with the person's choice `{ 'grant-id', 'expires-in-ms', 'use-limit' }`: expiry 1 minute
to 30 days in whole minutes, 1 to 1000 runs (draft bounds for the owner), printed exactly by
`clientAutomationGrantCard` (draft ja/en, with the schedule, the prompt digest, the program hash and "runs only while
the app is open; missed times are not run later"). `context` is `{ 'binary-sha256', 'disclosure-version', automation:
{ id, label, trigger } }` from the host's own store. One approval issues one grant; a newer grant for the same
automation supersedes an active older one (a `grant-revoked` receipt with reason `superseded`).

**Run** (`ledger.runAutomation(grantId, plan, context)`, `context` = `{ 'binary-sha256', 'disclosure-version' }`). The
ledger first checks the due time, before any grant is looked at (`CLIENT_AUTOMATION_DUE_REFUSALS`): a due time later
than now is `not-yet-due`; one more than `CLIENT_AUTOMATION_RUN_GRACE_MS` (one minute, draft bound) in the past is
`missed-not-replayed`; one at or before a due time of the same automation that already ran under a grant or was
recorded as skipped is `due-time-already-handled`. Each writes an `automation-skipped` receipt with that reason,
starts nothing and spends no use, so a host bug cannot replay a missed run or run one due time twice. Then the
match, the use and an `automation-run` receipt happen in one synchronous step; the host spawns only after `ok: true`
and a durable receipt. A request id runs once. Matching (`clientAutomationGrantMatch`) is exact; the first reason that
applies (`CLIENT_CONSENT_AUTOMATION_ESCALATIONS`) is returned:

| Reason | When |
|---|---|
| `not-an-automation` | not an `agent-conversation-new` or (JUN-1647) `agent-conversation-continue` plan with a stored automation (terminal, ssh, update, page operations), or the grant's action differs |
| `requester-not-grantable` | not the `scheduler` requester: a run the person starts in the app always has the full card |
| `category-not-grantable` | credentials, keys, payment, Keychain or any other category outside the list |
| `grant-unknown` | no grant: **an automation without a grant never runs** |
| `grant-kind-mismatch` | a conversation grant |
| `grant-invalid` | scope does not hash to its digest, or a stored bound is malformed or out of bounds |
| `grant-revoked`, `grant-expired`, `grant-used-up` | as for conversation grants |
| `selector-changed`, `automation-changed`, `schedule-changed`, `prompt-changed`, `precheck-changed`, `conversation-changed`, `agent-changed`, `binary-changed`, `destination-changed`, `country-changed`, `data-categories-changed`, `folder-changed`, `disclosure-changed`, `limits-changed`, `scope-changed` | the named scope field differs |

**Escalation means the scheduled run does not happen.** No match writes an `escalated` receipt and starts and sends
nothing; nobody is asked at that moment, because the run is unattended. The automation's status becomes
`needs-approval`, and the next time the person opens the automation in the app, the host shows the full card for a
`ui` plan; a new grant needs that card and LocalAuthentication again. An escalation never counts a use.

**Host duties.**

1. Custody as for conversation grants (host duty 1 above): sealed host-private storage; no grant, scope or receipt
   leaves the host; app, bot, CLI and agent code cannot mint, persist, widen or see one.
2. **Only while the app is open.** The scheduler runs inside the host process while Syachi is open; there is no
   launch agent, login item or background daemon for automations.
3. **No replay of missed runs.** A due time that passed while the app was closed (or asleep) is not run later. On
   start the host writes at most one `automation-skipped` receipt per automation with reason `app-closed` (status
   `missed`) and computes the next due time from now. The ledger enforces this too (the due-time refusals above). A due time reached while the previous run of the same
   automation is still running is skipped with reason `still-running` (status `skipped`). Neither spends a use.
4. **Measure, then match, receipt before spawn, atomic use** as host duties 2 to 4 above, with `runAutomation`.
5. **lastRunStatus.** After each receipt the host stores `clientAutomationRunStatus(receipt)` on the automation
   (`started`, `needs-approval`, `missed` for `app-closed` and `missed-not-replayed`, `skipped` for `still-running`,
   `not-yet-due` and `due-time-already-handled`); the exit result of a started run is the host's own record.
6. The automation's stored prompt, folder, agent and trigger are the host's records (imported once from Orca, then
   edited only in Syachi). Any change of them, of the binary or of the disclosure version escalates.

**One chain.** `createClientConsentLedger` holds conversation grants, automation grants and transcript imports in one
receipt chain (receipt schema `kotoba.desktop-consent.receipt.v1`, `previous` links, one head). Its `issue`, `run`,
`recordFullCard`, `revoke` and `review` behave exactly as `createClientConsentGrantStore` (the verifier replays every
JUN-1611 vector through it); that store is unchanged.

### Orca parity: once, continuation and precheck (JUN-1647)

Owner decisions 2026-12-08 on [JUN-1637](https://linear.app/kotobalabs/issue/JUN-1637) (D-PRECHECK=host, approved
together with this change to the canonical contract;
[JUN-1647](https://linear.app/kotobalabs/issue/JUN-1647)). Three additions let the automations imported from Orca
keep running in Syachi. Nothing else above changes. A scope without a precheck or a conversation has the same fields
and digest as before (the earlier `scopes`, `grant` and `run-plans` vectors keep their bytes).

**Once.** `CLIENT_AUTOMATION_TRIGGER_KINDS` gains `{ kind: 'once', at: 'YYYY-MM-DDTHH:MM', 'time-zone' }`: one due
time, local to the zone. The host computes the due time. The ledger's due-time refusals apply unchanged, so a once
automation runs at most once (`due-time-already-handled`), and a once time that passed while the app was closed is
missed and is not replayed.

**Continuation.** `CLIENT_CONSENT_AUTOMATION_ACTIONS` is `['agent-conversation-new', 'agent-conversation-continue']`.
A scheduled run may continue one stored conversation, which is how an automation that Orca ran in a bot's chat keeps
posting there. The run plan's `args` holds `conversation: { id, label }` as for any continuation. The scope gains
`conversation: { id }`; it never holds the label. The `conversation-history` category becomes grantable, because a
continuation declares it. A new-conversation grant never covers a continuation, and a continuation grant never covers
a new conversation (`not-an-automation`: the action differs). A different conversation escalates with
`conversation-changed`, which is checked before `agent-changed` because the conversation id is also in the argv.
Continuing a conversation of an Orca-managed account still needs the transcript import below first. Its full card is
the person's, never the scheduler's.

**Precheck.** A stored automation may hold `precheck: { command, 'timeout-seconds' }`
(`clientAutomationPrecheckProblem`: 1 to 4096 UTF-8 bytes, no NUL, not blank; 1 to 600 seconds). The scope gains
`precheck: { 'command-sha256', 'timeout-seconds' }` and never holds the command text. The full card shows the command
in full. A changed, added or removed precheck escalates with `precheck-changed`. The host runs it as follows:

1. `ledger.matchAutomation(grantId, plan, context)` is a read-only match. It writes no receipt and spends no use.
   If it is not `ok`, the host does not run the precheck and calls `runAutomation`, which writes the escalation.
2. Only after a match does the host run the command, in the stored folder, with the timeout. It sends nothing to an
   agent while doing so.
3. On a non-zero exit, the host calls `recordAutomationSkipped(id, { 'due-at', reason: 'precheck-declined' })`. On
   a timeout or a failure to start, the reason is `precheck-failed`. Both have status `skipped` and spend no use. The
   due time counts as handled.
4. On exit 0, the host calls `runAutomation` as before: match, use, receipt, then spawn.

The grace of a run with a precheck is `CLIENT_AUTOMATION_RUN_GRACE_MS` plus the precheck's timeout
(`clientAutomationRunGraceMs`), because the precheck runs between the due time and the run. The ledger sequence
`precheck-time-extends-the-grace` covers this.

The vectors are in the same file: `more-run-plans`, `more-scopes`, `more-cards`, `more-grants`, the new `matches`, and
the ledger sequences `continue-runs-in-the-stored-conversation`, `precheck-gates-the-run`,
`precheck-never-runs-without-a-matching-grant` and `once-runs-once`.

## Transcript import: continuing a conversation of an Orca-managed account (JUN-1614)

Owner decision 2026-12-06 part 3 A: a conversation that belonged to an Orca-managed account is continued from the
person's **default account**. The host copies only that conversation's transcript, identified by its id, into the
default account in the provider's own layout, and continues there. Source: `src/kotoba-client-runtime.js`
(section "JUN-1614", "A"). Vectors: `test/vectors/desktop-host-transcript-import-v1.json`
(`node test/desktop-host-transcript-import-vectors.mts --write`). Tests: `node test/verify-client-desktop-transcript-import.mts`.

**Source record.** Syachi's one-time Orca migration writes, per conversation, its own record
`{ schema: 'kotoba.desktop-consent.transcript-source.v1', provider: 'claude-code' | 'codex', 'conversation-id',
'account-label', 'transcript-path' }` (`clientTranscriptSourceProblem`). The path must be in the provider's layout and
name that conversation: `…/.claude/projects/<one segment>/<id>.jsonl` or
`…/.codex/sessions/YYYY/MM/DD/rollout-YYYY-MM-DDTHH-MM-SS-<id>.jsonl`, under an account root directory named exactly
`.claude` or `.codex`; anything else (a credentials, auth or config
file, another conversation's file, `..`, a relative path) is refused.

Owner decision 2026-12-06 on JUN-1615 (Jun: 「3 bot の契約変更は承認します」): Orca keeps a managed Codex account's
conversations in its own CODEX_HOME (`…/codex-accounts/<id>/home`), not a directory named `.codex`. A Codex record may
therefore carry one more key, `'account-root'`: the CODEX_HOME that Orca recorded for that account, an absolute path.
The transcript path must then be exactly `<account-root>/sessions/YYYY/MM/DD/rollout-YYYY-MM-DDTHH-MM-SS-<id>.jsonl`
(the dated layout, that conversation only); the root's own name is not checked. `account-root` on a Claude Code record,
or one that is not a clean absolute path, is `invalid-account-root`. Everything else is unchanged: the copy goes into the
default account (`<default-home>/.codex/sessions/…`), the source is opened read-only, a root that is the default
account's is `source-is-default-account`, and nothing else is looked up. Continuous sync from a running Orca is not
part of this decision.

**Plan** (`clientTranscriptImportPlan(source, { 'default-home' })`, digest domain
`kotoba.desktop-consent.transcript-import.v1`): the source path, opened `O_RDONLY | O_NOFOLLOW | O_CLOEXEC`; the
destination `<default-home>/.claude/…` or `<default-home>/.codex/…` with the same relative path, created
`O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC` with mode 0600 (missing parents 0700); the original account
label; the source record digest; a byte limit (256 MiB). A source already inside the default account is
`source-is-default-account` (nothing to import).

**Card: account origin.** For an `agent-conversation-continue` plan of an imported conversation, the host adds
`clientAgentAccountOriginCard(plan, importPlan)` to the full card: the line 「送信元: あなた自身のアカウント（もとは
Orca のアカウント「…」の会話）」 / "Sent from: your own account (originally a conversation of the Orca account "…")"
right after the operation line, and a paragraph saying only the transcript was copied and the continuation is sent
from the person's own account. The conversation ids must be equal (`account-origin-mismatch`). Because the card
wording differs, the host passes `clientAccountOriginDisclosureVersion(version, importPlan)` as the disclosure
version, so a conversation grant issued on that card is bound to the account-origin lines (a card without them is
`disclosure-changed`). The existing JUN-1611 conversation-grant rules are otherwise unchanged.

**Host duties.**

1. **The source path comes only from the import record.** The host opens exactly `plan.source.path`, read-only. If
   nothing is there (`ENOENT`), the result is `not-found` and the host fails with a not-found error: **no other lookup
   of any kind** (no listing, glob, search, other account, Orca process, API, CLI or live Orca data).
2. **Nothing else in the account home is opened**: never credentials, auth files, config, keychain items, other
   transcripts or a directory listing. During development and tests only synthetic paths and fixtures are used.
3. **Never modify the original**: read-only open; no write, rename, unlink, chmod or timestamp change. A source that
   is a link or not a regular file is `refused` (`not-a-regular-file`); one that changes while it is read (size,
   modification time or inode differ before and after) is `refused` (`changed-during-copy`) and the partial copy is
   removed; one over the byte limit is `refused` (`too-large`).
4. **Destination**: create missing parents with mode 0700 without following links; create the file with
   `O_EXCL | O_NOFOLLOW`, mode 0600. If it exists, the result is `destination-exists` and nothing is overwritten.
   Write the bytes exactly, check that the destination's SHA-256 and byte count equal what was read.
5. **Record before continuing**: `ledger.recordTranscriptImport(importPlan, result)` writes a `transcript-import`
   receipt with the conversation id, the destination path, the SHA-256, the byte count, the mode and the import plan
   digest (no label). The import happens after the continue card was approved and consumed and before the spawn; any
   outcome but `copied` starts nothing. A later turn of the same conversation uses the recorded copy and imports nothing.
6. **Sent from the default account**: the agent CLI is started with the person's own environment; the host never
   points it at the Orca-managed account home (for example with `CLAUDE_CONFIG_DIR` or `CODEX_HOME`).

**Not covered.** Importing anything but one transcript; merging transcripts; copying back to the original account;
Windows and Linux hosts. The wording and bounds are drafts for the owner and Legal.

## Launch delegation: new conversations from the host window (Bot item 1321)

Owner decision 2026-12-18 (option B; network-awai-apex ADR-0030). The owner may delegate, once and with
LocalAuthentication, the start of new agent conversations from the host's own window inside one exact scope, with no
per-launch card. It is a second named grant kind, not a wider conversation grant: a conversation grant names the
conversation it continues, and a new conversation has none, so `clientConsentGrantMatch` still refuses
`agent-conversation-new` with `new-conversation` and every JUN-1611 vector is unchanged. Both kinds share the bounds
(1 minute to 24 hours, 1 to 100 uses), the grantable categories, the `ui`-only requester and the escalation names.

- `clientLaunchDelegationScope(plan, context)` is the conversation grant's scope without `conversation`;
  `clientLaunchDelegationScopeDigest` digests it under `kotoba.desktop-consent.launch-delegation-scope.v1`.
- The authority is a dango chain (`lib/kotoba.dango`, profile `dango.launch-delegation`). `clientLaunchDelegationDango`
  describes its root block: kind `agent/conversation-new`, resource `kotoba://desktop/launch-delegation/<scope digest
  hex>`, `before` = the expiry in epoch seconds rounded down, caveats `[[:= :req/holder "ui"] [:>= :req/now <issue
  second>]]` (caveat-wire-v1) and their SHA-256. The host root key in the host keystore signs and seals that block; the
  host verifies signature, CID and caveats against `clientLaunchDelegationRequest`'s facts on every launch.
- `clientLaunchDelegationMatch(delegation, plan, context, at)` returns `{ ok, 'scope-digest', request }` or the first
  reason of `CLIENT_LAUNCH_DELEGATION_ESCALATIONS`. A delegation whose `dango` description is not the one bound to its
  scope digest and window is `grant-invalid`.
- The use limit, revocation and receipts are the host ledger's, as for conversation grants.

Vectors: `test/vectors/desktop-host-launch-delegation-v1.json` (`test/desktop-host-launch-delegation-vectors.mts`,
checked by `test/verify-client-desktop-launch-delegation.mts` against the dango oracle's
`launch-delegation-chain-v1.json`).

## Standing consent for the host's update check (AWAI-4815)

Owner request 2026-12-29 (Itonami AWAI-4815, parent AWAI-4805): an installed host looks for a newer version by
itself, shortly after launch and once a day, until the person turns that off. Source: `src/kotoba-client-runtime.js`,
section "AWAI-4815". Vectors: `test/vectors/desktop-host-update-check-consent-v1.json`, built by
`test/desktop-host-update-check-consent-vectors.mts`. Tests: `node test/verify-client-desktop-update-check-consent.mts`.

**Why a named consent and not a wider JUN-1602.** A check sends the same small, fixed data (address, User-Agent,
version, platform) to the same declared release service each time, and it downloads and installs nothing. A
standing, revocable consent to exactly that check matches what the person decides. The descriptor stays
`consent: 'each-operation'` with `frequency: 'one-time'` (the JUN-1602 descriptor rule is unchanged), every JUN-1602
vector keeps its bytes, and the download and install remain a fresh each-operation approval on the card.

- **Issue.** The app window's switch builds an ordinary `app-update-check` plan whose requester is
  `{ channel: 'ui', label: CLIENT_UPDATE_CHECK_CONSENT_ENABLE_LABEL }`. Its card (`clientDesktopConsentCard`) adds
  three paragraphs: the check is remembered and runs after launch and once a day; a change of recipient, address,
  data or key asks again; the permission is saved and the Settings switch revokes it at once. After Allow and the
  ledger's consume, `clientUpdateCheckConsentIssue(planJson, { at })` returns the consent record
  (`kotoba.desktop-consent.update-check-consent.v1`): `issued-at`, `issued-from` (the plan digest), `min-interval-ms`,
  `revoked-at: null`, `scope` and `scope-digest`.
- **Scope.** `clientUpdateCheckConsentScope(plan)`: selector, transport, action, package id, platform, manifest,
  redirect origins, publisher key id, limits, data categories and disclosure. Not the current version (so the
  consent survives an update), the request id, the time or the requester.
- **Run.** A scheduled check is an ordinary plan with the requester label `CLIENT_UPDATE_CHECK_CONSENT_RUN_LABEL`.
  `clientUpdateCheckConsentApproval(consent, planJson, { at, lastRunAt })` returns the decision for the unchanged
  `createClientDesktopApprovalLedger().decide` (it carries `standing-consent: <scope digest>`), or the first error of
  `CLIENT_UPDATE_CHECK_CONSENT_ERRORS`: `invalid-plan`, `action-not-grantable` (anything but a check, install
  included), `requester-not-grantable`, `consent-invalid`, `consent-revoked`, `scope-changed`, `clock-invalid`,
  `stale-plan` (more than 60 s old) and `too-soon` (less than one hour after the last run under the consent). On an
  error the host runs nothing; it never shows a card unprompted.
- **Revoke.** `clientUpdateCheckConsentRevoke(consent, { at })` sets `revoked-at`. The host keeps the record and the
  last-run time beside its settings.
- **Install.** A newer version found by a scheduled check opens the ledger's check slot like any consumed check. The
  install plan still needs the person's own Allow on its card (vector `standing-check-then-install-on-card`).

## Contract

Owner decision 1 chose this route. The proposed contract wording that names host-executed desktop operations is a
separate pull request for the owner; it is not merged without his approval.

## Not covered

SFTP rename, delete, chmod and recursive transfer, ProxyJump, automatic host self-update install (see "Host self-update"; the standing consent above covers the check only),
bounded batch consent for repeated reads (AWAI-3276), and any Windows or Linux desktop host. The wording is the
draft `CLIENT_CONSENT_TEXT` and needs Legal like the rest of it.
