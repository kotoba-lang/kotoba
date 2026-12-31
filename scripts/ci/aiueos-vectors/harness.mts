// Persistent single-process native C driver compiling and running all wired
// reproduced x86_64 ELF64 AIUEOS kernel objects via `cc -no-pie -Wl,-z,noexecstack`.
import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface, type Interface } from "node:readline";
import { promisify } from "node:util";
import { bytesToHex, type ContractSpec, hexToBytes, type PreparedVector } from "./edn.mts";

const execFileAsync = promisify(execFile);

const generateHarnessC = (specs: readonly ContractSpec[]): string => {
  const decls: string[] = [];
  const branches: string[] = [];
  const seenSyms = new Set<string>();
  for (const s of specs) {
    if (seenSyms.has(s.symbol)) continue;
    seenSyms.add(s.symbol);
    const params = s.arity === 0 ? "void" : Array.from({ length: s.arity }, () => "uintptr_t").join(", ");
    const callArgs = Array.from({ length: s.arity }, (_, i) => `a[${i}]`).join(", ");
    decls.push(`extern int64_t ${s.symbol}(${params});`);
    branches.push(
      `  else if (strcmp(sym, "${s.symbol}") == 0 && nargs == ${s.arity}) *rc_out = ${s.symbol}(${callArgs});`,
    );
  }
  const hasSha256Region = seenSyms.has("kotoba_aiueos_sha256_region");
  const shaBridge = hasSha256Region
    ? `
int64_t kotoba_aiueos_sha256(uintptr_t in, uintptr_t n, uintptr_t out, uintptr_t ws, uintptr_t wn) {
  if (!out || !ws || wn < 512) return 0;
  if (kotoba_aiueos_sha256_region(ws, wn, in, n) != 0) return 0;
  memcpy((void *)out, (const uint8_t *)ws + 424, 32);
  return 1;
}
`
    : "";
  return `#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

${decls.join("\n")}${shaBridge}

typedef struct { uint8_t *data; size_t len; } FileSlot;
static FileSlot g_slots[8];
static uint8_t g_low_buf[65536 + 64] __attribute__((aligned(4096)));
static uint8_t *g_heap_buf = NULL;
static size_t g_heap_cap = 0;
static uint8_t *g_buf = NULL;
static size_t g_len = 0;

static int hex_val(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
  if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
  return -1;
}

static int decode_hex(const char *s, size_t slen, uint8_t *dst, size_t n) {
  if (slen != n * 2) return -1;
  for (size_t i = 0; i < n; i++) {
    int hi = hex_val(s[i * 2]), lo = hex_val(s[i * 2 + 1]);
    if (hi < 0 || lo < 0) return -1;
    dst[i] = (uint8_t)((hi << 4) | lo);
  }
  return 0;
}

static uintptr_t parse_arg(const char *tok) {
  if (tok[0] == '@') return (uintptr_t)(g_buf + strtoull(tok + 1, NULL, 10));
  if (tok[0] == '-') return (uintptr_t)strtoll(tok, NULL, 10);
  return (uintptr_t)strtoull(tok, NULL, 10);
}

static int dispatch(const char *sym, int nargs, uintptr_t a[8], int64_t *rc_out) {
  if (0) {}
${branches.join("\n")}
  else return -1;
  return 0;
}

static char *next_tok(char **p) {
  char *s = *p;
  while (*s == ' ' || *s == '\\t' || *s == '\\r' || *s == '\\n') s++;
  if (*s == '\\0') { *p = s; return NULL; }
  char *start = s;
  while (*s && *s != ' ' && *s != '\\t' && *s != '\\r' && *s != '\\n') s++;
  if (*s) *s++ = '\\0';
  *p = s;
  return start;
}

static int ensure_buf(size_t len) {
  if (len <= 65536) {
    g_buf = g_low_buf;
    memset(g_low_buf, 0, len + 64);
    g_len = len;
    return 0;
  }
  size_t need = len + 64;
  if (need > g_heap_cap) {
    uint8_t *nb = (uint8_t *)realloc(g_heap_buf, need);
    if (!nb) return -1;
    g_heap_buf = nb;
    g_heap_cap = need;
  }
  g_buf = g_heap_buf;
  memset(g_buf, 0, need);
  g_len = len;
  return 0;
}

static int handle_load_file(char *cur) {
  char *t_slot = next_tok(&cur);
  char *t_path = next_tok(&cur);
  if (!t_slot || !t_path) { puts("ERR bad_load_file"); return 0; }
  int slot = atoi(t_slot);
  if (slot < 0 || slot >= 8) { puts("ERR bad_slot"); return 0; }
  FILE *fp = fopen(t_path, "rb");
  if (!fp) { puts("ERR fopen_failed"); return 0; }
  if (fseek(fp, 0, SEEK_END) != 0) { fclose(fp); puts("ERR fseek_failed"); return 0; }
  long sz = ftell(fp);
  if (sz < 0 || fseek(fp, 0, SEEK_SET) != 0) { fclose(fp); puts("ERR ftell_failed"); return 0; }
  uint8_t *data = (uint8_t *)malloc((size_t)sz + 1);
  if (!data) { fclose(fp); puts("ERR oom"); return 0; }
  size_t got = (sz > 0) ? fread(data, 1, (size_t)sz, fp) : 0;
  fclose(fp);
  if (got != (size_t)sz) { free(data); puts("ERR short_read"); return 0; }
  free(g_slots[slot].data);
  g_slots[slot].data = data;
  g_slots[slot].len = (size_t)sz;
  printf("OK %zu\\n", (size_t)sz);
  return 0;
}

static int handle_copy_file(char *cur) {
  char *t_slot = next_tok(&cur);
  char *t_off = next_tok(&cur);
  if (!t_slot || !t_off) { puts("ERR bad_copy_file"); return 0; }
  int slot = atoi(t_slot);
  size_t off = (size_t)strtoull(t_off, NULL, 10);
  if (slot < 0 || slot >= 8 || !g_slots[slot].data) { puts("ERR slot_empty"); return 0; }
  if (off > g_len || g_slots[slot].len > g_len - off) { puts("ERR copy_oob"); return 0; }
  memcpy(g_buf + off, g_slots[slot].data, g_slots[slot].len);
  puts("OK");
  return 0;
}

static int handle_patch(char *cur) {
  char *t_off = next_tok(&cur);
  char *t_hex = next_tok(&cur);
  if (!t_off || !t_hex) { puts("ERR bad_patch"); return 0; }
  size_t off = (size_t)strtoull(t_off, NULL, 10);
  size_t hlen = strlen(t_hex);
  if (hlen % 2 != 0) { puts("ERR odd_hex"); return 0; }
  size_t n = hlen / 2;
  if (off > g_len || n > g_len - off) { puts("ERR patch_oob"); return 0; }
  if (decode_hex(t_hex, hlen, g_buf + off, n) != 0) { puts("ERR bad_hex"); return 0; }
  puts("OK");
  return 0;
}

static int handle_call(char *cur) {
  char *sym = next_tok(&cur);
  char *t_nargs = next_tok(&cur);
  if (!sym || !t_nargs) { puts("ERR bad_call"); return 0; }
  int nargs = atoi(t_nargs);
  if (nargs < 0 || nargs > 8) { puts("ERR bad_nargs"); return 0; }
  uintptr_t a[8] = {0, 0, 0, 0, 0, 0, 0, 0};
  for (int i = 0; i < nargs; i++) {
    char *ta = next_tok(&cur);
    if (!ta) { puts("ERR missing_arg"); return 0; }
    a[i] = parse_arg(ta);
  }
  char *t_nreads = next_tok(&cur);
  if (!t_nreads) { puts("ERR missing_nreads"); return 0; }
  int nreads = atoi(t_nreads);
  if (nreads < 0 || nreads > 64) { puts("ERR bad_nreads"); return 0; }
  size_t roff[64], rlen[64];
  for (int i = 0; i < nreads; i++) {
    char *to = next_tok(&cur);
    char *tl = next_tok(&cur);
    if (!to || !tl) { puts("ERR missing_read"); return 0; }
    roff[i] = (size_t)strtoull(to, NULL, 10);
    rlen[i] = (size_t)strtoull(tl, NULL, 10);
    if (roff[i] > g_len || rlen[i] > g_len - roff[i]) { puts("ERR read_oob"); return 0; }
  }
  int64_t rc = 0;
  if (dispatch(sym, nargs, a, &rc) != 0) { puts("ERR unknown_sym"); return 0; }
  printf("RC %lld", (long long)rc);
  for (int i = 0; i < nreads; i++) {
    putchar(' ');
    if (rlen[i] == 0) putchar('-');
    else for (size_t j = 0; j < rlen[i]; j++) printf("%02x", g_buf[roff[i] + j]);
  }
  putchar('\\n');
  return 0;
}

int main(void) {
  char *line = NULL;
  size_t cap = 0;
  while (getline(&line, &cap, stdin) >= 0) {
    char *cur = line;
    char *cmd = next_tok(&cur);
    if (!cmd) continue;
    if (strcmp(cmd, "QUIT") == 0) break;
    else if (strcmp(cmd, "LOAD_FILE") == 0) handle_load_file(cur);
    else if (strcmp(cmd, "INIT") == 0) {
      char *tl = next_tok(&cur);
      if (!tl || ensure_buf((size_t)strtoull(tl, NULL, 10)) != 0) puts("ERR init_failed");
      else printf("OK %llu\\n", (unsigned long long)(uintptr_t)g_buf);
    } else if (strcmp(cmd, "COPY_FILE") == 0) handle_copy_file(cur);
    else if (strcmp(cmd, "PATCH") == 0) handle_patch(cur);
    else if (strcmp(cmd, "CALL") == 0) handle_call(cur);
    else puts("ERR unknown_cmd");
    fflush(stdout);
  }
  free(line);
  free(g_heap_buf);
  for (int i = 0; i < 8; i++) free(g_slots[i].data);
  return 0;
}
`;
};

