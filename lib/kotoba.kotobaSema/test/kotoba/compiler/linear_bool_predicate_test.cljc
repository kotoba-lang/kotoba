(ns kotoba.compiler.linear-bool-predicate-test
  "ADR 0353 floor :bool-predicates elaborates `(task-ready? x)` to
  `(= (task-ready? x) 1)` and marks the head symbol so later passes can see
  through the comparison. The host linear-ownership check
  (`closure-types/check-linear-resource-ownership!`) unwraps only a marked
  head. Until this suite the mark was written under the desugar namespace
  (`:kotoba.compiler.frontend.desugar/i64-answer`) and read under the
  closure-types namespace (`::i64-answer` there), so the unwrap never fired:
  a guest whose body is one typed capability move consumed by `task-ready?`
  was refused with \"linear result must be one direct typed capability
  move\" (amu test/nbb http-provider and object-provider, on the monorepo
  pin). The refusals below pin that seeing through the comparison does not
  weaken linearity: two moves, a dropped move, an unmarked comparison and a
  linear result that is not the one direct move are all still refused."
  (:require #?(:clj [clojure.java.io :as io]
               :cljs ["node:path" :as path])
            #?(:clj  [kotoba.test :refer [deftest is testing]]
               :cljs [cljs.test :refer [deftest is testing] :include-macros true])
            [kotoba.compiler.frontend.closure-types :as closure-types]
            [kotoba.compiler.kotoba-reader :as kotoba-reader]
            [kotoba.sema :as sema]))

(def ^:private request-type
  "[:record :kotoba.object/get-stream-request [[:binding :keyword] [:key :string]]]")

(def ^:private result-type "[:task [:stream :bytes]]")

(defn- move [arg]
  (str "(typed-cap-call :object/get-stream " request-type " " result-type " " arg ")"))

(defn- module [result body]
  (str "(ns app.object-guest (:export [f]) (:capabilities #{:object/get-stream}))\n"
       "(defn f [request " request-type " other " request-type "] " result " " body ")\n"))

(defn- analyze [result body]
  (sema/analyze (module result body)))

