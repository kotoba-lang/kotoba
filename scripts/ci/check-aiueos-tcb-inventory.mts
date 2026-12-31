#!/usr/bin/env node
/**
 * Native Node 24 verifier for lib/kotoba.aiueos TCB inventory, security adoption
 * pin agreement, and build-identity contract (kotoba-lang/aiueos#320).
 *
 * Replaces the retired JVM/nbb check removed in aiueos#491 with zero external
 * dependencies, zero JVM, and zero nbb. Canonical digest matches
 * grant.key-lifecycle/document-digest: SHA-256 over UTF-8 pr-str of recursively
 * canonicalized EDN (maps sorted by pr-str of key, sets converted to sorted vectors).
 */
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type EdnValue =
  | null
  | boolean
  | number
  | string
  | { readonly kind: "keyword"; readonly ns?: string; readonly name: string }
  | { readonly kind: "symbol"; readonly ns?: string; readonly name: string }
  | { readonly kind: "list"; readonly items: EdnValue[] }
  | { readonly kind: "vector"; readonly items: EdnValue[] }
  | { readonly kind: "set"; readonly items: EdnValue[] }
  | { readonly kind: "map"; readonly entries: [EdnValue, EdnValue][] };

export interface TcbError {
  readonly kind: string;
  readonly detail: Record<string, unknown>;
}

export interface TcbCheckResult {
  readonly valid: boolean;
  readonly files: number;
  readonly external: number;
  readonly classpath: number;
  readonly properties: number;
  readonly asOf: string | null;
  readonly contentDigest: string | null;
  readonly computedContentDigest: string | null;
  readonly buildIdentityAsOf: string | null;
  readonly buildIdentityDigest: string | null;
  readonly computedBuildIdentityDigest: string | null;
  readonly errors: readonly TcbError[];
}

