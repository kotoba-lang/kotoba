// Every dependency declaration of this repository names something that exists
// (KOTOBA-357, KOTOBA-1093).
//
//   node scripts/check-library-coordinates.mts [--live]
//
// Offline, on every declaration file (deps.edn, nbb.edn, bb.edn):
//   - a git coordinate stands only in vendor/<repository>/deps.edn or in one of
//     the root files, names a repository of vendor/repositories.json, and the
//     same commit wherever that repository is named;
//   - a library of this repository is a :local/root, never a git coordinate;
//   - a :local/root exists. Only an alias may name a sibling checkout, and only
//     of a listed repository.
// --live also asks GitHub: every listed repository answers, every pinned commit
// can be fetched, and that commit's own deps.edn names no repository that does
// not answer (what :exclusions prune is not asked for).
//
// Not read: import history (provenance/, maintenance/), which records what a
// deleted repository declared, and test fixtures.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Edn = string | { kind: "map"; entries: [Edn, Edn][] } | { kind: "seq"; items: Edn[] };
export type Coordinate = { lib: string; repo?: string; sha?: string; root?: string; local?: string; exclusions: string[]; alias: boolean };
export type Listed = { repositories: Record<string, string>; private: string[] };

/** The part of EDN that dependency files use. Atoms and strings stay text; a string keeps its opening quote. */
export const readEdn = (text: string): Edn => {
  let i = 0;
  const END = Symbol("end");
  const skip = () => {
    for (;;) {
      while (i < text.length && /[\s,]/.test(text[i])) i++;
      if (text[i] === ";") { while (i < text.length && text[i] !== "\n") i++; }
      else if (text.startsWith("#_", i)) { i += 2; form(); }
      else return;
    }
  };
  const until = (close: string): Edn[] => {
    const items: Edn[] = [];
    for (;;) {
      skip();
      if (i >= text.length) throw new Error(`missing ${close}`);
      if (text[i] === close) { i++; return items; }
      items.push(form() as Edn);
    }
  };
  const form = (): Edn | typeof END => {
    skip();
    const c = text[i];
    if (c === undefined) return END;
    if (c === "{") {
      i++;
      const items = until("}");
      if (items.length % 2) throw new Error("map with an odd number of forms");
      const entries: [Edn, Edn][] = [];
      for (let k = 0; k < items.length; k += 2) entries.push([items[k], items[k + 1]]);
      return { kind: "map", entries };
    }
    if (c === "[" || c === "(") { i++; return { kind: "seq", items: until(c === "[" ? "]" : ")") }; }
    if (text.startsWith("#{", i)) { i += 2; return { kind: "seq", items: until("}") }; }
    if (c === "}" || c === "]" || c === ")") throw new Error(`unexpected ${c} at ${i}`);
    const string = text.startsWith('#"', i) ? 1 : 0;
    if (text[i + string] === '"') {
      let j = i + string + 1;
      while (text[j] !== '"') { if (j >= text.length) throw new Error("missing quote"); j += text[j] === "\\" ? 2 : 1; }
      const value = text.slice(i + string, j);
      i = j + 1;
      return value;
    }
    if (c === "'" || c === "`" || c === "@" || c === "^" || c === "~") { i++; return form(); }
    if (text.startsWith("#:", i)) {
      // #:git{:sha ...} is {:git/sha ...}; #:io.github.org{lib ...} is {io.github.org/lib ...}
      const ns = text.slice(i + 2).match(/^[^\s{]+/)![0];
      i += 2 + ns.length;
      const map = form() as Exclude<Edn, string>;
      if (map.kind !== "map") throw new Error("a namespace needs a map");
      const name = (k: Edn): Edn => typeof k !== "string" || k.startsWith('"') || k.includes("/") ? k : k.startsWith(":") ? `:${ns}/${k.slice(1)}` : `${ns}/${k}`;
      return { kind: "map", entries: map.entries.map(([k, v]) => [name(k), v]) };
    }
    if (c === "#") { i++; if (/[A-Za-z]/.test(text[i])) form(); return form(); }
    let j = i + (c === "\\" ? 2 : 1);
    while (j < text.length && !/[\s,;"{}()[\]]/.test(text[j])) j++;
    const atom = text.slice(i, j);
    i = j;
    return atom;
  };
  const value = form();
  if (value === END) throw new Error("empty file");
  return value;
};

const get = (map: Edn, ...keys: string[]): Edn | undefined =>
  typeof map === "object" && map.kind === "map" ? map.entries.find(([k]) => typeof k === "string" && keys.includes(k))?.[1] : undefined;
const str = (v: Edn | undefined) => typeof v === "string" && v.startsWith('"') ? v.slice(1) : undefined;

export const repository = (url: string) =>
  url.replace(/^git@github\.com:|^(?:https?|git|ssh):\/\/(?:git@)?github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");

/** All coordinates of one declaration, at whatever depth (:deps, :extra-deps, :override-deps, ...). */
export const coordinates = (edn: Edn): Coordinate[] => {
  const out: Coordinate[] = [];
  const visit = (node: Edn, alias: boolean) => {
    if (typeof node !== "object") return;
    if (node.kind === "seq") { for (const item of node.items) visit(item, alias); return; }
    for (const [k, v] of node.entries) {
      const sha = str(get(v, ":git/sha", ":sha")), url = str(get(v, ":git/url")), local = str(get(v, ":local/root"));
      if (typeof k === "string" && !k.startsWith(":") && (sha || url || local || get(v, ":git/tag"))) {
        const exclusions = get(v, ":exclusions");
        out.push({ lib: k, sha, local, alias, root: str(get(v, ":deps/root")),
          ...(local ? {} : { repo: url ? repository(url) : k.replace(/^(?:io|com)\.github\./, "") }),
          exclusions: typeof exclusions === "object" && exclusions.kind === "seq" ? exclusions.items.filter(x => typeof x === "string") as string[] : [] });
      } else visit(v, alias || k === ":aliases");
    }
  };
  visit(edn, false);
  return out;
};

export const isDeclaration = (file: string) =>
  /(^|\/)(deps|nbb|bb)\.edn$/.test(file) && !/(^|\/)(provenance|maintenance)\//.test(file) && !/^(scripts|test\/fixtures)\//.test(file);
const mayPin = (file: string) => /^vendor\/[^/]+\/deps\.edn$/.test(file) || /^(deps|nbb|lib\/deps)\.edn$/.test(file);
const TEST_RUNNER = "cognitect-labs/test-runner";
const SELF = "kotoba-lang/kotoba";
/** vendor/grammar is byte for byte the kotoba-lang copy, so its pin is that repository's. */
const COPIED = new Set(["vendor/grammar/deps.edn"]);

export const check = (files: Record<string, string>, listed: Listed, exists: (dir: string) => boolean): string[] => {
  const problems: string[] = [];
  const pins = new Map<string, { sha: string; file: string }>();
  const used = new Set<string>();
  for (const [file, text] of Object.entries(files)) {
    let found: Coordinate[];
    try { found = coordinates(readEdn(text)); } catch (e) { problems.push(`${file}: does not read as EDN: ${(e as Error).message}`); continue; }
    for (const c of found) {
      if (c.local !== undefined) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), c.local));
        if (exists(target)) continue;
        const name = c.local.replace(/\/$/, "").split("/").at(-1)!;
        const sibling = c.alias && target.startsWith("..") && (Object.keys(listed.repositories).some(r => r.split("/")[1] === name) || name === "kotoba");
        if (!sibling) problems.push(`${file}: ${c.lib} names ${c.local}, which does not exist; a library of this repository is lib/<id>`);
        continue;
      }
      const repo = c.repo!;
      if (repo === SELF) {
        if (!COPIED.has(file)) problems.push(`${file}: ${c.lib} pins this repository by git; use :local/root "${path.posix.relative(path.posix.dirname(file), c.root ?? "lib")}"`);
        continue;
      }
      used.add(repo);
      if (!listed.repositories[repo]) { problems.push(`${file}: ${c.lib} names ${repo}, which is not in vendor/repositories.json`); continue; }
      if (repo === TEST_RUNNER) continue;
      if (!mayPin(file)) problems.push(`${file}: ${c.lib} pins ${repo} itself; name vendor/<repository> with :local/root`);
      if (!/^[0-9a-f]{40}$/.test(c.sha ?? "")) { problems.push(`${file}: ${c.lib} needs a full commit of ${repo}`); continue; }
      const first = pins.get(repo);
      if (first && first.sha !== c.sha) problems.push(`${file}: ${repo} at ${c.sha!.slice(0, 9)}, but ${first.file} pins ${first.sha.slice(0, 9)}`);
      else if (!first) pins.set(repo, { sha: c.sha!, file });
    }
  }
  for (const repo of Object.keys(listed.repositories)) if (!used.has(repo)) problems.push(`vendor/repositories.json: ${repo} is not used`);
  return problems;
};

