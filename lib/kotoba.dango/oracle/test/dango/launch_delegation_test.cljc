(ns dango.launch-delegation-test
  "The launch-delegation profile: valid, tampered, wrong key, expired, early,
  reordered, dropped, unsigned, revoked. `tools/launch_delegation_vectors.clj`
  writes the same cases as JSON for hosts that re-implement the verifier."
  (:require [clojure.test :refer [deftest is testing]]
            [dango.bytes :as b]
            [dango.chain :as chain]
            [dango.cid :as cid]
            [dango.launch-delegation :as ld]
            [dango.value :as value]
            [ed25519.sign :as ed]))

(def host-seed (vec (repeat 32 1)))
(def host-key (ed/public-key host-seed))
(def digest (str "sha256:" (apply str (repeat 64 "a"))))
(def t0 1796600000000)
(def delegation {:scope-digest digest :issued-at t0 :expires-at (+ t0 3600000)})
(def token (ld/issue host-seed delegation))
(def p (chain/present token))

(defn- req [at & {:as m}]
  (merge (ld/request {:scope-digest digest :at at :requester-channel "ui"}) m))
(defn- decide
  ([pres r] (decide pres r #{host-key}))
  ([pres r roots] (:dango/reason (chain/verify pres {:roots roots :request r}))))

(deftest the-root-block-is-the-profile
  (let [blk (value/decode (:bytes (first (:blocks token))))]
    (is (nil? (:prev blk)))
    (is (= #{[:agent/conversation-new (str "kotoba://desktop/launch-delegation/" (apply str (repeat 64 "a")))]}
           (get-in blk [:grant :caps])))
    (is (= (quot (+ t0 3600000) 1000) (get-in blk [:grant :before])))
    (is (= [[:= :req/holder "ui"] [:>= :req/now (quot t0 1000)]] (:caveats blk)))
    (is (= host-key (b/->vec (:next-key blk))) "the host is the holder: no second key")
    (is (= "[[:= :req/holder \"ui\"] [:>= :req/now 1796600000]]" (ld/caveat-text delegation)))))

(deftest valid-chain
  (is (= :granted (decide p (req (+ t0 1)))))
  (is (= :granted (decide p (req (+ t0 3599999))))))

(deftest refusals
  (testing "expired: the boundary second is expired"
    (is (= :dango/expired (decide p (req (+ t0 3600000))))))
  (testing "before the issue second"
    (is (= :dango/caveat-false (decide p (req (- t0 1000))))))
  (testing "another requester channel"
    (is (= :dango/caveat-false (decide p (req (+ t0 1) :req/holder "cli-agent")))))
  (testing "another scope digest"
    (is (= :dango/not-covered
           (decide p (req (+ t0 1) :req/resource (ld/resource (str "sha256:" (apply str (repeat 64 "b")))))))))
  (testing "another kind"
    (is (= :dango/not-covered (decide p (req (+ t0 1) :req/kind :agent/conversation-continue)))))
  (testing "wrong key"
    (is (= :dango/bad-signature (decide p (req (+ t0 1)) #{(ed/public-key (vec (repeat 32 9)))}))))
  (testing "tampered block: a later expiry"
    (let [blk (value/decode (:bytes (first (:blocks token))))
          forged (value/encode (assoc-in blk [:grant :before] 1900000000))]
      (is (= :dango/bad-signature (decide (assoc-in p [:blocks 0 :bytes] forged) (req (+ t0 1)))))))
  (testing "unsigned"
    (is (= :dango/bad-signature (decide (assoc-in p [:blocks 0 :sig] (b/->bytes (repeat 64 0))) (req (+ t0 1))))))
  (testing "revoked"
    (is (= :dango/revoked
           (:dango/reason (chain/verify p {:roots #{host-key} :request (req (+ t0 1))
                                           :revoked #{(cid/cidv1-dag-cbor (:bytes (first (:blocks p))))}}))))))

(deftest attenuated-chains-only-narrow
  (let [narrow (chain/attenuate token {:grant {:caps #{[ld/kind (ld/resource digest)]} :before (quot (+ t0 60000) 1000)}
                                       :caveats [] :next-seed host-seed})
        np (chain/present narrow)]
    (is (= :granted (decide np (req (+ t0 1)))))
    (is (= :dango/expired (decide np (req (+ t0 60000)))) "the narrower expiry wins")
    (is (= :dango/broken-link (decide (update np :blocks (comp vec reverse)) (req (+ t0 1)))))
    (is (= :dango/bad-seal (decide (assoc np :blocks [(first (:blocks np))]) (req (+ t0 1)))))))
