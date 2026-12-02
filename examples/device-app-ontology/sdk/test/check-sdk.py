#!/usr/bin/env python3
"""Compile/import the SDKs and compare each typed result with the shared fixtures."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
SDK = HERE.parent
FIXTURE = SDK.parent / "fixture"


def run(args, *, env=None, expected=0):
    result = subprocess.run(args, capture_output=True, env=env, timeout=120)
    if result.returncode != expected:
        raise RuntimeError(f"{Path(args[0]).name} exit {result.returncode}: {result.stderr.decode('utf-8', 'replace')}")
    if expected == 0 and result.stderr:
        raise RuntimeError(f"{Path(args[0]).name} produced unexpected stderr")
    return result


def java(output):
    library, example = output / "classes", output / "example"
    archive = output / "kotoba-device-app-sdk-0.1.0.jar"
    source = SDK / "generated/java/org/kotoba/deviceapp/v01/DeviceAppClient.java"
    run(["javac", "--release", "17", "-d", library, source])
    run(["jar", "--create", "--file", archive, "-C", library, "."])
    run(["javac", "--release", "17", "-cp", archive, "-d", example, HERE / "Example.java"])
    refuse = run(["javac", "--release", "17", "-XDrawDiagnostics", "-cp", archive,
                  "-d", example, HERE / "WrongType.java"], expected=1)
    if not all(token in refuse.stderr for token in (b"ScopeId", b"DeviceId", b"compiler.err.")):
        raise AssertionError("expected javac to reject swapped nominal arguments")
    print("java wrong-type PASS (javac)", flush=True)
    return ["java", "-cp", os.pathsep.join(map(str, [archive, example])), "Example"], None


def python_binding():
    return [sys.executable, HERE / "example.py"], {
        **os.environ, "PYTHONPATH": str(SDK / "generated/python"), "PYTHONDONTWRITEBYTECODE": "1",
    }


def typescript(output):
    compiler = SDK / "node_modules/.bin/tsc"
    run([compiler, "-p", SDK / "tsconfig.json", "--outDir", output])
    return ["node", output / "test/example.js"], None


def field(value, path):
    for key in path.split("."):
        value = value[key]
    return value


def java_expected(expected, wire):
    if "error" in expected:
        return f"error\t{expected['error']}\n".encode()
    rows = ["\t".join(["row", *(field(app, key).encode().hex() for key in wire["row"])])
            for app in expected["ok"]]
    return ("\n".join(["ok", *rows]) + "\n").encode()


def check_language(language, executable, output, manifest, wire):
    output.mkdir()
    if language == "java":
        launcher, env = java(output)
    elif language == "python":
        launcher, env = python_binding()
    else:
        launcher, env = typescript(output)

    snapshots = manifest["snapshots"]
    for case in manifest["cases"]:
        snapshot = snapshots[case["snapshot"]]
        basis = snapshots[case.get("basisFrom", case["snapshot"])]
        source = snapshots[case.get("sourceFrom", case["snapshot"])]
        args = [executable, case["device"], case["scope"], basis["dataRootCid"],
                FIXTURE / snapshot["snapshot"], FIXTURE / source["source"]]
        response = run([*launcher, *args], env=env).stdout
        matched = (response == java_expected(case["expected"], wire) if language == "java"
                   else json.loads(response) == case["expected"])
        if not matched:
            raise AssertionError(f"{language} did not match {case['id']}")
        print(language, case["id"], "PASS", flush=True)

    if language != "java":
        wrong = run([*launcher, output / "missing-native", "--wrong-type", *args[2:]], env=env)
        if wrong.stdout != f"PASS_{language.upper()}_WRONG_TYPE\n".encode():
            raise AssertionError(f"{language} accepted swapped nominal arguments")
        print(language, "wrong-type PASS", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    languages = ["java", "python", "typescript"]
    parser.add_argument("--language", choices=languages)
    args = parser.parse_args()
    run([sys.executable, SDK / "generate.py", "--check"])
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    executable = args.native.resolve(strict=True)
    wire = json.loads((SDK / "wire-v0.1.json").read_bytes())
    data = (FIXTURE / "manifest-v0.1.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != wire["fixtureSha256"]:
        raise ValueError("unexpected shared manifest hash")
    manifest = json.loads(data)
    bad_version = run([executable, "--wire", "unsupported", "", "", "", "", ""],
                      env={"PATH": "/nonexistent", "KEXE_ALLOW": "37,38"}, expected=2)
    if bad_version.stdout or bad_version.stderr:
        raise AssertionError("unsupported wire version produced a result")
    for language in [args.language] if args.language else languages:
        check_language(language, executable, output / language, manifest, wire)
    print("PASS_DEVICE_APP_SDK")


if __name__ == "__main__":
    main()
