(ns authority.revocation-log-test
  (:require [clojure.test :refer [deftest is testing]]
            [authority.revocation-log :as rlog]
            [dango.bytes :as b]
            [dango.chain :as chain]
            [dango.cid :as cid]
            [dango.value :as value]
            [ed25519.sign :as ed]))

(defn- seed [n] (vec (repeat 32 n)))
(def issuer (seed 1))
(def roots #{(ed/public-key issuer)})
(def ds "kotoba://storage/did:key:z6MkTenant/ds")

(def token
  (chain/root {:issuer-seed issuer
               :grant {:caps #{[:data/read (str ds "/*")]} :before 1800000000}
               :caveats [] :next-seed (seed 2)}))
(def p (chain/present token))
(def root-cid (cid/cidv1-dag-cbor (:bytes (first (:blocks p)))))
(def other-cid (cid/cidv1-dag-cbor [9 9 9]))
(def req {:req/kind :data/read :req/resource (str ds "/raw/a") :req/now 1700000000})
(def opts {:roots roots :request req})

(defn- reason [d] (:dango/reason d))
(defn- problem [r] (ffirst (:problems r)))

(deftest revoke-then-verify
  (let [log (rlog/append rlog/empty-log root-cid 1700000000000)
        bs (rlog/encode log)]
    (is (= :dango/revoked (reason (rlog/verify p opts bs (rlog/head log)))))
    (testing "the empty log is the control case"
      (is (= :granted (reason (rlog/verify p opts (rlog/encode rlog/empty-log) nil)))))))

(deftest restart-then-verify
  (testing "the bytes a host wrote before a restart revoke the same CID after it"
    (let [log (-> rlog/empty-log
                  (rlog/append other-cid 1700000000000)
                  (rlog/append root-cid 1700000001000))
          anchor (rlog/head log)
          persisted (b/->vec (rlog/encode log))
          ;; a fresh process: nothing but the persisted bytes and the anchored head
          reloaded (rlog/load (b/->bytes persisted) {:head anchor})]
      (is (= #{root-cid other-cid} (:store reloaded)))
      (is (= anchor (:head reloaded)))
      (is (= :dango/revoked (reason (rlog/verify p opts (b/->bytes persisted) anchor))))
      (testing "re-revoking appends nothing: the head stays"
        (is (= log (rlog/append log root-cid 1700000009000)))))))

(deftest a-revoked-cid-is-never-resurrected
  (let [log (-> rlog/empty-log
                (rlog/append root-cid 1700000000000)
                (rlog/append other-cid 1700000001000))
        anchor (rlog/head log)]
    (testing "dropping the entry from the middle breaks the chain"
      (is (= :revocation-log/broken-chain
             (problem (rlog/replay [(assoc (second log) :seq 1)] {:head anchor})))))
    (testing "cutting the log short is caught by the anchored head"
      (let [cut [(first log)]]
        (is (= :revocation-log/head-mismatch (problem (rlog/replay cut {:head anchor}))))
        (is (= :dango/revocation-store-unreadable
               (reason (rlog/verify p opts (rlog/encode cut) anchor))))))
    (testing "rolling back to the empty log is caught too"
      (is (= :dango/revocation-store-unreadable
             (reason (rlog/verify p opts (rlog/encode rlog/empty-log) anchor)))))
    (testing "rewriting the revoked CID breaks the entry's digest"
      (let [edited (assoc-in log [0 :cid] (cid/cidv1-dag-cbor [7]))]
        (is (= :revocation-log/broken-chain (problem (rlog/replay edited {:head anchor}))))))
    (testing "reordered entries are refused"
      (is (= :revocation-log/out-of-order (problem (rlog/replay (vec (reverse log)))))))))

(deftest corrupt-or-unreadable-store-fails-closed
  (let [log (rlog/append rlog/empty-log root-cid 1700000000000)
        anchor (rlog/head log)
        good (b/->vec (rlog/encode log))]
    (doseq [[label bs] [["absent" nil]
                        ["garbage" (b/->bytes [0xff 0x00 0x13])]
                        ["one flipped byte" (b/->bytes (update good (dec (count good)) #(bit-xor % 1)))]
                        ["truncated bytes" (b/->bytes (subvec good 0 (- (count good) 3)))]
                        ["another value" (value/encode {:format "something-else" :entries []})]
                        ["not a CID inside" (value/encode {:format rlog/format-name
                                                           :entries [{:seq 1 :cid "not-a-cid" :at 1 :prev nil}]})]]]
      (testing label
        (let [r (rlog/load bs {:head anchor})]
          (is (seq (:problems r)))
          (is (not (contains? r :store))))
        (is (= :dango/revocation-store-unreadable (reason (rlog/verify p opts bs anchor))))))))

(deftest append-refuses-what-it-cannot-record
  (doseq [[c at] [["not-a-cid" 1] [nil 1] [root-cid -1] [root-cid "1"]]]
    (is (= :thrown (try (rlog/append rlog/empty-log c at) :returned
                        (catch #?(:clj clojure.lang.ExceptionInfo :cljs :default) _ :thrown))))))
