#!/usr/bin/env python3
"""oracle-deps-rewrite.py — redirect deleted kotoba-lang repo pins at the kotoba monorepo.

Usage:
  oracle-deps-rewrite.py [--sha SHA] --kotoba-repo PATH <deps.edn>
  oracle-deps-rewrite.py --check <deps.edn>

Rewrite mode (default): every git pin in <deps.edn> that names a deleted
kotoba-lang repo is redirected to the single monorepo pin, keeping the lib
NAME and changing only :git/url / :git/sha / :deps/root:

    <name as-is> {:git/url "https://github.com/kotoba-lang/kotoba"
                  :git/sha "<SHA>" :deps/root "lib/<root>"}

A pin is rewritten when its coordinate is dead: a :git/url at
github.com/kotoba-lang/<name> with <name> not in {kotoba, amu}, a bare
:git/sha or :sha (whose default URL points at a deleted repo), or — only for
artifacts named via --rewrite-local-roots — a :local/root sibling pin.
Monorepo-URL pins at an older sha are normalized to --sha (single sha);
extern-sha pins that resolve (e.g. kotoba-core-contracts@b94158f, alive)
are left alone. amu itself is never touched (frozen).

Two gitlibs checkouts of the same repo+sha cannot share :local/root libs
("No known ancestor relationship between local versions"), so every alias
whose basis holds 2+ monorepo checkouts (:test, and every alias pulling amu)
gets an :override-deps entry pinning its whole reachable closure to the same
sha — one git coordinate per lib. The closure is walked at run time from the
monorepo at --sha (lib/catalog.edn + lib/*/deps.edn), never from a
hand-maintained table. Top-level :deps and top-level :override-deps do not
survive an alias with :replace-deps (verified with the Clojure CLI), hence
alias level. Existing :override-deps maps are merged, not replaced.

--check mode changes nothing and exits 1 when any dead kotoba-lang repo URL
or any bare :git/sha/:sha on a kotoba-lang/gftd lib (except amu) remains;
it needs no monorepo and is CI-safe. Suitable as a ci.yml oracle-job step
(run:, no new actions/permissions/secrets).

Metadata source for rewrite mode: --kotoba-repo PATH, either a kotoba git
checkout (uses `git -C PATH show SHA:lib/...`) or a plain directory tree
with lib/catalog.edn + lib/*/deps.edn (used by the fixture tests).
Prepare a small metadata view with e.g.:
  git clone --filter=blob:none --depth 1 --no-checkout URL kotoba-meta
  git -C kotoba-meta fetch --depth 1 origin <SHA>

Exit codes: 0 = rewritten (or check clean); 1 = --check found problems;
2 = rewrite had nothing to do (idempotent); 3 = usage/error (input left
untouched — the file is only replaced atomically at the very end).

The only extern-sha upgrade is documented in EXTRA_OSAHO_LIBS/EXPECT:
any walked lib pinning osaho at a monorepo-URL sha other than --sha (e.g.
shitsuke or jp-go-digital-design-system pinning osaho@b94158f, whose own
graph names deleted kotoba-core-contracts.git via a bare sha, unresolvable)
must match the documented pin exactly, else the script exits loudly;
osaho/kotoba-hir/security are then walked at the single sha like everything
else. Extern pins that resolve (e.g. kotoba-core-contracts@b94158f, alive)
are left alone.
"""
import argparse
import difflib
import os
import subprocess
import sys
import tempfile
from decimal import Decimal
from fractions import Fraction

DEFAULT_SHA = "ee75001ee44a9b793602d1549e5e977c4562a5fe"
MONO_URL = "https://github.com/kotoba-lang/kotoba"
AMU_LIBS = ("io.github.kotoba-lang/amu", "kotoba-lang/amu")

# Documented extern-sha upgrade: osaho pinned off-sha (monorepo URL) by any
# walked lib (shitsuke, jp-go-digital-design-system, ...). That extern
# revision's own graph names the deleted kotoba-lang/kotoba-core-contracts.git
# via a bare sha, so any basis containing it cannot resolve; osaho at the
# pinned sha is clean. A mismatch with the documented pin exits loudly.
EXTRA_OSAHO_LIBS = ["io.github.kotoba-lang/osaho",
                    "io.github.kotoba-lang/kotoba-hir",
                    "io.github.kotoba-lang/security"]
EXTRA_OSAHO_EXPECT = {"url": MONO_URL + ".git",
                      "sha": "b94158fd48ec541b70d3c455912a06f407537ddc",
                      "root": "lib/kotoba.osaho"}

# Artifacts that also appear under the gftd/ group: emit the override under
# both groups (the unused one is inert). Determined per run from the target
# file: any artifact referenced as gftd/<art> is dual-emitted.


def _git_env():
    env = dict(os.environ)
    # abort stalled on-demand blob fetches instead of hanging forever;
    # the caller retries the whole run (fetched objects stay cached).
    env.setdefault("GIT_HTTP_LOW_SPEED_LIMIT", "1000")
    env.setdefault("GIT_HTTP_LOW_SPEED_TIME", "60")
    return env


def _read_tree_file(repo, sha, path):
    """Read lib/catalog.edn or lib/<x>/deps.edn from a git checkout or dir tree."""
    if os.path.isdir(os.path.join(repo, ".git")):
        r = subprocess.run(["git", "-C", repo, "show", "%s:%s" % (sha, path)],
                           capture_output=True, text=True, env=_git_env())
        if r.returncode != 0:
            return None
        return r.stdout
    try:
        with open(os.path.join(repo, path), "rb") as f:
            return f.read().decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None


# ---------------------------------------------------------------------------
# Pure-Python EDN lexer + position-span AST (single source of truth).
#
# Standard library only. Whitespace, `,` and `;[^\n]*` comments are trivia
# skipped between tokens. `{`, `}`, `[`, `]`, `(`, `)`, `"`, `;`, whitespace
# and `,` terminate a symbol/keyword immediately, so `:git/url"..."` lexes
# as a keyword token followed by a string token with no gap required.
# Every node keeps its (start, end) offsets into the source text.
# ---------------------------------------------------------------------------

_TERM = set(" \t\r\n,{}[]()\";#^")

# Terminators for the `#:ns` namespace token: `#` and `:` stay inside the
# token (bb reads `#:a#:b{...}` with ns `a#:b`), everything else that ends
# an EDN token ends it (`(`/`)`/`[`/`]`/quotes/comments/`^`/char-quote too).
_NS_TERM = set(" \t\r\n,{}[]()\";^\\")


class EdnParseError(ValueError):
    """Any malformed EDN: unterminated string, unbalanced brackets, odd map."""


class EdnNode:
    __slots__ = ("start", "end")

    def __init__(self, start, end):
        self.start = start
        self.end = end


class EdnString(EdnNode):
    __slots__ = ("value",)

    def __init__(self, value, start, end):
        EdnNode.__init__(self, start, end)
        self.value = value


class EdnKeyword(EdnNode):
    __slots__ = ("name",)

    def __init__(self, name, start, end):
        EdnNode.__init__(self, start, end)
        self.name = name


class EdnSymbol(EdnNode):
    __slots__ = ("name",)

    def __init__(self, name, start, end):
        EdnNode.__init__(self, start, end)
        self.name = name


class EdnAtom(EdnNode):
    """Numbers, booleans, nil and character literals (kept as raw text)."""
    __slots__ = ("text",)

    def __init__(self, text, start, end):
        EdnNode.__init__(self, start, end)
        self.text = text


