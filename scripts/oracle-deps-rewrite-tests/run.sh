#!/bin/bash
# run.sh — fixture tests for ../oracle-deps-rewrite.py (Dev review item 3).
# Fails non-zero on the first mismatch. No network; uses tests/fake-kotoba
# as the monorepo (--kotoba-repo accepts a plain dir tree).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../oracle-deps-rewrite.py"
KOTO="$HERE/fake-kotoba"
SHA='ee75001ee44a9b793602d1549e5e977c4562a5fe'
TMP="$(mktemp -d "${TMPDIR:-/tmp}/odr-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

run_case() { # <case> [extra args...]
  local case="$1"; shift
  cp "$HERE/cases/$case/deps.edn" "$TMP/$case.edn"
  python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$@" "$TMP/$case.edn" \
    > "$TMP/$case.stdout" 2> "$TMP/$case.stderr"
  echo "$?"
}

expect_ok() { # <case> [extra args...]
  local case="$1"; shift
  local code
  code=$(run_case "$case" "$@")
  [ "$code" = 0 ] || { echo "--- stdout:"; cat "$TMP/$case.stdout"; echo "--- stderr:"; cat "$TMP/$case.stderr"; fail "$case: exit $code, want 0"; }
  diff -u "$HERE/cases/$case/expected.edn" "$TMP/$case.edn" \
    || fail "$case: output differs from expected.edn"
  echo "ok: $case (rewrote, matches expected)"
}

# 1-5, 9: rewrite cases with frozen expected outputs
expect_ok 01-direct
expect_ok 02-bare-sha
expect_ok 03-replace-alias
expect_ok 04-amu-extra
expect_ok 05-existing-override
expect_ok 09-local-root --rewrite-local-roots pprint

# 6: idempotent re-run exits 2 and changes nothing
cp "$HERE/cases/01-direct/expected.edn" "$TMP/06.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/06.edn" \
  > "$TMP/06.stdout" 2>&1
[ "$?" = 2 ] || fail "06-idempotent: exit $?, want 2"
diff -q "$HERE/cases/01-direct/expected.edn" "$TMP/06.edn" > /dev/null \
  || fail "06-idempotent: file changed on re-run"
echo "ok: 06-idempotent (exit 2, unchanged)"

# 7: malformed EDN errors without writing
cp "$HERE/cases/07-malformed/deps.edn" "$TMP/07.edn"
md5_before=$(md5 -q "$TMP/07.edn" 2>/dev/null || md5sum "$TMP/07.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/07.edn" \
  > "$TMP/07.stdout" 2>&1
code=$?
[ "$code" != 0 ] || fail "07-malformed: exit 0, want non-zero"
md5_after=$(md5 -q "$TMP/07.edn" 2>/dev/null || md5sum "$TMP/07.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "07-malformed: file was modified"
echo "ok: 07-malformed (exit $code, untouched)"

# 10: unknown artifact (no catalog path) errors loudly without writing
cp "$HERE/cases/10-unknown-artifact/deps.edn" "$TMP/10.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/10.edn" \
  > "$TMP/10.stdout" 2>&1
[ "$?" != 0 ] || fail "10-unknown-artifact: exit 0, want non-zero"
grep -q "no monorepo path" "$TMP/10.stdout" || fail "10-unknown-artifact: no loud error"
diff -q "$HERE/cases/10-unknown-artifact/deps.edn" "$TMP/10.edn" > /dev/null \
  || fail "10-unknown-artifact: file was modified"
echo "ok: 10-unknown-artifact (loud error, untouched)"

# 11-extra-upgrade (extern-sha upgrade applies cleanly)
cp "$HERE/cases/11-extra-upgrade/deps.edn" "$TMP/11.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/11.edn" \
  > "$TMP/11.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/11.stdout"; fail "11-extra-upgrade: want exit 0"; }
diff -q "$HERE/cases/11-extra-upgrade/expected.edn" "$TMP/11.edn" > /dev/null \
  || fail "11-extra-upgrade: output differs from expected.edn"
echo "ok: 11-extra-upgrade (extern upgrade applied)"

# 12-extra-drift (extern case changed -> loud error, untouched)
cp "$HERE/cases/12-extra-drift/deps.edn" "$TMP/12.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$HERE/fake-kotoba-drift" "$TMP/12.edn" \
  > "$TMP/12.stdout" 2>&1
[ "$?" != 0 ] || fail "12-extra-drift: exit 0, want non-zero"
grep -q "extern osaho pin changed" "$TMP/12.stdout" || fail "12-extra-drift: no loud error"
diff -q "$HERE/cases/12-extra-drift/deps.edn" "$TMP/12.edn" > /dev/null \
  || fail "12-extra-drift: file was modified"
echo "ok: 12-extra-drift (loud error, untouched)"

# 8: --check mode (dirty -> 1, clean -> 0, never writes)
python3 "$SCRIPT" --check "$HERE/cases/02-bare-sha/deps.edn" > "$TMP/chk1" 2>&1
[ "$?" = 1 ] || fail "08-check dirty: want exit 1"
python3 "$SCRIPT" --check "$HERE/cases/01-direct/expected.edn" > "$TMP/chk2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/chk2"; fail "08-check clean: want exit 0"; }
echo "ok: 08-check (dirty 1, clean 0)"

# 13: --check flags a dead URL whose value starts on the next line
python3 "$SCRIPT" --check "$HERE/cases/13-check-multiline/deps.edn" > "$TMP/13.stdout" 2>&1
[ "$?" = 1 ] || fail "13-check-multiline: want exit 1"
grep -q "dead repo URL" "$TMP/13.stdout" || fail "13-check-multiline: no dead-URL report"
echo "ok: 13-check-multiline (exit 1)"

# 14: --check ignores dead URLs that appear only in ;-comments
python3 "$SCRIPT" --check "$HERE/cases/14-check-comment-url/deps.edn" > "$TMP/14.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/14.stdout"; fail "14-check-comment-url: want exit 0"; }
echo "ok: 14-check-comment-url (exit 0)"

# 15: comment-only :deps pins are left byte-identical by default mode
cp "$HERE/cases/15-comment-only-deps/deps.edn" "$TMP/15.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/15.edn" \
  > "$TMP/15.stdout" 2>&1
[ "$?" = 2 ] || { cat "$TMP/15.stdout"; fail "15-comment-only-deps: want exit 2"; }
cmp -s "$HERE/cases/15-comment-only-deps/deps.edn" "$TMP/15.edn" \
  || fail "15-comment-only-deps: file was modified"
echo "ok: 15-comment-only-deps (exit 2, byte-identical)"

# 16: comment-only :override-deps pin for a wanted lib is added as an
# effective entry; ;-comment lines stay byte-identical
cp "$HERE/cases/16-override-comment/deps.edn" "$TMP/16.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/16.edn" \
  > "$TMP/16.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/16.stdout"; fail "16-override-comment: want exit 0"; }
diff -u "$HERE/cases/16-override-comment/expected.edn" "$TMP/16.edn" \
  || fail "16-override-comment: output differs from expected.edn"
grep ';' "$HERE/cases/16-override-comment/deps.edn" > "$TMP/16.want-comments"
grep ';' "$TMP/16.edn" > "$TMP/16.got-comments"
diff -q "$TMP/16.want-comments" "$TMP/16.got-comments" > /dev/null \
  || fail "16-override-comment: ;-comment lines not preserved"
echo "ok: 16-override-comment (rewrote, comments byte-identical)"

# 17: --check flags an effective :git/sha whose :git/url lives only in a ;-comment
python3 "$SCRIPT" --check "$HERE/cases/17-check-comment-sha/deps.edn" > "$TMP/17.stdout" 2>&1
[ "$?" = 1 ] || fail "17-check-comment-sha: want exit 1"
grep -q "bare git sha" "$TMP/17.stdout" || fail "17-check-comment-sha: no bare-sha report"
echo "ok: 17-check-comment-sha (exit 1)"

# 18: EDN commas are whitespace (:deps, / lib,, / :git/url, / :git/sha, / :sha, /
# comma+newline). --check 1 -> rewrite 0 (valid EDN) -> re-run 2 -> --check 0.
# Commas inside strings and ;-comments stay byte-identical.
python3 "$SCRIPT" --check "$HERE/cases/18-comma-gaps/deps.edn" > "$TMP/18c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/18c1"; fail "18-comma-gaps check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/18c1" || fail "18-comma-gaps: no dead-URL report"
grep -q "bare git sha" "$TMP/18c1" || fail "18-comma-gaps: no bare-sha report"
cp "$HERE/cases/18-comma-gaps/deps.edn" "$TMP/18.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/18.edn" \
  > "$TMP/18.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/18.stdout"; fail "18-comma-gaps: want exit 0"; }
diff -u "$HERE/cases/18-comma-gaps/expected.edn" "$TMP/18.edn" \
  || fail "18-comma-gaps: output differs from expected.edn"
grep -F '1.12.0, still one version' "$TMP/18.edn" > /dev/null \
  || fail "18-comma-gaps: comma inside string was changed"
grep -F ':git/url, "https://github.com/kotoba-lang/evil"' "$TMP/18.edn" > /dev/null \
  || fail "18-comma-gaps: ;-comment was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/18.edn" \
  > "$TMP/18b.stdout" 2>&1
[ "$?" = 2 ] || fail "18-comma-gaps re-run: want exit 2"
diff -q "$HERE/cases/18-comma-gaps/expected.edn" "$TMP/18.edn" > /dev/null \
  || fail "18-comma-gaps re-run: file changed"
