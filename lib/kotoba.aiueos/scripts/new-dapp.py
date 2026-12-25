#!/usr/bin/env python3
"""Add an app to the AIUEOS desktop, or remove the last one (AWAI-372).

  new-dapp.py add ID TITLE --icon ICON --label LABEL --text TEXT [--category default|system|store]
  new-dapp.py remove ID

`add` writes the app's own two files and refreshes the generated rows:
  distributions/awai/dapps/ID.json             the record, at the next dock number, local core "planned"
  resources/aiueos/session/apps/ID.kotoba      the UI document the record names
  os/aiueos/aiueos/session/app_catalog.json    the native desktop's row, then app_catalog.kotoba from it
  resources/aiueos/session/index.kotoba        the app table (session-page.py sync-table)
`remove` undoes exactly that. Dock numbers have no gaps, so only the app with the highest number can go.

Both then run the gates CI runs (check-dapp-records.py, session-page.py check-table, gen-app-catalog.py check) and put every
file back when one refuses. No kernel source changes. index.html is left to `session-page.py build`, which needs Amu.
"""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DAPPS = ROOT / "distributions/awai/dapps"
SESSION = ROOT / "resources/aiueos/session"
INDEX = SESSION / "index.kotoba"
CATALOG = ROOT / "os/aiueos/aiueos/session/app_catalog.json"
CATALOG_KOTOBA = CATALOG.with_suffix(".kotoba")
GEN_CATALOG = ROOT / "os/aiueos/scripts/gen-app-catalog.py"
PAGE = ROOT / "scripts/session-page.py"
GATES = ([ROOT / "scripts/check-dapp-records.py"], [PAGE, "check-table"], [GEN_CATALOG, "check"])

DOCUMENT = """(ns app-{id} (:require [html-hiccup :as h] [ui-components :as u]) (:export [document-id document-title ui-document]))

;; UI document of the dapp record distributions/awai/dapps/{id}.json (ui.document, JUN-856).
;; Built from the shared components of kotoba.html ui-components, rendered by html-hiccup.
;; document-id and document-title must equal the record's id and title:
;; scripts/check-dapp-records.py refuses a document that differs from its record.

(defn document-id [] :string {id_lit})
(defn document-title [] :string {title_lit})

(defn- doc-html [d :document] :string
  (option-value-of [:option :string] (h/render d 0) ""))

(defn ui-document [] :string
  (doc-html (u/app-window (document-id) (document-title) {label_lit} {text_lit} "")))
"""


def refuse(message):
    print("AIUEOS_NEW_DAPP_REFUSED " + message)
    sys.exit(1)


def run(command):
    r = subprocess.run([sys.executable, "-I", *map(str, command)], capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()


def literal(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def records():
    return {r["id"]: r for r in (json.loads(p.read_text(encoding="utf-8")) for p in DAPPS.glob("*.json"))}


def write_catalog(change):
    doc = json.loads(CATALOG.read_text(encoding="utf-8"))
    change(doc["apps"])
    CATALOG.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def apply(own_files, change):
    """Run `change`, refresh the generated rows and the gates; restore every touched file when anything refuses."""
    touched = [*own_files, INDEX, CATALOG, CATALOG_KOTOBA]
    before = {p: p.read_bytes() if p.exists() else None for p in touched}
    done = False
    try:
        change()
        for command in ([GEN_CATALOG], [PAGE, "sync-table"], *GATES):
            code, out = run(command)
            if code:
                refuse("%s: %s" % (Path(command[0]).name, out.splitlines()[-1] if out else "no output"))
        done = True
    finally:
        if not done:
            for path, raw in before.items():
                if raw is None:
                    path.unlink(missing_ok=True)
                else:
                    path.write_bytes(raw)


def add(args):
    known = records()
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,38}[a-z0-9]", args.id):
        refuse("id must be 2 to 40 characters of a-z, 0-9 and -, starting with a letter")
    for name in ("title", "icon", "label", "text"):
        value = getattr(args, name)
        if not value.strip() or any(ord(c) < 32 for c in value):
            refuse("%s must be one non-empty line" % name)
    if not args.title.isascii() or len(args.title) > 24:
        refuse("title must be at most 24 ASCII characters: the native desktop's font has no others")
    record, document = DAPPS / (args.id + ".json"), SESSION / "apps" / (args.id + ".kotoba")
    if args.id in known or record.exists() or document.exists():
        refuse("%s exists already" % args.id)
    if args.title in {r["title"] for r in known.values()}:
        refuse("an app is already called %s" % args.title)
    dock = max(r["dock"] for r in known.values()) + 1

    def change():
        record.write_text(json.dumps({
            "schema": "itonami.dapp.v1", "id": args.id, "dock": dock, "title": args.title, "icon": args.icon,
            "category": args.category, "install": "os-image", "entry": "os/aiueos/native/dapps-entry.kotoba",
            "core": "os/aiueos/native/dapps.kotoba", "localCore": args.text, "localCoreState": "planned",
            "localState": {}, "dns": "never", "offline": "local-core", "remoteOperations": [],
            "ui": {"document": args.id}, "adr": "90-docs/adr/0282-installed-itonami-dapps-run-offline.md",
        }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        document.write_text(DOCUMENT.format(id=args.id, id_lit=literal(args.id), title_lit=literal(args.title),
                                            label_lit=literal(args.label), text_lit=literal(args.text)), encoding="utf-8")
        write_catalog(lambda apps: apps.append({"id": dock, "title": args.title, "body": "Itonami app\nNo window yet"}))

    apply((record, document), change)
    print("AIUEOS_NEW_DAPP_ADDED id=%s dock=%d" % (args.id, dock))


def remove(args):
    known = records()
    if args.id not in known:
        refuse("no record %s" % args.id)
    dock = known[args.id]["dock"]
    if dock != max(r["dock"] for r in known.values()):
        refuse("%s has dock number %d; only the highest number can be removed" % (args.id, dock))
    if known[args.id].get("localCoreState") != "planned":
        refuse("%s has a local core; remove its implementation by hand first" % args.id)
    record, document = DAPPS / (args.id + ".json"), SESSION / "apps" / (args.id + ".kotoba")

    def change():
        record.unlink()
        document.unlink()
        write_catalog(lambda apps: apps.pop())

    apply((record, document), change)
    print("AIUEOS_NEW_DAPP_REMOVED id=%s dock=%d" % (args.id, dock))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("add")
    p.add_argument("id")
    p.add_argument("title")
    p.add_argument("--icon", required=True, help="the tile's one or two characters")
    p.add_argument("--label", required=True, help="the window's short heading")
    p.add_argument("--text", required=True, help="one sentence: what the app does on this device")
    p.add_argument("--category", choices=("default", "system", "store"), default="default")
    commands.add_parser("remove").add_argument("id")
    args = parser.parse_args()
    (add if args.command == "add" else remove)(args)


if __name__ == "__main__":
    main()
