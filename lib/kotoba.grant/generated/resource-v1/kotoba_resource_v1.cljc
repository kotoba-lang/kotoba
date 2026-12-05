(ns kotoba.resource.v1
  "Generated from lib/kotoba.grant/resources/aiueos/resource_ontology_v1.edn by scripts/gen_resource_ontology.py. Do not edit.")

(def version "kotoba.resource.v1")

(def categories [:compute :device :sensor :surface :data :network :identity :external-service :lifecycle :system])

(def effect-classes [:device-io :network :persistent-write :process-spawn :secrets :storage])

(def platforms [:grant-code :aiueos-guest :aiueos-manifest :awai-descriptor :awai-tauri :awai-android-permission :awai-selinux])

(def resource-kinds
  {:app/install {:category :lifecycle :status :proposed}
   :app/launch {:category :lifecycle :status :proposed}
   :app/local-state {:category :data :status :proposed}
   :app/run-foreground {:category :lifecycle :status :proposed}
   :audit/write {:category :system :status :existing}
   :awai-fs/delete {:category :data :status :proposed}
   :awai-fs/read {:category :data :status :proposed}
   :awai-fs/write {:category :data :status :proposed}
   :clipboard/read {:category :data :status :existing}
   :clipboard/write {:category :data :status :existing}
   :clock/monotonic {:category :system :status :existing}
   :clock/now {:category :system :status :existing}
   :cpu/fuel {:category :compute :status :proposed}
   :device/info {:category :device :status :proposed}
   :device/io {:category :device :status :existing}
   :display/capture {:category :surface :status :proposed}
   :display/frame {:category :surface :status :existing}
   :display/host {:category :surface :status :existing}
   :dma/map {:category :device :status :existing}
   :dom/event {:category :surface :status :existing}
   :dom/render {:category :surface :status :existing}
   :file/pick {:category :data :status :proposed}
   :file/save-as {:category :data :status :proposed}
   :framebuffer/present {:category :surface :status :existing}
   :fs/open {:category :data :status :existing}
   :fs/read {:category :data :status :existing}
   :fs/write {:category :data :status :existing}
   :hash/sha256 {:category :system :status :existing}
   :host/execute {:category :compute :status :existing}
   :http/get-stream {:category :network :status :existing}
   :http/post {:category :network :status :existing}
   :identity/sign {:category :identity :status :existing}
   :identity/verify {:category :identity :status :existing}
   :inference/local {:category :compute :status :proposed}
   :input/event {:category :surface :status :existing}
   :irq/subscribe {:category :device :status :existing}
   :kagi/reveal {:category :identity :status :existing}
   :kagi/sign {:category :identity :status :existing}
   :keyboard/host {:category :surface :status :existing}
   :keyboard/key {:category :surface :status :existing}
   :keyboard/type {:category :surface :status :existing}
   :log/read {:category :system :status :existing}
   :log/write {:category :system :status :existing}
   :memory/pages {:category :compute :status :proposed}
   :microphone/capture {:category :sensor :status :proposed}
   :mmio/map {:category :device :status :existing}
   :model/download {:category :external-service :status :proposed}
   :net/connect {:category :network :status :proposed}
   :net/fetch {:category :network :status :existing}
   :net/local {:category :network :status :proposed}
   :net/state {:category :network :status :proposed}
   :object/compare-and-set-ref {:category :network :status :existing}
   :object/get-stream {:category :network :status :existing}
   :object/put-block {:category :network :status :existing}
   :pci/config {:category :device :status :existing}
   :pointer/click {:category :surface :status :existing}
   :pointer/host {:category :surface :status :existing}
   :pointer/move {:category :surface :status :existing}
   :pointer/wheel {:category :surface :status :existing}
   :process/spawn {:category :compute :status :existing}
   :random/bytes {:category :system :status :existing}
   :service/operation {:category :external-service :status :proposed}
   :share/send {:category :data :status :proposed}
   :storage/kv {:category :data :status :existing}
   :topic/publish {:category :network :status :existing}
   :topic/subscribe {:category :network :status :existing}
   :window/focus {:category :surface :status :existing}})

