# Kotoba Resident Incremental LSP Server v2.1 & Native CLI v2.1 Bridge

Tracking: `KOTOBA-1045`, `KOTOBA-988`, `KOTOBA-989`

This directory documents the two native-first, zero-fallback tooling entrypoints in `tools/`:

- **`tools/kotoba-lsp-server.mts`** — Resident incremental Language Server Protocol v2.1 (`v0.2.1`, LSP 3.17, `Content-Length`-framed JSON-RPC 2.0 over stdio) aligned with the `lib/kotoba.lsp` 0-based `{ line, character }` document model.
- **`tools/kotoba-native-cli.mts`** — Native Amu-first CLI v2.1 dispatcher (`v2.1.0`, `check`, `compile`, `run`, `fmt`, `lint`, `test`, `pkg-verify`, `lsp`, `doctor`) that enforces strict flag validation, structured JSON diagnostics (`kotoba.native-cli.diagnostics.v1`), and refuses legacy KBB/JVM/NBB/SCI fallbacks fail-closed.

> Legacy `bin/kotoba`, `bin/kbb`, and `bin/kotoba-clj` remain untouched for existing CI boundaries and are never invoked by either tool.

---

## 1. Capabilities & Security Posture

### Resident LSP Server v2.1 (`tools/kotoba-lsp-server.mts`)

- **Transport**: Strict `Content-Length`-framed JSON-RPC 2.0 over stdio. Malformed framing, missing/invalid `Content-Length`, or invalid JSON-RPC envelopes fail closed with `-32700` / `-32600` errors.
- **Lifecycle**: `initialize` (indexes `rootUri`, `workspaceFolders`, and `--source-path` roots), `initialized`, `shutdown`, `exit` (exits `0` after `shutdown`, `1` otherwise).
- **Document Sync**: `textDocument/didOpen`, `textDocument/didChange` (both full and incremental range edits), `textDocument/didSave`, `textDocument/didClose`.
- **Multi-File Workspace Indexer**: Maintains live in-memory symbol, `:require` (`:as` / `:refer`), `:export`, and occurrence indices across open buffers and bounded `.kotoba` workspace roots.
- **Language Features (LSP v2.1)**:
  - `textDocument/publishDiagnostics` & `textDocument/diagnostic` (LSP 3.17 pull diagnostics with `full` / `unchanged` `resultId`): balanced delimiters (`KOTOBA-SYN-001`..`004`), special-form and local function arity (`KOTOBA-ARITY-001`..`008`), deny-by-default ambient capability checks (`KOTOBA-CAP-001`), disallowed JVM/JS/KBB host-interop refusal (`KOTOBA-CAP-002`), Kotoba lint rules (`KTB-L001`..`KTB-L008`), and static capability/effect/async-I/O hygiene hints (`KTB-H001` least-privilege capability narrowing away from `:ns/*` wildcards, `KTB-H002` blocking/sync I/O inside `loop`/async contexts, `KTB-H003` unbounded async/I/O without `:timeout-ms`/`:fuel` or `async/with-timeout`, `KTB-H004` pure/`{:effects [...]}` effect-row mismatch).
  - `textDocument/semanticTokens/full`: delta-encoded LSP 3.17 semantic tokens with legend `["keyword", "function", "type", "capability", "string", "number", "comment", "variable", "namespace"]` and modifiers `["declaration", "definition", "readonly", "defaultLibrary", "deprecated"]`.
  - `workspace/symbol`: fast ranked cross-file workspace symbol search (`SymbolInformation[]` with `containerName`).
  - `textDocument/definition`: jump-to-definition for lexical locals, same-file defs, alias-qualified calls (`alias/fn`), full namespace calls (`ns/fn`), `:refer`-imported symbols, and `:require` namespace targets.
  - `textDocument/references`: scope-aware local and cross-file workspace reference lookup respecting `includeDeclaration`.
  - `textDocument/completion`: context-aware completion triggered on `/`, `:`, `(` for alias-qualified exports, capability & type keywords, lexical locals, same-file defs, `:refer` imports, aliases, and Kotoba core forms.
  - `textDocument/signatureHelp`: live enclosing-call signature lookup with parameter labels, active parameter tracking, and cross-file resolution.
  - `textDocument/hover`: rich markdown hover across local and cross-file symbols showing signature, docstring, namespace, visibility, arity, return type, and effect row (`pure` vs `[:io/write ...]`).
  - `textDocument/prepareRename` & `textDocument/rename`: deterministic cross-file `WorkspaceEdit` preserving `alias/` prefixes and updating `(:export [...])` entries; refuses builtins and invalid symbol names fail-closed (`-32602`).
  - `textDocument/codeAction`: deterministic `quickfix` edits for `KTB-L001`..`KTB-L008`, `KTB-H001`..`KTB-H004`, `KOTOBA-CAP-001` (inserting missing `:capabilities`), `KOTOBA-CAP-002`, `KOTOBA-SYN-003`, and `KOTOBA-SYN-004`.
  - `textDocument/formatting`: canonical 2-space S-expression formatting (safely refuses syntactically broken files).
  - `textDocument/inlayHint`: parameter-name hints on multi-argument calls and return-type hints on `let`/`loop` bindings initialized from typed functions.
