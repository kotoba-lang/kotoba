#!/usr/bin/env python3
"""Deterministic QEMU verification for UEFI update-key fail-closed gating.

Tests both bootloader paths without touching any production state:
- Normal builds (no production update key configured) do not embed or trust
  the qualification/test modulus and refuse every update volume with
  AIUEOS_UPDATE_REFUSED_no_key and zero ESP writes.
- Explicit opt-in test builds (AIUEOS_ALLOW_TEST_UPDATE_KEY=1) accept a valid
  manifest signed by the qualification/test key (verified on disk and across a
  second boot) and refuse a tampered manifest with AIUEOS_UPDATE_REFUSED_unsigned
  and zero ESP writes.
- Wrapper build scripts (build-release-image.sh and build-dbc-live-usb.sh)
  refuse any non-empty, non-"0" AIUEOS_ALLOW_TEST_UPDATE_KEY value.
- The plain build-uefi.sh invocation used by native-shared.yml also omits the
  qualification/test key and refuses updates unconditionally in QEMU.

All manifest signing happens strictly inside this test harness via openssl
against the qualification key path; private key bytes are never read or
printed by Python and are never copied to any remote host.
"""

import argparse
import hashlib
import importlib.util
import io
import json
import os
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
AIUEOS = HERE.parent
MODULUS_FILE = AIUEOS / "qualification/release-key/modulus.txt"
QUAL_PRIVKEY = AIUEOS / "qualification/release-key/release-signing-key.pem"
QUAL_PUBKEY = AIUEOS / "qualification/release-key/release-signing-key.pub"
BUILD_UEFI = HERE / "build-uefi.sh"
BUILD_RELEASE = HERE / "build-release-image.sh"
BUILD_DBC = HERE / "build-dbc-live-usb.sh"
MAKE_IMAGE = HERE / "make-release-image.py"
VERIFY_SIG = HERE / "verify-release-signature.py"

BUILD_ENV_STRIP = (
    "AIUEOS_ALLOW_TEST_UPDATE_KEY",
    "AIUEOS_PHYSICAL_QUALIFICATION",
    "AIUEOS_PERSISTENT_BOOT",
    "AIUEOS_EMBEDDED_RELEASE",
    "AIUEOS_INPUT_SMOKE_SYNTHETIC",
    "AIUEOS_CATALOG_POLICY_SELFTEST",
    "AIUEOS_SMOKE_FINAL_PROBE",
    "AIUEOS_OUT",
    "AIUEOS_PRODUCTION_UPDATE_KEY_HEADER",
    "AIUEOS_IMAGE_VERSION",
    "AIUEOS_ALLOW_DIRTY_DBC_BUILD",
)

REMOTE_BUILD_DISKS_SCRIPT = r"""
import importlib.util, json, subprocess, sys
from pathlib import Path

cfg = json.loads(sys.argv[1])
work = Path(cfg["work"])
scripts_dir = Path(cfg.get("scriptsDir") or (work / "scripts"))
kotoba_dir = Path(cfg.get("kotobaDir") or (work / "kotoba"))
mnf_path = Path(cfg.get("mnfPath") or (work / "UPDATE.MNF"))
sig_path = Path(cfg.get("sigPath") or (work / "UPDATE.SIG"))

def load_mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def prof(label):
    if "profiles" in cfg and label in cfg["profiles"]:
        p = cfg["profiles"][label]
        return Path(p["efi"]), Path(p["kernel"]), Path(p["initrd"])
    d = work / label
    return d / "BOOTX64.EFI", d / "KERNEL.ELF", d / "INITRD.IMG"

make_img = load_mod("make_release_image", scripts_dir / "make-release-image.py")
mnf_bytes = mnf_path.read_bytes()
sig_bytes = sig_path.read_bytes()
tampered_mnf = bytearray(mnf_bytes)
tampered_mnf[0] ^= 0x01

v2_efi, v2_kernel, v2_initrd = prof("payload_v2")
(work / "update-valid.img").write_bytes(make_img.make_fat16(
    v2_efi, v2_kernel, v2_initrd,
    extra_files={"UPDATE.ID": b"aiueos-update-volume-v1\n", "UPDATE.MNF": mnf_bytes, "UPDATE.SIG": sig_bytes},
))
(work / "update-tampered.img").write_bytes(make_img.make_fat16(
    v2_efi, v2_kernel, v2_initrd,
    extra_files={"UPDATE.ID": b"aiueos-update-volume-v1\n", "UPDATE.MNF": bytes(tampered_mnf), "UPDATE.SIG": sig_bytes},
))
for out_name, label in (
    ("normal-v1.img", "normal_v1"),
    ("test-v1.img", "test_v1"),
    ("test-tampered-v1.img", "test_v1"),
    ("plain-normal.img", "plain_normal"),
):
    efi, kernel, initrd = prof(label)
    make_img.build_image(work / out_name, efi, kernel, initrd, version=1)

subprocess.run([
    sys.executable, str(scripts_dir / "make-aiuefs-image.py"),
    "--entry", f"app/hello,{kotoba_dir / 'user-smoke.elf'},{kotoba_dir / 'user-smoke.sig'}",
    "--entry", f"app/worker,{kotoba_dir / 'user-smoke.elf'},{kotoba_dir / 'user-smoke.sig'}",
    "--catalog-signature", str(kotoba_dir / "app-catalog.sig"),
    "--output", str(work / "virtio-blk-smoke.img"),
], check=True, capture_output=True, text=True)
print(json.dumps({"espFirst": make_img.ESP_FIRST, "espLast": make_img.ESP_LAST, "ok": True}))
"""