python3 "$SCRIPT" --check "$TMP/18.edn" > "$TMP/18c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/18c2"; fail "18-comma-gaps check clean: want exit 0"; }
echo "ok: 18-comma-gaps (check 1, rewrite 0, idempotent 2, check 0)"

# 19: commas at alias level (:aliases, / :override-deps, / lib, / :git/url,).
# Stale override pin is replaced, closure members merged, gaps stay valid EDN.
python3 "$SCRIPT" --check "$HERE/cases/19-comma-alias/deps.edn" > "$TMP/19c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/19c1"; fail "19-comma-alias check dirty: want exit 1"; }
cp "$HERE/cases/19-comma-alias/deps.edn" "$TMP/19.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/19.edn" \
  > "$TMP/19.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/19.stdout"; fail "19-comma-alias: want exit 0"; }
diff -u "$HERE/cases/19-comma-alias/expected.edn" "$TMP/19.edn" \
  || fail "19-comma-alias: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/19.edn" \
  > "$TMP/19b.stdout" 2>&1
[ "$?" = 2 ] || fail "19-comma-alias re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/19.edn" > "$TMP/19c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/19c2"; fail "19-comma-alias check clean: want exit 0"; }
echo "ok: 19-comma-alias (check 1, rewrite 0, idempotent 2, check 0)"

# 20: Kougi re-review case (:git/url, ; comment + next-line URL + :git/sha,).
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/20-kougi-comment/deps.edn" > "$TMP/20c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/20c1"; fail "20-kougi-comment check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/20c1" || fail "20-kougi-comment: no dead-URL report"
cp "$HERE/cases/20-kougi-comment/deps.edn" "$TMP/20.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/20.edn" \
  > "$TMP/20.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/20.stdout"; fail "20-kougi-comment: want exit 0"; }
diff -u "$HERE/cases/20-kougi-comment/expected.edn" "$TMP/20.edn" \
  || fail "20-kougi-comment: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/20.edn" \
  > "$TMP/20b.stdout" 2>&1
[ "$?" = 2 ] || fail "20-kougi-comment re-run: want exit 2"
diff -q "$HERE/cases/20-kougi-comment/expected.edn" "$TMP/20.edn" > /dev/null \
  || fail "20-kougi-comment re-run: file changed"
python3 "$SCRIPT" --check "$TMP/20.edn" > "$TMP/20c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/20c2"; fail "20-kougi-comment check clean: want exit 0"; }
echo "ok: 20-kougi-comment (check 1, rewrite 0, idempotent 2, check 0)"

# 21: comment+comma gaps at every token position, with byte-preservation of
# rewrite-exempt comments. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
# Preserved: leading/fake-pin/:deps-gap/text-floor/fake-url comments, the string
# holding ";" and ",", :aliases/:override-deps gap comments, ghost comment.
python3 "$SCRIPT" --check "$HERE/cases/21-gap-preserve/deps.edn" > "$TMP/21c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/21c1"; fail "21-gap-preserve check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/21c1" || fail "21-gap-preserve: no dead-URL report"
cp "$HERE/cases/21-gap-preserve/deps.edn" "$TMP/21.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/21.edn" \
  > "$TMP/21.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/21.stdout"; fail "21-gap-preserve: want exit 0"; }
diff -u "$HERE/cases/21-gap-preserve/expected.edn" "$TMP/21.edn" \
  || fail "21-gap-preserve: output differs from expected.edn"
for line in ';; leading comment stays byte-identical' \
            ' ;; fake pin in comment is ignored: io.github.kotoba-lang/evil {:git/url "https://github.com/kotoba-lang/evil" :git/sha "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}' \
            ' :deps ; comment after :deps' \
            '  ;; comment for the text lib stays.' \
            '  ;; :git/url "https://github.com/kotoba-lang/fake" is a fake.' \
            '  org.clojure/clojure {:mvn/version "1.12.0, still one version; not a comment"}}' \
            ' :aliases ; comment after :aliases' \
            '         :override-deps ; comment after :override-deps' \
            '         {;; fake: io.github.kotoba-lang/ghost {:git/sha "cccccccccccccccccccccccccccccccccccccccc"}'; do
  grep -F -x -- "$line" "$TMP/21.edn" > /dev/null \
    || fail "21-gap-preserve: comment/string line not preserved: $line"
done
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/21.edn" \
  > "$TMP/21b.stdout" 2>&1
[ "$?" = 2 ] || fail "21-gap-preserve re-run: want exit 2"
diff -q "$HERE/cases/21-gap-preserve/expected.edn" "$TMP/21.edn" > /dev/null \
  || fail "21-gap-preserve re-run: file changed"
python3 "$SCRIPT" --check "$TMP/21.edn" > "$TMP/21c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/21c2"; fail "21-gap-preserve check clean: want exit 0"; }
echo "ok: 21-gap-preserve (check 1, rewrite 0, idempotent 2, check 0, comments kept)"

# 22: Kougi P1 case 1 — `:git/url"..."` with no gap after the keyword.
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/22-kougi-nospace-url/deps.edn" > "$TMP/22c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/22c1"; fail "22-kougi-nospace-url check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/22c1" || fail "22-kougi-nospace-url: no dead-URL report"
cp "$HERE/cases/22-kougi-nospace-url/deps.edn" "$TMP/22.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/22.edn" \
  > "$TMP/22.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/22.stdout"; fail "22-kougi-nospace-url: want exit 0"; }
diff -u "$HERE/cases/22-kougi-nospace-url/expected.edn" "$TMP/22.edn" \
  || fail "22-kougi-nospace-url: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/22.edn" \
  > "$TMP/22b.stdout" 2>&1
[ "$?" = 2 ] || fail "22-kougi-nospace-url re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/22.edn" > "$TMP/22c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/22c2"; fail "22-kougi-nospace-url check clean: want exit 0"; }
echo "ok: 22-kougi-nospace-url (check 1, rewrite 0, idempotent 2, check 0)"

# 23: Kougi P1 case 2 — `:git/sha"..."` with no gap after the keyword.
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/23-kougi-nospace-sha/deps.edn" > "$TMP/23c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/23c1"; fail "23-kougi-nospace-sha check dirty: want exit 1"; }
grep -q "bare git sha" "$TMP/23c1" || fail "23-kougi-nospace-sha: no bare-sha report"
cp "$HERE/cases/23-kougi-nospace-sha/deps.edn" "$TMP/23.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/23.edn" \
  > "$TMP/23.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/23.stdout"; fail "23-kougi-nospace-sha: want exit 0"; }
diff -u "$HERE/cases/23-kougi-nospace-sha/expected.edn" "$TMP/23.edn" \
  || fail "23-kougi-nospace-sha: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/23.edn" \
  > "$TMP/23b.stdout" 2>&1
[ "$?" = 2 ] || fail "23-kougi-nospace-sha re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/23.edn" > "$TMP/23c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/23c2"; fail "23-kougi-nospace-sha check clean: want exit 0"; }
echo "ok: 23-kougi-nospace-sha (check 1, rewrite 0, idempotent 2, check 0)"

# 24: zero-gap adjacent delimiters everywhere (`:deps{`, `{:git/url"...`,
# `:git/sha"..."`, `...}lib`, `:local/root"..."`). --check 1 -> rewrite 0
# (with --rewrite-local-roots pprint) -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/24-adjacent-delims/deps.edn" > "$TMP/24c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/24c1"; fail "24-adjacent-delims check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/24c1" || fail "24-adjacent-delims: no dead-URL report"
cp "$HERE/cases/24-adjacent-delims/deps.edn" "$TMP/24.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" --rewrite-local-roots pprint "$TMP/24.edn" \
  > "$TMP/24.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/24.stdout"; fail "24-adjacent-delims: want exit 0"; }
diff -u "$HERE/cases/24-adjacent-delims/expected.edn" "$TMP/24.edn" \
  || fail "24-adjacent-delims: output differs from expected.edn"
grep -F ':deps/root "lib/kotoba.pprint"' "$TMP/24.edn" > /dev/null \
  || fail "24-adjacent-delims: :local/root pin was not rewritten"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" --rewrite-local-roots pprint "$TMP/24.edn" \
  > "$TMP/24b.stdout" 2>&1
[ "$?" = 2 ] || fail "24-adjacent-delims re-run: want exit 2"
diff -q "$HERE/cases/24-adjacent-delims/expected.edn" "$TMP/24.edn" > /dev/null \
  || fail "24-adjacent-delims re-run: file changed"
python3 "$SCRIPT" --check "$TMP/24.edn" > "$TMP/24c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/24c2"; fail "24-adjacent-delims check clean: want exit 0"; }
echo "ok: 24-adjacent-delims (check 1, rewrite 0, idempotent 2, check 0)"

# 25: `#_` discards (top-level pin, in-map key/value, chained `#_ #_`,
# set, tagged literal, char literal) are invisible to --check (exit 0) and
# to rewrite (exit 2, byte-identical).
python3 "$SCRIPT" --check "$HERE/cases/25-discard-clean/deps.edn" > "$TMP/25c" 2>&1
[ "$?" = 0 ] || { cat "$TMP/25c"; fail "25-discard-clean check: want exit 0"; }
cp "$HERE/cases/25-discard-clean/deps.edn" "$TMP/25.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/25.edn" \
  > "$TMP/25.stdout" 2>&1
