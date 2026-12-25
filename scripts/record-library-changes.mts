// Brings lib/<id>/local-changes.json up to date after a bundled library was
// changed here, so that scripts/check-libraries.mjs can tell a reviewed change
// from an accidental one (KOTOBA-1090).
//
//   node scripts/record-library-changes.mts --reason "<why>" [lib id ...]
//   node scripts/record-library-changes.mts --reason-from-git [lib id ...]
//
// --reason-from-git names the last commit that touched each file; it is for
// changes that were merged without a record. Existing reasons are kept and the
// new one is appended. imports.json, the record of the imported bytes, is never
// written.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Entry = { "imported-sha256"?: string; sha256?: string; reason: string };
export type Ledger = { schema: string; files: Record<string, Entry>; added?: Record<string, Entry>; removed?: Record<string, Entry> };
type Imports = { imports: { files: { path: string; sha256: string }[] }[] };

const digest = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
// Known files keep their place and new ones follow, so that two pull requests
// that change one library do not conflict over the order.
const ordered = <T,>(o: Record<string, T>, before: Record<string, unknown> = {}) => Object.fromEntries([
  ...Object.keys(before).filter(k => k in o), ...Object.keys(o).filter(k => !(k in before)).sort()].map(k => [k, o[k]]));

// Source directories whose files need an origin or an addition record.
const sources = (root: string) => ["src", "kotoba", "compiled"].flatMap(dir => {
  const start = path.join(root, dir);
  return fs.existsSync(start) ? fs.readdirSync(start, { withFileTypes: true, recursive: true })
    .filter(e => e.isFile()).map(e => path.relative(root, path.join(e.parentPath, e.name))) : [];
});

export const record = (root: string, imports: Imports, before: Ledger, why: (file: string) => string): { ledger: Ledger; changed: string[] } => {
  const imported = new Map(imports.imports.flatMap(o => o.files.map(f => [f.path, f.sha256] as const)));
  const old: Record<string, Entry> = { ...before.files, ...before.removed, ...before.added };
  const files: Record<string, Entry> = {}, added: Record<string, Entry> = {}, removed: Record<string, Entry> = {};
  const changed: string[] = [];
  const reason = (file: string) => {
    changed.push(file);
    const now = why(file), was = old[file]?.reason?.trim();
    return was && was !== now ? `${was} ${now}` : now;
  };
  for (const [file, origin] of imported) {
    const target = path.join(root, file), entry = before.files[file];
    if (!fs.existsSync(target)) {
      const kept = before.removed?.[file];
      removed[file] = kept?.["imported-sha256"] === origin ? kept : { "imported-sha256": origin, reason: reason(file) };
      continue;
    }
    const now = digest(target);
    if (now === origin) { if (old[file]) changed.push(file); continue; }
    if (entry?.sha256 === now && entry["imported-sha256"] === origin) { files[file] = entry; continue; }
    files[file] = { "imported-sha256": origin, sha256: now, reason: old[file]?.sha256 === now ? (changed.push(file), old[file].reason) : reason(file) };
  }
  for (const file of new Set([...Object.keys(before.added ?? {}), ...Object.keys(before.files), ...sources(root)])) {
    if (imported.has(file)) continue;
    const target = path.join(root, file);
    if (!fs.existsSync(target)) { changed.push(file); continue; }
    const now = digest(target), entry = before.added?.[file];
    if (entry?.sha256 === now) added[file] = entry;
    else added[file] = { sha256: now, reason: old[file]?.sha256 === now ? (changed.push(file), old[file].reason) : reason(file) };
  }
  const now: Record<string, Record<string, Entry>> = { files: ordered(files, before.files), added: ordered(added, before.added), removed: ordered(removed, before.removed) };
  const ledger: Record<string, unknown> = { ...before };
  for (const [key, entries] of Object.entries(now)) if (key in before || Object.keys(entries).length) ledger[key] = entries;
  return { changed, ledger: ledger as Ledger };
};

const main = () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const fromGit = args[0] === "--reason-from-git";
  const reason = args[0] === "--reason" ? args[1]?.trim() : "";
  if (!fromGit && !reason) { console.error("usage: record-library-changes.mts --reason <why> | --reason-from-git [lib id ...]"); process.exit(2); }
  const ids = args.slice(fromGit ? 1 : 2);
  for (const id of ids.length ? ids : fs.readdirSync(path.join(repo, "lib")).sort()) {
    const root = path.join(repo, "lib", id), file = path.join(root, "local-changes.json");
    if (!fs.existsSync(path.join(root, "imports.json")) || !fs.existsSync(file)) continue;
    const why = (name: string) => {
      if (reason) return reason;
      const log = (...more: string[]) => execFileSync("git", ["-C", repo, "log", "-1", "--full-history", ...more, "--format=%s (%h).", "--", `lib/${id}/${name}`], { encoding: "utf8" }).trim();
      const subject = fs.existsSync(path.join(root, name)) ? log("--no-merges") : log("-m", "--diff-filter=D");
      if (!subject) throw new Error(`lib/${id}/${name}: no commit touched it; give --reason`);
      return `Merged without a record: ${subject}`;
    };
    const { ledger, changed } = record(root, JSON.parse(fs.readFileSync(path.join(root, "imports.json"), "utf8")), JSON.parse(fs.readFileSync(file, "utf8")), why);
    if (!changed.length) continue;
    fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n");
    console.log(`${id}: ${changed.length} record(s)`);
  }
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