REMOTE_QEMU_SCRIPT = r"""
import hashlib, json, os, shutil, struct, subprocess, sys, time
from pathlib import Path

cfg = json.loads(sys.argv[1])
work = Path(cfg["work"])

def read_fat32_esp_file(disk_path, parts, esp_first, esp_last):
    disk = disk_path.read_bytes()
    esp = disk[esp_first * 512:(esp_last + 1) * 512]
    if esp[82:90] != b"FAT32   " or esp[510:512] != b"\x55\xaa":
        raise ValueError("invalid FAT32 ESP header")
    bps = struct.unpack_from("<H", esp, 11)[0]
    spc = esp[13]
    reserved = struct.unpack_from("<H", esp, 14)[0]
    fats = esp[16]
    fat_sectors = struct.unpack_from("<I", esp, 36)[0]
    root_cluster = struct.unpack_from("<I", esp, 44)[0]
    data_start = reserved + fats * fat_sectors
    cluster_size = bps * spc
    fat = esp[reserved * bps:(reserved + fat_sectors) * bps]

    def read_chain(start_cluster):
        out = bytearray()
        cluster, seen = start_cluster, set()
        while 2 <= cluster < 0x0FFFFFF8:
            if cluster in seen:
                raise ValueError("FAT32 cluster loop")
            seen.add(cluster)
            off = (data_start + (cluster - 2) * spc) * bps
            out.extend(esp[off:off + cluster_size])
            cluster = struct.unpack_from("<I", fat, cluster * 4)[0] & 0x0FFFFFFF
        return bytes(out)

    def fat83(name):
        stem, dot, suffix = name.partition(".")
        return (stem.upper().ljust(8) + (suffix.upper() if dot else "").ljust(3)).encode("ascii")

    cur = root_cluster
    for idx, component in enumerate(parts):
        wanted, entries, found = fat83(component), read_chain(cur), None
        for off in range(0, len(entries), 32):
            ent = entries[off:off + 32]
            if ent[0] == 0x00:
                break
            if ent[0] == 0xE5 or ent[11] == 0x0F:
                continue
            if ent[:11] == wanted:
                cl = (struct.unpack_from("<H", ent, 20)[0] << 16) | struct.unpack_from("<H", ent, 26)[0]
                found = (cl, struct.unpack_from("<I", ent, 28)[0])
                break
        if found is None:
            raise ValueError(f"missing ESP file component {component!r}")
        cur, sz = found
        if idx == len(parts) - 1:
            return read_chain(cur)[:sz]
    raise ValueError("empty path")

ovmf = cfg["ovmf"]
if not ovmf:
    for cand in (
        "/usr/share/OVMF/OVMF_CODE_4M.fd",
        "/usr/share/OVMF/OVMF_CODE.fd",
        "/usr/share/edk2/x64/OVMF_CODE.fd",
        "/opt/homebrew/share/qemu/edk2-x86_64-code.fd",
    ):
        if Path(cand).is_file():
            ovmf = cand
            break
if not ovmf or not Path(ovmf).is_file():
    raise SystemExit("OVMF firmware not found")

accel = cfg["accel"]
if accel == "auto":
    accel = "kvm" if os.access("/dev/kvm", os.R_OK | os.W_OK) else "tcg"
cpu = "host" if accel == "kvm" else "max"

disk = work / cfg["disk"]
blk_run = work / (cfg["name"] + "-blk.img")
shutil.copyfile(work / cfg["blk"], blk_run)
debug_log = work / (cfg["name"] + "-debug.log")
serial_log = work / (cfg["name"] + "-serial.log")
for p in (debug_log, serial_log):
    if p.exists():
        p.unlink()

cmd = [
    cfg.get("qemu", "qemu-system-x86_64"),
    "-machine", f"q35,accel={accel}", "-cpu", cpu, "-m", "128M", "-smp", "2",
    "-drive", f"if=pflash,format=raw,readonly=on,file={ovmf}",
    "-drive", f"format=raw,snapshot=off,file={disk}",
]
if cfg.get("update"):
    cmd += ["-drive", f"format=raw,snapshot=on,file={work / cfg['update']}"]
cmd += [
    "-device", "isa-debugcon,iobase=0xe9,chardev=debug",
    "-chardev", f"file,id=debug,path={debug_log}",
    "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
    "-device", "virtio-rng-pci",
    "-drive", f"if=none,id=aiueosblk,format=raw,file={blk_run}",
    "-device", "virtio-blk-pci,drive=aiueosblk,disable-legacy=on",
    "-device", "virtio-keyboard-pci,disable-legacy=on",
    "-device", "virtio-vga,id=aiueosvga,disable-legacy=on,max_outputs=2",
    "-display", "none", "-serial", f"file:{serial_log}", "-monitor", "none", "-no-reboot",
]

started = time.monotonic()
timeout = cfg["timeout"]
stop_marker = cfg.get("stop_marker")
stop_markers = stop_marker if isinstance(stop_marker, list) else ([stop_marker] if stop_marker else [])
stopped_on_marker, matched_marker, timed_out = False, None, False
proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
while proc.poll() is None:
    if stop_markers:
        for lp in (serial_log, debug_log):
            if lp.is_file():
                blob = lp.read_bytes()
                hit = next((m for m in stop_markers if m.encode("utf-8") in blob), None)
                if hit:
                    time.sleep(1.0)
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=5)
                    stopped_on_marker, matched_marker = True, hit
                    break
        if stopped_on_marker:
            break
    if time.monotonic() - started >= timeout:
        timed_out = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
        break
    time.sleep(0.25)

elapsed = round(time.monotonic() - started, 2)
_, stderr = proc.communicate()
esp_sha = {}
if cfg.get("espFirst") is not None and cfg.get("espLast") is not None:
    ef, el = cfg["espFirst"], cfg["espLast"]
    esp_sha = {
        "efi": hashlib.sha256(read_fat32_esp_file(disk, ("EFI", "BOOT", "BOOTX64.EFI"), ef, el)).hexdigest(),
        "kernel": hashlib.sha256(read_fat32_esp_file(disk, ("EFI", "AIUEOS", "KERNEL.ELF"), ef, el)).hexdigest(),
        "initrd": hashlib.sha256(read_fat32_esp_file(disk, ("EFI", "AIUEOS", "INITRD.IMG"), ef, el)).hexdigest(),
    }
print(json.dumps({
    "name": cfg["name"], "accel": accel, "cpu": cpu, "ovmf": ovmf,
    "returncode": proc.returncode, "stoppedOnMarker": stopped_on_marker,
    "matchedMarker": matched_marker, "timedOut": timed_out,
    "elapsedSeconds": elapsed, "qemuStderr": stderr.decode("utf-8", errors="replace").strip(),
    "espSha256": esp_sha,
    "debugText": debug_log.read_text(encoding="utf-8", errors="replace") if debug_log.is_file() else "",
    "serialText": serial_log.read_text(encoding="utf-8", errors="replace") if serial_log.is_file() else "",
}))
"""


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def clean_build_env(out_dir: Path, extra_env: dict[str, str], amu_source: str | None) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k not in BUILD_ENV_STRIP}
    env["AIUEOS_OUT"] = str(out_dir)
    if amu_source:
        env["AIUEOS_AMU_SOURCE"] = amu_source
    env.update(extra_env)
    return env


