#!/usr/bin/env python3
"""Rebuild the committed kernel objects with the pinned native Amu and compare the bytes (kotoba-lang/aiueos#149).

os/aiueos/kotoba/*.o are committed and linked into KERNEL.ELF. os/aiueos/kotoba/native-reproduction.json says, for every one
of them, either the source and fuel that reproduce it or why the pinned Amu does not. This gate fails when
  * an object is in neither list or in both, or a list names an object that does not exist;
  * an object listed as reproduced no longer comes out byte-identical (source, object, fuel or compiler moved);
  * an object listed as not reproduced now does: move it, so the list of exceptions can only shrink.
The compiler is the file scripts/native-ci-inputs.json pins for this host, checked by sha256 before it runs.
--self-test runs the same check on damaged copies and requires each to be refused.
"""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile

LIB = Path(__file__).resolve().parents[1]
ROOT = LIB.parents[1]
OBJECTS = LIB / "os/aiueos/kotoba"
LIST = "native-reproduction.json"
COMPILERS = {
    ("Darwin", "arm64"): "seed/bootstrap/aarch64-macos/amu-full-root.macho",
    ("Linux", "aarch64"): "seed/bootstrap/aarch64-linux-static-root.elf",
    ("Linux", "x86_64"): "bin/amu-linux-x86_64",
}
MAX_SECONDS = 120


def pinned_compiler(amu):
    host = (platform.system(), platform.machine())
    if host not in COMPILERS:
        raise SystemExit("COULD-NOT-RUN: no pinned Amu compiler for %s %s" % host)
    name = COMPILERS[host]
    want = json.loads((ROOT / "scripts/native-ci-inputs.json").read_text())["amu"]["files"][name]["sha256"]
    path = amu / name
    if not path.is_file():
        raise SystemExit("COULD-NOT-RUN: %s is missing; run scripts/fetch-native-amu.sh" % path)
    got = hashlib.sha256(path.read_bytes()).hexdigest()
    if got != want:
        raise SystemExit("COULD-NOT-RUN: %s is %s, the pin is %s" % (path, got, want))
    return path


def compile_object(compiler, target, source, fuel):
    """The object bytes, or None and the compiler's message."""
    with tempfile.TemporaryDirectory(prefix="aiueos-object-") as tmp:
        work = Path(tmp)
        (work / source.name).write_bytes(source.read_bytes())
        env = {"PATH": "/usr/bin:/bin"}
        if platform.system() == "Linux":
            env.update(KEXE_ALLOW="35,37,38", KEXE_CAP_RESOURCES_35=tmp)
        run = subprocess.run(
            ["/bin/sh", "-c", 'exec 3<.; exec "$@"', "amu", str(compiler), "compile", source.name,
             "--target", target, "--output", "out.o", "--fuel", str(fuel)],
            cwd=tmp, env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=MAX_SECONDS)
        out = work / "out.o"
        if run.returncode or not out.is_file():
            return None, (run.stdout + run.stderr).decode(errors="replace").strip()[:200]
        return out.read_bytes(), ""


def check(objects, compiler, only=None):
    """Every reason this directory is refused; empty when it passes."""
    spec = json.loads((objects / LIST).read_text())
    done, not_done = spec["reproduced"], spec["notReproduced"]
    present = {p.name for p in objects.glob("*.o")}
    errors = ["%s: in both lists" % n for n in sorted(set(done) & set(not_done))]
    errors += ["%s: committed but in neither list" % n for n in sorted(present - set(done) - set(not_done))]
    errors += ["%s: listed but not committed" % n for n in sorted((set(done) | set(not_done)) - present)]
    errors += ["%s: no reason given" % n for n in sorted(not_done) if not not_done[n].strip()]
    if errors:
        return errors
    fuels = sorted({row["fuel"] for row in done.values()})

    def one(name):
        committed = (objects / name).read_bytes()
        if name in done:
            row = done[name]
            built, message = compile_object(compiler, spec["target"], objects / row["source"], row["fuel"])
            if built is None:
                return "%s: the pinned Amu refuses %s: %s" % (name, row["source"], message)
            return None if built == committed else "%s: %s compiles to other bytes than the committed object" % (name, row["source"])
        stem = name[:-2] + ".kotoba"
        names = (objects / stem, objects / "aiueos" / stem, objects / "aiueos" / stem.replace("-", "_"))
        source = next((s for s in names if s.is_file()), None)
        for fuel in fuels if source else ():
            built, _ = compile_object(compiler, spec["target"], source, fuel)
            if built is None:
                break
            if built == committed:
                return "%s: reproduces now (fuel %d); move it to \"reproduced\"" % (name, fuel)
        return None

    names = sorted(only or present)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        return [e for e in pool.map(one, names) if e]


def self_test(compiler):
    """Damaged copies, each of which check() must refuse for the stated reason."""
    sample = "kernel-probe.o"

    def edit_list(change):
        def apply(d):
            spec = json.loads((d / LIST).read_text())
            change(spec)
            (d / LIST).write_text(json.dumps(spec))
        return apply

    def flip_object(d):
        raw = bytearray((d / sample).read_bytes())
        raw[-1] ^= 1
        (d / sample).write_bytes(raw)

    def edit_source(d):
        text = (d / "kernel-probe.kotoba").read_text()
        assert text.count("42") >= 1
        (d / "kernel-probe.kotoba").write_text(text.replace("42", "43"))

    def as_exception(spec):
        del spec["reproduced"][sample]
        spec["notReproduced"][sample] = "wrongly listed"

    cases = [
        ("one byte of an object changed", flip_object, "other bytes"),
        ("the source changed, the object did not", edit_source, "other bytes"),
        ("wrong fuel in the list", edit_list(lambda s: s["reproduced"][sample].update(fuel=4096)), "other bytes"),
        ("an object missing from the list", edit_list(lambda s: s["reproduced"].pop(sample)), "neither list"),
        ("a reproducible object listed as an exception", edit_list(as_exception), "reproduces now"),
        ("a listed object that is not committed", lambda d: (d / sample).unlink(), "not committed"),
    ]
    failed = 0
    for title, damage, expected in cases:
        with tempfile.TemporaryDirectory(prefix="aiueos-objects-") as tmp:
            copy = Path(tmp) / "kotoba"
            shutil.copytree(OBJECTS, copy)
            damage(copy)
            errors = check(copy, compiler, only=[sample])
        ok = len(errors) == 1 and errors[0].startswith(sample) and expected in errors[0]
        failed += not ok
        print("%s %s: %s" % ("refused" if ok else "NOT REFUSED", title, errors))
    return failed


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--amu", type=Path, default=ROOT / "_native/amu", help="Amu files at the pin (scripts/fetch-native-amu.sh)")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    compiler = pinned_compiler(args.amu.resolve())
    if args.self_test:
        failed = self_test(compiler)
        print("AIUEOS_KERNEL_OBJECTS_NEGATIVE_%s" % ("FAILED" if failed else "OK"))
        return 1 if failed else 0
    errors = check(OBJECTS, compiler)
    for error in errors:
        print("error:", error)
    spec = json.loads((OBJECTS / LIST).read_text())
    print("reproduced=%d notReproduced=%d" % (len(spec["reproduced"]), len(spec["notReproduced"])))
    print("AIUEOS_KERNEL_OBJECTS_%s" % ("REFUSED" if errors else "REPRODUCE_OK"))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
