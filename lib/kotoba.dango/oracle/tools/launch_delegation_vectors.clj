;; Writes vectors/launch-delegation-chain-v1.json from the cljc oracle, or checks it.
;;   clojure -M tools/launch_delegation_vectors.clj          # write
;;   clojure -M tools/launch_delegation_vectors.clj check    # exit 1 when the file differs
;; Hosts that re-implement the launch-delegation verifier (cloud-itonami/itonami
;; src-tauri/src/dango.rs) vendor this file byte for byte and must reproduce
;; every byte, CID, signature and reason. The seeds are TEST seeds: a real host
;; root key never leaves its keystore.
(require '[clojure.string :as str]
         '[authority.revocation-log :as rlog]
         '[dango.bytes :as b]
         '[dango.chain :as chain]
         '[dango.cid :as cid]
         '[dango.launch-delegation :as ld]
         '[dango.value :as value]
         '[ed25519.sign :as ed])

(defn hex [x] (apply str (map #(format "%02x" (bit-and % 0xff)) (if (b/bytes? x) (b/->vec x) x))))

(defn json [x]
  (cond
    (nil? x) "null"
    (boolean? x) (str x)
    (integer? x) (str x)
    (string? x) (str "\"" (str/escape x {\" "\\\"" \\ "\\\\"}) "\"")
    (keyword? x) (json (subs (str x) 1))
    (map? x) (str "{" (str/join "," (map (fn [[k v]] (str (json k) ":" (json v))) x)) "}")
    (sequential? x) (str "[" (str/join "," (map json x)) "]")
    :else (throw (ex-info "json" {:x x}))))

(defn pretty [x indent]
  (let [pad (apply str (repeat indent " ")) pad2 (str pad "  ")]
    (cond
      (and (map? x) (seq x))
      (str "{\n" (str/join ",\n" (map (fn [[k v]] (str pad2 (json k) ": " (pretty v (+ indent 2)))) x)) "\n" pad "}")
      (and (sequential? x) (seq x) (some coll? x))
      (str "[\n" (str/join ",\n" (map #(str pad2 (pretty % (+ indent 2))) x)) "\n" pad "]")
      :else (json x))))

(def host-seed (vec (repeat 32 1)))
(def other-seed (vec (repeat 32 9)))
(def host-key (ed/public-key host-seed))
(def digest (str "sha256:" (apply str (repeat 64 "a"))))
(def t0 1796600000000)
(def delegation {:scope-digest digest :issued-at t0 :expires-at (+ t0 3600000)})
(def token (ld/issue host-seed delegation))
(def p (chain/present token))
(def narrow (chain/present (chain/attenuate token {:grant {:caps #{[ld/kind (ld/resource digest)]} :before (quot (+ t0 60000) 1000)}
                                                   :caveats [] :next-seed host-seed})))
(def root-cid (cid/cidv1-dag-cbor (:bytes (first (:blocks p)))))

(defn wire-presentation [pr]
  (array-map "blocks" (mapv (fn [{:keys [bytes sig]}]
                              (array-map "bytes-hex" (hex bytes) "cid" (cid/cidv1-dag-cbor bytes) "sig-hex" (hex sig)))
                            (:blocks pr))
             "seal-hex" (hex (:seal pr))))

(defn wire-request [r]
  (array-map "kind" (subs (str (:req/kind r)) 1) "resource" (:req/resource r)
             "holder" (:req/holder r) "now" (:req/now r)))

(defn req [at & {:as m}] (merge (ld/request {:scope-digest digest :at at :requester-channel "ui"}) m))

(defn vcase [name pr r & {:keys [roots revoked] :or {roots #{host-key} revoked #{}}}]
  (let [d (chain/verify pr {:roots roots :request r :revoked revoked})]
    (array-map "name" name "presentation" (wire-presentation pr)
               "roots-hex" (mapv hex (sort-by hex roots)) "revoked" (vec (sort revoked))
               "request" (wire-request r)
               "allowed" (:dango/allowed? d) "reason" (subs (str (:dango/reason d)) 1))))

(def forged
  (let [blk (value/decode (:bytes (first (:blocks p))))]
    (assoc-in p [:blocks 0 :bytes] (value/encode (assoc-in blk [:grant :before] 1900000000)))))

(def cases
  [(vcase "valid" p (req (+ t0 1)))
   (vcase "valid-last-second" p (req (+ t0 3599999)))
   (vcase "expired" p (req (+ t0 3600000)))
   (vcase "before-issue" p (req (- t0 1000)))
   (vcase "other-requester" p (req (+ t0 1) :req/holder "cli-agent"))
   (vcase "other-scope" p (req (+ t0 1) :req/resource (ld/resource (str "sha256:" (apply str (repeat 64 "b"))))))
   (vcase "other-kind" p (req (+ t0 1) :req/kind :agent/conversation-continue))
   (vcase "wrong-key" p (req (+ t0 1)) :roots #{(ed/public-key other-seed)})
   (vcase "tampered" forged (req (+ t0 1)))
   (vcase "unsigned" (assoc-in p [:blocks 0 :sig] (b/->bytes (repeat 64 0))) (req (+ t0 1)))
   (vcase "bad-seal" (assoc p :seal (b/->bytes (repeat 64 0))) (req (+ t0 1)))
   (vcase "revoked" p (req (+ t0 1)) :revoked #{root-cid})
   (vcase "attenuated" narrow (req (+ t0 1)))
   (vcase "attenuated-expired" narrow (req (+ t0 60000)))
   (vcase "reordered" (update narrow :blocks (comp vec reverse)) (req (+ t0 1)))
   (vcase "dropped-block" (assoc narrow :blocks [(first (:blocks narrow))]) (req (+ t0 1)))])

(def log (-> rlog/empty-log
             (rlog/append (cid/cidv1-dag-cbor [9 9 9]) (+ t0 1000))
             (rlog/append root-cid (+ t0 2000))))

(def doc
  (array-map
   "schema" "dango.launch-delegation-vectors.v1"
   "source" "kotoba-lang/kotoba lib/kotoba.dango/oracle (src/dango/launch_delegation.cljc, src/authority/revocation_log.cljc)"
   "generator" "lib/kotoba.dango/oracle/tools/launch_delegation_vectors.clj"
   "note" "TEST seeds only. A real host root key stays in its keystore; record its public key and fingerprint, never the seed."
   "host-seed-hex" (hex host-seed)
   "host-public-key-hex" (hex host-key)
   "delegation" (array-map "scope-digest" digest "issued-at" t0 "expires-at" (+ t0 3600000))
   "root" (array-map "kind" (subs (str ld/kind) 1)
                     "resource" (ld/resource digest)
                     "before" (quot (+ t0 3600000) 1000)
                     "caveats" (ld/caveat-text delegation)
                     "bytes-hex" (hex (:bytes (first (:blocks p))))
                     "cid" root-cid
                     "sig-hex" (hex (:sig (first (:blocks p))))
                     "seal-hex" (hex (:seal p)))
   "cases" cases
   "revocation-log" (array-map "format" rlog/format-name
                               "entries" (mapv (fn [e] (array-map "seq" (:seq e) "cid" (:cid e) "at" (:at e) "prev" (:prev e)
                                                                  "digest" (rlog/entry-digest e)))
                                               log)
                               "head" (rlog/head log)
                               "bytes-hex" (hex (rlog/encode log)))))

(def out (str (pretty doc 0) "\n"))
(def path "vectors/launch-delegation-chain-v1.json")
(if (= "check" (first *command-line-args*))
  (if (= out (slurp path))
    (println "launch-delegation vectors: match")
    (do (println "launch-delegation vectors: DIFFER from" path) (System/exit 1)))
  (do (spit path out) (println "wrote" path)))