(defn- refusal [result body]
  (try (do (analyze result body) nil)
       (catch #?(:clj Throwable :cljs :default) e (ex-message e))))

(def ^:private linear-refusal "linear result must be one direct typed capability move")

(defn- body-of [hir]
  (->> (:functions hir) (filter #(= 'f (:name %))) first :body))

(deftest task-ready-of-one-move-is-admitted
  (testing "the elaborated (= (task-ready? <move>) 1) is the one direct move"
    (is (nil? (refusal ":bool" (str "(task-ready? " (move "request") ")"))))
    (let [body (body-of (analyze ":bool" (str "(task-ready? " (move "request") ")")))]
      (is (= '= (first body)) "the predicate still answers :bool through (= ... 1)")
      (is (= 'task-ready? (first (second body))))
      (is (= 'typed-cap-call (first (second (second body)))))
      (is (= 1 (nth body 2)))))
  (testing "bytes-task-byte-count (an i64 answer, not elaborated) stays admitted"
    (is (nil? (refusal ":i64" (str "(bytes-task-byte-count " (move "request") ")"))))))

(deftest the-amu-guest-module-is-admitted
  (testing "both exports of amu's guest-poll-read-source in one module"
    (is (some? (sema/analyze
                (str "(ns app.object-guest (:export [get-stream-ready get-stream-byte-count]) "
                     "(:capabilities #{:object/get-stream}))"
                     "(defn get-stream-ready [request " request-type "] :bool "
                     "(task-ready? " (move "request") "))"
                     "(defn get-stream-byte-count [request " request-type "] :i64 "
                     "(bytes-task-byte-count " (move "request") "))"))))))

(deftest duplicated-moves-are-still-refused
  (testing "two moves under one boolean"
    (is (= linear-refusal
           (refusal ":bool" (str "(and (task-ready? " (move "request") ") "
                                 "(task-ready? " (move "other") "))")))))
  (testing "two moves under one i64"
    (is (= linear-refusal
           (refusal ":i64" (str "(+ (bytes-task-byte-count " (move "request") ") "
                                "(bytes-task-byte-count " (move "other") "))")))))
  (testing "a move consumed by task-ready? next to a second bare move"
    (is (= linear-refusal
           (refusal ":bool" (str "(if (task-ready? " (move "request") ") "
                                 "(task-ready? " (move "other") ") false)"))))))

(deftest dropped-or-escaping-moves-are-still-refused
  (testing "a move whose task is neither consumed nor returned"
    (is (= linear-refusal
           (refusal ":i64" (str "(do " (move "request") " 0)")))))
  (testing "a linear result that is a consumed answer, not the move"
    (is (= linear-refusal
           (refusal result-type (str "(do (task-ready? " (move "request") ") "
                                     (move "other") ")"))))))

(deftest only-a-marked-comparison-is-unwrapped
  (let [call (list 'typed-cap-call 14 '[:record :r []] '[:task [:stream :bytes]] 'request)]
    (testing "an unmarked (= (task-ready? <move>) 1) is left as written"
      (is (= (list '= (list 'task-ready? call) 1)
             (closure-types/unwrap-linear-bool-answers
              (list '= (list 'task-ready? call) 1)))))
    (testing "the head desugar marks is seen through"
      (is (= (list 'task-ready? call)
             (closure-types/unwrap-linear-bool-answers
              (list '= (list (vary-meta 'task-ready? assoc
                                        :kotoba.compiler.frontend.desugar/i64-answer true)
                             call)
                    1)))))
    (testing "a mark under any other comparand is not seen through"
      (let [marked (vary-meta 'task-ready? assoc
                              :kotoba.compiler.frontend.desugar/i64-answer true)]
        (is (= (list '= (list 'task-ready? call) 0)
               (closure-types/unwrap-linear-bool-answers
                (list '= (list marked call) 0))))))))

;; The :kotoba (selfhost) route keeps the mark as a head span instead of symbol
;; meta. Its forms are not executable on this host, so they are read here with
;; this library's own reader, which selects the `:kotoba` branch of every
;; `#?(...)` exactly as the selfhost frontend does. The writer (desugar) and the
;; reader (closure-types) must name one sentinel; they named -4294967296 and -7.
(def ^:private sema-src
  #?(:clj "kotoba/compiler/frontend/"
     :cljs (path/resolve (path/dirname *file*) "../../../src/kotoba/compiler/frontend")))

(defn- kotoba-defn [file fname]
  (let [source #?(:clj (slurp (io/resource (str sema-src file)))
                  :cljs (.readFileSync (js/require "node:fs") (path/join sema-src file) "utf8"))]
    (some (fn [form] (when (and (seq? form) (contains? '#{defn defn-} (first form)) (= fname (second form))) form))
          (kotoba-reader/read-forms source))))

(defn- calls? [form head]
  (boolean (some #(and (seq? %) (= head (first %))) (tree-seq coll? seq form))))

(deftest kotoba-route-writer-and-reader-name-one-sentinel
  (let [mark (kotoba-defn "desugar.cljk" 'i64-answer-mark)
        span (kotoba-defn "closure_types.cljk" 'i64-answer-span)
        writer (kotoba-defn "desugar.cljk" 'bool-predicate-answer)
        marked? (kotoba-defn "closure_types.cljk" 'i64-answer-marked?)
        unwrap (kotoba-defn "closure_types.cljk" 'unwrap-linear-bool-answers)
        check (kotoba-defn "closure_types.cljk" 'ct-check-linear-function)]
    (testing "both sentinels are :kotoba-route definitions of one :i64 constant"
      (is (= ['defn 'i64-answer-mark [] :i64] (vec (take 4 mark))))
      (is (= ['defn 'i64-answer-span [] :i64] (vec (take 4 span))))
      (is (= (nth mark 4) (nth span 4)) "the span desugar writes is the span closure-types reads"))
    (testing "the writer stores the mark as the head span; the reader compares that span"
      (is (calls? writer 'i64-answer-mark))
      (is (some #(= [:span '(i64-answer-mark)] %) (partition 2 1 (tree-seq coll? seq writer))))
      (is (calls? marked? 'form/span-of))
      (is (calls? marked? 'i64-answer-span)))
    (testing "the linear check goes through the marked unwrap"
      (is (calls? unwrap 'i64-answer-marked?))
      (is (calls? check 'unwrap-linear-bool-answers)))))
