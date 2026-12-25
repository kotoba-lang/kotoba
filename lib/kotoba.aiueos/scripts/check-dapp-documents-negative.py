#!/usr/bin/env python3
"""Negative controls for the dapp UI document checks (JUN-856).

Copies the files the checks read into a temporary directory, applies one deliberate
mutation at a time, and requires the named check to refuse it with the expected
message. The unmutated copy must pass first. Nothing in the repository is changed.
Host-side only: it runs check-dapp-records.py, `session-page.py check-table` and
`gen-app-catalog.py check` (the native desktop's app catalog, AWAI-372), and adds and
removes an app with new-dapp.py.
"""
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
RECORDS = ROOT / "scripts" / "check-dapp-records.py"
TABLE = ROOT / "scripts" / "session-page.py"
CATALOG = ROOT / "os/aiueos/scripts/gen-app-catalog.py"
NATIVE_SESSION = "os/aiueos/aiueos/session"
SESSION = "resources/aiueos/session"


def run(tree, script, *args):
    r = subprocess.run([sys.executable, "-I", str(tree / "scripts" / script), *args], capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()


def copy_tree(dst):
    for rel in ("scripts", "distributions/awai", SESSION):
        shutil.copytree(ROOT / rel, dst / rel)
    (dst / NATIVE_SESSION).mkdir(parents=True)
    (dst / "os/aiueos/scripts").mkdir()
    for path in (CATALOG, ROOT / NATIVE_SESSION / "app_catalog.json", ROOT / NATIVE_SESSION / "app_catalog.kotoba"):
        shutil.copy(path, dst / path.relative_to(ROOT))


def edit(path, old, new):
    t = path.read_text(encoding="utf-8")
    assert old in t, (path, old)
    path.write_text(t.replace(old, new, 1), encoding="utf-8")


def set_ui(tree, rid, ui):
    p = tree / "distributions/awai/dapps" / (rid + ".json")
    r = json.loads(p.read_text(encoding="utf-8"))
    r["ui"] = ui
    p.write_text(json.dumps(r, indent=2) + "\n", encoding="utf-8")


def add_document(tree, doc, did, title):
    (tree / SESSION / "apps" / (doc + ".kotoba")).write_text(
        '(ns app-%s (:require [html-hiccup :as h]))\n(defn document-id [] :string "%s")\n(defn document-title [] :string "%s")\n' % (doc, did, title),
        encoding="utf-8")


def c_missing(t): set_ui(t, "itonami", {"document": "nonexistent"})
def c_id(t): edit(t / SESSION / "apps/murakumo.kotoba", '(defn document-id [] :string "murakumo")', '(defn document-id [] :string "murakumx")')
def c_title(t): edit(t / SESSION / "apps/murakumo.kotoba", '(defn document-title [] :string "Murakumo")', '(defn document-title [] :string "Murakumo!")')
def c_dup(t): set_ui(t, "yataverse", {"document": "murakumo"})
def c_orphan(t): add_document(t, "extra", "extra", "Extra")
def c_shape(t): set_ui(t, "yataverse", {"document": "yataverse", "extra": 1})
def c_badid(t): set_ui(t, "yataverse", {"document": "Not An Id"})
def c_const_gone(t): edit(t / SESSION / "apps/itonami.kotoba", "(defn document-title [] :string", "(defn document-name [] :string")


def c_local_consent(t):
    p = t / "distributions/awai/dapps/updates.json"
    r = json.loads(p.read_text(encoding="utf-8"))
    r["localOperations"][0]["consent"] = "once"
    p.write_text(json.dumps(r, indent=2) + "\n", encoding="utf-8")


def c_unnamed_require(t): edit(t / SESSION / "index.kotoba", "[app-itonami :as ai]", "[app-itonami :as ai] [app-extra :as ax]")


def c_require_dropped(t): edit(t / SESSION / "index.kotoba", " [app-itonami :as ai]", "")


def c_catalog_row_missing(t):
    p = t / NATIVE_SESSION / "app_catalog.json"
    d = json.loads(p.read_text(encoding="utf-8"))
    d["apps"].pop()
    p.write_text(json.dumps(d, indent=2) + "\n", encoding="utf-8")


def c_catalog_stale(t): edit(t / NATIVE_SESSION / "app_catalog.kotoba", "(defn app-count [] :i64 ", "(defn app-count [] :i64 1")


def c_window_dropped(t): edit(t / SESSION / "index.kotoba", "    22 (a22/ui-document)\n", "")
def c_window_wrong(t): edit(t / SESSION / "index.kotoba", "    22 (a22/ui-document)\n", "    22 (a21/ui-document)\n")
def c_record_dropped(t): (t / "distributions/awai/dapps/otent.json").unlink()


CONTROLS = [
    ("a record's window row is missing", TABLE, c_window_dropped, "window row 22 does not show document otent"),
    ("a window row shows another app's document", TABLE, c_window_wrong, "window row 22 does not show document otent"),
    ("a record is dropped by mistake", CATALOG, c_record_dropped, "catalog titles differ from dapp records"),
    ("record names a document that does not exist", RECORDS, c_missing, "does not exist"),
    ("document id differs from the record's", RECORDS, c_id, "document-id is 'murakumx'"),
    ("document title differs from the record's", RECORDS, c_title, "document-title is 'Murakumo!'"),
    ("two records name the same document", RECORDS, c_dup, "both name document murakumo"),
    ("a document is named by no record", RECORDS, c_orphan, "named by no record"),
    ("ui has a key besides document", RECORDS, c_shape, "ui must be an object"),
    ("ui.document is not an id", RECORDS, c_badid, "must match"),
    ("document lacks its title constant", RECORDS, c_const_gone, "found 0"),
    ("a local operation's consent is not each-operation", RECORDS, c_local_consent, "install-update consent must be each-operation"),
    ("index.kotoba requires a document no record names", TABLE, c_unnamed_require, "index.kotoba requires"),
    ("a record has no native catalog row", CATALOG, c_catalog_row_missing, "catalog titles differ from dapp records"),
    ("the native catalog is not what its generator writes", CATALOG, c_catalog_stale, "AIUEOS_APP_CATALOG_STALE"),
    ("index.kotoba drops a require the records name", TABLE, c_require_dropped, "index.kotoba requires"),
]


def check_for(script):
    if script == CATALOG:
        return "../os/aiueos/scripts/gen-app-catalog.py", ("check",)
    return ("check-dapp-records.py", ()) if script == RECORDS else ("session-page.py", ("check-table",))


def files(tree):
    return {p.relative_to(tree): p.read_bytes() for p in tree.rglob("*") if p.is_file()}


def new_dapp_round_trip(tree):
    """new-dapp.py (AWAI-372): add an app, remove it, and refuse the misuses without touching a file."""
    before = files(tree)
    add = ("add", "testapp", "Test App", "--icon", "T", "--label", "Test", "--text", 'Says "hello".')
    steps = [
        (add, 0, "AIUEOS_NEW_DAPP_ADDED id=testapp"),
        (add, 1, "exists already"),
        (("remove", "otent"), 1, "only the highest number can be removed"),
        (("remove", "testapp"), 0, "AIUEOS_NEW_DAPP_REMOVED id=testapp"),
        (("remove", "nosuch"), 1, "no record nosuch"),
        (("add", "testapp", "T\u00e9st", *add[3:]), 1, "ASCII"),
    ]
    allowed = {pathlib.Path(x) for x in ("distributions/awai/dapps/testapp.json", SESSION + "/apps/testapp.kotoba",
               SESSION + "/index.kotoba", NATIVE_SESSION + "/app_catalog.json", NATIVE_SESSION + "/app_catalog.kotoba")}
    for args, want_code, want in steps:
        state = files(tree)
        code, out = run(tree, "new-dapp.py", *args)
        now = files(tree)
        changed = {p for p in set(state) | set(now) if state.get(p) != now.get(p)}
        if code != want_code or want not in out or (changed != allowed if code == 0 else changed):
            sys.exit("NEW_DAPP_FAIL %s: exit %d, changed %s: %s" % (args[:2], code, sorted(map(str, changed)), out))
    if files(tree) != before:
        sys.exit("NEW_DAPP_FAIL adding and removing an app does not give the same tree back")
    # A gate that refuses must leave every file as it was.
    edit(tree / "scripts/check-dapp-records.py", "docks = [", "fail('forced')\ndocks = [")
    state = files(tree)
    code, out = run(tree, "new-dapp.py", *add)
    if code != 1 or "forced" not in out or files(tree) != state:
        sys.exit("NEW_DAPP_FAIL a refusing gate did not restore the tree: " + out)
    print("AIUEOS_NEW_DAPP_ROUND_TRIP_OK steps=%d" % (len(steps) + 1))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp) / "base"
        copy_tree(base)
        for script in (RECORDS, TABLE, CATALOG):
            name, args = check_for(script)
            code, out = run(base, name, *args)
            if code != 0:
                sys.exit("NEGATIVE_CONTROL_FAIL unmutated tree is refused by %s: %s" % (name, out))
        shutil.copytree(base, pathlib.Path(tmp) / "new-dapp")
        new_dapp_round_trip(pathlib.Path(tmp) / "new-dapp")
        bad = 0
        for i, (label, script, mutate, want) in enumerate(CONTROLS):
            tree = pathlib.Path(tmp) / ("c%d" % i)
            shutil.copytree(base, tree)
            mutate(tree)
            name, args = check_for(script)
            code, out = run(tree, name, *args)
            ok = code != 0 and want in out
            bad += not ok
            print("%s %s: %s" % ("REFUSED" if ok else "NOT_REFUSED", label, out.splitlines()[-1] if out else "(no output)"))
        if bad:
            sys.exit("NEGATIVE_CONTROL_FAIL %d of %d not refused" % (bad, len(CONTROLS)))
        print("AIUEOS_DAPP_DOCUMENT_NEGATIVE_OK controls=%d" % len(CONTROLS))


main()
