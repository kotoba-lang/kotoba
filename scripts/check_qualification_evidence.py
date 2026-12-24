"""Hosted check: every path the Q8 report and the Q9 provider pilot give inside
this repository exists.

A path in another repository starts with "../" and is not looked at here;
test/kotoba/backend_qualification_test.cljk opens those when their roots are
set. Evidence that is gone is written as a map with :status :historical and
the :commit it can be read at, and needs no file here.

usage: python3 -I scripts/check_qualification_evidence.py [--self-test]
exit 0 all exist, 1 a path is missing, 2 nothing could be checked
"""
import re
import sys
from pathlib import Path

REPORTS = ("qualification/q8-report.edn", "qualification/q9-provider-pilot.edn")
SIBLINGS = ("../kotoba-lang/", "../amu/")


def problems(text, exists):
    """(number of local paths, problems) of the report TEXT."""
    text = re.sub(r"(?m)^\s*;.*$", "", text)
    text = re.sub(r"\{:status :historical\b[^{}]*\}", "", text)
    paths = [s for s in re.findall(r'"([^"\n]*)"', text)
             if re.fullmatch(r"(?:\.\./)?[\w.-]+(?:/[\w.-]+)+\.\w+", s)]
    local = [p for p in paths if not p.startswith("../")]
    bad = [f"{p}: no such file" for p in local if not exists(p)]
    bad += [f"{p}: not a repository the evidence can be in" for p in paths
            if p.startswith("../") and not p.startswith(SIBLINGS)]
    return len(local), bad


def verdict(count, bad):
    return 2 if count == 0 else 1 if bad else 0


def self_test():
    here = {"a/b.edn"}.__contains__
    cases = [
        ('{:e "a/b.edn"}', 0),
        ('{:e "a/moved.edn"}', 1),
        ('{:e ["a/b.edn" "../kototama/x/y.clj"]}', 1),
        ('{:e ["a/b.edn" {:status :historical :file "tools/gone.c"}]}', 0),
        ('{:note "no paths"}', 2),
    ]
    got = [verdict(*problems(text, here)) for text, _ in cases]
    want = [code for _, code in cases]
    print(f"SELF-TEST {got} expected {want}")
    return 0 if got == want else 1


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    root = Path(__file__).resolve().parents[1]
    worst = 0
    for report in REPORTS:
        count, bad = problems((root / report).read_text(), lambda p: (root / p).is_file())
        for line in bad:
            print(f"MISSING {report}: {line}")
        print(f"CHECKED {count} paths of {report}, {len(bad)} problems")
        worst = max(worst, verdict(count, bad))
    sys.exit(worst)