[ "$?" = 2 ] || { cat "$TMP/25.stdout"; fail "25-discard-clean: want exit 2"; }
cmp -s "$HERE/cases/25-discard-clean/deps.edn" "$TMP/25.edn" \
  || fail "25-discard-clean: file was modified"
echo "ok: 25-discard-clean (check 0, rewrite exit 2, byte-identical)"

# 26: unterminated string is malformed: rewrite exits non-zero without
# writing, and --check exits non-zero too.
cp "$HERE/cases/26-malformed-string/deps.edn" "$TMP/26.edn"
md5_before=$(md5 -q "$TMP/26.edn" 2>/dev/null || md5sum "$TMP/26.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/26.edn" \
  > "$TMP/26.stdout" 2>&1
[ "$?" != 0 ] || fail "26-malformed-string: exit 0, want non-zero"
md5_after=$(md5 -q "$TMP/26.edn" 2>/dev/null || md5sum "$TMP/26.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "26-malformed-string: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/26-malformed-string/deps.edn" > "$TMP/26c" 2>&1
[ "$?" != 0 ] || fail "26-malformed-string check: exit 0, want non-zero"
echo "ok: 26-malformed-string (rewrite and check both non-zero, untouched)"

# 27: odd map (after a `#_` discard) is malformed: rewrite exits non-zero
# without writing, and --check exits non-zero too.
cp "$HERE/cases/27-malformed-oddmap/deps.edn" "$TMP/27.edn"
md5_before=$(md5 -q "$TMP/27.edn" 2>/dev/null || md5sum "$TMP/27.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/27.edn" \
  > "$TMP/27.stdout" 2>&1
[ "$?" != 0 ] || fail "27-malformed-oddmap: exit 0, want non-zero"
md5_after=$(md5 -q "$TMP/27.edn" 2>/dev/null || md5sum "$TMP/27.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "27-malformed-oddmap: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/27-malformed-oddmap/deps.edn" > "$TMP/27c" 2>&1
[ "$?" != 0 ] || fail "27-malformed-oddmap check: exit 0, want non-zero"
echo "ok: 27-malformed-oddmap (rewrite and check both non-zero, untouched)"

# 28: namespaced coordinate map (`#:git{:url ... :sha ...}`) is detected,
# and the whole `#:git{...}` span is replaced (no bare `#:git` left behind).
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/28-ns-coord/deps.edn" > "$TMP/28c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/28c1"; fail "28-ns-coord check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/28c1" || fail "28-ns-coord: no dead-URL report"
cp "$HERE/cases/28-ns-coord/deps.edn" "$TMP/28.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/28.edn" \
  > "$TMP/28.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/28.stdout"; fail "28-ns-coord: want exit 0"; }
diff -u "$HERE/cases/28-ns-coord/expected.edn" "$TMP/28.edn" \
  || fail "28-ns-coord: output differs from expected.edn"
grep -q "#:git" "$TMP/28.edn" && fail "28-ns-coord: bare #:git left behind"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/28.edn" \
  > "$TMP/28b.stdout" 2>&1
[ "$?" = 2 ] || fail "28-ns-coord re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/28.edn" > "$TMP/28c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/28c2"; fail "28-ns-coord check clean: want exit 0"; }
echo "ok: 28-ns-coord (check 1, rewrite 0, idempotent 2, check 0)"

# 29: namespaced dependency maps (`#:io.github.kotoba-lang{...}`) under
# :deps, :override-deps and an alias :extra-deps are all detected and
# rewritten (bare lib keys keep their enclosing namespace).
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/29-ns-depmaps/deps.edn" > "$TMP/29c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/29c1"; fail "29-ns-depmaps check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/29c1" || fail "29-ns-depmaps: no dead-URL report"
cp "$HERE/cases/29-ns-depmaps/deps.edn" "$TMP/29.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/29.edn" \
  > "$TMP/29.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/29.stdout"; fail "29-ns-depmaps: want exit 0"; }
diff -u "$HERE/cases/29-ns-depmaps/expected.edn" "$TMP/29.edn" \
  || fail "29-ns-depmaps: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/29.edn" \
  > "$TMP/29b.stdout" 2>&1
[ "$?" = 2 ] || fail "29-ns-depmaps re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/29.edn" > "$TMP/29c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/29c2"; fail "29-ns-depmaps check clean: want exit 0"; }
echo "ok: 29-ns-depmaps (check 1, rewrite 0, idempotent 2, check 0)"

# 30: duplicate :git/sha keys in one coordinate map: rewrite exits non-zero
# without writing, and --check exits non-zero too.
cp "$HERE/cases/30-dup-key/deps.edn" "$TMP/30.edn"
md5_before=$(md5 -q "$TMP/30.edn" 2>/dev/null || md5sum "$TMP/30.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/30.edn" \
  > "$TMP/30.stdout" 2>&1
[ "$?" != 0 ] || fail "30-dup-key: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/30.stdout" || fail "30-dup-key: no duplicate report"
md5_after=$(md5 -q "$TMP/30.edn" 2>/dev/null || md5sum "$TMP/30.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "30-dup-key: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/30-dup-key/deps.edn" > "$TMP/30c" 2>&1
[ "$?" != 0 ] || fail "30-dup-key check: exit 0, want non-zero"
echo "ok: 30-dup-key (rewrite and check both non-zero, untouched)"

# 31: duplicate keys via namespace expansion (`#:git{:sha "a" :git/sha "b"}`
# both expand to :git/sha): rejected before any write in both modes.
cp "$HERE/cases/31-dup-expanded/deps.edn" "$TMP/31.edn"
md5_before=$(md5 -q "$TMP/31.edn" 2>/dev/null || md5sum "$TMP/31.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/31.edn" \
  > "$TMP/31.stdout" 2>&1
[ "$?" != 0 ] || fail "31-dup-expanded: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/31.stdout" || fail "31-dup-expanded: no duplicate report"
md5_after=$(md5 -q "$TMP/31.edn" 2>/dev/null || md5sum "$TMP/31.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "31-dup-expanded: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/31-dup-expanded/deps.edn" > "$TMP/31c" 2>&1
[ "$?" != 0 ] || fail "31-dup-expanded check: exit 0, want non-zero"
echo "ok: 31-dup-expanded (rewrite and check both non-zero, untouched)"

# 32: duplicate set elements: rejected before any write in both modes.
cp "$HERE/cases/32-dup-set/deps.edn" "$TMP/32.edn"
md5_before=$(md5 -q "$TMP/32.edn" 2>/dev/null || md5sum "$TMP/32.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/32.edn" \
  > "$TMP/32.stdout" 2>&1
[ "$?" != 0 ] || fail "32-dup-set: exit 0, want non-zero"
grep -q "duplicate set element" "$TMP/32.stdout" || fail "32-dup-set: no duplicate report"
md5_after=$(md5 -q "$TMP/32.edn" 2>/dev/null || md5sum "$TMP/32.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "32-dup-set: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/32-dup-set/deps.edn" > "$TMP/32c" 2>&1
[ "$?" != 0 ] || fail "32-dup-set check: exit 0, want non-zero"
echo "ok: 32-dup-set (rewrite and check both non-zero, untouched)"

# 33: `true`, `1` and `1.0` are distinct keys (no false duplicate), so the
# dead pin is rewritten normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/33-distinct-keys/deps.edn" > "$TMP/33c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/33c1"; fail "33-distinct-keys check dirty: want exit 1"; }
cp "$HERE/cases/33-distinct-keys/deps.edn" "$TMP/33.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/33.edn" \
  > "$TMP/33.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/33.stdout"; fail "33-distinct-keys: want exit 0"; }
diff -u "$HERE/cases/33-distinct-keys/expected.edn" "$TMP/33.edn" \
  || fail "33-distinct-keys: output differs from expected.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/33.edn" \
  > "$TMP/33b.stdout" 2>&1
[ "$?" = 2 ] || fail "33-distinct-keys re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/33.edn" > "$TMP/33c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/33c2"; fail "33-distinct-keys check clean: want exit 0"; }
echo "ok: 33-distinct-keys (check 1, rewrite 0, idempotent 2, check 0)"

# 34: chained `#_ #_` and `#_ #_ #_` discards (empty :deps map, bb reads it
# as {:paths ["src"] :deps {}}): --check 0 and rewrite exit 2, byte-identical.
python3 "$SCRIPT" --check "$HERE/cases/34-nested-discard/deps.edn" > "$TMP/34c" 2>&1
[ "$?" = 0 ] || { cat "$TMP/34c"; fail "34-nested-discard check: want exit 0"; }
cp "$HERE/cases/34-nested-discard/deps.edn" "$TMP/34.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/34.edn" \
  > "$TMP/34.stdout" 2>&1
[ "$?" = 2 ] || { cat "$TMP/34.stdout"; fail "34-nested-discard: want exit 2"; }
cmp -s "$HERE/cases/34-nested-discard/deps.edn" "$TMP/34.edn" \
  || fail "34-nested-discard: file was modified"
echo "ok: 34-nested-discard (check 0, rewrite exit 2, byte-identical)"

# 35: CRLF input with surrounding comments: --check 1 -> rewrite 0 with
# every out-of-span CRLF byte preserved (no bare LF) -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/35-crlf/deps.edn" > "$TMP/35c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/35c1"; fail "35-crlf check dirty: want exit 1"; }
grep -q "dead repo URL" "$TMP/35c1" || fail "35-crlf: no dead-URL report"
cp "$HERE/cases/35-crlf/deps.edn" "$TMP/35.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/35.edn" \
  > "$TMP/35.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/35.stdout"; fail "35-crlf: want exit 0"; }
diff -u "$HERE/cases/35-crlf/expected.edn" "$TMP/35.edn" \
  || fail "35-crlf: output differs from expected.edn"
python3 - "$TMP/35.edn" <<'PYEOF' || fail "35-crlf: CRLF bytes not preserved"
import sys
raw = open(sys.argv[1], 'rb').read()
assert b'\r\n' in raw, "no CRLF left"
for i, line in enumerate(raw.split(b'\n')):
    if i < len(raw.split(b'\n')) - 1 and not line.endswith(b'\r'):
        raise SystemExit("bare LF on line %d: %r" % (i + 1, line))
for want in (b';; leading comment stays\r',
             b'  ;; text pin comment\r',
             b';; trailing comment\r'):
    assert want in raw, "comment lost CRLF: %r" % want
PYEOF
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/35.edn" \
  > "$TMP/35b.stdout" 2>&1
[ "$?" = 2 ] || fail "35-crlf re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/35.edn" > "$TMP/35c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/35c2"; fail "35-crlf check clean: want exit 0"; }
echo "ok: 35-crlf (check 1, rewrite 0, idempotent 2, check 0, CRLF kept)"

# 36: `:_/x` vs `:x` and `_/x` vs `x` stay distinct keys in a plain
# map (no `_` opt-out outside `#:ns{...}`), for keywords and symbols, so
# the dead pin is rewritten normally. --check 1 -> rewrite 0 -> re-run 2
# -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/36-underscore-keys/deps.edn" > "$TMP/36c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/36c1"; fail "36-underscore-keys check dirty: want exit 1"; }
cp "$HERE/cases/36-underscore-keys/deps.edn" "$TMP/36.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/36.edn" \
  > "$TMP/36.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/36.stdout"; fail "36-underscore-keys: want exit 0"; }
diff -u "$HERE/cases/36-underscore-keys/expected.edn" "$TMP/36.edn" \
  || fail "36-underscore-keys: output differs from expected.edn"
grep -F ':_/x 1 :x 2 _/y 3 y 4' "$TMP/36.edn" > /dev/null \
  || fail "36-underscore-keys: option keys were changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/36.edn" \
  > "$TMP/36b.stdout" 2>&1
[ "$?" = 2 ] || fail "36-underscore-keys re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/36.edn" > "$TMP/36c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/36c2"; fail "36-underscore-keys check clean: want exit 0"; }
echo "ok: 36-underscore-keys (check 1, rewrite 0, idempotent 2, check 0)"