class EdnMap(EdnNode):
    __slots__ = ("entries", "ns")

    def __init__(self, entries, start, end, ns=None):
        EdnNode.__init__(self, start, end)
        self.entries = entries  # list of (key, value) nodes
        # Namespaced-map prefix from `#:ns{...}` (None for a plain map).
        # Only this map's DIRECT keys are qualified by it; nested maps,
        # sets, vectors and values never inherit it (matches bb/clojure.edn).
        self.ns = ns


class EdnVec(EdnNode):
    __slots__ = ("items",)

    def __init__(self, items, start, end):
        EdnNode.__init__(self, start, end)
        self.items = items


class EdnList(EdnNode):
    __slots__ = ("items",)

    def __init__(self, items, start, end):
        EdnNode.__init__(self, start, end)
        self.items = items


class EdnSet(EdnNode):
    __slots__ = ("items",)

    def __init__(self, items, start, end):
        EdnNode.__init__(self, start, end)
        self.items = items


class EdnTagged(EdnNode):
    __slots__ = ("tag", "form")

    def __init__(self, tag, form, start, end):
        EdnNode.__init__(self, start, end)
        self.tag = tag
        self.form = form


class EdnMeta(EdnNode):
    __slots__ = ("meta", "form")

    def __init__(self, meta, form, start, end):
        EdnNode.__init__(self, start, end)
        self.meta = meta
        self.form = form


_SKIPPED = object()  # marker for a `#_`-discarded form (yields no value)

_ESCAPES = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f",
            "n": "\n", "r": "\r", "t": "\t"}


def _looks_like_float(s):
    """Double shapes, parsed to float values for comparison.

    digits.digits, digits. and exponent floats (1e3, 1.e3, 1.5e-3) all
    read as Doubles in clojure.edn (bb/JVM verified: 1e0 equates 1.0),
    so every shape here parses to a Python float (same IEEE-754 double).
    """
    i = 0
    while i < len(s) and s[i] in "0123456789":
        i += 1
    if i == 0:
        return False
    if i < len(s) and s[i] == ".":
        i += 1
        while i < len(s) and s[i] in "0123456789":
            i += 1
        if i == len(s):
            return True
    if i < len(s) and s[i] in "eE":
        i += 1
        if i < len(s) and s[i] in "+-":
            i += 1
        j = i
        while j < len(s) and s[j] in "0123456789":
            j += 1
        return j > i and j == len(s)
    return False


class _BadNum(EdnParseError):
    """A digit-led token clojure.edn rejects as a malformed number."""


_HEX_DIGITS = "0123456789abcdefABCDEF"
_OCT_DIGITS = "01234567"
_ALNUM_ASCII = ("0123456789abcdefghijklmnopqrstuvwxyz"
                "ABCDEFGHIJKLMNOPQRSTUVWXYZ")


def _parse_number(text):
    """("int"|"dec"|"float"|"ratio", value) for a Clojure number, else None.

    The single parse behind validity (read_token turns _BadNum into
    EdnParseError) and comparison (_atom_sort_key equates equal values:
    010N with 8, 0x10N with 16, 1.50M with 1.5M, 1e0 with 1.0, 2/4 with
    1/2). Returns None for bare signs and non-digit starts. Matches
    bb/JVM clojure.edn observably. Integers: optional sign; decimal,
    0-octal, 0x-hex, Nr-radix (2-36, no leading-zero radix, no N suffix —
    with an explicit radix N is an ordinary digit when in range, so 24r1n
    is 47); one trailing uppercase N (BigInt, same value) except with an
    explicit radix; lowercase n never. BigDecimals: optional sign with a
    decimal body (leading zeros allowed: 010M is 10, not octal), optional
    fraction (1.M) and exponent (1e3M, 1.5e-3M), one trailing uppercase M.
    Doubles: digits.digits, digits. and exponent floats (1e3, 1.e3),
    compared by IEEE-754 value with the sign kept (1e0 equates 1.0 but
    not -1.0; -0.0 equates 0.0). Ratios: decimal
    num/den with no inner signs or suffixes (010/2 is 5, decimal parts);
    whole-number ratios reduce to int (4/2 equates 2, 0/5 equates 0).
    Anything else digit-led (08N, 1NN, 10n, 1N2, 1a, 12abc, 1r, 02r101,
    9lives, 1M5, 1MM, 1m, 1NM, 0x1M, 2r11M, 1/-2, 1/0) raises _BadNum.
    """
    s = text
    if s[:1] in ("+", "-"):
        if len(s) == 1:
            return None
        sign = -1 if s[0] == "-" else 1
        s = s[1:]
    else:
        sign = 1
    if not s or s[0] not in "0123456789":
        return None
    # Explicit radix digits[rR]digits (leading-zero radix is invalid: 02r101
    # fails, so a leading 0 never opens a radix form). Strict: N is only a
    # digit here, never a suffix (2r101N fails under radix 2), and M is
    # only a digit when in range (2r11M fails under radix 2).
    if s[0] != "0":
        i = 0
        while i < len(s) and s[i] in "0123456789":
            i += 1
        if i < len(s) and s[i] in "rR":
            radix = int(s[:i])
            digits = s[i + 1:]
            if radix < 2 or radix > 36 or not digits:
                raise _BadNum(text)
            for c in digits:
                if c not in _ALNUM_ASCII:
                    raise _BadNum(text)
            try:
                return ("int", sign * int(digits, radix))
            except ValueError:
                raise _BadNum(text)
    # Hex 0x...: strict; one trailing N allowed, M never (0x1M fails).
    if s[:2] in ("0x", "0X"):
        digits = s[2:]
        if digits.endswith("N"):
            digits = digits[:-1]
        if not digits or any(c not in _HEX_DIGITS for c in digits):
            raise _BadNum(text)
        return ("int", sign * int(digits, 16))
    # BigDecimal bodyM: decimal body (leading zeros are decimal here, so
    # 010M is 10), optional fraction and exponent; single uppercase M.
    if s.endswith("M"):
        body = s[:-1]
        if body and (all(c in "0123456789" for c in body)
                     or _looks_like_float(body)):
            return ("dec", Decimal(text[:-1]))
        raise _BadNum(text)
    # Ratio num/den: decimal parts only (010/2 is 5), no inner signs or
    # suffixes; whole-number ratios reduce to int (4/2 equates 2).
    if "/" in s:
        parts = s.split("/")
        if (len(parts) == 2 and parts[0] and parts[1]
                and all(c in "0123456789" for c in parts[0])
                and all(c in "0123456789" for c in parts[1])):
            den = int(parts[1])
            if den == 0:
                raise _BadNum(text)
            q = Fraction(sign * int(parts[0]), den)
            if q.denominator == 1:
                return ("int", q.numerator)
            return ("ratio", q)
        raise _BadNum(text)
    # Doubles: digits.digits, digits. and exponent floats, compared by
    # IEEE-754 value with the sign kept (1e0 equates 1.0 but not -1.0;
    # 1.0 and 2e0 stay distinct; -0.0 equates 0.0 like the reader).
    if _looks_like_float(s):
        return ("float", sign * float(s))
    # Leading 0 with length > 1 is octal; one trailing N allowed.
    if len(s) > 1 and s[0] == "0":
        digits = s[:-1] if s.endswith("N") else s
        if not digits or any(c not in _OCT_DIGITS for c in digits):
            raise _BadNum(text)
        return ("int", sign * int(digits, 8))
    # Decimal: digits with at most one trailing N. Any other N/n or junk
    # is malformed, matching the reader (1NN, 10n, 1N2, 1a, 12abc fail).
    if "N" in s or "n" in s:
        if (s.endswith("N") and len(s) > 1
                and all(c in "0123456789" for c in s[:-1])):
            return ("int", sign * int(s[:-1]))
        raise _BadNum(text)
    if all(c in "0123456789" for c in s):
        return ("int", sign * int(s))
    raise _BadNum(text)


