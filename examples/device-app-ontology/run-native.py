#!/usr/bin/env python3
"""Stage source and fixture bytes and observe the Kotoba prototype."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
SEED = "seed/bootstrap/aarch64-macos"
PINNED_COMPILER = f"{SEED}/amu-full-root.macho"
PACKAGER = f"{SEED}/kotoba-packager-root.macho"
COMMON = {
    "json/core.kotoba": REPO / "lib/kotoba.json/src/json/core.kotoba",
    "device_app/wire.kotoba": HERE / "wire.kotoba",
}
QUERY = {
    **COMMON,
    **{f"multiformats/{name}.kotoba":
       REPO / f"lib/kotoba.ioMultiformats/src/multiformats/{name}.kotoba"
       for name in ("cid", "sha256")},
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


class NativeRun:
    def __init__(self, amu, out):
        if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
            raise ValueError("this fixture uses the loaderless macOS ARM64 path")
        self.amu = amu
        self.out = out
        self.compiler = amu / PINNED_COMPILER
        self.env = {"PATH": "/nonexistent", "LANG": "C"}
        self.out.mkdir(parents=True, exist_ok=False)
        self.fd = os.open(self.out, os.O_RDONLY | os.O_DIRECTORY)
        if self.fd != 3:
            os.dup2(self.fd, 3)
            os.close(self.fd)
            self.fd = 3

    def run(self, label, command, runner=False, expected=0):
        allow = "37,38" if runner else "35,37,38,39"
        args = [os.fspath(arg) for arg in command]
        p = subprocess.run(args, cwd=self.out, env={**self.env, "KEXE_ALLOW": allow},
                           pass_fds=(self.fd,), capture_output=True, timeout=300)
        (self.out / f"{label}.stdout").write_bytes(p.stdout)
        (self.out / f"{label}.stderr").write_bytes(p.stderr)
        if p.returncode != expected or (expected == 0 and p.stderr):
            raise RuntimeError(f"{label}: exit {p.returncode}\n{p.stderr.decode(errors='replace')}")
        return p

    def compile(self, label, entry, sources, expected=0):
        root = self.out / label
        root.mkdir()
        visible = f"/{label}"
        lock = self.out / f"{label}.ksl"
        lines = ["KSL1", f"entry {visible}/{entry}", f"root {visible}"]
        for name, data in sorted(sources.items()):
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            lines.append(f"file {sha(data)} {visible}/{name}")
        lock.write_text("\n".join(lines) + "\n")
        flags = ["--source-path", visible, "--source-lock", lock.name,
                 "--source-lock-sha256", sha(lock.read_bytes())]
        if expected:
            return self.run(label, [self.compiler, "check", f"{visible}/{entry}", *flags],
                            expected=expected)
        kseed = f"{label}.kseed"
        self.run(label, [self.compiler, "compile", f"{visible}/{entry}", "--target", "aarch64-macos",
                         "--output", kseed, *flags])
        return self.package(label, kseed)

    def package(self, label, kseed):
        image = self.out / f"{label}.native"
        raw = f"{label}.raw"
        extract = self.run(f"{label}-extract", [self.compiler, "extract-native", kseed,
                                               "--symbol", "main", "--output", raw])
        match = re.search(rb":offset (\d+), :length (\d+), :arity 0}", extract.stdout)
        if not match or int(match[2]) != (self.out / raw).stat().st_size:
            raise ValueError("invalid native entry metadata")
        self.run(f"{label}-pack", [self.amu / PACKAGER, image.name, raw,
                                  "fs2-cli-stdio-general", match[1].decode()])
        image.chmod(0o700)
        subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", str(image)],
                       check=True, capture_output=True, timeout=30)
        return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--amu", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    gate = NativeRun(args.amu.resolve(), args.output.resolve())
    try:
        check(gate)
    finally:
        os.close(gate.fd)


def check_orphan_release(gate, image, fixture, initial):
    snapshot = json.loads((fixture / initial["snapshot"]).read_bytes())
    inventory = snapshot["inventories"][0]
    del snapshot["appReleases"][inventory["installations"][0]["releaseCid"]]
    data = json.dumps(snapshot).encode()
    # Give the mutated snapshot a new raw CID so the query reaches the relation check.
    cid_bytes = bytes.fromhex("01551220") + hashlib.sha256(data).digest()
    root = "b" + base64.b32encode(cid_bytes).decode().lower().rstrip("=")
    gate.run("orphan-release", [image, inventory["device"], inventory["scope"], root, data,
                                (fixture / initial["source"]).read_bytes(),
                                '{"error":"invalid-relation"}'], runner=True)
    print("orphan-release PASS", flush=True)


def check(gate):
    generator = gate.compile("generator", "generate_api.kotoba", {
        "generate_api.kotoba": (HERE / "generate-api.kotoba").read_bytes(),
        **{name: path.read_bytes() for name, path in COMMON.items()},
    })
    schema = (HERE / "schema-v0.1.json").read_bytes()
    generated = gate.run("generate", [generator, schema], runner=True).stdout
    (gate.out / "generated-api.kotoba").write_bytes(generated)
    api = generated + (HERE / "query.kotoba").read_bytes()
    dependencies = {name: path.read_bytes() for name, path in QUERY.items()}
    image = gate.compile("query", "device_app/query.kotoba", {
        **dependencies, "device_app/query.kotoba": api + (HERE / "main.kotoba").read_bytes(),
    })
    fixture = HERE / "fixture"
    manifest = json.loads((fixture / "manifest-v0.1.json").read_bytes())
    snapshots = manifest["snapshots"]
    for case in manifest["cases"]:
        snapshot = snapshots[case["snapshot"]]
        basis = snapshots[case.get("basisFrom", case["snapshot"])]
        source = snapshots[case.get("sourceFrom", case["snapshot"])]
        gate.run(case["id"],
                 [image, case["device"], case["scope"], basis["dataRootCid"],
                  (fixture / snapshot["snapshot"]).read_bytes(),
                  (fixture / source["source"]).read_bytes(), json.dumps(case["expected"])],
                 runner=True)
        print(case["id"], "PASS", flush=True)
    check_orphan_release(gate, image, fixture, snapshots["initial"])
    refusal = gate.compile("wrong-type", "device_app/query.kotoba", {
        **dependencies, "device_app/query.kotoba": api + (HERE / "wrong-type.kotoba").read_bytes(),
    }, expected=1)
    if b"E2104 type mismatch in 'installed-apps'" not in refusal.stderr:
        raise RuntimeError("wrong-type failed outside the generated call")
    print("wrong-type", refusal.stderr.decode().strip(), flush=True)
    print(f"compiler-sha256 {sha(gate.compiler.read_bytes())}")
    print(f"generated-api-sha256 {sha(generated)}")
    print(f"PASS_NATIVE_DEVICE_APP_ONTOLOGY ({len(manifest['cases'])} shared cases and one orphan-release control)")


if __name__ == "__main__":
    main()