# 37: same-element vector and list are the same map key: rejected before
# any write in both modes.
cp "$HERE/cases/37-dup-vec-list-map/deps.edn" "$TMP/37.edn"
md5_before=$(md5 -q "$TMP/37.edn" 2>/dev/null || md5sum "$TMP/37.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/37.edn" \
  > "$TMP/37.stdout" 2>&1
[ "$?" != 0 ] || fail "37-dup-vec-list-map: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/37.stdout" || fail "37-dup-vec-list-map: no duplicate report"
md5_after=$(md5 -q "$TMP/37.edn" 2>/dev/null || md5sum "$TMP/37.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "37-dup-vec-list-map: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/37-dup-vec-list-map/deps.edn" > "$TMP/37c" 2>&1
[ "$?" != 0 ] || fail "37-dup-vec-list-map check: exit 0, want non-zero"
echo "ok: 37-dup-vec-list-map (rewrite and check both non-zero, untouched)"

# 38: same-element vector and list are the same set element: rejected
# before any write in both modes.
cp "$HERE/cases/38-dup-vec-list-set/deps.edn" "$TMP/38.edn"
md5_before=$(md5 -q "$TMP/38.edn" 2>/dev/null || md5sum "$TMP/38.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/38.edn" \
  > "$TMP/38.stdout" 2>&1
[ "$?" != 0 ] || fail "38-dup-vec-list-set: exit 0, want non-zero"
grep -q "duplicate set element" "$TMP/38.stdout" || fail "38-dup-vec-list-set: no duplicate report"
md5_after=$(md5 -q "$TMP/38.edn" 2>/dev/null || md5sum "$TMP/38.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "38-dup-vec-list-set: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/38-dup-vec-list-set/deps.edn" > "$TMP/38c" 2>&1
[ "$?" != 0 ] || fail "38-dup-vec-list-set check: exit 0, want non-zero"
echo "ok: 38-dup-vec-list-set (rewrite and check both non-zero, untouched)"

# 39: `1` and `1N` (BigInt) are the same map key: rejected before any
# write in both modes.
cp "$HERE/cases/39-dup-int-bigint/deps.edn" "$TMP/39.edn"
md5_before=$(md5 -q "$TMP/39.edn" 2>/dev/null || md5sum "$TMP/39.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/39.edn" \
  > "$TMP/39.stdout" 2>&1
[ "$?" != 0 ] || fail "39-dup-int-bigint: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/39.stdout" || fail "39-dup-int-bigint: no duplicate report"
md5_after=$(md5 -q "$TMP/39.edn" 2>/dev/null || md5sum "$TMP/39.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "39-dup-int-bigint: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/39-dup-int-bigint/deps.edn" > "$TMP/39c" 2>&1
[ "$?" != 0 ] || fail "39-dup-int-bigint check: exit 0, want non-zero"
echo "ok: 39-dup-int-bigint (rewrite and check both non-zero, untouched)"

# 40: `"A"` and `"\u0041"` (same string via escape) are the same map key:
# rejected before any write in both modes.
cp "$HERE/cases/40-dup-string-escape/deps.edn" "$TMP/40.edn"
md5_before=$(md5 -q "$TMP/40.edn" 2>/dev/null || md5sum "$TMP/40.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/40.edn" \
  > "$TMP/40.stdout" 2>&1
[ "$?" != 0 ] || fail "40-dup-string-escape: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/40.stdout" || fail "40-dup-string-escape: no duplicate report"
md5_after=$(md5 -q "$TMP/40.edn" 2>/dev/null || md5sum "$TMP/40.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "40-dup-string-escape: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/40-dup-string-escape/deps.edn" > "$TMP/40c" 2>&1
[ "$?" != 0 ] || fail "40-dup-string-escape check: exit 0, want non-zero"
echo "ok: 40-dup-string-escape (rewrite and check both non-zero, untouched)"

# 41: inside `#:foo{...}`, `:_/x` still opts out to `:x` while `:x`
# expands to `:foo/x` (distinct keys), so the dead pin is rewritten
# normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/41-ns-underscore-valid/deps.edn" > "$TMP/41c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/41c1"; fail "41-ns-underscore-valid check dirty: want exit 1"; }
cp "$HERE/cases/41-ns-underscore-valid/deps.edn" "$TMP/41.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/41.edn" \
  > "$TMP/41.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/41.stdout"; fail "41-ns-underscore-valid: want exit 0"; }
diff -u "$HERE/cases/41-ns-underscore-valid/expected.edn" "$TMP/41.edn" \
  || fail "41-ns-underscore-valid: output differs from expected.edn"
grep -F '#:foo{:_/x 1 :x 2}' "$TMP/41.edn" > /dev/null \
  || fail "41-ns-underscore-valid: namespaced map was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/41.edn" \
  > "$TMP/41b.stdout" 2>&1
[ "$?" = 2 ] || fail "41-ns-underscore-valid re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/41.edn" > "$TMP/41c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/41c2"; fail "41-ns-underscore-valid check clean: want exit 0"; }
echo "ok: 41-ns-underscore-valid (check 1, rewrite 0, idempotent 2, check 0)"

# 42: `10` and `010N` (octal 8) are distinct keys, so the dead pin is
# rewritten normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/42-octal-valid/deps.edn" > "$TMP/42c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/42c1"; fail "42-octal-valid check dirty: want exit 1"; }
cp "$HERE/cases/42-octal-valid/deps.edn" "$TMP/42.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/42.edn" \
  > "$TMP/42.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/42.stdout"; fail "42-octal-valid: want exit 0"; }
diff -u "$HERE/cases/42-octal-valid/expected.edn" "$TMP/42.edn" \
  || fail "42-octal-valid: output differs from expected.edn"
grep -F '{10 :a 010N :b}' "$TMP/42.edn" > /dev/null \
  || fail "42-octal-valid: option keys were changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/42.edn" \
  > "$TMP/42b.stdout" 2>&1
[ "$?" = 2 ] || fail "42-octal-valid re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/42.edn" > "$TMP/42c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/42c2"; fail "42-octal-valid check clean: want exit 0"; }
echo "ok: 42-octal-valid (check 1, rewrite 0, idempotent 2, check 0)"

# 43: `8` and `010N` (octal 8) are the same map key: rejected before any
# write in both modes.
cp "$HERE/cases/43-octal-dup/deps.edn" "$TMP/43.edn"
md5_before=$(md5 -q "$TMP/43.edn" 2>/dev/null || md5sum "$TMP/43.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/43.edn" \
  > "$TMP/43.stdout" 2>&1
[ "$?" != 0 ] || fail "43-octal-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/43.stdout" || fail "43-octal-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/43.edn" 2>/dev/null || md5sum "$TMP/43.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "43-octal-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/43-octal-dup/deps.edn" > "$TMP/43c" 2>&1
[ "$?" != 0 ] || fail "43-octal-dup check: exit 0, want non-zero"
echo "ok: 43-octal-dup (rewrite and check both non-zero, untouched)"

# 44: `08N` is not a valid integer (bad octal digit): rejected before any
# write in both modes.
cp "$HERE/cases/44-bad-octal/deps.edn" "$TMP/44.edn"
md5_before=$(md5 -q "$TMP/44.edn" 2>/dev/null || md5sum "$TMP/44.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/44.edn" \
  > "$TMP/44.stdout" 2>&1
[ "$?" != 0 ] || fail "44-bad-octal: exit 0, want non-zero"
grep -q "invalid number" "$TMP/44.stdout" || fail "44-bad-octal: no invalid-number report"
md5_after=$(md5 -q "$TMP/44.edn" 2>/dev/null || md5sum "$TMP/44.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "44-bad-octal: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/44-bad-octal/deps.edn" > "$TMP/44c" 2>&1
[ "$?" != 0 ] || fail "44-bad-octal check: exit 0, want non-zero"
echo "ok: 44-bad-octal (rewrite and check both non-zero, untouched)"

# 45: `16` and `0x10N` (hex 16) are the same map key: rejected before
# any write in both modes.
cp "$HERE/cases/45-hex-dup/deps.edn" "$TMP/45.edn"
md5_before=$(md5 -q "$TMP/45.edn" 2>/dev/null || md5sum "$TMP/45.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/45.edn" \
  > "$TMP/45.stdout" 2>&1
[ "$?" != 0 ] || fail "45-hex-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/45.stdout" || fail "45-hex-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/45.edn" 2>/dev/null || md5sum "$TMP/45.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "45-hex-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/45-hex-dup/deps.edn" > "$TMP/45c" 2>&1
[ "$?" != 0 ] || fail "45-hex-dup check: exit 0, want non-zero"
echo "ok: 45-hex-dup (rewrite and check both non-zero, untouched)"

# 46: `5` and `2r101` (radix 5) are the same map key: rejected before any
# write in both modes.
cp "$HERE/cases/46-radix-dup/deps.edn" "$TMP/46.edn"
md5_before=$(md5 -q "$TMP/46.edn" 2>/dev/null || md5sum "$TMP/46.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/46.edn" \
  > "$TMP/46.stdout" 2>&1
[ "$?" != 0 ] || fail "46-radix-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/46.stdout" || fail "46-radix-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/46.edn" 2>/dev/null || md5sum "$TMP/46.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "46-radix-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/46-radix-dup/deps.edn" > "$TMP/46c" 2>&1
[ "$?" != 0 ] || fail "46-radix-dup check: exit 0, want non-zero"
echo "ok: 46-radix-dup (rewrite and check both non-zero, untouched)"

# 47: the same numeric equivalences nested in a set (`16` with `0x10N`,
# `5` with `2r101`) are duplicate set elements: rejected before any write
# in both modes.
cp "$HERE/cases/47-num-set-dup/deps.edn" "$TMP/47.edn"
md5_before=$(md5 -q "$TMP/47.edn" 2>/dev/null || md5sum "$TMP/47.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/47.edn" \
  > "$TMP/47.stdout" 2>&1
[ "$?" != 0 ] || fail "47-num-set-dup: exit 0, want non-zero"
grep -q "duplicate set element" "$TMP/47.stdout" || fail "47-num-set-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/47.edn" 2>/dev/null || md5sum "$TMP/47.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "47-num-set-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/47-num-set-dup/deps.edn" > "$TMP/47c" 2>&1
[ "$?" != 0 ] || fail "47-num-set-dup check: exit 0, want non-zero"
echo "ok: 47-num-set-dup (rewrite and check both non-zero, untouched)"

# 48: `{:threshold 1.25M}` (BigDecimal) is a valid value: the notation is
# kept byte-identical while the dead pin is rewritten normally.
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/48-decimal-valid/deps.edn" > "$TMP/48c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/48c1"; fail "48-decimal-valid check dirty: want exit 1"; }
cp "$HERE/cases/48-decimal-valid/deps.edn" "$TMP/48.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/48.edn" \
  > "$TMP/48.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/48.stdout"; fail "48-decimal-valid: want exit 0"; }
diff -u "$HERE/cases/48-decimal-valid/expected.edn" "$TMP/48.edn" \
  || fail "48-decimal-valid: output differs from expected.edn"
grep -F ':threshold 1.25M' "$TMP/48.edn" > /dev/null \
  || fail "48-decimal-valid: threshold notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/48.edn" \
  > "$TMP/48b.stdout" 2>&1
[ "$?" = 2 ] || fail "48-decimal-valid re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/48.edn" > "$TMP/48c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/48c2"; fail "48-decimal-valid check clean: want exit 0"; }
echo "ok: 48-decimal-valid (check 1, rewrite 0, idempotent 2, check 0)"

# 49: `1e0` and `1.0` are the same Double key: rejected before any
# write in both modes.
cp "$HERE/cases/49-float-exp-dup/deps.edn" "$TMP/49.edn"
md5_before=$(md5 -q "$TMP/49.edn" 2>/dev/null || md5sum "$TMP/49.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/49.edn" \
  > "$TMP/49.stdout" 2>&1
[ "$?" != 0 ] || fail "49-float-exp-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/49.stdout" || fail "49-float-exp-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/49.edn" 2>/dev/null || md5sum "$TMP/49.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "49-float-exp-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/49-float-exp-dup/deps.edn" > "$TMP/49c" 2>&1
[ "$?" != 0 ] || fail "49-float-exp-dup check: exit 0, want non-zero"
echo "ok: 49-float-exp-dup (rewrite and check both non-zero, untouched)"

# 50: `1.` and `1.0` are the same Double key: rejected before any write
# in both modes.
cp "$HERE/cases/50-float-dot-dup/deps.edn" "$TMP/50.edn"
md5_before=$(md5 -q "$TMP/50.edn" 2>/dev/null || md5sum "$TMP/50.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/50.edn" \
  > "$TMP/50.stdout" 2>&1
[ "$?" != 0 ] || fail "50-float-dot-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/50.stdout" || fail "50-float-dot-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/50.edn" 2>/dev/null || md5sum "$TMP/50.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "50-float-dot-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/50-float-dot-dup/deps.edn" > "$TMP/50c" 2>&1
[ "$?" != 0 ] || fail "50-float-dot-dup check: exit 0, want non-zero"
echo "ok: 50-float-dot-dup (rewrite and check both non-zero, untouched)"

# 51: `1.0` and `2e0` are different Doubles, so the dead pin is rewritten
# normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/51-float-keep/deps.edn" > "$TMP/51c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/51c1"; fail "51-float-keep check dirty: want exit 1"; }
cp "$HERE/cases/51-float-keep/deps.edn" "$TMP/51.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/51.edn" \
  > "$TMP/51.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/51.stdout"; fail "51-float-keep: want exit 0"; }
diff -u "$HERE/cases/51-float-keep/expected.edn" "$TMP/51.edn" \
  || fail "51-float-keep: output differs from expected.edn"
grep -F '{1.0 :a 2e0 :b}' "$TMP/51.edn" > /dev/null \
  || fail "51-float-keep: option keys were changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/51.edn" \
  > "$TMP/51b.stdout" 2>&1
[ "$?" = 2 ] || fail "51-float-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/51.edn" > "$TMP/51c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/51c2"; fail "51-float-keep check clean: want exit 0"; }
echo "ok: 51-float-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 52: `{:threshold 1/2}` (Ratio) is a valid value: the notation is kept
# byte-identical while the dead pin is rewritten normally.
# --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/52-ratio-keep/deps.edn" > "$TMP/52c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/52c1"; fail "52-ratio-keep check dirty: want exit 1"; }
cp "$HERE/cases/52-ratio-keep/deps.edn" "$TMP/52.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/52.edn" \
  > "$TMP/52.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/52.stdout"; fail "52-ratio-keep: want exit 0"; }
diff -u "$HERE/cases/52-ratio-keep/expected.edn" "$TMP/52.edn" \
  || fail "52-ratio-keep: output differs from expected.edn"
grep -F ':threshold 1/2' "$TMP/52.edn" > /dev/null \
  || fail "52-ratio-keep: threshold notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/52.edn" \
  > "$TMP/52b.stdout" 2>&1
[ "$?" = 2 ] || fail "52-ratio-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/52.edn" > "$TMP/52c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/52c2"; fail "52-ratio-keep check clean: want exit 0"; }
echo "ok: 52-ratio-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 53: `-1.0` and `1.0` are different Double keys, so the dead pin is
# rewritten normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/53-neg-keep/deps.edn" > "$TMP/53c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/53c1"; fail "53-neg-keep check dirty: want exit 1"; }
cp "$HERE/cases/53-neg-keep/deps.edn" "$TMP/53.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/53.edn" \
  > "$TMP/53.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/53.stdout"; fail "53-neg-keep: want exit 0"; }
diff -u "$HERE/cases/53-neg-keep/expected.edn" "$TMP/53.edn" \
  || fail "53-neg-keep: output differs from expected.edn"
grep -F '{-1.0 :a 1.0 :b}' "$TMP/53.edn" > /dev/null \
  || fail "53-neg-keep: option keys were changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/53.edn" \
  > "$TMP/53b.stdout" 2>&1
[ "$?" = 2 ] || fail "53-neg-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/53.edn" > "$TMP/53c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/53c2"; fail "53-neg-keep check clean: want exit 0"; }
echo "ok: 53-neg-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 54: `-1e0` and `1.` are different Double keys, so the dead pin is
# rewritten normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/54-negexp-keep/deps.edn" > "$TMP/54c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/54c1"; fail "54-negexp-keep check dirty: want exit 1"; }
cp "$HERE/cases/54-negexp-keep/deps.edn" "$TMP/54.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/54.edn" \
  > "$TMP/54.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/54.stdout"; fail "54-negexp-keep: want exit 0"; }
diff -u "$HERE/cases/54-negexp-keep/expected.edn" "$TMP/54.edn" \
  || fail "54-negexp-keep: output differs from expected.edn"
grep -F '{-1e0 :a 1. :b}' "$TMP/54.edn" > /dev/null \
  || fail "54-negexp-keep: option keys were changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/54.edn" \
  > "$TMP/54b.stdout" 2>&1
[ "$?" = 2 ] || fail "54-negexp-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/54.edn" > "$TMP/54c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/54c2"; fail "54-negexp-keep check clean: want exit 0"; }
echo "ok: 54-negexp-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 55: `-1e0` and `-1.0` are the same Double key: rejected before any
# write in both modes.
cp "$HERE/cases/55-neg-dup/deps.edn" "$TMP/55.edn"
md5_before=$(md5 -q "$TMP/55.edn" 2>/dev/null || md5sum "$TMP/55.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/55.edn" \
  > "$TMP/55.stdout" 2>&1
[ "$?" != 0 ] || fail "55-neg-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/55.stdout" || fail "55-neg-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/55.edn" 2>/dev/null || md5sum "$TMP/55.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "55-neg-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/55-neg-dup/deps.edn" > "$TMP/55c" 2>&1
[ "$?" != 0 ] || fail "55-neg-dup check: exit 0, want non-zero"
echo "ok: 55-neg-dup (rewrite and check both non-zero, untouched)"

# 56: `+1e0` and `1.0` are the same Double key (explicit plus sign):
# rejected before any write in both modes.
cp "$HERE/cases/56-plus-dup/deps.edn" "$TMP/56.edn"
md5_before=$(md5 -q "$TMP/56.edn" 2>/dev/null || md5sum "$TMP/56.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/56.edn" \
  > "$TMP/56.stdout" 2>&1
[ "$?" != 0 ] || fail "56-plus-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/56.stdout" || fail "56-plus-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/56.edn" 2>/dev/null || md5sum "$TMP/56.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "56-plus-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/56-plus-dup/deps.edn" > "$TMP/56c" 2>&1
[ "$?" != 0 ] || fail "56-plus-dup check: exit 0, want non-zero"
echo "ok: 56-plus-dup (rewrite and check both non-zero, untouched)"

# 57: `0.0` and `-0.0` are the same Double key (signed zero equates):
# rejected before any write in both modes.
cp "$HERE/cases/57-zero-dup/deps.edn" "$TMP/57.edn"
md5_before=$(md5 -q "$TMP/57.edn" 2>/dev/null || md5sum "$TMP/57.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/57.edn" \
  > "$TMP/57.stdout" 2>&1
[ "$?" != 0 ] || fail "57-zero-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/57.stdout" || fail "57-zero-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/57.edn" 2>/dev/null || md5sum "$TMP/57.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "57-zero-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/57-zero-dup/deps.edn" > "$TMP/57c" 2>&1
[ "$?" != 0 ] || fail "57-zero-dup check: exit 0, want non-zero"
echo "ok: 57-zero-dup (rewrite and check both non-zero, untouched)"

# 58: same-UUID keys in different cases are the same key: rejected
# before any write in both modes.
cp "$HERE/cases/58-uuid-dup/deps.edn" "$TMP/58.edn"
md5_before=$(md5 -q "$TMP/58.edn" 2>/dev/null || md5sum "$TMP/58.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/58.edn" \
  > "$TMP/58.stdout" 2>&1
[ "$?" != 0 ] || fail "58-uuid-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/58.stdout" || fail "58-uuid-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/58.edn" 2>/dev/null || md5sum "$TMP/58.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "58-uuid-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/58-uuid-dup/deps.edn" > "$TMP/58c" 2>&1
[ "$?" != 0 ] || fail "58-uuid-dup check: exit 0, want non-zero"
echo "ok: 58-uuid-dup (rewrite and check both non-zero, untouched)"

# 59: different UUIDs are distinct keys, so the dead pin is rewritten
# normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/59-uuid-keep/deps.edn" > "$TMP/59c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/59c1"; fail "59-uuid-keep check dirty: want exit 1"; }
cp "$HERE/cases/59-uuid-keep/deps.edn" "$TMP/59.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/59.edn" \
  > "$TMP/59.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/59.stdout"; fail "59-uuid-keep: want exit 0"; }
diff -u "$HERE/cases/59-uuid-keep/expected.edn" "$TMP/59.edn" \
  || fail "59-uuid-keep: output differs from expected.edn"
grep -F '#uuid "550e8400-e29b-41d4-a716-446655440000" :a' "$TMP/59.edn" > /dev/null \
  || fail "59-uuid-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/59.edn" \
  > "$TMP/59b.stdout" 2>&1
[ "$?" = 2 ] || fail "59-uuid-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/59.edn" > "$TMP/59c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/59c2"; fail "59-uuid-keep check clean: want exit 0"; }
echo "ok: 59-uuid-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 60: `#inst` values for the same instant in UTC and +01:00 offset are the
# same key: rejected before any write in both modes.
cp "$HERE/cases/60-inst-dup/deps.edn" "$TMP/60.edn"
md5_before=$(md5 -q "$TMP/60.edn" 2>/dev/null || md5sum "$TMP/60.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/60.edn" \
  > "$TMP/60.stdout" 2>&1
[ "$?" != 0 ] || fail "60-inst-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/60.stdout" || fail "60-inst-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/60.edn" 2>/dev/null || md5sum "$TMP/60.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "60-inst-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/60-inst-dup/deps.edn" > "$TMP/60c" 2>&1
[ "$?" != 0 ] || fail "60-inst-dup check: exit 0, want non-zero"
echo "ok: 60-inst-dup (rewrite and check both non-zero, untouched)"

# 61: different instants are distinct keys, so the dead pin is rewritten
# normally. --check 1 -> rewrite 0 -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/61-inst-keep/deps.edn" > "$TMP/61c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/61c1"; fail "61-inst-keep check dirty: want exit 1"; }
cp "$HERE/cases/61-inst-keep/deps.edn" "$TMP/61.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/61.edn" \
  > "$TMP/61.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/61.stdout"; fail "61-inst-keep: want exit 0"; }
diff -u "$HERE/cases/61-inst-keep/expected.edn" "$TMP/61.edn" \
  || fail "61-inst-keep: output differs from expected.edn"
grep -F '#inst "2024-01-01T00:00:00Z" :a' "$TMP/61.edn" > /dev/null \
  || fail "61-inst-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/61.edn" \
  > "$TMP/61b.stdout" 2>&1
[ "$?" = 2 ] || fail "61-inst-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/61.edn" > "$TMP/61c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/61c2"; fail "61-inst-keep check clean: want exit 0"; }
echo "ok: 61-inst-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 62: a metadata-attached key inside `#:demo{...}` is namespace-expanded
# like a bare key, so `^:tag key` collides with `demo/key`: rejected
# before any write in both modes.
cp "$HERE/cases/62-meta-ns-dup/deps.edn" "$TMP/62.edn"
md5_before=$(md5 -q "$TMP/62.edn" 2>/dev/null || md5sum "$TMP/62.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/62.edn" \
  > "$TMP/62.stdout" 2>&1
[ "$?" != 0 ] || fail "62-meta-ns-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/62.stdout" || fail "62-meta-ns-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/62.edn" 2>/dev/null || md5sum "$TMP/62.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "62-meta-ns-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/62-meta-ns-dup/deps.edn" > "$TMP/62c" 2>&1
[ "$?" != 0 ] || fail "62-meta-ns-dup check: exit 0, want non-zero"
echo "ok: 62-meta-ns-dup (rewrite and check both non-zero, untouched)"

# 63: `^:tag key` expands to `demo/key`, distinct from `demo/other`, so
# the dead pin is rewritten normally. --check 1 -> rewrite 0 -> re-run 2
# -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/63-meta-ns-keep/deps.edn" > "$TMP/63c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/63c1"; fail "63-meta-ns-keep check dirty: want exit 1"; }
cp "$HERE/cases/63-meta-ns-keep/deps.edn" "$TMP/63.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/63.edn" \
  > "$TMP/63.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/63.stdout"; fail "63-meta-ns-keep: want exit 0"; }
diff -u "$HERE/cases/63-meta-ns-keep/expected.edn" "$TMP/63.edn" \
  || fail "63-meta-ns-keep: output differs from expected.edn"
grep -F '#:demo{^:tag key :a demo/other :b}' "$TMP/63.edn" > /dev/null \
  || fail "63-meta-ns-keep: namespaced map was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/63.edn" \
  > "$TMP/63b.stdout" 2>&1
[ "$?" = 2 ] || fail "63-meta-ns-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/63.edn" > "$TMP/63c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/63c2"; fail "63-meta-ns-keep check clean: want exit 0"; }
echo "ok: 63-meta-ns-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 64: year-only and hour-only instants are different instants, so the
# dead pin is rewritten normally. --check 1 -> rewrite 0 -> re-run 2
# -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/64-inst-partial-keep/deps.edn" > "$TMP/64c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/64c1"; fail "64-inst-partial-keep check dirty: want exit 1"; }
cp "$HERE/cases/64-inst-partial-keep/deps.edn" "$TMP/64.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/64.edn" \
  > "$TMP/64.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/64.stdout"; fail "64-inst-partial-keep: want exit 0"; }
diff -u "$HERE/cases/64-inst-partial-keep/expected.edn" "$TMP/64.edn" \
  || fail "64-inst-partial-keep: output differs from expected.edn"
grep -F '#inst "2024" :a' "$TMP/64.edn" > /dev/null \
  || fail "64-inst-partial-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/64.edn" \
  > "$TMP/64b.stdout" 2>&1
[ "$?" = 2 ] || fail "64-inst-partial-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/64.edn" > "$TMP/64c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/64c2"; fail "64-inst-partial-keep check clean: want exit 0"; }
echo "ok: 64-inst-partial-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 65: year-month and date-Z instants are different instants, so the dead
# pin is rewritten normally. --check 1 -> rewrite 0 -> re-run 2
# -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/65-inst-partial-keep2/deps.edn" > "$TMP/65c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/65c1"; fail "65-inst-partial-keep2 check dirty: want exit 1"; }
cp "$HERE/cases/65-inst-partial-keep2/deps.edn" "$TMP/65.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/65.edn" \
  > "$TMP/65.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/65.stdout"; fail "65-inst-partial-keep2: want exit 0"; }