def _parse_uuid(text):
    """(msb, lsb) value of a #uuid string.

    The single parse behind validity and comparison: short groups are
    zero-padded, case is insignificant, one leading + per group is
    accepted (1-1-1-1-+1 reads as all-ones); over-long input and non-hex,
    empty or missing components are rejected — matching bb/JVM
    clojure.edn observably (including its <= 36 character limit and Java
    long wrap-around on wide-but-fitting groups). Raises EdnParseError.
    """
    if len(text) > 36:
        raise EdnParseError("invalid uuid: %s" % text)
    parts = text.split("-")
    if len(parts) != 5:
        raise EdnParseError("invalid uuid: %s" % text)
    vals = []
    for part in parts:
        if part[:1] == "+":
            part = part[1:]
        if not part or any(c not in _HEX_DIGITS for c in part):
            raise EdnParseError("invalid uuid: %s" % text)
        val = int(part, 16)
        if val > 0x7FFFFFFFFFFFFFFF:
            raise EdnParseError("invalid uuid: %s" % text)
        vals.append(val)
    mask = 0xFFFFFFFFFFFFFFFF
    msb = vals[0]
    msb = ((msb << 16) | vals[1]) & mask
    msb = ((msb << 16) | vals[2]) & mask
    lsb = ((vals[3] << 48) | vals[4]) & mask
    return (msb, lsb)


