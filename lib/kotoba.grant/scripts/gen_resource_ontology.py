#!/usr/bin/env python3
"""Generate the kotoba.resource.v1 JSON Schema, .cljc and .mts from the EDN source.

Source: lib/kotoba.grant/resources/aiueos/resource_ontology_v1.edn
Output: lib/kotoba.grant/generated/resource-v1/

    python3 lib/kotoba.grant/scripts/gen_resource_ontology.py          # write
    python3 lib/kotoba.grant/scripts/gen_resource_ontology.py --check  # compare

Hosted tooling (standard library only). It is not part of any native build,
gate or runtime path, and nothing reads the output to decide anything.
"""

import argparse
import json
import re
import sys
from pathlib import Path

LIB = Path(__file__).resolve().parent.parent
SOURCE = LIB / "resources" / "aiueos" / "resource_ontology_v1.edn"
OUT = LIB / "generated" / "resource-v1"
NAMED_ENUMS = ("ResourceKind", "Category", "EffectClass", "Platform")
ENUM_CONSTS = {"ResourceKind": "RESOURCE_KINDS", "Category": "CATEGORIES",
               "EffectClass": "EFFECT_CLASSES", "Platform": "PLATFORMS"}
HEADER = "Generated from lib/kotoba.grant/resources/aiueos/resource_ontology_v1.edn by scripts/gen_resource_ontology.py. Do not edit."


# --- minimal EDN reader: the subset the source uses -------------------------

class Keyword(str):
    """An EDN keyword, held without its leading colon."""


TOKEN = re.compile(r'''
    (?P<ws>[\s,]+|;[^\n]*)
  | (?P<str>"(?:[^"\\]|\\.)*")
  | (?P<open>\#\{|[\[{(])
  | (?P<close>[\]})])
  | (?P<kw>:[^\s,\[\]{}()"';]+)
  | (?P<atom>[^\s,\[\]{}()"';]+)
''', re.X)


def read_edn(text):
    tokens = []
    pos = 0
    while pos < len(text):
        m = TOKEN.match(text, pos)
        if not m:
            raise ValueError(f"unreadable EDN at offset {pos}")
        pos = m.end()
        if m.lastgroup != "ws":
            tokens.append((m.lastgroup, m.group()))
    value, rest = _form(tokens, 0)
    if rest != len(tokens):
        raise ValueError("trailing forms after the top-level map")
    return value


def _form(tokens, i):
    kind, text = tokens[i]
    if kind == "str":
        return json.loads(text), i + 1
    if kind == "kw":
        return Keyword(text[1:]), i + 1
    if kind == "atom":
        if text in ("true", "false"):
            return text == "true", i + 1
        if text == "nil":
            return None, i + 1
        if re.fullmatch(r"-?\d+", text):
            return int(text), i + 1
        raise ValueError(f"unsupported atom {text!r}")
    if kind == "open":
        close = {"[": "]", "(": ")", "{": "}", "#{": "}"}[text]
        items = []
        i += 1
        while tokens[i] != ("close", close):
            item, i = _form(tokens, i)
            items.append(item)
        i += 1
        if text == "{":
            if len(items) % 2:
                raise ValueError("odd map")
            keys = items[0::2]
            if len(set(keys)) != len(keys):
                raise ValueError("duplicate map key")
            return dict(zip(keys, items[1::2])), i
        if text == "#{":
            if len(set(items)) != len(items):
                raise ValueError("duplicate set member")
            return frozenset(items), i
        return items, i
    raise ValueError(f"unexpected {text!r}")


# --- vocabulary --------------------------------------------------------------