- **Caching**: Bounded SHA-256 content-addressed LRU diagnostic cache for instant warm re-validation.
- **Optional Pinned Native Amu Check Hook**: Pass `--amu-bin <path>` (or set `KOTOBA_AMU_BIN`) to run native `amu check` on save (or on every edit with `--amu-on-change`). Binaries are verified by Mach-O/ELF magic header and executable permissions before invocation; shell/mjs/KBB/JVM wrappers are refused fail-closed.

### Native CLI v2.1 Bridge (`tools/kotoba-native-cli.mts`)

All `--json` diagnostic commands (`check`, `test`, `fmt`, `lint`) emit the unified `kotoba.native-cli.diagnostics.v1` schema (`summary: { total, errors, warnings, info, hints }` + structured `diagnostics[]` with `file`, `line`, `character`, `endLine`, `endCharacter`, `range`, `severity`, `severityName`, `code`, `source`, `message`, `quickFixes`), keeping zero JVM/Clojure fallback fail-closed:

```bash
# Inspect environment, native Amu binary verification, and LSP v2 readiness
node tools/kotoba-native-cli.mts doctor
node tools/kotoba-native-cli.mts doctor --amu-bin /path/to/amu-cli.macho --strict --json

# Native Amu type/module check (or explicit --static-only without Amu)
node tools/kotoba-native-cli.mts check path/to/mod.kotoba --source-path src --amu-bin /path/to/amu-cli.macho
node tools/kotoba-native-cli.mts check path/to/mod.kotoba --static-only --json

# Native Amu compile & run (strictly requires verified native Amu binary)
node tools/kotoba-native-cli.mts compile path/to/app.kotoba --runtime-profile amu-program -o app.bin --amu-bin /path/to/amu-cli.macho
node tools/kotoba-native-cli.mts run path/to/app.kotoba --amu-bin /path/to/amu-cli.macho -- arg1 arg2

# Canonical S-expression formatting (--check or --write)
node tools/kotoba-native-cli.mts fmt src/ --check --json
node tools/kotoba-native-cli.mts fmt path/to/mod.kotoba --write

# Native static + ambient/safety lint (KOTOBA-* & KTB-L001..L008 with quick-fix titles)
node tools/kotoba-native-cli.mts lint src/ --strict --json

# Native test discovery & execution via verified Amu binary (or explicit --static-only)
node tools/kotoba-native-cli.mts test path/to/tests/ --amu-bin /path/to/amu-cli.macho --json
node tools/kotoba-native-cli.mts test path/to/tests/ --static-only --json

# Fail-closed package / source-lock & ML-DSA-65 PQ floor verification
node tools/kotoba-native-cli.mts pkg-verify --lock lib/kotoba.aiueos/local-changes.json --root lib/kotoba.aiueos --json

# Launch resident stdio LSP v2 directly through the CLI
node tools/kotoba-native-cli.mts lsp --amu-bin /path/to/amu-cli.macho
```

All legacy fallback flags (`--kbb`, `--jvm`, `--nbb`, `--sci`, `--backend`, `--allow-kbb-fallback`, `--allow-jvm-fallback`, `--legacy`) and legacy environment overrides (`KOTOBA_BACKEND=sci|jvm|kbb`, `KOTOBA_ALLOW_JVM_FALLBACK=1`, `KOTOBA_ALLOW_KBB_FALLBACK=1`) are refused fail-closed with `E_LEGACY_FALLBACK_REFUSED` (exit code `2`).

---

## 2. Editor Setup (Stdio LSP v2)

### VS Code

```json
{
  "kotoba.lsp.command": "node",
  "kotoba.lsp.args": [
    "${workspaceFolder}/tools/kotoba-native-cli.mts",
    "lsp"
  ],
  "kotoba.lsp.filetypes": ["kotoba"]
}
```

