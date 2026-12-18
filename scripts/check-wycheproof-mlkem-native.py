#!/usr/bin/env python3
"""Run the Wycheproof ML-KEM-768 vectors through the native ML-KEM module, with mutants
(AWAI-117).

The vectors are vendored from C2SP/wycheproof at the commit in WYCHEPROOF, into
lib/gov.nist.mlKem/test/wycheproof/, and each file's sha256 is checked before use. The
files are read as JSON data; nothing in them is executed. Every test case runs natively:

* mlkem_768_test (201 cases): for a valid case, keygen(seed[0:32], seed[32:64]) gives the
  expected ek, and decaps(dk, c) gives K. This includes the MalleableCiphertext and Strcmp
  cases, which must take the implicit-rejection path. For an invalid case (a seed that
  is not 64 bytes, or a ciphertext that is not 1088 bytes), keygen or decaps must refuse
  with an empty result.
* mlkem_768_encaps_test (265 cases): for a valid case, encaps(ek, m) gives K || c. For an
  invalid case (an ek of the wrong length, or a ModulusOverflow key that fails the
  FIPS 203 section 7.2 check), encaps must refuse with an empty result.

One image holds only a few ML-KEM operations before its heap runs out, so each suite is
cut into chunks; each chunk is its own entry module whose main returns the number of
passing cases, and a pass is every case of the chunk. Each ML-KEM mutant of
check-pq-native.py must fail at least one chunk; chunks run in order, stop at the first
failure, and the evidence records which chunk caught it. Runs where
check-acvp-mlkem-native.py runs: Linux arm64 (the payload packed into the runner from
--runner-source) and Apple Silicon (Mac root and packager). Linux x86_64 (KX64 payloads
under --runner, as in check-pq-native.py) also works, so the suite can run on the Awai
execution plane (gad).
"""
import argparse
import concurrent.futures
import hashlib
import importlib.util
import json
import os
import platform
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location('acvp_mlkem', ROOT / 'scripts/check-acvp-mlkem-native.py')
acvp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(acvp)
pq, wp = acvp.pq, acvp.wp

VECTOR_DIR = 'lib/gov.nist.mlKem/test/wycheproof'
WYCHEPROOF = dict(repository='https://github.com/C2SP/wycheproof',
                  commit='cb2308fa39a7451e03405ef4796d62dc9924d82d', license='Apache-2.0',
                  readme=f'{VECTOR_DIR}/README.md', files={
    f'{VECTOR_DIR}/mlkem_768_test.json': 'c59c067ae794c343df575dd90f6f7458f51881b11a22d6e9d8677c8d9ee21e90',
    f'{VECTOR_DIR}/mlkem_768_encaps_test.json': '9d4381f94c40853bba430245b94968b7390d9175aacd9f1ae4e250a71c78b713',
})
# keygen + decaps is two ML-KEM operations per case; encaps is one.
SUITES = {
    'decaps': dict(file=f'{VECTOR_DIR}/mlkem_768_test.json', cases=201, chunk=3),
    'encaps': dict(file=f'{VECTOR_DIR}/mlkem_768_encaps_test.json', cases=265, chunk=5),
}


def load(spec):
    data = (ROOT / spec['file']).read_bytes()
    assert hashlib.sha256(data).hexdigest() == WYCHEPROOF['files'][spec['file']], ('vector file changed', spec['file'])
    doc = json.loads(data)
    assert doc['algorithm'] == 'ML-KEM', spec['file']
    assert all(g['parameterSet'] == 'ML-KEM-768' for g in doc['testGroups']), spec['file']
    cases = [t for g in doc['testGroups'] for t in g['tests']]
    assert len(cases) == spec['cases'] == doc['numberOfTests'], (spec['file'], len(cases))
    assert len({t['tcId'] for t in cases}) == len(cases), (spec['file'], 'repeated tc id')
    assert {t['result'] for t in cases} <= {'valid', 'invalid'}, spec['file']
    return cases