def load():
    v = read_edn(SOURCE.read_text(encoding="utf-8"))
    if not isinstance(v, dict):
        raise ValueError("the source must be one map")
    kinds = v["resource-kinds"]
    cats = list(v["categories"])
    effects = list(v["effect-classes"])
    platforms = list(v["platforms"])
    for k, spec in kinds.items():
        if spec["category"] not in cats or spec["status"] not in ("existing", "proposed"):
            raise ValueError(f"bad kind {k}")
    if sorted(v["effects"]) != sorted(effects):
        raise ValueError(":effects keys differ from :effect-classes")
    for e, ks in v["effects"].items():
        for k in ks:
            if k not in kinds:
                raise ValueError(f":effects {e} names undefined kind {k}")
    names = [t["name"] for t in v["object-types"]]
    if len(set(names)) != len(names):
        raise ValueError("duplicate object type")
    for t in v["object-types"]:
        keys = [f["key"] for f in t["fields"]]
        if len(set(keys)) != len(keys):
            raise ValueError(f"duplicate field in {t['name']}")
        for f in t["fields"]:
            check_type(f["type"], names)
    enums = {
        "ResourceKind": sorted(kinds),
        "Category": cats,
        "EffectClass": effects,
        "Platform": platforms,
    }
    return v, enums


def check_type(t, names):
    if isinstance(t, Keyword):
        if t not in ("string", "keyword", "boolean", "number", "cid", "any", "map"):
            raise ValueError(f"unknown field type {t}")
        return
    head, *args = t
    if head == "enum":
        if not args:
            raise ValueError("empty enum")
    elif head in ("set", "vector"):
        check_type(args[0], names)
    elif head == "tuple":
        for a in args:
            check_type(a, names)
    elif head == "ref":
        if args[0] not in NAMED_ENUMS:
            raise ValueError(f"unknown ref {args[0]}")
    elif head == "type":
        if args[0] not in names:
            raise ValueError(f"unknown type {args[0]}")
    else:
        raise ValueError(f"unknown type form {head}")


# --- JSON Schema -------------------------------------------------------------

def json_type(t):
    if isinstance(t, Keyword):
        return {
            "string": {"type": "string"},
            "keyword": {"type": "string", "pattern": "^[^:\\s].*$"},
            "boolean": {"type": "boolean"},
            "number": {"type": "number"},
            "cid": {"type": "string", "minLength": 1},
            "any": {},
            "map": {"type": "object"},
        }[t]
    head, *args = t
    if head == "enum":
        return {"enum": [str(a) for a in args]}
    if head == "set":
        return {"type": "array", "items": json_type(args[0]), "uniqueItems": True}
    if head == "vector":
        return {"type": "array", "items": json_type(args[0])}
    if head == "tuple":
        return {"type": "array", "prefixItems": [json_type(a) for a in args],
                "items": False}
    return {"$ref": f"#/$defs/{args[0]}"}


def schema(v, enums):
    defs = {name: {"enum": list(values)} for name, values in enums.items()}
    for t in v["object-types"]:
        defs[t["name"]] = {
            "description": t["doc"],
            "type": "object",
            "properties": {str(f["key"]): json_type(f["type"]) for f in t["fields"]},
            "required": [str(f["key"]) for f in t["fields"] if f.get("required")],
            "additionalProperties": False,
        }
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:kotoba:resource:v1",
        "title": v["kotoba.resource/version"],
        "description": HEADER,
        "$defs": defs,
    }


# --- .cljc -------------------------------------------------------------------

def edn(x):
    if isinstance(x, Keyword):
        return ":" + x
    if isinstance(x, bool):
        return "true" if x else "false"
    if isinstance(x, str):
        return json.dumps(x, ensure_ascii=False)
    if isinstance(x, int):
        return str(x)
    if isinstance(x, (list, tuple)):
        return "[" + " ".join(edn(i) for i in x) + "]"
    if isinstance(x, frozenset):
        return "#{" + " ".join(sorted(edn(i) for i in x)) + "}"
    if isinstance(x, dict):
        return "{" + " ".join(f"{edn(k)} {edn(x[k])}" for k in x) + "}"
    raise TypeError(type(x))