To pin a native Amu binary for `didSave` native verification, add `"--amu-bin", "/absolute/path/to/amu-cli.macho"` to `args`.

### Neovim (0.11+ `vim.lsp.config` / `vim.lsp.start`)

```lua
vim.filetype.add({
  extension = {
    kotoba = "kotoba",
  },
})

vim.api.nvim_create_autocmd("FileType", {
  pattern = "kotoba",
  callback = function(args)
    local root = vim.fs.root(args.buf, { "deps.edn", ".git" }) or vim.fn.getcwd()
    vim.lsp.start({
      name = "kotoba-lsp-server",
      cmd = {
        "node",
        root .. "/tools/kotoba-native-cli.mts",
        "lsp",
      },
      root_dir = root,
    })
  end,
})
```

### Zed

```json
{
  "file_types": {
    "Kotoba": ["kotoba"]
  },
  "lsp": {
    "kotoba-lsp-server": {
      "binary": {
        "path": "node",
        "arguments": [
          "tools/kotoba-native-cli.mts",
          "lsp"
        ]
      }
    }
  }
}
```

---

## 3. Incremental Edit-to-Diagnostic Latency Benchmark Receipt (LSP v2.1)

Measured locally on `2026-12-16` via real stdio JSON-RPC 2.0 IPC (`textDocument/didChange` incremental range edits -> `textDocument/publishDiagnostics` receipt):

| Metric | Value |
| --- | --- |
| Host | `darwin/arm64` |
| Runtime | Node.js `v26.0.0` |
| Server command | `node tools/kotoba-lsp-server.mts --no-amu-auto` (`v0.2.3`) |
| Sample size (`n`) | `20` incremental edits (alternating valid / arity error) |
| Min latency | `0.215 ms` |
| **Median latency** | **`1.005 ms`** (target: `< 5 ms`) |
| p95 / Max latency | `15.024 ms` |

Raw samples (ms):
`[2.596, 15.024, 1.567, 7.663, 1.485, 0.758, 1.091, 0.538, 1.396, 0.243, 0.45, 0.253, 0.24, 0.215, 0.438, 0.578, 0.773, 12.287, 1.005, 7.484]`

---

## Kotoba LSP v2.3 (`serverInfo.version = "0.2.3"`)

### Custom Request: `kotoba/expandMacro` & Hover Preview
- Deterministic, fuel-bounded macro expander (`maxDepth` integer `1..16`, default `8`; `MAX_MACRO_EXPANSION_NODES = 256`) supporting `->`, `->>`, `when`, `when-not`, `if-let`, `when-let`, `cond->`, `cond->>`, `doto`, `comment`, `kotoba.sonzai/v1` S-form sugar (`deftype` -> `class`, `defaction` -> `action`, `defontology` -> `ontology`), and user `(defmacro ...)`.
- Fails closed on recursive macro exhaustion (`E_MACRO_FUEL_EXCEEDED`, JSON-RPC `-32003`), unbalanced delimiters (`E_SYNTAX_ERROR`, `-32003`), or out-of-range parameters (`-32602`).
- Hovering a macro call head appends `**Macro Expansion Preview**` alongside symbol/builtin signature documentation.

### Type hover (KOTOBA-988)
- Signatures keep compound types: `(defn- u [a [:set :any] b [:set :any]] [:set :any])`, `[p [:fn [[:i64] :bool]]]`. A compound return type is no longer read as a body expression, so `KTB-L008` does not fire on it.
- A `let` / `loop` binding shows its type, derived from:
  - a literal;
  - a call to a typed function;
  - `typed-set-new` / `typed-map-new`;
  - a core head (`count`, `+`, `conj`, `nth`, ...);
  - a generic call, settled as amu ADR 0417 does. A scalar `:any` result is the element type of the first `:any` collection argument, and an `:any` collection result is the type of the argument passed at that shape.
- Qualified callees (`g/union*`) are resolved through `:require` and the workspace at hover time.
- When none of these applies, the hover says `Type: not inferred` instead of guessing.
- A binding is visible only after its own init: `(let [x (string-length x)] ..)` reads the outer `x`.
- On a generic function, hover says it is generic. On a call head, it shows the specialization, for example ``At this call: `(u [:set :i64] [:set :i64])` -> `[:set :i64]` ``.
- Hovering a core head shows the checker's own rule from the pinned amu `seed/HEADS :heads` table.

