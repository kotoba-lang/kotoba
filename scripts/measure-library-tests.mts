// Runs the kbb test suites of the bundled libraries, one process per library,
// and records what each one did (KOTOBA-360).
//
//   node scripts/measure-library-tests.mts [--jobs 3] [--timeout 180] [--out result.json] [--only ns,ns] [lib id ...]
//
// --only runs the named namespaces of the given libraries and exits 1 unless
// all of them pass.
//
// Entry point and working directory, the same for every library:
//   classpath lib/<id>/{src,test,resources} plus `kbb -Spath -A:test` of its
//             deps.edn (without the alias where none is declared), absolute
//   cwd       the repository root, as in scripts/run-library-tests.cljk; a
//             library that does not pass there is run once more from lib/<id>,
//             because some suites open fixtures relative to it, and the better
//             of the two runs is kept with its cwd
//   tests     every namespace of test/**/*_test.cljk (and .cljc), each required on its own,
//             so one that does not load does not hide the others
//
// This is an oracle measurement, not a gate: `pass` says that the tests that
// ran passed on kbb, not that the library is correct or complete.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Outcome = "pass" | "fail" | "load-failure" | "no-classpath" | "timeout" | "crash";
export type Row = {
  id: string; outcome: Outcome; namespaces: number; loaded: number;
  tests: number; pass: number; fail: number; error: number; ms: number; cwd?: "repo" | "lib"; detail?: string;
};

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "@@measure ";

export const testNamespaces = (root: string): string[] => {
  const out: string[] = [];
  const visit = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) visit(file);
      else if (/_test\.clj[ck]$/.test(e.name)) {
        const ns = fs.readFileSync(file, "utf8").match(/^\(ns\s+(?:\^\S+\s+)?([^\s()]+)/m)?.[1];
        if (ns) out.push(ns);
      }
    }
  };
  if (fs.existsSync(root)) visit(root);
  return out.sort();
};

export const runnerSource = (namespaces: string[]): string => `(ns kotoba-measure (:require [clojure.test :as t] [cljs.test :as ct]))
(def totals (atom {:test 0 :pass 0 :fail 0 :error 0}))
(def failures (atom []))
(defn add! [k] (swap! totals update k inc))
(defmethod ct/report [:cljs.test/default :begin-test-var] [_] (add! :test))
(defmethod ct/report [:cljs.test/default :pass] [_] (add! :pass))
(defmethod ct/report [:cljs.test/default :fail] [_] (add! :fail))
(defmethod ct/report [:cljs.test/default :error] [_] (add! :error))
(defn say [m] (println (str "${MARK}" (js/JSON.stringify (clj->js m)))))
(defn finish [loaded] (say (assoc @totals :loaded (count loaded) :failures @failures)))
(defn run-all [todo loaded]
  (if (empty? todo)
    (finish loaded)
    (let [n (first todo) before @totals]
      (-> (js/Promise.resolve nil)
          (.then (fn [_] (require n)))
          (.then (fn [_] (ct/run-tests n)))
          (.then (fn [_] (when (not= (select-keys before [:fail :error]) (select-keys @totals [:fail :error]))
                           (swap! failures conj (str n)))
                         true)
                 (fn [e] (swap! failures conj (str n ": " (subs (str (.-message e)) 0 (min 160 (count (str (.-message e)))))))
                         false))
          (.then (fn [ok] (run-all (rest todo) (if ok (conj loaded n) loaded))))))))
(run-all '[${namespaces.join(" ")}] [])
`;

export const classify = (code: number | null, line: string | undefined, total: number): Outcome => {
  if (code === null) return "timeout";
  if (!line) return "crash";
  const r = JSON.parse(line);
  if (r.fail || r.error) return "fail";
  return r.loaded < total ? "load-failure" : "pass";
};

const RANK: Outcome[] = ["pass", "fail", "load-failure", "crash", "timeout", "no-classpath"];
export const better = (a: Row, b: Row): Row => {
  if (a.outcome === "pass" || b.outcome === "pass") return a.outcome === "pass" ? a : b;
  const bad = (r: Row) => (r.namespaces - r.loaded) * 1000 + r.fail + r.error;
  if (a.tests === 0 || b.tests === 0) return a.tests === b.tests ? (RANK.indexOf(a.outcome) <= RANK.indexOf(b.outcome) ? a : b) : a.tests ? a : b;
  return bad(b) < bad(a) ? b : a;
};