diff -u "$HERE/cases/65-inst-partial-keep2/expected.edn" "$TMP/65.edn" \
  || fail "65-inst-partial-keep2: output differs from expected.edn"
grep -F '#inst "2024-06" :a' "$TMP/65.edn" > /dev/null \
  || fail "65-inst-partial-keep2: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/65.edn" \
  > "$TMP/65b.stdout" 2>&1
[ "$?" = 2 ] || fail "65-inst-partial-keep2 re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/65.edn" > "$TMP/65c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/65c2"; fail "65-inst-partial-keep2 check clean: want exit 0"; }
echo "ok: 65-inst-partial-keep2 (check 1, rewrite 0, idempotent 2, check 0)"

# 66: a year-only instant and its full midnight notation are the same
# key: rejected before any write in both modes.
cp "$HERE/cases/66-inst-partial-dup/deps.edn" "$TMP/66.edn"
md5_before=$(md5 -q "$TMP/66.edn" 2>/dev/null || md5sum "$TMP/66.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/66.edn" \
  > "$TMP/66.stdout" 2>&1
[ "$?" != 0 ] || fail "66-inst-partial-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/66.stdout" || fail "66-inst-partial-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/66.edn" 2>/dev/null || md5sum "$TMP/66.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "66-inst-partial-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/66-inst-partial-dup/deps.edn" > "$TMP/66c" 2>&1
[ "$?" != 0 ] || fail "66-inst-partial-dup check: exit 0, want non-zero"
echo "ok: 66-inst-partial-dup (rewrite and check both non-zero, untouched)"

# 67: an hour-only instant and its full notation are the same key:
# rejected before any write in both modes.
cp "$HERE/cases/67-inst-hour-dup/deps.edn" "$TMP/67.edn"
md5_before=$(md5 -q "$TMP/67.edn" 2>/dev/null || md5sum "$TMP/67.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/67.edn" \
  > "$TMP/67.stdout" 2>&1
[ "$?" != 0 ] || fail "67-inst-hour-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/67.stdout" || fail "67-inst-hour-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/67.edn" 2>/dev/null || md5sum "$TMP/67.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "67-inst-hour-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/67-inst-hour-dup/deps.edn" > "$TMP/67c" 2>&1
[ "$?" != 0 ] || fail "67-inst-hour-dup check: exit 0, want non-zero"
echo "ok: 67-inst-hour-dup (rewrite and check both non-zero, untouched)"

# 68: a +-signed UUID group reads as the plain value, so it collides
# with the equivalent standard notation: rejected before any write in
# both modes.
cp "$HERE/cases/68-uuid-plus-dup/deps.edn" "$TMP/68.edn"
md5_before=$(md5 -q "$TMP/68.edn" 2>/dev/null || md5sum "$TMP/68.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/68.edn" \
  > "$TMP/68.stdout" 2>&1
[ "$?" != 0 ] || fail "68-uuid-plus-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/68.stdout" || fail "68-uuid-plus-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/68.edn" 2>/dev/null || md5sum "$TMP/68.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "68-uuid-plus-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/68-uuid-plus-dup/deps.edn" > "$TMP/68c" 2>&1
[ "$?" != 0 ] || fail "68-uuid-plus-dup check: exit 0, want non-zero"
echo "ok: 68-uuid-plus-dup (rewrite and check both non-zero, untouched)"

# 69: a malformed instant (month 13) is rejected before any write in
# both modes.
cp "$HERE/cases/69-inst-bad/deps.edn" "$TMP/69.edn"
md5_before=$(md5 -q "$TMP/69.edn" 2>/dev/null || md5sum "$TMP/69.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/69.edn" \
  > "$TMP/69.stdout" 2>&1
[ "$?" != 0 ] || fail "69-inst-bad: exit 0, want non-zero"
grep -q "invalid instant" "$TMP/69.stdout" || fail "69-inst-bad: no invalid-instant report"
md5_after=$(md5 -q "$TMP/69.edn" 2>/dev/null || md5sum "$TMP/69.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "69-inst-bad: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/69-inst-bad/deps.edn" > "$TMP/69c" 2>&1
[ "$?" != 0 ] || fail "69-inst-bad check: exit 0, want non-zero"
echo "ok: 69-inst-bad (rewrite and check both non-zero, untouched)"

# 70: a malformed UUID (doubled sign) is rejected before any write in
# both modes.
cp "$HERE/cases/70-uuid-bad/deps.edn" "$TMP/70.edn"
md5_before=$(md5 -q "$TMP/70.edn" 2>/dev/null || md5sum "$TMP/70.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/70.edn" \
  > "$TMP/70.stdout" 2>&1
[ "$?" != 0 ] || fail "70-uuid-bad: exit 0, want non-zero"
grep -q "invalid uuid" "$TMP/70.stdout" || fail "70-uuid-bad: no invalid-uuid report"
md5_after=$(md5 -q "$TMP/70.edn" 2>/dev/null || md5sum "$TMP/70.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "70-uuid-bad: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/70-uuid-bad/deps.edn" > "$TMP/70c" 2>&1
[ "$?" != 0 ] || fail "70-uuid-bad check: exit 0, want non-zero"
echo "ok: 70-uuid-bad (rewrite and check both non-zero, untouched)"

# 71: a year-plus-offset instant and midnight are different instants,
# so the dead pin is rewritten normally. --check 1 -> rewrite 0 ->
# re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/71-inst-zone-year-keep/deps.edn" > "$TMP/71c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/71c1"; fail "71-inst-zone-year-keep check dirty: want exit 1"; }
cp "$HERE/cases/71-inst-zone-year-keep/deps.edn" "$TMP/71.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/71.edn" \
  > "$TMP/71.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/71.stdout"; fail "71-inst-zone-year-keep: want exit 0"; }
diff -u "$HERE/cases/71-inst-zone-year-keep/expected.edn" "$TMP/71.edn" \
  || fail "71-inst-zone-year-keep: output differs from expected.edn"
grep -F '#inst "2024-05:00" :a' "$TMP/71.edn" > /dev/null \
  || fail "71-inst-zone-year-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/71.edn" \
  > "$TMP/71b.stdout" 2>&1
[ "$?" = 2 ] || fail "71-inst-zone-year-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/71.edn" > "$TMP/71c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/71c2"; fail "71-inst-zone-year-keep check clean: want exit 0"; }
echo "ok: 71-inst-zone-year-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 72: a month-plus-offset instant and midnight are different instants,
# so the dead pin is rewritten normally. --check 1 -> rewrite 0 ->
# re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/72-inst-zone-month-keep/deps.edn" > "$TMP/72c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/72c1"; fail "72-inst-zone-month-keep check dirty: want exit 1"; }
cp "$HERE/cases/72-inst-zone-month-keep/deps.edn" "$TMP/72.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/72.edn" \
  > "$TMP/72.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/72.stdout"; fail "72-inst-zone-month-keep: want exit 0"; }
diff -u "$HERE/cases/72-inst-zone-month-keep/expected.edn" "$TMP/72.edn" \
  || fail "72-inst-zone-month-keep: output differs from expected.edn"
grep -F '#inst "2024-01-05:00" :a' "$TMP/72.edn" > /dev/null \
  || fail "72-inst-zone-month-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/72.edn" \
  > "$TMP/72b.stdout" 2>&1
[ "$?" = 2 ] || fail "72-inst-zone-month-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/72.edn" > "$TMP/72c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/72c2"; fail "72-inst-zone-month-keep check clean: want exit 0"; }
echo "ok: 72-inst-zone-month-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 73: a year-plus-offset instant and its full UTC notation are the same
# key: rejected before any write in both modes.
cp "$HERE/cases/73-inst-zone-year-dup/deps.edn" "$TMP/73.edn"
md5_before=$(md5 -q "$TMP/73.edn" 2>/dev/null || md5sum "$TMP/73.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/73.edn" \
  > "$TMP/73.stdout" 2>&1
[ "$?" != 0 ] || fail "73-inst-zone-year-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/73.stdout" || fail "73-inst-zone-year-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/73.edn" 2>/dev/null || md5sum "$TMP/73.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "73-inst-zone-year-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/73-inst-zone-year-dup/deps.edn" > "$TMP/73c" 2>&1
[ "$?" != 0 ] || fail "73-inst-zone-year-dup check: exit 0, want non-zero"
echo "ok: 73-inst-zone-year-dup (rewrite and check both non-zero, untouched)"

# 74: a month-plus-offset instant and its full UTC notation are the same
# key: rejected before any write in both modes.
cp "$HERE/cases/74-inst-zone-month-dup/deps.edn" "$TMP/74.edn"
md5_before=$(md5 -q "$TMP/74.edn" 2>/dev/null || md5sum "$TMP/74.edn" | cut -d' ' -f1)
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/74.edn" \
  > "$TMP/74.stdout" 2>&1
[ "$?" != 0 ] || fail "74-inst-zone-month-dup: exit 0, want non-zero"
grep -q "duplicate map key" "$TMP/74.stdout" || fail "74-inst-zone-month-dup: no duplicate report"
md5_after=$(md5 -q "$TMP/74.edn" 2>/dev/null || md5sum "$TMP/74.edn" | cut -d' ' -f1)
[ "$md5_before" = "$md5_after" ] || fail "74-inst-zone-month-dup: file was modified"
python3 "$SCRIPT" --check "$HERE/cases/74-inst-zone-month-dup/deps.edn" > "$TMP/74c" 2>&1
[ "$?" != 0 ] || fail "74-inst-zone-month-dup check: exit 0, want non-zero"
echo "ok: 74-inst-zone-month-dup (rewrite and check both non-zero, untouched)"

# 75: a year-plus-positive-offset instant and midnight are different
# instants, so the dead pin is rewritten normally. --check 1 -> rewrite 0
# -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/75-inst-zone-plus-keep/deps.edn" > "$TMP/75c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/75c1"; fail "75-inst-zone-plus-keep check dirty: want exit 1"; }
cp "$HERE/cases/75-inst-zone-plus-keep/deps.edn" "$TMP/75.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/75.edn" \
  > "$TMP/75.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/75.stdout"; fail "75-inst-zone-plus-keep: want exit 0"; }
diff -u "$HERE/cases/75-inst-zone-plus-keep/expected.edn" "$TMP/75.edn" \
  || fail "75-inst-zone-plus-keep: output differs from expected.edn"
grep -F '#inst "2024+05:00" :a' "$TMP/75.edn" > /dev/null \
  || fail "75-inst-zone-plus-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/75.edn" \
  > "$TMP/75b.stdout" 2>&1
[ "$?" = 2 ] || fail "75-inst-zone-plus-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/75.edn" > "$TMP/75c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/75c2"; fail "75-inst-zone-plus-keep check clean: want exit 0"; }
echo "ok: 75-inst-zone-plus-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 76: a full date with a negative offset and midnight UTC are different
# instants, so the dead pin is rewritten normally. --check 1 -> rewrite 0
# -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/76-inst-zone-neg-keep/deps.edn" > "$TMP/76c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/76c1"; fail "76-inst-zone-neg-keep check dirty: want exit 1"; }
cp "$HERE/cases/76-inst-zone-neg-keep/deps.edn" "$TMP/76.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/76.edn" \
  > "$TMP/76.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/76.stdout"; fail "76-inst-zone-neg-keep: want exit 0"; }
diff -u "$HERE/cases/76-inst-zone-neg-keep/expected.edn" "$TMP/76.edn" \
  || fail "76-inst-zone-neg-keep: output differs from expected.edn"
grep -F '#inst "2024-01-01T00:00:00-05:00" :a' "$TMP/76.edn" > /dev/null \
  || fail "76-inst-zone-neg-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/76.edn" \
  > "$TMP/76b.stdout" 2>&1
[ "$?" = 2 ] || fail "76-inst-zone-neg-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/76.edn" > "$TMP/76c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/76c2"; fail "76-inst-zone-neg-keep check clean: want exit 0"; }
echo "ok: 76-inst-zone-neg-keep (check 1, rewrite 0, idempotent 2, check 0)"