### Host diagnostic catalog (KOTOBA-988)
- `tools/kotoba-host-diagnostic-catalog.json` is generated by `tools/kotoba-host-diagnostic-catalog.mts` from the amu sources at one pinned revision; it is not written by hand. It records:
  - every seed code from `seed/HEADS :errors` and the driver tables in `seed/90-drv.kotoba`, which add codes such as E2183 and E6027;
  - the codes a target route prints itself (E71xx, E7200);
  - the CLI codes (`ELOCK`, `EABI`, `ECACHE`, `EHOST`, ...);
  - the core-head rules.
- Each source file's sha256 is recorded with it.
- An `amu-native` diagnostic carries `codeDescription.href`, pointing at its source at the pinned revision, and `data.hostCatalog` with its HEADS id and kind. Hovering it shows the catalog entry.
- `kotoba/hostDiagnosticCatalog` (params `{code?}`) returns the catalog or one code. `initialize` advertises `experimental.kotoba.hostDiagnosticCatalog` and `typeHoverProvider`.
- Regenerate or check it against the pinned sources:

```bash
mkdir -p /tmp/amu-src && git -C <amu checkout> archive 6c39b767f6fc878c2320fc8204322bf28974c8dc seed | tar -x -C /tmp/amu-src
node tools/kotoba-host-diagnostic-catalog.mts --amu-src /tmp/amu-src --check   # or --write
KOTOBA_AMU_SRC=/tmp/amu-src node --test tools/kotoba-lsp-type-hover.test.mts
```

- Publishing the VSIX to an IDE marketplace needs a publisher credential, an owner step. It is not done here.

### `kotoba.sonzai/v1` Schema & `:cid/*` Hover + Fail-Closed Diagnostics
- Rich structured markdown hovers for `deftype`, `defaction`, `defontology`, `ontology`, `datatype`, `class`, `property`, `relation`, `action`, `defmacro`, all 11 scalar types (`:i64`, `:u64`, `:f64`, `:bool`, `:str`, `:bytes`, `:cid`, `:instant`, `:uuid`, `:keyword`, `:unit`), all 10 compound forms (`:vec`..`:effect`), all `:cid/*` kinds (`:cid/source-form`..`:cid/selfhost-artifact`), and capability attributes (`:authority-source`, `:kotoba/capabilities`, `:requires-owner`, `:fuel`).
- Emits fail-closed error `KTB-L006` when `:authority-source :cid-possession` appears in any Sonzai declaration (CID possession never grants authority; `:kotoba/grant` is required).

### Live `KTB-L001..KTB-L008` Parity & `.kotoba` / `.cljk` Workspace Indexing
- Shared `KTB_LINT_RULE_CATALOG` ensures exact code parity across `textDocument/publishDiagnostics`, `textDocument/diagnostic`, `textDocument/codeAction`, and `node tools/kotoba-native-cli.mts lint --json`.
- `WorkspaceIndex` indexes both `.kotoba` and `.cljk` modules (including `^:private` metadata and multi-arity `defn`/`defn-` clauses without false `KOTOBA-ARITY-*` errors), enabling cross-file `textDocument/definition` and `workspace/symbol` across `.kotoba` and `.cljk` sources as well as keyword-named Sonzai forms.

### Deterministic Node 26 VSIX Packaging & Round-Trip Verification
- Implemented in `tools/kotoba-vsix-package.mts` (re-exported from `tools/kotoba-lsp-server.mts`) using zero external `npm` packages and zero Hermes dependencies (`KOTOBA-262`):
  - `node tools/kotoba-lsp-server.mts --pack-vsix <out.vsix> [--json]` builds a bit-for-bit reproducible ZIP STORE `.vsix` archive (`1980-01-01T00:00:00Z` fixed DOS timestamps, sorted entries, `extension/kotoba-vsix-integrity.json` with `kotoba.vsix-manifest.v1` SHA-256 digests and `lspServerSha256`).
  - `node tools/kotoba-lsp-server.mts --verify-vsix <file.vsix> [--json]` verifies CRC-32, ZIP bounds, required VSIX entries, cross-manifest `0.2.3` version match, SHA-256 integrity pins, and zero Hermes references (exiting `1` fail-closed on tamper).

### Re-running Verification Locally

```bash
node --test tools/kotoba-lsp-server.test.mts tools/kotoba-native-cli.test.mts tools/kotoba-lsp-type-hover.test.mts
node tools/kotoba-native-cli.mts doctor --json
node tools/kotoba-lsp-server.mts --pack-vsix /tmp/kotoba-lsp-v0.2.3.vsix --json
node tools/kotoba-lsp-server.mts --verify-vsix /tmp/kotoba-lsp-v0.2.3.vsix --json
```