def build_profile(out_dir: Path, extra_env: dict[str, str], amu_source: str | None) -> dict[str, Path]:
    proc = subprocess.run(
        ["sh", str(BUILD_UEFI)], env=clean_build_env(out_dir, extra_env, amu_source),
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"build-uefi.sh failed (rc={proc.returncode}) env={extra_env}:\n{proc.stderr}\n{proc.stdout}"
        )
    return {
        "efi": out_dir / "esp/EFI/BOOT/BOOTX64.EFI",
        "kernel": out_dir / "esp/EFI/AIUEOS/KERNEL.ELF",
        "initrd": out_dir / "esp/EFI/AIUEOS/INITRD.IMG",
    }


def check_guard_refused(script_path: Path, out_dir: Path, extra_env: dict[str, str], amu_source: str | None) -> None:
    proc = subprocess.run(
        ["sh", str(script_path)], env=clean_build_env(out_dir, extra_env, amu_source),
        capture_output=True, text=True,
    )
    efi_hits = list(out_dir.rglob("BOOTX64.EFI")) if out_dir.exists() else []
    combined = proc.stderr + "\n" + proc.stdout
    if proc.returncode == 0 or efi_hits or "AIUEOS_ALLOW_TEST_UPDATE_KEY" not in combined:
        raise AssertionError(
            f"expected {script_path.name} to refuse env={extra_env}, "
            f"got rc={proc.returncode}, efi_hits={efi_hits}, out={combined.strip()!r}"
        )