# 77: a full time with a positive offset and midnight UTC are different
# instants, so the dead pin is rewritten normally. --check 1 -> rewrite 0
# -> re-run 2 -> --check 0.
python3 "$SCRIPT" --check "$HERE/cases/77-inst-zone-pos-keep/deps.edn" > "$TMP/77c1" 2>&1
[ "$?" = 1 ] || { cat "$TMP/77c1"; fail "77-inst-zone-pos-keep check dirty: want exit 1"; }
cp "$HERE/cases/77-inst-zone-pos-keep/deps.edn" "$TMP/77.edn"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/77.edn" \
  > "$TMP/77.stdout" 2>&1
[ "$?" = 0 ] || { cat "$TMP/77.stdout"; fail "77-inst-zone-pos-keep: want exit 0"; }
diff -u "$HERE/cases/77-inst-zone-pos-keep/expected.edn" "$TMP/77.edn" \
  || fail "77-inst-zone-pos-keep: output differs from expected.edn"
grep -F '#inst "2024-01-01T05:00:00+01:00" :a' "$TMP/77.edn" > /dev/null \
  || fail "77-inst-zone-pos-keep: tag notation was changed"
python3 "$SCRIPT" --sha "$SHA" --kotoba-repo "$KOTO" "$TMP/77.edn" \
  > "$TMP/77b.stdout" 2>&1
