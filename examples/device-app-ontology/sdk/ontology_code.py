"""Verify and emit the v0.1 ontology-as-code projection of the frozen fixture."""

import base64
import hashlib
import json

OUTPUT_DIR = "generated/ontology"
NAMESPACE = "kotoba.deviceapp"
OBJECTS = {
    "Device": ("device", "deviceId", "label", "Devices", ("issuer", "label")),
    "Installation": ("installation", "installationId", "installationId", "Installations",
                     ("deviceId", "scopeId", "appId", "releaseCid")),
    "AppRelease": ("appRelease", "releaseCid", "displayVersion", "App releases",
                   ("appId", "displayVersion", "manifestCid", "bundleCid", "definitionCid")),
    "App": ("app", "appId", "appId", "Apps", ("issuer",)),
}
# API names and backing keys supplement the directed triples in the frozen schema.
LINKS = {
    ("Device", "hasInstallation", "Installation"): ("device", "deviceId", "one-to-many"),
    ("Installation", "usesRelease", "AppRelease"): ("installations", "releaseCid", "many-to-one"),
    ("AppRelease", "releaseOf", "App"): ("releases", "appId", "many-to-one"),
}


def raw_cid(data):
    binary = bytes.fromhex("01551220") + hashlib.sha256(data).digest()
    return "b" + base64.b32encode(binary).decode().lower().rstrip("=")


def fixture_rows(snapshot):
    return {
        "Device": [{"deviceId": key, **row} for key, row in snapshot["devices"].items()],
        "App": [{"appId": key, **row} for key, row in snapshot["apps"].items()],
        "AppRelease": [{"releaseCid": key, **row} for key, row in snapshot["appReleases"].items()],
        "Installation": [
            {"installationId": row["id"], "deviceId": inventory["device"],
             "scopeId": inventory["scope"], "appId": row["appId"], "releaseCid": row["releaseCid"]}
            for inventory in snapshot["inventories"] for row in inventory["installations"]
        ],
    }


def verify_projection(model, snapshots):
    for snapshot in snapshots:
        rows_by_entity = fixture_rows(snapshot)
        by_api = {}
        for obj in model["objectTypes"]:
            rows = rows_by_entity[obj["entity"]]
            key = obj["primaryKey"]
            rows_by_key = {row[key]: row for row in rows}
            if len(rows_by_key) != len(rows):
                raise ValueError(f"duplicate fixture {obj['entity']} key")
            for row in rows:
                if row.keys() - obj["properties"].keys() or any(
                    not isinstance(row.get(prop), str)
                    for prop in obj["properties"] if prop not in obj["optionalProperties"]
                ) or any(not isinstance(value, str) for value in row.values()):
                    raise ValueError(f"fixture {obj['entity']} differs from the typed projection")
            by_api[obj["apiName"]] = rows_by_key
        for link in model["links"]:
            one, many = link["source"], link["target"]
            if link["multiplicity"] == "many-to-one":
                one, many = many, one
            key = link["foreignKey"]
            if any(row[key] not in by_api[one] for row in by_api[many].values()):
                raise ValueError(f"fixture link {link['apiName']} has a missing target")
        releases = by_api["appRelease"]
        if any(row["appId"] != releases[row["releaseCid"]]["appId"]
               for row in by_api["installation"].values()):
            raise ValueError("fixture installation and release disagree about the app")


def ontology_model(schema, manifest, wire, fixture_dir):
    if set(schema["entities"]) != set(OBJECTS) or {
        tuple(relation) for relation in schema["relations"]
    } != set(LINKS):
        raise ValueError("entity and relation set differs from the frozen projection")
    if set(schema["entities"]["AppRelease"]["separateFrom"]) != {
        "displayVersion", "manifestCid", "bundleCid", "definitionCid"
    }:
        raise ValueError("release descriptor fields differ from the frozen projection")
    objects = [
        {"entity": entity, "apiName": api, "makerApiName": f"{NAMESPACE}.{api}",
         "primaryKey": key, "titleProperty": title,
         "pluralDisplayName": plural, "properties": dict.fromkeys((key, *properties), "string"),
         "optionalProperties": ["definitionCid"] if entity == "AppRelease" else []}
        for entity, (api, key, title, plural, properties) in OBJECTS.items()
    ]
    links = []
    for source, api, target in schema["relations"]:
        reverse, key, multiplicity = LINKS[(source, api, target)]
        links.append({"apiName": api, "source": OBJECTS[source][0], "target": OBJECTS[target][0],
                      "reverseApiName": reverse, "multiplicity": multiplicity, "foreignKey": key})
    snapshots = []
    roots = {}
    for name, info in manifest["snapshots"].items():
        data = (fixture_dir / info["snapshot"]).read_bytes()
        source = (fixture_dir / info["source"]).read_bytes()
        snapshot = json.loads(data)
        roots[name] = raw_cid(data)
        if (roots[name] != info["dataRootCid"] or raw_cid(source) != info["sourceBlockCid"]
                or snapshot["sourceBlockCid"] != info["sourceBlockCid"]):
            raise ValueError(f"fixture snapshot or source has drifted: {name}")
        for version in ("schemaVersion", "mappingVersion", "vocabularyVersion"):
            if snapshot[version] != schema[version]:
                raise ValueError(f"snapshot {name} differs from {version}")
        snapshots.append(snapshot)
    model = {
        "format": "device-app-ontology/model/v0.1",
        "namespace": NAMESPACE,
        "schemaVersion": schema["schemaVersion"],
        "mappingVersion": schema["mappingVersion"],
        "vocabularyVersion": schema["vocabularyVersion"],
        "fixtureVersion": manifest["fixtureVersion"],
        "schemaSha256": wire["schemaSha256"],
        "fixtureSha256": wire["fixtureSha256"],
        "snapshotRoots": roots,
        "objectTypes": objects,
        "links": links,
    }
    verify_projection(model, snapshots)
    return json.dumps(model, indent=2, ensure_ascii=True) + "\n"