def _days_from_civil(year, month, day):
    """Days since 1970-01-01 for a proleptic Gregorian date."""
    y = year - (1 if month <= 2 else 0)
    era = (y // 400) if y >= 0 else ((y - 399) // 400)
    yoe = y - era * 400
    doy = (153 * (month + (-3 if month > 2 else 9)) + 2) // 5 + day - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def _days_from_civil_julian(year, month, day):
    """Days since 1970-01-01 counting Julian days (every 4th year leap).

    Used for pre-cutover instants, matching the hybrid calendar that
    bb/JVM clojure.edn observably follows (0000-01-01 counts -719530).
    """
    a = (14 - month) // 12
    y = year + 4800 - a
    m = month + 12 * a - 3
    jdn = day + (153 * m + 2) // 5 + 365 * y + y // 4 - 32083
    return jdn - 2440588


def _parse_inst(text):
    """Epoch milliseconds of a #inst string.

    The single parse behind validity and comparison: a year, optional
    -MM, optional -DD, optional T time (HH, optional :mm, optional :ss
    with leap 60 only at minute 59, optional fraction of any length
    truncated to millis) and optional zone (Z or +-HH:MM, allowed after
    any date or time part); a bare zone right after the year or
    year-month is an offset, not a month/day (2024-05:00 and
    2024-01-05:00 both shift 2024-01-01). No signs, no padding shortcuts.
    Day counts follow the hybrid calendar bb/JVM observably use: the
    cutover gap 1582-10-05..14 rolls forward 10 days, earlier dates count
    Julian days, later dates proleptic Gregorian days. Anything else
    raises EdnParseError.
    """
    digs = "0123456789"

    def bad():
        raise EdnParseError("invalid instant: %s" % text)

    def num2(part):
        if len(part) != 2 or part[0] not in digs or part[1] not in digs:
            bad()
        return (ord(part[0]) - 48) * 10 + (ord(part[1]) - 48)

    if len(text) < 4 or any(c not in digs for c in text[0:4]):
        bad()
    year = int(text[0:4])
    mon = day = 1
    rest = text[4:]
    off = 0

    def take_bare_zone(s):
        # A bare zone right after the year (or year-month) is an offset,
        # not a month/day: 2024-05:00 and 2024-01-05:00 both shift
        # 2024-01-01. Returns (offset, rest).
        if len(s) == 6 and s[0] in "+-" and s[3] == ":":
            oh, om = num2(s[1:3]), num2(s[4:6])
            if oh > 23 or om > 59:
                bad()
            return (oh * 3600 + om * 60) * (1 if s[0] == "+" else -1), ""
        return 0, s

    off, rest = take_bare_zone(rest)
    # Optional -MM, then optional -DD; each dash needs two digits.
    if rest[:1] == "-":
        if len(rest) < 3:
            bad()
        mon = num2(rest[1:3])
        if not 1 <= mon <= 12:
            bad()
        rest = rest[3:]
        off, rest = take_bare_zone(rest)
        if rest[:1] == "-":
            if len(rest) < 3:
                bad()
            day = num2(rest[1:3])
            rest = rest[3:]
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    dim = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    if not 1 <= day <= dim[mon - 1]:
        bad()
    hh = mm = ss = ms = 0
    # Optional T time: HH, optional :mm, optional :ss with optional
    # fraction; anything else here must start a zone or end the string.
    if rest[:1] == "T":
        if len(rest) < 3:
            bad()
        hh = num2(rest[1:3])
        if hh > 23:
            bad()
        rest = rest[3:]
        if rest[:1] == ":":
            if len(rest) < 3:
                bad()
            mm = num2(rest[1:3])
            if mm > 59:
                bad()
            rest = rest[3:]
            if rest[:1] == ":":
                if len(rest) < 3:
                    bad()
                ss = num2(rest[1:3])
                if ss > (60 if mm == 59 else 59):
                    bad()
                rest = rest[3:]
                if rest[:1] == ".":
                    j = 1
                    while j < len(rest) and rest[j] in digs:
                        j += 1
                    frac = rest[1:j]
                    if not frac:
                        bad()
                    ms = int((frac + "000")[:3])
                    rest = rest[j:]
    elif rest and rest[0] not in "Z+-":
        bad()
    # Optional zone after any date or time part.
    if rest:
        if rest == "Z":
            rest = ""
        elif rest[0] in "+-" and len(rest) == 6 and rest[3] == ":":
            oh, om = num2(rest[1:3]), num2(rest[4:6])
            if oh > 23 or om > 59:
                bad()
            off = (oh * 3600 + om * 60) * (1 if rest[0] == "+" else -1)
            rest = ""
        else:
            bad()
    if rest:
        bad()
    if (year, mon, day) < (1582, 10, 15):
        if (year, mon, day) >= (1582, 10, 5):
            day += 10
            days = _days_from_civil(year, mon, day)
        else:
            days = _days_from_civil_julian(year, mon, day)
    else:
        days = _days_from_civil(year, mon, day)
    return ((days * 86400 + hh * 3600 + mm * 60 + ss - off) * 1000 + ms)


class _Parser:
    def __init__(self, text):
        self.text = text
        self.n = len(text)
        self.pos = 0

    def fail(self, msg):
        line = self.text.count("\n", 0, self.pos) + 1
        raise EdnParseError("%s at line %d (offset %d)" % (msg, line, self.pos))

    def skip_trivia(self):
        while self.pos < self.n:
            c = self.text[self.pos]
            if c in " \t\r\n,":
                self.pos += 1
            elif c == ";":
                while self.pos < self.n and self.text[self.pos] != "\n":
                    self.pos += 1
            else:
                break

    def read_forms(self):
        forms = []
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                return forms
            if self.text[self.pos] in "}])":
                self.fail("unexpected %r" % self.text[self.pos])
            form = self.read_form()
            if form is not _SKIPPED:
                forms.append(form)

    def read_form(self):
        self.skip_trivia()
        if self.pos >= self.n:
            self.fail("unexpected end of input")
        c = self.text[self.pos]
        if c == "{":
            return self.read_map()
        if c == "[":
            return self.read_seq("[", "]", EdnVec)
        if c == "(":
            return self.read_seq("(", ")", EdnList)
        if c == '"':
            return self.read_string()
        if c == "#":
            return self.read_dispatch()
        if c == "^":
            return self.read_meta()
        if c == "\\":
            return self.read_char()
        if c in "}])":
            self.fail("unexpected %r" % c)
        return self.read_token()

    def read_map(self):
        start = self.pos
        self.pos += 1
        entries = []
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                self.fail("unclosed `{`")
            if self.text[self.pos] == "}":
                self.pos += 1
                return EdnMap(entries, start, self.pos)
            key = self.read_form()
            if key is _SKIPPED:
                continue
            while True:
                self.skip_trivia()
                if self.pos >= self.n:
                    self.fail("unclosed `{`")
                if self.text[self.pos] == "}":
                    self.fail("map literal must contain an even number of forms")
                val = self.read_form()
                if val is _SKIPPED:
                    continue
                entries.append((key, val))
                break

    def read_seq(self, opener, closer, cls):
        start = self.pos
        self.pos += 1
        items = []
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                self.fail("unclosed `%s`" % opener)
            if self.text[self.pos] == closer:
                self.pos += 1
                return cls(items, start, self.pos)
            form = self.read_form()
            if form is not _SKIPPED:
                items.append(form)

    def read_set(self):
        # read_dispatch already consumed `#`; pos is at `{`.
        start = self.pos - 1
        self.pos += 1  # consume `{`
        items = []
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                self.fail("unclosed `#{`")
            if self.text[self.pos] == "}":
                self.pos += 1
                return EdnSet(items, start, self.pos)
            form = self.read_form()
            if form is not _SKIPPED:
                items.append(form)

    def read_dispatch(self):
        start = self.pos
        self.pos += 1
        if self.pos >= self.n:
            self.fail("orphan `#`")
        c = self.text[self.pos]
        if c == "_":
            self.pos += 1
            # One `#_` discards the next live form; a nested `#_`-discard
            # is consumed first, so N consecutive `#_` discard N forms
            # (each `#_` re-invokes the form reader, matching bb/clojure.edn:
            # `#_ #_ :a :b :c` keeps `:c`). A missing form (EOF or a
            # closing bracket) is malformed.
            while True:
                self.skip_trivia()
                if self.pos >= self.n or self.text[self.pos] in "}])":
                    self.fail("orphan `#_`")
                if self.read_form() is not _SKIPPED:
                    return _SKIPPED
        if c == ":":
            return self.read_ns_map()
        if c == "{":
            return self.read_set()
        j = self.pos
        while j < self.n and self.text[j] not in _TERM:
            j += 1
        tag = self.text[self.pos:j]
        if not tag:
            self.fail("orphan `#`")
        self.pos = j
        self.skip_trivia()
        if self.pos >= self.n or self.text[self.pos] in "}])":
            self.fail("orphan tag `#%s`" % tag)
        form = self.read_form()
        if form is _SKIPPED:
            self.fail("orphan tag `#%s`" % tag)
        return EdnTagged(tag, form, start, self.pos)

    def read_ns_map(self):
        """Parse `#:ns{...}` into an EdnMap with ns set (span covers `#:`).

        Matches bb/clojure.edn observably: between `#:` and the namespace,
        whitespace, commas, `;`-comments and `#_`-discards are allowed; the
        namespace runs to the next delimiter (`#` and `:` stay inside it, so
        `#:a#:b{...}` binds ns `a#:b`); between the namespace and the map only
        whitespace and commas are skipped (a comment or `#_` there is
        malformed); the map itself must be a literal `{...}`. Direct keys are
        qualified at lookup time via expand_key (values never are).
        """
        start = self.pos - 1  # include the leading `#`
        self.pos += 1  # consume `:`
        # Gap before the namespace: full trivia plus `#_`-discards.
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                self.fail("orphan `#:`")
            if self.text.startswith("#_", self.pos):
                # `#_` always opens a discard in dispatch position; consume
                # the discarded form and keep skipping toward the namespace.
                self.pos += 2
                while True:
                    self.skip_trivia()
                    if self.pos >= self.n or self.text[self.pos] in "}])":
                        self.fail("orphan `#_`")
                    if self.read_form() is not _SKIPPED:
                        break
                continue
            break
        ns_start = self.pos
        while self.pos < self.n and self.text[self.pos] not in _NS_TERM:
            self.pos += 1
        ns = self.text[ns_start:self.pos]
        if (not ns or "/" in ns or ns.startswith(":")
                or _is_ns_number(ns)):
            self.fail("namespaced map must specify a valid namespace")
        # Gap before the map: whitespace and commas only (a `;`-comment or
        # `#_` here is malformed, matching bb/clojure.edn).
        while self.pos < self.n and self.text[self.pos] in " \t\r\n,":
            self.pos += 1
        if self.pos >= self.n or self.text[self.pos] != "{":
            self.fail("namespaced map must specify a map")
        # Parse the brace map inline so the span covers `#:ns{...}`.
        self.pos += 1
        entries = []
        while True:
            self.skip_trivia()
            if self.pos >= self.n:
                self.fail("unclosed `{`")
            if self.text[self.pos] == "}":
                self.pos += 1
                return EdnMap(entries, start, self.pos, ns)
            key = self.read_form()
            if key is _SKIPPED:
                continue
            while True:
                self.skip_trivia()
                if self.pos >= self.n:
                    self.fail("unclosed `{`")
                if self.text[self.pos] == "}":
                    self.fail("map literal must contain an even number of forms")
                val = self.read_form()
                if val is _SKIPPED:
                    continue
                entries.append((key, val))
                break

    def read_meta(self):
        start = self.pos
        self.pos += 1
        self.skip_trivia()
        if self.pos >= self.n or self.text[self.pos] in "}])":
            self.fail("orphan `^`")
        meta = self.read_form()
        if meta is _SKIPPED:
            self.fail("orphan `^`")
        self.skip_trivia()
        if self.pos >= self.n or self.text[self.pos] in "}])":
            self.fail("orphan `^`")
        form = self.read_form()
        if form is _SKIPPED:
            self.fail("orphan `^`")
        return EdnMeta(meta, form, start, self.pos)

    def read_char(self):
        start = self.pos
        self.pos += 1
        j = self.pos
        while j < self.n and self.text[j] not in _TERM:
            j += 1
        if j == self.pos:
            self.fail("orphan `\\`")
        self.pos = j
        return EdnAtom(self.text[start:j], start, self.pos)

    def read_string(self):
        start = self.pos
        self.pos += 1
        buf = []
        while True:
            if self.pos >= self.n:
                self.fail("unterminated string")
            c = self.text[self.pos]
            if c == '"':
                self.pos += 1
                return EdnString("".join(buf), start, self.pos)
            if c == "\\":
                if self.pos + 1 >= self.n:
                    self.fail("unterminated string")
                e = self.text[self.pos + 1]
                if e in _ESCAPES:
                    buf.append(_ESCAPES[e])
                    self.pos += 2
                elif e == "u":
                    h = self.text[self.pos + 2:self.pos + 6]
                    if len(h) != 4:
                        self.fail("bad unicode escape")
                    ok = True
                    for ch in h:
                        if ch not in "0123456789abcdefABCDEF":
                            ok = False
                    if not ok:
                        self.fail("bad unicode escape")
                    buf.append(chr(int(h, 16)))
                    self.pos += 6
                else:
                    self.fail("bad escape `\\%s`" % e)
            else:
                buf.append(c)
                self.pos += 1

    def read_token(self):
        start = self.pos
        while self.pos < self.n and self.text[self.pos] not in _TERM:
            self.pos += 1
        word = self.text[start:self.pos]
        if not word:
            self.fail("unexpected character")
        if word.startswith(":"):
            if len(word) == 1:
                self.fail("orphan `:`")
            return EdnKeyword(word, start, self.pos)
        if word in ("true", "false", "nil"):
            return EdnAtom(word, start, self.pos)
        try:
            num = _parse_number(word)
        except _BadNum:
            self.fail("invalid number: %s" % word)
        if num is not None:
            return EdnAtom(word, start, self.pos)
        return EdnSymbol(word, start, self.pos)


def parse_edn(text):
    """Parse EDN text into top-level forms; `#_`-discarded forms are dropped."""
    forms = _Parser(text).read_forms()
    _check_no_dups(forms)
    return forms


def _is_ns_number(ns):
    """Reject numeric namespaces bb refuses (`#:123{...}`, `#:1e3{...}`)."""
    if not ns:
        return True
    if ns[0].isdigit():
        return True
    if len(ns) > 1 and ns[0] in "+-" and ns[1].isdigit():
        return True
    return False


def expand_key(name, ns):
    """Expanded `:ns/k` or `ns/k` for a direct key of a `#:ns{...}` map.

    Unqualified keys gain the namespace; already-qualified keys keep their
    namespace; map values are never passed through here. `:_/k` and `_/k`
    stay unqualified (`:k`/`k`) only when ns is given (inside a `#:ns{...}`
    map, where `_` opts out of the namespace); in a plain map (ns None)
    `:_/k` keeps its `_` namespace and is distinct from `:k`.
    Matches bb/JVM clojure.edn observably.
    """
    if name.startswith(":"):
        rest = name[1:]
        if "/" in rest:
            head = rest.split("/", 1)[0]
            if head == "_" and ns is not None:
                return ":" + rest.split("/", 1)[1]
            return name
        return ":" + ns + "/" + rest if ns is not None else name
    else:
        if "/" in name:
            head = name.split("/", 1)[0]
            if head == "_" and ns is not None:
                return name.split("/", 1)[1]
            return name
        return ns + "/" + name if ns is not None else name


def _atom_sort_key(text):
    # Type-tagged so Python's `True == 1` / `1 == 1.0` never collapse
    # distinct EDN keys (bb/JVM keep `{1 1, 1.0 2}` and `{true 1, 1 2}`).
    # Numbers use the same parse as validity, so 010N equates 8, 0x10N
    # equates 16, 1.50M equates 1.5M, 1e0 equates 1.0 and 2/4 equates 1/2
    # (bb/JVM reject `{8 :a 010N :b}`); ints, BigDecimals, doubles and
    # ratios stay distinct classes except for whole-number ratios, which
    # reduce to int like the reader (`{4/2 :a 2 :b}` duplicates).
    if text == "true":
        return ("bool", True)
    if text == "false":
        return ("bool", False)
    if text == "nil":
        return ("nil", None)
    # Raises _BadNum on malformed numbers; unreachable after read_token
    # validation, and a clean EdnParseError even if ever reached.
    num = _parse_number(text)
    if num is not None:
        return num
    return ("char", text)


def _edn_sort_key(node, ns=None):
    """Hashable structural key with type tags for duplicate detection."""
    if isinstance(node, EdnKeyword):
        return ("kw", expand_key(node.name, ns))
    if isinstance(node, EdnSymbol):
        return ("sym", expand_key(node.name, ns))
    if isinstance(node, EdnString):
        return ("str", node.value)
    if isinstance(node, EdnAtom):
        return _atom_sort_key(node.text)
    if isinstance(node, (EdnVec, EdnList)):
        # One tag for both: clojure.edn treats sequential collections by
        # value, so [1] and (1) are the same map key / set element
        # (bb/JVM reject `{[1] :a (1) :b}` and `#{[1] (1)}` as duplicates).
        return ("seq", tuple(_edn_sort_key(i) for i in node.items))
    if isinstance(node, EdnSet):
        return ("set", frozenset(_edn_sort_key(i) for i in node.items))
    if isinstance(node, EdnMap):
        return ("map", frozenset((_edn_sort_key(k, node.ns),
                                  _edn_sort_key(v))
                                 for k, v in node.entries))
    if isinstance(node, EdnTagged):
        if node.tag == "uuid" and isinstance(node.form, EdnString):
            return ("uuid", _parse_uuid(node.form.value))
        if node.tag == "inst" and isinstance(node.form, EdnString):
            return ("inst", _parse_inst(node.form.value))
        if node.tag in ("uuid", "inst"):
            raise EdnParseError("invalid #%s literal" % node.tag)
        return ("tagged", node.tag, _edn_sort_key(node.form))
    if isinstance(node, EdnMeta):
        # Metadata does not affect equality; compare the bare form, still
        # qualified by an enclosing namespaced map (so #:demo{^:tag key :a
        # demo/key :b} duplicates like the reader).
        return _edn_sort_key(node.form, ns)
    raise EdnParseError("cannot compare key of unknown type")


def _check_no_dups(forms):
    """Reject duplicate map keys (namespace-expanded) and set elements.

    Also validates every #uuid/#inst literal by semantic value (in keys,
    values and sets alike), so malformed ones fail here rather than
    slipping through a value position. Matches bb/clojure.edn: every map
    counts, `#_`-discarded forms are already gone, and an odd form count
    already failed in the reader. Raises EdnParseError before any write,
    so both --check and rewrite leave the input file byte-identical.
    """
    def walk(node):
        if isinstance(node, EdnMap):
            seen = set()
            for key, val in node.entries:
                sort = _edn_sort_key(key, node.ns)
                if sort in seen:
                    raise EdnParseError("duplicate map key: %s" % key_text(key))
                seen.add(sort)
                walk(key)
                walk(val)
        elif isinstance(node, (EdnVec, EdnList, EdnSet)):
            if isinstance(node, EdnSet):
                seen = set()
                for item in node.items:
                    sort = _edn_sort_key(item)
                    if sort in seen:
                        raise EdnParseError("duplicate set element")
                    seen.add(sort)
            for item in node.items:
                walk(item)
        elif isinstance(node, EdnTagged):
            if node.tag == "uuid":
                if not isinstance(node.form, EdnString):
                    raise EdnParseError("invalid #uuid literal")
                _parse_uuid(node.form.value)
            elif node.tag == "inst":
                if not isinstance(node.form, EdnString):
                    raise EdnParseError("invalid #inst literal")
                _parse_inst(node.form.value)
            walk(node.form)
        elif isinstance(node, EdnMeta):
            walk(node.meta)
            walk(node.form)

    def key_text(key):
        if isinstance(key, (EdnKeyword, EdnSymbol)):
            return key.name
        if isinstance(key, EdnString):
            return '"%s"' % key.value
        if isinstance(key, EdnAtom):
            return key.text
        return "<composite>"

    for form in forms:
        walk(form)


# ---------------------------------------------------------------------------
# AST queries: the single source of truth for --check and rewrite.
# ---------------------------------------------------------------------------

_LIB_GROUPS = ("io.github.kotoba-lang/", "kotoba-lang/", "gftd/")
_ART_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
                       "0123456789_.-")
