// Negative controls for the open-wellbecoming contract (ADR-2611071400 D7 / D8, AWAI-471).
// Run: node --test lib/kotoba.openWellbecoming/contract.test.mts
// Self-contained: a minimal EDN reader for this file, no dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Edn = string | number | boolean | null | { kw: string } | Edn[] | Map<string, Edn>;

function readEdn(src: string): Edn {
  let i = 0;
  const ws = () => {
    for (;;) {
      while (i < src.length && /[\s,]/.test(src[i])) i++;
      if (src[i] === ";") while (i < src.length && src[i] !== "\n") i++;
      else return;
    }
  };
  const key = (v: Edn): string => (typeof v === "object" && v !== null && "kw" in v ? `:${v.kw}` : JSON.stringify(v));
  const form = (): Edn => {
    ws();
    const c = src[i];
    if (c === "{" || c === "[") {
      const close = c === "{" ? "}" : "]";
      i++;
      const items: Edn[] = [];
      for (ws(); src[i] !== close; ws()) {
        if (i >= src.length) throw Error("unterminated collection");
        items.push(form());
      }
      i++;
      if (c === "[") return items;
      if (items.length % 2) throw Error("odd map");
      const m = new Map<string, Edn>();
      for (let k = 0; k < items.length; k += 2) {
        const kk = key(items[k]);
        if (m.has(kk)) throw Error(`duplicate key ${kk}`);
        m.set(kk, items[k + 1]);
      }
      return m;
    }
    if (c === '"') {
      let s = "";
      for (i++; src[i] !== '"'; i++) {
        if (i >= src.length) throw Error("unterminated string");
        s += src[i] === "\\" ? src[++i] : src[i];
      }
      i++;
      return s;
    }
    const tok = src.slice(i).match(/^[^\s,{}\[\]";]+/)?.[0];
    if (!tok) throw Error(`unexpected ${c} at ${i}`);
    i += tok.length;
    if (tok.startsWith(":")) return { kw: tok.slice(1) };
    if (tok === "true" || tok === "false") return tok === "true";
    if (tok === "nil") return null;
    if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
    throw Error(`unsupported token ${tok}`);
  };
  const v = form();
  ws();
  if (i !== src.length) throw Error("trailing input");
  return v;
}

const get = (m: Edn, ...path: string[]): Edn => path.reduce<Edn>((x, p) => (x as Map<string, Edn>).get(p) as Edn, m);
const kws = (v: Edn): string[] => (v as Edn[]).map((x) => (x as { kw: string }).kw);
const strs = (v: Edn): string[] => v as string[];

const contract = readEdn(readFileSync(new URL("./contract.edn", import.meta.url), "utf8"));
const record = get(contract, ":external-record");
const forbidden = get(contract, ":forbidden-fields");
const allowedKeys = kws(get(record, ":keys"));

function forbiddenField(name: string, inExternalRecord: boolean): boolean {
  const n = name.toLowerCase();
  if (strs(get(forbidden, ":prefixes")).some((p) => n.startsWith(p))) return true;
  if (strs(get(forbidden, ":names")).includes(n)) return true;
  return inExternalRecord && strs(get(forbidden, ":names-in-external-record")).some((x) => n === x || n.endsWith(`-${x}`) || name.endsWith(x.charAt(0).toUpperCase() + x.slice(1)));
}

/** The record leaving the device: exactly the D7 keys, none of the D8 names (closed). */
function validateExternalRecord(r: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const k of Object.keys(r)) {
    if (forbiddenField(k, true)) errors.push(`forbidden field ${k}`);
    else if (!allowedKeys.includes(k)) errors.push(`unknown field ${k}`);
  }
  for (const k of allowedKeys) if (!(k in r)) errors.push(`missing field ${k}`);
  return errors;
}

const valid = {
  memberPseudonymDid: "did:key:z6Mk-synthetic",
  windowEnd: "2026-12-16",
  trajectoryDirection: "stable",
  attestationCid: "bafy-synthetic-attestation",
  encryptedPayloadCid: "bafy-synthetic-payload",
};

test("the external record holds only the D7 keys, and none of them is a D8 field", () => {
  assert.deepEqual(allowedKeys, ["memberPseudonymDid", "windowEnd", "trajectoryDirection", "attestationCid", "encryptedPayloadCid"]);
  assert.equal(get(record, ":closed"), true);
  for (const k of allowedKeys) assert.equal(forbiddenField(k, true), false, k);
  assert.deepEqual(validateExternalRecord(valid), []);
});

test("negative control: population comparison and score fields are rejected", () => {
  for (const f of ["population-mean", "cohort-rank", "peer-delta", "norm", "percentile", "rank", "ranking", "leaderboard", "health-score", "score", "index", "wellbecomingIndex", "local-index"]) {
    const errs = validateExternalRecord({ ...valid, [f]: 1 });
    assert.ok(errs.some((e) => e.startsWith("forbidden field")), `${f} must be rejected: ${errs}`);
  }
  assert.deepEqual(validateExternalRecord({ ...valid, dimensionDeltas: [0.1] }), ["unknown field dimensionDeltas"]);
  const { encryptedPayloadCid: _drop, ...missing } = valid;
  assert.deepEqual(validateExternalRecord(missing), ["missing field encryptedPayloadCid"]);
});

test("v0 constants match ADR-2611071400 D3 / D4 / D6, and the ADR worked examples reproduce", () => {
  const m = get(contract, ":measurement");
  assert.equal(get(m, ":version"), "v0");
  assert.equal(get(m, ":windows", ":current-days"), 14);
  assert.equal(get(m, ":windows", ":baseline-days"), 90);
  assert.equal(get(m, ":delta", ":denominator-floor"), 0.05);
  assert.equal(get(m, ":direction", ":dead-band"), 0.5);
  assert.equal(get(m, ":direction", ":confirm-windows", ":worsening"), 1);
  assert.equal(get(m, ":direction", ":confirm-windows", ":improving"), 2);
  assert.equal((get(m, ":delta", ":baseline") as { kw: string }).kw, "own-history-only");
  const floor = get(m, ":delta", ":denominator-floor") as number;
  const scale = get(m, ":delta", ":mad-scale") as number;
  const delta = (c: number, b: number, mad: number) => (c - b) / Math.max(scale * mad, floor);
  assert.equal(Number(delta(0.54, 0.6, 0.04).toFixed(2)), -1.01);
  assert.equal(Number(delta(0.58, 0.6, 0.005).toFixed(2)), -0.4);
  assert.ok(kws(get(m, ":calibration", ":never-uses")).includes("percentile"));
});

test("display: direction by default; the numeric index needs the person's opt-in consent record", () => {
  const d = get(contract, ":measurement", ":display");
  assert.deepEqual(kws(get(d, ":default")), ["direction-overall", "direction-per-dimension"]);
  assert.equal((get(d, ":numeric-index", ":shown-to") as { kw: string }).kw, "person-only");
  assert.equal((get(d, ":numeric-index", ":requires") as { kw: string }).kw, "opt-in-consent-record");
  assert.equal(get(contract, ":measurement", ":local-index", ":leaves-device"), false);
});