(def effects
  {:device-io [:device/io :pci/config :dma/map :irq/subscribe :mmio/map]
   :network [:net/fetch :http/get-stream :object/get-stream :object/put-block :object/compare-and-set-ref]
   :persistent-write [:storage/kv :fs/write :object/put-block :object/compare-and-set-ref :awai-fs/write :awai-fs/delete]
   :process-spawn [:process/spawn :host/execute]
   :secrets [:kagi/reveal :kagi/sign]
   :storage [:storage/kv :fs/open :fs/read :fs/write :awai-fs/read :awai-fs/write :awai-fs/delete]})

(def object-types
  {"Principal"
   {:wire :existing
    :fields
    [{:key :principal/id :type :string :required true}
     {:key :principal/kind :type :keyword :required true}
     {:key :principal/authenticated? :type :boolean :required true}
     {:key :principal/account :type :string}
     {:key :principal/tenant :type :string}
     {:key :principal/authn-method :type :keyword}
     {:key :principal/assurance :type [:enum :anonymous :low :substantial :high]}
     {:key :principal/delegator :type :string}]}
   "Resource"
   {:wire :new
    :fields
    [{:key :resource/kind :type [:ref :ResourceKind] :required true}
     {:key :resource/id :type :string :required true}]}
   "Operation"
   {:wire :new
    :fields
    [{:key :operation/kind :type [:ref :ResourceKind] :required true}
     {:key :operation/action :type :keyword :required true}
     {:key :operation/effects :type [:set [:ref :EffectClass]] :required true}]}
   "Grant"
   {:wire :existing
    :fields
    [{:key :grant/id :type :string :required true}
     {:key :grant/subject :type :string :required true}
     {:key :grant/actions :type [:set :keyword] :required true}
     {:key :grant/resources :type [:set :any] :required true}
     {:key :grant/audience :type :string}
     {:key :grant/tenant :type :string}
     {:key :grant/not-before :type :number}
     {:key :grant/expires-at :type :number}
     {:key :grant/revoked? :type :boolean}
     {:key :grant/parent :type :string}
     {:key :grant/limits :type :map}]}
   "Consent"
   {:wire :new
    :fields
    [{:key :consent/principal :type :string :required true}
     {:key :consent/operation :type [:type :Operation] :required true}
     {:key :consent/service :type :string :required true}
     {:key :consent/endpoint :type :string :required true}
     {:key :consent/data-categories :type [:set :keyword] :required true}
     {:key :consent/disclosure-cid :type :cid :required true}
     {:key :consent/at :type :number :required true}]}
   "Decision"
   {:wire :existing
    :fields
    [{:key :decision/status :type [:enum :allow :deny :challenge] :required true}
     {:key :decision/reason :type :keyword :required true}
     {:key :decision/detail :type :any}
     {:key :decision/missing :type :any}
     {:key :decision/grant-ids :type [:vector :string]}
     {:key :decision/runtime-capability-spec :type :map}
     {:key :decision/trust-policy-cid :type :cid}
     {:key :decision/trust-intent-cid :type :cid}
     {:key :decision/trust-epoch-cid :type :cid}
     {:key :decision/trust-basis-cid :type :cid}
     {:key :decision/trust-claim-cids :type [:vector :cid]}]}
   "Receipt"
   {:wire :existing
    :fields
    [{:key :receipt/intent-cid :type :cid :required true}
     {:key :receipt/principal :type :string :required true}
     {:key :receipt/actor :type :keyword :required true}
     {:key :receipt/code-cid :type :cid :required true}
     {:key :receipt/policy-cid :type :cid :required true}
     {:key :receipt/grant-cids :type [:vector :cid] :required true}
     {:key :receipt/decision :type [:type :Decision] :required true}
     {:key :receipt/outcome :type :map :required true}
     {:key :receipt/basis :type :any :required true}
     {:key :receipt/provider :type :keyword :required true}
     {:key :receipt/at :type :number :required true}]}
   "PlatformBinding"
   {:wire :new
    :fields
    [{:key :binding/platform :type [:ref :Platform] :required true}
     {:key :binding/term :type :string :required true}
     {:key :binding/kinds :type [:vector [:ref :ResourceKind]] :required true}
     {:key :binding/source-rev :type :string}]}
   "Quota"
   {:wire :new
    :fields
    [{:key :quota/kind :type [:ref :ResourceKind] :required true}
     {:key :quota/limit :type :number :required true}
     {:key :quota/unit :type [:enum :pages :fuel :calls :bytes :count] :required true}]}})