_HEX = frozenset("0123456789abcdef")


def _is_lib_key(name):
    for group in _LIB_GROUPS:
        if name.startswith(group):
            art = name[len(group):]
            if not art:
                return False
            for c in art:
                if c not in _ART_CHARS:
                    return False
            return True
    return False


def walk_edn(node):
    yield node
    if isinstance(node, EdnMap):
        for key, val in node.entries:
            for sub in walk_edn(key):
                yield sub
            for sub in walk_edn(val):
                yield sub
    elif isinstance(node, (EdnVec, EdnList, EdnSet)):
        for item in node.items:
            for sub in walk_edn(item):
                yield sub
    elif isinstance(node, EdnTagged):
        for sub in walk_edn(node.form):
            yield sub
    elif isinstance(node, EdnMeta):
        for sub in walk_edn(node.meta):
            yield sub
        for sub in walk_edn(node.form):
            yield sub


def iter_lib_pins(forms):
    """(key_node, lib_name, coord_map) for each live `GROUP/artifact {...}` pin.

    Pins inside `;`-comments are trivia (never parsed); pins inside `#_`
    discards are dropped by the parser, so neither can be misdetected.
    A lib key written bare inside a `#:io.github.kotoba-lang{...}` dependency
    map is reported under its expanded name; the key node keeps its original
    span for byte-exact rewrites.
    """
    for form in forms:
        for node in walk_edn(form):
            if isinstance(node, EdnMap):
                for key, val in node.entries:
                    if not (isinstance(key, EdnSymbol)
                            and isinstance(val, EdnMap)):
                        continue
                    lib = expand_key(key.name, node.ns)
                    if _is_lib_key(lib):
                        yield key, lib, val