def audit_binary(label: str, efi_path: Path, modulus: bytes, expect_key: bool) -> dict:
    data = efi_path.read_bytes()
    chunks = [modulus[i:i + 16] for i in range(0, len(modulus), 16)]
    chunk_hits = sum(1 for c in chunks if c in data)
    full_hit = modulus in data
    has_no_key = b"AIUEOS_UPDATE_REFUSED_no_key" in data
    has_applied = b"AIUEOS_UPDATE_APPLIED" in data
    if expect_key:
        assert full_hit, f"{label}: expected test modulus in BOOTX64.EFI"
        assert has_applied, f"{label}: expected AIUEOS_UPDATE_APPLIED in BOOTX64.EFI"
    else:
        assert not full_hit, f"{label}: test modulus MUST NOT appear in normal BOOTX64.EFI"
        assert chunk_hits == 0, f"{label}: {chunk_hits}/16 modulus chunks leaked into normal BOOTX64.EFI"
        assert has_no_key, f"{label}: expected AIUEOS_UPDATE_REFUSED_no_key in normal BOOTX64.EFI"
        assert not has_applied, f"{label}: AIUEOS_UPDATE_APPLIED MUST NOT appear in normal BOOTX64.EFI"
    return {
        "sha256": sha256_bytes(data), "bytes": len(data),
        "modulusFullHit": full_hit, "modulusChunkHits": chunk_hits,
        "hasNoKeyMarker": has_no_key, "hasAppliedMarker": has_applied,
    }


def make_update_manifest(artifacts: dict[str, Path]) -> bytes:
    return (
        f"{sha256_file(artifacts['kernel'])} KERNEL.ELF\n"
        f"{sha256_file(artifacts['initrd'])} INITRD.IMG\n"
        f"{sha256_file(artifacts['efi'])} BOOTX64.EFI\n"
    ).encode("ascii")


def sign_manifest_in_harness(mnf_path: Path, sig_path: Path, verify_mod) -> None:
    proc = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", str(QUAL_PRIVKEY), "-out", str(sig_path), str(mnf_path)],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"openssl sign failed (rc={proc.returncode}): {proc.stderr}")
    verify_mod.verify(str(mnf_path), str(sig_path), str(QUAL_PUBKEY))


