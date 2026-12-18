#!/usr/bin/env python3
"""Compile the locked scheduler fixture and observe the existing KX64 runner."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess


PACKAGE = Path(__file__).resolve().parents[1] / "lib/kotoba.scheduler"
MODULE = Path("kotoba/scheduler/markov.kotoba")
FIXTURE = Path("kotoba/scheduler/markov_test.kotoba")
AMU_REVISION = "ce982703375bedc0039b61b1a821407d228ea98a"
COMPILER_SHA256 = "abc61e99c9757e7fd2f749abc7c829474108f1d2757de2ff989ed58bf6232ee2"
CALIBRATION_EXPECTATION = b"(m/probability-bps row 1 3) 6666"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def observe(directory, compiler, runner, module, fixture):
    root = directory / "src"
    source, entry = root / MODULE, root / FIXTURE
    source.parent.mkdir(parents=True)
    source.write_bytes(module)
    entry.write_bytes(fixture)
    sources = {str(source): sha256(module), str(entry): sha256(fixture)}
    lock = directory / "sources.ksl"
    lock_bytes = ("KSL1\n" + f"entry {entry}\nroot {root}\n" +
                  "".join(f"file {digest} {path}\n" for path, digest in sources.items())).encode()
    lock.write_bytes(lock_bytes)
    lock_sha256 = sha256(lock_bytes)
    artifact = directory / "markov.kx64"
    compile_command = [str(compiler), "compile", str(entry), "--target", "x86_64-linux",
                       "--format", "kx64-v1", "--output", str(artifact),
                       "--source-path", str(root), "--source-lock", str(lock),
                       "--source-lock-sha256", lock_sha256]
    compile_env = {"PATH": "/nonexistent", "KEXE_STACK_BYTES": "8388608",
                   "KEXE_CAP_RESOURCES_35": str(directory)}
    compiled = subprocess.run(compile_command, cwd=directory, env=compile_env,
                              capture_output=True, timeout=900)
    (directory / "compile.stdout").write_bytes(compiled.stdout)
    (directory / "compile.stderr").write_bytes(compiled.stderr)
    if compiled.returncode or compiled.stderr:
        raise RuntimeError(f"{directory.name}: compile exit {compiled.returncode}: {compiled.stderr!r}")
    artifact_bytes = artifact.read_bytes()
    header, _, payload = artifact_bytes.partition(b"\n\n")
    match = re.fullmatch(rb"KX64V1 x86_64-linux sysv-ctx-v11 ([0-9]+) 0", header)
    if not match or len(payload) != int(match[1]) or payload[:1] != b"\xe9":
        raise ValueError(f"{directory.name}: invalid x86 KX64 payload")
    image = directory / "markov.bin"
    image.write_bytes(payload)
    run_command = [str(runner), str(image), "0", "0", "x86_64", "-"]
    run_env = {"PATH": "/nonexistent", "KEXE_ALLOW": "-", "KEXE_FUEL": "off",
               "KEXE_STACK_BYTES": "8388608"}
    result = subprocess.run(run_command, cwd=directory, env=run_env, capture_output=True, timeout=300)
    (directory / "run.stdout").write_bytes(result.stdout)
    (directory / "run.stderr").write_bytes(result.stderr)
    return {
        "cwd": str(directory), "sources": sources, "lockSha256": lock_sha256,
        "artifactSha256": sha256(artifact_bytes), "payloadSha256": sha256(payload),
        "compile": {"argv": compile_command, "env": compile_env, "exit": compiled.returncode},
        "run": {"argv": run_command, "env": run_env, "exit": result.returncode,
                "stdout": result.stdout.decode(errors="replace"),
                "stderr": result.stderr.decode(errors="replace")},
    }


def matches(observation, verdict):
    result = observation["run"]
    return result["exit"] == 0 and result["stdout"] == f"{verdict}\n" and not result["stderr"]


def main(args):
    if (platform.system(), platform.machine()) != ("Linux", "x86_64"):
        raise ValueError("requires Linux x86_64")
    compiler, runner = args.compiler.resolve(strict=True), args.runner.resolve(strict=True)
    compiler_sha256 = sha256(compiler.read_bytes())
    if args.amu_revision != AMU_REVISION or compiler_sha256 != COMPILER_SHA256:
        raise ValueError("Amu source revision or compiler digest mismatch")
    module = (PACKAGE / "src" / MODULE).read_bytes()
    fixture = (PACKAGE / "test" / FIXTURE).read_bytes()
    if fixture.count(CALIBRATION_EXPECTATION) != 1:
        raise ValueError("Markov negative calibration anchor changed")
    mutant = fixture.replace(CALIBRATION_EXPECTATION, CALIBRATION_EXPECTATION[:-1] + b"7")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    positive = observe(output / "fixture", compiler, runner, module, fixture)
    negative = observe(output / "calibration", compiler, runner, module, mutant)
    passed = matches(positive, 0) and matches(negative, 1)
    report = {
        "status": "PASS" if passed else "FAIL", "host": [platform.system(), platform.machine()],
        "kotobaRevision": args.kotoba_revision, "checkoutRevision": args.checkout_revision,
        "amuRevision": args.amu_revision, "compilerSha256": compiler_sha256,
        "runnerSha256": sha256(runner.read_bytes()), "fixture": str(FIXTURE),
        "positive": positive, "negativeCalibration": negative,
    }
    (output / "receipt.json").write_text(json.dumps(report, indent=2) + "\n")
    for name, observation in (("fixture", positive), ("negative calibration", negative)):
        result = observation["run"]
        print(f"{name}: exit={result['exit']} stdout={result['stdout']!r}", flush=True)
    if not passed:
        raise SystemExit("Markov fixture or negative calibration failed; see receipt.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("amu-revision", "kotoba-revision", "checkout-revision"):
        parser.add_argument(f"--{name}", required=True)
    for name in ("compiler", "runner", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    main(parser.parse_args())