def cljc(v, enums):
    kinds = v["resource-kinds"]
    lines = [
        "(ns kotoba.resource.v1",
        f"  {json.dumps(HEADER)})",
        "",
        f"(def version {edn(v['kotoba.resource/version'])})",
        "",
        f"(def categories {edn(list(v['categories']))})",
        "",
        f"(def effect-classes {edn(list(v['effect-classes']))})",
        "",
        f"(def platforms {edn(list(v['platforms']))})",
        "",
        "(def resource-kinds",
        "  {" + "\n   ".join(f"{edn(k)} {edn(kinds[k])}" for k in sorted(kinds)) + "})",
        "",
        "(def effects",
        "  {" + "\n   ".join(f"{edn(e)} {edn(list(v['effects'][e]))}"
                            for e in v["effect-classes"]) + "})",
        "",
        "(def object-types",
        "  {" + "\n   ".join(
            f"{json.dumps(t['name'])}\n   {{:wire {edn(t['wire'])}\n    :fields\n    ["
            + "\n     ".join(edn(dict(f)) for f in t["fields"]) + "]}"
            for t in v["object-types"]) + "})",
        "",
    ]
    return "\n".join(lines)


# --- .mts --------------------------------------------------------------------

def ts_type(t):
    if isinstance(t, Keyword):
        return {"string": "string", "keyword": "string", "boolean": "boolean",
                "number": "number", "cid": "string", "any": "unknown",
                "map": "Record<string, unknown>"}[t]
    head, *args = t
    if head == "enum":
        return " | ".join(json.dumps(str(a)) for a in args)
    if head in ("set", "vector"):
        inner = ts_type(args[0])
        return f"ReadonlyArray<{inner}>"
    if head == "tuple":
        return "readonly [" + ", ".join(ts_type(a) for a in args) + "]"
    return str(args[0])


def mts(v, enums):
    out = [f"// {HEADER}", "",
           f"export const VERSION = {json.dumps(v['kotoba.resource/version'])};", ""]
    for name, values in enums.items():
        const = ENUM_CONSTS[name]
        out.append(f"export const {const} = [")
        out.extend(f"  {json.dumps(str(x))}," for x in values)
        out.append("] as const;")
        out.append(f"export type {name} = (typeof {const})[number];")
        out.append("")
    kinds = v["resource-kinds"]
    out.append("export const RESOURCE_KIND_INFO: Readonly<Record<ResourceKind, "
               "{ readonly category: Category; readonly status: \"existing\" | \"proposed\" }>> = {")
    out.extend(f"  {json.dumps(str(k))}: {{ category: {json.dumps(str(kinds[k]['category']))}, "
               f"status: {json.dumps(str(kinds[k]['status']))} }},"
               for k in sorted(kinds))
    out.append("};")
    out.append("")
    out.append("export const EFFECTS: Readonly<Record<EffectClass, ReadonlyArray<ResourceKind>>> = {")
    for e in v["effect-classes"]:
        out.append(f"  {json.dumps(str(e))}: [" + ", ".join(json.dumps(str(k)) for k in v["effects"][e]) + "],")
    out.append("};")
    for t in v["object-types"]:
        out.append("")
        out.append(f"/** {t['doc']} */")
        out.append(f"export interface {t['name']} {{")
        for f in t["fields"]:
            opt = "" if f.get("required") else "?"
            out.append(f"  readonly {json.dumps(str(f['key']))}{opt}: {ts_type(f['type'])};")
        out.append("}")
    out.append("")
    return "\n".join(out)


def outputs():
    v, enums = load()
    return {
        "kotoba-resource-v1.schema.json":
            json.dumps(schema(v, enums), indent=2, ensure_ascii=False) + "\n",
        "kotoba_resource_v1.cljc": cljc(v, enums),
        "kotoba-resource-v1.mts": mts(v, enums),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true",
                    help="compare the committed output instead of writing it")
    args = ap.parse_args()
    stale = []
    for name, text in outputs().items():
        path = OUT / name
        data = text.encode("utf-8")
        if args.check:
            if not path.is_file() or path.read_bytes() != data:
                stale.append(name)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    if stale:
        print("stale generated files (run without --check): " + ", ".join(stale),
              file=sys.stderr)
        return 1
    print("resource ontology: " + ("generated output matches" if args.check else "written"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
