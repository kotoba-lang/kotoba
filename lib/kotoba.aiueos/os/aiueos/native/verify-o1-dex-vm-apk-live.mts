/**
 * KOTOBA-1050 (parent KOTOBA-1045, M2 Wave 2: os-zygote-art-apk).
 * Live Dual-ISA runner on `gad@gad` for `o1_dex_vm_apk.kotoba`.
 *
 * Pure TypeScript (.mts) — zero .sh, zero .mjs, zero committed C or assembly.
 * Uses ephemeral `/tmp/subsys-dex-live-*` scratch dir on `gad@gad` and removes
 * it in a `finally` block.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CLAIM_CEILING,
  DEX_VM_APK_EXPORTS,
  DEX_VM_APK_MUTANTS,
  ERR,
  PINNED_AMU_PATH_ON_GAD,
  PINNED_AMU_REVISION,
  VM_ARR_HANDLE,
  adler32Ref,
  buildApkZip,
  buildDexBinary,
  buildSampleMethods,
  crc32Ref,
  runDalvikOracle,
} from "./verify-o1-dex-vm-apk.mts";

export interface LiveVerificationReport {
  readonly ok: boolean;
  readonly host: string;
  readonly amuRevision: string;
  readonly objects: Record<string, { bytes: number; textBytes: number; sha256: string; abiCheck: string }>;
  readonly dexChecks: number;
  readonly apkChecks: number;
  readonly negativeControls: { name: string; expected: number; got: number; ok: boolean }[];
  readonly mutants: { name: string; killed: boolean; detail: string }[];
  readonly claimCeiling: typeof CLAIM_CEILING;
}

function buildPythonLiveDriver(fixturesJsonPath: string, workDir: string): string {
  // Pure ephemeral script run inside /tmp/subsys-dex-* on gad@gad; never committed.
  return `
import ctypes, hashlib, json, os, shutil, struct, subprocess, sys

WORK = ${JSON.stringify(workDir)}
AMU = os.path.expanduser(${JSON.stringify(PINNED_AMU_PATH_ON_GAD)})
EXPORTS = ${JSON.stringify([...DEX_VM_APK_EXPORTS])}
MUTANTS = ${JSON.stringify(DEX_VM_APK_MUTANTS)}
FX = json.load(open(${JSON.stringify(fixturesJsonPath)}))

def verify_a64_object(path, expected_exports):
    blob = open(path, "rb").read()
    assert len(blob) >= 64 and blob[:16] == b"\\x7fELF\\x02\\x01\\x01\\x00" + b"\\x00"*8, "not ELF64 LE"
    etype, machine, version, entry, phoff, shoff, flags, ehsize, phentsize, phnum, shentsize, shnum, shstrndx = struct.unpack_from("<HHIQQQIHHHHHH", blob, 16)
    assert (etype, machine, version, phnum) == (1, 183, 1, 0), f"not ET_REL/EM_AARCH64: {(etype, machine, phnum)}"
    secs = [struct.unpack_from("<IIQQQQIIQQ", blob, shoff + i*64) for i in range(shnum)]
    shstr = blob[secs[shstrndx][4]:secs[shstrndx][4]+secs[shstrndx][5]]
    def sname(off):
        return shstr[off:shstr.find(b"\\x00", off)].decode("ascii")
    names = [sname(s[0]) for s in secs]
    assert ".bss" not in names and ".high_bss" not in names, f"unexpected bss in {names}"
    by = {n: i for i, n in enumerate(names)}
    symsec = secs[by[".symtab"]]
    strsec = secs[by[".strtab"]]
    strtab = blob[strsec[4]:strsec[4]+strsec[5]]
    def symname(off):
        return strtab[off:strtab.find(b"\\x00", off)].decode("ascii")
    syms = []
    for off in range(symsec[4], symsec[4]+symsec[5], 24):
        n, info, other, shndx, val, sz = struct.unpack_from("<IBBHQQ", blob, off)
        syms.append((symname(n), info, other, shndx, val, sz))
    for exp in expected_exports:
        found = [s for s in syms if s[0] == exp]
        assert len(found) == 1 and found[0][1] == 0x12 and found[0][3] == by[".text"] and found[0][5] > 0, f"bad export {exp}: {found}"
    undef = [s for s in syms if s[3] == 0 and s[0]]
    assert not undef, f"unexpected undef symbols: {undef}"
    return f"AIUEOS_A64_OBJECT_OK target=aarch64-aiueos-kernel-v1 export={','.join(expected_exports)} text={secs[by['.text']][5]} bytes={len(blob)}"

def compile_dual(src_path, tag):
    env = dict(os.environ, KEXE_CAP_RESOURCES_35=WORK)
    out = {}
    for tgt, suf in [("x86_64-aiueos-kernel-v1", "x64"), ("aarch64-aiueos-kernel-v1", "a64")]:
        obj = f"{WORK}/{tag}_{suf}.o"
        p = subprocess.run([AMU, "compile", src_path, "--target", tgt, "--artifact", "object", "--output", obj, "--fuel", "16777216"], env=env, cwd=WORK, capture_output=True, text=True)
        assert p.returncode == 0, f"compile failed {tag} {tgt}: {p.stderr}"
        raw = open(obj, "rb").read()
        sha = hashlib.sha256(raw).hexdigest()
        if suf == "x64":
            v = subprocess.run(["python3", f"{WORK}/verify-kotoba-kernel-object.py", obj, "", ",".join(EXPORTS)], capture_output=True, text=True)
            assert v.returncode == 0, f"x64 ABI failed: {v.stdout} {v.stderr}"
            abi = v.stdout.strip()
        else:
            abi = verify_a64_object(obj, EXPORTS)
        # Extract .text size directly from ELF section header
        shoff = struct.unpack_from("<Q", raw, 40)[0]
        shnum, shstrndx = struct.unpack_from("<HH", raw, 60)
        secs = [struct.unpack_from("<IIQQQQIIQQ", raw, shoff + i*64) for i in range(shnum)]
        shstr = raw[secs[shstrndx][4]:secs[shstrndx][4]+secs[shstrndx][5]]
        tbytes = next(s[5] for s in secs if shstr[s[0]:shstr.find(b"\\x00", s[0])] == b".text")
        out[tgt] = {"path": obj, "bytes": len(raw), "textBytes": tbytes, "sha256": sha, "abiCheck": abi}
    return out

def link_so(obj_path, so_path):
    # Compile a tiny ephemeral C wrapper inside /tmp/subsys-dex-* to execute the freestanding ET_REL object
    p = subprocess.run(["gcc", "-no-pie", "-O2", obj_path, "-o", so_path + ".bin", "-x", "c", "-"],
                       input="""
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
extern int64_t o1_dex_validate(int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_dex_adler32(int64_t, int64_t, int64_t);
extern int64_t o1_dex_read_code_item(int64_t, int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_dex_vm_exec(int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_zip_crc32(int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_apk_validate_zip(int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_apk_find_entry(int64_t, int64_t, int64_t, int64_t);
extern int64_t o1_apk_check_sig_block(int64_t, int64_t, int64_t, int64_t, int64_t);
static unsigned char *slurp(const char *p, size_t *out_n) {
    FILE *f = fopen(p, "rb"); if (!f) { perror(p); exit(2); }
    fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET);
    unsigned char *b = (unsigned char*)malloc(n > 0 ? n : 1);
    if (n > 0 && fread(b, 1, n, f) != (size_t)n) exit(2);
    fclose(f); *out_n = (size_t)n; return b;
}
int main(int argc, char **argv) {
    const char *op = argv[1];
    size_t n = 0;
    unsigned char *b = slurp(argv[2], &n);
    if (!strcmp(op, "dex_validate")) {
        uint64_t out[12] = {0};
        int64_t rc = o1_dex_validate((int64_t)(uintptr_t)b, (int64_t)n, (int64_t)(uintptr_t)out, 96);
        printf("%lld", (long long)rc);
        for (int i = 0; i < 12; i++) printf(" %llu", (unsigned long long)out[i]);
        printf("\\\\n");
    } else if (!strcmp(op, "adler32")) {
        int64_t st = strtoll(argv[3], NULL, 10);
        printf("%lld\\\\n", (long long)o1_dex_adler32((int64_t)(uintptr_t)b, (int64_t)n, st));
    } else if (!strcmp(op, "read_code")) {
        int64_t off = strtoll(argv[3], NULL, 10);
        uint64_t out[6] = {0};
        int64_t rc = o1_dex_read_code_item((int64_t)(uintptr_t)b, (int64_t)n, off, (int64_t)(uintptr_t)out, 48);
        printf("%lld %llu %llu %llu %llu\\\\n", (long long)rc, (unsigned long long)out[0], (unsigned long long)out[1], (unsigned long long)out[4], (unsigned long long)out[5]);
    } else if (!strcmp(op, "vm_exec")) {
        size_t wn = 0;
        unsigned char *w = slurp(argv[3], &wn);
        int64_t rc = o1_dex_vm_exec((int64_t)(uintptr_t)b, (int64_t)n, (int64_t)(uintptr_t)w, (int64_t)wn);
        int64_t st, rv, steps, pc;
        memcpy(&st, w + 32, 8); memcpy(&rv, w + 40, 8); memcpy(&steps, w + 48, 8); memcpy(&pc, w + 56, 8);
        printf("%lld %lld %lld %lld %lld", (long long)rc, (long long)st, (long long)rv, (long long)steps, (long long)pc);
        int64_t alen = 0; memcpy(&alen, w + 24, 8);
        for (int i = 0; i < alen && i < 16; i++) { int32_t v = 0; memcpy(&v, w + 576 + i*4, 4); printf(" %d", v); }
        printf("\\\\n");
    } else if (!strcmp(op, "crc32")) {
        int64_t st = strtoll(argv[3], NULL, 10), sz = strtoll(argv[4], NULL, 10);
        printf("%lld\\\\n", (long long)o1_zip_crc32((int64_t)(uintptr_t)b, (int64_t)n, st, sz));
    } else if (!strcmp(op, "apk_validate")) {
        uint64_t out[8] = {0};
        int64_t rc = o1_apk_validate_zip((int64_t)(uintptr_t)b, (int64_t)n, (int64_t)(uintptr_t)out, 64);
        printf("%lld", (long long)rc);
        for (int i = 0; i < 8; i++) printf(" %llu", (unsigned long long)out[i]);
        printf("\\\\n");
    } else if (!strcmp(op, "apk_find")) {
        const char *name = argv[3]; size_t nl = strlen(name);
        unsigned char req[512] = {0};
        uint64_t u = nl; memcpy(req, &u, 8); memcpy(req + 64, name, nl);
        int64_t rc = o1_apk_find_entry((int64_t)(uintptr_t)b, (int64_t)n, (int64_t)(uintptr_t)req, sizeof(req));
        uint64_t off, sz, crc, meth;
        memcpy(&off, req + 8, 8); memcpy(&sz, req + 16, 8); memcpy(&crc, req + 24, 8); memcpy(&meth, req + 32, 8);
        printf("%lld %llu %llu %llu %llu\\\\n", (long long)rc, (unsigned long long)off, (unsigned long long)sz, (unsigned long long)crc, (unsigned long long)meth);
    } else if (!strcmp(op, "sig_block")) {
        int64_t cdoff = strtoll(argv[3], NULL, 10);
        uint64_t out[4] = {0};
        int64_t rc = o1_apk_check_sig_block((int64_t)(uintptr_t)b, (int64_t)n, cdoff, (int64_t)(uintptr_t)out, 32);
        printf("%lld %llu %llu %llu %llu\\\\n", (long long)rc, (unsigned long long)out[0], (unsigned long long)out[1], (unsigned long long)out[2], (unsigned long long)out[3]);
    }
    return 0;
}
""", capture_output=True, text=True)
    assert p.returncode == 0, f"link failed: {p.stderr}"
    return so_path + ".bin"

def run_bin(bin_path, args, timeout=5):
    try:
        p = subprocess.run([bin_path] + [str(a) for a in args], capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except subprocess.TimeoutExpired:
        return -999, "", "timeout"

def write_bin(name, hx):
    p = f"{WORK}/{name}.bin"
    open(p, "wb").write(bytes.fromhex(hx))
    return p

def make_ws(code_off, max_fuel, args, arr):
    buf = bytearray(1088)
    struct.pack_into("<qqqq", buf, 0, code_off, max_fuel, len(args), len(arr))
    for i, a in enumerate(args):
        struct.pack_into("<q", buf, 64 + i*8, a)
    for i, v in enumerate(arr):
        struct.pack_into("<i", buf, 576 + i*4, v)
    return bytes(buf)

def run_suite(bin_path):
    dex_checks = 0
    apk_checks = 0
    neg = []
    # DEX files
    d35 = write_bin("dex35", FX["dex35"])
    d39 = write_bin("dex39", FX["dex39"])
    d35b = bytes.fromhex(FX["dex35"])
    d39b = bytes.fromhex(FX["dex39"])
    # 1. DEX 035 & 039 validate
    rc, out, _ = run_bin(bin_path, ["dex_validate", d35])
    assert rc == 0 and out.startswith("35 "), f"dex35 validate failed: {rc} {out}"
    dex_checks += 1
    rc, out, _ = run_bin(bin_path, ["dex_validate", d39])
    assert rc == 0 and out.startswith("39 "), f"dex39 validate failed: {rc} {out}"
    dex_checks += 1
    # 2. Adler-32 exact match
    rc, out, _ = run_bin(bin_path, ["adler32", d35, 12])
    assert rc == 0 and int(out) == FX["dex35Adler"], f"adler32 mismatch: {out} vs {FX['dex35Adler']}"
    dex_checks += 1
    # 3. Read code_item
    mo = FX["methodOffsets"]
    rc, out, _ = run_bin(bin_path, ["read_code", d35, mo["fib"]])
    assert rc == 0 and out.startswith("13 5 1 13 "), f"read_code fib failed: {out}"
    dex_checks += 1
    # 4. Run live Dalvik methods against TS oracle
    for tc in FX["vmCases"]:
        ws_path = f"{WORK}/ws_{tc['name']}.bin"
        open(ws_path, "wb").write(make_ws(mo[tc["method"]], tc["fuel"], tc["args"], tc["arr"]))
        rc, out, _ = run_bin(bin_path, ["vm_exec", d35, ws_path])
        assert rc == 0, f"vm_exec {tc['name']} crashed rc={rc}"
        parts = [int(x) for x in out.split()]
        assert parts[0] == tc["wantStatus"] and parts[2] == tc["wantValue"], f"vm_exec {tc['name']} got {parts} want ({tc['wantStatus']}, {tc['wantValue']})"
        if tc.get("wantArr") is not None:
            assert parts[5:5+len(tc["wantArr"])] == tc["wantArr"], f"vm_exec {tc['name']} arr got {parts[5:]} want {tc['wantArr']}"
        dex_checks += 1
    # 5. APK/ZIP live tests
    apk_p = write_bin("apk_signed", FX["apkSigned"])
    rc, out, _ = run_bin(bin_path, ["apk_validate", apk_p])
    parts = [int(x) for x in out.split()]
    assert rc == 0 and parts[0] == 2 and parts[5] == 1, f"apk_validate signed failed: {out}"
    apk_checks += 1
    rc, out, _ = run_bin(bin_path, ["apk_find", apk_p, "classes.dex"])
    parts = [int(x) for x in out.split()]
    assert rc == 0 and parts[0] > 0 and parts[2] == len(d35b) and parts[3] == FX["dex35Crc"], f"apk_find classes.dex failed: {out}"
    apk_checks += 1
    rc, out, _ = run_bin(bin_path, ["apk_find", apk_p, "AndroidManifest.xml"])
    parts = [int(x) for x in out.split()]
    assert rc == 0 and parts[0] > 0 and parts[2] == FX["manifestLen"] and parts[3] == FX["manifestCrc"], f"apk_find manifest failed: {out}"
    apk_checks += 1
    rc, out, _ = run_bin(bin_path, ["sig_block", apk_p, FX["apkSignedCdOff"]])
    parts = [int(x) for x in out.split()]
    assert rc == 0 and parts[0] == 1 and parts[1] == 1 and (parts[4] & 1) == 1, f"sig_block failed: {out}"
    apk_checks += 1
    rc, out, _ = run_bin(bin_path, ["crc32", d35, 0, len(d35b)])
    assert rc == 0 and int(out) == FX["dex35Crc"], f"crc32 mismatch: {out} vs {FX['dex35Crc']}"
    apk_checks += 1
    # 6. Fail-closed negative controls (14 real malformed inputs!)
    for nc in FX["negatives"]:
        np = write_bin(f"neg_{nc['name']}", nc["hex"])
        args = [nc["op"], np] + nc.get("args", [])
        if nc["op"] == "vm_exec":
            wp = f"{WORK}/neg_ws_{nc['name']}.bin"
            open(wp, "wb").write(make_ws(nc["codeOff"], nc["fuel"], nc["vmArgs"], nc["arr"]))
            args = ["vm_exec", np, wp]
        rc, out, _ = run_bin(bin_path, args)
        got = int(out.split()[0]) if rc == 0 and out else rc
        ok = (rc == 0 and got == nc["wantErr"])
        neg.append({"name": nc["name"], "expected": nc["wantErr"], "got": got, "ok": ok})
    return {"dexChecks": dex_checks, "apkChecks": apk_checks, "negativeControls": neg}

# Main execution
src_path = f"{WORK}/o1_dex_vm_apk.kotoba"
base_objs = compile_dual(src_path, "base")
base_bin = link_so(base_objs["x86_64-aiueos-kernel-v1"]["path"], f"{WORK}/base_run")
base_res = run_suite(base_bin)
assert all(n["ok"] for n in base_res["negativeControls"]), f"negative control failed: {base_res['negativeControls']}"

# Targeted live mutants
base_src = open(src_path).read()
mut_results = []
for m in MUTANTS:
    assert base_src.count(m["target"]) == 1, f"mutant {m['name']} target count != 1"
    msrc = f"{WORK}/mut_{m['name']}.kotoba"
    open(msrc, "w").write(base_src.replace(m["target"], m["replacement"], 1))
    env = dict(os.environ, KEXE_CAP_RESOURCES_35=WORK)
    mobj = f"{WORK}/mut_{m['name']}.o"
    p = subprocess.run([AMU, "compile", msrc, "--target", "x86_64-aiueos-kernel-v1", "--artifact", "object", "--output", mobj, "--fuel", "16777216"], env=env, cwd=WORK, capture_output=True, text=True)
    assert p.returncode == 0, f"mutant {m['name']} failed to compile: {p.stderr}"
    mbin = link_so(mobj, f"{WORK}/mut_{m['name']}_run")
    try:
        mres = run_suite(mbin)
        failed_neg = [n for n in mres["negativeControls"] if not n["ok"]]
        if failed_neg:
            mut_results.append({"name": m["name"], "killed": True, "detail": f"neg:{failed_neg[0]['name']} got={failed_neg[0]['got']} want={failed_neg[0]['expected']}"})
        else:
            mut_results.append({"name": m["name"], "killed": False, "detail": "SURVIVED"})
    except AssertionError as e:
        mut_results.append({"name": m["name"], "killed": True, "detail": str(e)[:120]})

report = {
    "ok": all(n["ok"] for n in base_res["negativeControls"]) and all(m["killed"] for m in mut_results),
    "objects": {k: {fk: fv for fk, fv in v.items() if fk != "path"} for k, v in base_objs.items()},
    "dexChecks": base_res["dexChecks"],
    "apkChecks": base_res["apkChecks"],
    "negativeControls": base_res["negativeControls"],
    "mutants": mut_results,
}
print(json.dumps(report))
`;
}

export function buildLiveFixtures() {
  const methods = buildSampleMethods();
  const dex35 = buildDexBinary(methods, 35);
  const dex39 = buildDexBinary(methods, 39);
  const manifest = Buffer.from("AIUEOS_ANDROID_MANIFEST_XML_V1");

  const apkSigned = buildApkZip([
    { name: "AndroidManifest.xml", data: manifest },
    { name: "classes.dex", data: dex35.bytes },
  ], { withApkSigBlock: true });

  // Build VM test cases against independent TS oracle
  const vmSpec = [
    { name: "fib_0", method: "fib", args: [0], arr: [] as number[], fuel: 1000 },
    { name: "fib_1", method: "fib", args: [1], arr: [] as number[], fuel: 1000 },
    { name: "fib_10", method: "fib", args: [10], arr: [] as number[], fuel: 1000 },
    { name: "fib_20", method: "fib", args: [20], arr: [] as number[], fuel: 10000 },
    { name: "alu_pos", method: "alu", args: [17], arr: [] as number[], fuel: 1000 },
    { name: "alu_neg", method: "alu", args: [-13], arr: [] as number[], fuel: 1000 },
    { name: "arr_sum", method: "arrSum", args: [VM_ARR_HANDLE], arr: [10, 20, 30, 40, -5], fuel: 1000 },
    { name: "ret_void", method: "retVoid", args: [], arr: [] as number[], fuel: 100 },
    { name: "int_min_div_neg1", method: "intMinDivNeg1", args: [], arr: [] as number[], fuel: 100 },
  ];
  const vmCases = vmSpec.map((tc) => {
    const m = methods.find((x) => x.name === tc.method)!;
    const arrCopy = [...tc.arr];
    const oracle = runDalvikOracle(m.insns, m.regs, m.ins, tc.args, arrCopy, tc.fuel);
    return {
      name: tc.name,
      method: tc.method,
      args: tc.args,
      arr: tc.arr,
      fuel: tc.fuel,
      wantStatus: oracle.status,
      wantValue: oracle.value,
      wantArr: tc.arr.length > 0 ? arrCopy : null,
    };
  });

  // Malformed DEX / APK fixtures for fail-closed negative controls
  const reSignDex = (b: Buffer): Buffer => {
    const out = Buffer.from(b);
    out.writeUInt32LE(adler32Ref(out, 12), 8);
    return out;
  };
  const badMagic = Buffer.from(dex35.bytes);
  badMagic.write("dex\n037\0", 0, "ascii");
  const badChecksum = Buffer.from(dex35.bytes);
  badChecksum[badChecksum.length - 1] ^= 0x01;
  const badEndian = Buffer.from(dex35.bytes);
  badEndian.writeUInt32LE(0x78563412, 40);
  const badEndianSigned = reSignDex(badEndian);
  const badSize = Buffer.from(dex35.bytes);
  badSize.writeUInt32LE(badSize.length + 16, 32);
  const badSizeSigned = reSignDex(badSize);
  const badTable = Buffer.from(dex35.bytes);
  badTable.writeUInt32LE(9999, 56); // string_ids_size overflow
  const badTableSigned = reSignDex(badTable);

  const badEocd = Buffer.from(apkSigned.bytes);
  badEocd.writeUInt32LE(0xdeadbeef, apkSigned.eocdOff);
  const traversalApk = buildApkZip([{ name: "../classes.dex", data: Buffer.from("evil") }]);
  const overlapApk = buildApkZip([{ name: "classes.dex", data: Buffer.from("hello world") }]);
  const overlapMut = Buffer.from(overlapApk.bytes);
  overlapMut.writeUInt32LE(9999, overlapApk.cdOff + 20); // comp_sz exceeds payload
  overlapMut.writeUInt32LE(9999, overlapApk.cdOff + 24);
  const badCrcApk = Buffer.from(apkSigned.bytes);
  badCrcApk[30 + "AndroidManifest.xml".length] ^= 0x01;
  const deflateApk = buildApkZip([{ name: "classes.dex", data: Buffer.from("hello") , method: 8 }]);
  const bombApk = buildApkZip([{ name: "classes.dex", data: Buffer.alloc(16), method: 8, fakeUncompSize: 10000 }]);
  const zip64Apk = Buffer.from(apkSigned.bytes);
  zip64Apk.writeUInt16LE(0xffff, apkSigned.eocdOff + 10);
  const badSigApk = buildApkZip([{ name: "classes.dex", data: dex35.bytes }], { withApkSigBlock: true, corruptSigSize: true });

  const mo = dex35.methodOffsets;
  const negatives = [
    { name: "bad-dex-magic", op: "dex_validate", hex: badMagic.toString("hex"), wantErr: ERR.DEX_MAGIC },
    { name: "bad-dex-checksum", op: "dex_validate", hex: badChecksum.toString("hex"), wantErr: ERR.DEX_CHECKSUM },
    { name: "wrong-endian-tag", op: "dex_validate", hex: badEndianSigned.toString("hex"), wantErr: ERR.DEX_ENDIAN },
    { name: "bad-dex-file-size", op: "dex_validate", hex: badSizeSigned.toString("hex"), wantErr: ERR.DEX_SIZE },
    { name: "oob-dex-table", op: "dex_validate", hex: badTableSigned.toString("hex"), wantErr: ERR.DEX_TABLE },
    { name: "oob-code-offset", op: "read_code", hex: dex35.bytes.toString("hex"), args: [dex35.bytes.length + 16], wantErr: ERR.CODE_BOUNDS },
    { name: "div-by-zero", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["divZero"]!, fuel: 100, vmArgs: [], arr: [], wantErr: ERR.VM_DIV_ZERO },
    { name: "rem-by-zero", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["remZero"]!, fuel: 100, vmArgs: [], arr: [], wantErr: ERR.VM_DIV_ZERO },
    { name: "fuel-exhaustion", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["infLoop"]!, fuel: 50, vmArgs: [], arr: [], wantErr: ERR.VM_FUEL },
    { name: "bad-branch-target", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["badJump"]!, fuel: 50, vmArgs: [], arr: [], wantErr: ERR.VM_BAD_JUMP },
    { name: "array-oob", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["arrOob"]!, fuel: 50, vmArgs: [VM_ARR_HANDLE], arr: [1, 2, 3], wantErr: ERR.VM_ARR_OOB },
    { name: "bad-array-ref", op: "vm_exec", hex: dex35.bytes.toString("hex"), codeOff: mo["badArrRef"]!, fuel: 50, vmArgs: [], arr: [], wantErr: ERR.VM_ARR_REF },
    { name: "bad-zip-eocd", op: "apk_validate", hex: badEocd.toString("hex"), wantErr: ERR.ZIP_EOCD },
    { name: "zip-path-traversal", op: "apk_validate", hex: traversalApk.bytes.toString("hex"), wantErr: ERR.ZIP_TRAVERSAL },
    { name: "zip-overlap-oob", op: "apk_validate", hex: overlapMut.toString("hex"), wantErr: ERR.ZIP_PAYLOAD_OOB },
    { name: "corrupt-apk-crc32", op: "apk_find", hex: badCrcApk.toString("hex"), args: ["AndroidManifest.xml"], wantErr: ERR.ZIP_CRC },
    { name: "zip-deflate-rejected", op: "apk_find", hex: deflateApk.bytes.toString("hex"), args: ["classes.dex"], wantErr: ERR.ZIP_METHOD },
    { name: "zip-bomb-rejected", op: "apk_validate", hex: bombApk.bytes.toString("hex"), wantErr: ERR.ZIP_BOMB },
    { name: "zip-zip64-rejected", op: "apk_validate", hex: zip64Apk.toString("hex"), wantErr: ERR.ZIP_ZIP64 },
    { name: "corrupt-apk-sig-block", op: "sig_block", hex: badSigApk.bytes.toString("hex"), args: [badSigApk.cdOff], wantErr: ERR.ZIP_SIG_BLOCK },
  ];

  return {
    dex35: dex35.bytes.toString("hex"),
    dex39: dex39.bytes.toString("hex"),
    dex35Adler: dex35.adler32,
    dex35Crc: crc32Ref(dex35.bytes),
    manifestLen: manifest.length,
    manifestCrc: crc32Ref(manifest),
    apkSigned: apkSigned.bytes.toString("hex"),
    apkSignedCdOff: apkSigned.cdOff,
    methodOffsets: mo,
    vmCases,
    negatives,
  };
}

export function runLiveOnGad(host = "gad@gad"): LiveVerificationReport {
  const nativeDir = dirname(fileURLToPath(import.meta.url));
  const srcPath = join(nativeDir, "o1_dex_vm_apk.kotoba");
  const objVerifierPath = join(nativeDir, "../scripts/verify-kotoba-kernel-object.py");
  const workDir = `/tmp/subsys-dex-live-${process.pid}-${Date.now()}`;
  const fixtures = buildLiveFixtures();
  const fixturesJson = JSON.stringify(fixtures);
  const pyDriver = buildPythonLiveDriver(`${workDir}/fixtures.json`, workDir);

  const mk = spawnSync("ssh", [host, `mkdir -p ${workDir}`], { encoding: "utf8" });
  if (mk.status !== 0) throw new Error(`ssh mkdir failed: ${mk.stderr}`);
  try {
    const scp = spawnSync("scp", ["-q", srcPath, objVerifierPath, `${host}:${workDir}/`], { encoding: "utf8" });
    if (scp.status !== 0) throw new Error(`scp failed: ${scp.stderr}`);
    const upFx = spawnSync("ssh", [host, `cat > ${workDir}/fixtures.json`], { input: fixturesJson, encoding: "utf8" });
    if (upFx.status !== 0) throw new Error(`upload fixtures failed: ${upFx.stderr}`);
    const upPy = spawnSync("ssh", [host, `cat > ${workDir}/run.py`], { input: pyDriver, encoding: "utf8" });
    if (upPy.status !== 0) throw new Error(`upload driver failed: ${upPy.stderr}`);
    const run = spawnSync("ssh", [host, `python3 ${workDir}/run.py`], {
      encoding: "utf8",
      timeout: 300_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (run.status !== 0) {
      throw new Error(`gad live verify failed rc=${run.status}:\nstdout=${run.stdout}\nstderr=${run.stderr}`);
    }
    const parsed = JSON.parse(run.stdout.trim()) as Omit<LiveVerificationReport, "host" | "amuRevision" | "claimCeiling">;
    return {
      ...parsed,
      host,
      amuRevision: PINNED_AMU_REVISION,
      claimCeiling: CLAIM_CEILING,
    };
  } finally {
    spawnSync("ssh", [host, `rm -rf ${workDir}`], { encoding: "utf8" });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = runLiveOnGad("gad@gad");
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) process.exit(1);
}
