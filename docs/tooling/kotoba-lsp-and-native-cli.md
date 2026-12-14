# Kotoba Resident Incremental LSP Server & Native CLI Bridge

Tracking: `KOTOBA-1045`, `KOTOBA-988`, `KOTOBA-989`

This directory documents two native-first, zero-fallback tooling entrypoints in `tools/`:

- **`tools/kotoba-lsp-server.mts`** — Resident incremental Language Server Protocol (LSP 3.17, `Content-Length`-framed JSON-RPC 2.0 over stdio) aligned with the `lib/kotoba.lsp` 0-based `{ line, character }` document model.
- **`tools/kotoba-native-cli.mts`** — Native Amu-first CLI dispatcher (`check`, `compile`, `run`, `lsp`, `doctor`) that enforces strict flag validation and refuses legacy KBB/JVM/NBB/SCI fallbacks fail-closed.

> Legacy `bin/kotoba`, `bin/kbb`, and `bin/kotoba-clj` remain untouched for existing CI boundaries and are never invoked by either tool.

---

## 1. Capabilities & Security Posture

### Resident LSP Server (`tools/kotoba-lsp-server.mts`)

- **Transport**: Strict `Content-Length`-framed JSON-RPC 2.0 over stdio. Malformed framing, missing/invalid `Content-Length`, or invalid JSON-RPC envelopes fail closed with `-32700` / `-32600` errors.
- **Lifecycle**: `initialize`, `initialized`, `shutdown`, `exit` (exits `0` after `shutdown`, `1` otherwise).
- **Document Sync**: `textDocument/didOpen`, `textDocument/didChange` (both full and incremental range edits), `textDocument/didSave`, `textDocument/didClose`.
- **Language Features**:
  - `textDocument/publishDiagnostics`: balanced delimiters (`KOTOBA-SYN-001`..`004`), special-form and local function arity (`KOTOBA-ARITY-001`..`008`), deny-by-default ambient capability checks (`KOTOBA-CAP-001`), and disallowed JVM/JS/KBB host-interop refusal (`KOTOBA-CAP-002`).
  - `textDocument/hover`: local `ns`/`defn`/`defn-`/`def`/`def-` signatures, docstrings, arity, and built-in Kotoba special forms.
  - `textDocument/documentSymbol`: outline symbols with exact 0-based ranges.
  - `textDocument/definition`: jump-to-definition for top-level and lexically scoped (`let`/`loop`/parameter) symbols.
  - `textDocument/formatting`: canonical 2-space S-expression formatting (safely skips files with syntax/delimiter errors).
- **Caching**: Bounded SHA-256 content-addressed LRU diagnostic cache for instant warm re-validation.
- **Optional Pinned Native Amu Check Hook**: Pass `--amu-bin <path>` (or set `KOTOBA_AMU_BIN`) to run native `amu check` on save (or on every edit with `--amu-on-change`). Binaries are verified by Mach-O/ELF magic header and executable permissions before invocation; shell/mjs/KBB/JVM wrappers are refused fail-closed.

### Native CLI Bridge (`tools/kotoba-native-cli.mts`)

```bash
# Inspect environment, native Amu binary verification, and LSP readiness
node tools/kotoba-native-cli.mts doctor
node tools/kotoba-native-cli.mts doctor --amu-bin /path/to/amu-cli.macho --json

# Native Amu type/module check (or explicit --static-only without Amu)
node tools/kotoba-native-cli.mts check path/to/mod.kotoba --source-path src --amu-bin /path/to/amu-cli.macho
node tools/kotoba-native-cli.mts check path/to/mod.kotoba --static-only --json

# Native Amu compile & run (strictly requires verified native Amu binary)
node tools/kotoba-native-cli.mts compile path/to/app.kotoba --runtime-profile amu-program -o app.bin --amu-bin /path/to/amu-cli.macho
node tools/kotoba-native-cli.mts run path/to/app.kotoba --amu-bin /path/to/amu-cli.macho -- arg1 arg2

# Launch resident stdio LSP directly through the CLI
node tools/kotoba-native-cli.mts lsp --amu-bin /path/to/amu-cli.macho
```

All legacy fallback flags (`--kbb`, `--jvm`, `--nbb`, `--sci`, `--backend`, `--allow-kbb-fallback`, `--allow-jvm-fallback`, `--legacy`) and legacy environment overrides (`KOTOBA_BACKEND=sci|jvm|kbb`, `KOTOBA_ALLOW_JVM_FALLBACK=1`, `KOTOBA_ALLOW_KBB_FALLBACK=1`) are refused fail-closed with `E_LEGACY_FALLBACK_REFUSED` (exit code `2`).

---

## 2. Editor Setup (Stdio LSP)

### VS Code

Configure a generic stdio LSP client extension (or a Kotoba VS Code extension `ServerOptions`) to launch `kotoba-native-cli.mts lsp`:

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

Add to `init.lua`:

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

Add to `~/.config/zed/settings.json`:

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

## 3. Incremental Edit-to-Diagnostic Latency Benchmark Receipt

Measured locally on `2026-12-15` via real stdio JSON-RPC 2.0 IPC (`textDocument/didChange` incremental range edits -> `textDocument/publishDiagnostics` receipt):

| Metric | Value |
| --- | --- |
| Host | `darwin/arm64` |
| Runtime | Node.js `v26.0.0` |
| Server command | `node tools/kotoba-lsp-server.mts --no-amu-auto` |
| Sample size (`n`) | `20` incremental edits (alternating valid / arity error) |
| Min latency | `0.124 ms` |
| **Median latency** | **`0.249 ms`** (target: `< 100 ms`) |
| p95 latency | `0.518 ms` |
| Max latency | `0.518 ms` |

Raw samples (ms):
`[0.503, 0.385, 0.353, 0.245, 0.343, 0.291, 0.316, 0.257, 0.205, 0.210, 0.233, 0.249, 0.192, 0.158, 0.178, 0.135, 0.124, 0.138, 0.518, 0.420]`

### Re-running Verification Locally

```bash
node --test tools/kotoba-lsp-server.test.mts tools/kotoba-native-cli.test.mts
node tools/kotoba-native-cli.mts doctor
```