def _map_str(coord, key_name):
    for key, val in coord.entries:
        if (isinstance(key, EdnKeyword)
                and expand_key(key.name, coord.ns) == key_name
                and isinstance(val, EdnString)):
            return val.value
    return None


def _map_has(coord, key_name):
    for key, _val in coord.entries:
        if (isinstance(key, EdnKeyword)
                and expand_key(key.name, coord.ns) == key_name):
            return True
    return False


def _coord_sha(coord):
    return _map_str(coord, ":git/sha") or _map_str(coord, ":sha")


def _is_hex(text):
    if not text:
        return False
    for c in text:
        if c not in _HEX:
            return False
    return True


def _mono_url(url):
    return url == MONO_URL or url == MONO_URL + ".git"


def dead_url(coord):
    """github.com/kotoba-lang/<name> URL with <name> not in {kotoba(.git), amu(.git)}."""
    url = _map_str(coord, ":git/url")
    if url is None:
        return False
    prefix = "https://github.com/kotoba-lang/"
    if not url.startswith(prefix):
        return False
    rest = url[len(prefix):]
    if rest.endswith(".git"):
        rest = rest[:-len(".git")]
    if not rest or "/" in rest or rest in ("kotoba", "amu"):
        return False
    for c in rest:
        if c not in _ART_CHARS:
            return False
    return True


def bare_git_sha(coord):
    """:git/sha or :sha without any :git/url (default URL points at a deleted repo)."""
    if _map_has(coord, ":git/url"):
        return False
    return _is_hex(_map_str(coord, ":git/sha")) or _is_hex(_map_str(coord, ":sha"))


def has_local_root(coord):
    """:local/root present as a real key (never from a comment or discard)."""
    return _map_has(coord, ":local/root")


def is_canonical(coord, root, sha):
    url = _map_str(coord, ":git/url")
    if url is None or not _mono_url(url):
        return False
    return _coord_sha(coord) == sha and _map_str(coord, ":deps/root") == root


def _needs_rewrite(lib, coord, sha, rewrite_locals):
    if dead_url(coord) or bare_git_sha(coord):
        return True
    if has_local_root(coord) and lib.split("/", 1)[1] in rewrite_locals:
        return True
    url = _map_str(coord, ":git/url")
    if url is not None and _mono_url(url) and _coord_sha(coord) != sha:
        return True
    return False


def load_metadata(repo, sha):
    """Returns (alias_to_path, lib_deps, lib_text, resolve)."""
    cat = _read_tree_file(repo, sha, "lib/catalog.edn")
    if cat is None:
        sys.exit("error: cannot read lib/catalog.edn at %s from %s" % (sha, repo))
    try:
        cat_forms = parse_edn(cat)
    except EdnParseError as e:
        sys.exit("error: cannot parse lib/catalog.edn at %s from %s: %s"
                 % (sha, repo, e))
    alias_to_path = {}
    # Every group/artifact string inside an entry carrying a lib/ path maps
    # to that path (in practice these live in the :aliases vectors).
    for form in cat_forms:
        for node in walk_edn(form):
            if not isinstance(node, EdnMap):
                continue
            path = _map_str(node, ":path")
            if path is None or not path.startswith("lib/"):
                continue
            for sub in walk_edn(node):
                if isinstance(sub, EdnString) and _is_lib_key(sub.value):
                    alias_to_path[sub.value] = path

    lib_local_deps = {}  # path -> ([local lib names], [(lib, url, sha, root)] git edges)
    lib_texts = {}  # path -> raw deps.edn text (for pin inspection)
    lib_forms = {}  # path -> parsed AST (same text, no re-parse)

    def lib_deps(path):
        if path in lib_local_deps:
            return lib_local_deps[path]
        txt = _read_tree_file(repo, sha, path + "/deps.edn")
        if txt is None:
            lib_local_deps[path] = None
            return None
        lib_texts[path] = txt
        forms = parse_edn(txt)  # EdnParseError propagates to main (exit 3)
        lib_forms[path] = forms
        refs, gits = [], []
        for _key, lib, coord in iter_lib_pins(forms):
            if has_local_root(coord):
                refs.append(lib)
                continue
            url = _map_str(coord, ":git/url")
            gsha = _coord_sha(coord)
            if url is not None and gsha is not None and _is_hex(gsha):
                root = _map_str(coord, ":deps/root")
                gits.append((lib, url, gsha, root if root is not None else ""))
        lib_local_deps[path] = (refs, gits)
        return lib_local_deps[path]

    def lib_text(path):
        lib_deps(path)
        return lib_texts.get(path, "")

    def referrer_path(lib):
        """lib/<dir> for lib from an already-read referrer's :local/root edge.

        Covers stale names the catalog no longer claims (e.g. a lib renamed
        to another path): the monorepo itself spells the current path.
        Returns None when no referrer names it or the dir does not exist.
        """
        cands = []
        for path, forms in lib_forms.items():
            for _key, name, coord in iter_lib_pins(forms):
                if name != lib:
                    continue
                root = _map_str(coord, ":local/root")
                if root is not None and root.startswith("../"):
                    rest = root[len("../"):]
                    if not rest or "/" in rest:
                        continue
                    ok = True
                    for c in rest:
                        if c not in _ART_CHARS:
                            ok = False
                    if ok:
                        cands.append("lib/" + rest)
        for cand in dict.fromkeys(cands):
            if _read_tree_file(repo, sha, cand + "/deps.edn") is not None:
                return cand
        return None

    def resolve(name):
        """Monorepo :deps/root for a lib name or bare artifact; loud error when unmappable."""
        groups = ("io.github.kotoba-lang/", "kotoba-lang/", "gftd/")
        arts = (name.split("/", 1)[1],) if "/" in name else (name,)
        cands = []
        for art in arts:
            cands.extend([g + art for g in groups])
        if "/" in name:
            cands.append(name)
        for cand in dict.fromkeys(cands):
            if cand in alias_to_path:
                return alias_to_path[cand]
        for cand in dict.fromkeys(cands):
            got = referrer_path(cand)
            if got is not None:
                return got
        sys.exit("error: no monorepo path for %s "
                 "(catalog has no alias and no referrer :local/root names it; "
                 "needs an owner mapping)" % name)

    return alias_to_path, lib_deps, lib_text, resolve


