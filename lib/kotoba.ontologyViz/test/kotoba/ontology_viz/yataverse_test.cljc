(ns kotoba.ontology-viz.yataverse-test
  (:require [clojure.string :as str]
            [clojure.test :refer [deftest is testing]]
            [kotoba.ontology-viz :as ov]
            [kotoba.ontology-viz.semantic :as sem]))

(defn- refusal-reason [f]
  (try
    (f)
    ::no-throw
    (catch #?(:clj clojure.lang.ExceptionInfo
              :cljs :default) e
      (:reason (ex-data e)))))

;; Exact official reference fixture from Yataverse PR #83 (HEAD ef29596b):
;; `test/fixtures/ontology-graph-v1.json`.
(def yataverse-pr83-fixture
  {"schema" "yataverse.ontology.graph/v1"
   "version" 1
   "basisCid" "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"
   "id" "yataverse-seeded-kotoba-ontology"
   "stats" {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1}
   "nodeCount" 9
   "meta" {"id" "yataverse-seeded-kotoba-ontology"
           "snapshotSchema" "yataverse.ontology.snapshot/v1"
           "stats" {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1}
           "nodeCount" 9
           "edgeCount" 14
           "layerCount" 3
           "truncated" false
           "edgesTruncated" false}
   "layers" [{"id" "connector" "label" "Connectors" "order" 0 "nodeCount" 3}
             {"id" "object-type" "label" "Object Types" "order" 1 "nodeCount" 2}
             {"id" "fact" "label" "Facts (Provenance-Tagged)" "order" 2 "nodeCount" 4}]
   "nodes" [{"id" "connector:jp.agencies" "label" "jp.agencies" "kind" "connector" "layer" "connector"
             "meta" {"name" "Japan Public Agency Registry" "objectType" "agency" "status" "implemented"}}
            {"id" "connector:jp.geps" "label" "jp.geps" "kind" "connector" "layer" "connector"
             "meta" {"name" "GEPS 落札実績オープンデータ" "objectType" "tender" "status" "implemented"
                     "repo" "https://github.com/kotoba-lang/goyoukiki"}}
            {"id" "connector:jp.kkj" "label" "jp.kkj" "kind" "connector" "layer" "connector"
             "meta" {"name" "kkj.go.jp 官公需情報ポータル 検索API" "objectType" "tender" "status" "implemented"
                     "repo" "https://github.com/kotoba-lang/goyoukiki"}}
            {"id" "type:agency" "label" "agency" "kind" "object-type" "layer" "object-type"
             "meta" {"name" "Procurement Agency" "requiredAttributes" ["jurisdiction" "name"] "key" ["name"]}}
            {"id" "type:tender" "label" "tender" "kind" "object-type" "layer" "object-type"
             "meta" {"name" "Procurement Tender / Opportunity" "requiredAttributes" ["status"] "key" ["status"]}}
            {"id" "fact:agency:ag-digital" "label" "agency:ag-digital" "kind" "fact" "layer" "fact"
             "meta" {"id" "ag-digital" "ontology/type" "agency" "ontology/source" "jp.agencies"
                     "name" "Digital Agency" "jurisdiction" "jp-national"}}
            {"id" "fact:agency:ag-tokyo" "label" "agency:ag-tokyo" "kind" "fact" "layer" "fact"
             "meta" {"id" "ag-tokyo" "ontology/type" "agency" "ontology/source" "jp.agencies"
                     "name" "Tokyo Metropolitan Government" "jurisdiction" "jp-tokyo"}}
            {"id" "fact:tender:geps-2026-042" "label" "tender:geps-2026-042" "kind" "fact" "layer" "fact"
             "meta" {"id" "geps-2026-042" "ontology/type" "tender" "ontology/source" "jp.geps"
                     "ontology/fetched-at" "2026-11-27T00:00:00Z" "ontology/confidence" 0.92
                     "status" "awarded" "title" "Municipal Open-Data Catalog Federation"
                     "jurisdiction" "jp-tokyo" "amount" 8500000}}
            {"id" "fact:tender:kkj-2026-001" "label" "tender:kkj-2026-001" "kind" "fact" "layer" "fact"
             "meta" {"id" "kkj-2026-001" "ontology/type" "tender" "ontology/source" "jp.kkj"
                     "ontology/fetched-at" "2026-11-27T00:00:00Z" "ontology/confidence" 0.96
                     "status" "open" "title" "Content-Addressed Archive Gateway Pilot"
                     "jurisdiction" "jp-national" "amount" 12000000}}]
   "edges" [{"id" "e1" "from" "connector:jp.agencies" "to" "type:agency" "label" "produces" "kind" "provenance"
             "meta" {"connectorId" "jp.agencies" "objectType" "agency"}}
            {"id" "e2" "from" "connector:jp.geps" "to" "type:tender" "label" "produces" "kind" "provenance"
             "meta" {"connectorId" "jp.geps" "objectType" "tender"}}
            {"id" "e3" "from" "connector:jp.kkj" "to" "type:tender" "label" "produces" "kind" "provenance"
             "meta" {"connectorId" "jp.kkj" "objectType" "tender"}}
            {"id" "e4" "from" "type:tender" "to" "type:agency" "label" "tender_with_agency (agency_id=id)" "kind" "join"
             "meta" {"joinName" "tender_with_agency" "kind" "inner" "matchedRows" 2 "coverageRatio" 1}}
            {"id" "e5" "from" "fact:agency:ag-digital" "to" "type:agency" "label" "ontology/type" "kind" "instance"
             "meta" {"source" "jp.agencies"}}
            {"id" "e6" "from" "fact:agency:ag-digital" "to" "connector:jp.agencies" "label" "ontology/source" "kind" "provenance"
             "meta" {"source" "jp.agencies"}}
            {"id" "e7" "from" "fact:agency:ag-tokyo" "to" "type:agency" "label" "ontology/type" "kind" "instance"
             "meta" {"source" "jp.agencies"}}
            {"id" "e8" "from" "fact:agency:ag-tokyo" "to" "connector:jp.agencies" "label" "ontology/source" "kind" "provenance"
             "meta" {"source" "jp.agencies"}}
            {"id" "e9" "from" "fact:tender:geps-2026-042" "to" "type:tender" "label" "ontology/type" "kind" "instance"
             "meta" {"source" "jp.geps"}}
            {"id" "e10" "from" "fact:tender:geps-2026-042" "to" "connector:jp.geps" "label" "ontology/source" "kind" "provenance"
             "meta" {"source" "jp.geps"}}
            {"id" "e11" "from" "fact:tender:kkj-2026-001" "to" "type:tender" "label" "ontology/type" "kind" "instance"
             "meta" {"source" "jp.kkj"}}
            {"id" "e12" "from" "fact:tender:kkj-2026-001" "to" "connector:jp.kkj" "label" "ontology/source" "kind" "provenance"
             "meta" {"source" "jp.kkj"}}
            {"id" "e13" "from" "fact:tender:geps-2026-042" "to" "fact:agency:ag-tokyo" "label" "tender_with_agency" "kind" "join-instance"
             "meta" {"leftKey" "agency_id" "rightKey" "id"}}
            {"id" "e14" "from" "fact:tender:kkj-2026-001" "to" "fact:agency:ag-digital" "label" "tender_with_agency" "kind" "join-instance"
             "meta" {"leftKey" "agency_id" "rightKey" "id"}}]
   "joins" [{"name" "tender_with_agency"
             "leftType" "tender"
             "rightType" "agency"
             "leftKey" "agency_id"
             "rightKey" "id"
             "kind" "inner"
             "leftCount" 2
             "rightCount" 2
             "matchedLeft" 2
             "matchedRows" 2
             "coverageRatio" 1}]
   "coverage" {"byConnector" {"jp.agencies" 2 "jp.geps" 1 "jp.kkj" 1}
               "byObjectType" {"agency" 2 "tender" 2}
               "byJurisdiction" {"jp-national" 2 "jp-tokyo" 2}
               "totalJoins" 1
               "totalMatchedJoinRows" 2}
   "truncated" false
   "edgesTruncated" false
   "graphCid" "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq"})

