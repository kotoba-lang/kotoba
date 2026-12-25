// How this directory starts Kotoba (.cljk) code: the kbb engine (SCI on Node),
// with a classpath read from the bundled libraries' deps.edn files.
//
// `kbb -Spath` cannot be used for this. It resolves the repository's own
// nbb.edn first, which names git revisions, and it fails when one of them is
// gone. Everything engi needs is bundled under lib/, so the :local/root edges
// are enough. Arguments are passed as an array, never through a shell, so a
// checkout path with a space in it works.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const engiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const repoDir = path.resolve(engiDir, "../..");

/** The engine's cli.js: $KBB_ENGINE, or org-babashka-nbb next to this checkout. */
export function engine(): string {
  const tried: string[] = [];
  const candidates = [process.env.KBB_ENGINE, path.join(repoDir, "../org-babashka-nbb/cli.js")];
  try {
    // A task worktree is not a sibling of the engine; its main checkout is.
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: repoDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    candidates.push(path.join(common, "../../org-babashka-nbb/cli.js"));
  } catch { /* not a git checkout */ }
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (fs.existsSync(candidate)) return candidate;
    tried.push(candidate);
  }
  throw new Error(`kbb engine (kotoba-lang/org-babashka-nbb) not found; set KBB_ENGINE. Tried: ${tried.join(", ")}`);
}

/** src and resources of `libs` and everything they reach through :local/root. */
export function sourcePaths(libs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const visit = (dir: string): void => {
    if (seen.has(dir)) return;
    seen.add(dir);
    for (const sub of ["src", "resources"]) {
      if (fs.existsSync(path.join(dir, sub))) out.push(path.join(dir, sub));
    }
    // Comments out, and :aliases out: an alias is not a dependency of the library.
    const deps = fs.readFileSync(path.join(dir, "deps.edn"), "utf8").replace(/;.*$/gm, "").split(":aliases")[0];
    for (const [, root] of deps.matchAll(/:local\/root\s+"([^"]+)"/g)) visit(path.resolve(dir, root));
  };
  for (const lib of libs) visit(path.join(repoDir, "lib", lib));
  return out;
}

/** `node` arguments that run `expr` with engi and inga on the classpath. */
export function kbbArgs(expr: string, extraPaths: string[] = []): string[] {
  const classpath = [...extraPaths, ...sourcePaths(["kotoba.engi", "kotoba.ingaCore"])].join(":");
  return [engine(), "--classpath", classpath, "-e", expr];
}