const git = (args: string[], cwd?: string) => new Promise<{ code: number; out: string; err: string }>(done => {
  const p = spawn("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout.on("data", d => { out += d; }); p.stderr.on("data", d => { err += d; });
  p.on("close", code => done({ code: code ?? 1, out, err }));
});

export const checkLive = async (files: Record<string, string>, listed: Listed): Promise<{ problems: string[]; skipped: string[] }> => {
  const answers = new Map<string, Promise<boolean>>();
  const alive = (repo: string) => {
    if (!answers.has(repo)) answers.set(repo, git(["ls-remote", `https://github.com/${repo}.git`, "HEAD"]).then(async r =>
      // one more try: a network fault is not a deleted repository
      r.code === 0 || (await git(["ls-remote", `https://github.com/${repo}.git`, "HEAD"])).code === 0));
    return answers.get(repo)!;
  };
  const problems: string[] = [];
  const open = Object.keys(listed.repositories).filter(r => !listed.private.includes(r));
  await Promise.all(open.map(async r => { if (!await alive(r)) problems.push(`${r}: does not answer (deleted, renamed or private)`); }));
  const pins = Object.entries(files).flatMap(([file, text]) => coordinates(readEdn(text)).filter(c => c.repo && c.sha?.length === 40 && open.includes(c.repo)).map(c => ({ file, ...c })));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-coordinates-"));
  try {
    await Promise.all([...new Map(pins.map(p => [`${p.repo} ${p.sha} ${p.root ?? ""} ${p.exclusions.join(" ")}`, p])).values()].map(async (p, n) => {
      if (!await alive(p.repo!)) return;
      const dir = path.join(tmp, String(n));
      await git(["init", "-q", "--bare", dir]);
      const fetched = await git(["fetch", "-q", "--depth=1", "--filter=blob:none", `https://github.com/${p.repo}.git`, p.sha!], dir);
      if (fetched.code !== 0) { problems.push(`${p.file}: ${p.repo} has no commit ${p.sha}`); return; }
      const shown = await git(["-c", "remote.origin.promisor=true", "-c", `remote.origin.url=https://github.com/${p.repo}.git`, "show", `${p.sha}:${p.root ? `${p.root}/` : ""}deps.edn`], dir);
      if (shown.code !== 0) return; // no declaration, so no further repositories
      const own = coordinates(readEdn(shown.out)).filter(c => !c.alias && c.repo && !p.exclusions.includes(c.lib));
      for (const c of own) if (!await alive(c.repo!)) problems.push(`${p.file}: ${p.repo} at ${p.sha!.slice(0, 9)} needs ${c.lib} from ${c.repo}, which does not answer`);
    }));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { problems: [...new Set(problems)].sort(), skipped: listed.private };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const names = execFileSync("git", ["-C", repo, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(isDeclaration);
  const files = Object.fromEntries(names.map(f => [f, fs.readFileSync(path.join(repo, f), "utf8")]));
  const listed: Listed = JSON.parse(fs.readFileSync(path.join(repo, "vendor/repositories.json"), "utf8"));
  const problems = check(files, listed, dir => fs.existsSync(path.join(repo, dir)));
  let note = "";
  if (process.argv.includes("--live") && !problems.length) {
    const live = await checkLive(files, listed);
    problems.push(...live.problems);
    note = `; asked GitHub, not asked for (private): ${live.skipped.join(", ")}`;
  }
  for (const p of problems) console.error(p);
  if (problems.length) { console.error(`${problems.length} problem(s) in ${names.length} declaration files`); process.exit(1); }
  console.log(`library coordinates: ${names.length} declaration files, ${Object.keys(listed.repositories).length} external repositories${note}`);
}