(deftest yataverse-pr83-roundtrip-and-rendering-test
  (testing "detects Yataverse PR #83 graph and converts cleanly to Kotoba ontology.graph/v1"
    (is (true? (ov/yataverse-graph? yataverse-pr83-fixture)))
    (let [kg (ov/<-yataverse-graph yataverse-pr83-fixture)]
      (is (= "ontology.graph/v1" (:schema/version kg)))
      (is (= "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"
             (get-in kg [:basis :root-cid])))
      (is (= 9 (count (:nodes kg))))
      (is (= 14 (count (:edges kg))))
      (is (= 1 (count (:joins kg))))
      (is (= :syntax-only (get-in kg [:basis :cid-verification])))
      (is (= :verified (get-in kg [:basis :graph-cid-verification])))
      ;; Exact array order is preserved (e1, e2, ..., e14 — NOT e1, e10, ...)
      (is (= ["e1" "e2" "e3" "e4" "e5" "e6" "e7" "e8" "e9" "e10" "e11" "e12" "e13" "e14"]
             (mapv :id (:edges kg))))
      (is (= (mapv #(get % "id") (get yataverse-pr83-fixture "nodes"))
             (mapv :id (:nodes kg))))
      ;; Round-trip back to Yataverse PR #83 (HEAD ef29596b) wire format
      (let [yv (ov/->yataverse-graph kg)
            {:keys [cid bytes byte-length]} (ov/encode-ontology-graph-dag-cbor yv)]
        (is (= "yataverse.ontology.graph/v1" (:schema yv)))
        (is (= 1 (:version yv)))
        (is (= "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em" (:basisCid yv)))
        (is (= "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq" (:graphCid yv)))
        (is (= "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq" cid)
            "canonical DAG-CBOR CID of round-tripped graph must match Yataverse PR #83 byte-for-byte")
        (is (= 4588 byte-length)
            "canonical DAG-CBOR byte length must match Yataverse PR #83 encodeOntologyGraphDagCbor")
        (is (= [0xae 0x62 0x69 0x64 0x78 0x20 0x79 0x61 0x74 0x61 0x76 0x65 0x72 0x73 0x65 0x2d]
               (subvec bytes 0 16))
            "canonical DAG-CBOR header bytes must match Yataverse PR #83 exactly")
        (is (= ["e1" "e2" "e3" "e4" "e5" "e6" "e7" "e8" "e9" "e10" "e11" "e12" "e13" "e14"]
               (mapv :id (:edges yv))))
        (is (= (mapv #(get % "id") (get yataverse-pr83-fixture "nodes"))
               (mapv :id (:nodes yv))))
        (is (= 9 (:nodeCount yv)))
        (is (= false (:truncated yv)))
        (is (= false (:edgesTruncated yv)))
        (is (= {:id "yataverse-seeded-kotoba-ontology"
                :snapshotSchema "yataverse.ontology.snapshot/v1"
                :stats {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1}
                :nodeCount 9
                :edgeCount 14
                :layerCount 3
                :truncated false
                :edgesTruncated false}
               (:meta yv)))
        (is (= 9 (count (:nodes yv))))
        (is (= 14 (count (:edges yv))))
        (is (every? #(and (string? (:from %)) (string? (:to %)) (map? (:meta %))) (:edges yv)))
        (is (every? #(and (string? (:id %)) (integer? (:nodeCount %))) (:layers yv)))
        (is (= "tender_with_agency" (get-in yv [:joins 0 :name])))
        (is (= 2 (get-in yv [:joins 0 :matchedRows])))
        (is (= 1 (get-in yv [:joins 0 :coverageRatio])))
        (is (= 2 (get-in yv [:coverage "totalMatchedJoinRows"]))))

      ;; Filtered / modified graph must NEVER inherit stale graphCid; it must recompute fresh CID
      (let [filtered-kg (ov/filter-graph kg {:layers ["connector" "ontology"]})
            filtered-yv (ov/->yataverse-graph filtered-kg)
            {recomputed :cid} (ov/encode-ontology-graph-dag-cbor filtered-yv)]
        (is (not= "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq" (:graphCid filtered-yv))
            "filtered graph must not inherit the unfiltered input graphCid")
        (is (= recomputed (:graphCid filtered-yv))
            "filtered graph graphCid must match its own canonical DAG-CBOR bytes")
        ;; Re-ingesting the filtered Yataverse graph verifies its freshly computed graphCid
        (is (= 5 (count (:nodes (ov/<-yataverse-graph filtered-yv))))))))

  (testing "direct rendering and Semantic UI ops work on raw Yataverse PR #83 fixture"
    (let [svg (ov/render-svg yataverse-pr83-fixture {:title "Yataverse Seeded"})
          html (ov/render-html yataverse-pr83-fixture {:title "Yataverse Seeded"})
          ins (ov/invoke yataverse-pr83-fixture "ontology.inspect" {:node-id "type:tender"})
          vw (ov/invoke yataverse-pr83-fixture "ontology.view" {:format "svg" :title "YV View"})]
      (is (str/includes? svg "data-node-id=\"fact:tender:kkj-2026-001\""))
      (is (str/includes? svg "tender_with_agency"))
      (is (str/includes? html "data-screen-state="))
      (is (str/includes? html "tender_with_agency"))
      (is (true? (:found ins)))
      (is (= 1 (count (:joins ins))))
      (is (= "svg" (:format vw)))
      (is (str/includes? (:content vw) "YV View"))))

  (testing "Yataverse operation adapter returns yataverse.ontology.operations/v1 envelopes"
    (let [g-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {})
          i-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.inspect" {})
          i-node (ov/invoke-yataverse yataverse-pr83-fixture "ontology.inspect" {:node-id "type:tender"})
          v-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.view" {:format "all" :title "YV All"})
          s-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.query_sql"
                                     {:query "SELECT id, kind FROM nodes WHERE layer = 'connector'"})
          q-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.query_sparql"
                                     {:query "SELECT ?s ?o WHERE { ?s rdf:type ?o } LIMIT 5"})]
      (is (true? (:ok g-res)))
      (is (= "yataverse.ontology.operations/v1" (:schemaVersion g-res)))
      (is (= "yataverse.ontology.graph/v1" (get-in g-res [:result :schema])))
      (is (= 2 (count (get-in i-res [:result :objectTypes]))))
      (is (= 3 (count (get-in i-res [:result :connectors]))))
      (is (= "yataverse.ontology.graph/v1" (get-in i-res [:result :schema]))
          "graph-only inspect must not masquerade as yataverse.ontology.snapshot/v1")
      (is (= "graph-only" (get-in i-res [:result :inspectionScope])))
      (is (false? (get-in i-res [:result :snapshotClosureVerified])))
      (is (= {:graph "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq"}
             (get-in i-res [:result :blockCids]))
          "graph-only inspect must not fabricate snapshot block closure CIDs")
      (is (= {:graph "bafyreie3xwjslrn6pyi67spmdclzdqtdqq3xkpo5oz6nt7b6almfid72pq"}
             (get-in i-node [:result :blockCids])))
      (is (= "yataverse.ontology.graph/v1" (get-in i-node [:result :schema]))
          "single-node ontology.inspect must include required schema field matching advertised outputSchema")
      (is (= "yataverse.ontology.operations/v1" (get-in v-res [:result :semanticSchema :schema])))
      (is (some? (get-in v-res [:result :viewModel])))
      (is (string? (get-in v-res [:result :svg])))
      (is (string? (get-in v-res [:result :html])))
      (is (= 3 (get-in s-res [:result :rowCount])))
      (is (= 9 (get-in s-res [:result :scannedRows])))
      (is (= "select" (get-in q-res [:result :form])))
      (is (= 5 (get-in q-res [:result :rowCount])))
      (is (string? (get-in q-res [:result :algebraEdn])))
      (is (str/includes? (get-in q-res [:result :algebraEdn]) ":pattern"))
      (is (str/includes? (get-in q-res [:result :algebraEdn]) "{:rdf/type :iri :value \"http://www.w3.org/1999/02/22-rdf-syntax-ns#type\"}"))
      ;; Yataverse PR #83 ASK shape (form: "ask", boolean: true/false) + algebraEdn input
      (let [ask-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.query_sparql"
                                         {:query "ASK { connector:jp.kkj produces type:tender }"})
            edn-res (ov/invoke-yataverse yataverse-pr83-fixture "ontology.query_sparql"
                                         {:algebraEdn "{:sparql/op :project :vars [?s] :pattern {:sparql/op :bgp :patterns [[?s {:rdf/type :iri :value \"produces\"} {:rdf/type :iri :value \"type:tender\"}]]}}"})]
        (is (= "ask" (get-in ask-res [:result :form])))
        (is (true? (get-in ask-res [:result :boolean])))
        (is (not (contains? (:result ask-res) :ask)))
        (is (= 2 (get-in edn-res [:result :rowCount]))))
      ;; activeLayers: null (all 9 nodes) vs activeLayers: [] (0 nodes) + maxNodes + unsupported params
      (let [null-al-g (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {:activeLayers nil})
            empty-al-g (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {:activeLayers []})
            empty-al-v (ov/invoke-yataverse yataverse-pr83-fixture "ontology.view" {:format "json" :activeLayers []})
            capped-g (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {:maxNodes 4})]
        (is (= 9 (count (get-in null-al-g [:result :nodes])))
            "explicit activeLayers: null/nil must match omitted (all 9 nodes)")
        (is (= 0 (count (get-in empty-al-g [:result :nodes]))))
        (is (= 0 (count (get-in empty-al-g [:result :edges]))))
        ;; Matches merged Yataverse 1a6273b2 (src/ontology-viz.mjs:546-606):
        ;; display projection (activeLayers:[] / maxNodes) filters nodes/edges & sets truncated=true
        ;; while preserving snapshot-wide stats, joins, and coverage over the authorized population!
        (is (= {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1}
               (get-in empty-al-g [:result :stats])))
        (is (= 1 (count (get-in empty-al-g [:result :joins]))))
        (is (= 2 (get-in empty-al-g [:result :coverage "totalMatchedJoinRows"])))
        (is (true? (get-in empty-al-g [:result :truncated]))
            "activeLayers: [] filtering out all 9 candidates must set truncated=true")
        (is (= 0 (count (get-in empty-al-v [:result :viewModel :graph :nodes]))))
        (is (= 1 (count (get-in empty-al-v [:result :viewModel :graph :joins]))))
        (is (= 4 (count (get-in capped-g [:result :nodes]))))
        (is (= 1 (count (get-in capped-g [:result :edges]))))
        (is (= {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1}
               (get-in capped-g [:result :stats])))
        (is (= 2 (get-in capped-g [:result :coverage "totalMatchedJoinRows"])))
        (is (true? (get-in capped-g [:result :truncated])))
        (is (= :invalid-limit (refusal-reason #(ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {:maxNodes 0}))))
        (is (= :invalid-limit (refusal-reason #(ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph" {:maxNodes 501}))))
        (is (= :unsupported-operation-param (refusal-reason #(ov/invoke-yataverse yataverse-pr83-fixture "ontology.inspect" {:carBase64 "AAAA"}))))
        (is (= :unsupported-operation-param (refusal-reason #(ov/invoke-yataverse yataverse-pr83-fixture "ontology.view" {:apiBase "/x"})))))))

  (testing "KotobaSpec v1.0: basisCid pin and visibility (allowedSources / jurisdiction) fail closed AND recompute joins/coverage"
    (let [wrong-cid "bafyreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku"
          deny-all (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                        {:visibility {:allowedSources []}})
          only-kkj (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                        {:visibility {:allowedSources ["jp.kkj"]}})
          only-tokyo (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                          {:visibility {:jurisdiction "jp-tokyo"}})
          deny-jur (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                        {:visibility {:jurisdiction []}})
          deny-sql (ov/invoke-yataverse yataverse-pr83-fixture "ontology.query_sql"
                                        {:query "SELECT id FROM nodes"
                                         :visibility {:allowedSources []}})]
      (is (= :basis-cid-mismatch
             (refusal-reason #(ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                                   {:basisCid wrong-cid}))))
      (is (= 0 (count (get-in deny-all [:result :nodes])))
          "empty allowedSources: [] must fail closed with 0 nodes")
      (is (= 0 (count (get-in deny-all [:result :edges]))))
      (is (= 0 (count (get-in deny-all [:result :joins])))
          "empty allowedSources: [] must not leak join metadata")
      (is (= 0 (get-in deny-all [:result :coverage :totalMatchedJoinRows])))
      (is (= 0 (get-in deny-sql [:result :rowCount])))
      (is (= ["fact:tender:kkj-2026-001"]
             (mapv :id (filter #(= "fact" (:kind %)) (get-in only-kkj [:result :nodes]))))
          "allowedSources: [jp.kkj] must filter out jp.geps and jp.agencies facts")
      (is (= 0 (get-in only-kkj [:result :joins 0 :matchedRows]))
          "when right-hand agency facts are filtered out by allowedSources, join matchedRows must recompute to 0")
      (is (= 1 (get-in only-kkj [:result :joins 0 :leftCount])))
      (is (= #{"fact:agency:ag-tokyo" "fact:tender:geps-2026-042"}
             (set (map :id (filter #(= "fact" (:kind %)) (get-in only-tokyo [:result :nodes])))))
          "jurisdiction: jp-tokyo must keep only jp-tokyo facts")
      (is (= 1 (get-in only-tokyo [:result :joins 0 :matchedRows]))
          "jurisdiction: jp-tokyo must recompute join matchedRows to 1 (not leak 2 from jp-national)")
      (let [tokyo-join-edge (first (filter #(= "join" (:kind %)) (get-in only-tokyo [:result :edges])))
            kkj-join-edge (first (filter #(= "join" (:kind %)) (get-in only-kkj [:result :edges])))]
        (is (= 1 (get-in tokyo-join-edge [:meta "matchedRows"]))
            "type-level join edge metadata matchedRows must also recompute to 1 under jurisdiction filter")
        (is (= 0 (get-in kkj-join-edge [:meta "matchedRows"]))
            "type-level join edge metadata matchedRows must recompute to 0 when right-hand facts are hidden")
        (is (= 0 (get-in kkj-join-edge [:meta "coverageRatio"]))))
      ;; Native value-matching join must re-evaluate over visible facts (NOT collapse to 0!)
      (let [native-vis (ov/invoke
                        (ov/project-graph
                         {:ontology {:object-types [{:id :tender :name "Tender"}
                                                    {:id :country :name "Country"}]}
                          :facts [{:id "t1" :ontology/type :tender :ontology/source :jp.kkj :code "JP" :jurisdiction "jp-national"}
                                  {:id "t2" :ontology/type :tender :ontology/source :jp.geps :code "US" :jurisdiction "us-fed"}
                                  {:id "c1" :ontology/type :country :iso "JP" :jurisdiction "jp-national"}
                                  {:id "c2" :ontology/type :country :iso "US" :jurisdiction "us-fed"}]
                          :joins [{:id "join:native" :from-type :tender :from-attr :code
                                   :to-type :country :to-attr :iso :match-rule :exact}]})
                        "ontology.graph"
                        {:jurisdiction "jp-national"})]
        (is (= 1 (get-in native-vis [:joins 0 :matched-count]))
            "native value-matching join must re-evaluate on visible facts (not collapse to 0)")
        (is (= 1 (get-in native-vis [:joins 0 :total-source-count]))))
      (is (= 0 (count (filter #(= "fact" (:kind %)) (get-in deny-jur [:result :nodes]))))
          "empty jurisdiction: [] must fail closed")))

  (testing "KotobaSpec v1.0: empty standard layer (nodeCount: 0) preserved on round-trip and projection"
    (let [no-facts-body (-> yataverse-pr83-fixture
                            (dissoc "graphCid")
                            (assoc "nodes" (vec (remove #(= "fact" (get % "layer"))
                                                        (get yataverse-pr83-fixture "nodes"))))
                            (assoc "edges" (vec (take 4 (get yataverse-pr83-fixture "edges"))))
                            (assoc "nodeCount" 5)
                            (assoc-in ["meta" "nodeCount"] 5)
                            (assoc-in ["meta" "edgeCount"] 4)
                            (assoc-in ["layers" 2 "nodeCount"] 0))
          {expected-cid :cid} (ov/encode-ontology-graph-dag-cbor no-facts-body)
          no-facts-yv (assoc no-facts-body "graphCid" expected-cid)
          kg (ov/<-yataverse-graph no-facts-yv)
          rt (ov/->yataverse-graph kg)]
      (is (= ["connector" "object-type" "fact"] (mapv :id (:layers rt)))
          "standard 3 layers must not be dropped when fact nodeCount is 0")
      (is (= [3 2 0] (mapv :nodeCount (:layers rt))))
      (is (= expected-cid (:graphCid rt)))
      ;; Newly projected Kotoba graph without facts also preserves all 3 standard layers
      (let [proj-kg (ov/project-graph {:ontology {:object-types [{:id :agency :name "Agency"}]}
                                       :connectors {:connectors [{:id :jp.agencies :name "Agencies" :object-type :agency}]}})
            proj-yv (ov/->yataverse-graph proj-kg)]
        (is (= ["connector" "object-type" "fact"] (mapv :id (:layers proj-yv))))
        (is (= [1 1 0] (mapv :nodeCount (:layers proj-yv))))
        (is (= 2 (count (:nodes (ov/<-yataverse-graph proj-yv))))))))

  (testing "KotobaSpec v1.0: $awaiType decimal normalization, integer equivalence, and non-finite refusal"
    (let [float-map {"a" 0.92 "b" 0.5 "c" 0.123456 "d" 0.0001 "e" 1.0e-7}
          explicit-decimal-map {"a" {"$awaiType" "decimal" "value" "0.92"}
                                "b" {"$awaiType" "decimal" "value" "0.5"}
                                "c" {"$awaiType" "decimal" "value" "0.123456"}
                                "d" {"$awaiType" "decimal" "value" "0.0001"}
                                "e" {"$awaiType" "decimal" "value" "1e-7"}}
          {cid-f :cid bytes-f :bytes} (ov/encode-ontology-graph-dag-cbor float-map)
          {cid-e :cid bytes-e :bytes} (ov/encode-ontology-graph-dag-cbor explicit-decimal-map)
          {cid-int :cid} (ov/encode-ontology-graph-dag-cbor {"n" 1 "z" 0})
          {cid-flt-int :cid} (ov/encode-ontology-graph-dag-cbor {"n" 1.0 "z" -0.0})]
      (is (= bytes-e bytes-f)
          "non-integer floats must encode identically to Yataverse {$awaiType: decimal} maps")
      (is (= cid-e cid-f))
      (is (= cid-int cid-flt-int)
          "integer-valued floats (1.0, -0.0) must encode as CBOR integers identically to 1, 0")
      (is (= :dag-cbor-non-finite
             (refusal-reason #(ov/encode-ontology-graph-dag-cbor {"bad" ##NaN}))))
      (is (= :dag-cbor-non-finite
             (refusal-reason #(ov/encode-ontology-graph-dag-cbor {"bad" ##Inf}))))
      (is (= :dag-cbor-non-finite
             (refusal-reason #(ov/encode-ontology-graph-dag-cbor {"bad" ##-Inf})))))))

(deftest yataverse-negative-validation-test
  (is (= :invalid-yataverse-graph
         (refusal-reason #(ov/<-yataverse-graph {"schema" "wrong/v1" "version" 1}))))
  (is (= :invalid-yataverse-graph
         (refusal-reason #(ov/<-yataverse-graph {"schema" "yataverse.ontology.graph/v1" "version" 2}))))
  (is (= :invalid-cid
         (refusal-reason #(ov/<-yataverse-graph (assoc yataverse-pr83-fixture "basisCid" "baaaaaaaaaaaaaaaaaaaaaaaa")))))
  (is (= :invalid-cid
         (refusal-reason #(ov/<-yataverse-graph (assoc yataverse-pr83-fixture "graphCid" "baaaaaaaaaaaaaaaaaaaaaaaa")))))
  (is (= :invalid-yataverse-graph
         (refusal-reason #(ov/<-yataverse-graph (assoc yataverse-pr83-fixture "nodeCount" 999))))
      "inconsistent top-level nodeCount must fail closed")
  (is (= :invalid-yataverse-graph
         (refusal-reason #(ov/<-yataverse-graph (assoc yataverse-pr83-fixture "nodes" [{"id" "n1" "kind" "unknown-kind"}])))))
  (testing "tampered array order with stale graphCid fails closed with exact KotobaSpec v1.0 recomputed CID"
    (let [lex-sorted-edges (vec (sort-by #(get % "id") (get yataverse-pr83-fixture "edges")))
          reordered-edges-yv (assoc yataverse-pr83-fixture "edges" lex-sorted-edges)
          reversed-nodes-yv (assoc yataverse-pr83-fixture "nodes" (vec (reverse (get yataverse-pr83-fixture "nodes"))))
          err-data (try
                     (ov/<-yataverse-graph reordered-edges-yv)
                     nil
                     (catch #?(:clj clojure.lang.ExceptionInfo :cljs :default) e
                       (ex-data e)))]
      (is (= :graph-cid-mismatch (:reason err-data))
          "lexicographically reordered edges (e1, e10, ...) with old graphCid must fail closed")
      (is (= "bafyreid2ie7idv5vljfojdocazd4a4zqixz7di2nshjvvdbkknnitrye2i" (:computed err-data))
          "recomputed CID for e1,e10,... reordered edges must match KotobaSpec v1.0 vector exactly")
      (is (= :graph-cid-mismatch
             (refusal-reason #(ov/<-yataverse-graph reversed-nodes-yv)))
          "reordered nodes with old graphCid must fail closed"))))

(deftest kotobaspec-v101-unicode-ordering-and-two-axis-verification-test
  (let [u10000 "\uD800\uDC00"  ;; U+10000: UTF-16 [0xD800 0xDC00], UTF-8 4B [F0 90 80 80]
        uE000  "\uE000"        ;; U+E000:  UTF-16 [0xE000],        UTF-8 3B [EE 80 80]
        uE000a "\uE000a"]      ;; U+E000+'a':                      UTF-8 4B [EE 80 80 61]
    (testing "KotobaSpec v1.0.1 (a) Array sort UTF-16 positive: U+10000 precedes U+E000 with deterministic bytes & CID"
      (is (neg? (compare u10000 uE000))
          "UTF-16 code-unit compare must place U+10000 (0xD800) before U+E000 (0xE000)")
      (let [kg (ov/project-graph
                {:ontology {:object-types [{:id :tender :name "Tender"}]}
                 :facts [{:id (str "tender:" uE000) :ontology/type :tender :jurisdiction uE000}
                         {:id (str "tender:" u10000) :ontology/type :tender :jurisdiction u10000}]
                 :basis {:id "unicode-order-fixture"
                         :root-cid "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"}})
            yv (ov/->yataverse-graph kg)
            fact-ids (mapv :id (filter #(= "fact" (:layer %)) (:nodes yv)))
            {:keys [cid bytes]} (ov/encode-ontology-graph-dag-cbor yv)
            rt (ov/<-yataverse-graph yv)]
        (is (= [(str "entity:tender:" u10000) (str "entity:tender:" uE000)] fact-ids)
            "newly projected array must sort nodes by UTF-16 code-unit order (U+10000 before U+E000)")
        (is (= cid (:graphCid yv)))
        (is (= :ok (ov/validate-dag-cbor! bytes)))
        (is (= :verified (get-in rt [:basis :graph-cid-verification])))
        (is (= :syntax-only (get-in rt [:basis :basis-cid-verification])))
        (is (= :syntax-only (get-in rt [:basis :cid-verification])))

        (testing "KotobaSpec v1.0.1 (b) Array sort UTF-16 negative: [...U+E000..., ...U+10000...] + stale graphCid -> :graph-cid-mismatch"
          (let [non-facts (vec (remove #(= "fact" (:layer %)) (:nodes yv)))
                rev-facts (vec (reverse (filter #(= "fact" (:layer %)) (:nodes yv))))
                tampered (assoc yv :nodes (into non-facts rev-facts))]
            (is (= :graph-cid-mismatch
                   (refusal-reason #(ov/<-yataverse-graph tampered)))
                "reordered Unicode array [U+E000, U+10000] with stale graphCid must fail closed")))))

    (testing "KotobaSpec v1.0.1 (c) DAG-CBOR map key UTF-8 positive: U+E000 (3B) -> U+E000a (4B) -> U+10000 (4B)"
      (let [bytes (ov/encode-dag-cbor {u10000 3 uE000a 2 uE000 1})
            expected-bytes [0xa3
                            0x63 0xee 0x80 0x80 0x01
                            0x64 0xee 0x80 0x80 0x61 0x02
                            0x64 0xf0 0x90 0x80 0x80 0x03]
            decoded (ov/decode-dag-cbor bytes)]
        (is (= expected-bytes bytes)
            "canonical DAG-CBOR bytes must sort keys by UTF-8 byte length then unsigned UTF-8 byte value")
        (is (nil? (ov/validate-dag-cbor bytes)))
        (is (= [uE000 uE000a u10000] (:root-keys decoded)))
        (is (= {uE000 1 uE000a 2 u10000 3} (:value decoded)))))

    (testing "KotobaSpec v1.0.1 (d) Non-canonical UTF-16 map key order in raw CBOR bytes -> :map-keys-not-sorted"
      (let [non-canon-utf16 [0xa2 0x64 0xf0 0x90 0x80 0x80 0x01 0x63 0xee 0x80 0x80 0x02]
            non-canon-same-len [0xa2 0x64 0xf0 0x90 0x80 0x80 0x01 0x64 0xee 0x80 0x80 0x61 0x02]]
        (is (= :map-keys-not-sorted (ov/validate-dag-cbor non-canon-utf16)))
        (is (= :map-keys-not-sorted (refusal-reason #(ov/validate-dag-cbor! non-canon-utf16))))
        (is (= :map-keys-not-sorted (refusal-reason #(ov/decode-dag-cbor non-canon-utf16))))
        (is (= :map-keys-not-sorted (ov/validate-dag-cbor non-canon-same-len)))
        (is (= :map-keys-not-sorted (refusal-reason #(ov/decode-dag-cbor non-canon-same-len))))))

    (testing "KotobaSpec v1.0.1 two-axis verification separation & strict wire non-inclusion"
      (let [kg (ov/<-yataverse-graph yataverse-pr83-fixture)
            yv (ov/->yataverse-graph kg)
            svg (ov/render-svg kg)
            html (ov/render-html kg)
            st (ov/initial-screen-state kg)]
        (is (= :verified (get-in kg [:basis :graph-cid-verification]))
            "graphCid verified against canonical DAG-CBOR bytes")
        (is (= :syntax-only (get-in kg [:basis :basis-cid-verification]))
            "graphCid match MUST NOT promote snapshot basisCid to :verified")
        (is (= :syntax-only (get-in kg [:basis :cid-verification])))
        (is (= "syntax-only" (:basis/basis-cid-verification st)))
        (is (= "verified" (:basis/graph-cid-verification st)))
        (is (str/includes? svg "cid=syntax-only"))
        (is (str/includes? svg "graph-cid=verified"))
        (is (str/includes? html "basis-cid: syntax-only"))
        (is (str/includes? html "graph-cid: verified"))
        (doseq [internal-k [:cid-verification :basis-cid-verification :graph-cid-verification
                            :graphCidVerified :basisCidVerified :verificationScope
                            "cid-verification" "basis-cid-verification" "graph-cid-verification"
                            "graphCidVerified" "basisCidVerified" "verificationScope"
                            "graphVerification" "basisVerification"]]
          (is (not (contains? yv internal-k))
              (str "wire yataverse.ontology.graph/v1 must NEVER contain internal verification key " internal-k)))))

    (testing "Native Kotoba graph -> Yataverse uses Yataverse edge direction (fact->type then fact->connector) & sequential e1..eN, full-precision decimal JSON, and refuses injected verification/proto keys"
      (let [native-kg (ov/project-graph
                       {:ontology {:object-types [{:id :agency :name "Agency"}
                                                  {:id :tender :name "Tender"}]}
                        :connectors {:connectors [{:id :jp.agencies :name "Agencies" :object-type :agency}
                                                  {:id :jp.kkj :name "KKJ" :object-type :tender}]}
                        :facts [{:id "t-1" :ontology/type :tender :ontology/source :jp.kkj
                                 :ontology/confidence 0.123456789}]
                        :basis {:root-cid "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"}})
            native-yv (ov/->yataverse-graph native-kg)
            native-json (ov/json-encode native-yv)
            fact-edges (filterv #(= "entity:t-1" (:from %)) (:edges native-yv))]
        (is (= (mapv #(str "e" (inc %)) (range (count (:edges native-yv))))
               (mapv :id (:edges native-yv)))
            "native Kotoba graph exported to Yataverse must number edges sequentially e1..eN")
        (is (= [{:from "entity:t-1" :to "type:tender" :label "ontology/type" :kind "instance"}
                {:from "entity:t-1" :to "connector:jp.kkj" :label "ontology/source" :kind "provenance"}]
               (mapv #(select-keys % [:from :to :label :kind]) fact-edges))
            "native fact edges must match Yataverse ontology-viz.mjs direction & order (fact->type immediately followed by fact->connector)")
        ;; Multi-type native facts MUST sort by (ontology/type, fact ID) UTF-16 order:
        ;; agency "z" MUST precede tender "a" in both nodes and fact edge pairs!
        (let [multi-kg (ov/project-graph
                        {:ontology {:object-types [{:id :agency :name "Agency"}
                                                   {:id :tender :name "Tender"}]}
                         :connectors {:connectors [{:id :jp.agencies :name "Agencies" :object-type :agency}
                                                   {:id :jp.kkj :name "KKJ" :object-type :tender}]}
                         :facts [{:id "a" :ontology/type :tender :ontology/source :jp.kkj}
                                 {:id "z" :ontology/type :agency :ontology/source :jp.agencies}]
                         :basis {:root-cid "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"}})
              multi-yv (ov/->yataverse-graph multi-kg)
              multi-fact-nodes (mapv :id (filter #(= "fact" (:layer %)) (:nodes multi-yv)))
              multi-fact-edges (filterv #(#{"entity:z" "entity:a"} (:from %)) (:edges multi-yv))]
          (is (= ["entity:z" "entity:a"] multi-fact-nodes)
              "multi-type native facts must order by (type, fact ID): agency 'z' before tender 'a'")
          (is (= [{:from "entity:z" :to "type:agency" :label "ontology/type"}
                  {:from "entity:z" :to "connector:jp.agencies" :label "ontology/source"}
                  {:from "entity:a" :to "type:tender" :label "ontology/type"}
                  {:from "entity:a" :to "connector:jp.kkj" :label "ontology/source"}]
                 (mapv #(select-keys % [:from :to :label]) multi-fact-edges))
              "multi-type native fact edge pairs must order by (type, fact ID): agency 'z' pair before tender 'a' pair"))
        (is (str/includes? native-json "0.123456789")
            "json-encode must preserve full-precision decimals matching DAG-CBOR (no 4-decimal rounding)")
        ;; Injected verification keys in node meta or edge metadata fail closed
        (let [bad-node-meta (assoc-in native-yv [:nodes 0 :meta "graphCidVerified"] true)
              bad-edge-meta (assoc-in native-yv [:edges 0 :meta "verificationScope"] "graph-cid-only")
              bad-proto (assoc native-yv "__proto__" {"polluted" true})]
          (is (= :forbidden-verification-field (refusal-reason #(ov/encode-ontology-graph-dag-cbor bad-node-meta))))
          (is (= :forbidden-verification-field (refusal-reason #(ov/<-yataverse-graph bad-node-meta))))
          (is (= :forbidden-verification-field (refusal-reason #(ov/encode-ontology-graph-dag-cbor bad-edge-meta))))
          (is (= :forbidden-wire-key (refusal-reason #(ov/encode-ontology-graph-dag-cbor bad-proto)))))))))

(deftest l2-join-ambiguity-cid-reset-and-yataverse-projection-test
  (testing "Native multi-candidate join ambiguity (:error vs :all) under visibility filtering"
    (let [make-ambig-graph
          (fn [on-ambig]
            (ov/project-graph
             {:schema {:object-types [{:id :order :label "Order"}
                                      {:id :region :label "Region"}]}
              :facts [{:id "o1" :ontology/type :order :ontology/source :s.orders
                       :jurisdiction "jp" :order/prefix "JP"}
                      {:id "o2" :ontology/type :order :ontology/source :s.orders
                       :jurisdiction "us" :order/prefix "US"}
                      {:id "r1" :ontology/type :region :ontology/source :s.regions
                       :jurisdiction "jp" :region/code "JP-01"}
                      {:id "r2" :ontology/type :region :ontology/source :s.regions
                       :jurisdiction "jp" :region/code "JP-13"}
                      {:id "r3" :ontology/type :region :ontology/source :s.regions
                       :jurisdiction "us" :region/code "US-CA"}]
              :joins [{:id "join:order->region"
                       :from-type :order
                       :to-type :region
                       :from-attr :order/prefix
                       :to-attr :region/code
                       :match-rule :prefix
                       :on-ambiguous on-ambig}]
              :basis {:root-cid "bafyreiguv25njqmgq3nksfula2pkkflztdcltyrc4jzo3gv4yonfnfa4em"}}))
          g-all (make-ambig-graph :all)
          filtered-jp (ov/invoke g-all "ontology.graph" {:jurisdiction "jp"})
          j-jp (first (:joins filtered-jp))
          sql-jp (ov/invoke g-all "ontology.query_sql"
                            {:sql "SELECT id, matched_count, coverage, status FROM joins"
                             :jurisdiction "jp"})
          ;; Force :on-ambiguous :error on the normalized join to verify fail-closed re-evaluation
          g-err-on-filter (assoc-in g-all [:joins 0 :on-ambiguous] :error)]
      (is (= 1 (:matched-count j-jp)))
      (is (= 2 (:matched-rows j-jp)))
      (is (= 1.0 (:coverage j-jp)))
      (is (= :full (:status j-jp)))
      (is (= [["JP" "JP-01"] ["JP" "JP-13"]] (:matched-pairs j-jp)))
      (is (= [{"id" "join:order->region" "matched_count" 1 "coverage" 1.0 "status" "full"}]
             (:rows sql-jp)))
      ;; Multi-candidate prefix under :on-ambiguous :error fails closed
      (is (= :ambiguous-join-match
             (refusal-reason #(ov/invoke g-err-on-filter "ontology.graph" {:jurisdiction "jp"}))))
      ;; Unique candidate ("US" -> "US-CA") under :on-ambiguous :error succeeds
      (let [filtered-us (ov/invoke g-err-on-filter "ontology.graph" {:jurisdiction "us"})
            j-us (first (:joins filtered-us))]
        (is (= 1 (:matched-count j-us)))
        (is (= 1 (:matched-rows j-us)))
        (is (= [["US" "US-CA"]] (:matched-pairs j-us))))))

  (testing "Same-count transform drops stale graph-cid and resets graph-cid-verification to :absent"
    (let [kg (ov/<-yataverse-graph yataverse-pr83-fixture)
          same-vis (ov/invoke kg "ontology.graph" {:allowedSources ["jp.agencies" "jp.geps" "jp.kkj"]})
          same-layers (ov/invoke kg "ontology.graph" {:layers ["connector" "ontology" "instance"]})
          same-svg (ov/invoke kg "ontology.view" {:format "svg" :allowedSources ["jp.agencies" "jp.geps" "jp.kkj"]})]
      (is (= :verified (get-in kg [:basis :graph-cid-verification])))
      (is (some? (get-in kg [:basis :graph-cid])))
      (is (= 9 (count (:nodes same-vis))))
      (is (= 14 (count (:edges same-vis))))
      (is (nil? (get-in same-vis [:basis :graph-cid])))
      (is (= :absent (get-in same-vis [:basis :graph-cid-verification])))
      (is (= 9 (count (:nodes same-layers))))
      (is (= 14 (count (:edges same-layers))))
      (is (nil? (get-in same-layers [:basis :graph-cid])))
      (is (= :absent (get-in same-layers [:basis :graph-cid-verification])))
      (is (not (str/includes? (:content same-svg) "graph-cid=verified")))))

  (testing "Yataverse display projection preserves visibility-authorized join edge meta & snapshot-wide summaries"
    (let [conn-obj (:result (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                                 {:activeLayers ["connector" "object-type"]}))
          join-edge (first (filter #(= "join" (:kind %)) (:edges conn-obj)))
          vis-then-empty (:result (ov/invoke-yataverse yataverse-pr83-fixture "ontology.graph"
                                                       {:allowedSources ["jp.agencies"]
                                                        :activeLayers []}))]
      (is (= 5 (:nodeCount conn-obj)))
      (is (= 4 (count (:edges conn-obj))))
      (is (true? (:truncated conn-obj)))
      (is (= 2 (get-in join-edge [:meta "matchedRows"])))
      (is (= 1 (get-in join-edge [:meta "coverageRatio"])))
      (is (= {"objectTypes" 2 "connectors" 3 "facts" 4 "quads" 34 "joins" 1} (:stats conn-obj)))
      (is (= 2 (get-in conn-obj [:coverage "totalMatchedJoinRows"])))
      ;; Visibility restricts population BEFORE display projection; activeLayers:[] never leaks unauthorized sources
      (is (= 0 (:nodeCount vis-then-empty)))
      (is (= 0 (count (:edges vis-then-empty))))
      (is (true? (:truncated vis-then-empty)))
      (is (= 1 (get-in vis-then-empty [:stats :connectors])))
      (is (= 2 (get-in vis-then-empty [:stats :facts])))
      (is (= 0 (get-in vis-then-empty [:coverage :totalMatchedJoinRows]))))))

(defn mixed-join-graph [ambiguity]
  (-> (ov/project-graph
       {:schema {:object-types [{:id :left :label "Left"}
                                {:id :right :label "Right"}]}
        :facts [{:id "numeric" :ontology/type :left :left/code 1}
                {:id "string" :ontology/type :left :left/code "1"}
                {:id "target-number" :ontology/type :right :right/code 1}
                {:id "target-string" :ontology/type :right :right/code "1"}
                {:id "target-prefix" :ontology/type :right :right/code "1x"}]
        :joins [{:from-type :left :to-type :right
                 :from-attr :left/code :to-attr :right/code
                 :match-rule :prefix :on-ambiguous :all}]})
      (update :nodes
              (fn [nodes]
                (mapv (fn [node]
                        (case (:id node)
                          "entity:numeric" (assoc-in node [:attributes ":left/code"] 1)
                          "entity:target-number" (assoc-in node [:attributes ":right/code"] 1)
                          node))
                      nodes)))
      (assoc-in [:joins 0 :on-ambiguous] ambiguity)))

(deftest mixed-type-join-observations-test
  (let [params {:layers ["ontology" "instance"]}
        graph (mixed-join-graph :all)
        join-result #(first (:joins (ov/invoke % "ontology.graph" params)))
        summary (join-result graph)
        exact (join-result (assoc-in graph [:joins 0 :match-rule] :exact))]
    (is (= {:matched-count 2 :matched-rows 2 :matched-pairs [["1" "1"] ["1" "1"]]}
           (select-keys exact [:matched-count :matched-rows :matched-pairs])))
    (is (= 2 (:matched-count summary)))
    (is (= 4 (:matched-rows summary)))
    (is (= [["1" "1"] ["1" "1"] ["1" "1x"] ["1" "1x"]] (:matched-pairs summary)))
    (is (= :ambiguous-join-match
           (refusal-reason #(ov/invoke (mixed-join-graph :error) "ontology.graph" params))))))

(deftest yataverse-projection-omits-empty-rdf-layer-test
  (let [wire (-> yataverse-pr83-fixture
                 (dissoc "graphCid")
                 (update "nodes" conj {"id" "rdf:subject" "label" "Subject"
                                       "kind" "rdf-subject" "layer" "rdf-subject"})
                 (update "layers" conj {"id" "rdf-subject" "label" "RDF Subjects"
                                        "order" 3 "nodeCount" 1})
                 (assoc "nodeCount" 10)
                 (assoc-in ["meta" "nodeCount"] 10)
                 (assoc-in ["meta" "layerCount"] 4))]
    (doseq [[params expected-count] [[{:activeLayers []} 0] [{:maxNodes 4} 4]]]
      (let [result (:result (ov/invoke-yataverse wire "ontology.graph" params))]
        (is (= expected-count (:nodeCount result)))
        (is (= ["connector" "object-type" "fact"] (mapv :id (:layers result))))
        (is (= 3 (get-in result [:meta :layerCount])))
        (is (= (get wire "stats") (:stats result)))
        (is (= (get wire "coverage") (:coverage result)))
        (is (true? (:truncated result)))))))

(deftest verified-empty-rdf-layer-roundtrip-test
  (let [body (-> yataverse-pr83-fixture
                 (dissoc "graphCid")
                 (update "layers" conj {"id" "rdf-subject" "label" "RDF Subjects"
                                        "order" 3 "nodeCount" 0})
                 (assoc-in ["meta" "layerCount"] 4))
        cid (:cid (ov/encode-ontology-graph-dag-cbor body))
        graph (ov/<-yataverse-graph (assoc body "graphCid" cid))
        exported (ov/->yataverse-graph graph)]
    (is (= "bafyreib77bt7trsx5wdhvghvu7a4cxpj2icad3mo64cs6aanod3tetmdou" cid))
    (is (= {:graph-cid cid :graph-cid-verification :verified}
           (select-keys (:basis graph) [:graph-cid :graph-cid-verification])))
    (is (= cid (:graphCid exported)))
    (is (= 4 (get-in exported [:meta :layerCount])))
    (is (= {:id "rdf-subject" :label "RDF Subjects" :order 3 :nodeCount 0}
           (last (:layers exported))))))

(deftest yataverse-projection-cid-basis-invariants-test
  (let [fixture yataverse-pr83-fixture
        original-cid (get fixture "graphCid")
        render-basis (fn [graph _]
                       (ov/render-svg graph)
                       (select-keys (:basis graph) [:graph-cid :graph-cid-verification]))
        view (fn [params]
               (:result (sem/invoke-yataverse fixture "ontology.view"
                                             (assoc params :format "html")
                                             {:render-html-fn render-basis})))]
    (testing "Nonbinding bounds and RDF inclusion preserve the verified graph"
      (doseq [params [{:maxNodes 100} {:includeRdfSubjects true}]]
        (let [result (view params)]
          (is (= {:graph-cid original-cid :graph-cid-verification :verified} (:html result)))
          (is (= original-cid (get-in result [:viewModel :graph :graphCid]))))))
    (testing "Filtering, truncation, and same-count transforms clear the old verification"
      (doseq [[params n] [[{:activeLayers []} 0] [{:maxNodes 4} 4]
                          [{:activeLayers ["connector" "object-type" "fact"]} 9]]]
        (let [result (view params)
              wire (get-in result [:viewModel :graph])]
          (is (= {:graph-cid-verification :absent} (:html result)))
          (is (= n (:nodeCount wire)))
          (is (= (:graphCid wire) (:cid (ov/encode-ontology-graph-dag-cbor wire)))))))))
