# Tests of the bundled libraries on kbb (measured 2026-12-25, KOTOBA-360)

**486 of the 879 measured libraries passed every test they have.** Each library
ran in its own process. A pass means that the tests that exist passed on kbb; it
does not show that a library is correct or complete.

| Outcome | Libraries | Meaning |
|---|---|---|
| `pass` | 486 | every test namespace loaded and passed |
| `fail` | 177 | at least one test failed or raised an error |
| `load-failure` | 160 | no test namespace could be loaded |
| `crash` | 42 | the process ended without a result |
| `timeout` | 12 | no result within the time limit |
| `no-classpath` | 2 | kbb could not read the library's declaration |

Together, 2,883 of 3,839 test namespaces loaded, with 23,649 tests run. One line per
library is in [`result.tsv`](result.tsv).

## How to run it

```
node scripts/measure-library-tests.mts --out result.json            # all libraries
node scripts/measure-library-tests.mts kotoba.text kotoba.json      # some
```

The same rules apply to every library:

- **Classpath:** `src`, `test` and `resources` of the library, plus what
  `kbb -Spath -A:test` gives for its `deps.edn`.
- **Working directory:** the repository root. A library that does not pass there
  runs once more from its own folder, because some suites open files relative to
  it. The `cwd` column says which run was kept.
- **Tests:** every namespace in `test/**/*_test.cljk` and `*_test.cljc`, each
  loaded on its own, so one that does not load does not hide the others.

## Why libraries do not pass

- 112 libraries use a name that kbb does not have, most often `file-seq` (25
  libraries), then `shutdown-agents`, `ProcessBuilder` and other JVM names. These
  suites were written for the JVM.
- Some need a namespace that no declared dependency supplies, such as
  `kotoba.compiler.ir`, `cheshire.core` or `re-frame.core`.
- The crashes were not examined one by one. Some of them are memory: the sandbox
  allowed 1.5 GB, and at least two processes reported a full heap.

## Conditions and limits

- Engine: SCI on Node v24.24.0, Linux x86-64, in four containers without network
  access on 2026-12-24 23:00 UTC. Overlapping runs gave the same outcomes; where a
  library ran twice, the better result is kept.
- Source: the branch of kotoba-lang/kotoba#1477 while it was being written (commit
  `baac5a35f` plus uncommitted edits to declarations and records). The merged
  version differs from it in 30 files, so a run on `main` can differ in detail.
- 879 of the 998 folders in `lib/` have tests that this method finds.
- The JVM and Babashka were not measured. This is an oracle measurement and not a
  gate, and it says nothing about the native `.kotoba` route.
