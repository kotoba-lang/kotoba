# Desktop host consent and the `ssh` endpoint kind

Tracking: [JUN-1575](https://linear.app/kotobalabs/issue/JUN-1575) (Syachi SSH/CLI design PR 5).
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
  operation is one of four declared actions. `exec` runs only declared command templates: `argv[0]` is a fixed
  program, other elements are fixed literals (no quotes, spaces or shell syntax) or `:name` placeholders, and every
  placeholder is constrained by an `enum` of literals or a `charset` rule (`path-params` style). No value may start
  with `-`. `argv[0]` may not start with `-` or `.` and may not be a program that runs another program or code
  from its arguments (shells, `env`, `sudo`, `xargs`, `ssh`, interpreters, `find`, …: `indirect-ssh-program`), so a
  constrained argument cannot become any command. That list is not exhaustive; the card shows the exact line. A free-text argument is refused as `unbounded-ssh-command`, so an unbounded remote command (Syachi S6
  with any argv) stays outside the canonical profile.
- **Actions.** `host-key-fetch` (S4), `session` (S5, an interactive shell), `exec` (S6 with templates),
  `forward-local` (S8: `127.0.0.1:<local>` to `localhost:<target>` on the host; target ports are declared; the local
  port, at least 1024, is in the request the host builds, and the host picks it itself, never from the caller). Not expressible: `-D`, `-R`, agent forwarding, X11, `ProxyJump`,
  SFTP. SFTP listing and transfer (Syachi S7, S9, S10) need their own bounded declaration later.
- **Operation rules.** `ssh` operations need `target: 'desktop-tauri'` (`ssh-requires-desktop-target`), take no
  `scope` (the scope is per host and printed on the card: `ssh-scope-is-per-host`), no HTTP options, and a
  complete `disclosure` with `frequency: 'one-time'`: the approval is never saved, even when the connection lasts.
  For a person's own server, use `countryStatus: 'pending'` with a note, as the vectors do. They never enter
  `connect-src`, and the page broker refuses them (`ssh operations are run by the desktop host`).
- **Scope.** `clientSshHostScope(hostName)` reads the literal form only: no DNS lookup before approval. An IP
  literal gets its class (`loopback`, `private`, `cgnat`, `link-local`, `public`), a `.local` style name gets
  `lan-name`, any other DNS name is `unknown`.

## The plan and its digest

`clientDesktopOperationPlan(operation, request)` builds the frozen plan from a declared operation and a request the
host sends:

```js
{ 'request-id': 'req-exec-0001',            // host-chosen, 8-64 of [A-Za-z0-9_-]
  selector: { capability, service, operation },
  host: <host record>,
  args: { command: 'git-status', params: { repo: '/srv/app' } },   // exec; {'target-port','local-port'} for forward; {} otherwise
  requester: { channel: 'ui' | 'cli-pane' | 'cli-agent' | 'cli-unattributed', label: '…' },   // host-derived, never from the caller
  'created-at': 1764900001000 }
```

The plan holds the request id and time, the selector, the action, the host record with its scope, the resolved
command (`argv` and the POSIX single-quoted `line` OpenSSH sends), the forward tuple, the limits, the lifetime
(`once`, or `connection` for `session` and `forward-local`), the data categories, the disclosure, the requester and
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
- Spawn nothing without a successful `consume`. Run exactly the consumed plan (`command.line` as one argument), under the forced OpenSSH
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

A `native-process` endpoint for local agent CLIs (Syachi `agent continue`, its D2-D4), SFTP operations, ProxyJump,
bounded batch consent for repeated reads (AWAI-3276), and any Windows or Linux desktop host. The wording is the
draft `CLIENT_CONSENT_TEXT` and needs Legal like the rest of it.
