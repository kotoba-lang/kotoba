(ns dango.launch-delegation
  "The desktop launch-delegation profile of a dango chain (Bot item 1321, owner
  decision B; network-awai-apex ADR-0030; adr-2609242100 §3).

  The owner delegates, once and with LocalAuthentication, the start of new
  agent conversations from the host's own window inside one exact scope. The
  host's client runtime computes that scope and its digest
  (`clientLaunchDelegationScope`, kotoba-lang/kotoba
  `lib/kotoba.wasmWebcomponent`); this namespace is how the digest, the expiry
  window and the requester become a signed dango chain, so the authority the
  host enforces is a dango token, not a bare JSON digest.

  One root block, signed by the host root key (kept in the host keystore; only
  its public key and fingerprint are recorded, ADR-0093):

      {:prev nil
       :grant {:caps #{[:agent/conversation-new
                        \"kotoba://desktop/launch-delegation/<scope digest hex>\"]}
               :before <expires-at, epoch seconds, rounded down>}
       :caveats [[:= :req/holder \"ui\"]
                 [:>= :req/now <issued-at, epoch seconds, rounded down>]]
       :next-key <host root public key>}

  The holder is the host itself, so `:next-key` is the root key again and the
  seal is the root key's signature over the last block: no second private key
  exists. The facts stay the closed dango vocabulary; how each surface fact
  maps into them is west-manifest `surface-facts-policy.mts`.

  Rounding: both bounds round down to whole seconds, which can only make the
  window shorter (an expiry inside a second ends at the start of that second).
  The host keeps its millisecond ledger check as well; effective authority is
  the intersection of both.

  The use limit and the revocation of a delegation are host ledger state
  (`authority.revocation-log` holds the revoked block CIDs durably)."
  (:require [dango.chain :as chain]))

(def kind
  "The dango kind of a launch delegation."
  :agent/conversation-new)

(def holder
  "The only requester channel a launch delegation covers."
  "ui")

(def resource-prefix "kotoba://desktop/launch-delegation/")

(defn- hex64? [s]
  (boolean (and (string? s) (re-matches #"[0-9a-f]{64}" s))))

(defn resource
  "The dango resource naming one delegation scope: SCOPE-DIGEST is the
  runtime's `sha256:<hex>` scope digest."
  [scope-digest]
  (let [hex (when (string? scope-digest) (second (re-matches #"sha256:([0-9a-f]{64})" scope-digest)))]
    (when-not (hex64? hex)
      (throw (ex-info "dango.launch-delegation: not a sha256 scope digest" {:scope-digest scope-digest})))
    (str resource-prefix hex)))

(defn seconds
  "Epoch milliseconds → epoch seconds, rounded down."
  [ms]
  (when-not (and (integer? ms) (not (neg? ms)))
    (throw (ex-info "dango.launch-delegation: not an epoch millisecond" {:ms ms})))
  (quot ms 1000))

(defn root-block
  "`{:grant :caveats}` of the root block for a delegation."
  [{:keys [scope-digest issued-at expires-at]}]
  (when-not (and (integer? issued-at) (integer? expires-at) (< issued-at expires-at))
    (throw (ex-info "dango.launch-delegation: bad window" {:issued-at issued-at :expires-at expires-at})))
  {:grant {:caps #{[kind (resource scope-digest)]}
           :before (seconds expires-at)}
   :caveats [[:= :req/holder holder]
             [:>= :req/now (seconds issued-at)]]})

(defn issue
  "The token of a delegation, its root signed by HOST-SEED (32 bytes as ints).
  The seal key is the same root key: the host is the holder."
  [host-seed delegation]
  (let [{:keys [grant caveats]} (root-block delegation)]
    (chain/root {:issuer-seed host-seed :grant grant :caveats caveats :next-seed host-seed})))

(defn request
  "The dango request facts of a launch under SCOPE-DIGEST at host time AT (ms)
  by REQUESTER-CHANNEL."
  [{:keys [scope-digest at requester-channel]}]
  {:req/kind kind
   :req/resource (resource scope-digest)
   :req/holder requester-channel
   :req/now (seconds at)})

(defn caveat-text
  "The caveat-wire-v1 text of the root block's caveats: one EDN vector of
  forms, the same text the host and west-manifest render."
  [{:keys [issued-at]}]
  (str "[[:= :req/holder \"" holder "\"] [:>= :req/now " (seconds issued-at) "]]"))

(defn summary
  "What a host records beside the token for a person to read: the kind, the
  resource, the bounds and the caveat text. Never a key."
  [delegation]
  (let [{:keys [grant]} (root-block delegation)]
    {:kind (subs (str kind) 1)
     :resource (second (first (:caps grant)))
     :before (:before grant)
     :caveats (caveat-text delegation)}))
