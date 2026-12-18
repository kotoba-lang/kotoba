#!/usr/bin/env node
/**
 * Deterministic Node 26 Kotoba LSP v2.3 VSIX / Editor-Package Manifest Builder & Verifier
 * Scope: KOTOBA-988 / KOTOBA-987 / KOTOBA-1045 / KOTOBA-262 (Zero Hermes, Zero external npm)
 *
 * Produces bit-for-bit reproducible Open VSIX (.vsix / ZIP STORE) archives and performs
 * fail-closed CRC-32, SHA-256 integrity manifest, schema, version, and dependency verification.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const VSIX_LSP_VERSION = "0.2.3";
export const VSIX_INTEGRITY_SCHEMA = "kotoba.vsix-manifest.v1";

export const VSIX_REQUIRED_ENTRIES = [
  "[Content_Types].xml",
  "extension.vsixmanifest",
  "extension/kotoba-vsix-integrity.json",
  "extension/language-configuration.json",
  "extension/package.json",
  "extension/syntaxes/kotoba.tmLanguage.json",
] as const;

const FORBIDDEN_VSIX_TOKENS = ["hermes", "kbb-fallback", "jvm-fallback"] as const;

// ---------------------------------------------------------------------------
// Deterministic IEEE CRC-32 & Minimal ZIP STORE Encoder/Decoder
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Buffer(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export class VsixVerificationError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface DeterministicZipEntryInput {
  path: string;
  content: Buffer | string;
}

export interface ParsedZipEntry {
  path: string;
  data: Buffer;
  crc32: number;
  method: number;
}

// Fixed DOS timestamp: 1980-01-01 00:00:00 -> time=0x0000, date=0x0021
const FIXED_DOS_TIME = 0x0000;
const FIXED_DOS_DATE = 0x0021;
const UTF8_FLAG = 0x0800;

function validateEntryPath(rawPath: string): void {
  if (
    !rawPath ||
    rawPath.startsWith("/") ||
    rawPath.includes("\\") ||
    rawPath.includes("\0") ||
    rawPath.split("/").some((seg) => seg === "" || seg === "." || seg === "..")
  ) {
    throw new VsixVerificationError("E_VSIX_PATH_TRAVERSAL", `Invalid VSIX entry path '${rawPath}'`);
  }
}

export function buildDeterministicZip(entries: DeterministicZipEntryInput[]): Buffer {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const seen = new Set<string>();
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of sorted) {
    validateEntryPath(entry.path);
    if (seen.has(entry.path)) {
      throw new VsixVerificationError("E_VSIX_DUPLICATE_ENTRY", `Duplicate ZIP entry '${entry.path}'`);
    }
    seen.add(entry.path);

    const nameBuf = Buffer.from(entry.path, "utf8");
    const dataBuf = typeof entry.content === "string" ? Buffer.from(entry.content, "utf8") : Buffer.from(entry.content);
    const crc = crc32Buffer(dataBuf);

    // Local file header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed 2.0
    lfh.writeUInt16LE(UTF8_FLAG, 6);
    lfh.writeUInt16LE(0, 8); // STORE
    lfh.writeUInt16LE(FIXED_DOS_TIME, 10);
    lfh.writeUInt16LE(FIXED_DOS_DATE, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(dataBuf.length, 18);
    lfh.writeUInt32LE(dataBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    // Central directory header (46 bytes + filename)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(0x031e, 4); // version made by UNIX 3.0
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(UTF8_FLAG, 8);
    cdh.writeUInt16LE(0, 10); // STORE
    cdh.writeUInt16LE(FIXED_DOS_TIME, 12);
    cdh.writeUInt16LE(FIXED_DOS_DATE, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(dataBuf.length, 20);
    cdh.writeUInt32LE(dataBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk number start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42);

    localChunks.push(lfh, nameBuf, dataBuf);
    centralChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralChunks.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

export function parseAndVerifyZip(archiveBuf: Buffer): Map<string, ParsedZipEntry> {
  if (archiveBuf.length < 22 || archiveBuf.length > 32 * 1024 * 1024) {
    throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", "Archive empty, truncated, or exceeds 32 MiB limit");
  }

  // Locate End of Central Directory (with bounded comment window)
  const minOff = Math.max(0, archiveBuf.length - 65557);
  let eocdOff = -1;
  for (let i = archiveBuf.length - 22; i >= minOff; i--) {
    if (archiveBuf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = archiveBuf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === archiveBuf.length) {
        eocdOff = i;
        break;
      }
    }
  }
  if (eocdOff < 0) {
    throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", "Missing or malformed ZIP End of Central Directory");
  }

  const entryCount = archiveBuf.readUInt16LE(eocdOff + 10);
  const cdSize = archiveBuf.readUInt32LE(eocdOff + 12);
  const cdOffset = archiveBuf.readUInt32LE(eocdOff + 16);
  if (cdOffset + cdSize > eocdOff) {
    throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", "ZIP Central Directory extends past EOCD");
  }

  const entries = new Map<string, ParsedZipEntry>();
  let pos = cdOffset;
  for (let idx = 0; idx < entryCount; idx++) {
    if (pos + 46 > cdOffset + cdSize) {
      throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", `Truncated Central Directory entry #${idx}`);
    }
    if (archiveBuf.readUInt32LE(pos) !== 0x02014b50) {
      throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", `Invalid Central Directory signature at offset ${pos}`);
    }
    const method = archiveBuf.readUInt16LE(pos + 10);
    const cdCrc = archiveBuf.readUInt32LE(pos + 16);
    const compSize = archiveBuf.readUInt32LE(pos + 20);
    const uncompSize = archiveBuf.readUInt32LE(pos + 24);
    const nameLen = archiveBuf.readUInt16LE(pos + 28);
    const extraLen = archiveBuf.readUInt16LE(pos + 30);
    const commentLen = archiveBuf.readUInt16LE(pos + 32);
    const lfhOffset = archiveBuf.readUInt32LE(pos + 42);

    if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", `Truncated Central Directory filename at #${idx}`);
    }
    const entryPath = archiveBuf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    validateEntryPath(entryPath);
    if (entries.has(entryPath)) {
      throw new VsixVerificationError("E_VSIX_DUPLICATE_ENTRY", `Duplicate ZIP entry '${entryPath}'`);
    }
    if (method !== 0 || compSize !== uncompSize) {
      throw new VsixVerificationError(
        "E_VSIX_BAD_ARCHIVE",
        `Unsupported compression method=${method} for deterministic VSIX entry '${entryPath}'`,
      );
    }

    if (lfhOffset + 30 > cdOffset || archiveBuf.readUInt32LE(lfhOffset) !== 0x04034b50) {
      throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", `Invalid Local File Header for '${entryPath}'`);
    }
    const lfhCrc = archiveBuf.readUInt32LE(lfhOffset + 14);
    const lfhCompSize = archiveBuf.readUInt32LE(lfhOffset + 18);
    const lfhNameLen = archiveBuf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = archiveBuf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (
      lfhCompSize !== compSize ||
      lfhCrc !== cdCrc ||
      lfhNameLen !== nameLen ||
      dataEnd > cdOffset
    ) {
      throw new VsixVerificationError("E_VSIX_BAD_ARCHIVE", `Header/data bounds mismatch for '${entryPath}'`);
    }
    const lfhEntryPath = archiveBuf.subarray(lfhOffset + 30, lfhOffset + 30 + lfhNameLen).toString("utf8");
    if (lfhEntryPath !== entryPath) {
      throw new VsixVerificationError(
        "E_VSIX_BAD_ARCHIVE",
        `Local/Central filename mismatch ('${lfhEntryPath}' != '${entryPath}')`,
      );
    }

    const data = Buffer.from(archiveBuf.subarray(dataStart, dataEnd));
    const actualCrc = crc32Buffer(data);
    if (actualCrc !== cdCrc) {
      throw new VsixVerificationError(
        "E_VSIX_CRC_MISMATCH",
        `CRC-32 mismatch for '${entryPath}': header=0x${cdCrc.toString(16)} actual=0x${actualCrc.toString(16)}`,
      );
    }

    entries.set(entryPath, { path: entryPath, data, crc32: actualCrc, method });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

// ---------------------------------------------------------------------------
// VSIX Manifest Bundle Generator & Fail-Closed Round-Trip Verifier
// ---------------------------------------------------------------------------

export interface VsixIntegrityManifest {
  schema: string;
  lspVersion: string;
  publisher: string;
  extensionId: string;
  deterministicTimestamp: string;
  lspServerSha256: string | null;
  files: Record<string, { bytes: number; sha256: string }>;
}

export interface VsixBundleResult {
  version: string;
  entries: DeterministicZipEntryInput[];
  integrityManifest: VsixIntegrityManifest;
  archiveBuffer: Buffer;
  archiveSha256: string;
}

function sha256Hex(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function discoverDefaultLspServerPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "kotoba-lsp-server.mts");
}

export function buildVsixManifestBundle(
  opts: {
    version?: string;
    lspServerPath?: string;
  } = {},
): VsixBundleResult {
  const version = opts.version ?? VSIX_LSP_VERSION;
  const serverPath = opts.lspServerPath ?? discoverDefaultLspServerPath();
  const lspServerSha256 = existsSync(serverPath) ? sha256Hex(readFileSync(serverPath)) : null;

  const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json" />
  <Default Extension=".vsixmanifest" ContentType="text/xml" />
</Types>
`;

  const vsixManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="kotoba-lsp" Version="${version}" Publisher="kotoba-lang" />
    <DisplayName>Kotoba Language Server (Amu + Sonzai v1)</DisplayName>
    <Description xml:space="preserve">Resident incremental LSP v2.3 for pure Kotoba (.kotoba) and portable ClojureK (.cljk) with macro expansion preview, kotoba.sonzai/v1 schema hover, KTB-L001..L008 diagnostics, and Amu-first zero-fallback execution.</Description>
    <Categories>Programming Languages,Linters</Categories>
    <Tags>kotoba,cljk,sonzai,amu,lsp</Tags>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" Version="[1.90.0,)" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
  </Assets>
</PackageManifest>
`;

  const languageConfigJson = `${JSON.stringify(
    {
      comments: { lineComment: ";" },
      brackets: [
        ["(", ")"],
        ["[", "]"],
        ["{", "}"],
      ],
      autoClosingPairs: [
        { open: "(", close: ")" },
        { open: "[", close: "]" },
        { open: "{", close: "}" },
        { open: '"', close: '"', notIn: ["string"] },
      ],
      surroundingPairs: [
        ["(", ")"],
        ["[", "]"],
        ["{", "}"],
        ['"', '"'],
      ],
      wordPattern: "[a-zA-Z0-9_*+!?<>=$&/:-]+",
    },
    null,
    2,
  )}\n`;

  const packageJson = `${JSON.stringify(
    {
      name: "kotoba-lsp",
      displayName: "Kotoba Language Server",
      description: "Resident Kotoba LSP v2.3 (.kotoba / .cljk / kotoba.sonzai/v1) with native Amu check integration.",
      version,
      publisher: "kotoba-lang",
      license: "Apache-2.0",
      engines: { vscode: "^1.90.0" },
      categories: ["Programming Languages", "Linters"],
      activationEvents: ["onLanguage:kotoba", "onLanguage:kotoba-cljk"],
      contributes: {
        languages: [
          {
            id: "kotoba",
            aliases: ["Kotoba", "kotoba"],
            extensions: [".kotoba"],
            configuration: "./language-configuration.json",
          },
          {
            id: "kotoba-cljk",
            aliases: ["Kotoba CLJK", "cljk"],
            extensions: [".cljk"],
            configuration: "./language-configuration.json",
          },
        ],
        grammars: [
          {
            language: "kotoba",
            scopeName: "source.kotoba",
            path: "./syntaxes/kotoba.tmLanguage.json",
          },
          {
            language: "kotoba-cljk",
            scopeName: "source.kotoba",
            path: "./syntaxes/kotoba.tmLanguage.json",
          },
        ],
        commands: [
          {
            command: "kotoba.expandMacro",
            title: "Kotoba: Preview Macro Expansion",
          },
        ],
        semanticTokenTypes: [
          { id: "capability", description: "Kotoba capability keyword or effectful call" },
        ],
        configuration: {
          title: "Kotoba LSP",
          properties: {
            "kotoba.lsp.serverPath": {
              type: "string",
              default: "tools/kotoba-lsp-server.mts",
              description: "Path to Node 26 Kotoba LSP v2.3 server entrypoint.",
            },
            "kotoba.lsp.amuBin": {
              type: "string",
              default: "",
              description: "Optional path to verified native Amu Mach-O/ELF binary.",
            },
            "kotoba.lsp.macroExpandMaxDepth": {
              type: "integer",
              default: 8,
              minimum: 1,
              maximum: 16,
              description: "Bounded expansion depth for kotoba/expandMacro.",
            },
          },
        },
      },
    },
    null,
    2,
  )}\n`;

  const tmGrammarJson = `${JSON.stringify(
    {
      $schema: "https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json",
      name: "Kotoba",
      scopeName: "source.kotoba",
      patterns: [
        { include: "#comments" },
        { include: "#strings" },
        { include: "#sonzai-forms" },
        { include: "#core-forms" },
        { include: "#cid-keywords" },
        { include: "#type-keywords" },
        { include: "#keywords" },
        { include: "#numbers" },
      ],
      repository: {
        comments: {
          patterns: [{ name: "comment.line.semicolon.kotoba", match: ";.*$" }],
        },
        strings: {
          patterns: [
            {
              name: "string.quoted.double.kotoba",
              begin: '"',
              end: '"',
              patterns: [{ name: "constant.character.escape.kotoba", match: "\\\\." }],
            },
          ],
        },
        "sonzai-forms": {
          patterns: [
            {
              name: "keyword.control.sonzai.kotoba",
              match:
                "(?<=\\()(?:ontology|datatype|interface|class|property|relation|qualification-state|forbidden-claim|claim|evidence-locator|instance|invariant|action|ruleset|projection|deftype|defaction|defontology|defmacro)(?=[\\s\\)])",
            },
          ],
        },
        "core-forms": {
          patterns: [
            {
              name: "keyword.control.kotoba",
              match: "(?<=\\()(?:ns|defn-|defn|def-|def|let|loop|recur|if-let|when-let|when-not|when|cond->|cond->>|cond|if|do|fn|doto|->|->>)(?=[\\s\\)])",
            },
          ],
        },
        "cid-keywords": {
          patterns: [
            {
              name: "entity.name.type.cid.kotoba",
              match: ":cid/[a-z0-9-]+",
            },
          ],
        },
        "type-keywords": {
          patterns: [
            {
              name: "storage.type.kotoba",
              match:
                ":(?:i64|u64|i32|u32|i16|u16|i8|u8|f64|f32|decimal128|bool|str|string|bytes|unit|void|any|document|option|result|vec|map|set|handle|ptr|fn|kotoba/[A-Za-z0-9-]+)\\b",
            },
          ],
        },
        keywords: {
          patterns: [
            {
              name: "constant.other.keyword.kotoba",
              match: ":[a-zA-Z0-9_*+!?<>=/.-]+",
            },
          ],
        },
        numbers: {
          patterns: [
            {
              name: "constant.numeric.kotoba",
              match: "(?<=[\\s(\\[{])-?(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?)(?=[\\s)\\]}]|$)",
            },
          ],
        },
      },
    },
    null,
    2,
  )}\n`;

  const baseEntries: DeterministicZipEntryInput[] = [
    { path: "[Content_Types].xml", content: contentTypesXml },
    { path: "extension.vsixmanifest", content: vsixManifestXml },
    { path: "extension/language-configuration.json", content: languageConfigJson },
    { path: "extension/package.json", content: packageJson },
    { path: "extension/syntaxes/kotoba.tmLanguage.json", content: tmGrammarJson },
  ];

  const filesMeta: Record<string, { bytes: number; sha256: string }> = {};
  for (const e of [...baseEntries].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const buf = Buffer.from(e.content as string, "utf8");
    filesMeta[e.path] = {
      bytes: buf.length,
      sha256: sha256Hex(buf),
    };
  }

  const integrityManifest: VsixIntegrityManifest = {
    schema: VSIX_INTEGRITY_SCHEMA,
    lspVersion: version,
    publisher: "kotoba-lang",
    extensionId: "kotoba-lsp",
    deterministicTimestamp: "1980-01-01T00:00:00Z",
    lspServerSha256,
    files: filesMeta,
  };

  const allEntries: DeterministicZipEntryInput[] = [
    ...baseEntries,
    {
      path: "extension/kotoba-vsix-integrity.json",
      content: `${JSON.stringify(integrityManifest, null, 2)}\n`,
    },
  ];

  const archiveBuffer = buildDeterministicZip(allEntries);
  return {
    version,
    entries: allEntries.sort((a, b) => (a.path < b.path ? -1 : 1)),
    integrityManifest,
    archiveBuffer,
    archiveSha256: sha256Hex(archiveBuffer),
  };
}

export interface PackVsixResult {
  ok: true;
  command: "pack-vsix";
  outputPath: string;
  bytes: number;
  sha256: string;
  entryCount: number;
  lspVersion: string;
  manifest: VsixIntegrityManifest;
}

export function packDeterministicVsix(
  outputPath: string,
  opts: { version?: string; lspServerPath?: string } = {},
): PackVsixResult {
  const absOut = resolve(outputPath);
  const bundle = buildVsixManifestBundle(opts);
  mkdirSync(dirname(absOut), { recursive: true });
  writeFileSync(absOut, bundle.archiveBuffer);
  return {
    ok: true,
    command: "pack-vsix",
    outputPath: absOut,
    bytes: bundle.archiveBuffer.length,
    sha256: bundle.archiveSha256,
    entryCount: bundle.entries.length,
    lspVersion: bundle.version,
    manifest: bundle.integrityManifest,
  };
}

export type VerifyVsixResult =
  | {
      ok: true;
      command: "verify-vsix";
      vsixPath: string;
      bytes: number;
      sha256: string;
      entryCount: number;
      lspVersion: string;
      verifiedFiles: string[];
    }
  | {
      ok: false;
      command: "verify-vsix";
      vsixPath: string;
      code: string;
      message: string;
    };

export function verifyDeterministicVsix(vsixPath: string): VerifyVsixResult {
  const absPath = resolve(vsixPath);
  try {
    if (!existsSync(absPath) || !statSync(absPath).isFile()) {
      throw new VsixVerificationError("E_VSIX_NOT_FOUND", `VSIX archive not found: '${absPath}'`);
    }
    const buf = readFileSync(absPath);
    const entries = parseAndVerifyZip(buf);

    for (const req of VSIX_REQUIRED_ENTRIES) {
      if (!entries.has(req)) {
        throw new VsixVerificationError("E_VSIX_MISSING_ENTRY", `Missing required VSIX entry '${req}'`);
      }
    }

    // Refuse any forbidden Hermes/legacy dependency references across all entries
    for (const [entryPath, entry] of entries.entries()) {
      const lower = entry.data.toString("utf8").toLowerCase();
      for (const bad of FORBIDDEN_VSIX_TOKENS) {
        if (lower.includes(bad)) {
          throw new VsixVerificationError(
            "E_VSIX_FORBIDDEN_DEP",
            `VSIX entry '${entryPath}' contains forbidden token '${bad}'`,
          );
        }
      }
    }

    const pkg = JSON.parse(entries.get("extension/package.json")!.data.toString("utf8")) as {
      name?: string;
      publisher?: string;
      version?: string;
      contributes?: { languages?: Array<{ id?: string }> };
    };
    const manifestXml = entries.get("extension.vsixmanifest")!.data.toString("utf8");
    const integrity = JSON.parse(
      entries.get("extension/kotoba-vsix-integrity.json")!.data.toString("utf8"),
    ) as Partial<VsixIntegrityManifest>;

    if (integrity.schema !== VSIX_INTEGRITY_SCHEMA) {
      throw new VsixVerificationError(
        "E_VSIX_INVALID_MANIFEST",
        `Unexpected integrity schema '${String(integrity.schema)}'`,
      );
    }
    if (!pkg.version || pkg.version !== integrity.lspVersion || !manifestXml.includes(`Version="${pkg.version}"`)) {
      throw new VsixVerificationError(
        "E_VSIX_VERSION_MISMATCH",
        `Version mismatch across VSIX manifests (package=${pkg.version}, integrity=${integrity.lspVersion})`,
      );
    }
    if (pkg.publisher !== "kotoba-lang" || pkg.name !== "kotoba-lsp") {
      throw new VsixVerificationError("E_VSIX_INVALID_MANIFEST", "Unexpected VSIX publisher/extensionId");
    }

    const filePins = integrity.files ?? {};
    const verifiedFiles: string[] = [];
    for (const [relPath, expected] of Object.entries(filePins)) {
      const entry = entries.get(relPath);
      if (!entry) {
        throw new VsixVerificationError("E_VSIX_MISSING_ENTRY", `Integrity pin refers to missing entry '${relPath}'`);
      }
      const actualSha = sha256Hex(entry.data);
      if (entry.data.length !== expected.bytes || actualSha !== expected.sha256) {
        throw new VsixVerificationError(
          "E_VSIX_DIGEST_MISMATCH",
          `Digest/size mismatch for '${relPath}': expected ${expected.sha256} (${expected.bytes}B), got ${actualSha} (${entry.data.length}B)`,
        );
      }
      verifiedFiles.push(relPath);
    }

    return {
      ok: true,
      command: "verify-vsix",
      vsixPath: absPath,
      bytes: buf.length,
      sha256: sha256Hex(buf),
      entryCount: entries.size,
      lspVersion: pkg.version,
      verifiedFiles: verifiedFiles.sort(),
    };
  } catch (err) {
    if (err instanceof VsixVerificationError) {
      return { ok: false, command: "verify-vsix", vsixPath: absPath, code: err.code, message: err.message };
    }
    return {
      ok: false,
      command: "verify-vsix",
      vsixPath: absPath,
      code: "E_VSIX_BAD_ARCHIVE",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

function main(argv: string[]): number {
  let packPath: string | undefined;
  let verifyPath: string | undefined;
  let version = VSIX_LSP_VERSION;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pack-vsix" && argv[i + 1]) packPath = argv[++i];
    else if (a === "--verify-vsix" && argv[i + 1]) verifyPath = argv[++i];
    else if (a === "--version" && argv[i + 1]) version = argv[++i];
    else if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") {
      process.stdout.write(
        "Usage: node tools/kotoba-vsix-package.mts (--pack-vsix <out.vsix> | --verify-vsix <in.vsix>) [--version <ver>] [--json]\n",
      );
      return 0;
    } else {
      process.stderr.write(`Unknown argument: ${a}\n`);
      return 2;
    }
  }

  if ((!packPath && !verifyPath) || (packPath && verifyPath)) {
    process.stderr.write("Specify exactly one of --pack-vsix <out.vsix> or --verify-vsix <in.vsix>\n");
    return 2;
  }

  if (packPath) {
    const res = packDeterministicVsix(packPath, { version });
    if (json) {
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else {
      process.stdout.write(
        `pack-vsix: OK path=${res.outputPath} bytes=${res.bytes} entries=${res.entryCount} sha256=${res.sha256}\n`,
      );
    }
    return 0;
  }

  const res = verifyDeterministicVsix(verifyPath!);
  if (json) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else if (res.ok) {
    process.stdout.write(
      `verify-vsix: PASS path=${res.vsixPath} version=${res.lspVersion} entries=${res.entryCount} sha256=${res.sha256}\n`,
    );
  } else {
    process.stderr.write(`verify-vsix: FAIL [${res.code}] ${res.message}\n`);
  }
  return res.ok ? 0 : 1;
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(realpathSync(resolve(process.argv[1]))).href === import.meta.url;
  } catch {
    return fileURLToPath(import.meta.url) === resolve(process.argv[1]);
  }
})();

if (isMainModule) {
  process.exit(main(process.argv.slice(2)));
}
