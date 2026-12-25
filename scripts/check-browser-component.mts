// Compiles lib/kotoba.kototamaComponent/qualification/browser-component.kotoba to
// a WebAssembly component and runs it in Chromium, Node and Wasmtime. All three
// must answer 42 (kotoba#931).
//
//   node scripts/check-browser-component.mts --amu <amu checkout> --jco <jco.js> [--browser <chromium>] [--out result.json]
//
// Needs on PATH: wasm-tools and wasmtime in the versions that
// component-requalification.edn names. KBB_ENGINE as for bin/kbb.
//
// Controls, each of which must fail in the named way: a program that returns 43
// is reported as 43, a damaged component does not run, and a program that asks
// for a capability without a policy is not compiled.
//
// This is an oracle check on the hosted compiler. It says nothing about the
// native route and is not a gate.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const component = path.join(repo, "lib/kotoba.kototamaComponent");
const TARGET = "wasm-component-kotoba-v1";

type Done = { status: number | null; out: string };
const run = (cmd: string, args: string[], env = process.env, cwd = repo): Done => {
  const r = spawnSync(cmd, args, { encoding: "utf8", env, cwd, timeout: 180_000, maxBuffer: 1 << 26 });
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? r.error.message : ""}` };
};

/** `:wasm-tools "1.243.0"` in the qualification record. */
export const pinned = (edn: string, key: string): string => {
  const found = edn.match(new RegExp(`:${key}\\s+"([^"]+)"`));
  if (!found) throw new Error(`component-requalification.edn names no :${key}`);
  return found[1];
};

/** The page loads the generated bindings and posts what `main` returned. */
export const page = (module: string): string =>
  `<!doctype html><script type="module">
const send = (body) => fetch("/result", { method: "POST", body: JSON.stringify(body) });
try { const m = await import(${JSON.stringify(module)}); await send({ value: String(m.main()), agent: navigator.userAgent }); }
catch (e) { await send({ error: String(e) }); }
</script>`;

export type Answer = { value?: string; error?: string; agent?: string };

/** Serve DIR on loopback, open it in the browser and wait for one answer. */
export const inBrowser = async (browser: string, dir: string, module: string, limit = 60_000): Promise<Answer> => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "browser-component-profile-"));
  let answer: (a: Answer) => void = () => {};
  const answered = new Promise<Answer>((resolve) => { answer = resolve; });
  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/result") {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => { res.end(); answer(JSON.parse(body)); });
      return;
    }
    const name = path.basename(new URL(req.url ?? "/", "http://x").pathname);
    if (!name) { res.setHeader("content-type", "text/html"); res.end(page(`/${module}`)); return; }
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader("content-type", name.endsWith(".js") ? "text/javascript" : name.endsWith(".wasm") ? "application/wasm" : "text/plain");
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const child = spawn(browser, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
    "--disable-background-networking", `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/`], { stdio: "ignore" });
  const timer = setTimeout(() => answer({ error: "no answer from the browser in time" }), limit);
  child.on("error", (e) => answer({ error: `browser did not start: ${e.message}` }));
  child.on("exit", (code) => setTimeout(() => answer({ error: `browser ended with ${code}` }), 500));
  const result = await answered;
  clearTimeout(timer);
  const ended = new Promise((resolve) => child.once("exit", resolve));
  if (child.exitCode === null && child.kill()) await ended;
  server.closeAllConnections();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return result;
};

