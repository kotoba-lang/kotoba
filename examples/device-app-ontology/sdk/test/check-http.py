#!/usr/bin/env python3
"""Exercise a loopback-only Foundry v2 projection of native SDK results."""

import argparse
from dataclasses import asdict
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from urllib.parse import quote

from kotoba_device_app import DeviceAppClient, DeviceId, ScopeId, SnapshotBasis, Success

HERE = Path(__file__).resolve().parent
FIXTURE = HERE.parent.parent / "fixture"
ROOT = "/api/v2/ontologies"
INVENTORY = "deviceInventory"
APP = "installedApp"
LINK = "installedApps"


def segment(value):
    return quote(value, safe="")


def object_path(base, kind, key):
    return f"{base}/objects/{kind}/{segment(key)}"


def list_data(items):
    return {"data": list(items)}


def ontology_name(snapshot):
    return "deviceApp" + snapshot.title()


def key(case):
    return f"{case['device']}/{case['scope']}"


def object_row(kind, pk, **fields):
    return {"__apiName": kind, "__primaryKey": pk, **fields}


def project(executable, fixture):
    """Materialize only successful native reads into the HTTP fixture."""
    client = DeviceAppClient(executable)
    routes, ontologies = {}, []
    for snapshot, paths in fixture["snapshots"].items():
        name = ontology_name(snapshot)
        base = f"{ROOT}/{name}"
        data = {"apiName": name, "displayName": name,
                "description": "Synthetic device-app fixture", "rid": f"ri.example.ontology.{name}"}
        ontologies.append(data)
        routes[base] = data
        types = [{"apiName": INVENTORY, "primaryKey": "id"},
                 {"apiName": APP, "primaryKey": "installationId"}]
        routes[base + "/objectTypes"] = list_data(types)
        for kind in types:
            routes[base + "/objectTypes/" + kind["apiName"]] = kind
        basis = SnapshotBasis(paths["dataRootCid"],
                              (FIXTURE / paths["snapshot"]).read_bytes().decode(),
                              (FIXTURE / paths["source"]).read_bytes().decode())
        inventories, apps = [], []
        for case in fixture["cases"]:
            if case["snapshot"] != snapshot or "ok" not in case["expected"]:
                continue
            result = client.installed_apps(DeviceId(case["device"]), ScopeId(case["scope"]), basis)
            if not isinstance(result, Success):
                raise AssertionError(f"native staging refused {case['id']}")
            pk = key(case)
            inventory = object_row(INVENTORY, pk, id=pk, deviceId=case["device"],
                                   scopeId=case["scope"], dataRootCid=basis.root)
            path = object_path(base, INVENTORY, pk)
            routes[path] = inventory
            inventories.append(inventory)
            linked = [object_row(APP, app.installationId, **asdict(app)) for app in result.apps]
            for app in linked:
                routes[object_path(base, APP, app["installationId"])] = app
            routes[path + "/links/" + LINK] = list_data(linked)
            apps.extend(linked)
        routes[f"{base}/objects/{INVENTORY}"] = list_data(inventories)
        routes[f"{base}/objects/{APP}"] = list_data(apps)
    routes[ROOT] = list_data(ontologies)
    return routes


def handler(routes):
    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def write_json(self, status, body):
            payload = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            if self.path in routes:
                self.write_json(200, routes[self.path])
            else:
                self.write_json(404, error("NOT_FOUND", "ObjectNotFound"))

        def do_POST(self):
            self.write_json(405, error("INVALID_ARGUMENT", "MethodNotAllowed"))
    return Stub


def error(code, name):
    return {"errorCode": code, "errorName": name,
            "errorInstanceId": "00000000-0000-4000-8000-000000000001", "parameters": {}}


def request(port, path, expected=200, method="GET"):
    client = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        client.request(method, path)
        reply = client.getresponse()
        data = reply.read(256 * 1024 + 1)
        if (reply.status != expected or len(data) > 256 * 1024
            or not reply.getheader("Content-Type", "").startswith("application/json")):
            raise AssertionError(f"{method} {path}: unexpected HTTP response ({reply.status})")
        return json.loads(data)
    finally:
        client.close()


def check(port, fixture):
    initial = f"{ROOT}/{ontology_name('initial')}"
    names = {ontology_name(value) for value in fixture["snapshots"]}
    assert {item["apiName"] for item in request(port, ROOT)["data"]} == names
    assert request(port, initial)["apiName"] == ontology_name("initial")
    assert {item["apiName"] for item in request(port, initial + "/objectTypes")["data"]} == {APP, INVENTORY}
    assert request(port, initial + "/objectTypes/" + INVENTORY)["primaryKey"] == "id"
    expected = fixture["cases"][0]
    inventory = object_path(initial, INVENTORY, key(expected))
    apps = [row for case in fixture["cases"] if case["snapshot"] == "initial"
            for row in case["expected"].get("ok", [])]
    assert [row["__primaryKey"] for row in request(port, f"{initial}/objects/{APP}")["data"]] == [
        row["installationId"] for row in apps]
    assert request(port, inventory)["__primaryKey"] == key(expected)
    for case in fixture["cases"]:
        if "ok" not in case["expected"]:
            continue
        base = f"{ROOT}/{ontology_name(case['snapshot'])}"
        path = object_path(base, INVENTORY, key(case)) + "/links/" + LINK
        got = request(port, path)["data"]
        wanted = [object_row(APP, row["installationId"], **row) for row in case["expected"]["ok"]]
        assert got == wanted, case["id"]
    unobserved = next(case for case in fixture["cases"] if case["expected"].get("error") == "unobserved")
    missing = object_path(initial, INVENTORY, key(unobserved)) + "/links/" + LINK
    assert request(port, missing, 404) == error("NOT_FOUND", "ObjectNotFound")
    assert request(port, inventory, 405, method="POST") == error("INVALID_ARGUMENT", "MethodNotAllowed")
    print("PASS_DEVICE_APP_HTTP_STUB (7 GET path shapes, 6 linked reads, 404 and 405)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native", type=Path, required=True)
    args = parser.parse_args()
    fixture = json.loads((FIXTURE / "manifest-v0.1.json").read_bytes())
    with ThreadingHTTPServer(("127.0.0.1", 0), handler(project(args.native, fixture))) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            check(server.server_port, fixture)
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