const INVENTORY_VERSION = 3;
const BUILD_IDENTITY_VERSION = 1;
const SECURITY_COORDINATE = "io.github.kotoba-lang/security";
const HEX64 = /^[0-9a-f]{64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EXTERNAL_SOURCES = new Set(["maven", "git", "platform"]);

export const REQUIRED_TCB_PATHS = [
  "src/aiueos/phone_bind.cljk",
  "src/aiueos/device_auth.cljk",
  "src/aiueos/execute.cljk",
  "src/aiueos/entropy.cljk",
  "src/aiueos/watchdog.cljk",
  "src/aiueos/launcher.cljk",
  "src/aiueos/network_topic.cljk",
  "src/aiueos/pid1.cljk",
  "src/aiueos/sealed_audit.cljk",
  "src/aiueos/sealed_state.cljk",
  "src/aiueos/hvt.cljk",
  "src/aiueos/vfio.cljk",
  "src/aiueos/sbom.cljk",
  "src/aiueos/tcb.cljk",
] as const;

export const REQUIRED_EXTERNAL_COORDINATES = [
  "io.github.kotoba-lang/grant",
  "io.github.kotoba-lang/org-chainagnostic-cacao",
  "io.nayuki/qrcodegen",
] as const;

export function parseEdn(input: string): EdnValue {
  let pos = 0;
  const len = input.length;

  function skipWs(): void {
    while (pos < len) {
      const ch = input[pos]!;
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
        pos += 1;
      } else if (ch === ";") {
        while (pos < len && input[pos] !== "\n") pos += 1;
      } else {
        break;
      }
    }
  }

  function isDelim(ch: string): boolean {
    return (
      ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "," ||
      ch === ";" || ch === "(" || ch === ")" || ch === "[" || ch === "]" ||
      ch === "{" || ch === "}" || ch === '"'
    );
  }

  function readString(): string {
    pos += 1; // opening quote
    let out = "";
    while (pos < len) {
      const ch = input[pos]!;
      pos += 1;
      if (ch === '"') return out;
      if (ch === "\\") {
        if (pos >= len) throw new Error("unterminated escape in EDN string");
        const esc = input[pos]!;
        pos += 1;
        if (esc === "n") out += "\n";
        else if (esc === "r") out += "\r";
        else if (esc === "t") out += "\t";
        else if (esc === "b") out += "\b";
        else if (esc === "f") out += "\f";
        else if (esc === '"') out += '"';
        else if (esc === "\\") out += "\\";
        else if (esc === "u") {
          const hex = input.slice(pos, pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error(`invalid \\u escape: ${hex}`);
          out += String.fromCharCode(Number.parseInt(hex, 16));
          pos += 4;
        } else {
          throw new Error(`unsupported EDN string escape: \\${esc}`);
        }
      } else {
        out += ch;
      }
    }
    throw new Error("unterminated EDN string");
  }

  function readToken(): string {
    const start = pos;
    while (pos < len && !isDelim(input[pos]!)) pos += 1;
    return input.slice(start, pos);
  }

  function readListLike(close: string): EdnValue[] {
    pos += 1;
    const items: EdnValue[] = [];
    while (true) {
      skipWs();
      if (pos >= len) throw new Error(`unterminated EDN collection expecting '${close}'`);
      if (input[pos] === close) {
        pos += 1;
        return items;
      }
      items.push(readForm());
    }
  }

  function readForm(): EdnValue {
    skipWs();
    if (pos >= len) throw new Error("unexpected end of EDN input");
    const ch = input[pos]!;
    if (ch === '"') return readString();
    if (ch === "[") return { kind: "vector", items: readListLike("]") };
    if (ch === "(") return { kind: "list", items: readListLike(")") };
    if (ch === "{") {
      const items = readListLike("}");
      if (items.length % 2 !== 0) throw new Error("EDN map literal has odd number of forms");
      const entries: [EdnValue, EdnValue][] = [];
      for (let i = 0; i < items.length; i += 2) entries.push([items[i]!, items[i + 1]!]);
      return { kind: "map", entries };
    }
    if (ch === "#") {
      const next = input[pos + 1];
      if (next === "{") {
        pos += 1;
        return { kind: "set", items: readListLike("}") };
      }
      if (next === "_") {
        pos += 2;
        readForm();
        return readForm();
      }
      throw new Error(`unsupported EDN dispatch macro #${next ?? ""}`);
    }
    if (ch === ":") {
      pos += 1;
      const tok = readToken();
      if (!tok) throw new Error("empty EDN keyword");
      const slash = tok.indexOf("/");
      if (slash > 0 && slash < tok.length - 1) {
        return { kind: "keyword", ns: tok.slice(0, slash), name: tok.slice(slash + 1) };
      }
      return { kind: "keyword", name: tok };
    }
    const tok = readToken();
    if (!tok) throw new Error(`unexpected character in EDN: ${ch}`);
    if (tok === "nil") return null;
    if (tok === "true") return true;
    if (tok === "false") return false;
    if (/^[+-]?\d+$/.test(tok)) return Number.parseInt(tok, 10);
    if (/^[+-]?\d+\.\d+(?:[eE][+-]?\d+)?$/.test(tok)) return Number.parseFloat(tok);
    const slash = tok.indexOf("/");
    if (slash > 0 && slash < tok.length - 1) {
      return { kind: "symbol", ns: tok.slice(0, slash), name: tok.slice(slash + 1) };
    }
    return { kind: "symbol", name: tok };
  }

  const value = readForm();
  skipWs();
  if (pos !== len) throw new Error(`trailing EDN content at offset ${pos}`);
  return value;
}

function escapeCljString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]!;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else out += ch;
  }
  return `${out}"`;
}