const main = async (): Promise<number> => {
  const option = (name: string, fallback?: string): string => {
    const at = process.argv.indexOf(name);
    const value = at > 0 ? process.argv[at + 1] : fallback;
    if (!value) throw new Error(`${name} is needed`);
    return value;
  };
  const amu = path.resolve(option("--amu")), jco = path.resolve(option("--jco"));
  const browser = option("--browser", process.env.KOTOBA_BROWSER ?? "chromium");
  const record = fs.readFileSync(path.join(component, "qualification/component-requalification.edn"), "utf8");
  const problems: string[] = [];
  const expect = (ok: boolean, text: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) problems.push(text); };

  for (const [name, args, version] of [["wasm-tools", ["wasm-tools", "--version"], pinned(record, "wasm-tools")],
    ["wasmtime", ["wasmtime", "--version"], pinned(record, "wasmtime")], ["jco", [process.execPath, jco, "--version"], pinned(record, "jco")]] as const) {
    const have = run(args[0], args.slice(1)).out.trim();
    expect(have.split(/\s+/).includes(version), `${name} is the pinned ${version} (have: ${have.slice(0, 80)})`);
  }
  if (problems.length) return 1;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "browser-component-"));
  try {
    fs.writeFileSync(path.join(tmp, "compile.cljk"), "(ns compile (:require [kotoba.compiler.cli :as cli]))\n(apply cli/-main *command-line-args*)\n");
    const needed = ["artifact", "kotobaSema", "osaho", "kotobaHir", "ioMultiformats", "kotobaVerifier", "kotobaGmir", "kotobaNative",
      "kotobaCodegen", "kotobaMir", "security", "kotobaWasm", "kotobaComponent", "abi", "kotobaCoreContracts", "ioIpld", "kotobaScript",
      "kotobaObject"].map((n) => `kotoba.${n}`).concat("gov.nist.sha2", "org.ietf.cbor");
    const classpath = [path.join(amu, "src"), path.join(amu, "resources"),
      ...needed.map((id) => path.join(repo, "lib", id, "src"))];
    for (const dir of classpath) if (!fs.existsSync(dir)) throw new Error(`${dir} does not exist`);
    const compile = (name: string, source: string): Done & { wasm: string } => {
      const file = path.join(tmp, `${name}.kotoba`);
      fs.writeFileSync(file, source);
      const done = run(path.join(repo, "bin/kbb"), ["--backend", "sci", "--classpath", classpath.join(path.delimiter),
        path.join(tmp, "compile.cljk"), "compile", file, "--target", TARGET]);
      return { ...done, wasm: `${file}.component.wasm` };
    };
    const bindings = (name: string, wasm: string): Done & { dir: string; module: string } => {
      const dir = path.join(tmp, `${name}-js`);
      const done = run(process.execPath, [jco, "transpile", wasm, "-o", dir, "--name", name]);
      if (done.status === 0) fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}\n');
      return { ...done, dir, module: `${name}.js` };
    };

    const source = fs.readFileSync(path.join(component, "qualification/browser-component.kotoba"), "utf8");
    const built = compile("answer", source);
    expect(built.status === 0 && fs.existsSync(built.wasm), `browser-component.kotoba compiles for ${TARGET}`);
    if (problems.length) { console.log(built.out.slice(0, 2000)); return 1; }
    const js = bindings("answer", built.wasm);
    expect(js.status === 0, "jco makes bindings");
    if (problems.length) { console.log(js.out.slice(0, 2000)); return 1; }

    const tasks = run("wasmtime", ["run", "--invoke", "main()", built.wasm]);
    expect(tasks.status === 0 && tasks.out.trim() === "42", `Wasmtime answers ${tasks.out.trim().slice(0, 200)}`);
    const node = run(process.execPath, ["-e", `import(${JSON.stringify(pathToFileURL(path.join(js.dir, js.module)).href)}).then((m) => console.log(String(m.main())))`]);
    expect(node.status === 0 && node.out.trim() === "42", `Node answers ${node.out.trim().slice(0, 200)}`);
    const seen = await inBrowser(browser, js.dir, js.module);
    expect(seen.value === "42" && /Chrom/.test(seen.agent ?? ""), `Chromium answers ${JSON.stringify(seen)}`);

    const other = compile("other", source.replace("42", "43"));
    const otherJs = other.status === 0 ? bindings("other", other.wasm) : undefined;
    const otherSeen = otherJs?.status === 0 ? await inBrowser(browser, otherJs.dir, otherJs.module) : { error: other.out.slice(0, 200) };
    expect(otherSeen.value === "43", `control: another program gives another answer: ${JSON.stringify(otherSeen)}`);

    const damaged = path.join(tmp, "damaged-js");
    fs.cpSync(js.dir, damaged, { recursive: true });
    // jco writes a small core module into the bindings as base64; damage its first bytes.
    const file = path.join(damaged, js.module);
    const text = fs.readFileSync(file, "utf8");
    if (!text.includes("AGFzbQ")) throw new Error("the bindings hold no core module to damage");
    fs.writeFileSync(file, text.replace("AGFzbQ", "AGFzbA"));
    const damagedSeen = await inBrowser(browser, damaged, js.module);
    expect(/CompileError|WebAssembly/.test(damagedSeen.error ?? ""), `control: a damaged module does not run: ${JSON.stringify(damagedSeen)}`);

    const denied = compile("denied", fs.readFileSync(path.join(component, "qualification/workerd-component.kotoba"), "utf8"));
    expect(denied.status !== 0 && /capability-missing-grant/.test(denied.out) && !fs.existsSync(denied.wasm),
      "control: a capability without a policy is not compiled");

    const out = process.argv.includes("--out") ? option("--out") : undefined;
    if (out) fs.writeFileSync(out, `${JSON.stringify({ schema: "kotoba.browser-component.v1", observedAt: new Date().toISOString(), target: TARGET,
      componentSha256: createHash("sha256").update(fs.readFileSync(built.wasm)).digest("hex"), browser: seen.agent, wasmtime: tasks.out.trim(),
      node: node.out.trim(), chromium: seen.value, problems }, null, 2)}\n`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return problems.length ? 1 : 0;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
