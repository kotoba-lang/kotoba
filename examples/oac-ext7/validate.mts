/**
 * Experimental / Proposed pure-TypeScript validator for kotoba/oac-ext7/v0-proposed.
 *
 * Zero external dependencies. Uses Node built-in `.mts` type stripping (Node v26+).
 * Validates:
 *   1. Strict `lang/pure-form.edn` reader admission with exact `(line, col)` spans.
 *   2. Additive shapes for the 7 proposed extension forms:
 *        state-machine, invariant, policy-rule, schema-constraint,
 *        ast-guard, capability-contract, conformance-vector
 *   3. Cross-references to core forms (`class`, `property`, `relation`, `action`).
 *   4. Fail-closed rules:
 *        - E_MISSING_INVARIANT (uncovered state machine / dangling enforces-invariants)
 *        - E_UNGUARDED_EFFECT (effectful action missing caps/tokens/modes/receipt/authority-source)
 *        - E_CAP_RAW_BYPASS (raw-bypass-forbidden must be true)
 *        - E_NON_EXHAUSTIVE_POLICY (missing required forbid conditions per state-machine kind)
 *        - E_NON_PURE_FORM (refused reader macros / dispatch)
 *
 * Data != Authority: this validator confers zero execution, network, or merge authority.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface SourceSpan {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
  readonly length: number;
}

export interface Diagnostic {
  readonly code: string;
  readonly message: string;
  readonly span?: SourceSpan;
}

type SExpr =
  | { readonly kind: "list"; readonly items: readonly SExpr[]; readonly span: SourceSpan }
  | { readonly kind: "vec"; readonly items: readonly SExpr[]; readonly span: SourceSpan }
  | { readonly kind: "set"; readonly items: readonly SExpr[]; readonly span: SourceSpan }
  | { readonly kind: "map"; readonly entries: readonly (readonly [SExpr, SExpr])[]; readonly span: SourceSpan }
  | { readonly kind: "sym"; readonly value: string; readonly span: SourceSpan }
  | { readonly kind: "kw"; readonly value: string; readonly span: SourceSpan }
  | { readonly kind: "str"; readonly value: string; readonly span: SourceSpan }
  | { readonly kind: "int"; readonly value: number; readonly span: SourceSpan }
  | { readonly kind: "bool"; readonly value: boolean; readonly span: SourceSpan };

interface Token {
  readonly kind: "(" | ")" | "[" | "]" | "{" | "}" | "#{" | "str" | "atom";
  readonly text: string;
  readonly span: SourceSpan;
}

class ParseError extends Error {
  readonly code: string;
  readonly span: SourceSpan;
  constructor(code: string, message: string, span: SourceSpan) {
    super(`[${code}] at ${span.line}:${span.column} ${message}`);
    this.code = code;
    this.span = span;
  }
}

const FORBIDDEN_PREFIXES = new Set(["'", "`", "~", "@", "^", "\\"]);

const EXT7_HEADS = new Set([
  "state-machine",
  "invariant",
  "policy-rule",
  "schema-constraint",
  "ast-guard",
  "capability-contract",
  "conformance-vector",
]);

const CORE_HEADS = new Set(["class", "property", "relation", "action"]);

const REQUIRED_FORBID_BY_SM_KIND: Record<string, { readonly action: string; readonly conditions: readonly string[] }> = {
  "egress-fetch": {
    action: "egress-checked-fetch",
    conditions: ["denied-target-class", "redirect-limit-exceeded", "non-get-head-redirect"],
  },
  "approval-gate": {
    action: "human-approved-action",
    conditions: ["high-risk-non-human-actor", "high-risk-unverified-grant"],
  },
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const advance = (n = 1): void => {
    for (let k = 0; k < n; k += 1) {
      if (source[i] === "\n") {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      i += 1;
    }
  };
  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      advance();
      continue;
    }
    if (ch === ";") {
      while (i < source.length && source[i] !== "\n") advance();
      continue;
    }
    const startOffset = i;
    const startLine = line;
    const startCol = col;
    if (ch === "#") {
      const next = source[i + 1];
      if (next === "{") {
        advance(2);
        tokens.push({ kind: "#{", text: "#{", span: { line: startLine, column: startCol, offset: startOffset, length: 2 } });
        continue;
      }
      throw new ParseError("E_NON_PURE_FORM", `refused reader dispatch '#${next ?? ""}'`, {
        line: startLine,
        column: startCol,
        offset: startOffset,
        length: 2,
      });
    }
    if (FORBIDDEN_PREFIXES.has(ch)) {
      throw new ParseError("E_NON_PURE_FORM", `refused reader macro '${ch}'`, {
        line: startLine,
        column: startCol,
        offset: startOffset,
        length: 1,
      });
    }
    if (ch === "(" || ch === ")" || ch === "[" || ch === "]" || ch === "{" || ch === "}") {
      advance();
      tokens.push({ kind: ch, text: ch, span: { line: startLine, column: startCol, offset: startOffset, length: 1 } });
      continue;
    }
    if (ch === '"') {
      advance();
      let buf = "";
      while (i < source.length && source[i] !== '"') {
        if (source[i] === "\\") {
          advance();
          const esc = source[i];
          if (esc === undefined) {
            throw new ParseError("E_UNTERMINATED_STRING", "unterminated escape", {
              line: startLine,
              column: startCol,
              offset: startOffset,
              length: i - startOffset,
            });
          }
          if (esc === "n") { buf += "\n"; advance(); }
          else if (esc === "t") { buf += "\t"; advance(); }
          else if (esc === '"') { buf += '"'; advance(); }
          else if (esc === "\\") { buf += "\\"; advance(); }
          else if (esc === "u") {
            const hex = source.slice(i + 1, i + 5);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw new ParseError("E_BAD_UNICODE_ESCAPE", `invalid unicode escape \\u${hex}`, {
                line,
                column: col,
                offset: i,
                length: 5,
              });
            }
            buf += String.fromCharCode(parseInt(hex, 16));
            advance(5);
          } else {
            throw new ParseError("E_BAD_ESCAPE", `unsupported escape \\${esc}`, {
              line,
              column: col,
              offset: i,
              length: 2,
            });
          }
        } else {
          buf += source[i]!;
          advance();
        }
      }
      if (source[i] !== '"') {
        throw new ParseError("E_UNTERMINATED_STRING", "unterminated string literal", {
          line: startLine,
          column: startCol,
          offset: startOffset,
          length: i - startOffset,
        });
      }
      advance();
      tokens.push({ kind: "str", text: buf, span: { line: startLine, column: startCol, offset: startOffset, length: i - startOffset } });
      continue;
    }
    let text = "";
    while (i < source.length && !/[\s()\[\]{}";]/.test(source[i]!)) {
      if (FORBIDDEN_PREFIXES.has(source[i]!)) {
        throw new ParseError("E_NON_PURE_FORM", `refused reader macro '${source[i]!}'`, {
          line,
          column: col,
          offset: i,
          length: 1,
        });
      }
      text += source[i]!;
      advance();
    }
    tokens.push({ kind: "atom", text, span: { line: startLine, column: startCol, offset: startOffset, length: text.length } });
  }
  return tokens;
}

function parseAll(source: string): SExpr[] {
  const tokens = tokenize(source);
  let pos = 0;

  function parseOne(): SExpr {
    const tok = tokens[pos++];
    if (!tok) {
      throw new ParseError("E_UNEXPECTED_EOF", "unexpected end of input", { line: 1, column: 1, offset: 0, length: 0 });
    }
    if (tok.kind === "(") {
      const items: SExpr[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== ")") items.push(parseOne());
      if (tokens[pos]?.kind !== ")") throw new ParseError("E_UNCLOSED_LIST", "unclosed '('", tok.span);
      const end = tokens[pos++]!;
      return { kind: "list", items, span: { ...tok.span, length: end.span.offset + end.span.length - tok.span.offset } };
    }
    if (tok.kind === "[") {
      const items: SExpr[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "]") items.push(parseOne());
      if (tokens[pos]?.kind !== "]") throw new ParseError("E_UNCLOSED_VEC", "unclosed '['", tok.span);
      const end = tokens[pos++]!;
      return { kind: "vec", items, span: { ...tok.span, length: end.span.offset + end.span.length - tok.span.offset } };
    }
    if (tok.kind === "#{") {
      const items: SExpr[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "}") items.push(parseOne());
      if (tokens[pos]?.kind !== "}") throw new ParseError("E_UNCLOSED_SET", "unclosed '#{'", tok.span);
      const end = tokens[pos++]!;
      return { kind: "set", items, span: { ...tok.span, length: end.span.offset + end.span.length - tok.span.offset } };
    }
    if (tok.kind === "{") {
      const raw: SExpr[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "}") raw.push(parseOne());
      if (tokens[pos]?.kind !== "}") throw new ParseError("E_UNCLOSED_MAP", "unclosed '{'", tok.span);
      if (raw.length % 2 !== 0) throw new ParseError("E_ODD_MAP", "map literal has odd number of forms", tok.span);
      const entries: [SExpr, SExpr][] = [];
      for (let k = 0; k < raw.length; k += 2) entries.push([raw[k]!, raw[k + 1]!]);
      const end = tokens[pos++]!;
      return { kind: "map", entries, span: { ...tok.span, length: end.span.offset + end.span.length - tok.span.offset } };
    }
    if (tok.kind === ")" || tok.kind === "]" || tok.kind === "}") {
      throw new ParseError("E_UNEXPECTED_CLOSE", `unexpected '${tok.kind}'`, tok.span);
    }
    if (tok.kind === "str") return { kind: "str", value: tok.text, span: tok.span };
    if (tok.text === "true") return { kind: "bool", value: true, span: tok.span };
    if (tok.text === "false") return { kind: "bool", value: false, span: tok.span };
    if (/^-?[0-9]+$/.test(tok.text)) return { kind: "int", value: Number(tok.text), span: tok.span };
    if (tok.text.startsWith(":")) return { kind: "kw", value: tok.text.slice(1), span: tok.span };
    return { kind: "sym", value: tok.text, span: tok.span };
  }

  const out: SExpr[] = [];
  while (pos < tokens.length) out.push(parseOne());
  return out;
}

function readClauses(items: readonly SExpr[], startIdx: number, diags: Diagnostic[]): Map<string, SExpr> {
  const map = new Map<string, SExpr>();
  for (let i = startIdx; i < items.length; i += 1) {
    const item = items[i]!;
    if (item.kind !== "list" || item.items.length !== 2 || item.items[0]!.kind !== "kw") {
      continue;
    }
    const key = item.items[0]!.value;
    if (map.has(key)) {
      diags.push({ code: "E_DUP_CLAUSE", message: `duplicate clause :${key}`, span: item.span });
    }
    map.set(key, item.items[1]!);
  }
  return map;
}

function asStr(e: SExpr | undefined): string | undefined {
  if (!e) return undefined;
  if (e.kind === "str" || e.kind === "kw" || e.kind === "sym") return e.value;
  return undefined;
}

function asStrVec(e: SExpr | undefined): string[] | undefined {
  if (!e || (e.kind !== "vec" && e.kind !== "set")) return undefined;
  const out: string[] = [];
  for (const item of e.items) {
    const s = asStr(item);
    if (s === undefined) return undefined;
    out.push(s);
  }
  return out;
}

function asBool(e: SExpr | undefined): boolean | undefined {
  return e?.kind === "bool" ? e.value : undefined;
}

function requireClauses(
  head: string,
  id: string,
  clauses: Map<string, SExpr>,
  required: readonly string[],
  span: SourceSpan,
  diags: Diagnostic[],
): void {
  for (const key of required) {
    if (!clauses.has(key)) {
      diags.push({ code: "E_MISSING_CLAUSE", message: `${head} '${id}' missing required clause :${key}`, span });
    }
  }
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  readonly ext7Counts: Readonly<Record<string, number>>;
}

export function validateSource(source: string): ValidationResult {
  const diags: Diagnostic[] = [];
  const ext7Counts: Record<string, number> = {};
  for (const h of EXT7_HEADS) ext7Counts[h] = 0;

  let forms: SExpr[];
  try {
    forms = parseAll(source);
  } catch (err) {
    if (err instanceof ParseError) {
      return { ok: false, diagnostics: [{ code: err.code, message: err.message, span: err.span }], ext7Counts };
    }
    throw err;
  }

  if (forms.length !== 1 || forms[0]!.kind !== "list" || forms[0]!.items[0]?.kind !== "sym" || forms[0]!.items[0]!.value !== "ontology") {
    return {
      ok: false,
      diagnostics: [{ code: "E_ROOT_FORM", message: "module must contain exactly one top-level (ontology ...) form" }],
      ext7Counts,
    };
  }

  const root = forms[0]!;
  const headerClauses = readClauses(root.items, 2, diags);
  if (asStr(headerClauses.get("status")) !== "proposed") {
    diags.push({
      code: "E_AUTHORITY_BOUNDARY",
      message: "experimental ext7 profile modules must declare (:status :proposed)",
      span: root.span,
    });
  }

  const classes = new Set<string>();
  const properties = new Set<string>();
  const stateMachines = new Map<string, { kind: string; span: SourceSpan }>();
  const invariants = new Map<string, { targetMachine: string; span: SourceSpan }>();
  const capContracts = new Map<string, { enforces: string[]; rawBypassForbidden: boolean | undefined; span: SourceSpan }>();
  const policyForbids = new Map<string, Set<string>>();
  const actions: { id: string; clauses: Map<string, SExpr>; span: SourceSpan }[] = [];
  const relations: { id: string; clauses: Map<string, SExpr>; span: SourceSpan }[] = [];
  const constraints: { id: string; clauses: Map<string, SExpr>; span: SourceSpan }[] = [];

  for (let i = 2; i < root.items.length; i += 1) {
    const form = root.items[i]!;
    if (form.kind !== "list" || form.items.length === 0) continue;
    const headExpr = form.items[0]!;
    if (headExpr.kind === "kw") continue; // header clause
    if (headExpr.kind !== "sym") {
      diags.push({ code: "E_BAD_HEAD", message: "declaration head must be a symbol", span: form.span });
      continue;
    }
    const head = headExpr.value;
    if (!CORE_HEADS.has(head) && !EXT7_HEADS.has(head)) {
      diags.push({ code: "E_UNKNOWN_HEAD", message: `unknown declaration head '${head}'`, span: form.span });
      continue;
    }
    const id = asStr(form.items[1]);
    if (!id) {
      diags.push({ code: "E_MISSING_ID", message: `${head} requires a keyword or string id`, span: form.span });
      continue;
    }
    const c = readClauses(form.items, 2, diags);
    if (EXT7_HEADS.has(head)) ext7Counts[head] = (ext7Counts[head] ?? 0) + 1;

    if (head === "class") {
      classes.add(id);
    } else if (head === "property") {
      properties.add(id);
      const dom = asStr(c.get("domain"));
      if (dom && !classes.has(dom)) {
        diags.push({ code: "E_DANGLING_DOMAIN", message: `property '${id}' references unknown class '${dom}'`, span: form.span });
      }
    } else if (head === "relation") {
      relations.push({ id, clauses: c, span: form.span });
    } else if (head === "action") {
      actions.push({ id, clauses: c, span: form.span });
    } else if (head === "state-machine") {
      requireClauses(head, id, c, ["kind", "states", "initial-state", "terminal-states"], form.span, diags);
      const kind = asStr(c.get("kind")) ?? "";
      const states = asStrVec(c.get("states")) ?? [];
      const init = asStr(c.get("initial-state"));
      const terms = asStrVec(c.get("terminal-states")) ?? [];
      const stateSet = new Set(states);
      if (init && !stateSet.has(init)) {
        diags.push({ code: "E_SM_STATE_REF", message: `state-machine '${id}' initial-state '${init}' not in states`, span: form.span });
      }
      for (const t of terms) {
        if (!stateSet.has(t)) {
          diags.push({ code: "E_SM_STATE_REF", message: `state-machine '${id}' terminal-state '${t}' not in states`, span: form.span });
        }
      }
      stateMachines.set(id, { kind, span: form.span });
    } else if (head === "invariant") {
      requireClauses(head, id, c, ["kind", "target-machine", "severity", "statement"], form.span, diags);
      const sev = asStr(c.get("severity"));
      if (sev !== "hard-fail") {
        diags.push({ code: "E_INVARIANT_SEVERITY", message: `invariant '${id}' severity must be :hard-fail (got ${String(sev)})`, span: form.span });
      }
      invariants.set(id, { targetMachine: asStr(c.get("target-machine")) ?? "", span: form.span });
    } else if (head === "policy-rule") {
      requireClauses(head, id, c, ["effect", "action", "condition", "rationale"], form.span, diags);
      const effect = asStr(c.get("effect"));
      const action = asStr(c.get("action"));
      const condition = asStr(c.get("condition"));
      if (effect !== "permit" && effect !== "forbid") {
        diags.push({ code: "E_POLICY_EFFECT", message: `policy-rule '${id}' effect must be :permit or :forbid`, span: form.span });
      }
      if (effect === "forbid" && action && condition) {
        let s = policyForbids.get(action);
        if (!s) {
          s = new Set<string>();
          policyForbids.set(action, s);
        }
        s.add(condition);
      }
    } else if (head === "schema-constraint") {
      requireClauses(head, id, c, ["kind"], form.span, diags);
      constraints.push({ id, clauses: c, span: form.span });
    } else if (head === "ast-guard") {
      requireClauses(head, id, c, ["banned-api", "reason", "replacement-capability", "severity"], form.span, diags);
      if (asStr(c.get("severity")) !== "error") {
        diags.push({ code: "E_AST_GUARD_SEVERITY", message: `ast-guard '${id}' severity must be :error`, span: form.span });
      }
    } else if (head === "capability-contract") {
      requireClauses(head, id, c, ["brand-symbol", "mint-function", "enforces-invariants", "raw-bypass-forbidden"], form.span, diags);
      const enforces = asStrVec(c.get("enforces-invariants")) ?? [];
      const rawBypassForbidden = asBool(c.get("raw-bypass-forbidden"));
      if (rawBypassForbidden !== true) {
        diags.push({ code: "E_CAP_RAW_BYPASS", message: `capability-contract '${id}' must set :raw-bypass-forbidden true`, span: form.span });
      }
      if (enforces.length === 0) {
        diags.push({ code: "E_MISSING_INVARIANT", message: `capability-contract '${id}' must enforce at least one invariant`, span: form.span });
      }
      capContracts.set(id, { enforces, rawBypassForbidden, span: form.span });
    } else if (head === "conformance-vector") {
      requireClauses(head, id, c, ["kind", "description", "expect-allow", "expected-code"], form.span, diags);
      const kind = asStr(c.get("kind"));
      if (kind !== "egress" && kind !== "approval") {
        diags.push({ code: "E_VECTOR_KIND", message: `conformance-vector '${id}' kind must be :egress or :approval`, span: form.span });
      }
    }
  }

  // Relation checks
  for (const r of relations) {
    const dom = asStr(r.clauses.get("domain"));
    const rng = asStr(r.clauses.get("range"));
    const fk = asStr(r.clauses.get("foreign-key"));
    if (!dom || !classes.has(dom) || !rng || !classes.has(rng)) {
      diags.push({ code: "E_DANGLING_RELATION", message: `relation '${r.id}' has unknown domain/range`, span: r.span });
    }
    if (!fk || !properties.has(fk)) {
      diags.push({ code: "E_DANGLING_FK", message: `relation '${r.id}' references unknown foreign-key '${String(fk)}'`, span: r.span });
    }
  }

  // Schema constraint checks
  for (const sc of constraints) {
    if (!properties.has(sc.id)) {
      diags.push({ code: "E_DANGLING_PROPERTY", message: `schema-constraint '${sc.id}' references unknown property`, span: sc.span });
    }
    const kind = asStr(sc.clauses.get("kind"));
    if (kind === "int-range") {
      const min = sc.clauses.get("min");
      const max = sc.clauses.get("max");
      if (min?.kind !== "int" || max?.kind !== "int" || min.value > max.value) {
        diags.push({ code: "E_SCHEMA_CONSTRAINT", message: `int-range '${sc.id}' requires integer :min <= :max`, span: sc.span });
      }
    } else if (kind === "enum") {
      const vals = asStrVec(sc.clauses.get("values"));
      if (!vals || vals.length === 0) {
        diags.push({ code: "E_SCHEMA_CONSTRAINT", message: `enum '${sc.id}' requires non-empty :values vector`, span: sc.span });
      }
    }
  }

  // Invariant <-> state-machine coverage checks
  const coveredMachines = new Set<string>();
  for (const [invId, inv] of invariants) {
    if (!stateMachines.has(inv.targetMachine)) {
      diags.push({ code: "E_MISSING_INVARIANT", message: `invariant '${invId}' references unknown state-machine '${inv.targetMachine}'`, span: inv.span });
    } else {
      coveredMachines.add(inv.targetMachine);
    }
  }
  for (const [smId, sm] of stateMachines) {
    if (!coveredMachines.has(smId)) {
      diags.push({ code: "E_MISSING_INVARIANT", message: `state-machine '${smId}' has zero covering invariants`, span: sm.span });
    }
    const req = REQUIRED_FORBID_BY_SM_KIND[sm.kind];
    if (req) {
      const forbids = policyForbids.get(req.action) ?? new Set<string>();
      for (const cond of req.conditions) {
        if (!forbids.has(cond)) {
          diags.push({
            code: "E_NON_EXHAUSTIVE_POLICY",
            message: `action '${req.action}' (${sm.kind}) missing mandatory forbid policy-rule for :${cond}`,
            span: sm.span,
          });
        }
      }
    }
  }

  // Capability-contract invariant resolution
  for (const [capId, cap] of capContracts) {
    for (const invId of cap.enforces) {
      if (!invariants.has(invId)) {
        diags.push({ code: "E_MISSING_INVARIANT", message: `capability-contract '${capId}' references undeclared invariant '${invId}'`, span: cap.span });
      }
    }
  }

  // Action effect/capability guard checks
  for (const act of actions) {
    const effects = asStrVec(act.clauses.get("effect-row")) ?? [];
    if (effects.length === 0) continue;
    const caps = asStrVec(act.clauses.get("capabilities")) ?? [];
    const tokens = asStrVec(act.clauses.get("required-tokens")) ?? [];
    const modes = new Set(asStrVec(act.clauses.get("modes")) ?? []);
    const receiptReq = asBool(act.clauses.get("receipt-required"));
    const authSource = asStr(act.clauses.get("authority-source"));

    if (caps.length === 0) {
      diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' must declare non-empty :capabilities`, span: act.span });
    }
    if (tokens.length === 0) {
      diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' must declare non-empty :required-tokens`, span: act.span });
    }
    for (const tok of tokens) {
      if (!capContracts.has(tok)) {
        diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' requires undeclared capability-contract '${tok}'`, span: act.span });
      }
    }
    if (!modes.has("validate-only") || !modes.has("validate-and-execute")) {
      diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' must support :validate-only and :validate-and-execute`, span: act.span });
    }
    if (receiptReq !== true) {
      diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' must set :receipt-required true`, span: act.span });
    }
    if (authSource !== "host-grant-intersection") {
      diags.push({ code: "E_UNGUARDED_EFFECT", message: `effectful action '${act.id}' must use :authority-source :host-grant-intersection`, span: act.span });
    }
  }

  return { ok: diags.length === 0, diagnostics: diags, ext7Counts };
}

interface FixtureCase {
  readonly file: string;
  readonly expectOk: boolean;
  readonly expectCodes: readonly string[];
}

const CASES: readonly FixtureCase[] = [
  { file: "valid-egress-and-approval.kotoba", expectOk: true, expectCodes: [] },
  { file: "invalid-missing-invariant.kotoba", expectOk: false, expectCodes: ["E_MISSING_INVARIANT"] },
  { file: "invalid-unguarded-effect.kotoba", expectOk: false, expectCodes: ["E_UNGUARDED_EFFECT", "E_CAP_RAW_BYPASS"] },
  { file: "invalid-non-exhaustive-policy.kotoba", expectOk: false, expectCodes: ["E_NON_EXHAUSTIVE_POLICY"] },
  { file: "invalid-non-pure-form.kotoba", expectOk: false, expectCodes: ["E_NON_PURE_FORM"] },
];

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const fixturesDir = join(here, "fixtures");
  let failures = 0;

  for (const c of CASES) {
    const src = readFileSync(join(fixturesDir, c.file), "utf8");
    const res = validateSource(src);
    const codes = new Set(res.diagnostics.map((d) => d.code));
    const missing = c.expectCodes.filter((code) => !codes.has(code));
    const passed = res.ok === c.expectOk && missing.length === 0;
    if (c.expectOk && passed) {
      for (const h of EXT7_HEADS) {
        if ((res.ext7Counts[h] ?? 0) < 1) {
          console.error(`FAIL ${c.file}: valid fixture missing extension form '${h}'`);
          failures += 1;
          continue;
        }
      }
    }
    if (!passed) {
      failures += 1;
      console.error(
        `FAIL ${c.file}: ok=${String(res.ok)} (expected ${String(c.expectOk)}), codes=[${[...codes].join(",")}], missing=[${missing.join(",")}]`,
      );
      for (const d of res.diagnostics) {
        const loc = d.span ? `${d.span.line}:${d.span.column}` : "?:?";
        console.error(`  ${d.code} @ ${loc}: ${d.message}`);
      }
    } else {
      const summary = c.expectOk
        ? `ext7=${Object.values(res.ext7Counts).reduce((a, b) => a + b, 0)} across ${EXT7_HEADS.size} forms`
        : `caught=[${c.expectCodes.join(",")}]`;
      console.log(`PASS ${c.file}: ${summary}`);
    }
  }

  if (failures > 0) {
    console.error(`oac-ext7 validation failed: ${failures}/${CASES.length} fixture(s) unexpected.`);
    process.exit(1);
  }
  console.log(`oac-ext7 validation passed: ${CASES.length}/${CASES.length} fixtures (0 unexpected).`);
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  main();
}