def case_expr(name, t):
    b = wp.bytes_literal
    valid = t['result'] == 'valid'
    if name == 'decaps':
        seed = t['seed']
        d, z = b(seed[:64]), b(seed[64:])
        if not valid and 'ek' not in t:
            # A seed that is not 64 bytes: keygen must refuse.
            assert len(seed) != 128, t['tcId']
            return f'(if (= (vector-count (m/keygen {d} {z})) 0) 1 0)'
        assert len(seed) == 128 and len(t['ek']) == 2 * 1184, t['tcId']
        kp = f'(m/keygen {d} {z})'
        dk = f'(slice-from {kp} 1184)'
        ek_ok = f'(same? (slice-to {kp} 1184) {b(t["ek"])})'
        if valid:
            return f'(if (and {ek_ok} (same? (m/decaps {dk} {b(t["c"])}) {b(t["K"])})) 1 0)'
        assert len(t['c']) != 2 * 1088, t['tcId']
        return f'(if (and {ek_ok} (= (vector-count (m/decaps {dk} {b(t["c"])})) 0)) 1 0)'
    if valid:
        return f'(if (same? (m/encaps {b(t["ek"])} {b(t["m"])}) {b(t["K"] + t["c"])}) 1 0)'
    return f'(if (= (vector-count (m/encaps {b(t["ek"])} {b(t["m"])})) 0) 1 0)'


HELPERS = wp.HELPERS + '''(defn- slice-to [x :vector-i64 n :i64] :vector-i64
  (if (< (vector-count x) n) (vector-i64)
    (let [out (vector-alloc n)] (loop [i 0] (if (= i n) out (let [y (vector-assoc! out i (vector-at x i))] (recur (+ i 1))))))))
(defn- slice-from [x :vector-i64 n :i64] :vector-i64
  (if (< (vector-count x) n) (vector-i64)
    (let [m (- (vector-count x) n) out (vector-alloc m)]
      (loop [i 0] (if (= i m) out (let [y (vector-assoc! out i (vector-at x (+ n i)))] (recur (+ i 1))))))))
'''


def chunks(name, spec):
    cases = load(spec)
    out = []
    for i in range(0, len(cases), spec['chunk']):
        part = cases[i:i + spec['chunk']]
        tag = f'{name}-{i // spec["chunk"]:02d}'
        body = '\n     '.join(case_expr(name, t) for t in part)
        source = (f';; Wycheproof ML-KEM-768 {name} tcId {part[0]["tcId"]}..{part[-1]["tcId"]}, generated by '
                  f'scripts/check-wycheproof-mlkem-native.py\n'
                  f'(ns wpk.{tag} (:require [mlkem.core :as m]) (:export [main]))\n'
                  f'{HELPERS}(defn main [] :i64\n  (+ 0\n     {body}))\n')
        out.append(dict(entry=f'wpk/{tag.replace("-", "_")}.kotoba', source=source.encode(), cases=len(part),
                        tcIds=[part[0]['tcId'], part[-1]['tcId']],
                        invalid=sum(1 for t in part if t['result'] == 'invalid')))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', type=Path, required=True)
    parser.add_argument('--compiler-sha256', required=True)
    parser.add_argument('--runner-source', type=Path, help='Linux arm64: the runner source to pack into')
    parser.add_argument('--runner', type=Path, help='Linux x86_64: the native KX64 runner')
    parser.add_argument('--packager', type=Path, help='macOS: the Mac packager')
    parser.add_argument('--packager-sha256')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--jobs', type=int, default=os.cpu_count() or 2)
    args = parser.parse_args()
    arm = platform.system() == 'Linux' and platform.machine() in ('aarch64', 'arm64')
    gate = pq.LinuxArm(args) if arm else pq.NativeGate(args)
    work = {name: chunks(name, spec) for name, spec in SUITES.items()}

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        jobs = [pool.submit(acvp.run_chunk, gate, f'wp-{name}-{i:02d}', c)
                for name, cs in work.items() for i, c in enumerate(cs)]
        for job in jobs:
            job.result()

        def mutant(label, change):
            for name, cs in work.items():
                for i, c in enumerate(cs):
                    try:
                        acvp.run_chunk(gate, f'wp-{label}-{name}-{i:02d}', c, change)
                    except AssertionError:
                        return f'{name}-{i:02d}'
            return None
        detected = {label: pool.submit(mutant, label, change) for label, change in acvp.MUTANTS.items()}
        detected = {label: job.result() for label, job in detected.items()}
    for label, at in detected.items():
        assert at is not None, (label, 'mutant passed every chunk')
    gate.finish('PASS_WYCHEPROOF_MLKEM_NATIVE', wycheproof=WYCHEPROOF, suites={
        name: dict(cases=sum(c['cases'] for c in cs), invalid=sum(c['invalid'] for c in cs),
                   chunks=[dict(tcIds=c['tcIds'], cases=c['cases']) for c in cs])
        for name, cs in work.items()}, mutants={label: dict(detectedInChunk=at) for label, at in detected.items()})


if __name__ == '__main__':
    main()
