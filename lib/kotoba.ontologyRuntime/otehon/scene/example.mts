// Offline example. Accept JSON or a literal JSON export, never import or evaluate input code.
import { readFileSync, mkdirSync, writeFileSync, renameSync, mkdtempSync, lstatSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { compileScene, type Projection } from "./scene.mts";
import { encode } from "./formats.mts";
import { check } from "./geometry.mts";

const [file, state, destination] = process.argv.slice(2);
check(file && state && destination, "example.mts INPUT STATE NEW_DIRECTORY");
const stat = lstatSync(file);
check(stat.isFile() && stat.size <= 16 * 1024 * 1024, "expected regular input up to 16 MiB");
const raw = readFileSync(file);
const text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
const literal = file.endsWith(".mts")
  ? text.match(/^export const scene\s*=\s*(\{[\s\S]*\})\s+as const;\s*$/m)?.[1]
  : text;
check(literal, "expected a literal scene projection");
const source: Projection = JSON.parse(literal);
const ir = compileScene(source, state);
const bundle = encode(ir);
const manifest = { ...bundle.manifest, sourceSha256: createHash("sha256").update(raw).digest("hex") };
const dest = resolve(destination);
mkdirSync(dirname(dest), { recursive: true });
// Never replace an artist-edited file or follow an output symlink.
mkdirSync(dest, { mode: 0o700 });
const tmp = mkdtempSync(join(dest, ".pending-"));
for (const [file, contents] of Object.entries({
  "scene.usda": bundle.usda,
  "scene.glb": bundle.glb,
  "scene.manifest.json": JSON.stringify(manifest, null, 2) + "\n",
}))
  writeFileSync(join(tmp, file), contents, { flag: "wx", mode: 0o600 });
renameSync(tmp, join(dest, "bundle"));
console.log(
  JSON.stringify({
    state,
    nodes: ir.nodes.length,
    meshes: ir.nodes.filter((n) => n.mesh).length,
    triangles: ir.nodes.reduce((count, n) => count + (n.mesh?.positions.length ?? 0) / 9, 0),
    cameras: ir.nodes.filter((n) => n.camera).length,
    links: ir.relations.length,
    sha256: manifest.sha256,
  }),
);
