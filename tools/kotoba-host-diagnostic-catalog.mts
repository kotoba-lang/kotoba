#!/usr/bin/env node
/**
 * Host diagnostic and core-head catalog for the Kotoba LSP (KOTOBA-988, lang-s2).
 *
 * The catalog is generated from the amu sources at one pinned revision, never written by hand:
 *
 * - seed/HEADS `:errors`: every seed error with its symbolic id and message template;
 * - seed/90-drv.kotoba `drv-et0..2` / `drv-ek0..1`: the message the driver actually prints,
 *   including the codes it adds beyond HEADS (for example E2183 and E6027);
 * - string literals in the top-level seed/*.kotoba files: codes a target route prints itself
 *   (for example `seed-wasm32-browser: E7107 ...`) and the CLI codes the driver prints as
 *   `amu: ELOCK ...` (a literal that starts with the code);
 * - seed/HEADS `:heads`: the checker's typing rule for every core head, shown on hover.
 *
 * Usage (hosted tooling, JUN-974; it reads files and decides nothing about a program):
 *   node tools/kotoba-host-diagnostic-catalog.mts --amu-src DIR --write   regenerate the JSON
 *   node tools/kotoba-host-diagnostic-catalog.mts --amu-src DIR --check   fail on any drift
 * DIR holds `seed/` of the pinned revision, e.g. `git -C amu archive REV seed | tar -x -C DIR`.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HOST_CATALOG_SCHEMA = "kotoba.lsp.host-diagnostic-catalog.v1" as const;
export const HOST_CATALOG_AMU = {
  repo: "kotoba-lang/amu",
  revision: "6c39b767f6fc878c2320fc8204322bf28974c8dc",
} as const;
export const HOST_CATALOG_PATH = fileURLToPath(new URL("./kotoba-host-diagnostic-catalog.json", import.meta.url));

export type HostDiagnosticKind = "seed" | "route" | "cli";

export interface HostDiagnosticEntry {
  /** `E2105` for a numeric seed or route code, `ELOCK` for a CLI code. */
  readonly code: string;
  readonly kind: HostDiagnosticKind;
  /** HEADS symbolic id (`E-CHECK-TYPE`) when the code is in seed/HEADS :errors. */
  readonly id?: string;
  /** Message template with `{name}` / `{n}` / `{t}` placeholders, or the literal route / CLI messages. */
  readonly templates: readonly string[];
  readonly origins: readonly string[];
}

export interface CoreHeadEntry {
  readonly id: string;
  /** The head's name; empty for the vector literal, which has none. */
  readonly head: string;
  readonly doc: string;
}

export interface HostDiagnosticCatalog {
  readonly schema: typeof HOST_CATALOG_SCHEMA;
  readonly amu: typeof HOST_CATALOG_AMU;
  readonly sources: readonly { readonly path: string; readonly sha256: string }[];
  readonly diagnostics: readonly HostDiagnosticEntry[];
  readonly heads: readonly CoreHeadEntry[];
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const unescape = (s: string) => s.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");

/** `[:c ID N "text"]` entries of one top-level HEADS key. */
function headsTable(heads: string, key: string): { id: string; n: number; text: string }[] {
  const start = heads.indexOf(`\n ${key}\n`);
  if (start < 0) throw new Error(`seed/HEADS has no ${key} table`);
  const next = heads.slice(start + key.length + 3).search(/\n :[a-z]/);
  const body = next < 0 ? heads.slice(start) : heads.slice(start, start + key.length + 3 + next);
  const out: { id: string; n: number; text: string }[] = [];
  for (const m of body.matchAll(/\[:c\s+([A-Z][A-Z0-9-]*)\s+(\d+)\s+"((?:[^"\\]|\\.)*)"\]/g)) {
    out.push({ id: m[1]!, n: Number(m[2]), text: unescape(m[3]!) });
  }
  return out;
}

/** `(= c N) VALUE` cases of one `(defn- NAME [c :i64] ...)` in seed/90-drv.kotoba. */
function driverCases(drv: string, fn: string): Map<number, string> {
  const start = drv.indexOf(`(defn- ${fn} [c :i64]`);
  if (start < 0) throw new Error(`seed/90-drv.kotoba has no ${fn}`);
  const end = drv.indexOf("\n(defn", start + 1);
  const body = drv.slice(start, end < 0 ? undefined : end);
  const out = new Map<number, string>();
  for (const m of body.matchAll(/\(= c (\d+)\)\s+("(?:[^"\\]|\\.)*"|\d+)/g)) {
    out.set(Number(m[1]), m[2]!.startsWith('"') ? unescape(m[2]!.slice(1, -1)) : m[2]!);
  }
  return out;
}

