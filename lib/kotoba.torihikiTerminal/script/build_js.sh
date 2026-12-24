#!/usr/bin/env bash
# Build public/js/app.js with shadow-cljs, from .cljk sources.
#
# shadow-cljs (and the ClojureScript compiler under it) reads .cljs/.cljc and
# not .cljk, and amu does not yet compile browser code that touches the DOM.
# So this copies every source directory on the deps.edn classpath into
# .build/src with .cljk renamed to .cljc, and .mjs renamed to .js because
# shadow-cljs only resolves a local "./x.js"; nothing else in the content
# changes, reader conditionals and all — and runs shadow-cljs from the jars tools.deps already
# resolved. No npm package is executed; no network beyond tools.deps' own
# git/maven resolution.
#
#   script/build_js.sh            # release build into public/js/app.js
set -euo pipefail
cd "$(dirname "$0")/.."

# The browser build tool is not part of the package, so it is named here and not
# in deps.edn. The same version as in package.json.
CP=$(clojure -Sdeps '{:deps {org.clojure/clojure {:mvn/version "1.12.0"} thheller/shadow-cljs {:mvn/version "2.28.20"}}}' -Spath)
rm -rf .build && mkdir -p .build/src
IFS=: read -ra entries <<< "$CP"
jars=()
for e in "${entries[@]}"; do
  if [ -d "$e" ]; then
    (cd "$e" && find . -type f \( -name '*.cljk' -o -name '*.cljc' -o -name '*.cljs' -o -name '*.js' -o -name '*.mjs' \) -print0) |
      while IFS= read -r -d '' f; do
        # text.cljc beside text.cljk is an oracle twin (JUN-1019), never a build input.
        [[ "$f" == *.cljc && -e "$e/${f%.cljc}.cljk" ]] && continue
        dst=".build/src/${f#./}"
        case "$dst" in *.cljk) dst="${dst%.cljk}.cljc" ;; *.mjs) dst="${dst%.mjs}.js" ;; esac
        mkdir -p "$(dirname "$dst")"
        # Two classpath entries providing one path: identical copies are
        # fine, different ones are a build error — which one won used to
        # depend on find order.
        if [ -e "$dst" ]; then
          if ! cmp -s "$e/$f" "$dst"; then
            echo "build_js: conflicting $dst from $e" >&2; exit 1
          fi
          continue
        fi
        cp "$e/$f" "$dst"
      done
  elif [[ "$e" == *.jar ]]; then
    jars+=("$e")
  fi
done

find .build/src -name '*.cljc' -exec sed -i.orig -E 's#"(\./[^"]*)\.mjs"#"\1.js"#g' {} +
find .build/src -name '*.orig' -delete

cat > .build/shadow-cljs.edn <<'EDN'
{:source-paths ["src"]
 :builds
 {:client {:target :esm
           :output-dir "../public/js"
           :modules {:app {:init-fn torihiki-terminal.client/start}}}}}
EDN

JCP=$(IFS=:; echo "src:${jars[*]}")
cd .build
java -cp "$JCP" clojure.main -m shadow.cljs.devtools.cli release client
