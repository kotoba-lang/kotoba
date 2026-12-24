#!/usr/bin/env python3
"""Capability packages use the libraries of this repository, not deleted Git repositories.

text, io, bytes and test once lived in repositories of their own. Those are gone,
so a Git pin to one of them stops every class path that contains a capability
(AWAI-3845). A library that exists as lib/kotoba.<name> is named by :local/root.
"""

import argparse
from pathlib import Path
import re
import sys

CAPABILITIES = "lib/kotoba.kotobaCoreContracts/capabilities"
# `io.github.kotoba-lang/text {…}` and, inside `#:io.github.kotoba-lang{…}`, `text {…}`.
DEPENDENCY = re.compile(r"(?:io\.github\.kotoba-lang/)?([a-z][a-z0-9-]*) +(#:git\{[^}]*\}|\{:git/[^}]*\}"
                        r"|#:local\{[^}]*\}|\{:local/root[^}]*\})")
ROOT = re.compile(r':(?:local/)?root "([^"]+)"')


def audit(root: Path) -> tuple[int, list[str]]:
    files = sorted((root / CAPABILITIES).glob("*/*.edn"))
    files = [f for f in files if f.name in ("deps.edn", "nbb.edn")]
    problems = []
    for file in files:
        for name, source in DEPENDENCY.findall(file.read_text()):
            where = f"{file.relative_to(root)}: {name}"
            local = ROOT.search(source)
            if local and not (file.parent / local[1]).is_dir():
                problems.append(f"{where}: no folder {local[1]}")
            if not local and (root / "lib" / f"kotoba.{name}").is_dir():
                problems.append(f"{where}: Git pin, but lib/kotoba.{name} is in this repository")
    if not files:
        problems.append(f"no capability packages under {CAPABILITIES}")
    return len(files), problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    count, problems = audit(parser.parse_args().root.resolve())
    print("\n".join(problems) or f"PASS: {count} files")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
