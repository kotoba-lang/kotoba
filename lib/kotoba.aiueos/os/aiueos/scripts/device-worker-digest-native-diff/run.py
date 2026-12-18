#!/usr/bin/env python3
"""Differential verification for device-worker-digest (old kotoba-compiler/1 vs Amu native object)."""
import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

SYMBOL = "kotoba_aiueos_device_worker_digest"
SOURCE_NAME = "device-worker-digest.kotoba"
FUEL = "250000000"
MUTANT = ("(bit-and (quot v 256) 255)", "(bit-and (quot v 512) 255)")


def run_once(here: Path, out: Path, compiler: Path, mutate: bool) -> str:
    aiueos = here.parent.parent
    out.mkdir(parents=True, exist_ok=True)
    src = (aiueos / "kotoba" / SOURCE_NAME).read_text(encoding="utf-8")
    if mutate:
        assert MUTANT[0] in src, "mutant target not found"
        src = src.replace(MUTANT[0], MUTANT[1], 1)
    src = src.replace(SYMBOL, f"{SYMBOL}_native")
    (out / "native.kotoba").write_text(src, encoding="utf-8")
    native_o = out / "native.o"
    if native_o.exists():
        native_o.unlink()
    fd = os.open(str(out), os.O_RDONLY)
    try:
        subprocess.run(
            [str(compiler), "compile", "native.kotoba", "--target", "x86_64-aiueos-kernel-v1",
             "--output", "native.o", "--fuel", FUEL],
            cwd=str(out), stdin=subprocess.DEVNULL, pass_fds=(fd,),
            preexec_fn=lambda: os.dup2(fd, 3) if fd != 3 else None,
            check=True, stdout=subprocess.DEVNULL,
        )
    finally:
        os.close(fd)
    cf = ["-target", "x86_64-freestanding-none", "-std=c11", "-O2", "-ffreestanding",
          "-fno-stack-protector", "-mno-red-zone", "-fno-pic", "-Wall", "-Werror"]
    subprocess.run(["zig", "cc", *cf, "-mgeneral-regs-only", f"-I{here.parent / 'ud-guard'}",
                    "-c", "-o", str(out / "driver.o"), str(here / "driver.c")], check=True)
    subprocess.run(["zig", "cc", "-target", "x86_64-freestanding-none",
                    "-c", "-o", str(out / "entry.o"), str(here / "entry.S")], check=True)
    subprocess.run(["zig", "cc", "-target", "x86_64-freestanding-none",
                    "-c", "-o", str(out / "guard.o"), str(here.parent / "ud-guard" / "guard.S")], check=True)
    subprocess.run(["zig", "ld.lld", "-nostdlib", "-static", "-T", str(here / "link.ld"),
                    "--oformat", "binary", "-o", str(out / "img.bin"),
                    str(out / "entry.o"), str(out / "driver.o"), str(out / "guard.o"),
                    str(here / "old.o"), str(native_o)], check=True)
    serial = out / "serial.txt"
    if serial.exists():
        serial.unlink()
    subprocess.run(
        ["qemu-system-x86_64", "-kernel", str(out / "img.bin"), "-display", "none",
         "-no-reboot", "-m", "64", "-cpu", "qemu64",
         "-debugcon", f"file:{serial}", "-device", "isa-debug-exit,iobase=0xf4,iosize=4"],
        timeout=600, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
    )
    return serial.read_text(encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("outdir", type=Path)
    ap.add_argument("compiler", type=Path)
    ap.add_argument("--mutant", action="store_true")
    args = ap.parse_args()
    here = Path(__file__).resolve().parent
    log = run_once(here, args.outdir.resolve(), args.compiler.resolve(), args.mutant)
    if "DONE" not in log:
        sys.stderr.write(f"missing DONE in serial log:\n{log}\n")
        return 1
    m = re.search(r"CASES ([0-9a-f]+) NONZERO ([0-9a-f]+) DIFFS ([0-9a-f]+) TRAPS ([0-9a-f]+)", log)
    ml = re.search(r"LEN-REFUSED ([0-9a-f]+)", log)
    if not m or not ml:
        sys.stderr.write(f"missing summary:\n{log}\n")
        return 1
    cases, nz, diffs, traps = (int(x, 16) for x in m.groups())
    len_ref = int(ml.group(1), 16)
    print(f"{'MUTANT ' if args.mutant else ''}CASES={cases} NONZERO={nz} DIFFS={diffs} TRAPS={traps} LEN_REFUSED={len_ref}")
    if args.mutant:
        if diffs == 0:
            sys.stderr.write("error: mutant produced 0 diffs!\n")
            return 1
        print(f"AIUEOS_DEVICE_WORKER_DIGEST_MUTANT_OK diffs={diffs}")
        return 0
    if diffs != 0 or len_ref != 6:
        sys.stderr.write(f"error: diffs={diffs} len_ref={len_ref}:\n{log}\n")
        return 1
    print("AIUEOS_DEVICE_WORKER_DIGEST_NATIVE_DIFF_OK diffs=0 len_refused=6")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