[ "$?" = 2 ] || fail "77-inst-zone-pos-keep re-run: want exit 2"
python3 "$SCRIPT" --check "$TMP/77.edn" > "$TMP/77c2" 2>&1
[ "$?" = 0 ] || { cat "$TMP/77c2"; fail "77-inst-zone-pos-keep check clean: want exit 0"; }
echo "ok: 77-inst-zone-pos-keep (check 1, rewrite 0, idempotent 2, check 0)"

# bb oracle: every new valid EDN file reads cleanly under Babashka.
for f in 28-ns-coord/deps.edn 28-ns-coord/expected.edn \
         29-ns-depmaps/deps.edn 29-ns-depmaps/expected.edn \
         33-distinct-keys/deps.edn 33-distinct-keys/expected.edn \
         34-nested-discard/deps.edn 35-crlf/deps.edn 35-crlf/expected.edn \
         36-underscore-keys/deps.edn 36-underscore-keys/expected.edn \
         41-ns-underscore-valid/deps.edn 41-ns-underscore-valid/expected.edn \
         42-octal-valid/deps.edn 42-octal-valid/expected.edn \
         48-decimal-valid/deps.edn 48-decimal-valid/expected.edn \
         51-float-keep/deps.edn 51-float-keep/expected.edn \
         52-ratio-keep/deps.edn 52-ratio-keep/expected.edn \
         53-neg-keep/deps.edn 53-neg-keep/expected.edn \
         54-negexp-keep/deps.edn 54-negexp-keep/expected.edn \
         59-uuid-keep/deps.edn 59-uuid-keep/expected.edn \
         61-inst-keep/deps.edn 61-inst-keep/expected.edn \
         63-meta-ns-keep/deps.edn 63-meta-ns-keep/expected.edn \
         64-inst-partial-keep/deps.edn 64-inst-partial-keep/expected.edn \
         65-inst-partial-keep2/deps.edn 65-inst-partial-keep2/expected.edn \
         71-inst-zone-year-keep/deps.edn 71-inst-zone-year-keep/expected.edn \
         72-inst-zone-month-keep/deps.edn 72-inst-zone-month-keep/expected.edn \
         75-inst-zone-plus-keep/deps.edn 75-inst-zone-plus-keep/expected.edn \
         76-inst-zone-neg-keep/deps.edn 76-inst-zone-neg-keep/expected.edn \
         77-inst-zone-pos-keep/deps.edn 77-inst-zone-pos-keep/expected.edn; do
  bb -e "(clojure.edn/read-string (slurp \"$HERE/cases/$f\"))" \
    > /dev/null 2>&1 || fail "bb cannot read new valid fixture $f"