const main = async () => {
  const args = process.argv.slice(2);
  const opt = (name: string, dflt: string) => { const i = args.indexOf(name); return i < 0 ? dflt : args.splice(i, 2)[1]; };
  const jobs = Number(opt("--jobs", "3"));
  const limit = Number(opt("--timeout", "180")) * 1000;
  const out = opt("--out", "");
  const only = opt("--only", "").split(",").filter(Boolean);
  const lib = path.join(repo, "lib");
  const ids = (args.length ? args : fs.readdirSync(lib)).filter(id => testNamespaces(path.join(lib, id, "test")).length).sort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-measure-"));
  const kbb = path.join(repo, "bin/kbb");
  const run = (argv: string[], cwd: string) => new Promise<{ code: number | null; out: string; err: string }>(done => {
    const p = spawn(kbb, argv, { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let o = "", e = "", late = false;
    p.stdout.on("data", d => { o += d; }); p.stderr.on("data", d => { e = (e + d).slice(-4000); });
    const t = setTimeout(() => { late = true; try { process.kill(-p.pid!, "SIGKILL"); } catch { /* already gone */ } }, limit);
    p.on("close", code => { clearTimeout(t); done({ code: late ? null : code ?? 1, out: o, err: e }); });
  });
  const rows: Row[] = [];
  const save = () => {
    rows.sort((a, b) => a.id < b.id ? -1 : 1);
    const count: Record<string, number> = {};
    for (const r of rows) count[r.outcome] = (count[r.outcome] ?? 0) + 1;
    if (out) fs.writeFileSync(out, JSON.stringify({
      schema: "kotoba.library-measurement.v1", observedAt: new Date().toISOString(),
      commit: spawnSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(),
      node: process.version, libraries: rows.length, of: ids.length, count, rows }, null, 1) + "\n");
    return count;
  };
  const todo = [...ids];
  const worker = async () => {
    for (let id = todo.shift(); id; id = todo.shift()) {
      const cwd = path.join(lib, id), started = Date.now(), names = testNamespaces(path.join(cwd, "test")).filter(n => !only.length || only.includes(n));
      const row = (outcome: Outcome, r: Record<string, number> = {}, detail = ""): Row => ({ id: id!, outcome, namespaces: names.length,
        loaded: r.loaded ?? 0, tests: r.test ?? 0, pass: r.pass ?? 0, fail: r.fail ?? 0, error: r.error ?? 0, ms: Date.now() - started,
        ...(detail && outcome !== "pass" ? { detail: detail.replaceAll(repo, "<repo>").trim().slice(0, 600) } : {}) });
      const declared = /:test\s*\{/.test(fs.existsSync(path.join(cwd, "deps.edn")) ? fs.readFileSync(path.join(cwd, "deps.edn"), "utf8") : "");
      const cp = await run(declared ? ["-Spath", "-A:test"] : ["-Spath"], cwd);
      if (cp.code !== 0) { rows.push(row(cp.code === null ? "timeout" : "no-classpath", {}, cp.err)); save(); continue; }
      const entries = ["src", "test", "resources", ...cp.out.trim().split("\n").at(-1)!.split(":")].map(e => path.resolve(cwd, e));
      const file = path.join(tmp, `${id}.cljk`);
      fs.writeFileSync(file, runnerSource(names));
      const attempt = async (where: "repo" | "lib"): Promise<Row> => {
        const r = await run(["--classpath", [...new Set(entries)].join(":"), file], where === "repo" ? repo : cwd);
        const line = r.out.split("\n").findLast(l => l.startsWith(MARK))?.slice(MARK.length);
        const parsed = line ? JSON.parse(line) : {};
        return { ...row(classify(r.code, line, names.length), parsed, (parsed.failures ?? []).join("; ") || r.err), cwd: where };
      };
      const first = await attempt("repo");
      rows.push(first.outcome === "pass" ? first : better(first, await attempt("lib")));
      save();
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(JSON.stringify(save()));
  if (only.length) {
    const ran = rows.reduce((n, r) => n + r.namespaces, 0);
    for (const r of rows) if (r.outcome !== "pass") console.error(`${r.id}: ${r.outcome} ${r.detail ?? ""}`);
    if (ran !== only.length || rows.some(r => r.outcome !== "pass")) process.exitCode = 1;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
