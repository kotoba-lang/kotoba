#!/usr/bin/env python3
"""Render hosted SDK bindings from the frozen native schema and local wire."""

import argparse
import hashlib
import json
from pathlib import Path
import re
from string import Template

from ontology_code import OUTPUT_DIR, ontology_model

HERE = Path(__file__).resolve().parent
PACKAGE = "org.kotoba.deviceapp.v01"
OUTPUTS = {
    "java": Path("java/org/kotoba/deviceapp/v01/DeviceAppClient.java"),
    "py": Path("python/kotoba_device_app/__init__.py"),
    "ts": Path("typescript/index.ts"),
}
NAMES = {
    "device-id-type": "DeviceId",
    "scope-id-type": "ScopeId",
    "basis-type": "SnapshotBasis",
    "provenance-type": "Provenance",
    "installed-app-type": "InstalledApp",
}
RECORD = re.compile(r"\[:record :device-app/[a-z-]+ \[(.*)\]\]")
FIELD = re.compile(r"\[:([a-z-]+) (:string|\[:alias ([a-z-]+)\])\]")


def camel(name):
    first, *rest = name.split("-")
    return first + "".join(word.title() for word in rest)


def read_pin(path, digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"frozen v0.1 input changed: {path.name}")
    return json.loads(data)


def record_fields(schema):
    forms = dict(schema["types"])
    records = {}
    for alias, name in NAMES.items():
        fields = RECORD.fullmatch(forms[alias]).group(1)
        matches = list(FIELD.finditer(fields))
        if fields != " ".join(match[0] for match in matches):
            raise ValueError(f"unsupported record form: {alias}")
        records[name] = [(camel(match[1]), NAMES[match[3]] if match[3] else "string")
                         for match in matches]
    if (forms["installed-apps-type"] != "[:list [:alias installed-app-type]]" or
        forms["query-result-type"] != "[:result [:alias installed-apps-type] :keyword]"):
        raise ValueError("unsupported query result shape")
    return records


def flatten(records, record, prefix=""):
    return [path for name, typ in records[record]
            for path in ([prefix + name] if typ == "string"
                         else flatten(records, typ, prefix + name + "."))]


def from_cells(records, record, cell):
    args = [next(cell) if typ == "string" else from_cells(records, typ, cell)
            for _, typ in records[record]]
    return record + "(" + ", ".join(args) + ")"


def bindings(language, records):
    declarations = []
    for name, fields in records.items():
        if language == "java":
            args = ", ".join(f"{'String' if typ == 'string' else typ} {key}"
                             for key, typ in fields)
            declarations.append(f"    public record {name}({args}) {{}}")
        elif language == "py":
            args = "\n".join(f"    {key}: {'str' if typ == 'string' else typ}"
                             for key, typ in fields)
            declarations.append(f"@dataclass(frozen=True)\nclass {name}:\n{args}")
        else:
            args = ", ".join(f"public readonly {key}: {typ}" for key, typ in fields)
            check = "\n    if (typeof value !== \"string\") throw new TypeError(\"expected a string identifier\");" if name in ("DeviceId", "ScopeId") else ""
            nominal = f'  readonly kind = "{name}";\n' if check else ""
            declarations.append(f"export class {name} {{\n{nominal}  constructor({args}) {{{check}\n  }}\n}}")
    return "\n\n".join(declarations)


def render(language, records, query, wire):
    errors = query["errors"]
    if language == "java":
        cases = ",\n        ".join(f'{error.upper().replace("-", "_")}("{error}")' for error in errors)
        cells = (f"cell(parts[{i}])" for i in range(1, len(wire["row"]) + 1))
        row = re.sub(r"\b([A-Z][a-zA-Z]+)\(", r"new \1(", from_cells(records, "InstalledApp", cells))
    elif language == "py":
        cases = ", ".join(json.dumps(error) for error in errors)
        row = from_cells(records, "InstalledApp", (f"_cell(parts[{i}])" for i in range(1, len(wire["row"]) + 1)))
    else:
        cases = " | ".join(json.dumps(error) for error in errors)
        row = re.sub(r"\b([A-Z][a-zA-Z]+)\(", r"new \1(", from_cells(
            records, "InstalledApp", (f"cell(parts[{i}])" for i in range(1, len(wire["row"]) + 1))))
    return Template((HERE / "templates" / f"client.{language}.in").read_text()).substitute(
        package=PACKAGE, version=wire["version"], declarations=bindings(language, records),
        errors=cases, error_literals=", ".join(json.dumps(error) for error in errors),
        row=row, width=len(wire["row"]) + 1,
        schema_sha=wire["schemaSha256"], fixture_sha=wire["fixtureSha256"],
    ).encode("utf-8")


def write_generated(path, data, check):
    if check:
        if not path.is_file() or path.read_bytes() != data:
            raise SystemExit(f"regenerate stale binding: {path.relative_to(HERE)}")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    wire = json.loads((HERE / "wire-v0.1.json").read_bytes())
    schema = read_pin(HERE.parent / "schema-v0.1.json", wire["schemaSha256"])
    fixture = read_pin(HERE.parent / "fixture/manifest-v0.1.json", wire["fixtureSha256"])
    for key in ("schemaVersion", "mappingVersion", "vocabularyVersion"):
        if schema[key] != fixture[key]:
            raise ValueError(f"fixture {key} differs from schema")
    query = schema["query"]
    if query["name"] != "installed-apps" or query["arguments"] != [
        ["device", "device-id-type"], ["scope", "scope-id-type"], ["basis", "basis-type"]
    ] or query["result"] != "query-result-type":
        raise ValueError("unsupported v0.1 operation")
    records = record_fields(schema)
    args_fields = [item for label, name in query["arguments"] for item in flatten(records, NAMES[name], label + ".")]
    if args_fields != wire["arguments"] or flatten(records, "InstalledApp") != wire["row"]:
        raise ValueError("native schema does not match wire field order")
    model = ontology_model(schema, fixture, wire, HERE.parent / "fixture")
    model_dir = HERE / OUTPUT_DIR
    module = Template((HERE / "templates/ontology.mts.in").read_text()).substitute(model=model.rstrip())
    write_generated(model_dir / "device-app-v0.1.mts", module.encode("utf-8"), args.check)
    write_generated(model_dir / "device-app-v0.1.json", model.encode("utf-8"), args.check)
    for language, relative in OUTPUTS.items():
        write_generated(HERE / "generated" / relative, render(language, records, query, wire), args.check)
    print("PASS_DEVICE_APP_SDK_GENERATION")


if __name__ == "__main__":
    main()
