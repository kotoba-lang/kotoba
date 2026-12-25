// Runs the engi suites, and with --inga the inga suites too, on Node.
//
//   npm ci && npm run test:node            # lib/kotoba.engi/test
//   npm run test:node -- --inga            # and lib/kotoba.ingaCore/test
//   npm run test:node -- engi.crypto-test  # only the named namespaces
//
// It fails when a namespace runs no test. A runner that finds nothing and
// exits 0 is how engi.protocol-test stayed green while it did not even parse.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { engiDir, kbbArgs, repoDir } from "./kbb.mts";

const args = process.argv.slice(2);
const testDirs: Array<[string, string]> = [["engi", path.join(engiDir, "test")]];
if (args.includes("--inga")) testDirs.push(["inga", path.join(repoDir, "lib/kotoba.ingaCore/test")]);

const named = args.filter((a) => !a.startsWith("--"));
const namespaces = named.length > 0 ? named : testDirs.flatMap(([prefix, dir]) =>
  fs.readdirSync(path.join(dir, prefix))
    // *_kotoba_test needs the JVM Kotoba compiler.
    .filter((f) => f.endsWith("_test.cljk") && !f.endsWith("_kotoba_test.cljk"))
    .filter((f) => {
      // Some inga suites need inga-node.seams, which is not in this repository.
      const loadable = !fs.readFileSync(path.join(dir, prefix, f), "utf8").includes("inga-node.");
      if (!loadable) console.log(`NOT RUN ${prefix}/${f}: needs inga-node.seams`);
      return loadable;
    })
    .sort()
    .map((f) => `${prefix}.${f.slice(0, -".cljk".length).replaceAll("_", "-")}`));

const quoted = namespaces.map((n) => `'${n}`).join(" ");
const expr = `
(require '[cljs.test :as t] ${quoted})
(def ran (atom {}))
(def current (atom nil))
(defmethod t/report [:cljs.test/default :begin-test-ns] [m]
  (reset! current (ns-name (:ns m))) (swap! ran assoc @current 0))
(defmethod t/report [:cljs.test/default :begin-test-var] [_]
  (swap! ran update @current inc))
(defmethod t/report [:cljs.test/default :end-run-tests] [m]
  (doseq [[n c] (sort-by (comp str key) @ran)] (println (str "  " n ": " c " tests")))
  (println (str "TOTAL " (:test m) " tests, " (+ (:pass m) (:fail m) (:error m)) " assertions, "
                (:fail m) " failures, " (:error m) " errors"))
  (let [empty-ns (remove #(pos? (get @ran % 0)) [${quoted}])]
    (when (seq empty-ns) (println "NO TESTS RAN IN" (pr-str empty-ns)))
    (when (or (seq empty-ns) (not (t/successful? m))) (set! (.-exitCode js/process) 1))
    (set! (.-engiDone js/globalThis) true)))
(.on js/process "exit" (fn [_] (when-not (.-engiDone js/globalThis)
                                 (println "THE RUN DID NOT FINISH") (set! (.-exitCode js/process) 1))))
(t/run-tests ${quoted})`;

const run = spawnSync(process.execPath, kbbArgs(expr, testDirs.map(([, dir]) => dir)),
  { cwd: engiDir, stdio: "inherit" });
process.exitCode = run.status ?? 1;