def closure_libs(tops, resolve, lib_deps, sha, dual_arts, present_keys):
    """Fixpoint reachable lib-name set, seeded with the tops under every
    group spelling the target file uses (io.github form always, plus any
    kotoba-lang/ or gftd/ spellings present), so override keys match the
    graph's lib identities exactly. Plus dual-group extras.

    Extern-sha osaho upgrade (documented): any walked lib pinning osaho at a
    monorepo-URL sha other than the target must match EXTRA_OSAHO_EXPECT
    exactly (else loud failure); osaho/kotoba-hir/security are then added
    at the single sha and walked too.
    """
    out, agenda, seen = set(), list(tops), set()
    for art in tops:
        out.add("io.github.kotoba-lang/" + art)
        for key in present_keys.get(art, ()):
            out.add(key)
    upgraded = False
    while agenda:
        art = agenda.pop()
        if art in seen:
            continue
        seen.add(art)
        path = resolve(art)
        got = lib_deps(path)
        if got is None:
            sys.exit("error: cannot read %s/deps.edn at the pinned sha" % path)
        members, gits = got
        for lib in members:
            if lib not in out:
                out.add(lib)
                agenda.append(lib.split("/", 1)[1])
        for (lib, url, gsha, groot) in gits:
            if lib == "io.github.kotoba-lang/osaho" and gsha != sha and not upgraded:
                exp = EXTRA_OSAHO_EXPECT
                if (url, gsha, groot) != (exp["url"], exp["sha"], exp["root"]):
                    sys.exit("error: extern osaho pin changed to %s@%s (%s); "
                             "documented upgrade no longer applies, re-examine"
                             % (url, gsha[:7], groot))
                for elib in EXTRA_OSAHO_LIBS:
                    if elib not in out:
                        out.add(elib)
                        agenda.append(elib.split("/", 1)[1])
                upgraded = True
    for lib in sorted(out):
        grp, art = lib.split("/", 1)
        if art in dual_arts and grp != "gftd":
            out.add("gftd/" + art)
    return out


def rewrite_direct(text, resolve, sha, rewrite_locals, nl="\n"):
    """Pass 1: rewrite dead pins. Returns (text, [rewritten artifacts]).

    Only io.github.kotoba-lang|kotoba-lang|gftd groups are scanned.
    cognitect test-runner's bare :git/tag+:git/sha uses another group
    and never reaches here, so every bare sha here defaults to a deleted
    kotoba-lang repo. One pin per iteration (re-parsed each time, so spans
    stay exact); `#_`-discarded pins are invisible to the parser. `#:ns{...}`
    coordinate spans are replaced whole (never leaving a bare `#:ns` behind).
    New lines use the file's own newline so CRLF outside spans is preserved.
    """
    changed = []
    guard = 0
    while guard < 1000:
        guard += 1
        forms = parse_edn(text)
        target = None
        for key, lib, coord in iter_lib_pins(forms):
            if lib in AMU_LIBS:
                continue  # amu is frozen
            if not _needs_rewrite(lib, coord, sha, rewrite_locals):
                continue
            root = resolve(lib)
            if is_canonical(coord, root, sha):
                continue
            target = (key, lib, coord, root)
            break
        if target is None:
            return text, changed
        key, lib, coord, root = target
        new = (text[key.start:key.end] + nl + "        {:git/url \"%s\"" + nl
               + "         :git/sha \"%s\"" + nl
               + "         :deps/root \"%s\"}") % (MONO_URL, sha, root)
        text = text[:key.start] + new + text[coord.end:]
        changed.append(lib.split("/", 1)[1])
    raise EdnParseError("rewrite did not converge")


def current_tops(text, sha):
    """Artifacts holding monorepo-URL pins at sha (the live basis tops)."""
    tops = set()
    for _key, lib, coord in iter_lib_pins(parse_edn(text)):
        if lib in AMU_LIBS:
            continue
        url = _map_str(coord, ":git/url")
        if url is not None and _mono_url(url) and _coord_sha(coord) == sha:
            tops.add(lib.split("/", 1)[1])
    return tops


def present_groups(text):
    """artifact -> {full lib keys used in the file} for kotoba-lang/gftd groups."""
    out = {}
    for _key, lib, _coord in iter_lib_pins(parse_edn(text)):
        if lib in AMU_LIBS:
            continue
        out.setdefault(lib.split("/", 1)[1], set()).add(lib)
    return out


def gftd_arts(text):
    """Artifacts referenced as live gftd/<art> pins (never from comments/discards)."""
    arts = set()
    for _key, lib, _coord in iter_lib_pins(parse_edn(text)):
        if lib.startswith("gftd/"):
            arts.add(lib.split("/", 1)[1])
    return arts


def _aliases_map(forms):
    for form in forms:
        for node in walk_edn(form):
            if isinstance(node, EdnMap):
                for key, val in node.entries:
                    if (isinstance(key, EdnKeyword) and key.name == ":aliases"
                            and isinstance(val, EdnMap)):
                        return val
    return None


def _has_replace_deps(body):
    for key, val in body.entries:
        if (isinstance(key, EdnKeyword) and key.name == ":replace-deps"
                and isinstance(val, EdnMap)):
            return True
    return False


def _alias_has_amu(body):
    for node in walk_edn(body):
        if isinstance(node, EdnMap):
            for key, val in node.entries:
                if (isinstance(key, EdnSymbol) and isinstance(val, EdnMap)
                        and expand_key(key.name, node.ns) in (
                            "io.github.kotoba-lang/amu", "kotoba-lang/amu")
                        and (_map_has(val, ":git/url") or _map_has(val, ":git/sha"))):
                    return True
    return False


def entry_text(lib, root, sha, indent, nl="\n"):
    return ("%s%s" + nl
            + "%s{:git/url \"%s\"" + nl
            + "%s :git/sha \"%s\"" + nl
            + "%s :deps/root \"%s\"}") % (
        indent, lib, indent, MONO_URL, indent, sha, indent, root)


def last_entry_indent(map_text):
    lines = map_text.split("\n")
    for ln in reversed(lines):
        stripped = ln.lstrip(" \t")
        if stripped.startswith(_LIB_GROUPS):
            rest = stripped.split("/", 1)[1]
            if rest and rest[0] in _ART_CHARS:
                return ln[:len(ln) - len(stripped)]
    middle = lines[1:-1] if len(lines) > 2 else lines
    for ln in reversed(middle):
        stripped = ln.lstrip(" \t")
        if stripped:
            return ln[:len(ln) - len(stripped)]
    return " " * 39


_KEY_INDENT_KEYS = (":extra-deps", ":replace-deps", ":main-opts",
                    ":exec-fn", ":extra-paths", ":jvm-opts")
_WORD_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
                        "0123456789_")


def _body_key_indent(inner):
    found = None
    for line in inner.split("\n"):
        i = 0
        while i < len(line) and line[i] == " ":
            i += 1
        if i == 0:
            continue
        rest = line[i:]
        for key in _KEY_INDENT_KEYS:
            if rest.startswith(key):
                nxt = rest[len(key):len(key) + 1]
                if nxt == "" or nxt not in _WORD_CHARS:
                    found = line[:i]
    return found if found is not None else " " * 14