export function prStr(value: EdnValue): string {
  if (value === null) return "nil";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return escapeCljString(value);
  if (value.kind === "keyword") return value.ns ? `:${value.ns}/${value.name}` : `:${value.name}`;
  if (value.kind === "symbol") return value.ns ? `${value.ns}/${value.name}` : value.name;
  if (value.kind === "vector") return `[${value.items.map(prStr).join(" ")}]`;
  if (value.kind === "list") return `(${value.items.map(prStr).join(" ")})`;
  if (value.kind === "set") return `#{${value.items.map(prStr).join(" ")}}`;
  // Match Clojure 1.9+ pr-str (*print-namespace-maps* true): emit #:ns{...}
  // when every key is a keyword sharing one non-empty namespace.
  if (value.entries.length > 0) {
    const firstKey = value.entries[0]![0];
    if (
      firstKey !== null &&
      typeof firstKey === "object" &&
      firstKey.kind === "keyword" &&
      firstKey.ns &&
      value.entries.every(
        ([k]) => k !== null && typeof k === "object" && k.kind === "keyword" && k.ns === firstKey.ns,
      )
    ) {
      const inner = value.entries
        .map(([k, v]) => `:${(k as { name: string }).name} ${prStr(v)}`)
        .join(", ");
      return `#${":"}${firstKey.ns}{${inner}}`;
    }
  }
  return `{${value.entries.map(([k, v]) => `${prStr(k)} ${prStr(v)}`).join(", ")}}`;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function canonicalizeEdn(value: EdnValue): EdnValue {
  if (value === null || typeof value !== "object") return value;
  if (value.kind === "keyword" || value.kind === "symbol") return value;
  if (value.kind === "map") {
    const entries = value.entries
      .map(([k, v]): [EdnValue, EdnValue] => [k, canonicalizeEdn(v)])
      .sort(([k1], [k2]) => cmpStr(prStr(k1), prStr(k2)));
    return { kind: "map", entries };
  }
  if (value.kind === "set") {
    const items = value.items
      .map((item) => canonicalizeEdn(item))
      .sort((a, b) => cmpStr(prStr(a), prStr(b)));
    return { kind: "vector", items };
  }
  return { kind: "vector", items: value.items.map((item) => canonicalizeEdn(item)) };
}

function kwKey(ns: string | undefined, name: string): string {
  return ns ? `:${ns}/${name}` : `:${name}`;
}

function isKeyword(v: EdnValue | undefined, ns?: string, name?: string): boolean {
  if (!v || typeof v !== "object" || v.kind !== "keyword") return false;
  if (ns !== undefined && v.ns !== ns) return false;
  if (name !== undefined && v.name !== name) return false;
  return true;
}

function isMap(v: EdnValue | undefined): v is { readonly kind: "map"; readonly entries: [EdnValue, EdnValue][] } {
  return Boolean(v && typeof v === "object" && v.kind === "map");
}

function isVector(v: EdnValue | undefined): v is { readonly kind: "vector"; readonly items: EdnValue[] } {
  return Boolean(v && typeof v === "object" && v.kind === "vector");
}

function mapGet(m: EdnValue, keyStr: string): EdnValue | undefined {
  if (!isMap(m)) return undefined;
  for (const [k, v] of m.entries) {
    if (typeof k === "object" && k !== null && k.kind === "keyword" && kwKey(k.ns, k.name) === keyStr) {
      return v;
    }
  }
  return undefined;
}

function mapDissoc(m: EdnValue, keysToDrop: ReadonlySet<string>): EdnValue {
  if (!isMap(m)) return m;
  return {
    kind: "map",
    entries: m.entries.filter(([k]) => {
      if (typeof k === "object" && k !== null && k.kind === "keyword") {
        return !keysToDrop.has(kwKey(k.ns, k.name));
      }
      return true;
    }),
  };
}

export function documentDigest(doc: EdnValue, dropKeys: readonly string[]): string {
  const stripped = mapDissoc(doc, new Set(dropKeys));
  const bytes = Buffer.from(prStr(canonicalizeEdn(stripped)), "utf8");
  return createHash("sha256").update(bytes).digest("hex");
}

async function readRegularFile(absPath: string): Promise<Buffer | null> {
  try {
    const st = await lstat(absPath);
    if (!st.isFile() || st.isSymbolicLink()) return null;
    return await readFile(absPath);
  } catch {
    return null;
  }
}

function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

async function checkBuildIdentity(
  aiueosRoot: string,
  tcbPaths: ReadonlySet<string>,
  externalCoords: ReadonlySet<string>,
): Promise<{
  properties: number;
  asOf: string | null;
  recordedDigest: string | null;
  computedDigest: string | null;
  errors: TcbError[];
}> {
  const errors: TcbError[] = [];
  const raw = await readRegularFile(join(aiueosRoot, "qualification/build-identity.edn"));
  if (!raw) {
    errors.push({ kind: "build-identity-missing", detail: { path: "qualification/build-identity.edn" } });
    return { properties: 0, asOf: null, recordedDigest: null, computedDigest: null, errors };
  }
  const doc = parseEdn(raw.toString("utf8"));
  const version = mapGet(doc, ":build-identity/version");
  if (version !== BUILD_IDENTITY_VERSION) {
    errors.push({ kind: "build-identity-unsupported-version", detail: { actual: version } });
  }
  const asOfRaw = mapGet(doc, ":build-identity/as-of");
  const asOf = typeof asOfRaw === "string" ? asOfRaw : null;
  const recordedRaw = mapGet(doc, ":build-identity/content-digest");
  const recordedDigest = typeof recordedRaw === "string" ? recordedRaw : null;
  const computedDigest = documentDigest(doc, [":build-identity/as-of", ":build-identity/content-digest"]);
  if (!recordedDigest) {
    errors.push({ kind: "build-identity-digest-missing", detail: {} });
  } else if (recordedDigest !== computedDigest) {
    errors.push({
      kind: "build-identity-as-of-stale",
      detail: { recorded: recordedDigest, actual: computedDigest },
    });
  }
  if (!asOf || !ISO_DATE.test(asOf)) {
    errors.push({ kind: "build-identity-as-of-malformed", detail: { asOf } });
  }

  const adopted = mapGet(doc, ":adopted");
  const adoptedItems = isVector(adopted) ? adopted.items : [];
  if (adoptedItems.length === 0) {
    errors.push({ kind: "build-identity-empty", detail: {} });
  }

  for (const prop of adoptedItems) {
    const name = mapGet(prop, ":property");
    if (!isKeyword(name)) {
      errors.push({ kind: "property-missing-name", detail: {} });
      continue;
    }
    const propLabel = prStr(name!);
    const statement = mapGet(prop, ":statement");
    if (typeof statement !== "string" || statement.trim().length === 0) {
      errors.push({ kind: "property-missing-statement", detail: { property: propLabel } });
    }
    const mech = isVector(mapGet(prop, ":mechanism")) ? (mapGet(prop, ":mechanism") as { items: EdnValue[] }).items : [];
    const mechExt = isVector(mapGet(prop, ":mechanism-external"))
      ? (mapGet(prop, ":mechanism-external") as { items: EdnValue[] }).items
      : [];
    const gate = isVector(mapGet(prop, ":gate")) ? (mapGet(prop, ":gate") as { items: EdnValue[] }).items : [];
    const gaps = isVector(mapGet(prop, ":assurance-gaps"))
      ? (mapGet(prop, ":assurance-gaps") as { items: EdnValue[] }).items
      : [];

    if (mech.length === 0 && mechExt.length === 0) {
      errors.push({ kind: "property-without-mechanism", detail: { property: propLabel } });
    }
    if (gate.length === 0 && gaps.length === 0) {
      errors.push({ kind: "property-unenforced-and-ungapped", detail: { property: propLabel } });
    }
    if (!gaps.every((g) => isKeyword(g))) {
      errors.push({ kind: "property-malformed-gap", detail: { property: propLabel } });
    }
    for (const ext of mechExt) {
      const coord = mapGet(ext, ":coordinate");
      const paths = mapGet(ext, ":paths");
      if (typeof coord !== "string" || !externalCoords.has(coord)) {
        errors.push({ kind: "property-external-mechanism-unpinned", detail: { property: propLabel, coordinate: coord } });
      }
      if (!isVector(paths) || paths.items.length === 0) {
        errors.push({ kind: "property-external-mechanism-without-paths", detail: { property: propLabel, coordinate: coord } });
      }
    }
    for (const item of mech) {
      if (typeof item !== "string") continue;
      if (!(await readRegularFile(join(aiueosRoot, item)))) {
        errors.push({ kind: "property-path-missing", detail: { property: propLabel, path: item } });
      }
      if (item.startsWith("src/") && !tcbPaths.has(item)) {
        errors.push({ kind: "property-mechanism-not-in-tcb", detail: { property: propLabel, path: item } });
      }
    }
    for (const item of gate) {
      if (typeof item !== "string") continue;
      const buf = await readRegularFile(join(aiueosRoot, item));
      if (!buf) {
        errors.push({ kind: "property-path-missing", detail: { property: propLabel, path: item } });
      } else if (/\.clj[ck]?$/.test(item) && !buf.toString("utf8").includes("(deftest")) {
        errors.push({ kind: "property-gate-has-no-tests", detail: { property: propLabel, path: item } });
      }
    }
  }

  const nonGoals = mapGet(doc, ":non-goals");
  const nonGoalItems = isVector(nonGoals) ? nonGoals.items : [];
  for (const ng of nonGoalItems) {
    const prop = mapGet(ng, ":property");
    const reason = mapGet(ng, ":reason");
    if (!isKeyword(prop) || typeof reason !== "string" || reason.trim().length === 0) {
      errors.push({ kind: "non-goal-without-reason", detail: { property: prop ? prStr(prop) : null } });
    }
  }

  return { properties: adoptedItems.length, asOf, recordedDigest, computedDigest, errors };
}

export async function verifyAiueosTcbInventory(repoRoot: string): Promise<TcbCheckResult> {
  const aiueosRoot = resolve(repoRoot, "lib/kotoba.aiueos");
  const errors: TcbError[] = [];

  const invBuf = await readRegularFile(join(aiueosRoot, "qualification/tcb-inventory.edn"));
  if (!invBuf) {
    return {
      valid: false,
      files: 0,
      external: 0,
      classpath: 0,
      properties: 0,
      asOf: null,
      contentDigest: null,
      computedContentDigest: null,
      buildIdentityAsOf: null,
      buildIdentityDigest: null,
      computedBuildIdentityDigest: null,
      errors: [{ kind: "inventory-missing", detail: { path: "lib/kotoba.aiueos/qualification/tcb-inventory.edn" } }],
    };
  }

  const inventory = parseEdn(invBuf.toString("utf8"));
  const version = mapGet(inventory, ":tcb/version");
  if (version !== INVENTORY_VERSION) {
    errors.push({ kind: "unsupported-version", detail: { actual: version } });
  }

  const asOfRaw = mapGet(inventory, ":tcb/as-of");
  const asOf = typeof asOfRaw === "string" ? asOfRaw : null;
  const contentDigestRaw = mapGet(inventory, ":tcb/content-digest");
  const contentDigest = typeof contentDigestRaw === "string" ? contentDigestRaw : null;
  const computedContentDigest = documentDigest(inventory, [":tcb/as-of", ":tcb/content-digest"]);

  if (!contentDigest) {
    errors.push({ kind: "content-digest-missing", detail: {} });
  } else if (contentDigest !== computedContentDigest) {
    errors.push({ kind: "as-of-stale", detail: { recorded: contentDigest, actual: computedContentDigest } });
  }
  if (!asOf || !ISO_DATE.test(asOf)) {
    errors.push({ kind: "as-of-malformed", detail: { asOf } });
  }

  const filesRaw = mapGet(inventory, ":tcb/files");
  const files = isVector(filesRaw) ? filesRaw.items : [];
  const tcbPaths = new Set<string>();
  const duplicates = new Set<string>();
  for (const entry of files) {
    const rel = mapGet(entry, ":path");
    const role = mapGet(entry, ":role");
    const expected = mapGet(entry, ":sha256");
    if (typeof rel !== "string" || rel.length === 0) {
      errors.push({ kind: "missing-path", detail: {} });
      continue;
    }
    if (tcbPaths.has(rel)) duplicates.add(rel);
    tcbPaths.add(rel);
    if (!isKeyword(role)) {
      errors.push({ kind: "missing-role", detail: { path: rel } });
    }
    if (typeof expected !== "string" || !HEX64.test(expected)) {
      errors.push({ kind: "invalid-digest", detail: { path: rel, expected } });
      continue;
    }
    const buf = await readRegularFile(join(aiueosRoot, rel));
    if (!buf) {
      errors.push({ kind: "missing-file", detail: { path: rel } });
      continue;
    }
    const actual = sha256Hex(buf);
    if (actual !== expected) {
      errors.push({ kind: "digest-drift", detail: { path: rel, expected, actual } });
    }
  }
  for (const dup of [...duplicates].sort()) {
    errors.push({ kind: "duplicate-path", detail: { path: dup } });
  }
  for (const reqPath of REQUIRED_TCB_PATHS) {
    if (!tcbPaths.has(reqPath)) {
      errors.push({ kind: "required-tcb-path-missing", detail: { path: reqPath } });
    }
  }

  const externalRaw = mapGet(inventory, ":tcb/external");
  const external = isVector(externalRaw) ? externalRaw.items : [];
  const externalCoords = new Set<string>();
  let recordedSecuritySha: string | null = null;
  for (const entry of external) {
    const coord = mapGet(entry, ":coordinate");
    const role = mapGet(entry, ":role");
    const source = mapGet(entry, ":source");
    const sha256 = mapGet(entry, ":sha256");
    const gitSha = mapGet(entry, ":git-sha");
    const gap = mapGet(entry, ":assurance-gap");
    if (typeof coord !== "string" || coord.length === 0) {
      errors.push({ kind: "external-missing-coordinate", detail: {} });
      continue;
    }
    externalCoords.add(coord);
    if (coord === SECURITY_COORDINATE && typeof gitSha === "string") recordedSecuritySha = gitSha;
    if (!isKeyword(role)) errors.push({ kind: "external-missing-role", detail: { coordinate: coord } });
    if (!isKeyword(source) || !EXTERNAL_SOURCES.has((source as { name: string }).name)) {
      errors.push({ kind: "external-unknown-source", detail: { coordinate: coord } });
      continue;
    }
    const srcName = (source as { name: string }).name;
    if (srcName === "platform" && !isKeyword(gap)) {
      errors.push({ kind: "external-unpinned", detail: { coordinate: coord } });
    } else if (srcName === "maven" && (typeof sha256 !== "string" || !HEX64.test(sha256))) {
      errors.push({ kind: "external-unpinned", detail: { coordinate: coord } });
    } else if (srcName === "git" && (typeof gitSha !== "string" || !/^[0-9a-f]{40}$/.test(gitSha))) {
      errors.push({ kind: "external-unpinned", detail: { coordinate: coord } });
    }
  }
  for (const reqCoord of REQUIRED_EXTERNAL_COORDINATES) {
    if (!externalCoords.has(reqCoord)) {
      errors.push({ kind: "required-external-missing", detail: { coordinate: reqCoord } });
    }
  }

  const adoptionBuf = await readRegularFile(join(aiueosRoot, "security-adoption.edn"));
  if (adoptionBuf) {
    const adoption = parseEdn(adoptionBuf.toString("utf8"));
    const pinned = mapGet(adoption, ":security/git-sha");
    if (typeof pinned === "string" && recordedSecuritySha && pinned !== recordedSecuritySha) {
      errors.push({
        kind: "external-adoption-drift",
        detail: { coordinate: SECURITY_COORDINATE, expected: recordedSecuritySha, actual: pinned },
      });
    }
  } else {
    errors.push({ kind: "security-adoption-missing", detail: { path: "security-adoption.edn" } });
  }

  const classpathRaw = mapGet(inventory, ":tcb/classpath");
  const classpath = isVector(classpathRaw) ? classpathRaw.items : [];
  for (const entry of classpath) {
    const jar = mapGet(entry, ":jar");
    const role = mapGet(entry, ":role");
    const sha256 = mapGet(entry, ":sha256");
    if (typeof jar !== "string" || !isKeyword(role) || typeof sha256 !== "string" || !HEX64.test(sha256)) {
      errors.push({ kind: "classpath-entry-invalid", detail: { jar } });
    }
  }

  const bi = await checkBuildIdentity(aiueosRoot, tcbPaths, externalCoords);
  errors.push(...bi.errors);

  return {
    valid: errors.length === 0,
    files: files.length,
    external: external.length,
    classpath: classpath.length,
    properties: bi.properties,
    asOf,
    contentDigest,
    computedContentDigest,
    buildIdentityAsOf: bi.asOf,
    buildIdentityDigest: bi.recordedDigest,
    computedBuildIdentityDigest: bi.computedDigest,
    errors,
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let root = process.cwd();
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      root = resolve(args[i + 1]!);
      i += 1;
    } else if (args[i] === "--print-digests") {
      // handled below
    } else {
      throw new Error(`unknown argument: ${args[i]}`);
    }
  }
  const result = await verifyAiueosTcbInventory(root);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.valid) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