def run_ssh(host: str, cmd: str) -> subprocess.CompletedProcess:
    return subprocess.run(["ssh", host, cmd], capture_output=True, text=True)


def build_disks_via_script(
    ssh_host: str | None,
    work_dir: str,
    profiles: dict[str, dict[str, Path]],
    mnf_path: Path,
    sig_path: Path,
) -> dict:
    """Assemble GPT/FAT test disks locally or remotely via REMOTE_BUILD_DISKS_SCRIPT (zero private keys)."""
    bundle_bytes = None
    if ssh_host:
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz", compresslevel=6) as tf:
            for label, art in profiles.items():
                tf.add(art["efi"], arcname=f"{label}/BOOTX64.EFI")
                tf.add(art["kernel"], arcname=f"{label}/KERNEL.ELF")
                tf.add(art["initrd"], arcname=f"{label}/INITRD.IMG")
            tf.add(mnf_path, arcname="UPDATE.MNF")
            tf.add(sig_path, arcname="UPDATE.SIG")
            for script_name in ("make-release-image.py", "aiueos-provision-esp.py", "make-aiuefs-image.py"):
                tf.add(HERE / script_name, arcname=f"scripts/{script_name}")
            for kotoba_file in ("user-smoke.elf", "user-smoke.sig", "app-catalog.sig"):
                tf.add(AIUEOS / "kotoba" / kotoba_file, arcname=f"kotoba/{kotoba_file}")
        payload = buf.getvalue()
        bundle_bytes = len(payload)
        extract = subprocess.run(
            ["ssh", ssh_host, f"tar -xzf - -C {shlex.quote(work_dir)}"],
            input=payload, capture_output=True,
        )
        if extract.returncode != 0:
            raise RuntimeError(f"remote tar extract failed: {extract.stderr.decode(errors='replace')}")
        cfg = {"work": work_dir}
        cmd = ["ssh", ssh_host, f"python3 - {shlex.quote(json.dumps(cfg))}"]
    else:
        cfg = {
            "work": work_dir,
            "scriptsDir": str(HERE),
            "kotobaDir": str(AIUEOS / "kotoba"),
            "mnfPath": str(mnf_path),
            "sigPath": str(sig_path),
            "profiles": {k: {fk: str(fv) for fk, fv in v.items()} for k, v in profiles.items()},
        }
        cmd = [sys.executable, "-", json.dumps(cfg)]
    proc = subprocess.run(cmd, input=REMOTE_BUILD_DISKS_SCRIPT, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"disk build failed: {proc.stderr}\n{proc.stdout}")
    info = json.loads(proc.stdout.strip().splitlines()[-1])
    info["bundleBytes"] = bundle_bytes
    return info


def run_qemu_case(
    name: str,
    disk_name: str,
    blk_name: str,
    update_name: str | None,
    ssh_host: str | None,
    work_dir: str,
    local_log_dir: Path,
    accel: str,
    ovmf: str | None,
    timeout: int,
    esp_first: int,
    esp_last: int,
    stop_marker: str | list[str] | None = None,
) -> tuple[dict, str, str]:
    local_log_dir.mkdir(parents=True, exist_ok=True)
    cfg = {
        "name": name, "work": work_dir, "disk": disk_name, "blk": blk_name,
        "update": update_name, "ovmf": ovmf, "accel": accel, "timeout": timeout,
        "espFirst": esp_first, "espLast": esp_last, "stop_marker": stop_marker,
    }
    if ssh_host:
        cmd = ["ssh", ssh_host, f"python3 - {shlex.quote(json.dumps(cfg))}"]
    else:
        cmd = [sys.executable, "-", json.dumps(cfg)]
    proc = subprocess.run(cmd, input=REMOTE_QEMU_SCRIPT, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"QEMU runner failed for {name}: {proc.stderr}\n{proc.stdout}")
    raw = json.loads(proc.stdout.strip().splitlines()[-1])
    debug_text = raw.pop("debugText", "")
    serial_text = raw.pop("serialText", "")
    (local_log_dir / f"{name}-debug.log").write_text(debug_text, encoding="utf-8")
    (local_log_dir / f"{name}-serial.log").write_text(serial_text, encoding="utf-8")
    return raw, debug_text, serial_text


