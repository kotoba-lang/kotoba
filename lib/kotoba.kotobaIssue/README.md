# kotoba-issue

A generic **issue → proposal(PR) → review → merge → audit** gate, in portable
Clojure (`.cljc`, zero third-party dependencies).

Built by promoting two already-storage-agnostic modules found duplicated in
sibling apps into one shared library: `cloud-itonami`'s `activity.cljc` +
`approval.cljc` (the propose/approve/execute/audit gate) and `manimani`'s
`agent.cljc` (the plan → act → observe agent-run FSM). Both were already pure,
`store`-injected designs — this library is what they generalize to once named
consistently and shared.

```
src/kotoba/issue/
  store.cljc   the IssueStore contract (get/put/list-entities, append-audit!) + a default in-memory impl
  gate.cljc    issue / proposal("PR") / review / audit constructors + propose!/review!/merge!/dry-run!
  run.cljc     the plan -> act -> observe -> {done|error|awaiting-approval|cancelled} run FSM
```

## Concepts

- **issue** — the inbound thing to triage (an email, a support ticket, a
  business activity). `:kotoba.issue/*`.
- **proposal** (the "PR") — an agent's proposed action against an issue.
  Carries a `risk` tier and a `rationale` (the human-readable "what would
  happen" — the PR's diff). `:kotoba.issue.proposal/*`.
- **review** — a verdict on a proposal: `:approve`, `:reject`, or
  `:request-changes` (send it back to replanning — the one addition neither
  source app had), and who decided it. `:kotoba.issue.review/*`.
- **merge** — realizing an *approved* proposal via caller-supplied handlers
  keyed by proposal kind. This is the "PR merge triggers the action" step;
  `gate/merge!` only owns the state machine + audit, handlers own the actual
  side effect (send an email, call an API, ...).
- **audit** — every transition above appends one audit record. `:kotoba.issue.audit/*`.

## Who may approve

Every verdict names its decider: `{:id "jun" :kind :human}`, where `:kind` is
`:human`, `:agent` or `:auto` and `:id` is a text that is not blank. The id of a
decider or a grant shows all its characters: one with a control, zero-width or
direction character, a special space, or a blank at an end is refused.

| risk | who approves |
|---|---|
| `:read-only`, `:external-send` | any kind; `route` and `run/interpret-propose!` let it pass without a review only if the caller's `autonomy` table says `:auto` |
| `:financial`, `:destructive` | `:human` only, whatever the `autonomy` table says |

`merge!` checks this again from the stored review before it runs a handler, and
the approval counts only for the proposal as it was approved. If the proposal
has changed since, or no matching review is stored, the result is
`{:status :refused :reason ...}`, no handler runs, and the proposal waits for a
new review. `dry-run!` and `run/interpret-propose!` leave the two risks for a
person.

A proposal is plain data (texts, numbers, keywords and collections of them) and
its id is a text. Proposing an id again replaces the proposal and asks for a new
review; a proposal that ran or ended, or a lower risk after `:financial` or
`:destructive`, takes a new id. The newest verdict counts: a later `reject!` or
`request-changes!`, a new proposal of that id, or the run itself ends an
approval, and the status `:approved` alone runs nothing. One approval runs a
handler once: the proposal is `:merging` meanwhile. If the process stops in between it stays so, and a
person ends it with `reject!` after looking at what really happened.

What a person refused, a person allows. `reject!` ends the proposal for good.
After a person's `request-changes!` a program may propose the id again, but only
a person approves it then, whatever the risk: a program, also one with a grant,
is refused with `:refused-by-a-person`, and `interpret-propose!` and `dry-run!`
leave it for a person. The person's own approval settles it. Another id is
another proposal.

An operation that a person allowed in advance keeps its risk. The person is the
decider, and the review and the audit also name the grant and who used it:

```clojure
(gate/approve! s "prop-3" {:decider {:id "jun" :kind :human}
                           :grant {:id "grant-7" :used-by {:id "bot-a" :kind :agent}}
                           :grant-allows? (fn [grant proposal decider] ...)})
(gate/merge! s handlers {:proposal-id "prop-3"
                         :grant-allows? (fn [grant proposal decider] ...)})
```

A grant counts only when somebody looked it up. `:grant-allows?` is the caller's
lookup in its own list of grants, and only the answer `true` counts. Without the
function, with any other answer (a promise too) or when it throws, the verdict
is refused with `:grant-not-checked`. `merge!` asks again before it runs the
handler, because the person can withdraw the grant in between; a `merge!`
without the function refuses the proposals that were approved with a grant, which
then wait for a new review, and runs the others.

**What the caller has to make sure of.** This library has no login, no keys and
no storage of its own, so it takes these as given:

- `:kind` and `:id` are true. The library sees only the word: it cannot know
  whether `{:id "jun" :kind :human}` comes from Jun or from a program that wrote
  Jun's name. Set both from the session that the login produced, never from what
  a request or an agent says about itself. A program is `:agent` or
  `:auto`, also when it acts for a person; with a grant it is the `:used-by`.
- `:grant-allows?` really looks. It returns `true` only for a stored grant that
  this person gave, that has not expired or been withdrawn, and that covers this
  proposal and this `:used-by`. `(constantly true)` looks up nothing.
- Names that look alike are told apart. The library refuses characters that do
  not show, not letters of two scripts with the same shape.
- `:risk` fits the operation. Derive it from the kind of the proposal, and do
  not let the agent that proposes choose it.
- The person saw what is stored. `approve!` approves the proposal as it is
  stored at that moment; pass the one that was shown as `:seen`, and it is
  refused if another one is stored by then.
- Only this library writes the proposals and reviews in the store.

A program that keeps its own records uses the same rule without this store:
`verdict-problem` before it writes a verdict and `approval-problem` before it
runs something. Both return a reason or nil. Both take `:grant-allows?` in a last
map (`verdict-problem` also the `:proposal` it is asked about); without it a
grant gives `:grant-not-checked`. What a person refused earlier is in the
records of that program, so it checks that itself.

## What a record says

- `:merged` means that the handler did its work, also when its result cannot be
  printed. `:failed` means that it threw, or that its promise was rejected.
- On the JVM `merge!` waits for a future or promise that a handler returns. For
  a JavaScript promise it answers `{:status :merging :settled <promise>}`; that
  promise gives the final result, and the store says `:merged` or `:failed`
  only then.
- If the store fails after the handler returned, the proposal stays `:merging`
  with a reason, for a person to look at.
- A run is `:done` only when its own proposal is `:merged`. A refused one waits
  for a review (`:awaiting-approval`), a failed one is `:error`, and while the
  handler still runs, the run stays in its phase.

## Design

- **Storage-agnostic** — every `gate`/`run` function takes a `store`
  satisfying the 4-fn `IssueStore` contract (`kotoba.issue.store`), not a
  concrete database. `store/mem-store` is a ready-to-use in-memory
  implementation for standalone use, tests, and CLIs. A Datomic/kotobase-backed
  deployment supplies its own adapter satisfying the same contract.
- **Namespace-agnostic by convention, not code** — the library's own
  `:kotoba.issue.*` attribute names are just the *default* vocabulary. A
  consumer with its own existing schema (e.g. cloud-itonami's `:itonami.*`
  attrs) is expected to keep it and write a thin adapter layer at the
  boundary rather than migrating live data — see `docs/adr/0001-architecture.md`.
- **`run.cljc` stays a pure reducer** — `plan`/`observe`/`step`/
  `resume-after-review`/`cancel` never touch a store; side effects are
  *described* as `:effects` data (`{:effect :issue/propose ...}`) for the host
  to interpret. `run/interpret-propose!` is a ready-made interpreter over the
  gate for hosts that don't need a custom one. This mirrors manimani's
  original agent.cljc purity property: GUI/TUI/CI can share the same loop,
  and a crashed run can be reconstructed from its ledger.

## Quickstart

```clojure
;; deps.edn
;; {:deps {io.github.kotoba-lang/kotoba-issue {:git/tag "v0.1.0" :git/sha "…"}}}

(require '[kotoba.issue.store :as store]
         '[kotoba.issue.gate :as gate]
         '[kotoba.issue.run :as run])

(def s (store/mem-store))
(gate/open-issue! s {:id "issue-1" :kind :inbox/mail :title "hello"
                      :source "gmail" :source-id "gm-1"})

;; low-risk proposal: auto-mergeable
(def p (gate/propose! s {:id "prop-1" :issue "issue-1"
                          :kind :gmail/archive :risk :read-only}))
(gate/route {:read-only :auto} p)   ;=> :auto-mergeable
(gate/approve! s "prop-1" {:decider {:id "inbox-rules" :kind :auto}})
(gate/merge! s {:gmail/archive (fn [_] {:archived true})})
;;=> [{:proposal-id "prop-1" :status :merged}]

;; risky proposal: waits for a human review verdict
(def p2 (gate/propose! s {:id "prop-2" :issue "issue-1" :kind :gmail/draft
                           :risk :external-send :rationale "draft a reply"}))
(gate/route {:read-only :auto} p2)  ;=> :awaiting-review
(gate/review! s "prop-2" :request-changes {:decider {:id "jun" :kind :human} :note "wrong tone"})
(gate/approve! s "prop-2" {:decider {:id "jun" :kind :human} :note "fixed"})
(gate/merge! s {:gmail/draft (fn [_] {:drafted true})})
```

Wiring the pure run FSM to the gate:

```clojure
(def run0 (run/new-run {:run-id "r1" :issue-id "issue-1" :ts 0}))
(def plan-fn (fn [run _ts] {:proposal {:id (str "prop-" (:run/id run))
                                       :issue (:run/issue run)
                                       :kind :gmail/archive :risk :read-only}}))
(def step1 (run/step plan-fn run0 {:type :advance :ts 1}))  ; -> :act, emits {:effect :issue/propose ...}
(def result (run/interpret-propose! s {:gmail/archive (fn [_] {})}
                                    {:read-only :auto} (first (:effects step1))))
(run/observe (:run step1) result 2)   ; -> :done (auto-merged) or :awaiting-approval
```

## BCF 3.0 model issues

`kotoba.issue.bcf` provides a portable buildingSMART BCF 3.0 topic, comment,
camera viewpoint, component-selection, visibility, and clipping-plane contract.
Topics adapt directly to the generic issue gate, and IDS validation failures can
be converted into model-linked BCF topics while retaining IFC GlobalIds.

On the JVM, `kotoba.issue.bcf.xml` reads and writes `markup.bcf`, viewpoint
`.bcfv` XML, and complete `.bcfzip` byte streams, including optional PNG/JPEG
snapshot entries. XML parsing disables DTD and external-entity resolution.
Generated markup and visualization XML are checked against the official
buildingSMART BCF 3.0 `markup.xsd` and `visinfo.xsd` schemas.

## OpenCDE service contract

`kotoba.issue.opencde` supplies a transport-neutral OpenCDE boundary for
foundation discovery, project memberships, immutable document versions, BCF
topic synchronization, optimistic concurrency, idempotent retries, and audit
event cursors. JVM hosts can use `kotoba.issue.opencde.http` for real
authenticated JSON/HTTP Foundation discovery, Documents 1.0 exchange, and BCF
3.0 topic exchange. It applies bearer authentication, URL encoding,
idempotency and optimistic `If-Match` headers, timeouts, and structured HTTP
errors while keeping server-framework and persistent-storage choices local to
the host.

## Mapping from source apps

See [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md) for the
full cloud-itonami/manimani → kotoba-issue correspondence table.

## Tests

```sh
kbb -M:test
```
