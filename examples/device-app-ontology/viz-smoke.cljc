(ns viz-smoke
  (:require [cheshire.core :as json]
            [kotoba.ontology-viz :as viz]))

(defn- term [kind id]
  {:rdf/type :iri :value (str "urn:example:device-app:" kind ":" id)})

(defn- edges [{:keys [appId releaseCid installationId provenance]}]
  (let [device (term "device" (:device provenance))
        install (term "installation" installationId)
        release (term "release" releaseCid)
        app (term "app" appId)
        source (term "source" (:sourceBlockCid provenance))]
    [{:subject device :predicate (term "relation" "hasInstallation") :object install :graph source}
     {:subject install :predicate (term "relation" "usesRelease") :object release :graph source}
     {:subject release :predicate (term "relation" "releaseOf") :object app :graph source}]))

(let [[result-file] *command-line-args*
      [_ & more :as rows] (:ok (json/parse-string (slurp result-file) true))
      root (get-in (first rows) [:provenance :dataRootCid])
      quads (vec (mapcat edges rows))
      graph (viz/project-graph {:basis {:root-cid root :codec "raw"}
                                :limits {:max-label-length 384}
                                :quads quads})]
  (assert (= 1 (count more)) "initial two-app native result required")
  (assert (= "ontology.graph/v1" (:schema/version graph)))
  (assert (= root (get-in graph [:basis :root-cid])))
  (assert (= :syntax-only (get-in graph [:basis :basis-cid-verification])))
  (assert (= (count quads) (count (:edges graph))))
  (println "PASS_DEVICE_APP_VIZ_PROJECTION" (count (:edges graph))))