done
echo "ok: bb reads all new valid fixtures"

# bb oracle: duplicate keys, duplicate set elements, odd maps and broken
# discards are rejected by Babashka too (exit non-zero, like the script).
for f in 07-malformed/deps.edn 26-malformed-string/deps.edn \
         27-malformed-oddmap/deps.edn 30-dup-key/deps.edn \
         31-dup-expanded/deps.edn 32-dup-set/deps.edn \
         37-dup-vec-list-map/deps.edn 38-dup-vec-list-set/deps.edn \
         39-dup-int-bigint/deps.edn 40-dup-string-escape/deps.edn \
         43-octal-dup/deps.edn 44-bad-octal/deps.edn \
         45-hex-dup/deps.edn 46-radix-dup/deps.edn 47-num-set-dup/deps.edn \
         49-float-exp-dup/deps.edn 50-float-dot-dup/deps.edn \
         55-neg-dup/deps.edn 56-plus-dup/deps.edn 57-zero-dup/deps.edn \
         58-uuid-dup/deps.edn 60-inst-dup/deps.edn 62-meta-ns-dup/deps.edn \
         66-inst-partial-dup/deps.edn 67-inst-hour-dup/deps.edn \
         68-uuid-plus-dup/deps.edn 69-inst-bad/deps.edn 70-uuid-bad/deps.edn \
         73-inst-zone-year-dup/deps.edn 74-inst-zone-month-dup/deps.edn; do
  bb -e "(clojure.edn/read-string (slurp \"$HERE/cases/$f\"))" \
    > /dev/null 2>&1 && fail "bb unexpectedly reads invalid fixture $f"
done
echo "ok: bb rejects all invalid fixtures"

echo "ALL FIXTURE TESTS PASSED"