def pick_lines(text: str, prefixes: tuple[str, ...]) -> list[str]:
    return [line for raw in text.splitlines() if any(p in (line := raw.replace("\r", "").strip()) for p in prefixes)]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ssh-qemu", default=None, help="SSH target (e.g. gad@gad) to execute QEMU")
    parser.add_argument("--accel", choices=("kvm", "tcg", "auto"), default="auto")
    parser.add_argument("--ovmf", default=None)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--amu-source", default=os.environ.get("AIUEOS_AMU_SOURCE"))
    parser.add_argument("--keep-workdir", action="store_true")
    args = parser.parse_args()

    verify_mod = load_module("verify_release_signature", VERIFY_SIG)
    modulus_bytes = bytes.fromhex(MODULUS_FILE.read_text(encoding="ascii").strip())
    assert len(modulus_bytes) == 256

    tmp = Path(tempfile.mkdtemp(prefix="kotoba-1129-uefi-"))
    remote_work = None
    try:
        plain_normal = build_profile(tmp / "plain-normal", {}, args.amu_source)
        normal_v1 = build_profile(
            tmp / "normal-v1",
            {"AIUEOS_INPUT_SMOKE_SYNTHETIC": "1", "AIUEOS_SMOKE_FINAL_PROBE": "1"},
            args.amu_source,
        )
        test_v1 = build_profile(
            tmp / "test-v1",
            {
                "AIUEOS_ALLOW_TEST_UPDATE_KEY": "1",
                "AIUEOS_INPUT_SMOKE_SYNTHETIC": "1",
                "AIUEOS_SMOKE_FINAL_PROBE": "1",
            },
            args.amu_source,
        )
        payload_v2 = build_profile(
            tmp / "payload-v2",
            {
                "AIUEOS_INPUT_SMOKE_SYNTHETIC": "1",
                "AIUEOS_CATALOG_POLICY_SELFTEST": "1",
                "AIUEOS_SMOKE_FINAL_PROBE": "1",
            },
            args.amu_source,
        )

        # Phase 1: static binary audit
        binary_audits = {
            "plain_normal": audit_binary("plain_normal", plain_normal["efi"], modulus_bytes, expect_key=False),
            "normal_v1": audit_binary("normal_v1", normal_v1["efi"], modulus_bytes, expect_key=False),
            "test_v1": audit_binary("test_v1", test_v1["efi"], modulus_bytes, expect_key=True),
        }

        # Phase 2: build-script guardrails (build-uefi.sh + wrappers)
        guards = (
            (BUILD_UEFI, "guard-uefi-bad", {"AIUEOS_ALLOW_TEST_UPDATE_KEY": "yes"}),
            (BUILD_UEFI, "guard-uefi-phys", {"AIUEOS_ALLOW_TEST_UPDATE_KEY": "1", "AIUEOS_PHYSICAL_QUALIFICATION": "1"}),
            (BUILD_UEFI, "guard-uefi-embed", {"AIUEOS_ALLOW_TEST_UPDATE_KEY": "1", "AIUEOS_EMBEDDED_RELEASE": "1"}),
            (BUILD_UEFI, "guard-uefi-persist", {
                "AIUEOS_ALLOW_TEST_UPDATE_KEY": "1",
                "AIUEOS_PHYSICAL_QUALIFICATION": "1",
                "AIUEOS_PERSISTENT_BOOT": "1",
            }),
            (BUILD_RELEASE, "guard-rel-one", {"AIUEOS_IMAGE_VERSION": "1", "AIUEOS_ALLOW_TEST_UPDATE_KEY": "1"}),
            (BUILD_RELEASE, "guard-rel-yes", {"AIUEOS_IMAGE_VERSION": "1", "AIUEOS_ALLOW_TEST_UPDATE_KEY": "yes"}),
            (BUILD_DBC, "guard-dbc-one", {"AIUEOS_ALLOW_DIRTY_DBC_BUILD": "1", "AIUEOS_ALLOW_TEST_UPDATE_KEY": "1"}),
            (BUILD_DBC, "guard-dbc-yes", {"AIUEOS_ALLOW_DIRTY_DBC_BUILD": "1", "AIUEOS_ALLOW_TEST_UPDATE_KEY": "yes"}),
        )
        for script_path, name, env in guards:
            check_guard_refused(script_path, tmp / name, env, args.amu_source)

        # Phase 3: construct test update volumes and writable GPT disks
        mnf_path, sig_path = tmp / "UPDATE.MNF", tmp / "UPDATE.SIG"
        mnf_path.write_bytes(make_update_manifest(payload_v2))
        sign_manifest_in_harness(mnf_path, sig_path, verify_mod)

        plain_hashes = {k: sha256_file(v) for k, v in plain_normal.items()}
        normal_hashes = {k: sha256_file(v) for k, v in normal_v1.items()}
        test_hashes = {k: sha256_file(v) for k, v in test_v1.items()}
        v2_hashes = {k: sha256_file(v) for k, v in payload_v2.items()}
        assert normal_hashes["efi"] != v2_hashes["efi"]
        assert test_hashes["efi"] != v2_hashes["efi"]
        assert test_hashes["kernel"] != v2_hashes["kernel"]

        if args.ssh_qemu:
            mk = run_ssh(args.ssh_qemu, "mktemp -d /tmp/kotoba-1129-qemu.XXXXXX")
            if mk.returncode != 0:
                raise RuntimeError(f"failed to create remote temp dir on {args.ssh_qemu}: {mk.stderr}")
            remote_work = mk.stdout.strip()
            work_dir = remote_work
        else:
            work_dir = str(tmp)

        profiles = {
            "plain_normal": plain_normal,
            "normal_v1": normal_v1,
            "test_v1": test_v1,
            "payload_v2": payload_v2,
        }
        disk_info = build_disks_via_script(args.ssh_qemu, work_dir, profiles, mnf_path, sig_path)
        esp_first, esp_last = disk_info["espFirst"], disk_info["espLast"]
        bundle_bytes = disk_info["bundleBytes"]

        prefixes = (
            "AIUEOS_UPDATE_", "AIUEOS_LOADER_OK", "AIUEOS_EXCEPTION_OK",
            "AIUEOS_DESKTOP_LOOP_OK", "AIUEOS_EVIDENCE_STOP",
            "AIUEOS_KOTOBA_CATALOG_POLICY_SELFTEST_OK",
        )
        results = {}

        def record(key: str, meta: dict, dbg: str, ser: str, **extra) -> None:
            results[key] = {**meta, **extra, "debugLines": pick_lines(dbg, prefixes), "serialLines": pick_lines(ser, prefixes)}

        # Case A: normal build refuses validly signed qualification/test update
        meta_a, dbg_a, ser_a = run_qemu_case(
            "case-a-normal-refuses-valid-test-update",
            "normal-v1.img", "virtio-blk-smoke.img", "update-valid.img",
            args.ssh_qemu, work_dir, tmp / "logs-a", args.accel, args.ovmf, args.timeout, esp_first, esp_last,
        )
        assert not meta_a["timedOut"] and meta_a["returncode"] == 97, f"Case A unexpected exit: {meta_a}\n{dbg_a}"
        assert "AIUEOS_UPDATE_REFUSED_no_key" in dbg_a and "AIUEOS_UPDATE_REFUSED_no_key" in ser_a, f"Case A missing refusal:\n{dbg_a}"
        assert "AIUEOS_UPDATE_APPLIED" not in dbg_a and "AIUEOS_UPDATE_APPLIED" not in ser_a
        assert meta_a["espSha256"] == normal_hashes, f"Case A modified ESP: {meta_a['espSha256']}"
        record("caseA_normal", meta_a, dbg_a, ser_a, espUnchanged=True)

        # Case B: opt-in test build accepts valid update signed by qualification/test key
        meta_b, dbg_b, ser_b = run_qemu_case(
            "case-b-test-accepts-valid-update",
            "test-v1.img", "virtio-blk-smoke.img", "update-valid.img",
            args.ssh_qemu, work_dir, tmp / "logs-b", args.accel, args.ovmf, args.timeout, esp_first, esp_last,
        )
        assert not meta_b["timedOut"] and meta_b["returncode"] == 97, f"Case B unexpected exit: {meta_b}\n{dbg_b}"
        assert "AIUEOS_UPDATE_APPLIED manifest-signed copies-verified" in dbg_b and "AIUEOS_UPDATE_APPLIED manifest-signed copies-verified" in ser_b
        assert "AIUEOS_UPDATE_REFUSED_" not in dbg_b and "AIUEOS_UPDATE_FAIL" not in dbg_b
        assert meta_b["espSha256"] == v2_hashes, f"Case B ESP mismatch: {meta_b['espSha256']}"
        record("caseB_test_apply", meta_b, dbg_b, ser_b, espUpdatedToV2=True)

        # Case B2: second boot of updated disk proves payload_v2 actually boots
        meta_b2, dbg_b2, ser_b2 = run_qemu_case(
            "case-b2-updated-v2-boots",
            "test-v1.img", "virtio-blk-smoke.img", None,
            args.ssh_qemu, work_dir, tmp / "logs-b2", args.accel, args.ovmf, args.timeout, esp_first, esp_last,
        )
        assert not meta_b2["timedOut"] and meta_b2["returncode"] == 97, f"Case B2 unexpected exit: {meta_b2}\n{dbg_b2}"
        assert "AIUEOS_KOTOBA_CATALOG_POLICY_SELFTEST_OK malformed=6" in ser_b2
        record("caseB2_updated_boot", meta_b2, dbg_b2, ser_b2)

        # Case C: opt-in test build refuses tampered manifest
        meta_c, dbg_c, ser_c = run_qemu_case(
            "case-c-test-refuses-tampered-update",
            "test-tampered-v1.img", "virtio-blk-smoke.img", "update-tampered.img",
            args.ssh_qemu, work_dir, tmp / "logs-c", args.accel, args.ovmf, args.timeout, esp_first, esp_last,
        )
        assert not meta_c["timedOut"] and meta_c["returncode"] == 97, f"Case C unexpected exit: {meta_c}\n{dbg_c}"
        assert "AIUEOS_UPDATE_REFUSED_unsigned" in dbg_c and "AIUEOS_UPDATE_REFUSED_unsigned" in ser_c
        assert "AIUEOS_UPDATE_APPLIED" not in dbg_c and "AIUEOS_UPDATE_APPLIED" not in ser_c
        assert meta_c["espSha256"] == test_hashes, f"Case C modified ESP: {meta_c['espSha256']}"
        record("caseC_test_tampered", meta_c, dbg_c, ser_c, espUnchanged=True)

        # Case D: plain build-uefi.sh (native-shared.yml path) refuses validly signed update.
        meta_d, dbg_d, ser_d = run_qemu_case(
            "case-d-plain-normal-refuses-valid-test-update",
            "plain-normal.img", "virtio-blk-smoke.img", "update-valid.img",
            args.ssh_qemu, work_dir, tmp / "logs-d", args.accel, args.ovmf, args.timeout, esp_first, esp_last,
            stop_marker=["AIUEOS_DESKTOP_LOOP_OK", "AIUEOS_EVIDENCE_STOP"],
        )
        assert meta_d["stoppedOnMarker"], f"Case D did not reach stop marker: {meta_d}\n{dbg_d}"
        assert "AIUEOS_UPDATE_REFUSED_no_key" in dbg_d and "AIUEOS_UPDATE_REFUSED_no_key" in ser_d
        assert "AIUEOS_UPDATE_APPLIED" not in dbg_d and "AIUEOS_UPDATE_APPLIED" not in ser_d
        assert meta_d["espSha256"] == plain_hashes, f"Case D modified ESP: {meta_d['espSha256']}"
        record("caseD_plain_normal", meta_d, dbg_d, ser_d, espUnchanged=True)

        print(json.dumps({
            "host": args.ssh_qemu or "local",
            "compressedBundleBytes": bundle_bytes,
            "binaryAudits": binary_audits,
            "buildGuards": f"passed({len(guards)})",
            "results": results,
            "status": "AIUEOS_UEFI_UPDATE_KEY_QEMU_OK",
        }, indent=2))
        print("AIUEOS_UEFI_UPDATE_KEY_QEMU_OK")
        return 0
    finally:
        if remote_work and args.ssh_qemu and not args.keep_workdir:
            run_ssh(args.ssh_qemu, f"rm -rf {shlex.quote(remote_work)}")
        if not args.keep_workdir:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
