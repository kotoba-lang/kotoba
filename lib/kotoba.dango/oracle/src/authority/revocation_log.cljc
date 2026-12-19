(ns authority.revocation-log
  "The durable form of the revoked-CID store (`authority.revocation`): an
  append-only, digest-chained log a host persists, so a revoked block CID
  stays revoked across restarts and offline windows.

  An ENTRY is `{:seq n :cid <canonical CID string> :at <epoch ms> :prev <digest
  of the previous entry, nil for the first>}`; its digest is `sha256:` + hex
  SHA-256 of the entry's canonical `kotoba.value.v1` bytes (`dango.value`), so
  the last digest — the HEAD — covers every entry. A LOG is the vector of
  entries; its bytes are the canonical value
  `{:format \"dango.revocation-log/v1\" :entries [...]}`.

  ## Never resurrect

  There is no removal. `append` only adds; re-revoking a CID already in the
  log returns the log unchanged (it is already revoked). A log that was
  edited, reordered, or had an entry dropped from its middle breaks the digest
  chain and is refused whole. A log cut short at its end is still a valid
  chain, so the host anchors the head digest beside its other sealed state and
  passes it as `:head`: a log whose head is not the anchor (rolled back,
  truncated, or replaced) is refused whole too.

  ## Fail closed

  `load` answers `{:store :head}` or `{:problems [...]}`, never a partial store
  (a partial revocation set widens what verifies). `verify` consults the log
  on every call and refuses with `:dango/revocation-store-unreadable` when it
  cannot read it; it never decides without it."
  (:refer-clojure :exclude [load])
  (:require [authority.revocation :as rev]
            [dango.chain :as chain]
            [dango.value :as value]
            [sha2.core :as sha2]))

(def format-name "dango.revocation-log/v1")

(def empty-log [])

(defn entry-digest
  "`sha256:<hex>` of ENTRY's canonical bytes."
  [entry]
  (str "sha256:" (sha2/sha256-hex (mapv #(bit-and % 0xff) (value/encode entry)))))

(defn head
  "The digest of the last entry, nil for an empty log."
  [log]
  (when (seq log) (entry-digest (peek log))))

(defn- store-of [log] (into rev/empty (map :cid) log))

(defn append
  "LOG plus a revocation of CID at AT (epoch ms). CID must be a canonical CID
  (`authority.revocation/valid-cid?`) and AT a non-negative integer; anything
  else throws, because a revocation that is silently not recorded is a
  fail-open. A CID already in the log returns LOG unchanged."
  [log cid at]
  (when-not (rev/valid-cid? cid)
    (throw (ex-info "authority.revocation-log: not a CID" {:revocation/not-a-cid cid})))
  (when-not (and (integer? at) (not (neg? at)))
    (throw (ex-info "authority.revocation-log: not an epoch ms" {:revocation/at at})))
  (let [log (vec log)]
    (if (rev/revoked? (store-of log) cid)
      log
      (conj log {:seq (inc (count log)) :cid cid :at at :prev (head log)}))))

(defn- entry-problem [i prev e]
  (cond
    (not (and (map? e) (= #{:seq :cid :at :prev} (set (keys e))))) [:revocation-log/malformed-entry i]
    (not= (inc i) (:seq e)) [:revocation-log/out-of-order i]
    (not= prev (:prev e)) [:revocation-log/broken-chain i]
    (not (rev/valid-cid? (:cid e))) [:revocation-log/not-a-cid i]
    (not (and (integer? (:at e)) (not (neg? (:at e))))) [:revocation-log/bad-time i]))

(defn replay
  "Check LOG and fold it into a store. OPTS `:head` is the anchored head digest
  (nil for a host that has revoked nothing yet); when the key is present the
  log's head must equal it. Returns `{:store :head}` or `{:problems [...]}`."
  ([log] (replay log {}))
  ([log opts]
   (if-not (vector? log)
     {:problems [[:revocation-log/not-a-vector]]}
     (let [problem (loop [i 0 prev nil]
                     (if (= i (count log))
                       nil
                       (let [e (nth log i)]
                         (or (entry-problem i prev e)
                             (recur (inc i) (entry-digest e))))))
           h (when-not problem (head log))]
       (cond
         problem {:problems [problem]}
         (and (contains? opts :head) (not= (:head opts) h))
         {:problems [[:revocation-log/head-mismatch {:anchored (:head opts) :found h}]]}
         (not= (count log) (count (store-of log))) {:problems [[:revocation-log/duplicate-cid]]}
         :else {:store (store-of log) :head h})))))

(defn encode
  "LOG as canonical bytes."
  [log]
  (value/encode {:format format-name :entries (vec log)}))

(defn load
  "Bytes from durable storage → `{:store :head}` or `{:problems [...]}`. Missing,
  undecodable or non-canonical bytes are refused whole. OPTS as `replay`."
  ([bs] (load bs {}))
  ([bs opts]
   (let [decoded (try (when (some? bs) (value/decode bs))
                      (catch #?(:clj Exception :cljs :default) e
                        {::unreadable (ex-message e)}))]
     (cond
       (nil? decoded) {:problems [[:revocation-log/unreadable :absent]]}
       (::unreadable decoded) {:problems [[:revocation-log/unreadable (::unreadable decoded)]]}
       (not (and (map? decoded) (= #{:format :entries} (set (keys decoded)))
                 (= format-name (:format decoded))))
       {:problems [[:revocation-log/unreadable :not-a-revocation-log]]}
       :else (replay (:entries decoded) opts)))))

(defn verify
  "`dango.chain/verify` with the revoked set read from the durable log on this
  call. LOG-BYTES and the anchored head come from the host's storage; when the
  log cannot be read the answer is a refusal, never a decision without it."
  [presentation opts log-bytes anchor]
  (let [{:keys [store problems]} (load log-bytes {:head anchor})]
    (if problems
      {:dango/allowed? false :dango/reason :dango/revocation-store-unreadable :dango/detail problems}
      (chain/verify presentation (assoc opts :revoked store)))))