def ensure_override_in_alias(text, body, sha, want, resolve, nl="\n"):
    """Merge :override-deps pins for want into this alias body.

    One edit per call (the caller re-parses); spans are absolute offsets.
    A fully-qualified lib key is inserted even when the map is a `#:ns{...}`
    (explicit qualification stays valid inside one); new lines use the
    file's own newline so CRLF outside spans is preserved.
    """
    if not want:
        return text, False
    override = None
    for key, val in body.entries:
        if (isinstance(key, EdnKeyword) and key.name == ":override-deps"
                and isinstance(val, EdnMap)):
            override = val
            break
    if override is not None:
        o_open, o_close = override.start, override.end
        for lib in sorted(want):
            root = resolve(lib)
            found = None
            for key, val in override.entries:
                if (isinstance(key, EdnSymbol)
                        and expand_key(key.name, override.ns) == lib
                        and isinstance(val, EdnMap)):
                    found = (key, val)
                    break
            ins = last_entry_indent(text[o_open:o_close])
            if found is not None:
                key, val = found
                if is_canonical(val, root, sha):
                    continue
                new_text = (text[:key.start] + entry_text(lib, root, sha, ins, nl)
                            + text[val.end:])
                return new_text, True
            entry = nl + entry_text(lib, root, sha, ins, nl)
            inner = text[o_open:o_close - 1].rstrip("\r\n")
            return text[:o_open] + inner + entry + "}" + text[o_close:], True
        return text, False
    inner = text[body.start:body.end]
    key_indent = _body_key_indent(inner)
    mi = key_indent + " " * len(":override-deps {")
    roots = {}
    for lib in want:
        roots[lib.split("/", 1)[1]] = resolve(lib)
    lines = [entry_text(lib, roots[lib.split("/", 1)[1]], sha, mi, nl)
             for lib in sorted(want)]
    block = (nl + "%s:override-deps {%s" + nl + "%s}") % (
        key_indent, "".join(nl + e for e in lines), key_indent)
    head = text[:body.end - 1].rstrip("\r\n")
    return head + block + "}" + text[body.end:], True


def rewrite_aliases(text, tops, resolve, lib_deps, dual_arts, sha, nl="\n"):
    present = present_groups(text)
    changed = []
    guard = 0
    while guard < 60:
        guard += 1
        aliases = _aliases_map(parse_edn(text))
        if aliases is None:
            return text, changed
        progressed = False
        for key, body in [(k, v) for k, v in aliases.entries
                          if isinstance(k, EdnKeyword) and isinstance(v, EdnMap)]:
            name = key.name
            if name == ":test" and _has_replace_deps(body):
                continue
            amu = _alias_has_amu(body)
            if name != ":test" and not amu:
                continue
            sub = set()
            if name == ":test":
                sub.update(tops)
            if amu:
                sub.update(["security", "kotoba-script"])
            if not sub:
                continue
            subwant = closure_libs(sub, resolve, lib_deps, sha,
                                   dual_arts, present)
            new_text, did = ensure_override_in_alias(text, body, sha, subwant,
                                                     resolve, nl)
            if did:
                text = new_text
                present = present_groups(text)
                changed.append(name)
                progressed = True
                break
        if not progressed:
            break
    return text, changed


def _read_input_file(path):
    """Read a deps.edn file as UTF-8 bytes without newline translation.

    Plain text-mode `open()` would turn CRLF into LF on read; `read_bytes`
    keeps every byte so spans outside the rewrite stay byte-identical.
    """
    with open(path, "rb") as f:
        return f.read().decode("utf-8")


def _file_newline(text):
    """The file's own newline: CRLF when it uses CRLF, else LF."""
    return "\r\n" if "\r\n" in text else "\n"


def check_file(path):
    """Exit 1 with a listing when dead pins remain; 0 when clean. No writes."""
    try:
        text = _read_input_file(path)
    except (OSError, UnicodeDecodeError) as e:
        print("check failed (%s):" % path)
        print("  cannot read: %s" % e)
        return 1
    try:
        forms = parse_edn(text)
    except EdnParseError as e:
        print("check failed (%s):" % path)
        print("  invalid EDN: %s" % e)
        return 1
    problems = []
    for key, lib, coord in iter_lib_pins(forms):
        if lib in AMU_LIBS:
            continue
        # Actual map keys and string values only: a :git/url living inside
        # a `;`-comment or a `#_` discard is trivia, never a coordinate.
        url = _map_str(coord, ":git/url")
        if url is not None and dead_url(coord):
            lineno = text.count("\n", 0, key.start) + 1
            problems.append("%d: dead repo URL %s" % (lineno, url))
        elif bare_git_sha(coord):
            lineno = text.count("\n", 0, key.start) + 1
            problems.append("%d: bare git sha without :git/url: %s" % (lineno, lib))
    if problems:
        print("check failed (%s):" % path)
        for p in problems:
            print("  " + p)
        return 1
    print("check clean: %s" % path)
    return 0


def atomic_write(path, data):
    """Replace path atomically, writing UTF-8 bytes with no newline translation."""
    tmp = tempfile.NamedTemporaryFile(mode="wb", dir=os.path.dirname(path) or ".",
                                      prefix=".oracle-deps-", delete=False)
    try:
        tmp.write(data.encode("utf-8"))
        tmp.close()
        os.replace(tmp.name, path)
    except BaseException:
        try:
            os.unlink(tmp.name)
        except OSError:
            pass
        raise


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Redirect deleted kotoba-lang repo pins at the kotoba monorepo.")
    ap.add_argument("deps_edn", help="deps.edn to rewrite or check")
    ap.add_argument("--sha", default=DEFAULT_SHA,
                    help="single monorepo sha (default: %(default)s)")
    ap.add_argument("--kotoba-repo",
                    help="kotoba checkout or dir tree with lib/catalog.edn "
                         "(required for rewrite mode)")
    ap.add_argument("--check", action="store_true",
                    help="do not write; exit 1 when dead pins remain")
    ap.add_argument("--rewrite-local-roots", default="",
                    help="comma-separated artifacts whose :local/root sibling "
                         "pins are dead layout and must be rewritten too")
    args = ap.parse_args(argv)

    if args.check:
        return check_file(args.deps_edn)

    if not args.kotoba_repo:
        ap.error("--kotoba-repo is required for rewrite mode")
    try:
        text = _read_input_file(args.deps_edn)
    except (OSError, UnicodeDecodeError) as e:
        print("error: cannot read %s: %s" % (args.deps_edn, e))
        return 3
    nl = _file_newline(text)
    _alias_to_path, lib_deps, _lib_text, resolve = load_metadata(args.kotoba_repo,
                                                              args.sha)
    try:
        new_text, direct = rewrite_direct(text, resolve, args.sha,
                                          set(a for a in args.rewrite_local_roots.split(",")
                                              if a),
                                          nl)
        # tops after pass 1: freshly rewritten pins count too
        tops = current_tops(new_text, args.sha)
        # Live gftd/ pins only: a gftd/... mention inside a `;`-comment,
        # a "..." string or a `#_` discard is not a pin the rewrite pass sees.
        dual_arts = gftd_arts(new_text)
        new_text, aliases = rewrite_aliases(new_text, tops, resolve,
                                            lib_deps, dual_arts, args.sha, nl)
    except EdnParseError as e:
        print("error: %s (input left untouched)" % e)
        return 3
    except SystemExit as e:
        # load_metadata / closure loud errors already printed
        if isinstance(e.code, str):
            print(e.code)
        return 3
    if not direct and not aliases:
        print("no rewritable entries found")
        return 2
    diff = "".join(difflib.unified_diff(
        text.splitlines(keepends=True), new_text.splitlines(keepends=True),
        fromfile=args.deps_edn, tofile=args.deps_edn))
    print(diff, end="")
    atomic_write(args.deps_edn, new_text)
    print("rewrote direct: %s; override in aliases: %s" %
          (",".join(sorted(set(direct))) if direct else "-",
           ",".join(sorted(set(aliases))) if aliases else "-"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