const PLACEHOLDER: Record<string, string> = { "0": "", "1": "{name}", "2": "{n}", "3": "{t}" };

/** String literals of a Kotoba source, skipping `;` comments. */
function stringLiterals(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === ";") {
      const nl = src.indexOf("\n", i);
      i = nl < 0 ? src.length : nl + 1;
    } else if (ch === "\\" && src[i + 1] !== undefined) {
      i += 2; // a character literal such as \" or \;
    } else if (ch === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      out.push(unescape(src.slice(i + 1, j)));
      i = j + 1;
    } else {
      i++;
    }
  }
  return out;
}

export function buildHostCatalog(amuSrc: string): HostDiagnosticCatalog {
  const seedDir = join(amuSrc, "seed");
  const read = (rel: string) => readFileSync(join(amuSrc, rel), "utf8");
  const headsText = read("seed/HEADS");
  const drvText = read("seed/90-drv.kotoba");
  const sourceFiles = readdirSync(seedDir).filter((f) => f.endsWith(".kotoba")).sort().map((f) => `seed/${f}`);
  const sources = [{ path: "seed/HEADS", sha256: sha256(headsText) }];

  const entries = new Map<string, { code: string; kind: HostDiagnosticKind; id?: string; templates: Set<string>; origins: Set<string> }>();
  const add = (code: string, kind: HostDiagnosticKind, template: string, origin: string, id?: string) => {
    const e = entries.get(code) ?? { code, kind, templates: new Set<string>(), origins: new Set<string>() };
    if (id) e.id = id;
    if (template) e.templates.add(template);
    e.origins.add(origin);
    entries.set(code, e);
  };
  const seedCode = (n: number) => `E${String(n).padStart(4, "0")}`;

  // 1. HEADS :errors (ids and templates).
  for (const r of headsTable(headsText, ":errors")) add(seedCode(r.n), "seed", r.text, "seed/HEADS :errors", r.id);

  // 2. The driver's printed message per code: et0 + placeholder0 + et1 + placeholder1 + et2.
  const [et0, et1, et2, ek0, ek1] = ["drv-et0", "drv-et1", "drv-et2", "drv-ek0", "drv-ek1"].map((f) => driverCases(drvText, f));
  for (const [n, text0] of et0!) {
    const msg = text0 + PLACEHOLDER[ek0!.get(n) ?? "0"]! + (et1!.get(n) ?? "") + PLACEHOLDER[ek1!.get(n) ?? "0"]! + (et2!.get(n) ?? "");
    add(seedCode(n), "seed", msg, "seed/90-drv.kotoba drv-et");
  }

  // 3. Codes a route or the CLI prints itself.
  for (const rel of sourceFiles) {
    const text = read(rel);
    sources.push({ path: rel, sha256: sha256(text) });
    for (const lit of stringLiterals(text)) {
      for (const m of lit.matchAll(/(?:^|[\s:])(E\d{4})\b([^\n]*)/g)) {
        if (entries.get(m[1]!)?.kind === "seed") continue; // a seed code quoted by a route keeps its seed entry
        add(m[1]!, "route", squash(m[2]!), rel);
      }
      // CLI codes: a literal that starts with the code ("ELOCK expected ..."; the driver adds "amu: "),
      // or one that already carries the "amu: " prefix.
      for (const m of lit.matchAll(/(?:^|\bamu: )(E[A-Z][A-Z0-9]{2,}) ([^\n]*)/g)) add(m[1]!, "cli", squash(m[2]!), rel);
    }
  }

  // A head is named by the form its doc opens with: `(count c) ...` -> count, `true: ...` -> true.
  // HD-COUNT is the table's own size, not a head; HD-VECLIT (`[e1 e2 ...]`) has no name.
  const heads: CoreHeadEntry[] = headsTable(headsText, ":heads")
    .filter((r) => r.id !== "HD-COUNT")
    .map((r) => {
      const text = r.text.trimStart();
      const head = /^\(\s*([^\s()\[\]]+)/.exec(text)?.[1] ?? /^([^\s()\[\]:]+):?\s/.exec(text)?.[1] ?? "";
      return { id: r.id, head, doc: squash(r.text) };
    });

  const diagnostics: HostDiagnosticEntry[] = [...entries.values()]
    .map((e) => ({ code: e.code, kind: e.kind, ...(e.id ? { id: e.id } : {}), templates: [...e.templates].sort(), origins: [...e.origins].sort() }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return { schema: HOST_CATALOG_SCHEMA, amu: HOST_CATALOG_AMU, sources: [sources[0]!, { path: "seed/90-drv.kotoba", sha256: sha256(drvText) }, ...sources.slice(1).filter((s) => s.path !== "seed/90-drv.kotoba")], diagnostics, heads };
}

export function serializeHostCatalog(c: HostDiagnosticCatalog): string {
  return JSON.stringify(c, null, 2) + "\n";
}

let loaded: HostDiagnosticCatalog | null | undefined;

/** The checked-in catalog, or null when it is missing or malformed (the LSP then shows no host text). */
export function loadHostCatalog(path: string = HOST_CATALOG_PATH): HostDiagnosticCatalog | null {
  if (loaded !== undefined && path === HOST_CATALOG_PATH) return loaded;
  let result: HostDiagnosticCatalog | null = null;
  if (existsSync(path)) {
    const c = JSON.parse(readFileSync(path, "utf8")) as HostDiagnosticCatalog;
    if (c.schema === HOST_CATALOG_SCHEMA && Array.isArray(c.diagnostics) && Array.isArray(c.heads)) result = c;
  }
  if (path === HOST_CATALOG_PATH) loaded = result;
  return result;
}

export function lookupHostDiagnostic(code: string, catalog = loadHostCatalog()): HostDiagnosticEntry | undefined {
  return catalog?.diagnostics.find((d) => d.code === code);
}

export function lookupCoreHead(head: string, catalog = loadHostCatalog()): CoreHeadEntry | undefined {
  return catalog?.heads.find((h) => h.head === head);
}

/** Link to the first source that defines a code, at the pinned amu revision. */
export function hostDiagnosticHref(e: HostDiagnosticEntry): string {
  const path = (e.origins.find((o) => o.startsWith("seed/HEADS")) ? "seed/HEADS" : e.origins[0]!.split(" ")[0])!;
  return `https://github.com/${HOST_CATALOG_AMU.repo}/blob/${HOST_CATALOG_AMU.revision}/${path}`;
}

/** Markdown for one host diagnostic code. */
export function formatHostDiagnostic(e: HostDiagnosticEntry): string {
  const lines = [`**amu ${e.code}**${e.id ? ` (\`${e.id}\`)` : ""} — ${e.kind === "seed" ? "seed checker" : e.kind === "route" ? "target route" : "amu CLI"}`];
  for (const t of e.templates) lines.push(`- ${t}`);
  if (e.templates.length === 0) lines.push("- (the message is built at run time; see the source)");
  lines.push(`Source: ${e.origins.join(", ")} at amu ${HOST_CATALOG_AMU.revision.slice(0, 8)}`);
  return lines.join("\n");
}

function main(argv: string[]): number {
  const i = argv.indexOf("--amu-src");
  if (i < 0 || !argv[i + 1] || (!argv.includes("--write") && !argv.includes("--check"))) {
    process.stderr.write("usage: kotoba-host-diagnostic-catalog.mts --amu-src DIR (--write | --check)\n");
    return 2;
  }
  const built = serializeHostCatalog(buildHostCatalog(resolve(argv[i + 1]!)));
  if (argv.includes("--write")) {
    writeFileSync(HOST_CATALOG_PATH, built);
    process.stdout.write(`wrote ${HOST_CATALOG_PATH}\n`);
    return 0;
  }
  const current = existsSync(HOST_CATALOG_PATH) ? readFileSync(HOST_CATALOG_PATH, "utf8") : "";
  if (current !== built) {
    process.stderr.write(`FAIL host diagnostic catalog drift against amu ${HOST_CATALOG_AMU.revision.slice(0, 8)} sources\n`);
    return 1;
  }
  const c = JSON.parse(built) as HostDiagnosticCatalog;
  process.stdout.write(`PASS host diagnostic catalog: ${c.diagnostics.length} codes, ${c.heads.length} heads, ${c.sources.length} sources at amu ${HOST_CATALOG_AMU.revision.slice(0, 8)}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