export type StepOutput = { rc: bigint; bufAddr: bigint; reads: Uint8Array[] };

export class HarnessSession {
  private readonly tmpDir: string;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly rl: Interface;
  private readonly waiters: { resolve: (line: string) => void; reject: (err: Error) => void }[] = [];
  private readonly queued: string[] = [];
  private closedError: Error | null = null;
  private stderrBuf = "";
  private readonly exitPromise: Promise<void>;

  private constructor(tmpDir: string, child: ChildProcessWithoutNullStreams) {
    this.tmpDir = tmpDir;
    this.child = child;
    this.rl = createInterface({ input: child.stdout });
    this.rl.on("line", (line) => {
      const w = this.waiters.shift();
      if (w) w.resolve(line);
      else this.queued.push(line);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (this.stderrBuf.length < 4096) this.stderrBuf += chunk.toString("utf8");
    });
    this.exitPromise = new Promise<void>((resolve) => {
      child.once("close", (code, signal) => {
        const err = new Error(`harness exited early (code=${code}, signal=${signal}): ${this.stderrBuf}`);
        this.closedError = err;
        while (this.waiters.length > 0) this.waiters.shift()!.reject(err);
        resolve();
      });
    });
  }

  static async open(specs: readonly ContractSpec[], objectsDir: string): Promise<HarnessSession> {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aiueos-vectors-"));
    try {
      const src = path.join(tmpDir, "harness.c");
      const bin = path.join(tmpDir, "harness");
      await writeFile(src, generateHarnessC(specs), "utf8");
      const objs = [...new Set(specs.map((s) => path.join(objectsDir, s.objectFile)))];
      await execFileAsync(
        "cc",
        ["-no-pie", "-Wl,-z,noexecstack", "-O2", src, ...objs, "-o", bin],
        { timeout: 60000 },
      );
      const child = spawn(bin, [], { stdio: ["pipe", "pipe", "pipe"] });
      return new HarnessSession(tmpDir, child);
    } catch (err) {
      await rm(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  private async send(line: string): Promise<string> {
    if (this.closedError) throw this.closedError;
    await new Promise<void>((resolve, reject) => {
      this.child.stdin.write(`${line}\n`, "utf8", (err) => (err ? reject(err) : resolve()));
    });
    if (this.queued.length > 0) return this.queued.shift()!;
    if (this.closedError) throw this.closedError;
    return await new Promise<string>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  async loadFile(slot: number, absPath: string): Promise<number> {
    const resp = await this.send(`LOAD_FILE ${slot} ${absPath}`);
    if (!resp.startsWith("OK ")) throw new Error(`LOAD_FILE failed: ${resp}`);
    return Number.parseInt(resp.slice(3), 10);
  }

  async runVector(v: PreparedVector): Promise<StepOutput[]> {
    const initResp = await this.send(`INIT ${v.imageBytes}`);
    if (!initResp.startsWith("OK ")) throw new Error(`${v.vectorName}: INIT failed: ${initResp}`);
    const bufAddr = BigInt(initResp.slice(3));
    if (v.copyFileSlot) {
      const cpResp = await this.send(`COPY_FILE ${v.copyFileSlot.slot} ${v.copyFileSlot.offset}`);
      if (cpResp !== "OK") throw new Error(`${v.vectorName}: COPY_FILE failed: ${cpResp}`);
    }
    for (const p of v.patches) {
      if (p.bytes.length === 0) continue;
      const pResp = await this.send(`PATCH ${p.offset} ${bytesToHex(p.bytes)}`);
      if (pResp !== "OK") throw new Error(`${v.vectorName}: PATCH@${p.offset} failed: ${pResp}`);
    }
    const out: StepOutput[] = [];
    for (const st of v.steps) {
      const readArgs = st.expectMemory.flatMap((m) => [String(m.offset), String(m.bytes.length)]);
      const cmd = [
        "CALL",
        st.symbol,
        String(st.args.length),
        ...st.args,
        String(st.expectMemory.length),
        ...readArgs,
      ].join(" ");
      const resp = await this.send(cmd);
      if (!resp.startsWith("RC ")) throw new Error(`${v.vectorName}: CALL failed: ${resp}`);
      const parts = resp.split(" ");
      const rc = BigInt(parts[1]);
      const reads: Uint8Array[] = [];
      for (let i = 0; i < st.expectMemory.length; i++) {
        const tok = parts[2 + i] ?? "-";
        reads.push(tok === "-" ? new Uint8Array(0) : hexToBytes(tok));
      }
      out.push({ rc, bufAddr, reads });
    }
    return out;
  }

  async close(): Promise<void> {
    try {
      if (!this.closedError) {
        this.child.stdin.end("QUIT\n", "utf8");
      }
      await this.exitPromise;
    } finally {
      this.rl.close();
      await rm(this.tmpDir, { recursive: true, force: true });
    }
  }
}
