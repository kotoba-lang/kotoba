;; The one address check of the cljk code (`grant.private-host`) and every place
;; that asks it, on a shared list of hosts. Oracle run on two hosts; no native
;; build, gate or route depends on it:
;;
;;     bb test/kotoba/private_host_oracle.cljc
;;     KBB_NO_STDLIB=1 kbb --backend sci --config /dev/null test/kotoba/private_host_oracle.cljc
;;
;; The places that run on the JVM are asked by Babashka, those on Node by kbb.
;; Only the named definitions of a place are loaded, and kotoba.lang.text is
;; replaced by a small stand-in, so this needs no dependency.
(ns private-host-oracle
  (:require [clojure.string :as str]
            #?@(:clj [[cheshire.core :as json] [clojure.java.io :as io]]
                :cljs [["node:fs" :as fs] [nbb.core :as nbb] [promesa.core :as p]])))

(defn- read-file [path] #?(:clj (slurp path) :cljs (fs/readFileSync path "utf8")))

(def hosts
  #?(:clj (json/parse-string (read-file "test/fixtures/private-hosts.json") true)
     :cljs (js->clj (js/JSON.parse (read-file "test/fixtures/private-hosts.json")) :keywordize-keys true)))
(def refused (into (:private hosts) (:translated hosts)))
(def public (:public hosts))
(def address? #(re-find #"^[0-9.]+$|^\[" %))

(def failures (atom 0))
(defn- check! [label ok?]
  (when-not ok? (swap! failures inc) (println "FAIL" label)))

(def definition "lib/kotoba.grant/src/grant/private_host.cljk")
(def stand-in
  "(ns kotoba.lang.text (:refer-clojure :exclude [replace]) (:require [clojure.string :as s]))
   (def lower s/lower-case) (def join s/join) (def split s/split) (def replace s/replace)
   (def starts-with? s/starts-with?) (def ends-with? s/ends-with?) (def includes? s/includes?)
   (def blank? s/blank?)\n")

(defn- form-text
  "The text of the top-level form or forms of SOURCE that define DEF-NAME."
  [source def-name]
  (let [start (re-pattern (str "^(#\\?\\(:cljs?\\s+)?\\(def[a-z]*-? (?:\\^:private )?" (str/replace def-name "?" "\\?") "[\\s\\[]"))
        forms (filter #(re-find start %) (str/split source #"\n(?=[(#])"))]
    (when (empty? forms) (throw (ex-info (str "no definition of " def-name) {})))
    (str/join "\n" (map #(str/replace % #"\n;;[^\n]*(?=\n|$)" "") forms))))

;; :ask says of H whether the place would go there. :takes says what it is
;; asked about: addresses never need a DNS answer here.
(def places
  [{:file "lib/kotoba.kototama/src/kototama/tender.cljk" :on :clj :takes address?
    :defs ["blocked-network-address?" "blocked-http-post-destination?"]
    :ask "(not (blocked-http-post-destination? (str \"https://\" h \"/\")))"}
   {:file "lib/kotoba.provider/src/provider/http_transport.cljk" :on :both :takes address?
    :before "(defn dns-addresses [_] [])"
    :defs ["destination-blocked?"] :ask "(not (destination-blocked? h))"}
   ;; A public name whose answers are public and H.
   {:file "lib/kotoba.provider/src/provider/http_transport.cljk" :on :cljs :takes address? :resolved true
    :before "(defn dns-addresses [h] [\"8.8.8.8\" h])"
    :defs ["destination-blocked?"]
    :ask "(with-redefs [dns-addresses (fn [_] [\"8.8.8.8\" h])] (not (destination-blocked? \"example.com\")))"}
   {:file "lib/kotoba.bitcoinNode/src/bitcoin/node/peer_pool.cljk" :on :clj
    :takes #(re-find #"^[0-9]+(\.[0-9]+){3}$" %)
    :defs ["public-ipv4?"] :ask "(boolean (public-ipv4? (InetAddress/getByName h)))"}
   ;; Takes names only.
   {:file "src/kotoba/principal_identity.cljk" :on :clj :takes (complement address?)
    :defs ["ip-shaped?" "valid-rp-id?"] :ask "(valid-rp-id? h)"}
   ;; The web plane of Murakumo, kept equal to its own repository: an allow-list
   ;; that also keeps out documentation addresses.
   {:file "lib/kotoba.murakumoCore/src/murakumo/web.cljk" :on :both :takes #(not= "[2001:db8::1]" %)
    :before "(ns murakumo.canonical) (defn string [x] (pr-str x))" :whole true
    :ask "(boolean (:ok (check-url (str \"https://\" h \"/\"))))"}])

(defn- program [index {:keys [file defs ask before whole]}]
  (let [source (read-file file)]
    (str (when-not whole
           (str "(ns place-" index " (:require [kotoba.lang.text :as str] [kotoba.lang.text :as string]"
                " [grant.private-host :as private-host])"
                #?(:clj " (:import [java.net Inet4Address InetAddress URI UnknownHostException])" :cljs "") ")\n"))
         before "\n"
         (if whole source (str/join "\n" (map #(form-text source %) defs)))
         "\n(fn [h] " ask ")")))

(defn- check-place! [{:keys [file takes]} goes?]
  (doseq [h refused :when (or (takes h) (not (address? h)))]
    (check! (str file " goes to " h)
            (false? (try (goes? h) (catch #?(:clj java.net.UnknownHostException :cljs :default) _ false)))))
  (doseq [h public :when (takes h)] (check! (str file " refuses " h) (true? (goes? h)))))

;; A new copy of the check shows by the ranges it has to spell out.
(def copy-of-the-check
  #"\.isSiteLocalAddress|\.isLinkLocalAddress|\(= [a-z] 169\)|169\\+\.254|\"\.internal\"|\"\.localhost\"|(?i:0xfe80)")
(def may-spell-out #{definition "lib/kotoba.murakumoCore/src/murakumo/web.cljk"})
(defn- source-files []
  #?(:clj (->> (concat [(io/file "src")] (map #(io/file % "src") (.listFiles (io/file "lib"))))
               (mapcat file-seq) (filter #(.isFile ^java.io.File %)) (map str))
     :cljs (->> (cons "src" (map #(str "lib/" % "/src") (fs/readdirSync "lib")))
                (filter #(fs/existsSync %))
                (mapcat (fn [d] (map #(str d "/" %) (fs/readdirSync d #js {:recursive true})))))))

(defn- check-definition! [private-host?]
  (doseq [h refused] (check! (str "definition lets " h " pass") (private-host? h)))
  (doseq [h public] (check! (str "definition refuses " h) (not (private-host? h))))
  (doseq [h ["" nil "." "a b" "10.1.2.3/8" "fe80::1%en0" "0:0:0:0:0:0:0:1" "::ffff:a01:203" "172.16.9" "017700000001" "[1::2::3]" "1.2.3.4.5" "224.0.0.1" "100::1" "fec0::1"]]
    (check! (str "definition lets " (pr-str h) " pass") (private-host? h)))
  (doseq [f (source-files) :when (and (re-find #"\.(clj[ksc]?|kotoba)$" f) (not (may-spell-out f)))]
    (check! (str f " spells out private addresses: require grant.private-host")
            (not (re-find copy-of-the-check (read-file f))))))

(defn- finish! []
  (println (if (zero? @failures) "private-host: ok" (str "private-host: " @failures " failed")))
  #?(:clj (System/exit (min 1 @failures)) :cljs (js/process.exit (min 1 @failures))))

(def mine (keep-indexed #(when (#{:both #?(:clj :clj :cljs :cljs)} (:on %2)) [%1 %2]) places))
(def load-definition (str stand-in (read-file definition) "\nprivate-host?"))
#?(:clj (do (check-definition! (load-string load-definition))
            (doseq [[i place] mine] (check-place! place (load-string (program i place))))
            (finish!))
   :cljs (-> (nbb/load-string load-definition)
             (p/then check-definition!)
             (p/then (fn [_] (reduce (fn [before [i place]]
                                       (p/then before (fn [_] (p/then (nbb/load-string (program i place)) #(check-place! place %)))))
                                     (p/resolved nil) mine)))
             (p/then finish!)
             (p/catch (fn [e] (println "FAIL" (ex-message e)) (js/process.exit 1)))))
