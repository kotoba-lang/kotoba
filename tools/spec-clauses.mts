// Sentences of this repository's documents that a program can compare with the code (KOTOBA-1131).
// Each row: the sentence, and what the code must have (or must not have) for it to be true.
// When a row fails, correct the sentence or the code, then the row.

export interface SpecClause {
  readonly id: string;
  readonly spec: string;
  /** Text of the document; white space is not compared. */
  readonly says: string;
  readonly code: readonly { readonly path: string; readonly has?: readonly string[]; readonly lacks?: readonly string[] }[];
}

const FIVE_AXIS = "docs/ADR-001-five-axis-distributed-redesign.md";
const AWAI = "lib/kotoba.aiueos/distributions/awai";
const UPDATE = `${AWAI}/update-policy.json`;
const ORACLE = "lib/kotoba.comCloudflare/test/cloudflare/kotoba_oracle_gen.cljk";

export const SPEC_CLAUSES: readonly SpecClause[] = [
  {
    id: "block-store-protocol", spec: FIVE_AXIS,
    says: "Storage today is the `IBlockStore` protocol in `lib/kotoba.kotobaseStorage/src/kotobase/storage/core.cljk`",
    code: [{ path: "lib/kotoba.kotobaseStorage/src/kotobase/storage/core.cljk", has: ["(defprotocol IBlockStore"] }],
  },
  {
    id: "comfyui-layers", spec: "lib/kotoba.comfyui/docs/adr/0001-architecture.md",
    says: "`kotoba.browserUse`、`kotoba.computerUse`、 `kotoba.langgraph`、`kotoba.comfyui`、`kotoba.langchain`",
    code: [
      { path: "lib/kotoba.browserUse/deps.edn", has: ['langgraph {:local/root "../kotoba.langgraph"}'] },
      { path: "lib/kotoba.computerUse/deps.edn", has: ['langgraph {:local/root "../kotoba.langgraph"}'] },
      { path: "lib/kotoba.langgraph/deps.edn", has: ['langchain {:local/root "../kotoba.langchain"}'] },
      { path: "lib/kotoba.comfyui/deps.edn", has: ['langchain {:local/root "../kotoba.langchain"}'] },
    ],
  },
  {
    id: "oracle-generator-directories", spec: "lib/kotoba.comCloudflare/docs/adr/0012-w6-product-shell-oracle-authority.md",
    says: "One directory for both is not built yet (KOTOBA-1133).",
    code: [{ path: ORACLE, has: ['(io/file-seq (io/file "kotoba"))', '(str "lib/kotoba.comCloudflare/resources/cloudflare/oracle/" base ".kir.edn")'] }],
  },
  {
    id: "assoc-on-empty-literal-is-a-record", spec: "lib/kotoba.kotobaSema/docs/adr/0012-a-map-key-is-not-a-keyword.md",
    says: "Now `(assoc {} :a 1)` is the record `{:a 1}`, and an empty literal whose type nothing gives is refused (`:kotoba.error/empty-map-literal`).",
    code: [
      { path: "lib/kotoba.kotobaSema/src/kotoba/compiler/frontend/infer.cljk", has: ["(list 'map-new) :kotoba.error/empty-map-literal)"] },
      { path: "lib/kotoba.kotobaSema/test/kotoba/compiler/typed_map_key_types_test.cljk", has: ['(is (= 10 (run "(:a (assoc {} :a 10))")))'] },
    ],
  },
  {
    id: "records-say-what-happened", spec: "lib/kotoba.kotobaIssue/docs/adr/0001-architecture.md",
    says: "a later rejection or request for changes, a new proposal of that id, or the run itself ends an approval. - A record says what really happened (KOTOBA-1136): a proposal is `:merged` only when its handler did its work, and a run is `:done` only when its proposal is `:merged`.",
    code: [
      { path: "lib/kotoba.kotobaIssue/src/kotoba/issue/gate.cljk", has: [
        "(some? (:kotoba.issue.review/ended-by r)) :approval-ended",
        "(end-approval! s proposal-id review-id)",
      ] },
      { path: "lib/kotoba.kotobaIssue/src/kotoba/issue/run.cljk", has: [":merged :done"] },
      { path: ".awai/ci.json", has: ["--only kotoba.issue.gate-test,kotoba.issue.run-test kotoba.kotobaIssue"] },
    ],
  },
  {
    id: "a-grant-was-looked-up", spec: "lib/kotoba.kotobaIssue/docs/adr/0001-architecture.md",
    says: "- A grant counts only when the caller's lookup `:grant-allows?` returns exactly true for this grant, this proposal and this decider (KOTOBA-1138). It is asked at the approval and again in `merge!`, because a person can withdraw a grant in between. Without the lookup both refuse with `:grant-not-checked`. - What a person refused, only a person approves (KOTOBA-1138): a new proposal of that id by a program does not change it. Names show all their characters.",
    code: [
      { path: "lib/kotoba.kotobaIssue/src/kotoba/issue/gate.cljk", has: [
        "(try (true? (grant-allows? grant proposal decider))",
        "(grant-allowed? grant-allows? grant proposal decider))) :grant-not-checked",
        "{:proposal p :grant-allows? grant-allows?})\n                      (when (and (= :approve verdict) (refusal-stands? s proposal-id decider grant))",
        "(or (approval-problem p r opts)\n        (when (refusal-stands? s proposal-id decider grant) :refused-by-a-person)",
        "(and (text? x) (nil? (re-find hidden-characters x)))",
      ] },
      { path: ".awai/ci.json", has: ["--only kotoba.issue.gate-test,kotoba.issue.run-test kotoba.kotobaIssue"] },
    ],
  },
  {
    id: "financial-and-destructive-need-a-person", spec: "lib/kotoba.comWise/docs/adr/0001-architecture.md",
    says: "`:financial`/`:destructive` actions always route through a human-approved gate, never execute directly from a library call or an agent's own judgment.",
    code: [
      { path: "lib/kotoba.kotobaIssue/src/kotoba/issue/gate.cljk", has: [
        "#{:financial :destructive})",
        "(contains? human-only-risks risk) (not= :human (:kind decider))) :human-approval-required",
        "(contains? human-only-risks risk)\n       (not= :auto",
        "(if-let [reason (merge-problem s p opts)]",
      ] },
      { path: ".awai/ci.json", has: ["--only kotoba.issue.gate-test,kotoba.issue.run-test kotoba.kotobaIssue"] },
    ],
  },
  {
    id: "adoption-file-at-the-root", spec: "lib/kotoba.security/docs/shared-security-adoption-verifier.md",
    says: "A repository or library that adopts this verifier stores `security-adoption.edn` at its root. The verifier runs on the JVM and takes that root as its argument.",
    code: [
      { path: "lib/kotoba.security/src/kotoba/security/adoption.cljk", has: ['(slurp (str root "/security-adoption.edn"))', "(:import [clojure.lang ReaderConditional]"] },
      { path: ".awai/ci.json", has: ["clojure -M:security-adoption -i tools/cljk_loader.cljk scripts/check-security-adoption.cljk"] },
    ],
  },
  {
    id: "bundled-security-library", spec: "lib/kotoba.security/docs/shared-security-adoption-verifier.md",
    says: "every file has the imported bytes or a change recorded with its reason in `local-changes.json`, and there is no source file without a record.",
    code: [
      { path: "lib/kotoba.security/src/kotoba/security/adoption.cljk", has: ["(when (:local/root dependency) (bundled-origin root dependency))", "(remove expected sources)"] },
      { path: ".awai/ci.json", has: ["kotoba.security.adoption-test"] },
    ],
  },
  {
    id: "operation-without-control-says-why", spec: "lib/kotoba.security/docs/shared-security-adoption-verifier.md",
    says: "An entry without a reason, one for an operation that no longer exists and one that is also bound to a control are refused.",
    code: [
      { path: "lib/kotoba.security/src/kotoba/security/adoption.cljk", has: ["(conj :invalid-operation-without-control)", ":operations-with-and-without-control", "(distinct (concat (keys declared) (keys without)))"] },
      { path: ".awai/ci.json", has: ["kotoba.security.adoption-test"] },
    ],
  },
  {
    id: "digest-before-the-swap", spec: UPDATE,
    says: "for the received image and again for the staging file read back from disk, before the staging file becomes BOOTX64.EFI",
    code: [{ path: "lib/kotoba.aiueos/os/aiueos/native/update.kotoba", has: [
      "(if (not (= (word ctx 180) 15)) (ifail ctx (word ctx 180))",
      "(esp/hash-chain ctx (word ctx 699) size) 15) (= (same-words ctx 680 190 0) 1))) (ifail ctx 46)\n              (if (not (= (esp/swap ctx size) 1))",
    ] }],
  },
  {
    id: "update-policy-not-connected", spec: UPDATE,
    says: "Not built yet: the policy engine is not connected to an update path (2027-01-01, AWAI-405).",
    code: [{ path: "lib/kotoba.aiueos/os/aiueos/kotoba/aiueos/update_policy.kotoba", has: [";; image: no entry file requires it"] }],
  },
  {
    id: "no-app-updates", spec: UPDATE,
    says: "Not built yet: no app is downloaded or updated on its own, apps ship inside the OS image (2027-01-01, AWAI-368).",
    code: [{ path: `${AWAI}/dapps/itonami-apps.json`, has: ['"operation": "download-app"'] }],
  },
];
